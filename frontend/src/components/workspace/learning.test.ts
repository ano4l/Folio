import { test } from "node:test";
import assert from "node:assert/strict";
// @ts-ignore Node's native test runner uses explicit TypeScript extensions.
import { dateValue, emptyWorkspace, type Attempt, type Card, type Concept, type Quiz, type Space, type VaultDocument, type WorkspaceData } from "./models.ts";
// @ts-ignore Node's native test runner uses explicit TypeScript extensions.
import {
  MIN_EVIDENCE,
  conceptId,
  conceptsFromDocuments,
  courseConcepts,
  courseReadiness,
  diagnosticConcepts,
  evidence,
  masteryFor,
  matchConcept,
  mergeConcepts,
  nextConcept,
  orderByPrereqs,
  planSession,
  quizRef,
  recordAttempt,
  reviewRef,
  sessionDoneToday,
  todaysSession,
} from "./learning.ts";

const NOW = new Date("2026-12-13T10:00:00Z");
const DAY = 86400000;
const ago = (days: number) => new Date(NOW.getTime() - days * DAY).toISOString();

const concept = (name: string, prereqs: string[] = [], extra: Partial<Concept> = {}): Concept => ({
  id: conceptId(name),
  name,
  prereqs: prereqs.map(conceptId),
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
  sourcePages: [{ page: 3, text }],
});
const space = (extra: Partial<Space> = {}): Space => ({
  id: "s1",
  name: "Databases",
  documentIds: ["d1"],
  createdAt: "2026-11-01T00:00:00Z",
  ...extra,
});
const card = (id: string, extra: Partial<Card> = {}): Card => ({
  id,
  spaceId: "s1",
  front: "Front",
  back: "Back",
  documentId: "d1",
  documentTitle: "Notes",
  sourcePage: null,
  sourceExcerpt: "",
  dueAt: "",
  intervalDays: 0,
  reviews: 0,
  ...extra,
});
const quiz = (id: string, topic: string | undefined, answers: (boolean | null)[], extra: Partial<Quiz> = {}): Quiz => ({
  id,
  documentId: "d1",
  spaceId: "s1",
  topic,
  createdAt: ago(1),
  questions: answers.map((right, index) => ({
    prompt: `Question ${index}`,
    options: ["a", "b", "c", "d"],
    correctIndex: 0,
    explanation: "",
    sourceDocumentId: "d1",
    sourceTitle: "Notes",
    sourceExcerpt: "",
    sourcePage: 1,
    ...(right === null ? {} : { selectedIndex: right ? 0 : 1 }),
  })),
  ...extra,
});
const workspace = (extra: Partial<WorkspaceData> = {}): WorkspaceData => ({ ...emptyWorkspace(), ...extra });
let counter = 0;
const attempt = (name: string, score: number, extra: Partial<Attempt> = {}): Attempt => ({
  id: `a${counter++}`,
  at: ago(0),
  spaceId: "s1",
  conceptId: conceptId(name),
  kind: "choice",
  score,
  ...extra,
});
const many = (name: string, scores: number[], extra: Partial<Attempt> = {}) =>
  scores.map((score) => attempt(name, score, extra));
const names = (concepts: Concept[]) => concepts.map((item) => item.name);

// Keys → Functional dependencies → Normalisation; Joins stands alone.
const keys = concept("Keys"),
  fds = concept("Functional dependencies", ["Keys"]),
  norm = concept("Normalisation", ["Functional dependencies"]),
  joins = concept("SQL joins");
const course = [norm, fds, keys, joins];

test("concept ids are stable slugs and never empty", () => {
  assert.equal(conceptId("  Café & Crème: 3NF!  "), "cafe-creme-3nf");
  assert.equal(conceptId("Functional Dependencies"), conceptId("functional   dependencies"));
  assert.equal(conceptId("Normalisation"), "normalisation");
  for (const odd of ["", "   ", "???", "日本語"]) {
    assert.match(conceptId(odd), /^c-[a-z0-9]+$/);
    assert.equal(conceptId(odd), conceptId(odd));
  }
  assert.notEqual(conceptId("???"), conceptId("日本語"));
  assert.ok(conceptId("word ".repeat(60)).length <= 80);
  assert.doesNotMatch(conceptId("word ".repeat(60)), /-$/);
});

