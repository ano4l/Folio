"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { applyShared, parseJoinCode, policyCopy, type SharedCourseView } from "../../workspace/sharing";
import { useApp } from "../state";
import { Button, Card, Field, Notice, Select, Skeleton } from "../ui";
import { Page } from "./docs";
import { courseCall, courseProblem, isUnavailable, replyOk } from "./Course";

const NEW = "__new__";

export default function Join() {
  const app = useApp();
  const router = useRouter();
  const params = useParams<{ code?: string }>();
  const raw = Array.isArray(params.code) ? params.code[0] : params.code;
  let decoded = raw || "";
  try {
    decoded = decodeURIComponent(decoded);
  } catch {
    // Use the text as it came.
  }
  const code = parseJoinCode(decoded);

  const [course, setCourse] = useState<SharedCourseView | null>(null),
    [loading, setLoading] = useState(true),
    [problem, setProblem] = useState<{ text: string; tone: "danger" | "amber" } | null>(null),
    [target, setTarget] = useState(NEW),
    [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!code) {
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    setCourse(null);
    setProblem(null);
    void (async () => {
      const reply = await courseCall<SharedCourseView>({
        query: `join=${encodeURIComponent(code)}`,
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      setLoading(false);
      if (replyOk(reply) && reply.body.id) setCourse(reply.body as SharedCourseView);
      else if (reply.status === 404)
        setProblem({ text: "No course has this code. Check it with whoever sent it to you.", tone: "danger" });
      else setProblem({ text: courseProblem(reply), tone: isUnavailable(reply) || reply.status === 0 ? "amber" : "danger" });
    })();
    return () => controller.abort();
  }, [code]);

  const already = course ? app.data.spaces.find((space) => space.shared?.id === course.id) : undefined;
  const choices = app.data.spaces.filter((space) => !space.shared);

  const join = async () => {
    if (!course || !code || busy) return;
    setBusy(true);
    setProblem(null);
    const reply = await courseCall<SharedCourseView>({ body: { action: "join", joinCode: code } });
    if (!replyOk(reply) || !reply.body.id) {
      setBusy(false);
      setProblem({ text: courseProblem(reply), tone: "amber" });
      return;
    }
    const joined = reply.body as SharedCourseView;
    const shared = {
      id: joined.id,
      joinCode: code,
      role: joined.role ?? ("member" as const),
      policy: joined.policy ?? course.policy,
      code: joined.code ?? course.code,
      institution: joined.institution ?? course.institution,
      concepts: joined.concepts ?? course.concepts,
    };
    const spaceId =
      target === NEW
        ? app.createSpace(joined.name ?? course.name, { code: shared.code || undefined, institution: shared.institution || undefined })
        : target;
    app.update((previous) => ({
      ...previous,
      spaces: previous.spaces.map((space) => (space.id === spaceId ? applyShared(space, shared) : space)),
    }));
    app.log("Joined a shared course", "Access", joined.name ?? course.name);
    app.toast(`Added ${joined.name ?? course.name} to your courses.`);
    router.push(`/s/${spaceId}`);
  };

  return (
    <Page title="Join a course" eyebrow="Shared course">
      <div className="flex max-w-xl flex-col gap-4">
        {!code && (
          <Notice tone="danger">
            That link doesn&apos;t contain a join code. Ask for the link again, or enter the code on a course&apos;s Class tab.
          </Notice>
        )}
        {code && loading && (
          <div role="status" aria-label="Loading" className="animate-fade">
            <p className="mb-3 text-sm text-ink-3">
              Looking up <span className="font-mono">{code}</span>
            </p>
            <div className="flex flex-col gap-3 rounded-md border border-line bg-surface p-4">
              <Skeleton className="h-3 w-24" />
              <Skeleton className="h-5 w-2/3" />
              <Skeleton className="h-3 w-1/2" />
              <Skeleton className="mt-2 h-9 w-full" />
            </div>
          </div>
        )}
        {problem && <Notice tone={problem.tone}>{problem.text}</Notice>}
        {course && (
          <Card className="animate-sheet flex flex-col gap-4 p-4">
            <div>
              <p className="eyebrow">{[course.code, course.institution].filter(Boolean).join(", ") || "Course"}</p>
              <h2 className="mt-1 font-display text-lg">{course.name}</h2>
              <p className="mt-1 text-sm text-ink-2">
                {course.concepts.length} concept{course.concepts.length === 1 ? "" : "s"}
                {course.members ? `, ${course.members} member${course.members === 1 ? "" : "s"}` : ""}.
              </p>
            </div>
            <div>
              <p className="eyebrow">AI policy in force</p>
              <p className="mt-1 text-base">
                <span className="font-medium">{policyCopy[course.policy]?.label ?? "Open"}.</span>{" "}
                {policyCopy[course.policy]?.student}
              </p>
            </div>
            <p className="text-sm text-ink-2">
              Joining adds the module name and concept list to your courses. Nothing of yours is shared unless you turn
              on sharing practice results later.
            </p>
            {already ? (
              <div className="flex flex-col gap-2">
                <Notice tone="accent">You are already in this course.</Notice>
                <div>
                  <Link href={`/s/${already.id}/class`} className="link-line text-sm text-accent">
                    Open {already.name}
                  </Link>
                </div>
              </div>
            ) : (
              <>
                <Field label="Add it as">
                  <Select className="w-full" value={target} onChange={(event) => setTarget(event.target.value)}>
                    <option value={NEW}>A new course</option>
                    {choices.map((space) => (
                      <option key={space.id} value={space.id}>
                        Merge into {space.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                <div>
                  <Button variant="primary" busy={busy} onClick={() => void join()}>
                    Add to my courses
                  </Button>
                </div>
              </>
            )}
          </Card>
        )}
      </div>
    </Page>
  );
}
