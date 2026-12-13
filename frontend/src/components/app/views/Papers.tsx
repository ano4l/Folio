"use client";
import { useMemo, useState } from "react";
import { courseConcepts, matchConcept } from "../../workspace/learning";
import { newId, type Paper, type PaperQuestion, type VaultDocument } from "../../workspace/models";
import {
  documentPages,
  findMemo,
  isMemo,
  isPaper,
  paperMeta,
  parseManualQuestions,
  scorePaper,
  splitPaper,
  type Sitting as SittingPaper,
} from "../../workspace/papers";
import { useApp } from "../state";
import { Badge, Button, Card, Confirm, Empty, Field, Input, Notice, Segmented, Select, Textarea } from "../ui";
import { Review, resultLine } from "./papers/Review";
import { Sitting } from "./papers/Sitting";
import { fmtDuration, plural } from "./papers/shared";

type View =
  | { kind: "list" }
  | { kind: "setup"; documentId: string }
  | { kind: "sit"; paperId: string }
  | { kind: "review"; paperId: string };

type Analysis = {
  document: VaultDocument;
  questions: PaperQuestion[];
  minutes: number | null;
  marks: number | null;
  memo: VaultDocument | null;
};

export function Papers({ spaceId }: { spaceId: string }) {
  const app = useApp();
  const { data, documents, update, setDialog } = app;
  const space = data.spaces.find((item) => item.id === spaceId);
  const [view, setView] = useState<View>({ kind: "list" }),
    [removing, setRemoving] = useState<Paper | null>(null);

  const courseDocs = useMemo(
    () => (space ? documents.filter((item) => space.documentIds.includes(item.id)) : []),
    [documents, space],
  );
  const analyses = useMemo<Analysis[]>(
    () =>
      courseDocs.filter(isPaper).map((document) => {
        const pages = documentPages(document);
        const meta = paperMeta(pages);
        return {
          document,
          questions: splitPaper(pages),
          minutes: meta.minutes,
          marks: meta.marks,
          memo: findMemo(document, courseDocs),
        };
      }),
    [courseDocs],
  );
  const sittings = useMemo(
    () =>
      data.papers
        .filter((item) => item.spaceId === spaceId)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [data.papers, spaceId],
  );

  if (!space) return <Notice tone="amber">This course could not be found.</Notice>;

  if (view.kind === "sit")
    return <Sitting paperId={view.paperId} onFinish={() => setView({ kind: "review", paperId: view.paperId })} onExit={() => setView({ kind: "list" })} />;
  if (view.kind === "review") return <Review paperId={view.paperId} onBack={() => setView({ kind: "list" })} />;
  if (view.kind === "setup") {
    const analysis = analyses.find((item) => item.document.id === view.documentId);
    if (analysis)
      return (
        <Setup
          spaceId={spaceId}
          analysis={analysis}
          courseDocs={courseDocs}
          onCancel={() => setView({ kind: "list" })}
          onStart={(paper) => {
            update((state) => ({ ...state, papers: [...state.papers, paper] }));
            setView({ kind: "sit", paperId: paper.id });
          }}
        />
      );
  }

  const known = new Set(analyses.map((item) => item.document.id));
  const orphans = sittings.filter((item) => !known.has(item.documentId));

  const sittingRow = (paper: Paper) => {
    const score = scorePaper(paper);
    const finished = !!paper.finishedAt;
    return (
      <li key={paper.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 transition-colors duration-150 hover:bg-hover">
        <div className="min-w-0 flex-1">
          <p className="text-base">
            <span className="font-mono text-xs text-ink-3">
              {new Date(paper.createdAt).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}
            </span>{" "}
            {finished ? "Finished" : "In progress"}
          </p>
          <p className="text-sm text-ink-2">
            {finished
              ? resultLine(score)
              : `${score.answered} of ${plural(score.total, "question")} answered. Time spent ${fmtDuration((paper as SittingPaper).elapsed || 0)}.`}
          </p>
        </div>
        <Button
          size="sm"
          variant={finished ? "secondary" : "primary"}
          onClick={() => setView({ kind: finished ? "review" : "sit", paperId: paper.id })}
        >
          {finished ? "Review" : "Resume"}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setRemoving(paper)}>
          Delete
        </Button>
      </li>
    );
  };

  return (
    <div className="stagger space-y-4">
      <div>
        <p className="eyebrow">Past papers</p>
        <p className="mt-1 max-w-2xl text-base text-ink-2">
          Sit a past paper under the clock. Answers are marked only against a memo or by you; without a memo you get
          feedback, which is not a mark.
        </p>
      </div>

      {analyses.length === 0 && orphans.length === 0 && (
        <Empty
          title="No past papers in this course"
          action={
            <Button variant="primary" onClick={() => setDialog({ type: "upload", spaceId })}>
              Upload a past paper
            </Button>
          }
        >
          Upload a past paper into this course, and its memo if there is one. Papers are found by their category or
          title.
        </Empty>
      )}

      {analyses.map((analysis) => {
        const own = sittings.filter((item) => item.documentId === analysis.document.id);
        const total = analysis.marks ?? (analysis.questions.some((item) => item.marks !== null)
          ? analysis.questions.reduce((sum, item) => sum + (item.marks || 0), 0)
          : null);
        return (
          <Card key={analysis.document.id} className="overflow-hidden transition-shadow duration-200 hover:shadow-raise">
            <div className="flex flex-wrap items-start gap-3 p-4">
              <div className="min-w-0 flex-1 space-y-2">
                <h3 className="text-md font-medium tracking-[-0.01em]">{analysis.document.title}</h3>
                <div className="flex flex-wrap gap-1.5">
                  {analysis.questions.length ? (
                    <Badge>{plural(analysis.questions.length, "question")}</Badge>
                  ) : (
                    <Badge tone="amber">Questions not found</Badge>
                  )}
                  {total !== null && <Badge>{plural(total, "mark")}</Badge>}
                  {analysis.minutes !== null && <Badge>{analysis.minutes} min allowed</Badge>}
                  {analysis.memo ? (
                    <Badge tone="accent">Memo: {analysis.memo.title}</Badge>
                  ) : (
                    <Badge>No memo found</Badge>
                  )}
                </div>
                {!analysis.questions.length && (
                  <p className="text-sm text-ink-2">
                    The questions could not be told apart reliably in this paper. You can type the question numbers and
                    marks yourself, or answer it as one block.
                  </p>
                )}
              </div>
              <Button variant="primary" onClick={() => setView({ kind: "setup", documentId: analysis.document.id })}>
                Sit this paper
              </Button>
            </div>
            {own.length > 0 && <ul className="divide-y divide-line border-t border-line">{own.map(sittingRow)}</ul>}
          </Card>
        );
      })}

      {orphans.length > 0 && (
        <Card>
          <p className="eyebrow px-3 pt-3">Sittings of papers no longer in this course</p>
          <ul className="divide-y divide-line">{orphans.map(sittingRow)}</ul>
        </Card>
      )}

      <Confirm
        open={!!removing}
        onClose={() => setRemoving(null)}
        title="Delete this sitting?"
        action="Delete sitting"
        onConfirm={() => {
          const id = removing?.id;
          setRemoving(null);
          if (id) update((state) => ({ ...state, papers: state.papers.filter((item) => item.id !== id) }));
        }}
      >
        Your answers, marks and feedback for this sitting will be removed. Evidence it already added to your progress
        stays.
      </Confirm>
    </div>
  );
}