test("concepts come from document headings with their source and no invented links", () => {
  const concepts = conceptsFromDocuments([
    doc("d1", "Databases", "1. Normalisation\nBody text that is a sentence.\n2. Functional dependencies\nNORMALISATION"),
    doc("d2", "Scanned handout", "no headings here at all, just running text."),
  ]);
  assert.deepEqual(names(concepts), ["Normalisation", "Functional dependencies", "Scanned handout"]);
  assert.deepEqual(concepts[0], {
    id: "normalisation",
    name: "Normalisation",
    prereqs: [],
    documentId: "d1",
    page: 3,
    origin: "headings",
  });
  assert.equal(concepts[2].page, null);
  assert.equal(new Set(concepts.map((item) => item.id)).size, concepts.length);
  assert.equal(conceptsFromDocuments([doc("d1", "Databases", "1. Alpha one\n2. Beta two\n3. Gamma three")], 2).length, 2);
  assert.deepEqual(conceptsFromDocuments([]), []);
});

test("merging keeps the current order and edits, adds new concepts and tidies prerequisites", () => {
  const current = [
    concept("Normalisation", ["Keys", "Removed concept", "Normalisation"], { name: "Normalisation (renamed by hand)", origin: "manual" }),
    concept("Keys"),
  ];
  const incoming = [
    concept("Joins", ["Keys"], { origin: "ai" }),
    concept("Normalisation", ["Joins", "Keys"], { origin: "ai", documentId: "d9", page: 4 }),
    concept("Keys", ["Keys"]),
  ];
  const merged = mergeConcepts(current, incoming);
  assert.deepEqual(merged.map((item) => item.id), ["normalisation", "keys", "joins"]);
  assert.equal(merged[0].name, "Normalisation (renamed by hand)");
  assert.equal(merged[0].origin, "manual");
  assert.equal(merged[0].documentId, "d9");
  assert.deepEqual(merged[0].prereqs, ["keys", "joins"]);
  assert.deepEqual(merged[1].prereqs, [], "a concept is never its own prerequisite");
  assert.deepEqual(merged[2].prereqs, ["keys"]);
  assert.deepEqual(current[0].prereqs.length, 3, "inputs are not modified");
  // Removing a concept and merging again drops the links that pointed at it.
  assert.deepEqual(mergeConcepts(merged.filter((item) => item.id !== "keys"), [])[0].prereqs, ["joins"]);
});

test("a course uses its own concept map, else its documents' headings", () => {
  const documents = [doc("d1", "Databases", "1. Normalisation"), doc("d2", "Other course", "1. Thermodynamics")];
  assert.deepEqual(names(courseConcepts(space(), documents)), ["Normalisation"]);
  assert.deepEqual(names(courseConcepts(space({ concepts: [] }), documents)), ["Normalisation"]);
  const own = courseConcepts(space({ concepts: [concept("Keys", ["Gone"])] }), documents);
  assert.deepEqual(names(own), ["Keys"]);
  assert.deepEqual(own[0].prereqs, []);
  assert.deepEqual(courseConcepts(space({ documentIds: [] }), documents), []);
});

test("text is matched to a concept by its words, and unrelated text is not matched", () => {
  const concepts = [...course, concept("Transactions and concurrency"), concept("Introduction to databases")];
  const match = (text: string) => matchConcept(concepts, text)?.name ?? null;
  assert.equal(match("Normalisation"), "Normalisation");
  assert.equal(match("normalization"), "Normalisation");
  assert.equal(match("Normalising a table to 3NF"), "Normalisation");
  assert.equal(match("What is a functional dependency?"), "Functional dependencies");
  assert.equal(match("Joins"), "SQL joins");
  assert.equal(match("Why do transactions need concurrency control?"), "Transactions and concurrency");
  // Unrelated, or sharing only one word of a longer name: no match.
  assert.equal(match("Which of the following describes photosynthesis in plants?"), null);
  assert.equal(match("The French Revolution"), null);
  assert.equal(match("Functional programming in Haskell"), null);
  assert.equal(match("Introduction to networks"), null);
  assert.equal(match(""), null);
  assert.equal(match("the of and"), null);
  assert.equal(matchConcept([], "Normalisation"), null);
});

