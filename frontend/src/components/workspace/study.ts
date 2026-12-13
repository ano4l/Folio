import {
  sourcePages,
  today,
  type Card,
  type Quiz,
  type Question,
  type ReviewEvent,
  type Space,
  type VaultDocument,
  type WorkspaceData,
} from "./models.ts";

/** 1 = again, 2 = hard, 3 = good, 4 = easy. */
export type Rating = 1 | 2 | 3 | 4;
export const ratingLabels: Record<Rating, string> = {
  1: "Again",
  2: "Hard",
  3: "Good",
  4: "Easy",
};
const DAY = 86400000;
const MAX_INTERVAL = 180;

/**
 * Spaced repetition with a per-card ease factor (SM-2 family). A forgotten
 * card returns in ten minutes and becomes harder; each successful recall
 * multiplies the gap by the card's ease.
 */
export function scheduleCard(
  card: Card,
  rating: Rating,
  now = new Date(),
): Card {
  const ease = card.ease ?? 2.5,
    previous = card.intervalDays || 0;
  let nextEase = ease,
    interval = 0;
  if (rating === 1) {
    nextEase = Math.max(1.3, ease - 0.2);
  } else if (rating === 2) {
    nextEase = Math.max(1.3, ease - 0.15);
    interval = Math.max(1, Math.round(previous * 1.2));
  } else if (rating === 3) {
    interval = previous < 1 ? 1 : previous < 3 ? 3 : Math.round(previous * ease);
  } else {
    nextEase = Math.min(3, ease + 0.15);
    interval = previous < 1 ? 3 : Math.round(previous * ease * 1.3);
  }
  interval = Math.min(MAX_INTERVAL, interval);
  return {
    ...card,
    ease: Math.round(nextEase * 100) / 100,
    intervalDays: interval,
    lapses: (card.lapses || 0) + (rating === 1 ? 1 : 0),
    reviews: card.reviews + 1,
    dueAt: new Date(
      now.getTime() + (rating === 1 ? 600000 : interval * DAY),
    ).toISOString(),
  };
}

/** What the rating buttons will do, shown before the student chooses. */
export function previewInterval(card: Card, rating: Rating) {
  if (rating === 1) return "10 min";
  const days = scheduleCard(card, rating).intervalDays;
  return days >= 30 ? `${Math.round(days / 30)} mo` : `${days} d`;
}

export type CardStage = "new" | "learning" | "review";
export const cardStage = (card: Card): CardStage =>
  !card.reviews ? "new" : card.intervalDays < 7 ? "learning" : "review";

export type Topic = {
  name: string;
  documentId: string;
  page: number | null;
};

const stop = /^(contents?|index|references|bibliography|revision prompts?|page \d+|table of contents)$/i;

/**
 * Pulls section headings out of a source's readable text: numbered headings
 * ("2. Normalisation", "3.1 Joins") and short capitalised lines. Falls back to
 * the document title so every source has at least one topic.
 */
export function extractTopics(documents: VaultDocument[], limit = 8): Topic[] {
  const topics: Topic[] = [],
    seen = new Set<string>();
  for (const doc of documents) {
    let found = 0;
    for (const page of sourcePages(doc)) {
      for (const raw of page.text.split(/\r?\n/)) {
        if (found >= limit) break;
        const line = raw.trim();
        if (line.length < 4 || line.length > 70) continue;
        // "2. Normalisation", "Chapter 3: Joins". The title must start with a
        // capital, which rules out running text such as "Lecture 4 of the course".
        const numbered = line
          .replace(/^(?:chapter|section|unit|week|lecture|topic)\s+(?=\d)/i, "")
          .match(/^\d{1,2}(?:\.\d{1,2})?[.):]?\s+([A-Z][^.!?]{2,60})$/);
        const capitals =
          !numbered &&
          /^[A-Z][A-Z0-9 ,&'/-]{5,50}$/.test(line) &&
          line.split(/\s+/).length <= 7;
        if (!numbered && !capitals) continue;
        let name = (numbered ? numbered[1] : line).trim().replace(/[:\-–]+$/, "");
        if (capitals) name = name.charAt(0) + name.slice(1).toLowerCase();
        if (stop.test(name) || /^\d/.test(name)) continue;
        const key = name.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        topics.push({ name, documentId: doc.id, page: page.page });
        found++;
      }
    }
    if (!found && !seen.has(doc.title.toLowerCase())) {
      seen.add(doc.title.toLowerCase());
      topics.push({ name: doc.title, documentId: doc.id, page: null });
    }
  }
  return topics;
}

export type Mastery = {
  topic: string;
  documentId: string;
  page: number | null;
  answered: number;
  correct: number;
  /** 0–100, or null when nothing has been answered yet. */
  score: number | null;
};

const answeredOf = (questions: Question[]) =>
  questions.filter((q) => q.selectedIndex !== undefined);

/**
 * Per-topic accuracy from recorded quiz answers. Recent answers count more
 * than old ones, so the score moves as understanding improves. It measures
 * practice results, not a grade prediction.
 */
