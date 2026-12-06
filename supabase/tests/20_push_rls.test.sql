-- RLS tests for push_subscriptions: owners read only their own settings columns; nobody else.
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

reset role;
insert into auth.users (id, email) values
  ('aaaaaaaa-0000-4000-8000-0000000000f1', 'carol@example.test'),
  ('bbbbbbbb-0000-4000-8000-0000000000f2', 'dave@example.test');
insert into public.push_subscriptions (user_id, endpoint, p256dh, auth) values
  ('aaaaaaaa-0000-4000-8000-0000000000f1', 'https://push.example.test/carol',
   repeat('A', 87), repeat('B', 22)),
  ('bbbbbbbb-0000-4000-8000-0000000000f2', 'https://push.example.test/dave',
   repeat('A', 87), repeat('B', 22));

select pg_temp.as_user('aaaaaaaa-0000-4000-8000-0000000000f1');
select pg_temp.expect_count('select id, categories from public.push_subscriptions', 1, 'owner sees own subscription only');
select pg_temp.expect_denied('select endpoint from public.push_subscriptions', 'owner cannot read delivery endpoint');
select pg_temp.expect_denied('select auth from public.push_subscriptions', 'owner cannot read push secret');
select pg_temp.expect_denied($q$insert into public.push_subscriptions (user_id, endpoint, p256dh, auth)
  values ('aaaaaaaa-0000-4000-8000-0000000000f1', 'https://x.test/y', repeat('A', 87), repeat('B', 22))$q$, 'client insert');
select pg_temp.expect_denied($q$update public.push_subscriptions set categories = array['battery']$q$, 'client update');
select pg_temp.expect_denied($q$delete from public.push_subscriptions$q$, 'client delete');

select pg_temp.as_user(null);
select pg_temp.expect_denied('select id from public.push_subscriptions', 'anon read');

reset role;
-- Only https endpoints and known categories.
do $$ begin
  begin
    insert into public.push_subscriptions (user_id, endpoint, p256dh, auth)
      values ('aaaaaaaa-0000-4000-8000-0000000000f1', 'http://insecure.test/x', repeat('A', 87), repeat('B', 22));
    raise exception 'FAIL http endpoint accepted';
  exception when check_violation then raise notice 'ok  http endpoint rejected';
  end;
  begin
    insert into public.push_subscriptions (user_id, endpoint, p256dh, auth, categories)
      values ('aaaaaaaa-0000-4000-8000-0000000000f1', 'https://x.test/z', repeat('A', 87), repeat('B', 22), array['spam']);
    raise exception 'FAIL unknown category accepted';
  exception when check_violation then raise notice 'ok  unknown category rejected';
  end;
end $$;
