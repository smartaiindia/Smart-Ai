create table if not exists public.smart_ai_memories (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  mode text not null default 'ask',
  summary text not null,
  tag text,
  price text,
  created_at timestamptz not null default now()
);

alter table public.smart_ai_memories enable row level security;

-- This starter policy permits anonymous demo use. Replace with authenticated-user
-- policies before storing private or personal information in a shared project.
drop policy if exists "anon can manage Smart AI memories" on public.smart_ai_memories;
create policy "anon can manage Smart AI memories"
  on public.smart_ai_memories for all to anon
  using (true) with check (true);

create table if not exists public.smart_ai_session_logs (
  id uuid primary key default gen_random_uuid(),
  session_id text not null,
  role text not null check (role in ('user', 'assistant')),
  content text not null,
  mode text not null default 'ask',
  created_at timestamptz not null default now()
);

create index if not exists smart_ai_session_logs_session_created_at_idx
  on public.smart_ai_session_logs (session_id, created_at desc);

alter table public.smart_ai_session_logs enable row level security;

drop policy if exists "anon can manage Smart AI session logs" on public.smart_ai_session_logs;
create policy "anon can manage Smart AI session logs"
  on public.smart_ai_session_logs for all to anon
  using (session_id = (current_setting('request.headers', true)::json ->> 'x-smart-ai-session'))
  with check (session_id = (current_setting('request.headers', true)::json ->> 'x-smart-ai-session'));

create table if not exists public.smart_ai_settings (
  session_id text primary key,
  preferences jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.smart_ai_settings enable row level security;

drop policy if exists "anon can manage Smart AI settings" on public.smart_ai_settings;
create policy "anon can manage Smart AI settings"
  on public.smart_ai_settings for all to anon
  using (session_id = (current_setting('request.headers', true)::json ->> 'x-smart-ai-session'))
  with check (session_id = (current_setting('request.headers', true)::json ->> 'x-smart-ai-session'));
