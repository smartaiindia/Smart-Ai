import { NextResponse } from "next/server";
import { methodNotAllowed, withApiErrors } from "@/lib/server/api";

export const dynamic = "force-dynamic";

export const GET = withApiErrors("health", async () => {
  return NextResponse.json({
    name: "Smart AI",
    status: "ok",
    services: {
      gemini: Boolean(process.env.GEMINI_API_KEY?.trim() || process.env.GOOGLE_API_KEY?.trim() || process.env.GOOGLE_GENERATIVE_AI_API_KEY?.trim()),
      memory: Boolean(
        (process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() || process.env.SUPABASE_URL?.trim())
        && (process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim()
          || process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim()
          || process.env.SUPABASE_ANON_KEY?.trim()
          || process.env.SUPABASE_PUBLISHABLE_KEY?.trim()),
      ),
    },
  });
});

export const POST = methodNotAllowed;
export const HEAD = methodNotAllowed;
export const PUT = methodNotAllowed;
export const PATCH = methodNotAllowed;
export const DELETE = methodNotAllowed;
export const OPTIONS = methodNotAllowed;
