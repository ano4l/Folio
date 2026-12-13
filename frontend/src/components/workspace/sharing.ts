import type { AiPolicy, Attempt, Concept, SharedCourse, Space, VaultDocument } from "./models.ts";
import { courseConcepts, mergeConcepts } from "./learning.ts";

/** What a course owner publishes. Never documents, notes, cards or marks. */
export type CoursePayload = {
  id?: string;
  code: string;
  institution: string;
  name: string;
  concepts: Concept[];
};

/** A shared course as the server describes it. */
export type SharedCourseView = {
  id: string;
  code: string;
  institution: string;
  name: string;
  concepts: Concept[];
  policy: AiPolicy;
  members: number;
  role?: SharedCourse["role"];
};

export type ClassResponse = {
  members: number;
  /** Rounded down to a multiple of 5 by the server; null below the threshold. */
  learners: number | null;
  threshold: number;
  concepts: {
    conceptId: string;
    name: string;
    learners: number | null;
    mean: number | null;
    band?: ClassBand | null;
    withheld?: boolean;
  }[];
};
export type ClassBand = "weak" | "developing" | "secure";

export type ClassRow = {
  conceptId: string;
  name: string;
  /** About how many learners, in steps of 5. Null whenever `withheld` is true. */
  learners: number | null;
  /** 0 to 1, to one decimal place. Null whenever `withheld` is true. */
  mean: number | null;
  band: ClassBand | null;
  withheld: boolean;
};

export type ClassSummary = {
  members: number;
  learners: number | null;
  threshold: number;
  rows: ClassRow[];
  withheldCount: number;
};

export type SharedAttempt = { conceptId: string; kind: Attempt["kind"]; score: number; at: string };

const clean = (value: string | undefined, limit = 120) => (value ?? "").trim().slice(0, limit);

/**
 * The concept map only: ids, names and prerequisites. Document ids, pages and
 * origins are left out because they refer to the owner's private library.
 */
export function coursePayload(space: Space, documents: VaultDocument[]): CoursePayload {
  const concepts = courseConcepts(space, documents).map((concept) => ({
    id: concept.id,
    name: concept.name,
    prereqs: [...concept.prereqs],
  }));
  return {
    ...(space.shared?.id ? { id: space.shared.id } : {}),
    code: clean(space.code, 40),
    institution: clean(space.institution),
    name: clean(space.name),
    concepts,
  };
}

export type JoinedCourse = {
  id: string;
  joinCode: string;
  role: SharedCourse["role"];
  policy?: AiPolicy;
  code?: string;
  institution?: string;
  concepts?: Concept[];
};

/**
 * Brings a shared course into a local one. The student's own concepts, order
 * and edits stay; shared concepts are added and marked as shared.
 */
export function applyShared(space: Space, shared: JoinedCourse): Space {
  const incoming: Concept[] = (shared.concepts ?? []).map((concept) => ({
    id: concept.id,
    name: concept.name,
    prereqs: [...(concept.prereqs ?? [])],
    origin: "shared" as const,
  }));
  const own = space.concepts ?? [];
  const merged = mergeConcepts(own, incoming);
  const ownIds = new Set(own.map((concept) => concept.id));
  const known = new Set(incoming.map((concept) => concept.id));
  // Concepts the course already had keep their origin unless the shared list names them.
  const concepts = merged.map((concept) =>
    known.has(concept.id) && !ownIds.has(concept.id) ? { ...concept, origin: "shared" as const } : concept,
  );
  const previous = space.shared && space.shared.id === shared.id ? space.shared : undefined;
  return {
    ...space,
    code: space.code || shared.code || undefined,
    institution: space.institution || shared.institution || undefined,
    concepts,
    shared: {
      id: shared.id,
      joinCode: shared.joinCode,
      role: shared.role,
      ...(shared.policy ? { policy: shared.policy } : previous?.policy ? { policy: previous.policy } : {}),
      ...(previous?.syncedAt ? { syncedAt: previous.syncedAt } : {}),
    },
  };
}

export function joinLink(origin: string, code: string): string {
  return `${origin.replace(/\/+$/, "")}/join/${encodeURIComponent(code.trim().toUpperCase())}`;
}

