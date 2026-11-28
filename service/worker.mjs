const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HANDLE = /^[a-z0-9][a-z0-9_-]{2,29}$/;
const SLUG = /^[a-z0-9][a-z0-9-]{2,63}$/;
const VERSION = /^v?[0-9]+\.[0-9]+\.[0-9]+$/;
const PROVIDERS = new Set(["twitch", "youtube", "kick", "tiktok", "spotify"]);
const ROLES = new Set(["broadcaster", "bot"]);
const CONNECTION_STATES = new Set([
  "disconnected",
  "pending",
  "connected",
  "reconnect_required",
]);
const TEMPLATE_KINDS = new Set([
  "clock",
  "goal",
  "now-playing",
  "starting-soon",
  "pack",
]);
const STUDIO_KINDS = new Set(["clock", "goal", "now-playing", "starting-soon"]);
const CATEGORIES = new Set([
  "alerts",
  "chat",
  "clocks",
  "goals",
  "music",
  "interactive",
  "docks",
  "screens",
]);
const CURRENCIES = new Set(["USD", "BRL"]);
const PLATFORMS = new Set(["windows", "linux"]);
const FORBIDDEN_SECRET_KEY =
  /(?:^|_)(?:access_token|refresh_token|client_secret|oauth_token|api_key|jwt|cookie|cookies|password|passwd|private_key|secret_key|session_token|bearer)(?:$|_)/i;
const FORBIDDEN_SECRET_VALUE =
  /^(?:eyJ[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{8,}|oauth:[A-Za-z0-9_-]{10,}|sb_secret_[A-Za-z0-9_-]+|ghp_[A-Za-z0-9]{20,})$/;

function json(body, status = 200, headers = {}) {
  return Response.json(body, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      "X-Frame-Options": "DENY",
      ...headers,
    },
  });
}

function isLoopbackHost(hostname) {
  return hostname === "127.0.0.1" || hostname === "localhost" || hostname === "[::1]";
}

function pilotSettings(env) {
  const contact = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(env.PILOT_CONTACT ?? "")
    ? env.PILOT_CONTACT
    : null;
  if (env.PILOT_ENABLED !== "true") {
    return { enabled: false, contact, localDev: false };
  }
  const origin = URL.parse(env.SUPABASE_URL ?? "");
  const allowLocal = env.ALLOW_LOCAL_SUPABASE === "true";
  const validProtocol =
    origin &&
    (origin.protocol === "https:" ||
      (allowLocal && origin.protocol === "http:" && isLoopbackHost(origin.hostname)));
  if (
    !validProtocol ||
    origin.href !== origin.origin + "/" ||
    !/^sb_publishable_[A-Za-z0-9_-]+$/.test(env.SUPABASE_PUBLISHABLE_KEY ?? "") ||
    !contact
  ) {
    return null;
  }
  return {
    enabled: true,
    contact,
    url: origin.origin,
    key: env.SUPABASE_PUBLISHABLE_KEY,
    localDev: env.LOCAL_DEV_MODE === "true" && allowLocal,
  };
}

async function readJsonBody(request, maxBytes = 120_000) {
  const text = await request.text();
  if (new TextEncoder().encode(text).byteLength > maxBytes) {
    return { error: "payload_too_large", status: 413 };
  }
  if (!text) return { data: {} };
  try {
    const data = JSON.parse(text);
    if (!data || typeof data !== "object" || Array.isArray(data)) {
      return { error: "invalid_input", status: 400 };
    }
    return { data };
  } catch {
    return { error: "invalid_json", status: 400 };
  }
}

export function findSecretField(value, path = "") {
  if (typeof value === "string") {
    if (FORBIDDEN_SECRET_VALUE.test(value.trim())) return path || "value";
    return null;
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      const hit = findSecretField(value[i], `${path}[${i}]`);
      if (hit) return hit;
    }
    return null;
  }
  if (value && typeof value === "object") {
    for (const [key, nested] of Object.entries(value)) {
      const nextPath = path ? `${path}.${key}` : key;
      if (FORBIDDEN_SECRET_KEY.test(key) && nested !== "" && nested !== null) {
        return nextPath;
      }
      const hit = findSecretField(nested, nextPath);
      if (hit) return hit;
    }
  }
  return null;
}

