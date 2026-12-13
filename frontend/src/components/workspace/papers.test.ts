import { test } from "node:test";
import assert from "node:assert/strict";
// @ts-ignore Node's native test runner uses explicit TypeScript extensions.
import {
  findMemo,
  isMemo,
  isPaper,
  memoAnswers,
  paperAttempts,
  paperMeta,
  parentOf,
  parseManualQuestions,
  scorePaper,
  splitPaper,
  syncPaperAttempts,
} from "./papers.ts";
// @ts-ignore Node's native test runner uses explicit TypeScript extensions.
import { emptyWorkspace, type Concept, type Paper, type VaultDocument } from "./models.ts";

const doc = (id: string, title: string, type = "Exam & Past Paper"): VaultDocument => ({
  id, title, type, date: "", pages: 1, status: "ready", confidence: 1, summary: "", entities: [],
});

const PAPER = [
  {
    page: 1,
    text: `ITDSA2 EXAMINATION PAPER JUNE 2023
Time: 1½ hours
Total marks: 45
Answer ALL questions.
SECTION A
QUESTION 1 [20]
1.1 Define the term "normalisation". (4)
1.2 Explain why a primary key must be unique. (6)
1.3 Study the table below and answer the questions.
(a) Name the foreign key. (2)
(b) State two problems that arise when a table is not normalised. (8)
Page 1 of 3`,
  },
  {
    page: 2,
    text: `SECTION B
Answer ANY two questions in this section.
QUESTION 2 [25]
2.1 Calculate the total cost of the order when the price is R15 and quantity is 4. (5)
2.2 Describe how an index speeds up a query.
Use an example in your answer. (10)
2.3 Discuss the advantages of cloud databases. (10)
[Total: 25]
GRAND TOTAL: 45`,
  },
];

test("splits a paper with sections, sub-questions and letters", () => {
  const questions = splitPaper(PAPER);
  assert.deepEqual(
    questions.map((item) => item.id),
    ["1.1", "1.2", "1.3(a)", "1.3(b)", "2.1", "2.2", "2.3"],
  );
  const byId = Object.fromEntries(questions.map((item) => [item.id, item]));
  assert.equal(byId["1.1"].marks, 4);
  assert.equal(byId["1.3(a)"].marks, 2);
  assert.equal(byId["1.3(b)"].marks, 8);
  assert.equal(byId["2.2"].marks, 10);
  assert.equal(byId["2.2"].page, 2);
  assert.match(byId["2.2"].text, /Use an example/);
  assert.match(byId["1.3(a)"].text, /Study the table below/, "parent text is carried as context");
  assert.doesNotMatch(JSON.stringify(questions), /Answer ALL|SECTION|Total:|GRAND/);
  assert.equal(questions.some((item) => item.id === "1" || item.id === "1.3"), false);
  assert.equal(parentOf("1.3(a)"), "1.3");
  assert.equal(parentOf("2(a)(i)"), "2(a)");
  assert.equal(parentOf("3"), null);
});

test("reads time allowed and total marks", () => {
  assert.deepEqual(paperMeta(PAPER), { minutes: 90, marks: 45 });
  assert.equal(paperMeta([{ page: 1, text: "Duration: 2 hours\nMarks: 100" }]).minutes, 120);
  assert.equal(paperMeta([{ page: 1, text: "Time allowed: 90 minutes" }]).minutes, 90);
  assert.equal(paperMeta([{ page: 1, text: "Time: 2 hours 30 minutes" }]).minutes, 150);
  assert.deepEqual(paperMeta([{ page: 1, text: "Some text\n1. Define a set." }]), { minutes: null, marks: null });
});

test("splits a paper with no marks stated and plain numbering", () => {
  const questions = splitPaper([
    {
      page: 1,
      text: `1. Define the term entropy.
2. Explain the second law of thermodynamics.
3. What is a closed system?
Describe one example.`,
    },
  ]);
  assert.deepEqual(questions.map((item) => item.id), ["1", "2", "3"]);
  assert.ok(questions.every((item) => item.marks === null));
  assert.match(questions[2].text, /Describe one example/);
});

test("handles Question N [marks] headers with lettered parts", () => {
  const questions = splitPaper([
    {
      page: 1,
      text: `Question 1 [10]
(a) State Ohm's law. (2)
(b) Explain resistance. (3)
(i) in a wire (1)
(ii) in a bulb (4)
Question 2 [5]
Calculate the current through a 4 ohm resistor at 12 V. (5)`,
    },
  ]);
  assert.deepEqual(
    questions.map((item) => [item.id, item.marks]),
    [["1(a)", 2], ["1(b)(i)", 1], ["1(b)(ii)", 4], ["2", 5]],
  );
});

test("a text that is not a paper gives no questions", () => {
  assert.deepEqual(
    splitPaper([
      {
        page: 1,
        text: `Lecture 3: Databases
1. Introduction
Databases store data in tables.
2. Background
The relational model was proposed in 1970.
3. Summary
Relational databases remain widely used.`,
      },
    ]),
    [],
  );
  assert.deepEqual(splitPaper([]), []);
  assert.deepEqual(splitPaper([{ page: 1, text: "Just one paragraph of prose." }]), []);
});

