import { dateValue, type VaultDocument, type WorkspaceData } from "./models.ts";

/** The activity log keeps only this many entries, so old use may be missing. */
export const ACTIVITY_LIMIT = 300;

export type AiRecordOptions = { spaceId?: string; from?: string; to?: string };

export type AiRecord = {
  period: { from?: string; to?: string };
  spaceId?: string;
  spaceName?: string;
  ai: {
    /** Questions put to the tutor. */
    questions: number;
    /** Questions the log cannot place in this course (no document named). */
    unplacedQuestions: number;
    summaries: number;
    quizzes: number;
    answersMarked: number;
    lessons: number;
    translations: number;
    /** Notes drafted from photos of a lecture board. */
    boardNotes: number;
  };
  sources: { title: string; count: number }[];
  dates: { first?: string; last?: string; days: string[] };
  own: {
    quizAnswers: number;
    cardsReviewed: number;
    papersSat: number;
    paperAnswers: number;
    sessions: number;
  };
  /** False when the log is full and may have dropped entries from this period. */
  logComplete: boolean;
};

const QUESTION = new Set(["Question answered", "Document question answered"]);
const GENERIC_SOURCE = new Set(["Library", "Vault sources", ""]);

const day = (iso: string) => {
  const at = new Date(iso);
  return Number.isNaN(at.getTime()) ? "" : dateValue(at);
};

/**
 * What the app's own log and stored study data show about AI use. Only
 * counts things that were logged or stored: it is a record, not a check.
 */
export function buildAiRecord(
  data: WorkspaceData,
  documents: VaultDocument[],
  options: AiRecordOptions = {},
): AiRecord {
  const { spaceId, from, to } = options;
  const space = spaceId ? data.spaces.find((item) => item.id === spaceId) : undefined;
  const spaceTitles = space
    ? new Set(documents.filter((doc) => space.documentIds.includes(doc.id)).map((doc) => doc.title))
    : null;
  const titleOf = new Map(documents.map((doc) => [doc.id, doc.title]));
  const within = (iso: string | undefined) => {
    if (!iso) return false;
    const value = day(iso);
    if (!value) return false;
    return (!from || value >= from) && (!to || value <= to);
  };
  const mine = (id: string | undefined) => !spaceId || id === spaceId;

  const sources = new Map<string, number>();
  const days = new Set<string>();
  const stamps: string[] = [];
  const touch = (iso: string) => {
    days.add(day(iso));
    stamps.push(iso);
  };
  const ai = { questions: 0, unplacedQuestions: 0, summaries: 0, quizzes: 0, answersMarked: 0, lessons: 0, translations: 0, boardNotes: 0 };

  for (const entry of data.activity) {
    if (entry.category !== "AI Queries" || !within(entry.at)) continue;
    const placed = !spaceTitles || spaceTitles.has(entry.detail);
    if (QUESTION.has(entry.action)) {
      if (!placed) {
        if (GENERIC_SOURCE.has(entry.detail) || !documents.some((doc) => doc.title === entry.detail)) ai.unplacedQuestions++;
        continue;
      }
      ai.questions++;
      touch(entry.at);
      const title = GENERIC_SOURCE.has(entry.detail) ? (space ? `All of ${space.name}` : "Whole library") : entry.detail;
      sources.set(title, (sources.get(title) ?? 0) + 1);
    } else if (entry.action === "Summary made" && placed) {
      ai.summaries++;
      touch(entry.at);
      if (entry.detail && !GENERIC_SOURCE.has(entry.detail)) sources.set(entry.detail, (sources.get(entry.detail) ?? 0) + 1);
    } else if (entry.action === "Translation made" && placed) {
      ai.translations++;
      touch(entry.at);
    }
  }

  for (const quiz of Object.values(data.quizzes)) {
    if (!mine(quiz.spaceId) || !within(quiz.createdAt)) continue;
    ai.quizzes++;
    touch(quiz.createdAt);
    const title = titleOf.get(quiz.documentId);
    if (title) sources.set(title, (sources.get(title) ?? 0) + 1);
  }
  for (const lesson of data.lessons) {
    if (!mine(lesson.spaceId) || !within(lesson.createdAt)) continue;
    ai.lessons++;
    touch(lesson.createdAt);
  }
  for (const note of data.notes) {
    if (note.origin !== "board" || !mine(note.spaceId) || !within(note.createdAt)) continue;
    ai.boardNotes++;
    touch(note.createdAt);
    if (note.documentTitle) sources.set(note.documentTitle, (sources.get(note.documentTitle) ?? 0) + 1);
  }
  for (const paper of data.papers) {
    if (!mine(paper.spaceId)) continue;
    for (const question of paper.questions) {
      if (question.markedAt && !question.selfMarked && within(question.markedAt)) {
        ai.answersMarked++;
        touch(question.markedAt);
      }
    }
  }

  const own = { quizAnswers: 0, cardsReviewed: 0, papersSat: 0, paperAnswers: 0, sessions: 0 };
  for (const quiz of Object.values(data.quizzes))
    if (mine(quiz.spaceId) && within(quiz.createdAt))
      own.quizAnswers += quiz.questions.filter((question) => question.selectedIndex !== undefined).length;
  for (const review of data.reviews) if (mine(review.spaceId) && within(review.at)) own.cardsReviewed++;
  for (const paper of data.papers) {
    if (!mine(paper.spaceId)) continue;
    if (paper.finishedAt && within(paper.finishedAt)) own.papersSat++;
    for (const question of paper.questions)
      if (question.answer?.trim() && within(question.markedAt ?? paper.finishedAt ?? paper.startedAt)) own.paperAnswers++;
  }
  for (const session of data.sessions) if (mine(session.spaceId) && within(session.at)) own.sessions++;

  stamps.sort();
  const oldest = data.activity.length ? data.activity[data.activity.length - 1].at : undefined;
  const logComplete =
    data.activity.length < ACTIVITY_LIMIT || (!!oldest && !!from && day(oldest) <= from);
  return {
    period: { ...(from ? { from } : {}), ...(to ? { to } : {}) },
    ...(spaceId ? { spaceId } : {}),
    ...(space ? { spaceName: space.name } : {}),
    ai,
    sources: [...sources.entries()]
      .map(([title, count]) => ({ title, count }))
      .sort((a, b) => b.count - a.count || a.title.localeCompare(b.title)),
    dates: {
      ...(stamps.length ? { first: day(stamps[0]), last: day(stamps[stamps.length - 1]) } : {}),
      days: [...days].filter(Boolean).sort(),
    },
    own,
    logComplete,
  };
}

