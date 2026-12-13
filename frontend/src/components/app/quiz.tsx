"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { BookOpen, Check, Layers3, RotateCcw, Sparkles, X } from "lucide-react";
import { api } from "../workspace/api";
import {
  answerQuestion,
  newId,
  type Card,
  type Concept,
  type Question,
  type Quiz,
} from "../workspace/models";
import { courseConcepts, matchConcept, quizRef, recordAttempt } from "../workspace/learning";
import { extractTopics } from "../workspace/study";
import { useApp } from "./state";
import { Badge, Button, Collapse, CountUp, Dialog, Field, Input, Notice, Select, cn } from "./ui";

export function cardFromQuestion(question: Question, spaceId: string, topic?: string): Card {
  return {
    id: newId(),
    spaceId,
    front: question.prompt,
    back: `${question.options[question.correctIndex]}\n\n${question.explanation}`,
    documentId: question.sourceDocumentId,
    documentTitle: question.sourceTitle,
    sourcePage: question.sourcePage,
    sourceExcerpt: question.sourceExcerpt,
    dueAt: "",
    intervalDays: 0,
    reviews: 0,
    topic,
  };
}

/** The concepts of a course, from its own map or read from its documents. */
export function useCourseConcepts(spaceId?: string): Concept[] {
  const { data, documents } = useApp();
  const space = data.spaces.find((item) => item.id === spaceId);
  return useMemo(
    () =>
      space
        ? courseConcepts(
            space,
            documents.filter((doc) => space.documentIds.includes(doc.id)),
          )
        : [],
    [space, documents],
  );
}

/**
 * The concept a question tests: the one it names, else the one its quiz topic
 * or its wording matches. Null when nothing matches; no guess is recorded.
 * Uses the same rules as `evidence()` so recorded and derived attempts agree.
 */
export function conceptForQuestion(concepts: Concept[], question: Question, topic?: string) {
  if (question.conceptId) {
    const named = concepts.find((item) => item.id === question.conceptId);
    if (named) return named;
  }
  return (topic ? matchConcept(concepts, topic) : null) || matchConcept(concepts, question.prompt);
}

/** The concept a card is about, by the same rules as `evidence()`. */
export function conceptForCard(concepts: Concept[], card: Card) {
  if (card.conceptId) {
    const named = concepts.find((item) => item.id === card.conceptId);
    if (named) return named;
  }
  return (card.topic ? matchConcept(concepts, card.topic) : null) || matchConcept(concepts, card.front);
}

/** Asks the quiz endpoint for questions and checks each one carries its source. */
export async function requestQuestions(
  source: string,
  count: number,
  difficulty: string,
  focus: string,
  signal?: AbortSignal,
): Promise<Question[]> {
  const result = await api<{ questions: Question[] }>(
    "ai/quiz",
    { documentId: source, count, difficulty, focus: focus.trim() },
    signal,
  );
  if (
    !result.questions?.length ||
    result.questions.some(
      (question) =>
        question.options?.length !== 4 ||
        question.correctIndex < 0 ||
        question.correctIndex > 3 ||
        question.sourceDocumentId !== source,
    )
  )
    throw new Error("The questions came back without complete sources. Try again.");
  return result.questions.map((question) => ({
    ...question,
    sourcePage: question.sourcePage && question.sourcePage > 0 ? question.sourcePage : null,
  }));
}

