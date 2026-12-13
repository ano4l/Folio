"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  courseConcepts,
  planSession,
  sessionDoneToday,
  type ConceptMastery,
  type SessionPlan,
  type SessionStep,
} from "../../workspace/learning";
import { newId, type Concept, type Space, type VaultDocument, type WorkspaceData } from "../../workspace/models";
import { daysUntil, plural } from "../../workspace/study";
import { useApp } from "../state";
import { Badge, Button, Card, CountUp, Empty, Meter, Notice, Ring, Segmented, Skeleton, Spinner } from "../ui";
import { Page } from "./docs";
import { Review } from "./Practice";
import Diagnostic from "./session/Diagnostic";
import { PracticeStep, TeachStep, type TeachOutcome } from "./session/Steps";
import { docsOf, findConcept, levelWord, masteryOf, moreAnswers, RangeBar, rangeWords, readyDocsOf } from "./session/shared";

type Length = "10" | "20" | "30";
type Run = { plan: SessionPlan; at: number; before: Snapshot | null };
type Snapshot = Pick<ConceptMastery, "enough" | "level" | "low" | "high" | "attempts"> & { name: string };
type Outcome = { lesson: TeachOutcome | null; skipped: string | null };

const skipKey = (spaceId: string) => `folio-skip-check:${spaceId}`;

export default function Session() {
  const app = useApp();
  const params = useSearchParams();
  const spaceId = params.get("space");
  const space = app.data.spaces.find((item) => item.id === spaceId);
  if (!space) return <Picker unknown={!!spaceId} />;
  return <Course key={space.id} space={space} startWithCheck={params.get("check") === "1"} />;
}

/** Rough minutes a step takes, shown on the opening screen. */
function stepMinutes(step: SessionStep) {
  if (step.kind === "cards") return Math.max(1, Math.round(step.cardIds.length / 2));
  if (step.kind === "teach") return 3;
  if (step.kind === "practice") return Math.max(1, step.count);
  return 1;
}

function stepLabel(step: SessionStep, concepts: Concept[]) {
  const name = (id: string) => findConcept(concepts, id)?.name || "this concept";
  if (step.kind === "cards") return `Review ${plural(step.cardIds.length, "card")}`;
  if (step.kind === "teach") return `Read a short lesson on ${name(step.conceptId)}`;
  if (step.kind === "practice") return `Answer ${plural(step.count, "practice question")} on ${name(step.conceptId)}`;
  return "Wrap-up and tomorrow";
}

function Picker({ unknown }: { unknown: boolean }) {
  const app = useApp();
  const { data, documents } = app;
  const rows = useMemo(() => {
    const day = new Date();
    return data.spaces
      .map((space) => {
        const plan = planSession(data, space, documents, day);
        const cards = plan.steps.find((step) => step.kind === "cards");
        return {
          space,
          plan,
          idle: plan.steps.length <= 1,
          done: sessionDoneToday(data, space.id, day),
          due: cards && cards.kind === "cards" ? cards.cardIds.length : 0,
          exam: space.examDate ? daysUntil(space.examDate) : null,
        };
      })
      .sort((a, b) => {
        const exam = (row: typeof a) => (row.exam !== null && row.exam >= 0 ? row.exam : Infinity);
        return (
          Number(a.idle) - Number(b.idle) ||
          Number(a.done) - Number(b.done) ||
          exam(a) - exam(b) ||
          b.due - a.due ||
          (a.plan.focus?.mean ?? 0.5) - (b.plan.focus?.mean ?? 0.5) ||
          a.space.name.localeCompare(b.space.name)
        );
      });
  }, [data, documents]);
  return (
    <Page title="Study session" eyebrow="Courses" subtitle="Pick a course. The first one needs a session most.">
      {unknown && <Notice tone="amber">That course isn&apos;t in your workspace. Pick one below.</Notice>}
      {rows.length ? (
        <Card className="animate-fade divide-y divide-line overflow-hidden">
          {rows.map(({ space, plan, due, done, exam, idle }) => (
            <Link
              key={space.id}
              href={`/session?space=${space.id}`}
              className="group flex flex-wrap items-start gap-x-3 gap-y-1 px-4 py-3 transition-colors duration-150 hover:bg-hover active:bg-selected"
            >
              <div className="min-w-0 flex-1">
                <p className="truncate text-base font-medium" title={space.name}>{space.name}</p>
                <p className="mt-0.5 text-sm text-ink-2">{plan.reason}</p>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-sm">
                {exam !== null && exam >= 0 && <span className="font-medium text-amber">Exam in {plural(exam, "day")}</span>}
                {due > 0 && <span className="text-ink-2">{plural(due, "card")} due</span>}
                {done && <Badge tone="accent">Done today</Badge>}
                {idle && !done && <span className="text-ink-3">Nothing planned</span>}
              </div>
            </Link>
          ))}
        </Card>
      ) : (
        <Empty title="No courses yet">Add a course and some documents, then come back to plan a session.</Empty>
      )}
    </Page>
  );
}

