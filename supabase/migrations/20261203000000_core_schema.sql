-- MacPilot core schema (Phase 1).
-- Security model: clients (browser, Mac) never get privileged database access.
--   * Signed-in users may READ their own rows through RLS and make a few narrow updates.
--   * Every security-relevant INSERT/UPDATE (enrollment, pairing, keys, audit) is done
--     by Nitro server routes with the service role AFTER verifying signatures/ownership.
--   * Tables that hold pairing secrets have RLS enabled and no client policies at all.
-- High-frequency data (telemetry, pointer input, playback progress) never goes here.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- profiles
-- ---------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text check (char_length(display_name) <= 80),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- devices (Macs running the agent)
-- ---------------------------------------------------------------------------
create table public.devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 128),
  platform text not null default 'macos' check (platform in ('macos')),
  os_version text check (char_length(os_version) <= 32),
  architecture text check (architecture in ('arm64', 'x86_64')),
  model text check (char_length(model) <= 64),
  agent_version text check (char_length(agent_version) <= 32),
  last_seen_at timestamptz,
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);
create index devices_user_id_idx on public.devices (user_id) where revoked_at is null;

-- ---------------------------------------------------------------------------
-- controllers (phones/browsers that send commands)
-- ---------------------------------------------------------------------------
create table public.controllers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  platform text check (char_length(platform) <= 32),
  created_at timestamptz not null default now(),
  last_seen_at timestamptz,
  revoked_at timestamptz
);
create index controllers_user_id_idx on public.controllers (user_id) where revoked_at is null;

-- ---------------------------------------------------------------------------
-- device_keys: public keys only (ES256, base64url of 65-byte uncompressed point)
-- ---------------------------------------------------------------------------
create table public.device_keys (
  id uuid primary key default gen_random_uuid(),
  device_id uuid references public.devices (id) on delete cascade,
  controller_id uuid references public.controllers (id) on delete cascade,
  public_key text not null check (public_key ~ '^[A-Za-z0-9_-]{87}$'),
  algorithm text not null default 'ES256' check (algorithm = 'ES256'),
  key_version integer not null default 1 check (key_version >= 1),
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  constraint device_keys_exactly_one_owner check ((device_id is null) <> (controller_id is null))
);
create unique index device_keys_public_key_uidx on public.device_keys (public_key);
create index device_keys_device_idx on public.device_keys (device_id) where revoked_at is null;
create index device_keys_controller_idx on public.device_keys (controller_id) where revoked_at is null;

-- ---------------------------------------------------------------------------
-- device_enrollments: device-code flow that links a Mac to an account.
-- Secrets are stored as SHA-256 hashes. Service role only.
-- ---------------------------------------------------------------------------
create table public.device_enrollments (
  id uuid primary key default gen_random_uuid(),
  user_code_hash bytea not null,
  poll_secret_hash bytea not null,
  public_key text not null check (public_key ~ '^[A-Za-z0-9_-]{87}$'),
  name text not null check (char_length(name) between 1 and 128),
  os_version text check (char_length(os_version) <= 32),
  architecture text check (architecture in ('arm64', 'x86_64')),
  model text check (char_length(model) <= 64),
  agent_version text check (char_length(agent_version) <= 32),
  status text not null default 'pending' check (status in ('pending', 'approved', 'completed', 'expired')),
  user_id uuid references auth.users (id) on delete cascade,
  device_id uuid references public.devices (id) on delete cascade,
  failed_attempts integer not null default 0,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create unique index device_enrollments_user_code_pending_uidx
  on public.device_enrollments (user_code_hash) where status = 'pending';

-- ---------------------------------------------------------------------------
-- pairing_challenges: Mac-issued, single-use, short-lived QR challenges.
-- Service role only.
-- ---------------------------------------------------------------------------
create table public.pairing_challenges (
  id uuid primary key default gen_random_uuid(),
  device_id uuid not null references public.devices (id) on delete cascade,
  challenge_hash bytea not null,
  status text not null default 'pending'
    check (status in ('pending', 'claimed', 'approved', 'rejected', 'expired')),
  controller_id uuid references public.controllers (id) on delete cascade,
  claimed_by uuid references auth.users (id) on delete cascade,
  failed_attempts integer not null default 0,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);
create unique index pairing_challenges_hash_uidx on public.pairing_challenges (challenge_hash);
create index pairing_challenges_device_idx on public.pairing_challenges (device_id, created_at desc);

-- ---------------------------------------------------------------------------
-- device_pairings: which controller may talk to which device. The Mac ALSO keeps
-- its own local trust store; this row alone never authorizes a command.
-- ---------------------------------------------------------------------------
create table public.device_pairings (
  id uuid primary key default gen_random_uuid(),
  device_id uuid not null references public.devices (id) on delete cascade,
  controller_id uuid not null references public.controllers (id) on delete cascade,
  permissions jsonb not null default '{}'::jsonb check (jsonb_typeof(permissions) = 'object'),
  approved_at timestamptz not null default now(),
  expires_at timestamptz,
  revoked_at timestamptz
);
create unique index device_pairings_active_uidx
  on public.device_pairings (device_id, controller_id) where revoked_at is null;

-- ---------------------------------------------------------------------------
-- device_capabilities
-- ---------------------------------------------------------------------------
create table public.device_capabilities (
  device_id uuid not null references public.devices (id) on delete cascade,
  capability text not null check (capability ~ '^[a-z]+(\.[a-zA-Z]+){1,3}$'),
  supported boolean not null,
  enabled boolean not null,
  reason text check (char_length(reason) <= 64),
  configuration jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (device_id, capability)
);

-- ---------------------------------------------------------------------------
-- command_audit: metadata only, never payloads.
-- ---------------------------------------------------------------------------
create table public.command_audit (
  id uuid primary key default gen_random_uuid(),
  command_id uuid not null,
  device_id uuid not null references public.devices (id) on delete cascade,
  controller_id uuid references public.controllers (id) on delete set null,
  command_type text not null check (char_length(command_type) <= 64),
  risk_level text not null check (risk_level in ('low', 'moderate', 'high', 'sensitive')),
  status text not null check (char_length(status) <= 32),
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  sanitized_metadata jsonb not null default '{}'::jsonb
    check (jsonb_typeof(sanitized_metadata) = 'object' and pg_column_size(sanitized_metadata) < 2048)
);
create unique index command_audit_command_uidx on public.command_audit (command_id);
create index command_audit_device_created_idx on public.command_audit (device_id, created_at desc);

-- ---------------------------------------------------------------------------
-- security_events
-- ---------------------------------------------------------------------------
create table public.security_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users (id) on delete cascade,
  device_id uuid references public.devices (id) on delete cascade,
  event_type text not null check (char_length(event_type) <= 64),
  severity text not null check (severity in ('info', 'warning', 'critical')),
  sanitized_metadata jsonb not null default '{}'::jsonb
    check (jsonb_typeof(sanitized_metadata) = 'object' and pg_column_size(sanitized_metadata) < 2048),
  created_at timestamptz not null default now()
);
create index security_events_user_created_idx on public.security_events (user_id, created_at desc);

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.devices enable row level security;
alter table public.controllers enable row level security;
alter table public.device_keys enable row level security;
alter table public.device_enrollments enable row level security;
alter table public.pairing_challenges enable row level security;
alter table public.device_pairings enable row level security;
alter table public.device_capabilities enable row level security;
alter table public.command_audit enable row level security;
alter table public.security_events enable row level security;

