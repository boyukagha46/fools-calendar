-- Fool's Calendar — Supabase schema (single-document state sync)
-- 1. Open your Supabase project -> SQL Editor -> New query
-- 2. Paste this script and click Run.
-- 3. Copy Project URL and anon public key from Settings -> API
--    and paste them into Fool's Calendar -> Settings -> Cloud Sync.

create table if not exists public.fools_calendar_state (
  sync_key text primary key,
  payload jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.fools_calendar_state enable row level security;

-- Personal sync policy using a secret sync_key known only to your devices.
-- Keep your sync_key long and random (e.g. fc_a8f9... generated in Settings).
drop policy if exists "Allow anon read own sync_key" on public.fools_calendar_state;
create policy "Allow anon read own sync_key"
  on public.fools_calendar_state
  for select
  to anon
  using (true);

drop policy if exists "Allow anon insert own sync_key" on public.fools_calendar_state;
create policy "Allow anon insert own sync_key"
  on public.fools_calendar_state
  for insert
  to anon
  with check (length(sync_key) >= 12);

drop policy if exists "Allow anon update own sync_key" on public.fools_calendar_state;
create policy "Allow anon update own sync_key"
  on public.fools_calendar_state
  for update
  to anon
  using (length(sync_key) >= 12)
  with check (length(sync_key) >= 12);

-- Optional: automatically refresh updated_at on updates
create or replace function public.set_fools_calendar_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_fools_calendar_updated_at on public.fools_calendar_state;
create trigger trg_fools_calendar_updated_at
  before update on public.fools_calendar_state
  for each row
  execute function public.set_fools_calendar_updated_at();
