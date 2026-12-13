import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
// @ts-ignore Node's native test runner needs the .ts extension.
import { dueSummary, extractMessages, hashMessageId, hashPhone, maskEmail, newLinkCode, parseCommand, replies, replyRequest, verifyHandshake, verifySignature, whatsappConfig } from "./whatsapp.ts";

const ENV = {
  WHATSAPP_VERIFY_TOKEN: "verify-me", WHATSAPP_APP_SECRET: "app-secret", WHATSAPP_TOKEN: "graph-token",
  WHATSAPP_PHONE_ID: "106540352242922", AUTH_OTP_PEPPER: "p".repeat(32),
};

test("the webhook is inert unless every WhatsApp value is set", () => {
  assert.deepEqual(whatsappConfig(ENV), { verifyToken: "verify-me", appSecret: "app-secret", token: "graph-token", phoneId: "106540352242922", hashKey: "p".repeat(32) });
  for (const name of Object.keys(ENV)) {
    assert.equal(whatsappConfig({ ...ENV, [name]: undefined }), null, `${name} missing`);
    assert.equal(whatsappConfig({ ...ENV, [name]: "  " }), null, `${name} blank`);
  }
  assert.equal(whatsappConfig({ ...ENV, WHATSAPP_PHONE_ID: "../me" }), null);
  assert.equal(whatsappConfig({}), null);
});

