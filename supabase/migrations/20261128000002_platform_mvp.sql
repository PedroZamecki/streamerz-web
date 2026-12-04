begin;

create schema if not exists private;

-- 1. Account profiles
create table private.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  handle text unique not null check (handle ~ '^[a-z0-9][a-z0-9_-]{2,29}$'),
  display_name text not null check (length(trim(display_name)) between 1 and 60 and length(display_name) <= 60),
  bio text not null default '' check (length(bio) <= 240),
  creator_enabled boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table private.profiles enable row level security;
grant select, insert, update, delete on private.profiles to authenticated;

create policy own_profile on private.profiles to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- Internal helper to resolve an exact handle or UUID to an existing auth user without listing accounts.
create function private.resolve_recipient(identifier text) returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare
  cleaned text;
  found_id uuid;
begin
  cleaned := lower(trim(coalesce(identifier, '')));
  if cleaned = '' then return null; end if;
  if cleaned ~ '^@' then cleaned := substr(cleaned, 2); end if;
  if cleaned ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    select id into found_id from auth.users where id = cleaned::uuid;
    return found_id;
  end if;
  select user_id into found_id from private.profiles where handle = cleaned;
  return found_id;
end;
$$;
revoke all on function private.resolve_recipient(text) from public, anon;
grant execute on function private.resolve_recipient(text) to authenticated;

-- 2. Multi-template Overlay Studio designs and private creator grants
create table private.overlay_designs (
  id uuid primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  template_kind text not null check (template_kind in ('clock', 'goal', 'now-playing', 'starting-soon')),
  title text not null check (length(trim(title)) between 1 and 60 and length(title) <= 60),
  config jsonb not null check (jsonb_typeof(config) = 'object' and length(config::text) <= 8000),
  updated_at timestamptz not null default now(),
  unique (id, owner_id)
);

create table private.overlay_grants (
  design_id uuid not null,
  owner_id uuid not null,
  recipient_id uuid not null references auth.users(id) on delete cascade,
  granted_at timestamptz not null default now(),
  primary key (design_id, recipient_id),
  foreign key (design_id, owner_id) references private.overlay_designs(id, owner_id) on delete cascade,
  check (owner_id <> recipient_id)
);

create index overlay_designs_owner on private.overlay_designs(owner_id);
create index overlay_grants_recipient on private.overlay_grants(recipient_id);

alter table private.overlay_designs enable row level security;
alter table private.overlay_grants enable row level security;

grant select, insert, update, delete on private.overlay_designs to authenticated;
grant select, insert, delete on private.overlay_grants to authenticated;

create policy owner_overlay_designs on private.overlay_designs to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

create policy received_overlay_designs on private.overlay_designs for select to authenticated
  using (exists (
    select 1 from private.overlay_grants g
    where g.design_id = id and g.recipient_id = (select auth.uid())
  ));

create policy owner_overlay_grants on private.overlay_grants to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

create policy received_overlay_grants on private.overlay_grants for select to authenticated
  using (recipient_id = (select auth.uid()));

-- 3. Marketplace listings and unlocks/grants
create table private.marketplace_listings (
  id uuid primary key,
  slug text unique not null check (slug ~ '^[a-z0-9][a-z0-9-]{2,63}$'),
  owner_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (length(trim(title)) between 2 and 70 and length(title) <= 70),
  summary text not null check (length(trim(summary)) between 10 and 240 and length(summary) <= 240),
  category text not null check (category in ('alerts', 'chat', 'clocks', 'goals', 'music', 'interactive', 'docks', 'screens')),
  platforms text[] not null default '{}'::text[] check (cardinality(platforms) <= 8),
  permissions text[] not null default '{}'::text[] check (cardinality(permissions) <= 8),
  price_cents integer not null default 0 check (price_cents >= 0 and price_cents <= 250000),
  currency text not null default 'USD' check (currency in ('USD', 'BRL')),
  platform_fee_bps integer not null default 1000 check (platform_fee_bps between 0 and 3000),
  template_kind text not null check (template_kind in ('clock', 'goal', 'now-playing', 'starting-soon', 'pack')),
  config jsonb not null default '{}'::jsonb check (jsonb_typeof(config) = 'object' and length(config::text) <= 8000),
  version text not null default '1.0.0' check (version ~ '^[0-9]+\.[0-9]+\.[0-9]+$'),
  status text not null default 'published' check (status in ('draft', 'published', 'unlisted')),
  install_count integer not null default 0 check (install_count >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, owner_id)
);

