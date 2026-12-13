import test from "node:test";
import assert from "node:assert/strict";
import { aiRecordMarkdown, buildAiRecord } from "./aiRecord.ts";
import { emptyWorkspace, type VaultDocument, type WorkspaceData } from "./models.ts";

const doc = (id: string, title: string): VaultDocument => ({
  id, title, type: "Lecture Notes", date: "", pages: 1, status: "Ready", confidence: 1, summary: "", entities: [],
});
const documents = [doc("d1", "Week 1 slides"), doc("d2", "Maths notes")];

function sample(): WorkspaceData {
  const data = emptyWorkspace();
  data.spaces = [
    { id: "s1", name: "Databases", documentIds: ["d1"], createdAt: "2026-01-01T00:00:00Z" },
    { id: "s2", name: "Maths", documentIds: ["d2"], createdAt: "2026-01-01T00:00:00Z" },
  ];
  const entry = (id: string, at: string, action: string, detail: string, category = "AI Queries" as const) => ({
    id, at, action, category, detail,
  });
  data.activity = [
    entry("a1", "2026-03-10T12:00:00Z", "Question answered", "Week 1 slides"),
    entry("a2", "2026-03-10T13:00:00Z", "Question answered", "Week 1 slides"),
    entry("a3", "2026-03-11T12:00:00Z", "Question answered", "Maths notes"),
    entry("a4", "2026-03-12T12:00:00Z", "Question answered", "Library"),
    entry("a5", "2026-02-01T12:00:00Z", "Question answered", "Week 1 slides"),
    entry("a6", "2026-03-10T12:00:00Z", "Document uploaded", "Week 1 slides", "Document" as never),
  ];
  data.quizzes = {
    q1: {
      id: "q1", documentId: "d1", spaceId: "s1", createdAt: "2026-03-10T14:00:00Z",
      questions: [
        { prompt: "", options: [], correctIndex: 0, explanation: "", sourceDocumentId: "d1", sourceTitle: "", sourceExcerpt: "", sourcePage: 1, selectedIndex: 1 },
        { prompt: "", options: [], correctIndex: 0, explanation: "", sourceDocumentId: "d1", sourceTitle: "", sourceExcerpt: "", sourcePage: 1 },
      ],
    },
  };
  data.lessons = [{ id: "l1", spaceId: "s1", conceptId: "c", title: "t", text: "x", createdAt: "2026-03-10T15:00:00Z" }];
  data.papers = [{
    id: "p1", spaceId: "s1", documentId: "d1", title: "Paper", createdAt: "2026-03-10T10:00:00Z",
    finishedAt: "2026-03-10T16:00:00Z",
    questions: [
      { id: "1", label: "1", text: "", marks: 5, page: 1, answer: "my answer", markedAt: "2026-03-10T16:00:00Z", awarded: 3 },
      { id: "2", label: "2", text: "", marks: 5, page: 1, answer: "mine", markedAt: "2026-03-10T16:01:00Z", selfMarked: true },
    ],
  }];
  data.reviews = [
    { at: "2026-03-10T11:00:00Z", cardId: "c1", spaceId: "s1", rating: 3 },
    { at: "2026-03-10T11:01:00Z", cardId: "c2", spaceId: "s2", rating: 3 },
  ];
  return data;
}

test("counts by type inside the period", () => {
  const record = buildAiRecord(sample(), documents, { from: "2026-03-01", to: "2026-03-31" });
  assert.equal(record.ai.questions, 4);
  assert.equal(record.ai.quizzes, 1);
  assert.equal(record.ai.lessons, 1);
  assert.equal(record.ai.answersMarked, 1);
  assert.equal(record.own.cardsReviewed, 2);
  assert.equal(record.own.quizAnswers, 1);
  assert.equal(record.own.papersSat, 1);
  assert.deepEqual(record.dates.days, ["2026-03-10", "2026-03-11", "2026-03-12"]);
});

test("period excludes earlier use", () => {
  const record = buildAiRecord(sample(), documents, { from: "2026-02-01", to: "2026-02-28" });
  assert.equal(record.ai.questions, 1);
  assert.equal(record.ai.quizzes, 0);
});

test("a course filter counts its own sources and flags unplaced questions", () => {
  const record = buildAiRecord(sample(), documents, { spaceId: "s1", from: "2026-03-01", to: "2026-03-31" });
  assert.equal(record.ai.questions, 2);
  assert.equal(record.ai.unplacedQuestions, 1);
  assert.equal(record.own.cardsReviewed, 1);
  assert.deepEqual(record.sources[0], { title: "Week 1 slides", count: 3 });
  assert.ok(!record.sources.some((s) => s.title === "Maths notes"));
});

test("markdown says what it is and claims nothing for an empty period", () => {
  const empty = aiRecordMarkdown(buildAiRecord(emptyWorkspace(), []), { name: "Thandi" }, new Date("2026-03-20T12:00:00Z"));
  assert.ok(empty.includes("self-reported"));
  assert.ok(empty.includes("not a verification"));
  assert.ok(empty.includes("No AI use is recorded for this period."));
  const full = aiRecordMarkdown(buildAiRecord(sample(), documents, { spaceId: "s1" }), undefined, new Date("2026-03-20T12:00:00Z"));
  assert.match(full, /Questions asked of the tutor \(including requests to summarise or explain in another language\): 3/);
  assert.ok(full.includes("Course: Databases"));
});

test("a full log is flagged as possibly incomplete", () => {
  const data = sample();
  data.activity = Array.from({ length: 300 }, (_, i) => ({
    id: String(i), at: "2026-03-10T12:00:00Z", action: "Question answered", category: "AI Queries" as const, detail: "Library",
  }));
  assert.equal(buildAiRecord(data, documents, { from: "2026-01-01" }).logComplete, false);
  assert.equal(buildAiRecord(data, documents, { from: "2026-03-10" }).logComplete, true);
});
