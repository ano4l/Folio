"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { PDFDocument, degrees } from "pdf-lib";
import { ArrowDown, ArrowUp, Camera, Download, FilePlus2, Images, Trash2, Upload, X } from "lucide-react";
import { api } from "../workspace/api";
import { categories, newId, today, type Space, type Task, type VaultDocument } from "../workspace/models";
import { reorder, validateFiles } from "../workspace/DocumentTools";
import { MAX_BOARD_PHOTOS } from "../workspace/board";
import { download, textPdf } from "../workspace/exports";
import { daysUntil, plural, revisionPlan, spaceColor, spaceColors } from "../workspace/study";
import { useApp } from "./state";
import { Button, Confirm, Dialog, Field, IconButton, Input, Notice, Select, Textarea, cn } from "./ui";

export default function Dialogs() {
  const app = useApp();
  const dialog = app.dialog;
  const close = () => app.setDialog(null);
  if (!dialog || dialog.type === "palette") return null;
  if (dialog.type === "upload") return <UploadDialog spaceId={dialog.spaceId} initial={dialog.files} onClose={close} />;
  if (dialog.type === "board") return <BoardDialog spaceId={dialog.spaceId} initial={dialog.files} onClose={close} />;
  if (dialog.type === "tools") return <ToolsDialog onClose={close} />;
  if (dialog.type === "space") return <SpaceDialog space={dialog.space} onClose={close} />;
  if (dialog.type === "task")
    return <TaskDialog task={dialog.task} spaceId={dialog.spaceId} documentId={dialog.documentId} onClose={close} />;
  if (dialog.type === "document") return <DocumentDialog doc={dialog.document} onClose={close} />;
  if (dialog.type === "exam") return <ExamDialog space={dialog.space} onClose={close} />;
  if (dialog.type === "delete-document") return <DeleteDocument doc={dialog.document} onClose={close} />;
  if (dialog.type === "delete-space") return <DeleteSpace space={dialog.space} onClose={close} />;
  return null;
}