function Setup({
  spaceId,
  analysis,
  courseDocs,
  onCancel,
  onStart,
}: {
  spaceId: string;
  analysis: Analysis;
  courseDocs: VaultDocument[];
  onCancel: () => void;
  onStart: (paper: Paper) => void;
}) {
  const { data } = useApp();
  const space = data.spaces.find((item) => item.id === spaceId);
  const { document, questions: found } = analysis;
  const [timed, setTimed] = useState<"timed" | "untimed">(analysis.minutes ? "timed" : "untimed"),
    [minutes, setMinutes] = useState(analysis.minutes ? String(analysis.minutes) : ""),
    [scope, setScope] = useState<"all" | "some">("all"),
    [chosen, setChosen] = useState<Set<string>>(new Set()),
    [memoId, setMemoId] = useState(analysis.memo?.id || ""),
    [manual, setManual] = useState<"typed" | "block">("typed"),
    [typed, setTyped] = useState("");

  const manualQuestions = useMemo(() => parseManualQuestions(typed), [typed]);
  const block: PaperQuestion = {
    id: "all",
    label: "Whole paper",
    text: "Answer the whole paper here. Use Open the paper to read the questions. You will get feedback on the block as a whole.",
    marks: analysis.marks,
    page: null,
  };
  const questions =
    found.length === 0
      ? manual === "typed"
        ? manualQuestions
        : [block]
      : scope === "all"
        ? found
        : found.filter((item) => chosen.has(item.id));
  const minutesValue = Math.round(Number(minutes));
  const ready = questions.length > 0 && (timed === "untimed" || (Number.isFinite(minutesValue) && minutesValue >= 1));

  const memos = courseDocs.filter((item) => item.id !== document.id && isMemo(item));
  const others = courseDocs.filter((item) => item.id !== document.id && !isMemo(item) && !isPaper(item));

  const start = () => {
    const concepts = space ? courseConcepts(space, courseDocs) : [];
    const now = new Date().toISOString();
    const paper = {
      id: newId(),
      spaceId,
      documentId: document.id,
      ...(memoId ? { memoDocumentId: memoId } : {}),
      title: document.title,
      questions: questions.map((item) => {
        const concept = matchConcept(concepts, item.text);
        return { ...item, ...(concept ? { conceptId: concept.id } : {}) };
      }),
      createdAt: now,
      ...(timed === "timed" ? { minutes: minutesValue } : {}),
      startedAt: now,
      elapsed: 0,
    } as SittingPaper;
    onStart(paper);
  };

  return (
    <div className="stagger max-w-2xl space-y-5">
      <div>
        <p className="eyebrow">Set up a sitting</p>
        <h2 className="font-display text-xl">{document.title}</h2>
      </div>

      <Field label="Time" hint={analysis.minutes ? `The paper allows ${analysis.minutes} minutes.` : "The paper does not state a time allowed in its text."}>
        <div className="flex flex-wrap items-center gap-3">
          <Segmented
            label="Timed or untimed"
            value={timed}
            onChange={setTimed}
            options={[
              { value: "timed", label: "Timed" },
              { value: "untimed", label: "Untimed" },
            ]}
          />
          {timed === "timed" && (
            <span className="animate-pop flex items-center gap-2 text-sm text-ink-2">
              <Input
                type="number"
                min={1}
                value={minutes}
                onChange={(event) => setMinutes(event.target.value)}
                aria-label="Minutes"
                className="h-9 w-24 font-mono"
              />
              minutes
            </span>
          )}
        </div>
      </Field>

      {found.length > 0 ? (
        <div className="space-y-2">
          <p className="text-sm font-medium text-ink-2">Questions</p>
          <Segmented
            label="Which questions"
            value={scope}
            onChange={setScope}
            options={[
              { value: "all", label: `Whole paper (${found.length})` },
              { value: "some", label: "Choose questions" },
            ]}
          />
          {scope === "some" && (
            <ul className="animate-in max-h-64 divide-y divide-line overflow-auto rounded-md border border-line bg-surface">
              {found.map((item) => (
                <li key={item.id}>
                  <label className="flex min-h-9 cursor-pointer items-start gap-2 px-3 py-1.5 text-sm transition-colors duration-150 hover:bg-hover active:bg-selected">
                    <input
                      type="checkbox"
                      className="mt-1 accent-accent"
                      checked={chosen.has(item.id)}
                      onChange={(event) =>
                        setChosen((current) => {
                          const next = new Set(current);
                          if (event.target.checked) next.add(item.id);
                          else next.delete(item.id);
                          return next;
                        })
                      }
                    />
                    <span className="font-mono text-xs text-ink-3">{item.label}</span>
                    <span className="min-w-0 flex-1 truncate">{item.text.slice(0, 90)}</span>
                    {item.marks !== null && <span className="font-mono text-xs text-ink-3">{item.marks}</span>}
                  </label>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : (
        <div className="animate-in space-y-2">
          <Notice tone="amber">
            The questions could not be told apart reliably in this paper, so none are listed. Choose how to sit it.
          </Notice>
          <Segmented
            label="Manual mode"
            value={manual}
            onChange={setManual}
            options={[
              { value: "typed", label: "Type the question numbers" },
              { value: "block", label: "Answer as one block" },
            ]}
          />
          {manual === "typed" ? (
            <Field label="One question per line, with its marks" hint="For example: 1.1 4, then 1.2 6, then 2 10. Marks are optional.">
              <Textarea rows={6} value={typed} onChange={(event) => setTyped(event.target.value)} className="font-mono" />
            </Field>
          ) : (
            <p className="text-sm text-ink-2">
              You will write one answer for the whole paper and get feedback on it. Individual questions cannot be given marks.
            </p>
          )}
        </div>
      )}

      <Field
        label="Memo to mark against"
        hint={
          memoId
            ? analysis.memo && memoId === analysis.memo.id
              ? "Chosen automatically from the titles. Change it if it is wrong."
              : "Answers are checked against this document."
            : "Without a memo you get feedback, not marks. You can still mark your own answers."
        }
      >
        <Select value={memoId} onChange={(event) => setMemoId(event.target.value)} className="w-full">
          <option value="">No memo</option>
          {memos.length > 0 && (
            <optgroup label="Memos in this course">
              {memos.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.title}
                </option>
              ))}
            </optgroup>
          )}
          {others.length > 0 && (
            <optgroup label="Other documents">
              {others.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.title}
                </option>
              ))}
            </optgroup>
          )}
        </Select>
      </Field>

      <div className="flex gap-2">
        <Button variant="primary" disabled={!ready} onClick={start}>
          Start sitting
        </Button>
        <Button onClick={onCancel}>Cancel</Button>
      </div>
      {!ready && (
        <p className="text-sm text-ink-3">
          {questions.length === 0 ? "Choose at least one question." : "Enter the minutes allowed, or choose untimed."}
        </p>
      )}
    </div>
  );
}

export default Papers;