const CODE = /^[A-Z0-9][A-Z0-9-]{2,15}$/;

/**
 * A join code from a bare code or a pasted link or message. Upper case, or
 * null when it could not be a code.
 */
export function parseJoinCode(input: string): string | null {
  const text = (input ?? "").trim();
  if (!text || text.length > 400) return null;
  const link = text.match(/\/join\/([A-Za-z0-9-]+)/);
  const candidate = (link ? link[1] : text).trim().toUpperCase();
  if (!link && /\s|\/|:|\./.test(candidate)) return null;
  return CODE.test(candidate) ? candidate : null;
}

/**
 * Practice results for one course since the last share, reduced to what the
 * class view needs. No ids, references or text.
 */
export function attemptsToShare(attempts: Attempt[], space: Space, lastSyncedAt?: string): SharedAttempt[] {
  const since = lastSyncedAt ? Date.parse(lastSyncedAt) : Number.NEGATIVE_INFINITY;
  return attempts
    .filter((attempt) => attempt.spaceId === space.id)
    .filter((attempt) => {
      const at = Date.parse(attempt.at);
      return Number.isFinite(at) && at > since;
    })
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
    .map((attempt) => ({
      conceptId: attempt.conceptId,
      kind: attempt.kind,
      score: Math.min(1, Math.max(0, Number.isFinite(attempt.score) ? attempt.score : 0)),
      at: attempt.at,
    }));
}

/**
 * Rows for the class view, weakest first. A concept with fewer learners than
 * the threshold is withheld: no number is shown for it.
 */
export function classSummary(view: ClassResponse): ClassSummary {
  const threshold = view.threshold > 0 ? view.threshold : 10;
  const rows: ClassRow[] = (view.concepts ?? []).map((concept) => {
    const withheld =
      concept.withheld === true ||
      concept.learners === null ||
      concept.learners < threshold ||
      concept.mean === null ||
      !Number.isFinite(concept.mean);
    const mean = withheld ? null : Math.min(1, Math.max(0, concept.mean as number));
    return {
      conceptId: concept.conceptId,
      name: concept.name,
      learners: withheld ? null : concept.learners,
      mean,
      band: mean === null ? null : concept.band || (mean < 0.5 ? "weak" : mean < 0.8 ? "developing" : "secure"),
      withheld,
    };
  });
  rows.sort((a, b) => {
    if (a.withheld !== b.withheld) return a.withheld ? 1 : -1;
    if (!a.withheld && !b.withheld) return (a.mean as number) - (b.mean as number) || a.name.localeCompare(b.name);
    return a.name.localeCompare(b.name);
  });
  return {
    members: view.members,
    learners: view.learners,
    threshold,
    rows,
    withheldCount: rows.filter((row) => row.withheld).length,
  };
}

export const POLICIES: readonly AiPolicy[] = ["open", "guided", "feedback", "off"];

export const policyCopy: Record<AiPolicy, { label: string; student: string; setter: string }> = {
  open: {
    label: "Open",
    student: "The tutor explains and answers in full, citing your course material.",
    setter: "Students can ask for full explanations and answers.",
  },
  guided: {
    label: "Guided",
    student: "The tutor asks guiding questions and gives hints first, and explains in full once you have tried.",
    setter: "The tutor asks questions and gives hints before it explains, so students attempt the work first.",
  },
  feedback: {
    label: "Feedback only",
    student: "The tutor comments on work you have written yourself. It does not write answers for you.",
    setter: "The tutor only comments on a student's own work and never produces a finished answer.",
  },
  off: {
    label: "Tutor off",
    student: "The tutor is switched off for this course. Your notes, cards and reading still work.",
    setter: "The tutor does not answer anything in this course.",
  },
};

/** A plain-text message for a class group chat. No emoji. */
export function shareMessage(courseName: string, code: string, link: string): string {
  return [
    `I have set up ${courseName || "our module"} on Folio so we all start with the same concept list.`,
    `Join with this link: ${link}`,
    `Or enter the code ${code} under Join a course.`,
    "It shares the module name and concept list only. Your own documents, notes and marks stay private.",
  ].join("\n");
}
