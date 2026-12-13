import test from "node:test";
import assert from "node:assert/strict";
import {
  applyShared,
  attemptsToShare,
  classSummary,
  coursePayload,
  joinLink,
  parseJoinCode,
  policyCopy,
  shareMessage,
} from "./sharing.ts";
import type { Attempt, Space, VaultDocument } from "./models.ts";

const space: Space = {
  id: "s1",
  name: "Databases",
  documentIds: ["doc-secret"],
  createdAt: "2026-01-01T00:00:00Z",
  code: "ITDSA2",
  institution: "Eduvos",
  concepts: [
    { id: "keys", name: "Keys", prereqs: [], documentId: "doc-secret", page: 4, origin: "manual" },
    { id: "joins", name: "Joins", prereqs: ["keys", "ghost"], origin: "headings" },
  ],
};
const docs: VaultDocument[] = [];

test("payload holds the concept map only", () => {
  const payload = coursePayload({ ...space, shared: { id: "c1", joinCode: "ABC123", role: "owner" } }, docs);
  const text = JSON.stringify(payload);
  assert.equal(payload.id, "c1");
  assert.equal(payload.code, "ITDSA2");
  assert.deepEqual(Object.keys(payload).sort(), ["code", "concepts", "id", "institution", "name"]);
  assert.ok(!text.includes("doc-secret"));
  assert.deepEqual(Object.keys(payload.concepts[0]).sort(), ["id", "name", "prereqs"]);
});

test("payload never carries notes, cards or document ids", () => {
  const noisy = { ...space, notes: [{ id: "note-9", text: "private" }], cards: ["card-7"] } as unknown as Space;
  const text = JSON.stringify(coursePayload(noisy, docs));
  for (const word of ["note-9", "private", "card-7", "doc-secret", "documentIds"]) assert.ok(!text.includes(word), word);
});

test("applyShared merges, marks shared and keeps own concepts", () => {
  const local: Space = {
    ...space,
    shared: undefined,
    concepts: [{ id: "mine", name: "My topic", prereqs: [], origin: "manual" }],
  };
  const next = applyShared(local, {
    id: "c1",
    joinCode: "ABC123",
    role: "member",
    policy: "guided",
    concepts: [
      { id: "keys", name: "Keys", prereqs: [], documentId: "theirs" },
      { id: "joins", name: "Joins", prereqs: ["keys"] },
    ],
  });
  const ids = next.concepts!.map((c) => c.id).sort();
  assert.deepEqual(ids, ["joins", "keys", "mine"]);
  assert.equal(next.concepts!.find((c) => c.id === "mine")!.origin, "manual");
  assert.equal(next.concepts!.find((c) => c.id === "keys")!.origin, "shared");
  assert.equal(next.concepts!.find((c) => c.id === "keys")!.documentId, undefined);
  assert.deepEqual(next.shared, { id: "c1", joinCode: "ABC123", role: "member", policy: "guided" });
});

test("applyShared keeps the last share time for the same course", () => {
  const joined = applyShared(space, { id: "c1", joinCode: "ABC123", role: "member" });
  const withTime = { ...joined, shared: { ...joined.shared!, syncedAt: "2026-02-01T00:00:00Z" } };
  const again = applyShared(withTime, { id: "c1", joinCode: "ABC123", role: "member", policy: "off" });
  assert.equal(again.shared!.syncedAt, "2026-02-01T00:00:00Z");
  assert.equal(again.shared!.policy, "off");
});

test("join link and code parsing", () => {
  assert.equal(joinLink("https://folio.app/", "abc123"), "https://folio.app/join/ABC123");
  assert.equal(parseJoinCode(" abc123 "), "ABC123");
  assert.equal(parseJoinCode("https://folio.app/join/abc123?x=1"), "ABC123");
  assert.equal(parseJoinCode("Join here: https://folio.app/join/k7m2qz thanks"), "K7M2QZ");
  assert.equal(parseJoinCode("hello there"), null);
  assert.equal(parseJoinCode(""), null);
  assert.equal(parseJoinCode("ab"), null);
  assert.equal(parseJoinCode("https://example.com/other"), null);
  assert.equal(parseJoinCode("<script>"), null);
});

test("attemptsToShare reduces and filters", () => {
  const attempts: Attempt[] = [
    { id: "a1", at: "2026-03-01T10:00:00Z", spaceId: "s1", conceptId: "keys", kind: "choice", score: 1, ref: "q-secret" },
    { id: "a2", at: "2026-03-02T10:00:00Z", spaceId: "s1", conceptId: "joins", kind: "card", score: 0.4 },
    { id: "a3", at: "2026-03-02T11:00:00Z", spaceId: "other", conceptId: "keys", kind: "card", score: 1 },
  ];
  const all = attemptsToShare(attempts, space);
  assert.equal(all.length, 2);
  assert.deepEqual(Object.keys(all[0]).sort(), ["at", "conceptId", "kind", "score"]);
  assert.ok(!JSON.stringify(all).includes("q-secret"));
  const recent = attemptsToShare(attempts, space, "2026-03-01T10:00:00Z");
  assert.deepEqual(recent.map((a) => a.conceptId), ["joins"]);
});

test("classSummary withholds small groups and orders weakest first", () => {
  const summary = classSummary({
    members: 40,
    learners: 25,
    threshold: 10,
    concepts: [
      { conceptId: "a", name: "A", learners: null, mean: null, band: null, withheld: true },
      { conceptId: "b", name: "B", learners: 20, mean: 0.7, band: "developing", withheld: false },
      { conceptId: "c", name: "C", learners: 15, mean: 0.3, band: "weak", withheld: false },
      { conceptId: "d", name: "D", learners: 10, mean: null },
      { conceptId: "e", name: "E", learners: 3, mean: 0.1 },
    ],
  });
  assert.deepEqual(summary.rows.map((r) => r.conceptId), ["c", "b", "a", "d", "e"]);
  const a = summary.rows.find((r) => r.conceptId === "a")!;
  assert.equal(a.withheld, true);
  assert.equal(a.mean, null);
  // An older server that still sends a small group's figures: never shown.
  const e = summary.rows.find((r) => r.conceptId === "e")!;
  assert.deepEqual([e.withheld, e.mean, e.learners, e.band], [true, null, null, null]);
  assert.equal(summary.rows.find((r) => r.conceptId === "c")!.band, "weak");
  assert.equal(summary.withheldCount, 3);
});

test("policy copy covers every policy and the message has no emoji", () => {
  for (const key of ["open", "guided", "feedback", "off"] as const) {
    assert.ok(policyCopy[key].label && policyCopy[key].student && policyCopy[key].setter);
  }
  const message = shareMessage("Databases", "ABC123", "https://folio.app/join/ABC123");
  assert.ok(message.includes("https://folio.app/join/ABC123"));
  assert.ok(!/\p{Extended_Pictographic}/u.test(message));
});
