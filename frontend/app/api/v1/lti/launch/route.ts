import { NextRequest, NextResponse } from "next/server";
import { createRemoteJWKSet } from "jose";
import type { JWTVerifyGetKey } from "jose";
import { supabaseAdmin } from "@/lib/server/supabase";
import { isMissingRelation } from "@/lib/server/courses";
import {
  isLtiToken, launchDestination, ltiSecret, platformJwksUrl, readState, STATE_COOKIE, stateCookieOptions, verifyLaunch,
  type LtiPlatform,
} from "@/lib/server/lti";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PLATFORM_COLUMNS = "issuer,client_id,auth_url,jwks_url,deployment_id,course_id";
const MAX_BODY_CHARS = 64_000;

function plain(status: number, message: string) {
  return new Response(message, {
    status,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" },
  });
}
/** Every rejected launch looks the same from outside. The reason goes to the server log. */
function rejected(status: 400 | 401, reason: string) {
  console.warn("LTI launch rejected", reason);
  return plain(status, "This launch could not be verified.");
}

/** The launch may be fine; Folio could not check it. Not the caller's fault, so not a 4xx. */
function unavailable(reason: string) {
  console.error("LTI launch could not be checked", reason);
  return plain(503, "The service is temporarily unavailable. Try the launch again.");
}

// A platform's keys are fetched once and reused while this instance lives.
const keySets = new Map<string, JWTVerifyGetKey>();
function platformKeys(platform: LtiPlatform): JWTVerifyGetKey | null {
  const url = platformJwksUrl(platform);
  if (!url) return null;
  let keys = keySets.get(url.href);
  if (!keys) {
    keys = createRemoteJWKSet(url, { timeoutDuration: 5_000, cooldownDuration: 30_000 });
    keySets.set(url.href, keys);
  }
  return keys;
}

/**
 * The LMS posts the signed launch here. A valid launch does not sign anyone
 * in and does not create an account: it only redirects to the join page of
 * the course linked to that platform, or to Today when none is linked.
 */
export async function POST(request: NextRequest) {
  try {
    const secret = ltiSecret();
    if (!secret) return plain(404, "Not found.");
    const body = await request.text();
    if (body.length > MAX_BODY_CHARS) return rejected(400, "body too large");
    const form = new URLSearchParams(body);
    const state = form.get("state"), idToken = form.get("id_token");
    if (!isLtiToken(state) || !idToken) return rejected(400, "missing state or token");

    const expected = await readState(secret, request.cookies.get(STATE_COOKIE)?.value, state);
    if (!expected) return rejected(401, "state cookie missing, expired or forged");

    const supabase = supabaseAdmin();
    const { data: platform, error } = await supabase.from("lti_platforms").select(PLATFORM_COLUMNS)
      .eq("issuer", expected.issuer).eq("client_id", expected.clientId).maybeSingle();
    if (error) return isMissingRelation(error.code) ? plain(404, "Not found.") : unavailable(`platform lookup failed (${error.code})`);
    if (!platform) return rejected(401, "platform no longer registered");
    const keys = platformKeys(platform as LtiPlatform);
    if (!keys) return rejected(401, "platform key set is not HTTPS");

    const launch = await verifyLaunch(idToken, { platform: platform as LtiPlatform, nonce: expected.nonce, keys });
    if (!launch.ok) return rejected(401, launch.reason);

    let joinCode: unknown = null;
    if (platform.course_id) {
      const course = await supabase.from("shared_courses").select("join_code").eq("id", platform.course_id).maybeSingle();
      // Better to ask for a retry than to open the wrong page.
      if (course.error) return unavailable(`course lookup failed (${course.error.code})`);
      joinCode = course.data?.join_code;
    }
    // 303: the browser follows with GET, so the token is not posted onward.
    // The location is a path on this same site, never a URL taken from input.
    const response = new NextResponse(null, {
      status: 303,
      headers: { Location: launchDestination(joinCode), "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" },
    });
    response.cookies.set(STATE_COOKIE, "", stateCookieOptions(0)); // One use only.
    return response;
  } catch (error) {
    console.error("LTI launch failed", error instanceof Error ? error.message : "unknown error");
    return plain(400, "This launch could not be verified.");
  }
}
