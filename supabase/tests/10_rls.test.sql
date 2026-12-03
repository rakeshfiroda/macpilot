-- RLS tests: cross-account access must be rejected. Any failure raises and aborts.
\set ON_ERROR_STOP on
set client_min_messages = warning;

create or replace function pg_temp.as_user(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(uid::text, ''), false);
  execute 'set role ' || case when uid is null then 'anon' else 'authenticated' end;
end $$;

create or replace function pg_temp.expect_count(q text, expected int, label text) returns void language plpgsql as $$
declare n int;
begin
  execute 'select count(*) from (' || q || ') s' into n;
  if n <> expected then raise exception 'FAIL %: expected % rows, got %', label, expected, n; end if;
  raise notice 'ok  %', label;
end $$;

create or replace function pg_temp.expect_denied(q text, label text) returns void language plpgsql as $$
declare n int;
begin
  begin
    execute q;
    get diagnostics n = row_count;
    if n > 0 then raise exception 'FAIL %: statement affected % rows', label, n; end if;
  exception when insufficient_privilege then null;
           when others then
             if sqlerrm like 'FAIL%' then raise; end if;
  end;
  raise notice 'ok  % (denied)', label;
end $$;

-- Fixtures (as superuser)
insert into auth.users (id, email) values
  ('aaaaaaaa-0000-4000-8000-000000000001', 'alice@example.test'),
  ('bbbbbbbb-0000-4000-8000-000000000002', 'bob@example.test');
insert into public.devices (id, user_id, name) values
  ('d0000000-0000-4000-8000-0000000000a1', 'aaaaaaaa-0000-4000-8000-000000000001', 'Alice MacBook'),
  ('d0000000-0000-4000-8000-0000000000b1', 'bbbbbbbb-0000-4000-8000-000000000002', 'Bob iMac');
insert into public.controllers (id, user_id, name) values
  ('c0000000-0000-4000-8000-0000000000a1', 'aaaaaaaa-0000-4000-8000-000000000001', 'Alice iPhone'),
  ('c0000000-0000-4000-8000-0000000000b1', 'bbbbbbbb-0000-4000-8000-000000000002', 'Bob Pixel');
insert into public.device_keys (device_id, public_key) values
  ('d0000000-0000-4000-8000-0000000000a1', 'B' || repeat('A', 86)),
  ('d0000000-0000-4000-8000-0000000000b1', 'B' || repeat('C', 86));
insert into public.device_pairings (device_id, controller_id) values
  ('d0000000-0000-4000-8000-0000000000a1', 'c0000000-0000-4000-8000-0000000000a1'),
  ('d0000000-0000-4000-8000-0000000000b1', 'c0000000-0000-4000-8000-0000000000b1');
insert into public.command_audit (command_id, device_id, command_type, risk_level, status) values
  (gen_random_uuid(), 'd0000000-0000-4000-8000-0000000000a1', 'system.lock', 'moderate', 'succeeded'),
  (gen_random_uuid(), 'd0000000-0000-4000-8000-0000000000b1', 'system.lock', 'moderate', 'succeeded');
insert into public.pairing_challenges (device_id, challenge_hash, expires_at) values
  ('d0000000-0000-4000-8000-0000000000a1', digest('secret', 'sha256'), now() + interval '2 minutes');
insert into public.device_enrollments (user_code_hash, poll_secret_hash, public_key, name, expires_at) values
  (digest('ABCD1234', 'sha256'), digest('poll', 'sha256'), 'B' || repeat('D', 86), 'New Mac', now() + interval '10 minutes');

do $$ begin
  -- profiles created by trigger
  if (select count(*) from public.profiles) <> 2 then raise exception 'FAIL profile trigger'; end if;
end $$;