test("recognises papers and memos by type and title", () => {
  assert.equal(isPaper(doc("a", "ITDSA2 Exam Paper 2023")), true);
  assert.equal(isPaper(doc("a", "ITDSA2 Memo 2023")), false);
  assert.equal(isMemo(doc("a", "Marking Guideline Nov 2022")), true);
  assert.equal(isPaper(doc("a", "Lecture notes week 3", "Study Notes")), false);
  assert.equal(isPaper(doc("a", "Maths Paper 1 Nov 2021", "Other")), true);
});

test("finds the memo that belongs to a paper", () => {
  const paper = doc("p", "ITDSA2 Exam Paper June 2023");
  const memo = doc("m", "ITDSA2 Memo June 2023");
  const other = doc("o", "ITDSA2 Memo June 2021");
  assert.equal(findMemo(paper, [paper, other, memo])?.id, "m");
  assert.equal(findMemo(paper, [paper, other]), null, "a memo for another year is not used");
  const p1 = doc("p1", "Maths Paper 1 2022");
  assert.equal(findMemo(p1, [doc("m2", "Maths Paper 2 2022 Memo")]), null);
  assert.equal(findMemo(p1, [doc("m1", "Maths Paper 1 2022 Memo")])?.id, "m1");
  assert.equal(findMemo(paper, [doc("x", "Biology Memo 2020")]), null);
  assert.equal(findMemo(paper, []), null);
});

test("pulls memo text for each question number", () => {
  const questions = splitPaper(PAPER);
  const answers = memoAnswers(
    [
      {
        page: 1,
        text: `MEMORANDUM
QUESTION 1
1.1 Removing redundancy from tables. (4)
1.2 It identifies each row. (6)
1.3
(a) CustomerID (2)
(b) Duplicate data; update anomalies (8)
QUESTION 2
2.1 R60 (5)
2.3 Scalability and cost. (10)`,
      },
    ],
    questions,
  );
  assert.match(answers["1.1"], /redundancy/);
  assert.match(answers["1.3(a)"], /CustomerID/);
  assert.match(answers["2.1"], /R60/);
  assert.equal(answers["2.2"], "", "a number the memo lacks is empty");
});

test("parses hand-typed questions", () => {
  const list = parseManualQuestions("1.1 4\nQuestion 2, 10 marks\n3\n1.1 9");
  assert.deepEqual(list.map((item) => [item.id, item.marks]), [["1.1", 4], ["2", 10], ["3", null]]);
});

const paperWith = (questions: Paper["questions"]): Paper => ({
  id: "pp", spaceId: "s", documentId: "p", title: "T", questions, createdAt: "2026-01-01T00:00:00Z",
});
const q = (id: string, extra: Partial<Paper["questions"][number]> = {}) => ({
  id, label: id, text: "Explain normalisation", marks: 4 as number | null, page: 1, ...extra,
});

test("scores only what was marked and says what was not", () => {
  const paper = paperWith([
    q("1", { answer: "a", awarded: 3, conceptId: "c1" }),
    q("2", { answer: "b", awarded: 1, conceptId: "c1" }),
    q("3", { answer: "c", awarded: 4, conceptId: "c2", selfMarked: true }),
    q("4", { answer: "d", feedback: "Good start" }),
    q("5", { answer: "e" }),
    q("6", { marks: 6 }),
  ]);
  const score = scorePaper(paper);
  assert.equal(score.awarded, 8);
  assert.equal(score.available, 12);
  assert.equal(score.marked, 3);
  assert.equal(score.answered, 5);
  assert.equal(score.skipped, 1);
  assert.equal(score.skippedMarks, 6);
  assert.equal(score.feedbackOnly, 1);
  assert.equal(score.pending, 1);
  assert.deepEqual(score.concepts.map((item) => item.conceptId), ["c1", "c2"], "weakest first");
});

test("records evidence only for real marks with a concept, once", () => {
  const concepts: Concept[] = [
    { id: "normalisation", name: "Normalisation", prereqs: [] },
  ];
  const paper = paperWith([
    q("1", { answer: "a", awarded: 2 }),
    q("2", { answer: "a", feedback: "ok", text: "Explain normalisation" }),
    q("3", { answer: "a", awarded: 1, text: "Something unrelated entirely" }),
  ]);
  const attempts = paperAttempts(paper, concepts);
  assert.equal(attempts.length, 1);
  assert.equal(attempts[0].kind, "paper");
  assert.equal(attempts[0].score, 0.5);
  assert.equal(attempts[0].ref, "pp:1");
  const once = syncPaperAttempts(emptyWorkspace(), paper, concepts);
  assert.equal(once.attempts.length, 1);
  assert.equal(syncPaperAttempts(once, paper, concepts), once, "second run changes nothing");
  const changed = paperWith([q("1", { answer: "a", awarded: 4 })]);
  const again = syncPaperAttempts(once, changed, concepts);
  assert.equal(again.attempts.length, 1);
  assert.equal(again.attempts[0].score, 1);
});

test("a question with unnumbered parts is worth the sum of their marks", () => {
  const questions = splitPaper([
    {
      page: 1,
      text: "1. Short questions\nDefine a transitive dependency and give an example. (4)\nExplain the difference between an inner join and a left outer join. (4)\n\n2. Design question\nNormalise the ORDER relation to third normal form. (12)",
    },
  ]);
  assert.deepEqual(questions.map((question) => question.marks), [8, 12]);
  assert.match(questions[0].text, /\(4\)\nExplain/);
});
