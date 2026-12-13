import {
  dateValue,
  dueCards,
  newId,
  type Attempt,
  type Card,
  type Concept,
  type Space,
  type VaultDocument,
  type WorkspaceData,
} from "./models.ts";
import { extractTopics } from "./study.ts";

const DAY = 86400000;
const clamp = (value: number, low: number, high: number) =>
  Math.min(high, Math.max(low, value));
const plain = (text: string) =>
  text
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

function hash(text: string) {
  let value = 0x811c9dc5;
  for (let index = 0; index < text.length; index++)
    value = Math.imul(value ^ text.charCodeAt(index), 0x01000193);
  return (value >>> 0).toString(36);
}

/** A stable slug for a concept name, the same on every device. */
export function conceptId(name: string): string {
  const slug = plain(name)
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/-+$/, "");
  return slug || `c-${hash(name.trim())}`;
}

const administrative = /\b(past paper|exam paper|memo(randum)?|marking guideline|course outline|module outline|syllabus|study guide|timetable|schedule)\b/i;
const notAConcept =
  /^(assessments?|weekly topics|short questions?|long questions?|design questions?|essay questions?|multiple[- ]choice( questions?)?|section [a-z0-9]+|question \d+.*|instructions?( to candidates)?|total( marks)?|learning outcomes|outcomes|objectives|prescribed (books?|reading)|references|bibliography|contact details|introduction|overview|summary|conclusion|contents|table of contents|appendix.*|tutorials?|activities|exercises?)$/i;

/**
 * Concepts read from section headings. `limit` is per document, as in
 * `extractTopics`. Headings carry no ordering information, so `prereqs` is
 * empty until the student, a shared course or the AI fills it in.
 */
export function conceptsFromDocuments(documents: VaultDocument[], limit = 8): Concept[] {
  const seen = new Set<string>(),
    concepts: Concept[] = [];
  // Papers, memos and outlines have headings ("Section A", "Assessment") that
  // are not things to learn. Use teaching material when the course has any.
  const teaching = documents.filter(
    (doc) => !/exam|past paper/i.test(doc.type || "") && !administrative.test(doc.title || ""),
  );
  for (const topic of extractTopics(teaching.length ? teaching : documents, limit)) {
    if (notAConcept.test(topic.name.trim())) continue;
    const id = conceptId(topic.name);
    if (seen.has(id)) continue;
    seen.add(id);
    concepts.push({
      id,
      name: topic.name,
      prereqs: [],
      documentId: topic.documentId,
      page: topic.page,
      origin: "headings",
    });
  }
  return concepts;
}

/**
 * Adds newly found concepts to a course without disturbing what is there: the
 * current order, names and other edits stay; prerequisites are combined; and
 * links to concepts that no longer exist, or to the concept itself, are removed.
 */
export function mergeConcepts(current: Concept[], incoming: Concept[]): Concept[] {
  const merged = new Map<string, Concept>();
  for (const concept of current)
    if (!merged.has(concept.id))
      merged.set(concept.id, { ...concept, prereqs: [...(concept.prereqs || [])] });
  for (const concept of incoming) {
    const existing = merged.get(concept.id);
    if (!existing) {
      merged.set(concept.id, { ...concept, prereqs: [...(concept.prereqs || [])] });
      continue;
    }
    existing.prereqs = [...existing.prereqs, ...(concept.prereqs || [])];
    if (existing.documentId === undefined && concept.documentId !== undefined) {
      existing.documentId = concept.documentId;
      if (existing.page === undefined) existing.page = concept.page;
    }
  }
  for (const concept of merged.values())
    concept.prereqs = [...new Set(concept.prereqs)].filter(
      (id) => id !== concept.id && merged.has(id),
    );
  return [...merged.values()];
}

/** The course's own concept map, or one read from its documents' headings. */
export function courseConcepts(space: Space, documents: VaultDocument[]): Concept[] {
  if (space.concepts?.length) return mergeConcepts(space.concepts, []);
  const byId = new Map(documents.map((doc) => [doc.id, doc]));
  return conceptsFromDocuments(
    space.documentIds
      .map((id) => byId.get(id))
      .filter((doc): doc is VaultDocument => Boolean(doc)),
  );
}

