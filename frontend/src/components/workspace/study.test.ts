import { test } from "node:test";
import assert from "node:assert/strict";
// @ts-ignore Node's native test runner uses explicit TypeScript extensions.
import { emptyWorkspace, type Card, type Quiz, type VaultDocument, type WorkspaceData } from "./models.ts";
// @ts-ignore Node's native test runner uses explicit TypeScript extensions.
import { extractTopics, mistakes, revisionPlan, scheduleCard, topicMastery, daysUntil } from "./study.ts";
// @ts-ignore Node's native test runner uses explicit TypeScript extensions.
import { applyRemote, entities, fingerprint, pending, reconcile, stable, type Shadow } from "./sync-core.ts";

const card = (extra: Partial<Card> = {}): Card => ({
  id: "c1",
  spaceId: "s1",
  front: "Front",
  back: "Back",
  documentId: "",
  documentTitle: "",
  sourcePage: null,
  sourceExcerpt: "",
  dueAt: "",
  intervalDays: 0,
  reviews: 0,
  ...extra,
});
const doc = (id: string, title: string, text: string): VaultDocument => ({
  id,
  title,
  type: "Lecture Notes",
  date: "2026-12-01",
  pages: 1,
  status: "Ready",
  confidence: 1,
  summary: "",
  entities: [],
  sourcePages: [{ page: 1, text }],
});
const quiz = (id: string, topic: string | undefined, answers: boolean[], createdAt: string): Quiz => ({
  id,
  documentId: "d1",
  spaceId: "s1",
  topic,
  createdAt,
  questions: answers.map((right, index) => ({
    prompt: `Q${index}`,
    options: ["a", "b", "c", "d"],
    correctIndex: 0,
    explanation: "",
    sourceDocumentId: "d1",
    sourceTitle: "Doc",
    sourceExcerpt: "",
    sourcePage: 1,
    selectedIndex: right ? 0 : 1,
  })),
});

test("a forgotten card returns in ten minutes and gets harder", () => {
  const now = new Date("2026-12-13T10:00:00Z");
  const next = scheduleCard(card({ intervalDays: 10, ease: 2.5, reviews: 4 }), 1, now);
  assert.equal(next.intervalDays, 0);
  assert.equal(next.dueAt, "2026-12-13T10:10:00.000Z");
  assert.equal(next.ease, 2.3);
  assert.equal(next.lapses, 1);
  assert.equal(next.reviews, 5);
});

test("good recall grows the gap by the card's ease and never past the cap", () => {
  const now = new Date("2026-12-13T10:00:00Z");
  assert.equal(scheduleCard(card(), 3, now).intervalDays, 1);
  assert.equal(scheduleCard(card({ intervalDays: 1 }), 3, now).intervalDays, 3);
  assert.equal(scheduleCard(card({ intervalDays: 10, ease: 2.5 }), 3, now).intervalDays, 25);
  assert.equal(scheduleCard(card({ intervalDays: 150, ease: 2.5 }), 4, now).intervalDays, 180);
  assert.equal(scheduleCard(card({ ease: 1.3 }), 1, now).ease, 1.3);
});

test("topics come from numbered and capitalised headings, without duplicates", () => {
  const topics = extractTopics([
    doc("d1", "Databases", "RELATIONAL DATABASES\nLecture 4 of Database Systems 2\n1. Normalisation\nSome body text that is a sentence.\nChapter 2: Transactions and joins\n1. Normalisation\nReferences"),
    doc("d2", "Scanned handout", "no headings here at all, just running text."),
  ]);
  assert.deepEqual(
    topics.map((topic) => topic.name),
    ["Relational databases", "Normalisation", "Transactions and joins", "Scanned handout"],
  );
  assert.equal(topics[1].page, 1);
});

test("topic mastery weights recent answers more and leaves unpractised topics empty", () => {
  const topics = [
    { name: "Normalisation", documentId: "d1", page: 1 },
    { name: "Joins", documentId: "d1", page: 2 },
  ];
  const result = topicMastery(topics, [
    quiz("q1", "Normalisation", [false, false], "2026-12-01T00:00:00Z"),
    quiz("q2", "normalisation", [true, true], "2026-12-10T00:00:00Z"),
  ]);
  assert.equal(result[0].answered, 4);
  assert.equal(result[0].correct, 2);
  assert.ok(result[0].score! > 50, "later correct answers should outweigh earlier misses");
  assert.equal(result[1].score, null);
  assert.equal(mistakes([quiz("q1", "Normalisation", [false, true], "2026-12-01T00:00:00Z")]).length, 1);
});

