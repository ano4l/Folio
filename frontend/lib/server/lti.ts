import { randomBytes } from "node:crypto";
import { jwtVerify, SignJWT } from "jose";
import type { JWTPayload, JWTVerifyGetKey } from "jose";

/**
 * LTI 1.3 resource-link launch, deliberately limited. A valid launch proves
 * only that a registered LMS sent the browser here. It never signs anyone in
 * and never creates an account: it chooses which Folio page to open.
 */

export type LtiPlatform = {
  issuer: string;
  client_id: string;
  auth_url: string;
  jwks_url: string;
  deployment_id: string;
  course_id: string | null;
};

const CLAIM = "https://purl.imsglobal.org/spec/lti/claim/";
/** Asymmetric signatures only: an LMS never shares a secret with Folio. */
export const LTI_ALGORITHMS = ["RS256", "RS384", "RS512", "PS256", "PS384", "PS512", "ES256", "ES384", "ES512"];
export const STATE_TTL_SECONDS = 600;
const STATE_AUDIENCE = "folio-lti-state";
const TOKEN = /^[A-Za-z0-9_-]{16,64}$/;

/** The key that signs the state cookie, or null when LTI is not configured. */
export function ltiSecret(env: Record<string, string | undefined> = process.env): Uint8Array | null {
  const value = env.LTI_STATE_SECRET?.trim();
  return value && value.length >= 32 ? new TextEncoder().encode(value) : null;
}

/** An unguessable value for `state` and `nonce`. */
export const newLtiToken = () => randomBytes(18).toString("base64url");
export const isLtiToken = (value: unknown): value is string => typeof value === "string" && TOKEN.test(value);
/**
 * One fixed cookie name. Login initiation needs no session, so a cookie named
 * after each state would let any page that can make a browser request it pile
 * up cookies until the browser evicts others, the session cookie included.
 * With one name a new login overwrites the last. The signed value still binds
 * the state and nonce, so a launch only succeeds for the login that set it;
 * the cost is that of two launches started at once, only the later completes.
 */
export const STATE_COOKIE = "folio_lti_state";

/**
 * Options for the state cookie. LMS launches are cross-site POSTs, hence
 * SameSite=None. Inside an LMS frame this is a third-party cookie, which many
 * browsers refuse, so the tool must be set to open in a new window.
 */
export const stateCookieOptions = (maxAge = STATE_TTL_SECONDS) =>
  ({ httpOnly: true, secure: true, sameSite: "none", path: "/api/v1/lti", maxAge }) as const;

export type LtiState = { issuer: string; clientId: string; nonce: string };

/** A signed, short-lived record of the login this browser started. */
export function signState(secret: Uint8Array, state: string, value: LtiState, now = Date.now()): Promise<string> {
  const issuedAt = Math.floor(now / 1000);
  return new SignJWT({ st: state, pi: value.issuer, ci: value.clientId, nonce: value.nonce })
    .setProtectedHeader({ alg: "HS256" })
    .setAudience(STATE_AUDIENCE)
    .setIssuedAt(issuedAt)
    .setExpirationTime(issuedAt + STATE_TTL_SECONDS)
    .sign(secret);
}

/** The login a state cookie records, or null if it is forged, expired or for another state. */
export async function readState(secret: Uint8Array, cookie: string | undefined, state: unknown, now = Date.now()): Promise<LtiState | null> {
  if (!cookie || cookie.length > 4096 || !isLtiToken(state)) return null;
  try {
    const { payload } = await jwtVerify(cookie, secret, {
      algorithms: ["HS256"], audience: STATE_AUDIENCE, currentDate: new Date(now), requiredClaims: ["exp"],
    });
    if (payload.st !== state || typeof payload.pi !== "string" || typeof payload.ci !== "string" || !isLtiToken(payload.nonce)) return null;
    return { issuer: payload.pi, clientId: payload.ci, nonce: payload.nonce };
  } catch { return null; }
}

const httpsUrl = (value: string) => {
  try {
    const url = new URL(value);
    return url.protocol === "https:" ? url : null;
  } catch { return null; }
};

/** The platform's key set address, only when it is a well-formed HTTPS URL. */
export const platformJwksUrl = (platform: Pick<LtiPlatform, "jwks_url">) => httpsUrl(platform.jwks_url);

/**
 * Where to send the browser for the OIDC authentication request, or null when
 * the registered endpoint is not HTTPS.
 */
