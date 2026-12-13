import test from "node:test";
import assert from "node:assert/strict";
import {
  autoDownloads,
  cacheKey,
  courseDownloadSummary,
  EXPLAIN_LANGUAGES,
  formatMB,
  isBetaLanguage,
  listeningQueue,
  normalizeLanguage,
  policyLine,
  readerStartMode,
  shouldLoadOriginal,
  showThumbnails,
  sniffKind,
  speechText,
} from "./access.ts";
import type { Card, Lesson, Space, VaultDocument } from "./models.ts";

const space: Space = { id: "s1", name: "Maths", documentIds: ["d1", "d2"], createdAt: "2026-01-01" };
const doc = (id: string, summary: string, status = "Ready"): VaultDocument => ({
  id, title: `Doc ${id}`, type: "Notes", date: "", pages: 1, status, confidence: 1, summary, entities: [],
});
const lesson = (id: string, spaceId: string, at: string): Lesson => ({
  id, spaceId, conceptId: "c", title: `Lesson ${id}`, text: "## Limits\nA limit is **a value** [SOURCE:1].", createdAt: at,
});
const card = (id: string, spaceId: string): Card => ({
  id, spaceId, front: "What is a limit?", back: "A value approached.", documentId: "d1", documentTitle: "", sourcePage: 1,
  sourceExcerpt: "", dueAt: "", intervalDays: 0, reviews: 0,
});

test("low-data decisions", () => {
  assert.equal(showThumbnails(true), false);
  assert.equal(showThumbnails(false), true);
  assert.equal(showThumbnails(undefined), true);
  assert.equal(autoDownloads(true), false);
  assert.equal(readerStartMode(true), "text");
  assert.equal(readerStartMode(false), "original");
  assert.equal(shouldLoadOriginal(true, "original", false), false);
  assert.equal(shouldLoadOriginal(true, "original", true), true);
  assert.equal(shouldLoadOriginal(true, "text", true), false);
  assert.equal(shouldLoadOriginal(false, "original", false), true);
});

test("cache keys are stable and safe", () => {
  assert.equal(cacheKey("abc"), cacheKey("abc"));
  assert.equal(cacheKey("a/b c"), "/offline/doc/a%2Fb%20c");
  assert.notEqual(cacheKey("a"), cacheKey("b"));
});

test("size formatting", () => {
  assert.equal(formatMB(0), "0 MB");
  assert.equal(formatMB(NaN), "0 MB");
  assert.equal(formatMB(20_000), "<0.1 MB");
  assert.equal(formatMB(1_450_000), "1.4 MB");
  assert.equal(formatMB(12_600_000), "13 MB");
});

test("language whitelist", () => {
  assert.equal(EXPLAIN_LANGUAGES.length, 8);
  assert.equal(normalizeLanguage("isiZulu"), "isiZulu");
  assert.equal(normalizeLanguage("Klingon"), "English");
  assert.equal(normalizeLanguage(undefined), "English");
  assert.equal(isBetaLanguage("English"), false);
  assert.equal(isBetaLanguage("Shona"), true);
});

test("download summary and policy line", () => {
  const records = { d1: { bytes: 2_000_000, at: "x", spaceId: "s1" } };
  assert.deepEqual(courseDownloadSummary(records, ["d1", "d2"]), { saved: 1, total: 2, bytes: 2_000_000 });
  assert.equal(policyLine("open"), null);
  assert.match(policyLine("off") || "", /switched off/);
});

test("listening queue order: lessons, summaries, cards", () => {
  const queue = listeningQueue(
    space,
    [lesson("b", "s1", "2026-02-02"), lesson("a", "s1", "2026-02-01"), lesson("x", "other", "2026-01-01")],
    [doc("d1", "Summary one."), doc("d2", "Pending", "Scanning"), doc("d3", "Not in course")],
    [card("k1", "s1"), card("k2", "other")],
  );
  assert.deepEqual(queue.map((item) => item.id), ["lesson:a", "lesson:b", "summary:d1", "card:k1"]);
  const cardItem = queue[3];
  assert.equal(cardItem.segments.length, 2);
  assert.equal(cardItem.segments[0].text, "What is a limit?");
  assert.ok((cardItem.segments[0].pause || 0) > 0);
  assert.equal(cardItem.segments[1].text, "A value approached.");
});

test("speech text strips markdown and source markers", () => {
  const text = speechText("## Limits\nA limit is **a value** [SOURCE:1]. See [this](http://x).");
  assert.equal(text, "Limits A limit is a value . See this.");
});

test("saved files are recognised by their first bytes", () => {
  assert.equal(sniffKind(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d])), "pdf");
  assert.equal(sniffKind(new Uint8Array([0x89, 0x50, 0x4e, 0x47])), "image");
  assert.equal(sniffKind(new Uint8Array([0xff, 0xd8, 0xff, 0xe0])), "image");
  assert.equal(sniffKind(new Uint8Array([0x50, 0x4b, 0x03, 0x04])), "other");
  assert.equal(sniffKind(new Uint8Array([])), "other");
});
