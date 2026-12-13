"use client";
import { useMemo, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  CalendarClock,
  Camera,
  Download,
  FilePlus2,
  Files,
  GraduationCap,
  Headphones,
  Layers3,
  MoreHorizontal,
  NotebookPen,
  PanelRight,
  Pencil,
  Plus,
  Search,
  Target,
  Trash2,
  Upload,
} from "lucide-react";
import { dueCards, today } from "../../workspace/models";
import { daysUntil, plural, spaceColor } from "../../workspace/study";
import { courseConcepts, evidence, masteryFor } from "../../workspace/learning";
import { download, studyMarkdown } from "../../workspace/exports";
import { useApp, useSpace } from "../state";
import {
  Button,
  Card,
  Empty,
  IconButton,
  Input,
  Menu,
  MenuItem,
  MenuLabel,
  MenuSeparator,
  Meter,
  SectionTitle,
  Skeleton,
  SlideTabs,
  cn,
} from "../ui";
import { DocBrowser, DocRow } from "./docs";
import { dueLabel } from "./Today";

const Loading = () => (
  <div role="status" aria-label="Loading" className="animate-fade flex flex-col gap-3">
    <Skeleton className="h-8 w-48" />
    <Skeleton className="h-24 w-full rounded-md" />
    <Skeleton className="h-24 w-full rounded-md" />
  </div>
);
const Practice = dynamic(() => import("./Practice"), { ssr: false, loading: Loading });
const Progress = dynamic(() => import("./Progress"), { ssr: false, loading: Loading });

const Course = dynamic(() => import("./Course"), { ssr: false, loading: Loading });

const Papers = dynamic(() => import("./Papers"), { ssr: false, loading: Loading });

const TABS = ["overview", "library", "notes", "practice", "papers", "progress", "class"] as const;
type Tab = (typeof TABS)[number];