const stopWords = new Set(
  (
    "a an and are as at be by can do does for from has have how in into is it its " +
    "not of on or that the their this to was were what when where which who why " +
    "with you your about between following introduction overview chapter lecture " +
    "unit week topic section part basics"
  ).split(" "),
);

/** Folds plurals, verb endings and -ize/-ise spellings onto one form. */
function stem(word: string) {
  let value = word.replace(/iz(e|es|ed|ing|ation|ations)$/, "is$1");
  if (value.length > 7 && /ations?$/.test(value)) value = value.replace(/ations?$/, "");
  else if (value.length > 4 && value.endsWith("ies")) value = `${value.slice(0, -3)}y`;
  else if (value.endsWith("sses")) value = value.slice(0, -2);
  else if (value.length > 5 && value.endsWith("ing")) value = value.slice(0, -3);
  else if (value.length > 4 && value.endsWith("ed")) value = value.slice(0, -2);
  else if (value.length > 3 && /[^su]s$/.test(value) && !value.endsWith("is"))
    value = value.slice(0, -1);
  if (value.length > 4 && value.endsWith("e")) value = value.slice(0, -1);
  return value;
}

function tokens(text: string): Set<string> {
  const words = plain(text)
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length > 1);
  const useful = words.filter((word) => !stopWords.has(word));
  // A name made only of common words ("Introduction") still needs something to match on.
  return new Set((useful.length ? useful : words).map(stem));
}

/** Below this share of matching words, a link between text and a concept is a guess. */
const MATCH_THRESHOLD = 0.6;

function matcher(concepts: Concept[]) {
  const named = concepts.map((concept) => ({ concept, words: tokens(concept.name) }));
  return (text: string): Concept | null => {
    if (!text || !text.trim()) return null;
    const id = conceptId(text),
      exact = concepts.find((concept) => concept.id === id);
    if (exact) return exact;
    const words = tokens(text);
    if (!words.size) return null;
    let best: Concept | null = null,
      bestScore = 0,
      bestShared = 0,
      bestSpread = 0;
    for (const { concept, words: name } of named) {
      if (!name.size) continue;
      let shared = 0;
      for (const word of name) if (words.has(word)) shared++;
      if (!shared) continue;
      // The shorter side must be mostly covered: a long question has to contain
      // the concept's name, a short topic has to sit inside it.
      const score = shared / Math.min(name.size, words.size),
        spread = shared / (name.size + words.size - shared);
      if (score < MATCH_THRESHOLD) continue;
      if (
        score > bestScore ||
        (score === bestScore && shared > bestShared) ||
        (score === bestScore && shared === bestShared && spread > bestSpread)
      ) {
        best = concept;
        bestScore = score;
        bestShared = shared;
        bestSpread = spread;
      }
    }
    return best;
  };
}

/**
 * The concept a piece of text is about, judged by the words it shares with
 * concept names. Returns null rather than guess when the overlap is weak.
 */
export function matchConcept(concepts: Concept[], text: string): Concept | null {
  return matcher(concepts)(text);
}

/**
 * Concepts with every prerequisite before the concept that needs it. Otherwise
 * the given order is kept. A cycle is broken where it is first met.
 */
export function orderByPrereqs(concepts: Concept[]): Concept[] {
  const byId = new Map<string, Concept>();
  for (const concept of concepts) if (!byId.has(concept.id)) byId.set(concept.id, concept);
  const position = new Map([...byId.keys()].map((id, index) => [id, index]));
  const done = new Set<string>(),
    open = new Set<string>(),
    ordered: Concept[] = [];
  const visit = (concept: Concept) => {
    if (done.has(concept.id) || open.has(concept.id)) return;
    open.add(concept.id);
    const first = (concept.prereqs || [])
      .filter((id) => id !== concept.id && byId.has(id))
      .sort((a, b) => position.get(a)! - position.get(b)!);
    for (const id of first) visit(byId.get(id)!);
    open.delete(concept.id);
    done.add(concept.id);
    ordered.push(concept);
  };
  for (const concept of byId.values()) visit(concept);
  return ordered;
}

/** The `ref` of an attempt at one question of a quiz. */
export const quizRef = (quizId: string, questionIndex: number) => `${quizId}:${questionIndex}`;
/** The `ref` of an attempt made by reviewing a card at a given time. */
export const reviewRef = (cardId: string, at: string) => `${cardId}@${at}`;

