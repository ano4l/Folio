import { supabaseAdmin } from "./supabase";
import { encodePages } from "./document-pages";
import { generateOpenRouterText } from "./openrouter";
import { boardRequest, boardSummary, generateChecked, parseBoard, type BoardResult } from "./ai-tasks";

const BUCKET = "folio-documents";
export const PHOTO_TYPES = new Set(["image/jpeg", "image/png"]);
// A picture sent inside the request grows by a third as base64, and providers
// cap the size of a request. Larger originals are fetched by the provider
// from a short-lived link instead.
const INLINE_BYTES = 3 * 1024 * 1024;

export type PhotoDocument = { id: string; user_id: string; storage_path: string; mime_type: string; byte_size?: number | null };

async function photoUrl(document: PhotoDocument) {
  const storage = supabaseAdmin().storage.from(BUCKET);
  if (typeof document.byte_size === "number" && document.byte_size > INLINE_BYTES) {
    const { data, error } = await storage.createSignedUrl(document.storage_path, 300);
    if (error || !data) throw new Error("The photo could not be read from secure storage");
    return data.signedUrl;
  }
  const { data, error } = await storage.download(document.storage_path);
  if (error || !data) throw new Error("The photo could not be read from secure storage");
  const buffer = Buffer.from(await data.arrayBuffer());
  return `data:${document.mime_type};base64,${buffer.toString("base64")}`;
}

/**
 * Has a vision model read one stored photo. Throws when the photo cannot be
 * fetched or no model returned a usable reading; a photo with nothing legible
 * in it is a result (`readable: false`), not a failure.
 */
export async function readBoardPhoto(document: PhotoDocument, options: { courseName?: string; signal: AbortSignal }) {
  if (!PHOTO_TYPES.has(document.mime_type)) throw new Error("Only photos can be read this way");
  const url = await photoUrl(document);
  return generateChecked(generateOpenRouterText, { ...boardRequest(options), images: [{ url }] }, parseBoard, options.signal);
}

export const UNREADABLE_PHOTO =
  "Folio could not find writing it can read in this photo. Check that it is in focus and that the board fills the frame, then add it again.";

/** Stores the reading on the photo's document, which makes it a usable source. */
export async function saveBoardReading(document: PhotoDocument, result: BoardResult, title?: string) {
  const fields = result.readable
    ? {
        status: "READY",
        content: encodePages([{ page: 1, text: result.transcript }]),
        page_count: 1,
        page_number: 1,
        summary: boardSummary(result),
        entities: [],
        confidence: null,
        ...(title ? { title } : {}),
      }
    : { status: "REVIEW_REQUIRED", summary: UNREADABLE_PHOTO };
  const { data, error } = await supabaseAdmin().from("vault_documents")
    .update({ ...fields, updated_at: new Date().toISOString() })
    .eq("id", document.id).eq("user_id", document.user_id).is("deleted_at", null).select("id").maybeSingle();
  if (error || !data) throw new Error("The reading of this photo could not be saved");
}