-- Clients only get what policies below allow; revoke broad defaults first.
revoke all on all tables in schema public from anon, authenticated;

grant select, update (display_name, updated_at) on public.profiles to authenticated;
create policy profiles_own_select on public.profiles for select to authenticated
  using (id = (select auth.uid()));
create policy profiles_own_update on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

grant select, update (name) on public.devices to authenticated;
create policy devices_own_select on public.devices for select to authenticated
  using (user_id = (select auth.uid()));
create policy devices_own_rename on public.devices for update to authenticated
  using (user_id = (select auth.uid()) and revoked_at is null)
  with check (user_id = (select auth.uid()));

grant select, update (name) on public.controllers to authenticated;
create policy controllers_own_select on public.controllers for select to authenticated
  using (user_id = (select auth.uid()));
create policy controllers_own_rename on public.controllers for update to authenticated
  using (user_id = (select auth.uid()) and revoked_at is null)
  with check (user_id = (select auth.uid()));

grant select on public.device_keys to authenticated;
create policy device_keys_own_select on public.device_keys for select to authenticated
  using (
    exists (select 1 from public.devices d where d.id = device_id and d.user_id = (select auth.uid()))
    or exists (select 1 from public.controllers c where c.id = controller_id and c.user_id = (select auth.uid()))
  );

grant select on public.device_pairings to authenticated;
create policy device_pairings_own_select on public.device_pairings for select to authenticated
  using (exists (select 1 from public.devices d where d.id = device_id and d.user_id = (select auth.uid())));

grant select on public.device_capabilities to authenticated;
create policy device_capabilities_own_select on public.device_capabilities for select to authenticated
  using (exists (select 1 from public.devices d where d.id = device_id and d.user_id = (select auth.uid())));

grant select on public.command_audit to authenticated;
create policy command_audit_own_select on public.command_audit for select to authenticated
  using (exists (select 1 from public.devices d where d.id = device_id and d.user_id = (select auth.uid())));

grant select on public.security_events to authenticated;
create policy security_events_own_select on public.security_events for select to authenticated
  using (user_id = (select auth.uid()));

-- device_enrollments and pairing_challenges: intentionally no grants/policies for clients.

-- ---------------------------------------------------------------------------
-- New users get a profile row.
-- ---------------------------------------------------------------------------
create function public.handle_new_user() returns trigger
  language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id) values (new.id) on conflict do nothing;
  return new;
end;
$$;
revoke execute on function public.handle_new_user() from public, anon, authenticated;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- Retention: expired pairing/enrollment rows and old low-risk audit rows.
-- Run daily (Supabase pg_cron or a Vercel cron hitting a service route).
-- ---------------------------------------------------------------------------
create function public.purge_expired(audit_retention interval default interval '90 days')
  returns void language sql security definer set search_path = '' as $$
  delete from public.device_enrollments where expires_at < now() - interval '1 day';
  delete from public.pairing_challenges where expires_at < now() - interval '1 day';
  delete from public.command_audit where created_at < now() - audit_retention;
$$;
revoke execute on function public.purge_expired(interval) from public, anon, authenticated;
