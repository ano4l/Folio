import { NextRequest, NextResponse } from "next/server";
import { ApiError, jsonError, readJson, requireMutationHeader } from "@/lib/server/api";
import { currentUser } from "@/lib/server/auth";
import { supabaseAdmin } from "@/lib/server/supabase";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ORIGINAL_KINDS = new Set(["space", "note", "card", "quiz", "chat", "task", "highlight", "prefs"]);
const KINDS = new Set([
  "space", "note", "card", "quiz", "chat", "task", "highlight", "prefs",
  "attempt", "application", "paper", "lesson", "session",
]);
const MAX_ITEMS = 200;
const MAX_ITEM_BYTES = 400_000;
type Item = { kind?: unknown; id?: unknown; data?: unknown; deleted?: unknown };
const noStore = { "Cache-Control": "private, no-store" };

function unavailable(code?: string) {
  // 42P01 / PGRST205: the workspace_items migration has not been applied yet.
  if (code === "42P01" || code === "PGRST205")
    return NextResponse.json(
      { message: "Cloud sync is not set up for this deployment yet.", code: "SYNC_UNAVAILABLE" },
      { status: 503, headers: noStore },
    );
  return null;
}

export async function GET(request: NextRequest) {
  try {
    const user = await currentUser(request);
    const since = Math.max(0, Number(request.nextUrl.searchParams.get("since")) || 0);
    const { data, error } = await supabaseAdmin().from("workspace_items")
      .select("kind,id,data,deleted,rev")
      .eq("user_id", user.id).gt("rev", since).order("rev", { ascending: true }).limit(5000);
    if (error) {
      const missing = unavailable(error.code);
      if (missing) return missing;
      throw new Error(`Unable to load workspace: ${error.code}`);
    }
    const items = data || [];
    return NextResponse.json(
      { items, cursor: items.length ? Number(items[items.length - 1].rev) : since },
      { headers: noStore },
    );
  } catch (error) { return jsonError(error); }
}

export async function PUT(request: NextRequest) {
  try {
    requireMutationHeader(request);
    const user = await currentUser(request);
    const body = await readJson<{ items?: Item[] }>(request);
    if (!Array.isArray(body.items) || body.items.length > MAX_ITEMS)
      throw new ApiError(400, `Send between 1 and ${MAX_ITEMS} records`);
    if (!body.items.length) return NextResponse.json({ items: [], cursor: 0 }, { headers: noStore });
    const rows = body.items.map(item => {
      if (typeof item.kind !== "string" || !KINDS.has(item.kind)) throw new ApiError(400, "Unknown record type");
      if (typeof item.id !== "string" || !item.id || item.id.length > 200) throw new ApiError(400, "Invalid record id");
      const deleted = item.deleted === true;
      if (!deleted && (item.data === null || typeof item.data !== "object")) throw new ApiError(400, "Invalid record");
      if (!deleted && JSON.stringify(item.data).length > MAX_ITEM_BYTES) throw new ApiError(413, "A record is too large to sync");
      return { user_id: user.id, kind: item.kind, id: item.id, data: deleted ? null : item.data, deleted };
    });
    const save = (batch: typeof rows) => supabaseAdmin().from("workspace_items")
      .upsert(batch, { onConflict: "user_id,kind,id" }).select("kind,id,rev");
    let { data, error } = await save(rows);
    // 23514: the table's kind constraint predates the newer record types (the
    // 0004 migration has not been run). Save what the table accepts so notes
    // and cards keep syncing; the rest stays on the device and is retried.
    if (error?.code === "23514") {
      const accepted = rows.filter(row => ORIGINAL_KINDS.has(row.kind));
      ({ data, error } = accepted.length ? await save(accepted) : { data: [], error: null });
    }
    if (error) {
      const missing = unavailable(error.code);
      if (missing) return missing;
      throw new Error(`Unable to save workspace: ${error.code}`);
    }
    const items = data || [];
    return NextResponse.json(
      { items, cursor: items.reduce((max, item) => Math.max(max, Number(item.rev)), 0) },
      { headers: noStore },
    );
  } catch (error) { return jsonError(error); }
}
