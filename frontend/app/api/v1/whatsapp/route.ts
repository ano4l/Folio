import { NextRequest, NextResponse } from "next/server";
import { ApiError, jsonError, readJson, requireMutationHeader } from "@/lib/server/api";
import { currentUser } from "@/lib/server/auth";
import { supabaseAdmin } from "@/lib/server/supabase";
import { isMissingRelation, isUuid } from "@/lib/server/courses";
import {
  dueSummary, extractMessages, hashMessageId, hashPhone, LINK_CODE_MINUTES, maskEmail, MAX_UNFILED_CAPTURES, newLinkCode, parseCommand,
  replies, replyRequest, verifyHandshake, verifySignature, whatsappConfig,
  type DueRow, type InboundMessage, type WhatsAppConfig,
} from "@/lib/server/whatsapp";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const noStore = { "Cache-Control": "private, no-store" };
const MAX_WEBHOOK_BYTES = 256_000;
const PAGE = 1000;
type Supabase = ReturnType<typeof supabaseAdmin>;

function plain(status: number, body: string) {
  return new Response(body, {
    status,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" },
  });
}
/** Unless every WhatsApp value is configured, this address does not exist. */
const off = () => NextResponse.json({ message: "WhatsApp is not set up on this server.", code: "WHATSAPP_UNAVAILABLE" }, { status: 404, headers: noStore });
const notMigrated = () => NextResponse.json({ message: "WhatsApp is not set up on this server yet.", code: "WHATSAPP_UNAVAILABLE" }, { status: 503, headers: noStore });

class Unavailable extends Error {}
function rows<T>(result: { data: T; error: { code?: string } | null }, action: string): T {
  if (result.error) {
    if (isMissingRelation(result.error.code)) throw new Unavailable();
    throw new Error(`Unable to ${action}: ${result.error.code}`);
  }
  return result.data;
}
function fail(error: unknown) {
  if (error instanceof Unavailable) return notMigrated();
  const response = jsonError(error);
  response.headers.set("Cache-Control", noStore["Cache-Control"]);
  return response;
}

/** The number students message, for display only. Optional. */
function displayNumber() {
  const value = process.env.WHATSAPP_DISPLAY_NUMBER?.trim();
  return value && /^\+?[\d ]{6,24}$/.test(value) ? value : null;
}

// ------------------------------------------------------------------ GET
// With `hub.mode`: Meta's verification handshake (no session).
// Without: the signed-in user's link status and unfiled captures.
export async function GET(request: NextRequest) {
  const config = whatsappConfig();
  if (!config) return off();
  const params = request.nextUrl.searchParams;
  if (params.has("hub.mode") || params.has("hub.challenge") || params.has("hub.verify_token")) {
    const challenge = verifyHandshake(params, config.verifyToken);
    return challenge ? plain(200, challenge) : plain(403, "Forbidden");
  }
  try {
    const user = await currentUser(request), supabase = supabaseAdmin();
    const link = rows(await supabase.from("whatsapp_links").select("phone_hash,verified_at").eq("user_id", user.id).maybeSingle(), "load the WhatsApp link");
    const captures = rows(await supabase.from("whatsapp_captures").select("id,text,received_at")
      .eq("user_id", user.id).eq("filed", false).order("received_at", { ascending: false }).limit(100), "load captures") || [];
    return NextResponse.json({
      linked: Boolean(link?.phone_hash && link.verified_at),
      number: displayNumber(),
      captures: captures.map(capture => ({ id: capture.id, text: capture.text, receivedAt: capture.received_at })),
    }, { headers: noStore });
  } catch (error) { return fail(error); }
}

