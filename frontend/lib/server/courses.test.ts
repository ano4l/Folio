import { test } from "node:test";
import assert from "node:assert/strict";
// @ts-ignore Node's native test runner needs the .ts extension.
import { attemptRoom, canManage, classBand, classStats, CLASS_THRESHOLD, CourseError, isMissingRelation, JOIN_ALPHABET, normalizeJoinCode, publicCourse, randomCode, validateAttempts, validateCourse } from "./courses.ts";

test("join codes are eight characters from an alphabet with no look-alikes", () => {
  assert.equal(JOIN_ALPHABET.length, 31);
  assert.doesNotMatch(JOIN_ALPHABET, /[ILO01]/);
  const codes = new Set(Array.from({ length: 200 }, () => randomCode()));
  for (const code of codes) assert.match(code, /^[A-HJKMNP-Z2-9]{8}$/);
  assert.ok(codes.size > 195, "codes come from a random source, not a counter");
  let next = 0;
  assert.equal(randomCode(8, max => { assert.equal(max, 31); return next++; }), "ABCDEFGH");
});

test("typed join codes are normalised and anything else is refused", () => {
  assert.equal(normalizeJoinCode(" abcd-2345 "), "ABCD2345");
  assert.equal(normalizeJoinCode("ABCD2345"), "ABCD2345");
  for (const bad of ["ABCD234", "ABCD23456", "ABCD234O", "ABCD2341", "ABCD234!", "", null, 12345678, "A".repeat(200)])
    assert.equal(normalizeJoinCode(bad), null);
});

const concept = (id: string, extra: Record<string, unknown> = {}) => ({ id, name: `Concept ${id}`, prereqs: [], ...extra });

test("a published course keeps only shareable concept fields", () => {
  const course = validateCourse({
    id: "0B0F4C62-2F0B-4D0E-9D55-6F4F2F1F7A10", code: " ITDSA2-B12 ", institution: "Eduvos", name: "  Data   structures ",
    concepts: [
      concept("arrays", { documentId: "9f0b9c0e-1111-4222-8333-444455556666", page: 3, origin: "ai" }),
      concept("lists", { prereqs: ["arrays", "arrays", "lists", "missing", 7] }),
    ],
    ownerId: "someone-else",
  });
  assert.deepEqual(course, {
    id: "0b0f4c62-2f0b-4d0e-9d55-6f4f2f1f7a10", code: "ITDSA2-B12", institution: "Eduvos", name: "Data structures",
    concepts: [
      { id: "arrays", name: "Concept arrays", prereqs: [] },
      { id: "lists", name: "Concept lists", prereqs: ["arrays"] },
    ],
  });
  assert.equal(validateCourse({ name: "Maths", concepts: [] }).id, null);
});

test("course input is validated and size-limited", () => {
  const base = { code: "C1", institution: "U", name: "Course", concepts: [concept("a")] };
  const rejects = (input: unknown, message: RegExp) => assert.throws(() => validateCourse(input), (error: unknown) =>
    error instanceof CourseError && error.status === 400 && message.test(error.message));
  rejects(null, /Invalid course/);
  rejects({ ...base, id: "not-a-uuid" }, /Invalid course id/);
  rejects({ ...base, name: "" }, /name of at most 120 characters/);
  rejects({ ...base, name: "x".repeat(121) }, /name of at most 120 characters/);
  rejects({ ...base, code: "x".repeat(41) }, /course code of at most 40 characters/);
  rejects({ ...base, institution: 5 }, /institution name of at most 120 characters/);
  rejects({ ...base, institution: "x".repeat(121) }, /institution name of at most 120 characters/);
  rejects({ ...base, concepts: "none" }, /at most 60 concepts/);
  rejects({ ...base, concepts: Array.from({ length: 61 }, (_, index) => concept(`c${index}`)) }, /at most 60 concepts/);
  rejects({ ...base, concepts: [concept("a"), concept("a")] }, /share the same id/);
  rejects({ ...base, concepts: [{ id: "a", name: "x".repeat(121), prereqs: [] }] }, /at most 120 characters/);
  rejects({ ...base, concepts: [{ id: "x".repeat(121), name: "A", prereqs: [] }] }, /Invalid concept id/);
  rejects({ ...base, concepts: [{ id: "", name: "A", prereqs: [] }] }, /Invalid concept id/);
  rejects({ ...base, concepts: [{ id: "a", name: "A", prereqs: "b" }] }, /prerequisites/);
  assert.equal(validateCourse({ ...base, concepts: Array.from({ length: 60 }, (_, index) => concept(`c${index}`)) }).concepts.length, 60);
  // The limits are inclusive: 120 for names and the institution, 40 for the code.
  const widest = validateCourse({ code: "c".repeat(40), institution: "i".repeat(120), name: "n".repeat(120), concepts: [{ id: "d".repeat(120), name: "m".repeat(120), prereqs: [] }] });
  assert.deepEqual([widest.code.length, widest.institution.length, widest.name.length, widest.concepts[0].id.length, widest.concepts[0].name.length], [40, 120, 120, 120, 120]);
});

