import { NextResponse } from "next/server";
import { getSupabase } from "@/lib/server/supabase";
import { methodNotAllowed, withApiErrors } from "@/lib/server/api";

export const runtime = "nodejs";

const SESSION_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function getSessionId(request: Request) {
  const sessionId = new URL(request.url).searchParams.get("sessionId")?.trim();
  return sessionId && SESSION_ID_PATTERN.test(sessionId) ? sessionId : null;
}

export const GET = withApiErrors("session", async (request: Request) => {
  const sessionId = getSessionId(request);
  if (!sessionId) return NextResponse.json({ error: "A valid session ID is required." }, { status: 400 });
  const supabase = getSupabase({ "x-smart-ai-session": sessionId });
  if (!supabase) return NextResponse.json({ configured: false, logs: [], settings: null });

  const [logsResult, settingsResult] = await Promise.all([
    supabase.from("session_logs").select("role, content, mode, created_at")
      .eq("session_id", sessionId).order("created_at", { ascending: false }).limit(100),
    supabase.from("settings").select("preferences").eq("session_id", sessionId).maybeSingle(),
  ]);
  if (logsResult.error || settingsResult.error) {
    console.error("Smart AI session read failed", logsResult.error ?? settingsResult.error);
    return NextResponse.json({ error: "Could not load the saved session. Check the Supabase schema and access policy." }, { status: 502 });
  }
  return NextResponse.json({
    configured: true,
    logs: (logsResult.data ?? []).reverse(),
    settings: settingsResult.data?.preferences ?? null,
  }, { headers: { "cache-control": "no-store" } });
});

export const POST = withApiErrors("session", async (request: Request) => {
  let body: {
    sessionId?: string;
    type?: "log" | "settings";
    role?: string;
    content?: string;
    mode?: string;
    settings?: Record<string, unknown>;
  };
  try {
    const payload: unknown = await request.json();
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
      return NextResponse.json({ error: "Request body must be a JSON object." }, { status: 400 });
    }
    body = payload as typeof body;
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }

  if ((body.sessionId !== undefined && typeof body.sessionId !== "string")
    || (body.type !== undefined && typeof body.type !== "string")
    || (body.role !== undefined && typeof body.role !== "string")
    || (body.content !== undefined && typeof body.content !== "string")
    || (body.mode !== undefined && typeof body.mode !== "string")) {
    return NextResponse.json({ error: "Session fields have invalid types." }, { status: 400 });
  }
  const sessionId = body.sessionId?.trim();
  if (!sessionId || !SESSION_ID_PATTERN.test(sessionId)) {
    return NextResponse.json({ error: "A valid session ID is required." }, { status: 400 });
  }
  const supabase = getSupabase({ "x-smart-ai-session": sessionId });
  if (!supabase) return NextResponse.json({ error: "Supabase session storage is not configured." }, { status: 503 });

  if (body.type === "settings") {
    if (!body.settings || typeof body.settings !== "object" || Array.isArray(body.settings)) {
      return NextResponse.json({ error: "Session settings must be an object." }, { status: 400 });
    }
    const { error } = await supabase.from("settings").upsert({
      session_id: sessionId,
      preferences: body.settings,
      updated_at: new Date().toISOString(),
    });
    if (error) {
      console.error("Smart AI settings save failed", error);
      return NextResponse.json({ error: "Could not save session settings. Check the Supabase schema and access policy." }, { status: 502 });
    }
    return NextResponse.json({ saved: true });
  }

  if (body.type !== "log" || !["user", "assistant"].includes(body.role ?? "") || !body.content?.trim()) {
    return NextResponse.json({ error: "A log entry needs a user or assistant role and content." }, { status: 400 });
  }
  const { error } = await supabase.from("session_logs").insert({
    session_id: sessionId,
    role: body.role,
    content: body.content.trim().slice(0, 4000),
    mode: body.mode ?? "ask",
  });
  if (error) {
    console.error("Smart AI session log save failed", error);
    return NextResponse.json({ error: "Could not save the session log. Check the Supabase schema and access policy." }, { status: 502 });
  }
  return NextResponse.json({ saved: true }, { status: 201 });
});

export const PUT = methodNotAllowed;
export const HEAD = methodNotAllowed;
export const PATCH = methodNotAllowed;
export const DELETE = methodNotAllowed;
export const OPTIONS = methodNotAllowed;
