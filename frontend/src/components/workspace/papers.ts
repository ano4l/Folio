import { matchConcept, recordAttempt } from "./learning.ts";
import {
  type Attempt,
  type Concept,
  type Paper,
  type PaperQuestion,
  type VaultDocument,
  type WorkspaceData,
} from "./models.ts";

export type PaperPage = { page: number; text: string };
/** A question with the extra fields Folio keeps while a paper is being sat. */
export type SittingQuestion = PaperQuestion & { aiAwarded?: number };
/** A paper with the seconds already spent on it (the clock stops when the student leaves). */
export type Sitting = Paper & { elapsed?: number };

export const PAPER_TYPE = "Exam & Past Paper";

const MEMO_WORDS =
  /\b(memo|memoranda|memorandum|marking\s+guidelines?|marking\s+guide|mark(?:ing)?\s+scheme|solutions?|answers?|answer\s+key)\b/i;
const PAPER_WORDS = /\b(past\s+paper|question\s+paper|paper|exam(?:ination)?|test|assessment)\b/i;

export function isMemo(document: Pick<VaultDocument, "title" | "type">): boolean {
  return MEMO_WORDS.test(document.title || "");
}

/** A past paper: filed as one, or titled like one, and not itself a memo. */
export function isPaper(document: Pick<VaultDocument, "title" | "type">): boolean {
  if (isMemo(document)) return false;
  if (document.type === PAPER_TYPE) return true;
  return /\b(past\s+paper|question\s+paper|exam(?:ination)?\s+paper)\b/i.test(document.title || "") ||
    (PAPER_WORDS.test(document.title || "") && /\b(19|20)\d{2}\b/.test(document.title || ""));
}

/** The pages of a document as plain text, or none when it has no extracted text. */
export function documentPages(document: Pick<VaultDocument, "sourcePages" | "rawText">): PaperPage[] {
  const pages = (document.sourcePages || [])
    .map((item, index) => ({ page: item.page ?? index + 1, text: item.text || "" }))
    .filter((item) => item.text.trim());
  if (pages.length) return pages;
  return document.rawText?.trim() ? [{ page: 1, text: document.rawText }] : [];
}

/** The number of the question a sub-question sits under: "1.2.1" under "1.2", "2(a)(i)" under "2(a)". */
export function parentOf(id: string): string | null {
  if (id.endsWith(")")) {
    const open = id.lastIndexOf("(");
    return open > 0 ? id.slice(0, open) : null;
  }
  const dot = id.lastIndexOf(".");
  return dot > 0 ? id.slice(0, dot) : null;
}

/** "Question 2(a)" and " 2 (a) " become "2(a)", so a typed number matches a printed one. */
export function normalizeNumber(label: string): string {
  return label
    .replace(/^\s*(?:question|q)\s*\.?\s*/i, "")
    .replace(/\s+/g, "")
    .replace(/[.:]+$/, "")
    .toLowerCase();
}

type Line = { page: number; text: string };
type Node = {
  id: string;
  label: string;
  page: number;
  lines: string[];
  text: string;
  marks: number | null;
};

const MARKS_END =
  /(?:[\[(]\s*(?:total\s*[:=]?\s*)?(\d{1,3})\s*(?:marks?|mks)?\s*[\])]|\b(\d{1,3})\s*marks?)\s*\.?\s*$/i;
const QUESTION = /^(?:question|q)\s*\.?\s*(\d{1,3})\b\s*(?:[:.\-–—)]\s*)?(.*)$/i;
const DOTTED = /^(\d{1,2}(?:\.\d{1,2}){1,3})\s*[.):\-–]?(?:\s+(\S.*))?$/;
const BARE = /^(\d{1,2})\s*[.)]\s+(\S.*)$/;
const LETTER = /^(?:\(([a-z]|[ivx]{2,5})\)|([a-z])\))\s*(.*)$/;
const ROMAN = /^(?:i|ii|iii|iv|v|vi|vii|viii|ix|x)$/;
const UNITS =
  /^(hours?|hrs?|minutes?|mins?|seconds?|litres?|liters?|kg|g|m|cm|mm|km|ml|%|percent|marks?|million|billion|times|years?|days?)\b/i;
const SECTION = /^(?:section|part)\s+[a-z0-9]{1,3}\b/i;
const ANSWER_ALL =
  /^(?:answer|attempt)\s+(?:all|any|one|two|three|four|five|six|\d+)\b.*\b(?:questions?|sections?)\b/i;
