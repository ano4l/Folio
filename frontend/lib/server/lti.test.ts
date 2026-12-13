import { before, test } from "node:test";
import assert from "node:assert/strict";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, UnsecuredJWT } from "jose";
// @ts-ignore Node's native test runner needs the .ts extension.
import { authRedirect, isLtiToken, launchDestination, ltiSecret, newLtiToken, parseLoginRequest, platformJwksUrl, readState, sameOrigin, signState, STATE_COOKIE, stateCookieOptions, verifyLaunch } from "./lti.ts";

// Keys are generated here and served from a local key set: no network is used.
const CLAIM = "https://purl.imsglobal.org/spec/lti/claim/";
const platform = {
  issuer: "https://lms.example.edu", client_id: "folio-client-1", deployment_id: "deploy-7",
  auth_url: "https://lms.example.edu/mod/lti/auth.php", jwks_url: "https://lms.example.edu/mod/lti/certs.php", course_id: null,
};
const NONCE = "nonce-abcdefghijklmnop";
const NOW = Date.parse("2026-12-13T10:00:00Z"), nowSeconds = NOW / 1000;
type Keys = Awaited<ReturnType<typeof generateKeyPair>>;
let platformKeys: Keys, otherKeys: Keys, keys: ReturnType<typeof createLocalJWKSet>;

before(async () => {
  platformKeys = await generateKeyPair("RS256");
  otherKeys = await generateKeyPair("RS256");
  keys = createLocalJWKSet({ keys: [{ ...(await exportJWK(platformKeys.publicKey)), kid: "k1", alg: "RS256", use: "sig" }] });
});

type Overrides = { claims?: Record<string, unknown>; iss?: string; aud?: string | string[]; exp?: number; iat?: number; key?: Keys; kid?: string };
function launchToken(overrides: Overrides = {}) {
  return new SignJWT({
    nonce: NONCE,
    [`${CLAIM}deployment_id`]: "deploy-7",
    [`${CLAIM}message_type`]: "LtiResourceLinkRequest",
    [`${CLAIM}version`]: "1.3.0",
    [`${CLAIM}resource_link`]: { id: "link-1" },
    ...overrides.claims,
  })
    .setProtectedHeader({ alg: "RS256", kid: overrides.kid ?? "k1" })
    .setIssuer(overrides.iss ?? platform.issuer)
    .setAudience(overrides.aud ?? platform.client_id)
    .setSubject("lms-user-42")
    .setIssuedAt(overrides.iat ?? nowSeconds - 5)
    .setExpirationTime(overrides.exp ?? nowSeconds + 300)
    .sign((overrides.key ?? platformKeys).privateKey);
}
const verify = (token: unknown, nonce = NONCE) => verifyLaunch(token, { platform, nonce, keys, now: NOW });
const rejected = async (token: unknown, nonce = NONCE) => {
  const result = await verify(token, nonce);
  assert.equal(result.ok, false);
  return result.ok ? "" : result.reason;
};

test("a correctly signed resource-link launch from the registered platform passes", async () => {
  const result = await verify(await launchToken());
  assert.equal(result.ok, true);
  assert.equal(result.ok && result.payload.sub, "lms-user-42");
});

test("a token for another audience fails", async () => {
  assert.equal(await rejected(await launchToken({ aud: "some-other-tool" })), "ERR_JWT_CLAIM_VALIDATION_FAILED");
});

test("a token with the wrong nonce fails", async () => {
  assert.equal(await rejected(await launchToken({ claims: { nonce: "nonce-from-another-login" } })), "nonce");
  assert.equal(await rejected(await launchToken(), "a-different-expected-nonce"), "nonce");
  assert.equal(await rejected(await launchToken({ claims: { nonce: undefined } })), "ERR_JWT_CLAIM_VALIDATION_FAILED");
});

test("an expired token fails", async () => {
  assert.equal(await rejected(await launchToken({ iat: nowSeconds - 4000, exp: nowSeconds - 400 })), "ERR_JWT_EXPIRED");
});

test("a token for another deployment fails", async () => {
  assert.equal(await rejected(await launchToken({ claims: { [`${CLAIM}deployment_id`]: "deploy-8" } })), "deployment");
  assert.equal(await rejected(await launchToken({ claims: { [`${CLAIM}deployment_id`]: undefined } })), "deployment");
});