create table private.listing_grants (
  listing_id uuid not null,
  owner_id uuid not null,
  recipient_id uuid not null references auth.users(id) on delete cascade,
  grant_type text not null check (grant_type in ('free_claim', 'creator_grant')),
  granted_at timestamptz not null default now(),
  primary key (listing_id, recipient_id),
  foreign key (listing_id, owner_id) references private.marketplace_listings(id, owner_id) on delete cascade
);

create index marketplace_listings_owner on private.marketplace_listings(owner_id);
create index marketplace_listings_status_cat on private.marketplace_listings(status, category);
create index listing_grants_recipient on private.listing_grants(recipient_id);

alter table private.marketplace_listings enable row level security;
alter table private.listing_grants enable row level security;

grant select, insert, update, delete on private.marketplace_listings to authenticated;
grant select, insert, delete on private.listing_grants to authenticated;

create policy owner_listings on private.marketplace_listings to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

create policy published_listings_read on private.marketplace_listings for select to authenticated
  using (status = 'published');

create policy granted_listings_read on private.marketplace_listings for select to authenticated
  using (exists (
    select 1 from private.listing_grants g
    where g.listing_id = id and g.recipient_id = (select auth.uid())
  ));

create policy owner_listing_grants on private.listing_grants to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

create policy recipient_listing_grants_read on private.listing_grants for select to authenticated
  using (recipient_id = (select auth.uid()));

create function private.is_published_free_listing(p_listing_id uuid, p_owner_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from private.marketplace_listings l
    where l.id = p_listing_id
      and l.owner_id = p_owner_id
      and l.status = 'published'
      and l.price_cents = 0
  );
$$;
revoke all on function private.is_published_free_listing(uuid, uuid) from public, anon;
grant execute on function private.is_published_free_listing(uuid, uuid) to authenticated;

create policy recipient_free_claim on private.listing_grants for insert to authenticated
  with check (
    recipient_id = (select auth.uid())
    and grant_type = 'free_claim'
    and private.is_published_free_listing(listing_id, owner_id)
  );

-- 4. Portable cloud backup snapshots (capped at 100 KB per snapshot, 5 per account)
create table private.backup_snapshots (
  id uuid primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  label text not null check (length(trim(label)) between 1 and 80 and length(label) <= 80),
  desktop_version text not null check (desktop_version ~ '^v?[0-9]+\.[0-9]+\.[0-9]+$'),
  schema_version integer not null default 1 check (schema_version between 1 and 10),
  size_bytes integer not null check (size_bytes > 0 and size_bytes <= 100000),
  checksum_sha256 text not null check (checksum_sha256 ~ '^[0-9a-f]{64}$'),
  summary jsonb not null check (jsonb_typeof(summary) = 'object' and length(summary::text) <= 2000),
  payload jsonb not null check (jsonb_typeof(payload) = 'object' and length(payload::text) <= 100000),
  created_at timestamptz not null default now()
);

create index backup_snapshots_owner on private.backup_snapshots(owner_id, created_at desc);

alter table private.backup_snapshots enable row level security;
grant select, insert, delete on private.backup_snapshots to authenticated;

create policy own_backups on private.backup_snapshots to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

-- 5. Managed OAuth platform connections + server-only encrypted credential vault
create table private.platform_connections (
  owner_id uuid not null references auth.users(id) on delete cascade,
  provider text not null check (provider in ('twitch', 'youtube', 'kick', 'tiktok', 'spotify')),
  role text not null default 'broadcaster' check (role in ('broadcaster', 'bot')),
  status text not null check (status in ('disconnected', 'pending', 'connected', 'reconnect_required')),
  external_id text not null default '' check (length(external_id) <= 120),
  external_name text not null default '' check (length(external_name) <= 120),
  scopes text[] not null default '{}'::text[] check (cardinality(scopes) <= 24),
  expires_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (owner_id, provider, role)
);

