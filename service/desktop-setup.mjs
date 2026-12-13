// Online setup backups. The desktop seals every part and the manifest; this side keeps sizes,
// hashes and dates in Postgres and the sealed bytes in R2 at u/<account>/<hash>.
import { API_HEADERS } from "./http.mjs";

export const SETUP_PATH = "/api/v1/desktop/setup/";
export const SETUP_PART_MAX = 32 * 1024 * 1024;
const PART_MIN = 28;
const MANIFEST_MAX = 1_000_000;
const KINDS = new Set(["scenes", "profiles", "media", "settings", "actions", "community", "overlays", "sounds"]);
const DIGEST = /^[0-9a-f]{64}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;
const CONTROL = /[\u0000-\u001f\u007f-\u009f‪-‮⁦-⁩]/u;
const ERRORS = {
  access_denied: 401, invalid_input: 400, media_not_in_plan: 403, not_found: 404,
  busy: 409, missing_part: 409, quota_exceeded: 413,
};

const digests = (list, max) => Array.isArray(list) && list.length >= 1 && list.length <= max &&
  list.every((hash) => typeof hash === "string" && DIGEST.test(hash));

export function setupEnabled(env) {
  const bucket = env.SETUP_BACKUPS;
  return env.SETUP_BACKUP_ENABLED === "true" && typeof bucket?.put === "function" &&
    typeof bucket.get === "function" && typeof bucket.delete === "function";
}

// R2 refuses a body whose SHA-256 differs from the one given (error 10037) and stores nothing.
function checksumRefused(error) {
  return /10037|SHA-256|checksum/i.test(String(error?.message ?? error));
}

export function validSnapshot(data) {
  const { manifest, parts, label, made, kinds } = data ?? {};
  return typeof manifest === "string" && manifest.length >= 40 && manifest.length <= MANIFEST_MAX &&
    manifest.length % 4 === 0 && BASE64.test(manifest) &&
    digests(parts, 10_000) &&
    typeof label === "string" && label.length <= 80 && !CONTROL.test(label) &&
    Number.isSafeInteger(made) && made >= 0 && made <= 253402300799 &&
    Array.isArray(kinds) && kinds.length >= 1 && kinds.length <= KINDS.size &&
    kinds.every((kind) => KINDS.has(kind));
}