const TOTAL_LINE = /^\[?\s*(?:grand\s+)?total(?:\s+marks?)?\s*[:=]?\s*\d{1,3}\s*(?:marks?)?\s*\]?\.?$/i;
const HEADER_LINE =
  /^(?:time|duration|total(?:\s+marks)?|marks|examiner|moderator|internal|external|date|instructions?|student\s+(?:number|no)|surname|candidate)\s*[:\-]/i;
const FOOTER_LINE =
  /^(?:page\s+\d+(?:\s*(?:of|\/)\s*\d+)?|\[?turn\s+over\]?|copyright.*|continued.*|\d{1,2}|\d{1,2}\s*\/\s*\d{1,2})$/i;
const QUESTION_WORD =
  /\b(define|explain|calculate|state|describe|discuss|list|identify|compare|name|write|what|why|how|give|determine|show|solve|prove|derive|evaluate|outline|differentiate|distinguish|justify|illustrate|analy[sz]e|complete|draw|design|suggest|briefly|critically|mention|select|choose|which|find|simplify|factori[sz]e|expand|integrate|convert|assess|examine|account|refer|consider|use|study|read|given|following|is|are|does|do)\b/i;

function lineList(pages: PaperPage[]): Line[] {
  const lines: Line[] = [];
  for (const page of pages) {
    for (const raw of (page.text || "").split(/\r?\n/)) {
      const text = raw.replace(/\s+/g, " ").trim();
      if (text) lines.push({ page: page.page, text });
    }
  }
  // Lines that repeat on three or more pages are running headers and footers.
  const pagesOf = new Map<string, Set<number>>();
  for (const line of lines) {
    if (line.text.length > 90) continue;
    const key = line.text.toLowerCase().replace(/\d+/g, "#");
    const set = pagesOf.get(key) || new Set<number>();
    set.add(line.page);
    pagesOf.set(key, set);
  }
  return lines.filter((line) => {
    if (line.text.length > 90) return true;
    const key = line.text.toLowerCase().replace(/\d+/g, "#");
    return (pagesOf.get(key)?.size || 0) < 3 || QUESTION.test(line.text) || DOTTED.test(line.text);
  });
}

function takeMarks(text: string): { text: string; marks: number | null } {
  const trimmed = text.trim();
  const end = MARKS_END.exec(trimmed);
  if (end) {
    const marks = Number(end[1] ?? end[2]);
    // Unnumbered parts each carrying their own "(4)": the question is worth
    // their sum, and each part keeps its marks in the text.
    const parts = trimmed
      .slice(0, end.index)
      .split("\n")
      // The first line is the heading, whose bracketed figure is a total, not a part.
      .slice(1)
      .map((line) => /[\[(]\s*(\d{1,3})\s*(?:marks?|mks)?\s*[\])]\s*\.?\s*$/i.exec(line.trim()))
      .filter((found): found is RegExpExecArray => Boolean(found));
    if (parts.length) {
      const sum = marks + parts.reduce((total, found) => total + Number(found[1]), 0);
      return { text: trimmed, marks: sum > 0 ? sum : null };
    }
    return { text: trimmed.slice(0, end.index).trim(), marks: marks > 0 ? marks : null };
  }
  // Multiple-choice questions put the marks after the stem, not after the options.
  const first = trimmed.split("\n")[0];
  const stem = MARKS_END.exec(first);
  if (stem && trimmed.includes("\n")) {
    const marks = Number(stem[1] ?? stem[2]);
    return {
      text: (first.slice(0, stem.index).trim() + trimmed.slice(first.length)).trim(),
      marks: marks > 0 ? marks : null,
    };
  }
  return { text: trimmed, marks: null };
}

