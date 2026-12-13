"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BookOpen,
  Check,
  Layers3,
  ListChecks,
  MessageSquareText,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { dueCards, newId, type Card as StudyCard } from "../../workspace/models";
import {
  cardStage,
  extractTopics,
  mistakes,
  plural,
  previewInterval,
  ratingLabels,
  scheduleCard,
  type Rating,
} from "../../workspace/study";
import { recordAttempt, reviewRef } from "../../workspace/learning";
import { useApp, useSpace } from "../state";
import { QuizRunner, QuizSetup, cardFromQuestion, conceptForCard, useCourseConcepts } from "../quiz";
import {
  Button,
  Card,
  Dialog,
  Empty,
  Field,
  IconButton,
  Kbd,
  Meter,
  Segmented,
  Select,
  Textarea,
  cn,
} from "../ui";

type Section = "quizzes" | "mistakes" | "cards";

export default function Practice({ spaceId }: { spaceId: string }) {
  const app = useApp();
  const { docs, cards, quizzes } = useSpace(spaceId);
  const [reviewing, setReviewing] = useState(false),
    [quizId, setQuizId] = useState<string | null>(null),
    [setup, setSetup] = useState<{ topic?: string; documentId?: string } | null>(null),
    [section, setSection] = useState<Section>("quizzes"),
    [editing, setEditing] = useState<StudyCard | "new" | null>(null),
    [explain, setExplain] = useState("");
  useEffect(() => {
    if (window.location.hash === "#review") setReviewing(true);
    const quiz = new URLSearchParams(window.location.search).get("quiz");
    if (quiz) setQuizId(quiz);
  }, []);

  const due = dueCards(cards);
  const stages = useMemo(() => {
    const count = { new: 0, learning: 0, review: 0 };
    cards.forEach((card) => count[cardStage(card)]++);
    return count;
  }, [cards]);
  const missed = useMemo(() => mistakes(quizzes), [quizzes]);
  const topics = useMemo(() => extractTopics(docs), [docs]);
  const history = quizzes.slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const ready = docs.some((doc) => doc.status === "Ready");

  if (reviewing)
    return <Review spaceId={spaceId} onDone={() => setReviewing(false)} />;
  if (quizId && app.data.quizzes[quizId])
    return (
      <div className="mx-auto max-w-2xl">
        <QuizRunner quizId={quizId} onClose={() => setQuizId(null)} onNew={() => setSetup({})} />
        <QuizSetup
          open={!!setup}
          onClose={() => setSetup(null)}
          spaceId={spaceId}
          onCreated={setQuizId}
        />
      </div>
    );

  return (
    <div className="stagger flex flex-col gap-6">
      <div className="stagger grid gap-3 md:grid-cols-3">
        <Card className="flex flex-col p-4 transition-shadow duration-200 hover:shadow-raise">
          <p className="flex items-center gap-2 text-sm font-medium text-ink-2">
            <Layers3 size={15} />
            Card review
          </p>
          <p className="mt-2 text-lg font-semibold tracking-[-0.01em]">
            {due.length ? `${plural(due.length, "card")} due` : cards.length ? "All caught up" : "No cards yet"}
          </p>
          <p className="mt-0.5 text-sm text-ink-2">
            {cards.length
              ? `${stages.new} new · ${stages.learning} learning · ${stages.review} established`
              : "Save quiz questions or highlighted passages as cards."}
          </p>
          <div className="mt-auto flex gap-2 pt-4">
            <Button variant="primary" disabled={!due.length} onClick={() => setReviewing(true)}>
              Start review
            </Button>
            <Button onClick={() => setEditing("new")}>
              <Plus size={15} />
              Card
            </Button>
          </div>
        </Card>
        <Card className="flex flex-col p-4 transition-shadow duration-200 hover:shadow-raise">
          <p className="flex items-center gap-2 text-sm font-medium text-ink-2">
            <ListChecks size={15} />
            Practice quiz
          </p>
          <p className="mt-2 text-lg font-semibold">Multiple choice</p>
          <p className="mt-0.5 text-sm text-ink-2">
            Questions written from one source, each checked against the passage it came from.
          </p>
          <div className="mt-auto pt-4">
            <Button variant="primary" disabled={!ready} onClick={() => setSetup({})}>
              <Sparkles size={15} />
              New quiz
            </Button>
          </div>
        </Card>
        <Card className="flex flex-col p-4 transition-shadow duration-200 hover:shadow-raise">
          <p className="flex items-center gap-2 text-sm font-medium text-ink-2">
            <MessageSquareText size={15} />
            Explain it back
          </p>
          <p className="mt-2 text-lg font-semibold">Written answer</p>
          <p className="mt-0.5 text-sm text-ink-2">
            The tutor asks one question, you answer in your own words, and it marks you against the source.
          </p>
          <div className="mt-auto flex gap-2 pt-4">
            <Select
              aria-label="Topic"
              value={explain}
              onChange={(event) => setExplain(event.target.value)}
              className="min-w-0 flex-1"
            >
              <option value="">Any topic</option>
              {topics.map((topic) => (
                <option key={`${topic.documentId}:${topic.name}`} value={`${topic.documentId}|${topic.name}`}>
                  {topic.name}
                </option>
              ))}
            </Select>
            <Button
              disabled={!ready}
              onClick={() => {
                const [documentId, name] = explain ? explain.split("|") : [docs.find((doc) => doc.status === "Ready")?.id, ""];
                app.ask(
                  `Ask me one short-answer exam question${name ? ` about "${name}"` : ""} from this source. Do not give the answer. Wait for my reply, then mark it against the source, say what I got right, what I missed, and cite the page.`,
                  { documentId: documentId || null, send: true },
                );
              }}
            >
              Start
            </Button>
          </div>
        </Card>
      </div>

      <section>
        <div className="mb-3 flex items-center justify-between gap-2">
          <Segmented<Section>
            label="Practice history"
            value={section}
            onChange={setSection}
            options={[
              { value: "quizzes", label: `Quizzes · ${history.length}` },
              { value: "mistakes", label: `Mistakes · ${missed.length}` },
              { value: "cards", label: `Cards · ${cards.length}` },
            ]}
          />
        </div>
        <div key={section} className="animate-fade">
        {section === "quizzes" &&
          (history.length ? (
            <ul className="overflow-hidden rounded-md border border-line bg-surface">
              {history.map((quiz) => {
                const answered = quiz.questions.filter((item) => item.selectedIndex !== undefined),
                  correct = answered.filter((item) => item.selectedIndex === item.correctIndex).length,
                  complete = answered.length === quiz.questions.length;
                return (
                  <li key={quiz.id} className="flex items-center gap-3 border-b border-line px-3 py-2 transition-colors duration-150 last:border-b-0 hover:bg-hover">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-base font-medium">
                        {quiz.topic || app.documents.find((doc) => doc.id === quiz.documentId)?.title || "Quiz"}
                      </p>
                      <p className="text-sm text-ink-3">
                        {new Date(quiz.createdAt).toLocaleDateString(undefined, { day: "numeric", month: "short" })}
                        {quiz.difficulty ? ` · ${quiz.difficulty}` : ""}
                      </p>
                    </div>
                    {complete ? (
                      <span className="flex w-28 shrink-0 items-center gap-2">
                        <Meter
                          value={(correct / quiz.questions.length) * 100}
                          tone={correct / quiz.questions.length < 0.5 ? "danger" : correct / quiz.questions.length < 0.7 ? "amber" : "accent"}
                          className="flex-1"
                        />
                        <span className="text-sm tabular-nums">
                          {correct}/{quiz.questions.length}
                        </span>
                      </span>
                    ) : (
                      <span className="text-sm text-ink-3">
                        {answered.length}/{quiz.questions.length} answered
                      </span>
                    )}
                    <Button size="sm" onClick={() => setQuizId(quiz.id)}>
                      {complete ? "Review" : "Continue"}
                    </Button>
                    <IconButton
                      label="Delete quiz"
                      onClick={() =>
                        app.update((previous) => {
                          const next = { ...previous.quizzes };
                          delete next[quiz.id];
                          return { ...previous, quizzes: next };
                        })
                      }
                    >
                      <Trash2 size={14} />
                    </IconButton>
                  </li>
                );
              })}
            </ul>
          ) : (
            <Empty icon={<ListChecks size={18} />} title="No quizzes yet">
              {ready
                ? "Create one from a source. Results feed the topic view in Progress."
                : "Add a source to this space first; quizzes are written from it."}
            </Empty>
          ))}
        {section === "mistakes" &&
          (missed.length ? (
            <ul className="flex flex-col gap-2">
              {missed.slice(0, 40).map(({ quizId: id, index, question }) => (
                <li key={`${id}:${index}`} className="rounded-md border border-line bg-surface p-3 transition-colors duration-150 hover:border-line-strong">
                  <p className="text-base font-medium">{question.prompt}</p>
                  <p className="mt-1.5 flex items-start gap-2 text-sm text-danger">
                    <X size={14} className="mt-0.5 shrink-0" />
                    {question.options[question.selectedIndex!]}
                  </p>
                  <p className="mt-1 flex items-start gap-2 text-sm text-success">
                    <Check size={14} className="mt-0.5 shrink-0" />
                    {question.options[question.correctIndex]}
                  </p>
                  <p className="mt-1.5 text-sm text-ink-2">{question.explanation}</p>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => app.showSource(question.sourceDocumentId, question.sourcePage)}
                      className="transition-ui inline-flex items-center gap-1.5 text-sm font-medium text-accent hover:underline active:opacity-70"
                    >
                      <BookOpen size={13} />
                      {question.sourceTitle}
                      {question.sourcePage ? ` · p. ${question.sourcePage}` : ""}
                    </button>
                    <span className="flex-1" />
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={cards.some((card) => card.front === question.prompt)}
                      onClick={() => {
                        app.update((previous) => ({
                          ...previous,
                          cards: [...previous.cards, cardFromQuestion(question, spaceId, app.data.quizzes[id]?.topic)],
                        }));
                        app.toast("Saved as a revision card.");
                      }}
                    >
                      <Layers3 size={13} />
                      {cards.some((card) => card.front === question.prompt) ? "In deck" : "Save card"}
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <Empty icon={<Check size={18} />} title="No mistakes recorded">
              Questions you get wrong are kept here with the correct answer and the page it came from.
            </Empty>
          ))}
        {section === "cards" &&
          (cards.length ? (
            <ul className="overflow-hidden rounded-md border border-line bg-surface">
              {cards.map((card) => (
                <li key={card.id} className="flex items-center gap-3 border-b border-line px-3 py-2 transition-colors duration-150 last:border-b-0 hover:bg-hover">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-base font-medium">{card.front}</p>
                    <p className="truncate text-sm text-ink-2">{card.back}</p>
                  </div>
                  <span className="shrink-0 text-xs text-ink-3 max-sm:hidden">
                    {!card.reviews
                      ? "New"
                      : !card.dueAt || new Date(card.dueAt).getTime() <= Date.now()
                        ? "Due now"
                        : `Due ${new Date(card.dueAt).toLocaleDateString(undefined, { day: "numeric", month: "short" })}`}
                  </span>
                  <IconButton label="Edit card" onClick={() => setEditing(card)}>
                    <Pencil size={14} />
                  </IconButton>
                </li>
              ))}
            </ul>
          ) : (
            <Empty
              icon={<Layers3 size={18} />}
              title="No cards in this space"
              action={
                <Button onClick={() => setEditing("new")}>
                  <Plus size={15} />
                  Write a card
                </Button>
              }
            >
              Cards also come from quiz questions, highlighted passages and flashcard blocks in your notes.
            </Empty>
          ))}
        </div>
      </section>

      <QuizSetup
        open={!!setup}
        onClose={() => setSetup(null)}
        spaceId={spaceId}
        topic={setup?.topic}
        documentId={setup?.documentId}
        onCreated={setQuizId}
      />
      {editing && <CardEditor spaceId={spaceId} card={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

function CardEditor({ spaceId, card, onClose }: { spaceId: string; card: StudyCard | null; onClose: () => void }) {
  const app = useApp();
  const [front, setFront] = useState(card?.front || ""),
    [back, setBack] = useState(card?.back || "");
  const save = () => {
    if (!front.trim() || !back.trim()) return;
    app.update((previous) => ({
      ...previous,
      cards: card
        ? previous.cards.map((item) => (item.id === card.id ? { ...item, front: front.trim(), back: back.trim() } : item))
        : [
            ...previous.cards,
            {
              id: newId(),
              spaceId,
              front: front.trim(),
              back: back.trim(),
              documentId: "",
              documentTitle: "Personal card",
              sourcePage: null,
              sourceExcerpt: "",
              dueAt: "",
              intervalDays: 0,
              reviews: 0,
            },
          ],
    }));
    onClose();
  };
  return (
    <Dialog
      open
      onClose={onClose}
      title={card ? "Edit card" : "New card"}
      footer={
        <>
          {card && (
            <Button
              variant="ghost"
              className="mr-auto text-danger"
              onClick={() => {
                app.update((previous) => ({
                  ...previous,
                  cards: previous.cards.filter((item) => item.id !== card.id),
                }));
                app.toast("Card deleted.", {
                  label: "Undo",
                  run: () => app.update((previous) => ({ ...previous, cards: [...previous.cards, card] })),
                });
                onClose();
              }}
            >
              Delete
            </Button>
          )}
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!front.trim() || !back.trim()} onClick={save}>
            Save
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Field label="Front">
          <Textarea rows={3} autoFocus value={front} maxLength={600} onChange={(event) => setFront(event.target.value)} placeholder="Question or prompt" />
        </Field>
        <Field label="Back">
          <Textarea rows={4} value={back} maxLength={2000} onChange={(event) => setBack(event.target.value)} placeholder="Answer" />
        </Field>
      </div>
    </Dialog>
  );
}

export type ReviewTally = { done: number; recalled: number };

/**
 * Reviews cards one at a time. With `cardIds` it reviews exactly those cards
 * (a study session); otherwise every card that is due. Each rating is saved
 * with the review and, when the card maps to a concept, as one attempt whose
 * `ref` names that review, so it is never counted twice.
 */
export function Review({
  spaceId,
  cardIds,
  onDone,
  doneLabel = "Done",
  endLabel = "End session",
}: {
  spaceId: string;
  cardIds?: string[];
  onDone: (tally: ReviewTally) => void;
  doneLabel?: string;
  endLabel?: string;
}) {
  const app = useApp();
  const { cards } = useSpace(spaceId);
  const concepts = useCourseConcepts(spaceId);
  // The queue is fixed when the session starts; a forgotten card returns once at the end.
  const [queue, setQueue] = useState<string[]>(() =>
      cardIds ? cardIds.filter((id) => cards.some((card) => card.id === id)) : dueCards(cards).map((card) => card.id),
    ),
    [position, setPosition] = useState(0),
    [shown, setShown] = useState(false),
    [tally, setTally] = useState<ReviewTally>({ done: 0, recalled: 0 });
  const repeated = useRef(new Set<string>());
  const card = cards.find((item) => item.id === queue[position]);
  const concept = card ? conceptForCard(concepts, card) : null;
  const { update } = app;

  const rate = useCallback(
    (rating: Rating) => {
      if (!card) return;
      const at = new Date().toISOString();
      update((previous) => {
        const next = {
          ...previous,
          cards: previous.cards.map((item) => (item.id === card.id ? scheduleCard(item, rating, new Date(at)) : item)),
          reviews: [...previous.reviews, { at, cardId: card.id, spaceId, rating }].slice(-2000),
        };
        return concept
          ? recordAttempt(next, {
              at,
              spaceId,
              conceptId: concept.id,
              kind: "card",
              score: rating >= 3 ? 1 : rating >= 2 ? 0.5 : 0,
              ref: reviewRef(card.id, at),
            })
          : next;
      });
      if (rating === 1 && !repeated.current.has(card.id)) {
        repeated.current.add(card.id);
        setQueue((previous) => [...previous, card.id]);
      }
      setTally((previous) => ({ done: previous.done + 1, recalled: previous.recalled + (rating > 1 ? 1 : 0) }));
      setShown(false);
      setPosition((previous) => previous + 1);
    },
    [card, concept, spaceId, update],
  );

  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if ((event.target as HTMLElement).closest("input, textarea, [contenteditable=true]")) return;
      if (!shown && (event.key === " " || event.key === "Enter")) {
        event.preventDefault();
        setShown(true);
      } else if (shown && ["1", "2", "3", "4"].includes(event.key)) rate(Number(event.key) as Rating);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [rate, shown]);

  if (!card)
    return (
      <div className="animate-pop mx-auto max-w-md rounded-md border border-line bg-surface p-8 text-center">
        {tally.done > 0 && (
          <span className="mx-auto mb-3 flex size-10 items-center justify-center rounded-full bg-success-soft text-success [--ring-color:var(--success)] animate-ring">
            <svg width="18" height="18" viewBox="0 0 12 12" fill="none" aria-hidden>
              <path
                d="M2.5 6.4 5 8.8l4.6-5.4"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeDasharray="11"
                strokeDashoffset="11"
                className="animate-draw"
              />
            </svg>
          </span>
        )}
        <p className="text-lg font-semibold tracking-[-0.01em]">{tally.done ? "Review complete" : "Nothing due"}</p>
        <p className="mt-1 text-base text-ink-2">
          {tally.done
            ? `${plural(tally.done, "card")} reviewed, ${tally.recalled} recalled. They'll come back when they're due.`
            : "Cards return here just before you'd forget them."}
        </p>
        <Button variant="primary" className="mt-5" onClick={() => onDone(tally)}>
          {doneLabel}
        </Button>
      </div>
    );

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-4">
      <div className="flex items-center gap-3">
        <Meter value={(position / queue.length) * 100} className="flex-1" />
        <span key={position} className="animate-bump text-xs text-ink-3 tabular-nums">
          {position + 1}/{queue.length}
        </span>
        <Button size="sm" variant="ghost" onClick={() => onDone(tally)}>
          {endLabel}
        </Button>
      </div>
      <div key={card.id + ":" + position} className="animate-slide-left rounded-md border border-line bg-surface shadow-xs">
        <div className="px-6 py-8">
          {card.topic && <p className="mb-2 text-xs font-medium text-ink-3">{card.topic}</p>}
          <p className="text-md leading-7 font-medium whitespace-pre-wrap">{card.front}</p>
        </div>
        {shown ? (
          <div className="animate-flip border-t border-line px-6 py-6">
            <p className="text-base leading-6 whitespace-pre-wrap">{card.back}</p>
            {card.documentId && (
              <button
                type="button"
                onClick={() => app.showSource(card.documentId, card.sourcePage)}
                className="transition-ui mt-3 inline-flex items-center gap-1.5 text-sm font-medium text-accent hover:underline active:opacity-70"
              >
                <BookOpen size={13} />
                {card.documentTitle}
                {card.sourcePage ? ` · p. ${card.sourcePage}` : ""}
              </button>
            )}
          </div>
        ) : null}
      </div>
      {shown ? (
        <div className="stagger grid grid-cols-4 gap-2">
          {([1, 2, 3, 4] as Rating[]).map((rating) => (
            <button
              key={rating}
              type="button"
              onClick={() => rate(rating)}
              className={cn(
                "transition-ui press flex min-h-11 flex-col items-center rounded-md border bg-surface px-2 py-2 shadow-xs active:bg-selected",
                rating === 1
                  ? "border-line hover:border-danger hover:bg-danger-soft"
                  : rating === 3
                    ? "border-accent hover:bg-accent-soft"
                    : "border-line hover:border-accent hover:bg-accent-soft",
              )}
            >
              <span className="text-base font-medium">{ratingLabels[rating]}</span>
              <span className="text-xs text-ink-3">{previewInterval(card, rating)}</span>
            </button>
          ))}
        </div>
      ) : (
        <Button variant="primary" className="h-11" autoFocus onClick={() => setShown(true)}>
          Show answer
        </Button>
      )}
      <p className="text-center text-xs text-ink-3 max-sm:hidden">
        <Kbd>Space</Kbd> to reveal · <Kbd>1</Kbd>–<Kbd>4</Kbd> to rate
      </p>
    </div>
  );
}
