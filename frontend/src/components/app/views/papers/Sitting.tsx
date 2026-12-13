"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight } from "lucide-react";
import type { Paper } from "../../../workspace/models";
import { answered, type Sitting as SittingPaper } from "../../../workspace/papers";
import { useApp } from "../../state";
import { Button, Confirm, Input, Meter, Notice, Textarea, cn } from "../../ui";
import { fmtClock, fmtMarks, plural } from "./shared";

export function Sitting({
  paperId,
  onFinish,
  onExit,
}: {
  paperId: string;
  onFinish: () => void;
  onExit: () => void;
}) {
  const { data } = useApp();
  const paper = data.papers.find((item) => item.id === paperId);
  if (!paper)
    return (
      <div className="space-y-3">
        <Notice tone="amber">This sitting no longer exists.</Notice>
        <Button onClick={onExit}>Back to papers</Button>
      </div>
    );
  return <SittingInner key={paper.id} paper={paper} onFinish={onFinish} onExit={onExit} />;
}

function SittingInner({
  paper,
  onFinish,
  onExit,
}: {
  paper: SittingPaper;
  onFinish: () => void;
  onExit: () => void;
}) {
  const { update, showSource } = useApp();
  const updateRef = useRef(update);
  updateRef.current = update;
  const paperId = paper.id;
  const [index, setIndex] = useState(0),
    [drafts, setDrafts] = useState<Record<string, string>>(() =>
      Object.fromEntries(paper.questions.map((item) => [item.id, item.answer || ""])),
    ),
    [paused, setPaused] = useState(false),
    [confirming, setConfirming] = useState(false),
    [, setTick] = useState(0);

  // Answers: written to the saved paper shortly after typing stops, and on every exit.
  const dirty = useRef<Record<string, string>>({});
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flushAnswers = useCallback(() => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = null;
    const changes = dirty.current;
    if (!Object.keys(changes).length) return;
    dirty.current = {};
    updateRef.current((state) => ({
      ...state,
      papers: state.papers.map((item) =>
        item.id !== paperId
          ? item
          : {
              ...item,
              questions: item.questions.map((question) =>
                question.id in changes ? { ...question, answer: changes[question.id] } : question,
              ),
            },
      ),
    }));
  }, [paperId]);
  const type = (id: string, value: string) => {
    setDrafts((current) => ({ ...current, [id]: value }));
    dirty.current[id] = value;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(flushAnswers, 600);
  };

  // The clock counts seconds spent in the sitting and stops when the student leaves.
  const base = useRef(paper.elapsed || 0);
  const since = useRef<number | null>(Date.now());
  const elapsedNow = useCallback(
    () => base.current + (since.current === null ? 0 : (Date.now() - since.current) / 1000),
    [],
  );
  const saveClock = useCallback(() => {
    const seconds = Math.round(elapsedNow());
    updateRef.current((state) => ({
      ...state,
      papers: state.papers.map((item) =>
        item.id === paperId ? ({ ...item, elapsed: seconds } as Paper) : item,
      ),
    }));
  }, [elapsedNow, paperId]);

  useEffect(() => {
    const ticking = setInterval(() => setTick((value) => value + 1), 1000);
    const saving = setInterval(saveClock, 10000);
    const hide = () => {
      if (document.visibilityState === "hidden") {
        flushAnswers();
        saveClock();
      }
    };
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("pagehide", hide);
    return () => {
      clearInterval(ticking);
      clearInterval(saving);
      document.removeEventListener("visibilitychange", hide);
      window.removeEventListener("pagehide", hide);
      flushAnswers();
      saveClock();
    };
  }, [flushAnswers, saveClock]);

  const timed = typeof paper.minutes === "number" && paper.minutes > 0;
  const elapsed = elapsedNow();
  const remaining = timed ? (paper.minutes as number) * 60 - elapsed : 0;
  const low = timed && remaining > 0 && remaining <= Math.max(300, (paper.minutes as number) * 6);
  const out = timed && remaining <= 0;

  const markless = useRef(new Set(paper.questions.filter((item) => item.marks === null).map((item) => item.id)));
  const question = paper.questions[index];
  const count = paper.questions.length;
  const done = paper.questions.filter((item) => (drafts[item.id] ?? "").trim()).length;
  const blank = count - done;

  const pause = () => {
    base.current = elapsedNow();
    since.current = null;
    setPaused(true);
    flushAnswers();
    saveClock();
  };
  const resume = () => {
    since.current = Date.now();
    setPaused(false);
  };
  const finish = () => {
    flushAnswers();
    const seconds = Math.round(elapsedNow());
    since.current = null;
    base.current = seconds;
    updateRef.current((state) => ({
      ...state,
      papers: state.papers.map((item) =>
        item.id === paperId
          ? ({ ...item, elapsed: seconds, finishedAt: new Date().toISOString() } as Paper)
          : item,
      ),
    }));
    onFinish();
  };
  const leave = () => {
    flushAnswers();
    saveClock();
    onExit();
  };
  const setMarks = (value: string) => {
    const marks = value === "" ? null : Math.max(0, Math.min(200, Number(value)));
    updateRef.current((state) => ({
      ...state,
      papers: state.papers.map((item) =>
        item.id !== paperId
          ? item
          : {
              ...item,
              questions: item.questions.map((entry) =>
                entry.id === question?.id ? { ...entry, marks: marks && marks > 0 ? marks : null } : entry,
              ),
            },
      ),
    }));
  };

  if (!question) {
    return (
      <div className="space-y-3">
        <Notice tone="amber">This paper has no questions.</Notice>
        <Button onClick={onExit}>Back to papers</Button>
      </div>
    );
  }
  const live = paper.questions[index];

  return (
    <div className="animate-fade space-y-4">
      <div className="flex flex-wrap items-center gap-3 border-b border-line pb-3">
        <div className="min-w-0 flex-1">
          <p className="eyebrow">Sitting</p>
          <h2 className="truncate text-md font-medium">{paper.title}</h2>
        </div>
        <div
          className={cn("font-mono text-lg tabular-nums transition-colors duration-300", low || out ? "text-amber" : "text-ink")}
          aria-label={timed ? "Time remaining" : "Time spent"}
        >
          {timed ? (out ? `+${fmtClock(-remaining)}` : fmtClock(remaining)) : fmtClock(elapsed)}
        </div>
        {!timed && (
          <Button size="sm" onClick={paused ? resume : pause}>
            {paused ? "Resume clock" : "Pause clock"}
          </Button>
        )}
        <Button size="sm" onClick={leave}>
          Leave and resume later
        </Button>
        <Button variant="primary" size="sm" onClick={() => (blank ? setConfirming(true) : finish())}>
          Finish
        </Button>
      </div>

      {out && (
        <Notice tone="amber">
          Time is up. You can keep writing or finish now; the time past the limit is shown with a plus sign and is
          kept in your result.
        </Notice>
      )}
      {paused && <Notice tone="accent">The clock is paused. Resume it to keep writing.</Notice>}

      <div className="flex items-center gap-3">
        <Meter value={(done / count) * 100} className="max-w-xs flex-1" />
        <span className="font-mono text-xs text-ink-3 tabular-nums">
          {done} of {count} answered
        </span>
      </div>

      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Questions">
        {paper.questions.map((item, at) => {
          const filled = !!(drafts[item.id] ?? "").trim();
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setIndex(at)}
              aria-current={at === index}
              title={item.label}
              className={cn(
                "transition-ui press h-9 min-w-9 rounded-sm border px-2 font-mono text-xs tabular-nums",
                at === index
                  ? "border-transparent bg-accent text-on-accent shadow-xs"
                  : filled
                    ? "border-transparent bg-selected text-ink hover:bg-line"
                    : "border-line-strong bg-surface text-ink-2 hover:border-ink-3/60 hover:bg-hover",
              )}
            >
              {item.id}
            </button>
          );
        })}
      </div>

      <section key={live.id} className="animate-in rounded-md border border-line bg-surface p-4 shadow-xs sm:p-5">
        <div className="mb-2 flex flex-wrap items-center gap-3">
          <p className="eyebrow">{live.label}</p>
          {!markless.current.has(live.id) && live.marks !== null ? (
            <span className="font-mono text-xs text-ink-2">{plural(live.marks, "mark")}</span>
          ) : (
            <label className="flex items-center gap-1.5 text-xs text-ink-3">
              Marks not stated
              <Input
                type="number"
                min={0}
                max={200}
                placeholder="Marks"
                key={live.id}
                value={live.marks ?? ""}
                aria-label="Marks for this question"
                className="h-7 w-20 font-mono"
                onChange={(event) => setMarks(event.target.value)}
              />
            </label>
          )}
          {live.page !== null && (
            <button
              type="button"
              className="transition-ui press ml-auto text-sm text-accent underline-offset-2 hover:underline"
              onClick={() => showSource(paper.documentId, live.page)}
            >
              Show in paper
            </button>
          )}
          {live.page === null && (
            <button
              type="button"
              className="transition-ui press ml-auto text-sm text-accent underline-offset-2 hover:underline"
              onClick={() => showSource(paper.documentId, null)}
            >
              Open the paper
            </button>
          )}
        </div>
        <p className="text-base whitespace-pre-wrap text-ink">{live.text}</p>
        <Textarea
          key={live.id}
          value={drafts[live.id] ?? ""}
          onChange={(event) => type(live.id, event.target.value)}
          disabled={paused}
          rows={12}
          aria-label={`Your answer to ${live.label}`}
          placeholder="Write your answer here. It is saved as you type."
          className="mt-4 min-h-64 w-full text-md"
        />
        <p className="mt-1 text-xs text-ink-3">Saved on this device as you type. Nothing is marked until you finish.</p>
      </section>

      <div className="flex items-center justify-between">
        <Button onClick={() => setIndex((at) => Math.max(0, at - 1))} disabled={index === 0}>
          <ArrowLeft size={14} /> Previous
        </Button>
        <span className="font-mono text-xs text-ink-3 tabular-nums">
          {index + 1} / {count}
        </span>
        <Button onClick={() => setIndex((at) => Math.min(count - 1, at + 1))} disabled={index >= count - 1}>
          Next <ArrowRight size={14} />
        </Button>
      </div>

      <Confirm
        open={confirming}
        onClose={() => setConfirming(false)}
        onConfirm={() => {
          setConfirming(false);
          finish();
        }}
        title="Finish with unanswered questions?"
        action="Finish"
        danger={false}
      >
        {plural(blank, "question")} {blank === 1 ? "has" : "have"} no answer
        {paper.questions.some((item) => !answered({ ...item, answer: drafts[item.id] }) && item.marks)
          ? ` (${fmtMarks(
              paper.questions
                .filter((item) => !(drafts[item.id] ?? "").trim())
                .reduce((sum, item) => sum + (item.marks || 0), 0),
            )} marks)`
          : ""}
        . They will be left out of the result and listed as skipped. You cannot add answers after finishing.
      </Confirm>
    </div>
  );
}
