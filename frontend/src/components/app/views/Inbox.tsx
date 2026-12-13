"use client";
import { useMemo } from "react";
import { CalendarPlus, Inbox as InboxIcon, Upload } from "lucide-react";
import { extractDeadlines } from "../../workspace/deadlines";
import { useApp } from "../state";
import { Button, Card, Empty, SectionTitle, Select } from "../ui";
import { DocRow, Page } from "./docs";

export default function Inbox() {
  const app = useApp();
  const { data, documents } = app;
  const unfiled = useMemo(() => {
    const filed = new Set(data.spaces.flatMap((space) => space.documentIds));
    return documents.filter((doc) => !filed.has(doc.id));
  }, [data.spaces, documents]);
  // Dates Folio could read but not place on a calendar with confidence.
  const unsure = useMemo(
    () =>
      extractDeadlines(documents).filter(
        (candidate) =>
          !candidate.due &&
          !data.dismissedImports.includes(candidate.key) &&
          !data.tasks.some((task) => task.importKey === candidate.key),
      ),
    [documents, data.dismissedImports, data.tasks],
  );
  const dismiss = (key: string) =>
    app.update((previous) => ({ ...previous, dismissedImports: [...previous.dismissedImports, key] }));

  return (
    <Page
      title="Inbox"
      subtitle="New documents land here until you file them in a course."
      actions={
        <Button variant="primary" onClick={() => app.setDialog({ type: "upload" })}>
          <Upload size={15} />
          Upload
        </Button>
      }
    >
      {!unfiled.length && !unsure.length ? (
        <Empty icon={<InboxIcon size={18} />} title="Inbox is clear">
          Everything in your library belongs to a space.
        </Empty>
      ) : (
        <div className="stagger flex flex-col gap-6">
          {unfiled.length > 0 && (
            <section>
              <SectionTitle>To file · {unfiled.length}</SectionTitle>
              <ul className="rounded-md border border-line bg-surface">
                {unfiled.map((doc) => (
                  <DocRow
                    key={doc.id}
                    doc={doc}
                    compact
                    extra={
                      data.spaces.length ? (
                        <Select
                          aria-label={`File ${doc.title} in`}
                          value=""
                          onChange={(event) => {
                            const space = data.spaces.find((item) => item.id === event.target.value);
                            if (!space) return;
                            app.fileToSpace(doc.id, space.id);
                            app.toast(`Filed in ${space.name}.`);
                          }}
                          className="w-36 shrink-0 [&>select]:h-7 [&>select]:text-sm"
                        >
                          <option value="">File in…</option>
                          {data.spaces.map((space) => (
                            <option key={space.id} value={space.id}>
                              {space.name}
                            </option>
                          ))}
                        </Select>
                      ) : (
                        <Button size="sm" onClick={() => app.setDialog({ type: "space" })}>
                          New course
                        </Button>
                      )
                    }
                  />
                ))}
              </ul>
            </section>
          )}
          {unsure.length > 0 && (
            <section>
              <SectionTitle>Dates to confirm · {unsure.length}</SectionTitle>
              <Card>
                <ul>
                  {unsure.map((candidate) => (
                    <li
                      key={candidate.key}
                      className="flex flex-wrap items-center gap-3 border-b border-line px-3 py-2.5 transition-colors duration-150 last:border-b-0 hover:bg-hover"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="text-base font-medium">
                          {candidate.action} · <span className="text-amber">{candidate.dateText}</span>
                        </p>
                        <button
                          type="button"
                          onClick={() => app.showSource(candidate.documentId, candidate.page)}
                          className="clamp-2 text-left text-sm text-ink-2 transition-colors duration-150 hover:text-accent"
                        >
                          {candidate.title}
                          {candidate.page ? `, p. ${candidate.page}` : ""}: “{candidate.excerpt}”
                        </button>
                      </div>
                      <Button size="sm" variant="ghost" onClick={() => dismiss(candidate.key)}>
                        Dismiss
                      </Button>
                      <Button
                        size="sm"
                        onClick={() =>
                          app.setDialog({
                            type: "task",
                            documentId: candidate.documentId,
                            task: {
                              id: "",
                              title: candidate.action,
                              due: "",
                              priority: "Normal",
                              completed: false,
                              documentId: candidate.documentId,
                              sourcePage: candidate.page,
                              excerpt: candidate.excerpt,
                              importKey: candidate.key,
                            },
                          })
                        }
                      >
                        <CalendarPlus size={14} />
                        Set date
                      </Button>
                    </li>
                  ))}
                </ul>
              </Card>
            </section>
          )}
        </div>
      )}
    </Page>
  );
}
