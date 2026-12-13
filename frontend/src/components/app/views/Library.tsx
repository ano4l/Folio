"use client";
import { useState } from "react";
import { ChevronRight, Files, RotateCcw, Upload, Wrench } from "lucide-react";
import { plural } from "../../workspace/study";
import { useApp } from "../state";
import { Button, Collapse, Empty, Notice, Skeleton, cn } from "../ui";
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
        <div role="status" aria-label="Loading" className="animate-fade">
          <div className="mb-3 flex items-center gap-2">
            <Skeleton className="h-8 w-56" />
            <Skeleton className="h-7 w-24 rounded-full" />
          </div>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(190px,1fr))] gap-3">
            {Array.from({ length: 8 }, (_, index) => (
              <div key={index} className="overflow-hidden rounded-md border border-line bg-surface">
                <Skeleton className="aspect-[4/3] rounded-none" />
                <div className="flex flex-col gap-2 px-3 py-3">
                  <Skeleton className="h-3 w-4/5" />
                  <Skeleton className="h-3 w-2/5" />
                </div>
              </div>
            ))}
          </div>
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
            className="press flex h-8 items-center gap-1.5 text-sm font-medium text-ink-2 transition-colors duration-150 hover:text-ink"
          >
            <ChevronRight size={14} className={cn("transition-transform duration-200 ease-out", bin && "rotate-90")} />
            Recycle bin · {app.data.recycled.length}
          </button>
          <Collapse open={bin}>
            <ul className="mt-1 rounded-md border border-line bg-surface">
              {app.data.recycled.map((doc) => (
                <li key={doc.id} className="flex h-10 items-center gap-3 border-b border-line px-3 transition-colors duration-150 last:border-b-0 hover:bg-hover">
                  <span className="min-w-0 flex-1 truncate text-base">{doc.title}</span>
                  <span className="text-sm text-ink-3 max-sm:hidden">{doc.type}</span>
                  <Button size="sm" variant="ghost" onClick={() => void app.restoreDocument(doc.id, doc.title)}>
                    <RotateCcw size={13} />
                    Restore
                  </Button>
                </li>
              ))}
            </ul>
          </Collapse>
        </section>
      )}
    </Page>
  );
}
