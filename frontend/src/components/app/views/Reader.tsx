"use client";
import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { useRouter } from "next/navigation";
import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist";
import {
  ArrowLeft,
  Download,
  ExternalLink,
  Highlighter,
  Layers3,
  Maximize2,
  MessageSquareText,
  Minus,
  MoreHorizontal,
  NotebookPen,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Star,
  Trash2,
  X,
} from "lucide-react";
import { api } from "../../workspace/api";
import { newId, sourcePages, type Highlight, type VaultDocument } from "../../workspace/models";
import { download, pdfBlob, textPdf } from "../../workspace/exports";
import { readerStartMode, shouldLoadOriginal, sniffKind } from "../../workspace/access";
import { useApp } from "../state";
import { cachedDocument, useOnline } from "../offline";
import {
  Badge,
  Button,
  Empty,
  IconButton,
  Input,
  Menu,
  MenuItem,
  MenuSeparator,
  Notice,
  Popover,
  Segmented,
  Skeleton,
  cn,
} from "../ui";

type Mode = "original" | "text" | "summary";
type Source = { url: string; kind: "pdf" | "image" | "other" };
type Target = { page: number | null; nonce: number } | null | undefined;
type Pick = { text: string; page: number | null; rects: number[][]; x: number; y: number };
const COLORS = ["#facc15", "#5eead4", "#f9a8d4", "#93c5fd"];