test("a revision plan sits between today and the exam", () => {
  const plan = revisionPlan("Databases", "2026-12-23", "2026-12-13");
  assert.deepEqual(
    plan.map((step) => step.due),
    ["2026-12-15", "2026-12-18", "2026-12-21"],
  );
  assert.deepEqual(revisionPlan("Databases", "2026-12-13", "2026-12-13"), []);
  assert.equal(daysUntil("2026-12-23", "2026-12-13"), 10);
});

const workspace = (extra: Partial<WorkspaceData> = {}): WorkspaceData => ({ ...emptyWorkspace(), ...extra });
const note = (id: string, title: string) => ({
  id,
  spaceId: "s1",
  title,
  text: "",
  documentId: "",
  documentTitle: "",
  sourcePage: null,
  createdAt: "2026-12-01T00:00:00Z",
});
const shadowOf = (data: WorkspaceData): Shadow =>
  Object.fromEntries([...entities(data)].map(([key, item]) => [key, fingerprint(item.data)]));

test("fingerprints ignore key order", () => {
  assert.equal(stable({ b: 1, a: [2, { d: 1, c: 2 }] }), stable({ a: [2, { c: 2, d: 1 }], b: 1 }));
  assert.equal(fingerprint({ a: 1, b: 2 }), fingerprint({ b: 2, a: 1 }));
  assert.notEqual(fingerprint({ a: 1 }), fingerprint({ a: 2 }));
});

test("only changed and removed records are queued for upload", () => {
  const before = workspace({ notes: [note("n1", "One"), note("n2", "Two")] });
  const shadow = shadowOf(before);
  assert.deepEqual(pending(before, shadow), { upserts: [], deletes: [] });
  const after = workspace({ notes: [note("n1", "One, edited")] });
  const { upserts, deletes } = pending(after, shadow);
  assert.deepEqual(upserts.map((item) => `${item.kind}:${item.id}`), ["note:n1"]);
  assert.deepEqual(deletes.map((item) => `${item.kind}:${item.id}`), ["note:n2"]);
  assert.equal(deletes[0].deleted, true);
});

test("the device activity log is never synced", () => {
  const data = workspace({
    activity: [{ id: "a", at: "2026-12-01T00:00:00Z", action: "x", category: "Study", detail: "" }],
  });
  assert.ok(![...entities(data).values()].some((item) => JSON.stringify(item.data).includes('"action"')));
});

test("a record edited here since the last sync keeps the local version", () => {
  const synced = workspace({ notes: [note("n1", "Original")] });
  const shadow = shadowOf(synced);
  const local = workspace({ notes: [note("n1", "Edited here")] });
  const { accepted } = reconcile(local, shadow, [{ kind: "note", id: "n1", data: note("n1", "Edited elsewhere") }]);
  assert.equal(accepted.length, 0);
  assert.equal(pending(local, shadow).upserts[0].id, "n1");
});

test("an untouched record follows the server, including deletion", () => {
  const local = workspace({ notes: [note("n1", "Original"), note("n2", "Keep")] });
  const shadow = shadowOf(local);
  const result = reconcile(local, shadow, [
    { kind: "note", id: "n1", data: note("n1", "Edited elsewhere") },
    { kind: "note", id: "n2", data: null, deleted: true },
    { kind: "note", id: "n3", data: note("n3", "New elsewhere") },
  ]);
  const merged = applyRemote(local, result.accepted);
  assert.deepEqual(merged.notes.map((item) => item.title).sort(), ["Edited elsewhere", "New elsewhere"]);
  assert.deepEqual(pending(merged, result.shadow), { upserts: [], deletes: [] });
});

test("a server deletion does not remove a record this device has never synced", () => {
  const local = workspace({ notes: [note("n9", "Written offline")] });
  const result = reconcile(local, {}, [{ kind: "note", id: "n9", data: null, deleted: true }]);
  assert.equal(result.accepted.length, 0);
  assert.equal(applyRemote(local, result.accepted).notes.length, 1);
});

test("a fresh device takes preferences and chats from the server", () => {
  const remote = [
    {
      kind: "prefs" as const,
      id: "main",
      // The shape another device uploads: every preference list is present.
      data: entities(workspace({ favorites: ["d1"], preferences: { language: "isiZulu" } })).get("prefs:main")!.data,
    },
    { kind: "chat" as const, id: "vault:all", data: { messages: [{ id: "m1", role: "user", text: "Hi" }] } },
  ];
  const result = reconcile(workspace(), {}, remote);
  const merged = applyRemote(workspace(), result.accepted);
  assert.deepEqual(merged.favorites, ["d1"]);
  assert.equal(merged.preferences.language, "isiZulu");
  assert.equal(merged.chats["vault:all"].length, 1);
  assert.deepEqual(pending(merged, result.shadow), { upserts: [], deletes: [] });
});
