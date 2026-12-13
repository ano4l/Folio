"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { BookOpen } from "lucide-react";
import { api } from "../../../workspace/api";
import { AnswerMarkdown } from "../../../workspace/AnswerMarkdown";
import { BETA_NOTE, isBetaLanguage, normalizeLanguage } from "../../../workspace/access";
import { newId, type Citation, type Concept, type Lesson, type Quiz, type Space, type VaultDocument } from "../../../workspace/models";
import { useApp } from "../../state";
import { QuizRunner, requestQuestions } from "../../quiz";
import { Button, Card, Notice, Skeleton, Spinner } from "../../ui";

export type TeachOutcome = "lesson" | "source";

/**
 * A short lesson on one concept. A saved lesson is used when there is one;
 * otherwise the tutor writes one and it is saved. When that is not possible
 * the step falls back to the concept's source page, and the session goes on.
 */
export function TeachStep({
  space,
  concept,
  sources,
  onNext,
}: {
  space: Space;
  concept: Concept;
  sources: VaultDocument[];
  onNext: (outcome: TeachOutcome) => void;
}) {
  const app = useApp();
  const router = useRouter();
  const { data, update } = app;
  const explainIn = normalizeLanguage(data.preferences.explainIn ?? data.preferences.language);
  const lesson = useMemo(() => {
    const saved = data.lessons.filter((item) => item.spaceId === space.id && item.conceptId === concept.id);
    return saved.find((item) => (item.language || "English") === explainIn) || saved[0] || null;
  }, [data.lessons, space.id, concept.id, explainIn]);
  const [state, setState] = useState<{ kind: "loading" | "failed"; message?: string }>({ kind: "loading" });
  const hasLesson = !!lesson;
  const sourceIds = useMemo(() => sources.map((doc) => doc.id), [sources]);
  const shared = space.shared?.id;

  useEffect(() => {
    if (hasLesson) return;
    if (!sourceIds.length) {
      setState({ kind: "failed", message: "This course has no processed documents to write a lesson from." });
      return;
    }
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      setState({ kind: "failed", message: "You are offline, and there is no saved lesson for this concept." });
      return;
    }
    const request = new AbortController();
    setState({ kind: "loading" });
    api<{ text?: string; citations?: Citation[] }>(
      "ai/task",
      {
        task: "lesson",
        concept: concept.name,
        documentIds: sourceIds,
        ...(explainIn !== "English" ? { explainIn } : {}),
        ...(shared ? { courseId: shared } : {}),
      },
      request.signal,
    )
      .then((result) => {
        if (request.signal.aborted) return;
        if (!result.text?.trim()) throw new Error("The tutor sent back an empty lesson.");
        const made: Lesson = {
          id: newId(),
          spaceId: space.id,
          conceptId: concept.id,
          title: concept.name,
          text: result.text,
          citations: result.citations,
          ...(explainIn !== "English" ? { language: explainIn } : {}),
          createdAt: new Date().toISOString(),
        };
        update((previous) =>
          previous.lessons.some(
            (item) =>
              item.spaceId === made.spaceId &&
              item.conceptId === made.conceptId &&
              (item.language || "English") === (made.language || "English"),
          )
            ? previous
            : { ...previous, lessons: [...previous.lessons, made] },
        );
      })
      .catch((problem) => {
        if (request.signal.aborted) return;
        setState({
          kind: "failed",
          message: problem instanceof Error && problem.message ? problem.message : "The tutor could not be reached.",
        });
      });
    return () => request.abort();
  }, [hasLesson, concept.id, concept.name, space.id, sourceIds, explainIn, shared, update]);

  return (
    <div className="flex flex-col gap-4">
      <div>
        <p className="eyebrow">Lesson</p>
        <h2 className="mt-1 font-display text-xl">{concept.name}</h2>
      </div>
      {lesson ? (
        <Card className="animate-in p-5">
          <div className="prose-folio">
            <AnswerMarkdown text={lesson.text} citations={lesson.citations} openSource={app.showSource} />
          </div>
          {!!lesson.citations?.length && (
            <div className="mt-4 flex flex-col gap-1 border-t border-line pt-3">
              {lesson.citations.map((citation, at) => (
                <button
                  key={`${citation.documentId}:${citation.page}:${at}`}
                  type="button"
                  onClick={() => app.showSource(citation.documentId, citation.page)}
                  className="transition-ui inline-flex items-center gap-1.5 text-left text-sm font-medium text-accent hover:underline active:opacity-70"
                >
                  <BookOpen size={13} className="shrink-0" />
                  {citation.number ? `${citation.number}. ` : ""}
                  {citation.title}
                  {citation.page ? `, page ${citation.page}` : ""}
                </button>
              ))}
            </div>
          )}
          <p className="mt-3 text-xs text-ink-3">
            Saved on this device, so you can read it again offline.
            {lesson.language && isBetaLanguage(lesson.language) ? ` ${BETA_NOTE}` : ""}
          </p>
        </Card>
      ) : state.kind === "loading" ? (
        <Card className="animate-fade flex flex-col gap-3 p-5 text-base text-ink-2">
          <p className="flex items-center gap-2">
            <Spinner size={14} />
            Writing a short lesson on {concept.name} from your documents.
          </p>
          <div aria-hidden className="flex flex-col gap-2">
            <Skeleton className="h-3 w-full" />
            <Skeleton className="h-3 w-11/12" />
            <Skeleton className="h-3 w-4/5" />
          </div>
        </Card>
      ) : (
        <Card className="animate-in flex flex-col items-start gap-3 p-5">
          <p className="text-base font-medium">No lesson for this one right now.</p>
          <Notice tone="amber">{state.message}</Notice>
          <p className="text-sm text-ink-2">
            Read it in your own material instead, then carry on. The session does not depend on the lesson.
          </p>
          <div className="flex flex-wrap gap-2">
            {concept.documentId && (
              <Button onClick={() => app.showSource(concept.documentId!, concept.page ?? null)}>
                <BookOpen size={14} />
                Open the source page{concept.page ? `, page ${concept.page}` : ""}
              </Button>
            )}
            <Button onClick={() => router.push(`/s/${space.id}/notes`)}>Read it in your notes</Button>
          </div>
        </Card>
      )}
      <div>
        <Button variant="primary" onClick={() => onNext(lesson ? "lesson" : "source")}>
          Continue
        </Button>
      </div>
    </div>
  );
}

