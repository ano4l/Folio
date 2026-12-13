"use client";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { api } from "../workspace/api";
import type { Space, VaultDocument } from "../workspace/models";
import {
  DOC_CACHE,
  cacheKey,
  courseDownloadSummary,
  downloadsStorageKey,
  type DownloadMap,
} from "../workspace/access";

const subscribe = (notify: () => void) => {
  window.addEventListener("online", notify);
  window.addEventListener("offline", notify);
  return () => {
    window.removeEventListener("online", notify);
    window.removeEventListener("offline", notify);
  };
};

/** True while the browser reports a connection. The server render assumes online. */
export function useOnline(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => navigator.onLine,
    () => true,
  );
}

export function OfflineBar() {
  const online = useOnline();
  if (online) return null;
  return (
    <p
      role="status"
      className="animate-in border-b border-line bg-subtle px-4 py-1.5 text-center text-sm text-ink-2"
    >
      Offline. Reading, notes and cards still work; the tutor needs a connection.
    </p>
  );
}

/** Registers the service worker. Production only, so development caching never gets in the way. */
export function RegisterWorker() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    const register = () => void navigator.serviceWorker.register("/sw.js").catch(() => undefined);
    if (document.readyState === "complete") register();
    else {
      window.addEventListener("load", register, { once: true });
      return () => window.removeEventListener("load", register);
    }
  }, []);
  return null;
}

/* ------------------------------------------------------------------ */
/* Course downloads                                                    */
/* ------------------------------------------------------------------ */

const CHANGED = "folio-downloads-changed";

function readRecords(): DownloadMap {
  try {
    const parsed = JSON.parse(localStorage.getItem(downloadsStorageKey) || "{}");
    return parsed && typeof parsed === "object" ? (parsed as DownloadMap) : {};
  } catch {
    return {};
  }
}
function writeRecords(records: DownloadMap) {
  try {
    localStorage.setItem(downloadsStorageKey, JSON.stringify(records));
  } catch {
    // Storage full or blocked: the file may still be cached, the record is lost.
  }
  window.dispatchEvent(new Event(CHANGED));
}

export const cacheAvailable = () => typeof caches !== "undefined";

/** What is saved for a course: how many files, and how many bytes. */
export function courseDownloadState(space: Pick<Space, "id" | "documentIds">) {
  return courseDownloadSummary(readRecords(), space.documentIds);
}

export function useCourseDownload(space: Pick<Space, "id" | "documentIds">) {
  const [state, setState] = useState({ saved: 0, total: space.documentIds.length, bytes: 0 });
  const ids = space.documentIds.join(",");
  useEffect(() => {
    const read = () => setState(courseDownloadState({ id: space.id, documentIds: ids ? ids.split(",") : [] }));
    read();
    window.addEventListener(CHANGED, read);
    return () => window.removeEventListener(CHANGED, read);
  }, [space.id, ids]);
  return state;
}

export type DownloadProgress = { done: number; total: number; title: string };
export type DownloadResult = { saved: number; failed: number; bytes: number; cancelled: boolean };

/**
 * Saves the original file of each document in the course on this device.
 * Called only from a button. Files already saved are skipped.
 */
export async function downloadCourse(
  space: Pick<Space, "id">,
  documents: Pick<VaultDocument, "id" | "title">[],
  onProgress?: (progress: DownloadProgress) => void,
  signal?: AbortSignal,
): Promise<DownloadResult> {
  if (!cacheAvailable()) throw new Error("This browser can't save files for offline use.");
  const cache = await caches.open(DOC_CACHE);
  const records = readRecords();
  let saved = 0,
    failed = 0,
    bytes = 0;
  for (let index = 0; index < documents.length; index++) {
    if (signal?.aborted) return { saved, failed, bytes, cancelled: true };
    const doc = documents[index];
    onProgress?.({ done: index, total: documents.length, title: doc.title });
    if (records[doc.id] && (await cache.match(cacheKey(doc.id)))) continue;
    try {
      const link = await api<{ url: string }>("documents/source", { documentId: doc.id }, signal);
      const response = await fetch(link.url, { signal, credentials: "omit" });
      if (!response.ok) throw new Error(`Download failed (${response.status})`);
      const blob = await response.blob();
      await cache.put(
        cacheKey(doc.id),
        new Response(blob, { headers: { "Content-Type": blob.type || "application/octet-stream" } }),
      );
      records[doc.id] = { bytes: blob.size, at: new Date().toISOString(), spaceId: space.id };
      writeRecords(records);
      saved++;
      bytes += blob.size;
    } catch {
      if (signal?.aborted) return { saved, failed, bytes, cancelled: true };
      failed++;
    }
  }
  onProgress?.({ done: documents.length, total: documents.length, title: "" });
  return { saved, failed, bytes, cancelled: false };
}

export async function removeCourseDownload(space: Pick<Space, "id" | "documentIds">) {
  const records = readRecords();
  const cache = cacheAvailable() ? await caches.open(DOC_CACHE) : null;
  for (const id of space.documentIds) {
    if (cache) await cache.delete(cacheKey(id)).catch(() => false);
    delete records[id];
  }
  writeRecords(records);
}

/** The saved original for a document, or null when it was never downloaded. */
export async function cachedDocument(documentId: string): Promise<ArrayBuffer | null> {
  if (!cacheAvailable()) return null;
  try {
    const hit = await (await caches.open(DOC_CACHE)).match(cacheKey(documentId));
    return hit ? await hit.arrayBuffer() : null;
  } catch {
    return null;
  }
}

/** Bytes this site uses on the device, from the browser's own estimate. Null when it can't say. */
export function useStorageEstimate(refreshKey: unknown): { usage: number; quota: number } | null {
  const [estimate, setEstimate] = useState<{ usage: number; quota: number } | null>(null);
  const load = useCallback(async () => {
    try {
      const result = await navigator.storage?.estimate?.();
      setEstimate(result?.usage === undefined ? null : { usage: result.usage, quota: result.quota || 0 });
    } catch {
      setEstimate(null);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load, refreshKey]);
  return estimate;
}
