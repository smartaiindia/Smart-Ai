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

create table if not exists public.profiles (
  id uuid primary key,
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;
drop policy if exists "anon can manage Smart AI profiles" on public.profiles;
create policy "anon can manage Smart AI profiles"
  on public.profiles for all to anon
  using (id::text = (current_setting('request.headers', true)::json ->> 'x-smart-ai-profile'))
  with check (id::text = (current_setting('request.headers', true)::json ->> 'x-smart-ai-profile'));

create table if not exists public.project_briefs (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles(id) on delete cascade,
  title text not null,
  mode text not null default 'ask',
  summary text not null,
  tag text,
  price text,
  created_at timestamptz not null default now()
);

create index if not exists project_briefs_profile_created_at_idx
  on public.project_briefs (profile_id, created_at desc);

alter table public.project_briefs enable row level security;
drop policy if exists "anon can manage own Smart AI briefs" on public.project_briefs;
create policy "anon can manage own Smart AI briefs"
  on public.project_briefs for all to anon
  using (profile_id::text = (current_setting('request.headers', true)::json ->> 'x-smart-ai-profile'))
  with check (profile_id::text = (current_setting('request.headers', true)::json ->> 'x-smart-ai-profile'));

create table if not exists public.memory_logs (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles(id) on delete cascade,
  project_brief_id uuid references public.project_briefs(id) on delete set null,
  action text not null,
  created_at timestamptz not null default now()
);

create index if not exists memory_logs_profile_created_at_idx
  on public.memory_logs (profile_id, created_at desc);

alter table public.memory_logs enable row level security;
drop policy if exists "anon can manage own Smart AI memory logs" on public.memory_logs;
create policy "anon can manage own Smart AI memory logs"
  on public.memory_logs for all to anon
  using (profile_id::text = (current_setting('request.headers', true)::json ->> 'x-smart-ai-profile'))
  with check (profile_id::text = (current_setting('request.headers', true)::json ->> 'x-smart-ai-profile'));
