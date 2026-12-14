-- Features the owner turns on by hand for one account (later through paid plans). A row means the
-- account has it. Only the service role writes, through the RPCs below (`npm run feature`).
create table private.account_features (
  user_id uuid not null references auth.users(id) on delete cascade,
  feature text not null check (feature in ('kick_follows')),
  granted_at timestamptz not null default now(),
  note text check (note is null or (length(note) <= 200 and note !~ '[[:cntrl:]]')),
  primary key (user_id, feature)
);

alter table private.account_features enable row level security;
revoke all on private.account_features from public, anon, authenticated, service_role;
grant select on private.account_features to authenticated;
create policy own_account_features on private.account_features for select to authenticated
  using (user_id = auth.uid());
grant select, insert, update, delete on private.account_features to service_role;

-- An account by its id or its email.
create function private.account_by(p_user text) returns uuid
language plpgsql stable set search_path = '' as $$
declare
  uid uuid;
begin
  if p_user ~* '^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$' then
    select id into uid from auth.users where id = p_user::uuid;
  else
    select id into uid from auth.users where lower(email) = lower(trim(p_user));
  end if;
  if uid is null then raise exception 'no account %', p_user using errcode = 'P0002'; end if;
  return uid;
end;
$$;

create function private.account_feature_list(p_owner uuid) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(feature order by feature), '[]')
  from private.account_features where user_id = p_owner;
$$;

create function public.grant_account_feature(p_user text, p_feature text, p_note text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := private.account_by(p_user);
begin
  insert into private.account_features(user_id, feature, note) values (uid, p_feature, p_note)
  on conflict (user_id, feature) do update set note = coalesce(excluded.note, private.account_features.note);
  return jsonb_build_object('user_id', uid, 'features', private.account_feature_list(uid));
end;
$$;

create function public.revoke_account_feature(p_user text, p_feature text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := private.account_by(p_user);
begin
  delete from private.account_features where user_id = uid and feature = p_feature;
  return jsonb_build_object('user_id', uid, 'features', private.account_feature_list(uid));
end;
$$;

-- Every grant, or one account's, with its email for the owner's terminal.
create function public.list_account_features(p_user text default null, p_feature text default null)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('user_id', f.user_id, 'email', u.email, 'feature', f.feature,
      'granted_at', f.granted_at, 'note', f.note) order by f.granted_at, f.user_id), '[]')
  from private.account_features f
  join auth.users u on u.id = f.user_id
  where (p_user is null or f.user_id = private.account_by(p_user))
    and (p_feature is null or f.feature = p_feature);
$$;

-- The desktop learns its account's features with the account itself.
create or replace function public.desktop_session_account(p_access_digest text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('account_id', d.owner_id, 'device_id', d.id,
    'display_name', coalesce(p.display_name, u.email, 'Streamerz account'),
    'features', private.account_feature_list(d.owner_id))
  from private.desktop_sessions s
  join private.desktop_devices d on d.id = s.device_id
  join auth.users u on u.id = d.owner_id
  left join private.profiles p on p.user_id = d.owner_id
  where s.access_digest = p_access_digest and s.access_expires_at > now() and d.revoked_at is null;
$$;

revoke all on function private.account_by(text), private.account_feature_list(uuid)
  from public, anon, authenticated;
revoke all on function public.grant_account_feature(text, text, text), public.revoke_account_feature(text, text),
  public.list_account_features(text, text) from public, anon, authenticated;
grant execute on function public.grant_account_feature(text, text, text), public.revoke_account_feature(text, text),
  public.list_account_features(text, text) to service_role;