export function QuizSetup({
  open,
  onClose,
  documentId,
  spaceId,
  topic,
  conceptId,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  documentId?: string | null;
  spaceId?: string;
  topic?: string;
  /** When set, every question is recorded against this concept. */
  conceptId?: string;
  onCreated: (quizId: string) => void;
}) {
  const app = useApp();
  const space = app.data.spaces.find((item) => item.id === spaceId);
  const sources = useMemo(
    () =>
      app.documents.filter(
        (doc) => doc.status === "Ready" && (!space || space.documentIds.includes(doc.id)),
      ),
    [app.documents, space],
  );
  const [source, setSource] = useState(""),
    [focus, setFocus] = useState(""),
    [count, setCount] = useState(5),
    [difficulty, setDifficulty] = useState("standard"),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const controller = useRef<AbortController | null>(null);
  useEffect(() => {
    if (!open) return;
    setSource(documentId && sources.some((doc) => doc.id === documentId) ? documentId : sources[0]?.id || "");
    setFocus(topic || "");
    setError("");
    setBusy(false);
  }, [open, documentId, topic, sources]);
  useEffect(() => () => controller.current?.abort(), []);
  const topics = useMemo(
    () => extractTopics(app.documents.filter((doc) => doc.id === source)),
    [app.documents, source],
  );
  const doc = app.documents.find((item) => item.id === source);

  const generate = async () => {
    if (!source || busy) return;
    const request = new AbortController();
    controller.current?.abort();
    controller.current = request;
    setBusy(true);
    setError("");
    try {
      const questions = await requestQuestions(source, count, difficulty, focus, request.signal);
      if (request.signal.aborted) return;
      const quiz: Quiz = {
        id: newId(),
        documentId: source,
        spaceId: spaceId || "",
        topic: focus.trim() || undefined,
        difficulty,
        createdAt: new Date().toISOString(),
        questions: conceptId ? questions.map((question) => ({ ...question, conceptId })) : questions,
      };
      app.update((previous) => ({ ...previous, quizzes: { ...previous.quizzes, [quiz.id]: quiz } }));
      app.log("Practice quiz generated", "Study", `${doc?.title || "Source"}: ${quiz.questions.length} questions`);
      if (quiz.questions.length < count)
        app.toast(`This source supported ${quiz.questions.length} of ${count} questions.`);
      onCreated(quiz.id);
      onClose();
    } catch (problem) {
      if (!request.signal.aborted)
        setError(problem instanceof Error ? problem.message : "The quiz couldn't be created.");
    } finally {
      if (controller.current === request) {
        controller.current = null;
        setBusy(false);
      }
    }
  };

  return (
    <Dialog
      open={open}
      onClose={() => {
        controller.current?.abort();
        onClose();
      }}
      title="New practice quiz"
      description="Every question is checked against a passage in the source."
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" busy={busy} disabled={!source} onClick={() => void generate()}>
            <Sparkles size={15} />
            {busy ? "Writing questions" : "Create quiz"}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {sources.length ? (
          <>
            <Field label="Source">
              <Select value={source} onChange={(event) => setSource(event.target.value)}>
                {sources.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.title}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Topic" hint="Leave empty to cover the whole source.">
              <Input
                value={focus}
                maxLength={200}
                list="quiz-topics"
                onChange={(event) => setFocus(event.target.value)}
                placeholder="Transactions and joins"
              />
              <datalist id="quiz-topics">
                {topics.map((item) => (
                  <option key={item.name} value={item.name} />
                ))}
              </datalist>
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Questions">
                <Select value={count} onChange={(event) => setCount(+event.target.value)}>
                  <option value={3}>3</option>
                  <option value={5}>5</option>
                  <option value={8}>8</option>
                </Select>
              </Field>
              <Field label="Difficulty">
                <Select value={difficulty} onChange={(event) => setDifficulty(event.target.value)}>
                  <option value="foundation">Foundation</option>
                  <option value="standard">Standard</option>
                  <option value="challenge">Challenge</option>
                </Select>
              </Field>
            </div>
          </>
        ) : (
          <Notice tone="amber">
            Add a source that has finished processing before creating a quiz.
          </Notice>
        )}
        <Notice>{error}</Notice>
      </div>
    </Dialog>
  );
}

