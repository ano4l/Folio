"use client";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  CircleAlert,
  ExternalLink,
  FileImage,
  FileText,
  FileType2,
  LayoutGrid,
  List,
  MessageSquareText,
  MoreHorizontal,
  NotebookPen,
  PanelRight,
  Pencil,
  RotateCcw,
  Search,
  Star,
  Trash2,
} from "lucide-react";
import { api } from "../../workspace/api";
import { sourcePages, type VaultDocument } from "../../workspace/models";
import { showThumbnails } from "../../workspace/access";
import { spaceColor } from "../../workspace/study";
import { DOC_DRAG, useApp } from "../state";
import {
  Badge,
  Chip,
  IconButton,
  Input,
  Menu,
  MenuItem,
  MenuSeparator,
  Segmented,
  Select,
  Spinner,
  cn,
} from "../ui";

// First-page previews live in memory for the session only: they are pictures
// of private documents and are never written to disk.
const thumbs = new Map<string, string | null>();
let chain: Promise<unknown> = Promise.resolve();
export const clearThumbs = () => thumbs.clear();

async function renderThumb(id: string): Promise<string | null> {
  const { url } = await api<{ url: string }>("documents/source", { documentId: id });
  const path = new URL(url).pathname.toLowerCase();
  const canvas = document.createElement("canvas");
  if (path.endsWith(".pdf")) {
    const pdfjs = await import("pdfjs-dist");
    pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
    const pdf = await pdfjs.getDocument({ url }).promise;
    try {
      const page = await pdf.getPage(1);
      const base = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: 360 / base.width });
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      await page.render({ canvas, viewport }).promise;
    } finally {
      void pdf.loadingTask.destroy();
    }
  } else if (/\.(png|jpe?g)$/.test(path)) {
    const image = new Image();
    image.crossOrigin = "anonymous";
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error("image"));
      image.src = url;
    });
    const scale = 360 / image.naturalWidth;
    canvas.width = 360;
    canvas.height = Math.floor(image.naturalHeight * scale);
    canvas.getContext("2d")?.drawImage(image, 0, 0, canvas.width, canvas.height);
  } else return null;
  return canvas.toDataURL("image/jpeg", 0.78);
}

function useThumb(doc: VaultDocument, holder: React.RefObject<HTMLElement | null>, enabled: boolean) {
  const [image, setImage] = useState<string | null>(thumbs.get(doc.id) ?? null);
  useEffect(() => {
    if (!enabled) return;
    if (thumbs.has(doc.id)) {
      setImage(thumbs.get(doc.id) ?? null);
      return;
    }
    const element = holder.current;
    if (!element || doc.status !== "Ready") return;
    let cancelled = false;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        observer.disconnect();
        // One at a time, so a large library doesn't open dozens of files at once.
        chain = chain.then(async () => {
          if (cancelled || thumbs.has(doc.id)) return;
          const result = await renderThumb(doc.id).catch(() => null);
          thumbs.set(doc.id, result);
          if (!cancelled) setImage(result);
        });
      },
      { rootMargin: "200px" },
    );
    observer.observe(element);
    return () => {
      cancelled = true;
      observer.disconnect();
    };
  }, [doc.id, doc.status, holder, enabled]);
  return enabled ? image : null;
}

const kindIcon = (doc: VaultDocument) => {
  if (doc.kind) return doc.kind === "image" ? FileImage : doc.kind === "word" ? FileType2 : FileText;
  const text = `${doc.type} ${doc.title}`.toLowerCase();
  return /image|photo|scan|\.png|\.jpe?g/.test(text) ? FileImage : /word|docx/.test(text) ? FileType2 : FileText;
};