test("prerequisite order puts foundations first, keeps the given order otherwise and survives cycles", () => {
  assert.deepEqual(names(orderByPrereqs(course)), ["Keys", "Functional dependencies", "Normalisation", "SQL joins"]);
  const flat = [concept("B"), concept("A"), concept("C")];
  assert.deepEqual(names(orderByPrereqs(flat)), ["B", "A", "C"]);
  const cycle = [concept("A", ["C"]), concept("B", ["A"]), concept("C", ["B"]), concept("D", ["D", "Missing"])];
  const ordered = orderByPrereqs(cycle);
  assert.deepEqual(names(ordered).sort(), ["A", "B", "C", "D"]);
  assert.deepEqual(orderByPrereqs([keys, keys]).length, 1);
  assert.deepEqual(orderByPrereqs([]), []);
});

test("evidence joins recorded attempts with older quiz answers and card reviews", () => {
  const data = workspace({
    attempts: [attempt("Keys", 1, { id: "rec", kind: "written", at: ago(2) }), attempt("Keys", 1, { spaceId: "other" })],
    quizzes: {
      q1: quiz("q1", "Normalisation", [true, false, null], { createdAt: ago(5) }),
      q2: quiz("q2", undefined, [true], { createdAt: ago(4) }),
      q3: quiz("q3", "Something unrelated", [true]),
      q4: quiz("q4", "Normalisation", [true], { spaceId: "other" }),
    },
    cards: [
      card("c1", { conceptId: "keys" }),
      card("c2", { topic: "Functional dependencies" }),
      card("c3", { front: "What does an SQL join do?" }),
      card("c4", { front: "Unrelated" }),
    ],
    reviews: [
      { at: ago(3), cardId: "c1", spaceId: "s1", rating: 4 },
      { at: ago(3.1), cardId: "c2", spaceId: "s1", rating: 2 },
      { at: ago(3.2), cardId: "c3", spaceId: "s1", rating: 1 },
      { at: ago(3.3), cardId: "c4", spaceId: "s1", rating: 3 },
      { at: ago(3.4), cardId: "deleted", spaceId: "s1", rating: 3 },
    ],
  });
  data.quizzes.q2.questions[0].prompt = "Which normalisation step removes partial dependencies?";
  data.quizzes.q2.questions[0].conceptId = "keys";
  const found = evidence(data, space(), course);
  const brief = found.map((item) => `${item.kind}:${item.conceptId}:${item.score}`);
  assert.deepEqual(brief, [
    "choice:normalisation:1",
    "choice:normalisation:0",
    "choice:keys:1",
    "card:sql-joins:0",
    "card:functional-dependencies:0.5",
    "card:keys:1",
    "written:keys:1",
  ]);
  assert.ok(found.every((item) => item.spaceId === "s1"));
  const derived = found.filter((item) => item.id !== "rec");
  assert.ok(derived.every((item) => item.ref && item.id.includes(item.ref)));
  assert.equal(derived[0].ref, quizRef("q1", 0));
  assert.equal(derived[0].at, data.quizzes.q1.createdAt);
  assert.equal(derived[5].ref, reviewRef("c1", ago(3)));
  // Deterministic: the same data gives the same ids every time.
  assert.deepEqual(evidence(data, space(), course), found);
});

