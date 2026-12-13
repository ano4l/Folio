"use client";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { BookOpen, Target } from "lucide-react";
import { courseReadiness, nextConcept, orderByPrereqs } from "../../workspace/learning";
import { activityDays, cardStage, daysUntil, plural, weekStats } from "../../workspace/study";
import { useApp, useSpace } from "../state";
import { QuizSetup, useCourseConcepts } from "../quiz";
import { Button, Card, CountUp, Empty, SectionTitle, Skeleton, Tooltip, cn } from "../ui";
import ConceptEditor from "./session/ConceptEditor";
import { LevelBadge, RangeBar, masteryOf, moreAnswers, rangeWords } from "./session/shared";

export default function Progress({ spaceId }: { spaceId: string }) {
  const app = useApp();
  const router = useRouter();
  const { space, docs, cards } = useSpace(spaceId);
  const concepts = useCourseConcepts(spaceId);
  const [quiz, setQuiz] = useState<{ topic: string; documentId?: string; conceptId: string } | null>(null),
    [editing, setEditing] = useState(false);
  const mastery = useMemo(
    () => (space ? masteryOf(app.data, space, app.documents) : []),
    [app.data, space, app.documents],
  );
  const ordered = useMemo(() => {
    const byId = new Map(mastery.map((item) => [item.concept.id, item]));
    return orderByPrereqs(mastery.map((item) => item.concept))
      .map((concept) => byId.get(concept.id)!)
      .filter(Boolean);
  }, [mastery]);
  const readiness = courseReadiness(mastery),
    next = nextConcept(mastery);
  const stats = weekStats(app.data, spaceId);
  const days = useMemo(() => activityDays(app.data, spaceId, 28), [app.data, spaceId]);
  const peak = Math.max(1, ...days.map((day) => day.count));
  const stages = { new: 0, learning: 0, review: 0 };
  cards.forEach((card) => stages[cardStage(card)]++);
  const examIn = space?.examDate ? daysUntil(space.examDate) : null;
  if (!space) return null;

  const session = `/session?space=${spaceId}`;
  const empty = !concepts.length;
  const loading = app.loading && !app.documents.length && empty;

  return (
    <div className="stagger flex flex-col gap-6">
      <Card className="p-5">
        {loading ? (
          <div aria-hidden className="flex flex-col gap-2">
            <Skeleton className="h-3 w-24" />
            <Skeleton className="h-5 w-2/3" />
            <Skeleton className="h-3 w-1/2" />
          </div>
        ) : empty ? (
          <>
            <p className="animate-in font-display text-lg">No concepts yet</p>
            <p className="mt-1 text-base text-ink-2">
              {docs.length
                ? "Folio could not read any topics from your documents. Add the concepts yourself below, or suggest them from your sources."
                : "Concepts are read from the headings in your documents. Add a document, or write the concepts yourself below."}
            </p>
          </>
        ) : (
          <>
            <p className="eyebrow">Where you stand</p>
            <p className="mt-1 font-display text-lg">
              <CountUp value={readiness.assessed} /> of {readiness.total} concepts assessed.
              {readiness.assessed ? ` Of those, ${readiness.secure} secure.` : " None has enough evidence yet."}
            </p>
            <p className="mt-1 text-sm text-ink-2">
              A concept is assessed once enough of your answers are recorded. These are estimates, not a grade
              prediction.
            </p>
            {examIn !== null && examIn >= 0 && (
              <p className="mt-2 text-sm font-medium text-amber">
                Exam in {plural(examIn, "day")}.{" "}
                <span className="font-normal text-ink-2">
                  {readiness.total - readiness.assessed
                    ? `${plural(readiness.total - readiness.assessed, "concept")} not assessed yet.`
                    : "Every concept has been assessed."}
                </span>
              </p>
            )}
            <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-line pt-4">
              {next ? (
                <p className="min-w-0 flex-1 text-base">
                  Next to work on: <span className="font-medium">{next.concept.name}</span>
                </p>
              ) : (
                <p className="min-w-0 flex-1 text-base text-ink-2">Every concept is secure. Cards can still use review.</p>
              )}
              <Button variant="primary" onClick={() => router.push(session)}>
                Start a session
              </Button>
              <Button onClick={() => router.push(`${session}&check=1`)}>
                {space.diagnosedAt ? "Retake the 5-minute check" : "Take the 5-minute check"}
              </Button>
            </div>
          </>
        )}
      </Card>

      <div className="stagger grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <section className="min-w-0">
          <SectionTitle
            action={
              <Button size="sm" onClick={() => setEditing((open) => !open)}>
                {editing ? "Close editor" : "Edit concepts"}
              </Button>
            }
          >
            Concepts, foundations first
          </SectionTitle>
          {editing && (
            <div className="mb-4">
              <ConceptEditor
                key={space.concepts?.length ?? "derived"}
                space={space}
                documents={app.documents}
                concepts={concepts}
                onClose={() => setEditing(false)}
              />
            </div>
          )}
          {loading ? (
            <Card className="divide-y divide-line">
              {[0, 1, 2, 3].map((row) => (
                <div key={row} aria-hidden className="flex flex-col gap-2 px-4 py-3">
                  <Skeleton className="h-4" style={{ width: `${55 - row * 8}%` }} />
                  <Skeleton className="h-2 w-1/2" />
                </div>
              ))}
            </Card>
          ) : empty ? (
            <Empty icon={<Target size={18} />} title="Nothing to assess yet">
              Progress is measured per concept, from your quiz answers, card ratings and checks.
            </Empty>
          ) : (
            <Card className="animate-fade overflow-hidden">
              <ul className="divide-y divide-line">
                {ordered.map((item) => {
                  const range = rangeWords(item);
                  return (
                    <li key={item.concept.id} className="flex flex-col gap-1.5 px-4 py-3 transition-colors duration-150 hover:bg-hover">
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                        <span className="min-w-0 flex-1 truncate text-base font-medium" title={item.concept.name}>{item.concept.name}</span>
                        <LevelBadge item={item} />
                        {item.concept.documentId && (
                          <Tooltip label="Open in source">
                            <button
                              type="button"
                              aria-label={`Open ${item.concept.name} in its source`}
                              onClick={() => app.showSource(item.concept.documentId!, item.concept.page ?? null)}
                              className="transition-ui press-sm flex size-9 shrink-0 items-center justify-center rounded-sm text-ink-3 hover:bg-selected hover:text-ink active:bg-selected md:size-7"
                            >
                              <BookOpen size={14} />
                            </button>
                          </Tooltip>
                        )}
                        <Button
                          size="sm"
                          onClick={() =>
                            setQuiz({
                              topic: item.concept.name,
                              documentId: item.concept.documentId,
                              conceptId: item.concept.id,
                            })
                          }
                        >
                          Practise
                        </Button>
                      </div>
                      {range ? (
                        <div className="flex items-center gap-3">
                          <RangeBar low={item.low} high={item.high} className="max-w-xs flex-1" />
                          <span className="text-xs text-ink-2 tabular-nums">Likely {range}</span>
                        </div>
                      ) : (
                        <p className="text-sm text-ink-2">
                          {item.attempts
                            ? `About ${moreAnswers(item)} more ${moreAnswers(item) === 1 ? "answer" : "answers"} needed before a level can be stated.`
                            : "No answers recorded yet."}
                        </p>
                      )}
                      <p className="text-xs text-ink-3">
                        {plural(item.attempts, "answer")} recorded
                        {item.lastAt
                          ? ` · last practised ${new Date(item.lastAt).toLocaleDateString(undefined, { day: "numeric", month: "short" })}`
                          : ""}
                      </p>
                      {item.blockedBy.length > 0 && (
                        <p className="text-xs text-ink-2">
                          Held back by: {item.blockedBy.map((blocker) => blocker.name).join(", ")}. Work on{" "}
                          {item.blockedBy.length === 1 ? "that" : "those"} first.
                        </p>
                      )}
                    </li>
                  );
                })}
              </ul>
            </Card>
          )}
          {!empty && (
            <p className="mt-2 text-xs text-ink-3">
              Each estimate comes from your recorded answers, with recent ones counting more. The bar shows a range
              because a few answers cannot give one exact figure.
            </p>
          )}
        </section>

        <aside className="flex flex-col gap-6">
          <section>
            <SectionTitle>Last 4 weeks</SectionTitle>
            <Card className="p-4">
              <div className="animate-fade flex h-16 items-end gap-[3px]" role="img" aria-label="Answers and reviews per day over the last 28 days">
                {days.map((day, index) => (
                  <Tooltip
                    key={day.date}
                    side="top"
                    label={`${new Date(`${day.date}T12:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short" })}: ${day.count}`}
                  >
                    <span
                      className={cn(
                        "animate-grow-y transition-ui flex-1 rounded-[2px] hover:opacity-70",
                        day.count ? "bg-accent" : "bg-subtle",
                      )}
                      style={{
                        height: day.count ? `${Math.max(12, (day.count / peak) * 100)}%` : 4,
                        animationDelay: `${index * 14}ms`,
                      }}
                    />
                  </Tooltip>
                ))}
              </div>
              <dl className="mt-4 grid grid-cols-3 gap-2 border-t border-line pt-3 text-center">
                {[
                  ["Answers", stats.answered],
                  ["Reviews", stats.reviewed],
                  ["Notes", stats.notes],
                ].map(([label, value]) => (
                  <div key={label}>
                    <dd className="text-md font-semibold tabular-nums">
                      <CountUp value={Number(value)} />
                    </dd>
                    <dt className="text-xs text-ink-3">{label} this week</dt>
                  </div>
                ))}
              </dl>
            </Card>
          </section>
          <section>
            <SectionTitle>Review deck</SectionTitle>
            <Card className="p-4">
              {cards.length ? (
                <>
                  <div className="flex h-2 overflow-hidden rounded-full bg-subtle">
                    <span className="bg-line-strong transition-[width] duration-500 ease-out" style={{ width: `${(stages.new / cards.length) * 100}%` }} />
                    <span className="bg-selected transition-[width] duration-500 ease-out" style={{ width: `${(stages.learning / cards.length) * 100}%` }} />
                    <span className="bg-accent transition-[width] duration-500 ease-out" style={{ width: `${(stages.review / cards.length) * 100}%` }} />
                  </div>
                  <ul className="mt-3 flex flex-col gap-1 text-sm">
                    {[
                      ["bg-line-strong", "New", stages.new],
                      ["bg-selected", "Learning (under a week apart)", stages.learning],
                      ["bg-accent", "Established", stages.review],
                    ].map(([color, label, value]) => (
                      <li key={label} className="flex items-center gap-2 rounded-sm transition-colors duration-150 hover:bg-hover">
                        <span className={cn("size-2 rounded-full", color as string)} />
                        <span className="flex-1 text-ink-2">{label}</span>
                        <span className="tabular-nums">{value}</span>
                      </li>
                    ))}
                  </ul>
                </>
              ) : (
                <p className="text-sm text-ink-2">No cards yet.</p>
              )}
            </Card>
          </section>
        </aside>
      </div>
      <QuizSetup
        open={!!quiz}
        onClose={() => setQuiz(null)}
        spaceId={spaceId}
        topic={quiz?.topic}
        documentId={quiz?.documentId}
        conceptId={quiz?.conceptId}
        onCreated={(id) => router.push(`/s/${spaceId}/practice?quiz=${id}`)}
      />
    </div>
  );
}