function Dropzone({
  accept,
  multiple,
  label,
  onFiles,
}: {
  accept: string;
  multiple?: boolean;
  label: string;
  onFiles: (files: File[]) => void;
}) {
  const [over, setOver] = useState(false);
  return (
    <label
      onDragOver={(event) => {
        event.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => {
        event.preventDefault();
        event.stopPropagation();
        setOver(false);
        onFiles(Array.from(event.dataTransfer.files));
      }}
      className={cn(
        "transition-ui flex cursor-pointer flex-col items-center gap-1.5 rounded-md border border-dashed px-4 py-6 text-center duration-200 focus-within:border-accent",
        over ? "scale-[1.015] border-accent bg-accent-soft" : "border-line-strong hover:border-accent hover:bg-subtle",
      )}
    >
      <Upload size={18} className={cn("transition-colors duration-150", over ? "animate-float text-accent" : "text-ink-3")} />
      <span className="text-base font-medium">{label}</span>
      <span className="text-sm text-ink-3">or drop files here</span>
      <input
        type="file"
        className="sr-only"
        accept={accept}
        multiple={multiple}
        onChange={(event) => {
          onFiles(Array.from(event.target.files || []));
          event.target.value = "";
        }}
      />
    </label>
  );
}

const size = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(bytes > 1024 * 1024 ? 1 : 2)} MB`;

function UploadDialog({ spaceId, initial, onClose }: { spaceId?: string; initial?: File[]; onClose: () => void }) {
  const app = useApp();
  const [files, setFiles] = useState<File[]>(initial || []),
    [title, setTitle] = useState(""),
    [category, setCategory] = useState(spaceId ? "Lecture Notes" : "Document"),
    [space, setSpace] = useState(spaceId || "");
  return (
    <Dialog
      open
      onClose={onClose}
      title="Add documents"
      description="PDF, Word or image, up to 20 MB and 100 pages each."
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            disabled={!files.length}
            onClick={() => {
              app.upload(files, { spaceId: space || undefined, title, category });
              onClose();
            }}
          >
            Upload{files.length > 1 ? ` ${files.length} files` : ""}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Dropzone
          multiple
          accept="application/pdf,.docx,image/jpeg,image/png"
          label="Choose files"
          onFiles={(incoming) => setFiles((previous) => [...previous, ...incoming].slice(0, 12))}
        />
        {files.length > 0 && (
          <ul className="rounded-md border border-line">
            {files.map((file, index) => (
              <li key={`${file.name}:${index}`} className="animate-in flex h-9 items-center gap-2 border-b border-line pr-1 pl-3 last:border-b-0">
                <span className="min-w-0 flex-1 truncate text-sm">{file.name}</span>
                <span className="text-xs text-ink-3 tabular-nums">{size(file.size)}</span>
                <IconButton label={`Remove ${file.name}`} tip={false} onClick={() => setFiles(files.filter((_, at) => at !== index))}>
                  <Trash2 size={13} />
                </IconButton>
              </li>
            ))}
          </ul>
        )}
        {files.length === 1 && (
          <Field label="Title" hint="Leave empty to use the file name.">
            <Input value={title} maxLength={240} onChange={(event) => setTitle(event.target.value)} placeholder={files[0].name.replace(/\.[^.]+$/, "")} />
          </Field>
        )}
        <div className="grid grid-cols-2 gap-3">
          <Field label="Course">
            <Select value={space} onChange={(event) => setSpace(event.target.value)}>
              <option value="">Inbox (file later)</option>
              {app.data.spaces.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Type">
            <Select value={category} onChange={(event) => setCategory(event.target.value)}>
              {categories.map((item) => (
                <option key={item}>{item}</option>
              ))}
            </Select>
          </Field>
        </div>
      </div>
    </Dialog>
  );
}

const isPhoto = (file: File) => file.type.startsWith("image/") || /\.(jpe?g|png|heic|heif|webp)$/i.test(file.name);

/** Photos of a lecture board go into a course and come back as a draft note. */
function BoardDialog({ spaceId, initial, onClose }: { spaceId?: string; initial?: File[]; onClose: () => void }) {
  const app = useApp();
  const spaces = app.data.spaces;
  const [files, setFiles] = useState<File[]>(() => (initial || []).filter(isPhoto).slice(0, MAX_BOARD_PHOTOS)),
    [space, setSpace] = useState(spaceId || spaces[0]?.id || ""),
    [name, setName] = useState(""),
    [note, setNote] = useState("");
  const camera = useRef<HTMLInputElement>(null),
    gallery = useRef<HTMLInputElement>(null);
  // Previews are local object URLs: nothing leaves the device until Add.
  const previews = useMemo(() => files.map((file) => URL.createObjectURL(file)), [files]);
  useEffect(() => () => previews.forEach((url) => URL.revokeObjectURL(url)), [previews]);

  const add = (incoming: File[]) => {
    const photos = incoming.filter(isPhoto);
    const room = MAX_BOARD_PHOTOS - files.length;
    setNote(
      photos.length < incoming.length
        ? "Only photos can be added here."
        : photos.length > room
          ? `Up to ${MAX_BOARD_PHOTOS} photos at a time. Add the rest as a second batch.`
          : "",
    );
    setFiles([...files, ...photos.slice(0, Math.max(0, room))]);
  };
  const ready = files.length > 0 && (space ? true : name.trim().length > 0);
  const save = () => {
    if (!ready) return;
    app.addBoardPhotos(files, space || app.createSpace(name));
    onClose();
  };
  const pick = (event: React.ChangeEvent<HTMLInputElement>) => {
    add(Array.from(event.target.files || []));
    event.target.value = "";
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title="Board photos"
      description="The board, a slide or a handwritten page. Folio keeps the photos in the course and drafts a note from what is written."
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!ready} onClick={save}>
            {files.length > 1 ? `Add ${files.length} photos` : "Add photo"}
          </Button>
        </>
      }
    >
      <div
        className="flex flex-col gap-4"
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault();
          event.stopPropagation();
          add(Array.from(event.dataTransfer.files));
        }}
      >
        <input ref={camera} type="file" className="sr-only" tabIndex={-1} aria-hidden capture="environment" accept="image/*" onChange={pick} />
        <input ref={gallery} type="file" className="sr-only" tabIndex={-1} aria-hidden multiple accept="image/*" onChange={pick} />
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => camera.current?.click()}
            disabled={files.length >= MAX_BOARD_PHOTOS}
            className="transition-ui press flex flex-col items-center gap-1.5 rounded-md border border-line-strong bg-surface px-3 py-4 text-center hover:border-accent hover:bg-subtle disabled:pointer-events-none disabled:opacity-50"
          >
            <Camera size={18} className="text-accent" />
            <span className="text-base font-medium">Take a photo</span>
          </button>
          <button
            type="button"
            onClick={() => gallery.current?.click()}
            disabled={files.length >= MAX_BOARD_PHOTOS}
            className="transition-ui press flex flex-col items-center gap-1.5 rounded-md border border-line-strong bg-surface px-3 py-4 text-center hover:border-accent hover:bg-subtle disabled:pointer-events-none disabled:opacity-50"
          >
            <Images size={18} className="text-accent" />
            <span className="text-base font-medium">Choose from gallery</span>
          </button>
        </div>
        {files.length > 0 && (
          <ul className="grid grid-cols-3 gap-2" aria-label="Photos to add">
            {files.map((file, index) => (
              <li key={previews[index]} className="animate-pop group relative aspect-[4/3] overflow-hidden rounded-md border border-line bg-subtle">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={previews[index]} alt={`Photo ${index + 1}`} className="size-full object-cover" />
                <span className="absolute bottom-1 left-1 rounded-sm bg-black/60 px-1.5 font-mono text-xs text-white">{index + 1}</span>
                <button
                  type="button"
                  aria-label={`Remove photo ${index + 1}`}
                  onClick={() => setFiles(files.filter((_, at) => at !== index))}
                  className="transition-ui press-sm absolute top-1 right-1 flex size-6 items-center justify-center rounded-full bg-black/60 text-white hover:bg-black/80"
                >
                  <X size={13} />
                </button>
              </li>
            ))}
          </ul>
        )}
        {files.length > 1 && (
          <p className="-mt-2 text-xs text-ink-3">The photos become one note, in this order.</p>
        )}
        {spaces.length ? (
          <Field label="Course">
            <Select value={space} onChange={(event) => setSpace(event.target.value)}>
              {spaces.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </Select>
          </Field>
        ) : (
          <Field label="Course" hint="Photos live in a course. Name the one this lecture belongs to.">
            <Input value={name} maxLength={80} onChange={(event) => setName(event.target.value)} placeholder="Database Systems 2" />
          </Field>
        )}
        <p className="text-sm text-ink-3">
          Handwriting can be misread. The note is a draft: anything Folio could not read is marked [unclear], and the
          photo stays beside it so you can check.
        </p>
        <Notice key={note}>{note}</Notice>
      </div>
    </Dialog>
  );
}

function SpaceDialog({ space, onClose }: { space?: Space; onClose: () => void }) {
  const app = useApp();
  const router = useRouter();
  const index = space ? app.data.spaces.findIndex((item) => item.id === space.id) : app.data.spaces.length;
  const [name, setName] = useState(space?.name || ""),
    [color, setColor] = useState(space ? spaceColor(space, index) : spaceColors[index % spaceColors.length]),
    [files, setFiles] = useState<File[]>([]);
  const duplicate = app.data.spaces.some(
    (item) => item.id !== space?.id && item.name.trim().toLowerCase() === name.trim().toLowerCase(),
  );
  const save = () => {
    if (!name.trim() || duplicate) return;
    if (space)
      app.update((previous) => ({
        ...previous,
        spaces: previous.spaces.map((item) => (item.id === space.id ? { ...item, name: name.trim(), color } : item)),
      }));
    else {
      const id = app.createSpace(name, { color });
      if (files.length) app.upload(files, { spaceId: id, category: "Lecture Notes" });
      router.push(`/s/${id}`);
    }
    onClose();
  };
  return (
    <Dialog
      open
      onClose={onClose}
      title={space ? "Edit course" : "New course"}
      description={space ? undefined : "One per module, with its sources, notes and practice."}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!name.trim() || duplicate} onClick={save}>
            {space ? "Save" : "Create course"}
          </Button>
        </>
      }
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          save();
        }}
      >
        <Field label="Name" hint={duplicate ? "You already have a course with this name." : undefined}>
          <Input autoFocus value={name} maxLength={80} onChange={(event) => setName(event.target.value)} placeholder="Database Systems 2" />
        </Field>
        <div className="flex flex-col gap-1.5">
          <span className="text-sm font-medium text-ink-2">Colour</span>
          <div className="flex gap-2" role="radiogroup" aria-label="Colour">
            {spaceColors.map((item) => (
              <button
                key={item}
                type="button"
                role="radio"
                aria-checked={color === item}
                aria-label={item}
                onClick={() => setColor(item)}
                className={cn(
                  "transition-ui press-sm flex size-6 items-center justify-center rounded-full ease-spring hover:scale-110",
                  color === item && "ring-2 ring-ink ring-offset-2 ring-offset-surface",
                )}
                style={{ background: item }}
              >
                {color === item && (
                  <svg key="tick" width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden className="animate-pop text-white">
                    <path d="M2.5 6.4 5 8.8l4.6-5.4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                )}
              </button>
            ))}
          </div>
        </div>
        {!space && (
          <div className="flex flex-col gap-1.5">
            <span className="text-sm font-medium text-ink-2">Course outline or first sources (optional)</span>
            {files.length ? (
              <p className="flex items-center gap-2 rounded-sm border border-line px-3 py-2 text-sm">
                <span className="min-w-0 flex-1 truncate">{files.map((file) => file.name).join(", ")}</span>
                <button type="button" className="transition-ui press text-ink-3 hover:text-ink" onClick={() => setFiles([])}>
                  Remove
                </button>
              </p>
            ) : (
              <Dropzone multiple accept="application/pdf,.docx,image/jpeg,image/png" label="Choose files" onFiles={(incoming) => setFiles(incoming.slice(0, 6))} />
            )}
            <span className="text-xs text-ink-3">Due dates in an outline are added to your planner automatically.</span>
          </div>
        )}
      </form>
    </Dialog>
  );
}

function TaskDialog({
  task,
  spaceId,
  documentId,
  onClose,
}: {
  task?: Task;
  spaceId?: string;
  documentId?: string;
  onClose: () => void;
}) {
  const app = useApp();
  const existing = !!task?.id;
  const [title, setTitle] = useState(task?.title || ""),
    [due, setDue] = useState(task?.due || today()),
    [priority, setPriority] = useState<Task["priority"]>(task?.priority || "Normal"),
    [space, setSpace] = useState(task?.spaceId || spaceId || ""),
    [kind, setKind] = useState<NonNullable<Task["kind"]>>(task?.kind || "task");
  const valid = title.trim() && /^\d{4}-\d{2}-\d{2}$/.test(due);
  const save = () => {
    if (!valid) return;
    const next: Task = {
      ...(task || { completed: false }),
      id: task?.id || newId(),
      title: title.trim(),
      due,
      priority,
      completed: task?.completed || false,
      spaceId: space || undefined,
      kind,
      documentId: task?.documentId || documentId,
    };
    app.update((previous) => ({
      ...previous,
      tasks: existing ? previous.tasks.map((item) => (item.id === next.id ? next : item)) : [...previous.tasks, next],
    }));
    if (!existing) app.log("Task added", "Tasks", next.title);
    onClose();
  };
  return (
    <Dialog
      open
      onClose={onClose}
      title={existing ? "Edit task" : "New task"}
      footer={
        <>
          {existing && (
            <Button
              variant="ghost"
              className="mr-auto text-danger"
              onClick={() => {
                app.update((previous) => ({
                  ...previous,
                  tasks: previous.tasks.filter((item) => item.id !== task!.id),
                  dismissedImports:
                    task!.importKey && !previous.dismissedImports.includes(task!.importKey)
                      ? [...previous.dismissedImports, task!.importKey]
                      : previous.dismissedImports,
                }));
                app.toast("Task deleted.", {
                  label: "Undo",
                  run: () =>
                    app.update((previous) => ({
                      ...previous,
                      tasks: [...previous.tasks, task!],
                      dismissedImports: previous.dismissedImports.filter((key) => key !== task!.importKey),
                    })),
                });
                onClose();
              }}
            >
              Delete
            </Button>
          )}
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!valid} onClick={save}>
            Save
          </Button>
        </>
      }
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          save();
        }}
      >
        <Field label="Title">
          <Input autoFocus value={title} maxLength={200} onChange={(event) => setTitle(event.target.value)} placeholder="Submit assignment 2" />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Due">
            <Input type="date" value={due} onChange={(event) => setDue(event.target.value)} />
          </Field>
          <Field label="Priority">
            <Select value={priority} onChange={(event) => setPriority(event.target.value as Task["priority"])}>
              <option>High</option>
              <option>Normal</option>
              <option>Low</option>
            </Select>
          </Field>
          <Field label="Course">
            <Select value={space} onChange={(event) => setSpace(event.target.value)}>
              <option value="">None</option>
              {app.data.spaces.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Kind">
            <Select value={kind} onChange={(event) => setKind(event.target.value as NonNullable<Task["kind"]>)}>
              <option value="task">Task or deadline</option>
              <option value="exam">Exam or test</option>
            </Select>
          </Field>
        </div>
        {task?.excerpt && (
          <div className="rounded-sm border-l-2 border-line-strong bg-subtle px-3 py-2 text-sm text-ink-2">
            “{task.excerpt}”
            {task.documentId && (
              <button
                type="button"
                className="link-line mt-1 block font-medium text-accent"
                onClick={() => {
                  app.showSource(task.documentId!, task.sourcePage);
                  onClose();
                }}
              >
                Show in source{task.sourcePage ? `, page ${task.sourcePage}` : ""}
              </button>
            )}
          </div>
        )}
      </form>
    </Dialog>
  );
}

function DocumentDialog({ doc, onClose }: { doc: VaultDocument; onClose: () => void }) {
  const app = useApp();
  const [title, setTitle] = useState(doc.title),
    [category, setCategory] = useState(doc.type),
    [spaces, setSpaces] = useState(() =>
      app.data.spaces.filter((space) => space.documentIds.includes(doc.id)).map((space) => space.id),
    ),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const options = categories.includes(doc.type) ? categories : [doc.type, ...categories];
  const save = async () => {
    setBusy(true);
    setError("");
    try {
      if (title.trim() !== doc.title || category !== doc.type) {
        await api("documents/update", { documentId: doc.id, title: title.trim(), category });
        await app.refresh();
      }
      app.update((previous) => ({
        ...previous,
        spaces: previous.spaces.map((space) => {
          const has = space.documentIds.includes(doc.id),
            want = spaces.includes(space.id);
          return has === want
            ? space
            : {
                ...space,
                documentIds: want ? [...space.documentIds, doc.id] : space.documentIds.filter((id) => id !== doc.id),
              };
        }),
      }));
      onClose();
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "The changes couldn't be saved.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open
      onClose={onClose}
      title="Document details"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" busy={busy} disabled={!title.trim()} onClick={() => void save()}>
            Save
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Field label="Title">
          <Input autoFocus value={title} maxLength={240} onChange={(event) => setTitle(event.target.value)} />
        </Field>
        <Field label="Type">
          <Select value={category} onChange={(event) => setCategory(event.target.value)}>
            {options.map((item) => (
              <option key={item}>{item}</option>
            ))}
          </Select>
        </Field>
        {app.data.spaces.length > 0 && (
          <fieldset>
            <legend className="mb-1.5 text-sm font-medium text-ink-2">Courses</legend>
            <div className="scroll-area max-h-44 rounded-sm border border-line">
              {app.data.spaces.map((space, index) => (
                <label key={space.id} className="flex h-9 cursor-pointer items-center gap-2.5 border-b border-line px-3 transition-colors duration-150 last:border-b-0 hover:bg-hover active:bg-selected">
                  <input
                    type="checkbox"
                    className="size-4 accent-[var(--accent)]"
                    checked={spaces.includes(space.id)}
                    onChange={() =>
                      setSpaces((previous) =>
                        previous.includes(space.id) ? previous.filter((id) => id !== space.id) : [...previous, space.id],
                      )
                    }
                  />
                  <span className="size-2 rounded-full" style={{ background: spaceColor(space, index) }} />
                  <span className="truncate text-base">{space.name}</span>
                </label>
              ))}
            </div>
          </fieldset>
        )}
        <Notice key={error}>{error}</Notice>
      </div>
    </Dialog>
  );
}

function ExamDialog({ space, onClose }: { space: Space; onClose: () => void }) {
  const app = useApp();
  const [date, setDate] = useState(space.examDate || ""),
    [plan, setPlan] = useState(!space.examDate);
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(date);
  const steps = valid ? revisionPlan(space.name, date) : [];
  const save = (clear = false) => {
    app.update((previous) => {
      const withoutExam = previous.tasks.filter((task) => !(task.kind === "exam" && task.spaceId === space.id && task.importKey === `exam:${space.id}`));
      const withoutPlan = withoutExam.filter((task) => !task.importKey?.startsWith(`plan:${space.id}:`) || task.completed);
      return {
        ...previous,
        spaces: previous.spaces.map((item) => (item.id === space.id ? { ...item, examDate: clear ? undefined : date } : item)),
        tasks: clear
          ? withoutPlan
          : [
              ...(plan ? withoutPlan : withoutExam),
              {
                id: newId(),
                title: `${space.name} exam`,
                due: date,
                priority: "High" as const,
                completed: false,
                spaceId: space.id,
                kind: "exam" as const,
                importKey: `exam:${space.id}`,
              },
              ...(plan
                ? steps.map((step, index) => ({
                    id: newId(),
                    title: step.title,
                    due: step.due,
                    priority: "Normal" as const,
                    completed: false,
                    spaceId: space.id,
                    importKey: `plan:${space.id}:${index}`,
                  }))
                : []),
            ],
      };
    });
    app.toast(clear ? "Exam date removed." : plan && steps.length ? "Exam date set and revision plan added to your planner." : "Exam date set.");
    onClose();
  };
  return (
    <Dialog
      open
      onClose={onClose}
      title={`${space.name} exam`}
      footer={
        <>
          {space.examDate && (
            <Button variant="ghost" className="mr-auto text-danger" onClick={() => save(true)}>
              Remove date
            </Button>
          )}
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!valid} onClick={() => save()}>
            Save
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Field label="Exam date">
          <Input type="date" autoFocus value={date} min={today()} onChange={(event) => setDate(event.target.value)} />
        </Field>
        {valid && daysUntil(date) >= 1 && (
          <label className="flex cursor-pointer items-start gap-2.5">
            <input type="checkbox" className="mt-0.5 size-4 accent-[var(--accent)]" checked={plan} onChange={() => setPlan(!plan)} />
            <span>
              <span className="text-base font-medium">Add a revision plan to the planner</span>
              <span className="block text-sm text-ink-2">
                {plural(steps.length, "milestone")} spread over the {plural(daysUntil(date), "day")} you have:
              </span>
              <ul className="stagger mt-1.5 flex flex-col gap-0.5 text-sm text-ink-2 tabular-nums">
                {steps.map((step) => (
                  <li key={step.due + step.title}>
                    {new Date(`${step.due}T12:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short" })} ·{" "}
                    {step.title.split(" · ")[0]}
                  </li>
                ))}
              </ul>
            </span>
          </label>
        )}
      </div>
    </Dialog>
  );
}

