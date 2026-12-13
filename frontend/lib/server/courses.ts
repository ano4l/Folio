import { randomInt } from "node:crypto";

/**
 * Rules for shared courses that need no database: join codes, input limits,
 * and the class statistics with their privacy threshold.
 */

/** No I, L, O, 0 or 1: a code read aloud or copied by hand stays unambiguous. */
export const JOIN_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const JOIN_CODE_LENGTH = 8;
export const MAX_COURSE_CONCEPTS = 60;
export const MAX_ATTEMPTS = 200;
/** Most attempts kept for one member of one course. Past this nothing more is stored. */
export const MAX_STORED_ATTEMPTS = 2000;
export const MAX_NAME_CHARS = 120;
export const MAX_INSTITUTION_CHARS = 120;
export const MAX_CODE_CHARS = 40;
export const MAX_CONCEPT_ID_CHARS = 120;
/** Nothing about a concept is shown to course staff until this many learners have tried it. */
export const CLASS_THRESHOLD = 10;
export const ATTEMPT_KINDS = ["choice", "written", "card", "paper", "diagnostic"] as const;
export type CourseRole = "owner" | "tutor" | "member";

/** An error the API layer turns into a response with this status and message. */
export class CourseError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "CourseError";
    this.status = status;
  }
}

/** A code from the unambiguous alphabet, drawn from the system's secure random source. */
export function randomCode(length = JOIN_CODE_LENGTH, pick: (max: number) => number = randomInt): string {
  let code = "";
  for (let index = 0; index < length; index++) code += JOIN_ALPHABET[pick(JOIN_ALPHABET.length)];
  return code;
}

/** A typed join code in canonical form, or null when it cannot be one. */
export function normalizeJoinCode(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 40) return null;
  const code = value.replace(/[\s-]/g, "").toUpperCase();
  if (code.length !== JOIN_CODE_LENGTH || [...code].some(character => !JOIN_ALPHABET.includes(character))) return null;
  return code;
}

/** PostgREST and PostgreSQL codes for a table or function that does not exist yet. */
export const isMissingRelation = (code: string | null | undefined) =>
  code === "42P01" || code === "PGRST205" || code === "PGRST202" || code === "42883";

export const canManage = (role: unknown): boolean => role === "owner" || role === "tutor";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (value: unknown): value is string => typeof value === "string" && UUID.test(value);

const clean = (value: unknown) =>
  typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim() : null;

export type SharedConcept = { id: string; name: string; prereqs: string[] };
export type CourseInput = { id: string | null; code: string; institution: string; name: string; concepts: SharedConcept[] };

/**
 * Checks a course a client wants to publish. Only what members need is kept:
 * a concept's id, name and prerequisites. Document ids and page numbers point
 * into the owner's private library and are never shared.
 */
export function validateCourse(input: unknown): CourseInput {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new CourseError(400, "Invalid course");
  const raw = input as Record<string, unknown>;
  if (raw.id !== undefined && raw.id !== null && !isUuid(raw.id)) throw new CourseError(400, "Invalid course id");
  const name = clean(raw.name), code = clean(raw.code ?? ""), institution = clean(raw.institution ?? "");
  if (!name || name.length > MAX_NAME_CHARS) throw new CourseError(400, `Give the course a name of at most ${MAX_NAME_CHARS} characters`);
  if (code === null || code.length > MAX_CODE_CHARS) throw new CourseError(400, `Use a course code of at most ${MAX_CODE_CHARS} characters`);
  if (institution === null || institution.length > MAX_INSTITUTION_CHARS) throw new CourseError(400, `Use an institution name of at most ${MAX_INSTITUTION_CHARS} characters`);
  if (!Array.isArray(raw.concepts) || raw.concepts.length > MAX_COURSE_CONCEPTS)
    throw new CourseError(400, `A shared course can have at most ${MAX_COURSE_CONCEPTS} concepts`);

  const concepts = raw.concepts.map(entry => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) throw new CourseError(400, "Invalid concept");
    const concept = entry as Record<string, unknown>;
    const id = typeof concept.id === "string" ? concept.id.trim() : "", conceptName = clean(concept.name);
    if (!id || id.length > MAX_CONCEPT_ID_CHARS || /[\u0000-\u001f\u007f]/.test(id)) throw new CourseError(400, "Invalid concept id");
    if (!conceptName || conceptName.length > MAX_NAME_CHARS) throw new CourseError(400, `Concept names must be at most ${MAX_NAME_CHARS} characters`);
    if (concept.prereqs !== undefined && (!Array.isArray(concept.prereqs) || concept.prereqs.length > MAX_COURSE_CONCEPTS))
      throw new CourseError(400, "Invalid concept prerequisites");
    return { id, name: conceptName, prereqs: (concept.prereqs || []) as unknown[] };
  });
  const ids = new Set(concepts.map(concept => concept.id));
  if (ids.size !== concepts.length) throw new CourseError(400, "Two concepts share the same id");
  return {
    id: isUuid(raw.id) ? raw.id.toLowerCase() : null, code, institution, name,
    concepts: concepts.map(concept => ({
      id: concept.id, name: concept.name,
      // A prerequisite must be another concept of this same course.
      prereqs: [...new Set(concept.prereqs.filter((id): id is string => typeof id === "string" && id !== concept.id && ids.has(id)))],
    })),
  };
}

