"use client";
import { useEffect, useMemo, useState } from "react";
import { BookOpen, Check, X } from "lucide-react";
import { diagnosticConcepts, quizRef, recordAttempt } from "../../../workspace/learning";
import { newId, type Concept, type Question, type Space, type VaultDocument } from "../../../workspace/models";
import { useApp } from "../../state";
import { requestQuestions } from "../../quiz";
import { Button, Card, Collapse, Meter, Notice, Skeleton, Spinner, cn } from "../../ui";
import { LevelBadge, masteryOf, needMore, rangeWords } from "./shared";

type Item = { concept: Concept; question: Question };

/**
 * A short check at the start of a course: one or two questions on each of the
 * concepts that most other concepts build on. Answers are recorded as
 * diagnostic attempts. The questions are not kept as a quiz, so nothing is
 * counted twice. `onDone` is called when the student leaves the result;
 * `onStop` when they stop early or skip.
 */
export default function Diagnostic({
  space,
  concepts,
  sources,
  onDone,
  onStop,
}: {
  space: Space;
  concepts: Concept[];
  sources: VaultDocument[];
  onDone: () => void;
  onStop: () => void;
}) {
  const app = useApp();
  const { update } = app;
  // Fixed when the check starts so later edits to the course do not restart it.
  const [picked] = useState(() => diagnosticConcepts(concepts, 5)),
    [runId] = useState(() => newId()),
    [phase, setPhase] = useState<"preparing" | "asking" | "failed" | "result">("preparing"),
    [failure, setFailure] = useState(""),
    [items, setItems] = useState<Item[]>([]),
    [position, setPosition] = useState(0),
    [answers, setAnswers] = useState<Record<number, number>>({});
  const first = sources[0]?.id;

  useEffect(() => {
    const request = new AbortController();
    const count = picked.length <= 3 ? 2 : 1;
    (async () => {
      if (!picked.length || !first) {
        setFailure(
          !picked.length
            ? "This course has no concepts to check yet."
            : "Add a document that has finished processing, then try again.",
        );
        setPhase("failed");
        return;
      }
      const results = await Promise.allSettled(
        picked.map((concept) => {
          const source = sources.find((doc) => doc.id === concept.documentId)?.id || first;
          return requestQuestions(source, count, "standard", concept.name, request.signal);
        }),
      );
      if (request.signal.aborted) return;
      const made: Item[] = [];
      results.forEach((result, at) => {
        if (result.status === "fulfilled")
          result.value.slice(0, count).forEach((question) => made.push({ concept: picked[at], question }));
      });
      if (!made.length) {
        const rejected = results.find((result) => result.status === "rejected") as PromiseRejectedResult | undefined;
        setFailure(
          rejected?.reason instanceof Error
            ? rejected.reason.message
            : "The questions could not be written right now.",
        );
        setPhase("failed");
        return;
      }
      setItems(made);
      setPhase("asking");
    })();
    return () => request.abort();
    // The check is set up once, from what the course looked like when it started.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const current = items[position],
    chosen = answers[position];

  const choose = (optionIndex: number) => {
    if (!current || chosen !== undefined) return;
    setAnswers((previous) => ({ ...previous, [position]: optionIndex }));
    update((previous) =>
      recordAttempt(previous, {
        spaceId: space.id,
        conceptId: current.concept.id,
        kind: "diagnostic",
        score: optionIndex === current.question.correctIndex ? 1 : 0,
        ref: quizRef(`diagnostic-${runId}`, position),
      }),
    );
  };

  const next = () => {
    if (position + 1 < items.length) {
      setPosition(position + 1);
      return;
    }
    update((previous) => ({
      ...previous,
      spaces: previous.spaces.map((item) =>
        item.id === space.id ? { ...item, diagnosedAt: new Date().toISOString() } : item,
      ),
    }));
    app.log("Course check finished", "Study", space.name);
    setPhase("result");
  };

  const mastery = useMemo(
    () => (phase === "result" ? masteryOf(app.data, space, app.documents) : []),
    [phase, app.data, space, app.documents],
  );

  if (phase === "preparing")
    return (
      <Card className="animate-in flex flex-col items-start gap-3 p-5">
        <p className="flex items-center gap-2 text-base">
          <Spinner size={14} />
          Writing questions from your documents. This can take up to a minute.
        </p>
        <div aria-hidden className="flex w-full flex-col gap-2">
          <Skeleton className="h-4 w-3/4" />
          <Skeleton className="h-9 w-full rounded-md" />
          <Skeleton className="h-9 w-full rounded-md" />
        </div>
        <Button variant="ghost" onClick={onStop}>
          Skip the check
        </Button>
      </Card>
    );

  if (phase === "failed")
    return (
      <Card className="animate-in flex flex-col items-start gap-3 p-5">
        <p className="text-base font-medium">The check could not start.</p>
        <Notice tone="amber">{failure}</Notice>
        <p className="text-sm text-ink-2">
          Nothing was recorded. You can take the check later from Progress.
        </p>
        <Button onClick={onStop}>Back</Button>
      </Card>
    );

  if (phase === "result") {
    const rows = picked.map((concept) => {
      const asked = items.map((item, at) => ({ item, at })).filter(({ item }) => item.concept.id === concept.id),
        right = asked.filter(({ item, at }) => answers[at] === item.question.correctIndex).length;
      return { concept, asked: asked.length, right, level: mastery.find((m) => m.concept.id === concept.id) };
    });
    return (
      <div className="stagger flex flex-col gap-4">
        <div>
          <p className="eyebrow">Course check</p>
          <h2 className="mt-1 font-display text-xl">Where you are starting from</h2>
          <p className="mt-1 text-base text-ink-2">
            A few questions say where to start, not how well you know a topic. A level appears once a concept has
            enough answers behind it.
          </p>
        </div>
        <Card className="divide-y divide-line overflow-hidden">
          {rows.map(({ concept, asked, right, level }) => (
            <div key={concept.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 transition-colors duration-150 hover:bg-hover">
              <span className="min-w-0 flex-1 truncate text-base font-medium" title={concept.name}>{concept.name}</span>
              <span className="text-sm text-ink-2 tabular-nums">
                {asked ? `${right} of ${asked} right` : "No questions written"}
              </span>
              {level && <LevelBadge item={level} />}
              {level && !level.enough && <span className="w-full text-xs text-ink-3">{needMore(level)}</span>}
              {level?.enough && <span className="w-full text-xs text-ink-3">Likely {rangeWords(level)}.</span>}
            </div>
          ))}
        </Card>
        <div>
          <Button variant="primary" onClick={onDone}>
            Continue
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="animate-fade flex flex-col gap-4">
      <div className="flex items-center gap-3">
        <Meter value={(position / items.length) * 100} className="flex-1" />
        <span className="text-xs text-ink-3 tabular-nums">
          {position + 1}/{items.length}
        </span>
        <Button size="sm" variant="ghost" onClick={onStop}>
          Stop the check
        </Button>
      </div>
      <div key={position} className="animate-slide-left flex flex-col gap-4">
      <div>
        <p className="eyebrow">{current.concept.name}</p>
        <h2 className="mt-1 text-md font-semibold tracking-[-0.01em]">{current.question.prompt}</h2>
      </div>
      <div className="flex flex-col gap-2">
        {current.question.options.map((option, optionIndex) => {
          const right = chosen !== undefined && optionIndex === current.question.correctIndex,
            wrong = chosen === optionIndex && optionIndex !== current.question.correctIndex;
          return (
            <button
              key={optionIndex}
              type="button"
              disabled={chosen !== undefined}
              onClick={() => choose(optionIndex)}
              className={cn(
                "transition-ui flex items-start gap-3 rounded-md border px-3 py-2.5 text-left text-base",
                right
                  ? "animate-ring border-success bg-success-soft [--ring-color:var(--success)]"
                  : wrong
                    ? "animate-shake border-danger bg-danger-soft"
                    : chosen === undefined
                      ? "press border-line bg-surface shadow-xs hover:border-accent hover:bg-accent-soft active:bg-selected"
                      : "border-line bg-surface opacity-60",
              )}
            >
              <span
                className={cn(
                  "transition-ui mt-px flex size-5 shrink-0 items-center justify-center rounded-full border text-xs font-semibold",
                  right ? "border-success text-success" : wrong ? "border-danger text-danger" : "border-line-strong text-ink-2",
                )}
              >
                {right ? <Check size={12} className="animate-pop" /> : wrong ? <X size={12} className="animate-pop" /> : String.fromCharCode(65 + optionIndex)}
              </span>
              <span className="flex-1">{option}</span>
            </button>
          );
        })}
      </div>
      <Collapse open={chosen !== undefined}>
        {chosen !== undefined && (
        <div className="rounded-md border border-line bg-subtle p-3">
          <p className={cn("text-sm font-semibold", chosen === current.question.correctIndex ? "text-success" : "text-danger")}>
            {chosen === current.question.correctIndex ? "Correct" : "Not quite"}
          </p>
          <p className="mt-1 text-base">{current.question.explanation}</p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button
              type="button"
              className="transition-ui press inline-flex items-center gap-1.5 text-sm font-medium text-accent hover:underline"
              onClick={() => app.showSource(current.question.sourceDocumentId, current.question.sourcePage)}
            >
              <BookOpen size={14} />
              {current.question.sourcePage ? `Page ${current.question.sourcePage}` : "Open source"}
            </button>
            <span className="flex-1" />
            <Button size="sm" variant="primary" autoFocus onClick={next}>
              {position + 1 < items.length ? "Next" : "See the result"}
            </Button>
          </div>
        </div>
        )}
      </Collapse>
      </div>
    </div>
  );
}
