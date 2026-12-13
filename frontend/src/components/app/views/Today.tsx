"use client";
import { useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  BriefcaseBusiness,
  CalendarClock,
  CircleAlert,
  FileText,
  GraduationCap,
  Layers3,
  NotebookPen,
  Plus,
  Sparkles,
  Target,
  Upload,
} from "lucide-react";
import { dueCards, shiftDate, today, type Task } from "../../workspace/models";
import {
  daysUntil,
  extractTopics,
  overallMastery,
  plural,
  spaceColor,
  topicMastery,
  weekStats,
} from "../../workspace/study";
import { applicationNudges } from "../../workspace/applications";
import {
  courseConcepts,
  courseReadiness,
  evidence,
  masteryFor,
  sessionDoneToday,
  todaysSession,
} from "../../workspace/learning";
import { sampleText, sampleTitle } from "../../workspace/sample";
import { textPdf } from "../../workspace/exports";
import { useApp } from "../state";
import { QuizSetup } from "../quiz";
import { Button, Card, CountUp, Field, Input, Meter, SectionTitle, Skeleton, Tick, cn } from "../ui";
import { Page } from "./docs";

export const dueLabel = (due: string) => {
  const days = daysUntil(due);
  if (days < -1) return `${-days} days overdue`;
  if (days === -1) return "Due yesterday";
  if (days === 0) return "Due today";
  if (days === 1) return "Due tomorrow";
  if (days < 7) return new Date(`${due}T12:00:00`).toLocaleDateString(undefined, { weekday: "long" });
  return new Date(`${due}T12:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short" });
};

function QueueRow({
  icon,
  tone,
  title,
  detail,
  action,
}: {
  icon: ReactNode;
  tone?: "amber" | "accent";
  title: ReactNode;
  detail?: ReactNode;
  action: ReactNode;
}) {
  return (
    <li className="flex min-h-12 items-center gap-3 border-b border-line px-3 py-2 transition-colors duration-150 last:border-b-0 hover:bg-hover">
      <span
        className={cn(
          "flex size-7 shrink-0 items-center justify-center rounded-sm",
          tone === "amber" ? "bg-amber-soft text-amber" : tone === "accent" ? "bg-accent-soft text-accent" : "bg-subtle text-ink-2",
        )}
      >
        {icon}
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-base font-medium">{title}</p>
        {detail && <p className="truncate text-sm text-ink-2">{detail}</p>}
      </div>
      {action}
    </li>
  );
}

export default function Today() {
  const app = useApp();
  const router = useRouter();
  const { data, documents } = app;
  const [quiz, setQuiz] = useState<{ spaceId: string; documentId: string; topic: string } | null>(null);
  const now = today();

  const spaces = useMemo(
    () =>
      data.spaces.map((space, index) => {
        const docs = documents.filter((doc) => space.documentIds.includes(doc.id));
        const quizzes = Object.values(data.quizzes).filter((item) => item.spaceId === space.id);
        const mastery = topicMastery(extractTopics(docs), quizzes);
        const weakest = mastery
          .filter((item) => item.score !== null && item.score < 70)
          .sort((a, b) => (a.score || 0) - (b.score || 0))[0];
        return {
          space,
          color: spaceColor(space, index),
          docs,
          notes: data.notes.filter((note) => note.spaceId === space.id).length,
          due: dueCards(data.cards.filter((card) => card.spaceId === space.id)).length,
          score: overallMastery(quizzes),
          readiness: (() => {
            const concepts = courseConcepts(space, docs);
            return courseReadiness(masteryFor(concepts, evidence(data, space, concepts)));
          })(),
          weakest,
        };
      }),
    [data, documents],
  );
  const open = data.tasks.filter((task) => !task.completed).sort((a, b) => a.due.localeCompare(b.due));
  const urgent = open.filter((task) => task.due <= now);
  const week = open.filter((task) => task.due > now && task.due <= shiftDate(now, 7));
  const exams = spaces
    .filter(({ space }) => space.examDate && daysUntil(space.examDate) >= 0 && daysUntil(space.examDate) <= 30)
    .sort((a, b) => a.space.examDate!.localeCompare(b.space.examDate!));
  const attention = documents.filter((doc) => /fail|error/i.test(doc.status));
  const nudges = useMemo(() => applicationNudges(data.applications || []).slice(0, 3), [data.applications]);
  const session = useMemo(
    () => todaysSession(data, documents),
    [data, documents],
  );
  const sessionSpace = session && data.spaces.find((space) => space.id === session.spaceId);
  const sessionDone = session ? sessionDoneToday(data, session.spaceId) : false;
  const stats = weekStats(data);
  const recents = data.recents
    .map((recent) =>
      recent.kind === "doc"
        ? { recent, doc: documents.find((doc) => doc.id === recent.id) }
        : { recent, note: data.notes.find((note) => note.id === recent.id) },
    )
    .filter((item) => item.doc || item.note)
    .slice(0, 6);

  const complete = (task: Task) => {
    app.update((previous) => ({
      ...previous,
      tasks: previous.tasks.map((item) => (item.id === task.id ? { ...item, completed: true } : item)),
    }));
    app.toast("Marked done.", {
      label: "Undo",
      run: () =>
        app.update((previous) => ({
          ...previous,
          tasks: previous.tasks.map((item) => (item.id === task.id ? { ...item, completed: false } : item)),
        })),
    });
  };

  if (!data.spaces.length && !documents.length)
    return app.loading ? (
      <div role="status" aria-label="Loading" className="animate-fade mx-auto w-full max-w-[1400px] px-4 py-6 sm:px-8">
        <Skeleton className="mb-2 h-3 w-24" />
        <Skeleton className="mb-6 h-7 w-64" />
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
          <div className="flex flex-col gap-6">
            <Skeleton className="h-28 rounded-md" />
            <Skeleton className="h-48 rounded-md" />
            <div className="grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-3">
              <Skeleton className="h-28 rounded-md" />
              <Skeleton className="h-28 rounded-md" />
            </div>
          </div>
          <div className="flex flex-col gap-6">
            <Skeleton className="h-40 rounded-md" />
            <Skeleton className="h-32 rounded-md" />
          </div>
        </div>
      </div>
    ) : (
      <Onboarding />
    );

  const queueEmpty =
    !urgent.length &&
    !nudges.length &&
    !spaces.some((item) => item.due || item.weakest) &&
    !exams.length &&
    !attention.length;

  return (
    <Page
      wide
      eyebrow={new Date().toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" })}
      title="Your study workspace"
      actions={
        <>
          <Button onClick={() => app.setDialog({ type: "task" })}>
            <Plus size={15} />
            Task
          </Button>
          <Button variant="primary" onClick={() => app.setDialog({ type: "upload" })}>
            <Upload size={15} />
            Add source
          </Button>
        </>
      }
    >
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="stagger flex min-w-0 flex-col gap-6">
          {session && sessionSpace && (
            <section className="side flex flex-wrap items-center gap-x-6 gap-y-4 rounded-lg bg-side px-5 py-5 text-ink">
              <div className="min-w-0 flex-1 basis-72">
                <p className="eyebrow">
                  {sessionDone ? "Done for today" : `Today's session · ${session.minutes} min`}
                </p>
                <h2 className="mt-1.5 font-display text-xl">{sessionSpace.name}</h2>
                <p className="mt-1 max-w-[60ch] text-base text-ink-2">
                  {sessionDone ? "You finished a session for this course today. Another one is optional." : session.reason}
                </p>
              </div>
              <Button variant="primary" className="group" onClick={() => router.push(`/session?space=${session.spaceId}`)}>
                {sessionDone ? "Study again" : "Start session"}
                <ArrowRight size={15} className="transition-transform duration-200 ease-out group-hover:translate-x-0.5" />
              </Button>
            </section>
          )}
          <section>
            <SectionTitle>Up next</SectionTitle>
            <Card>
              {queueEmpty ? (
                <div className="flex flex-wrap items-center gap-3 px-4 py-5">
                  <div className="min-w-0 flex-1">
                    <p className="text-base font-medium">Nothing is due.</p>
                    <p className="text-sm text-ink-2">
                      A good moment to read ahead or test yourself on something recent.
                    </p>
                  </div>
                  {data.spaces[0] && (
                    <Button onClick={() => router.push(`/s/${data.spaces[0].id}/practice`)}>
                      <Sparkles size={15} />
                      Practise
                    </Button>
                  )}
                </div>
              ) : (
                <ul>
                  {nudges.map((nudge) => (
                    <QueueRow
                      key={`application:${nudge.applicationId}:${nudge.kind}`}
                      tone="amber"
                      icon={<BriefcaseBusiness size={15} />}
                      title={nudge.text}
                      detail="Application"
                      action={
                        <Button size="sm" onClick={() => router.push(`/applications?open=${nudge.applicationId}`)}>
                          Open
                        </Button>
                      }
                    />
                  ))}
                  {urgent.map((task) => (
                    <QueueRow
                      key={task.id}
                      tone="amber"
                      icon={<CalendarClock size={15} />}
                      title={task.title}
                      detail={
                        <>
                          <span className="font-medium text-amber">{dueLabel(task.due)}</span>
                          {task.spaceId && ` · ${data.spaces.find((space) => space.id === task.spaceId)?.name || ""}`}
                        </>
                      }
                      action={
                        <>
                          {task.documentId && (
                            <Button size="sm" variant="ghost" onClick={() => app.showSource(task.documentId!, task.sourcePage)}>
                              Source
                            </Button>
                          )}
                          <Button size="sm" onClick={() => complete(task)}>
                            Done
                          </Button>
                        </>
                      }
                    />
                  ))}
                  {spaces
                    .filter((item) => item.due)
                    .map(({ space, due, color }) => (
                      <QueueRow
                        key={`cards:${space.id}`}
                        tone="accent"
                        icon={<Layers3 size={15} />}
                        title={`${plural(due, "card")} to review`}
                        detail={
                          <span className="flex items-center gap-1.5">
                            <span className="size-2 rounded-full" style={{ background: color }} />
                            {space.name} · about {Math.max(1, Math.round(due * 0.4))} min
                          </span>
                        }
                        action={
                          <Button size="sm" variant="primary" onClick={() => router.push(`/s/${space.id}/practice#review`)}>
                            Review
                          </Button>
                        }
                      />
                    ))}
                  {exams.map(({ space, score }) => (
                    <QueueRow
                      key={`exam:${space.id}`}
                      tone="amber"
                      icon={<GraduationCap size={15} />}
                      title={`${space.name} exam ${daysUntil(space.examDate!) === 0 ? "is today" : `in ${plural(daysUntil(space.examDate!), "day")}`}`}
                      detail={score === null ? "No practice answers recorded yet" : `Practice accuracy ${score}%`}
                      action={
                        <Button size="sm" onClick={() => router.push(`/s/${space.id}/progress`)}>
                          Progress
                        </Button>
                      }
                    />
                  ))}
                  {spaces
                    .filter((item) => item.weakest)
                    .map(({ space, weakest }) => (
                      <QueueRow
                        key={`weak:${space.id}`}
                        icon={<Target size={15} />}
                        title={`Weak topic: ${weakest!.topic}`}
                        detail={`${space.name} · ${weakest!.score}% over ${plural(weakest!.answered, "answer")}`}
                        action={
                          <Button
                            size="sm"
                            onClick={() =>
                              setQuiz({ spaceId: space.id, documentId: weakest!.documentId, topic: weakest!.topic })
                            }
                          >
                            Practise
                          </Button>
                        }
                      />
                    ))}
                  {attention.map((doc) => (
                    <QueueRow
                      key={`doc:${doc.id}`}
                      icon={<CircleAlert size={15} />}
                      title={doc.title}
                      detail="Reading this file didn't finish"
                      action={
                        <Button size="sm" onClick={() => void app.retryProcessing(doc)}>
                          Retry
                        </Button>
                      }
                    />
                  ))}
                </ul>
              )}
            </Card>
          </section>

          {recents.length > 0 && (
            <section>
              <SectionTitle>Continue</SectionTitle>
              <div className="stagger grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-3">
                {recents.map(({ recent, doc, note }) => (
                  <button
                    key={`${recent.kind}:${recent.id}`}
                    type="button"
                    onClick={() =>
                      doc
                        ? app.openDoc(doc.id, recent.page ?? null)
                        : router.push(`/s/${note!.spaceId}/notes/${note!.id}`)
                    }
                    className="lift flex items-start gap-3 rounded-md border border-line bg-surface p-3 text-left"
                  >
                    <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-sm bg-subtle text-ink-2">
                      {doc ? <FileText size={15} /> : <NotebookPen size={15} />}
                    </span>
                    <span className="min-w-0">
                      <span className="clamp-2 text-base leading-5 font-medium">
                        {doc ? doc.title : note!.title || "Untitled"}
                      </span>
                      <span className="mt-0.5 block truncate text-xs text-ink-3">
                        {doc
                          ? recent.page
                            ? `Page ${recent.page}`
                            : doc.type
                          : data.spaces.find((space) => space.id === note!.spaceId)?.name || "Note"}
                      </span>
                    </span>
                  </button>
                ))}
              </div>
            </section>
          )}

          <section>
            <SectionTitle
              action={
                <Button size="sm" variant="ghost" onClick={() => app.setDialog({ type: "space" })}>
                  <Plus size={14} />
                  New course
                </Button>
              }
            >
              Courses
            </SectionTitle>
            {spaces.length ? (
              <div className="stagger grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-3">
                {spaces.map(({ space, color, docs, notes, due, readiness }) => (
                  <Link
                    key={space.id}
                    href={`/s/${space.id}`}
                    className="lift flex flex-col rounded-md border border-line bg-surface p-4"
                  >
                    <span className="flex items-center gap-2">
                      <span className="size-2.5 shrink-0 rounded-full" style={{ background: color }} />
                      <span className="truncate font-display text-lg">{space.name}</span>
                    </span>
                    <span className="mt-1 text-sm text-ink-2">
                      {plural(docs.length, "source")} · {plural(notes, "note")}
                      {due ? ` · ${due} due` : ""}
                    </span>
                    <span className="mt-4 flex items-center gap-2">
                      <Meter
                        value={readiness.total ? Math.round((readiness.secure / readiness.total) * 100) : 0}
                        className="flex-1"
                      />
                      <span className="shrink-0 text-right text-xs text-ink-3 tabular-nums">
                        {!readiness.total
                          ? "No concepts yet"
                          : readiness.assessed
                            ? `${readiness.secure} of ${readiness.total} secure`
                            : "No practice yet"}
                      </span>
                    </span>
                    {space.examDate && daysUntil(space.examDate) >= 0 && (
                      <span className="mt-2 text-xs font-medium text-amber">
                        Exam in {plural(daysUntil(space.examDate), "day")}
                      </span>
                    )}
                  </Link>
                ))}
              </div>
            ) : (
              <button
                type="button"
                onClick={() => app.setDialog({ type: "space" })}
                className="transition-ui press w-full rounded-md border border-dashed border-line-strong px-4 py-6 text-left hover:border-accent hover:bg-hover"
              >
                <span className="text-base font-medium">Add a course</span>
                <span className="block text-sm text-ink-2">
                  It keeps that course&apos;s sources, notes, cards and practice together.
                </span>
              </button>
            )}
          </section>
        </div>

        <aside className="stagger flex flex-col gap-6">
          <section>
            <SectionTitle
              action={
                <Link href="/planner" className="group flex items-center gap-1 text-sm text-ink-2 transition-colors duration-150 hover:text-ink">
                  Planner <ArrowRight size={13} className="transition-transform duration-200 group-hover:translate-x-0.5" />
                </Link>
              }
            >
              Next 7 days
            </SectionTitle>
            <Card>
              {week.length ? (
                <ul>
                  {week.slice(0, 7).map((task) => (
                    <li key={task.id} className="flex items-center gap-2 border-b border-line px-3 py-2 transition-colors duration-150 last:border-b-0 hover:bg-hover">
                      <Tick
                        label={`Complete ${task.title}`}
                        checked={false}
                        onChange={() => complete(task)}
                      />
                      <span className="min-w-0 flex-1 truncate text-base">{task.title}</span>
                      <span className="shrink-0 text-xs text-ink-3">{dueLabel(task.due)}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="px-3 py-4 text-sm text-ink-2">No deadlines in the next week.</p>
              )}
            </Card>
          </section>
          <section>
            <SectionTitle>Last 7 days</SectionTitle>
            <Card className="divide-y divide-line">
              {[
                ["Questions answered", stats.answered, stats.answered ? `${Math.round((stats.correct / stats.answered) * 100)}% correct` : ""],
                ["Cards reviewed", stats.reviewed, stats.reviewed ? `${Math.round((stats.recalled / stats.reviewed) * 100)}% recalled` : ""],
                ["Notes edited", stats.notes, ""],
              ].map(([label, value, detail]) => (
                <div key={label} className="flex items-baseline gap-2 px-3 py-2.5">
                  <span className="flex-1 text-base text-ink-2">{label}</span>
                  {detail && <span className="text-xs text-ink-3">{detail}</span>}
                  <span className="w-8 text-right text-base font-semibold tabular-nums">
                    <CountUp value={Number(value)} />
                  </span>
                </div>
              ))}
            </Card>
          </section>
        </aside>
      </div>
      <QuizSetup
        open={!!quiz}
        onClose={() => setQuiz(null)}
        spaceId={quiz?.spaceId}
        documentId={quiz?.documentId}
        topic={quiz?.topic}
        onCreated={(id) => quiz && router.push(`/s/${quiz.spaceId}/practice?quiz=${id}`)}
      />
    </Page>
  );
}

function Onboarding() {
  const app = useApp();
  const router = useRouter();
  const [name, setName] = useState(""),
    [busy, setBusy] = useState(false);
  const create = () => {
    if (!name.trim()) return;
    const id = app.createSpace(name);
    router.push(`/s/${id}`);
  };
  const sample = async () => {
    setBusy(true);
    try {
      const bytes = await textPdf(sampleTitle, sampleText);
      const id = app.createSpace("Databases (sample)");
      app.upload([new File([bytes], "relational-databases-sample.pdf", { type: "application/pdf" })], {
        spaceId: id,
        title: sampleTitle,
        category: "Lecture Notes",
      });
      router.push(`/s/${id}`);
    } catch (problem) {
      app.toast(problem instanceof Error ? problem.message : "The sample couldn't be prepared.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="mx-auto flex min-h-full max-w-xl flex-col justify-center px-6 py-10">
      <h1 className="font-display text-xl leading-tight">Set up your first course</h1>
      <p className="mt-2 text-md text-ink-2">
        A space holds one course: its readings, your notes, revision cards and practice. You can add more later.
      </p>
      <form
        className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-end"
        onSubmit={(event) => {
          event.preventDefault();
          create();
        }}
      >
        <div className="flex-1">
          <Field label="Course or subject">
            <Input
              autoFocus
              value={name}
              maxLength={80}
              onChange={(event) => setName(event.target.value)}
              placeholder="Database Systems 2"
            />
          </Field>
        </div>
        <Button type="submit" variant="primary" disabled={!name.trim()}>
          Create space
          <ArrowRight size={15} />
        </Button>
      </form>
      <ol className="mt-8 flex flex-col gap-3 border-t border-line pt-6 text-base">
        {[
          ["Add sources", "Drop lecture slides, readings or past papers anywhere on the page."],
          ["Read and take notes side by side", "Select a passage to highlight it or send it to a note with its page link."],
          ["Practise", "Generate quizzes from a source, review cards on a schedule, and watch weak topics."],
        ].map(([title, body], index) => (
          <li key={title} className="flex gap-3">
            <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-subtle text-xs font-semibold text-ink-2">
              {index + 1}
            </span>
            <span>
              <span className="font-medium">{title}.</span> <span className="text-ink-2">{body}</span>
            </span>
          </li>
        ))}
      </ol>
      <div className="mt-8 flex flex-wrap items-center gap-3">
        <Button busy={busy} onClick={() => void sample()}>
          Try it with a sample lecture
        </Button>
        <span className="text-sm text-ink-3">Adds one short PDF you can delete afterwards.</span>
      </div>
    </div>
  );
}