-- Server-only credential table: NO grants to anon or authenticated.
create table private.oauth_credentials (
  owner_id uuid not null,
  provider text not null,
  role text not null,
  encrypted_access_token bytea,
  encrypted_refresh_token bytea,
  key_version integer not null default 1,
  rotated_at timestamptz not null default now(),
  primary key (owner_id, provider, role),
  foreign key (owner_id, provider, role)
    references private.platform_connections(owner_id, provider, role) on delete cascade
);

alter table private.platform_connections enable row level security;
alter table private.oauth_credentials enable row level security;
grant select, insert, update, delete on private.platform_connections to authenticated;
revoke all on private.oauth_credentials from public, anon, authenticated;

create policy own_connections on private.platform_connections to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

-- 6. Paired desktop instances
create table private.desktop_devices (
  id uuid primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  device_name text not null check (length(trim(device_name)) between 1 and 60 and length(device_name) <= 60),
  platform text not null check (platform in ('windows', 'linux')),
  app_version text not null check (app_version ~ '^v?[0-9]+\.[0-9]+\.[0-9]+$'),
  pairing_fingerprint text not null check (length(pairing_fingerprint) between 8 and 64),
  last_seen_at timestamptz not null default now(),
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

create index desktop_devices_owner on private.desktop_devices(owner_id);
alter table private.desktop_devices enable row level security;
grant select, insert, update, delete on private.desktop_devices to authenticated;

create policy own_devices on private.desktop_devices to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

-- ============================================================================
-- Public RPCs (security invoker by default, explicit grants)
-- ============================================================================

create function public.get_profile() returns jsonb
language sql stable security invoker set search_path = '' as $$
  select coalesce(
    (select jsonb_build_object(
      'user_id', p.user_id,
      'handle', p.handle,
      'display_name', p.display_name,
      'bio', p.bio,
      'creator_enabled', p.creator_enabled,
      'updated_at', p.updated_at
    ) from private.profiles p where p.user_id = auth.uid()),
    jsonb_build_object(
      'user_id', auth.uid(),
      'handle', null,
      'display_name', '',
      'bio', '',
      'creator_enabled', false,
      'updated_at', null
    )
  );
$$;

create function public.upsert_profile(
  p_handle text,
  p_display_name text,
  p_bio text default '',
  p_creator_enabled boolean default false
) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  row_out private.profiles;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  insert into private.profiles (user_id, handle, display_name, bio, creator_enabled, updated_at)
  values (auth.uid(), lower(trim(p_handle)), trim(p_display_name), coalesce(p_bio, ''), coalesce(p_creator_enabled, false), now())
  on conflict (user_id) do update set
    handle = excluded.handle,
    display_name = excluded.display_name,
    bio = excluded.bio,
    creator_enabled = excluded.creator_enabled,
    updated_at = now()
  returning * into row_out;

  return jsonb_build_object(
    'user_id', row_out.user_id,
    'handle', row_out.handle,
    'display_name', row_out.display_name,
    'bio', row_out.bio,
    'creator_enabled', row_out.creator_enabled,
    'updated_at', row_out.updated_at
  );
end;
$$;

create function public.list_designs() returns jsonb
language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', d.id,
    'template_kind', d.template_kind,
    'title', d.title,
    'config', d.config,
    'updated_at', d.updated_at,
    'owned', d.owner_id = auth.uid(),
    'recipients', coalesce((
      select jsonb_agg(g.recipient_id order by g.recipient_id)
      from private.overlay_grants g
      where g.design_id = d.id and g.owner_id = auth.uid()
    ), '[]'::jsonb)
  ) order by d.updated_at desc, d.id), '[]'::jsonb)
  from private.overlay_designs d;
$$;

