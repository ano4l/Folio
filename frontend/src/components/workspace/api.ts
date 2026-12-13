import { createClient } from "@supabase/supabase-js";
import type { VaultDocument } from "./models";
export const API_URL = (process.env.NEXT_PUBLIC_API_URL || "/api").replace(
  /\/$/,
  "",
);
export async function api<T>(
  path: string,
  body?: unknown,
  signal?: AbortSignal,
  method = body === undefined ? "GET" : "POST",
): Promise<T> {
  const response = await fetch(`${API_URL}/v1/${path}`, {
    method,
    credentials: "include",
    signal,
    headers: {
      "Content-Type": "application/json",
      "X-Requested-With": "FolioWeb",
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok)
    throw new Error(data.message || `Request failed (${response.status})`);
  return data as T;
}
export const listDocuments = async (signal?: AbortSignal) =>
  (
    await api<{ documents: VaultDocument[] }>("documents", undefined, signal)
  ).documents.map((d) => ({
    ...d,
    id: String(d.id),
    entities: d.entities || [],
  }));
const pause = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal.aborted) {
      reject(new DOMException("Cancelled", "AbortError"));
      return;
    }
    const cancelled = () => {
      clearTimeout(timer);
      reject(new DOMException("Cancelled", "AbortError"));
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", cancelled);
      resolve();
    }, ms);
    signal.addEventListener("abort", cancelled, { once: true });
  });
export async function recoverProcessing(
  documentId: string,
  signal: AbortSignal,
  onStage: (stage: string) => void,
) {
  for (let attempt = 0; attempt < 3; attempt++) {
    signal.throwIfAborted();
    onStage(attempt ? "Retrying summary" : "Reading and summarising");
    let result: { status: string } | undefined;
    try {
      result = await api("documents/process", { documentId }, signal);
    } catch (error) {
      if (signal.aborted) throw error;
    }
    if (result?.status === "READY") return "Ready";
    let snapshot = (await listDocuments(signal)).find(
      (d) => d.id === documentId,
    );
    for (
      let poll = 0;
      snapshot &&
      ["Scanning", "Analyzing"].includes(snapshot.status) &&
      poll < 25;
      poll++
    ) {
      onStage("Saved securely. Finishing summary");
      await pause(5000, signal);
      snapshot = (await listDocuments(signal)).find((d) => d.id === documentId);
    }
    if (snapshot?.status === "Ready") return "Ready";
    if (
      snapshot?.status === "Needs review" &&
      !snapshot.summary
        .toLowerCase()
        .includes("ai summarisation is temporarily unavailable")
    )
      return "Needs review";
    if (attempt < 2) {
      onStage("Saved securely. Waiting to retry summary");
      await pause(attempt ? 90000 : 30000, signal);
    }
  }
  return "Awaiting processing";
}
/** Puts a file in secure storage and returns its document id, without reading it. */
export async function storeDocument(
  file: File,
  title: string,
  category: string,
  signal: AbortSignal,
  onStage: (stage: string) => void,
) {
  if (file.size > 20 * 1024 * 1024)
    throw new Error("Choose a file up to 20 MB.");
  if (file.type === "application/pdf") {
    const { PDFDocument } = await import("pdf-lib");
    const pdf = await PDFDocument.load(await file.arrayBuffer());
    if (pdf.getPageCount() > 100)
      throw new Error("Choose a PDF with up to 100 pages.");
  }
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL,
    key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) throw new Error("Document storage is not configured.");
  onStage("Preparing secure upload");
  const upload = await api<{ documentId: string; path: string; token: string }>(
    "documents/upload-url",
    {
      title,
      category,
      fileName: file.name,
      mimeType: file.type,
      byteSize: file.size,
    },
    signal,
  );
  signal.throwIfAborted();
  onStage("Uploading original");
  const client = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { error } = await client.storage
    .from("folio-documents")
    .uploadToSignedUrl(upload.path, upload.token, file, {
      contentType: file.type,
      upsert: false,
    });
  signal.throwIfAborted();
  if (error) throw new Error(error.message);
  await api("documents/complete", { documentId: upload.documentId }, signal);
  signal.throwIfAborted();
  return upload.documentId;
}
export async function uploadDocument(
  file: File,
  title: string,
  category: string,
  signal: AbortSignal,
  onStage: (stage: string) => void,
  onStored: (id: string) => void,
) {
  const documentId = await storeDocument(file, title, category, signal, onStage);
  onStored(documentId);
  await recoverProcessing(documentId, signal, onStage);
  return documentId;
}

export type BoardReading =
  | { ok: true; title: string; note: string; unclear: number; documentTitle: string }
  | { ok: false; reason: "unreadable" | "unavailable" | "failed"; message: string };

/**
 * Asks for a stored photo to be read into a note. The status code matters
 * here, which `api()` drops: a photo with nothing legible in it is not the
 * same as the assistant being busy.
 */
export async function readBoardPhoto(
  documentId: string,
  options: { courseName?: string; retitle?: boolean },
  signal: AbortSignal,
): Promise<BoardReading> {
  let response: Response;
  try {
    response = await fetch(`${API_URL}/v1/ai/task`, {
      method: "POST",
      credentials: "include",
      signal,
      headers: { "Content-Type": "application/json", "X-Requested-With": "FolioWeb" },
      body: JSON.stringify({ task: "board", documentId, courseName: options.courseName?.slice(0, 160), retitle: options.retitle === true }),
    });
  } catch (problem) {
    if (signal.aborted) throw problem;
    return { ok: false, reason: "unavailable", message: "You're offline, or Folio can't be reached." };
  }
  const body = await response.json().catch(() => ({}));
  if (response.ok && typeof body.note === "string" && body.note.trim())
    return {
      ok: true,
      title: typeof body.title === "string" ? body.title : "",
      note: body.note,
      unclear: Number.isFinite(body.unclear) ? Number(body.unclear) : 0,
      documentTitle: typeof body.documentTitle === "string" ? body.documentTitle : "",
    };
  const message = typeof body.message === "string" && body.message ? body.message : `Request failed (${response.status})`;
  if (body.code === "NOT_READABLE") return { ok: false, reason: "unreadable", message };
  if (response.status === 503 || response.status === 429 || response.status >= 500) return { ok: false, reason: "unavailable", message };
  return { ok: false, reason: "failed", message };
}