export default function SpaceView() {
  const params = useParams<{ spaceId: string; tab?: string }>();
  const router = useRouter();
  const app = useApp();
  const { space, index, docs, notes, cards } = useSpace(params.spaceId);
  const tab: Tab = (TABS as readonly string[]).includes(params.tab || "") ? (params.tab as Tab) : "overview";

  if (!space)
    return (
      <div className="flex h-full items-center justify-center p-6">
        <Empty title="This course doesn't exist" action={<Button onClick={() => router.push("/today")}>Go to Today</Button>}>
          It may have been deleted on another device.
        </Empty>
      </div>
    );
  const base = `/s/${space.id}`;
  const due = dueCards(cards).length;
  const examIn = space.examDate ? daysUntil(space.examDate) : null;
  const newNote = () => router.push(`${base}/notes/${app.createNote(space.id)}`);
  const unfiled = app.documents.filter((doc) => !space.documentIds.includes(doc.id));

  return (
    <div className="mx-auto w-full max-w-[1400px] px-4 pt-6 pb-10 sm:px-8">
      <header className="animate-in flex flex-wrap items-start gap-3">
        {/* On a phone the title takes the full row and the actions wrap below it. */}
        <div className="min-w-0 flex-1 basis-full sm:basis-0">
          <h1 className="flex items-center gap-2.5 font-display text-xl leading-tight">
            <span className="size-3 shrink-0 rounded-full transition-colors duration-300" style={{ background: spaceColor(space, index) }} />
            <span className="truncate">{space.name}</span>
          </h1>
          <p className="mt-1 flex flex-wrap items-center gap-x-2 text-base text-ink-2">
            <span>
              {plural(docs.length, "source")} · {plural(notes.length, "note")} · {plural(cards.length, "card")}
            </span>
            <button
              type="button"
              onClick={() => app.setDialog({ type: "exam", space })}
              className={cn(
                "transition-ui press inline-flex items-center gap-1 rounded-full px-2 text-sm",
                examIn !== null && examIn >= 0 ? "bg-amber-soft font-medium text-amber" : "text-ink-3 hover:text-ink",
              )}
            >
              <GraduationCap size={13} />
              {examIn === null
                ? "Set exam date"
                : examIn < 0
                  ? "Exam passed"
                  : examIn === 0
                    ? "Exam today"
                    : `Exam in ${plural(examIn, "day")}`}
            </button>
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button onClick={newNote}>
            <NotebookPen size={15} />
            New note
          </Button>
          <Button onClick={() => app.setDialog({ type: "board", spaceId: space.id })}>
            <Camera size={15} />
            Board photo
          </Button>
          <Button variant="primary" onClick={() => app.setDialog({ type: "upload", spaceId: space.id })}>
            <Upload size={15} />
            Add source
          </Button>
          <Menu
            trigger={
              <IconButton label="Course options" size="md" className="border border-line-strong">
                <MoreHorizontal size={16} />
              </IconButton>
            }
          >
            <MenuItem icon={<Pencil size={15} />} onSelect={() => app.setDialog({ type: "space", space })}>
              Rename or recolour
            </MenuItem>
            <MenuItem icon={<GraduationCap size={15} />} onSelect={() => app.setDialog({ type: "exam", space })}>
              Exam date and revision plan
            </MenuItem>
            <MenuItem icon={<Headphones size={15} />} onSelect={() => router.push(`/listen?space=${space.id}`)}>
              Listen to this course
            </MenuItem>
            <MenuItem
              icon={<Download size={15} />}
              disabled={!notes.length && !cards.length}
              onSelect={() =>
                download(
                  new Blob([studyMarkdown(space.name, notes, cards)], { type: "text/markdown" }),
                  `${space.name} notes.md`,
                )
              }
            >
              Export notes and cards
            </MenuItem>
            <MenuSeparator />
            <MenuItem danger icon={<Trash2 size={15} />} onSelect={() => app.setDialog({ type: "delete-space", space })}>
              Delete course
            </MenuItem>
          </Menu>
        </div>
      </header>

      <SlideTabs<Tab>
        label="Course sections"
        className="mt-4 mb-5"
        active={tab}
        items={TABS.map((item) => ({
          key: item,
          href: item === "overview" ? base : `${base}/${item}`,
          label: <span className="capitalize">{item}</span>,
          badge:
            item === "practice" && due > 0 ? (
              <span className="rounded-full bg-accent-soft px-1.5 text-xs font-medium text-accent tabular-nums">{due}</span>
            ) : undefined,
        }))}
      />

      <div key={tab} className="animate-in">

      {tab === "overview" && <Overview spaceId={space.id} newNote={newNote} />}
      {tab === "library" && (
        <div>
          {unfiled.length > 0 && (
            <div className="mb-3 flex justify-end">
              <Menu
                trigger={
                  <Button size="sm">
                    <FilePlus2 size={14} />
                    Add from library
                  </Button>
                }
              >
                <MenuLabel>Not in this course yet</MenuLabel>
                <div className="scroll-area max-h-72 max-w-80">
                  {unfiled.slice(0, 40).map((doc) => (
                    <MenuItem key={doc.id} onSelect={() => app.fileToSpace(doc.id, space.id)}>
                      {doc.title}
                    </MenuItem>
                  ))}
                </div>
              </Menu>
            </div>
          )}
          <DocBrowser
            docs={docs}
            storageKey="space"
            empty={
              <Empty
                icon={<Files size={18} />}
                title="No sources in this course yet"
                action={
                  <Button variant="primary" onClick={() => app.setDialog({ type: "upload", spaceId: space.id })}>
                    <Upload size={15} />
                    Add a source
                  </Button>
                }
              >
                Add lecture slides, readings and past papers. Drop files anywhere on this page, or drag a document
                from the library onto this space in the sidebar.
              </Empty>
            }
          />
        </div>
      )}
      {tab === "notes" && <Notes spaceId={space.id} newNote={newNote} />}
      {tab === "practice" && <Practice spaceId={space.id} />}
      {tab === "papers" && <Papers spaceId={space.id} />}
      {tab === "progress" && <Progress spaceId={space.id} />}
      {tab === "class" && <Course spaceId={space.id} />}
      </div>
    </div>
  );
}

