const base = "/api/v1/desktop/backups";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const version = /^v?[0-9]{1,5}\.[0-9]{1,5}\.[0-9]{1,5}$/;
const limit = 100_000;

const errors = {
  access_denied: 401,
  backup_too_large: 413,
  idempotency_conflict: 409,
  invalid_input: 400,
  invalid_snapshot: 400,
  snapshot_limit_reached: 409,
};

export async function handleDesktopBackups({ request, path, method, session, rpc, json, readJsonBody, env }) {
  const item = path.startsWith(base + "/") ? path.slice(base.length + 1) : null;
  if (path !== base && item === null) return null;

  const allowed = item === null ? ["GET", "POST"] : ["GET"];
  if (!allowed.includes(method)) {
    return json({ error: "method_not_allowed" }, 405, { Allow: allowed.join(", ") });
  }
  const caller = { p_access_digest: session.access_digest };
  if (item !== null) {
    if (!uuid.test(item)) return json({ error: "invalid_input" }, 400);
    const res = await rpc("desktop_get_backup", { ...caller, p_id: item });
    if (res.error) return json({ error: res.error }, res.status);
    return res.data ? json({ backup: res.data }) : json({ error: "not_found" }, 404);
  }
  if (method === "GET") {
    const res = await rpc("desktop_list_backups", caller);
    if (res.error) return json({ error: res.error }, res.status);
    return json({ backups: res.data, maxBytes: limit, maxSnapshots: 5 });
  }
  if (env?.DESKTOP_BACKUP_WRITES_ENABLED === "false") {
    return json({ error: "backup_unavailable" }, 503);
  }

  const parsed = await readJsonBody(request, 210_000);
  if (parsed.error) return json({ error: parsed.error }, parsed.status);
  const { idempotency_key, label, desktop_version, schema_version, payload } = parsed.data;
  if (
    typeof idempotency_key !== "string" || !uuid.test(idempotency_key) ||
    typeof label !== "string" || !label.trim() || label.length > 80 ||
    typeof desktop_version !== "string" || !version.test(desktop_version) ||
    schema_version !== 1 || typeof payload !== "string" || !payload
  ) {
    return json({ error: "invalid_input" }, 400);
  }
  if (new TextEncoder().encode(payload).byteLength > limit) {
    return json({ error: "backup_too_large" }, 413);
  }

  const res = await rpc("desktop_save_backup", {
    ...caller,
    p_idempotency_key: idempotency_key,
    p_label: label.trim(),
    p_desktop_version: desktop_version,
    p_schema_version: schema_version,
    p_payload: payload,
  });
  if (res.error) return json({ error: res.error }, res.status);
  if (!res.data?.ok) {
    const reason = res.data?.reason;
    return Object.hasOwn(errors, reason)
      ? json({ error: reason }, errors[reason])
      : json({ error: "backup_unavailable" }, 503);
  }
  const { id, checksum_sha256, size_bytes, summary, created } = res.data;
  return json({ id, checksum_sha256, size_bytes, summary }, created ? 201 : 200);
}
