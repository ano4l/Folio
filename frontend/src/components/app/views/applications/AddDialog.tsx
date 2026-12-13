"use client";
import { useState } from "react";
import { newId, type Application, type ApplicationType } from "../../../workspace/models";
import { api } from "../../../workspace/api";
import {
  defaultKit,
  kitFromLabels,
  parseAdvert,
  suggestKitDocuments,
  typeLabels,
} from "../../../workspace/applications";
import { useApp } from "../../state";
import { Button, Dialog, Field, Input, Notice, Select, Textarea } from "../../ui";

type AdvertResult = {
  organisation?: string;
  role?: string;
  type?: string;
  closing?: string;
  location?: string;
  pay?: string;
  contact?: string;
  url?: string;
  requirements?: string[];
  documents?: string[];
};

type Draft = {
  organisation: string;
  role: string;
  type: ApplicationType;
  closing: string;
  url: string;
  location: string;
  pay: string;
  contact: string;
  notes: string;
  requirements: string[];
  documents: string[];
};

const blank: Draft = {
  organisation: "",
  role: "",
  type: "job",
  closing: "",
  url: "",
  location: "",
  pay: "",
  contact: "",
  notes: "",
  requirements: [],
  documents: [],
};

const isType = (value: unknown): value is ApplicationType =>
  typeof value === "string" && value in typeLabels;
const strings = (value: unknown) =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === "string" && !!item.trim()) : [];

export function AddDialog({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const app = useApp();
  const [text, setText] = useState(""),
    [draft, setDraft] = useState<Draft>(blank),
    [busy, setBusy] = useState(false),
    [note, setNote] = useState<{ tone: "accent" | "amber"; text: string } | null>(null);
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((previous) => ({ ...previous, [key]: value }));

  const read = async () => {
    if (!text.trim()) return;
    setBusy(true);
    setNote(null);
    try {
      const found = await api<AdvertResult>("ai/task", { task: "advert", text });
      setDraft((previous) => ({
        organisation: found.organisation?.trim() || previous.organisation,
        role: found.role?.trim() || previous.role,
        type: isType(found.type) ? found.type : previous.type,
        closing: /^\d{4}-\d{2}-\d{2}$/.test(found.closing ?? "") ? found.closing! : previous.closing,
        url: found.url?.trim() || previous.url,
        location: found.location?.trim() || previous.location,
        pay: found.pay?.trim() || previous.pay,
        contact: found.contact?.trim() || previous.contact,
        notes: previous.notes,
        requirements: strings(found.requirements).length ? strings(found.requirements) : previous.requirements,
        documents: strings(found.documents).length ? strings(found.documents) : previous.documents,
      }));
      setNote({ tone: "accent", text: "Read with AI. Check the details before saving." });
    } catch {
      const found = parseAdvert(text);
      setDraft((previous) => ({
        organisation: found.organisation || previous.organisation,
        role: found.role || previous.role,
        type: found.type ?? previous.type,
        closing: found.closing || previous.closing,
        url: found.url || previous.url,
        location: found.location || previous.location,
        pay: found.pay || previous.pay,
        contact: found.contact || previous.contact,
        notes: previous.notes,
        requirements: found.requirements?.length ? found.requirements : previous.requirements,
        documents: found.kit?.length ? found.kit.map((item) => item.label) : previous.documents,
      }));
      setNote({ tone: "amber", text: "Read without AI: check the details. Organisation and role are left for you to fill in." });
    } finally {
      setBusy(false);
    }
  };

  const canSave = !!(draft.organisation.trim() || draft.role.trim());
  const save = () => {
    if (!canSave) return;
    const now = new Date().toISOString();
    const kit = suggestKitDocuments(
      draft.documents.length ? kitFromLabels(draft.documents) : defaultKit(draft.type),
      app.documents,
    );
    const clean = (value: string) => value.trim() || undefined;
    const created: Application = {
      id: newId(),
      organisation: draft.organisation.trim(),
      role: draft.role.trim(),
      type: draft.type,
      status: "saved",
      url: clean(draft.url),
      closing: clean(draft.closing),
      location: clean(draft.location),
      pay: clean(draft.pay),
      contact: clean(draft.contact),
      notes: clean(draft.notes),
      advert: clean(text),
      requirements: draft.requirements,
      kit,
      history: [{ status: "saved", at: now }],
      createdAt: now,
      updatedAt: now,
    };
    app.update((previous) => ({ ...previous, applications: [...(previous.applications ?? []), created] }));
    app.log("Application added", "Tasks", [created.organisation, created.role].filter(Boolean).join(", "));
    onClose();
    onCreated(created.id);
  };

  return (
    <Dialog
      open
      onClose={onClose}
      width="max-w-2xl"
      title="Add application"
      description="Paste the advert to fill in the details, or type them in yourself."
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!canSave} onClick={save}>
            Add application
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Field label="Paste the advert">
          <Textarea
            rows={7}
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder="Paste the full advert text here"
          />
        </Field>
        <div className="flex flex-wrap items-center gap-3">
          <Button busy={busy} disabled={!text.trim()} onClick={() => void read()}>
            Read advert
          </Button>
          {note && <Notice tone={note.tone}>{note.text}</Notice>}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Organisation">
            <Input value={draft.organisation} onChange={(event) => set("organisation", event.target.value)} />
          </Field>
          <Field label="Role">
            <Input value={draft.role} onChange={(event) => set("role", event.target.value)} />
          </Field>
          <Field label="Type">
            <Select value={draft.type} onChange={(event) => set("type", event.target.value as ApplicationType)}>
              {Object.entries(typeLabels).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Closing date">
            <Input type="date" value={draft.closing} onChange={(event) => set("closing", event.target.value)} />
          </Field>
          <Field label="Link">
            <Input value={draft.url} onChange={(event) => set("url", event.target.value)} placeholder="https://" />
          </Field>
          <Field label="Location">
            <Input value={draft.location} onChange={(event) => set("location", event.target.value)} />
          </Field>
          <Field label="Pay">
            <Input value={draft.pay} onChange={(event) => set("pay", event.target.value)} />
          </Field>
          <Field label="Contact">
            <Input value={draft.contact} onChange={(event) => set("contact", event.target.value)} />
          </Field>
        </div>
        <Field label="Notes">
          <Textarea rows={2} value={draft.notes} onChange={(event) => set("notes", event.target.value)} />
        </Field>
        {(draft.requirements.length > 0 || draft.documents.length > 0) && (
          <p className="text-sm text-ink-2">
            Found {draft.requirements.length} {draft.requirements.length === 1 ? "requirement" : "requirements"} and{" "}
            {draft.documents.length} required {draft.documents.length === 1 ? "document" : "documents"}. You can edit
            them after adding.
          </p>
        )}
      </div>
    </Dialog>
  );
}