export function Thumb({ doc }: { doc: VaultDocument }) {
  const app = useApp();
  const holder = useRef<HTMLDivElement>(null);
  const thumbnails = showThumbnails(app.data.preferences.lowData);
  const image = useThumb(doc, holder, thumbnails);
  const Icon = kindIcon(doc);
  const preview = useMemo(
    () =>
      sourcePages(doc)
        .map((page) => page.text)
        .join("\n")
        .trim()
        .slice(0, 520),
    [doc],
  );
  return (
    <div ref={holder} className="relative aspect-[4/3] overflow-hidden border-b border-line bg-paper">
      {image ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={image} alt="" className="animate-fade size-full object-cover object-top" />
      ) : !thumbnails && doc.status === "Ready" ? (
        <div className="flex size-full items-center justify-center text-ink-3">
          <Icon size={28} aria-hidden />
        </div>
      ) : doc.status !== "Ready" ? (
        <div className="flex size-full flex-col items-center justify-center gap-2 text-ink-3">
          {/fail|error/i.test(doc.status) ? <CircleAlert size={18} className="text-amber" /> : <Spinner />}
          <span className="text-xs">{doc.status}</span>
        </div>
      ) : (
        <p className="px-3 pt-3 text-[7.5px] leading-[1.55] whitespace-pre-wrap text-ink-2 select-none" aria-hidden>
          {preview || doc.summary}
        </p>
      )}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-8 bg-gradient-to-t from-paper to-transparent" />
    </div>
  );
}

