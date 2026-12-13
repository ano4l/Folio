"use client";
import { useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Trash2 } from "lucide-react";
import { api } from "../../../workspace/api";
import { conceptId, courseConcepts, mergeConcepts } from "../../../workspace/learning";
import type { Concept, Space, VaultDocument } from "../../../workspace/models";
import { useApp } from "../../state";
import { Badge, Button, Card, IconButton, Input, Notice, Popover, cn } from "../../ui";
import { docsOf, readyDocsOf, wouldLoop } from "./shared";

type Suggested = { name: string; prereqs: string[]; documentId: string; page: number | null };

/**
 * Merges suggested concepts into a list. Prerequisites that would close a loop
 * are left out, so a suggestion can never make the map circular.
 */
function mergeWithoutLoops(current: Concept[], incoming: Concept[]) {
  const had = new Set(current.map((item) => item.id));
  const merged = mergeConcepts(
    current,
    incoming.map((item) => ({ ...item, prereqs: [] })),
  );
  for (const item of incoming)
    for (const prereq of item.prereqs) {
      const target = merged.find((entry) => entry.id === item.id);
      if (
        !target ||
        target.prereqs.includes(prereq) ||
        !merged.some((entry) => entry.id === prereq) ||
        wouldLoop(merged, item.id, prereq)
      )
        continue;
      target.prereqs.push(prereq);
    }
  return { merged, added: merged.filter((entry) => !had.has(entry.id)).length };
}

