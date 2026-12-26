create table if not exists public.activity_events (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  event_type text not null check (length(event_type) between 1 and 80),
  platform text not null check (platform in ('macos', 'windows', 'android', 'ios', 'linux', 'unknown')),
  details jsonb not null default '{}'::jsonb check (jsonb_typeof(details) = 'object'),
  created_at timestamptz not null default now()
);

create index if not exists activity_events_user_created_idx
  on public.activity_events (user_id, created_at desc);

alter table public.activity_events enable row level security;

revoke all on public.activity_events from anon, authenticated;
grant select, insert, delete on public.activity_events to authenticated;
grant usage, select on sequence public.activity_events_id_seq to authenticated;

create policy "Users can read their own activity"
  on public.activity_events for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "Users can insert their own activity"
  on public.activity_events for insert to authenticated
  with check ((select auth.uid()) = user_id);

create policy "Users can delete their own activity"
  on public.activity_events for delete to authenticated
  using ((select auth.uid()) = user_id);