function Overview({ spaceId, newNote }: { spaceId: string; newNote: () => void }) {
  const app = useApp();
  const router = useRouter();
  const { space, docs, notes, cards, quizzes } = useSpace(spaceId);
  const base = `/s/${spaceId}`;
  const due = dueCards(cards).length;
  const mastery = useMemo(() => {
    if (!space) return [];
    const concepts = courseConcepts(space, docs);
    return masteryFor(concepts, evidence(app.data, space, concepts));
  }, [app.data, space, docs]);
  const weakest = mastery
    .filter((item) => item.level === "weak")
    .sort((a, b) => (a.mean ?? 0) - (b.mean ?? 0))[0];
  const tasks = app.data.tasks
    .filter(
      (task) =>
        !task.completed &&
        (task.spaceId === spaceId || (task.documentId && space?.documentIds.includes(task.documentId))),
    )
    .sort((a, b) => a.due.localeCompare(b.due));
  const recentNotes = notes
    .slice()
    .sort((a, b) => (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt))
    .slice(0, 4);

  if (!docs.length && !notes.length)
    return (
      <Empty
        icon={<Files size={18} />}
        title="Start by adding what you're studying from"
        action={
          <>
            <Button variant="primary" onClick={() => app.setDialog({ type: "upload", spaceId })}>
              <Upload size={15} />
              Add a source
            </Button>
            <Button onClick={() => app.setDialog({ type: "board", spaceId })}>
              <Camera size={15} />
              Add a board photo
            </Button>
            <Button onClick={newNote}>
              <NotebookPen size={15} />
              Write a note
            </Button>
          </>
        }
      >
        Lecture slides, a course outline, readings or a past paper. Folio reads them so you can search, quote, ask
        questions and generate practice. Photos of the board become notes.
      </Empty>
    );

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="stagger flex min-w-0 flex-col gap-6">
        <section>
          <SectionTitle>Next up</SectionTitle>
          <Card>
            <ul className="divide-y divide-line">
              <li className="flex items-center gap-3 px-3 py-2.5 transition-colors duration-150 hover:bg-hover">
                <span className="flex size-7 items-center justify-center rounded-sm bg-accent-soft text-accent">
                  <Layers3 size={15} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-base font-medium">
                    {due ? `${plural(due, "card")} due for review` : cards.length ? "No cards due" : "No revision cards yet"}
                  </p>
                  <p className="text-sm text-ink-2">
                    {cards.length
                      ? "Cards come back just before you'd forget them."
                      : "Save quiz questions or passages as cards to build a deck."}
                  </p>
                </div>
                <Button size="sm" variant={due ? "primary" : "secondary"} onClick={() => router.push(`${base}/practice${due ? "#review" : ""}`)}>
                  {due ? "Review" : "Practice"}
                </Button>
              </li>
              {weakest && (
                <li className="flex items-center gap-3 px-3 py-2.5 transition-colors duration-150 hover:bg-hover">
                  <span className="flex size-7 items-center justify-center rounded-sm bg-subtle text-ink-2">
                    <Target size={15} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-base font-medium">Weakest so far: {weakest.concept.name}</p>
                    <p className="text-sm text-ink-2">From {plural(weakest.attempts, "answer")}</p>
                  </div>
                  <Button size="sm" onClick={() => router.push(`/session?space=${spaceId}`)}>
                    Start a session
                  </Button>
                </li>
              )}
              {tasks.slice(0, 3).map((task) => (
                <li key={task.id} className="flex items-center gap-3 px-3 py-2.5 transition-colors duration-150 hover:bg-hover">
                  <span
                    className={cn(
                      "flex size-7 items-center justify-center rounded-sm",
                      task.due <= today() ? "bg-amber-soft text-amber" : "bg-subtle text-ink-2",
                    )}
                  >
                    <CalendarClock size={15} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-base font-medium">{task.title}</p>
                    <p className={cn("text-sm", task.due <= today() ? "font-medium text-amber" : "text-ink-2")}>
                      {dueLabel(task.due)}
                    </p>
                  </div>
                  <Button size="sm" variant="ghost" onClick={() => app.setDialog({ type: "task", task })}>
                    Edit
                  </Button>
                </li>
              ))}
            </ul>
          </Card>
        </section>

        <section>
          <SectionTitle
            action={
              <Link href={`${base}/library`} className="text-sm text-ink-2 transition-colors duration-150 hover:text-ink">
                All sources
              </Link>
            }
          >
            Sources
          </SectionTitle>
          {docs.length ? (
            <ul className="rounded-md border border-line bg-surface">
              {docs.slice(0, 6).map((doc) => (
                <DocRow key={doc.id} doc={doc} compact />
              ))}
            </ul>
          ) : (
            <button
              type="button"
              onClick={() => app.setDialog({ type: "upload", spaceId })}
              className="transition-ui press w-full rounded-md border border-dashed border-line-strong px-4 py-5 text-left text-sm text-ink-2 hover:border-accent hover:bg-hover"
            >
              <span className="font-medium text-ink">Add a source</span> to search it, quote it and practise from it.
            </button>
          )}
        </section>
      </div>

      <aside className="stagger flex flex-col gap-6">
        <section>
          <SectionTitle
            action={
              <IconButton label="New note" onClick={newNote}>
                <Plus size={15} />
              </IconButton>
            }
          >
            Recent notes
          </SectionTitle>
          {recentNotes.length ? (
            <Card className="divide-y divide-line">
              {recentNotes.map((note) => (
                <div key={note.id} className="group flex items-start gap-1 px-3 py-2.5 transition-colors duration-150 hover:bg-hover">
                  <Link href={`${base}/notes/${note.id}`} className="min-w-0 flex-1">
                    <p className="truncate text-base font-medium transition-colors duration-150 group-hover:text-accent">{note.title || "Untitled"}</p>
                    <p className="clamp-2 text-sm text-ink-2">{preview(note.text) || "Empty note"}</p>
                  </Link>
                  <IconButton
                    label="Open beside"
                    className="opacity-0 transition-opacity duration-150 group-focus-within:opacity-100 group-hover:opacity-100 max-md:opacity-100"
                    onClick={() => app.setPeek({ kind: "note", id: note.id })}
                  >
                    <PanelRight size={14} />
                  </IconButton>
                </div>
              ))}
            </Card>
          ) : (
            <p className="rounded-md border border-dashed border-line-strong px-3 py-4 text-sm text-ink-2">
              Notes you write for this course appear here.
            </p>
          )}
        </section>
        <section>
          <SectionTitle
            action={
              <Link href={`${base}/progress`} className="text-sm text-ink-2 transition-colors duration-150 hover:text-ink">
                Progress
              </Link>
            }
          >
            Concepts
          </SectionTitle>
          {mastery.length ? (
            <Card className="divide-y divide-line">
              {mastery.slice(0, 6).map((item) => (
                <div key={item.concept.id} className="flex items-baseline gap-2 px-3 py-2.5 transition-colors duration-150 hover:bg-hover">
                  <span className="min-w-0 flex-1 truncate text-base">{item.concept.name}</span>
                  <span
                    className={cn(
                      "shrink-0 text-xs",
                      item.level === "weak" ? "font-medium text-amber" : item.level === "secure" ? "font-medium text-success" : "text-ink-3",
                    )}
                  >
                    {item.level === "unknown"
                      ? "Not enough evidence yet"
                      : item.level === "weak"
                        ? "Weak"
                        : item.level === "secure"
                          ? "Secure"
                          : "Developing"}
                  </span>
                </div>
              ))}
            </Card>
          ) : (
            <p className="rounded-md border border-dashed border-line-strong px-3 py-4 text-sm text-ink-2">
              Concepts are read from the headings in your sources. Edit them under Progress.
            </p>
          )}
        </section>
      </aside>
    </div>
  );
}