-- Alice sees only her rows
select pg_temp.as_user('aaaaaaaa-0000-4000-8000-000000000001');
select pg_temp.expect_count('select * from public.devices', 1, 'alice sees one device');
select pg_temp.expect_count($q$select * from public.devices where name = 'Bob iMac'$q$, 0, 'alice cannot see bob device');
select pg_temp.expect_count('select * from public.controllers', 1, 'alice sees one controller');
select pg_temp.expect_count('select * from public.device_keys', 1, 'alice sees only her device key');
select pg_temp.expect_count('select * from public.device_pairings', 1, 'alice sees one pairing');
select pg_temp.expect_count('select * from public.command_audit', 1, 'alice sees her audit only');
select pg_temp.expect_count('select * from public.profiles', 1, 'alice sees own profile');

-- Alice cannot write anything security-relevant
select pg_temp.expect_denied($q$update public.devices set name = 'pwned' where name = 'Bob iMac'$q$, 'rename bob device');
select pg_temp.expect_denied($q$update public.devices set user_id = 'aaaaaaaa-0000-4000-8000-000000000001' where name = 'Bob iMac'$q$, 'steal bob device');
select pg_temp.expect_denied($q$update public.devices set revoked_at = null$q$, 'unrevoke via update');
select pg_temp.expect_denied($q$insert into public.devices (user_id, name) values ('aaaaaaaa-0000-4000-8000-000000000001', 'x')$q$, 'insert device directly');
select pg_temp.expect_denied($q$insert into public.device_keys (controller_id, public_key) values ('c0000000-0000-4000-8000-0000000000a1', 'B' || repeat('Z', 86))$q$, 'insert key directly');
select pg_temp.expect_denied($q$insert into public.device_pairings (device_id, controller_id) values ('d0000000-0000-4000-8000-0000000000b1', 'c0000000-0000-4000-8000-0000000000a1')$q$, 'pair with bob device');
select pg_temp.expect_denied($q$delete from public.command_audit$q$, 'delete audit');
select pg_temp.expect_denied($q$select * from public.pairing_challenges$q$, 'read pairing challenges');
select pg_temp.expect_denied($q$select * from public.device_enrollments$q$, 'read enrollments');
select pg_temp.expect_denied($q$update public.controllers set revoked_at = null$q$, 'unrevoke controller');

-- Allowed narrow update
update public.devices set name = 'Alice Air' where id = 'd0000000-0000-4000-8000-0000000000a1';
select pg_temp.expect_count($q$select * from public.devices where name = 'Alice Air'$q$, 1, 'alice renames own device');

-- Anonymous sees nothing
reset role;
select pg_temp.as_user(null);
select pg_temp.expect_denied('select * from public.devices', 'anon reads devices');
select pg_temp.expect_denied('select * from public.profiles', 'anon reads profiles');

-- Bob is symmetric
reset role;
select pg_temp.as_user('bbbbbbbb-0000-4000-8000-000000000002');
select pg_temp.expect_count('select * from public.devices', 1, 'bob sees one device');
select pg_temp.expect_count($q$select * from public.devices where name = 'Alice Air'$q$, 0, 'bob cannot see alice device');

-- Constraints (as superuser)
reset role;
do $$ begin
  begin
    insert into public.device_keys (device_id, controller_id, public_key)
      values ('d0000000-0000-4000-8000-0000000000a1', 'c0000000-0000-4000-8000-0000000000a1', 'B' || repeat('Q', 86));
    raise exception 'FAIL key with two owners accepted';
  exception when check_violation then raise notice 'ok  key needs exactly one owner';
  end;
  begin
    insert into public.device_keys (device_id, public_key) values ('d0000000-0000-4000-8000-0000000000a1', 'not-a-key');
    raise exception 'FAIL malformed key accepted';
  exception when check_violation then raise notice 'ok  malformed public key rejected';
  end;
  begin
    insert into public.device_pairings (device_id, controller_id) values
      ('d0000000-0000-4000-8000-0000000000a1', 'c0000000-0000-4000-8000-0000000000a1');
    raise exception 'FAIL duplicate active pairing accepted';
  exception when unique_violation then raise notice 'ok  duplicate active pairing rejected';
  end;
end $$;

select 'ALL RLS TESTS PASSED' as result;