test("an answer that was recorded as an attempt is not derived and counted again", () => {
  const reviewAt = ago(1);
  const base = workspace({
    quizzes: { q1: quiz("q1", "Normalisation", [true, true]) },
    cards: [card("c1", { conceptId: "keys" })],
    reviews: [
      { at: ago(9), cardId: "c1", spaceId: "s1", rating: 3 },
      { at: reviewAt, cardId: "c1", spaceId: "s1", rating: 3 },
    ],
  });
  assert.equal(evidence(base, space(), course).length, 4);

  const exact = workspace({
    ...base,
    attempts: [
      attempt("Normalisation", 1, { ref: quizRef("q1", 0) }),
      attempt("Keys", 1, { kind: "card", ref: reviewRef("c1", reviewAt), at: reviewAt }),
    ],
  });
  const counted = evidence(exact, space(), course);
  assert.equal(counted.length, 4, "two recorded, one quiz answer and one older review derived");
  assert.equal(new Set(counted.map((item) => item.ref)).size, 4);
  assert.equal(counted.filter((item) => item.conceptId === "normalisation").length, 2);

  // Attempts that name the whole quiz, or just the card, also cover their answers.
  const loose = workspace({
    ...base,
    attempts: [
      attempt("Normalisation", 1, { ref: "q1" }),
      attempt("Normalisation", 1, { ref: "q1" }),
      attempt("Keys", 1, { kind: "card", ref: "c1", at: reviewAt }),
    ],
  });
  const result = evidence(loose, space(), course);
  assert.equal(result.filter((item) => item.kind === "choice").length, 2);
  assert.deepEqual(
    result.filter((item) => item.kind === "card").map((item) => item.at),
    [ago(9), reviewAt],
    "the review from before attempts were recorded is still derived, the recorded one is not repeated",
  );

  // Recording through recordAttempt and then reading evidence gives the same count as before.
  let live = base;
  base.quizzes.q1.questions.forEach((question, index) => {
    live = recordAttempt(live, { spaceId: "s1", conceptId: "normalisation", kind: "choice", score: question.selectedIndex === question.correctIndex ? 1 : 0, ref: quizRef("q1", index) });
  });
  assert.equal(evidence(live, space(), course).filter((item) => item.kind === "choice").length, 2);
});

test("mastery says not enough evidence below the threshold and gives no level", () => {
  assert.equal(MIN_EVIDENCE, 4);
  const none = masteryFor(course, [], NOW);
  assert.deepEqual(none.map((item) => item.concept.id), course.map((item) => item.id));
  for (const item of none) {
    assert.equal(item.mean, null);
    assert.equal(item.enough, false);
    assert.equal(item.level, "unknown");
    assert.equal(item.attempts, 0);
    assert.deepEqual([item.low, item.high], [0, 1]);
    assert.equal(item.lastAt, undefined);
  }
  // Three perfect answers are still not enough to call it.
  const three = masteryFor(course, many("Keys", [1, 1, 1]), NOW).find((item) => item.concept.id === "keys")!;
  assert.equal(three.attempts, 3);
  assert.equal(three.enough, false);
  assert.equal(three.level, "unknown");
  assert.ok(three.mean !== null && three.mean > 0.5);
  // Card ratings count half: seven of them are 3.5, still short; eight reach 4.
  const cards = (count: number) =>
    masteryFor(course, many("Keys", Array(count).fill(1), { kind: "card" }), NOW).find((item) => item.concept.id === "keys")!;
  assert.equal(cards(7).enough, false);
  assert.equal(cards(8).enough, true);
  // Old evidence fades: four answers from two months ago weigh as one.
  const old = masteryFor(course, many("Keys", [1, 1, 1, 1], { at: ago(60) }), NOW).find((item) => item.concept.id === "keys")!;
  assert.equal(old.enough, false);
  assert.equal(old.attempts, 4);
  // But four answers from last week still count; the verdict does not flicker day to day.
  const week = masteryFor(course, many("Keys", [1, 1, 1, 1], { at: ago(7) }), NOW).find((item) => item.concept.id === "keys")!;
  assert.equal(week.enough, true);
});