const preview = (text: string) =>
  text
    .replace(/[#>*_`[\]]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 220);

function Notes({ spaceId, newNote }: { spaceId: string; newNote: () => void }) {
  const app = useApp();
  const { notes } = useSpace(spaceId);
  const [query, setQuery] = useState("");
  const shown = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return notes
      .filter((note) => !needle || note.title.toLowerCase().includes(needle) || note.text.toLowerCase().includes(needle))
      .sort((a, b) => (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt));
  }, [notes, query]);

  if (!notes.length)
    return (
      <Empty
        icon={<NotebookPen size={18} />}
        title="No notes yet"
        action={
          <>
            <Button variant="primary" onClick={newNote}>
              <Plus size={15} />
              New note
            </Button>
            <Button onClick={() => app.setDialog({ type: "board", spaceId })}>
              <Camera size={15} />
              From a board photo
            </Button>
          </>
        }
      >
        Write in blocks, start from a lecture or Cornell template, and pull passages in from your sources with
        their page links. Or photograph the board and let Folio draft the note.
      </Empty>
    );
  return (
    <div>
      <div className="mb-3 flex items-center gap-2">
        <div className="relative flex-1 sm:max-w-xs">
          <Search size={14} className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-ink-3" />
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search notes"
            aria-label="Search notes"
            className="h-8 pl-8 text-sm"
          />
        </div>
        <span className="flex-1" />
        <Button size="sm" onClick={() => app.setDialog({ type: "board", spaceId })}>
          <Camera size={14} />
          <span className="max-sm:hidden">From a board photo</span>
          <span className="sm:hidden">Photo</span>
        </Button>
        <Button size="sm" variant="primary" onClick={newNote}>
          <Plus size={14} />
          New note
        </Button>
      </div>
      {shown.length ? (
        <div className="animate-fade grid grid-cols-[repeat(auto-fill,minmax(250px,1fr))] gap-3">
          {shown.map((note) => (
            <article
              key={note.id}
              className="group lift relative flex h-40 flex-col rounded-md border border-line bg-surface p-3.5"
            >
              <Link href={`/s/${spaceId}/notes/${note.id}`} className="flex min-h-0 flex-1 flex-col">
                <h3 className="truncate text-base font-semibold">{note.title || "Untitled"}</h3>
                <p className="clamp-3 mt-1 text-sm leading-5 text-ink-2">{preview(note.text) || "Empty note"}</p>
                <span className="mt-auto truncate pt-2 text-xs text-ink-3">
                  {new Date(note.updatedAt || note.createdAt).toLocaleDateString(undefined, { day: "numeric", month: "short" })}
                  {note.origin === "board" ? " · From a board photo" : note.documentId ? ` · ${note.documentTitle}` : ""}
                </span>
              </Link>
              <IconButton
                label="Open beside"
                className="absolute top-2 right-2 border border-line bg-surface opacity-0 transition-opacity duration-150 group-focus-within:opacity-100 group-hover:opacity-100 max-md:opacity-100"
                onClick={() => app.setPeek({ kind: "note", id: note.id })}
              >
                <PanelRight size={14} />
              </IconButton>
            </article>
          ))}
        </div>
      ) : (
        <p className="rounded-md border border-dashed border-line-strong px-4 py-8 text-center text-sm text-ink-2">
          No notes match that search.
        </p>
      )}
    </div>
  );
}
