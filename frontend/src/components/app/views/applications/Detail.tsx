"use client";
import { useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Download,
  ExternalLink,
  FileText,
  Link2,
  MessageSquareText,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { api } from "../../../workspace/api";
import { download } from "../../../workspace/exports";
import {
  kitKindOf,
  missingKit,
  moveApplication,
  pipeline,
  statusLabel,
  typeLabels,
} from "../../../workspace/applications";
import {
  newId,
  type Application,
  type ApplicationStatus,
  type ApplicationType,
  type KitItem,
  type VaultDocument,
} from "../../../workspace/models";
import { useApp } from "../../state";
import { Badge, Button, Dialog, Field, IconButton, Input, Notice, Popover, SectionTitle, Select, Tick } from "../../ui";
import { CommitText, closingInfo, formatDate, titleOf } from "./shared";

export function Detail({ application, onClose }: { application: Application; onClose: () => void }) {
  const app = useApp();
  const { documents } = app;
  const id = application.id;
  const [packBusy, setPackBusy] = useState(false),
    [packNote, setPackNote] = useState<{ tone: "accent" | "amber" | "danger"; text: string } | null>(null),
    [newRequirement, setNewRequirement] = useState(""),
    [newItem, setNewItem] = useState("");

  const patch = (changes: Partial<Application>) =>
    app.update((previous) => ({
      ...previous,
      applications: (previous.applications ?? []).map((item) =>
        item.id === id ? { ...item, ...changes, updatedAt: new Date().toISOString() } : item,
      ),
    }));
  const setKit = (edit: (kit: KitItem[]) => KitItem[]) => patch({ kit: edit(application.kit) });
  const docOf = (item: KitItem) => documents.find((doc) => doc.id === item.documentId);
  const linkedItems = application.kit.filter((item) => docOf(item));
  const cv = application.kit.find((item) => kitKindOf(item.label) === "cv" && docOf(item));
  const closing = closingInfo(application);
  const missing = missingKit(application).length;
  const name = [application.organisation, application.role].filter(Boolean).join(" ") || "application";

  const move = (status: ApplicationStatus) => {
    app.update((previous) => ({
      ...previous,
      applications: (previous.applications ?? []).map((item) => (item.id === id ? moveApplication(item, status) : item)),
    }));
    app.log("Application moved", "Tasks", `${titleOf(application)}: ${statusLabel(status)}`);
  };

  const remove = () => {
    const removed = application;
    app.update((previous) => ({
      ...previous,
      applications: (previous.applications ?? []).filter((item) => item.id !== id),
    }));
    app.log("Application deleted", "Tasks", titleOf(removed));
    onClose();
    app.toast("Application deleted.", {
      label: "Undo",
      run: () =>
        app.update((previous) => ({ ...previous, applications: [...(previous.applications ?? []), removed] })),
    });
  };

  const requirementText = () =>
    application.requirements.length
      ? application.requirements.map((item) => `- ${item}`).join("\n")
      : (application.advert ?? "").slice(0, 3000);

  const compare = () => {
    if (!cv?.documentId) return;
    const documentId = cv.documentId;
    onClose();
    app.ask(
      `Compare my CV with this advert for ${titleOf(application)}${application.organisation ? ` at ${application.organisation}` : ""}. ` +
        `Using only my CV, say which requirements it already shows evidence for, which it does not, and what I could change. ` +
        `Do not invent experience I do not have.\n\nRequirements:\n${requirementText()}`,
      { documentId, send: true },
    );
    app.log("CV compared with advert", "Tasks", titleOf(application));
  };
  const practise = () => {
    onClose();
    app.ask(
      `I am preparing for an interview for ${titleOf(application)}${application.organisation ? ` at ${application.organisation}` : ""}. ` +
        `Ask me the questions I am most likely to get, one at a time. Wait for my answer, then give feedback on it before the next question.` +
        (requirementText() ? `\n\nWhat the advert asks for:\n${requirementText()}` : ""),
      { documentId: null, send: true },
    );
    app.log("Interview practice started", "Tasks", titleOf(application));
  };

  const buildPack = async () => {
    setPackBusy(true);
    setPackNote(null);
    const skipped: string[] = [];
    try {
      const { PDFDocument } = await import("pdf-lib");
      const pack = await PDFDocument.create();
      let added = 0;
      for (const item of linkedItems) {
        try {
          const { url } = await api<{ url: string }>("documents/source", { documentId: item.documentId });
          if (!new URL(url).pathname.toLowerCase().endsWith(".pdf")) {
            skipped.push(`${item.label} (not a PDF)`);
            continue;
          }
          const response = await fetch(url);
          if (!response.ok) throw new Error("download failed");
          const source = await PDFDocument.load(await response.arrayBuffer());
          (await pack.copyPages(source, source.getPageIndices())).forEach((page) => pack.addPage(page));
          added++;
        } catch {
          skipped.push(`${item.label} (could not be read)`);
        }
      }
      if (!added) {
        setPackNote({
          tone: "amber",
          text: `No pack was built. ${skipped.length ? `Skipped: ${skipped.join(", ")}.` : ""}`.trim(),
        });
        return;
      }
      const bytes = (await pack.save()) as Uint8Array<ArrayBuffer>;
      download(new Blob([bytes], { type: "application/pdf" }), `${name} application pack.pdf`);
      app.log("Application pack built", "Tasks", titleOf(application));
      setPackNote({
        tone: skipped.length ? "amber" : "accent",
        text: `Pack downloaded with ${added} ${added === 1 ? "document" : "documents"}.${skipped.length ? ` Skipped: ${skipped.join(", ")}.` : ""}`,
      });
    } catch (problem) {
      setPackNote({ tone: "danger", text: problem instanceof Error ? problem.message : "The pack couldn't be built." });
    } finally {
      setPackBusy(false);
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      width="max-w-3xl"
      title={titleOf(application)}
      description={[application.organisation, typeLabels[application.type]].filter(Boolean).join(" · ")}
      footer={
        <>
          <Button variant="ghost" className="mr-auto" onClick={remove}>
            <Trash2 size={15} />
            Delete
          </Button>
          <Button variant="primary" onClick={onClose}>
            Done
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-6">
        <section className="grid gap-3 sm:grid-cols-2">
          <Field label="Status">
            <Select value={application.status} onChange={(event) => move(event.target.value as ApplicationStatus)}>
              {pipeline.map((step) => (
                <option key={step.status} value={step.status}>
                  {step.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Type">
            <Select
              value={application.type}
              onChange={(event) => patch({ type: event.target.value as ApplicationType })}
            >
              {Object.entries(typeLabels).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Organisation">
            <CommitText label="Organisation" value={application.organisation} onCommit={(value) => patch({ organisation: value.trim() })} />
          </Field>
          <Field label="Role">
            <CommitText label="Role" value={application.role} onCommit={(value) => patch({ role: value.trim() })} />
          </Field>
          <Field label="Closing date" hint={closing ? closing.text : undefined}>
            <Input
              type="date"
              value={application.closing ?? ""}
              onChange={(event) => patch({ closing: event.target.value || undefined })}
            />
          </Field>
          <Field label="Interview date">
            <Input
              type="date"
              value={application.interviewAt?.slice(0, 10) ?? ""}
              onChange={(event) => patch({ interviewAt: event.target.value || undefined })}
            />
          </Field>
          <Field label="Link">
            <div className="flex gap-1.5">
              <CommitText
                label="Link"
                className="min-w-0 flex-1"
                value={application.url ?? ""}
                onCommit={(value) => patch({ url: value.trim() || undefined })}
              />
              {application.url && /^https?:\/\//i.test(application.url) && (
                <a
                  href={application.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Open the link in a new tab"
                  className="transition-ui press-sm inline-flex size-9 shrink-0 items-center justify-center rounded-sm border border-line-strong text-ink-2 hover:bg-subtle hover:text-ink"
                >
                  <ExternalLink size={15} />
                </a>
              )}
            </div>
          </Field>
          <Field label="Location">
            <CommitText label="Location" value={application.location ?? ""} onCommit={(value) => patch({ location: value.trim() || undefined })} />
          </Field>
          <Field label="Pay">
            <CommitText label="Pay" value={application.pay ?? ""} onCommit={(value) => patch({ pay: value.trim() || undefined })} />
          </Field>
          <Field label="Contact">
            <CommitText label="Contact" value={application.contact ?? ""} onCommit={(value) => patch({ contact: value.trim() || undefined })} />
          </Field>
          <div className="sm:col-span-2">
            <Field label="Notes">
              <CommitText
                multiline
                rows={3}
                label="Notes"
                value={application.notes ?? ""}
                onCommit={(value) => patch({ notes: value.trim() || undefined })}
              />
            </Field>
          </div>
        </section>

        <section>
          <SectionTitle>History</SectionTitle>
          <ol className="stagger flex flex-col gap-1 text-sm text-ink-2">
            {application.history.map((entry, index) => (
              <li key={`${entry.at}:${index}`} className="flex gap-3">
                <span className="w-24 shrink-0 font-mono text-xs text-ink-3">{formatDate(entry.at)}</span>
                <span>{statusLabel(entry.status)}</span>
              </li>
            ))}
          </ol>
        </section>

        <section>
          <SectionTitle>Requirements</SectionTitle>
          {application.requirements.length === 0 && (
            <p className="mb-2 text-sm text-ink-3">None recorded. Add the ones the advert asks for.</p>
          )}
          <ul className="mb-2 flex flex-col gap-1.5">
            {application.requirements.map((requirement, index) => (
              <li key={index} className="animate-fade flex items-center gap-1.5">
                <CommitText
                  label={`Requirement ${index + 1}`}
                  className="min-w-0 flex-1"
                  value={requirement}
                  onCommit={(value) =>
                    patch({
                      requirements: application.requirements
                        .map((item, at) => (at === index ? value.trim() : item))
                        .filter(Boolean),
                    })
                  }
                />
                <IconButton
                  label={`Remove requirement ${index + 1}`}
                  onClick={() => patch({ requirements: application.requirements.filter((_, at) => at !== index) })}
                >
                  <X size={15} />
                </IconButton>
              </li>
            ))}
          </ul>
          <form
            className="flex gap-1.5"
            onSubmit={(event) => {
              event.preventDefault();
              if (!newRequirement.trim()) return;
              patch({ requirements: [...application.requirements, newRequirement.trim()] });
              setNewRequirement("");
            }}
          >
            <Input
              aria-label="New requirement"
              placeholder="Add a requirement"
              value={newRequirement}
              onChange={(event) => setNewRequirement(event.target.value)}
            />
            <Button type="submit" disabled={!newRequirement.trim()}>
              <Plus size={15} />
              Add
            </Button>
          </form>
        </section>

        <section>
          <SectionTitle>Application kit</SectionTitle>
          <p className="mb-2 text-sm text-ink-2">
            The documents this application needs. Link each one to a file in your library.
            {missing > 0 && (
              <span className="font-medium text-amber">
                {" "}
                {missing} {missing === 1 ? "document is" : "documents are"} missing.
              </span>
            )}
          </p>
          {application.kit.length === 0 && <p className="mb-2 text-sm text-ink-3">The kit is empty.</p>}
          <ul className="mb-2 rounded-md border border-line">
            {application.kit.map((item, index) => {
              const doc = docOf(item);
              const isMissing = !doc && !item.done;
              return (
                <li key={item.id} className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-2 transition-colors duration-150 last:border-b-0 hover:bg-hover">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-base">{item.label}</p>
                    <p className="truncate text-sm text-ink-3">
                      {doc ? (
                        doc.title
                      ) : item.documentId ? (
                        "Linked file is no longer in your library"
                      ) : item.done ? (
                        "Marked as ready outside Folio"
                      ) : (
                        ""
                      )}
                    </p>
                  </div>
                  {isMissing && (
                    <Badge tone="amber" className="animate-pop">
                      Missing
                    </Badge>
                  )}
                  {doc && (
                    <Badge tone="success" className="animate-pop">
                      <FileText size={11} />
                      Linked
                    </Badge>
                  )}
                  <DocumentPicker
                    documents={documents}
                    label={item.label}
                    current={item.documentId}
                    onPick={(documentId) =>
                      setKit((kit) => kit.map((entry) => (entry.id === item.id ? { ...entry, documentId } : entry)))
                    }
                  />
                  <label className="flex items-center gap-1.5 text-sm text-ink-2">
                    <Tick
                      label="Ready"
                      checked={!!item.done}
                      onChange={(checked) =>
                        setKit((kit) => kit.map((entry) => (entry.id === item.id ? { ...entry, done: checked } : entry)))
                      }
                    />
                    Ready
                  </label>
                  <IconButton
                    label={`Move ${item.label} up`}
                    disabled={index === 0}
                    onClick={() =>
                      setKit((kit) => {
                        const next = [...kit];
                        [next[index - 1], next[index]] = [next[index], next[index - 1]];
                        return next;
                      })
                    }
                  >
                    <ArrowUp size={15} />
                  </IconButton>
                  <IconButton
                    label={`Move ${item.label} down`}
                    disabled={index === application.kit.length - 1}
                    onClick={() =>
                      setKit((kit) => {
                        const next = [...kit];
                        [next[index + 1], next[index]] = [next[index], next[index + 1]];
                        return next;
                      })
                    }
                  >
                    <ArrowDown size={15} />
                  </IconButton>
                  <IconButton
                    label={`Remove ${item.label} from the kit`}
                    onClick={() => setKit((kit) => kit.filter((entry) => entry.id !== item.id))}
                  >
                    <X size={15} />
                  </IconButton>
                </li>
              );
            })}
          </ul>
          <form
            className="mb-3 flex gap-1.5"
            onSubmit={(event) => {
              event.preventDefault();
              if (!newItem.trim()) return;
              setKit((kit) => [...kit, { id: newId(), label: newItem.trim() }]);
              setNewItem("");
            }}
          >
            <Input
              aria-label="New kit document"
              placeholder="Add a document, for example Reference letter"
              value={newItem}
              onChange={(event) => setNewItem(event.target.value)}
            />
            <Button type="submit" disabled={!newItem.trim()}>
              <Plus size={15} />
              Add
            </Button>
          </form>
          <div className="flex flex-wrap items-center gap-3">
            <Button disabled={!linkedItems.length} busy={packBusy} onClick={() => void buildPack()}>
              <Download size={15} />
              Build pack
            </Button>
            <span className="text-sm text-ink-3">
              {linkedItems.length
                ? "Merges the linked PDFs in the order above into one file. Other file types are skipped."
                : "Link at least one document from your library to build a pack."}
            </span>
          </div>
          {packNote && (
            <div className="mt-2">
              <Notice tone={packNote.tone}>{packNote.text}</Notice>
            </div>
          )}
        </section>

        <section>
          <SectionTitle>Prepare</SectionTitle>
          <div className="flex flex-wrap items-center gap-2">
            <Button disabled={!cv} onClick={compare}>
              <MessageSquareText size={15} />
              Compare my CV with this advert
            </Button>
            <Button onClick={practise}>
              <MessageSquareText size={15} />
              Practise interview questions
            </Button>
          </div>
          {!cv && (
            <p className="mt-2 text-sm text-ink-3">To compare your CV, link a CV from your library in the kit above.</p>
          )}
        </section>
      </div>
    </Dialog>
  );
}

function DocumentPicker({
  documents,
  label,
  current,
  onPick,
}: {
  documents: VaultDocument[];
  label: string;
  current?: string;
  onPick: (documentId: string | undefined) => void;
}) {
  const [query, setQuery] = useState("");
  const shown = documents
    .filter((doc) => doc.title.toLowerCase().includes(query.trim().toLowerCase()))
    .slice(0, 30);
  return (
    <Popover
      className="w-72 p-2"
      trigger={
        <Button size="sm">
          <Link2 size={14} />
          {current ? "Change" : "Link"}
          <span className="sr-only"> document for {label}</span>
        </Button>
      }
    >
      <Input
        aria-label="Search your documents"
        placeholder="Search your documents"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        className="mb-2 h-8"
      />
      <ul className="max-h-60 overflow-y-auto">
        {shown.map((doc) => (
          <li key={doc.id}>
            <button
              type="button"
              onClick={() => onPick(doc.id)}
              className="flex w-full flex-col rounded-sm px-2 py-1.5 text-left transition-colors duration-150 hover:bg-hover active:bg-selected"
            >
              <span className="truncate text-base">{doc.title}</span>
              <span className="truncate text-xs text-ink-3">{doc.type}</span>
            </button>
          </li>
        ))}
        {!shown.length && <li className="px-2 py-2 text-sm text-ink-3">No documents match.</li>}
      </ul>
      {current && (
        <button
          type="button"
          onClick={() => onPick(undefined)}
          className="mt-1 w-full rounded-sm px-2 py-1.5 text-left text-sm text-ink-2 transition-colors duration-150 hover:bg-hover active:bg-selected"
        >
          Remove link
        </button>
      )}
    </Popover>
  );
}