/** Concepts as stored, re-checked on the way out so only safe fields are returned. */
export function storedConcepts(value: unknown): SharedConcept[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap(entry => {
    if (!entry || typeof entry !== "object") return [];
    const concept = entry as Record<string, unknown>;
    if (typeof concept.id !== "string" || typeof concept.name !== "string") return [];
    const prereqs = Array.isArray(concept.prereqs) ? concept.prereqs.filter((id): id is string => typeof id === "string") : [];
    return [{ id: concept.id, name: concept.name, prereqs }];
  }).slice(0, MAX_COURSE_CONCEPTS);
}

export type CourseRow = { id: string; code: string; institution: string; name: string; concepts: unknown; policy: string };
/** The fields anyone holding the join code may see. Nothing about the owner or members. */
export function publicCourse(row: CourseRow, members: number) {
  return {
    id: row.id, code: row.code, institution: row.institution, name: row.name,
    concepts: storedConcepts(row.concepts), policy: row.policy, members,
  };
}

export type AttemptRow = { conceptId: string; kind: string; score: number; at: string };

/**
 * Attempts a member reports for a course. The request as a whole must be a
 * list of at most 200; within it, an entry for a concept that is not part of
 * the course, with a score outside 0..1, an unknown kind or an impossible
 * time is left out rather than stored.
 */
export function validateAttempts(input: unknown, conceptIds: Set<string>, now = Date.now()): AttemptRow[] {
  if (!Array.isArray(input)) throw new CourseError(400, "Send a list of attempts");
  if (input.length > MAX_ATTEMPTS) throw new CourseError(400, `Send at most ${MAX_ATTEMPTS} attempts at a time`);
  const rows = new Map<string, AttemptRow>();
  for (const entry of input) {
    if (!entry || typeof entry !== "object") continue;
    const attempt = entry as Record<string, unknown>;
    if (typeof attempt.conceptId !== "string" || !conceptIds.has(attempt.conceptId)) continue;
    if (typeof attempt.kind !== "string" || !(ATTEMPT_KINDS as readonly string[]).includes(attempt.kind)) continue;
    if (typeof attempt.score !== "number" || !Number.isFinite(attempt.score) || attempt.score < 0 || attempt.score > 1) continue;
    if (typeof attempt.at !== "string" || attempt.at.length > 40) continue;
    const time = Date.parse(attempt.at);
    // Clocks drift, so a few minutes ahead is accepted; years away is not.
    if (!Number.isFinite(time) || time > now + 10 * 60_000 || time < now - 3 * 365 * 86_400_000) continue;
    const at = new Date(time).toISOString();
    rows.set(`${attempt.conceptId}|${attempt.kind}|${at}`, { conceptId: attempt.conceptId, kind: attempt.kind, score: attempt.score, at });
  }
  return [...rows.values()];
}

