"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { API_URL } from "../../../workspace/api";
import { courseConcepts } from "../../../workspace/learning";
import type { Paper } from "../../../workspace/models";
import {
  answered,
  documentPages,
  hasMark,
  memoAnswers,
  scorePaper,
  syncPaperAttempts,
  type Sitting,
  type SittingQuestion,
} from "../../../workspace/papers";
import { useApp } from "../../state";
import { Badge, Button, CountUp, Input, Meter, Notice, Ring, Spinner, cn } from "../../ui";
import { fmtDuration, fmtMarks, plural } from "./shared";

type Run = { done: number; total: number; label: string };

export function Review({ paperId, onBack }: { paperId: string; onBack: () => void }) {
  const { data } = useApp();
  const paper = data.papers.find((item) => item.id === paperId);
  if (!paper)
    return (
      <div className="space-y-3">
        <Notice tone="amber">This sitting no longer exists.</Notice>
        <Button onClick={onBack}>Back to papers</Button>
      </div>
    );
  return <ReviewInner key={paper.id} paper={paper as Sitting} onBack={onBack} />;
}

/** The statement of a result, in words that say what was and was not counted. */
export function resultLine(score: ReturnType<typeof scorePaper>) {
  const parts: string[] = [];
  if (score.marked)
    parts.push(
      `${fmtMarks(score.awarded)} of ${fmtMarks(score.available)} marks, over the ${plural(score.marked, "question")} that ${score.marked === 1 ? "was" : "were"} marked.`,
    );
  else parts.push("No question has a mark yet.");
  if (score.feedbackOnly)
    parts.push(`${plural(score.feedbackOnly, "question")} had feedback only.`);
  if (score.pending) parts.push(`${plural(score.pending, "answer")} not marked yet.`);
  if (score.skipped)
    parts.push(
      `${plural(score.skipped, "question")} skipped${score.skippedMarks ? ` (${fmtMarks(score.skippedMarks)} marks, not counted)` : ""}.`,
    );
  return parts.join(" ");
}

