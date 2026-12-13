import type { WorkspaceData } from "./models.ts";

export const SYNC_KINDS = [
  "space",
  "note",
  "card",
  "quiz",
  "chat",
  "task",
  "highlight",
  "prefs",
  "attempt",
  "application",
  "paper",
  "lesson",
  "session",
] as const;
export type SyncKind = (typeof SYNC_KINDS)[number];
export type SyncItem = {
  kind: SyncKind;
  id: string;
  data: unknown;
  deleted?: boolean;
  rev?: number;
};
export type Shadow = Record<string, string>;

/** JSON with sorted keys, so the same value always produces the same text. */
export function stable(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map((item) => stable(item === undefined ? null : item)).join(",")}]`;
  const record = value as Record<string, unknown>;
  return `{${Object.keys(record)
    .filter((key) => record[key] !== undefined)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${stable(record[key])}`)
    .join(",")}}`;
}

export function fingerprint(value: unknown): string {
  const text = stable(value);
  let a = 0x811c9dc5,
    b = 0x1b873593;
  for (let index = 0; index < text.length; index++) {
    const code = text.charCodeAt(index);
    a = Math.imul(a ^ code, 0x01000193);
    b = Math.imul(b ^ code, 0x85ebca6b) + index;
  }
  return `${(a >>> 0).toString(36)}${(b >>> 0).toString(36)}${text.length.toString(36)}`;
}

export const itemKey = (kind: string, id: string) => `${kind}:${id}`;

/**
 * Splits the workspace into independently synced records. Device activity
 * stays local: it is a log of what happened in this browser.
 */
export function entities(data: WorkspaceData): Map<string, SyncItem> {
  const map = new Map<string, SyncItem>();
  const add = (kind: SyncKind, id: string, value: unknown) =>
    map.set(itemKey(kind, id), { kind, id, data: value });
  data.spaces.forEach((item) => add("space", item.id, item));
  data.notes.forEach((item) => add("note", item.id, item));
  data.cards.forEach((item) => add("card", item.id, item));
  Object.values(data.quizzes).forEach((item) => add("quiz", item.id, item));
  Object.entries(data.chats).forEach(([key, messages]) => {
    if (messages.length) add("chat", key, { messages });
  });
  data.tasks.forEach((item) => add("task", item.id, item));
  data.highlights.forEach((item) => add("highlight", item.id, item));
  // Workspaces saved before these lists existed may not have them yet.
  (data.attempts || []).forEach((item) => add("attempt", item.id, item));
  (data.applications || []).forEach((item) => add("application", item.id, item));
  (data.papers || []).forEach((item) => add("paper", item.id, item));
  (data.lessons || []).forEach((item) => add("lesson", item.id, item));
  (data.sessions || []).forEach((item) => add("session", item.id, item));
  add("prefs", "main", {
    favorites: data.favorites,
    dismissedImports: data.dismissedImports,
    recycled: data.recycled,
    recents: data.recents,
    reviews: data.reviews,
    preferences: data.preferences,
  });
  return map;
}

/** Records that differ from what the server last confirmed. */
export function pending(data: WorkspaceData, shadow: Shadow) {
  const current = entities(data),
    upserts: SyncItem[] = [],
    deletes: SyncItem[] = [];
  for (const [key, item] of current)
    if (shadow[key] !== fingerprint(item.data)) upserts.push(item);
  for (const key of Object.keys(shadow))
    if (!current.has(key)) {
      const at = key.indexOf(":");
      deletes.push({
        kind: key.slice(0, at) as SyncKind,
        id: key.slice(at + 1),
        data: null,
        deleted: true,
      });
    }
  return { upserts, deletes };
}

const withId = <T extends { id: string }>(list: T[] | undefined, item: T) =>
  (list || []).some((entry) => entry.id === item.id)
    ? (list || []).map((entry) => (entry.id === item.id ? item : entry))
    : [...(list || []), item];
const without = <T extends { id: string }>(list: T[] | undefined, id: string) =>
  (list || []).filter((entry) => entry.id !== id);

export function applyRemote(data: WorkspaceData, items: SyncItem[]): WorkspaceData {
  let next = data;
  for (const item of items) {
    const value = item.data as never,
      gone = item.deleted || item.data == null;
    if (item.kind === "space")
      next = { ...next, spaces: gone ? without(next.spaces, item.id) : withId(next.spaces, value) };
    else if (item.kind === "note")
      next = { ...next, notes: gone ? without(next.notes, item.id) : withId(next.notes, value) };
    else if (item.kind === "card")
      next = { ...next, cards: gone ? without(next.cards, item.id) : withId(next.cards, value) };
    else if (item.kind === "task")
      next = { ...next, tasks: gone ? without(next.tasks, item.id) : withId(next.tasks, value) };
    else if (item.kind === "highlight")
      next = {
        ...next,
        highlights: gone ? without(next.highlights, item.id) : withId(next.highlights, value),
      };
    else if (item.kind === "attempt")
      next = { ...next, attempts: gone ? without(next.attempts, item.id) : withId(next.attempts, value) };
    else if (item.kind === "application")
      next = {
        ...next,
        applications: gone ? without(next.applications, item.id) : withId(next.applications, value),
      };
    else if (item.kind === "paper")
      next = { ...next, papers: gone ? without(next.papers, item.id) : withId(next.papers, value) };
    else if (item.kind === "lesson")
      next = { ...next, lessons: gone ? without(next.lessons, item.id) : withId(next.lessons, value) };
    else if (item.kind === "session")
      next = { ...next, sessions: gone ? without(next.sessions, item.id) : withId(next.sessions, value) };
    else if (item.kind === "quiz") {
      const quizzes = { ...next.quizzes };
      if (gone) delete quizzes[item.id];
      else quizzes[item.id] = value;
      next = { ...next, quizzes };
    } else if (item.kind === "chat") {
      const chats = { ...next.chats };
      if (gone) delete chats[item.id];
      else chats[item.id] = (item.data as { messages: never[] }).messages || [];
      next = { ...next, chats };
    } else if (item.kind === "prefs" && !gone) {
      const prefs = item.data as Partial<WorkspaceData>;
      next = {
        ...next,
        favorites: prefs.favorites || [],
        dismissedImports: prefs.dismissedImports || [],
        recycled: prefs.recycled || [],
        recents: prefs.recents || [],
        reviews: prefs.reviews || [],
        preferences: prefs.preferences || {},
      };
    }
  }
  return next;
}

/**
 * Decides which server records to take. A record this device has changed
 * since its last confirmed sync keeps the local version, which is then
 * uploaded; everything else follows the server.
 */
export function reconcile(data: WorkspaceData, shadow: Shadow, remote: SyncItem[]) {
  const current = entities(data),
    accepted: SyncItem[] = [],
    nextShadow: Shadow = { ...shadow };
  for (const item of remote) {
    const key = itemKey(item.kind, item.id),
      local = current.get(key),
      known = shadow[key],
      changedHere =
        known !== undefined &&
        (local ? fingerprint(local.data) !== known : true);
    const remoteGone = item.deleted || item.data == null;
    if (changedHere) continue;
    if (remoteGone) {
      if (local && known === undefined) continue;
      delete nextShadow[key];
      if (local) accepted.push(item);
      continue;
    }
    const print = fingerprint(item.data);
    nextShadow[key] = print;
    if (!local || fingerprint(local.data) !== print) accepted.push(item);
  }
  return { accepted, shadow: nextShadow };
}
