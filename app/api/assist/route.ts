import { NextResponse } from "next/server";
import { generateText, requireGeminiKey } from "@/lib/server/gemini";
import { methodNotAllowed, withApiErrors } from "@/lib/server/api";
import { ASSISTANT_LANGUAGE_AND_IDENTITY } from "@/lib/assistant-instructions";

export const runtime = "nodejs";
export const maxDuration = 30;

const prompts: Record<string, string> = {
  truth: "Assess visible food, produce, or packaging quality. Describe only observable freshness and authenticity clues, possible adulteration or tampering concerns, uncertainty, and practical checks. Never claim certainty from an image. Give a brief, useful result.",
  price: "Estimate a reasonable price range only if the item is identifiable and the user supplied enough location/currency context. State assumptions and uncertainty, then give comparison and negotiation tips and common scam warnings. Do not invent live market prices.",
  build: "Help the user plan, design, or build their project. Ask focused follow-up questions only when needed, and give concrete, ordered next steps. Use any attached visual as context without assuming details that are not visible.",
  awareness: "Summarize the visible surroundings, readable signs/documents, and relevant safety or privacy concerns. Do not identify people. Clearly distinguish direct observations from uncertain interpretation.",
  ask: "Answer the user's question about the current scene. Be concise, factual, and explicit about uncertainty.",
};

export const POST = withApiErrors("assist", async (request: Request) => {
  const { key, response } = requireGeminiKey();
  if (!key) return response ?? NextResponse.json({ error: "AI is not configured." }, { status: 503 });

  let body: { mode?: string; image?: string; context?: string; prompt?: string };
  try {
    const payload: unknown = await request.json();
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
      return NextResponse.json({ error: "Request body must be a JSON object." }, { status: 400 });
    }
    body = payload as typeof body;
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }
  const mode = body.mode ?? "ask";
  if (!prompts[mode]) return NextResponse.json({ error: "Unsupported assistant mode." }, { status: 400 });
  if (body.image !== undefined && body.image !== null && typeof body.image !== "string") {
    return NextResponse.json({ error: "Image must be a base64 data URL." }, { status: 400 });
  }
  if ((body.context !== undefined && typeof body.context !== "string") || (body.prompt !== undefined && typeof body.prompt !== "string")) {
    return NextResponse.json({ error: "Context and prompt must be text." }, { status: 400 });
  }
  if (body.image && (body.image.length > 8_000_000 || !body.image.startsWith("data:image/"))) {
    return NextResponse.json({ error: "Image must be a supported image under 6 MB." }, { status: 413 });
  }
  const context = (body.context ?? "").trim().slice(0, 1500);
  const prompt = (body.prompt ?? "").trim().slice(0, 1500);
  try {
    const text = await generateText(
      key,
      `${ASSISTANT_LANGUAGE_AND_IDENTITY}\n\n${prompts[mode]}\n\nIf no image is supplied, do not claim to see a scene; answer text-only requests using the user's context and request.\n\nUser context: ${context || "No additional context."}${prompt ? `\n\nUser request: ${prompt}` : ""}`,
      body.image,
    );
    return NextResponse.json({ status: "ok", text });
  } catch (error) {
    console.error("Smart AI assist request failed", error);
    return NextResponse.json(
      { status: "error", error: error instanceof Error && error.name === "TimeoutError"
        ? "The AI request timed out. Please try again."
        : error instanceof Error ? error.message : "The AI request failed." },
      { status: 502 },
    );
  }
});

export const GET = methodNotAllowed;
export const HEAD = methodNotAllowed;
export const PUT = methodNotAllowed;
export const PATCH = methodNotAllowed;
export const DELETE = methodNotAllowed;
export const OPTIONS = methodNotAllowed;