create function public.save_design(
  p_id uuid,
  p_template_kind text,
  p_title text,
  p_config jsonb
) returns boolean
language plpgsql security invoker set search_path = '' as $$
declare
  existing_count integer;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  select count(*) into existing_count
  from private.overlay_designs
  where owner_id = auth.uid() and id <> p_id;
  if existing_count >= 50 then
    raise exception 'check constraint: design_limit_reached' using errcode = '23514';
  end if;
  insert into private.overlay_designs (id, owner_id, template_kind, title, config, updated_at)
  values (p_id, auth.uid(), p_template_kind, trim(p_title), p_config, now())
  on conflict (id) do update set
    template_kind = excluded.template_kind,
    title = excluded.title,
    config = excluded.config,
    updated_at = now()
  where overlay_designs.owner_id = auth.uid();
  return found;
end;
$$;

create function public.delete_design(p_id uuid) returns boolean
language sql security invoker set search_path = '' as $$
  with removed as (
    delete from private.overlay_designs where id = p_id and owner_id = auth.uid() returning id
  )
  select exists(select 1 from removed);
$$;

create function public.set_design_grant(
  p_design_id uuid,
  p_recipient text,
  p_enabled boolean
) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  target_user uuid;
begin
  if not exists (
    select 1 from private.overlay_designs where id = p_design_id and owner_id = auth.uid()
  ) then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  target_user := private.resolve_recipient(p_recipient);
  if target_user is null then
    return jsonb_build_object('ok', false, 'reason', 'recipient_not_found');
  end if;
  if target_user = auth.uid() then
    return jsonb_build_object('ok', false, 'reason', 'cannot_grant_self');
  end if;
  if p_enabled then
    insert into private.overlay_grants (design_id, owner_id, recipient_id)
    values (p_design_id, auth.uid(), target_user)
    on conflict do nothing;
  else
    delete from private.overlay_grants
    where design_id = p_design_id and owner_id = auth.uid() and recipient_id = target_user;
  end if;
  return jsonb_build_object('ok', true, 'recipient_id', target_user, 'enabled', p_enabled);
end;
$$;

-- Public read-only marketplace catalog: returns only published rows with safe author handles.
create function public.browse_marketplace(
  p_category text default null,
  p_platform text default null,
  p_search text default null
) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', l.id,
    'slug', l.slug,
    'title', l.title,
    'summary', l.summary,
    'category', l.category,
    'platforms', l.platforms,
    'permissions', l.permissions,
    'price_cents', l.price_cents,
    'currency', l.currency,
    'platform_fee_bps', l.platform_fee_bps,
    'template_kind', l.template_kind,
    'config', case
      when l.price_cents = 0
        or (auth.uid() is not null and (
          l.owner_id = auth.uid()
          or exists (
            select 1 from private.listing_grants g
            where g.listing_id = l.id and g.recipient_id = auth.uid()
          )
        ))
      then l.config
      else '{}'::jsonb
    end,
    'version', l.version,
    'install_count', l.install_count,
    'creator_handle', coalesce(p.handle, 'creator'),
    'creator_name', coalesce(p.display_name, 'Streamerz Creator'),
    'owned', (auth.uid() is not null and l.owner_id = auth.uid()),
    'unlocked', (
      auth.uid() is not null and (
        l.owner_id = auth.uid()
        or exists (
          select 1 from private.listing_grants g
          where g.listing_id = l.id and g.recipient_id = auth.uid()
        )
      )
    ),
    'updated_at', l.updated_at
  ) order by l.install_count desc, l.updated_at desc), '[]'::jsonb)
  from private.marketplace_listings l
  left join private.profiles p on p.user_id = l.owner_id
  where l.status = 'published'
    and (p_category is null or p_category = '' or l.category = p_category)
    and (p_platform is null or p_platform = '' or p_platform = any(l.platforms))
    and (
      p_search is null or p_search = ''
      or l.title ilike '%' || p_search || '%'
      or l.summary ilike '%' || p_search || '%'
    );
$$;

