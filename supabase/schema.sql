create table if not exists public.memories (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  mode text not null default 'ask',
  summary text not null,
  tag text,
  price text,
  created_at timestamptz not null default now()
);

alter table public.memories enable row level security;

-- This starter policy permits anonymous demo use. Replace with authenticated-user
-- policies before storing private or personal information in a shared project.
create policy "anon can manage Smart AI memories"
  on public.memories for all to anon
  using (true) with check (true);
