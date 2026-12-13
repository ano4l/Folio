"use client";
import { useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowDownUp, Briefcase, MoveRight, Plus } from "lucide-react";
import {
  missingKit,
  moveApplication,
  pipeline,
  requirementCounts,
  statusLabel,
  typeLabels,
} from "../../workspace/applications";
import type { Application, ApplicationStatus, ApplicationType } from "../../workspace/models";
import { useApp } from "../state";
import { Badge, Button, Empty, IconButton, Menu, MenuItem, MenuLabel, Segmented, Select, cn } from "../ui";
import { Page } from "./docs";
import { AddDialog } from "./applications/AddDialog";
import { Detail } from "./applications/Detail";
import { closingInfo, titleOf } from "./applications/shared";

type View = "board" | "list";
const VIEW_KEY = "folio-applications-view";

export default function Applications() {
  const app = useApp();
  const router = useRouter();
  const params = useSearchParams();
  const applications = useMemo(() => app.data.applications ?? [], [app.data.applications]);
  const [view, setView] = useState<View>("board"),
    [type, setType] = useState<"" | ApplicationType>(""),
    [adding, setAdding] = useState(false),
    [openId, setOpenId] = useState<string | null>(null),
    [dragging, setDragging] = useState<string | null>(null),
    [overColumn, setOverColumn] = useState<ApplicationStatus | null>(null),
    [oldestFirst, setOldestFirst] = useState(true);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(VIEW_KEY);
      if (saved === "board" || saved === "list") setView(saved);
    } catch {
      /* Preference only. */
    }
  }, []);
  const chooseView = (next: View) => {
    setView(next);
    try {
      localStorage.setItem(VIEW_KEY, next);
    } catch {
      /* Preference only. */
    }
  };

  // /applications?open=<id> opens that application.
  const requested = params.get("open");
  useEffect(() => {
    if (!requested) return;
    if (applications.some((item) => item.id === requested)) setOpenId(requested);
    else app.toast("That application isn't in your list.");
    router.replace("/applications");
    // Only react to the link, not to every edit of the list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requested]);

  const open = openId ? applications.find((item) => item.id === openId) : undefined;
  const shown = useMemo(
    () => applications.filter((item) => !type || item.type === type),
    [applications, type],
  );
  const counts = useMemo(() => requirementCounts(applications), [applications]);
  const withRequirements = applications.filter((item) => item.requirements.length).length;

  const moveTo = (id: string, status: ApplicationStatus) => {
    const target = applications.find((item) => item.id === id);
    if (!target || target.status === status) return;
    app.update((previous) => ({
      ...previous,
      applications: (previous.applications ?? []).map((item) => (item.id === id ? moveApplication(item, status) : item)),
    }));
    app.log("Application moved", "Tasks", `${titleOf(target)}: ${statusLabel(status)}`);
  };

  const moveMenu = (item: Application) => (
    <Menu
      trigger={
        <IconButton label={`Move ${titleOf(item)} to another stage`} tip={false}>
          <MoveRight size={15} />
        </IconButton>
      }
    >
      <MenuLabel>Move to</MenuLabel>
      {pipeline.map((step) => (
        <MenuItem key={step.status} checked={item.status === step.status} onSelect={() => moveTo(item.id, step.status)}>
          {step.label}
        </MenuItem>
      ))}
    </Menu>
  );

  const deadline = (item: Application) => {
    const info = closingInfo(item);
    if (!info) return null;
    return (
      <span className={cn("text-sm transition-colors duration-300", info.urgent ? "font-medium text-amber" : "text-ink-3")}>{info.text}</span>
    );
  };

  const card = (item: Application) => {
    const missing = item.status === "saved" || item.status === "applying" ? missingKit(item).length : 0;
    return (
      <li
        key={item.id}
        draggable
        onDragStart={(event) => {
          event.dataTransfer.setData("text/plain", item.id);
          event.dataTransfer.effectAllowed = "move";
          setDragging(item.id);
        }}
        onDragEnd={() => {
          setDragging(null);
          setOverColumn(null);
        }}
        className={cn(
          "lift animate-pop flex cursor-grab items-start gap-1 rounded-md border border-line bg-surface p-2.5 active:cursor-grabbing",
          dragging === item.id && "scale-[0.98] opacity-50",
        )}
      >
        <div className="min-w-0 flex-1">
          <button type="button" onClick={() => setOpenId(item.id)} className="block w-full text-left transition-colors duration-150 hover:text-accent">
            <span className="block truncate text-base font-medium">{titleOf(item)}</span>
            {item.organisation && item.role && (
              <span className="block truncate text-sm text-ink-2">{item.organisation}</span>
            )}
          </button>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1">
            <Badge>{typeLabels[item.type]}</Badge>
            {deadline(item)}
          </div>
          {missing > 0 && (
            <p className="mt-1 text-xs text-ink-3">
              {missing} {missing === 1 ? "document" : "documents"} not linked
            </p>
          )}
        </div>
        {moveMenu(item)}
      </li>
    );
  };

  const sorted = useMemo(
    () =>
      [...shown].sort((a, b) => {
        if (!a.closing && !b.closing) return a.createdAt.localeCompare(b.createdAt);
        if (!a.closing) return 1;
        if (!b.closing) return -1;
        return oldestFirst ? a.closing.localeCompare(b.closing) : b.closing.localeCompare(a.closing);
      }),
    [shown, oldestFirst],
  );

  return (
    <Page
      wide
      title="Applications"
      subtitle="Track jobs, internships, programmes, learnerships and bursaries, with their deadlines and the documents each needs."
      actions={
        <Button variant="primary" onClick={() => setAdding(true)}>
          <Plus size={15} />
          Add application
        </Button>
      }
    >
      {!applications.length ? (
        <Empty
          icon={<Briefcase size={18} />}
          title="No applications yet"
          action={
            <Button variant="primary" onClick={() => setAdding(true)}>
              <Plus size={15} />
              Add application
            </Button>
          }
        >
          Keep every application, its closing date and the documents it needs in one place.
        </Empty>
      ) : (
        <>
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <Segmented<View>
              label="View"
              value={view}
              onChange={chooseView}
              options={[
                { value: "board", label: "Board" },
                { value: "list", label: "List" },
              ]}
            />
            <Select
              aria-label="Filter by type"
              value={type}
              onChange={(event) => setType(event.target.value as "" | ApplicationType)}
              className="[&>select]:h-7 [&>select]:text-sm"
            >
              <option value="">All types</option>
              {Object.entries(typeLabels).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </Select>
          </div>

          {view === "board" ? (
            <div key="board" className="scroll-area animate-fade -mx-1 flex gap-3 overflow-x-auto px-1 pb-2">
              {pipeline.map((step) => {
                const items = shown.filter((item) => item.status === step.status);
                return (
                  <section
                    key={step.status}
                    aria-label={`${step.label}, ${items.length}`}
                    onDragOver={(event) => {
                      if (!dragging) return;
                      event.preventDefault();
                      setOverColumn(step.status);
                    }}
                    onDragLeave={() => setOverColumn((current) => (current === step.status ? null : current))}
                    onDrop={(event) => {
                      event.preventDefault();
                      const id = event.dataTransfer.getData("text/plain") || dragging;
                      if (id) moveTo(id, step.status);
                      setDragging(null);
                      setOverColumn(null);
                    }}
                    className={cn(
                      "flex w-64 shrink-0 flex-col rounded-md bg-subtle p-2 transition-[box-shadow,background-color] duration-150",
                      overColumn === step.status && "bg-accent-soft ring-2 ring-accent/40",
                    )}
                  >
                    <h2 className="mb-2 px-1 text-sm font-semibold text-ink-2">
                      {step.label} · {items.length}
                    </h2>
                    <ul className="flex min-h-12 flex-col gap-2">{items.map(card)}</ul>
                  </section>
                );
              })}
            </div>
          ) : (
            <div key="list" className="animate-fade">
              <div className="mb-1.5 flex justify-end">
                <Button size="sm" variant="ghost" onClick={() => setOldestFirst(!oldestFirst)}>
                  <ArrowDownUp size={14} className={cn("transition-transform duration-200", !oldestFirst && "rotate-180")} />
                  Closing date: {oldestFirst ? "soonest first" : "latest first"}
                </Button>
              </div>
              <ul className="rounded-md border border-line bg-surface">
                {sorted.map((item) => (
                  <li
                    key={item.id}
                    className="flex min-h-12 items-center gap-3 border-b border-line px-3 py-1.5 transition-colors duration-150 last:border-b-0 hover:bg-hover"
                  >
                    <button type="button" onClick={() => setOpenId(item.id)} className="min-w-0 flex-1 text-left">
                      <span className="block truncate text-base font-medium">{titleOf(item)}</span>
                      {item.organisation && item.role && (
                        <span className="block truncate text-sm text-ink-2">{item.organisation}</span>
                      )}
                    </button>
                    <Badge className="max-md:hidden">{typeLabels[item.type]}</Badge>
                    <Badge key={item.status} tone="accent" className="animate-bump">
                      {statusLabel(item.status)}
                    </Badge>
                    <span className="w-36 shrink-0 text-right">{deadline(item)}</span>
                    {moveMenu(item)}
                  </li>
                ))}
                {!sorted.length && <li className="px-3 py-4 text-sm text-ink-3">No applications of this type.</li>}
              </ul>
            </div>
          )}

          {withRequirements >= 2 && counts.length > 0 && (
            <section className="animate-in mt-8">
              <h2 className="mb-2 text-sm font-semibold text-ink-2">What employers keep asking for</h2>
              <ul className="rounded-md border border-line bg-surface">
                {counts.slice(0, 12).map((entry) => (
                  <li
                    key={entry.text}
                    className="flex items-center gap-3 border-b border-line px-3 py-1.5 text-base transition-colors duration-150 last:border-b-0 hover:bg-hover"
                  >
                    <span className="min-w-0 flex-1 truncate">{entry.text}</span>
                    <span className="shrink-0 font-mono text-xs text-ink-3">{entry.count} adverts</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}

      {adding && <AddDialog onClose={() => setAdding(false)} onCreated={(id) => setOpenId(id)} />}
      {open && <Detail key={open.id} application={open} onClose={() => setOpenId(null)} />}
    </Page>
  );
}
