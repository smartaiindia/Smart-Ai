import { NextResponse } from "next/server";
import { methodNotAllowed, withApiErrors } from "@/lib/server/api";
import { getSupabase } from "@/lib/server/supabase";

export const dynamic = "force-dynamic";

export const GET = withApiErrors("health", async () => {
  return NextResponse.json({
    name: "Smart AI",
    status: "ok",
    services: {
      gemini: Boolean(process.env.GEMINI_API_KEY?.trim()),
      memory: Boolean(getSupabase()),
    },
  });
});

export const POST = methodNotAllowed;
export const HEAD = methodNotAllowed;
export const PUT = methodNotAllowed;
export const PATCH = methodNotAllowed;
export const DELETE = methodNotAllowed;
export const OPTIONS = methodNotAllowed;
