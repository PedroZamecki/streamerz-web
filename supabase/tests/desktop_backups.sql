begin;
create extension if not exists pgtap with schema extensions;
select plan(8);

insert into auth.users (id, email) values
  ('e0000000-0000-4000-8000-000000000001', 'portable-a@streamerz.test'),
  ('e0000000-0000-4000-8000-000000000002', 'portable-b@streamerz.test');
insert into private.desktop_devices (id, owner_id, device_name, platform, app_version, pairing_fingerprint) values
  ('e1000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-000000000001', 'A', 'linux', '1.11.0', 'fixture-a'),
  ('e1000000-0000-4000-8000-000000000002', 'e0000000-0000-4000-8000-000000000002', 'B', 'windows', '1.11.0', 'fixture-b');
insert into private.desktop_sessions (device_id, access_digest, access_expires_at, refresh_digest, refresh_expires_at) values
  ('e1000000-0000-4000-8000-000000000001', repeat('a', 64), now() + interval '1h', repeat('c', 64), now() + interval '1d'),
  ('e1000000-0000-4000-8000-000000000002', repeat('b', 64), now() + interval '1h', repeat('d', 64), now() + interval '1d');

set local role authenticated;
select set_config('request.jwt.claim.sub', 'e0000000-0000-4000-8000-000000000001', true);
select throws_ok($$select public.desktop_list_backups(repeat('a', 64))$$, '42501', null,
  'browser users cannot call device backups directly');
select is((public.save_backup(gen_random_uuid(), 'Unsafe', '1.11.0', 1, 1, repeat('a',64), '{}',
  '{"outer":[{"password":"opaque"}]}'))->>'reason', 'secret_field_blocked', 'Postgres blocks secrets on legacy direct RPC');
select is((public.save_backup(gen_random_uuid(), 'Size', '1.11.0', 1, 1, repeat('a',64), '{}',
  jsonb_build_object('notes', repeat('é', 50000))))->>'reason', 'backup_too_large', 'Postgres enforces actual UTF-8 size');
reset role;

set local role service_role;
select is((public.desktop_save_backup(repeat('a', 64), 'e2000000-0000-4000-8000-000000000001',
  'Preferences', '1.11.0', 1, '{"theme":"light","theme":"dark","locale":"","animations":true}'))->>'reason',
  'invalid_snapshot', 'duplicate fields rejected');
select is((public.desktop_save_backup(repeat('a', 64), 'e2000000-0000-4000-8000-000000000001',
  'Preferences', '1.11.0', 1, '{ "theme":"dark", "locale":"", "animations":true }'))->>'created', 'true',
  'device saves a portable snapshot');
select is((public.desktop_save_backup(repeat('a', 64), 'e2000000-0000-4000-8000-000000000001',
  'Preferences', '1.11.0', 1, '{ "theme":"dark", "locale":"", "animations":true }'))->>'created', 'false',
  'retry reuses the snapshot');
select is(public.desktop_list_backups(repeat('b', 64)), '[]'::jsonb, 'another signed-in device cannot list the snapshot');
reset role;
update private.desktop_devices set revoked_at = now() where id = 'e1000000-0000-4000-8000-000000000001';
set local role service_role;
select is(public.desktop_list_backups(repeat('a', 64)), '[]'::jsonb, 'a revoked device cannot list the snapshot');
reset role;
select * from finish();
rollback;