test("mastery follows the Beta posterior, its interval and the level rules", () => {
  const of = (attempts: Attempt[]) => masteryFor([keys], attempts, NOW)[0];
  const four = of(many("Keys", [1, 1, 1, 1]));
  assert.ok(Math.abs(four.mean! - 5 / 6) < 1e-9, "Beta(1+4, 1+0)");
  assert.equal(four.enough, true);
  assert.equal(four.level, "secure");
  assert.ok(four.low < four.mean! && four.mean! < four.high && four.low >= 0.6 && four.high <= 1);
  assert.equal(four.lastAt, ago(0));

  const mixed = of(many("Keys", [1, 1, 1, 0]));
  assert.ok(Math.abs(mixed.mean! - 4 / 6) < 1e-9);
  assert.equal(mixed.level, "developing");

  const weak = of(many("Keys", [0, 0, 1, 0]));
  assert.ok(Math.abs(weak.mean! - 2 / 6) < 1e-9);
  assert.equal(weak.level, "weak");
  assert.ok(weak.low >= 0 && weak.high < 0.8);

  // A high mean with a wide interval is not yet secure: 3 written answers at 0.9.
  const few = of(many("Keys", [0.9, 0.9, 0.9], { kind: "written" }));
  assert.equal(few.enough, true);
  assert.ok(few.mean! < 0.8 || few.low < 0.6);
  assert.equal(few.level, "developing");

  // Written work outweighs recognition, and recent work outweighs old.
  const split = of([...many("Keys", [0, 0], { kind: "written" }), ...many("Keys", [1, 1])]);
  assert.ok(split.mean! < 0.5);
  const recovered = of([...many("Keys", [0, 0, 0, 0], { at: ago(90) }), ...many("Keys", [1, 1, 1, 1])]);
  assert.ok(recovered.mean! > 0.7);
  assert.equal(recovered.lastAt, ago(0));
  // More evidence narrows the interval.
  const lots = of(many("Keys", Array(40).fill(1)));
  assert.ok(lots.high - lots.low < four.high - four.low);
  // Scores outside 0..1 are clamped; attempts for other concepts are ignored.
  const odd = of([attempt("Keys", 7), attempt("Keys", -3), attempt("Elsewhere", 1), attempt("Keys", Number.NaN)]);
  assert.equal(odd.attempts, 2);
  assert.ok(Math.abs(odd.mean! - 0.5) < 1e-9);
});

test("a concept is blocked by prerequisites that are weak or not yet assessed", () => {
  const blocked = (attempts: Attempt[]) =>
    names(masteryFor(course, attempts, NOW).find((item) => item.concept.id === "normalisation")!.blockedBy);
  assert.deepEqual(blocked([]), ["Functional dependencies"]);
  assert.deepEqual(blocked(many("Functional dependencies", [0, 0, 0, 0])), ["Functional dependencies"]);
  assert.deepEqual(blocked(many("Functional dependencies", [1, 1, 1, 0])), []);
  assert.deepEqual(blocked(many("Functional dependencies", [1, 1, 1, 1])), []);
});

test("course readiness reports counts and withholds an average until half is assessed", () => {
  assert.deepEqual(courseReadiness([]), { assessed: 0, total: 0, secure: 0, mean: null });
  const one = courseReadiness(masteryFor(course, many("Keys", [1, 1, 1, 1]), NOW));
  assert.deepEqual(one, { assessed: 1, total: 4, secure: 1, mean: null });
  const half = courseReadiness(
    masteryFor(course, [...many("Keys", [1, 1, 1, 1]), ...many("SQL joins", [1, 0, 0, 0])], NOW),
  );
  assert.equal(half.assessed, 2);
  assert.equal(half.secure, 1);
  assert.ok(Math.abs(half.mean! - (5 / 6 + 2 / 6) / 2) < 1e-9);
});

test("the next concept is the weakest, unless a weak or unknown prerequisite comes first", () => {
  const next = (attempts: Attempt[], list = course) => nextConcept(masteryFor(list, attempts, NOW))?.concept.name ?? null;
  assert.equal(next([], []), null);
  // Nothing assessed: start at the beginning, in prerequisite order.
  assert.equal(next([]), "Keys");
  assert.equal(next(many("Normalisation", [1])), "Keys");
  // Weak with secure foundations: study it directly.
  const foundations = [...many("Keys", [1, 1, 1, 1]), ...many("Functional dependencies", [1, 1, 1, 1])];
  assert.equal(next([...foundations, ...many("Normalisation", [0, 0, 0, 0])]), "Normalisation");
  // Weak with a weak prerequisite: the prerequisite is chosen before its dependent.
  assert.equal(
    next([...many("Keys", [1, 1, 1, 1]), ...many("Functional dependencies", [0, 1, 0, 0]), ...many("Normalisation", [0, 0, 0, 0])]),
    "Functional dependencies",
  );
  // Weak with an unassessed chain underneath: go to the bottom of it.
  assert.equal(next(many("Normalisation", [0, 0, 0, 0])), "Keys");
  assert.equal(next([...many("Keys", [1, 1, 1, 1]), ...many("Normalisation", [0, 0, 0, 0])]), "Functional dependencies");
  // The weakest of several is chosen.
  assert.equal(next([...many("SQL joins", [0, 0, 0, 0]), ...many("Keys", [1, 1, 0, 0])]), "SQL joins");
  // Assessed concepts all secure: move to the next unassessed one.
  assert.equal(next(many("Keys", [1, 1, 1, 1])), "Functional dependencies");
  // Everything secure: nothing left.
  assert.equal(next(course.flatMap((item) => many(item.name, [1, 1, 1, 1]))), null);
  // A prerequisite cycle does not hang.
  const loop = [concept("A", ["B"]), concept("B", ["A"])];
  assert.ok(["A", "B"].includes(next(many("A", [0, 0, 0, 0]), loop)!));
});