export default function Reader({
  docId,
  target,
  compact,
  onClose,
}: {
  docId: string;
  target?: Target;
  compact?: boolean;
  onClose?: () => void;
}) {
  const app = useApp();
  const router = useRouter();
  const doc = app.documents.find((item) => item.id === docId);
  const pages = useMemo(() => (doc ? sourcePages(doc) : []), [doc]);
  const lowData = !!app.data.preferences.lowData;
  const online = useOnline();
  const [mode, setMode] = useState<Mode>(readerStartMode(lowData)),
    [pickedPages, setPickedPages] = useState(false),
    [fromDevice, setFromDevice] = useState(false),
    [source, setSource] = useState<Source | null>(null),
    [sourceError, setSourceError] = useState(""),
    [pdf, setPdf] = useState<PDFDocumentProxy | null>(null),
    [zoom, setZoom] = useState(1),
    [width, setWidth] = useState(0),
    [current, setCurrent] = useState(1),
    [query, setQuery] = useState(""),
    [searching, setSearching] = useState(false),
    [pick, setPick] = useState<Pick | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const highlights = useMemo(
    () => app.data.highlights.filter((item) => item.documentId === docId),
    [app.data.highlights, docId],
  );
  const ready = doc?.status === "Ready";
  const { update, toast } = app;

  // Low-data mode opens the text first and loads the original only when asked.
  const loadOriginal = shouldLoadOriginal(lowData, "original", pickedPages);
  const onlineNow = useRef(online);
  onlineNow.current = online;
  useEffect(() => {
    setMode(readerStartMode(lowData));
    setPickedPages(false);
    // A different document starts again from the preferred view.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docId]);

  // The signed link is short-lived, so it is requested each time a document opens.
  // The network is tried first; the copy saved on this device is the fallback.
  useEffect(() => {
    if (!doc) return;
    if (!loadOriginal) {
      setSource(null);
      setPdf(null);
      return;
    }
    let cancelled = false,
      objectUrl = "";
    setSource(null);
    setPdf(null);
    setFromDevice(false);
    setSourceError("");
    const openPdf = async (args: { url: string } | { data: Uint8Array }) => {
      const pdfjs = await import("pdfjs-dist");
      pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
      const loaded = await pdfjs.getDocument(args).promise;
      if (cancelled) void loaded.loadingTask.destroy();
      else setPdf(loaded);
    };
    void (async () => {
      let reason = "";
      if (onlineNow.current) {
        try {
          const result = await api<{ url: string }>("documents/source", { documentId: docId });
          if (cancelled) return;
          const path = new URL(result.url).pathname.toLowerCase();
          const kind = path.endsWith(".pdf") ? "pdf" : /\.(png|jpe?g)$/.test(path) ? "image" : "other";
          if (kind === "other") {
            setSource({ url: result.url, kind });
            setMode("text");
            return;
          }
          if (kind === "pdf") await openPdf({ url: result.url });
          if (cancelled) return;
          setSource({ url: result.url, kind });
          return;
        } catch (problem) {
          reason = problem instanceof Error ? problem.message : "The original couldn't be loaded.";
        }
      }
      if (cancelled) return;
      const saved = await cachedDocument(docId);
      if (cancelled) return;
      if (saved) {
        try {
          const bytes = new Uint8Array(saved);
          const kind = sniffKind(bytes);
          if (kind === "pdf") await openPdf({ data: bytes });
          else if (kind === "image") objectUrl = URL.createObjectURL(new Blob([saved]));
          if (cancelled) return;
          setSource({ url: objectUrl, kind });
          if (kind === "other") setMode("text");
          setFromDevice(true);
          return;
        } catch {
          // Fall through to the plain message.
        }
      }
      if (cancelled) return;
      setSourceError(
        onlineNow.current
          ? `${reason || "The original couldn't be loaded."} It isn't saved on this device, so the text is shown instead.`
          : "You're offline and the original pages aren't saved on this device. The text is shown instead. Download the course in Settings to read the pages offline.",
      );
      setMode("text");
    })();
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
    // Only the identity matters: metadata edits shouldn't reload the file.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docId, !!doc, loadOriginal]);
  useEffect(
    () => () => {
      void pdf?.loadingTask.destroy();
    },
    [pdf],
  );

  useEffect(() => {
    const element = scroller.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.floor(entry.contentRect.width)));
    observer.observe(element);
    return () => observer.disconnect();
    // The scroll area only exists once the document is known, which on a direct
    // visit or reload is after the first render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!doc]);

  const goToPage = useCallback((page: number | null, smooth = true) => {
    if (!page) return;
    requestAnimationFrame(() =>
      scroller.current
        ?.querySelector(`[data-page="${page}"]`)
        ?.scrollIntoView({ block: "start", behavior: smooth ? "smooth" : "auto" }),
    );
  }, []);
  const targetPage = target?.page,
    targetNonce = target?.nonce;
  useEffect(() => {
    if (targetPage) goToPage(targetPage, false);
  }, [targetPage, targetNonce, goToPage, pdf, mode]);

  const onScroll = () => {
    const element = scroller.current;
    if (!element) return;
    const top = element.getBoundingClientRect().top + 80;
    let seen = 1;
    element.querySelectorAll<HTMLElement>("[data-page]").forEach((node) => {
      if (node.getBoundingClientRect().top <= top) seen = Number(node.dataset.page) || seen;
    });
    // At the very end the last page may never reach the top of the view.
    if (element.scrollTop + element.clientHeight >= element.scrollHeight - 4)
      element.querySelectorAll<HTMLElement>("[data-page]").forEach((node) => {
        seen = Math.max(seen, Number(node.dataset.page) || seen);
      });
    setCurrent(seen);
    if (pick) setPick(null);
  };

  // A text selection inside the document opens the passage actions.
  const onSelect = () => {
    const selection = window.getSelection(),
      host = scroller.current;
    if (!selection || selection.isCollapsed || !host) {
      setPick(null);
      return;
    }
    const range = selection.getRangeAt(0);
    const text = selection.toString().replace(/\s+/g, " ").trim();
    const anchor =
      range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement;
    const pageNode = anchor?.closest<HTMLElement>("[data-page]");
    if (text.length < 3 || !pageNode || !host.contains(pageNode)) {
      setPick(null);
      return;
    }
    const box = pageNode.getBoundingClientRect(),
      bounds = range.getBoundingClientRect(),
      hostBox = host.getBoundingClientRect();
    const rects: number[][] = [];
    if (pageNode.dataset.kind === "pdf")
      for (const rect of Array.from(range.getClientRects())) {
        if (rect.width < 2 || rect.height < 2) continue;
        if (rect.bottom < box.top || rect.top > box.bottom) continue;
        const next = [
          (rect.left - box.left) / box.width,
          (rect.top - box.top) / box.height,
          rect.width / box.width,
          rect.height / box.height,
        ];
        const same = rects.find(
          (item) => Math.abs(item[1] - next[1]) < 0.004 && next[0] <= item[0] + item[2] + 0.01,
        );
        if (same) {
          const right = Math.max(same[0] + same[2], next[0] + next[2]);
          same[0] = Math.min(same[0], next[0]);
          same[2] = right - same[0];
        } else rects.push(next);
      }
    setPick({
      text: text.slice(0, 1200),
      page: Number(pageNode.dataset.page) || null,
      rects,
      x: Math.max(8, Math.min(hostBox.width - 248, bounds.left - hostBox.left + bounds.width / 2 - 120)),
      y: bounds.top - hostBox.top + host.scrollTop - 44,
    });
  };

  const addHighlight = (color: string) => {
    if (!pick || !doc) return;
    const highlight: Highlight = {
      id: newId(),
      documentId: doc.id,
      page: pick.page,
      text: pick.text,
      color,
      rects: pick.rects,
      createdAt: new Date().toISOString(),
    };
    update((previous) => ({ ...previous, highlights: [...previous.highlights, highlight] }));
    window.getSelection()?.removeAllRanges();
    setPick(null);
  };
  const removeHighlight = (id: string) =>
    update((previous) => ({
      ...previous,
      highlights: previous.highlights.filter((item) => item.id !== id),
    }));

  const matches = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (needle.length < 2) return [];
    const found: { page: number | null; snippet: string }[] = [];
    for (const page of pages) {
      const lower = page.text.toLowerCase();
      for (let at = lower.indexOf(needle); at >= 0 && found.length < 60; at = lower.indexOf(needle, at + needle.length))
        found.push({
          page: page.page,
          snippet: page.text.slice(Math.max(0, at - 40), at + needle.length + 60).replace(/\s+/g, " "),
        });
    }
    return found;
  }, [pages, query]);

  if (!doc)
    return (
      <div className="flex h-full items-center justify-center p-6">
        {app.loading ? (
          <div role="status" aria-label="Loading" className="flex w-full max-w-xl flex-col items-center gap-3">
            <Skeleton className="h-4 w-48 rounded-sm" />
            <Skeleton className="h-[60dvh] w-full rounded-sm" />
          </div>
        ) : (
          <Empty
            title="This document isn't in your library"
            action={<Button onClick={() => (onClose ? onClose() : router.push("/library"))}>Back to library</Button>}
          >
            It may have been moved to the recycle bin.
          </Empty>
        )}
      </div>
    );

  const space = app.data.spaces.find((item) => item.documentIds.includes(doc.id));
  const takeNotes = () => {
    const existing = app.data.notes
      .filter((note) => note.documentId === doc.id)
      .sort((a, b) => (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt))[0];
    const spaceId = existing?.spaceId || space?.id || app.data.spaces[0]?.id || app.createSpace("My notes");
    const id =
      existing?.id ||
      app.createNote(spaceId, { title: doc.title, documentId: doc.id, documentTitle: doc.title });
    if (compact) router.push(`/s/${spaceId}/notes/${id}`);
    else app.setPeek({ kind: "note", id });
  };
  const exportText = async () => {
    try {
      download(
        pdfBlob(
          await textPdf(
            doc.title,
            pages.map((page) => `${page.page ? `Page ${page.page}` : "Page"}\n\n${page.text}`).join("\n\n"),
          ),
        ),
        `${doc.title} readable.pdf`,
      );
    } catch (problem) {
      toast(problem instanceof Error ? problem.message : "The export didn't finish.");
    }
  };
  const pageWidth = Math.max(280, Math.min(980, width - (compact ? 24 : 48))) * zoom;
  const pageCount = pdf?.numPages || (mode === "text" ? pages.length : doc.pages) || 1;
  const favorite = app.data.favorites.includes(doc.id);

  return (
    <div className="flex h-full flex-col bg-canvas">
      <header className="flex min-h-11 shrink-0 flex-wrap items-center gap-1 border-b border-line bg-surface px-2 py-1">
        {compact ? (
          <IconButton label="Close side pane" onClick={onClose}>
            <X size={16} />
          </IconButton>
        ) : (
          <IconButton label="Back" onClick={() => router.back()}>
            <ArrowLeft size={16} />
          </IconButton>
        )}
        <div className="min-w-0 flex-1 px-1">
          <h1 className="truncate text-base font-semibold">{doc.title}</h1>
        </div>
        {!ready && <Badge tone="amber">{doc.status}</Badge>}
        <Segmented<Mode>
          label="View"
          value={mode}
          onChange={(next) => {
            if (next === "original") setPickedPages(true);
            setMode(next);
          }}
          options={[
            { value: "original", label: "Pages" },
            { value: "text", label: "Text" },
            { value: "summary", label: "Summary" },
          ]}
        />
        {mode === "original" && source?.kind !== "other" && (
          <span className="flex items-center max-sm:hidden">
            <IconButton label="Zoom out" disabled={zoom <= 0.6} onClick={() => setZoom(Math.max(0.6, zoom - 0.15))}>
              <Minus size={15} />
            </IconButton>
            <span className="w-10 text-center text-xs text-ink-3 tabular-nums transition-colors duration-150">{Math.round(zoom * 100)}%</span>
            <IconButton label="Zoom in" disabled={zoom >= 2} onClick={() => setZoom(Math.min(2, zoom + 0.15))}>
              <Plus size={15} />
            </IconButton>
          </span>
        )}
        <IconButton label="Find in document" active={searching} onClick={() => setSearching(!searching)}>
          <Search size={15} />
        </IconButton>
        <Popover
          className="w-80 p-1"
          trigger={
            <IconButton label={`Highlights (${highlights.length})`}>
              <Highlighter size={15} />
            </IconButton>
          }
        >
          <p className="px-2 pt-1.5 pb-1 text-xs font-medium text-ink-3">Highlights</p>
          {highlights.length ? (
            <ul className="scroll-area max-h-80">
              {highlights
                .slice()
                .sort((a, b) => (a.page || 0) - (b.page || 0))
                .map((item) => (
                  <li key={item.id} className="animate-fade group flex items-start gap-2 rounded-sm px-2 py-1.5 transition-colors duration-150 hover:bg-hover">
                    <span className="mt-1 size-2.5 shrink-0 rounded-full transition-transform duration-150 ease-spring group-hover:scale-125" style={{ background: item.color }} />
                    <button type="button" className="press min-w-0 flex-1 text-left transition-transform duration-150" onClick={() => goToPage(item.page)}>
                      <span className="clamp-3 text-sm">{item.text}</span>
                      <span className="text-xs text-ink-3 tabular-nums">{item.page ? `Page ${item.page}` : "Text"}</span>
                    </button>
                    <IconButton label="Remove highlight" tip={false} onClick={() => removeHighlight(item.id)}>
                      <Trash2 size={13} />
                    </IconButton>
                  </li>
                ))}
            </ul>
          ) : (
            <p className="px-2 pb-2 text-sm text-ink-2">Select text on a page to highlight it.</p>
          )}
        </Popover>
        {!compact && (
          <Button size="sm" onClick={takeNotes}>
            <NotebookPen size={14} />
            <span className="max-md:hidden">Notes beside</span>
          </Button>
        )}
        {compact && (
          <IconButton
            label="Open full size"
            onClick={() => {
              app.setPeek(null);
              app.openDoc(doc.id, current);
            }}
          >
            <Maximize2 size={14} />
          </IconButton>
        )}
        <Menu
          trigger={
            <IconButton label="More">
              <MoreHorizontal size={16} />
            </IconButton>
          }
        >
          <MenuItem icon={<MessageSquareText size={15} />} onSelect={() => app.ask("", { documentId: doc.id })}>
            Ask the tutor about this
          </MenuItem>
          {compact && (
            <MenuItem icon={<NotebookPen size={15} />} onSelect={takeNotes}>
              Open notes for this
            </MenuItem>
          )}
          <MenuItem icon={<Star size={15} />} onSelect={() => app.toggleFavorite(doc.id)}>
            {favorite ? "Remove from favourites" : "Add to favourites"}
          </MenuItem>
          <MenuItem icon={<Pencil size={15} />} onSelect={() => app.setDialog({ type: "document", document: doc })}>
            Rename or file
          </MenuItem>
          <MenuSeparator />
          <MenuItem icon={<ExternalLink size={15} />} onSelect={() => void app.openOriginal(doc)}>
            Open original file
          </MenuItem>
          <MenuItem icon={<Download size={15} />} onSelect={() => void exportText()}>
            Export readable PDF
          </MenuItem>
          {!ready && (
            <MenuItem icon={<RotateCcw size={15} />} onSelect={() => void app.retryProcessing(doc)}>
              Retry processing
            </MenuItem>
          )}
          <MenuSeparator />
          <MenuItem
            danger
            icon={<Trash2 size={15} />}
            onSelect={() => app.setDialog({ type: "delete-document", document: doc })}
          >
            Move to recycle bin
          </MenuItem>
        </Menu>
      </header>
      {searching && (
        <div className="animate-in border-b border-line bg-surface px-3 py-2">
          <div className="flex items-center gap-2">
            <Input
              autoFocus
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Find in this document"
              aria-label="Find in this document"
              className="h-7 text-sm"
            />
            <span className="shrink-0 text-xs text-ink-3 tabular-nums">
              {query.trim().length < 2 ? "" : `${matches.length}${matches.length === 60 ? "+" : ""} found`}
            </span>
          </div>
          {matches.length > 0 && (
            <ul className="scroll-area mt-2 max-h-40">
              {matches.map((match, index) => (
                <li key={index}>
                  <button
                    type="button"
                    onClick={() => goToPage(match.page)}
                    className="transition-ui flex w-full gap-2 rounded-sm px-2 py-1 text-left text-sm hover:bg-hover active:bg-selected"
                  >
                    <span className="w-10 shrink-0 text-xs text-ink-3 tabular-nums">{match.page ? `p. ${match.page}` : "—"}</span>
                    <span className="truncate text-ink-2">{match.snippet}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      <div
        ref={scroller}
        onScroll={onScroll}
        onMouseUp={onSelect}
        onKeyUp={onSelect}
        className="scroll-area relative flex-1"
      >
        {pick && (
          <div
            style={{ left: pick.x, top: Math.max(4, pick.y) }}
            onMouseUp={(event) => event.stopPropagation()}
            className="animate-pop absolute z-20 flex h-9 items-center gap-0.5 rounded-md border border-line bg-surface px-1 shadow-pop"
          >
            {COLORS.map((color) => (
              <button
                key={color}
                type="button"
                aria-label="Highlight"
                title="Highlight"
                onClick={() => addHighlight(color)}
                className="transition-ui press-sm flex size-7 items-center justify-center rounded-sm hover:bg-hover active:bg-selected"
              >
                <span className="size-3.5 rounded-full transition-transform duration-150 ease-spring hover:scale-125" style={{ background: color }} />
              </button>
            ))}
            <span className="mx-0.5 h-5 w-px bg-line" />
            <IconButton
              label="Add to note"
              onClick={() => {
                app.capture({
                  text: pick.text,
                  documentId: doc.id,
                  documentTitle: doc.title,
                  sourcePage: pick.page,
                  spaceId: space?.id,
                  title: doc.title,
                  kind: "passage",
                });
                addHighlight(COLORS[0]);
              }}
            >
              <NotebookPen size={15} />
            </IconButton>
            <IconButton
              label="Ask the tutor"
              onClick={() => {
                app.ask(`Explain this passage:\n"${pick.text.slice(0, 500)}"`, { documentId: doc.id });
                setPick(null);
              }}
            >
              <MessageSquareText size={15} />
            </IconButton>
            <IconButton
              label="Make a revision card"
              onClick={() => {
                const spaceId = space?.id || app.data.spaces[0]?.id || app.createSpace("Revision");
                update((previous) => ({
                  ...previous,
                  cards: [
                    ...previous.cards,
                    {
                      id: newId(),
                      spaceId,
                      front: `Recall: ${pick.text.split(/[.:;]/)[0].slice(0, 90)}`,
                      back: pick.text,
                      documentId: doc.id,
                      documentTitle: doc.title,
                      sourcePage: pick.page,
                      sourceExcerpt: pick.text,
                      dueAt: "",
                      intervalDays: 0,
                      reviews: 0,
                    },
                  ],
                }));
                toast("Card added. Edit its prompt in Practice.");
                setPick(null);
              }}
            >
              <Layers3 size={15} />
            </IconButton>
          </div>
        )}
        {mode === "summary" ? (
          <Summary doc={doc} />
        ) : mode === "original" && source?.kind !== "other" && !sourceError ? (
          <div className={cn("mx-auto flex flex-col items-center gap-3", compact ? "p-3" : "p-6")}>
            {!source || (source.kind === "pdf" && !pdf) ? (
              <div role="status" className="flex flex-col items-center gap-3">
                <Skeleton className="rounded-sm" style={{ width: pageWidth, height: Math.round(pageWidth * 1.414) }} />
                <span className="sr-only">Loading pages</span>
              </div>
            ) : source.kind === "image" ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={source.url}
                alt={doc.title}
                data-page={1}
                style={{ width: pageWidth }}
                className="rounded-sm border border-line bg-white"
              />
            ) : (
              pdf &&
              width > 0 &&
              Array.from({ length: pdf.numPages }, (_, index) => (
                <PdfPage
                  key={index}
                  pdf={pdf}
                  number={index + 1}
                  width={pageWidth}
                  highlights={highlights}
                  onRemove={removeHighlight}
                />
              ))
            )}
          </div>
        ) : (
          <div className={cn("animate-fade mx-auto max-w-3xl", compact ? "p-4" : "px-8 py-6")}>
            {sourceError && <Notice tone="amber">{sourceError}</Notice>}
            {lowData && !pickedPages && !sourceError && (
              <p className="mb-4 text-sm text-ink-3">
                Low-data mode is on, so the original pages are not loaded. Choose Pages to load them.
              </p>
            )}
            {source?.kind === "other" && (
              <p className="mb-4 text-sm text-ink-3">
                Word layout isn&apos;t shown here. This is the readable text; open the original for the formatted file.
              </p>
            )}
            {pages.some((page) => page.text.trim()) ? (
              pages.map((page, index) => (
                <section
                  key={index}
                  data-page={page.page || index + 1}
                  data-kind="text"
                  className="mb-6 rounded-md border border-line bg-paper px-6 py-5"
                >
                  <p className="mb-3 text-xs font-medium text-ink-3">
                    {page.page ? `Page ${page.page}` : "Readable text"}
                  </p>
                  <div className="text-[15px] leading-7 whitespace-pre-wrap">
                    <Marked text={page.text} highlights={highlights.filter((item) => !item.rects.length)} query={query} />
                  </div>
                </section>
              ))
            ) : (
              <Empty title={ready ? "No readable text was found" : "Still being read"}>
                {ready
                  ? "Scanned pages without clear text can't be searched or quoted."
                  : "The text appears here once processing finishes."}
              </Empty>
            )}
          </div>
        )}
      </div>
      <footer className="flex h-7 shrink-0 items-center justify-between border-t border-line bg-surface px-3 text-xs text-ink-3">
        <span className="truncate">
          {doc.type}
          {space ? ` · ${space.name}` : ""}
          {fromDevice ? " · saved copy on this device" : ""}
        </span>
        {mode !== "summary" && (
          <span className="tabular-nums">
            Page {Math.min(current, pageCount)} of {pageCount}
          </span>
        )}
      </footer>
    </div>
  );
}

function Summary({ doc }: { doc: VaultDocument }) {
  return (
    <div className="animate-in mx-auto max-w-2xl px-6 py-6">
      <h2 className="font-display text-lg">{doc.title}</h2>
      <p className="mt-1 text-sm text-ink-3">
        {doc.type} · {doc.pages > 0 ? `${doc.pages} pages` : "Page count unavailable"} · Added {doc.date}
      </p>
      <p className="mt-4 text-[15px] leading-7 whitespace-pre-wrap">{doc.summary}</p>
      {doc.entities.length > 0 && (
        <dl className="mt-6 grid grid-cols-[minmax(0,160px)_1fr] gap-x-4 gap-y-2 border-t border-line pt-4 text-sm">
          {doc.entities.map((entity, index) => (
            <div key={index} className="contents">
              <dt className="text-ink-3">{entity.label}</dt>
              <dd>{entity.value}</dd>
            </div>
          ))}
        </dl>
      )}
      <p className="mt-6 text-xs text-ink-3">
        Summaries are generated from the readable text. Check the pages when the detail matters.
      </p>
    </div>
  );
}

function Marked({ text, highlights, query }: { text: string; highlights: Highlight[]; query: string }) {
  const needles = [
    ...highlights.map((item) => ({ value: item.text, color: item.color })),
    ...(query.trim().length >= 2 ? [{ value: query.trim(), color: "" }] : []),
  ];
  if (!needles.length) return <>{text}</>;
  const lower = text.toLowerCase();
  const spans: { start: number; end: number; color: string }[] = [];
  for (const needle of needles) {
    const value = needle.value.toLowerCase();
    for (let at = lower.indexOf(value); at >= 0; at = lower.indexOf(value, at + value.length))
      if (!spans.some((span) => at < span.end && at + value.length > span.start))
        spans.push({ start: at, end: at + value.length, color: needle.color });
  }
  spans.sort((a, b) => a.start - b.start);
  const output = [];
  let offset = 0;
  for (const span of spans) {
    output.push(text.slice(offset, span.start));
    output.push(
      <mark
        key={span.start}
        className="rounded-[2px] text-inherit"
        style={{ background: span.color ? `${span.color}80` : "var(--mark)" }}
      >
        {text.slice(span.start, span.end)}
      </mark>,
    );
    offset = span.end;
  }
  output.push(text.slice(offset));
  return <>{output}</>;
}

const PdfPage = memo(function PdfPage({
  pdf,
  number,
  width,
  highlights,
  onRemove,
}: {
  pdf: PDFDocumentProxy;
  number: number;
  width: number;
  highlights: Highlight[];
  onRemove: (id: string) => void;
}) {
  const holder = useRef<HTMLDivElement>(null),
    canvas = useRef<HTMLCanvasElement>(null),
    textLayer = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false),
    [ratio, setRatio] = useState(1.414),
    [scale, setScale] = useState(1);
  useEffect(() => {
    const element = holder.current;
    if (!element) return;
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), {
      rootMargin: "900px 0px",
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!visible) return;
    let cancelled = false,
      task: RenderTask | null = null;
    void (async () => {
      const [pdfjs, page] = await Promise.all([import("pdfjs-dist"), pdf.getPage(number)]);
      if (cancelled || !canvas.current || !textLayer.current) return;
      const base = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: width / base.width });
      setRatio(base.height / base.width);
      setScale(viewport.scale);
      const density = Math.min(2, window.devicePixelRatio || 1);
      const surface = canvas.current;
      surface.width = Math.floor(viewport.width * density);
      surface.height = Math.floor(viewport.height * density);
      task = page.render({
        canvas: surface,
        viewport,
        transform: density === 1 ? undefined : [density, 0, 0, density, 0, 0],
      });
      try {
        await task.promise;
      } catch {
        return;
      }
      if (cancelled || !textLayer.current) return;
      textLayer.current.replaceChildren();
      await new pdfjs.TextLayer({
        textContentSource: page.streamTextContent(),
        container: textLayer.current,
        viewport,
      })
        .render()
        .catch(() => undefined);
    })();
    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [visible, pdf, number, width]);
  const mine = highlights.filter((item) => item.page === number && item.rects.length);
  return (
    <div
      ref={holder}
      data-page={number}
      data-kind="pdf"
      className="relative shrink-0 overflow-hidden rounded-sm border border-line bg-white shadow-[0_1px_2px_rgba(0,0,0,0.04)]"
      style={
        {
          width,
          height: Math.round(width * ratio),
          "--total-scale-factor": scale,
          "--scale-factor": scale,
          "--scale-round-x": "1px",
          "--scale-round-y": "1px",
        } as CSSProperties
      }
    >
      <canvas ref={canvas} className="absolute inset-0 size-full" />
      {mine.map((item) =>
        item.rects.map((rect, index) => (
          <button
            key={`${item.id}:${index}`}
            type="button"
            title="Remove highlight"
            aria-label="Remove highlight"
            onClick={(event) => {
              if (event.altKey || event.detail === 2) onRemove(item.id);
            }}
            className="absolute z-[1] cursor-text mix-blend-multiply"
            style={{
              left: `${rect[0] * 100}%`,
              top: `${rect[1] * 100}%`,
              width: `${rect[2] * 100}%`,
              height: `${rect[3] * 100}%`,
              background: item.color,
              opacity: 0.45,
            }}
          />
        )),
      )}
      <div ref={textLayer} className="textLayer" />
    </div>
  );
});