function parseNodes(pages: PaperPage[]): { nodes: Node[]; headers: boolean } {
  const lines = lineList(pages);
  const headers = lines.some((line) => QUESTION.test(line.text));
  const nodes: Node[] = [];
  const used = new Set<string>();
  let current: Node | null = null,
    numeric: Node | null = null,
    letter: Node | null = null,
    top: number | null = null,
    lastLetter = "";

  const open = (id: string, label: string, page: number, rest: string) => {
    const node: Node = { id, label, page, lines: rest ? [rest] : [], text: "", marks: null };
    nodes.push(node);
    used.add(id);
    current = node;
    return node;
  };

  for (const { page, text } of lines) {
    if (TOTAL_LINE.test(text)) continue;
    if (FOOTER_LINE.test(text) && !/^\d{1,2}\s*[.)]/.test(text)) continue;
    if (SECTION.test(text) || ANSWER_ALL.test(text)) {
      current = numeric = letter = null;
      lastLetter = "";
      continue;
    }
    if (HEADER_LINE.test(text) && !current) continue;
    if (HEADER_LINE.test(text) && /^(?:time|duration|total|marks|examiner|moderator|date)/i.test(text)) continue;

    const q = QUESTION.exec(text);
    if (q && !used.has(q[1])) {
      numeric = open(q[1], `Question ${q[1]}`, page, q[2].trim());
      top = Number(q[1]);
      letter = null;
      lastLetter = "";
      continue;
    }
    const dotted = DOTTED.exec(text);
    if (dotted && !used.has(dotted[1]) && !UNITS.test(dotted[2] || "") && (dotted[2] || headers)) {
      const first = Number(dotted[1].split(".")[0]);
      const fits = headers
        ? first === top
        : top === null || first === top || first === top + 1;
      if (fits) {
        top = first;
        numeric = open(dotted[1], dotted[1], page, (dotted[2] || "").trim());
        letter = null;
        lastLetter = "";
        continue;
      }
    }
    if (!headers) {
      const bare = BARE.exec(text);
      if (bare && !used.has(bare[1]) && Number(bare[1]) === (top ?? 0) + 1) {
        top = Number(bare[1]);
        numeric = open(bare[1], bare[1], page, bare[2].trim());
        letter = null;
        lastLetter = "";
        continue;
      }
    }
    const part = LETTER.exec(text);
    if (part && numeric) {
      const token = part[1] || part[2];
      const next = lastLetter ? String.fromCharCode(lastLetter.charCodeAt(0) + 1) : "a";
      const roman = ROMAN.test(token) && letter !== null && token !== next;
      if (roman && letter) {
        const id = `${letter.id}(${token})`;
        if (!used.has(id)) {
          open(id, id, page, part[3].trim());
          continue;
        }
      } else {
        const id = `${numeric.id}(${token})`;
        if (!used.has(id)) {
          letter = open(id, id, page, part[3].trim());
          lastLetter = token;
          continue;
        }
      }
    }
    if (current) (current as Node).lines.push(text);
  }
  for (const node of nodes) {
    const taken = takeMarks(node.lines.join("\n"));
    node.text = taken.text;
    node.marks = taken.marks;
  }
  return { nodes, headers };
}

/**
 * Splits the extracted text of a paper into answerable questions. A question that
 * only introduces sub-questions is not returned; its text is carried into each
 * sub-question as context. Returns an empty list when nothing reliable is found.
 */
export function splitPaper(pages: PaperPage[]): PaperQuestion[] {
  const { nodes } = parseNodes(pages);
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const parents = new Set(nodes.map((node) => parentOf(node.id)).filter(Boolean) as string[]);
  const questions: PaperQuestion[] = [];
  for (const node of nodes) {
    if (parents.has(node.id)) continue;
    const context: string[] = [];
    for (let id = parentOf(node.id); id; id = parentOf(id)) {
      const parent = byId.get(id);
      if (parent?.text) context.unshift(parent.text.slice(0, 1500));
    }
    const own = node.text.trim();
    if (own.length < 3) continue;
    questions.push({
      id: node.id,
      label: node.label,
      text: [...context, own].join("\n\n"),
      marks: node.marks,
      page: node.page,
    });
  }
  if (questions.length < 2) return [];
  const likely = questions.filter(
    (item) => item.marks !== null || /\?/.test(item.text) || QUESTION_WORD.test(item.text.slice(0, 70)),
  ).length;
  return likely / questions.length >= 0.6 ? questions : [];
}

/** Time allowed (minutes) and total marks, when the paper's first page states them. */
export function paperMeta(pages: PaperPage[]): { minutes: number | null; marks: number | null } {
  const lines = lineList(pages);
  const head = lines.slice(0, 40).map((line) => line.text);
  let minutes: number | null = null;
  for (const line of head) {
    if (!/\b(time|duration|hours?|hrs?|minutes?|mins?)\b/i.test(line)) continue;
    if (/^(?:question|q)\s*\d/i.test(line)) continue;
    const hours = /(\d+(?:[.,]\d+)?)\s*(½|1\/2)?\s*(?:hours?|hrs?)\b(?:\s*(?:and\s*)?(\d{1,2})\s*(?:minutes?|mins?))?/i.exec(line);
    if (hours) {
      const value = Number(hours[1].replace(",", ".")) + (hours[2] ? 0.5 : 0);
      minutes = Math.round(value * 60 + (hours[3] ? Number(hours[3]) : 0));
    } else {
      const mins = /(\d{1,3})\s*(?:minutes?|mins?)\b/i.exec(line);
      if (mins) minutes = Number(mins[1]);
    }
    if (minutes !== null) break;
  }
  if (minutes !== null && (minutes < 10 || minutes > 360)) minutes = null;
  let marks: number | null = null;
  for (const line of head) {
    const found =
      /total(?:\s+marks?)?\s*[:=\-]?\s*(\d{1,3})\b/i.exec(line) ||
      /\bmarks?\s*[:=]\s*(\d{1,3})\b/i.exec(line) ||
      /\b(\d{1,3})\s*marks\b/i.exec(line);
    if (found) {
      marks = Number(found[1]);
      break;
    }
  }
  if (marks === null) {
    for (const { text } of lines) {
      const found = /(?:grand\s+total|total\s+marks)\s*[:=]?\s*(\d{1,3})\b/i.exec(text);
      if (found) marks = Math.max(marks ?? 0, Number(found[1]));
    }
  }
  return { minutes, marks: marks && marks > 0 ? marks : null };
}

