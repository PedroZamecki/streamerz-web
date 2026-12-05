-- A release is registered by an operator after the reviewed assets have been signed
-- and uploaded to private storage. A catalog listing never grants direct access to it.
create table private.marketplace_pack_releases (
  listing_id uuid not null references private.marketplace_listings(id) on delete cascade,
  version text not null check (version ~ '^(0|[1-9][0-9]{0,8})\.(0|[1-9][0-9]{0,8})\.(0|[1-9][0-9]{0,8})$'),
  manifest_sha256 text not null check (manifest_sha256 ~ '^[0-9a-f]{64}$'),
  archive_sha256 text not null check (archive_sha256 ~ '^[0-9a-f]{64}$'),
  archive_size_bytes integer not null check (archive_size_bytes between 1 and 4194304),
  min_desktop_version text not null check (min_desktop_version ~ '^(0|[1-9][0-9]{0,8})\.(0|[1-9][0-9]{0,8})\.(0|[1-9][0-9]{0,8})$'),
  created_at timestamptz not null default now(),
  withdrawn_at timestamptz,
  primary key (listing_id, version)
);

alter table private.marketplace_pack_releases enable row level security;
revoke all on private.marketplace_pack_releases from public, anon, authenticated, service_role;

create table private.marketplace_pack_download_limits (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  window_start timestamptz not null,
  requests integer not null check (requests between 1 and 30)
);

alter table private.marketplace_pack_download_limits enable row level security;
revoke all on private.marketplace_pack_download_limits from public, anon, authenticated, service_role;

create function private.desktop_available_packs(p_account_id uuid, p_listing_id uuid)
returns table (
  id uuid,
  title text,
  summary text,
  version text,
  min_desktop_version text,
  manifest_sha256 text,
  archive_sha256 text,
  archive_size_bytes integer
)
language sql stable security definer set search_path = '' as $$
  select l.id, l.title, l.summary, r.version, r.min_desktop_version, r.manifest_sha256,
         r.archive_sha256, r.archive_size_bytes
  from private.marketplace_listings l
  join private.marketplace_pack_releases r on r.listing_id = l.id
    and r.version = l.version and r.withdrawn_at is null
  where l.status = 'unlisted' and l.template_kind = 'pack' and l.config = '{}'::jsonb
    and (p_listing_id is null or l.id = p_listing_id)
    and p_account_id is not null and (
    l.owner_id = p_account_id
    or exists (
      select 1 from private.listing_grants g
      where g.listing_id = l.id and g.owner_id = l.owner_id
        and g.recipient_id = p_account_id and g.grant_type = 'creator_grant'
    )
  );
$$;

create function public.desktop_list_packs(p_access_digest text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', p.id, 'title', p.title, 'summary', p.summary, 'version', p.version,
    'min_desktop_version', p.min_desktop_version, 'permissions', '[]'::jsonb
  ) order by p.title, p.id), '[]'::jsonb)
  from private.desktop_available_packs(private.desktop_session_owner(p_access_digest), null) p;
$$;

create function public.desktop_get_pack(p_access_digest text, p_listing_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  account_id uuid := private.desktop_session_owner(p_access_digest);
  download_window timestamptz := date_bin('10 minutes', statement_timestamp(), '2000-01-01 00:00:00+00');
  allowed_count integer;
  pack jsonb;
begin
  if account_id is null or p_listing_id is null then return null; end if;

  select jsonb_build_object(
    'id', p.id, 'version', p.version, 'min_desktop_version', p.min_desktop_version,
    'manifest_sha256', p.manifest_sha256, 'archive_sha256', p.archive_sha256,
    'archive_size_bytes', p.archive_size_bytes
  ) into pack
  from private.desktop_available_packs(account_id, p_listing_id) p;
  if pack is null then return null; end if;

  insert into private.marketplace_pack_download_limits as limits (owner_id, window_start, requests)
  values (account_id, download_window, 1)
  on conflict (owner_id) do update set
    window_start = greatest(limits.window_start, excluded.window_start),
    requests = case when limits.window_start < excluded.window_start then 1 else limits.requests + 1 end
  where limits.window_start < excluded.window_start or limits.requests < 30
  returning requests into allowed_count;
  if allowed_count is null then
    return jsonb_build_object('rate_limited', true);
  end if;
  return pack;
end;
$$;

revoke all on function private.desktop_available_packs(uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function public.desktop_list_packs(text), public.desktop_get_pack(text, uuid)
  from public, anon, authenticated;
grant execute on function public.desktop_list_packs(text), public.desktop_get_pack(text, uuid) to service_role;