export function QuizRunner({
  quizId,
  compact,
  onNew,
  onClose,
}: {
  quizId: string;
  compact?: boolean;
  onNew?: () => void;
  onClose?: () => void;
}) {
  const app = useApp();
  const quiz = app.data.quizzes[quizId];
  const concepts = useCourseConcepts(quiz?.spaceId);
  const [order, setOrder] = useState<number[] | null>(null),
    [position, setPosition] = useState(0);
  const quizzes = useRef(app.data.quizzes);
  quizzes.current = app.data.quizzes;
  useEffect(() => {
    // Resume at the first unanswered question; a finished quiz opens on its results.
    const questions = quizzes.current[quizId]?.questions || [];
    const first = questions.findIndex((item) => item.selectedIndex === undefined);
    setOrder(null);
    setPosition(first < 0 ? questions.length : first);
  }, [quizId]);
  if (!quiz) return null;
  const indexes = order || quiz.questions.map((_, index) => index);
  const items = indexes.map((index) => ({ index, question: quiz.questions[index] }));
  const answered = items.filter((item) => item.question.selectedIndex !== undefined),
    correct = answered.filter((item) => item.question.selectedIndex === item.question.correctIndex),
    missed = answered.filter((item) => item.question.selectedIndex !== item.question.correctIndex),
    finished = answered.length === items.length && position >= items.length;
  const current = items[Math.min(position, items.length - 1)];
  const question = current.question,
    chosen = question.selectedIndex;
  const targetSpace = quiz.spaceId || app.data.spaces[0]?.id;

  // The answer and its evidence are saved in one edit, and only the first time
  // the question is answered, so an answer is never counted twice.
  const choose = (index: number, asked: Question, optionIndex: number) => {
    const concept = conceptForQuestion(concepts, asked, quiz.topic);
    app.update((previous) => {
      const before = previous.quizzes[quiz.id];
      if (!before || before.questions[index]?.selectedIndex !== undefined) return previous;
      const answered = answerQuestion(before, index, optionIndex);
      if (answered === before) return previous;
      const next = { ...previous, quizzes: { ...previous.quizzes, [quiz.id]: answered } };
      return concept && before.spaceId
        ? recordAttempt(next, {
            spaceId: before.spaceId,
            conceptId: concept.id,
            kind: "choice",
            score: optionIndex === asked.correctIndex ? 1 : 0,
            ref: quizRef(quiz.id, index),
          })
        : next;
    });
  };

  const saveCards = (questions: Question[]) => {
    const spaceId = targetSpace || app.createSpace("Revision");
    app.update((previous) => ({
      ...previous,
      cards: [
        ...previous.cards,
        ...questions
          .filter((item) => !previous.cards.some((card) => card.spaceId === spaceId && card.front === item.prompt))
          .map((item) => cardFromQuestion(item, spaceId, quiz.topic)),
      ],
    }));
    app.toast(questions.length === 1 ? "Saved as a revision card." : `${questions.length} cards saved for revision.`);
  };

  if (finished)
    return (
      <div className={cn("stagger flex flex-col gap-4", compact ? "p-3" : "")}>
        <div className="rounded-md border border-line bg-surface p-5 text-center">
          <p className="text-xs font-medium text-ink-3">{order ? "Second attempt" : "Quiz complete"}</p>
          <p className="mt-1 text-xl font-semibold tabular-nums">
            <CountUp value={correct.length} />/{items.length}
          </p>
          <p className="mt-1 text-sm text-ink-2">
            {missed.length
              ? `${missed.length} to go over again.`
              : "Every answer matched the source."}
          </p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            {missed.length > 0 && (
              <>
                <Button
                  variant="primary"
                  onClick={() => {
                    const again = missed.map((item) => item.index);
                    app.update((previous) => ({
                      ...previous,
                      quizzes: {
                        ...previous.quizzes,
                        [quiz.id]: {
                          ...previous.quizzes[quiz.id],
                          questions: previous.quizzes[quiz.id].questions.map((item, index) =>
                            again.includes(index) ? { ...item, selectedIndex: undefined } : item,
                          ),
                        },
                      },
                    }));
                    setOrder(again);
                    setPosition(0);
                  }}
                >
                  <RotateCcw size={15} />
                  Retry missed
                </Button>
                <Button onClick={() => saveCards(missed.map((item) => item.question))}>
                  <Layers3 size={15} />
                  Save missed as cards
                </Button>
              </>
            )}
            {onNew && (
              <Button onClick={onNew}>
                <Sparkles size={15} />
                New quiz
              </Button>
            )}
            {onClose && <Button onClick={onClose}>Done</Button>}
          </div>
        </div>
        <ol className="flex flex-col gap-2">
          {items.map(({ question: item, index }, at) => (
            <li
              key={index}
              className="animate-in flex gap-2 rounded-md border border-line bg-surface p-3 text-sm transition-colors duration-150 hover:border-line-strong"
              style={{ animationDelay: `${Math.min(at, 10) * 35 + 120}ms` }}
            >
              <span
                className={cn(
                  "animate-pop mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full text-white",
                  item.selectedIndex === item.correctIndex ? "bg-success" : "bg-danger",
                )}
              >
                {item.selectedIndex === item.correctIndex ? <Check size={11} /> : <X size={11} />}
              </span>
              <div className="min-w-0">
                <p className="font-medium">
                  {at + 1}. {item.prompt}
                </p>
                <p className="mt-0.5 text-ink-2">{item.options[item.correctIndex]}</p>
              </div>
            </li>
          ))}
        </ol>
      </div>
    );

  return (
    <div className={cn("flex flex-col gap-4", compact ? "p-3" : "")}>
      <div className="flex items-center gap-3">
        <div className="flex flex-1 gap-1" aria-label={`Question ${position + 1} of ${items.length}`}>
          {items.map((item, at) => (
            <span
              key={item.index}
              className={cn(
                "h-1 flex-1 rounded-full transition-colors duration-300",
                item.question.selectedIndex === undefined
                  ? at === position
                    ? "bg-ink-3"
                    : "bg-line"
                  : item.question.selectedIndex === item.question.correctIndex
                    ? "bg-success"
                    : "bg-danger",
              )}
            />
          ))}
        </div>
        <span key={position} className="animate-bump text-xs text-ink-3 tabular-nums">
          {position + 1}/{items.length}
        </span>
        {onClose && (
          <Button size="sm" variant="ghost" onClick={onClose}>
            Exit
          </Button>
        )}
      </div>
      <div key={position} className="animate-slide-left flex flex-col gap-4">
      <div>
        {quiz.topic && <Badge className="mb-2">{quiz.topic}</Badge>}
        <h3 className={cn("font-semibold", compact ? "text-base" : "text-md tracking-[-0.01em]")}>{question.prompt}</h3>
      </div>
      <div className="flex flex-col gap-2">
        {question.options.map((option, optionIndex) => {
          const right = chosen !== undefined && optionIndex === question.correctIndex,
            wrong = chosen === optionIndex && optionIndex !== question.correctIndex;
          return (
            <button
              key={optionIndex}
              type="button"
              disabled={chosen !== undefined}
              onClick={() => choose(current.index, question, optionIndex)}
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
                  right
                    ? "border-success bg-success text-white"
                    : wrong
                      ? "border-danger bg-danger text-white"
                      : "border-line-strong text-ink-2",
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
          <p className={cn("text-sm font-semibold", chosen === question.correctIndex ? "text-success" : "text-danger")}>
            {chosen === question.correctIndex ? "Correct" : "Not quite"}
          </p>
          <p className="mt-1 text-base">{question.explanation}</p>
          {question.sourceExcerpt && (
            <blockquote className="mt-2 border-l-2 border-line-strong pl-2.5 text-sm text-ink-2">
              {question.sourceExcerpt}
            </blockquote>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button
              type="button"
              className="transition-ui press inline-flex items-center gap-1.5 text-sm font-medium text-accent hover:underline"
              onClick={() => app.showSource(question.sourceDocumentId, question.sourcePage)}
            >
              <BookOpen size={14} />
              {question.sourcePage ? `Page ${question.sourcePage}` : "Open source"}
            </button>
            <span className="flex-1" />
            <Button size="sm" variant="ghost" onClick={() => saveCards([question])}>
              <Layers3 size={14} />
              Save card
            </Button>
            <Button size="sm" variant="primary" autoFocus onClick={() => setPosition(position + 1)}>
              {position + 1 < items.length ? "Next" : "See results"}
            </Button>
          </div>
        </div>
        )}
      </Collapse>
      </div>
    </div>
  );
}
