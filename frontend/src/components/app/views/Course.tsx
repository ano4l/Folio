"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { API_URL } from "../../workspace/api";
import { download } from "../../workspace/exports";
import { courseConcepts } from "../../workspace/learning";
import { dateValue, type AiPolicy, type Space } from "../../workspace/models";
import { aiRecordMarkdown, buildAiRecord } from "../../workspace/aiRecord";
import {
  POLICIES,
  applyShared,
  attemptsToShare,
  classSummary,
  coursePayload,
  joinLink,
  parseJoinCode,
  policyCopy,
  shareMessage,
  type ClassResponse,
  type SharedCourseView,
} from "../../workspace/sharing";
import { useApp } from "../state";
import { Button, Card, Confirm, CopyButton as CopyAction, Field, Input, Meter, Notice, Select, Skeleton, Switch, cn } from "../ui";

type Reply<T> = { status: number; body: Partial<T> & { message?: string; code?: string } };

/** Calls the courses route and keeps the status code, which `api()` drops. */
export async function courseCall<T = Record<string, never>>(options: {
  query?: string;
  body?: unknown;
  signal?: AbortSignal;
}): Promise<Reply<T>> {
  try {
    const response = await fetch(`${API_URL}/v1/courses${options.query ? `?${options.query}` : ""}`, {
      method: options.body === undefined ? "GET" : "POST",
      credentials: "include",
      signal: options.signal,
      headers: { "Content-Type": "application/json", "X-Requested-With": "FolioWeb" },
      ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
    });
    const body = await response.json().catch(() => ({}));
    return { status: response.status, body };
  } catch {
    return { status: 0, body: {} };
  }
}

export const replyOk = (reply: { status: number }) => reply.status >= 200 && reply.status < 300;
export const isUnavailable = (reply: Reply<unknown>) => reply.status === 503 && reply.body.code === "COURSES_UNAVAILABLE";

export function courseProblem(reply: Reply<unknown>): string {
  if (reply.status === 0) return "You're offline, or Folio can't be reached. Try again when you have a connection.";
  if (isUnavailable(reply)) return "Sharing is not switched on for this Folio yet.";
  if (reply.status === 401) return "You need to sign in again.";
  return reply.body.message || `The request failed (${reply.status}).`;
}

const enc = encodeURIComponent;
const when = (iso: string) =>
  new Date(iso).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

function useOrigin() {
  const [origin, setOrigin] = useState("");
  useEffect(() => setOrigin(window.location.origin), []);
  return origin;
}

function usePatch(spaceId: string) {
  const { update } = useApp();
  return useCallback(
    (edit: (space: Space) => Space) =>
      update((previous) => ({
        ...previous,
        spaces: previous.spaces.map((space) => (space.id === spaceId ? edit(space) : space)),
      })),
    [update, spaceId],
  );
}

function CopyButton({ text, label }: { text: string; label: string }) {
  const { toast } = useApp();
  return (
    <CopyAction text={text} onError={() => toast("Clipboard isn't available. Select the text to copy it.")}>
      {label}
    </CopyAction>
  );
}

export function Course({ spaceId }: { spaceId: string }) {
  const app = useApp();
  const space = app.data.spaces.find((item) => item.id === spaceId);
  if (!space) return null;
  return (
    <div className="flex max-w-2xl flex-col gap-8">
      {space.shared ? <Shared key={space.shared.id} space={space} /> : <Unshared space={space} />}
      <JoinEntry />
      <AiRecordSection spaceId={space.id} />
    </div>
  );
}

