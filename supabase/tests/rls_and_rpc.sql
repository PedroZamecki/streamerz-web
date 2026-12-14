-- Real PostgreSQL 17 pgTAP suite run by `npx supabase test db`.
begin;

create extension if not exists pgtap with schema extensions;
select plan(35);

-- Ensure dedicated test users exist inside this rolled-back transaction.
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at, confirmation_token, email_change, email_change_token_new, recovery_token)
values
  ('00000000-0000-0000-0000-000000000000', 'd0000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'tap-alice@streamerz.test', '', now(), '{}'::jsonb, '{}'::jsonb, now(), now(), '', '', '', ''),
  ('00000000-0000-0000-0000-000000000000', 'd0000000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'tap-bob@streamerz.test', '', now(), '{}'::jsonb, '{}'::jsonb, now(), now(), '', '', '', ''),
  ('00000000-0000-0000-8000-000000000000', 'd0000000-0000-4000-8000-000000000003', 'authenticated', 'authenticated', 'tap-carol@streamerz.test', '', now(), '{}'::jsonb, '{}'::jsonb, now(), now(), '', '', '', '')
on conflict (id) do nothing;

-- 1-3. Anon permissions and private vault lock
set local role anon;
select set_config('request.jwt.claim.sub', '', true);

select throws_ok(
  $$select public.get_profile()$$,
  '42501',
  null,
  'anon cannot call get_profile'
);

select throws_ok(
  $$select * from private.profiles$$,
  '42501',
  null,
  'anon cannot read private.profiles'
);

select throws_ok(
  $$select * from private.oauth_credentials$$,
  '42501',
  null,
  'anon cannot read private.oauth_credentials'
);

-- 4-8. Authenticated Alice creates profile, design, free & paid listings; credential vault stays locked
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub', 'd0000000-0000-4000-8000-000000000001', true);

select throws_ok(
  $$select * from private.oauth_credentials$$,
  '42501',
  null,
  'authenticated users have zero access to private.oauth_credentials'
);

select is(
  (public.upsert_profile('tap_alice', 'TAP Alice', 'Creator', true))->>'handle',
  'tap_alice',
  'alice can create her profile'
);

select is(
  public.save_design('d1000000-0000-4000-8000-000000000001', 'clock', 'TAP Clock', '{"color":"#22d3ee"}'::jsonb),
  true,
  'alice can save a Studio design'
);

select is(
  public.publish_listing(
    'd2000000-0000-4000-8000-000000000001', 'tap-free-clock', 'TAP Free Clock',
    'Free clock overlay tested directly in PostgreSQL 17.', 'clocks',
    array['local'], array['settings'], 0, 'USD', 'clock', '{"color":"#22d3ee"}'::jsonb, '1.0.0', 'published'
  ),
  true,
  'alice publishes a free listing'
);

select is(
  public.publish_listing(
    'd2000000-0000-4000-8000-000000000002', 'tap-paid-goal', 'TAP Paid Goal',
    'Paid goal overlay whose config must stay masked until granted.', 'goals',
    array['twitch'], array['alerts'], 1500, 'USD', 'goal', '{"secret_layout":true}'::jsonb, '1.0.0', 'published'
  ),
  true,
  'alice publishes a paid listing'
);

-- 9-12. Anon & Bob see masked paid config and cannot self-claim paid listing
reset role;
set local role anon;
select set_config('request.jwt.claim.sub', '', true);

select is(
  (
    select elem->'config'
    from jsonb_array_elements(public.browse_marketplace(null, null, 'tap paid goal')) elem
    where elem->>'id' = 'd2000000-0000-4000-8000-000000000002'
  ),
  '{}'::jsonb,
  'anon receives empty config for paid listings'
);

reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub', 'd0000000-0000-4000-8000-000000000002', true);

select is(
  (public.upsert_profile('tap_bob', 'TAP Bob', '', false))->>'handle',
  'tap_bob',
  'bob can create his profile'
);

select is(
  (public.claim_free_listing('d2000000-0000-4000-8000-000000000002'))->>'reason',
  'payment_required',
  'bob cannot self-claim a paid listing'
);

select throws_ok(
  $$insert into private.listing_grants (listing_id, owner_id, recipient_id, grant_type)
    values ('d2000000-0000-4000-8000-000000000002', 'd0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000002', 'free_claim')$$,
  '42501',
  null,
  'RLS blocks direct insert into listing_grants for paid listings'
);

-- 13-15. Alice grants Bob access by handle; Bob receives config and Carol stays isolated
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub', 'd0000000-0000-4000-8000-000000000001', true);

select is(
  (public.grant_listing_access('d2000000-0000-4000-8000-000000000002', '@tap_bob', true))->>'ok',
  'true',
  'alice grants bob access to paid listing by handle'
);

select is(
  (public.set_design_grant('d1000000-0000-4000-8000-000000000001', '@tap_bob', true))->>'ok',
  'true',
  'alice grants bob access to private design by handle'
);

reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub', 'd0000000-0000-4000-8000-000000000002', true);

select is(
  (
    select elem->'config'
    from jsonb_array_elements(public.browse_marketplace(null, null, 'tap paid goal')) elem
    where elem->>'id' = 'd2000000-0000-4000-8000-000000000002'
  ),
  '{"secret_layout":true}'::jsonb,
  'granted recipient receives full config for paid listing'
);

-- 16. Carol sees zero private designs
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub', 'd0000000-0000-4000-8000-000000000003', true);

select is(
  jsonb_array_length(public.list_designs()),
  0,
  'carol cannot see designs not shared with her'
);

-- 17. Account deletion cascades owned records
reset role;
delete from auth.users where id = 'd0000000-0000-4000-8000-000000000001';

select is(
  (select count(*)::int from private.overlay_designs where owner_id = 'd0000000-0000-4000-8000-000000000001'),
  0,
  'deleting auth user cascades owned designs'
);

-- 18-28. Online setup backups: private tables, desktop-only RPC, service-role plans
reset role;
insert into private.desktop_devices (id, owner_id, device_name, platform, app_version, pairing_fingerprint)
values ('d5000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000002', 'Tap rig', 'linux', '1.15.0', 'test-tap-setup');
insert into private.desktop_sessions (device_id, access_digest, access_expires_at, refresh_digest, refresh_expires_at)
values ('d5000000-0000-4000-8000-000000000001', repeat('e', 64), now() + interval '1 hour', repeat('f', 64), now() + interval '1 day');

select is(
  (select count(*)::int from pg_class where relnamespace = 'private'::regnamespace
    and relname in ('setup_accounts', 'setup_plans', 'setup_parts', 'setup_snapshots') and relrowsecurity),
  4,
  'setup backup tables use RLS'
);

select ok(
  not has_function_privilege('authenticated', 'public.desktop_setup(text,text,jsonb)', 'execute')
    and not has_function_privilege('anon', 'public.desktop_setup(text,text,jsonb)', 'execute')
    and not has_function_privilege('authenticated', 'public.grant_setup_plan(uuid,text,timestamptz)', 'execute'),
  'browsers cannot call the setup RPCs'
);

select ok(
  not has_table_privilege('authenticated', 'private.setup_plans', 'insert')
    and not has_table_privilege('authenticated', 'private.setup_plans', 'update')
    and has_table_privilege('service_role', 'private.setup_plans', 'update'),
  'only the service role writes plans'
);

set local role service_role;
select is(public.desktop_setup(repeat('0', 64), 'quota', '{}')->>'error', 'access_denied',
  'no setup without a desktop session');

select is(public.desktop_setup(repeat('e', 64), 'quota', '{}')->>'plan', 'free', 'accounts start free');

select is(
  public.desktop_setup(repeat('e', 64), 'reserve', jsonb_build_object('hash', repeat('a', 64), 'bytes', 5000001))->>'error',
  'quota_exceeded',
  'free accounts hold 5 MB'
);

select is(
  public.desktop_setup(repeat('e', 64), 'save', jsonb_build_object('label', '', 'made', 1, 'kinds', '["media"]'::jsonb,
    'manifest', repeat('A', 40), 'parts', jsonb_build_array(repeat('a', 64))))->>'error',
  'media_not_in_plan',
  'free accounts cannot store media'
);

reset role;
insert into private.setup_parts(owner_id, hash, bytes, state, touched)
values ('d0000000-0000-4000-8000-000000000002', repeat('f',64), 5000000, 'writing', now() - interval '2 days');
set local role service_role;
select is(public.desktop_setup(repeat('e',64), 'quota', '{}')->>'usedBytes', '0',
  'checking quota frees bytes from a stalled upload even without a snapshot');

select is(public.grant_setup_plan('d0000000-0000-4000-8000-000000000002', 'plus300', null)->>'maxSnapshots', '10',
  'the service role grants a plan');

reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub', 'd0000000-0000-4000-8000-000000000002', true);
select is((select plan from private.setup_plans), 'plus300', 'owners read their own plan');

select set_config('request.jwt.claim.sub', 'd0000000-0000-4000-8000-000000000003', true);
select is((select count(*)::int from private.setup_accounts), 0, 'others see no setup rows');

-- 29-35. Account features: granted by the service role, read by their owner, sent to the desktop
reset role;
select is(
  (select relrowsecurity from pg_class where oid = 'private.account_features'::regclass),
  true,
  'account features use RLS'
);

select ok(
  not has_function_privilege('authenticated', 'public.grant_account_feature(text,text,text)', 'execute')
    and not has_function_privilege('anon', 'public.grant_account_feature(text,text,text)', 'execute')
    and not has_function_privilege('authenticated', 'public.revoke_account_feature(text,text)', 'execute')
    and not has_function_privilege('authenticated', 'public.list_account_features(text,text)', 'execute')
    and not has_table_privilege('authenticated', 'private.account_features', 'insert')
    and not has_table_privilege('anon', 'private.account_features', 'select'),
  'browsers cannot grant or list features'
);

set local role service_role;
select is(public.desktop_session_account(repeat('e', 64))->'features', '[]'::jsonb, 'accounts start without features');

select is(
  public.grant_account_feature('TAP-BOB@streamerz.test', 'kick_follows', 'tap')->'features',
  '["kick_follows"]'::jsonb,
  'the service role grants a feature by email'
);

select is(public.desktop_session_account(repeat('e', 64))->'features', '["kick_follows"]'::jsonb,
  'the desktop session carries its features');

reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub', 'd0000000-0000-4000-8000-000000000003', true);
select is((select count(*)::int from private.account_features), 0, 'others see no features');

select set_config('request.jwt.claim.sub', 'd0000000-0000-4000-8000-000000000002', true);
select is((select feature from private.account_features), 'kick_follows', 'owners read their own features');

reset role;
select * from finish();
rollback;
