import { NextResponse } from "next/server";
import { MODEL, requireGeminiKey } from "@/lib/server/gemini";

export const runtime = "nodejs";

export async function POST() {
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
          model: `models/${MODEL}`,
          config: { responseModalities: ["AUDIO"], outputAudioTranscription: {} },
        },
      }),
      cache: "no-store",
    });
    const payload = (await result.json()) as { name?: string; error?: { message?: string; status?: string } };
    if (!result.ok || !payload.name) {
      return NextResponse.json({
        error: payload.error?.message ?? "Unable to start a live session.",
        ...(payload.error?.status ? { code: payload.error.status } : {}),
      }, { status: 502 });
    }
    return NextResponse.json({ token: payload.name }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    console.error("Smart AI live token request failed", error);
    return NextResponse.json({
      error: error instanceof Error ? `Unable to reach Gemini Live: ${error.message}` : "Unable to reach Gemini Live right now.",
    }, { status: 502 });
  }
}