/**
 * Everything known about what the student can do in a course: recorded
 * attempts, plus attempts worked out from quiz answers and card reviews made
 * before attempts were recorded. Anything already recorded is not derived
 * again, so no answer is counted twice. A derived attempt is skipped when a
 * recorded one has its `ref` (`quizRef` / `reviewRef`), names the whole quiz,
 * or names the card at or before that review.
 */
export function evidence(data: WorkspaceData, space: Space, concepts: Concept[]): Attempt[] {
  const recorded = (data.attempts || []).filter((attempt) => attempt.spaceId === space.id);
  const refs = new Set<string>(),
    recordedFrom = new Map<string, number>();
  for (const attempt of recorded) {
    if (!attempt.ref) continue;
    refs.add(attempt.ref);
    const at = Date.parse(attempt.at);
    if (Number.isFinite(at))
      recordedFrom.set(attempt.ref, Math.min(at, recordedFrom.get(attempt.ref) ?? Infinity));
  }
  const known = new Set(concepts.map((concept) => concept.id)),
    match = matcher(concepts),
    derived: Attempt[] = [];

  for (const quiz of Object.values(data.quizzes || {})) {
    if (quiz.spaceId !== space.id || refs.has(quiz.id)) continue;
    const byTopic = quiz.topic ? match(quiz.topic) : null;
    quiz.questions.forEach((question, index) => {
      if (question.selectedIndex === undefined) return;
      const ref = quizRef(quiz.id, index);
      if (refs.has(ref)) return;
      const concept =
        question.conceptId && known.has(question.conceptId)
          ? question.conceptId
          : (byTopic || match(question.prompt))?.id;
      if (!concept) return;
      derived.push({
        id: `quiz:${ref}`,
        at: quiz.createdAt,
        spaceId: space.id,
        conceptId: concept,
        kind: "choice",
        score: question.selectedIndex === question.correctIndex ? 1 : 0,
        ref,
      });
    });
  }

  const cards = new Map<string, Card>(data.cards.map((card) => [card.id, card])),
    cardConcept = new Map<string, string | null>();
  for (const review of data.reviews || []) {
    const card = cards.get(review.cardId);
    if (!card || (review.spaceId || card.spaceId) !== space.id) continue;
    const ref = reviewRef(review.cardId, review.at);
    if (refs.has(ref)) continue;
    // A recorded attempt that names only the card covers its reviews from then on.
    const from = recordedFrom.get(review.cardId);
    if (from !== undefined && !(Date.parse(review.at) < from - 60000)) continue;
    if (!cardConcept.has(card.id))
      cardConcept.set(
        card.id,
        card.conceptId && known.has(card.conceptId)
          ? card.conceptId
          : ((card.topic ? match(card.topic) : null) || match(card.front))?.id || null,
      );
    const concept = cardConcept.get(card.id);
    if (!concept) continue;
    derived.push({
      id: `review:${ref}`,
      at: review.at,
      spaceId: space.id,
      conceptId: concept,
      kind: "card",
      score: review.rating >= 3 ? 1 : review.rating >= 2 ? 0.5 : 0,
      ref,
    });
  }
  return [...recorded, ...derived].sort((a, b) => a.at.localeCompare(b.at));
}

export type MasteryLevel = "unknown" | "weak" | "developing" | "secure";
export type ConceptMastery = {
  concept: Concept;
  /** How many attempts were counted. */
  attempts: number;
  /** Estimated chance of getting this right, 0 to 1. Null with no evidence. */
  mean: number | null;
  /** 80% credible interval. */
  low: number;
  high: number;
  level: MasteryLevel;
  /** False until there is enough evidence to state a level or a percentage. */
  enough: boolean;
  lastAt?: string;
  /** Prerequisites that are weak or not yet assessed. */
  blockedBy: Concept[];
};

/** Weighted evidence needed before a level is stated: about four quiz answers. */
export const MIN_EVIDENCE = 4;
/** Evidence loses half its weight every 30 days. */
const HALF_LIFE_DAYS = 30;
/** Producing an answer says more than recognising one; a card rating is self-reported. */
const kindWeight: Record<Attempt["kind"], number> = {
  written: 1.5,
  paper: 1.5,
  choice: 1,
  diagnostic: 1,
  card: 0.5,
};
/** Half-width of an 80% interval in standard deviations. */
const Z80 = 1.2816;