const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

/**
 * A one-page statement for a student to attach to coursework. It says plainly
 * that it is self-reported and not a verification.
 */
export function aiRecordMarkdown(
  record: AiRecord,
  student?: { name?: string; email?: string },
  now: Date = new Date(),
): string {
  const { ai, own, dates } = record;
  const total = ai.questions + ai.summaries + ai.quizzes + ai.answersMarked + ai.lessons + ai.translations + ai.boardNotes;
  const period =
    record.period.from || record.period.to
      ? `${record.period.from || "the start"} to ${record.period.to || dateValue(now)}`
      : "all recorded use";
  const lines: string[] = [
    "# Record of AI use",
    "",
    "This is a statement of how I used the AI tutor in Folio. It is self-reported from the app's activity log on my device. It is not a verification and nobody has checked it.",
    "",
    `- Student: ${student?.name?.trim() || "Not given"}`,
    `- Course: ${record.spaceName || "All my courses"}`,
    `- Period: ${period}`,
    `- Written: ${dateValue(now)}`,
    "",
    "## What the AI did",
    "",
  ];
  if (!total) lines.push("No AI use is recorded for this period.");
  else {
    // Summaries and translations asked of the tutor are logged as tutor
    // questions, so those two lines appear only when something logged them
    // separately; a standing "0" would claim more than the log knows.
    lines.push(
      `- Questions asked of the tutor (including requests to summarise or explain in another language): ${ai.questions}`,
      ...(ai.summaries ? [`- Summaries made: ${ai.summaries}`] : []),
      `- Practice quizzes generated: ${ai.quizzes}`,
      `- Written answers marked by the AI: ${ai.answersMarked}`,
      `- Lessons generated: ${ai.lessons}`,
      ...(ai.boardNotes ? [`- Notes drafted from photos of the lecture board: ${ai.boardNotes}`] : []),
      ...(ai.translations ? [`- Explanations translated: ${ai.translations}`] : []),
    );
    if (ai.unplacedQuestions)
      lines.push(`- Further questions not tied to a course by the log: ${ai.unplacedQuestions}`);
  }
  lines.push("", "## What it was based on", "");
  if (record.sources.length)
    lines.push(...record.sources.map((source) => `- ${source.title}: ${plural(source.count, "use")}`));
  else lines.push("No sources are recorded.");
  lines.push("", "## When", "");
  if (dates.first)
    lines.push(
      `First use ${dates.first}, last use ${dates.last}, on ${plural(dates.days.length, "day")}: ${dates.days.join(", ")}.`,
    );
  else lines.push("No dates, because no AI use is recorded.");
  lines.push(
    "",
    "## What I did myself",
    "",
    `- Quiz questions answered: ${own.quizAnswers}`,
    `- Revision cards reviewed: ${own.cardsReviewed}`,
    `- Past papers finished: ${own.papersSat}`,
    `- Past paper questions answered in writing: ${own.paperAnswers}`,
    `- Daily study sessions: ${own.sessions}`,
    "",
    "## Limits of this record",
    "",
    "- It counts what Folio logged. It does not include the text of any conversation.",
    "- Tutor questions are counted from the log, which does not date individual chat messages.",
    "- Use of AI outside Folio is not included.",
  );
  if (!record.logComplete)
    lines.push("- The activity log holds only the most recent entries, so earlier use in this period may be missing.");
  return `${lines.join("\n")}\n`;
}