const sign = (body: string | Buffer, secret = "app-secret") => `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;

test("the signature is an HMAC over the exact raw body", () => {
  const body = Buffer.from('{"object":"whatsapp_business_account","entry":[],"note":"café \\u00e9"}', "utf8");
  assert.equal(verifySignature(body, sign(body), "app-secret"), true);
  assert.equal(verifySignature(body, sign(body).toUpperCase().replace("SHA256", "sha256"), "app-secret"), true);
  assert.equal(verifySignature(Buffer.concat([body, Buffer.from(" ")]), sign(body), "app-secret"), false, "body altered");
  assert.equal(verifySignature(body, sign(body, "other-secret"), "app-secret"), false, "signed with another secret");
  assert.equal(verifySignature(body, sign(body).slice(0, -2), "app-secret"), false, "truncated");
  assert.equal(verifySignature(body, sign(body).replace("sha256=", "sha1="), "app-secret"), false);
  assert.equal(verifySignature(body, sign(body).replace("sha256=", ""), "app-secret"), false);
  assert.equal(verifySignature(body, null, "app-secret"), false);
  assert.equal(verifySignature(body, "", "app-secret"), false);
  assert.equal(verifySignature(body, sign(body, ""), ""), false, "no secret configured");
});

test("the verification handshake echoes the challenge only for the right token", () => {
  const params = (extra: Record<string, string>) => new URLSearchParams({ "hub.mode": "subscribe", "hub.verify_token": "verify-me", "hub.challenge": "1158201444", ...extra });
  assert.equal(verifyHandshake(params({}), "verify-me"), "1158201444");
  assert.equal(verifyHandshake(params({ "hub.verify_token": "wrong" }), "verify-me"), null);
  assert.equal(verifyHandshake(params({ "hub.verify_token": "verify-me-and-more" }), "verify-me"), null);
  assert.equal(verifyHandshake(params({ "hub.mode": "unsubscribe" }), "verify-me"), null);
  assert.equal(verifyHandshake(params({ "hub.challenge": "<script>alert(1)</script>" }), "verify-me"), null);
  assert.equal(verifyHandshake(params({ "hub.verify_token": "" }), ""), null);
});

test("a phone number is stored as a keyed hash, the same however it is written", () => {
  const hash = hashPhone("27821234567", ENV.AUTH_OTP_PEPPER);
  assert.match(hash, /^[0-9a-f]{64}$/);
  assert.equal(hashPhone("+27 82 123 4567", ENV.AUTH_OTP_PEPPER), hash);
  assert.notEqual(hashPhone("27821234568", ENV.AUTH_OTP_PEPPER), hash);
  assert.notEqual(hashPhone("27821234567", "q".repeat(32)), hash, "useless without the server key");
  assert.doesNotMatch(hash, /27821234567/);
});

test("a message id is stored only as a keyed hash because the id contains the sender's number", () => {
  // Shaped like a real id: base64 that decodes to text including the number.
  const id = `wamid.${Buffer.from("\u0000\u000227821234567\u0015\u0002\u0000\u0012\u0018\u00123EB0C767D097B7C7B2A1").toString("base64")}`;
  assert.match(Buffer.from(id.slice(6), "base64").toString("latin1"), /27821234567/);
  const hash = hashMessageId(id, ENV.AUTH_OTP_PEPPER);
  assert.match(hash, /^[0-9a-f]{64}$/);
  assert.equal(hashMessageId(id, ENV.AUTH_OTP_PEPPER), hash, "the same delivery always gives the same hash");
  assert.notEqual(hashMessageId(`${id}x`, ENV.AUTH_OTP_PEPPER), hash);
  assert.notEqual(hashMessageId(id, "q".repeat(32)), hash);
  assert.notEqual(hash, hashPhone(id, ENV.AUTH_OTP_PEPPER), "message and phone hashes are separate");
  assert.ok(!hash.includes("27821234567") && !hash.includes(id));
});

test("the linked account is named by a masked email", () => {
  assert.equal(maskEmail("anotida@virtukey.co.za"), "a***@virtukey.co.za");
  assert.equal(maskEmail("x@example.com"), "x***@example.com");
  assert.equal(maskEmail(" Thandi.M@uni.ac.za "), "T***@uni.ac.za");
  for (const bad of ["", "no-at-sign", "@example.com", "name@", "two words@example.com", null, 42, `${"a".repeat(260)}@example.com`])
    assert.equal(maskEmail(bad), "");
  assert.equal(replies.linked("a***@virtukey.co.za"), "This number is now linked to the Folio account a***@virtukey.co.za. If that is not your account, send UNLINK now. Otherwise send DUE to see what is due, or any other text to save it to your Folio inbox.");
  assert.match(replies.linked(""), /^This number is now linked to a Folio account\. If that is not your account, send UNLINK now\./);
  assert.doesNotMatch(replies.linked("a***@virtukey.co.za"), /anotida/);
});

test("LINK and DUE are commands and anything else is a capture", () => {
  assert.deepEqual(parseCommand("LINK ABCD2345"), { kind: "link", code: "ABCD2345" });
  assert.deepEqual(parseCommand("  link: abcd-2345 "), { kind: "link", code: "ABCD2345" });
  assert.deepEqual(parseCommand("Link ABCD 2345"), { kind: "link", code: "ABCD2345" });
  assert.deepEqual(parseCommand("LINK ABCD234O"), { kind: "link", code: null }, "O is not in the alphabet");
  assert.deepEqual(parseCommand("LINK ABC"), { kind: "link", code: null });
  assert.deepEqual(parseCommand("link"), { kind: "link", code: null });
  assert.deepEqual(parseCommand("DUE"), { kind: "due" });
  assert.deepEqual(parseCommand(" due? "), { kind: "due" });
  assert.deepEqual(parseCommand("UNLINK"), { kind: "unlink" });
  assert.deepEqual(parseCommand(" unlink. "), { kind: "unlink" });
  assert.deepEqual(parseCommand("Unlink the two tables in question 3"), { kind: "capture", text: "Unlink the two tables in question 3" });
  assert.deepEqual(parseCommand("Due date for stats assignment is Friday"), { kind: "capture", text: "Due date for stats assignment is Friday" });
  assert.deepEqual(parseCommand("Link the lab report to chapter 4"), { kind: "capture", text: "Link the lab report to chapter 4" });
  assert.deepEqual(parseCommand("linked lists revision"), { kind: "capture", text: "linked lists revision" });
  assert.equal((parseCommand("x".repeat(5000)) as { text: string }).text.length, 2000);
  assert.deepEqual(parseCommand("   "), { kind: "empty" });
  assert.deepEqual(parseCommand(undefined), { kind: "empty" });
  assert.match(newLinkCode(), /^[A-HJKMNP-Z2-9]{8}$/);
});

const delivery = (messages: unknown[], phoneId = ENV.WHATSAPP_PHONE_ID, extra: Record<string, unknown> = {}) => ({
  object: "whatsapp_business_account",
  entry: [{ id: "1", changes: [{ field: "messages", value: { messaging_product: "whatsapp", metadata: { phone_number_id: phoneId }, messages, ...extra } }] }],
});

test("only text messages sent to this deployment's number are handled", () => {
  const text = (id: string, body: string, from = "27821234567") => ({ id, from, type: "text", text: { body } });
  assert.deepEqual(extractMessages(delivery([text("wamid.1", "DUE"), { id: "wamid.2", from: "27821234567", type: "image", image: { id: "x" } }, text("wamid.3", "note")]), ENV.WHATSAPP_PHONE_ID), [
    { id: "wamid.1", from: "27821234567", text: "DUE" },
    { id: "wamid.3", from: "27821234567", text: "note" },
  ]);
  assert.deepEqual(extractMessages(delivery([text("wamid.1", "DUE")], "999999999"), ENV.WHATSAPP_PHONE_ID), [], "another number's delivery");
  assert.deepEqual(extractMessages(delivery([], ENV.WHATSAPP_PHONE_ID, { statuses: [{ id: "wamid.1", status: "read" }], messages: undefined }), ENV.WHATSAPP_PHONE_ID), []);
  assert.deepEqual(extractMessages(delivery([text("wamid.1", "hi", "not-a-number"), { id: 5, from: "27821234567", type: "text", text: { body: "x" } }, text("wamid.2", 7 as never)]), ENV.WHATSAPP_PHONE_ID), []);
  assert.deepEqual(extractMessages({ object: "page", entry: [] }, ENV.WHATSAPP_PHONE_ID), []);
  for (const junk of [null, "text", 3, [], { entry: "x" }, { object: "whatsapp_business_account", entry: [null, { changes: [null, { value: 4 }] }] }])
    assert.deepEqual(extractMessages(junk, ENV.WHATSAPP_PHONE_ID), []);
  assert.equal(extractMessages(delivery(Array.from({ length: 50 }, (_, index) => text(`wamid.${index}`, "x"))), ENV.WHATSAPP_PHONE_ID).length, 20);
});

const NOW = Date.parse("2026-12-13T10:00:00Z");

test("DUE counts due cards and lists the next three unfinished deadlines", () => {
  const summary = dueSummary([
    { kind: "card", due_at: "2026-12-13T09:00:00Z" },
    { kind: "card", due_at: "2026-12-01T00:00:00Z" },
    { kind: "card", due_at: null },
    { kind: "card", due_at: "2026-12-20T00:00:00Z" },
    { kind: "card", due_at: "not a date" },
    { kind: "task", due: "2026-12-20", title: "Stats  assignment 2", completed: "false" },
    { kind: "task", due: "2026-12-13", title: "Submit lab report", completed: false },
    { kind: "task", due: "2026-12-15", title: "", completed: null },
    { kind: "task", due: "2027-01-10", title: "Exam: Databases" },
    { kind: "task", due: "2026-12-14", title: "Already done", completed: "true" },
    { kind: "task", due: "2026-12-01", title: "Missed reading" },
    { kind: "task", due: "someday", title: "No date" },
    { kind: "note", due: "2026-12-13", title: "Not a task" },
  ], NOW);
  assert.deepEqual(summary, {
    cardsDue: 3, overdue: 1, partial: false,
    deadlines: [
      { title: "Submit lab report", due: "2026-12-13" },
      { title: "Untitled task", due: "2026-12-15" },
      { title: "Stats assignment 2", due: "2026-12-20" },
    ],
  });
  assert.equal(replies.due(summary), "3 revision cards are due.\n1 task is overdue.\nNext deadlines:\n- 13 Dec 2026: Submit lab report\n- 15 Dec 2026: Untitled task\n- 20 Dec 2026: Stats assignment 2");
});

test("the DUE reply never overstates what was checked", () => {
  assert.equal(replies.due(dueSummary([], NOW)), "No revision cards are due.\nNo upcoming deadlines.");
  assert.equal(replies.due(dueSummary([{ kind: "card", due_at: null }], NOW)), "1 revision card is due.\nNo upcoming deadlines.");
  assert.match(replies.due(dueSummary([{ kind: "card", due_at: null }, { kind: "card", due_at: null }], NOW, true)), /^At least 2 revision cards are due\./);
  assert.match(replies.due(dueSummary([], NOW, true)), /not all of your cards could be checked/);
});

test("every reply is a short plain statement", () => {
  for (const text of [replies.howToLink(), replies.linked("a***@example.com"), replies.unlinked(), replies.linkFailed(), replies.captured(), replies.inboxFull(), replies.failed()]) {
    assert.ok(text.length > 20 && text.length < 260);
    assert.doesNotMatch(text, /!|\n/);
  }
  assert.match(replies.howToLink(), /send LINK followed by the code/);
});

test("replies go to the Graph API send endpoint for this number", () => {
  const request = replyRequest({ token: "graph-token", phoneId: "106540352242922" }, "27821234567", "Saved.");
  assert.equal(request.url, "https://graph.facebook.com/v23.0/106540352242922/messages");
  assert.equal(request.headers.Authorization, "Bearer graph-token");
  assert.deepEqual(JSON.parse(request.body), {
    messaging_product: "whatsapp", recipient_type: "individual", to: "27821234567", type: "text", text: { preview_url: false, body: "Saved." },
  });
  assert.match(replyRequest({ token: "t", phoneId: "1" }, "2", "x", "v25.0").url, /\/v25\.0\//);
  assert.match(replyRequest({ token: "t", phoneId: "1" }, "2", "x", "../../evil").url, /\/v23\.0\//);
});
