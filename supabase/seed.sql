-- Local development seed for `npx supabase db reset`.
-- Creates real GoTrue-compatible accounts so email OTP works via Mailpit (http://127.0.0.1:54324).
-- Never applied automatically to hosted production by `supabase db push`.

do $$
declare
  alice uuid := 'a0000000-0000-4000-8000-000000000001';
  bob uuid := 'b0000000-0000-4000-8000-000000000002';
  studio uuid := 'c0000000-0000-4000-8000-000000000003';
begin
  insert into auth.users (
    instance_id, id, aud, role, email, encrypted_password,
    email_confirmed_at, recovery_sent_at, last_sign_in_at,
    raw_app_meta_data, raw_user_meta_data,
    created_at, updated_at,
    confirmation_token, email_change, email_change_token_new, recovery_token
  )
  values
    (
      '00000000-0000-0000-0000-000000000000', alice, 'authenticated', 'authenticated',
      'alice@streamerz.local', '', now(), null, now(),
      '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb,
      now(), now(), '', '', '', ''
    ),
    (
      '00000000-0000-0000-0000-000000000000', bob, 'authenticated', 'authenticated',
      'bob@streamerz.local', '', now(), null, now(),
      '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb,
      now(), now(), '', '', '', ''
    ),
    (
      '00000000-0000-0000-0000-000000000000', studio, 'authenticated', 'authenticated',
      'studio@streamerz.local', '', now(), null, now(),
      '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb,
      now(), now(), '', '', '', ''
    )
  on conflict (id) do nothing;

  insert into auth.identities (
    id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at
  )
  values
    (alice, alice, jsonb_build_object('sub', alice::text, 'email', 'alice@streamerz.local'), 'email', alice::text, now(), now(), now()),
    (bob, bob, jsonb_build_object('sub', bob::text, 'email', 'bob@streamerz.local'), 'email', bob::text, now(), now(), now()),
    (studio, studio, jsonb_build_object('sub', studio::text, 'email', 'studio@streamerz.local'), 'email', studio::text, now(), now(), now())
  on conflict do nothing;

  insert into private.profiles (user_id, handle, display_name, bio, creator_enabled)
  values
    (alice, 'alice_fx', 'Alice FX', 'Building glass OBS overlays and Twitch subathon tools.', true),
    (bob, 'bob_live', 'Bob Live', 'Variety streamer running Streamerz on Linux + OBS.', false),
    (studio, 'studio_labs', 'Studio Labs', 'Audio-reactive music widgets and broadcast screens for OBS.', true)
  on conflict (user_id) do nothing;

  insert into private.marketplace_listings (
    id, slug, owner_id, title, summary, category, platforms, permissions,
    price_cents, currency, template_kind, config, version, status, install_count
  )
  values
    (
      '90000000-0000-4000-8000-000000000001', 'liquid-glass-clock', alice,
      'Liquid Glass Stream Clock',
      'Frosted translucent 24h/12h clock pill with crisp tabular digits and zero CPU drag in OBS.',
      'clocks', array['local'], array['settings'], 0, 'USD', 'clock',
      '{"title":"Liquid Glass Clock","label":"LOCAL TIME","color":"#f8fafc","accent":"#22d3ee","size":64,"seconds":false,"hours12":false,"preset":"glass"}'::jsonb,
      '1.2.0', 'published', 428
    ),
    (
      '90000000-0000-4000-8000-000000000002', 'subathon-pulse-bar', alice,
      'Subathon Pulse Goal Bar',
      'High-contrast progress meter with live percentage, neon rim, and automatic reset settings.',
      'goals', array['twitch','kick','youtube'], array['alerts','settings'], 800, 'USD', 'goal',
      '{"title":"Subathon Goal","label":"Monthly Sub Goal","current":74,"target":100,"unit":"subs","accent":"#a855f7","secondary":"#22d3ee","preset":"glass","showPercent":true}'::jsonb,
      '2.1.0', 'published', 194
    ),
    (
      '90000000-0000-4000-8000-000000000003', 'spotify-vinyl-glass', studio,
      'Spotify Vinyl Glass Card',
      'Reads your local Spotify track with zero API login, showing cover accent glow and live progress.',
      'music', array['spotify','local'], array['song'], 0, 'USD', 'now-playing',
      '{"title":"Now Playing","accent":"#22d3ee","preset":"glass","showProgress":true,"sampleTrack":"Midnight Signal","sampleArtist":"Kairo Wave"}'::jsonb,
      '1.4.0', 'published', 612
    ),
    (
      '90000000-0000-4000-8000-000000000004', 'broadcast-starting-soon', studio,
      'Broadcast Starting Soon Suite',
      'Full 1080p animated countdown backdrop with live schedule text, subtle liquid shimmer, and audio cue.',
      'screens', array['local','obs'], array['settings'], 1200, 'USD', 'starting-soon',
      '{"title":"Starting Soon","headline":"Stream starts shortly","subtext":"Grab a drink, checking audio and scenes","minutes":5,"accent":"#6366f1","secondary":"#22d3ee","preset":"glass"}'::jsonb,
      '1.1.0', 'published', 147
    )
  on conflict (id) do nothing;

  insert into private.overlay_designs (id, owner_id, template_kind, title, config)
  values (
    '80000000-0000-4000-8000-000000000001',
    alice,
    'clock',
    'Stream Corner Clock',
    '{"title":"Stream Corner Clock","label":"LIVE CLOCK","color":"#f8fafc","accent":"#22d3ee","size":64,"seconds":false,"hours12":false,"preset":"glass"}'::jsonb
  )
  on conflict (id) do nothing;

  insert into private.desktop_devices (id, owner_id, device_name, platform, app_version, pairing_fingerprint)
  values (
    '70000000-0000-4000-8000-000000000001',
    alice,
    'Streaming Rig (Linux)',
    'linux',
    'v1.10.1',
    'sz_dev_9911aa22'
  )
  on conflict (id) do nothing;
end $$;