export function topicMastery(topics: Topic[], quizzes: Quiz[]): Mastery[] {
  return topics.map((topic) => {
    const answers = quizzes
      .filter(
        (quiz) =>
          quiz.topic?.toLowerCase() === topic.name.toLowerCase() ||
          (!quiz.topic &&
            quiz.documentId === topic.documentId &&
            topics.filter((t) => t.documentId === topic.documentId).length ===
              1),
      )
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .flatMap((quiz) => answeredOf(quiz.questions))
      .slice(-20);
    let weight = 0,
      earned = 0;
    answers.forEach((answer, index) => {
      const w = 1 + index / Math.max(1, answers.length - 1);
      weight += w;
      if (answer.selectedIndex === answer.correctIndex) earned += w;
    });
    return {
      topic: topic.name,
      documentId: topic.documentId,
      page: topic.page,
      answered: answers.length,
      correct: answers.filter((a) => a.selectedIndex === a.correctIndex).length,
      score: answers.length ? Math.round((earned / weight) * 100) : null,
    };
  });
}

export function overallMastery(quizzes: Quiz[]) {
  const answers = quizzes.flatMap((quiz) => answeredOf(quiz.questions));
  return answers.length
    ? Math.round(
        (answers.filter((a) => a.selectedIndex === a.correctIndex).length /
          answers.length) *
          100,
      )
    : null;
}

export type Mistake = { quizId: string; index: number; question: Question };
export function mistakes(quizzes: Quiz[]): Mistake[] {
  return quizzes
    .slice()
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .flatMap((quiz) =>
      quiz.questions
        .map((question, index) => ({ quizId: quiz.id, index, question }))
        .filter(
          ({ question }) =>
            question.selectedIndex !== undefined &&
            question.selectedIndex !== question.correctIndex,
        ),
    );
}

export function daysUntil(date: string, from = today()) {
  return Math.round(
    (Date.parse(`${date}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / DAY,
  );
}

export function weekStats(
  data: Pick<WorkspaceData, "quizzes" | "reviews" | "notes">,
  spaceId?: string,
  now = Date.now(),
) {
  const since = new Date(now - 7 * DAY).toISOString();
  const quizzes = Object.values(data.quizzes).filter(
    (quiz) => (!spaceId || quiz.spaceId === spaceId) && quiz.createdAt >= since,
  );
  const answers = quizzes.flatMap((quiz) => answeredOf(quiz.questions));
  const reviews = data.reviews.filter(
    (review: ReviewEvent) =>
      (!spaceId || review.spaceId === spaceId) && review.at >= since,
  );
  return {
    answered: answers.length,
    correct: answers.filter((a) => a.selectedIndex === a.correctIndex).length,
    reviewed: reviews.length,
    recalled: reviews.filter((review) => review.rating > 1).length,
    notes: data.notes.filter(
      (note) =>
        (!spaceId || note.spaceId === spaceId) &&
        (note.updatedAt || note.createdAt) >= since,
    ).length,
  };
}

/** Study days in the last `days`, oldest first, for the activity strip. */
export function activityDays(
  data: Pick<WorkspaceData, "quizzes" | "reviews">,
  spaceId: string | undefined,
  days = 14,
  now = new Date(),
) {
  const counts = new Map<string, number>();
  const add = (iso: string) => {
    const day = iso.slice(0, 10);
    counts.set(day, (counts.get(day) || 0) + 1);
  };
  for (const quiz of Object.values(data.quizzes))
    if (!spaceId || quiz.spaceId === spaceId)
      answeredOf(quiz.questions).forEach(() => add(quiz.createdAt));
  for (const review of data.reviews)
    if (!spaceId || review.spaceId === spaceId) add(review.at);
  return Array.from({ length: days }, (_, index) => {
    const date = new Date(now.getTime() - (days - 1 - index) * DAY)
      .toISOString()
      .slice(0, 10);
    return { date, count: counts.get(date) || 0 };
  });
}

export const spaceColors = [
  "#0e7c74",
  "#4f5bd5",
  "#8e4fb0",
  "#c2456b",
  "#b4690e",
  "#5b7f2b",
  "#2d7fb8",
  "#5e697c",
];
export const spaceColor = (space: Space, index = 0) =>
  space.color || spaceColors[index % spaceColors.length];

export const plural = (count: number, one: string, many = `${one}s`) =>
  `${count} ${count === 1 ? one : many}`;

/** Revision milestones spread between today and an exam date. */
export function revisionPlan(spaceName: string, examDate: string, from = today()) {
  const days = daysUntil(examDate, from);
  if (days < 1) return [];
  const shift = (offset: number) => {
    const value = new Date(`${from}T12:00:00Z`);
    value.setUTCDate(value.getUTCDate() + offset);
    return value.toISOString().slice(0, 10);
  };
  const offsets = [
    ...new Set([
      Math.floor(days * 0.25),
      Math.floor(days * 0.5),
      Math.floor(days * 0.8),
    ]),
  ];
  const labels = ["Read and make notes", "Practise questions", "Review weak topics"];
  return offsets.map((offset, index) => ({
    title: `${labels[index]} · ${spaceName}`,
    due: shift(offset),
  }));
}
