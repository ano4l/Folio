import { NextRequest, NextResponse } from "next/server";
import { ApiError, jsonError, readJson, requireMutationHeader } from "@/lib/server/api";
import { currentUser } from "@/lib/server/auth";
import { supabaseAdmin } from "@/lib/server/supabase";
import { isAiPolicy } from "@/lib/server/ai-policy";
import {
  attemptRoom, canManage, classStats, isMissingRelation, isUuid, MAX_STORED_ATTEMPTS, normalizeJoinCode, publicCourse, randomCode,
  storedConcepts, validateAttempts, validateCourse, type CourseRow, type LearnerScore,
} from "@/lib/server/courses";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "private, no-store" };
const COURSE_COLUMNS = "id,code,institution,name,concepts,policy,join_code";
const MAX_OWNED_COURSES = 50;
type Supabase = ReturnType<typeof supabaseAdmin>;
type StoredCourse = CourseRow & { join_code: string };

/** The courses migration has not been applied to this deployment. */
class Unavailable extends Error {}

/** Unwraps a query result. A missing table is reported as "not set up", not as a fault. */
function rows<T>(result: { data: T; error: { code?: string } | null }, action: string): T {
  if (result.error) {
    if (isMissingRelation(result.error.code)) throw new Unavailable();
    throw new Error(`Unable to ${action}: ${result.error.code}`);
  }
  return result.data;
}

function fail(error: unknown) {
  if (error instanceof Unavailable)
    return NextResponse.json(
      { message: "Sharing is not set up on this server yet.", code: "COURSES_UNAVAILABLE" },
      { status: 503, headers: noStore },
    );
  const response = jsonError(error);
  response.headers.set("Cache-Control", noStore["Cache-Control"]);
  return response;
}

const json = (body: unknown) => NextResponse.json(body, { headers: noStore });
/** One answer for "no such course" and "not yours to see", so ids cannot be probed. */
const notFound = () => new ApiError(404, "This course could not be found");

async function roleOf(supabase: Supabase, courseId: string, userId: string): Promise<string | null> {
  const member = rows(await supabase.from("course_members").select("role")
    .eq("course_id", courseId).eq("user_id", userId).maybeSingle(), "check course membership");
  return member ? String(member.role) : null;
}

async function courseById(supabase: Supabase, courseId: string): Promise<StoredCourse | null> {
  return rows(await supabase.from("shared_courses").select(COURSE_COLUMNS).eq("id", courseId).maybeSingle(), "load the course") as StoredCourse | null;
}

async function memberCount(supabase: Supabase, courseId: string) {
  const result = await supabase.from("course_members").select("user_id", { count: "exact", head: true }).eq("course_id", courseId);
  rows(result, "count course members");
  return result.count ?? 0;
}

export async function GET(request: NextRequest) {
  try {
    const user = await currentUser(request);
    const params = request.nextUrl.searchParams, supabase = supabaseAdmin();

    const join = params.get("join");
    if (join !== null) {
      const code = normalizeJoinCode(join);
      if (!code) throw notFound();
      const course = rows(await supabase.from("shared_courses").select(COURSE_COLUMNS).eq("join_code", code).maybeSingle(), "load the course") as StoredCourse | null;
      if (!course) throw notFound();
      // Public fields only: the caller has the code but has not joined.
      return json(publicCourse(course, await memberCount(supabase, course.id)));
    }

    const id = params.get("id");
    if (id === null) throw new ApiError(400, "Name a course by id or join code");
    if (!isUuid(id)) throw notFound();
    const role = await roleOf(supabase, id, user.id);
    if (!role) throw notFound();
    const course = await courseById(supabase, id);
    if (!course) throw notFound();
    const members = await memberCount(supabase, id);

    if (params.get("view") === "class") {
      if (!canManage(role)) throw new ApiError(403, "Only the people who run this course can see class statistics");
      const staff = rows(await supabase.from("course_members").select("user_id").eq("course_id", id).in("role", ["owner", "tutor"]).limit(1000), "load course staff") || [];
      // One JSON value holding each learner's mean per concept. Learner ids are
      // used here to count distinct learners and are never sent to the client.
      //
      // What the answer gives away is limited on purpose (see classStats):
      // nothing at all about a concept fewer than ten learners have tried,
      // and above that only a mean rounded to 0.1, a band, and a learner
      // count in steps of five, with staff's own attempts left out. That
      // stops an owner subtracting two readings to recover one student's
      // score. It does not stop an owner who joins nine accounts of their own
      // to a course with one real student: the threshold is then met and the
      // band shows roughly how that student did. Folio has no enrolment list
      // to check members against, so this is a limit of the design.
      const means = rows(await supabase.rpc("course_learner_means", { p_course_id: id }), "load class results");
      const scores: LearnerScore[] = (Array.isArray(means) ? means : []).map((row: { u?: unknown; c?: unknown; m?: unknown }) =>
        ({ userId: String(row?.u ?? ""), conceptId: String(row?.c ?? ""), score: Number(row?.m) }));
      const stats = classStats(storedConcepts(course.concepts), scores, { exclude: new Set(staff.map(member => String(member.user_id))) });
      return json({ members, ...stats });
    }
    return json({ ...publicCourse(course, members), role, joinCode: course.join_code });
  } catch (error) { return fail(error); }
}

type Body = { action?: unknown; course?: unknown; joinCode?: unknown; id?: unknown; policy?: unknown; attempts?: unknown };

