"use client";
import { useState } from "react";
import { ChevronRight, Files, RotateCcw, Upload, Wrench } from "lucide-react";
import { plural } from "../../workspace/study";
import { useApp } from "../state";
import { Button, Empty, Notice, Spinner, cn } from "../ui";
import { DocBrowser, Page } from "./docs";

export default function Library() {
  const app = useApp();
  const [bin, setBin] = useState(false);
  return (
    <Page
      wide
      title="Library"
      subtitle={
        app.loading && !app.documents.length
          ? "Loading"
          : `${plural(app.documents.length, "document")} across ${plural(app.data.spaces.length, "course")}`
      }
      actions={
        <>
          <Button onClick={() => app.setDialog({ type: "tools" })}>
            <Wrench size={15} />
            PDF tools
          </Button>
          <Button variant="primary" onClick={() => app.setDialog({ type: "upload" })}>
            <Upload size={15} />
            Upload
          </Button>
        </>
      }
    >
      {app.documentError && (
        <div className="mb-4 flex items-center gap-3">
          <div className="flex-1">
            <Notice>{app.documentError}</Notice>
          </div>
          <Button size="sm" onClick={() => void app.refresh()}>
            Try again
          </Button>
        </div>
      )}
      {app.loading && !app.documents.length ? (
        <div className="flex h-40 items-center justify-center">
          <Spinner />
        </div>
      ) : (
        <DocBrowser
          docs={app.documents}
          empty={
            <Empty
              icon={<Files size={18} />}
              title="Your library is empty"
              action={
                <Button variant="primary" onClick={() => app.setDialog({ type: "upload" })}>
                  <Upload size={15} />
                  Upload a document
                </Button>
              }
            >
              Drop PDFs, Word documents or photos anywhere in the window. Drag a document onto a space in the
              sidebar to file it.
            </Empty>
          }
        />
      )}
      {app.data.recycled.length > 0 && (
        <section className="mt-8">
          <button
            type="button"
            aria-expanded={bin}
            onClick={() => setBin(!bin)}
            className="flex h-8 items-center gap-1.5 text-sm font-medium text-ink-2 hover:text-ink"
          >
            <ChevronRight size={14} className={cn("transition-transform", bin && "rotate-90")} />
            Recycle bin · {app.data.recycled.length}
          </button>
          {bin && (
            <ul className="mt-1 rounded-md border border-line bg-surface">
              {app.data.recycled.map((doc) => (
                <li key={doc.id} className="flex h-10 items-center gap-3 border-b border-line px-3 last:border-b-0">
                  <span className="min-w-0 flex-1 truncate text-base">{doc.title}</span>
                  <span className="text-sm text-ink-3 max-sm:hidden">{doc.type}</span>
                  <Button size="sm" variant="ghost" onClick={() => void app.restoreDocument(doc.id, doc.title)}>
                    <RotateCcw size={13} />
                    Restore
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </Page>
  );
}