test("an unsigned token fails", async () => {
  const unsigned = new UnsecuredJWT({
    nonce: NONCE, [`${CLAIM}deployment_id`]: "deploy-7", [`${CLAIM}message_type`]: "LtiResourceLinkRequest", [`${CLAIM}version`]: "1.3.0",
  }).setIssuer(platform.issuer).setAudience(platform.client_id).setIssuedAt(nowSeconds - 5).setExpirationTime(nowSeconds + 300).encode();
  assert.match(unsigned, /^[^.]+\.[^.]+\.$/);
  assert.notEqual(await rejected(unsigned), "");
  // A real token with its signature cut off, and one with it altered.
  const signed = await launchToken();
  assert.notEqual(await rejected(signed.slice(0, signed.lastIndexOf(".") + 1)), "");
  assert.equal(await rejected(`${signed.slice(0, -6)}${signed.slice(-6) === "AAAAAA" ? "BBBBBB" : "AAAAAA"}`), "ERR_JWS_SIGNATURE_VERIFICATION_FAILED");
});

test("a token signed by a key the platform does not publish fails", async () => {
  assert.equal(await rejected(await launchToken({ key: otherKeys })), "ERR_JWS_SIGNATURE_VERIFICATION_FAILED");
  assert.equal(await rejected(await launchToken({ key: otherKeys, kid: "unknown" })), "ERR_JWKS_NO_MATCHING_KEY");
});

test("a shared-secret signature is refused even if the secret is the public key text", async () => {
  const forged = await new SignJWT({ nonce: NONCE, [`${CLAIM}deployment_id`]: "deploy-7", [`${CLAIM}message_type`]: "LtiResourceLinkRequest", [`${CLAIM}version`]: "1.3.0" })
    .setProtectedHeader({ alg: "HS256", kid: "k1" }).setIssuer(platform.issuer).setAudience(platform.client_id)
    .setIssuedAt(nowSeconds - 5).setExpirationTime(nowSeconds + 300)
    .sign(new TextEncoder().encode(JSON.stringify(await exportJWK(platformKeys.publicKey))));
  assert.notEqual(await rejected(forged), "");
});

test("the issuer, message type, LTI version and authorised party are all checked", async () => {
  assert.equal(await rejected(await launchToken({ iss: "https://evil.example" })), "ERR_JWT_CLAIM_VALIDATION_FAILED");
  assert.equal(await rejected(await launchToken({ claims: { [`${CLAIM}message_type`]: "LtiDeepLinkingRequest" } })), "message_type");
  assert.equal(await rejected(await launchToken({ claims: { [`${CLAIM}version`]: "1.1.0" } })), "version");
  assert.equal(await rejected(await launchToken({ aud: [platform.client_id, "another-tool"] })), "azp");
  assert.equal(await rejected(await launchToken({ claims: { azp: "another-tool" } })), "azp");
  assert.equal((await verify(await launchToken({ aud: [platform.client_id, "another-tool"], claims: { azp: platform.client_id } }))).ok, true);
});

test("malformed and oversized tokens fail without being parsed", async () => {
  for (const token of [undefined, null, 42, "", "not.a.jwt", "x".repeat(16_001)]) assert.notEqual(await rejected(token), "");
});

const secret = new TextEncoder().encode("s".repeat(40));
const state = { issuer: platform.issuer, clientId: platform.client_id, nonce: NONCE };

test("the state cookie is signed, bound to its state value and short-lived", async () => {
  const token = "state-abcdefghijklmnop";
  const cookie = await signState(secret, token, state, NOW);
  assert.deepEqual(await readState(secret, cookie, token, NOW + 60_000), state);
  assert.equal(await readState(secret, cookie, "state-zzzzzzzzzzzzzzzz", NOW), null, "another launch's state");
  assert.equal(await readState(secret, cookie, token, NOW + 601_000), null, "expired after ten minutes");
  assert.equal(await readState(new TextEncoder().encode("t".repeat(40)), cookie, token, NOW), null, "signed with another secret");
  const [header, payload, signature] = cookie.split(".");
  const altered = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(payload, "base64url").toString()), ci: "attacker-client" })).toString("base64url");
  assert.equal(await readState(secret, `${header}.${altered}.${signature}`, token, NOW), null, "altered payload");
  assert.equal(await readState(secret, undefined, token, NOW), null);
  assert.equal(await readState(secret, cookie, "short", NOW), null);
  assert.equal(await readState(secret, cookie, ["state-abcdefghijklmnop"], NOW), null);
});

test("the state cookie is Secure, HttpOnly and SameSite=None", () => {
  assert.deepEqual(stateCookieOptions(), { httpOnly: true, secure: true, sameSite: "none", path: "/api/v1/lti", maxAge: 600 });
});

