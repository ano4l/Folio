"use client";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  BriefcaseBusiness,
  CalendarDays,
  Check,
  ChevronRight,
  CircleAlert,
  Cloud,
  CloudOff,
  FileText,
  Inbox,
  Library,
  LogOut,
  Menu as MenuIcon,
  Monitor,
  Moon,
  PanelRightClose,
  Plus,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  Sun,
  SunMedium,
  Upload,
  Wrench,
  X,
} from "lucide-react";
import { dueCards, shiftDate, today } from "../workspace/models";
import { spaceColor } from "../workspace/study";
import { DOC_DRAG, useApp } from "./state";
import { Wordmark } from "./AppRoot";
import {
  Button,
  IconButton,
  Kbd,
  Menu,
  MenuItem,
  MenuLabel,
  MenuSeparator,
  Popover,
  Spinner,
  cn,
} from "./ui";
import { useTheme } from "./theme";
import { OfflineBar, RegisterWorker } from "./offline";

const Tutor = dynamic(() => import("./Tutor"), { ssr: false, loading: () => <PaneLoading /> });
const Reader = dynamic(() => import("./views/Reader"), { ssr: false, loading: () => <PaneLoading /> });
const NoteView = dynamic(() => import("./views/NoteView"), { ssr: false, loading: () => <PaneLoading /> });
const Dialogs = dynamic(() => import("./Dialogs"), { ssr: false });
const Palette = dynamic(() => import("./Palette"), { ssr: false });

function PaneLoading() {
  return (
    <div className="flex h-full items-center justify-center">
      <Spinner />
    </div>
  );
}


export default function Shell({ children }: { children: ReactNode }) {
  const app = useApp();
  const pathname = usePathname();
  const [dragging, setDragging] = useState(false);
  const depth = useRef(0);
  const [peekWidth, setPeekWidth] = usePaneWidth("folio-peek-width", 520, 340, 900),
    [tutorWidth, setTutorWidth] = usePaneWidth("folio-tutor-width", 380, 300, 560);

  const { setDialog, setSidebarOpen, setTutorOpen, tutorOpen, upload, setPeek } = app;
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      const mod = event.metaKey || event.ctrlKey;
      if (mod && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setDialog({ type: "palette" });
      } else if (mod && event.key === "j") {
        event.preventDefault();
        setTutorOpen(!tutorOpen);
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [setDialog, setTutorOpen, tutorOpen]);
  useEffect(() => setSidebarOpen(false), [pathname, setSidebarOpen]);

  const spaceId = pathname.match(/^\/s\/([^/]+)/)?.[1];
  const hasFiles = (event: React.DragEvent) => event.dataTransfer.types.includes("Files");

  return (
    <div
      className="flex h-dvh overflow-hidden bg-canvas text-ink"
      onDragEnter={(event) => {
        if (!hasFiles(event)) return;
        depth.current++;
        setDragging(true);
      }}
      onDragLeave={(event) => {
        if (!hasFiles(event)) return;
        depth.current = Math.max(0, depth.current - 1);
        if (!depth.current) setDragging(false);
      }}
      onDragOver={(event) => {
        if (hasFiles(event)) event.preventDefault();
      }}
      onDrop={(event) => {
        if (!hasFiles(event)) return;
        event.preventDefault();
        depth.current = 0;
        setDragging(false);
        upload(Array.from(event.dataTransfer.files), { spaceId });
      }}
    >
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar />
        <div className="flex min-h-0 flex-1">
          <main id="main" className="scroll-area min-w-0 flex-1 lg:min-w-[440px]">
            <RegisterWorker />
            <OfflineBar />
            {children}
          </main>
          {app.peek && (
            <Pane width={peekWidth} onResize={setPeekWidth} label="Side pane">
              {app.peek.kind === "doc" ? (
                <Reader
                  key={app.peek.id}
                  docId={app.peek.id}
                  target={app.peek}
                  compact
                  onClose={() => setPeek(null)}
                />
              ) : (
                <NoteView key={app.peek.id} noteId={app.peek.id} compact onClose={() => setPeek(null)} />
              )}
            </Pane>
          )}
          {tutorOpen && (
            <Pane width={tutorWidth} onResize={setTutorWidth} label="Tutor">
              <Tutor />
            </Pane>
          )}
        </div>
      </div>
      {dragging && (
        <div className="animate-fade pointer-events-none fixed inset-0 z-[85] flex items-center justify-center bg-overlay p-6">
          <div className="rounded-md border-2 border-dashed border-accent bg-surface px-10 py-8 text-center shadow-pop">
            <Upload size={22} className="mx-auto text-accent" />
            <p className="mt-2 text-md font-semibold">
              Drop to add to{" "}
              {spaceId ? app.data.spaces.find((space) => space.id === spaceId)?.name || "this course" : "your library"}
            </p>
            <p className="mt-1 text-sm text-ink-2">PDF, Word or image, up to 20 MB each</p>
          </div>
        </div>
      )}
      <Toaster />
      {app.dialog?.type === "palette" ? <Palette /> : app.dialog ? <Dialogs /> : null}
    </div>
  );
}

