-- Online setup backups. The desktop seals every part and the manifest before upload, so these rows
-- hold only sizes, hashes, dates and categories. Part bytes live in R2 at u/<owner>/<hash>.
create table private.setup_accounts (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  -- Salt for the desktop's passphrase key, made once per account.
  salt uuid not null default gen_random_uuid(),
  created timestamptz not null default now()
);

-- Granted by hand until checkout exists. No row, or one past `until`, means the free tier.
create table private.setup_plans (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  plan text not null check (plan in ('free', 'plus100', 'plus300')),
  limit_bytes bigint not null check (limit_bytes between 0 and 1000000000000),
  max_snapshots integer not null check (max_snapshots between 1 and 100),
  media boolean not null,
  until timestamptz,
  updated timestamptz not null default now()
);

-- A part is readable once R2 accepted its digest ('ready'). 'writing' blocks a second upload of
-- the same hash, 'deleting' blocks it until R2 removed the object.
create table private.setup_parts (
  owner_id uuid not null references auth.users(id) on delete cascade,
  hash text not null check (hash ~ '^[0-9a-f]{64}$'),
  bytes integer not null check (bytes between 28 and 33554432),
  state text not null check (state in ('writing', 'ready', 'deleting')),
  touched timestamptz not null default now(),
  primary key (owner_id, hash)
);

create table private.setup_snapshots (
  owner_id uuid not null references auth.users(id) on delete cascade,
  id uuid primary key default gen_random_uuid(),
  created timestamptz not null default clock_timestamp(),
  label text not null check (length(label) <= 80 and label !~ '[[:cntrl:]]'),
  made bigint not null check (made between 0 and 253402300799),
  kinds text[] not null check (cardinality(kinds) between 1 and 8
    and kinds <@ array['scenes', 'profiles', 'media', 'settings', 'actions', 'community', 'overlays', 'sounds']),
  -- Sealed and base64, counted in the quota as sent.
  manifest text not null check (octet_length(manifest) between 40 and 1000000),
  parts text[] not null check (cardinality(parts) between 1 and 10000),
  bytes bigint not null check (bytes >= 0)
);
create index setup_snapshots_history on private.setup_snapshots(owner_id, created);

alter table private.setup_accounts enable row level security;
alter table private.setup_plans enable row level security;
alter table private.setup_parts enable row level security;
alter table private.setup_snapshots enable row level security;
revoke all on private.setup_accounts, private.setup_plans, private.setup_parts, private.setup_snapshots
  from public, anon, authenticated, service_role;

-- A signed-in owner may read their own rows; every write goes through the desktop RPC.
grant select on private.setup_accounts, private.setup_plans, private.setup_parts, private.setup_snapshots
  to authenticated;
create policy own_setup_account on private.setup_accounts for select to authenticated
  using (owner_id = auth.uid());
create policy own_setup_plan on private.setup_plans for select to authenticated
  using (owner_id = auth.uid());
create policy own_setup_parts on private.setup_parts for select to authenticated
  using (owner_id = auth.uid());
create policy own_setup_snapshots on private.setup_snapshots for select to authenticated
  using (owner_id = auth.uid());

-- Only the service role writes plans.
grant select, insert, update, delete on private.setup_plans to service_role;

create function private.setup_tier(p_plan text) returns jsonb
language sql immutable set search_path = '' as $$
  select case p_plan
    when 'plus100' then '{"plan":"plus100","limitBytes":100000000,"maxSnapshots":5,"media":true}'::jsonb
    when 'plus300' then '{"plan":"plus300","limitBytes":300000000,"maxSnapshots":10,"media":true}'::jsonb
    else '{"plan":"free","limitBytes":5000000,"maxSnapshots":1,"media":false}'::jsonb
  end;
$$;

create function private.setup_plan(p_owner uuid) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(
    (select jsonb_build_object('plan', p.plan, 'limitBytes', p.limit_bytes,
        'maxSnapshots', p.max_snapshots, 'media', p.media)
      from private.setup_plans p
      where p.owner_id = p_owner and (p.until is null or p.until > now())),
    private.setup_tier('free'));
$$;

-- Bytes counted against the plan: live parts plus stored manifests.
create function private.setup_used(p_owner uuid) returns bigint
language sql stable set search_path = '' as $$
  select (select coalesce(sum(bytes), 0) from private.setup_parts
      where owner_id = p_owner and state <> 'deleting')
    + (select coalesce(sum(octet_length(manifest)), 0) from private.setup_snapshots
      where owner_id = p_owner);