export function DocMenu({ doc, trigger }: { doc: VaultDocument; trigger?: ReactNode }) {
  const app = useApp();
  const favorite = app.data.favorites.includes(doc.id);
  return (
    <Menu
      trigger={
        trigger || (
          <IconButton label={`More for ${doc.title}`} tip={false} onClick={(event) => event.stopPropagation()}>
            <MoreHorizontal size={15} />
          </IconButton>
        )
      }
    >
      <MenuItem icon={<FileText size={15} />} onSelect={() => app.openDoc(doc.id)}>
        Open
      </MenuItem>
      <MenuItem
        icon={<PanelRight size={15} />}
        onSelect={() => app.setPeek({ kind: "doc", id: doc.id, page: null, nonce: Date.now() })}
      >
        Open beside
      </MenuItem>
      <MenuItem
        icon={<MessageSquareText size={15} />}
        disabled={doc.status !== "Ready"}
        onSelect={() => app.ask("", { documentId: doc.id })}
      >
        Ask the tutor
      </MenuItem>
      {doc.kind === "image" && (
        <MenuItem icon={<NotebookPen size={15} />} onSelect={() => app.noteFromPhoto(doc)}>
          Make a note from this photo
        </MenuItem>
      )}
      <MenuSeparator />
      <MenuItem icon={<Star size={15} />} onSelect={() => app.toggleFavorite(doc.id)}>
        {favorite ? "Remove from favourites" : "Add to favourites"}
      </MenuItem>
      <MenuItem icon={<Pencil size={15} />} onSelect={() => app.setDialog({ type: "document", document: doc })}>
        Rename or file
      </MenuItem>
      <MenuItem icon={<ExternalLink size={15} />} onSelect={() => void app.openOriginal(doc)}>
        Open original file
      </MenuItem>
      {doc.status !== "Ready" && (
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
  );
}

function SpaceDots({ doc }: { doc: VaultDocument }) {
  const { data } = useApp();
  const spaces = data.spaces
    .map((space, index) => ({ space, index }))
    .filter(({ space }) => space.documentIds.includes(doc.id));
  if (!spaces.length) return <span className="text-ink-3">Unfiled</span>;
  return (
    <span className="flex min-w-0 items-center gap-1.5">
      <span
        className="size-2 shrink-0 rounded-full"
        style={{ background: spaceColor(spaces[0].space, spaces[0].index) }}
      />
      <span className="truncate">
        {spaces[0].space.name}
        {spaces.length > 1 ? ` +${spaces.length - 1}` : ""}
      </span>
    </span>
  );
}

const drag = (doc: VaultDocument) => ({
  draggable: true,
  onDragStart: (event: React.DragEvent) => {
    event.dataTransfer.setData(DOC_DRAG, doc.id);
    event.dataTransfer.setData("text/plain", doc.title);
    event.dataTransfer.effectAllowed = "copy";
  },
});

export function DocCard({ doc }: { doc: VaultDocument }) {
  const app = useApp();
  const favorite = app.data.favorites.includes(doc.id);
  return (
    <article
      {...drag(doc)}
      className="group lift relative flex flex-col overflow-hidden rounded-md border border-line bg-surface [&[draggable=true]:active]:opacity-70"
    >
      <button type="button" className="text-left transition-opacity duration-150 hover:opacity-90" onClick={() => app.openDoc(doc.id)} aria-label={`Open ${doc.title}`}>
        <Thumb doc={doc} />
      </button>
      <div className="flex items-start gap-1 px-3 pt-2 pb-2.5">
        <div className="min-w-0 flex-1">
          <button
            type="button"
            onClick={() => app.openDoc(doc.id)}
            className="clamp-2 text-left text-base leading-5 font-medium transition-colors duration-150 hover:text-accent"
          >
            {doc.title}
          </button>
          <p className="mt-1 flex items-center gap-1.5 text-xs text-ink-3">
            <SpaceDots doc={doc} />
            <span>·</span>
            <span className="shrink-0">{doc.pages > 0 ? `${doc.pages} p` : doc.type}</span>
          </p>
        </div>
        <DocMenu doc={doc} />
      </div>
      <div className="absolute top-2 right-2 flex gap-1 opacity-0 transition-opacity duration-150 group-focus-within:opacity-100 group-hover:opacity-100 max-md:opacity-100">
        <IconButton
          label="Open beside"
          className="border border-line bg-surface"
          onClick={() => app.setPeek({ kind: "doc", id: doc.id, page: null, nonce: Date.now() })}
        >
          <PanelRight size={14} />
        </IconButton>
      </div>
      {favorite && (
        <Star size={14} className="animate-pop absolute top-2.5 left-2.5 fill-amber text-amber" aria-label="Favourite" />
      )}
    </article>
  );
}

export function DocRow({ doc, extra, compact }: { doc: VaultDocument; extra?: ReactNode; compact?: boolean }) {
  const app = useApp();
  const Icon = kindIcon(doc);
  const favorite = app.data.favorites.includes(doc.id);
  return (
    <li
      {...drag(doc)}
      className="group flex h-10 items-center gap-3 border-b border-line px-3 text-base transition-colors duration-150 last:border-b-0 hover:bg-hover active:bg-selected"
    >
      <Icon size={16} className="shrink-0 text-ink-3" />
      <button
        type="button"
        onClick={() => app.openDoc(doc.id)}
        className="flex min-w-0 flex-1 items-center gap-2 text-left"
      >
        <span className="truncate font-medium">{doc.title}</span>
        {favorite && <Star size={12} className="animate-pop shrink-0 fill-amber text-amber" />}
        {doc.status !== "Ready" && <Badge tone="amber">{doc.status}</Badge>}
      </button>
      {extra}
      {!compact && (
        <>
          <span className="w-40 truncate text-sm text-ink-2 max-lg:hidden">{doc.type}</span>
          <span className="w-36 text-sm text-ink-2 max-md:hidden">
            <SpaceDots doc={doc} />
          </span>
        </>
      )}
      <span className="w-12 text-right text-sm text-ink-3 tabular-nums max-sm:hidden">
        {doc.pages > 0 ? `${doc.pages} p` : ""}
      </span>
      <span className="w-24 text-right text-sm text-ink-3 max-sm:hidden">{doc.date}</span>
      <IconButton
        label="Open beside"
        className="opacity-0 transition-opacity duration-150 group-focus-within:opacity-100 group-hover:opacity-100 max-md:hidden"
        onClick={() => app.setPeek({ kind: "doc", id: doc.id, page: null, nonce: Date.now() })}
      >
        <PanelRight size={14} />
      </IconButton>
      <DocMenu doc={doc} />
    </li>
  );
}

type Layout = "grid" | "list";
type Sort = "recent" | "title" | "type";

export function DocBrowser({
  docs,
  empty,
  storageKey = "library",
}: {
  docs: VaultDocument[];
  empty: ReactNode;
  storageKey?: string;
}) {
  const app = useApp();
  const [query, setQuery] = useState(""),
    [type, setType] = useState(""),
    [sort, setSort] = useState<Sort>("recent"),
    [favorites, setFavorites] = useState(false),
    [attention, setAttention] = useState(false),
    [layout, setLayoutState] = useState<Layout>("grid");
  useEffect(() => {
    const saved = localStorage.getItem(`folio-layout:${storageKey}`);
    if (saved === "grid" || saved === "list") setLayoutState(saved);
  }, [storageKey]);
  const setLayout = (next: Layout) => {
    setLayoutState(next);
    localStorage.setItem(`folio-layout:${storageKey}`, next);
  };
  const types = useMemo(() => [...new Set(docs.map((doc) => doc.type))].sort(), [docs]);
  const needsAttention = docs.filter((doc) => doc.status !== "Ready").length;
  const shown = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const list = docs.filter(
      (doc) =>
        (!type || doc.type === type) &&
        (!favorites || app.data.favorites.includes(doc.id)) &&
        (!attention || doc.status !== "Ready") &&
        (!needle ||
          doc.title.toLowerCase().includes(needle) ||
          doc.type.toLowerCase().includes(needle) ||
          doc.summary.toLowerCase().includes(needle) ||
          sourcePages(doc).some((page) => page.text.toLowerCase().includes(needle))),
    );
    if (sort === "title") list.sort((a, b) => a.title.localeCompare(b.title));
    else if (sort === "type") list.sort((a, b) => a.type.localeCompare(b.type) || a.title.localeCompare(b.title));
    return list;
  }, [docs, query, type, favorites, attention, sort, app.data.favorites]);

  if (!docs.length) return <>{empty}</>;
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="relative min-w-48 flex-1 sm:max-w-xs">
          <Search size={14} className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-ink-3" />
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search titles and text"
            aria-label="Search documents"
            className="h-8 pl-8 text-sm"
          />
        </div>
        {types.length > 1 && (
          <Select
            aria-label="Type"
            value={type}
            onChange={(event) => setType(event.target.value)}
            className="[&>select]:h-8 [&>select]:text-sm"
          >
            <option value="">All types</option>
            {types.map((item) => (
              <option key={item}>{item}</option>
            ))}
          </Select>
        )}
        <Chip active={favorites} onClick={() => setFavorites(!favorites)}>
          <Star size={13} />
          Favourites
        </Chip>
        {needsAttention > 0 && (
          <Chip active={attention} onClick={() => setAttention(!attention)}>
            <CircleAlert size={13} />
            Needs attention · {needsAttention}
          </Chip>
        )}
        <span className="flex-1" />
        <Select
          aria-label="Sort"
          value={sort}
          onChange={(event) => setSort(event.target.value as Sort)}
          className="[&>select]:h-8 [&>select]:text-sm"
        >
          <option value="recent">Newest first</option>
          <option value="title">Title</option>
          <option value="type">Type</option>
        </Select>
        <Segmented<Layout>
          label="Layout"
          value={layout}
          onChange={setLayout}
          options={[
            { value: "grid", label: <LayoutGrid size={14} />, title: "Grid" },
            { value: "list", label: <List size={14} />, title: "List" },
          ]}
        />
      </div>
      {!shown.length ? (
        <p className="animate-fade rounded-md border border-dashed border-line-strong px-4 py-8 text-center text-sm text-ink-2">
          Nothing matches those filters.
        </p>
      ) : layout === "grid" ? (
        <div key="grid" className="animate-fade grid grid-cols-[repeat(auto-fill,minmax(190px,1fr))] gap-3">
          {shown.map((doc) => (
            <DocCard key={doc.id} doc={doc} />
          ))}
        </div>
      ) : (
        <ul key="list" className={cn("animate-fade rounded-md border border-line bg-surface")}>
          {shown.map((doc) => (
            <DocRow key={doc.id} doc={doc} />
          ))}
        </ul>
      )}
    </div>
  );
}

export function Page({
  title,
  eyebrow,
  subtitle,
  actions,
  children,
  wide,
}: {
  title: ReactNode;
  eyebrow?: string;
  subtitle?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  wide?: boolean;
}) {
  return (
    <div className={cn("mx-auto w-full px-4 py-6 sm:px-8", wide ? "max-w-[1400px]" : "max-w-5xl")}>
      <header className="animate-in mb-5 flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1 basis-64">
          {eyebrow && <p className="eyebrow mb-1">{eyebrow}</p>}
          <h1 className="font-display text-xl tracking-[-0.01em]">{title}</h1>
          {subtitle && <p className="mt-0.5 text-base text-ink-2">{subtitle}</p>}
        </div>
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      </header>
      <div className="animate-in [animation-delay:60ms]">{children}</div>
    </div>
  );
}
