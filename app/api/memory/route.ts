import { NextResponse } from "next/server";
import { getSupabase } from "@/lib/server/supabase";
import { methodNotAllowed, withApiErrors } from "@/lib/server/api";

export const runtime = "nodejs";

export const GET = withApiErrors("memory", async (request: Request) => {
  const supabase = getSupabase();
  if (!supabase) return NextResponse.json({ status: "local", configured: false, items: [], message: "Cloud memory is unavailable; using this device." });
  const query = new URL(request.url).searchParams.get("q")?.trim().replace(/[^\p{L}\p{N}\s-]/gu, "").slice(0, 100) ?? "";
  let requestQuery = supabase.from("smart_ai_memories").select("*").order("created_at", { ascending: false }).limit(50);
  if (query) requestQuery = requestQuery.or(`title.ilike.%${query}%,summary.ilike.%${query}%,tag.ilike.%${query}%`);
  let data;
  let error;
  try {
    ({ data, error } = await requestQuery);
  } catch (requestError) {
    console.error("Smart AI memory read failed", requestError);
    return NextResponse.json({ status: "local", configured: false, items: [], message: "Cloud memory is unavailable; using this device." });
  }
  if (error) {
    console.error("Smart AI memory read failed", error);
    return NextResponse.json({ status: "local", configured: false, items: [], message: "Cloud memory is unavailable; using this device." });
  }
  return NextResponse.json({ status: "ok", configured: true, items: data });
});

export const POST = withApiErrors("memory", async (request: Request) => {
  const supabase = getSupabase();
  if (!supabase) return NextResponse.json({ status: "local", configured: false, error: "Cloud memory is unavailable; save locally on this device." }, { status: 503 });
  let body: { title?: string; mode?: string; summary?: string; tag?: string; price?: string };
  try {
    const payload: unknown = await request.json();
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
      return NextResponse.json({ error: "Request body must be a JSON object." }, { status: 400 });
    }
    body = payload as typeof body;
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }
  if ((body.title !== undefined && typeof body.title !== "string") || (body.summary !== undefined && typeof body.summary !== "string")
    || (body.mode !== undefined && typeof body.mode !== "string") || (body.tag !== undefined && body.tag !== null && typeof body.tag !== "string")
    || (body.price !== undefined && body.price !== null && typeof body.price !== "string")) {
    return NextResponse.json({ error: "Memory fields must contain text." }, { status: 400 });
  }
  const title = body.title?.trim().slice(0, 160);
  const summary = body.summary?.trim().slice(0, 4000);
  if (!title || !summary) return NextResponse.json({ error: "A title and summary are required." }, { status: 400 });
  let data;
  let error;
  try {
    ({ data, error } = await supabase.from("smart_ai_memories").insert({
      title,
      mode: body.mode ?? "ask",
      summary,
      tag: body.tag?.trim().slice(0, 120) || null,
      price: body.price?.trim().slice(0, 120) || null,
    }).select().single());
  } catch (requestError) {
    console.error("Smart AI memory save failed", requestError);
    return NextResponse.json({ status: "local", configured: false, error: "Cloud memory is unavailable; save locally on this device." }, { status: 503 });
  }
  if (error) {
    console.error("Smart AI memory save failed", error);
    return NextResponse.json({ status: "local", configured: false, error: "Cloud memory is unavailable; save locally on this device." }, { status: 503 });
  }
  return NextResponse.json({ status: "ok", configured: true, item: data }, { status: 201 });
});

export const PUT = methodNotAllowed;
export const HEAD = methodNotAllowed;
export const PATCH = methodNotAllowed;
export const DELETE = methodNotAllowed;
export const OPTIONS = methodNotAllowed;
