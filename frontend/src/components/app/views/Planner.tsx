"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import {
  BookOpen,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Download,
  GraduationCap,
  MoreHorizontal,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import { dateValue, shiftDate, today, type Task } from "../../workspace/models";
import { calendarExport, download } from "../../workspace/exports";
import { spaceColor } from "../../workspace/study";
import { applicationDates } from "../../workspace/applications";
import { useApp } from "../state";
import {
  Badge,
  Button,
  Collapse,
  Empty,
  IconButton,
  Menu,
  MenuItem,
  MenuSeparator,
  Segmented,
  Select,
  Tick,
  cn,
} from "../ui";
import { Page } from "./docs";
import { dueLabel } from "./Today";

type View = "list" | "calendar";

export default function Planner() {
  const app = useApp();
  const { data } = app;
  const [view, setView] = useState<View>("list"),
    [spaceId, setSpaceId] = useState(""),
    [showDone, setShowDone] = useState(false),
    [month, setMonth] = useState(() => today().slice(0, 7));
  const now = today();
  const spaceOf = (task: Task) =>
    data.spaces.find(
      (space) => space.id === task.spaceId || (!!task.documentId && space.documentIds.includes(task.documentId)),
    );
  const tasks = useMemo(
    () =>
      data.tasks
        .filter((task) => {
          if (!spaceId) return true;
          const space = data.spaces.find(
            (item) => item.id === task.spaceId || (!!task.documentId && item.documentIds.includes(task.documentId)),
          );
          return space?.id === spaceId;
        })
        .sort((a, b) => a.due.localeCompare(b.due)),
    [data.tasks, data.spaces, spaceId],
  );
  // Application dates are read-only entries; they never become Task records.
  const appDates = useMemo(() => (spaceId ? [] : applicationDates(data.applications ?? [])), [data.applications, spaceId]);
  const upcomingAppDates = appDates.filter((item) => item.date >= now);
  const open = tasks.filter((task) => !task.completed),
    done = tasks.filter((task) => task.completed);
  const groups: [string, Task[], boolean?][] = [
    ["Overdue", open.filter((task) => task.due < now), true],
    ["Today", open.filter((task) => task.due === now), true],
    ["Next 7 days", open.filter((task) => task.due > now && task.due <= shiftDate(now, 7))],
    ["Later", open.filter((task) => task.due > shiftDate(now, 7))],
  ];

  const change = (id: string, edit: (task: Task) => Task) =>
    app.update((previous) => ({
      ...previous,
      tasks: previous.tasks.map((task) => (task.id === id ? edit(task) : task)),
    }));
  const remove = (task: Task, dismiss = false) => {
    app.update((previous) => ({
      ...previous,
      tasks: previous.tasks.filter((item) => item.id !== task.id),
      // An imported date that's deleted must not be imported again.
      dismissedImports:
        task.importKey && !previous.dismissedImports.includes(task.importKey)
          ? [...previous.dismissedImports, task.importKey]
          : previous.dismissedImports,
    }));
    app.toast(dismiss ? "Removed. Folio won't import that date again." : "Task deleted.", {
      label: "Undo",
      run: () =>
        app.update((previous) => ({
          ...previous,
          tasks: [...previous.tasks, task],
          dismissedImports: previous.dismissedImports.filter((key) => key !== task.importKey),
        })),
    });
  };

  const row = (task: Task) => {
    const space = spaceOf(task);
    const late = !task.completed && task.due <= now;
    return (
      <li key={task.id} className="group flex min-h-10 items-center gap-3 border-b border-line px-3 py-1.5 transition-colors duration-150 last:border-b-0 hover:bg-hover">
        <Tick
          checked={task.completed}
          label={`${task.completed ? "Reopen" : "Complete"} ${task.title}`}
          onChange={() => change(task.id, (item) => ({ ...item, completed: !item.completed }))}
        />
        <button
          type="button"
          onClick={() => app.setDialog({ type: "task", task })}
          className={cn("min-w-0 flex-1 truncate text-left text-base transition-[color,opacity] duration-300 ease-out", task.completed && "text-ink-3 line-through opacity-80")}
        >
          {task.title}
        </button>
        {task.kind === "exam" && (
          <Badge tone="amber">
            <GraduationCap size={11} />
            Exam
          </Badge>
        )}
        {task.priority === "High" && !task.completed && <Badge tone="danger">High</Badge>}
        {task.importKey && <Badge>From a source</Badge>}
        {space && (
          <span className="flex w-36 items-center gap-1.5 text-sm text-ink-2 max-md:hidden">
            <span
              className="size-2 shrink-0 rounded-full"
              style={{ background: spaceColor(space, data.spaces.indexOf(space)) }}
            />
            <span className="truncate">{space.name}</span>
          </span>
        )}
        <span className={cn("w-28 shrink-0 text-right text-sm tabular-nums transition-colors duration-300", late ? "font-medium text-amber" : "text-ink-3")}>
          {dueLabel(task.due)}
        </span>
        <Menu
          trigger={
            <IconButton
              label={`More for ${task.title}`}
              tip={false}
              className="transition-opacity duration-150 md:opacity-0 md:group-focus-within:opacity-100 md:group-hover:opacity-100 md:data-[state=open]:opacity-100"
            >
              <MoreHorizontal size={15} />
            </IconButton>
          }
        >
          <MenuItem icon={<Pencil size={15} />} onSelect={() => app.setDialog({ type: "task", task })}>
            Edit
          </MenuItem>
          {task.documentId && (
            <MenuItem icon={<BookOpen size={15} />} onSelect={() => app.showSource(task.documentId!, task.sourcePage)}>
              Show in source
            </MenuItem>
          )}
          {!task.completed && (
            <>
              <MenuItem
                icon={<CalendarDays size={15} />}
                onSelect={() => change(task.id, (item) => ({ ...item, due: shiftDate(item.due < now ? now : item.due, 1) }))}
              >
                Postpone a day
              </MenuItem>
              <MenuItem
                icon={<CalendarDays size={15} />}
                onSelect={() => change(task.id, (item) => ({ ...item, due: shiftDate(item.due < now ? now : item.due, 7) }))}
              >
                Postpone a week
              </MenuItem>
            </>
          )}
          <MenuSeparator />
          <MenuItem danger icon={<Trash2 size={15} />} onSelect={() => remove(task, !!task.importKey)}>
            {task.importKey ? "Not a deadline" : "Delete"}
          </MenuItem>
        </Menu>
      </li>
    );
  };

  // Calendar cells for the visible month, Monday first.
  const cells = useMemo(() => {
    const first = new Date(`${month}-01T12:00:00`);
    const lead = (first.getDay() + 6) % 7;
    const start = new Date(first);
    start.setDate(1 - lead);
    return Array.from({ length: 42 }, (_, index) => {
      const date = new Date(start);
      date.setDate(start.getDate() + index);
      return { date: dateValue(date), inMonth: date.getMonth() === first.getMonth(), day: date.getDate() };
    });
  }, [month]);
  const moveMonth = (delta: number) => {
    const date = new Date(`${month}-01T12:00:00`);
    date.setMonth(date.getMonth() + delta);
    setMonth(dateValue(date).slice(0, 7));
  };

  return (
    <Page
      title="Planner"
      subtitle="Deadlines, exams and tasks. Dates found in your sources are added automatically."
      actions={
        <>
          <Button
            disabled={!open.length && !appDates.length}
            onClick={() =>
              download(
                new Blob(
                  [
                    calendarExport([
                      ...open,
                      ...appDates.map((item) => ({
                        id: item.id,
                        title: item.title,
                        due: item.date,
                        priority: "Normal" as const,
                        completed: false,
                        excerpt: "Application date from Folio",
                      })),
                    ]),
                  ],
                  { type: "text/calendar" },
                ),
                "Folio deadlines.ics",
              )
            }
          >
            <Download size={15} />
            Export .ics
          </Button>
          <Button variant="primary" onClick={() => app.setDialog({ type: "task", spaceId: spaceId || undefined })}>
            <Plus size={15} />
            New task
          </Button>
        </>
      }
    >
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Segmented<View>
          label="View"
          value={view}
          onChange={setView}
          options={[
            { value: "list", label: "List" },
            { value: "calendar", label: "Calendar" },
          ]}
        />
        {data.spaces.length > 0 && (
          <Select
            aria-label="Course"
            value={spaceId}
            onChange={(event) => setSpaceId(event.target.value)}
            className="[&>select]:h-7 [&>select]:text-sm"
          >
            <option value="">All courses</option>
            {data.spaces.map((space) => (
              <option key={space.id} value={space.id}>
                {space.name}
              </option>
            ))}
          </Select>
        )}
      </div>

      {!tasks.length && !appDates.length ? (
        <Empty
          icon={<CalendarDays size={18} />}
          title="Nothing planned"
          action={
            <Button variant="primary" onClick={() => app.setDialog({ type: "task" })}>
              <Plus size={15} />
              New task
            </Button>
          }
        >
          Add a task or set an exam date on a course. When a source mentions a due date, Folio adds it here with a
          link back to the page.
        </Empty>
      ) : view === "list" ? (
        <div className="stagger flex flex-col gap-5">
          {groups
            .filter(([, items]) => items.length)
            .map(([label, items, urgent]) => (
              <section key={label}>
                <h2 className={cn("mb-1.5 text-sm font-semibold", urgent ? "text-amber" : "text-ink-2")}>
                  {label} · {items.length}
                </h2>
                <ul className="rounded-md border border-line bg-surface">{items.map(row)}</ul>
              </section>
            ))}
          {upcomingAppDates.length > 0 && (
            <section>
              <h2 className="mb-1.5 text-sm font-semibold text-ink-2">Applications · {upcomingAppDates.length}</h2>
              <ul className="rounded-md border border-line bg-surface">
                {upcomingAppDates.map((item) => (
                  <li key={item.id} className="flex min-h-10 items-center gap-3 border-b border-line px-3 py-1.5 transition-colors duration-150 last:border-b-0 hover:bg-hover">
                    <Link
                      href={`/applications?open=${item.applicationId}`}
                      className="min-w-0 flex-1 truncate text-base transition-colors duration-150 hover:text-accent hover:underline"
                    >
                      {item.title}
                    </Link>
                    <Badge>Application</Badge>
                    <span
                      className={cn(
                        "w-28 shrink-0 text-right text-sm",
                        item.date <= shiftDate(now, 7) ? "font-medium text-amber" : "text-ink-3",
                      )}
                    >
                      {dueLabel(item.date)}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {!open.length && !upcomingAppDates.length && <p className="text-base text-ink-2">Everything is done.</p>}
          {done.length > 0 && (
            <section>
              <button
                type="button"
                aria-expanded={showDone}
                onClick={() => setShowDone(!showDone)}
                className="press mb-1.5 flex items-center gap-1 text-sm font-semibold text-ink-2 transition-colors duration-150 hover:text-ink"
              >
                <ChevronRight size={14} className={cn("transition-transform duration-200 ease-out", showDone && "rotate-90")} />
                Done · {done.length}
              </button>
              <Collapse open={showDone}>
                <ul className="rounded-md border border-line bg-surface">{done.map(row)}</ul>
              </Collapse>
            </section>
          )}
        </div>
      ) : (
        <div className="animate-fade">
          <div className="mb-2 flex items-center gap-1">
            <IconButton label="Previous month" onClick={() => moveMonth(-1)}>
              <ChevronLeft size={16} />
            </IconButton>
            <IconButton label="Next month" onClick={() => moveMonth(1)}>
              <ChevronRight size={16} />
            </IconButton>
            <h2 className="ml-1 text-md font-semibold">
              {new Date(`${month}-01T12:00:00`).toLocaleDateString(undefined, { month: "long", year: "numeric" })}
            </h2>
            <span className="flex-1" />
            <Button size="sm" variant="ghost" onClick={() => setMonth(now.slice(0, 7))}>
              This month
            </Button>
          </div>
          <div className="overflow-hidden rounded-md border border-line bg-surface">
            <div className="grid grid-cols-7 border-b border-line bg-subtle text-center text-xs font-medium text-ink-3">
              {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((day) => (
                <span key={day} className="py-1.5">
                  {day}
                </span>
              ))}
            </div>
            <div className="grid grid-cols-7">
              {cells.map((cell, index) => {
                const items = tasks.filter((task) => task.due === cell.date);
                return (
                  <div
                    key={cell.date}
                    className={cn(
                      "min-h-24 border-line p-1",
                      index % 7 !== 6 && "border-r",
                      index < 35 && "border-b",
                      !cell.inMonth && "bg-subtle/50",
                    )}
                  >
                    <button
                      type="button"
                      aria-label={`Add a task on ${cell.date}`}
                      onClick={() =>
                        app.setDialog({
                          type: "task",
                          task: { id: "", title: "", due: cell.date, priority: "Normal", completed: false },
                          spaceId: spaceId || undefined,
                        })
                      }
                      className={cn(
                        "press-sm transition-ui mb-0.5 flex size-6 items-center justify-center rounded-full text-xs tabular-nums hover:bg-hover",
                        cell.date === now ? "bg-accent font-semibold text-on-accent hover:bg-accent-hover" : cell.inMonth ? "text-ink-2" : "text-ink-3",
                      )}
                    >
                      {cell.day}
                    </button>
                    {items.slice(0, 3).map((task) => (
                      <button
                        key={task.id}
                        type="button"
                        onClick={() => app.setDialog({ type: "task", task })}
                        className={cn(
                          "transition-ui press mb-0.5 block w-full truncate rounded-[4px] px-1 py-0.5 text-left text-xs hover:brightness-95",
                          task.completed
                            ? "text-ink-3 line-through"
                            : task.kind === "exam" || task.due <= now
                              ? "bg-amber-soft text-amber"
                              : "bg-accent-soft text-accent",
                        )}
                      >
                        {task.title}
                      </button>
                    ))}
                    {appDates
                      .filter((item) => item.date === cell.date)
                      .slice(0, Math.max(0, 3 - items.length))
                      .map((item) => (
                        <Link
                          key={item.id}
                          href={`/applications?open=${item.applicationId}`}
                          title={`Application: ${item.title}`}
                          className="transition-ui mb-0.5 block w-full truncate rounded-[4px] bg-amber-soft px-1 py-0.5 text-left text-xs text-amber hover:brightness-95"
                        >
                          Application: {item.title}
                        </Link>
                      ))}
                    {items.length > 3 && <span className="px-1 text-xs text-ink-3">+{items.length - 3} more</span>}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </Page>
  );
}
