"use client";
import { useLayoutEffect, useMemo, useState, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Command } from "cmdk";
import { Dialog as RDialog } from "radix-ui";
import {
  CornerDownLeft,
  CalendarDays,
  Camera,
  FileText,
  Inbox,
  Library,
  Moon,
  NotebookPen,
  Plus,
  Search,
  Settings,
  Sparkles,
  Sun,
  SunMedium,
  TextSearch,
  Upload,
  Wrench,
} from "lucide-react";
import { sourcePages } from "../workspace/models";
import { spaceColor } from "../workspace/study";
import { useApp } from "./state";
import { useTheme } from "./theme";
import { Kbd, ghostExit } from "./ui";

type Entry = {
  id: string;
  group: string;
  label: string;
  detail?: string;
  icon: ReactNode;
  run: () => void;
  text?: string;
};

export default function Palette() {
  const app = useApp();
  const router = useRouter();
  const pathname = usePathname();
  const { theme, setTheme } = useTheme();
  const [query, setQuery] = useState("");
  const close = () => app.setDialog(null);
  const currentSpace = pathname.match(/^\/s\/([^/]+)/)?.[1] || app.data.spaces[0]?.id;

  const entries = useMemo<Entry[]>(() => {
    const go = (href: string) => () => router.push(href);
    const dark = document.documentElement.dataset.theme === "dark";
    return [
      {
        id: "new-note",
        group: "Actions",
        label: "New note",
        detail: app.data.spaces.find((space) => space.id === currentSpace)?.name,
        icon: <NotebookPen size={15} />,
        run: () => {
          const spaceId = currentSpace || app.createSpace("My notes");
          router.push(`/s/${spaceId}/notes/${app.createNote(spaceId)}`);
        },
      },
      { id: "upload", group: "Actions", label: "Upload documents", icon: <Upload size={15} />, run: () => app.setDialog({ type: "upload", spaceId: pathname.match(/^\/s\/([^/]+)/)?.[1] }) },
      { id: "board", group: "Actions", label: "Add board photos", detail: "Photograph the board, get a note", icon: <Camera size={15} />, run: () => app.setDialog({ type: "board", spaceId: currentSpace }) },
      { id: "new-space", group: "Actions", label: "New course", icon: <Plus size={15} />, run: () => app.setDialog({ type: "space" }) },
      { id: "new-task", group: "Actions", label: "New task", icon: <CalendarDays size={15} />, run: () => app.setDialog({ type: "task" }) },
      { id: "tutor", group: "Actions", label: app.tutorOpen ? "Close the tutor" : "Ask the tutor", icon: <Sparkles size={15} />, run: () => app.setTutorOpen(!app.tutorOpen) },
      { id: "tools", group: "Actions", label: "PDF tools", detail: "Merge, reorder, rotate, convert", icon: <Wrench size={15} />, run: () => app.setDialog({ type: "tools" }) },
      {
        id: "theme",
        group: "Actions",
        label: dark ? "Switch to light mode" : "Switch to dark mode",
        icon: dark ? <Sun size={15} /> : <Moon size={15} />,
        run: () => setTheme(dark ? "light" : "dark"),
      },
      { id: "today", group: "Go to", label: "Today", icon: <SunMedium size={15} />, run: go("/today") },
      { id: "inbox", group: "Go to", label: "Inbox", icon: <Inbox size={15} />, run: go("/inbox") },
      { id: "library", group: "Go to", label: "Library", icon: <Library size={15} />, run: go("/library") },
      { id: "planner", group: "Go to", label: "Planner", icon: <CalendarDays size={15} />, run: go("/planner") },
      { id: "settings", group: "Go to", label: "Settings", icon: <Settings size={15} />, run: go("/settings") },
      ...app.data.spaces.map((space, index) => ({
        id: `space:${space.id}`,
        group: "Courses",
        label: space.name,
        icon: <span className="size-2.5 rounded-full" style={{ background: spaceColor(space, index) }} />,
        run: go(`/s/${space.id}`),
      })),
      ...app.documents.map((doc) => ({
        id: `doc:${doc.id}`,
        group: "Documents",
        label: doc.title,
        detail: doc.type,
        icon: <FileText size={15} />,
        run: () => app.openDoc(doc.id),
      })),
      ...app.data.notes.map((note) => ({
        id: `note:${note.id}`,
        group: "Notes",
        label: note.title || "Untitled",
        detail: app.data.spaces.find((space) => space.id === note.spaceId)?.name,
        text: note.text,
        icon: <NotebookPen size={15} />,
        run: go(`/s/${note.spaceId}/notes/${note.id}`),
      })),
    ];
    // theme is listed so the label flips after a change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [app, currentSpace, pathname, router, setTheme, theme]);

  const needle = query.trim().toLowerCase();
  const shown = useMemo(() => {
    if (!needle) return entries.filter((entry) => entry.group === "Actions" || entry.group === "Go to" || entry.group === "Courses");
    const words = needle.split(/\s+/);
    return entries
      .filter((entry) => {
        const haystack = `${entry.label} ${entry.detail || ""} ${entry.text || ""}`.toLowerCase();
        return words.every((word) => haystack.includes(word));
      })
      .slice(0, 40);
  }, [entries, needle]);

  // Full-text matches inside documents, with the page they were found on.
  const passages = useMemo<Entry[]>(() => {
    if (needle.length < 3) return [];
    const found: Entry[] = [];
    for (const doc of app.documents) {
      for (const page of sourcePages(doc)) {
        const at = page.text.toLowerCase().indexOf(needle);
        if (at < 0) continue;
        found.push({
          id: `passage:${doc.id}:${page.page}`,
          group: "Found in documents",
          label: page.text.slice(Math.max(0, at - 50), at + needle.length + 70).replace(/\s+/g, " ").trim(),
          detail: `${doc.title}${page.page ? ` · p. ${page.page}` : ""}`,
          icon: <TextSearch size={15} />,
          run: () => app.openDoc(doc.id, page.page),
        });
        if (found.length >= 8) return found;
        break;
      }
    }
    return found;
  }, [app, needle]);

  // The palette is taken away the moment it closes, so leave a copy to fade.
  useLayoutEffect(
    () => () => {
      ghostExit(document.querySelector<HTMLElement>("[cmdk-overlay]"), false);
      ghostExit(document.querySelector<HTMLElement>("[cmdk-dialog]"));
    },
    [],
  );

  const all = [...shown, ...passages];
  const groups = [...new Set(all.map((entry) => entry.group))];

  return (
    <Command.Dialog
      open
      onOpenChange={(open) => !open && close()}
      shouldFilter={false}
      label="Search and commands"
      overlayClassName="scrim fixed inset-0 z-[60] bg-overlay"
      contentClassName="sheet fixed top-[14vh] left-1/2 z-[61] w-[min(620px,calc(100vw-24px))] -translate-x-1/2 overflow-hidden rounded-md border border-line bg-surface shadow-pop"
    >
      <RDialog.Title className="sr-only">Search and commands</RDialog.Title>
      <div className="flex items-center gap-2 border-b border-line px-3">
        <Search size={16} className="shrink-0 text-ink-3" />
        <Command.Input
          value={query}
          onValueChange={setQuery}
          placeholder="Search documents, notes and text, or run a command"
          className="h-11 flex-1 bg-transparent text-md outline-none placeholder:text-ink-3"
        />
      </div>
      <Command.List className="scroll-area max-h-[min(420px,60vh)] p-1">
        {!all.length && <Command.Empty className="px-3 py-8 text-center text-sm text-ink-2">Nothing found for “{query}”.</Command.Empty>}
        {groups.map((group) => (
          <Command.Group
            key={group}
            heading={group}
            className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:pt-2 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-ink-3"
          >
            {all
              .filter((entry) => entry.group === group)
              .map((entry) => (
                <Command.Item
                  key={entry.id}
                  value={entry.id}
                  onSelect={() => {
                    close();
                    entry.run();
                  }}
                  className="group/row relative flex min-h-9 cursor-pointer items-center gap-2.5 rounded-sm px-2 py-1.5 text-base select-none active:bg-selected data-[selected=true]:bg-hover"
                >
                  <span className="flex w-4 shrink-0 justify-center text-ink-3 transition-colors duration-100 group-data-[selected=true]/row:text-accent">
                    {entry.icon}
                  </span>
                  <span className={group === "Found in documents" ? "clamp-2 min-w-0 flex-1 text-sm" : "min-w-0 flex-1 truncate"}>
                    {entry.label}
                  </span>
                  {entry.detail && <span className="max-w-[40%] shrink-0 truncate text-xs text-ink-3">{entry.detail}</span>}
                  <CornerDownLeft
                    size={13}
                    className="shrink-0 text-ink-3 opacity-0 transition-opacity duration-100 group-data-[selected=true]/row:opacity-100 max-sm:hidden"
                  />
                </Command.Item>
              ))}
          </Command.Group>
        ))}
      </Command.List>
      <div className="flex h-9 items-center gap-4 border-t border-line bg-canvas/60 px-3 text-xs text-ink-3 max-sm:hidden">
        <span className="flex items-center gap-1.5">
          <Kbd>↑</Kbd>
          <Kbd>↓</Kbd>
          Move
        </span>
        <span className="flex items-center gap-1.5">
          <Kbd>↵</Kbd>
          Open
        </span>
        <span className="ml-auto flex items-center gap-1.5">
          <Kbd>Esc</Kbd>
          Close
        </span>
      </div>
    </Command.Dialog>
  );
}