function usePaneWidth(key: string, initial: number, min: number, max: number) {
  const [width, setWidth] = useState(initial);
  useEffect(() => {
    const saved = Number(localStorage.getItem(key));
    if (saved >= min && saved <= max) setWidth(saved);
  }, [key, min, max]);
  const change = useCallback(
    (next: number) => {
      const clamped = Math.round(Math.max(min, Math.min(max, next)));
      setWidth(clamped);
      try {
        localStorage.setItem(key, String(clamped));
      } catch {
        /* Preference only. */
      }
    },
    [key, min, max],
  );
  return [width, change] as const;
}

function Pane({
  width,
  onResize,
  label,
  children,
}: {
  width: number;
  onResize: (width: number) => void;
  label: string;
  children: ReactNode;
}) {
  const start = useRef<{ x: number; width: number } | null>(null);
  return (
    <aside
      aria-label={label}
      style={{ width }}
      className="relative flex min-w-[280px] shrink flex-col border-l border-line bg-surface max-lg:fixed max-lg:inset-0 max-lg:z-40 max-lg:!w-full max-lg:border-l-0"
    >
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label={`Resize ${label.toLowerCase()}`}
        tabIndex={0}
        className="group absolute top-0 bottom-0 -left-1 z-10 w-2 cursor-col-resize max-lg:hidden"
        onPointerDown={(event) => {
          start.current = { x: event.clientX, width };
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={(event) => {
          if (start.current) onResize(start.current.width + (start.current.x - event.clientX));
        }}
        onPointerUp={() => (start.current = null)}
        onKeyDown={(event) => {
          if (event.key === "ArrowLeft") onResize(width + 24);
          if (event.key === "ArrowRight") onResize(width - 24);
        }}
      >
        <div className="mx-auto h-full w-px bg-transparent transition-colors group-hover:bg-accent group-focus-visible:bg-accent" />
      </div>
      <div className="min-h-0 flex-1">{children}</div>
    </aside>
  );
}

function Sidebar() {
  const app = useApp();
  const pathname = usePathname();
  const router = useRouter();
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  useEffect(() => {
    try {
      setExpanded(JSON.parse(localStorage.getItem("folio-expanded") || "{}"));
    } catch {
      /* Ignore a corrupt preference. */
    }
  }, []);
  const toggle = (id: string) =>
    setExpanded((previous) => {
      const next = { ...previous, [id]: !previous[id] };
      localStorage.setItem("folio-expanded", JSON.stringify(next));
      return next;
    });

  const filed = new Set(app.data.spaces.flatMap((space) => space.documentIds));
  const unfiled = app.documents.filter((doc) => !filed.has(doc.id)).length;
  const urgent = app.data.tasks.filter((task) => !task.completed && task.due <= today()).length;
  const soon = shiftDate(today(), 7);
  const closing = app.data.applications.filter(
    (item) => ["saved", "applying"].includes(item.status) && !!item.closing && item.closing >= today() && item.closing <= soon,
  ).length;
  const active = (href: string) => pathname === href || pathname.startsWith(`${href}/`);

  const item = (href: string, label: string, Icon: typeof Inbox, count?: number, tone?: "amber") => (
    <Link
      href={href}
      aria-current={active(href) ? "page" : undefined}
      className={cn(
        "flex h-9 items-center gap-2.5 rounded-sm px-2.5 text-base transition-colors",
        active(href) ? "bg-selected font-medium text-ink" : "text-ink-2 hover:bg-hover hover:text-ink",
      )}
    >
      <Icon size={16} className="shrink-0" />
      <span className="flex-1 truncate">{label}</span>
      {!!count && (
        <span className={cn("text-xs tabular-nums", tone === "amber" ? "font-semibold text-amber" : "text-ink-3")}>
          {count}
        </span>
      )}
    </Link>
  );

  return (
    <>
      {app.sidebarOpen && (
        <div
          className="animate-fade fixed inset-0 z-40 bg-overlay md:hidden"
          onClick={() => app.setSidebarOpen(false)}
        />
      )}
      <aside
        className={cn(
          "side flex w-60 shrink-0 flex-col max-md:fixed max-md:inset-y-0 max-md:left-0 max-md:z-50 max-md:shadow-pop max-md:transition-transform",
          !app.sidebarOpen && "max-md:-translate-x-full",
        )}
      >
        <div className="flex h-14 items-center justify-between px-4">
          <Link href="/today" aria-label="Folio home">
            <Wordmark size={19} />
          </Link>
          <IconButton label="Close menu" className="md:hidden" onClick={() => app.setSidebarOpen(false)}>
            <X size={16} />
          </IconButton>
        </div>
        <nav aria-label="Workspace" className="scroll-area flex-1 px-2 pb-3">
          <div className="flex flex-col gap-px">
            {item("/today", "Today", SunMedium)}
            {item("/inbox", "Inbox", Inbox, unfiled)}
            {item("/library", "Library", Library)}
            {item("/planner", "Planner", CalendarDays, urgent, "amber")}
            {item("/applications", "Applications", BriefcaseBusiness, closing, "amber")}
          </div>
          <div className="mt-5 mb-1 flex h-7 items-center justify-between pr-0.5 pl-2">
            <span className="eyebrow">Courses</span>
            <IconButton label="New course" onClick={() => app.setDialog({ type: "space" })}>
              <Plus size={15} />
            </IconButton>
          </div>
          <div className="flex flex-col gap-px">
            {app.data.spaces.map((space, index) => {
              const due = dueCards(app.data.cards.filter((card) => card.spaceId === space.id)).length;
              const notes = app.data.notes
                .filter((note) => note.spaceId === space.id)
                .sort((a, b) => (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt));
              const href = `/s/${space.id}`,
                open = expanded[space.id];
              return (
                <div key={space.id}>
                  <div
                    onDragOver={(event) => {
                      if (!event.dataTransfer.types.includes(DOC_DRAG)) return;
                      event.preventDefault();
                      setDropTarget(space.id);
                    }}
                    onDragLeave={() => setDropTarget(null)}
                    onDrop={(event) => {
                      const id = event.dataTransfer.getData(DOC_DRAG);
                      setDropTarget(null);
                      if (!id) return;
                      event.preventDefault();
                      app.fileToSpace(id, space.id);
                      app.toast(`Filed in ${space.name}.`);
                    }}
                    className={cn(
                      "group flex h-8 items-center rounded-sm pr-1 transition-colors",
                      dropTarget === space.id
                        ? "bg-accent-soft ring-1 ring-accent"
                        : active(href)
                          ? "bg-selected"
                          : "hover:bg-hover",
                    )}
                  >
                    <button
                      type="button"
                      aria-label={open ? `Collapse ${space.name}` : `Expand ${space.name}`}
                      aria-expanded={!!open}
                      onClick={() => toggle(space.id)}
                      className="flex size-6 shrink-0 items-center justify-center text-ink-3 hover:text-ink"
                    >
                      <ChevronRight size={13} className={cn("transition-transform", open && "rotate-90")} />
                    </button>
                    <Link
                      href={href}
                      aria-current={active(href) ? "page" : undefined}
                      className={cn(
                        "flex min-w-0 flex-1 items-center gap-2 text-base",
                        active(href) ? "font-medium text-ink" : "text-ink-2 group-hover:text-ink",
                      )}
                    >
                      <span
                        className="size-2 shrink-0 rounded-full"
                        style={{ background: spaceColor(space, index) }}
                      />
                      <span className="truncate">{space.name}</span>
                    </Link>
                    {due > 0 && (
                      <span className="px-1 text-xs text-ink-3 tabular-nums" title={`${due} cards due`}>
                        {due}
                      </span>
                    )}
                  </div>
                  {open && (
                    <div className="mb-1 ml-[17px] flex flex-col gap-px border-l border-line pl-2">
                      {notes.slice(0, 6).map((note) => (
                        <Link
                          key={note.id}
                          href={`${href}/notes/${note.id}`}
                          className={cn(
                            "flex h-7 items-center gap-2 rounded-sm px-2 text-sm",
                            pathname === `${href}/notes/${note.id}`
                              ? "bg-selected text-ink"
                              : "text-ink-2 hover:bg-hover hover:text-ink",
                          )}
                        >
                          <FileText size={13} className="shrink-0 text-ink-3" />
                          <span className="truncate">{note.title || "Untitled"}</span>
                        </Link>
                      ))}
                      <button
                        type="button"
                        onClick={() => router.push(`${href}/notes/${app.createNote(space.id)}`)}
                        className="flex h-7 items-center gap-2 rounded-sm px-2 text-left text-sm text-ink-3 hover:bg-hover hover:text-ink"
                      >
                        <Plus size={13} />
                        New note
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
            {!app.data.spaces.length && (
              <button
                type="button"
                onClick={() => app.setDialog({ type: "space" })}
                className="rounded-sm border border-dashed border-line-strong px-3 py-3 text-left text-sm text-ink-2 hover:border-accent hover:text-ink"
              >
                <span className="font-medium text-ink">Add your first course</span>
                <br />
                One per course, with its sources, notes and practice.
              </button>
            )}
          </div>
        </nav>
        <div className="border-t border-line p-2">
          <AccountMenu />
        </div>
      </aside>
    </>
  );
}

function AccountMenu() {
  const app = useApp();
  const router = useRouter();
  const { theme, setTheme } = useTheme();
  const initials = app.user.displayName
    .split(/\s+/)
    .map((word) => word[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
  return (
    <Menu
      align="start"
      trigger={
        <button
          type="button"
          className="flex h-10 w-full items-center gap-2 rounded-sm px-1.5 text-left hover:bg-hover"
        >
          <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-accent-soft text-xs font-semibold text-accent">
            {initials}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium">{app.user.displayName}</span>
            <SyncLine />
          </span>
        </button>
      }
    >
      <MenuLabel>{app.user.email}</MenuLabel>
      <MenuItem icon={<Settings size={15} />} onSelect={() => router.push("/settings")}>
        Settings
      </MenuItem>
      <MenuItem icon={<Wrench size={15} />} onSelect={() => app.setDialog({ type: "tools" })}>
        PDF tools
      </MenuItem>
      {app.user.isAdmin && (
        <MenuItem icon={<ShieldCheck size={15} />} onSelect={() => (window.location.href = "/admin")}>
          Administration
        </MenuItem>
      )}
      <MenuSeparator />
      <MenuLabel>Appearance</MenuLabel>
      <MenuItem icon={<Sun size={15} />} checked={theme === "light"} onSelect={() => setTheme("light")}>
        Light
      </MenuItem>
      <MenuItem icon={<Moon size={15} />} checked={theme === "dark"} onSelect={() => setTheme("dark")}>
        Dark
      </MenuItem>
      <MenuItem icon={<Monitor size={15} />} checked={theme === "system"} onSelect={() => setTheme("system")}>
        Match system
      </MenuItem>
      <MenuSeparator />
      <MenuItem icon={<LogOut size={15} />} onSelect={() => void app.logout()}>
        Sign out
      </MenuItem>
    </Menu>
  );
}

export function SyncLine() {
  const { sync } = useApp();
  const label = {
    starting: "Connecting",
    syncing: "Syncing",
    synced: "Synced",
    offline: "Offline · saved on this device",
    unavailable: "Saved on this device",
  }[sync.status];
  const Icon = sync.status === "synced" || sync.status === "syncing" ? Cloud : CloudOff;
  return (
    <span className="flex items-center gap-1 truncate text-xs text-ink-3">
      <Icon size={11} />
      {label}
    </span>
  );
}

function TopBar() {
  const app = useApp();
  const pathname = usePathname();
  const running = app.jobs.filter((job) => job.state === "running");
  const spaceId = pathname.match(/^\/s\/([^/]+)/)?.[1];
  const space = app.data.spaces.find((item) => item.id === spaceId);
  const docId = pathname.match(/^\/doc\/([^/]+)/)?.[1];
  const noteId = pathname.match(/\/notes\/([^/]+)/)?.[1];
  const crumbs: { label: string; href?: string }[] = [];
  if (space) {
    crumbs.push({ label: space.name, href: `/s/${space.id}` });
    const tab = pathname.split("/")[3];
    if (noteId) {
      crumbs.push({ label: "Notes", href: `/s/${space.id}/notes` });
      crumbs.push({ label: app.data.notes.find((note) => note.id === noteId)?.title || "Untitled" });
    } else if (tab) crumbs.push({ label: tab.charAt(0).toUpperCase() + tab.slice(1) });
  } else if (docId) {
    crumbs.push({ label: "Library", href: "/library" });
    crumbs.push({ label: app.documents.find((doc) => doc.id === docId)?.title || "Document" });
  } else {
    const name = pathname.split("/")[1] || "today";
    crumbs.push({ label: name.charAt(0).toUpperCase() + name.slice(1) });
  }
  const mac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);

  return (
    <header className="flex h-11 shrink-0 items-center gap-2 border-b border-line bg-canvas px-3">
      <IconButton label="Open menu" className="md:hidden" onClick={() => app.setSidebarOpen(true)}>
        <MenuIcon size={17} />
      </IconButton>
      <nav aria-label="Breadcrumb" className="flex min-w-0 flex-1 items-center gap-1 text-base">
        {crumbs.map((crumb, index) => (
          <span key={index} className="flex min-w-0 items-center gap-1">
            {index > 0 && <ChevronRight size={13} className="shrink-0 text-ink-3" />}
            {crumb.href && index < crumbs.length - 1 ? (
              <Link href={crumb.href} className="truncate text-ink-2 hover:text-ink">
                {crumb.label}
              </Link>
            ) : (
              <span className="truncate font-medium">{crumb.label}</span>
            )}
          </span>
        ))}
      </nav>
      <button
        type="button"
        onClick={() => app.setDialog({ type: "palette" })}
        className="flex h-7 items-center gap-2 rounded-sm border border-line bg-surface px-2 text-sm text-ink-3 transition-colors hover:border-line-strong hover:text-ink-2 sm:w-56"
      >
        <Search size={14} />
        <span className="flex-1 text-left max-sm:hidden">Search or jump to</span>
        <span className="flex gap-0.5 max-sm:hidden">
          <Kbd>{mac ? "⌘" : "Ctrl"}</Kbd>
          <Kbd>K</Kbd>
        </span>
      </button>
      {app.jobs.length > 0 && (
        <Popover
          className="w-80 p-1"
          trigger={
            <IconButton label={running.length ? `${running.length} uploading` : "Uploads"} className="relative">
              {running.length ? <Spinner size={15} /> : <Check size={15} />}
            </IconButton>
          }
        >
          <p className="px-2 pt-1.5 pb-1 text-xs font-medium text-ink-3">Uploads this session</p>
          <ul className="scroll-area max-h-72">
            {app.jobs.map((job) => (
              <li key={job.id} className="flex items-center gap-2 rounded-sm px-2 py-1.5">
                <span className="flex w-4 justify-center">
                  {job.state === "running" ? (
                    <Spinner size={13} />
                  ) : job.state === "done" ? (
                    <Check size={14} className="text-success" />
                  ) : (
                    <CircleAlert size={14} className="text-amber" />
                  )}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{job.title}</span>
                  <span className="block truncate text-xs text-ink-3">{job.stage}</span>
                </span>
                {job.state === "running" ? (
                  <Button size="sm" variant="ghost" onClick={() => app.cancelJob(job.id)}>
                    Stop
                  </Button>
                ) : job.documentId ? (
                  <Button size="sm" variant="ghost" onClick={() => app.openDoc(job.documentId!)}>
                    Open
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        </Popover>
      )}
      <Button size="sm" onClick={() => app.setDialog({ type: "upload", spaceId })}>
        <Upload size={14} />
        <span className="max-sm:hidden">Upload</span>
      </Button>
      <Button
        size="sm"
        variant={app.tutorOpen ? "secondary" : "primary"}
        aria-pressed={app.tutorOpen}
        onClick={() => app.setTutorOpen(!app.tutorOpen)}
      >
        {app.tutorOpen ? <PanelRightClose size={14} /> : <Sparkles size={14} />}
        <span className="max-sm:hidden">Tutor</span>
      </Button>
    </header>
  );
}

function Toaster() {
  const { toasts, dismissToast } = useApp();
  return (
    <div className="pointer-events-none fixed bottom-4 left-1/2 z-[90] flex w-[min(420px,calc(100vw-24px))] -translate-x-1/2 flex-col gap-2">
      {toasts.map((item) => (
        <div
          key={item.id}
          role="status"
          className="animate-in pointer-events-auto flex items-center gap-3 rounded-md bg-ink py-2 pr-2 pl-3 text-sm text-canvas shadow-pop"
        >
          <span className="flex-1">{item.text}</span>
          {item.action && (
            <button
              type="button"
              className="rounded-sm px-2 py-1 font-semibold hover:bg-white/15"
              onClick={() => {
                item.action!.run();
                dismissToast(item.id);
              }}
            >
              {item.action.label}
            </button>
          )}
          <button
            type="button"
            aria-label="Dismiss"
            className="rounded-sm p-1 opacity-70 hover:bg-white/15 hover:opacity-100"
            onClick={() => dismissToast(item.id)}
          >
            <X size={14} />
          </button>
        </div>
      ))}
    </div>
  );
}

