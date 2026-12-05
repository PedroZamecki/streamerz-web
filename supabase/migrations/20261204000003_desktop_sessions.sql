begin;

create table private.desktop_pair_requests (
  id uuid primary key,
  device_name text not null check (length(device_name) between 1 and 60),
  platform text not null check (platform in ('linux', 'windows')),
  app_version text not null check (app_version ~ '^v?[0-9]+\.[0-9]+\.[0-9]+$' and length(app_version) <= 30),
  redirect_uri text not null check (redirect_uri ~ '^http://127\.0\.0\.1:[1-9][0-9]{0,4}/callback$'),
  state text not null check (state ~ '^[A-Za-z0-9_-]{43,128}$'),
  code_challenge text not null check (code_challenge ~ '^[A-Za-z0-9_-]{43}$'),
  verification_phrase text not null check (verification_phrase ~ '^[0-9]{6}$'),
  source_digest text not null check (source_digest ~ '^[a-f0-9]{64}$'),
  code_digest text unique check (code_digest ~ '^[a-f0-9]{64}$'),
  owner_id uuid references auth.users(id) on delete cascade,
  expires_at timestamptz not null default now() + interval '5 minutes',
  decided_at timestamptz
);
create index desktop_pair_requests_expiry on private.desktop_pair_requests (expires_at);
create index desktop_pair_requests_source on private.desktop_pair_requests (source_digest, expires_at);

create table private.desktop_sessions (
  device_id uuid primary key references private.desktop_devices(id) on delete cascade,
  access_digest text not null unique check (access_digest ~ '^[a-f0-9]{64}$'),
  access_expires_at timestamptz not null,
  refresh_digest text not null unique check (refresh_digest ~ '^[a-f0-9]{64}$'),
  refresh_expires_at timestamptz not null,
  absolute_expires_at timestamptz not null default now() + interval '90 days'
);
create table private.desktop_spent_refresh_tokens (
  digest text primary key check (digest ~ '^[a-f0-9]{64}$'),
  device_id uuid not null references private.desktop_sessions(device_id) on delete cascade
);
create index desktop_spent_refresh_device on private.desktop_spent_refresh_tokens (device_id);
alter table private.desktop_pair_requests enable row level security;
alter table private.desktop_sessions enable row level security;
alter table private.desktop_spent_refresh_tokens enable row level security;
revoke all on private.desktop_pair_requests, private.desktop_sessions, private.desktop_spent_refresh_tokens
  from public, anon, authenticated;
-- Device state is only writable through the limited RPCs below.
revoke insert, update, delete on private.desktop_devices from public, anon, authenticated;

create function private.add_desktop_device(
  p_owner uuid, p_id uuid, p_device_name text, p_platform text, p_app_version text, p_fingerprint text
) returns boolean
language plpgsql set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(p_owner::text, 91421));
  if (
    select count(*) from private.desktop_devices
    where owner_id = p_owner and revoked_at is null
  ) >= 20 then
    return false;
  end if;
  insert into private.desktop_devices (id, owner_id, device_name, platform, app_version, pairing_fingerprint)
  values (p_id, p_owner, trim(p_device_name), p_platform, p_app_version, p_fingerprint);
  return true;
end;
$$;
revoke all on function private.add_desktop_device(uuid, uuid, text, text, text, text)
  from public, anon, authenticated;