/**
 * An estimate, per concept, of how likely the student is to get it right,
 * with its uncertainty. Starts from "anything is possible" (Beta(1,1)) and
 * moves with each attempt; recent and harder kinds of evidence count more.
 */
export function masteryFor(
  concepts: Concept[],
  attempts: Attempt[],
  now = new Date(),
): ConceptMastery[] {
  const sums = new Map<
    string,
    { count: number; weight: number; raw: number; right: number; lastAt?: string }
  >();
  for (const concept of concepts)
    if (!sums.has(concept.id)) sums.set(concept.id, { count: 0, weight: 0, raw: 0, right: 0 });
  for (const attempt of attempts) {
    const sum = sums.get(attempt.conceptId);
    if (!sum || !Number.isFinite(attempt.score)) continue;
    const at = Date.parse(attempt.at),
      age = Number.isFinite(at) ? Math.max(0, (now.getTime() - at) / DAY) : 0,
      base = kindWeight[attempt.kind] ?? 1,
      weight = base * Math.pow(0.5, age / HALF_LIFE_DAYS);
    sum.count++;
    sum.raw += base;
    sum.weight += weight;
    sum.right += weight * clamp(attempt.score, 0, 1);
    if (!sum.lastAt || attempt.at > sum.lastAt) sum.lastAt = attempt.at;
  }
  const results: ConceptMastery[] = concepts.map((concept) => {
    const sum = sums.get(concept.id)!,
      // Whether there is enough to say anything is judged on what was recorded,
      // so a concept does not flip back to "not enough" the day after four
      // answers. Once half of that evidence has aged out it no longer counts.
      enough = sum.raw >= MIN_EVIDENCE && sum.weight >= MIN_EVIDENCE / 2;
    if (!sum.count)
      return { concept, attempts: 0, mean: null, low: 0, high: 1, level: "unknown", enough, blockedBy: [] };
    const a = 1 + sum.right,
      b = 1 + sum.weight - sum.right,
      mean = a / (a + b),
      spread = Z80 * Math.sqrt((a * b) / ((a + b) * (a + b) * (a + b + 1))),
      low = clamp(mean - spread, 0, 1),
      high = clamp(mean + spread, 0, 1);
    const level: MasteryLevel = !enough
      ? "unknown"
      : mean < 0.5
        ? "weak"
        : mean >= 0.8 && low >= 0.6
          ? "secure"
          : "developing";
    return { concept, attempts: sum.count, mean, low, high, level, enough, lastAt: sum.lastAt, blockedBy: [] };
  });
  const byId = new Map<string, ConceptMastery>();
  for (const result of results) if (!byId.has(result.concept.id)) byId.set(result.concept.id, result);
  for (const result of results)
    result.blockedBy = [...new Set(result.concept.prereqs || [])]
      .filter((id) => id !== result.concept.id)
      .map((id) => byId.get(id))
      .filter(
        (item): item is ConceptMastery =>
          Boolean(item) && (item!.level === "weak" || item!.level === "unknown"),
      )
      .map((item) => item.concept);
  return results;
}

/**
 * Counts for a course. `mean` is the average over assessed concepts only, and
 * is withheld until at least half the concepts have been assessed.
 */
export function courseReadiness(mastery: ConceptMastery[]) {
  const assessed = mastery.filter((item) => item.enough),
    total = mastery.length;
  return {
    assessed: assessed.length,
    total,
    secure: mastery.filter((item) => item.level === "secure").length,
    mean:
      total && assessed.length * 2 >= total
        ? assessed.reduce((sum, item) => sum + (item.mean ?? 0), 0) / assessed.length
        : null,
  };
}

type Choice = {
  focus: ConceptMastery | null;
  /** The weakest assessed concept, when there is one. */
  weakest: ConceptMastery | null;
  why: "none" | "secure" | "foundation" | "weakest" | "unassessed";
};

