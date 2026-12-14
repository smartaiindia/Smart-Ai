import { NextResponse } from "next/server";
import { LIVE_MODEL } from "@/lib/gemini-models";
import { requireGeminiKey } from "@/lib/server/gemini";
import { methodNotAllowed, withApiErrors } from "@/lib/server/api";
import { ASSISTANT_LANGUAGE_AND_IDENTITY } from "@/lib/assistant-instructions";

export const runtime = "nodejs";
export const maxDuration = 15;

export const POST = withApiErrors("live token", async () => {
  const { key, response } = requireGeminiKey();
  if (!key) return response ?? NextResponse.json({ error: "AI is not configured." }, { status: 503 });
  try {
    const result = await fetch(`https://generativelanguage.googleapis.com/v1alpha/authTokens?key=${encodeURIComponent(key)}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        uses: 1,
        expireTime: new Date(Date.now() + 30 * 60_000).toISOString(),
        newSessionExpireTime: new Date(Date.now() + 60_000).toISOString(),
        liveConnectConstraints: {
          model: LIVE_MODEL,
          config: {
            responseModalities: ["AUDIO"],
            speechConfig: { languageCode: "hi-IN" },
            inputAudioTranscription: {},
            outputAudioTranscription: {},
            systemInstruction: { parts: [{ text: ASSISTANT_LANGUAGE_AND_IDENTITY }] },
          },
        },
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
    const responseText = await result.text();
    let payload: { name?: string; error?: { message?: string; status?: string } };
    try {
      payload = JSON.parse(responseText) as typeof payload;
    } catch {
      return NextResponse.json({
        status: "error",
        error: `Gemini Live returned a non-JSON response (upstream HTTP ${result.status}). Check the Google API endpoint and Live model availability.`,
      }, { status: 502 });
    }
    if (!result.ok || !payload.name) {
      return NextResponse.json({
        status: "error",
        error: payload.error?.message ?? `Unable to start a Gemini Live session (HTTP ${result.status}).`,
        ...(payload.error?.status ? { code: payload.error.status } : {}),
      }, { status: 502 });
    }
    return NextResponse.json({ status: "ok", token: payload.name }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    console.error("Smart AI live token request failed", error);
    return NextResponse.json({
      status: "error",
      error: error instanceof Error && error.name === "TimeoutError"
        ? "Gemini Live token request timed out. Please try again."
        : error instanceof Error ? `Unable to reach Gemini Live: ${error.message}` : "Unable to reach Gemini Live right now.",
    }, { status: 502 });
  }
});

export const GET = methodNotAllowed;
export const HEAD = methodNotAllowed;
export const PUT = methodNotAllowed;
export const PATCH = methodNotAllowed;
export const DELETE = methodNotAllowed;
export const OPTIONS = methodNotAllowed;