export async function POST(request: NextRequest) {
  try {
    requireMutationHeader(request);
    const user = await currentUser(request);
    const body = await readJson<Body>(request);
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new ApiError(400, "Invalid course request");
    const supabase = supabaseAdmin();

    if (body.action === "publish") {
      const course = validateCourse(body.course);
      const fields = { code: course.code, institution: course.institution, name: course.name, concepts: course.concepts };
      if (course.id) {
        const existing = rows(await supabase.from("shared_courses").select("id,owner_id,join_code,policy").eq("id", course.id).maybeSingle(), "load the course");
        // Updating needs the owner. An id that names nobody's course and an
        // id that names someone else's get the same answer, so ids cannot be
        // probed; a client republishes from scratch by sending no id.
        if (!existing || existing.owner_id !== user.id) throw notFound();
        rows(await supabase.from("shared_courses").update({ ...fields, updated_at: new Date().toISOString() })
          .eq("id", course.id).eq("owner_id", user.id), "update the course");
        return json({ id: existing.id, joinCode: existing.join_code, role: "owner", policy: existing.policy });
      }
      const owned = await supabase.from("shared_courses").select("id", { count: "exact", head: true }).eq("owner_id", user.id);
      rows(owned, "count your courses");
      if ((owned.count ?? 0) >= MAX_OWNED_COURSES) throw new ApiError(400, `You can share at most ${MAX_OWNED_COURSES} courses`);
      for (let attempt = 0; attempt < 5; attempt++) {
        const created = await supabase.from("shared_courses")
          .insert({ ...fields, owner_id: user.id, join_code: randomCode() }).select("id,join_code,policy").single();
        if (created.error?.code === "23505") continue; // That join code is taken: draw another.
        const row = rows(created, "publish the course");
        if (!row) throw new Error("Unable to publish the course: nothing was saved");
        const membership = await supabase.from("course_members").insert({ course_id: row.id, user_id: user.id, role: "owner" });
        if (membership.error) {
          // Never leave a course nobody can manage.
          await supabase.from("shared_courses").delete().eq("id", row.id).eq("owner_id", user.id);
          rows(membership, "publish the course");
        }
        return json({ id: row.id, joinCode: row.join_code, role: "owner", policy: row.policy });
      }
      throw new Error("Unable to publish the course: no free join code");
    }

    if (body.action === "join") {
      const code = normalizeJoinCode(body.joinCode);
      if (!code) throw new ApiError(404, "No course uses that join code");
      const course = rows(await supabase.from("shared_courses").select(COURSE_COLUMNS).eq("join_code", code).maybeSingle(), "load the course") as StoredCourse | null;
      if (!course) throw new ApiError(404, "No course uses that join code");
      // An existing membership, including the owner's, is left as it is.
      rows(await supabase.from("course_members").upsert(
        { course_id: course.id, user_id: user.id, role: "member" },
        { onConflict: "course_id,user_id", ignoreDuplicates: true },
      ), "join the course");
      const role = await roleOf(supabase, course.id, user.id);
      if (!role) throw new Error("Unable to join the course: membership was not saved");
      return json({ ...publicCourse(course, await memberCount(supabase, course.id)), role, joinCode: course.join_code });
    }

    if (body.action === "policy") {
      if (!isUuid(body.id)) throw notFound();
      if (!isAiPolicy(body.policy)) throw new ApiError(400, "Choose open, guided, feedback or off");
      const role = await roleOf(supabase, body.id, user.id);
      if (!role) throw notFound();
      if (!canManage(role)) throw new ApiError(403, "Only the people who run this course can change its AI policy");
      const updated = rows(await supabase.from("shared_courses").update({ policy: body.policy, updated_at: new Date().toISOString() })
        .eq("id", body.id).select("policy").maybeSingle(), "save the AI policy");
      if (!updated) throw notFound();
      return json({ policy: updated.policy });
    }

    if (body.action === "attempts") {
      if (!isUuid(body.id)) throw notFound();
      const role = await roleOf(supabase, body.id, user.id);
      if (!role) throw notFound();
      const course = await courseById(supabase, body.id);
      if (!course) throw notFound();
      const attempts = validateAttempts(body.attempts, new Set(storedConcepts(course.concepts).map(concept => concept.id)));
      if (!attempts.length) return json({ saved: 0, dropped: 0, limit: MAX_STORED_ATTEMPTS });
      // Each member may hold a fixed number of attempts per course, so the
      // table cannot be grown without limit. Once it is full nothing more is
      // stored, and the response says so instead of pretending to save.
      const stored = await supabase.from("course_attempts").select("concept_id", { count: "exact", head: true })
        .eq("course_id", body.id).eq("user_id", user.id);
      rows(stored, "count stored attempts");
      const room = attemptRoom(stored.count ?? 0, attempts.length);
      if (room.full)
        return NextResponse.json({
          message: `This course already holds the most attempts it keeps for one member (${MAX_STORED_ATTEMPTS.toLocaleString("en")}). Nothing more was saved.`,
          code: "ATTEMPTS_FULL", saved: 0, dropped: attempts.length, limit: MAX_STORED_ATTEMPTS,
        }, { status: 413, headers: noStore });
      // The most recent attempts are kept when only some fit.
      const kept = [...attempts].sort((a, b) => b.at.localeCompare(a.at)).slice(0, room.accept);
      // The key is (course, user, concept, kind, time), so a retried upload is
      // stored once and a client can never write another member's attempts.
      rows(await supabase.from("course_attempts").upsert(
        kept.map(attempt => ({ course_id: body.id, user_id: user.id, concept_id: attempt.conceptId, kind: attempt.kind, score: attempt.score, at: attempt.at })),
        { onConflict: "course_id,user_id,concept_id,kind,at", ignoreDuplicates: true },
      ), "save attempts");
      return json({ saved: kept.length, dropped: room.dropped, limit: MAX_STORED_ATTEMPTS });
    }

    throw new ApiError(400, "Unknown course action");
  } catch (error) { return fail(error); }
}
