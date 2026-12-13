"use client";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useRouter } from "next/navigation";
import { api, listDocuments, readBoardPhoto, recoverProcessing, storeDocument, uploadDocument } from "../workspace/api";
import { BOARD_CATEGORY, MAX_BOARD_PHOTOS, boardNote, photoTitle, shrinkPhoto, type BoardPart } from "../workspace/board";
import {
  newId,
  type Activity,
  type Note,
  type Space,
  type Task,
  type User,
  type VaultDocument,
  type WorkspaceData,
} from "../workspace/models";
import { useWorkspaceData } from "../workspace/storage";
import { useSync, type SyncState } from "../workspace/useSync";
import { extractDeadlines } from "../workspace/deadlines";
import { spaceColors } from "../workspace/study";

export const DOC_DRAG = "application/x-folio-doc";
export type Update = (edit: (data: WorkspaceData) => WorkspaceData) => void;
export type Job = {
  id: string;
  title: string;
  stage: string;
  documentId?: string;
  state: "running" | "done" | "error" | "cancelled";
  spaceId?: string;
  /** Where the finished job leads when it made something other than a document. */
  href?: string;
};
export type ToastItem = {
  id: string;
  text: string;
  action?: { label: string; run: () => void };
};
export type Peek =
  | { kind: "doc"; id: string; page: number | null; nonce: number }
  | { kind: "note"; id: string }
  | null;
export type Seed = {
  text: string;
  documentId: string;
  documentTitle: string;
  sourcePage: number | null;
  spaceId?: string;
  title?: string;
  /** A quoted passage keeps its page link; an answer is pasted as written. */
  kind?: "passage" | "answer";
};
export type DialogState =
  | { type: "upload"; spaceId?: string; files?: File[] }
  | { type: "board"; spaceId?: string; files?: File[] }
  | { type: "tools" }
  | { type: "space"; space?: Space }
  | { type: "task"; task?: Task; documentId?: string; spaceId?: string; exam?: boolean }
  | { type: "document"; document: VaultDocument }
  | { type: "delete-document"; document: VaultDocument }
  | { type: "delete-space"; space: Space }
  | { type: "exam"; space: Space }
  | { type: "palette" }
  | null;
type NoteEditorHandle = { noteId: string; title: string; append: (seed: Seed) => void };

type App = {
  user: User;
  logout: () => Promise<void>;
  registerPasskey: () => void;
  data: WorkspaceData;
  update: Update;
  sync: SyncState & { syncNow: () => Promise<void> };
  documents: VaultDocument[];
  loading: boolean;
  documentError: string;
  refresh: () => Promise<void>;
  jobs: Job[];
  upload: (files: File[], options?: { spaceId?: string; title?: string; category?: string }) => void;
  /** Saves photos of a lecture board to a course and drafts one note from them. */
  addBoardPhotos: (files: File[], spaceId: string) => void;
  /** Drafts a note from a photo that is already in the library. */
  noteFromPhoto: (doc: VaultDocument) => void;
  cancelJob: (id: string) => void;
  retryProcessing: (doc: VaultDocument) => Promise<void>;
  toast: (text: string, action?: ToastItem["action"]) => void;
  toasts: ToastItem[];
  dismissToast: (id: string) => void;
  log: (action: string, category: Activity["category"], detail: string) => void;
  openDoc: (id: string, page?: number | null) => void;
  showSource: (id: string, page?: number | null) => void;
  docTarget: { id: string; page: number | null; nonce: number } | null;
  peek: Peek;
  setPeek: (peek: Peek) => void;
  tutorOpen: boolean;
  setTutorOpen: (open: boolean) => void;
  tutorSeed: { question: string; documentId?: string | null; send?: boolean; nonce: number } | null;
  ask: (question: string, options?: { documentId?: string | null; send?: boolean }) => void;
  dialog: DialogState;
  setDialog: (dialog: DialogState) => void;
  createSpace: (name: string, extra?: Partial<Space>) => string;
  fileToSpace: (documentId: string, spaceId: string) => void;
  toggleFavorite: (documentId: string) => void;
  openOriginal: (doc: VaultDocument) => Promise<void>;
  restoreDocument: (id: string, title: string) => Promise<void>;
  deleteDocument: (doc: VaultDocument) => Promise<void>;
  capture: (seed: Seed) => void;
  remember: (kind: "doc" | "note", id: string, page?: number | null) => void;
  createNote: (spaceId: string, partial?: Partial<Note>) => string;
  noteEditor: React.RefObject<NoteEditorHandle | null>;
  sidebarOpen: boolean;
  setSidebarOpen: (open: boolean) => void;
};