const TITLE_NOISE = new Set([
  "memo", "memorandum", "memoranda", "marking", "guideline", "guidelines", "guide", "scheme", "solution",
  "solutions", "answer", "answers", "key", "paper", "past", "exam", "examination", "test", "question",
  "questions", "pdf", "final", "the", "of", "and", "for", "with", "draft", "copy", "version",
]);
const SESSIONS = ["june", "july", "november", "october", "december", "january", "february", "march", "supplementary", "supp", "mid", "main"];

function titleFacts(title: string) {
  const text = title.toLowerCase();
  const year = /\b((?:19|20)\d{2})\b/.exec(text)?.[1] || null;
  const number = /\b(?:paper|p)\s*0?(\d)\b/.exec(text)?.[1] || null;
  const words = new Set(
    text
      .split(/[^a-z0-9]+/)
      .filter((word) => word.length > 1 && !TITLE_NOISE.has(word) && !/^\d+$/.test(word) && !/^p\d$/.test(word)),
  );
  return { year, number, words };
}

/**
 * The most likely memo for a paper among the given documents (the course's own).
 * Returns null when no memo clearly belongs to it.
 */
export function findMemo(paper: VaultDocument, documents: VaultDocument[]): VaultDocument | null {
  const target = titleFacts(paper.title);
  const scored: { document: VaultDocument; score: number }[] = [];
  for (const document of documents) {
    if (document.id === paper.id || !isMemo(document)) continue;
    const facts = titleFacts(document.title);
    if (target.year && facts.year && target.year !== facts.year) continue;
    if (target.number && facts.number && target.number !== facts.number) continue;
    let score = 0;
    if (target.year && facts.year) score += 3;
    if (target.number && facts.number) score += 2;
    let shared = 0;
    for (const word of target.words) if (facts.words.has(word)) shared++;
    score += Math.min(shared, 3);
    for (const session of SESSIONS)
      if (target.words.has(session) && facts.words.has(session)) score += 1;
    scored.push({ document, score });
  }
  scored.sort((a, b) => b.score - a.score);
  if (!scored.length || scored[0].score < 3) return null;
  if (scored[1] && scored[1].score === scored[0].score) return null;
  return scored[0].document;
}

/** Memo text for each question number: the memo's own answer, else its parent's. Empty when not found. */
export function memoAnswers(
  memoPages: PaperPage[],
  questions: Pick<PaperQuestion, "id">[],
): Record<string, string> {
  const { nodes } = parseNodes(memoPages);
  const own = new Map<string, string>();
  for (const node of nodes) own.set(node.id, node.text.trim());
  const gather = (id: string) => {
    const parts: string[] = [];
    for (const node of nodes)
      if (node.id === id || node.id.startsWith(`${id}.`) || node.id.startsWith(`${id}(`))
        if (own.get(node.id)) parts.push(`${node.id} ${own.get(node.id)}`);
    return parts;
  };
  const result: Record<string, string> = {};
  for (const question of questions) {
    const id = normalizeNumber(question.id);
    let parts = gather(id);
    if (!parts.length) {
      for (let up = parentOf(id); up && !parts.length; up = parentOf(up)) {
        const text = own.get(up);
        if (text) parts = [text];
      }
    } else if (parts.length === 1 && parts[0].startsWith(`${id} `)) {
      parts = [parts[0].slice(id.length + 1)];
    }
    result[question.id] = parts.join("\n").slice(0, 2000);
  }
  return result;
}

