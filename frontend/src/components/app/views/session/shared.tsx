"use client";
import {
  courseConcepts,
  evidence,
  masteryFor,
  MIN_EVIDENCE,
  type ConceptMastery,
} from "../../../workspace/learning";
import type { Concept, Space, VaultDocument, WorkspaceData } from "../../../workspace/models";
import { Badge, cn } from "../../ui";

export const docsOf = (space: Space, documents: VaultDocument[]) =>
  documents.filter((doc) => space.documentIds.includes(doc.id));
export const readyDocsOf = (space: Space, documents: VaultDocument[]) =>
  docsOf(space, documents).filter((doc) => doc.status === "Ready");

/** Mastery of every concept in a course, from recorded and derived evidence. */
export function masteryOf(data: WorkspaceData, space: Space, documents: VaultDocument[], now = new Date()) {
  const concepts = courseConcepts(space, docsOf(space, documents));
  return masteryFor(concepts, evidence(data, space, concepts), now);
}

/** Words for a level. A level is only stated once there is enough evidence. */
export const levelWord = (item: Pick<ConceptMastery, "enough" | "level">) =>
  !item.enough || item.level === "unknown"
    ? "Not enough evidence yet"
    : { weak: "Weak", developing: "Developing", secure: "Secure" }[item.level];

const percent = (value: number) => Math.round(value * 100);

/** "between 55% and 80%": a range, never one number. Null without enough evidence. */
export const rangeWords = (item: Pick<ConceptMastery, "enough" | "low" | "high">) =>
  item.enough ? `between ${percent(item.low)}% and ${percent(item.high)}%` : null;

/** Roughly how many more answers before a level can be stated. */
export const moreAnswers = (item: Pick<ConceptMastery, "attempts">) =>
  Math.max(1, MIN_EVIDENCE - item.attempts);

export const needMore = (item: Pick<ConceptMastery, "attempts">) =>
  `About ${moreAnswers(item)} more ${moreAnswers(item) === 1 ? "answer" : "answers"} needed.`;

export function LevelBadge({ item }: { item: Pick<ConceptMastery, "enough" | "level"> }) {
  const tone = !item.enough
    ? "neutral"
    : item.level === "secure"
      ? "accent"
      : item.level === "weak"
        ? "danger"
        : "neutral";
  return (
    <Badge tone={tone} className="transition-colors duration-200">
      {levelWord(item)}
    </Badge>
  );
}

/** The estimate as a range from low to high on a 0 to 100 track. */
export function RangeBar({ low, high, className }: { low: number; high: number; className?: string }) {
  const from = Math.max(0, Math.min(1, low)) * 100,
    to = Math.max(from, Math.min(1, high) * 100);
  return (
    <div
      role="img"
      aria-label={`Estimated between ${Math.round(from)}% and ${Math.round(to)}%`}
      className={cn("relative h-2 rounded-full bg-subtle", className)}
    >
      <span
        className="animate-grow absolute top-0 h-full rounded-full bg-accent"
        style={{ left: `${from}%`, width: `${Math.max(2, to - from)}%` }}
      />
    </div>
  );
}

/** The concept a lesson, question or card step is about, by id. */
export const findConcept = (concepts: Concept[], id: string) => concepts.find((item) => item.id === id);

/** True when making `prereqId` a prerequisite of `id` would close a loop. */
export function wouldLoop(concepts: Concept[], id: string, prereqId: string) {
  if (id === prereqId) return true;
  const byId = new Map(concepts.map((item) => [item.id, item]));
  const seen = new Set<string>(),
    stack = [prereqId];
  while (stack.length) {
    const current = stack.pop()!;
    if (current === id) return true;
    if (seen.has(current)) continue;
    seen.add(current);
    stack.push(...(byId.get(current)?.prereqs || []));
  }
  return false;
}