function DeleteDocument({ doc, onClose }: { doc: VaultDocument; onClose: () => void }) {
  const app = useApp();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <Confirm
      open
      onClose={onClose}
      busy={busy}
      title="Move to recycle bin?"
      action="Move to bin"
      onConfirm={() => {
        setBusy(true);
        app
          .deleteDocument(doc)
          .then(() => {
            if (window.location.pathname === `/doc/${doc.id}`) router.push("/library");
            onClose();
          })
          .catch((problem) => {
            app.toast(problem instanceof Error ? problem.message : "The document couldn't be moved.");
            setBusy(false);
          });
      }}
    >
      “{doc.title}” leaves your library and spaces. You can restore it from the recycle bin. Notes and cards made
      from it are kept.
    </Confirm>
  );
}

function DeleteSpace({ space, onClose }: { space: Space; onClose: () => void }) {
  const app = useApp();
  const router = useRouter();
  const notes = app.data.notes.filter((note) => note.spaceId === space.id).length,
    cards = app.data.cards.filter((card) => card.spaceId === space.id).length;
  return (
    <Confirm
      open
      onClose={onClose}
      title={`Delete ${space.name}?`}
      action="Delete course"
      onConfirm={() => {
        const snapshot = app.data;
        app.update((previous) => ({
          ...previous,
          spaces: previous.spaces.filter((item) => item.id !== space.id),
          notes: previous.notes.filter((note) => note.spaceId !== space.id),
          cards: previous.cards.filter((card) => card.spaceId !== space.id),
          quizzes: Object.fromEntries(Object.entries(previous.quizzes).filter(([, quiz]) => quiz.spaceId !== space.id)),
          tasks: previous.tasks.map((task) => (task.spaceId === space.id ? { ...task, spaceId: undefined } : task)),
        }));
        app.toast(`${space.name} deleted.`, {
          label: "Undo",
          run: () =>
            app.update((previous) => ({
              ...previous,
              spaces: [...previous.spaces, space],
              notes: [...previous.notes, ...snapshot.notes.filter((note) => note.spaceId === space.id)],
              cards: [...previous.cards, ...snapshot.cards.filter((card) => card.spaceId === space.id)],
              quizzes: {
                ...previous.quizzes,
                ...Object.fromEntries(Object.entries(snapshot.quizzes).filter(([, quiz]) => quiz.spaceId === space.id)),
              },
            })),
        });
        if (window.location.pathname.startsWith(`/s/${space.id}`)) router.push("/today");
        onClose();
      }}
    >
      This deletes {plural(notes, "note")}, {plural(cards, "card")} and the quiz history in this space. The{" "}
      {plural(space.documentIds.length, "source")} stay in your library.
    </Confirm>
  );
}