/** Questions typed by hand, one per line: "1.1 4", "Question 2, 10 marks", "3". */
export function parseManualQuestions(text: string): PaperQuestion[] {
  const questions: PaperQuestion[] = [];
  const seen = new Set<string>();
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const both = /^(.*?\S)[\s,:=\-]+(\d{1,3})\s*(?:marks?)?$/i.exec(line);
    const label = (both ? both[1] : line).replace(/[,:]+$/, "").trim();
    const id = normalizeNumber(label);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    questions.push({
      id,
      label: /^\d/.test(label) ? label : label,
      text: `Question ${label}: read it in the paper and answer it here.`,
      marks: both ? Number(both[2]) : null,
      page: null,
    });
  }
  return questions;
}

export const answered = (question: PaperQuestion) => !!question.answer?.trim();
/** A real mark: set against a memo or by the student. Feedback alone never counts. */
export const hasMark = (question: PaperQuestion) =>
  typeof question.awarded === "number" && typeof question.marks === "number" && question.marks > 0;

export type ConceptResult = { conceptId: string; awarded: number; available: number; questions: number };
export type PaperScore = {
  awarded: number;
  available: number;
  /** Questions with a real mark. */
  marked: number;
  answered: number;
  skipped: number;
  /** Answered, with feedback but no mark. */
  feedbackOnly: number;
  /** Answered, with neither a mark nor feedback yet. */
  pending: number;
  skippedMarks: number;
  total: number;
  concepts: ConceptResult[];
};

export function scorePaper(paper: Pick<Paper, "questions">): PaperScore {
  const score: PaperScore = {
    awarded: 0, available: 0, marked: 0, answered: 0, skipped: 0,
    feedbackOnly: 0, pending: 0, skippedMarks: 0, total: paper.questions.length, concepts: [],
  };
  const byConcept = new Map<string, ConceptResult>();
  for (const question of paper.questions) {
    const done = answered(question);
    if (done) score.answered++;
    else {
      score.skipped++;
      score.skippedMarks += question.marks || 0;
    }
    if (hasMark(question)) {
      const marks = question.marks as number;
      const awarded = Math.min(marks, Math.max(0, question.awarded as number));
      score.awarded += awarded;
      score.available += marks;
      score.marked++;
      if (question.conceptId) {
        const item = byConcept.get(question.conceptId) || {
          conceptId: question.conceptId, awarded: 0, available: 0, questions: 0,
        };
        item.awarded += awarded;
        item.available += marks;
        item.questions++;
        byConcept.set(question.conceptId, item);
      }
    } else if (done && question.feedback) score.feedbackOnly++;
    else if (done) score.pending++;
  }
  score.concepts = [...byConcept.values()].sort(
    (a, b) => a.awarded / a.available - b.awarded / b.available || b.available - a.available,
  );
  return score;
}

export type PaperAttempt = Omit<Attempt, "id" | "at"> & { at?: string };

/** Evidence from a sitting: only questions with a real mark and a concept. */
export function paperAttempts(paper: Paper, concepts: Concept[]): PaperAttempt[] {
  const known = new Set(concepts.map((concept) => concept.id));
  const result: PaperAttempt[] = [];
  for (const question of paper.questions) {
    if (!hasMark(question)) continue;
    const concept =
      (question.conceptId && known.has(question.conceptId) ? question.conceptId : null) ||
      matchConcept(concepts, question.text)?.id;
    if (!concept) continue;
    const marks = question.marks as number;
    result.push({
      spaceId: paper.spaceId,
      conceptId: concept,
      kind: "paper",
      score: Math.min(1, Math.max(0, (question.awarded as number) / marks)),
      ref: `${paper.id}:${question.id}`,
      ...(question.markedAt ? { at: question.markedAt } : {}),
    });
  }
  return result;
}

/**
 * Brings the recorded evidence for a sitting in line with its current marks, so
 * recording twice never counts twice. Returns the same object when nothing changed.
 */
export function syncPaperAttempts(data: WorkspaceData, paper: Paper, concepts: Concept[]): WorkspaceData {
  const prefix = `${paper.id}:`;
  const wanted = paperAttempts(paper, concepts);
  const existing = (data.attempts || []).filter((item) => item.ref?.startsWith(prefix));
  const same =
    existing.length === wanted.length &&
    wanted.every((item) =>
      existing.some(
        (old) =>
          old.ref === item.ref &&
          old.conceptId === item.conceptId &&
          Math.abs(old.score - item.score) < 1e-9,
      ),
    );
  if (same) return data;
  let next: WorkspaceData = {
    ...data,
    attempts: (data.attempts || []).filter((item) => !item.ref?.startsWith(prefix)),
  };
  for (const item of wanted) next = recordAttempt(next, item);
  return next;
}