export function authRedirect(platform: LtiPlatform, request: {
  redirectUri: string; loginHint: string; messageHint?: string | null; state: string; nonce: string;
}): string | null {
  const url = httpsUrl(platform.auth_url);
  if (!url) return null;
  const set = (name: string, value: string) => url.searchParams.set(name, value);
  set("scope", "openid");
  set("response_type", "id_token");
  set("response_mode", "form_post");
  set("prompt", "none");
  set("client_id", platform.client_id);
  set("redirect_uri", request.redirectUri);
  set("login_hint", request.loginHint);
  set("state", request.state);
  set("nonce", request.nonce);
  if (request.messageHint) set("lti_message_hint", request.messageHint);
  return url.toString();
}

export type LaunchCheck = { ok: true; payload: JWTPayload } | { ok: false; reason: string };

/**
 * Verifies an LTI 1.3 launch token: signature against the platform's keys,
 * issuer, audience, expiry, nonce, deployment, message type and LTI version.
 * The reason for a failure is for server logs only and is never shown.
 */
export async function verifyLaunch(idToken: unknown, expected: {
  platform: Pick<LtiPlatform, "issuer" | "client_id" | "deployment_id">; nonce: string; keys: JWTVerifyGetKey; now?: number;
}): Promise<LaunchCheck> {
  if (typeof idToken !== "string" || !idToken || idToken.length > 16_000) return { ok: false, reason: "malformed" };
  let payload: JWTPayload;
  try {
    ({ payload } = await jwtVerify(idToken, expected.keys, {
      algorithms: LTI_ALGORITHMS,
      issuer: expected.platform.issuer,
      audience: expected.platform.client_id,
      requiredClaims: ["exp", "iat", "nonce"],
      clockTolerance: 30,
      currentDate: new Date(expected.now ?? Date.now()),
    }));
  } catch (error) {
    const code = (error as { code?: unknown } | null)?.code;
    return { ok: false, reason: typeof code === "string" ? code : "unverified" };
  }
  const audiences = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  // With several audiences the authorised party must be this tool.
  if (payload.azp !== undefined ? payload.azp !== expected.platform.client_id : audiences.length > 1) return { ok: false, reason: "azp" };
  if (!expected.nonce || payload.nonce !== expected.nonce) return { ok: false, reason: "nonce" };
  if (payload[`${CLAIM}deployment_id`] !== expected.platform.deployment_id) return { ok: false, reason: "deployment" };
  if (payload[`${CLAIM}message_type`] !== "LtiResourceLinkRequest") return { ok: false, reason: "message_type" };
  if (payload[`${CLAIM}version`] !== "1.3.0") return { ok: false, reason: "version" };
  return { ok: true, payload };
}

/** The only places a launch may lead. The join code is checked before it enters a path. */
export function launchDestination(joinCode: unknown): string {
  return typeof joinCode === "string" && /^[A-HJKMNP-Z2-9]{8}$/.test(joinCode) ? `/join/${joinCode}` : "/today";
}

export type LoginRequest = {
  issuer: string; loginHint: string; targetLinkUri: string; clientId: string | null; messageHint: string | null; deploymentId: string | null;
};

/** The OIDC third-party login parameters, size-limited. Null when any is missing or too long. */
export function parseLoginRequest(params: URLSearchParams): LoginRequest | null {
  const field = (name: string, max: number) => {
    const value = params.get(name);
    return value !== null && value.length <= max ? value : null;
  };
  const optional = (name: string, max: number) => (params.has(name) ? field(name, max) : "");
  const issuer = field("iss", 500), loginHint = field("login_hint", 2000), targetLinkUri = field("target_link_uri", 2000);
  const clientId = optional("client_id", 200), messageHint = optional("lti_message_hint", 4000), deploymentId = optional("lti_deployment_id", 200);
  if (!issuer || !loginHint || !targetLinkUri || clientId === null || messageHint === null || deploymentId === null) return null;
  return { issuer, loginHint, targetLinkUri, clientId: clientId || null, messageHint: messageHint || null, deploymentId: deploymentId || null };
}

/** True when the URL belongs to one of this deployment's own origins. */
export function sameOrigin(value: string, origins: Array<string | null | undefined>): boolean {
  try {
    const origin = new URL(value).origin;
    return origins.some(candidate => {
      try { return !!candidate && new URL(candidate).origin === origin; } catch { return false; }
    });
  } catch { return false; }
}
