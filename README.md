# Smart AI

Smart AI is a lightweight Next.js PWA for text and voice chat, camera or screen context, and saved answers. It uses Gemini for AI responses, browser speech APIs when supported, and Supabase for optional cloud memory with local storage fallback.

## Local setup

Use Node.js 20 or newer.

```bash
npm install
cp .env.example .env.local
npm run dev
```

Set `GEMINI_API_KEY` in `.env.local` for Gemini responses and Live voice. Text entry and browser voice typing remain available without it. Gemini model IDs are centralized in `lib/gemini-models.ts`; the API key is only read on the server. Supabase persistence is optional:

1. Create a Supabase project.
2. Set `NEXT_PUBLIC_SUPABASE_URL` and either `NEXT_PUBLIC_SUPABASE_ANON_KEY` or `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`.
3. Run `supabase/schema.sql` in the Supabase SQL editor to create `smart_ai_memories`, `smart_ai_session_logs`, and `smart_ai_settings`.

Camera, screen sharing, motion sensors, and browser speech are optional capabilities; unsupported features show a fallback message. Camera and screen capture require HTTPS in production; `localhost` is also supported. The manifest and install icons enable Add to Home Screen/Install app in supported browsers.

Session settings and conversation history are stored per browser session in Supabase when both public Supabase variables are configured and the tables/policies exist. Otherwise, the app uses local storage. Session rows are scoped by a random browser session ID in the included RLS policies; this is isolation, not user authentication. The starter memory policy permits anonymous demo use, so replace it and the session policies with authenticated, user-scoped policies before storing private or personal information.

## Vercel

Import `smartaiindia/Smart-Ai` in Vercel and configure:

- `GEMINI_API_KEY` from Google AI Studio (server-only)
- `NEXT_PUBLIC_SUPABASE_URL` (optional)
- `NEXT_PUBLIC_SUPABASE_ANON_KEY` (optional; use this or the publishable key below)
- `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (optional alternative to the anon key)

Never prefix `GEMINI_API_KEY` with `NEXT_PUBLIC_`. No additional build settings are required for a standard Next.js deployment.

## Replit and GitHub

- In Replit, add the environment variables as Secrets and run `npm run dev`.
- On GitHub, use `.env.example` as setup documentation. Keep `.env.local` and secrets out of source control.

## Security and behavior

Gemini API credentials stay server-side. `/api/live-token` returns a short-lived Live API authentication token; it does not expose `GEMINI_API_KEY` to the browser. Camera and microphone permissions are requested when their controls are used. Visual frames are attached only when a camera or shared screen is active; text and voice interactions do not require a visual source.

The Supabase starter schema uses an anonymous demo policy. Replace it with user-based RLS before storing sensitive or private memory. The app does not answer phone, SIM, or WhatsApp calls.