test("recording an attempt adds an id and time, clamps the score and caps the history", () => {
  const start = workspace();
  const once = recordAttempt(start, { spaceId: "s1", conceptId: "keys", kind: "written", score: 1.4, ref: "p1" });
  assert.equal(start.attempts.length, 0, "the original workspace is not modified");
  assert.equal(once.attempts.length, 1);
  assert.equal(once.attempts[0].score, 1);
  assert.equal(once.attempts[0].ref, "p1");
  assert.ok(once.attempts[0].id.length > 8);
  assert.ok(Math.abs(Date.parse(once.attempts[0].at) - Date.now()) < 5000);
  const twice = recordAttempt(once, { spaceId: "s1", conceptId: "keys", kind: "choice", score: -2, at: "2026-12-01T00:00:00.000Z" });
  assert.equal(twice.attempts[1].score, 0);
  assert.equal(twice.attempts[1].at, "2026-12-01T00:00:00.000Z");
  assert.notEqual(twice.attempts[0].id, twice.attempts[1].id);

  const full = workspace({
    attempts: Array.from({ length: 5000 }, (_, index) =>
      attempt("Keys", 1, { id: `old${index}`, at: new Date(Date.UTC(2026, 0, 1) + index * 60000).toISOString() }),
    ),
  });
  const capped = recordAttempt(full, { spaceId: "s1", conceptId: "keys", kind: "choice", score: 1, at: ago(0) });
  assert.equal(capped.attempts.length, 5000);
  assert.ok(!capped.attempts.some((item) => item.id === "old0"), "the oldest attempt is dropped");
  assert.ok(capped.attempts.some((item) => item.id === "old1"));
  assert.equal(capped.attempts[capped.attempts.length - 1].at, ago(0));
});

const courseSpace = (extra: Partial<Space> = {}) => space({ concepts: course, ...extra });
const dueCardsFor = (count: number, spaceId = "s1") =>
  Array.from({ length: count }, (_, index) =>
    card(`${spaceId}-due${index}`, { spaceId, reviews: 1, intervalDays: 1, dueAt: ago(count - index) }),
  );

test("a session plans due cards, then teaching and practice on the next concept, then a wrap-up", () => {
  const data = workspace({
    cards: [
      ...dueCardsFor(15),
      card("new", {}),
      card("later", { reviews: 2, intervalDays: 9, dueAt: new Date(NOW.getTime() + 5 * DAY).toISOString() }),
      card("other", { spaceId: "s2", dueAt: ago(3) }),
    ],
    attempts: [...many("Keys", [1, 1, 1, 1]), ...many("Functional dependencies", [0, 0, 1, 0]), ...many("Normalisation", [0, 0, 0, 0])],
  });
  const plan = planSession(data, courseSpace(), [], NOW);
  assert.equal(plan.spaceId, "s1");
  assert.equal(plan.minutes, 20);
  assert.deepEqual(plan.steps.map((step) => step.kind), ["cards", "teach", "practice", "wrap"]);
  const cards = plan.steps[0] as { kind: "cards"; cardIds: string[] };
  assert.equal(cards.cardIds.length, 12);
  assert.equal(cards.cardIds[0], "s1-due0", "most overdue first");
  assert.ok(!cards.cardIds.includes("later") && !cards.cardIds.includes("other"));
  assert.equal(plan.focus?.concept.name, "Functional dependencies");
  assert.deepEqual(plan.steps[1], { kind: "teach", conceptId: "functional-dependencies" });
  assert.deepEqual(plan.steps[2], { kind: "practice", conceptId: "functional-dependencies", count: 5 });
  assert.equal(plan.reason, "Functional dependencies comes before Normalisation, which you are finding hard.");

  const short = planSession(data, courseSpace(), [], NOW, 10);
  assert.equal(short.minutes, 10);
  assert.equal((short.steps[0] as { cardIds: string[] }).cardIds.length, 6);
  assert.equal((short.steps[2] as { count: number }).count, 3);
  const long = planSession(data, courseSpace(), [], NOW, 40);
  assert.equal((long.steps[0] as { cardIds: string[] }).cardIds.length, 16, "every due card, the new one last");
  assert.equal((long.steps[0] as { cardIds: string[] }).cardIds[15], "new");
  assert.equal((long.steps[2] as { count: number }).count, 10);
});

