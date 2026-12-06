-- Web Push subscriptions (Phase 5 part 2). One row per phone browser that turned notifications on.
-- Written and read only by the Nitro server (service role); phones see their own rows' settings
-- through the API. Notification contents are never stored.
create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  controller_id uuid references public.controllers (id) on delete cascade,
  -- The push service's delivery URL for this browser (https only, bounded).
  endpoint text not null unique check (endpoint like 'https://%' and char_length(endpoint) <= 1024),
  p256dh text not null check (char_length(p256dh) between 80 and 120),
  auth text not null check (char_length(auth) between 16 and 40),
  -- Which kinds this phone wants: automations, battery, security.
  categories text[] not null default array['automations', 'battery', 'security']
    check (categories <@ array['automations', 'battery', 'security']),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_success_at timestamptz,
  failure_count integer not null default 0 check (failure_count >= 0)
);
create index push_subscriptions_user_idx on public.push_subscriptions (user_id);

alter table public.push_subscriptions enable row level security;
revoke all on public.push_subscriptions from anon, authenticated;

grant select (id, controller_id, categories, created_at, last_success_at) on public.push_subscriptions to authenticated;
create policy push_subscriptions_own_select on public.push_subscriptions for select to authenticated
  using (user_id = (select auth.uid()));