// ----------------------------------------------------------------- POST
// With `X-Hub-Signature-256`: a delivery from Meta, verified by its HMAC.
// Without: an action from the signed-in web app (link, unlink, filed).
export async function POST(request: NextRequest) {
  const config = whatsappConfig();
  if (!config) return off();
  if (request.headers.has("x-hub-signature-256")) return webhook(request, config);
  try {
    requireMutationHeader(request);
    const user = await currentUser(request);
    const body = await readJson<{ action?: unknown; ids?: unknown }>(request);
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new ApiError(400, "Invalid WhatsApp request");
    const supabase = supabaseAdmin();

    if (body.action === "link") {
      const expiresAt = new Date(Date.now() + LINK_CODE_MINUTES * 60_000).toISOString();
      for (let attempt = 0; attempt < 5; attempt++) {
        const code = newLinkCode();
        // Only the code changes: a number that is already linked stays linked
        // until the new code is confirmed from a phone.
        const saved = await supabase.from("whatsapp_links")
          .upsert({ user_id: user.id, code, code_expires_at: expiresAt }, { onConflict: "user_id" });
        if (saved.error?.code === "23505") continue; // Another user holds that code: draw another.
        rows(saved, "create a link code");
        return NextResponse.json({ code, expiresInSeconds: LINK_CODE_MINUTES * 60, number: displayNumber() }, { headers: noStore });
      }
      throw new Error("Unable to create a link code: no free code");
    }

    if (body.action === "unlink") {
      rows(await supabase.from("whatsapp_links").delete().eq("user_id", user.id), "remove the WhatsApp link");
      return NextResponse.json({ linked: false }, { headers: noStore });
    }

    if (body.action === "filed") {
      if (!Array.isArray(body.ids) || !body.ids.length || body.ids.length > 100 || !body.ids.every(isUuid))
        throw new ApiError(400, "Choose between 1 and 100 captures");
      // Scoped to the caller: another user's capture ids match nothing.
      const updated = rows(await supabase.from("whatsapp_captures").update({ filed: true })
        .eq("user_id", user.id).eq("filed", false).in("id", [...new Set(body.ids as string[])]).select("id"), "file captures") || [];
      return NextResponse.json({ filed: updated.length }, { headers: noStore });
    }

    throw new ApiError(400, "Unknown WhatsApp action");
  } catch (error) { return fail(error); }
}

// Other methods: not found while WhatsApp is off, not allowed once it is on.
const unsupported = () => (whatsappConfig() ? plain(405, "Method not allowed") : off());
export function PUT() { return unsupported(); }
export function PATCH() { return unsupported(); }
export function DELETE() { return unsupported(); }

// -------------------------------------------------------------- webhook

async function webhook(request: NextRequest, config: WhatsAppConfig) {
  if (Number(request.headers.get("content-length")) > MAX_WEBHOOK_BYTES) return plain(413, "Too large");
  let raw: Buffer;
  try { raw = Buffer.from(await request.arrayBuffer()); } catch { return plain(400, "Bad request"); }
  if (raw.length > MAX_WEBHOOK_BYTES) return plain(413, "Too large");
  // The signature covers the exact bytes received, so check before parsing.
  if (!verifySignature(raw, request.headers.get("x-hub-signature-256"), config.appSecret)) return plain(401, "Unauthorized");
  let payload: unknown;
  try { payload = JSON.parse(raw.toString("utf8")); } catch { return plain(400, "Bad request"); }

  const messages = extractMessages(payload, config.phoneId);
  if (messages.length) {
    let supabase: Supabase | null = null;
    try { supabase = supabaseAdmin(); } catch { /* Reported to each sender below. */ }
    for (const message of messages) {
      let reply: string | null;
      try {
        if (!supabase) throw new Error("database is not configured");
        reply = await handle(supabase, config, message);
      } catch (error) {
        // Never log the sender's number or what they wrote.
        console.error("WhatsApp message could not be handled", error instanceof Error ? error.message : "unknown error");
        reply = replies.failed();
      }
      if (reply) await send(config, message.from, reply);
    }
  }
  // Always acknowledge a verified delivery, or Meta redelivers it for days.
  return plain(200, "OK");
}

