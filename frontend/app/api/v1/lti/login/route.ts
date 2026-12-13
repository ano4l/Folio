import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/server/supabase";
import { isMissingRelation } from "@/lib/server/courses";
import {
  authRedirect, ltiSecret, newLtiToken, parseLoginRequest, sameOrigin, signState, STATE_COOKIE, stateCookieOptions,
  type LtiPlatform,
} from "@/lib/server/lti";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PLATFORM_COLUMNS = "issuer,client_id,auth_url,jwks_url,deployment_id,course_id";
const MAX_BODY_CHARS = 16_000;

/** A page with no detail: an LMS user cannot act on the reason and an attacker should not see it. */
function plain(status: number, message: string) {
  return new Response(message, {
    status,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" },
  });
}
const notFound = () => plain(404, "Not found.");
const refused = () => plain(400, "This launch could not be started.");

/**
 * OIDC third-party initiated login. The LMS sends the browser here first;
 * Folio checks the issuer and client against a registered platform, remembers
 * a state and nonce in a signed cookie, and sends the browser back to the LMS
 * to authenticate. Nobody is signed in to Folio by this.
 */
async function login(request: NextRequest, params: URLSearchParams) {
  const secret = ltiSecret();
  if (!secret) return notFound();
  const wanted = parseLoginRequest(params);
  if (!wanted) return refused();

  let query = supabaseAdmin().from("lti_platforms").select(PLATFORM_COLUMNS).eq("issuer", wanted.issuer);
  if (wanted.clientId) query = query.eq("client_id", wanted.clientId);
  const { data, error } = await query.limit(2);
  if (error) {
    if (isMissingRelation(error.code)) return notFound();
    console.error("LTI login could not read platforms", error.code);
    return plain(503, "The service is temporarily unavailable.");
  }
  // Without a client id the issuer must identify exactly one registration.
  if (!data || data.length !== 1) return refused();
  const platform = data[0] as LtiPlatform;
  if (wanted.deploymentId && wanted.deploymentId !== platform.deployment_id) return refused();

  const origin = request.nextUrl.origin, configured = process.env.NEXT_PUBLIC_APP_URL;
  if (!sameOrigin(wanted.targetLinkUri, [origin, configured])) return refused();
  // The platform must have this exact address registered as a redirect URI.
  const base = sameOrigin(wanted.targetLinkUri, [configured]) ? new URL(configured!).origin : origin;
  const state = newLtiToken(), nonce = newLtiToken();
  const destination = authRedirect(platform, {
    redirectUri: `${base}/api/v1/lti/launch`, loginHint: wanted.loginHint, messageHint: wanted.messageHint, state, nonce,
  });
  if (!destination) return refused();

  const response = NextResponse.redirect(destination, 302);
  response.headers.set("Cache-Control", "no-store");
  // A fixed name: a repeated request replaces this cookie instead of adding one.
  response.cookies.set(
    STATE_COOKIE,
    await signState(secret, state, { issuer: platform.issuer, clientId: platform.client_id, nonce }),
    stateCookieOptions(),
  );
  return response;
}

export async function GET(request: NextRequest) {
  try { return await login(request, request.nextUrl.searchParams); }
  catch (error) {
    console.error("LTI login failed", error instanceof Error ? error.message : "unknown error");
    return refused();
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.text();
    if (body.length > MAX_BODY_CHARS) return refused();
    return await login(request, new URLSearchParams(body));
  } catch (error) {
    console.error("LTI login failed", error instanceof Error ? error.message : "unknown error");
    return refused();
  }
}