function ReviewInner({ paper, onBack }: { paper: Sitting; onBack: () => void }) {
  const app = useApp();
  const { update, documents, data, showSource } = app;
  const router = useRouter();
  const updateRef = useRef(update);
  updateRef.current = update;
  const space = data.spaces.find((item) => item.id === paper.spaceId);
  const paperId = paper.id;

  const [run, setRun] = useState<Run | null>(null),
    [problem, setProblem] = useState(""),
    [failed, setFailed] = useState<string[]>([]),
    [stopped, setStopped] = useState(false);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);

  const memoDoc = documents.find((item) => item.id === paper.memoDocumentId);
  const memoPages = useMemo(() => (memoDoc ? documentPages(memoDoc) : []), [memoDoc]);
  const memo = useMemo(() => memoAnswers(memoPages, paper.questions), [memoPages, paper.questions]);
  const memoFor = (question: SittingQuestion) => {
    if (question.id === "all") return memoPages.map((page) => page.text).join("\n").slice(0, 6000);
    return memo[question.id] || "";
  };
  const hasMemoText = memoPages.length > 0;

  const courseDocs = useMemo(
    () => (space ? documents.filter((item) => space.documentIds.includes(item.id)) : []),
    [documents, space],
  );
  const concepts = useMemo(() => (space ? courseConcepts(space, courseDocs) : []), [space, courseDocs]);
  const score = scorePaper(paper);
  const names = new Map(concepts.map((item) => [item.id, item.name]));

  // Evidence for the learning record: kept in line with the marks, never counted twice.
  const conceptsRef = useRef(concepts);
  conceptsRef.current = concepts;
  const paperRef = useRef<Paper>(paper);
  paperRef.current = paper;
  const signature = paper.questions.map((item) => `${item.id}=${item.awarded ?? ""}`).join("|");
  const synced = useRef("");
  useEffect(() => {
    if (!paper.finishedAt || synced.current === signature || !conceptsRef.current.length) return;
    synced.current = signature;
    updateRef.current((state) => syncPaperAttempts(state, paperRef.current, conceptsRef.current));
  }, [signature, paper.finishedAt]);

  const patch = (id: string, change: Partial<SittingQuestion>) =>
    updateRef.current((state) => ({
      ...state,
      papers: state.papers.map((item) =>
        item.id !== paperId
          ? item
          : { ...item, questions: item.questions.map((entry) => (entry.id === id ? { ...entry, ...change } : entry)) },
      ),
    }));

  async function mark(targets: SittingQuestion[]) {
    const abort = new AbortController();
    controller.current = abort;
    setProblem("");
    setStopped(false);
    setFailed([]);
    const misses: string[] = [];
    const others = (space?.documentIds || []).filter(
      (id) => id !== paper.documentId && id !== paper.memoDocumentId,
    );
    for (let at = 0; at < targets.length; at++) {
      if (abort.signal.aborted) break;
      const question = targets[at];
      setRun({ done: at, total: targets.length, label: question.label });
      const memoText = memoFor(question);
      try {
        const response = await fetch(`${API_URL}/v1/ai/task`, {
          method: "POST",
          credentials: "include",
          signal: abort.signal,
          headers: { "Content-Type": "application/json", "X-Requested-With": "FolioWeb" },
          body: JSON.stringify({
            task: "mark",
            question: question.text,
            answer: question.answer,
            marks: question.marks,
            ...(memoText ? { memo: memoText } : { documentIds: others.slice(0, 12) }),
            ...(space?.shared ? { courseId: space.shared.id } : {}),
          }),
        });
        if (response.status === 503 || response.status === 403) {
          const body = (await response.json().catch(() => ({}))) as { code?: string };
          setProblem(
            body.code === "AI_POLICY_OFF"
              ? "This course's AI policy turns the assistant off, so nothing was marked by it."
              : "The assistant is not available right now, so nothing was marked by it.",
          );
          break;
        }
        const body = (await response.json().catch(() => null)) as {
          awarded?: number;
          grounded?: boolean;
          feedback?: string;
          missing?: string[];
        } | null;
        if (!response.ok || !body || typeof body.feedback !== "string") {
          misses.push(question.id);
          continue;
        }
        // Only a memo-checked answer earns a mark. Anything else is feedback.
        const real =
          !!memoText &&
          body.grounded === true &&
          typeof body.awarded === "number" &&
          typeof question.marks === "number" &&
          question.marks > 0;
        const awarded = real
          ? Math.min(question.marks as number, Math.max(0, Math.round((body.awarded as number) * 2) / 2))
          : undefined;
        patch(question.id, {
          awarded,
          aiAwarded: awarded,
          selfMarked: false,
          feedback: body.feedback,
          missing: Array.isArray(body.missing) ? body.missing.filter((item) => typeof item === "string") : [],
          markedAt: new Date().toISOString(),
        });
      } catch {
        if (abort.signal.aborted) break;
        misses.push(question.id);
      }
    }
    setStopped(abort.signal.aborted);
    setFailed(misses);
    setRun(null);
    controller.current = null;
  }

  const toMark = paper.questions.filter(
    (item) => answered(item) && !item.selfMarked && item.awarded === undefined && !item.feedback,
  );
  const weakest = score.concepts.find((item) => item.available > 0);
  const seconds = paper.elapsed || 0;
  const unavailable = !!problem;

  return (
    <div className="stagger space-y-5">
      <div className="flex flex-wrap items-center gap-3 border-b border-line pb-3">
        <div className="min-w-0 flex-1">
          <p className="eyebrow">{paper.finishedAt ? "Result" : "Review"}</p>
          <h2 className="truncate text-md font-medium">{paper.title}</h2>
        </div>
        <Button onClick={onBack}>Back to papers</Button>
      </div>

      <section className="rounded-md border border-line bg-surface p-4 shadow-xs sm:p-5">
        <div className="flex items-start gap-4">
          {score.marked > 0 && score.available > 0 && (
            <Ring
              value={(score.awarded / score.available) * 100}
              size={64}
              stroke={5}
              tone={score.awarded / score.available < 0.5 ? "danger" : score.awarded / score.available < 0.7 ? "amber" : "accent"}
            >
              <span className="text-sm font-semibold">
                <CountUp value={Math.round((score.awarded / score.available) * 100)} />%
              </span>
            </Ring>
          )}
          <p className="min-w-0 flex-1 font-display text-xl">{resultLine(score)}</p>
        </div>
        {score.marked > 0 && <Meter value={(score.awarded / score.available) * 100} className="mt-3 max-w-sm" />}
        <p className="mt-3 font-mono text-xs text-ink-3">
          Time used {fmtDuration(seconds)}
          {paper.minutes ? ` of ${paper.minutes} min allowed` : ", untimed"}
          {memoDoc ? ` · Marked against: ${memoDoc.title}` : " · No memo"}
        </p>
        {!memoDoc && (
          <p className="mt-2 text-sm text-ink-2">
            There is no memo to check against, so the assistant gives feedback, not marks. You can mark your own
            answers below.
          </p>
        )}
        {paper.memoDocumentId && !memoDoc && (
          <p className="mt-2 text-sm text-ink-2">The memo chosen for this sitting is no longer in your library.</p>
        )}
      </section>

      {score.concepts.length > 0 && (
        <section>
          <p className="eyebrow mb-2">Concepts this paper tested, weakest first</p>
          <ul className="stagger divide-y divide-line rounded-md border border-line bg-surface">
            {score.concepts.map((item) => {
              const share = item.available ? item.awarded / item.available : 0;
              return (
                <li key={item.conceptId} className="flex items-center gap-3 px-3 py-2 transition-colors duration-150 hover:bg-hover">
                  <span className="min-w-0 flex-1 truncate text-base">{names.get(item.conceptId) || item.conceptId}</span>
                  <Meter value={share * 100} className="hidden w-32 sm:block" />
                  <span className="w-28 text-right font-mono text-xs text-ink-2 tabular-nums">
                    {fmtMarks(item.awarded)} of {fmtMarks(item.available)}
                    <span className="text-ink-3"> · {plural(item.questions, "question")}</span>
                  </span>
                </li>
              );
            })}
          </ul>
          <p className="mt-1 text-xs text-ink-3">
            Only questions with a mark are counted, and a question is linked to a concept by the words it shares with
            the concept name.
          </p>
          {weakest && (
            <div className="mt-3">
              <Button
                variant="primary"
                onClick={() => router.push(`/session?space=${encodeURIComponent(paper.spaceId)}`)}
              >
                Work on this: {names.get(weakest.conceptId) || weakest.conceptId}
              </Button>
              <p className="mt-1 text-xs text-ink-3">Opens a study session for this course.</p>
            </div>
          )}
        </section>
      )}

      <section className="space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <p className="eyebrow flex-1">Answers</p>
          {run ? (
            <>
              <span className="flex items-center gap-2 font-mono text-xs text-ink-2">
                <Spinner size={14} /> Marking {run.label}, {run.done + 1} of {run.total}
              </span>
              <Button size="sm" onClick={() => controller.current?.abort()}>
                Stop
              </Button>
            </>
          ) : (
            toMark.length > 0 && (
              <Button variant="primary" size="sm" onClick={() => void mark(toMark)}>
                {memoDoc ? `Mark ${plural(toMark.length, "answer")} against the memo` : `Get feedback on ${plural(toMark.length, "answer")}`}
              </Button>
            )
          )}
        </div>
        {run && <Meter value={(run.done / run.total) * 100} className="max-w-sm" />}
        {unavailable && (
          <Notice tone="amber">
            {problem}{" "}
            {hasMemoText
              ? "The memo is shown beside each answer. Mark them yourself."
              : "Mark your answers yourself against your own notes or the paper."}
          </Notice>
        )}
        {stopped && <Notice tone="accent">Marking stopped. Answers already marked keep their marks.</Notice>}
        {failed.length > 0 && (
          <Notice tone="amber">
            Could not mark {failed.join(", ")}. The other questions were not affected. Try again from each question.
          </Notice>
        )}
        {memoDoc && !hasMemoText && (
          <Notice tone="amber">
            The memo has no readable text, so answers cannot be checked against it. They get feedback only.
          </Notice>
        )}
        <div className="stagger space-y-3">
        {paper.questions.map((question) => (
          <AnswerCard
            key={question.id}
            question={question}
            memoText={memoFor(question)}
            hasMemo={!!memoDoc}
            busy={!!run}
            onMark={() => void mark([question])}
            onPatch={(change) => patch(question.id, change)}
            onShow={() => showSource(paper.documentId, question.page)}
          />
        ))}
        </div>
      </section>
    </div>
  );
}