const Context = createContext<App | null>(null);
export function useApp() {
  const value = useContext(Context);
  if (!value) throw new Error("useApp must be used inside AppProvider");
  return value;
}

const ACCEPTED = new Set([
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "image/jpeg",
  "image/png",
]);

export function AppProvider({
  user,
  logout,
  registerPasskey,
  children,
  fallback,
}: {
  user: User;
  logout: () => Promise<void>;
  registerPasskey: () => void;
  children: ReactNode;
  fallback: (error: string) => ReactNode;
}) {
  const router = useRouter();
  const store = useWorkspaceData(user.id);
  const { data, ready, error: storageError, flush } = store;
  // The storage hook hands back a new function each render; everything below
  // depends on a stable one.
  const storeUpdate = useRef(store.update);
  storeUpdate.current = store.update;
  const update = useCallback<Update>((edit) => storeUpdate.current(edit), []);
  const sync = useSync(user.id, data, update, ready);
  const [documents, setDocuments] = useState<VaultDocument[]>([]),
    [loading, setLoading] = useState(true),
    [documentError, setDocumentError] = useState("");
  const [jobs, setJobs] = useState<Job[]>([]),
    [toasts, setToasts] = useState<ToastItem[]>([]),
    [peek, setPeek] = useState<Peek>(null),
    [tutorOpen, setTutorOpenState] = useState(false),
    [tutorSeed, setTutorSeed] = useState<App["tutorSeed"]>(null),
    [docTarget, setDocTarget] = useState<App["docTarget"]>(null),
    [dialog, setDialog] = useState<DialogState>(null),
    [sidebarOpen, setSidebarOpen] = useState(false);
  const controllers = useRef(new Map<string, AbortController>()),
    lifetime = useRef(new AbortController()),
    loadVersion = useRef(0),
    documentsRef = useRef(documents),
    dataRef = useRef(data),
    noteEditor = useRef<NoteEditorHandle | null>(null),
    // Defined further down; the board photo flow above them calls the latest.
    createNoteRef = useRef<App["createNote"]>(() => ""),
    createSpaceRef = useRef<App["createSpace"]>(() => "");
  documentsRef.current = documents;
  dataRef.current = data;

  useEffect(() => {
    setTutorOpenState(localStorage.getItem("folio-tutor") === "open" && window.innerWidth >= 1100);
  }, []);
  const setTutorOpen = useCallback((open: boolean) => {
    setTutorOpenState(open);
    try {
      localStorage.setItem("folio-tutor", open ? "open" : "closed");
    } catch {
      /* Preference only. */
    }
  }, []);

  const dismissToast = useCallback(
    (id: string) => setToasts((previous) => previous.filter((item) => item.id !== id)),
    [],
  );
  const toast = useCallback(
    (text: string, action?: ToastItem["action"]) => {
      const id = newId();
      setToasts((previous) => [...previous.slice(-2), { id, text, action }]);
      setTimeout(() => dismissToast(id), action ? 9000 : 4500);
    },
    [dismissToast],
  );

  const log = useCallback(
    (action: string, category: Activity["category"], detail: string) =>
      update((previous) => ({
        ...previous,
        activity: [
          { id: newId(), at: new Date().toISOString(), action, category, detail },
          ...previous.activity,
        ].slice(0, 300),
      })),
    [update],
  );

  const refresh = useCallback(async () => {
    const version = ++loadVersion.current;
    setLoading(true);
    setDocumentError("");
    try {
      const items = await listDocuments(lifetime.current.signal);
      if (!lifetime.current.signal.aborted && loadVersion.current === version) setDocuments(items);
    } catch (problem) {
      if (!lifetime.current.signal.aborted && loadVersion.current === version)
        setDocumentError(problem instanceof Error ? problem.message : "Couldn't load your documents.");
    } finally {
      if (!lifetime.current.signal.aborted && loadVersion.current === version) setLoading(false);
    }
  }, []);
  useEffect(() => {
    lifetime.current = new AbortController();
    const active = controllers.current;
    void refresh();
    return () => {
      lifetime.current.abort();
      active.forEach((controller) => controller.abort());
    };
  }, [refresh]);

  // Dated obligations found in sources become planner tasks once.
  useEffect(() => {
    if (!ready || !documents.length) return;
    const candidates = extractDeadlines(documents).filter((candidate) => candidate.due);
    update((previous) => {
      const fresh = candidates.filter(
        (candidate) =>
          !previous.dismissedImports.includes(candidate.key) &&
          !previous.tasks.some((task) => task.importKey === candidate.key),
      );
      if (!fresh.length) return previous;
      return {
        ...previous,
        tasks: [
          ...previous.tasks,
          ...fresh.map((candidate) => ({
            id: newId(),
            title: candidate.action,
            due: candidate.due!,
            priority: "Normal" as const,
            completed: false,
            documentId: candidate.documentId,
            sourcePage: candidate.page,
            excerpt: candidate.excerpt,
            importKey: candidate.key,
            spaceId: previous.spaces.find((space) => space.documentIds.includes(candidate.documentId))?.id,
          })),
        ],
      };
    });
  }, [ready, documents, update]);

  const remember = useCallback(
    (kind: "doc" | "note", id: string, page?: number | null) =>
      update((previous) => ({
        ...previous,
        recents: [
          { kind, id, at: new Date().toISOString(), page: page ?? null },
          ...previous.recents.filter((item) => !(item.kind === kind && item.id === id)),
        ].slice(0, 12),
      })),
    [update],
  );

  const openDoc = useCallback(
    (id: string, page: number | null = null) => {
      const doc = documentsRef.current.find((item) => item.id === id);
      if (!doc) {
        toast("That source isn't in your library any more.");
        return;
      }
      remember("doc", id, page);
      setDocTarget({ id, page, nonce: Date.now() });
      router.push(`/doc/${id}`);
    },
    [remember, router, toast],
  );
  const showSource = useCallback(
    (id: string, page: number | null = null) => {
      const doc = documentsRef.current.find((item) => item.id === id);
      if (!doc) {
        toast("That source isn't in your library any more.");
        return;
      }
      if (window.location.pathname === `/doc/${id}`) {
        setDocTarget({ id, page, nonce: Date.now() });
        return;
      }
      setPeek({ kind: "doc", id, page, nonce: Date.now() });
    },
    [toast],
  );

  const ask = useCallback(
    (question: string, options?: { documentId?: string | null; send?: boolean }) => {
      setTutorSeed({ question, documentId: options?.documentId, send: options?.send, nonce: Date.now() });
      setTutorOpen(true);
    },
    [setTutorOpen],
  );

  const changeJob = useCallback((id: string, changes: Partial<Job>) => {
    if (!lifetime.current.signal.aborted)
      setJobs((previous) => previous.map((job) => (job.id === id ? { ...job, ...changes } : job)));
  }, []);

  const fileToSpace = useCallback(
    (documentId: string, spaceId: string) =>
      update((previous) => ({
        ...previous,
        spaces: previous.spaces.map((space) =>
          space.id === spaceId
            ? { ...space, documentIds: [...new Set([...space.documentIds, documentId])] }
            : space,
        ),
      })),
    [update],
  );

  const startUpload = useCallback(
    async (file: File, title: string, category: string, spaceId?: string) => {
      const id = newId(),
        controller = new AbortController();
      controllers.current.set(id, controller);
      setJobs((previous) =>
        [{ id, title, stage: "Preparing secure upload", state: "running" as const, spaceId }, ...previous].slice(0, 12),
      );
      let storedId: string | undefined;
      try {
        await uploadDocument(
          file,
          title,
          category,
          controller.signal,
          (stage) => changeJob(id, { stage }),
          (documentId) => {
            storedId = documentId;
            changeJob(id, { documentId });
            if (spaceId) fileToSpace(documentId, spaceId);
            void refresh();
          },
        );
        if (controller.signal.aborted) return;
        changeJob(id, { stage: "Ready in your library", state: "done" });
        log("Document uploaded", "Document", title);
        await refresh();
        toast(`${title} is ready.`, storedId ? { label: "Open", run: () => openDoc(storedId!) } : undefined);
      } catch (problem) {
        if (controller.signal.aborted) {
          changeJob(id, {
            stage: storedId ? "Stopped waiting. Original saved" : "Upload cancelled",
            state: "cancelled",
          });
          return;
        }
        changeJob(id, {
          stage: problem instanceof Error ? problem.message : "Upload failed",
          state: "error",
          documentId: storedId,
        });
        await refresh();
        toast(
          storedId
            ? `${title} was saved, but reading it didn't finish. Retry from the library.`
            : `${title} couldn't be uploaded.`,
        );
      } finally {
        controllers.current.delete(id);
      }
    },
    [changeJob, fileToSpace, log, openDoc, refresh, toast],
  );

  const upload = useCallback<App["upload"]>(
    (files, options) => {
      const accepted = files.filter((file) => {
        const docx = /\.docx$/i.test(file.name);
        if (!ACCEPTED.has(file.type) && !docx) {
          toast(`${file.name} isn't a PDF, Word document or image.`);
          return false;
        }
        if (file.size > 20 * 1024 * 1024) {
          toast(`${file.name} is larger than 20 MB.`);
          return false;
        }
        return true;
      });
      if (!accepted.length) return;
      accepted.forEach((file, index) =>
        void startUpload(
          file,
          (accepted.length === 1 && options?.title?.trim()) || file.name.replace(/\.[^.]+$/, ""),
          options?.category || (options?.spaceId ? "Lecture Notes" : "Document"),
          options?.spaceId,
        ).catch(() => undefined),
      );
      toast(
        accepted.length === 1
          ? "Upload started. Keep working while Folio reads it."
          : `${accepted.length} uploads started.`,
      );
    },
    [startUpload, toast],
  );

  // Board photos: each one is shrunk, stored in the course and read; what
  // could be read becomes one note. A photo that could not be read stays in
  // the course as a source, so nothing taken in a lecture is lost.
  const draftFromPhotos = useCallback(
    async (sources: Array<File | VaultDocument>, spaceId: string) => {
      const id = newId(),
        controller = new AbortController(),
        signal = controller.signal,
        count = sources.length,
        now = new Date();
      controllers.current.set(id, controller);
      const stamp = now.toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }),
        dateLabel = now.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
      const space = dataRef.current.spaces.find((item) => item.id === spaceId);
      setJobs((previous) =>
        [
          {
            id,
            title: count === 1 ? (sources[0] instanceof File ? "Board photo" : sources[0].title) : `${count} board photos`,
            stage: "Preparing",
            state: "running" as const,
            spaceId,
          },
          ...previous,
        ].slice(0, 12),
      );
      const parts: BoardPart[] = [];
      let saved = 0,
        unreadable = 0,
        assistantDown = false,
        problem = "",
        firstId: string | undefined;
      try {
        for (let index = 0; index < count; index++) {
          const source = sources[index],
            which = count > 1 ? ` ${index + 1} of ${count}` : "";
          let documentId: string;
          if (source instanceof File) {
            changeJob(id, { stage: `Saving photo${which}` });
            try {
              const photo = await shrinkPhoto(source);
              signal.throwIfAborted();
              documentId = await storeDocument(photo, photoTitle(stamp, index, count), BOARD_CATEGORY, signal, () => undefined);
            } catch (failure) {
              if (signal.aborted) throw failure;
              problem = failure instanceof Error ? failure.message : "A photo couldn't be saved.";
              continue;
            }
            fileToSpace(documentId, spaceId);
          } else documentId = source.id;
          saved++;
          firstId ??= documentId;
          changeJob(id, { documentId: firstId });
          if (assistantDown) continue;
          changeJob(id, { stage: `Reading photo${which}` });
          const reading = await readBoardPhoto(
            documentId,
            { courseName: space?.name, retitle: source instanceof File },
            signal,
          );
          if (reading.ok)
            parts.push({
              documentId,
              documentTitle: reading.documentTitle || (source instanceof File ? photoTitle(stamp, index, count) : source.title),
              title: reading.title,
              note: reading.note,
              unclear: reading.unclear,
            });
          else if (reading.reason === "unreadable") unreadable++;
          else {
            problem = reading.message;
            // The rest are still saved; asking again for each would only wait.
            assistantDown = reading.reason === "unavailable";
          }
        }
      } catch (failure) {
        if (!signal.aborted) problem = failure instanceof Error ? failure.message : "Something went wrong.";
      } finally {
        controllers.current.delete(id);
      }
      if (lifetime.current.signal.aborted) return;
      void refresh();
      const uploaded = sources[0] instanceof File;
      if (parts.length) {
        const draft = boardNote(parts, dateLabel);
        const noteId = createNoteRef.current(spaceId, {
          title: draft.title,
          text: draft.text,
          documentId: parts[0].documentId,
          documentTitle: parts[0].documentTitle,
          origin: "board",
        });
        const href = `/s/${spaceId}/notes/${noteId}`;
        changeJob(id, {
          stage: parts.length === saved ? "Note drafted" : `Note drafted from ${parts.length} of ${saved} photos`,
          state: "done",
          href,
        });
        log("Board note drafted", "AI Queries", parts[0].documentTitle);
        toast(
          parts.length === saved
            ? "Your board note is drafted. Check it against the photo."
            : `A note is drafted from ${parts.length} of ${saved} photos. The rest are saved in the course.`,
          { label: "Open note", run: () => router.push(href) },
        );
        return;
      }
      const cancelled = signal.aborted;
      const where = space ? ` in ${space.name}` : "";
      const outcome = !saved
        ? cancelled
          ? "Cancelled"
          : problem || "The photos couldn't be added."
        : cancelled
          ? uploaded ? "Stopped. Photos already saved stay in the course" : "Stopped"
          : unreadable === saved
            ? "No writing could be read in " + (saved === 1 ? "this photo" : "these photos")
            : uploaded ? "Saved, but the note wasn't written" : "The note wasn't written";
      changeJob(id, { stage: outcome, state: cancelled ? "cancelled" : "error" });
      if (cancelled) return;
      toast(
        !saved
          ? problem || "The photos couldn't be added."
          : unreadable === saved
            ? `Folio couldn't read any writing${uploaded ? `, but ${saved === 1 ? "the photo is" : "the photos are"} saved${where}` : " in that photo"}. A sharper, closer photo usually works.`
            : `${uploaded ? `${saved === 1 ? "The photo is" : "The photos are"} saved${where}, but the` : "The"} note couldn't be written just now. Open the photo's menu and choose Make a note from this photo to try again.`,
      );
    },
    [changeJob, fileToSpace, log, refresh, router, toast],
  );

  const addBoardPhotos = useCallback<App["addBoardPhotos"]>(
    (files, spaceId) => {
      const photos = files.filter((file) => file.type.startsWith("image/") || /\.(jpe?g|png|heic|heif|webp)$/i.test(file.name));
      if (photos.length < files.length) toast("Only photos can be added as board photos.");
      if (!photos.length) return;
      if (photos.length > MAX_BOARD_PHOTOS) toast(`Only the first ${MAX_BOARD_PHOTOS} photos were added.`);
      void draftFromPhotos(photos.slice(0, MAX_BOARD_PHOTOS), spaceId);
      toast(
        photos.length === 1
          ? "Saving the photo and drafting your note. Keep working."
          : "Saving the photos and drafting your note. Keep working.",
      );
    },
    [draftFromPhotos, toast],
  );

  const noteFromPhoto = useCallback<App["noteFromPhoto"]>(
    (doc) => {
      const current = dataRef.current;
      const spaceId =
        current.spaces.find((space) => space.documentIds.includes(doc.id))?.id ||
        current.spaces[0]?.id ||
        createSpaceRef.current("My notes");
      void draftFromPhotos([doc], spaceId);
      toast("Reading the photo. The note will appear in the course.");
    },
    [draftFromPhotos, toast],
  );

  const cancelJob = useCallback((id: string) => controllers.current.get(id)?.abort(), []);

  const retryProcessing = useCallback(
    async (doc: VaultDocument) => {
      const id = newId(),
        controller = new AbortController();
      controllers.current.set(id, controller);
      setJobs((previous) =>
        [
          { id, title: doc.title, documentId: doc.id, stage: "Retrying", state: "running" as const },
          ...previous,
        ].slice(0, 12),
      );
      try {
        const status = await recoverProcessing(doc.id, controller.signal, (stage) => changeJob(id, { stage }));
        changeJob(id, { stage: status, state: status === "Ready" ? "done" : "error" });
        await refresh();
      } catch (problem) {
        changeJob(id, {
          stage: controller.signal.aborted
            ? "Stopped waiting"
            : problem instanceof Error
              ? problem.message
              : "Processing failed",
          state: controller.signal.aborted ? "cancelled" : "error",
        });
      } finally {
        controllers.current.delete(id);
      }
    },
    [changeJob, refresh],
  );

  const createSpace = useCallback(
    (name: string, extra?: Partial<Space>) => {
      const id = newId();
      update((previous) => ({
        ...previous,
        spaces: [
          ...previous.spaces,
          {
            id,
            name: name.trim(),
            documentIds: [],
            createdAt: new Date().toISOString(),
            color: spaceColors[previous.spaces.length % spaceColors.length],
            ...extra,
          },
        ],
      }));
      return id;
    },
    [update],
  );

  const toggleFavorite = useCallback(
    (documentId: string) =>
      update((previous) => ({
        ...previous,
        favorites: previous.favorites.includes(documentId)
          ? previous.favorites.filter((id) => id !== documentId)
          : [...previous.favorites, documentId],
      })),
    [update],
  );

  const openOriginal = useCallback(
    async (doc: VaultDocument) => {
      try {
        const result = await api<{ url: string }>("documents/source", { documentId: doc.id }, lifetime.current.signal);
        window.open(result.url, "_blank", "noopener,noreferrer");
        log("Original file opened", "Document", doc.title);
      } catch (problem) {
        toast(problem instanceof Error ? problem.message : "The original isn't available right now.");
      }
    },
    [log, toast],
  );

  const restoreDocument = useCallback(
    async (id: string, title: string) => {
      try {
        await api("documents/restore", { documentId: id }, lifetime.current.signal);
        update((previous) => ({ ...previous, recycled: previous.recycled.filter((doc) => doc.id !== id) }));
        await refresh();
        toast(`${title} restored.`);
        log("Document restored", "Document", title);
      } catch (problem) {
        toast(problem instanceof Error ? problem.message : "Couldn't restore that document.");
      }
    },
    [log, refresh, toast, update],
  );

  const deleteDocument = useCallback(
    async (doc: VaultDocument) => {
      await api(`documents/${doc.id}`, undefined, lifetime.current.signal, "DELETE");
      setDocuments((previous) => previous.filter((item) => item.id !== doc.id));
      setPeek((current) => (current?.kind === "doc" && current.id === doc.id ? null : current));
      update((previous) => ({
        ...previous,
        recycled: [
          { id: doc.id, title: doc.title, type: doc.type },
          ...previous.recycled.filter((item) => item.id !== doc.id),
        ],
      }));
      log("Document moved to recycle bin", "Document", doc.title);
      toast(`${doc.title} moved to the recycle bin.`, {
        label: "Undo",
        run: () => void restoreDocument(doc.id, doc.title),
      });
    },
    [log, restoreDocument, toast, update],
  );

  const createNote = useCallback(
    (spaceId: string, partial?: Partial<Note>) => {
      const id = newId(),
        now = new Date().toISOString();
      update((previous) => ({
        ...previous,
        notes: [
          {
            id,
            spaceId,
            title: "",
            text: "",
            documentId: "",
            documentTitle: "Personal note",
            sourcePage: null,
            createdAt: now,
            updatedAt: now,
            ...partial,
          },
          ...previous.notes,
        ],
      }));
      return id;
    },
    [update],
  );

  createNoteRef.current = createNote;
  createSpaceRef.current = createSpace;

  // Saving a passage or answer goes into the note that's open; otherwise it
  // starts a new note in the source's space.
  const capture = useCallback(
    (seed: Seed) => {
      const open = noteEditor.current;
      if (open) {
        open.append(seed);
        toast(`Added to ${open.title || "your note"}.`);
        return;
      }
      const current = dataRef.current;
      let spaceId =
        seed.spaceId ||
        current.spaces.find((space) => space.documentIds.includes(seed.documentId))?.id ||
        current.spaces[0]?.id;
      if (!spaceId) spaceId = createSpace("My notes");
      const title =
        seed.title ||
        seed.text
          .split("\n")[0]
          .replace(/[#*_`>[\]]/g, "")
          .trim()
          .slice(0, 70) ||
        "Untitled note";
      const id = createNote(spaceId, {
        title,
        text: seed.kind === "passage" ? `> ${seed.text}` : seed.text,
        documentId: seed.documentId,
        documentTitle: seed.documentTitle || "Personal note",
        sourcePage: seed.sourcePage,
        content:
          seed.kind === "passage"
            ? [
                {
                  type: "passage",
                  props: {
                    text: seed.text,
                    documentId: seed.documentId,
                    documentTitle: seed.documentTitle,
                    page: seed.sourcePage || 0,
                  },
                },
                { type: "paragraph" },
              ]
            : undefined,
      });
      const target = spaceId;
      toast("Saved as a new note.", {
        label: "Open",
        run: () => router.push(`/s/${target}/notes/${id}`),
      });
    },
    [createNote, createSpace, router, toast],
  );

  const signOut = useCallback(async () => {
    await flush();
    await logout();
  }, [flush, logout]);

  const value = useMemo<App>(
    () => ({
      user,
      logout: signOut,
      registerPasskey,
      data,
      update,
      sync,
      documents,
      loading,
      documentError,
      refresh,
      jobs,
      upload,
      addBoardPhotos,
      noteFromPhoto,
      cancelJob,
      retryProcessing,
      toast,
      toasts,
      dismissToast,
      log,
      openDoc,
      showSource,
      docTarget,
      peek,
      setPeek,
      tutorOpen,
      setTutorOpen,
      tutorSeed,
      ask,
      dialog,
      setDialog,
      createSpace,
      fileToSpace,
      toggleFavorite,
      openOriginal,
      restoreDocument,
      deleteDocument,
      capture,
      remember,
      createNote,
      noteEditor,
      sidebarOpen,
      setSidebarOpen,
    }),
    // sync is a fresh object each render; its fields are what matter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      user, signOut, registerPasskey, data, update, sync.status, sync.at, documents, loading,
      documentError, refresh, jobs, upload, addBoardPhotos, noteFromPhoto, cancelJob, retryProcessing, toast, toasts, dismissToast,
      log, openDoc, showSource, docTarget, peek, tutorOpen, setTutorOpen, tutorSeed, ask, dialog,
      createSpace, fileToSpace, toggleFavorite, openOriginal, restoreDocument, deleteDocument,
      capture, remember, createNote, sidebarOpen,
    ],
  );

  if (!ready) return <>{fallback(storageError)}</>;
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useSpace(id: string | undefined) {
  const { data, documents } = useApp();
  return useMemo(() => {
    const space = data.spaces.find((item) => item.id === id);
    return {
      space,
      index: data.spaces.findIndex((item) => item.id === id),
      docs: space ? documents.filter((doc) => space.documentIds.includes(doc.id)) : [],
      notes: space ? data.notes.filter((note) => note.spaceId === space.id) : [],
      cards: space ? data.cards.filter((card) => card.spaceId === space.id) : [],
      quizzes: space ? Object.values(data.quizzes).filter((quiz) => quiz.spaceId === space.id) : [],
    };
  }, [data.spaces, data.notes, data.cards, data.quizzes, documents, id]);
}
