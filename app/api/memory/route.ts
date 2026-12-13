import { NextResponse } from "next/server";
import { getSupabase } from "@/lib/server/supabase";
import { methodNotAllowed, withApiErrors } from "@/lib/server/api";

export const runtime = "nodejs";

export const GET = withApiErrors("memory", async (request: Request) => {
  const supabase = getSupabase();
  if (!supabase) return NextResponse.json({ configured: false, items: [] });
  const query = new URL(request.url).searchParams.get("q")?.trim().slice(0, 100) ?? "";
  let requestQuery = supabase.from("memories").select("*").order("created_at", { ascending: false }).limit(50);
  if (query) requestQuery = requestQuery.or(`title.ilike.%${query}%,summary.ilike.%${query}%,tag.ilike.%${query}%`);
  const { data, error } = await requestQuery;
  if (error) {
    console.error("Smart AI memory read failed", error);
    return NextResponse.json({ error: "Could not read memory. Check the Supabase schema and access policy." }, { status: 502 });
  }
  return NextResponse.json({ configured: true, items: data });
});

export const POST = withApiErrors("memory", async (request: Request) => {
  const supabase = getSupabase();
  if (!supabase) return NextResponse.json({ error: "Supabase memory is not configured." }, { status: 503 });
  let body: { title?: string; mode?: string; summary?: string; tag?: string; price?: string };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }
  const title = body.title?.trim().slice(0, 160);
  const summary = body.summary?.trim().slice(0, 4000);
  if (!title || !summary) return NextResponse.json({ error: "A title and summary are required." }, { status: 400 });
  const { data, error } = await supabase.from("memories").insert({
    title,
    mode: body.mode ?? "ask",
    summary,
    tag: body.tag?.trim().slice(0, 120) || null,
    price: body.price?.trim().slice(0, 120) || null,
  }).select().single();
  if (error) {
    console.error("Smart AI memory save failed", error);
    return NextResponse.json({ error: "Could not save memory. Check the Supabase schema and access policy." }, { status: 502 });
  }
  return NextResponse.json({ item: data }, { status: 201 });
});

export const PUT = methodNotAllowed;
export const HEAD = methodNotAllowed;
export const PATCH = methodNotAllowed;
export const DELETE = methodNotAllowed;
export const OPTIONS = methodNotAllowed;
