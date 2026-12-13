import { test } from "node:test";
import assert from "node:assert/strict";
// @ts-ignore Node's native test runner uses explicit TypeScript extensions.
import { emptyWorkspace, type Card, type Quiz, type VaultDocument, type WorkspaceData } from "./models.ts";
// @ts-ignore Node's native test runner uses explicit TypeScript extensions.
import { extractTopics, mistakes, previewInterval, retrievability, revisionPlan, scheduleCard, topicMastery, daysUntil } from "./study.ts";
// @ts-ignore Node's native test runner uses explicit TypeScript extensions.
import { applyRemote, entities, fingerprint, pending, reconcile, stable, SYNC_KINDS, type Shadow, type SyncItem } from "./sync-core.ts";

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

const DAY = 86400000;

test("a forgotten card returns in ten minutes, gets harder and loses its stability", () => {
  const now = new Date("2026-12-13T10:00:00Z");
  const before = card({ intervalDays: 40, reviews: 4, stability: 40, difficulty: 5, lastReviewAt: "2026-11-03T10:00:00Z", dueAt: now.toISOString() });
  const next = scheduleCard(before, 1, now);
  assert.equal(next.intervalDays, 0);
  assert.equal(next.dueAt, "2026-12-13T10:10:00.000Z");
  assert.equal(next.lastReviewAt, now.toISOString());
  assert.equal(next.lapses, 1);
  assert.equal(next.reviews, 5);
  assert.ok(next.difficulty! > 5, "a lapse makes the card harder");
  assert.ok(next.stability! < 5, "a lapse collapses stability");
  // Recalled ten minutes later, it comes back in days, not weeks.
  const relearned = scheduleCard(next, 3, new Date(next.dueAt));
  assert.ok(relearned.intervalDays >= 1 && relearned.intervalDays < 10);
  assert.equal(previewInterval(before, 1), "10 min");
});

test("repeated good recall grows the gap, in rating order, and never past the cap", () => {
  let now = new Date("2026-12-13T10:00:00Z"),
    current = card();
  const gaps: number[] = [];
  for (let round = 0; round < 6; round++) {
    current = scheduleCard(current, 3, now);
    gaps.push(current.intervalDays);
    assert.equal(current.dueAt, new Date(now.getTime() + current.intervalDays * DAY).toISOString());
    now = new Date(current.dueAt);
  }
  assert.equal(current.reviews, 6);
  assert.ok(gaps[0] >= 1 && gaps[0] <= 4, "a new card comes back within days");
  for (let index = 1; index < 4; index++)
    assert.ok(gaps[index] > gaps[index - 1], `gap ${index} should be longer: ${gaps.join(", ")}`);
  assert.ok(gaps.every((gap) => gap <= 180));
  assert.equal(gaps[5], 180);
  assert.ok(current.stability! > 180 && current.difficulty! >= 1 && current.difficulty! <= 10);

  const start = new Date("2026-12-13T10:00:00Z");
  const [hard, good, easy] = ([2, 3, 4] as const).map((rating) => scheduleCard(card(), rating, start).intervalDays);
  assert.ok(hard < good && good < easy);
  assert.equal(scheduleCard(card(), 1, start).intervalDays, 0);
  assert.equal(previewInterval(card(), 3, start), `${good} d`);
});

test("scheduling is deterministic and leaves the original card untouched", () => {
  const now = new Date("2026-12-13T10:00:00Z"),
    original = card({ intervalDays: 6, reviews: 2, stability: 6, difficulty: 4, lastReviewAt: "2026-12-07T10:00:00Z" });
  const copy = { ...original };
  assert.deepEqual(scheduleCard(original, 3, now), scheduleCard(original, 3, now));
  assert.deepEqual(original, copy);
});