create function public.publish_listing(
  p_id uuid,
  p_slug text,
  p_title text,
  p_summary text,
  p_category text,
  p_platforms text[],
  p_permissions text[],
  p_price_cents integer,
  p_currency text,
  p_template_kind text,
  p_config jsonb,
  p_version text default '1.0.0',
  p_status text default 'published'
) returns boolean
language plpgsql security invoker set search_path = '' as $$
declare
  existing_count integer;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  select count(*) into existing_count
  from private.marketplace_listings
  where owner_id = auth.uid() and id <> p_id;
  if existing_count >= 25 then
    raise exception 'check constraint: listing_limit_reached' using errcode = '23514';
  end if;
  insert into private.marketplace_listings (
    id, slug, owner_id, title, summary, category, platforms, permissions,
    price_cents, currency, template_kind, config, version, status, updated_at
  )
  values (
    p_id, lower(trim(p_slug)), auth.uid(), trim(p_title), trim(p_summary), p_category,
    coalesce(p_platforms, '{}'::text[]), coalesce(p_permissions, '{}'::text[]),
    coalesce(p_price_cents, 0), coalesce(p_currency, 'USD'),
    p_template_kind, coalesce(p_config, '{}'::jsonb), coalesce(p_version, '1.0.0'),
    coalesce(p_status, 'published'), now()
  )
  on conflict (id) do update set
    title = excluded.title,
    summary = excluded.summary,
    category = excluded.category,
    platforms = excluded.platforms,
    permissions = excluded.permissions,
    price_cents = excluded.price_cents,
    currency = excluded.currency,
    template_kind = excluded.template_kind,
    config = excluded.config,
    version = excluded.version,
    status = excluded.status,
    updated_at = now()
  where marketplace_listings.owner_id = auth.uid();
  return found;
end;
$$;

create function public.delete_listing(p_id uuid) returns boolean
language sql security invoker set search_path = '' as $$
  with removed as (
    delete from private.marketplace_listings where id = p_id and owner_id = auth.uid() returning id
  )
  select exists(select 1 from removed);
$$;

create function public.claim_free_listing(p_listing_id uuid) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  owner_uuid uuid;
  price integer;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  select owner_id, price_cents into owner_uuid, price
  from private.marketplace_listings
  where id = p_listing_id and status = 'published';

  if owner_uuid is null then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  if price > 0 then
    return jsonb_build_object('ok', false, 'reason', 'payment_required');
  end if;
  if owner_uuid = auth.uid() then
    return jsonb_build_object('ok', true, 'already_owned', true);
  end if;

  insert into private.listing_grants (listing_id, owner_id, recipient_id, grant_type)
  values (p_listing_id, owner_uuid, auth.uid(), 'free_claim')
  on conflict do nothing;

  return jsonb_build_object('ok', true, 'unlocked', true);
end;
$$;

create function public.grant_listing_access(
  p_listing_id uuid,
  p_recipient text,
  p_enabled boolean
) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  target_user uuid;
begin
  if not exists (
    select 1 from private.marketplace_listings where id = p_listing_id and owner_id = auth.uid()
  ) then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  target_user := private.resolve_recipient(p_recipient);
  if target_user is null then
    return jsonb_build_object('ok', false, 'reason', 'recipient_not_found');
  end if;
  if target_user = auth.uid() then
    return jsonb_build_object('ok', false, 'reason', 'cannot_grant_self');
  end if;
  if p_enabled then
    insert into private.listing_grants (listing_id, owner_id, recipient_id, grant_type)
    values (p_listing_id, auth.uid(), target_user, 'creator_grant')
    on conflict do nothing;
  else
    delete from private.listing_grants
    where listing_id = p_listing_id and owner_id = auth.uid() and recipient_id = target_user;
  end if;
  return jsonb_build_object('ok', true, 'recipient_id', target_user, 'enabled', p_enabled);
end;
$$;

create function public.my_entitlements() returns jsonb
language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'published', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', l.id,
        'slug', l.slug,
        'title', l.title,
        'summary', l.summary,
        'category', l.category,
        'price_cents', l.price_cents,
        'currency', l.currency,
        'version', l.version,
        'status', l.status,
        'template_kind', l.template_kind,
        'config', l.config,
        'recipients', coalesce((
          select jsonb_agg(g.recipient_id order by g.recipient_id)
          from private.listing_grants g
          where g.listing_id = l.id and g.owner_id = auth.uid()
        ), '[]'::jsonb)
      ) order by l.updated_at desc)
      from private.marketplace_listings l
      where l.owner_id = auth.uid()
    ), '[]'::jsonb),
    'unlocked', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', l.id,
        'slug', l.slug,
        'title', l.title,
        'summary', l.summary,
        'category', l.category,
        'version', l.version,
        'template_kind', l.template_kind,
        'config', l.config,
        'grant_type', g.grant_type,
        'granted_at', g.granted_at
      ) order by g.granted_at desc)
      from private.listing_grants g
      join private.marketplace_listings l on l.id = g.listing_id
      where g.recipient_id = auth.uid()
    ), '[]'::jsonb)
  );