async function handle(supabase: Supabase, config: WhatsAppConfig, message: InboundMessage): Promise<string | null> {
  const command = parseCommand(message.text);
  if (command.kind === "empty") return null;
  const phoneHash = hashPhone(message.from, config.hashKey);

  if (command.kind === "link") {
    if (!command.code) return replies.linkFailed();
    // One database transaction checks the code, releases the number from any
    // account it was linked to and links it to the new one. If any step
    // fails, none of them happen and the previous link is left as it was.
    const accountId: unknown = rows(await supabase.rpc("whatsapp_link_number", { p_code: command.code, p_phone_hash: phoneHash }), "link the number");
    if (typeof accountId !== "string" || !accountId) return replies.linkFailed();
    const account = await supabase.from("app_users").select("email").eq("id", accountId).maybeSingle();
    return replies.linked(account.error ? "" : maskEmail(account.data?.email));
  }

  if (command.kind === "unlink") {
    const released = rows(await supabase.from("whatsapp_links").update({ phone_hash: null, verified_at: null })
      .eq("phone_hash", phoneHash).select("user_id"), "unlink the number") || [];
    return released.length ? replies.unlinked() : replies.howToLink();
  }

  const link = rows(await supabase.from("whatsapp_links").select("user_id")
    .eq("phone_hash", phoneHash).not("verified_at", "is", null).maybeSingle(), "look up the number");
  if (!link) return replies.howToLink();
  const userId = String(link.user_id);

  if (command.kind === "due") {
    const { items, partial } = await dueRows(supabase, userId);
    return replies.due(dueSummary(items, Date.now(), partial));
  }

  const unfiled = await supabase.from("whatsapp_captures").select("id", { count: "exact", head: true }).eq("user_id", userId).eq("filed", false);
  rows(unfiled, "count captures");
  if ((unfiled.count ?? 0) >= MAX_UNFILED_CAPTURES) return replies.inboxFull();
  // A redelivered message is saved once. WhatsApp's message id contains the
  // sender's number, so only a keyed hash of it is stored.
  rows(await supabase.from("whatsapp_captures").upsert(
    { user_id: userId, text: command.text, message_hash: hashMessageId(message.id, config.hashKey) },
    { onConflict: "message_hash", ignoreDuplicates: true },
  ), "save the capture");
  return replies.captured();
}

/** The user's synced cards and tasks, reduced to the fields DUE needs. */
async function dueRows(supabase: Supabase, userId: string): Promise<{ items: DueRow[]; partial: boolean }> {
  const items: DueRow[] = [];
  let total = Infinity;
  for (let page = 0; page < 5 && items.length < total; page++) {
    const result = await supabase.from("workspace_items")
      .select("kind,due_at:data->>dueAt,due:data->>due,title:data->>title,completed:data->>completed", { count: "exact" })
      .eq("user_id", userId).in("kind", ["card", "task"]).eq("deleted", false)
      .order("kind").order("id").range(items.length, items.length + PAGE - 1);
    const data = (rows(result, "read study data") || []) as unknown as DueRow[];
    total = result.count ?? (data.length === PAGE ? Infinity : items.length + data.length);
    if (!data.length) break;
    items.push(...data);
  }
  // If some rows could not be read the reply says "at least", never a wrong total.
  return { items, partial: items.length < total };
}

async function send(config: WhatsAppConfig, to: string, body: string) {
  const request = replyRequest(config, to, body, process.env.WHATSAPP_GRAPH_VERSION?.trim() || undefined);
  try {
    const response = await fetch(request.url, { method: "POST", headers: request.headers, body: request.body, signal: AbortSignal.timeout(8_000) });
    await response.body?.cancel().catch(() => undefined);
    // The response body can repeat the recipient's number, so only the status is logged.
    if (!response.ok) console.warn("WhatsApp reply was not accepted", response.status);
  } catch {
    console.warn("WhatsApp reply could not be sent");
  }
}