function Course({ space, startWithCheck }: { space: Space; startWithCheck: boolean }) {
  const app = useApp();
  const router = useRouter();
  const { data, update, documents } = app;
  const spaceDocs = useMemo(() => docsOf(space, documents), [space, documents]);
  const sources = useMemo(() => readyDocsOf(space, documents), [space, documents]);
  const concepts = useMemo(() => courseConcepts(space, spaceDocs), [space, spaceDocs]);

  const [phase, setPhase] = useState<"intro" | "check" | "steps">(
      startWithCheck && concepts.length ? "check" : "intro",
    ),
    [length, setLength] = useState<Length>("20"),
    [run, setRun] = useState<Run | null>(null),
    [stepIndex, setStepIndex] = useState(0),
    [outcome, setOutcome] = useState<Outcome>({ lesson: null, skipped: null }),
    [skippedCheck, setSkippedCheck] = useState(true);

  useEffect(() => {
    try {
      setSkippedCheck(localStorage.getItem(skipKey(space.id)) === "1");
    } catch {
      setSkippedCheck(false);
    }
  }, [space.id]);

  const needsCheck = concepts.length > 0 && !space.diagnosedAt && sources.length > 0 && !skippedCheck;
  const livePlan = useMemo(
    () => (phase === "intro" ? planSession(data, space, documents, new Date(), Number(length)) : null),
    [phase, data, space, documents, length],
  );

  // Refs let the leave and unmount paths save the session with current values.
  const dataRef = useRef<WorkspaceData>(data),
    runRef = useRef<Run | null>(null),
    stepRef = useRef(0),
    saved = useRef(false);
  dataRef.current = data;
  runRef.current = run;
  stepRef.current = stepIndex;

  const since = useCallback(() => {
    const started = runRef.current;
    const at = started ? new Date(started.at).toISOString() : "";
    const current = dataRef.current;
    const reviews = current.reviews.filter((item) => item.spaceId === space.id && item.at >= at);
    const tries = (current.attempts || []).filter(
      (item) => item.spaceId === space.id && item.kind === "choice" && item.at >= at,
    );
    return { cards: reviews.length, questions: tries.length, correct: tries.filter((item) => item.score >= 1).length };
  }, [space.id]);

  const save = useCallback(() => {
    const started = runRef.current;
    if (!started || saved.current) return;
    saved.current = true;
    const counts = since();
    update((previous) => ({
      ...previous,
      sessions: [
        ...(previous.sessions || []),
        {
          id: newId(),
          spaceId: started.plan.spaceId,
          at: new Date().toISOString(),
          minutes: Math.max(1, Math.round((Date.now() - started.at) / 60000)),
          cards: counts.cards,
          questions: counts.questions,
          correct: counts.correct,
          conceptId: started.plan.focus?.concept.id,
        },
      ].slice(-500),
    }));
    app.log("Study session finished", "Study", space.name);
  }, [since, update, app, space.name]);

  const progressed = useCallback(() => {
    if (stepRef.current > 0) return true;
    const counts = since();
    return counts.cards + counts.questions > 0;
  }, [since]);

  // Leaving the page part-way still keeps what was done.
  useEffect(
    () => () => {
      if (runRef.current && !saved.current && progressed()) save();
    },
    // Both callbacks read refs, so the cleanup from the first render stays correct.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const onWrap = phase === "steps" && !!run && run.plan.steps[stepIndex]?.kind === "wrap";
  useEffect(() => {
    if (onWrap) save();
  }, [onWrap, save]);

  const start = () => {
    if (!livePlan) return;
    const focus = livePlan.focus;
    saved.current = false;
    setOutcome({ lesson: null, skipped: null });
    setStepIndex(0);
    setRun({
      plan: livePlan,
      at: Date.now(),
      before: focus
        ? {
            name: focus.concept.name,
            enough: focus.enough,
            level: focus.level,
            low: focus.low,
            high: focus.high,
            attempts: focus.attempts,
          }
        : null,
    });
    setPhase("steps");
  };
  const leave = () => {
    if (runRef.current && progressed()) save();
    router.push("/today");
  };
  const advance = () => setStepIndex((previous) => previous + 1);
  const skipCheck = () => {
    try {
      localStorage.setItem(skipKey(space.id), "1");
    } catch {
      // The choice lasts for this visit only.
    }
    setSkippedCheck(true);
  };

  if (phase === "check")
    return (
      <div className="mx-auto w-full max-w-2xl px-4 py-6">
        <Diagnostic
          space={space}
          concepts={concepts}
          sources={sources}
          onDone={() => setPhase("intro")}
          onStop={() => setPhase("intro")}
        />
      </div>
    );

  if (phase === "steps" && run) {
    const step = run.plan.steps[stepIndex];
    const total = run.plan.steps.length;
    if (!step)
      return (
        <div className="mx-auto w-full max-w-2xl px-4 py-6">
          <Button variant="primary" onClick={() => router.push("/today")}>
            Done
          </Button>
        </div>
      );
    const conceptOf = (id: string) => findConcept(concepts, id);
    return (
      <div className="mx-auto w-full max-w-2xl px-4 py-6">
        <div className="mb-3 flex items-center gap-3">
          <p className="eyebrow flex-1 truncate">
            {space.name} · Step {stepIndex + 1} of {total}
          </p>
          {step.kind !== "wrap" && (
            <Button size="sm" variant="ghost" onClick={leave}>
              Leave
            </Button>
          )}
        </div>
        <Meter value={(stepIndex / total) * 100} className="mb-6" />
        <div key={`step-${stepIndex}`} className="animate-slide-left">
        {step.kind === "cards" && (
          <Review
            key={`cards-${stepIndex}`}
            spaceId={space.id}
            cardIds={step.cardIds}
            doneLabel="Continue"
            endLabel="Skip the rest"
            onDone={advance}
          />
        )}
        {step.kind === "teach" &&
          (conceptOf(step.conceptId) ? (
            <TeachStep
              key={`teach-${stepIndex}`}
              space={space}
              concept={conceptOf(step.conceptId)!}
              sources={sources}
              onNext={(lesson) => {
                setOutcome((previous) => ({ ...previous, lesson }));
                advance();
              }}
            />
          ) : (
            <MissingConcept onNext={advance} />
          ))}
        {step.kind === "practice" &&
          (conceptOf(step.conceptId) ? (
            <PracticeStep
              key={`practice-${stepIndex}`}
              space={space}
              concept={conceptOf(step.conceptId)!}
              count={step.count}
              sources={sources}
              onNext={(result) => {
                if (result.skipped) setOutcome((previous) => ({ ...previous, skipped: result.skipped! }));
                advance();
              }}
            />
          ) : (
            <MissingConcept onNext={advance} />
          ))}
        {step.kind === "wrap" && (
          <Wrap
            space={space}
            run={run}
            outcome={outcome}
            counts={since()}
            onDone={() => router.push("/today")}
          />
        )}
        </div>
      </div>
    );
  }

  // Opening screen
  const plan = livePlan;
  const nothing = !plan || plan.steps.every((step) => step.kind === "wrap");
  const waiting = app.loading && !documents.length;
  const total = plan ? plan.steps.reduce((sum, step) => sum + stepMinutes(step), 0) : 0;
  return (
    <Page title="Study session" eyebrow={space.name} subtitle="One guided sitting: cards, a lesson, practice, then a wrap-up.">
      <div className="stagger flex max-w-2xl flex-col gap-4">
        {waiting && (
          <div className="animate-fade flex flex-col gap-2">
            <p className="flex items-center gap-2 text-sm text-ink-2">
              <Spinner size={13} />
              Loading your documents. The plan may change when they arrive.
            </p>
            <Skeleton className="h-3 w-2/3" />
          </div>
        )}
        {app.documentError && !documents.length && (
          <Notice tone="amber">
            Your documents could not be loaded ({app.documentError}). The plan uses only what is on this device, so
            lessons and new questions may not be available.
          </Notice>
        )}
        {needsCheck && (
          <Card className="flex flex-col items-start gap-3 p-5">
            <div>
              <h2 className="font-display text-lg">Start with a 5-minute check</h2>
              <p className="mt-1 text-base text-ink-2">
                A few questions on the concepts the rest of the course builds on, so the sessions begin in the right
                place. Your answers are kept as evidence. You can skip it and take it later from Progress.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="primary" onClick={() => setPhase("check")}>
                Start with a 5-minute check
              </Button>
              <Button variant="ghost" onClick={skipCheck}>
                Skip for now
              </Button>
            </div>
          </Card>
        )}
        {sessionDoneToday(data, space.id) && (
          <Notice tone="accent">You finished a session for this course today. You can do another.</Notice>
        )}
        {nothing ? (
          <Empty
            title="Nothing to do in this course right now"
            action={
              <>
                <Button variant="primary" onClick={() => router.push(`/s/${space.id}/practice`)}>
                  Practise instead
                </Button>
                <Button onClick={() => router.push("/session")}>Choose another course</Button>
              </>
            }
          >
            {plan?.reason || "This course has nothing planned yet."}
          </Empty>
        ) : (
          <Card className="p-5">
            <p className="font-display text-lg">{plan!.reason}</p>
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <span className="text-sm text-ink-2">Length</span>
              <Segmented<Length>
                label="Session length"
                value={length}
                onChange={setLength}
                options={[
                  { value: "10", label: "10 min" },
                  { value: "20", label: "20 min" },
                  { value: "30", label: "30 min" },
                ]}
              />
            </div>
            <ol className="mt-4 divide-y divide-line border-y border-line">
              {plan!.steps.map((step, at) => (
                <li key={`${step.kind}-${at}`} className="animate-in flex items-center gap-3 py-2 text-base" style={{ animationDelay: `${at * 40}ms` }}>
                  <span className="eyebrow w-14 shrink-0">Step {at + 1}</span>
                  <span className="min-w-0 flex-1">{stepLabel(step, concepts)}</span>
                  <span className="shrink-0 text-sm text-ink-3 tabular-nums">about {stepMinutes(step)} min</span>
                </li>
              ))}
            </ol>
            <p className="mt-3 text-sm text-ink-2">About {total} minutes in all. You can leave at any step.</p>
            <div className="mt-4">
              <Button variant="primary" onClick={start}>
                Start the session
              </Button>
            </div>
          </Card>
        )}
      </div>
    </Page>
  );
}

function MissingConcept({ onNext }: { onNext: () => void }) {
  return (
    <Card className="animate-in flex flex-col items-start gap-3 p-5">
      <p className="text-base">This concept is no longer in the course, so this step is skipped.</p>
      <Button variant="primary" onClick={onNext}>
        Continue
      </Button>
    </Card>
  );
}

const phrase = (item: Pick<ConceptMastery, "enough" | "level" | "low" | "high" | "attempts">) =>
  item.enough
    ? `${levelWord(item).toLowerCase()}, likely ${rangeWords(item)}`
    : `not enough evidence yet (${plural(item.attempts, "answer")} so far)`;

function Wrap({
  space,
  run,
  outcome,
  counts,
  onDone,
}: {
  space: Space;
  run: Run;
  outcome: Outcome;
  counts: { cards: number; questions: number; correct: number };
  onDone: () => void;
}) {
  const app = useApp();
  const { data, documents } = app;
  const focus = run.plan.focus;
  const after = useMemo(
    () => (focus ? masteryOf(data, space, documents).find((item) => item.concept.id === focus.concept.id) : undefined),
    [data, space, documents, focus],
  );
  const tomorrow = useMemo(() => {
    const day = new Date();
    day.setDate(day.getDate() + 1);
    return planSession(data, space, documents, day, run.plan.minutes);
  }, [data, space, documents, run.plan.minutes]);
  const before = run.before;
  const did: string[] = [];
  if (counts.cards) did.push(`Reviewed ${plural(counts.cards, "card")}.`);
  if (outcome.lesson === "lesson") did.push(`Read the lesson on ${before?.name}.`);
  if (outcome.lesson === "source") did.push(`The lesson on ${before?.name} was not available, so you were pointed to its source.`);
  if (counts.questions)
    did.push(`Answered ${plural(counts.questions, "practice question")}, ${counts.correct} right.`);
  if (outcome.skipped) did.push(`Practice was skipped: ${outcome.skipped}.`);

  let movement = "";
  if (focus && before && after) {
    const lead = `${before.name}: before, ${phrase(before)}. Now, ${phrase(after)}.`;
    const change =
      before.enough && after.enough
        ? after.low > before.high
          ? " The new range sits above the old one, so this is a real improvement."
          : after.high < before.low
            ? " The new range sits below the old one, so this topic needs more work."
            : " The ranges overlap, so there is no clear change yet. That is normal after one session."
        : !before.enough && after.enough
          ? " There is now enough evidence to state a level."
          : ` About ${moreAnswers(after)} more ${moreAnswers(after) === 1 ? "answer" : "answers"} are needed before a level can be stated.`;
    movement = lead + change;
  }

  const tomorrowCards = tomorrow.steps.find((step) => step.kind === "cards");
  const tomorrowText =
    tomorrow.steps.length <= 1
      ? "Nothing is planned for tomorrow yet."
      : `${tomorrowCards && tomorrowCards.kind === "cards" ? `${plural(tomorrowCards.cardIds.length, "card")} to review` : "No cards to review"}${
          tomorrow.focus ? `, then ${tomorrow.focus.concept.name}` : ""
        }. ${tomorrow.reason}`;

  return (
    <div className="stagger flex flex-col gap-5">
      <div className="flex items-center gap-4">
        <Ring value={100} size={48} stroke={4} tone="success">
          <svg width="18" height="18" viewBox="0 0 12 12" fill="none" aria-hidden className="text-success">
            <path
              d="M2.5 6.4 5 8.8l4.6-5.4"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeDasharray="11"
              strokeDashoffset="11"
              className="animate-draw [animation-delay:500ms]"
            />
          </svg>
        </Ring>
        <div>
          <p className="eyebrow">Wrap-up</p>
          <h2 className="mt-1 font-display text-xl">Today&apos;s session is done</h2>
        </div>
      </div>
      <Card className="p-5">
        <h3 className="text-sm font-semibold text-ink-2">What you did</h3>
        {did.length ? (
          <ul className="mt-2 flex flex-col gap-1 text-base">
            {(counts.cards > 0 || counts.questions > 0) && (
              <li className="mb-1 flex gap-6 text-ink-2">
                {counts.cards > 0 && (
                  <span>
                    <CountUp value={counts.cards} className="font-display text-xl text-ink" /> cards
                  </span>
                )}
                {counts.questions > 0 && (
                  <span>
                    <CountUp value={counts.correct} className="font-display text-xl text-ink" /> of{" "}
                    <CountUp value={counts.questions} className="text-ink" /> right
                  </span>
                )}
              </li>
            )}
            {did.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-base text-ink-2">No cards or questions were answered in this session.</p>
        )}
      </Card>
      {movement && (
        <Card className="p-5">
          <h3 className="text-sm font-semibold text-ink-2">Where the focus topic stands</h3>
          <p className="mt-2 text-base">{movement}</p>
          {before && after && (before.enough || after.enough) && (
            <div className="mt-3 flex flex-col gap-2">
              {before.enough && (
                <div className="flex items-center gap-3">
                  <span className="w-12 shrink-0 text-xs text-ink-3">Before</span>
                  <RangeBar low={before.low} high={before.high} className="flex-1" />
                </div>
              )}
              {after.enough && (
                <div className="flex items-center gap-3">
                  <span className="w-12 shrink-0 text-xs text-ink-3">Now</span>
                  <RangeBar low={after.low} high={after.high} className="flex-1" />
                </div>
              )}
            </div>
          )}
          <p className="mt-2 text-xs text-ink-3">
            These are estimates from your answers, with a range because a few answers cannot be certain.
          </p>
        </Card>
      )}
      <Card className="p-5">
        <h3 className="text-sm font-semibold text-ink-2">Tomorrow</h3>
        <p className="mt-2 text-base">{tomorrowText}</p>
      </Card>
      <div>
        <Button variant="primary" onClick={onDone}>
          Done
        </Button>
      </div>
    </div>
  );
}