-- The old browser endpoint creates records without credentials. Keep its resume/revoke behavior.
create or replace function public.pair_device(
  p_id uuid, p_device_name text, p_platform text, p_app_version text, p_fingerprint text
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  caller uuid := auth.uid();
begin
  if caller is null then raise exception 'Authentication required'; end if;
  if not private.add_desktop_device(caller, p_id, p_device_name, p_platform, p_app_version, p_fingerprint) then
    return jsonb_build_object('ok', false, 'reason', 'device_limit_reached');
  end if;
  return jsonb_build_object('ok', true, 'id', p_id);
end;
$$;

create or replace function public.revoke_device(p_id uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  update private.desktop_devices set revoked_at = coalesce(revoked_at, now())
  where id = p_id and owner_id = auth.uid();
  if not found then return false; end if;
  delete from private.desktop_sessions where device_id = p_id;
  return true;
end;
$$;

create function public.desktop_pair_start(
  p_id uuid, p_device_name text, p_platform text, p_app_version text,
  p_redirect_uri text, p_state text, p_code_challenge text,
  p_verification_phrase text, p_source_digest text
) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  -- Serialize anonymous admission and bound storage, including after a process restart.
  perform pg_advisory_xact_lock(91422);
  delete from private.desktop_pair_requests where expires_at <= now();
  if (select count(*) from private.desktop_pair_requests) >= 2000
      or (select count(*) from private.desktop_pair_requests where source_digest = p_source_digest) >= 12 then
    return false;
  end if;
  insert into private.desktop_pair_requests (
    id, device_name, platform, app_version, redirect_uri, state,
    code_challenge, verification_phrase, source_digest
  ) values (
    p_id, p_device_name, p_platform, p_app_version, p_redirect_uri, p_state,
    p_code_challenge, p_verification_phrase, p_source_digest
  );
  return true;
end;
$$;

create function public.desktop_pair_details(p_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('device_name', device_name, 'platform', platform,
    'app_version', app_version, 'verification_phrase', verification_phrase)
  from private.desktop_pair_requests where id = p_id and expires_at > now() and decided_at is null;
$$;

create function public.desktop_pair_decide(p_id uuid, p_owner uuid, p_code_digest text) returns jsonb
language sql security definer set search_path = '' as $$
  update private.desktop_pair_requests
  set owner_id = p_owner, decided_at = now(), expires_at = least(expires_at, now() + interval '60 seconds'),
      code_digest = p_code_digest
  where id = p_id and p_owner is not null and expires_at > now() and decided_at is null
  returning jsonb_build_object('redirect_uri', redirect_uri, 'state', state);
$$;

create function public.desktop_pair_exchange(
  p_code_digest text, p_code_challenge text, p_redirect_uri text,
  p_device_id uuid, p_access_digest text, p_refresh_digest text
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  pending private.desktop_pair_requests%rowtype;
begin
  select * into pending from private.desktop_pair_requests
  where code_digest = p_code_digest and code_challenge = p_code_challenge
    and redirect_uri = p_redirect_uri and expires_at > now() and owner_id is not null
  for update;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'invalid_grant');
  end if;
  update private.desktop_pair_requests
  set code_digest = null
  where id = pending.id;
  if not private.add_desktop_device(
    pending.owner_id, p_device_id, pending.device_name, pending.platform,
    pending.app_version, 'sz_' || substr(replace(p_device_id::text, '-', ''), 1, 16)
  ) then
    return jsonb_build_object('ok', false, 'reason', 'device_limit_reached');
  end if;
  insert into private.desktop_sessions (device_id, access_digest, access_expires_at, refresh_digest, refresh_expires_at)
  values (p_device_id, p_access_digest, now() + interval '10 minutes', p_refresh_digest, now() + interval '30 days');
  return jsonb_build_object('ok', true);
end;
$$;

create function public.desktop_session_refresh(
  p_refresh_digest text, p_access_digest text, p_next_refresh_digest text
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  found_device uuid;
  current_session private.desktop_sessions%rowtype;
begin
  select device_id into found_device from private.desktop_sessions where refresh_digest = p_refresh_digest
  union all
  select device_id from private.desktop_spent_refresh_tokens where digest = p_refresh_digest;
  perform 1 from private.desktop_devices where id = found_device and revoked_at is null for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'invalid_grant'); end if;

  select * into current_session from private.desktop_sessions where device_id = found_device;
  if not found or current_session.refresh_expires_at <= now() or current_session.absolute_expires_at <= now() then
    return jsonb_build_object('ok', false, 'reason', 'invalid_grant');
  end if;
  if current_session.refresh_digest <> p_refresh_digest then
    update private.desktop_devices set revoked_at = now() where id = found_device;
    delete from private.desktop_sessions where device_id = found_device;
    return jsonb_build_object('ok', false, 'reason', 'invalid_grant');
  end if;
  insert into private.desktop_spent_refresh_tokens (digest, device_id) values (p_refresh_digest, found_device);
  update private.desktop_sessions set
    access_digest = p_access_digest,
    access_expires_at = least(now() + interval '10 minutes', current_session.absolute_expires_at),
    refresh_digest = p_next_refresh_digest,
    refresh_expires_at = least(now() + interval '30 days', current_session.absolute_expires_at)
  where device_id = found_device;
  update private.desktop_devices set last_seen_at = now() where id = found_device;
  return jsonb_build_object('ok', true,
    'expires_in', greatest(0, floor(extract(epoch from least(interval '10 minutes',
      current_session.absolute_expires_at - now())))));
end;
$$;

-- Called inside domain RPCs to re-check the active access credential and device at point of use.
create function private.desktop_session_owner(p_access_digest text) returns uuid
language sql stable set search_path = '' as $$
  select d.owner_id
  from private.desktop_sessions s
  join private.desktop_devices d on d.id = s.device_id
  where s.access_digest = p_access_digest and s.access_expires_at > now() and d.revoked_at is null;
$$;
revoke all on function private.desktop_session_owner(text) from public, anon, authenticated;

create function public.desktop_session_account(p_access_digest text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('account_id', d.owner_id, 'device_id', d.id,
    'display_name', coalesce(p.display_name, u.email, 'Streamerz account'))
  from private.desktop_sessions s
  join private.desktop_devices d on d.id = s.device_id
  join auth.users u on u.id = d.owner_id
  left join private.profiles p on p.user_id = d.owner_id
  where s.access_digest = p_access_digest and s.access_expires_at > now() and d.revoked_at is null;
$$;

create function public.desktop_session_end(p_access_digest text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  ended_device uuid;
begin
  select device_id into ended_device from private.desktop_sessions where access_digest = p_access_digest;
  perform 1 from private.desktop_devices where id = ended_device and revoked_at is null for update;
  if not found then return false; end if;
  delete from private.desktop_sessions
  where device_id = ended_device and access_digest = p_access_digest and access_expires_at > now();
  if not found then return false; end if;
  update private.desktop_devices set revoked_at = now() where id = ended_device;
  return true;
end;
$$;

revoke all on function
  public.desktop_pair_start(uuid, text, text, text, text, text, text, text, text),
  public.desktop_pair_details(uuid),
  public.desktop_pair_decide(uuid, uuid, text),
  public.desktop_pair_exchange(text, text, text, uuid, text, text),
  public.desktop_session_refresh(text, text, text),
  public.desktop_session_account(text),
  public.desktop_session_end(text)
from public, anon, authenticated;

grant execute on function
  public.desktop_pair_start(uuid, text, text, text, text, text, text, text, text),
  public.desktop_pair_details(uuid),
  public.desktop_pair_decide(uuid, uuid, text),
  public.desktop_pair_exchange(text, text, text, uuid, text, text),
  public.desktop_session_refresh(text, text, text),
  public.desktop_session_account(text),
  public.desktop_session_end(text)
to service_role;

commit;
