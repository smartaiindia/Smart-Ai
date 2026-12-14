import { NextResponse } from "next/server";
import { GEMINI_MODEL } from "@/lib/gemini-models";

export function requireGeminiKey(): { key: string | null; response: NextResponse | null } {
  const key = process.env.GEMINI_API_KEY?.trim()
    || process.env.GOOGLE_API_KEY?.trim()
    || process.env.GOOGLE_GENERATIVE_AI_API_KEY?.trim();
  if (!key) {
    return {
      key: null,
      response: NextResponse.json(
        { status: "error", error: "AI is not configured yet. Add GEMINI_API_KEY in your deployment environment." },
        { status: 503 },
      ),
    };
  }
  return { key, response: null };
}

export async function generateText(apiKey: string, prompt: string, image?: string) {
  const parts: Array<Record<string, unknown>> = [{ text: prompt }];
  if (image) {
    const match = image.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
    if (!match) throw new Error("The captured image is not a valid base64 data URL.");
    parts.push({ inline_data: { mime_type: match[1], data: match[2] } });
  }

  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/${GEMINI_MODEL}:generateContent?key=${encodeURIComponent(apiKey)}`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        contents: [{ role: "user", parts }],
        generationConfig: { temperature: 0.35, maxOutputTokens: 1400 },
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
    },
  );
  const responseText = await response.text();
  let result: {
    error?: { message?: string };
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  try {
    result = JSON.parse(responseText) as typeof result;
  } catch {
    throw new Error(`Gemini returned a non-JSON response (upstream HTTP ${response.status}). Check the Google API endpoint and selected model.`);
  }
  if (!response.ok) throw new Error(result.error?.message ?? "Gemini could not complete the request.");
  const text = result.candidates?.[0]?.content?.parts?.map((part) => part.text ?? "").join("").trim();
  if (!text) throw new Error("Gemini returned an empty response. Please try again.");
  return text;
}