$$;

-- Cloud backups RPCs
create function public.list_backups() returns jsonb
language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', b.id,
    'label', b.label,
    'desktop_version', b.desktop_version,
    'schema_version', b.schema_version,
    'size_bytes', b.size_bytes,
    'checksum_sha256', b.checksum_sha256,
    'summary', b.summary,
    'created_at', b.created_at
  ) order by b.created_at desc, b.id), '[]'::jsonb)
  from private.backup_snapshots b
  where b.owner_id = auth.uid();
$$;

create function public.get_backup(p_id uuid) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'id', b.id,
    'label', b.label,
    'desktop_version', b.desktop_version,
    'schema_version', b.schema_version,
    'size_bytes', b.size_bytes,
    'checksum_sha256', b.checksum_sha256,
    'summary', b.summary,
    'payload', b.payload,
    'created_at', b.created_at
  )
  from private.backup_snapshots b
  where b.id = p_id and b.owner_id = auth.uid();
$$;

create function public.save_backup(
  p_id uuid,
  p_label text,
  p_desktop_version text,
  p_schema_version integer,
  p_size_bytes integer,
  p_checksum_sha256 text,
  p_summary jsonb,
  p_payload jsonb
) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  existing_count integer;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  select count(*) into existing_count
  from private.backup_snapshots
  where owner_id = auth.uid() and id <> p_id;
  if existing_count >= 5 then
    return jsonb_build_object('ok', false, 'reason', 'snapshot_limit_reached');
  end if;

  insert into private.backup_snapshots (
    id, owner_id, label, desktop_version, schema_version, size_bytes, checksum_sha256, summary, payload
  )
  values (
    p_id, auth.uid(), trim(p_label), p_desktop_version, p_schema_version, p_size_bytes,
    lower(p_checksum_sha256), p_summary, p_payload
  );
  return jsonb_build_object('ok', true, 'id', p_id);
end;
$$;

create function public.delete_backup(p_id uuid) returns boolean
language sql security invoker set search_path = '' as $$
  with removed as (
    delete from private.backup_snapshots where id = p_id and owner_id = auth.uid() returning id
  )
  select exists(select 1 from removed);
$$;

-- Platform connections RPCs
create function public.list_connections() returns jsonb
language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'provider', c.provider,
    'role', c.role,
    'status', c.status,
    'external_id', c.external_id,
    'external_name', c.external_name,
    'scopes', c.scopes,
    'expires_at', c.expires_at,
    'updated_at', c.updated_at
  ) order by c.provider, c.role), '[]'::jsonb)
  from private.platform_connections c
  where c.owner_id = auth.uid();
$$;

create function public.set_connection_state(
  p_provider text,
  p_role text,
  p_status text,
  p_external_id text,
  p_external_name text,
  p_scopes text[],
  p_expires_at timestamptz default null
) returns jsonb
language plpgsql security invoker set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  insert into private.platform_connections (
    owner_id, provider, role, status, external_id, external_name, scopes, expires_at, updated_at
  )
  values (
    auth.uid(), p_provider, p_role, p_status, coalesce(p_external_id, ''), coalesce(p_external_name, ''),
    coalesce(p_scopes, '{}'::text[]), p_expires_at, now()
  )
  on conflict (owner_id, provider, role) do update set
    status = excluded.status,
    external_id = excluded.external_id,
    external_name = excluded.external_name,
    scopes = excluded.scopes,
    expires_at = excluded.expires_at,
    updated_at = now();
  return jsonb_build_object('ok', true, 'provider', p_provider, 'role', p_role, 'status', p_status);
