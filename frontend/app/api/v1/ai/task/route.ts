import { NextRequest, NextResponse } from "next/server";
import { ApiError, jsonError, readJson, requireMutationHeader } from "@/lib/server/api";
import { currentUser } from "@/lib/server/auth";
import { expandDocumentPages, GroundingDocument } from "@/lib/server/grounding";
import { supabaseAdmin } from "@/lib/server/supabase";
import { aiConfigured, generateOpenRouterText } from "@/lib/server/openrouter";
import { focusExcerpt } from "@/lib/server/answers";
import { coursePolicy, explainLanguage, languageInstruction, lessonPolicyInstruction, markPolicyInstruction, policyBlocks } from "@/lib/server/ai-policy";
import { PHOTO_TYPES, UNREADABLE_PHOTO, readBoardPhoto, saveBoardReading } from "@/lib/server/board-photo";
import {
  advertRequest, checkLesson, conceptsRequest, generateChecked, lessonCitations, lessonRequest, markRequest, matchPassages,
  MAX_ADVERT_CHARS, outOfFor, parseAdvert, parseConcepts, parseMark, sampleSources, ungroundedMark,
  type Passage, type TaskRequest, type TaskSource,
} from "@/lib/server/ai-tasks";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const noStore = { "Cache-Control": "private, no-store" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_DOCUMENTS = 12;
const PASSAGE_CHARS = 2_500;
type Body = Record<string, unknown>;
type Supabase = ReturnType<typeof supabaseAdmin>;

/** Thrown when no model produced a usable result: clients then fall back locally. */
class AiUnavailable extends Error {}

function coded(status: number, message: string, code: string) {
  return NextResponse.json({ message, code }, { status, headers: noStore });
}

function text(value: unknown, min: number, max: number, message: string) {
  if (typeof value !== "string") throw new ApiError(400, message);
  const trimmed = value.trim();
  if (trimmed.length < min || trimmed.length > max) throw new ApiError(400, message);
  return trimmed;
}

function documentIds(value: unknown, required: boolean) {
  if (value === undefined || value === null) {
    if (required) throw new ApiError(400, "Choose at least one document");
    return [];
  }
  if (!Array.isArray(value) || value.length > MAX_DOCUMENTS || (required && !value.length))
    throw new ApiError(400, `Choose between 1 and ${MAX_DOCUMENTS} documents`);
  if (value.some(id => typeof id !== "string" || !UUID.test(id))) throw new ApiError(400, "Choose valid documents");
  return [...new Set(value as string[])];
}

/** Pages of the caller's own ready documents. Other people's ids match nothing. */
async function ownPages(supabase: Supabase, userId: string, ids: string[]): Promise<Passage[]> {
  if (!ids.length) return [];
  const { data, error } = await supabase.from("vault_documents").select("id,title,page_number,content")
    .eq("user_id", userId).is("deleted_at", null).eq("status", "READY").not("content", "is", null)
    .in("id", ids).limit(ids.length);
  if (error) throw new Error(`Unable to retrieve task documents: ${error.code}`);
  return expandDocumentPages((data || []) as GroundingDocument[])
    .filter(page => page.content.trim())
    .map(page => ({ documentId: page.id, title: page.title, page: page.page_number, text: page.content }));
}

async function run<T>(request: NextRequest, task: TaskRequest, check: (reply: string) => T | null) {
  if (!aiConfigured()) throw new AiUnavailable();
  try {
    return await generateChecked(generateOpenRouterText, task, check, AbortSignal.any([request.signal, AbortSignal.timeout(48_000)]));
  } catch (error) {
    // Provider errors may echo submitted text. Log the reason only.
    console.warn("AI task failed", error instanceof Error ? error.message : "Unknown provider error");
    throw new AiUnavailable();
  }
}

async function record(supabase: Supabase, userId: string, model: string, grounded: boolean, sourceCount: number) {
  try {
    const { error } = await supabase.from("ai_queries").insert({ user_id: userId, grounded, abstained: false, model, source_count: sourceCount });
    if (error) console.warn("AI task activity could not be recorded", error.code);
  } catch { /* Usage records must never cost the user a result. */ }
}

const numbered = (passages: Passage[], query: string): TaskSource[] => passages.map((passage, index) => ({
  number: index + 1, documentId: passage.documentId, title: passage.title, page: passage.page,
  text: focusExcerpt(passage.text, query, PASSAGE_CHARS),
}));

export async function POST(request: NextRequest) {
  try {
    requireMutationHeader(request);
    const user = await currentUser(request);
    const body = await readJson<Body>(request);
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new ApiError(400, "Invalid task request");
    const supabase = supabaseAdmin();

    if (body.task === "advert") {
      const advert = text(body.text, 40, MAX_ADVERT_CHARS, `Paste the advert text (40 to ${MAX_ADVERT_CHARS.toLocaleString("en")} characters)`);
      const today = new Date().toISOString().slice(0, 10);
      const result = await run(request, advertRequest(advert, today), reply => parseAdvert(reply, advert));
      await record(supabase, user.id, result.model, true, 0);
      return NextResponse.json(result.value, { headers: noStore });
    }

    if (body.task === "concepts") {
      const ids = documentIds(body.documentIds, true);
      const courseName = body.courseName === undefined || body.courseName === null ? "" : text(body.courseName, 0, 160, "Use a course name under 160 characters");
      const sources = sampleSources(await ownPages(supabase, user.id, ids));
      if (!sources.length || sources.every(source => source.text.length < 80))
        return coded(422, "There is not enough readable text in these documents to map concepts yet.", "NO_SOURCE_TEXT");
      const result = await run(request, conceptsRequest(courseName, sources), reply => parseConcepts(reply, sources));
      await record(supabase, user.id, result.model, true, sources.length);
      return NextResponse.json({ concepts: result.value }, { headers: noStore });
    }

    if (body.task === "mark") {
      const question = text(body.question, 3, 2_000, "Enter the question (up to 2,000 characters)");
      const answer = text(body.answer, 1, 6_000, "Enter your answer (up to 6,000 characters)");
      const outOf = outOfFor(body.marks);
      if (outOf === null) throw new ApiError(400, "Marks must be a number from 1 to 100");
      const memo = body.memo === undefined || body.memo === null ? "" : text(body.memo, 0, 8_000, "Use a memo under 8,000 characters");
      const ids = documentIds(body.documentIds, false);
      // Marking is feedback, so no policy blocks it; a restricted course only
      // stops the marker from writing out the model answer.
      const policy = body.courseId ? await coursePolicy(supabase, user.id, body.courseId) : null;
      const sources = memo ? [] : numbered(matchPassages(question, await ownPages(supabase, user.id, ids), 3), question);
      if (!memo && !sources.length) return NextResponse.json(ungroundedMark(outOf), { headers: noStore });
      const result = await run(request, markRequest({
        question, answer, outOf, memo: memo || undefined, sources, policyInstruction: markPolicyInstruction(policy),
      }), reply => parseMark(reply, outOf));
      await record(supabase, user.id, result.model, result.value.grounded, memo ? 0 : sources.length);
      return NextResponse.json(result.value, { headers: noStore });
    }

    if (body.task === "lesson") {
      const concept = text(body.concept, 2, 120, "Name the concept (2 to 120 characters)");
      const ids = documentIds(body.documentIds, true);
      const policy = body.courseId ? await coursePolicy(supabase, user.id, body.courseId) : null;
      if (policyBlocks(policy)) return coded(403, "The tutor is switched off for this course.", "AI_POLICY_OFF");
      const sources = numbered(matchPassages(concept, await ownPages(supabase, user.id, ids), 4, 1), concept);
      if (!sources.length)
        return coded(422, "These documents do not mention this concept, so a lesson could not be written from them.", "NO_SOURCE_TEXT");
      const result = await run(request, lessonRequest({
        concept, sources,
        policyInstruction: lessonPolicyInstruction(policy),
        languageInstruction: languageInstruction(explainLanguage(body.explainIn)),
      }), reply => checkLesson(reply, sources.length));
      await record(supabase, user.id, result.model, true, result.value.numbers.length);
      return NextResponse.json({ text: result.value.text, citations: lessonCitations(result.value.numbers, sources) }, { headers: noStore });
    }

    if (body.task === "board") {
      if (typeof body.documentId !== "string" || !UUID.test(body.documentId)) throw new ApiError(400, "Choose a photo");
      const courseName = body.courseName === undefined || body.courseName === null ? "" : text(body.courseName, 0, 160, "Use a course name under 160 characters");
      const { data: photo, error } = await supabase.from("vault_documents").select("id,user_id,title,storage_path,mime_type,byte_size,status")
        .eq("id", body.documentId).eq("user_id", user.id).is("deleted_at", null).maybeSingle();
      if (error) throw new Error(`Unable to load the photo: ${error.code}`);
      if (!photo) throw new ApiError(404, "Photo not found");
      if (!PHOTO_TYPES.has(photo.mime_type)) return coded(422, "Only JPG and PNG photos can be turned into a note this way.", "NOT_A_PHOTO");
      if (photo.status === "UPLOADING") throw new ApiError(409, "Finish uploading the photo first");
      if (!aiConfigured()) throw new AiUnavailable();
      let reading;
      try {
        reading = await readBoardPhoto(photo, { courseName, signal: AbortSignal.any([request.signal, AbortSignal.timeout(50_000)]) });
      } catch (problem) {
        // Provider errors may echo what was sent. Log the reason only.
        console.warn("Board photo could not be read", problem instanceof Error ? problem.message : "Unknown provider error");
        throw new AiUnavailable();
      }
      const result = reading.value;
      // A photo added as a board photo has a placeholder title; one the
      // student named themselves keeps its name.
      const title = result.readable && result.title && body.retitle === true ? result.title : undefined;
      await saveBoardReading(photo, result, title);
      await record(supabase, user.id, reading.model, result.readable, result.readable ? 1 : 0);
      if (!result.readable) return coded(422, UNREADABLE_PHOTO, "NOT_READABLE");
      return NextResponse.json({
        title: result.title, note: result.note, transcript: result.transcript, unclear: result.unclear,
        documentTitle: title ?? photo.title,
      }, { headers: noStore });
    }

    throw new ApiError(400, "Unknown task");
  } catch (error) {
    if (error instanceof AiUnavailable)
      return coded(503, "The study assistant is unavailable right now. Nothing was changed.", "AI_UNAVAILABLE");
    return jsonError(error);
  }
}