test("reading by join code exposes only the public fields", () => {
  const row = {
    id: "course-id", owner_id: "owner-uuid", code: "C1", institution: "U", name: "Course", policy: "guided", join_code: "ABCD2345",
    concepts: [{ id: "a", name: "A", prereqs: ["b", 4], documentId: "private-doc" }, { name: "no id" }, "junk"],
  };
  assert.deepEqual(publicCourse(row, 12), {
    id: "course-id", code: "C1", institution: "U", name: "Course", policy: "guided", members: 12,
    concepts: [{ id: "a", name: "A", prereqs: ["b"] }],
  });
});

test("only owners and tutors manage a course", () => {
  assert.deepEqual(["owner", "tutor", "member", "admin", undefined, null].map(canManage), [true, true, false, false, false, false]);
});

test("a missing table or function is recognised, other failures are not", () => {
  assert.deepEqual(["42P01", "PGRST205", "PGRST202", "42883", "23505", "57014", undefined].map(isMissingRelation),
    [true, true, true, true, false, false, false]);
});

const NOW = Date.parse("2026-12-13T10:00:00Z");
const attempt = (extra: Record<string, unknown> = {}) => ({ conceptId: "a", score: 0.5, kind: "choice", at: "2026-12-13T09:00:00Z", ...extra });

test("attempts are limited to 200 and to the course's own concepts", () => {
  const ids = new Set(["a", "b"]);
  assert.throws(() => validateAttempts({}, ids, NOW), /list of attempts/);
  assert.throws(() => validateAttempts(Array.from({ length: 201 }, () => attempt()), ids, NOW), /at most 200/);
  const rows = validateAttempts([
    attempt(),
    attempt(), // The same attempt sent twice is stored once.
    attempt({ conceptId: "b", score: 1, kind: "paper", at: "2026-12-12T08:00:00+02:00" }),
    attempt({ conceptId: "not-in-course" }),
    attempt({ score: 1.2 }), attempt({ score: -0.1 }), attempt({ score: "0.5" }), attempt({ score: NaN }),
    attempt({ kind: "guess" }),
    attempt({ at: "yesterday" }), attempt({ at: "2031-01-01T00:00:00Z" }), attempt({ at: "2019-01-01T00:00:00Z" }),
    null, "junk",
  ], ids, NOW);
  assert.deepEqual(rows, [
    { conceptId: "a", kind: "choice", score: 0.5, at: "2026-12-13T09:00:00.000Z" },
    { conceptId: "b", kind: "paper", score: 1, at: "2026-12-12T06:00:00.000Z" },
  ]);
  assert.equal(validateAttempts(Array.from({ length: 200 }, (_, index) => attempt({ at: new Date(NOW - index * 1000).toISOString() })), ids, NOW).length, 200);
});

test("stored attempts are capped for each member of a course", () => {
  assert.deepEqual(attemptRoom(0, 200), { accept: 200, dropped: 0, full: false });
  assert.deepEqual(attemptRoom(1900, 200), { accept: 100, dropped: 100, full: false });
  assert.deepEqual(attemptRoom(2000, 200), { accept: 0, dropped: 200, full: true });
  assert.deepEqual(attemptRoom(2500, 1), { accept: 0, dropped: 1, full: true });
  assert.deepEqual(attemptRoom(1999, 1), { accept: 1, dropped: 0, full: false });
  assert.deepEqual(attemptRoom(3, 10, 5), { accept: 2, dropped: 8, full: false });
});

const CONCEPTS = [{ id: "a", name: "Arrays" }, { id: "b", name: "Lists" }, { id: "c", name: "Trees" }];
const learners = (count: number, conceptId: string, score: (index: number) => number) =>
  Array.from({ length: count }, (_, index) => ({ userId: `u${index}`, conceptId, score: score(index) }));
const WITHHELD = { learners: null, mean: null, band: null, withheld: true };

test("below ten learners a concept shows neither a mean nor a learner count", () => {
  const stats = classStats(CONCEPTS, [...learners(10, "a", () => 0.6), ...learners(9, "b", () => 0.9)]);
  assert.equal(CLASS_THRESHOLD, 10);
  assert.deepEqual(stats, {
    learners: 10, threshold: 10,
    concepts: [
      { conceptId: "a", name: "Arrays", learners: 10, mean: 0.6, band: "developing", withheld: false },
      { conceptId: "b", name: "Lists", ...WITHHELD },
      { conceptId: "c", name: "Trees", ...WITHHELD },
    ],
  });
  // Nine learners and no learners look the same from outside.
  assert.deepEqual({ ...stats.concepts[1], conceptId: "", name: "" }, { ...stats.concepts[2], conceptId: "", name: "" });
});