test("a session explains itself in one plain sentence for each situation", () => {
  const reason = (data: WorkspaceData, where = courseSpace()) => planSession(data, where, [], NOW);
  const fresh = reason(workspace());
  assert.deepEqual(fresh.steps.map((step) => step.kind), ["teach", "practice", "wrap"]);
  assert.equal(fresh.focus?.concept.name, "Keys");
  assert.equal(fresh.reason, "No practice recorded yet, so this starts at the beginning of the course.");

  const thin = reason(workspace({ attempts: many("Normalisation", [1]) }));
  assert.equal(thin.focus?.concept.name, "Keys");
  assert.match(thin.reason, /^Not enough practice recorded yet/);

  const foundations = [...many("Keys", [1, 1, 1, 1]), ...many("Functional dependencies", [1, 1, 1, 1])];
  assert.equal(
    reason(workspace({ attempts: [...foundations, ...many("Normalisation", [0, 0, 0, 0])] })).reason,
    "Normalisation is the topic you are finding hardest.",
  );
  assert.equal(
    reason(workspace({ attempts: [...foundations, ...many("Normalisation", [1, 1, 1, 0])] })).reason,
    "Normalisation is the topic with the most room to improve.",
  );
  assert.equal(
    reason(workspace({ attempts: foundations })).reason,
    "Normalisation is the next topic without enough practice to judge.",
  );

  const allSecure = course.flatMap((item) => many(item.name, [1, 1, 1, 1]));
  const done = reason(workspace({ attempts: allSecure }));
  assert.equal(done.focus, null);
  assert.deepEqual(done.steps, [{ kind: "wrap" }]);
  assert.equal(done.reason, "Every topic is secure and no cards are due.");
  const review = reason(workspace({ attempts: allSecure, cards: dueCardsFor(2) }));
  assert.deepEqual(review.steps.map((step) => step.kind), ["cards", "wrap"]);
  assert.equal(review.reason, "Every topic is secure, so this session is card review only.");

  const empty = reason(workspace(), space({ documentIds: [] }));
  assert.deepEqual(empty.steps, [{ kind: "wrap" }]);
  assert.match(empty.reason, /no topics or cards yet/);
  for (const plan of [fresh, thin, done, review, empty]) {
    assert.doesNotMatch(plan.reason, /!/);
    assert.match(plan.reason, /\.$/);
  }
});

test("a session works from document headings and older quiz answers when nothing else is stored", () => {
  const documents = [doc("d1", "Databases", "1. Normalisation\n2. Transactions")];
  // Five answers from yesterday: a little decayed, still above the threshold.
  const data = workspace({ quizzes: { q1: quiz("q1", "Transactions", [false, false, false, false, false]) } });
  const plan = planSession(data, space(), documents, NOW);
  assert.equal(plan.focus?.attempts, 5);
  assert.equal(plan.focus?.concept.name, "Transactions");
  assert.equal(plan.focus?.level, "weak");
  assert.equal(plan.reason, "Transactions is the topic you are finding hardest.");
});

