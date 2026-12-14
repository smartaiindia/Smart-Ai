# Smart AI

Smart AI is a mobile-first Next.js progressive web app for camera and screen-assisted questions, price checks, and project planning. It supports Gemini Live voice sessions, optional visual context, local fallback storage, and optional Supabase persistence.

## Local setup

Use Node.js 20 or newer.

```bash
npm install
cp .env.example .env.local
npm run dev
```

Set `GEMINI_API_KEY` in `.env.local` for Gemini features (`GOOGLE_API_KEY` and `GOOGLE_GENERATIVE_AI_API_KEY` are supported aliases). Gemini model IDs are centralized in `lib/gemini-models.ts`; keep the API key server-side. Supabase persistence is optional:

1. Create a Supabase project.
2. Set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY`. The key accepts either the legacy anon JWT or a new `sb_publishable_...` key. Server-side `SUPABASE_URL` and `SUPABASE_ANON_KEY` aliases are also accepted.
3. Run `supabase/schema.sql` in the Supabase SQL editor to create session tables and the `profiles`, `project_briefs`, and `memory_logs` used by cloud memory.

The app shell and text chat remain usable without camera or screen sharing. On mobile, choose a photo or screenshot as an alternative to screen sharing; image-assisted answers describe visible hardware, connections, inspection points, and a practical next step while marking uncertain details. Hindi speech recognition can keep listening across text-assistant turns, spoken replies finish before listening resumes, and the latest answer can be replayed. Gemini Live keeps the microphone open for natural turns and stops local playback when the user interrupts.

If Gemini or Supabase is unavailable, the UI shows a clear status and falls back to local storage where possible. Conversation history is included with text follow-ups for continuity; important answers and project notes can be explicitly saved to device or cloud memory. Camera and screen capture require HTTPS in production; `localhost` is also supported.

Session settings and conversation history are stored per browser session in Supabase when both public Supabase variables are configured and the tables/policies exist. Otherwise, the app uses local storage. Session rows are scoped by a random browser session ID in the included RLS policies; this is isolation, not user authentication. The starter memory policy permits anonymous demo use, so replace it and the session policies with authenticated, user-scoped policies before storing private or personal information.

## Vercel

Import `smartaiindia/Smart-Ai` in Vercel and configure:

- `GEMINI_API_KEY` from Google AI Studio (server-only)
- `NEXT_PUBLIC_SUPABASE_URL` (optional)
- `NEXT_PUBLIC_SUPABASE_ANON_KEY` (optional)

Never prefix `GEMINI_API_KEY` with `NEXT_PUBLIC_`. No additional build settings are required for a standard Next.js deployment.

## Replit and GitHub

- In Replit, add the environment variables as Secrets and run `npm run dev`.
- On GitHub, use `.env.example` as setup documentation. Keep `.env.local` and secrets out of source control.

## Security and behavior

Gemini API credentials stay server-side. `/api/live-token` returns a short-lived Live API authentication token; it does not expose `GEMINI_API_KEY` to the browser. Camera and microphone permissions are requested when their controls are used. Visual frames are attached only when a camera or shared screen is active; text and voice interactions do not require a visual source.

The Supabase starter schema uses anonymous browser-profile IDs for demo isolation, not authentication. Replace it with user-based RLS before storing sensitive or private memory. The app does not answer phone, SIM, or WhatsApp calls.