test("a card reviewed before FSRS keeps a comparable interval instead of starting again", () => {
  const now = new Date("2026-12-13T10:00:00Z");
  const legacy = card({ intervalDays: 10, ease: 2.5, reviews: 4, dueAt: now.toISOString() });
  const next = scheduleCard(legacy, 3, now);
  const fresh = scheduleCard(card(), 3, now);
  assert.ok(next.intervalDays > 10 && next.intervalDays <= 50, `got ${next.intervalDays}`);
  assert.ok(next.intervalDays > fresh.intervalDays * 3, "it is not treated as a new card");
  assert.ok(next.stability! > 10 && next.difficulty! >= 1);
  assert.equal(next.reviews, 5);
  // A low old ease factor becomes a high difficulty and so a shorter gap.
  const struggled = scheduleCard({ ...legacy, ease: 1.3 }, 3, now);
  assert.ok(struggled.difficulty! > next.difficulty!);
  assert.ok(struggled.intervalDays < next.intervalDays);
  // A legacy card that was last forgotten restarts from about a day.
  const lapsed = scheduleCard(card({ intervalDays: 0, reviews: 3, lapses: 1, dueAt: now.toISOString() }), 3, now);
  assert.ok(lapsed.intervalDays >= 1 && lapsed.intervalDays <= 5);
  assert.equal(scheduleCard(card({ intervalDays: 150, ease: 2.5, reviews: 9, dueAt: now.toISOString() }), 4, now).intervalDays, 180);
});

test("bad stored state or a clock that ran ahead never breaks scheduling", () => {
  const now = new Date("2026-12-13T10:00:00Z");
  const ahead = card({ intervalDays: 5, reviews: 2, stability: 5, difficulty: 4, lastReviewAt: "2027-01-01T00:00:00Z" });
  assert.ok(scheduleCard(ahead, 3, now).intervalDays >= 1);
  const broken = card({ intervalDays: 5, reviews: 2, stability: Number.NaN, difficulty: 0, dueAt: "not a date" });
  assert.ok(scheduleCard(broken, 3, now).intervalDays >= 1);
  assert.ok(retrievability(ahead, now) <= 1);
});

