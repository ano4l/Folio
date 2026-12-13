import { createHmac, timingSafeEqual } from "node:crypto";
import { JOIN_ALPHABET, randomCode } from "./courses.ts";

/**
 * The inbound WhatsApp webhook: signature checking, command parsing and reply
 * text, with no network or database access. Folio only ever replies to a
 * message a person sent; it never starts a conversation.
 */

export type WhatsAppConfig = { verifyToken: string; appSecret: string; token: string; phoneId: string; hashKey: string };

/**
 * The webhook is inert unless all four WhatsApp values are set. Phone numbers
 * are stored only as a keyed hash; the key is the server's existing
 * AUTH_OTP_PEPPER, so without it the webhook stays off too.
 */
export function whatsappConfig(env: Record<string, string | undefined> = process.env): WhatsAppConfig | null {
  const verifyToken = env.WHATSAPP_VERIFY_TOKEN?.trim(), appSecret = env.WHATSAPP_APP_SECRET?.trim();
  const token = env.WHATSAPP_TOKEN?.trim(), phoneId = env.WHATSAPP_PHONE_ID?.trim(), hashKey = env.AUTH_OTP_PEPPER;
  if (!verifyToken || !appSecret || !token || !phoneId || !/^\d{5,25}$/.test(phoneId) || !hashKey || hashKey.length < 32) return null;
  return { verifyToken, appSecret, token, phoneId, hashKey };
}