function Unshared({ space }: { space: Space }) {
  const app = useApp();
  const patch = usePatch(space.id);
  const [code, setCode] = useState(space.code ?? ""),
    [institution, setInstitution] = useState(space.institution ?? ""),
    [busy, setBusy] = useState(false),
    [problem, setProblem] = useState("");
  const concepts = useMemo(() => courseConcepts(space, app.documents), [space, app.documents]);

  const share = async () => {
    setBusy(true);
    setProblem("");
    const draft = { ...space, code: code.trim(), institution: institution.trim() };
    const reply = await courseCall<{ id: string; joinCode: string; role: "owner"; policy: AiPolicy }>({
      body: { action: "publish", course: coursePayload(draft, app.documents) },
    });
    setBusy(false);
    const { id, joinCode } = reply.body;
    if (!replyOk(reply) || !id || !joinCode) {
      setProblem(courseProblem(reply));
      return;
    }
    patch((current) => ({
      ...current,
      code: draft.code || undefined,
      institution: draft.institution || undefined,
      concepts: current.concepts?.length ? current.concepts : concepts,
      shared: { id, joinCode, role: reply.body.role ?? "owner", ...(reply.body.policy ? { policy: reply.body.policy } : {}) },
    }));
    app.log("Course shared", "Access", space.name);
  };

  return (
    <section className="animate-in flex flex-col gap-3">
      <div>
        <p className="eyebrow">Share this course</p>
        <h2 className="mt-1 font-display text-lg">Start your class from one concept list</h2>
        <p className="mt-1 text-base text-ink-2">
          Shares the module name and concept list. Never your documents, notes or marks. Classmates join with a code or
          a link and start with the same concept map. They add their own documents.
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Module code" hint="For example ITDSA2-B12">
          <Input value={code} maxLength={40} onChange={(event) => setCode(event.target.value)} />
        </Field>
        <Field label="Institution">
          <Input value={institution} maxLength={80} onChange={(event) => setInstitution(event.target.value)} />
        </Field>
      </div>
      <Card className="p-4">
        <p className="eyebrow">What will be shared</p>
        {concepts.length ? (
          <>
            <p className="mt-1 text-sm text-ink-2">
              {concepts.length} concept{concepts.length === 1 ? "" : "s"}, with what each builds on.
            </p>
            <ul className="mt-2 flex flex-wrap gap-1.5">
              {concepts.slice(0, 40).map((concept) => (
                <li key={concept.id} className="animate-fade rounded-full bg-subtle px-2 py-0.5 text-xs text-ink-2">
                  {concept.name}
                </li>
              ))}
              {concepts.length > 40 && <li className="px-1 text-xs text-ink-3">and {concepts.length - 40} more</li>}
            </ul>
          </>
        ) : (
          <p className="mt-1 text-sm text-ink-2">
            This course has no concepts yet. Add documents, or add concepts yourself, then share.
          </p>
        )}
        <Link href={`/s/${space.id}/progress`} className="link-line mt-2 inline-block text-sm text-accent">
          Edit the concept list on the Progress tab
        </Link>
      </Card>
      {problem && <Notice tone="amber">{problem}</Notice>}
      <div>
        <Button variant="primary" busy={busy} disabled={!concepts.length} onClick={() => void share()}>
          Share with my class
        </Button>
      </div>
    </section>
  );
}