test("retrievability is about 90% when a card falls due and decays after", () => {
  const now = new Date("2026-12-13T10:00:00Z");
  assert.equal(retrievability(card(), now), 0);
  const reviewed = scheduleCard(scheduleCard(card(), 3, now), 3, new Date(now.getTime() + 3 * DAY));
  const last = new Date(reviewed.lastReviewAt!);
  assert.ok(retrievability(reviewed, last) > 0.99);
  const atDue = retrievability(reviewed, new Date(reviewed.dueAt));
  assert.ok(Math.abs(atDue - 0.9) < 0.02, `got ${atDue}`);
  assert.ok(retrievability(reviewed, new Date(last.getTime() + 200 * DAY)) < atDue);
  const legacy = card({ intervalDays: 10, reviews: 4, dueAt: now.toISOString() });
  assert.ok(Math.abs(retrievability(legacy, now) - 0.9) < 0.01);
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

const learningRecords = (): WorkspaceData =>
  workspace({
    attempts: [{ id: "a1", at: "2026-12-10T08:00:00Z", spaceId: "s1", conceptId: "normalisation", kind: "written", score: 0.5, ref: "q1:0" }],
    applications: [
      {
        id: "p1",
        organisation: "Econet",
        role: "Graduate trainee",
        type: "graduate",
        status: "applying",
        closing: "2027-01-31",
        requirements: ["Degree in computing"],
        kit: [{ id: "k1", label: "CV", done: true }],
        history: [{ status: "saved", at: "2026-12-01T00:00:00Z" }],
        createdAt: "2026-12-01T00:00:00Z",
        updatedAt: "2026-12-02T00:00:00Z",
      },
    ],
    papers: [
      {
        id: "e1",
        spaceId: "s1",
        documentId: "d1",
        title: "2025 final",
        questions: [{ id: "e1q1", label: "1.1", text: "Define 3NF.", marks: 4, page: 2 }],
        createdAt: "2026-12-03T00:00:00Z",
      },
    ],
    lessons: [{ id: "l1", spaceId: "s1", conceptId: "normalisation", title: "Normalisation", text: "A lesson.", createdAt: "2026-12-04T00:00:00Z" }],
    sessions: [{ id: "t1", spaceId: "s1", at: "2026-12-05T09:00:00Z", minutes: 20, cards: 8, questions: 5, correct: 4, conceptId: "normalisation" }],
  });
const newKinds = ["attempt", "application", "paper", "lesson", "session"] as const;
const listOf = { attempt: "attempts", application: "applications", paper: "papers", lesson: "lessons", session: "sessions" } as const;

test("every new record kind is synced as its own record", () => {
  for (const kind of newKinds) assert.ok((SYNC_KINDS as readonly string[]).includes(kind), kind);
  const data = learningRecords();
  const items = [...entities(data).values()];
  assert.deepEqual(
    items.filter((item) => item.kind !== "prefs").map((item) => `${item.kind}:${item.id}`).sort(),
    ["application:p1", "attempt:a1", "lesson:l1", "paper:e1", "session:t1"],
  );
  assert.equal(pending(data, {}).upserts.length, 6);
  assert.deepEqual(pending(data, shadowOf(data)), { upserts: [], deletes: [] });
});

test("each new kind round-trips to a fresh device, then follows edits and deletions", () => {
  const source = learningRecords();
  // What the server hands back is JSON, so send the records through it.
  const remote = JSON.parse(JSON.stringify([...entities(source).values()])) as SyncItem[];
  const arrived = reconcile(workspace(), {}, remote);
  const device = applyRemote(workspace(), arrived.accepted);
  for (const kind of newKinds) {
    const list = listOf[kind];
    assert.deepEqual(device[list], source[list], `${kind} should arrive unchanged`);
    assert.ok(arrived.accepted.some((item) => item.kind === kind));
  }
  assert.deepEqual(pending(device, arrived.shadow), { upserts: [], deletes: [] });

  for (const kind of newKinds) {
    const list = listOf[kind],
      record = source[list][0];
    // An edit made elsewhere replaces the copy here, without duplicating it.
    const edited = { ...record, id: record.id, spaceId: "s2" };
    const change = reconcile(device, arrived.shadow, [{ kind, id: record.id, data: edited }]);
    const updated = applyRemote(device, change.accepted);
    assert.equal(updated[list].length, 1, kind);
    assert.deepEqual(updated[list][0], edited, kind);
    // An edit made here is queued for upload.
    const local = { ...device, [list]: [{ ...record, spaceId: "s3" }] } as WorkspaceData;
    assert.deepEqual(pending(local, arrived.shadow).upserts.map((item) => `${item.kind}:${item.id}`), [`${kind}:${record.id}`]);
    // A deletion here is queued, and a deletion elsewhere is applied.
    const removed = { ...device, [list]: [] } as WorkspaceData;
    assert.deepEqual(pending(removed, arrived.shadow).deletes.map((item) => `${item.kind}:${item.id}`), [`${kind}:${record.id}`]);
    const gone = reconcile(device, arrived.shadow, [{ kind, id: record.id, data: null, deleted: true }]);
    assert.equal(applyRemote(device, gone.accepted)[list].length, 0, kind);
  }
});

test("a workspace saved before the new lists existed still syncs", () => {
  const old = { ...workspace({ notes: [note("n1", "One")] }) } as Partial<WorkspaceData>;
  for (const kind of newKinds) delete old[listOf[kind]];
  const data = old as WorkspaceData;
  assert.deepEqual([...entities(data).keys()].sort(), ["note:n1", "prefs:main"]);
  const merged = applyRemote(data, [{ kind: "attempt", id: "a1", data: learningRecords().attempts[0] }]);
  assert.equal(merged.attempts.length, 1);
  assert.equal(applyRemote(data, [{ kind: "session", id: "t1", data: null, deleted: true }]).sessions.length, 0);
});