function safeEqual(left: string, right: string) {
  const a = Buffer.from(left), b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Meta's `X-Hub-Signature-256` header: an HMAC-SHA256 of the raw body, compared in constant time. */
export function verifySignature(rawBody: Uint8Array | string, header: string | null | undefined, appSecret: string): boolean {
  if (!appSecret || typeof header !== "string") return false;
  const match = /^sha256=([0-9a-f]{64})$/i.exec(header.trim());
  if (!match) return false;
  const expected = createHmac("sha256", appSecret).update(rawBody).digest();
  const given = Buffer.from(match[1], "hex");
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** Meta's subscription handshake: the challenge to echo, or null when the token is wrong. */
export function verifyHandshake(params: URLSearchParams, verifyToken: string): string | null {
  const challenge = params.get("hub.challenge");
  if (params.get("hub.mode") !== "subscribe" || !challenge || !/^[\w.-]{1,200}$/.test(challenge)) return null;
  return verifyToken && safeEqual(params.get("hub.verify_token") || "", verifyToken) ? challenge : null;
}

/** A stable identifier for a phone number that does not reveal the number. */
export function hashPhone(phone: string, hashKey: string): string {
  return createHmac("sha256", hashKey).update(`folio-whatsapp:${phone.replace(/\D/g, "")}`).digest("hex");
}

/**
 * WhatsApp's message ids embed the sender's number, so the id itself is never
 * stored. This keyed hash is kept instead, only to recognise a redelivery.
 */
export function hashMessageId(messageId: string, hashKey: string): string {
  return createHmac("sha256", hashKey).update(`folio-whatsapp-message:${messageId}`).digest("hex");
}

/**
 * An email shown back to whoever sent a link code: the first character, then
 * asterisks, then the domain. Enough for the owner to recognise their own
 * account and for anyone else to see it is not theirs. Empty when unusable.
 */
export function maskEmail(email: unknown): string {
  if (typeof email !== "string") return "";
  const trimmed = email.trim(), at = trimmed.lastIndexOf("@");
  if (at < 1 || at === trimmed.length - 1 || /\s/.test(trimmed) || trimmed.length > 254) return "";
  return `${[...trimmed][0]}***${trimmed.slice(at)}`;
}

export const LINK_CODE_MINUTES = 10;
export const MAX_CAPTURE_CHARS = 2_000;
export const MAX_UNFILED_CAPTURES = 200;
export const newLinkCode = () => randomCode(8);

export type Command =
  | { kind: "link"; code: string | null }
  | { kind: "due" }
  | { kind: "unlink" }
  | { kind: "capture"; text: string }
  | { kind: "empty" };

/** `LINK <code>`, `DUE` and `UNLINK` are commands; any other text is something to keep. */
export function parseCommand(text: unknown): Command {
  if (typeof text !== "string") return { kind: "empty" };
  const trimmed = text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").trim();
  if (!trimmed) return { kind: "empty" };
  const link = /^link\b[\s:]*(.*)$/i.exec(trimmed);
  if (link) {
    const rest = link[1].trim(), code = rest.replace(/[\s-]/g, "").toUpperCase();
    // "LINK", "LINK <one word>" or eight characters typed in groups is an
    // attempt to link. A sentence that merely starts with "link" is a capture.
    if (!rest || !/\s/.test(rest) || /^[A-Z0-9]{8}$/.test(code))
      return { kind: "link", code: code.length === 8 && [...code].every(character => JOIN_ALPHABET.includes(character)) ? code : null };
  }
  if (/^due[.!?]?$/i.test(trimmed)) return { kind: "due" };
  if (/^unlink[.!]?$/i.test(trimmed)) return { kind: "unlink" };
  return { kind: "capture", text: trimmed.slice(0, MAX_CAPTURE_CHARS) };
}

export type InboundMessage = { id: string; from: string; text: string };

/**
 * The text messages in a webhook delivery that were sent to this deployment's
 * own number. Status updates, media and other message types are ignored.
 */
export function extractMessages(payload: unknown, phoneId: string, limit = 20): InboundMessage[] {
  const found: InboundMessage[] = [];
  const object = (value: unknown): Record<string, unknown> | null =>
    value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
  const array = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
  const root = object(payload);
  if (!root || root.object !== "whatsapp_business_account") return found;
  for (const entry of array(root.entry)) {
    for (const change of array(object(entry)?.changes)) {
      const value = object(object(change)?.value);
      if (!value || object(change)?.field !== "messages" || object(value.metadata)?.phone_number_id !== phoneId) continue;
      for (const item of array(value.messages)) {
        const message = object(item), body = object(message?.text)?.body;
        if (!message || message.type !== "text" || typeof body !== "string") continue;
        if (typeof message.from !== "string" || !/^\d{6,20}$/.test(message.from)) continue;
        if (typeof message.id !== "string" || !message.id || message.id.length > 200) continue;
        found.push({ id: message.id, from: message.from, text: body.slice(0, 4096) });
        if (found.length >= limit) return found;
      }
    }
  }
  return found;
}

export type DueRow = { kind?: unknown; due_at?: unknown; due?: unknown; title?: unknown; completed?: unknown };
export type DueSummary = { cardsDue: number; overdue: number; deadlines: { title: string; due: string }[]; partial: boolean };

/**
 * What is due, from a user's synced workspace records. A card is due when its
 * due time has passed or it has never been scheduled. Deadlines are the next
 * three unfinished tasks dated today or later (dates compared in UTC).
 */
export function dueSummary(rows: DueRow[], now = Date.now(), partial = false): DueSummary {
  const today = new Date(now).toISOString().slice(0, 10);
  let cardsDue = 0, overdue = 0;
  const upcoming: { title: string; due: string }[] = [];
  for (const row of rows) {
    if (row.kind === "card") {
      const time = typeof row.due_at === "string" && row.due_at ? Date.parse(row.due_at) : NaN;
      if (!row.due_at || (Number.isFinite(time) && time <= now)) cardsDue++;
    } else if (row.kind === "task") {
      if (row.completed === true || row.completed === "true") continue;
      if (typeof row.due !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(row.due)) continue;
      if (row.due < today) { overdue++; continue; }
      const title = typeof row.title === "string" ? row.title.replace(/\s+/g, " ").trim().slice(0, 80) : "";
      upcoming.push({ title: title || "Untitled task", due: row.due });
    }
  }
  upcoming.sort((a, b) => a.due.localeCompare(b.due) || a.title.localeCompare(b.title));
  return { cardsDue, overdue, deadlines: upcoming.slice(0, 3), partial };
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const shortDate = (date: string) => `${Number(date.slice(8, 10))} ${MONTHS[Number(date.slice(5, 7)) - 1] ?? ""} ${date.slice(0, 4)}`.trim();
const count = (value: number, one: string, many: string) => `${value} ${value === 1 ? one : many}`;

export const replies = {
  howToLink: () => "This number is not linked to a Folio account. In Folio, open Settings, choose Link WhatsApp, then send LINK followed by the code shown there.",
  // The account is named so that someone who was talked into sending another
  // person's code can see it is not their own account and undo it.
  linked: (maskedEmail: string) =>
    `This number is now linked to ${maskedEmail ? `the Folio account ${maskedEmail}` : "a Folio account"}. If that is not your account, send UNLINK now. Otherwise send DUE to see what is due, or any other text to save it to your Folio inbox.`,
  unlinked: () => "This number is no longer linked to a Folio account. Nothing more will be saved from it.",
  linkFailed: () => "That code is not valid or has expired. Create a new code in Folio Settings and send LINK followed by the new code.",
  captured: () => "Saved to your Folio inbox. You can file it the next time you open Folio.",
  inboxFull: () => "Your Folio inbox is full, so this was not saved. Open Folio and file or delete some captures first.",
  failed: () => "Folio could not do that just now. Nothing was saved. Try again in a few minutes.",
  due: (summary: DueSummary) => {
    const lines = [
      summary.cardsDue
        ? `${summary.partial ? "At least " : ""}${count(summary.cardsDue, "revision card is", "revision cards are")} due.`
        : summary.partial ? "No due revision cards were found, but not all of your cards could be checked." : "No revision cards are due.",
    ];
    if (summary.overdue) lines.push(`${count(summary.overdue, "task is", "tasks are")} overdue.`);
    if (summary.deadlines.length) {
      lines.push("Next deadlines:");
      summary.deadlines.forEach(deadline => lines.push(`- ${shortDate(deadline.due)}: ${deadline.title}`));
    } else lines.push("No upcoming deadlines.");
    return lines.join("\n");
  },
};

export const DEFAULT_GRAPH_VERSION = "v23.0";

/** The Graph API request that sends a plain text reply. The number is used once and not kept. */
export function replyRequest(config: Pick<WhatsAppConfig, "token" | "phoneId">, to: string, body: string, version = DEFAULT_GRAPH_VERSION) {
  const safeVersion = /^v\d{1,3}\.\d$/.test(version) ? version : DEFAULT_GRAPH_VERSION;
  return {
    url: `https://graph.facebook.com/${safeVersion}/${encodeURIComponent(config.phoneId)}/messages`,
    headers: { Authorization: `Bearer ${config.token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", recipient_type: "individual", to, type: "text", text: { preview_url: false, body: body.slice(0, 4000) } }),
  };
}