$$;

-- Bytes the next snapshot frees when it pushes the oldest ones out, so a full account can still
-- upload a new snapshot that fits the plan on its own.
create function private.setup_rotating(p_owner uuid, p_keep integer) returns bigint
language sql stable set search_path = '' as $$
  with old as (
    select id, parts, manifest from private.setup_snapshots where owner_id = p_owner
    order by created, id
    limit greatest((select count(*) from private.setup_snapshots where owner_id = p_owner) - p_keep + 1, 0)
  )
  select (select coalesce(sum(octet_length(manifest)), 0) from old)
    + (select coalesce(sum(p.bytes), 0) from private.setup_parts p
      where p.owner_id = p_owner and p.state = 'ready'
        and exists (select from old o where p.hash = any(o.parts))
        and not exists (select from private.setup_snapshots s where s.owner_id = p_owner
          and s.id not in (select id from old) and p.hash = any(s.parts)));
$$;

-- Retire parts no snapshot uses: the ones just freed, uploads abandoned for a day, and deletions R2
-- didn't confirm a day ago. The Worker deletes them from R2 and then calls 'purged'.
create function private.setup_retire(p_owner uuid, p_freed text[]) returns text[]
language sql volatile set search_path = '' as $$
  with retired as (
    update private.setup_parts p set state = 'deleting', touched = now()
    where p.owner_id = p_owner
      and (p.hash = any(p_freed) or p.touched < now() - interval '1 day')
      and not exists (select from private.setup_snapshots s where s.owner_id = p_owner and p.hash = any(s.parts))
    returning p.hash
  ) select coalesce(array_agg(hash order by hash), '{}') from retired;
$$;