function pick(mastery: ConceptMastery[]): Choice {
  if (!mastery.length) return { focus: null, weakest: null, why: "none" };
  const byId = new Map<string, ConceptMastery>();
  for (const item of mastery) if (!byId.has(item.concept.id)) byId.set(item.concept.id, item);
  const weakest =
    mastery
      .filter((item) => item.enough && item.level !== "secure")
      .sort((a, b) => (a.mean ?? 0) - (b.mean ?? 0))[0] || null;
  if (weakest) {
    // Walk down to the deepest foundation that is itself weak or unassessed.
    let focus = weakest;
    const seen = new Set([focus.concept.id]);
    for (;;) {
      const below = focus.blockedBy
        .map((concept) => byId.get(concept.id))
        .filter((item): item is ConceptMastery => Boolean(item) && !seen.has(item!.concept.id))
        .sort(
          (a, b) =>
            Number(b.level === "weak") - Number(a.level === "weak") ||
            (a.mean ?? 0) - (b.mean ?? 0),
        )[0];
      if (!below) break;
      seen.add(below.concept.id);
      focus = below;
    }
    return { focus, weakest, why: focus === weakest ? "weakest" : "foundation" };
  }
  const next = orderByPrereqs(mastery.map((item) => item.concept))
    .map((concept) => byId.get(concept.id)!)
    .find((item) => item.level !== "secure");
  return next
    ? { focus: next, weakest: null, why: "unassessed" }
    : { focus: null, weakest: null, why: "secure" };
}

/**
 * What to study next: the weakest assessed concept, or the weak or unassessed
 * prerequisite underneath it. With nothing assessed, the first concept in
 * prerequisite order that is not secure. Null when there is nothing left.
 */
export function nextConcept(mastery: ConceptMastery[]): ConceptMastery | null {
  return pick(mastery).focus;
}

const MAX_ATTEMPTS = 5000;

/** Adds one piece of evidence, keeping the newest 5000. */
export function recordAttempt(
  data: WorkspaceData,
  attempt: Omit<Attempt, "id" | "at"> & { at?: string },
): WorkspaceData {
  const score = Number.isFinite(attempt.score) ? clamp(attempt.score, 0, 1) : 0;
  let attempts: Attempt[] = [
    ...(data.attempts || []),
    { ...attempt, id: newId(), at: attempt.at || new Date().toISOString(), score },
  ];
  if (attempts.length > MAX_ATTEMPTS)
    attempts = attempts
      .map((item, index) => ({ item, index }))
      .sort((a, b) => a.item.at.localeCompare(b.item.at) || a.index - b.index)
      .slice(-MAX_ATTEMPTS)
      .map(({ item }) => item);
  return { ...data, attempts };
}

export type SessionStep =
  | { kind: "cards"; cardIds: string[] }
  | { kind: "teach"; conceptId: string }
  | { kind: "practice"; conceptId: string; count: number }
  | { kind: "wrap" };
export type SessionPlan = {
  spaceId: string;
  minutes: number;
  focus: ConceptMastery | null;
  steps: SessionStep[];
  /** One plain sentence saying why this session looks the way it does. */
  reason: string;
};

function dueInSpace(data: WorkspaceData, spaceId: string, now: Date) {
  const time = (card: Card) => Date.parse(card.dueAt);
  // Most overdue first; cards never seen come last.
  return dueCards(
    data.cards.filter((card) => card.spaceId === spaceId),
    now.getTime(),
  ).sort((a, b) => (time(a) || Infinity) - (time(b) || Infinity));
}

function courseMastery(data: WorkspaceData, space: Space, documents: VaultDocument[], now: Date) {
  const concepts = courseConcepts(space, documents);
  return masteryFor(concepts, evidence(data, space, concepts), now);
}

/**
 * One sitting for a course: due cards, then a short lesson and practice on the
 * concept that most needs it, then a wrap-up. Twenty minutes holds up to 12
 * cards and 5 questions; other lengths scale from that.
 */
