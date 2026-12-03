-- Fixed-window rate limit counters used by Nitro routes (service role only).
create table public.rate_limits (
  key text primary key check (char_length(key) <= 200),
  window_start timestamptz not null,
  count integer not null check (count >= 0)
);
alter table public.rate_limits enable row level security;
revoke all on public.rate_limits from anon, authenticated;

create or replace function public.purge_expired(audit_retention interval default interval '90 days')
  returns void language sql security definer set search_path = '' as $$
  delete from public.device_enrollments where expires_at < now() - interval '1 day';
  delete from public.pairing_challenges where expires_at < now() - interval '1 day';
  delete from public.command_audit where created_at < now() - audit_retention;
  delete from public.rate_limits where window_start < now() - interval '1 day';
$$;
revoke execute on function public.purge_expired(interval) from public, anon, authenticated;