type Mode = "merge" | "images" | "pages" | "rotate" | "text" | "docx";
const MODES: [Mode, string][] = [
  ["merge", "Merge PDFs"],
  ["images", "Images to PDF"],
  ["pages", "Extract or reorder pages"],
  ["rotate", "Rotate a PDF"],
  ["text", "Text to PDF"],
  ["docx", "Word to PDF"],
];

function ToolsDialog({ onClose }: { onClose: () => void }) {
  const app = useApp();
  const [mode, setMode] = useState<Mode>("merge"),
    [files, setFiles] = useState<File[]>([]),
    [pageOrder, setPageOrder] = useState<number[]>([]),
    [angle, setAngle] = useState(90),
    [text, setText] = useState(""),
    [title, setTitle] = useState("Prepared document"),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [result, setResult] = useState<File | null>(null);
  const camera = useRef<HTMLInputElement>(null);
  const add = async (incoming: File[]) => {
    setError("");
    setResult(null);
    try {
      const next = mode === "merge" || mode === "images" ? [...files, ...incoming] : incoming.slice(0, 1);
      validateFiles(next, mode);
      if (mode === "pages" || mode === "rotate") {
        const pdf = await PDFDocument.load(await next[0].arrayBuffer());
        if (pdf.getPageCount() > 100) throw new Error("Choose a PDF with up to 100 pages.");
        setPageOrder(Array.from({ length: pdf.getPageCount() }, (_, index) => index));
      }
      setFiles(next);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "This file couldn't be read.");
    }
  };
  const prepare = async () => {
    setBusy(true);
    setError("");
    setResult(null);
    try {
      if (mode !== "text") validateFiles(files, mode);
      let bytes: Uint8Array<ArrayBuffer>;
      if (mode === "text" || mode === "docx") {
        let content = text;
        if (mode === "docx") {
          const mammoth = await import("mammoth/mammoth.browser");
          content = (await mammoth.extractRawText({ arrayBuffer: await files[0].arrayBuffer() })).value;
        }
        if (!content.trim()) throw new Error("No readable text was found.");
        bytes = await textPdf(title.trim() || "Document", content);
      } else {
        const pdf = await PDFDocument.create();
        if (mode === "merge") {
          let total = 0;
          for (const file of files) {
            const source = await PDFDocument.load(await file.arrayBuffer());
            total += source.getPageCount();
            if (total > 100) throw new Error("The merged PDF can have at most 100 pages.");
            (await pdf.copyPages(source, source.getPageIndices())).forEach((page) => pdf.addPage(page));
          }
        }
        if (mode === "images")
          for (const file of files) {
            const buffer = await file.arrayBuffer(),
              image = file.type === "image/png" ? await pdf.embedPng(buffer) : await pdf.embedJpg(buffer);
            const page = pdf.addPage([595.28, 841.89]),
              scale = Math.min(499 / image.width, 745 / image.height);
            page.drawImage(image, {
              x: (595.28 - image.width * scale) / 2,
              y: (841.89 - image.height * scale) / 2,
              width: image.width * scale,
              height: image.height * scale,
            });
          }
        if (mode === "pages" || mode === "rotate") {
          if (!pageOrder.length) throw new Error("Keep at least one page.");
          const source = await PDFDocument.load(await files[0].arrayBuffer());
          (await pdf.copyPages(source, pageOrder)).forEach((page) => {
            if (mode === "rotate") page.setRotation(degrees((page.getRotation().angle + angle) % 360));
            pdf.addPage(page);
          });
        }
        bytes = (await pdf.save()) as Uint8Array<ArrayBuffer>;
      }
      if (bytes.length > 20 * 1024 * 1024) throw new Error("The result is over 20 MB. Remove some files or pages.");
      if ((await PDFDocument.load(bytes)).getPageCount() > 100)
        throw new Error("The result is over 100 pages. Split the source into smaller sections.");
      setResult(new File([bytes], `${title.trim() || "Prepared document"}.pdf`, { type: "application/pdf" }));
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "This document couldn't be prepared.");
    } finally {
      setBusy(false);
    }
  };
  const reset = (next: Mode) => {
    setMode(next);
    setFiles([]);
    setResult(null);
    setPageOrder([]);
    setError("");
  };
  return (
    <Dialog
      open
      onClose={onClose}
      width="max-w-xl"
      title="PDF tools"
      description="Files are prepared in this browser. Nothing is uploaded until you choose to."
      footer={
        result ? (
          <>
            <span className="mr-auto min-w-0 self-center truncate text-sm text-ink-2">
              {result.name} · {size(result.size)}
            </span>
            <Button onClick={() => download(result, result.name)}>
              <Download size={15} />
              Download
            </Button>
            <Button
              variant="primary"
              onClick={() => {
                app.upload([result], { title: title.trim() || "Prepared document" });
                onClose();
              }}
            >
              <Upload size={15} />
              Add to library
            </Button>
          </>
        ) : (
          <>
            <Button onClick={onClose}>Cancel</Button>
            <Button
              variant="primary"
              busy={busy}
              disabled={mode === "text" ? !text.trim() : !files.length}
              onClick={() => void prepare()}
            >
              <FilePlus2 size={15} />
              Prepare PDF
            </Button>
          </>
        )
      }
    >
      <div className="flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Tool">
            <Select value={mode} onChange={(event) => reset(event.target.value as Mode)}>
              {MODES.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Output title">
            <Input
              value={title}
              maxLength={120}
              onChange={(event) => {
                setTitle(event.target.value);
                setResult(null);
              }}
            />
          </Field>
        </div>
        {mode === "text" ? (
          <Field label="Text">
            <Textarea
              rows={9}
              value={text}
              onChange={(event) => {
                setText(event.target.value);
                setResult(null);
              }}
              placeholder="Paste the text for your PDF"
            />
          </Field>
        ) : (
          <>
            <Dropzone
              multiple={mode === "merge" || mode === "images"}
              accept={mode === "images" ? "image/jpeg,image/png" : mode === "docx" ? ".docx" : "application/pdf"}
              label={mode === "images" ? "Choose JPEG or PNG images" : mode === "docx" ? "Choose a Word document" : mode === "merge" ? "Choose PDFs" : "Choose a PDF"}
              onFiles={(incoming) => void add(incoming)}
            />
            {mode === "images" && (
              <>
                <input
                  ref={camera}
                  type="file"
                  className="sr-only"
                  capture="environment"
                  accept="image/jpeg,image/png"
                  onChange={(event) => {
                    void add(Array.from(event.target.files || []));
                    event.target.value = "";
                  }}
                />
                <Button className="self-start" onClick={() => camera.current?.click()}>
                  <Camera size={15} />
                  Use camera
                </Button>
              </>
            )}
            {files.length > 0 && (
              <ul className="rounded-md border border-line">
                {files.map((file, index) => (
                  <li key={`${file.name}:${index}`} className="animate-in flex h-9 items-center gap-1 border-b border-line pr-1 pl-3 last:border-b-0">
                    <span className="min-w-0 flex-1 truncate text-sm">
                      {index + 1}. {file.name}
                    </span>
                    <span className="mr-1 text-xs text-ink-3 tabular-nums">{size(file.size)}</span>
                    {files.length > 1 && (
                      <>
                        <IconButton label="Move up" tip={false} disabled={index === 0} onClick={() => { setFiles(reorder(files, index, index - 1)); setResult(null); }}>
                          <ArrowUp size={13} />
                        </IconButton>
                        <IconButton label="Move down" tip={false} disabled={index === files.length - 1} onClick={() => { setFiles(reorder(files, index, index + 1)); setResult(null); }}>
                          <ArrowDown size={13} />
                        </IconButton>
                      </>
                    )}
                    <IconButton
                      label="Remove"
                      tip={false}
                      onClick={() => {
                        setFiles(files.filter((_, at) => at !== index));
                        setPageOrder([]);
                        setResult(null);
                      }}
                    >
                      <Trash2 size={13} />
                    </IconButton>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
        {(mode === "pages" || mode === "rotate") && pageOrder.length > 0 && (
          <fieldset>
            <legend className="mb-1.5 text-sm font-medium text-ink-2">Output pages, in order</legend>
            <ul className="scroll-area max-h-48 rounded-md border border-line">
              {pageOrder.map((page, index) => (
                <li key={page} className="animate-in flex h-8 items-center gap-1 border-b border-line pr-1 pl-3 last:border-b-0">
                  <span className="flex-1 text-sm">Page {page + 1}</span>
                  <IconButton label={`Move page ${page + 1} up`} tip={false} disabled={index === 0} onClick={() => { setPageOrder(reorder(pageOrder, index, index - 1)); setResult(null); }}>
                    <ArrowUp size={13} />
                  </IconButton>
                  <IconButton label={`Move page ${page + 1} down`} tip={false} disabled={index === pageOrder.length - 1} onClick={() => { setPageOrder(reorder(pageOrder, index, index + 1)); setResult(null); }}>
                    <ArrowDown size={13} />
                  </IconButton>
                  <IconButton label={`Remove page ${page + 1}`} tip={false} onClick={() => { setPageOrder(pageOrder.filter((_, at) => at !== index)); setResult(null); }}>
                    <Trash2 size={13} />
                  </IconButton>
                </li>
              ))}
            </ul>
          </fieldset>
        )}
        {mode === "rotate" && (
          <Field label="Rotate clockwise">
            <Select
              value={angle}
              onChange={(event) => {
                setAngle(+event.target.value);
                setResult(null);
              }}
            >
              <option value={90}>90 degrees</option>
              <option value={180}>180 degrees</option>
              <option value={270}>270 degrees</option>
            </Select>
          </Field>
        )}
        {mode === "docx" && (
          <p className="text-sm text-ink-3">
            The PDF contains the document&apos;s readable text. Word layout, images and tables aren&apos;t reproduced.
          </p>
        )}
        <p className="text-xs text-ink-3">Up to 20 MB in total, 100 PDF pages or 20 images.</p>
        <Notice key={error}>{error}</Notice>
      </div>
    </Dialog>
  );
}
