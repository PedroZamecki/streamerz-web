-- Portable desktop snapshots preserve the exact validated UTF-8 submitted for hashing.
alter table private.backup_snapshots
  add column portable_bytes text,
  add column idempotency_key uuid,
  add constraint desktop_backup_wire_pair check ((portable_bytes is null) = (idempotency_key is null)),
  add constraint desktop_backup_wire_size check (octet_length(portable_bytes) <= 100000),
  add constraint desktop_backup_retry unique (owner_id, idempotency_key),
  drop constraint backup_snapshots_payload_check,
  add constraint backup_snapshots_payload_object check (jsonb_typeof(payload) = 'object');

revoke insert on private.backup_snapshots from authenticated;

-- Keep the existing web API contract for legacy JSON, with enforcement in PostgreSQL.
create function private.backup_contains_secret(value jsonb, depth int default 0) returns boolean
language plpgsql immutable strict set search_path = '' as $$
begin
  if depth > 64 then return true; end if;
  case jsonb_typeof(value)
    when 'string' then
      return trim(value #>> '{}') ~ '^(eyJ[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{8,}|oauth:[A-Za-z0-9_-]{10,}|sb_secret_[A-Za-z0-9_-]+|ghp_[A-Za-z0-9]{20,})$';
    when 'object' then
      return exists (
        select 1 from jsonb_each(value) as e(key, item)
        where (key ~* '(^|_)(access_token|refresh_token|client_secret|oauth_token|api_key|jwt|cookie|cookies|password|passwd|private_key|secret_key|session_token|bearer)($|_)'
          and item not in ('null'::jsonb, '""'::jsonb))
          or private.backup_contains_secret(item, depth + 1)
      );
    when 'array' then
      return exists (select 1 from jsonb_array_elements(value) as e(item)
        where private.backup_contains_secret(item, depth + 1));
    else return false;
  end case;
end;
$$;

create function private.backup_summary(p_payload jsonb) returns jsonb
language sql immutable strict set search_path = '' as $$
  select jsonb_object_agg(field, case when jsonb_typeof(p_payload->field) = 'array'
    then jsonb_array_length(p_payload->field) else 0 end)
  from unnest(array['actions', 'commands', 'timers', 'overlays', 'groups']) as f(field);
$$;

create or replace function public.save_backup(
  p_id uuid,
  p_label text,
  p_desktop_version text,
  p_schema_version integer,
  p_size_bytes integer,
  p_checksum_sha256 text,
  p_summary jsonb,
  p_payload jsonb
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  owner uuid := auth.uid();
  wire text := p_payload::text;
  size_bytes integer := octet_length(wire);
  checksum text := encode(sha256(convert_to(wire, 'UTF8')), 'hex');
  summary jsonb := private.backup_summary(p_payload);
begin
  if owner is null then return jsonb_build_object('ok', false, 'reason', 'access_denied'); end if;
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then
    return jsonb_build_object('ok', false, 'reason', 'invalid_input');
  end if;
  if size_bytes > 100000 then
    return jsonb_build_object('ok', false, 'reason', 'backup_too_large');
  end if;
  if private.backup_contains_secret(p_payload) or private.backup_contains_secret(to_jsonb(p_label)) then
    return jsonb_build_object('ok', false, 'reason', 'secret_field_blocked');
  end if;
  perform pg_advisory_xact_lock(hashtextextended(owner::text, 264823));
  if (select count(*) from private.backup_snapshots where owner_id = owner) >= 5 then
    return jsonb_build_object('ok', false, 'reason', 'snapshot_limit_reached');
  end if;
  insert into private.backup_snapshots (
    id, owner_id, label, desktop_version, schema_version, size_bytes, checksum_sha256, summary, payload
  ) values (
    p_id, owner, trim(p_label), p_desktop_version, p_schema_version, size_bytes, checksum, summary, p_payload
  );
  return jsonb_build_object('ok', true, 'id', p_id, 'checksum_sha256', checksum,
    'size_bytes', size_bytes, 'summary', summary);
end;
$$;

create function public.desktop_list_backups(p_access_digest text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(
    jsonb_build_object('id', b.id, 'label', b.label, 'desktop_version', b.desktop_version,
      'schema_version', b.schema_version, 'size_bytes', b.size_bytes,
      'checksum_sha256', b.checksum_sha256, 'summary', b.summary, 'created_at', b.created_at,
      'portable', b.portable_bytes is not null)
    order by b.created_at desc, b.id
  ), '[]'::jsonb)
  from private.backup_snapshots b where b.owner_id = private.desktop_session_owner(p_access_digest);
$$;

create function public.desktop_get_backup(p_access_digest text, p_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', b.id, 'label', b.label, 'desktop_version', b.desktop_version,
    'schema_version', b.schema_version, 'size_bytes', b.size_bytes, 'checksum_sha256', b.checksum_sha256,
    'summary', b.summary, 'created_at', b.created_at, 'portable', b.portable_bytes is not null,
    'payload', coalesce(to_jsonb(b.portable_bytes), b.payload))
  from private.backup_snapshots b where b.id = p_id
    and b.owner_id = private.desktop_session_owner(p_access_digest);
$$;

create function public.desktop_save_backup(
  p_access_digest text,
  p_idempotency_key uuid,
  p_label text,
  p_desktop_version text,
  p_schema_version integer,
  p_payload text
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  owner uuid := private.desktop_session_owner(p_access_digest);
  size_bytes integer := octet_length(p_payload);
  payload jsonb;
  checksum text;
  summary jsonb := '{"settings":3}'::jsonb;
  existing private.backup_snapshots;
  snapshot_id uuid;
begin
  if owner is null then
    return jsonb_build_object('ok', false, 'reason', 'access_denied');
  end if;
  if p_payload is null or size_bytes = 0 or p_idempotency_key is null or p_schema_version is distinct from 1
    or coalesce(length(trim(p_label)), 0) not between 1 and 80
    or length(p_label) > 80 or coalesce(p_desktop_version, '') !~ '^v?[0-9]{1,5}\.[0-9]{1,5}\.[0-9]{1,5}$' then
    return jsonb_build_object('ok', false, 'reason', 'invalid_input');
  end if;
  if size_bytes > 100000 then return jsonb_build_object('ok', false, 'reason', 'backup_too_large'); end if;
  begin
    -- The IS JSON predicate rejects duplicate keys before jsonb can collapse them.
    if not (p_payload is json object with unique keys) then
      return jsonb_build_object('ok', false, 'reason', 'invalid_snapshot');
    end if;
    payload := p_payload::jsonb;
  exception when data_exception then
    return jsonb_build_object('ok', false, 'reason', 'invalid_snapshot');
  end;
  if payload - array['theme', 'locale', 'animations'] <> '{}'::jsonb
    or coalesce(payload->>'theme', '') not in ('system', 'light', 'dark')
    or coalesce(jsonb_typeof(payload->'locale'), '') <> 'string'
    or (payload->>'locale' <> '' and payload->>'locale' !~ '^[a-z]{2,3}_[A-Z]{2}$')
    or coalesce(jsonb_typeof(payload->'animations'), '') <> 'boolean'
    or private.backup_contains_secret(to_jsonb(p_label)) then
    return jsonb_build_object('ok', false, 'reason', 'invalid_snapshot');
  end if;
  checksum := encode(sha256(convert_to(p_payload, 'UTF8')), 'hex');
  perform pg_advisory_xact_lock(hashtextextended(owner::text, 264823));
  if private.desktop_session_owner(p_access_digest) is distinct from owner then
    return jsonb_build_object('ok', false, 'reason', 'access_denied');
  end if;
  select * into existing from private.backup_snapshots where owner_id = owner and idempotency_key = p_idempotency_key;
  if found then
    if existing.portable_bytes <> p_payload or existing.label <> trim(p_label)
      or existing.desktop_version <> p_desktop_version then
      return jsonb_build_object('ok', false, 'reason', 'idempotency_conflict');
    end if;
    return jsonb_build_object('ok', true, 'id', existing.id, 'checksum_sha256', existing.checksum_sha256,
      'size_bytes', existing.size_bytes, 'summary', existing.summary, 'created', false);
  end if;
  if (select count(*) from private.backup_snapshots where owner_id = owner) >= 5 then
    return jsonb_build_object('ok', false, 'reason', 'snapshot_limit_reached');
  end if;
  snapshot_id := gen_random_uuid();
  insert into private.backup_snapshots (
    id, owner_id, label, desktop_version, schema_version, size_bytes, checksum_sha256, summary,
    payload, portable_bytes, idempotency_key
  ) values (
    snapshot_id, owner, trim(p_label), p_desktop_version, p_schema_version, size_bytes, checksum, summary,
    payload, p_payload, p_idempotency_key
  );
  return jsonb_build_object('ok', true, 'id', snapshot_id, 'checksum_sha256', checksum,
    'size_bytes', size_bytes, 'summary', summary, 'created', true);
end;
$$;

revoke all on function private.backup_contains_secret(jsonb, int), private.backup_summary(jsonb)
  from public, anon, authenticated;
revoke all on function public.desktop_list_backups(text), public.desktop_get_backup(text, uuid),
  public.desktop_save_backup(text, uuid, text, text, integer, text) from public, anon, authenticated;
grant execute on function public.desktop_list_backups(text), public.desktop_get_backup(text, uuid),
  public.desktop_save_backup(text, uuid, text, text, integer, text) to service_role;
