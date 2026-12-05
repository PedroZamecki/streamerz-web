begin;

create extension if not exists pgtap with schema extensions;
select plan(13);

insert into auth.users (instance_id, id, aud, role, email)
values ('00000000-0000-0000-0000-000000000000',
  'de000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'tap-desktop@streamerz.test')
on conflict (id) do nothing;

set local role anon;
select throws_ok(
  $$select public.desktop_pair_details('de000000-0000-4000-8000-000000000002')$$,
  '42501', null, 'anonymous callers cannot look up pairing requests'
);

reset role;
set local role authenticated;
select throws_ok(
  $$select public.desktop_session_account(repeat('a', 64))$$,
  '42501', null, 'web tokens cannot call service-only desktop RPCs'
);
select throws_ok(
  $$select access_digest from private.desktop_sessions$$,
  '42501', null, 'web tokens cannot see stored credential digests'
);

reset role;
set local role service_role;
select is(
  public.desktop_pair_start('de000000-0000-4000-8000-000000000002', 'TAP Linux', 'linux', '1.11.0',
    'http://127.0.0.1:12340/callback', repeat('s', 43), repeat('q', 43), '123456', repeat('a', 64)),
  true, 'service role can start pairing'
);
select is(
  (public.desktop_pair_details('de000000-0000-4000-8000-000000000002'))->>'verification_phrase',
  '123456', 'pending request shows matching code'
);
select is(
  (public.desktop_pair_decide('de000000-0000-4000-8000-000000000002',
    'de000000-0000-4000-8000-000000000001', repeat('b', 64)))->>'state',
  repeat('s', 43), 'approval records account and yields fixed callback state'
);
select is(
  (public.desktop_pair_exchange(repeat('b', 64), repeat('z', 43), 'http://127.0.0.1:12340/callback',
    'de000000-0000-4000-8000-000000000003', repeat('c', 64), repeat('d', 64)))->>'reason',
  'invalid_grant', 'mismatched challenge cannot consume code'
);
select is(
  (public.desktop_pair_exchange(repeat('b', 64), repeat('q', 43), 'http://127.0.0.1:12340/callback',
    'de000000-0000-4000-8000-000000000003', repeat('c', 64), repeat('d', 64)))->>'ok',
  'true', 'correct challenge exchanges the code'
);
select is(
  (public.desktop_pair_exchange(repeat('b', 64), repeat('q', 43), 'http://127.0.0.1:12340/callback',
    'de000000-0000-4000-8000-000000000003', repeat('c', 64), repeat('d', 64)))->>'reason',
  'invalid_grant', 'the approved code can only be used once'
);
select is(
  (public.desktop_session_account(repeat('c', 64)))->>'account_id',
  'de000000-0000-4000-8000-000000000001', 'session owner is the approving user'
);
select is(
  (public.desktop_session_refresh(repeat('d', 64), repeat('e', 64), repeat('f', 64)))->>'ok',
  'true', 'refresh rotates the credentials'
);
select is(
  (public.desktop_session_refresh(repeat('d', 64), repeat('1', 64), repeat('2', 64)))->>'reason',
  'invalid_grant', 'reusing a rotated refresh is refused'
);
select is(
  public.desktop_session_account(repeat('e', 64)),
  null::jsonb, 'refresh reuse invalidates the active device session'
);
reset role;

select * from finish();
rollback;