export type PracticeOutcome = { questions: number; correct: number; skipped?: string };

/**
 * Multiple-choice questions on one concept, written from the course's
 * documents. Answers are recorded as attempts by the quiz runner. When no
 * questions can be written the step says so and the session goes on.
 */
export function PracticeStep({
  space,
  concept,
  count,
  sources,
  onNext,
}: {
  space: Space;
  concept: Concept;
  count: number;
  sources: VaultDocument[];
  onNext: (outcome: PracticeOutcome) => void;
}) {
  const app = useApp();
  const { update } = app;
  const [state, setState] = useState<
    { kind: "loading" } | { kind: "ready"; quizId: string } | { kind: "skipped"; reason: string }
  >({ kind: "loading" });
  const quizzes = useRef(app.data.quizzes);
  quizzes.current = app.data.quizzes;
  const source = sources.find((doc) => doc.id === concept.documentId) || sources[0];
  const sourceId = source?.id;

  useEffect(() => {
    if (!sourceId) {
      setState({ kind: "skipped", reason: "this course has no processed documents to write questions from" });
      return;
    }
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      setState({ kind: "skipped", reason: "you are offline" });
      return;
    }
    const request = new AbortController();
    setState({ kind: "loading" });
    requestQuestions(sourceId, count, "standard", concept.name, request.signal)
      .then((questions) => {
        if (request.signal.aborted) return;
        const quiz: Quiz = {
          id: newId(),
          documentId: sourceId,
          spaceId: space.id,
          topic: concept.name,
          difficulty: "standard",
          createdAt: new Date().toISOString(),
          questions: questions.map((question) => ({ ...question, conceptId: concept.id })),
        };
        update((previous) => ({ ...previous, quizzes: { ...previous.quizzes, [quiz.id]: quiz } }));
        setState({ kind: "ready", quizId: quiz.id });
      })
      .catch((problem) => {
        if (request.signal.aborted) return;
        setState({
          kind: "skipped",
          reason: problem instanceof Error && problem.message ? problem.message : "the questions could not be written",
        });
      });
    return () => request.abort();
  }, [sourceId, count, concept.id, concept.name, space.id, update]);

  const finish = (quizId: string) => {
    const answered = (quizzes.current[quizId]?.questions || []).filter((item) => item.selectedIndex !== undefined);
    onNext({
      questions: answered.length,
      correct: answered.filter((item) => item.selectedIndex === item.correctIndex).length,
    });
  };

  if (state.kind === "loading")
    return (
      <Card className="animate-fade flex flex-col gap-3 p-5 text-base text-ink-2">
        <p className="flex items-center gap-2">
          <Spinner size={14} />
          Writing {count === 1 ? "a question" : `${count} questions`} on {concept.name} from your documents.
        </p>
        <div aria-hidden className="flex flex-col gap-2">
          <Skeleton className="h-4 w-3/4" />
          <Skeleton className="h-9 w-full rounded-md" />
          <Skeleton className="h-9 w-full rounded-md" />
        </div>
      </Card>
    );
  if (state.kind === "skipped")
    return (
      <Card className="animate-in flex flex-col items-start gap-3 p-5">
        <p className="text-base font-medium">Practice skipped</p>
        <Notice tone="amber">No questions were written: {state.reason}.</Notice>
        <p className="text-sm text-ink-2">Nothing was recorded for this step. You can practise this concept later.</p>
        <Button variant="primary" onClick={() => onNext({ questions: 0, correct: 0, skipped: state.reason })}>
          Continue
        </Button>
      </Card>
    );
  return (
    <div className="flex flex-col gap-3">
      <div>
        <p className="eyebrow">Practice</p>
        <h2 className="mt-1 font-display text-xl">{concept.name}</h2>
      </div>
      <QuizRunner quizId={state.quizId} onClose={() => finish(state.quizId)} />
    </div>
  );
}