function Shared({ space }: { space: Space }) {
  const shared = space.shared!;
  const app = useApp();
  const patch = usePatch(space.id);
  const origin = useOrigin();
  const staff = shared.role !== "member";
  const [detail, setDetail] = useState<SharedCourseView | null>(null),
    [problem, setProblem] = useState(""),
    [note, setNote] = useState(""),
    [busy, setBusy] = useState(""),
    [leaving, setLeaving] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      const reply = await courseCall<SharedCourseView>({ query: `id=${enc(shared.id)}`, signal: controller.signal });
      if (controller.signal.aborted) return;
      if (!replyOk(reply)) {
        setProblem(courseProblem(reply));
        return;
      }
      const view = reply.body as SharedCourseView;
      setDetail(view);
      setProblem("");
      patch((current) =>
        current.shared && ((view.role && view.role !== current.shared.role) || (view.policy && view.policy !== current.shared.policy))
          ? { ...current, shared: { ...current.shared, role: view.role ?? current.shared.role, policy: view.policy ?? current.shared.policy } }
          : current,
      );
    })();
    return () => controller.abort();
  }, [shared.id, patch]);

  const policy: AiPolicy = detail?.policy ?? shared.policy ?? "open";
  const link = origin ? joinLink(origin, shared.joinCode) : "";
  const message = shareMessage(space.name, shared.joinCode, link || `/join/${shared.joinCode}`);

  const publishAgain = async () => {
    setBusy("publish");
    setNote("");
    const reply = await courseCall<{ id: string; joinCode: string }>({
      body: { action: "publish", course: coursePayload(space, app.documents) },
    });
    setBusy("");
    if (!replyOk(reply)) return setNote(courseProblem(reply));
    setNote("The shared concept list is updated. Classmates get it with Get the latest concept list.");
  };

  const choosePolicy = async (next: AiPolicy) => {
    if (next === policy) return;
    setBusy("policy");
    setNote("");
    const reply = await courseCall<{ policy: AiPolicy }>({ body: { action: "policy", id: shared.id, policy: next } });
    setBusy("");
    if (!replyOk(reply)) return setNote(courseProblem(reply));
    const saved = reply.body.policy ?? next;
    setDetail((current) => (current ? { ...current, policy: saved } : current));
    patch((current) => (current.shared ? { ...current, shared: { ...current.shared, policy: saved } } : current));
    setNote(`AI policy set to ${policyCopy[saved].label.toLowerCase()}.`);
  };

  const refreshList = async () => {
    setBusy("latest");
    setNote("");
    const reply = await courseCall<SharedCourseView>({ query: `id=${enc(shared.id)}` });
    setBusy("");
    if (!replyOk(reply) || !reply.body.concepts) return setNote(courseProblem(reply));
    const view = reply.body as SharedCourseView;
    patch((current) => {
      return applyShared(current, {
        id: shared.id,
        joinCode: shared.joinCode,
        role: view.role ?? shared.role,
        policy: view.policy,
        code: view.code,
        institution: view.institution,
        concepts: view.concepts,
      });
    });
    setDetail(view);
    setNote("You have the latest concept list. Your own concepts were kept.");
  };

  const leave = () => {
    patch((current) => {
      // The course stays on this device with the concepts it has.
      const { shared: removed, ...rest } = current;
      void removed;
      return rest;
    });
    app.toast("You left the shared course. The course is still here.");
  };

  return (
    <section className="animate-in flex flex-col gap-6">
      <div>
        <p className="eyebrow">{staff ? "Shared by you" : "Shared course"}</p>
        <h2 className="mt-1 font-display text-lg">
          {[space.code, space.institution].filter(Boolean).join(", ") || space.name}
        </h2>
        {!staff && (
          <p className="mt-1 text-base text-ink-2">
            This course was set up by a class rep or tutor
            {space.institution ? ` at ${space.institution}` : ""}
            {space.code ? `, module ${space.code}` : ""}. Its concept list is shared with your class.
          </p>
        )}
      </div>
      {problem && <Notice tone="amber">{problem}</Notice>}
      {note && <Notice tone="accent">{note}</Notice>}

      {staff && (
        <Card className="flex flex-col gap-3 p-4">
          <div>
            <p className="eyebrow">Join code</p>
            <p className="mt-1 font-mono text-2xl tracking-widest select-all">{shared.joinCode}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <code className="min-w-0 flex-1 truncate rounded-sm bg-subtle px-2 py-1.5 font-mono text-xs">{link || "..."}</code>
            <CopyButton text={shared.joinCode} label="Copy code" />
            <CopyButton text={link} label="Copy link" />
          </div>
          <div>
            <p className="eyebrow">Message for your class group</p>
            <pre className="mt-1 rounded-sm bg-subtle p-3 text-sm whitespace-pre-wrap text-ink-2">{message}</pre>
            <div className="mt-2">
              <CopyButton text={message} label="Copy message" />
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3 border-t border-line pt-3">
            <span className="text-sm text-ink-2">
              {detail ? `${detail.members} member${detail.members === 1 ? "" : "s"}` : "Members: loading"}
            </span>
            <Button size="sm" busy={busy === "publish"} onClick={() => void publishAgain()}>
              Update the shared concept list
            </Button>
          </div>
        </Card>
      )}

      {staff ? (
        <div>
          <p className="eyebrow">AI policy</p>
          <p className="mt-1 mb-2 text-sm text-ink-2">
            How the tutor behaves for everyone in this course. It applies when students use the tutor from their
            course page.
          </p>
          <div role="radiogroup" aria-label="AI policy" className="flex flex-col gap-2">
            {POLICIES.map((option) => (
              <button
                key={option}
                type="button"
                role="radio"
                aria-checked={policy === option}
                disabled={busy === "policy"}
                onClick={() => void choosePolicy(option)}
                className={cn(
                  "transition-ui press rounded-md border px-3 py-2 text-left disabled:opacity-60",
                  policy === option
                    ? "border-accent bg-accent-soft shadow-[0_0_0_3px_color-mix(in_srgb,var(--accent)_12%,transparent)]"
                    : "border-line bg-surface hover:border-line-strong hover:bg-hover",
                )}
              >
                <span className="block text-base font-medium">{policyCopy[option].label}</span>
                <span className="block text-sm text-ink-2">{policyCopy[option].setter}</span>
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div>
          <p className="eyebrow">AI policy in force</p>
          <p className="mt-1 text-base">
            <span className="font-medium">{policyCopy[policy].label}.</span> {policyCopy[policy].student}
          </p>
        </div>
      )}

      {staff && <ClassPanel courseId={shared.id} />}

      <SharePractice space={space} />

      <div className="flex flex-wrap items-center gap-2 border-t border-line pt-4">
        {!staff && (
          <Button busy={busy === "latest"} onClick={() => void refreshList()}>
            Get the latest concept list
          </Button>
        )}
        <Button variant="ghost" onClick={() => setLeaving(true)}>
          Leave this course
        </Button>
      </div>
      <Confirm
        open={leaving}
        onClose={() => setLeaving(false)}
        title="Leave this shared course?"
        action="Leave"
        danger={false}
        onConfirm={() => {
          setLeaving(false);
          leave();
        }}
      >
        The course stays on this device with its concepts and your work. It stops receiving updates, stops sending
        results, and the course&apos;s AI policy no longer applies here.
      </Confirm>
    </section>
  );
}

function ClassPanel({ courseId }: { courseId: string }) {
  const [view, setView] = useState<ClassResponse | null>(null),
    [problem, setProblem] = useState(""),
    [loading, setLoading] = useState(true),
    [at, setAt] = useState("");
  const live = useRef(0);

  const load = useCallback(
    async (signal?: AbortSignal) => {
      const ticket = ++live.current;
      setLoading(true);
      const reply = await courseCall<ClassResponse>({ query: `id=${enc(courseId)}&view=class`, signal });
      if (signal?.aborted || ticket !== live.current) return;
      setLoading(false);
      if (!replyOk(reply)) return setProblem(courseProblem(reply));
      setProblem("");
      setView(reply.body as ClassResponse);
      setAt(new Date().toISOString());
    },
    [courseId],
  );
  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const summary = useMemo(() => (view ? classSummary(view) : null), [view]);
  return (
    <div>
      <div className="flex items-center justify-between gap-2">
        <p className="eyebrow">Class view</p>
        <div className="flex items-center gap-2">
          {at && <span className="font-mono text-xs text-ink-3">Updated {when(at)}</span>}
          <Button size="sm" busy={loading} onClick={() => void load()}>
            Refresh
          </Button>
        </div>
      </div>
      <p className="mt-1 mb-3 text-sm text-ink-2">
        Anonymous. It comes only from students who chose to share their practice results, and no individual is ever
        shown. A concept appears only once enough learners have results for it.
      </p>
      {problem && <Notice tone="amber">{problem}</Notice>}
      {!problem && loading && !summary && (
        <div role="status" aria-label="Loading" className="animate-fade flex flex-col gap-2 rounded-md border border-line bg-surface p-4">
          <Skeleton className="h-3 w-3/4" />
          <Skeleton className="h-5 w-full" />
          <Skeleton className="h-5 w-full" />
          <Skeleton className="h-5 w-2/3" />
        </div>
      )}
      {summary && (
        <Card className="animate-fade">
          <p className="border-b border-line px-4 py-2 text-sm text-ink-2">
            {summary.learners === null
              ? `Fewer than ${summary.threshold} learners are sharing results`
              : `About ${summary.learners} learners are sharing results`}
            , of {summary.members} member{summary.members === 1 ? "" : "s"}. Figures are rounded so no one person
            can be picked out.
          </p>
          {summary.rows.length === 0 ? (
            <p className="px-4 py-3 text-sm text-ink-2">No results have been shared yet.</p>
          ) : (
            <ul className="divide-y divide-line">
              {summary.rows.map((row) => (
                <li key={row.conceptId} className="px-4 py-2.5 transition-colors duration-150 hover:bg-hover">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="min-w-0 truncate text-base">{row.name}</span>
                    {row.learners !== null && (
                      <span className="shrink-0 font-mono text-xs text-ink-3">about {row.learners} learners</span>
                    )}
                  </div>
                  {row.withheld || row.mean === null ? (
                    <p className="mt-1 text-sm text-ink-3">Not enough learners yet (needs {summary.threshold})</p>
                  ) : (
                    <div className="mt-1.5 flex items-center gap-3">
                      <Meter value={row.mean * 100} className="flex-1" />
                      <span className="w-24 text-right text-xs text-ink-2">
                        {row.band === "weak" ? "Weak" : row.band === "secure" ? "Secure" : "Developing"}
                      </span>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}
    </div>
  );
}

const shareKey = (spaceId: string) => `folio-share-practice:${spaceId}`;

function SharePractice({ space }: { space: Space }) {
  const app = useApp();
  const patch = usePatch(space.id);
  const shared = space.shared!;
  const [on, setOn] = useState(false),
    [ready, setReady] = useState(false),
    [busy, setBusy] = useState(false),
    [note, setNote] = useState("");
  const latest = useRef({ data: app.data, space });
  latest.current = { data: app.data, space };
  const auto = useRef(false);

  useEffect(() => {
    try {
      setOn(localStorage.getItem(shareKey(space.id)) === "on");
    } catch {
      // Private mode: the choice lasts for this visit.
    }
    setReady(true);
  }, [space.id]);

  const send = useCallback(async () => {
    const { data, space: current } = latest.current;
    const current_shared = current.shared;
    if (!current_shared) return;
    const snapshot = new Date().toISOString();
    const items = attemptsToShare(data.attempts, current, current_shared.syncedAt);
    if (!items.length) {
      setNote("Nothing new to send.");
      return;
    }
    setBusy(true);
    setNote("");
    for (let start = 0; start < items.length; start += 200) {
      const reply = await courseCall<{ saved: number }>({
        body: { action: "attempts", id: current_shared.id, attempts: items.slice(start, start + 200) },
      });
      if (!replyOk(reply) && reply.status === 413) {
        // The course already holds the most results it keeps for one person.
        setBusy(false);
        patch((value) => (value.shared ? { ...value, shared: { ...value.shared, syncedAt: snapshot } } : value));
        setNote("This course already holds the most results it keeps for one person, so nothing more was sent.");
        return;
      }
      if (!replyOk(reply)) {
        setBusy(false);
        setNote(`${courseProblem(reply)} Nothing was marked as sent.`);
        return;
      }
    }
    setBusy(false);
    patch((value) => (value.shared ? { ...value, shared: { ...value.shared, syncedAt: snapshot } } : value));
    setNote(`Sent ${items.length} result${items.length === 1 ? "" : "s"}.`);
  }, [patch]);

  useEffect(() => {
    if (!ready || !on || auto.current) return;
    auto.current = true;
    void send();
  }, [ready, on, send]);

  const toggle = (next: boolean) => {
    setOn(next);
    auto.current = false;
    try {
      localStorage.setItem(shareKey(space.id), next ? "on" : "off");
    } catch {
      // The choice lasts for this visit only.
    }
    if (!next) setNote("Sharing is off. Nothing more will be sent.");
  };

  return (
    <div>
      <p className="eyebrow">Your practice results</p>
      <label className="mt-1 flex items-start gap-2.5 text-base">
        <span className="mt-0.5">
          <Switch label="Share my practice results anonymously with the class view" checked={on} onChange={toggle} />
        </span>
        <span>Share my practice results anonymously with the class view</span>
      </label>
      <p className="mt-1 text-sm text-ink-2">
        Off by default. When on, Folio sends only the concept, the score, the kind of practice and the time for this
        course. It never sends your name, questions, answers, documents or notes, and the class view never lists
        individuals.
      </p>
      {on && (
        <div className="animate-in mt-2 flex flex-wrap items-center gap-3">
          <Button size="sm" busy={busy} onClick={() => void send()}>
            Send now
          </Button>
          <span className="text-sm text-ink-3">
            {shared.syncedAt ? `Last sent ${when(shared.syncedAt)}.` : "Nothing sent yet."}
          </span>
        </div>
      )}
      {note && <p className="mt-2 text-sm text-ink-2">{note}</p>}
    </div>
  );
}

function JoinEntry() {
  const router = useRouter();
  const [value, setValue] = useState(""),
    [problem, setProblem] = useState("");
  const go = () => {
    const code = parseJoinCode(value);
    if (!code) return setProblem("That doesn't look like a join code. Paste the code or the link you were sent.");
    router.push(`/join/${enc(code)}`);
  };
  return (
    <form
      className="flex flex-col gap-2 border-t border-line pt-6"
      onSubmit={(event) => {
        event.preventDefault();
        go();
      }}
    >
      <p className="eyebrow">Join a course</p>
      <p className="text-sm text-ink-2">Got a code or link from your class rep or tutor? Enter it here.</p>
      <div className="flex gap-2">
        <Input
          aria-label="Join code or link"
          placeholder="Code or link"
          value={value}
          className="font-mono"
          onChange={(event) => {
            setValue(event.target.value);
            setProblem("");
          }}
        />
        <Button type="submit" disabled={!value.trim()}>
          Look up
        </Button>
      </div>
      {problem && <p className="text-sm text-danger">{problem}</p>}
    </form>
  );
}

function AiRecordSection({ spaceId }: { spaceId: string }) {
  const app = useApp();
  const { data, documents, user, toast } = app;
  const [scope, setScope] = useState<"course" | "all">("course"),
    [from, setFrom] = useState(""),
    [to, setTo] = useState("");
  const record = useMemo(
    () =>
      buildAiRecord(data, documents, {
        ...(scope === "course" ? { spaceId } : {}),
        ...(from ? { from } : {}),
        ...(to ? { to } : {}),
      }),
    [data, documents, scope, spaceId, from, to],
  );
  const text = useMemo(() => aiRecordMarkdown(record, { name: user.displayName }), [record, user.displayName]);
  const last30 = () => {
    const start = new Date();
    start.setDate(start.getDate() - 30);
    setFrom(dateValue(start));
    setTo(dateValue(new Date()));
  };

  return (
    <section className="flex flex-col gap-3 border-t border-line pt-6">
      <div>
        <p className="eyebrow">AI-use record</p>
        <p className="mt-1 text-sm text-ink-2">
          A statement of how you used the tutor, built from Folio&apos;s activity log on this device. You can attach it
          to an assignment. It is self-reported and is not a verification.
        </p>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Covers">
          <Select value={scope} onChange={(event) => setScope(event.target.value as "course" | "all")}>
            <option value="course">This course</option>
            <option value="all">All my courses</option>
          </Select>
        </Field>
        <Field label="From">
          <Input type="date" value={from} max={to || undefined} onChange={(event) => setFrom(event.target.value)} />
        </Field>
        <Field label="To">
          <Input type="date" value={to} min={from || undefined} onChange={(event) => setTo(event.target.value)} />
        </Field>
        <Button size="sm" onClick={last30}>
          Last 30 days
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            setFrom("");
            setTo("");
          }}
        >
          All time
        </Button>
      </div>
      <pre className="max-h-96 overflow-auto rounded-md border border-line bg-surface p-4 font-mono text-xs whitespace-pre-wrap text-ink-2">
        {text}
      </pre>
      <div className="flex gap-2">
        <Button
          onClick={() => {
            download(new Blob([text], { type: "text/markdown" }), "AI use record.md");
            app.log("AI-use record downloaded", "Study", record.spaceName || "All courses");
          }}
        >
          Download
        </Button>
        <CopyAction size="md" text={text} onError={() => toast("Clipboard isn't available. Select the text to copy it.")}>
          Copy
        </CopyAction>
      </div>
    </section>
  );
}

export default Course;
