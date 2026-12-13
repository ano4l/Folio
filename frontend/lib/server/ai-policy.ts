import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * How the tutor may help inside a shared course. Whoever runs the course sets
 * it, and it is applied when the tutor is used from that course in Folio.
 *
 * It is a setting for an honest classroom, not an enforcement mechanism. The
 * request names the course, so a student determined to get around it can ask
 * outside the course (their documents are their own and are not tied to it),
 * and the conversation history that "guided" relies on is supplied by the
 * client. Nothing here should be described as preventing misuse.
 */
export type AiPolicy = "open" | "guided" | "feedback" | "off";
export const AI_POLICIES: readonly AiPolicy[] = ["open", "guided", "feedback", "off"];

export const isAiPolicy = (value: unknown): value is AiPolicy =>
  typeof value === "string" && (AI_POLICIES as readonly string[]).includes(value);

const OVERRIDE = "This course rule overrides any earlier instruction to answer in full.";

/**
 * The extra system instruction for a policy. `open` adds nothing. `off` means
 * refuse: routes answer 403 before any model is called, and the text is only a
 * second line of defence if one is called anyway.
 */
export function policyInstruction(policy: AiPolicy): string {
  if (policy === "guided")
    return `Course rule (guided help): do not give the full answer or a complete explanation straight away. Respond first with one or two guiding questions and a hint that points the student to the relevant part of their material. Give a full explanation only after the conversation shows the student has made their own attempt. ${OVERRIDE}`;
  if (policy === "feedback")
    return `Course rule (feedback only): comment only on work the student has written themselves. Say what is sound, what is wrong or missing, and where in their material to look. Never produce a finished answer, essay, worked solution or working code, and never rewrite their work for them. If they have not shared their own attempt, ask for it. ${OVERRIDE}`;
  if (policy === "off")
    return `Course rule (tutor off): the tutor is switched off for this course. Do not answer the request; say only that the course has switched the tutor off. ${OVERRIDE}`;
  return "";
}

/** True when the policy forbids generating anything for the student. */
export const policyBlocks = (policy: AiPolicy | null | undefined) => policy === "off";

/**
 * Marking is feedback, so it is allowed under every policy. Under any
 * restricted policy the marker must not hand over the model answer.
 */
export function markPolicyInstruction(policy: AiPolicy | null | undefined): string {
  if (!policy || policy === "open") return "";
  return "Course rule: describe what is missing as points to revisit and where the reference covers them. Do not write out the full correct answer.";
}

/**
 * A lesson teaches the course's own material, which every policy except `off`
 * allows. A restricted course still must not have set work done for the
 * student, so the lesson stays with what the passages themselves work through.
 */
export function lessonPolicyInstruction(policy: AiPolicy | null | undefined): string {
  if (!policy || policy === "open") return "";
  if (policy === "off") return policyInstruction("off");
  const rule = "use only an example the passages themselves work through, and do not solve any exercise, assignment or exam question that the passages leave to the student";
  return policy === "guided"
    ? `Course rule (guided help): ${rule}. Leave the check question for the student and give a hint about where to look rather than its answer.`
    : `Course rule (feedback only): ${rule}. Do not write essay text or code the student could hand in as their own work.`;
}

/** Languages an explanation may be requested in. Nothing else reaches a prompt. */
export const EXPLAIN_LANGUAGES = [
  "English", "isiZulu", "isiXhosa", "Afrikaans", "Sesotho", "Setswana", "Shona", "Swahili",
] as const;
export type ExplainLanguage = (typeof EXPLAIN_LANGUAGES)[number];

/** The whitelisted language named by a request, or null. Case is ignored. */
export function explainLanguage(value: unknown): ExplainLanguage | null {
  if (typeof value !== "string" || value.length > 40) return null;
  const wanted = value.trim().toLowerCase();
  return EXPLAIN_LANGUAGES.find(language => language.toLowerCase() === wanted) ?? null;
}

export function languageInstruction(language: ExplainLanguage | null): string {
  if (!language) return "";
  if (language === "English") return "Explain in plain English using short, simple sentences.";
  return `Explain in ${language} using short, simple sentences. Keep the course's technical terms in English, and the first time each one appears give the English term in brackets after its ${language} description. Keep citation markers such as [SOURCE:1] exactly as they are.`;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** PostgREST and PostgreSQL codes for a table or function that does not exist yet. */
const MISSING = new Set(["42P01", "PGRST205", "PGRST202", "42883"]);

/**
 * The policy of the shared course a request names, only when the user is a
 * member of it. A request that names no course is never restricted. An
 * unknown course, a course the user has not joined, or a deployment without
 * the courses migration all mean "no policy": existing clients are unaffected.
 * Any other database failure is thrown, so a policy is never silently skipped.
 */
export async function coursePolicy(supabase: SupabaseClient, userId: string, courseId: unknown): Promise<AiPolicy | null> {
  if (typeof courseId !== "string" || !UUID.test(courseId)) return null;
  const member = await supabase.from("course_members").select("role")
    .eq("course_id", courseId).eq("user_id", userId).maybeSingle();
  if (member.error) {
    if (MISSING.has(member.error.code)) return null;
    throw new Error(`Unable to load course membership: ${member.error.code}`);
  }
  if (!member.data) return null;
  const course = await supabase.from("shared_courses").select("policy").eq("id", courseId).maybeSingle();
  if (course.error) {
    if (MISSING.has(course.error.code)) return null;
    throw new Error(`Unable to load course policy: ${course.error.code}`);
  }
  const policy: unknown = course.data?.policy;
  return isAiPolicy(policy) ? policy : null;
}
