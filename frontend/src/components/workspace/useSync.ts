import { useCallback, useEffect, useRef, useState } from "react";
import { API_URL } from "./api";
import type { WorkspaceData } from "./models";
import {
  applyRemote,
  fingerprint,
  itemKey,
  pending,
  reconcile,
  type Shadow,
  type SyncItem,
} from "./sync-core";

export type SyncStatus =
  | "starting"
  | "syncing"
  | "synced"
  | "offline"
  | "unavailable";
export type SyncState = { status: SyncStatus; at: string | null };
type Saved = { cursor: number; shadow: Shadow };

const storageKey = (account: string) => `folio-sync:${account}`;
function readSaved(account: string): Saved {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey(account)) || "null");
    if (saved && typeof saved.cursor === "number" && saved.shadow) return saved;
  } catch {
    /* A corrupt marker only means the next sync compares everything again. */
  }
  return { cursor: 0, shadow: {} };
}
class Unavailable extends Error {}

/**
 * The route returns at most 5000 records per pull, and a Supabase project can
 * cap a response lower (1000 rows by default). A page this long may therefore
 * have been cut short, so another is requested.
 */
const PULL_PAGE = 1000;
/** The server accepts 200 records per upload; stay under it and under its body limit. */
const PUSH_RECORDS = 100;
const PUSH_BYTES = 1_500_000;

function batches(items: SyncItem[]): SyncItem[][] {
  const groups: SyncItem[][] = [];
  let group: SyncItem[] = [],
    size = 0;
  for (const item of items) {
    const bytes = item.deleted ? 60 : JSON.stringify(item.data).length + 60;
    if (group.length && (group.length >= PUSH_RECORDS || size + bytes > PUSH_BYTES)) {
      groups.push(group);
      group = [];
      size = 0;
    }
    group.push(item);
    size += bytes;
  }
  if (group.length) groups.push(group);
  return groups;
}

async function request<T>(path: string, body?: unknown): Promise<T> {
  const response = await fetch(`${API_URL}/v1/${path}`, {
    method: body === undefined ? "GET" : "PUT",
    credentials: "include",
    cache: "no-store",
    headers: {
      "Content-Type": "application/json",
      "X-Requested-With": "FolioWeb",
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const data = await response.json().catch(() => ({}));
  if (data.code === "SYNC_UNAVAILABLE") throw new Unavailable();
  if (!response.ok) throw new Error(data.message || "Sync failed");
  return data as T;
}

/**
 * Keeps this device's workspace and the account's cloud copy in step. The
 * local encrypted store stays the working copy, so everything keeps working
 * offline and uploads when the connection returns.
 */
export function useSync(
  account: string,
  data: WorkspaceData,
  update: (edit: (previous: WorkspaceData) => WorkspaceData) => void,
  ready: boolean,
) {
  const [state, setState] = useState<SyncState>({ status: "starting", at: null });
  const current = useRef(data),
    saved = useRef<Saved>({ cursor: 0, shadow: {} }),
    primed = useRef(false),
    running = useRef<Promise<void> | null>(null),
    stopped = useRef(false),
    again = useRef(false);
  current.current = data;

  const persist = useCallback(() => {
    try {
      localStorage.setItem(storageKey(account), JSON.stringify(saved.current));
    } catch {
      /* Storage full or blocked: sync still works for this session. */
    }
  }, [account]);

  const cycle = useCallback(
    async (full: boolean) => {
      // A pull returns one page; keep asking until a page comes back short.
      // On a full pull the pages are walked from zero, not from the saved cursor.
      for (let since = full ? 0 : saved.current.cursor; ; ) {
        const pulled = await request<{ items: SyncItem[]; cursor: number }>(
          `workspace?since=${since}`,
        );
        if (pulled.items.length) {
          const outcome = reconcile(current.current, saved.current.shadow, pulled.items);
          saved.current = { cursor: Math.max(saved.current.cursor, pulled.cursor), shadow: outcome.shadow };
          if (outcome.accepted.length) {
            current.current = applyRemote(current.current, outcome.accepted);
            const accepted = outcome.accepted;
            update((previous) => applyRemote(previous, accepted));
          }
        }
        if (pulled.items.length < PULL_PAGE || !(pulled.cursor > since)) break;
        since = pulled.cursor;
      }
      primed.current = true;
      const { upserts, deletes } = pending(current.current, saved.current.shadow);
      for (const batch of batches([...upserts, ...deletes])) {
        const result = await request<{ cursor: number }>("workspace", { items: batch });
        const shadow = { ...saved.current.shadow };
        for (const item of batch) {
          const key = itemKey(item.kind, item.id);
          if (item.deleted) delete shadow[key];
          else shadow[key] = fingerprint(item.data);
        }
        saved.current = { cursor: Math.max(saved.current.cursor, result.cursor), shadow };
      }
      persist();
    },
    [persist, update],
  );

  const sync = useCallback(
    (full = false) => {
      if (stopped.current) return Promise.resolve();
      if (running.current) {
        again.current = true;
        return running.current;
      }
      setState((previous) => ({ ...previous, status: previous.at ? "syncing" : "starting" }));
      running.current = cycle(full || !primed.current)
        .then(() => setState({ status: "synced", at: new Date().toISOString() }))
        .catch((problem) => {
          if (problem instanceof Unavailable) {
            stopped.current = true;
            setState({ status: "unavailable", at: null });
          } else setState((previous) => ({ ...previous, status: "offline" }));
        })
        .finally(() => {
          running.current = null;
          if (again.current) {
            again.current = false;
            void sync();
          }
        });
      return running.current;
    },
    [cycle],
  );

  useEffect(() => {
    if (!ready) return;
    saved.current = readSaved(account);
    primed.current = false;
    stopped.current = false;
    void sync(true);
    const interval = setInterval(() => {
      if (document.visibilityState === "visible") void sync();
    }, 45000);
    const wake = () => {
      if (document.visibilityState === "visible") void sync();
    };
    window.addEventListener("online", wake);
    document.addEventListener("visibilitychange", wake);
    return () => {
      clearInterval(interval);
      window.removeEventListener("online", wake);
      document.removeEventListener("visibilitychange", wake);
      stopped.current = true;
    };
  }, [account, ready, sync]);

  // Upload local edits shortly after they stop arriving.
  useEffect(() => {
    if (!ready || !primed.current || stopped.current) return;
    const timer = setTimeout(() => void sync(), 1800);
    return () => clearTimeout(timer);
  }, [data, ready, sync]);

  return { ...state, syncNow: () => sync() };
}