async function sha256Hex(text) {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

async function callRpc(settings, upstream, rpc, payload, authorization) {
  const headers = {
    apikey: settings.key,
    "Content-Type": "application/json",
  };
  if (authorization) headers.Authorization = authorization;
  try {
    const response = await upstream(settings.url + "/rest/v1/rpc/" + rpc, {
      method: "POST",
      headers,
      body: JSON.stringify(payload ?? {}),
      redirect: "manual",
      signal: AbortSignal.timeout(5000),
    });
    if (response.status >= 300 && response.status < 400) {
      return { error: "storage_unavailable", status: 503 };
    }
    if (response.status === 401 || response.status === 403) {
      return { error: "access_denied", status: response.status };
    }
    if (response.status === 400 || response.status === 409 || response.status === 422) {
      return { error: "invalid_input", status: 400 };
    }
    if (!response.ok) return { error: "storage_unavailable", status: 503 };
    const data = await response.json();
    return { data };
  } catch {
    return { error: "storage_unavailable", status: 503 };
  }
}

function requireAuth(request) {
  const authorization = request.headers.get("Authorization") ?? "";
  if (!/^Bearer [^\s]+$/i.test(authorization)) return null;
  return authorization;
}

function validString(value, min, max) {
  return typeof value === "string" && value.trim().length >= min && value.length <= max;
}

function cleanStringArray(value, maxItems = 8, maxLen = 40) {
  if (!Array.isArray(value) || value.length > maxItems) return null;
  const out = [];
  for (const item of value) {
    if (typeof item !== "string") return null;
    const trimmed = item.trim();
    if (!trimmed || trimmed.length > maxLen) return null;
    out.push(trimmed);
  }
  return out;
}

export async function handle(request, env, upstream = fetch) {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method;
  const settings = pilotSettings(env);

  if (path === "/healthz") {
    if (method !== "GET") return json({ error: "method_not_allowed" }, 405, { Allow: "GET" });
    if (!settings) return json({ error: "pilot_configuration_incomplete" }, 503);
    return json({ status: "ok" });
  }

  if (path === "/api/pilot") {
    if (method !== "GET") return json({ error: "method_not_allowed" }, 405, { Allow: "GET" });
    if (!settings) return json({ error: "pilot_configuration_incomplete" }, 503);
    const out = { enabled: settings.enabled, contact: settings.contact };
    if (settings.enabled) {
      out.url = settings.localDev ? url.origin + "/_local-supabase" : settings.url;
      out.key = settings.key;
      if (settings.localDev) out.localDev = true;
    }
    return json(out);
  }

  // Same-origin auth proxy strictly for local PGlite dev so production CSP never needs localhost.
  if (settings?.localDev && path.startsWith("/_local-supabase/auth/v1/")) {
    const subPath = path.slice("/_local-supabase".length) + url.search;
    const headers = new Headers();
    for (const h of ["authorization", "apikey", "content-type", "x-client-info"]) {
      const val = request.headers.get(h);
      if (val) headers.set(h, val);
    }
    const init = {
      method,
      headers,
      redirect: "manual",
      signal: AbortSignal.timeout(5000),
    };
    if (method !== "GET" && method !== "HEAD") init.body = await request.text();
    const proxied = await upstream(settings.url + subPath, init);
    if (proxied.status >= 300 && proxied.status < 400) {
      return json({ error: "storage_unavailable" }, 503);
    }
    return proxied;
  }

  // Public Marketplace browse works even when account pilot is closed.
  if (path === "/api/marketplace" && method === "GET") {
    if (!settings) return json({ error: "pilot_configuration_incomplete" }, 503);
    if (!settings.enabled) return json({ listings: [], communityEnabled: false });
    const category = url.searchParams.get("category") ?? "";
    const platform = url.searchParams.get("platform") ?? "";
    const search = (url.searchParams.get("q") ?? "").slice(0, 60);
    const auth = requireAuth(request);
    const res = await callRpc(
      settings,
      upstream,
      "browse_marketplace",
      {
        p_category: category || null,
        p_platform: platform || null,
        p_search: search || null,
      },
      auth,
    );
    if (res.error) return json({ error: res.error }, res.status);
    if (!Array.isArray(res.data)) return json({ error: "unexpected_response" }, 502);
    return json({ listings: res.data, communityEnabled: true });
  }

  // Check route recognition & method allowlist before auth/db calls.
  const designMatch = path.match(/^\/api\/designs\/([^/]+)$/);
  const designGrantMatch = path.match(/^\/api\/designs\/([^/]+)\/grants$/);
  const marketItemMatch = path.match(/^\/api\/marketplace\/([^/]+)$/);
  const marketClaimMatch = path.match(/^\/api\/marketplace\/([^/]+)\/claim$/);
  const marketGrantMatch = path.match(/^\/api\/marketplace\/([^/]+)\/grants$/);
  const backupItemMatch = path.match(/^\/api\/backups\/([^/]+)$/);
  const connectionItemMatch = path.match(/^\/api\/connections\/([^/]+)$/);
  const deviceItemMatch = path.match(/^\/api\/devices\/([^/]+)$/);

  let allowed = null;
  if (path === "/api/backup-interest") allowed = ["GET", "PUT", "DELETE"];
  else if (path === "/api/profile") allowed = ["GET", "PUT"];
  else if (path === "/api/designs") allowed = ["GET"];
  else if (designMatch) allowed = ["PUT", "DELETE"];
  else if (designGrantMatch) allowed = ["PUT", "DELETE"];
  else if (path === "/api/marketplace") allowed = ["GET", "POST"];
  else if (marketItemMatch) allowed = ["DELETE"];
  else if (marketClaimMatch) allowed = ["POST"];
  else if (marketGrantMatch) allowed = ["PUT", "DELETE"];
  else if (path === "/api/entitlements") allowed = ["GET"];
  else if (path === "/api/backups") allowed = ["GET", "POST"];
  else if (backupItemMatch) allowed = ["GET", "DELETE"];
  else if (path === "/api/connections") allowed = ["GET"];
  else if (connectionItemMatch) allowed = ["PUT", "DELETE"];
  else if (path === "/api/devices") allowed = ["GET"];
  else if (path === "/api/devices/pair") allowed = ["POST"];
  else if (deviceItemMatch) allowed = ["DELETE"];

  if (!allowed) return json({ error: "not_found" }, 404);
  if (!allowed.includes(method)) {
    return json({ error: "method_not_allowed" }, 405, { Allow: allowed.join(", ") });
  }
  if (!settings) return json({ error: "pilot_configuration_incomplete" }, 503);
  if (!settings.enabled) return json({ error: "pilot_closed" }, 503);

  const auth = requireAuth(request);
  if (!auth) return json({ error: "sign_in_required" }, 401);

  // 1. Legacy/pilot backup interest
  if (path === "/api/backup-interest") {
    const rpc = method === "GET" ? "get_backup_interest" : "set_backup_interest";
    const res = await callRpc(
      settings,
      upstream,
      rpc,
      method === "GET" ? {} : { interested: method === "PUT" },
      auth,
    );
    if (res.error) return json({ error: res.error }, res.status);
    if (typeof res.data !== "boolean") return json({ error: "unexpected_response" }, 502);
    return json({ interested: res.data });
  }

  // 2. Profile
  if (path === "/api/profile") {
    if (method === "GET") {
      const res = await callRpc(settings, upstream, "get_profile", {}, auth);
      if (res.error) return json({ error: res.error }, res.status);
      return json({ profile: res.data });
    }
    const parsed = await readJsonBody(request, 8_000);
    if (parsed.error) return json({ error: parsed.error }, parsed.status);
    const { handle, display_name, bio = "", creator_enabled = false } = parsed.data;
    if (
      typeof handle !== "string" ||
      !HANDLE.test(handle.trim().toLowerCase()) ||
      !validString(display_name, 1, 60) ||
      typeof bio !== "string" ||
      bio.length > 240 ||
      typeof creator_enabled !== "boolean"
    ) {
      return json({ error: "invalid_input" }, 400);
    }
    const res = await callRpc(
      settings,
      upstream,
      "upsert_profile",
      {
        p_handle: handle.trim().toLowerCase(),
        p_display_name: display_name.trim(),
        p_bio: bio,
        p_creator_enabled: creator_enabled,
      },
      auth,
    );
    if (res.error) return json({ error: res.error }, res.status);
    return json({ profile: res.data });
  }

  // 3. Studio designs & private creator grants
  if (path === "/api/designs") {
    const res = await callRpc(settings, upstream, "list_designs", {}, auth);
    if (res.error) return json({ error: res.error }, res.status);
    return json({ designs: Array.isArray(res.data) ? res.data : [] });
  }

  if (designMatch) {
    const id = designMatch[1];
    if (!UUID.test(id)) return json({ error: "invalid_input" }, 400);
    if (method === "DELETE") {
      const res = await callRpc(settings, upstream, "delete_design", { p_id: id }, auth);
      if (res.error) return json({ error: res.error }, res.status);
      return json({ deleted: Boolean(res.data) });
    }
    const parsed = await readJsonBody(request, 12_000);
    if (parsed.error) return json({ error: parsed.error }, parsed.status);
    const { template_kind, title, config } = parsed.data;
    if (
      !STUDIO_KINDS.has(template_kind) ||
      !validString(title, 1, 60) ||
      !config ||
      typeof config !== "object" ||
      Array.isArray(config) ||
      JSON.stringify(config).length > 8000
    ) {
      return json({ error: "invalid_input" }, 400);
    }
    const res = await callRpc(
      settings,
      upstream,
      "save_design",
      { p_id: id, p_template_kind: template_kind, p_title: title.trim(), p_config: config },
      auth,
    );
    if (res.error) return json({ error: res.error }, res.status);
    return json({ saved: Boolean(res.data), id });
  }

  if (designGrantMatch) {
    const id = designGrantMatch[1];
    if (!UUID.test(id)) return json({ error: "invalid_input" }, 400);
    const parsed = await readJsonBody(request, 2_000);
    if (parsed.error) return json({ error: parsed.error }, parsed.status);
    const recipient = parsed.data.recipient;
    if (!validString(recipient, 3, 64)) return json({ error: "invalid_input" }, 400);
    const res = await callRpc(
      settings,
      upstream,
      "set_design_grant",
      { p_design_id: id, p_recipient: recipient.trim(), p_enabled: method === "PUT" },
      auth,
    );
    if (res.error) return json({ error: res.error }, res.status);
    if (!res.data?.ok) {
      const status = res.data?.reason === "not_found" ? 404 : 400;
      return json({ error: res.data?.reason ?? "invalid_input" }, status);
    }
    return json(res.data);
  }

  // 4. Marketplace publish / claim / grant / delete / entitlements
  if (path === "/api/marketplace" && method === "POST") {
    const parsed = await readJsonBody(request, 14_000);
    if (parsed.error) return json({ error: parsed.error }, parsed.status);
    const b = parsed.data;
    const id = b.id && UUID.test(b.id) ? b.id : crypto.randomUUID();
    const platforms = cleanStringArray(b.platforms ?? ["local"], 8, 24);
    const permissions = cleanStringArray(b.permissions ?? [], 8, 32);
    const priceCents = Number(b.price_cents ?? 0);
    if (
      typeof b.slug !== "string" ||
      !SLUG.test(b.slug.trim().toLowerCase()) ||
      !validString(b.title, 2, 70) ||
      !validString(b.summary, 10, 240) ||
      !CATEGORIES.has(b.category) ||
      !platforms ||
      !permissions ||
      !Number.isInteger(priceCents) ||
      priceCents < 0 ||
      priceCents > 250_000 ||
      !CURRENCIES.has(b.currency ?? "USD") ||
      !TEMPLATE_KINDS.has(b.template_kind ?? "clock") ||
      !b.config ||
      typeof b.config !== "object" ||
      Array.isArray(b.config) ||
      !VERSION.test(b.version ?? "1.0.0")
    ) {
      return json({ error: "invalid_input" }, 400);
    }
    const res = await callRpc(
      settings,
      upstream,
      "publish_listing",
      {
        p_id: id,
        p_slug: b.slug.trim().toLowerCase(),
        p_title: b.title.trim(),
        p_summary: b.summary.trim(),
        p_category: b.category,
        p_platforms: platforms,
        p_permissions: permissions,
        p_price_cents: priceCents,
        p_currency: b.currency ?? "USD",
        p_template_kind: b.template_kind ?? "clock",
        p_config: b.config,
        p_version: (b.version ?? "1.0.0").replace(/^v/, ""),
        p_status: b.status === "unlisted" ? "unlisted" : "published",
      },
      auth,
    );
    if (res.error) return json({ error: res.error }, res.status);
    return json({ published: Boolean(res.data), id }, 201);
  }

  if (marketItemMatch) {
    const id = marketItemMatch[1];
    if (!UUID.test(id)) return json({ error: "invalid_input" }, 400);
    const res = await callRpc(settings, upstream, "delete_listing", { p_id: id }, auth);
    if (res.error) return json({ error: res.error }, res.status);
    return json({ deleted: Boolean(res.data) });
  }

  if (marketClaimMatch) {
    const id = marketClaimMatch[1];
    if (!UUID.test(id)) return json({ error: "invalid_input" }, 400);
    const res = await callRpc(settings, upstream, "claim_free_listing", { p_listing_id: id }, auth);
    if (res.error) return json({ error: res.error }, res.status);
    if (!res.data?.ok) {
      const status = res.data?.reason === "payment_required" ? 402 : 404;
      return json({ error: res.data?.reason ?? "cannot_claim" }, status);
    }
    return json(res.data);
  }

  if (marketGrantMatch) {
    const id = marketGrantMatch[1];
    if (!UUID.test(id)) return json({ error: "invalid_input" }, 400);
    const parsed = await readJsonBody(request, 2_000);
    if (parsed.error) return json({ error: parsed.error }, parsed.status);
    if (!validString(parsed.data.recipient, 3, 64)) return json({ error: "invalid_input" }, 400);
    const res = await callRpc(
      settings,
      upstream,
      "grant_listing_access",
      {
        p_listing_id: id,
        p_recipient: parsed.data.recipient.trim(),
        p_enabled: method === "PUT",
      },
      auth,
    );
    if (res.error) return json({ error: res.error }, res.status);
    if (!res.data?.ok) {
      const status = res.data?.reason === "not_found" ? 404 : 400;
      return json({ error: res.data?.reason ?? "invalid_input" }, status);
    }
    return json(res.data);
  }

  if (path === "/api/entitlements") {
    const res = await callRpc(settings, upstream, "my_entitlements", {}, auth);
    if (res.error) return json({ error: res.error }, res.status);
    return json(res.data ?? { published: [], unlocked: [] });
  }

  // 5. Cloud Backups (100 KB cap + secret field scanner)
  if (path === "/api/backups") {
    if (method === "GET") {
      const res = await callRpc(settings, upstream, "list_backups", {}, auth);
      if (res.error) return json({ error: res.error }, res.status);
      return json({ backups: Array.isArray(res.data) ? res.data : [], maxBytes: 100_000, maxSnapshots: 5 });
    }
    const parsed = await readJsonBody(request, 110_000);
    if (parsed.error) return json({ error: parsed.error }, parsed.status);
    const { label, desktop_version = "v1.10.1", schema_version = 1, payload } = parsed.data;
    if (
      !validString(label, 1, 80) ||
      typeof desktop_version !== "string" ||
      !VERSION.test(desktop_version) ||
      !Number.isInteger(schema_version) ||
      schema_version < 1 ||
      schema_version > 10 ||
      !payload ||
      typeof payload !== "object" ||
      Array.isArray(payload)
    ) {
      return json({ error: "invalid_input" }, 400);
    }
    const secretHit = findSecretField(payload);
    if (secretHit) {
      return json({ error: "secret_field_blocked", field: secretHit }, 400);
    }
    const canonical = JSON.stringify(payload);
    const sizeBytes = new TextEncoder().encode(canonical).byteLength;
    if (sizeBytes === 0 || sizeBytes > 100_000) {
      return json({ error: "backup_too_large", maxBytes: 100_000 }, 413);
    }
    const checksum = await sha256Hex(canonical);
    const summary = {
      actions: Array.isArray(payload.actions) ? payload.actions.length : 0,
      commands: Array.isArray(payload.commands) ? payload.commands.length : 0,
      timers: Array.isArray(payload.timers) ? payload.timers.length : 0,
      overlays: Array.isArray(payload.overlays) ? payload.overlays.length : 0,
      groups: Array.isArray(payload.groups) ? payload.groups.length : 0,
    };
    const id = crypto.randomUUID();
    const res = await callRpc(
      settings,
      upstream,
      "save_backup",
      {
        p_id: id,
        p_label: label.trim(),
        p_desktop_version: desktop_version,
        p_schema_version: schema_version,
        p_size_bytes: sizeBytes,
        p_checksum_sha256: checksum,
        p_summary: summary,
        p_payload: payload,
      },
      auth,
    );
    if (res.error) return json({ error: res.error }, res.status);
    if (!res.data?.ok) {
      return json({ error: res.data?.reason ?? "backup_rejected" }, 409);
    }
    return json({ id, checksum_sha256: checksum, size_bytes: sizeBytes, summary }, 201);
  }

  if (backupItemMatch) {
    const id = backupItemMatch[1];
    if (!UUID.test(id)) return json({ error: "invalid_input" }, 400);
    if (method === "GET") {
      const res = await callRpc(settings, upstream, "get_backup", { p_id: id }, auth);
      if (res.error) return json({ error: res.error }, res.status);
      if (!res.data) return json({ error: "not_found" }, 404);
      return json({ backup: res.data });
    }
    const res = await callRpc(settings, upstream, "delete_backup", { p_id: id }, auth);
    if (res.error) return json({ error: res.error }, res.status);
    return json({ deleted: Boolean(res.data) });
  }

  // 6. Managed OAuth Platform Connections
  if (path === "/api/connections") {
    const res = await callRpc(settings, upstream, "list_connections", {}, auth);
    if (res.error) return json({ error: res.error }, res.status);
    return json({ connections: Array.isArray(res.data) ? res.data : [] });
  }

  if (connectionItemMatch) {
    const provider = connectionItemMatch[1].toLowerCase();
    if (!PROVIDERS.has(provider)) return json({ error: "not_found" }, 404);
    if (method === "DELETE") {
      const role = url.searchParams.get("role") ?? "broadcaster";
      if (!ROLES.has(role)) return json({ error: "invalid_input" }, 400);
      const res = await callRpc(
        settings,
        upstream,
        "disconnect_provider",
        { p_provider: provider, p_role: role },
        auth,
      );
      if (res.error) return json({ error: res.error }, res.status);
      return json({ disconnected: Boolean(res.data), provider, role });
    }
    if (!settings.localDev) {
      return json({ error: "oauth_not_configured" }, 501);
    }
    const parsed = await readJsonBody(request, 4_000);
    if (parsed.error) return json({ error: parsed.error }, parsed.status);
    const {
      role = "broadcaster",
      status = "connected",
      external_id = "",
      external_name = "",
      scopes = [],
    } = parsed.data;
    const cleanScopes = cleanStringArray(scopes, 24, 64);
    if (
      !ROLES.has(role) ||
      !CONNECTION_STATES.has(status) ||
      typeof external_id !== "string" ||
      external_id.length > 120 ||
      typeof external_name !== "string" ||
      external_name.length > 120 ||
      !cleanScopes
    ) {
      return json({ error: "invalid_input" }, 400);
    }
    const res = await callRpc(
      settings,
      upstream,
      "set_connection_state",
      {
        p_provider: provider,
        p_role: role,
        p_status: status,
        p_external_id: external_id.trim(),
        p_external_name: external_name.trim(),
        p_scopes: cleanScopes,
        p_expires_at: null,
      },
      auth,
    );
    if (res.error) return json({ error: res.error }, res.status);
    return json(res.data);
  }

  // 7. Paired Desktop Devices
  if (path === "/api/devices") {
    const res = await callRpc(settings, upstream, "list_devices", {}, auth);
    if (res.error) return json({ error: res.error }, res.status);
    return json({ devices: Array.isArray(res.data) ? res.data : [] });
  }

  if (path === "/api/devices/pair") {
    const parsed = await readJsonBody(request, 2_000);
    if (parsed.error) return json({ error: parsed.error }, parsed.status);
    const { device_name, platform = "linux", app_version = "v1.10.1" } = parsed.data;
    if (
      !validString(device_name, 1, 60) ||
      !PLATFORMS.has(platform) ||
      !VERSION.test(app_version)
    ) {
      return json({ error: "invalid_input" }, 400);
    }
    const id = crypto.randomUUID();
    const fingerprint = "sz_" + crypto.randomUUID().replace(/-/g, "").slice(0, 16);
    const res = await callRpc(
      settings,
      upstream,
      "pair_device",
      {
        p_id: id,
        p_device_name: device_name.trim(),
        p_platform: platform,
        p_app_version: app_version,
        p_fingerprint: fingerprint,
      },
      auth,
    );
    if (res.error) return json({ error: res.error }, res.status);
    if (!res.data?.ok) {
      return json({ error: res.data?.reason ?? "device_rejected" }, 409);
    }
    return json({ id, pairing_fingerprint: fingerprint, paired: true }, 201);
  }

  if (deviceItemMatch) {
    const id = deviceItemMatch[1];
    if (!UUID.test(id)) return json({ error: "invalid_input" }, 400);
    const res = await callRpc(settings, upstream, "revoke_device", { p_id: id }, auth);
    if (res.error) return json({ error: res.error }, res.status);
    return json({ revoked: Boolean(res.data) });
  }

  return json({ error: "not_found" }, 404);
}

export default {
  fetch(request, env) {
    return handle(request, env);
  },
};
