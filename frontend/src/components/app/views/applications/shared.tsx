"use client";
import { useState } from "react";
import type { Application } from "../../../workspace/models";
import { daysUntil } from "../../../workspace/applications";
import { Input, Textarea } from "../../ui";

export const formatDate = (date?: string) =>
  date && /^\d{4}-\d{2}-\d{2}/.test(date)
    ? new Date(`${date.slice(0, 10)}T12:00:00`).toLocaleDateString(undefined, {
        day: "numeric",
        month: "short",
        year: "numeric",
      })
    : "";

export const titleOf = (application: Application) =>
  application.role.trim() || application.organisation.trim() || "Untitled application";

/** What to say about a closing date. `urgent` uses the copper treatment. */
export function closingInfo(application: Application, now: Date = new Date()) {
  if (!application.closing) return null;
  const unsent = application.status === "saved" || application.status === "applying";
  const days = daysUntil(application.closing, now);
  if (unsent && days < 0) return { text: "Closed", urgent: false, past: true };
  if (unsent && days <= 7)
    return {
      text: days === 0 ? "Closes today" : days === 1 ? "Closes tomorrow" : `Closes in ${days} days`,
      urgent: true,
      past: false,
    };
  return { text: `Closes ${formatDate(application.closing)}`, urgent: false, past: false };
}

/** A text field that saves when it loses focus, not on every keystroke. */
export function CommitText({
  value,
  onCommit,
  multiline,
  placeholder,
  label,
  rows = 3,
  className,
}: {
  value: string;
  onCommit: (value: string) => void;
  multiline?: boolean;
  placeholder?: string;
  label: string;
  rows?: number;
  className?: string;
}) {
  const [local, setLocal] = useState(value),
    [seen, setSeen] = useState(value);
  if (value !== seen) {
    setSeen(value);
    setLocal(value);
  }
  const commit = () => {
    if (local !== value) onCommit(local);
  };
  return multiline ? (
    <Textarea
      aria-label={label}
      value={local}
      rows={rows}
      placeholder={placeholder}
      className={className}
      onChange={(event) => setLocal(event.target.value)}
      onBlur={commit}
    />
  ) : (
    <Input
      aria-label={label}
      value={local}
      placeholder={placeholder}
      className={className}
      onChange={(event) => setLocal(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === "Enter") commit();
      }}
    />
  );
}