end;
$$;

create function public.disconnect_provider(p_provider text, p_role text default 'broadcaster') returns boolean
language sql security invoker set search_path = '' as $$
  with removed as (
    delete from private.platform_connections
    where owner_id = auth.uid() and provider = p_provider and role = p_role
    returning provider
  )
  select exists(select 1 from removed);
$$;

-- Desktop devices RPCs
create function public.list_devices() returns jsonb
language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', d.id,
    'device_name', d.device_name,
    'platform', d.platform,
    'app_version', d.app_version,
    'pairing_fingerprint', d.pairing_fingerprint,
    'last_seen_at', d.last_seen_at,
    'revoked_at', d.revoked_at,
    'created_at', d.created_at
  ) order by d.created_at desc, d.id), '[]'::jsonb)
  from private.desktop_devices d
  where d.owner_id = auth.uid();
$$;

create function public.pair_device(
  p_id uuid,
  p_device_name text,
  p_platform text,
  p_app_version text,
  p_fingerprint text
) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  active_count integer;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  select count(*) into active_count
  from private.desktop_devices
  where owner_id = auth.uid() and revoked_at is null;
  if active_count >= 20 then
    return jsonb_build_object('ok', false, 'reason', 'device_limit_reached');
  end if;
  insert into private.desktop_devices (id, owner_id, device_name, platform, app_version, pairing_fingerprint)
  values (p_id, auth.uid(), trim(p_device_name), p_platform, p_app_version, p_fingerprint);
  return jsonb_build_object('ok', true, 'id', p_id);
end;
$$;

create function public.revoke_device(p_id uuid) returns boolean
language sql security invoker set search_path = '' as $$
  with updated as (
    update private.desktop_devices
    set revoked_at = coalesce(revoked_at, now())
    where id = p_id and owner_id = auth.uid()
    returning id
  )
  select exists(select 1 from updated);
$$;

-- Revoke defaults and grant explicitly
revoke all on function
  public.get_profile(),
  public.upsert_profile(text, text, text, boolean),
  public.list_designs(),
  public.save_design(uuid, text, text, jsonb),
  public.delete_design(uuid),
  public.set_design_grant(uuid, text, boolean),
  public.browse_marketplace(text, text, text),
  public.publish_listing(uuid, text, text, text, text, text[], text[], integer, text, text, jsonb, text, text),
  public.delete_listing(uuid),
  public.claim_free_listing(uuid),
  public.grant_listing_access(uuid, text, boolean),
  public.my_entitlements(),
  public.list_backups(),
  public.get_backup(uuid),
  public.save_backup(uuid, text, text, integer, integer, text, jsonb, jsonb),
  public.delete_backup(uuid),
  public.list_connections(),
  public.set_connection_state(text, text, text, text, text, text[], timestamptz),
  public.disconnect_provider(text, text),
  public.list_devices(),
  public.pair_device(uuid, text, text, text, text),
  public.revoke_device(uuid)
from public, anon;

grant execute on function
  public.get_profile(),
  public.upsert_profile(text, text, text, boolean),
  public.list_designs(),
  public.save_design(uuid, text, text, jsonb),
  public.delete_design(uuid),
  public.set_design_grant(uuid, text, boolean),
  public.browse_marketplace(text, text, text),
  public.publish_listing(uuid, text, text, text, text, text[], text[], integer, text, text, jsonb, text, text),
  public.delete_listing(uuid),
  public.claim_free_listing(uuid),
  public.grant_listing_access(uuid, text, boolean),
  public.my_entitlements(),
  public.list_backups(),
  public.get_backup(uuid),
  public.save_backup(uuid, text, text, integer, integer, text, jsonb, jsonb),
  public.delete_backup(uuid),
  public.list_connections(),
  public.set_connection_state(text, text, text, text, text, text[], timestamptz),
  public.disconnect_provider(text, text),
  public.list_devices(),
  public.pair_device(uuid, text, text, text, text),
  public.revoke_device(uuid)
to authenticated;

-- Public catalog read is safe for anonymous visitors (published rows only, no private data).
grant execute on function public.browse_marketplace(text, text, text) to anon;

commit;
