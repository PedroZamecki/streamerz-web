begin;

create extension if not exists pgtap with schema extensions;
select plan(10);

insert into auth.users (id, email)
values
  ('ac100000-0000-4000-8000-000000000001', 'pack-owner@streamerz.test'),
  ('ac100000-0000-4000-8000-000000000002', 'pack-grantee@streamerz.test'),
  ('ac100000-0000-4000-8000-000000000003', 'pack-stranger@streamerz.test');

insert into private.desktop_devices (id, owner_id, device_name, platform, app_version, pairing_fingerprint)
values
  ('ac200000-0000-4000-8000-000000000001', 'ac100000-0000-4000-8000-000000000001', 'Owner Rig', 'linux', '1.11.0', 'tap-owner'),
  ('ac200000-0000-4000-8000-000000000002', 'ac100000-0000-4000-8000-000000000002', 'Grantee Rig', 'windows', '1.11.0', 'tap-grantee'),
  ('ac200000-0000-4000-8000-000000000003', 'ac100000-0000-4000-8000-000000000003', 'Stranger Rig', 'linux', '1.11.0', 'tap-stranger');

insert into private.desktop_sessions (device_id, access_digest, access_expires_at, refresh_digest, refresh_expires_at)
values
  ('ac200000-0000-4000-8000-000000000001', repeat('a',64), now() + interval '1 hour', repeat('1',64), now() + interval '1 day'),
  ('ac200000-0000-4000-8000-000000000002', repeat('b',64), now() + interval '1 hour', repeat('2',64), now() + interval '1 day'),
  ('ac200000-0000-4000-8000-000000000003', repeat('c',64), now() + interval '1 hour', repeat('3',64), now() + interval '1 day');

insert into private.marketplace_listings
  (id, slug, owner_id, title, summary, category, template_kind, price_cents, version, status)
values
  ('ac300000-0000-4000-8000-000000000001', 'tap-protected-pack', 'ac100000-0000-4000-8000-000000000001',
   'Pilot Break Screen', 'An overlay for stream breaks.', 'screens', 'pack', 500, '1.0.0', 'unlisted');

insert into private.marketplace_pack_releases
  (listing_id, version, manifest_sha256, archive_sha256, archive_size_bytes, min_desktop_version)
values ('ac300000-0000-4000-8000-000000000001', '1.0.0', repeat('0',64), repeat('1',64), 123, '1.11.0');

insert into private.listing_grants (listing_id, owner_id, recipient_id, grant_type)
values ('ac300000-0000-4000-8000-000000000001', 'ac100000-0000-4000-8000-000000000001',
        'ac100000-0000-4000-8000-000000000002', 'creator_grant');

set local role anon;
select throws_ok(
  $$select public.desktop_list_packs(repeat('b',64))$$,
  '42501', null, 'anon cannot list protected packs'
);

reset role;
set local role authenticated;
select throws_ok(
  $$select public.desktop_get_pack(repeat('b',64), 'ac300000-0000-4000-8000-000000000001')$$,
  '42501', null, 'browser tokens cannot call the pack delivery RPC'
);
select throws_ok(
  $$select * from private.marketplace_pack_releases$$,
  '42501', null, 'authenticated cannot read private release metadata'
);

reset role;
set local role service_role;
select is(
  public.desktop_list_packs(repeat('c',64)),
  '[]'::jsonb, 'an active session without a grant sees no packs'
);
select is(
  public.desktop_get_pack(repeat('c',64), 'ac300000-0000-4000-8000-000000000001'),
  null::jsonb, 'a known listing ID cannot bypass the grant check'
);
select is(
  (public.desktop_list_packs(repeat('b',64))->0)->>'title',
  'Pilot Break Screen', 'the granted account can list the protected pack'
);
select is(
  (public.desktop_get_pack(repeat('b',64), 'ac300000-0000-4000-8000-000000000001'))->>'manifest_sha256',
  repeat('0',64), 'the granted account can retrieve the reviewed release'
);

reset role;
update private.marketplace_pack_download_limits set requests = 30
where owner_id = 'ac100000-0000-4000-8000-000000000002';
set local role service_role;
select is(
  public.desktop_get_pack(repeat('b',64), 'ac300000-0000-4000-8000-000000000001'),
  '{"rate_limited":true}'::jsonb, 'the account download limit blocks repeated reads'
);

reset role;
update private.desktop_devices set revoked_at = now() where id = 'ac200000-0000-4000-8000-000000000002';
set local role service_role;
select is(
  public.desktop_get_pack(repeat('b',64), 'ac300000-0000-4000-8000-000000000001'),
  null::jsonb, 'a revoked device cannot retrieve a previously authorized release'
);

reset role;
update private.marketplace_pack_releases set withdrawn_at = now() where listing_id = 'ac300000-0000-4000-8000-000000000001';
set local role service_role;
select is(
  public.desktop_list_packs(repeat('a',64)),
  '[]'::jsonb, 'the owner cannot list a withdrawn release'
);

reset role;
select * from finish();
rollback;