function AnswerCard({
  question,
  memoText,
  hasMemo,
  busy,
  onMark,
  onPatch,
  onShow,
}: {
  question: SittingQuestion;
  memoText: string;
  hasMemo: boolean;
  busy: boolean;
  onMark: () => void;
  onPatch: (change: Partial<SittingQuestion>) => void;
  onShow: () => void;
}) {
  const [mine, setMine] = useState("");
  const done = answered(question);
  const marks = question.marks;
  const real = hasMark(question);
  const reason = !hasMemo
    ? "Feedback, not a mark: there is no memo to check against."
    : !memoText
      ? "Feedback, not a mark: the memo has no answer for this question."
      : "Feedback, not a mark: the assistant could not check this against the memo.";

  const setMine_ = () => {
    if (typeof marks !== "number" || marks <= 0) return;
    const value = Number(mine);
    if (mine === "" || !Number.isFinite(value)) return;
    onPatch({
      awarded: Math.min(marks, Math.max(0, Math.round(value * 2) / 2)),
      selfMarked: true,
      markedAt: new Date().toISOString(),
    });
    setMine("");
  };
  const clearMine = () =>
    onPatch({
      selfMarked: false,
      awarded: question.aiAwarded,
      markedAt: new Date().toISOString(),
    });

  return (
    <article className="rounded-md border border-line bg-surface transition-shadow duration-200 hover:shadow-raise">
      <header className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-2">
        <span className="eyebrow">{question.label}</span>
        {typeof marks === "number" && <span className="font-mono text-xs text-ink-3">{plural(marks, "mark")}</span>}
        <span className="flex-1" />
        {!done && <Badge>Skipped</Badge>}
        {done && real && !question.selfMarked && (
          <Badge tone="accent">
            <span className="font-mono">
              {fmtMarks(question.awarded as number)} of {fmtMarks(marks as number)}
            </span>{" "}
            against the memo
          </Badge>
        )}
        {done && real && question.selfMarked && (
          <Badge tone="success">
            <span className="font-mono">
              {fmtMarks(question.awarded as number)} of {fmtMarks(marks as number)}
            </span>{" "}
            your mark
          </Badge>
        )}
        {done && !real && question.feedback && <Badge>Feedback only</Badge>}
        {done && !real && !question.feedback && <Badge>Not marked yet</Badge>}
        {question.page !== null && (
          <button type="button" onClick={onShow} className="transition-ui press text-sm text-accent underline-offset-2 hover:underline">
            Show in paper
          </button>
        )}
      </header>
      <div className="space-y-3 p-3">
        <p className="text-sm whitespace-pre-wrap text-ink-2">{question.text}</p>
        <div className={cn("grid gap-3", memoText && "md:grid-cols-2")}>
          <div>
            <p className="eyebrow mb-1">Your answer</p>
            <p className="rounded-sm bg-subtle p-2 text-base whitespace-pre-wrap">
              {done ? question.answer : "No answer."}
            </p>
          </div>
          {memoText && (
            <div>
              <p className="eyebrow mb-1">Memo</p>
              <p className="rounded-sm bg-accent-soft p-2 text-base whitespace-pre-wrap">{memoText}</p>
            </div>
          )}
        </div>
        {done && question.feedback && (
          <div className="animate-in space-y-1">
            {!real && <p className="text-sm font-medium text-amber">{reason}</p>}
            <p className="text-base whitespace-pre-wrap">{question.feedback}</p>
            {!!question.missing?.length && (
              <div>
                <p className="eyebrow mb-1">Missing from your answer</p>
                <ul className="list-disc space-y-0.5 pl-5 text-base">
                  {question.missing.map((item, at) => (
                    <li key={at}>{item}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
        {done && question.selfMarked && typeof question.aiAwarded === "number" && (
          <p className="text-sm text-ink-3">
            Checked against the memo, the assistant gave {fmtMarks(question.aiAwarded)}. Your mark is the one counted.
          </p>
        )}
        {done && (
          <div className="flex flex-wrap items-center gap-2">
            {typeof marks === "number" && marks > 0 ? (
              <>
                <Input
                  type="number"
                  min={0}
                  max={marks}
                  step={0.5}
                  value={mine}
                  onChange={(event) => setMine(event.target.value)}
                  placeholder={`0 to ${marks}`}
                  aria-label={`Your mark for ${question.label}`}
                  className="h-8 w-24 font-mono"
                />
                <Button size="sm" onClick={setMine_} disabled={mine === ""}>
                  {real ? "Overrule with my mark" : "Set my mark"}
                </Button>
                {question.selfMarked && (
                  <Button size="sm" variant="ghost" onClick={clearMine}>
                    Clear my mark
                  </Button>
                )}
              </>
            ) : (
              <span className="text-sm text-ink-3">No marks are stated for this question, so it cannot be given a mark.</span>
            )}
            {!question.selfMarked && (
              <Button size="sm" variant="ghost" disabled={busy} onClick={onMark}>
                {question.feedback ? "Mark again" : "Get feedback"}
              </Button>
            )}
          </div>
        )}
      </div>
    </article>
  );
}