export async function handleDesktopSetup({ path, method, session, request, env, rpc, json, readJsonBody }) {
  if (!path.startsWith(SETUP_PATH)) return null;
  if (!setupEnabled(env)) return json({ error: "setup_backup_disabled" }, 404);
  if (!session?.access_digest || !UUID.test(session.account_id ?? "")) {
    return json({ error: "access_denied" }, 401);
  }
  const route = path.slice(SETUP_PATH.length);
  const only = (allow) => json({ error: "method_not_allowed" }, 405, { Allow: allow });
  const invalid = () => json({ error: "invalid_input" }, 400);
  const unavailable = () => json({ error: "setup_backup_unavailable" }, 503);

  let allow;
  if (route === "quota") allow = "GET";
  else if (route === "parts/check") allow = "POST";
  else if (route.startsWith("parts/")) allow = "GET, PUT";
  else if (route === "snapshots") allow = "GET, POST";
  else if (route.startsWith("snapshots/")) allow = "GET, DELETE";
  else return json({ error: "not_found" }, 404);
  if (!allow.split(", ").includes(method)) return only(allow);

  // Per account, on top of the per-address desktop limit, so one account can't fan out.
  if (env.SETUP_BACKUP_EDGE_LIMIT) {
    try {
      const { success } = await env.SETUP_BACKUP_EDGE_LIMIT.limit({ key: session.account_id });
      if (!success) return json({ error: "rate_limited" }, 429, { "Retry-After": "60" });
    } catch {
      return unavailable();
    }
  }

  const bucket = env.SETUP_BACKUPS;
  const key = (hash) => "u/" + session.account_id + "/" + hash;
  const call = async (op, data = {}) => {
    const result = await rpc("desktop_setup", { p_access_digest: session.access_digest, p_op: op, p_data: data });
    if (result.error) throw json({ error: result.error }, result.status);
    if (Array.isArray(result.data)) return result.data;
    if (!result.data || typeof result.data !== "object") throw unavailable();
    const { error, garbage, ...rest } = result.data;
    if (error) throw Object.hasOwn(ERRORS, error) ? json({ error }, ERRORS[error]) : unavailable();
    if (Array.isArray(garbage)) await sweep(garbage);
    return rest;
  };
  // Rows are already gone; R2 follows. A failure leaves the rows 'deleting' and a later change
  // retries them after a day.
  const sweep = async (hashes) => {
    for (let start = 0; start < hashes.length; start += 1000) {
      const batch = hashes.slice(start, start + 1000).filter((hash) => DIGEST.test(hash));
      try {
        await bucket.delete(batch.map(key));
        await call("purged", { hashes: batch });
      } catch {
        return;
      }
    }
  };

  try {
    if (route === "quota") return json(await call("quota"));

    if (route === "parts/check") {
      const { data, error, status } = await readJsonBody(request, 70_000);
      if (error) return json({ error }, status);
      if (!digests(data.hashes, 1000)) return invalid();
      return json(await call("check", { hashes: data.hashes }));
    }

    if (route.startsWith("parts/")) {
      const hash = route.slice("parts/".length);
      if (!DIGEST.test(hash)) return invalid();
      if (method === "GET") {
        const { bytes } = await call("read", { hash });
        const object = await bucket.get(key(hash));
        if (!object) return json({ error: "not_found" }, 404);
        if (object.size !== bytes) return unavailable();
        return new Response(object.body, {
          headers: { ...API_HEADERS, "Content-Type": "application/octet-stream", "Content-Length": String(bytes) },
        });
      }
      const declared = request.headers.get("Content-Length");
      if (!/^[0-9]{1,9}$/.test(declared ?? "")) return json({ error: "length_required" }, 411);
      const bytes = Number(declared);
      if (bytes > SETUP_PART_MAX) return json({ error: "payload_too_large" }, 413);
      if (bytes < PART_MIN || !request.body) return invalid();
      const part = await call("reserve", { hash, bytes });
      if (part.exists) {
        await request.body.cancel().catch(() => {});
        return json({ hash, size: bytes, stored: false });
      }
      try {
        // In Workers the body streams straight to R2 with its length fixed. Outside Workers
        // (the Node dev server and tests) the local R2 needs a known length, so it is buffered.
        let body;
        if (typeof FixedLengthStream === "function") {
          body = request.body.pipeThrough(new FixedLengthStream(bytes));
        } else {
          body = new Uint8Array(await request.arrayBuffer());
          if (body.byteLength !== bytes) throw invalid();
        }
        await bucket.put(key(hash), body, {
          sha256: hash, httpMetadata: { contentType: "application/octet-stream" },
        });
      } catch (error) {
        await call("abort", { hash }).catch(() => {});
        if (error instanceof Response) throw error;
        return checksumRefused(error) ? json({ error: "hash_mismatch" }, 400) : unavailable();
      }
      await call("finish", { hash });
      return json({ hash, size: bytes, stored: true }, 201);
    }

    if (route === "snapshots") {
      if (method === "GET") return json(await call("list"));
      const { data, error, status } = await readJsonBody(request, 1_750_000);
      if (error) return json({ error }, status);
      if (!validSnapshot(data)) return invalid();
      const { manifest, parts, label, made, kinds } = data;
      return json(await call("save", { manifest, parts, label, made, kinds }), 201);
    }

    const id = route.slice("snapshots/".length).toLowerCase();
    if (!UUID.test(id)) return json({ error: "not_found" }, 404);
    return json(await call(method === "GET" ? "get" : "delete", { id }));
  } catch (error) {
    return error instanceof Response ? error : unavailable();
  }
}