/** A plain list editor for a course's concept map. Nothing is saved until Save. */
export default function ConceptEditor({
  space,
  documents,
  concepts,
  onClose,
}: {
  space: Space;
  documents: VaultDocument[];
  concepts: Concept[];
  onClose: () => void;
}) {
  const app = useApp();
  const [draft, setDraft] = useState<Concept[]>(() =>
      concepts.map((item) => ({ ...item, prereqs: [...item.prereqs] })),
    ),
    [name, setName] = useState(""),
    [note, setNote] = useState(""),
    [problem, setProblem] = useState(""),
    [busy, setBusy] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  const byId = new Map(draft.map((item) => [item.id, item]));
  const dirty = JSON.stringify(draft) !== JSON.stringify(concepts);

  const change = (id: string, edit: (item: Concept) => Concept) =>
    setDraft((previous) => previous.map((item) => (item.id === id ? edit(item) : item)));
  const move = (at: number, delta: number) =>
    setDraft((previous) => {
      const to = at + delta;
      if (to < 0 || to >= previous.length) return previous;
      const next = [...previous];
      [next[at], next[to]] = [next[to], next[at]];
      return next;
    });
  const remove = (item: Concept) => {
    if (item.origin === "shared") return;
    setDraft((previous) =>
      previous
        .filter((entry) => entry.id !== item.id)
        .map((entry) => ({ ...entry, prereqs: entry.prereqs.filter((id) => id !== item.id) })),
    );
    setProblem("");
  };
  const add = () => {
    const text = name.trim();
    if (!text) return;
    let id = conceptId(text),
      count = 2;
    while (byId.has(id)) id = `${conceptId(text)}-${count++}`;
    setDraft((previous) => [...previous, { id, name: text, prereqs: [], origin: "manual" }]);
    setName("");
    setProblem("");
  };
  const toggle = (item: Concept, other: Concept) => {
    if (item.prereqs.includes(other.id)) {
      change(item.id, (entry) => ({ ...entry, prereqs: entry.prereqs.filter((id) => id !== other.id) }));
      setProblem("");
      return;
    }
    if (wouldLoop(draft, item.id, other.id)) {
      setProblem(
        `${other.name} already builds on ${item.name}, directly or through other concepts. ${item.name} can't also build on ${other.name}, because that would make a loop.`,
      );
      return;
    }
    change(item.id, (entry) => ({ ...entry, prereqs: [...entry.prereqs, other.id] }));
    setProblem("");
  };

  const suggest = async () => {
    if (busy) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setNote("");
    const ready = readyDocsOf(space, documents);
    let incoming: Concept[] = [],
      fallback = "";
    try {
      if (!ready.length) throw new Error("this course has no processed documents");
      const result = await api<{ concepts: Suggested[] }>(
        "ai/task",
        { task: "concepts", documentIds: ready.map((doc) => doc.id), courseName: space.name },
        controller.signal,
      );
      incoming = (result.concepts || [])
        .filter((item) => item.name?.trim())
        .map((item) => ({
          id: conceptId(item.name),
          name: item.name.trim(),
          prereqs: (item.prereqs || []).map(conceptId),
          documentId: item.documentId ? String(item.documentId) : undefined,
          page: item.page ?? null,
          origin: "ai" as const,
        }));
    } catch (error) {
      if (controller.signal.aborted) return;
      fallback = error instanceof Error && error.message ? error.message : "it could not be reached";
      incoming = courseConcepts({ ...space, concepts: undefined }, docsOf(space, documents));
    }
    if (controller.signal.aborted) return;
    request.current = null;
    setBusy(false);
    const { added } = mergeWithoutLoops(draft, incoming);
    setDraft((previous) => mergeWithoutLoops(previous, incoming).merged);
    const count = `${added} new ${added === 1 ? "concept" : "concepts"}`;
    setNote(
      fallback
        ? `The assistant is unavailable (${fallback}). ${added ? `Added ${count} read from your document headings instead.` : "No new concepts were found in your document headings."} Nothing is saved until you press Save.`
        : added
          ? `Added ${count} from your sources. Review them, then press Save.`
          : "No new concepts were found in your sources.",
    );
  };

  const save = () => {
    const seen = new Set<string>();
    const clean = draft
      .map((item) => ({ ...item, name: item.name.trim() }))
      .filter((item) => item.name && !seen.has(item.id) && seen.add(item.id));
    const ids = new Set(clean.map((item) => item.id));
    const next = clean.map((item) => ({ ...item, prereqs: item.prereqs.filter((id) => ids.has(id) && id !== item.id) }));
    app.update((previous) => ({
      ...previous,
      spaces: previous.spaces.map((item) => (item.id === space.id ? { ...item, concepts: next } : item)),
    }));
    app.toast("Concept map saved.");
    onClose();
  };

  return (
    <Card className="animate-in p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="mr-auto text-base font-medium">Edit concepts</h3>
        <Button busy={busy} onClick={() => void suggest()}>
          Suggest from my sources
        </Button>
      </div>
      <p className="mt-1 text-sm text-ink-2">
        Order concepts as you like, and pick what each one builds on. Sessions teach the foundations first.
      </p>
      <div className="mt-3 flex flex-col gap-2">
        <Notice tone="amber">{problem}</Notice>
        <Notice tone="accent">{note}</Notice>
      </div>
      {draft.length ? (
        <ul className="mt-3 divide-y divide-line rounded-md border border-line">
          {draft.map((item, at) => {
            const shared = item.origin === "shared";
            const builds = item.prereqs.map((id) => byId.get(id)?.name).filter(Boolean) as string[];
            return (
              <li key={item.id} className="animate-in flex flex-wrap items-center gap-2 px-3 py-2 transition-colors duration-150 hover:bg-hover/60">
                <Input
                  aria-label={`Name of concept ${at + 1}`}
                  value={item.name}
                  maxLength={120}
                  disabled={shared}
                  onChange={(event) => change(item.id, (entry) => ({ ...entry, name: event.target.value }))}
                  className="min-w-40 flex-1"
                />
                {shared && <Badge tone="accent">Shared course</Badge>}
                <Popover
                  align="end"
                  className="w-72 p-2"
                  trigger={
                    <Button size="sm" aria-label={`Prerequisites of ${item.name}`}>
                      {builds.length ? `Builds on ${builds.length}` : "No prerequisites"}
                    </Button>
                  }
                >
                  <p className="px-1 pb-1 text-xs text-ink-3">{item.name} builds on:</p>
                  {draft.length > 1 ? (
                    <ul className="scroll-area max-h-60 overflow-y-auto">
                      {draft
                        .filter((other) => other.id !== item.id)
                        .map((other) => (
                          <li key={other.id}>
                            <label
                              className={cn(
                                "flex min-h-8 cursor-pointer items-center gap-2 rounded-sm px-1 py-1 text-sm transition-colors duration-150 hover:bg-hover active:bg-selected",
                              )}
                            >
                              <input
                                type="checkbox"
                                className="accent-accent"
                                checked={item.prereqs.includes(other.id)}
                                onChange={() => toggle(item, other)}
                              />
                              <span className="min-w-0 flex-1 truncate">{other.name || "Untitled"}</span>
                            </label>
                          </li>
                        ))}
                    </ul>
                  ) : (
                    <p className="px-1 py-1 text-sm text-ink-2">Add another concept to link them.</p>
                  )}
                  {problem && <p className="mt-2 px-1 text-xs text-danger">{problem}</p>}
                </Popover>
                <IconButton label="Move up" disabled={at === 0} onClick={() => move(at, -1)}>
                  <ArrowUp size={14} />
                </IconButton>
                <IconButton label="Move down" disabled={at === draft.length - 1} onClick={() => move(at, 1)}>
                  <ArrowDown size={14} />
                </IconButton>
                <IconButton
                  label={shared ? "Shared concepts can't be removed" : "Remove concept"}
                  disabled={shared}
                  onClick={() => remove(item)}
                >
                  <Trash2 size={14} />
                </IconButton>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="mt-3 text-sm text-ink-2">This course has no concepts yet. Add one below or suggest some.</p>
      )}
      <form
        className="mt-3 flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          add();
        }}
      >
        <Input
          aria-label="New concept"
          value={name}
          maxLength={120}
          placeholder="Name a concept"
          onChange={(event) => setName(event.target.value)}
        />
        <Button type="submit" disabled={!name.trim()}>
          Add
        </Button>
      </form>
      <p className="mt-3 text-xs text-ink-3">
        Removing a concept keeps the answers you recorded for it, but they no longer count towards this course.
      </p>
      <div className="mt-3 flex justify-end gap-2">
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="primary" disabled={!dirty} onClick={save}>
          Save
        </Button>
      </div>
    </Card>
  );
}
