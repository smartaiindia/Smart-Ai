import { NextResponse } from "next/server";
import { getSupabase } from "@/lib/server/supabase";
import { methodNotAllowed, withApiErrors } from "@/lib/server/api";

export const runtime = "nodejs";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function getProfileId(request: Request, bodyId?: string) {
  const urlId = new URL(request.url).searchParams.get("profileId");
  const headerId = request.headers.get("x-smart-ai-profile");
  const id = bodyId ?? urlId ?? headerId ?? "";
  return UUID_PATTERN.test(id) ? id : null;
}

export const GET = withApiErrors("memory", async (request: Request) => {
  const profileId = getProfileId(request);
  if (!profileId) return NextResponse.json({ status: "local", configured: false, items: [], logs: [], message: "Cloud memory is unavailable; using this device." });
  const supabase = getSupabase({ "x-smart-ai-profile": profileId });
  if (!supabase) return NextResponse.json({ status: "local", configured: false, items: [], logs: [], message: "Cloud memory is unavailable; using this device." });
  const query = new URL(request.url).searchParams.get("q")?.trim().slice(0, 100) ?? "";
  let briefsQuery = supabase.from("project_briefs")
    .select("id, title, mode, summary, tag, price, created_at")
    .eq("profile_id", profileId).order("created_at", { ascending: false }).limit(50);
  if (query) {
    const escaped = query.replace(/[,%()]/g, " ");
    briefsQuery = briefsQuery.or(`title.ilike.%${escaped}%,summary.ilike.%${escaped}%,tag.ilike.%${escaped}%`);
  }
  const [briefs, logs] = await Promise.all([
    briefsQuery,
    supabase.from("memory_logs").select("id, project_brief_id, action, created_at")
      .eq("profile_id", profileId).order("created_at", { ascending: false }).limit(100),
  ]);
  if (briefs.error || logs.error) {
    console.error("Smart AI memory read failed", briefs.error ?? logs.error);
    return NextResponse.json({ status: "local", configured: false, items: [], logs: [], message: "Cloud memory tables are unavailable; run supabase/schema.sql or use this device." });
  }
  return NextResponse.json({ status: "ok", configured: true, items: briefs.data ?? [], logs: logs.data ?? [] }, {
    headers: { "cache-control": "no-store" },
  });
});

export const POST = withApiErrors("memory", async (request: Request) => {
  let body: {
    profileId?: string;
    title?: string;
    mode?: string;
    summary?: string;
    tag?: string | null;
    price?: string | null;
  };
  try {
    const payload: unknown = await request.json();
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
      return NextResponse.json({ status: "error", error: "Request body must be a JSON object." }, { status: 400 });
    }
    body = payload as typeof body;
  } catch {
    return NextResponse.json({ status: "error", error: "Request body must be valid JSON." }, { status: 400 });
  }
  if ((body.title !== undefined && typeof body.title !== "string")
    || (body.summary !== undefined && typeof body.summary !== "string")
    || (body.mode !== undefined && typeof body.mode !== "string")
    || (body.profileId !== undefined && typeof body.profileId !== "string")
    || (body.tag !== undefined && body.tag !== null && typeof body.tag !== "string")
    || (body.price !== undefined && body.price !== null && typeof body.price !== "string")) {
    return NextResponse.json({ status: "error", error: "Memory fields must contain text." }, { status: 400 });
  }
  const profileId = getProfileId(request, body.profileId);
  if (!profileId) return NextResponse.json({ status: "error", error: "A valid local profile ID is required." }, { status: 400 });
  const headerProfileId = request.headers.get("x-smart-ai-profile");
  if (headerProfileId && headerProfileId !== profileId) {
    return NextResponse.json({ status: "error", error: "Profile ID does not match the request header." }, { status: 400 });
  }
  const title = body.title?.trim().slice(0, 160);
  const summary = body.summary?.trim().slice(0, 4000);
  if (!title || !summary) return NextResponse.json({ status: "error", error: "A title and summary are required." }, { status: 400 });

  const supabase = getSupabase({ "x-smart-ai-profile": profileId });
  if (!supabase) return NextResponse.json({ status: "local", configured: false, error: "Cloud memory is unavailable; save locally on this device." }, { status: 503 });
  const { error: profileError } = await supabase.from("profiles").upsert({ id: profileId }, { onConflict: "id" });
  if (profileError) {
    console.error("Smart AI profile save failed", profileError);
    return NextResponse.json({ status: "local", configured: false, error: "Cloud profiles are unavailable; save locally on this device." }, { status: 503 });
  }
  const { data: item, error } = await supabase.from("project_briefs").insert({
    profile_id: profileId,
    title,
    mode: body.mode ?? "ask",
    summary,
    tag: body.tag?.trim().slice(0, 120) || null,
    price: body.price?.trim().slice(0, 120) || null,
  }).select("id, title, mode, summary, tag, price, created_at").single();
  if (error) {
    console.error("Smart AI memory save failed", error);
    return NextResponse.json({ status: "local", configured: false, error: "Cloud memory is unavailable; save locally on this device." }, { status: 503 });
  }
  const { error: logError } = await supabase.from("memory_logs").insert({
    profile_id: profileId,
    project_brief_id: item.id,
    action: "saved",
  });
  if (logError) console.error("Smart AI memory log failed", logError);
  return NextResponse.json({ status: "ok", configured: true, item }, { status: 201 });
});

export const PUT = methodNotAllowed;
export const HEAD = methodNotAllowed;
export const PATCH = methodNotAllowed;
export const DELETE = methodNotAllowed;
export const OPTIONS = methodNotAllowed;