test("one fixed cookie holds the state, and only the login that set it can complete", async () => {
  // A fixed name means repeated login requests overwrite rather than pile up.
  assert.equal(STATE_COOKIE, "folio_lti_state");
  const first = "state-aaaaaaaaaaaaaaaa", second = "state-bbbbbbbbbbbbbbbb";
  await signState(secret, first, state, NOW);
  const latest = await signState(secret, second, { ...state, nonce: "nonce-bbbbbbbbbbbbbbbb" }, NOW);
  // The browser now holds only the second cookie: the first launch cannot use it.
  assert.equal(await readState(secret, latest, first, NOW), null);
  assert.equal((await readState(secret, latest, second, NOW))?.nonce, "nonce-bbbbbbbbbbbbbbbb");
});

test("state and nonce values are long, random and URL-safe", () => {
  const values = new Set(Array.from({ length: 50 }, newLtiToken));
  assert.equal(values.size, 50);
  for (const value of values) assert.ok(isLtiToken(value) && value.length >= 24);
  assert.equal(isLtiToken("short"), false);
  assert.equal(isLtiToken("has spaces and ; symbols!"), false);
});

test("LTI is off unless a state secret of at least 32 characters is set", () => {
  assert.equal(ltiSecret({}), null);
  assert.equal(ltiSecret({ LTI_STATE_SECRET: "too-short" }), null);
  assert.equal(ltiSecret({ LTI_STATE_SECRET: "x".repeat(32) })?.length, 32);
});

test("the authentication request carries the OIDC parameters and only goes to HTTPS", () => {
  const url = new URL(authRedirect(platform, { redirectUri: "https://folio.example/api/v1/lti/launch", loginHint: "user 42", messageHint: "hint&x=1", state: "S", nonce: "N" })!);
  assert.equal(url.origin + url.pathname, platform.auth_url);
  assert.deepEqual(Object.fromEntries(url.searchParams), {
    scope: "openid", response_type: "id_token", response_mode: "form_post", prompt: "none", client_id: "folio-client-1",
    redirect_uri: "https://folio.example/api/v1/lti/launch", login_hint: "user 42", state: "S", nonce: "N", lti_message_hint: "hint&x=1",
  });
  assert.equal(authRedirect({ ...platform, auth_url: "http://lms.example.edu/auth" }, { redirectUri: "r", loginHint: "h", state: "S", nonce: "N" }), null);
  assert.equal(authRedirect({ ...platform, auth_url: "javascript:alert(1)" }, { redirectUri: "r", loginHint: "h", state: "S", nonce: "N" }), null);
  assert.equal(platformJwksUrl({ jwks_url: "http://169.254.169.254/keys" }), null);
  assert.equal(platformJwksUrl(platform)?.href, platform.jwks_url);
});

test("login initiation parameters are required and size-limited", () => {
  const params = (extra: Record<string, string> = {}) => new URLSearchParams({ iss: platform.issuer, login_hint: "42", target_link_uri: "https://folio.example/api/v1/lti/launch", ...extra });
  assert.deepEqual(parseLoginRequest(params({ client_id: "folio-client-1", lti_message_hint: "m", lti_deployment_id: "deploy-7" })), {
    issuer: platform.issuer, loginHint: "42", targetLinkUri: "https://folio.example/api/v1/lti/launch", clientId: "folio-client-1", messageHint: "m", deploymentId: "deploy-7",
  });
  assert.deepEqual(parseLoginRequest(params())?.clientId, null);
  assert.equal(parseLoginRequest(new URLSearchParams({ iss: platform.issuer })), null);
  assert.equal(parseLoginRequest(params({ login_hint: "x".repeat(2001) })), null);
  assert.equal(parseLoginRequest(params({ client_id: "x".repeat(201) })), null);
  assert.equal(parseLoginRequest(params({ lti_message_hint: "x".repeat(4001) })), null);
});

test("a launch can only lead to the linked course's join page or to Today", () => {
  assert.equal(launchDestination("ABCD2345"), "/join/ABCD2345");
  assert.equal(launchDestination(null), "/today");
  assert.equal(launchDestination("../admin"), "/today");
  assert.equal(launchDestination("//evil.example"), "/today");
  assert.equal(launchDestination("abcd2345"), "/today");
});

test("the target link must be on this deployment's own origin", () => {
  const origins = ["https://folio.example", undefined, "not a url"];
  assert.equal(sameOrigin("https://folio.example/api/v1/lti/launch", origins), true);
  assert.equal(sameOrigin("https://folio.example.evil.test/launch", origins), false);
  assert.equal(sameOrigin("http://folio.example/launch", origins), false);
  assert.equal(sameOrigin("/relative", origins), false);
});
