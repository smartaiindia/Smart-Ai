# Smart AI

Smart AI is a production-ready Next.js progressive web app for real-time camera, screen, and external stream assistance. It supports Gemini Live sessions, server-side Gemini visual analysis, voice command locking, local fallback memory, and optional Supabase cloud memory.

## Local setup

Use Node.js 20 or newer.

```bash
npm install
cp .env.example .env.local
npm run dev
```

Set `GEMINI_API_KEY` in `.env.local` for Gemini features. Generate it in the matching Google AI Studio project `gen-lang-client-0313393870` (project number `845600860182`). Keep it server-side. Supabase memory is optional:

1. Create a Supabase project.
2. Set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY`. The key accepts either the legacy anon JWT or a new `sb_publishable_...` key.
3. Run `supabase/schema.sql` in the Supabase SQL editor.

The app runs without credentials with local demo memory and clear configuration notices. The app shell and media controls require HTTPS in production; `localhost` is also supported.

Session settings and conversation history are stored per browser session in Supabase when both public Supabase variables are configured. Without them, the app uses local storage. Session rows are scoped by a random browser session ID in the included RLS policies; this is isolation, not user authentication. The starter `memories` policy permits anonymous demo use, so replace it (and session policies) with authenticated, user-scoped policies before storing private or personal information.

## Vercel

Import `smartaiindia/Smart-Ai` in Vercel and configure:

- `GEMINI_API_KEY` from AI Studio project `gen-lang-client-0313393870` / `845600860182` (server-only)
- `NEXT_PUBLIC_SUPABASE_URL` (optional)
- `NEXT_PUBLIC_SUPABASE_ANON_KEY` (optional)

Never prefix `GEMINI_API_KEY` with `NEXT_PUBLIC_`. No additional build settings are required for a standard Next.js deployment.

## Replit and GitHub

- In Replit, add the environment variables as Secrets and run `npm run dev`.
- On GitHub, use `.env.example` as setup documentation. Keep `.env.local` and secrets out of source control.

## Security and behavior

Gemini API credentials stay server-side. `/api/live-token` returns a short-lived Live API authentication token; it does not expose `GEMINI_API_KEY` to the browser. Camera and microphone access are requested only after a user starts or changes the relevant control. Screen capture relies on browser support and HTTPS.

The Supabase starter schema uses an anonymous demo policy. Replace it with user-based RLS before storing sensitive or private memory. The app does not answer phone, SIM, or WhatsApp calls.