test("today's session picks the course by exam date, then due cards, then weakest concept", () => {
  assert.equal(todaysSession(workspace(), [], NOW), null);
  assert.equal(todaysSession(workspace({ spaces: [space({ documentIds: [] })] }), [], NOW), null);

  const day = (offset: number) => dateValue(new Date(NOW.getTime() + offset * DAY));
  const a = space({ id: "a", name: "A", concepts: [concept("Alpha")] }),
    b = space({ id: "b", name: "B", concepts: [concept("Beta")] }),
    c = space({ id: "c", name: "C", concepts: [concept("Gamma")], documentIds: [] });
  const cards = [...dueCardsFor(1, "a"), ...dueCardsFor(3, "b"), ...dueCardsFor(2, "c")];

  // Nearest exam that has not passed wins, even over more due cards.
  const exams = workspace({
    spaces: [{ ...a, examDate: day(-2) }, { ...b, examDate: day(30) }, { ...c, examDate: day(6) }],
    cards,
  });
  assert.equal(todaysSession(exams, [], NOW)?.spaceId, "c");
  assert.equal(todaysSession({ ...exams, spaces: [{ ...a, examDate: day(0) }, exams.spaces[1], exams.spaces[2]] }, [], NOW)?.spaceId, "a");
  // No upcoming exam: most due cards.
  const due = workspace({ spaces: [{ ...a, examDate: day(-2) }, b, c], cards });
  const plan = todaysSession(due, [], NOW)!;
  assert.equal(plan.spaceId, "b");
  assert.equal(plan.steps[0].kind, "cards");
  assert.equal(plan.focus?.concept.name, "Beta");
  // No cards due: the course with the weakest assessed concept.
  const weakest = workspace({
    spaces: [a, b],
    attempts: [
      ...many("Alpha", [1, 1, 0, 0], { spaceId: "a" }),
      ...many("Beta", [0, 0, 0, 0], { spaceId: "b" }),
    ],
  });
  assert.equal(todaysSession(weakest, [], NOW)?.spaceId, "b");
  // Nothing to go on: the first course.
  assert.equal(todaysSession(workspace({ spaces: [a, b] }), [], NOW)?.spaceId, "a");
  // A course with only cards counts; one with neither does not.
  assert.equal(todaysSession(workspace({ spaces: [{ ...c, id: "empty" }, c], cards: dueCardsFor(1, "c") }), [], NOW)?.spaceId, "c");
});

test("a session counts as done today only for that course and that local date", () => {
  const local = new Date(2026, 11, 13, 9, 30),
    lateYesterday = new Date(2026, 11, 12, 23, 50),
    earlyToday = new Date(2026, 11, 13, 0, 10);
  const session = (at: Date, spaceId = "s1") => ({ id: `${spaceId}${at.getTime()}`, spaceId, at: at.toISOString(), minutes: 20, cards: 3, questions: 5, correct: 4 });
  assert.equal(sessionDoneToday(workspace(), "s1", local), false);
  assert.equal(sessionDoneToday(workspace({ sessions: [session(lateYesterday)] }), "s1", local), false);
  assert.equal(sessionDoneToday(workspace({ sessions: [session(earlyToday, "s2")] }), "s1", local), false);
  assert.equal(sessionDoneToday(workspace({ sessions: [session(lateYesterday), session(earlyToday)] }), "s1", local), true);
  assert.equal(sessionDoneToday(workspace({ sessions: [{ ...session(earlyToday), at: "not a date" }] }), "s1", local), false);
});

test("the diagnostic starts with the concepts most others depend on", () => {
  // Keys supports two concepts (through a chain), Functional dependencies one.
  assert.deepEqual(names(diagnosticConcepts(course)), ["Keys", "Functional dependencies", "Normalisation", "SQL joins"]);
  assert.deepEqual(names(diagnosticConcepts(course, 2)), ["Keys", "Functional dependencies"]);
  const wide = [
    concept("Leaf one", ["Root"]),
    concept("Leaf two", ["Root"]),
    concept("Leaf three", ["Middle"]),
    concept("Middle", ["Root"]),
    concept("Root"),
    concept("Alone"),
    concept("Other"),
    concept("Extra"),
  ];
  const picked = diagnosticConcepts(wide);
  assert.equal(picked.length, 6);
  assert.deepEqual(names(picked).slice(0, 2), ["Root", "Middle"]);
  assert.deepEqual(names(picked).slice(2), ["Leaf one", "Leaf two", "Leaf three", "Alone"], "then prerequisite order");
  const loop = [concept("A", ["B"]), concept("B", ["A"]), concept("C", ["A"])];
  assert.equal(diagnosticConcepts(loop).length, 3);
  assert.deepEqual(diagnosticConcepts([]), []);
  assert.deepEqual(diagnosticConcepts(course, 0), []);
});
