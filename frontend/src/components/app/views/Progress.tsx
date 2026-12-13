"use client";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { BookOpen, Target } from "lucide-react";
import {
  activityDays,
  cardStage,
  daysUntil,
  extractTopics,
  overallMastery,
  plural,
  topicMastery,
  weekStats,
} from "../../workspace/study";
import { useApp, useSpace } from "../state";
import { QuizSetup } from "../quiz";
import { Button, Card, Empty, Meter, SectionTitle, Tooltip, cn } from "../ui";

export default function Progress({ spaceId }: { spaceId: string }) {
  const app = useApp();
  const router = useRouter();
  const { space, docs, cards, quizzes } = useSpace(spaceId);
  const [quiz, setQuiz] = useState<{ topic: string; documentId: string } | null>(null);
  const mastery = useMemo(() => topicMastery(extractTopics(docs), quizzes), [docs, quizzes]);
  const overall = overallMastery(quizzes);
  const stats = weekStats(app.data, spaceId);
  const days = useMemo(() => activityDays(app.data, spaceId, 28), [app.data, spaceId]);
  const peak = Math.max(1, ...days.map((day) => day.count));
  const stages = { new: 0, learning: 0, review: 0 };
  cards.forEach((card) => stages[cardStage(card)]++);
  const practised = mastery.filter((item) => item.score !== null);
  const sorted = [...practised.sort((a, b) => (a.score || 0) - (b.score || 0)), ...mastery.filter((item) => item.score === null)];
  const examIn = space?.examDate ? daysUntil(space.examDate) : null;

  if (!docs.length)
    return (
      <Empty icon={<Target size={18} />} title="Progress starts with a source">
        Topics are read from the headings in your sources. Practice results then show which ones need work.
      </Empty>
    );

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
      <section className="min-w-0">
        <SectionTitle>Topics, weakest first</SectionTitle>
        <Card>
          <ul className="divide-y divide-line">
            {sorted.map((item) => (
              <li key={`${item.documentId}:${item.topic}`} className="flex items-center gap-3 px-3 py-2.5">
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline gap-2">
                    <span className="min-w-0 flex-1 truncate text-base font-medium">{item.topic}</span>
                    <span className="shrink-0 text-xs text-ink-3 tabular-nums">
                      {item.score === null
                        ? "Not practised"
                        : `${item.score}% · ${item.correct}/${item.answered} correct`}
                    </span>
                  </div>
                  <Meter
                    value={item.score ?? 0}
                    tone={item.score !== null && item.score < 50 ? "danger" : item.score !== null && item.score < 70 ? "amber" : "accent"}
                    className="mt-1.5"
                  />
                </div>
                <Tooltip label="Open in source">
                  <button
                    type="button"
                    aria-label={`Open ${item.topic} in its source`}
                    onClick={() => app.showSource(item.documentId, item.page)}
                    className="flex size-7 shrink-0 items-center justify-center rounded-sm text-ink-3 hover:bg-hover hover:text-ink"
                  >
                    <BookOpen size={14} />
                  </button>
                </Tooltip>
                <Button size="sm" onClick={() => setQuiz({ topic: item.topic, documentId: item.documentId })}>
                  Practise
                </Button>
              </li>
            ))}
          </ul>
        </Card>
        <p className="mt-2 text-xs text-ink-3">
          Scores come from your recorded quiz answers, with recent answers weighted more. They show where to
          practise; they are not a grade prediction.
        </p>
      </section>

      <aside className="flex flex-col gap-6">
        <section>
          <SectionTitle>Practice accuracy</SectionTitle>
          <Card className="p-4">
            <p className="text-xl font-semibold tabular-nums">{overall === null ? "—" : `${overall}%`}</p>
            <p className="text-sm text-ink-2">
              {overall === null
                ? "Answer a quiz to start measuring."
                : `${plural(practised.length, "topic")} of ${mastery.length} practised`}
            </p>
            {examIn !== null && examIn >= 0 && (
              <p className="mt-3 border-t border-line pt-3 text-sm">
                <span className="font-medium text-amber">Exam in {plural(examIn, "day")}.</span>{" "}
                <span className="text-ink-2">
                  {mastery.length - practised.length
                    ? `${plural(mastery.length - practised.length, "topic")} not practised yet.`
                    : "Every topic has been practised at least once."}
                </span>
              </p>
            )}
          </Card>
        </section>
        <section>
          <SectionTitle>Last 4 weeks</SectionTitle>
          <Card className="p-4">
            <div className="flex h-16 items-end gap-[3px]" role="img" aria-label="Answers and reviews per day over the last 28 days">
              {days.map((day) => (
                <Tooltip
                  key={day.date}
                  side="top"
                  label={`${new Date(`${day.date}T12:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short" })}: ${day.count}`}
                >
                  <span
                    className={cn("flex-1 rounded-[2px]", day.count ? "bg-accent" : "bg-subtle")}
                    style={{ height: day.count ? `${Math.max(12, (day.count / peak) * 100)}%` : 4 }}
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
                  <dd className="text-md font-semibold tabular-nums">{value}</dd>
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
                  <span className="bg-line-strong" style={{ width: `${(stages.new / cards.length) * 100}%` }} />
                  <span className="bg-amber" style={{ width: `${(stages.learning / cards.length) * 100}%` }} />
                  <span className="bg-accent" style={{ width: `${(stages.review / cards.length) * 100}%` }} />
                </div>
                <ul className="mt-3 flex flex-col gap-1 text-sm">
                  {[
                    ["bg-line-strong", "New", stages.new],
                    ["bg-amber", "Learning (under a week apart)", stages.learning],
                    ["bg-accent", "Established", stages.review],
                  ].map(([color, label, value]) => (
                    <li key={label} className="flex items-center gap-2">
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
      <QuizSetup
        open={!!quiz}
        onClose={() => setQuiz(null)}
        spaceId={spaceId}
        topic={quiz?.topic}
        documentId={quiz?.documentId}
        onCreated={(id) => router.push(`/s/${spaceId}/practice?quiz=${id}`)}
      />
    </div>
  );
}
