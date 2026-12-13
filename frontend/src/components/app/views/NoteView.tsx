"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  BlockNoteSchema,
  defaultBlockSpecs,
  filterSuggestionItems,
  insertOrUpdateBlockForSlashMenu,
} from "@blocknote/core";
import { BlockNoteView } from "@blocknote/mantine";
import {
  SuggestionMenuController,
  createReactBlockSpec,
  getDefaultReactSlashMenuItems,
  useCreateBlockNote,
} from "@blocknote/react";
import "@blocknote/mantine/style.css";
import {
  BookOpen,
  Check,
  Download,
  FolderInput,
  Layers3,
  ListChecks,
  Maximize2,
  MoreHorizontal,
  PanelRight,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { newId } from "../../workspace/models";
import { download, pdfBlob, textPdf } from "../../workspace/exports";
import { useApp, type Seed } from "../state";
import { QuizRunner, QuizSetup } from "../quiz";
import { useScheme } from "../theme";
import { Button, Confirm, Empty, IconButton, Menu, MenuItem, MenuLabel, MenuSeparator, cn } from "../ui";

const NoteContext = createContext<{ spaceId: string; documentId: string }>({ spaceId: "", documentId: "" });

function PassageView({
  text,
  documentId,
  documentTitle,
  page,
}: {
  text: string;
  documentId: string;
  documentTitle: string;
  page: number;
}) {
  const app = useApp();
  return (
    <div contentEditable={false} className="w-full rounded-sm border-l-2 border-accent bg-subtle py-2 pr-3 pl-3">
      <p className="text-[15px] leading-6 whitespace-pre-wrap">{text}</p>
      {documentId && (
        <button
          type="button"
          onClick={() => app.showSource(documentId, page || null)}
          className="link-line mt-1.5 inline-flex items-center gap-1.5 text-xs font-medium text-accent"
        >
          <BookOpen size={12} />
          {documentTitle || "Source"}
          {page ? ` · p. ${page}` : ""}
        </button>
      )}
    </div>
  );
}

const Passage = createReactBlockSpec(
  {
    type: "passage",
    propSchema: {
      text: { default: "" },
      documentId: { default: "" },
      documentTitle: { default: "" },
      page: { default: 0 },
    },
    content: "none",
  },
  {
    render: ({ block }) => <PassageView {...block.props} />,
    toExternalHTML: ({ block }) => (
      <blockquote>
        {block.props.text}
        {block.props.documentTitle
          ? ` (${block.props.documentTitle}${block.props.page ? `, page ${block.props.page}` : ""})`
          : ""}
      </blockquote>
    ),
  },
);

function FlashcardView({
  front,
  back,
  cardId,
  change,
}: {
  front: string;
  back: string;
  cardId: string;
  change: (props: { front?: string; back?: string; cardId?: string }) => void;
}) {
  const app = useApp();
  const note = useContext(NoteContext);
  const [draft, setDraft] = useState({ front, back });
  useEffect(() => setDraft({ front, back }), [front, back]);
  const card = app.data.cards.find((item) => item.id === cardId);
  const commit = () => {
    if (draft.front === front && draft.back === back) return;
    change(draft);
    if (card)
      app.update((previous) => ({
        ...previous,
        cards: previous.cards.map((item) =>
          item.id === card.id ? { ...item, front: draft.front, back: draft.back } : item,
        ),
      }));
  };
  const add = () => {
    if (!draft.front.trim() || !draft.back.trim()) {
      app.toast("Write both sides of the card first.");
      return;
    }
    const id = newId();
    const doc = app.documents.find((item) => item.id === note.documentId);
    app.update((previous) => ({
      ...previous,
      cards: [
        ...previous.cards,
        {
          id,
          spaceId: note.spaceId,
          front: draft.front.trim(),
          back: draft.back.trim(),
          documentId: note.documentId,
          documentTitle: doc?.title || "Personal note",
          sourcePage: null,
          sourceExcerpt: "",
          dueAt: "",
          intervalDays: 0,
          reviews: 0,
        },
      ],
    }));
    change({ ...draft, cardId: id });
    app.toast("Card added to this course's review deck.");
  };
  const input =
    "w-full resize-none bg-transparent text-[15px] leading-6 outline-none placeholder:text-ink-3";
  const stop = (event: React.SyntheticEvent) => event.stopPropagation();
  return (
    <div
      contentEditable={false}
      onKeyDown={stop}
      onKeyUp={stop}
      onKeyPress={stop}
      onPaste={stop}
      onCut={stop}
      onCopy={stop}
      onBeforeInput={stop}
      onInput={stop}
      className="w-full rounded-md border border-line bg-surface transition-[border-color,box-shadow] duration-150 focus-within:border-line-strong focus-within:shadow-xs"
    >
      <div className="grid sm:grid-cols-2">
        <label className="block border-b border-line p-3 sm:border-r sm:border-b-0">
          <span className="mb-1 block text-xs font-medium text-ink-3">Front</span>
          <textarea
            rows={2}
            value={draft.front}
            placeholder="Question or prompt"
            onChange={(event) => setDraft({ ...draft, front: event.target.value })}
            onBlur={commit}
            className={input}
          />
        </label>
        <label className="block p-3">
          <span className="mb-1 block text-xs font-medium text-ink-3">Back</span>
          <textarea
            rows={2}
            value={draft.back}
            placeholder="Answer"
            onChange={(event) => setDraft({ ...draft, back: event.target.value })}
            onBlur={commit}
            className={input}
          />
        </label>
      </div>
      <div className="flex h-8 items-center justify-between border-t border-line px-3">
        <span className="flex items-center gap-1.5 text-xs text-ink-3">
          <Layers3 size={12} />
          Flashcard
        </span>
        {card ? (
          <span className="animate-pop flex items-center gap-1 text-xs font-medium text-success">
            <Check size={12} />
            In review deck
          </span>
        ) : (
          <button type="button" onClick={add} className="transition-ui press link-line text-xs font-medium text-accent">
            Add to review deck
          </button>
        )}
      </div>
    </div>
  );
}

const Flashcard = createReactBlockSpec(
  {
    type: "flashcard",
    propSchema: { front: { default: "" }, back: { default: "" }, cardId: { default: "" } },
    content: "none",
  },
  {
    render: ({ block, editor }) => (
      <FlashcardView
        {...block.props}
        change={(props) => editor.updateBlock(block, { props })}
      />
    ),
    toExternalHTML: ({ block }) => (
      <p>
        <strong>{block.props.front}</strong> — {block.props.back}
      </p>
    ),
  },
);

function QuizBlockView({ quizId, change }: { quizId: string; change: (quizId: string) => void }) {
  const app = useApp();
  const note = useContext(NoteContext);
  const [setup, setSetup] = useState(false);
  const quiz = app.data.quizzes[quizId];
  return (
    <div contentEditable={false} className="w-full rounded-md border border-line bg-surface">
      {quiz ? (
        <QuizRunner quizId={quizId} compact onNew={() => setSetup(true)} />
      ) : (
        <div className="flex flex-wrap items-center gap-3 p-3">
          <span className="flex size-8 items-center justify-center rounded-sm bg-accent-soft text-accent">
            <ListChecks size={16} />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-base font-medium">Practice quiz</p>
            <p className="text-sm text-ink-2">Questions written from a source, answered right here.</p>
          </div>
          <Button size="sm" variant="primary" onClick={() => setSetup(true)}>
            <Sparkles size={14} />
            Create
          </Button>
        </div>
      )}
      <QuizSetup
        open={setup}
        onClose={() => setSetup(false)}
        documentId={note.documentId || null}
        spaceId={note.spaceId}
        onCreated={change}
      />
    </div>
  );
}

const QuizBlock = createReactBlockSpec(
  { type: "quiz", propSchema: { quizId: { default: "" } }, content: "none" },
  {
    render: ({ block, editor }) => (
      <QuizBlockView
        quizId={block.props.quizId}
        change={(quizId) => editor.updateBlock(block, { props: { quizId } })}
      />
    ),
    toExternalHTML: () => <p>Practice quiz</p>,
  },
);

const { image: _image, video: _video, audio: _audio, file: _file, ...textBlocks } = defaultBlockSpecs;
void [_image, _video, _audio, _file];
const schema = BlockNoteSchema.create({
  blockSpecs: { ...textBlocks, passage: Passage(), flashcard: Flashcard(), quiz: QuizBlock() },
});
type Editor = typeof schema.BlockNoteEditor;
type Blocks = Parameters<Editor["replaceBlocks"]>[1];

const heading = (text: string, level: 1 | 2 | 3 = 2) => ({ type: "heading", props: { level }, content: text });
const line = (text = "") => ({ type: "paragraph", content: text });
const bullet = (text = "") => ({ type: "bulletListItem", content: text });
const TEMPLATES: { name: string; blocks: () => unknown[] }[] = [
  {
    name: "Lecture notes",
    blocks: () => [
      heading("Key ideas"),
      bullet(),
      heading("Definitions"),
      bullet(),
      heading("Worked example"),
      line(),
      heading("Questions to follow up"),
      { type: "checkListItem", content: "" },
    ],
  },
  {
    name: "Cornell",
    blocks: () => [
      heading("Cues", 3),
      bullet("Questions and keywords that prompt recall"),
      heading("Notes", 3),
      line(),
      heading("Summary", 3),
      line("Two or three sentences, written from memory after the session."),
    ],
  },
  {
    name: "Exam summary",
    blocks: () => [
      heading("What the exam covers"),
      bullet(),
      heading("Must-know definitions"),
      bullet(),
      heading("Typical question types"),
      bullet(),
      heading("Mistakes to avoid"),
      bullet(),
      { type: "flashcard", props: { front: "", back: "" } },
    ],
  },
];

export default function NoteView({
  noteId,
  compact,
  onClose,
}: {
  noteId: string;
  compact?: boolean;
  onClose?: () => void;
}) {
  const app = useApp();
  const router = useRouter();
  const note = app.data.notes.find((item) => item.id === noteId);
  if (!note)
    return (
      <div className="flex h-full items-center justify-center p-6">
        <Empty title="This note no longer exists" action={onClose && <Button onClick={onClose}>Close</Button>}>
          It may have been deleted on another device.
        </Empty>
      </div>
    );
  return (
    <NoteEditor
      key={note.id}
      noteId={note.id}
      compact={compact}
      onClose={onClose}
      leave={() => (onClose ? onClose() : router.push(`/s/${note.spaceId}/notes`))}
    />
  );
}

function NoteEditor({
  noteId,
  compact,
  onClose,
  leave,
}: {
  noteId: string;
  compact?: boolean;
  onClose?: () => void;
  leave: () => void;
}) {
  const app = useApp();
  const router = useRouter();
  const scheme = useScheme();
  const { update, remember, noteEditor, toast } = app;
  const note = app.data.notes.find((item) => item.id === noteId)!;
  const space = app.data.spaces.find((item) => item.id === note.spaceId);
  const source = app.documents.find((item) => item.id === note.documentId);
  const [empty, setEmpty] = useState(!note.content?.length && !note.text.trim()),
    [confirm, setConfirm] = useState(false);
  const written = useRef(note.updatedAt),
    applying = useRef(false),
    timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const editor = useCreateBlockNote(
    {
      schema,
      initialContent: note.content?.length ? (note.content as Blocks) : undefined,
    },
    [noteId],
  );

  // Notes written before the block editor are stored as Markdown.
  useEffect(() => {
    if (note.content?.length || !note.text.trim()) return;
    applying.current = true;
    try {
      editor.replaceBlocks(editor.document, editor.tryParseMarkdownToBlocks(note.text));
    } finally {
      setTimeout(() => (applying.current = false), 0);
    }
    // Runs once per opened note.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor]);

  useEffect(() => {
    if (!compact) remember("note", noteId);
  }, [compact, noteId, remember]);

  const save = useCallback(() => {
    timer.current = null;
    const blocks = editor.document;
    let text = "";
    try {
      text = editor.blocksToMarkdownLossy(blocks);
    } catch {
      text = "";
    }
    const at = new Date().toISOString();
    written.current = at;
    update((previous) => ({
      ...previous,
      notes: previous.notes.map((item) =>
        item.id === noteId ? { ...item, content: blocks as unknown[], text, updatedAt: at } : item,
      ),
    }));
  }, [editor, noteId, update]);
  const saveRef = useRef(save);
  saveRef.current = save;
  useEffect(
    () => () => {
      if (timer.current) {
        clearTimeout(timer.current);
        saveRef.current();
      }
    },
    [],
  );
  const changed = () => {
    if (applying.current) return;
    const blocks = editor.document;
    setEmpty(
      blocks.length <= 1 &&
        blocks[0]?.type === "paragraph" &&
        !(blocks[0].content as unknown[] | undefined)?.length,
    );
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(save, 700);
  };

  // A newer copy arriving from another device replaces what's on screen,
  // unless there are unsaved edits here.
  useEffect(() => {
    if (!note.updatedAt || note.updatedAt === written.current) return;
    written.current = note.updatedAt;
    if (timer.current || !note.content?.length) return;
    applying.current = true;
    try {
      editor.replaceBlocks(editor.document, note.content as Blocks);
    } finally {
      setTimeout(() => (applying.current = false), 0);
    }
  }, [editor, note.updatedAt, note.content]);

  const append = useCallback(
    (seed: Seed) => {
      const blocks = (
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
              line(),
            ]
          : [
              ...editor.tryParseMarkdownToBlocks(seed.text),
              ...(seed.documentId
                ? [
                    {
                      type: "passage",
                      props: {
                        text: "Source for the answer above",
                        documentId: seed.documentId,
                        documentTitle: seed.documentTitle,
                        page: seed.sourcePage || 0,
                      },
                    },
                  ]
                : []),
              line(),
            ]
      ) as Blocks;
      const last = editor.document.at(-1);
      if (!last) return;
      const blank = last.type === "paragraph" && !(last.content as unknown[] | undefined)?.length;
      if (blank) editor.replaceBlocks([last], blocks);
      else editor.insertBlocks(blocks, last, "after");
    },
    [editor],
  );
  useEffect(() => {
    const handle = { noteId, title: note.title, append };
    noteEditor.current = handle;
    return () => {
      if (noteEditor.current === handle) noteEditor.current = null;
    };
  }, [append, note.title, noteEditor, noteId]);

  const slashItems = useMemo(
    () => async (query: string) =>
      filterSuggestionItems(
        [
          ...getDefaultReactSlashMenuItems(editor),
          {
            title: "Flashcard",
            subtext: "A prompt and answer you can add to the review deck",
            aliases: ["card", "flash", "revision"],
            group: "Study",
            icon: <Layers3 size={18} />,
            onItemClick: () => insertOrUpdateBlockForSlashMenu(editor, { type: "flashcard" }),
          },
          {
            title: "Practice quiz",
            subtext: "Questions generated from a source in this course",
            aliases: ["quiz", "test", "questions"],
            group: "Study",
            icon: <ListChecks size={18} />,
            onItemClick: () => insertOrUpdateBlockForSlashMenu(editor, { type: "quiz" }),
          },
        ],
        query,
      ),
    [editor],
  );

  const setTitle = (title: string) => {
    const at = new Date().toISOString();
    written.current = at;
    update((previous) => ({
      ...previous,
      notes: previous.notes.map((item) => (item.id === noteId ? { ...item, title, updatedAt: at } : item)),
    }));
  };
  const context = useMemo(
    () => ({ spaceId: note.spaceId, documentId: note.documentId }),
    [note.spaceId, note.documentId],
  );
  const markdown = () => `# ${note.title || "Untitled"}\n\n${editor.blocksToMarkdownLossy(editor.document)}`;
  const remove = () => {
    const copy = note;
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    update((previous) => ({ ...previous, notes: previous.notes.filter((item) => item.id !== noteId) }));
    toast("Note deleted.", {
      label: "Undo",
      run: () => update((previous) => ({ ...previous, notes: [copy, ...previous.notes] })),
    });
    leave();
  };

  return (
    <NoteContext.Provider value={context}>
      <div className="flex h-full flex-col bg-surface">
        <header className="flex h-11 shrink-0 items-center gap-1 border-b border-line px-2">
          {compact && (
            <IconButton label="Close side pane" onClick={onClose}>
              <X size={16} />
            </IconButton>
          )}
          <p className="min-w-0 flex-1 truncate px-1 text-sm text-ink-3 tabular-nums">
            {space?.name || "Notes"}
            {note.updatedAt
              ? ` · Edited ${new Date(note.updatedAt).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}`
              : ""}
          </p>
          {source && !compact && (
            <Button size="sm" onClick={() => app.setPeek({ kind: "doc", id: source.id, page: note.sourcePage, nonce: Date.now() })}>
              <PanelRight size={14} />
              <span className="max-md:hidden">Source beside</span>
            </Button>
          )}
          {compact && (
            <IconButton
              label="Open full size"
              onClick={() => {
                app.setPeek(null);
                router.push(`/s/${note.spaceId}/notes/${note.id}`);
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
            <MenuItem
              icon={<Download size={15} />}
              onSelect={() =>
                download(new Blob([markdown()], { type: "text/markdown" }), `${note.title || "Note"}.md`)
              }
            >
              Export as Markdown
            </MenuItem>
            <MenuItem
              icon={<Download size={15} />}
              onSelect={() =>
                void textPdf(note.title || "Note", editor.blocksToMarkdownLossy(editor.document))
                  .then((bytes) => download(pdfBlob(bytes), `${note.title || "Note"}.pdf`))
                  .catch((problem) => toast(problem instanceof Error ? problem.message : "The export didn't finish."))
              }
            >
              Export as PDF
            </MenuItem>
            {app.data.spaces.length > 1 && (
              <>
                <MenuSeparator />
                <MenuLabel>Move to</MenuLabel>
                {app.data.spaces
                  .filter((item) => item.id !== note.spaceId)
                  .map((item) => (
                    <MenuItem
                      key={item.id}
                      icon={<FolderInput size={15} />}
                      onSelect={() => {
                        update((previous) => ({
                          ...previous,
                          notes: previous.notes.map((entry) =>
                            entry.id === noteId
                              ? { ...entry, spaceId: item.id, updatedAt: new Date().toISOString() }
                              : entry,
                          ),
                        }));
                        if (!compact) router.replace(`/s/${item.id}/notes/${noteId}`);
                        toast(`Moved to ${item.name}.`);
                      }}
                    >
                      {item.name}
                    </MenuItem>
                  ))}
              </>
            )}
            <MenuSeparator />
            <MenuItem danger icon={<Trash2 size={15} />} onSelect={() => setConfirm(true)}>
              Delete note
            </MenuItem>
          </Menu>
        </header>
        <div className="scroll-area flex-1">
          <div className={cn("mx-auto w-full max-w-3xl pb-24", compact ? "px-1 pt-4" : "px-4 pt-8 sm:px-8")}>
            <input
              value={note.title}
              onChange={(event) => setTitle(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  editor.focus();
                }
              }}
              placeholder="Untitled"
              aria-label="Note title"
              className={cn(
                "w-full bg-transparent px-[54px] font-semibold tracking-tight outline-none transition-colors duration-150 placeholder:text-ink-3 placeholder:transition-colors focus:placeholder:text-ink-3/60",
                compact ? "text-lg" : "text-xl",
              )}
            />
            {source && (
              <button
                type="button"
                onClick={() => app.showSource(source.id, note.sourcePage)}
                className="transition-ui press animate-in mx-[54px] mt-1 inline-flex max-w-[calc(100%-108px)] items-center gap-1.5 text-sm text-ink-2 hover:text-accent"
              >
                <BookOpen size={13} className="shrink-0" />
                <span className="truncate">
                  {source.title}
                  {note.sourcePage ? ` · p. ${note.sourcePage}` : ""}
                </span>
              </button>
            )}
            {empty && (
              <div className="animate-in mx-[54px] mt-4 flex flex-wrap items-center gap-2">
                <span className="text-sm text-ink-3">Start from</span>
                {TEMPLATES.map((template) => (
                  <button
                    key={template.name}
                    type="button"
                    onClick={() => {
                      editor.replaceBlocks(editor.document, template.blocks() as Blocks);
                      editor.focus();
                    }}
                    className="transition-ui press h-7 rounded-full border border-line px-2.5 text-sm text-ink-2 hover:border-accent hover:text-accent active:bg-accent-soft"
                  >
                    {template.name}
                  </button>
                ))}
                <span className="text-sm text-ink-3">or type / for blocks</span>
              </div>
            )}
            <div className="mt-3">
              <BlockNoteView editor={editor} theme={scheme} onChange={changed} slashMenu={false}>
                <SuggestionMenuController triggerCharacter="/" getItems={slashItems} />
              </BlockNoteView>
            </div>
          </div>
        </div>
        <Confirm
          open={confirm}
          onClose={() => setConfirm(false)}
          onConfirm={remove}
          title="Delete this note?"
          action="Delete"
        >
          Cards you added to the review deck from it stay in the deck.
        </Confirm>
      </div>
    </NoteContext.Provider>
  );
}