test("the overall learner count is withheld below the threshold too", () => {
  assert.equal(classStats(CONCEPTS, learners(9, "a", () => 1)).learners, null);
  assert.equal(classStats(CONCEPTS, []).learners, null);
});

test("many attempts by nine learners never reach the threshold", () => {
  const scores = Array.from({ length: 90 }, (_, index) => ({ userId: `u${index % 9}`, conceptId: "a", score: 1 }));
  assert.deepEqual(classStats(CONCEPTS, scores).concepts[0], { conceptId: "a", name: "Arrays", ...WITHHELD });
});

test("the class mean is the mean of each learner's own mean", () => {
  // One learner answers 40 times at 1.0; nine learners answer once at 0.0.
  const scores = [
    ...Array.from({ length: 40 }, () => ({ userId: "keen", conceptId: "a", score: 1 })),
    ...learners(9, "a", () => 0),
  ];
  assert.equal(classStats(CONCEPTS, scores).concepts[0].mean, 0.1);
  const mixed = [...learners(10, "a", index => index / 10), { userId: "u0", conceptId: "a", score: 1 }];
  // u0 averages 0.5; the others are 0.1 to 0.9.
  assert.equal(classStats(CONCEPTS, mixed).concepts[0].mean, 0.5);
});

test("means are rounded to one decimal place and given a band", () => {
  const at = (score: number) => classStats(CONCEPTS, learners(10, "a", () => score)).concepts[0];
  assert.deepEqual([at(0.44).mean, at(0.44).band], [0.4, "weak"]);
  assert.deepEqual([at(0.46).mean, at(0.46).band], [0.5, "developing"]);
  assert.deepEqual([at(0.74).mean, at(0.74).band], [0.7, "developing"]);
  assert.deepEqual([at(0.76).mean, at(0.76).band], [0.8, "secure"]);
  assert.deepEqual([at(1).mean, at(1).band], [1, "secure"]);
  assert.deepEqual([at(0).mean, at(0).band], [0, "weak"]);
  assert.deepEqual([0, 0.49, 0.5, 0.79, 0.8, 1].map(classBand), ["weak", "weak", "developing", "developing", "secure", "secure"]);
});

test("learner counts move in steps of five, so one learner arriving does not show", () => {
  const counts = [10, 11, 14, 15, 19, 20, 23].map(count => {
    const stats = classStats(CONCEPTS, learners(count, "a", () => 0.6));
    assert.equal(stats.learners, stats.concepts[0].learners);
    return stats.concepts[0].learners;
  });
  assert.deepEqual(counts, [10, 10, 10, 15, 15, 20, 20]);
});

test("away from a rounding boundary, an eleventh learner leaves both readings unchanged", () => {
  const before = classStats(CONCEPTS, learners(10, "a", () => 0.62));
  // Whatever the newcomer scored, count and mean read the same as before.
  // (Next to a boundary the rounded mean can still step by 0.1: see classStats.)
  for (const score of [0.3, 0.6, 0.9]) {
    const after = classStats(CONCEPTS, [...learners(10, "a", () => 0.62), { userId: "new", conceptId: "a", score }]);
    assert.deepEqual(after, before);
  }
});

test("staff scores are left out and cannot be used to reach the threshold", () => {
  const scores = [...learners(9, "a", () => 0.4), { userId: "tutor", conceptId: "a", score: 1 }];
  const stats = classStats(CONCEPTS, scores, { exclude: new Set(["tutor"]) });
  assert.deepEqual(stats.concepts[0], { conceptId: "a", name: "Arrays", ...WITHHELD });
  assert.equal(stats.learners, null);
});

test("the threshold cannot be lowered, unknown concepts are ignored and no student is identified", () => {
  const scores = [...learners(10, "a", () => 0.7), ...learners(10, "removed", () => 1), { userId: "", conceptId: "a", score: 1 }, { userId: "x", conceptId: "a", score: NaN }];
  const stats = classStats(CONCEPTS, scores, { threshold: 1 });
  assert.equal(stats.threshold, 10);
  assert.equal(stats.learners, 10);
  assert.equal(classStats(CONCEPTS, learners(5, "a", () => 1), { threshold: 2 }).concepts[0].withheld, true);
  assert.equal(classStats(CONCEPTS, learners(12, "a", () => 1), { threshold: 20 }).concepts[0].withheld, true);
  assert.doesNotMatch(JSON.stringify(stats), /u\d|userId/);
});