/**
 * How many of the reported attempts may still be stored for one member of one
 * course, so the table cannot grow without limit.
 */
export function attemptRoom(stored: number, incoming: number, cap = MAX_STORED_ATTEMPTS) {
  const room = Math.max(0, cap - Math.max(0, stored));
  const accept = Math.min(Math.max(0, incoming), room);
  return { accept, dropped: Math.max(0, incoming) - accept, full: room === 0 };
}

export type LearnerScore = { userId: string; conceptId: string; score: number };
export type ClassBand = "weak" | "developing" | "secure";
export type ClassConcept =
  | { conceptId: string; name: string; learners: number; mean: number; band: ClassBand; withheld: false }
  | { conceptId: string; name: string; learners: null; mean: null; band: null; withheld: true };
export type ClassStats = { learners: number | null; threshold: number; concepts: ClassConcept[] };

/** Counts are shown in steps of five, so one learner arriving does not show. */
const coarseCount = (count: number) => Math.floor(count / 5) * 5;
export const classBand = (mean: number): ClassBand => (mean < 0.5 ? "weak" : mean < 0.8 ? "developing" : "secure");

/**
 * Class statistics for the people who run a course, kept deliberately coarse.
 *
 * For each concept the figure is the mean of each learner's own mean score,
 * so one student who practises a lot does not outweigh the rest. Scores from
 * the course's own staff are left out.
 *
 * What is returned:
 * - Below `threshold` different learners, nothing about the concept: no mean
 *   and no learner count (`withheld: true`).
 * - At or above it, the mean rounded to the nearest 0.1, the band that
 *   rounded mean falls in, and the learner count rounded down to a multiple
 *   of five. The overall learner count follows the same two rules.
 * - Never anything about one student.
 *
 * What this does and does not prevent: rounding and stepped counts stop a
 * manager from subtracting two readings to recover the score of the one
 * learner who arrived in between; at most, a mean that was sitting next to a
 * rounding boundary steps by 0.1 and shows which side of the class mean that
 * learner fell on. They do not stop a manager who controls nine accounts
 * of their own: nine known scores plus one real student reach the threshold,
 * and the band then says roughly how that student did. That needs enrolment
 * the course controls, which Folio does not have.
 */
export function classStats(
  concepts: { id: string; name: string }[],
  scores: LearnerScore[],
  options: { exclude?: Set<string>; threshold?: number } = {},
): ClassStats {
  // The threshold can be raised by a caller but never lowered.
  const threshold = Math.max(CLASS_THRESHOLD, Math.floor(options.threshold ?? CLASS_THRESHOLD));
  const known = new Set(concepts.map(concept => concept.id));
  const perConcept = new Map<string, Map<string, { total: number; count: number }>>();
  const everyone = new Set<string>();
  for (const row of scores) {
    if (!row || typeof row.userId !== "string" || !row.userId || options.exclude?.has(row.userId)) continue;
    if (!known.has(row.conceptId) || typeof row.score !== "number" || !Number.isFinite(row.score)) continue;
    const score = Math.min(1, Math.max(0, row.score));
    const learners = perConcept.get(row.conceptId) ?? new Map<string, { total: number; count: number }>();
    const own = learners.get(row.userId) ?? { total: 0, count: 0 };
    own.total += score;
    own.count += 1;
    learners.set(row.userId, own);
    perConcept.set(row.conceptId, learners);
    everyone.add(row.userId);
  }
  return {
    learners: everyone.size < threshold ? null : coarseCount(everyone.size),
    threshold,
    concepts: concepts.map((concept): ClassConcept => {
      const learners = perConcept.get(concept.id);
      const count = learners?.size ?? 0;
      if (!learners || count < threshold)
        return { conceptId: concept.id, name: concept.name, learners: null, mean: null, band: null, withheld: true };
      const sum = [...learners.values()].reduce((total, own) => total + own.total / own.count, 0);
      const mean = Math.round((sum / count) * 10) / 10;
      return { conceptId: concept.id, name: concept.name, learners: coarseCount(count), mean, band: classBand(mean), withheld: false };
    }),
  };
}
