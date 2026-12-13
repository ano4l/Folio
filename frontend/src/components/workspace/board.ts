/**
 * Board photos: pictures of a lecture board, slide or handwritten page that
 * are saved to a course and read into a draft note.
 */

export const MAX_BOARD_PHOTOS = 6;
export const BOARD_CATEGORY = "Board Photo";

/** One photo that was read. `note` is Markdown. */
export type BoardPart = { documentId: string; documentTitle: string; title: string; note: string; unclear: number };

/** The largest size with the same shape whose longer edge is at most `maxEdge`. */
export function fitWithin(width: number, height: number, maxEdge: number) {
  const longest = Math.max(width, height);
  if (longest <= maxEdge) return { width, height };
  const scale = maxEdge / longest;
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** A phone names photos IMG_4821; this is what the library shows until it is read. */
export function photoTitle(dateLabel: string, index: number, count: number) {
  return `Board photo, ${dateLabel}${count > 1 ? ` (${index + 1} of ${count})` : ""}`;
}

const demote = (markdown: string) => markdown.replace(/^(#{1,5})(?=\s)/gm, "$1#");

/**
 * One note from the photos of a lecture, in the order they were added. It
 * opens by saying where it came from and that it needs checking.
 */
export function boardNote(parts: BoardPart[], dateLabel: string): { title: string; text: string } {
  const unclear = parts.reduce((total, part) => total + part.unclear, 0);
  const photos = parts.length === 1 ? "a board photo" : `${parts.length} board photos`;
  const caution = unclear
    ? `${unclear} ${unclear === 1 ? "place" : "places"} it could not read ${unclear === 1 ? "is" : "are"} marked [unclear].`
    : "Handwriting can be misread.";
  const lead = `> Drafted by Folio from ${photos} added on ${dateLabel}. ${caution} Check it against the ${parts.length === 1 ? "photo" : "photos"}.`;
  const body =
    parts.length === 1
      ? parts[0].note
      : parts
          .map((part, index) => `## Photo ${index + 1}${part.title ? `: ${part.title}` : ""}\n\n${demote(part.note)}`)
          .join("\n\n");
  return {
    title: parts.find((part) => part.title)?.title || `Board notes, ${dateLabel}`,
    text: `${lead}\n\n${body}`,
  };
}

/**
 * A copy small enough to send on mobile data and for a vision model to
 * accept, still sharp enough to read handwriting. Photos already that small
 * are sent as they are.
 */
export async function shrinkPhoto(file: File, maxEdge = 2000, quality = 0.82): Promise<File> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new Error(`${file.name} can't be opened as a photo here. Save it as a JPG or PNG and add it again.`);
  }
  try {
    const { width, height } = fitWithin(bitmap.width, bitmap.height, maxEdge);
    const plain = file.type === "image/jpeg" || file.type === "image/png";
    if (plain && width === bitmap.width && file.size <= 1_500_000) return file;
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("This browser can't prepare photos.");
    // A transparent PNG would otherwise turn black as a JPEG.
    context.fillStyle = "#fff";
    context.fillRect(0, 0, width, height);
    context.drawImage(bitmap, 0, 0, width, height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
    if (!blob) throw new Error("This browser can't prepare photos.");
    return new File([blob], `${file.name.replace(/\.[^.]+$/, "") || "photo"}.jpg`, { type: "image/jpeg" });
  } finally {
    bitmap.close();
  }
}
