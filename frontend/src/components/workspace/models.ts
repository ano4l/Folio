export type User = { id: string; email: string; displayName: string; isAdmin?: boolean };
export type SourcePage = { page: number | null; text: string };
export type VaultDocument = {
  id: string;
  title: string;
  type: string;
  date: string;
  pages: number;
  status: string;
  /** What kind of file the original is. Older responses do not say. */
  kind?: "pdf" | "word" | "image";
  confidence: number;
  summary: string;
  rawText?: string;
  entities: { label: string; value: string }[];
  sourcePages?: SourcePage[];
};
export type Citation = {
  documentId: string;
  title: string;
  page: number | null;
  number?: number;
  excerpt: string;
};
/** One thing a course expects you to understand, and what it builds on. */
export type Concept = {
  id: string;
  name: string;
  /** Ids of concepts that should be understood first. */
  prereqs: string[];
  documentId?: string;
  page?: number | null;
  origin?: "headings" | "ai" | "manual" | "shared";
};
/**
 * How the tutor may help in a course. Set by whoever runs the shared course.
 * open: full explanations. guided: questions and hints first. feedback:
 * comments on the student's own work, never a finished answer. off: no tutor.
 */
export type AiPolicy = "open" | "guided" | "feedback" | "off";
export type SharedCourse = {
  id: string;
  joinCode: string;
  role: "owner" | "tutor" | "member";
  policy?: AiPolicy;
  syncedAt?: string;
};
export type Space = {
  id: string;
  name: string;
  documentIds: string[];
  createdAt: string;
  color?: string;
  examDate?: string;
  /** Module code and institution, e.g. "ITDSA2-B12" at "Eduvos". */
  code?: string;
  institution?: string;
  concepts?: Concept[];
  shared?: SharedCourse;
  diagnosedAt?: string;
};
export type Note = {
  id: string;
  spaceId: string;
  title: string;
  text: string;
  documentId: string;
  documentTitle: string;
  sourcePage: number | null;
  createdAt: string;
  /** Block editor document. `text` stays as its plain-text projection. */
  content?: unknown[];
  updatedAt?: string;
  /** "board": drafted by the AI from photos of a lecture board. */
  origin?: "board";
};
export type Card = {
  id: string;
  spaceId: string;
  front: string;
  back: string;
  documentId: string;
  documentTitle: string;
  sourcePage: number | null;
  sourceExcerpt: string;
  dueAt: string;
  intervalDays: number;
  reviews: number;
  ease?: number;
  lapses?: number;
  topic?: string;
  conceptId?: string;
  /** FSRS memory state. Cards without it are scheduled from their interval. */
  stability?: number;
  difficulty?: number;
  lastReviewAt?: string;
};
export type Question = {
  prompt: string;
  options: string[];
  correctIndex: number;
  explanation: string;
  sourceDocumentId: string;
  sourceTitle: string;
  sourceExcerpt: string;
  sourcePage: number | null;
  selectedIndex?: number;
  conceptId?: string;
};
export type Quiz = {
  id: string;
  documentId: string;
  spaceId: string;
  questions: Question[];
  createdAt: string;
  topic?: string;
  difficulty?: string;
};
export type Message = {
  id: string;
  role: "user" | "assistant";
  text: string;
  citations?: Citation[];
  saved?: boolean;
  error?: boolean;
  cancelled?: boolean;
};
export type Task = {
  id: string;
  title: string;
  due: string;
  priority: "High" | "Normal" | "Low";
  completed: boolean;
  documentId?: string;
  sourcePage?: number | null;
  excerpt?: string;
  importKey?: string;
  spaceId?: string;
  kind?: "task" | "exam";
};
export type Highlight = {
  id: string;
  documentId: string;
  page: number | null;
  text: string;
  color: string;
  /** Rectangles as fractions of the page box: [left, top, width, height]. */
  rects: number[][];
  createdAt: string;
};
export type Recent = {
  kind: "doc" | "note";
  id: string;
  at: string;
  page?: number | null;
};
export type ReviewEvent = {
  at: string;
  cardId: string;
  spaceId: string;
  rating: number;
};
export type Preferences = {
  language?: string;
  onboarded?: boolean;
  /** Skip thumbnails and original pages unless asked; prefer text. */
  lowData?: boolean;
  /** Language for explanations, e.g. "isiZulu". Course terms stay in English. */
  explainIn?: string;
  speechRate?: number;
};
/** One piece of evidence about what a student can do. `score` is 0 to 1. */
export type Attempt = {
  id: string;
  at: string;
  spaceId: string;
  conceptId: string;
  kind: "choice" | "written" | "card" | "paper" | "diagnostic";
  score: number;
  /** What was attempted: a quiz, card or paper question id. */
  ref?: string;
};
export type ApplicationStatus =
  "saved" | "applying" | "applied" | "assessment" | "interview" | "offer" | "closed";
