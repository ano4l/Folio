import type {
  AiPolicy,
  Card,
  Lesson,
  Space,
  VaultDocument,
} from "./models.ts";

/** Languages the tutor can explain in. Course terms stay in English. */
export const EXPLAIN_LANGUAGES = [
  "English",
  "isiZulu",
  "isiXhosa",
  "Afrikaans",
  "Sesotho",
  "Setswana",
  "Shona",
  "Swahili",
] as const;

/** Returns a supported language, or English for anything else. */
export function normalizeLanguage(value: unknown): string {
  return typeof value === "string" &&
    (EXPLAIN_LANGUAGES as readonly string[]).includes(value)
    ? value
    : "English";
}
export const isBetaLanguage = (language: string) =>
  normalizeLanguage(language) !== "English";

export const BETA_NOTE =
  "Checked by machine, not by a lecturer. Course terms stay in English.";

/** Low-data decisions, in one place so they are tested. */
export const showThumbnails = (lowData: boolean | undefined) => !lowData;
export const autoDownloads = (_lowData: boolean | undefined) => false;
export function readerStartMode(
  lowData: boolean | undefined,
): "original" | "text" {
  return lowData ? "text" : "original";
}
/** Original pages are fetched only in Pages mode, and in low-data mode only after the user picks it. */
export function shouldLoadOriginal(
  lowData: boolean | undefined,
  mode: "original" | "text" | "summary",
  userPickedPages: boolean,
): boolean {
  if (mode !== "original") return false;
  return lowData ? userPickedPages : true;
}

export const DOC_CACHE = "folio-docs-v1";
/** A stable same-origin URL used as the Cache Storage key for a document. */
export const cacheKey = (documentId: string) =>
  `/offline/doc/${encodeURIComponent(documentId)}`;
export const downloadsStorageKey = "folio-downloads-v1";

export function formatMB(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 MB";
  const mb = bytes / 1_000_000;
  if (mb < 0.1) return "<0.1 MB";
  return mb < 10 ? `${mb.toFixed(1)} MB` : `${Math.round(mb)} MB`;
}

export type DownloadRecord = { bytes: number; at: string; spaceId: string };
export type DownloadMap = Record<string, DownloadRecord>;
export function courseDownloadSummary(
  records: DownloadMap,
  documentIds: string[],
): { saved: number; total: number; bytes: number } {
  let saved = 0,
    bytes = 0;
  for (const id of documentIds) {
    const record = records[id];
    if (record) {
      saved++;
      bytes += record.bytes;
    }
  }
  return { saved, total: documentIds.length, bytes };
}

export function policyLine(policy: AiPolicy | undefined): string | null {
  switch (policy) {
    case "guided":
      return "Guided: hints first, full explanations after you try";
    case "feedback":
      return "Feedback only: comments on your own work";
    case "off":
      return "The tutor is switched off for this course by whoever runs it";
    default:
      return null;
  }
}

export type ListenSegment = { text: string; pause?: number };
export type ListenItem = {
  id: string;
  kind: "lesson" | "summary" | "card";
  title: string;
  segments: ListenSegment[];
};

/** Plain text for speech: no markdown, no source markers. */
export function speechText(markdown: string): string {
  return markdown
    .replace(/\[SOURCE:\d+\]/g, "")
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^\s{0,3}#{1,6}\s+/gm, "")
    .replace(/^\s*[-*+]\s+/gm, "")
    .replace(/^\s*\d+[.)]\s+/gm, "")
    .replace(/[*_`>|]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Splits long text into sentence-sized chunks the speech engine handles well. */
export function chunkText(text: string, max = 220): string[] {
  const sentences = text.match(/[^.!?\n]+[.!?]*\s*/g) || [text];
  const out: string[] = [];
  let line = "";
  for (const sentence of sentences) {
    if (line && (line + sentence).length > max) {
      out.push(line.trim());
      line = "";
    }
    line += sentence;
  }
  if (line.trim()) out.push(line.trim());
  return out;
}

/**
 * What the player reads, in order: saved lessons, then document summaries,
 * then revision cards as question, pause, answer.
 */
export function listeningQueue(
  space: Space,
  lessons: Lesson[],
  documents: VaultDocument[],
  cards: Card[],
  maxCards = 40,
): ListenItem[] {
  const queue: ListenItem[] = [];
  for (const lesson of lessons
    .filter((item) => item.spaceId === space.id)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
    const text = speechText(lesson.text);
    if (text)
      queue.push({
        id: `lesson:${lesson.id}`,
        kind: "lesson",
        title: lesson.title,
        segments: chunkText(text).map((part) => ({ text: part })),
      });
  }
  for (const doc of documents.filter((item) => space.documentIds.includes(item.id))) {
    const text = speechText(doc.summary || "");
    if (doc.status === "Ready" && text)
      queue.push({
        id: `summary:${doc.id}`,
        kind: "summary",
        title: doc.title,
        segments: [
          { text: `Summary of ${doc.title}.`, pause: 400 },
          ...chunkText(text).map((part) => ({ text: part })),
        ],
      });
  }
  for (const card of cards.filter((item) => item.spaceId === space.id).slice(0, maxCards)) {
    const front = speechText(card.front),
      back = speechText(card.back);
    if (front && back)
      queue.push({
        id: `card:${card.id}`,
        kind: "card",
        title: front.slice(0, 80),
        segments: [{ text: front, pause: 3000 }, { text: back }],
      });
  }
  return queue;
}

/** What a saved file is, from its first bytes. Saved files carry no name. */
export function sniffKind(bytes: Uint8Array): "pdf" | "image" | "other" {
  const at = (...values: number[]) => values.every((value, index) => bytes[index] === value);
  if (at(0x25, 0x50, 0x44, 0x46)) return "pdf";
  if (at(0x89, 0x50, 0x4e, 0x47) || at(0xff, 0xd8, 0xff)) return "image";
  return "other";
}