-- One entry point per desktop request, serialized per owner.
create function public.desktop_setup(p_access_digest text, p_op text, p_data jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := private.desktop_session_owner(p_access_digest);
  acct private.setup_accounts;
  plan jsonb;
  cap bigint;
  keep integer;
  n bigint;
  h text := p_data->>'hash';
  sid uuid;
  freed text[];
  wanted text[];
  categories text[];
  garbage text[];
begin
  if uid is null then return '{"error":"access_denied"}'; end if;
  insert into private.setup_accounts(owner_id) values (uid) on conflict do nothing;
  select * into acct from private.setup_accounts where owner_id = uid for update;
  plan := private.setup_plan(uid);
  cap := (plan->>'limitBytes')::bigint;
  keep := (plan->>'maxSnapshots')::integer;
  if h is not null and h !~ '^[0-9a-f]{64}$' then return '{"error":"invalid_input"}'; end if;

  case p_op
  when 'quota' then
    -- A full account with only abandoned uploads has no snapshot it can delete.
    garbage := private.setup_retire(uid, '{}');
    return plan || jsonb_build_object('usedBytes', private.setup_used(uid), 'salt', acct.salt)
      || case when cardinality(garbage) > 0 then jsonb_build_object('garbage', garbage) else '{}'::jsonb end;
  when 'check' then
    return jsonb_build_object('missing', array(
      select distinct x from jsonb_array_elements_text(p_data->'hashes') x
      where not exists (select from private.setup_parts where owner_id = uid and hash = x and state = 'ready')));
  when 'reserve' then
    if exists (select from private.setup_parts where owner_id = uid and hash = h and state = 'ready') then
      return '{"exists":true}';
    end if;
    if exists (select from private.setup_parts where owner_id = uid and hash = h) then
      return '{"error":"busy"}';
    end if;
    n := (p_data->>'bytes')::bigint;
    if n is null or n not between 28 and 33554432 then return '{"error":"invalid_input"}'; end if;
    if private.setup_used(uid) + n > cap + private.setup_rotating(uid, keep) then
      return '{"error":"quota_exceeded"}';
    end if;
    insert into private.setup_parts(owner_id, hash, bytes, state) values (uid, h, n, 'writing');
    return '{}';
  when 'abort' then
    delete from private.setup_parts where owner_id = uid and hash = h and state = 'writing';
    return '{}';
  when 'finish' then
    update private.setup_parts set state = 'ready', touched = now()
    where owner_id = uid and hash = h and state = 'writing';
    if not found then return '{"error":"not_found"}'; end if;
    return '{}';
  when 'read' then
    select bytes into n from private.setup_parts where owner_id = uid and hash = h and state = 'ready';
    if not found then return '{"error":"not_found"}'; end if;
    return jsonb_build_object('bytes', n);
  when 'list' then
    return (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'label', label, 'made', made,
      'size', bytes, 'kinds', to_jsonb(kinds)) order by created desc, id), '[]')
      from private.setup_snapshots where owner_id = uid);
  when 'get' then
    if coalesce(p_data->>'id', '') !~* '^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$' then
      return '{"error":"not_found"}';
    end if;
    return coalesce((select jsonb_build_object('manifest', manifest, 'parts', to_jsonb(parts))
      from private.setup_snapshots where owner_id = uid and id = (p_data->>'id')::uuid), '{"error":"not_found"}');
  when 'save' then
    categories := array(select distinct k from jsonb_array_elements_text(p_data->'kinds') k order by k);
    if not (plan->>'media')::boolean and categories && array['media', 'sounds'] then
      return '{"error":"media_not_in_plan"}';
    end if;
    wanted := array(select distinct x from jsonb_array_elements_text(p_data->'parts') x order by x);
    select sum(bytes) into n from private.setup_parts
    where owner_id = uid and state = 'ready' and hash = any(wanted)
    having count(*) = cardinality(wanted);
    if n is null then return '{"error":"missing_part"}'; end if;
    begin
      -- The oldest snapshots go first; what is left plus the new one must fit the plan.
      with gone as (
        delete from private.setup_snapshots where id in (
          select id from private.setup_snapshots where owner_id = uid order by created, id
          limit greatest((select count(*) from private.setup_snapshots where owner_id = uid) - keep + 1, 0))
        returning parts
      ) select coalesce(array_agg(x), '{}') into freed from gone, unnest(gone.parts) x;
      insert into private.setup_snapshots(owner_id, label, made, kinds, manifest, parts, bytes)
      values (uid, p_data->>'label', (p_data->>'made')::bigint, categories, p_data->>'manifest', wanted,
        n + octet_length(p_data->>'manifest'))
      returning id into sid;
      garbage := private.setup_retire(uid, freed);
      if private.setup_used(uid) > cap then
        raise exception using errcode = 'P0001', message = 'quota_exceeded';
      end if;
    exception
      when sqlstate 'P0001' then return '{"error":"quota_exceeded"}';
      when invalid_text_representation or check_violation or not_null_violation
        or numeric_value_out_of_range or invalid_parameter_value then
        return '{"error":"invalid_input"}';
    end;
    return jsonb_build_object('id', sid, 'garbage', to_jsonb(garbage));
  when 'delete' then
    if coalesce(p_data->>'id', '') !~* '^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$' then
      return '{"error":"not_found"}';
    end if;
    delete from private.setup_snapshots where owner_id = uid and id = (p_data->>'id')::uuid
    returning id, parts into sid, freed;
    if sid is null then return '{"error":"not_found"}'; end if;
    return jsonb_build_object('deleted', true, 'garbage', to_jsonb(private.setup_retire(uid, freed)));
  when 'purged' then
    delete from private.setup_parts where owner_id = uid and state = 'deleting'
      and hash in (select jsonb_array_elements_text(p_data->'hashes'));
    return '{}';
  else return '{"error":"invalid_input"}';
  end case;
end;
$$;

-- For the owner, until checkout exists: select public.grant_setup_plan('<user id>', 'plus100', now() + interval '1 year');
create function public.grant_setup_plan(p_owner uuid, p_plan text, p_until timestamptz)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  tier jsonb := private.setup_tier(p_plan);
begin
  if tier->>'plan' <> p_plan then raise exception 'unknown plan %', p_plan using errcode = '22023'; end if;
  insert into private.setup_plans(owner_id, plan, limit_bytes, max_snapshots, media, until)
  values (p_owner, p_plan, (tier->>'limitBytes')::bigint, (tier->>'maxSnapshots')::integer,
    (tier->>'media')::boolean, p_until)
  on conflict (owner_id) do update set plan = excluded.plan, limit_bytes = excluded.limit_bytes,
    max_snapshots = excluded.max_snapshots, media = excluded.media, until = excluded.until, updated = now();
  return private.setup_plan(p_owner);
end;
$$;

revoke all on function private.setup_tier(text), private.setup_plan(uuid), private.setup_used(uuid),
  private.setup_rotating(uuid, integer), private.setup_retire(uuid, text[]) from public, anon, authenticated;
revoke all on function public.desktop_setup(text, text, jsonb), public.grant_setup_plan(uuid, text, timestamptz)
  from public, anon, authenticated;
grant execute on function public.desktop_setup(text, text, jsonb), public.grant_setup_plan(uuid, text, timestamptz)
  to service_role;