export type ApplicationType = "job" | "internship" | "graduate" | "learnership" | "bursary";
export type KitItem = { id: string; label: string; documentId?: string; done?: boolean };
export type Application = {
  id: string;
  organisation: string;
  role: string;
  type: ApplicationType;
  status: ApplicationStatus;
  url?: string;
  /** Closing date, YYYY-MM-DD. */
  closing?: string;
  interviewAt?: string;
  location?: string;
  pay?: string;
  contact?: string;
  notes?: string;
  /** The advert text as pasted, kept for preparation. */
  advert?: string;
  requirements: string[];
  kit: KitItem[];
  history: { status: ApplicationStatus; at: string }[];
  outcome?: "accepted" | "rejected" | "withdrawn" | "expired";
  createdAt: string;
  updatedAt: string;
};
export type PaperQuestion = {
  id: string;
  /** As printed, e.g. "1.2" or "Question 3". */
  label: string;
  text: string;
  marks: number | null;
  page: number | null;
  conceptId?: string;
  answer?: string;
  awarded?: number;
  feedback?: string;
  missing?: string[];
  markedAt?: string;
  /** True when the student marked it themselves against the memo. */
  selfMarked?: boolean;
  /** The memo-checked mark, kept when the student overrules it. */
  aiAwarded?: number;
};
export type Paper = {
  id: string;
  spaceId: string;
  documentId: string;
  memoDocumentId?: string;
  title: string;
  questions: PaperQuestion[];
  createdAt: string;
  minutes?: number;
  startedAt?: string;
  finishedAt?: string;
  /** Seconds on the clock so far, so a reload does not reset the timer. */
  elapsed?: number;
};
/** A saved explanation of one concept: used in sessions, offline and for listening. */
export type Lesson = {
  id: string;
  spaceId: string;
  conceptId: string;
  title: string;
  text: string;
  citations?: Citation[];
  language?: string;
  createdAt: string;
};
export type StudySession = {
  id: string;
  spaceId: string;
  at: string;
  minutes: number;
  cards: number;
  questions: number;
  correct: number;
  conceptId?: string;
};
export type Activity = {
  id: string;
  at: string;
  action: string;
  category:
    "Access" | "Document" | "Study" | "Security" | "AI Queries" | "Tasks";
  detail: string;
};
export type WorkspaceData = {
  spaces: Space[];
  notes: Note[];
  cards: Card[];
  quizzes: Record<string, Quiz>;
  chats: Record<string, Message[]>;
  tasks: Task[];
  favorites: string[];
  dismissedImports: string[];
  activity: Activity[];
  recycled: Pick<VaultDocument, "id" | "title" | "type">[];
  highlights: Highlight[];
  recents: Recent[];
  reviews: ReviewEvent[];
  preferences: Preferences;
  attempts: Attempt[];
  applications: Application[];
  papers: Paper[];
  lessons: Lesson[];
  sessions: StudySession[];
};
export const emptyWorkspace = (): WorkspaceData => ({
  spaces: [],
  notes: [],
  cards: [],
  quizzes: {},
  chats: {},
  tasks: [],
  favorites: [],
  dismissedImports: [],
  activity: [],
  recycled: [],
  highlights: [],
  recents: [],
  reviews: [],
  preferences: {},
  attempts: [],
  applications: [],
  papers: [],
  lessons: [],
  sessions: [],
});
export const newId = () => crypto.randomUUID();
export const categories = [
  "Document",
  "Study Material",
  "Lecture Notes",
  "Board Photo",
  "Textbook & Reading",
  "Assignment & Coursework",
  "Exam & Past Paper",
  "Research & Report",
  "Academic Record",
  "Certificate & Qualification",
  "Application & Admission",
  "Funding Award Letter",
  "Bursary Agreement",
  "Fee Statement",
  "Bank Letter",
  "Appeal Correspondence",
  "Bank Statement",
  "Invoice & Receipt",
  "Budget & Financial Record",
  "Tax Document",
  "Identity & Personal Record",
  "CV & Cover Letter",
  "Employment & Work",
  "Contract & Agreement",
  "Housing & Property",
  "Medical & Health",
  "Insurance",
  "Travel & Immigration",
  "Letter & Correspondence",
  "Other",
];
export function sourcePages(doc: VaultDocument): SourcePage[] {
  return doc.sourcePages?.length
    ? doc.sourcePages.map((p) => ({
        page: p.page && p.page > 0 ? p.page : null,
        text: p.text,
      }))
    : [{ page: null, text: doc.rawText || "" }];
}
export function reviewCard(
  card: Card,
  recalled: boolean,
  now = new Date(),
): Card {
  const intervalDays = recalled
    ? Math.min(30, card.intervalDays ? card.intervalDays * 2 : 1)
    : 0;
  return {
    ...card,
    intervalDays,
    reviews: card.reviews + 1,
    dueAt: new Date(
      now.getTime() + (recalled ? intervalDays * 86400000 : 600000),
    ).toISOString(),
  };
}
export const dueCards = (cards: Card[], now = Date.now()) =>
  cards.filter((c) => !c.dueAt || new Date(c.dueAt).getTime() <= now);
export const dateValue = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
export const today = () => dateValue(new Date());
export function shiftDate(date: string, days: number) {
  const value = new Date(`${date}T12:00:00`);
  value.setDate(value.getDate() + days);
  return dateValue(value);
}
export function quizProgress(quizzes: Quiz[]) {
  const answers = quizzes
    .flatMap((q) => q.questions)
    .filter((q) => q.selectedIndex !== undefined);
  return {
    answered: answers.length,
    correct: answers.filter((q) => q.selectedIndex === q.correctIndex).length,
    rounds: quizzes.length,
  };
}
export function answerQuestion(
  quiz: Quiz,
  questionIndex: number,
  selectedIndex: number,
): Quiz {
  if (
    !Number.isInteger(selectedIndex) ||
    selectedIndex < 0 ||
    selectedIndex > 3
  )
    return quiz;
  return {
    ...quiz,
    questions: quiz.questions.map((question, index) =>
      index !== questionIndex || question.selectedIndex !== undefined
        ? question
        : { ...question, selectedIndex },
    ),
  };
}