export function planSession(
  data: WorkspaceData,
  space: Space,
  documents: VaultDocument[],
  now = new Date(),
  minutes = 20,
): SessionPlan {
  const length = clamp(Math.round(Number.isFinite(minutes) ? minutes : 20), 5, 90),
    cardLimit = Math.max(1, Math.round((12 * length) / 20)),
    questions = Math.max(1, Math.round((5 * length) / 20));
  const mastery = courseMastery(data, space, documents, now),
    { focus, weakest, why } = pick(mastery),
    cardIds = dueInSpace(data, space.id, now)
      .slice(0, cardLimit)
      .map((card) => card.id);
  const steps: SessionStep[] = [];
  if (cardIds.length) steps.push({ kind: "cards", cardIds });
  if (focus)
    steps.push(
      { kind: "teach", conceptId: focus.concept.id },
      { kind: "practice", conceptId: focus.concept.id, count: questions },
    );
  steps.push({ kind: "wrap" });

  let reason: string;
  if (why === "none")
    reason = cardIds.length
      ? "This course has no topics yet, so this session is card review only."
      : "This course has no topics or cards yet. Add material to plan a session.";
  else if (why === "secure")
    reason = cardIds.length
      ? "Every topic is secure, so this session is card review only."
      : "Every topic is secure and no cards are due.";
  else if (why === "foundation")
    reason = `${focus!.concept.name} comes before ${weakest!.concept.name}, which you are finding hard.`;
  else if (why === "weakest")
    reason =
      focus!.level === "weak"
        ? `${focus!.concept.name} is the topic you are finding hardest.`
        : `${focus!.concept.name} is the topic with the most room to improve.`;
  else if (!mastery.some((item) => item.attempts))
    reason = "No practice recorded yet, so this starts at the beginning of the course.";
  else if (!mastery.some((item) => item.enough))
    reason = "Not enough practice recorded yet to judge any topic, so this starts at the beginning of the course.";
  else reason = `${focus!.concept.name} is the next topic without enough practice to judge.`;

  return { spaceId: space.id, minutes: length, focus, steps, reason };
}

/**
 * Today's session across all courses: the course with the nearest exam, else
 * the one with the most cards due, else the one with the weakest assessed
 * concept, else the first. Null when no course has documents or cards.
 */
export function todaysSession(
  data: WorkspaceData,
  documents: VaultDocument[],
  now = new Date(),
): SessionPlan | null {
  const courses = data.spaces.filter(
    (space) =>
      space.documentIds.length > 0 || data.cards.some((card) => card.spaceId === space.id),
  );
  if (!courses.length) return null;
  const day = dateValue(now);
  let chosen =
    courses
      .filter((space) => space.examDate && space.examDate >= day)
      .sort((a, b) => a.examDate!.localeCompare(b.examDate!))[0] || null;
  if (!chosen) {
    const due = courses
      .map((space) => ({ space, count: dueInSpace(data, space.id, now).length }))
      .sort((a, b) => b.count - a.count)[0];
    if (due.count) chosen = due.space;
  }
  if (!chosen) {
    let lowest = Infinity;
    for (const space of courses) {
      const weakest = pick(courseMastery(data, space, documents, now)).weakest;
      if (weakest && weakest.mean !== null && weakest.mean < lowest) {
        lowest = weakest.mean;
        chosen = space;
      }
    }
  }
  return planSession(data, chosen || courses[0], documents, now);
}

/** Whether a session for this course was finished today, by the device's calendar. */
export function sessionDoneToday(data: WorkspaceData, spaceId: string, now = new Date()): boolean {
  const day = dateValue(now);
  return (data.sessions || []).some((session) => {
    if (session.spaceId !== spaceId) return false;
    const at = new Date(session.at);
    return !Number.isNaN(at.getTime()) && dateValue(at) === day;
  });
}

/**
 * Concepts worth testing first in a diagnostic: those the most other concepts
 * depend on, directly or through a chain, then in prerequisite order.
 */
export function diagnosticConcepts(concepts: Concept[], limit = 6): Concept[] {
  const ordered = orderByPrereqs(concepts),
    ids = new Set(ordered.map((concept) => concept.id)),
    dependents = new Map<string, Set<string>>(ordered.map((concept) => [concept.id, new Set()]));
  for (const concept of ordered) {
    const seen = new Set<string>(),
      queue = [...(concept.prereqs || [])];
    while (queue.length) {
      const id = queue.pop()!;
      if (id === concept.id || seen.has(id) || !ids.has(id)) continue;
      seen.add(id);
      dependents.get(id)!.add(concept.id);
      queue.push(...(ordered.find((item) => item.id === id)?.prereqs || []));
    }
  }
  return ordered
    .map((concept, index) => ({ concept, index, count: dependents.get(concept.id)!.size }))
    .sort((a, b) => b.count - a.count || a.index - b.index)
    .slice(0, Math.max(0, limit))
    .map(({ concept }) => concept);
}
