export { KickFollows } from "./kick-follows.mjs";
import { hook, kickEvent, followsEnabled } from "./kick-follows.mjs";
import { API_HEADERS } from "./http.mjs";
import { SETUP_PATH, setupEnabled } from "./desktop-setup.mjs";
import { desktopSecret, handleDesktop } from "./desktop.mjs";
import { handleDesktopDomain } from "./desktop-domain.mjs";
import { handleKick } from "./kick.mjs";
import { handleStreamlabs } from "./streamlabs.mjs";
import { handleStreamElements } from "./streamelements.mjs";
import { downloads, repo } from "../src/lib/release.js";
import { siteOrigin } from "../src/lib/site.js";
import { LANGUAGE_COOKIE, LOCALE_PREFIX, negotiateLocale, splitLocalePath } from "../src/lib/locale.js";

const RELEASE_TAG_PREFIX = repo + "/releases/tag/";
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
    headers: { ...API_HEADERS, ...headers },
  });
}

function isLoopbackHost(hostname) {
  return hostname === "127.0.0.1" || hostname === "localhost" || hostname === "[::1]";
}

function pilotSettings(env) {
  const contact = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(env.PILOT_CONTACT ?? "")
    ? env.PILOT_CONTACT
    : null;
  const openSignups = env.PILOT_OPEN_SIGNUPS === "true";
  if (env.PILOT_ENABLED !== "true") {
    return { enabled: false, contact, openSignups };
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
    openSignups,
    url: origin.origin,
    key: env.SUPABASE_PUBLISHABLE_KEY,
  };
}

async function readJsonBody(request, maxBytes = 120_000, raw = false) {
  if (Number(request.headers.get("Content-Length")) > maxBytes) {
    return { error: "payload_too_large", status: 413 };
  }
  if (!request.body) return { data: {} };
  const reader = request.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  try {
    let byteCount = 0;
    let text = "";
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      byteCount += value.byteLength;
      if (byteCount > maxBytes) {
        await reader.cancel();
        return { error: "payload_too_large", status: 413 };
      }
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
    if (!text) return { data: {} };
    const data = JSON.parse(text);
    if (!data || typeof data !== "object" || Array.isArray(data)) {
      return { error: "invalid_input", status: 400 };
    }
    return raw ? { data, raw: text } : { data };
  } catch {
    return { error: "invalid_json", status: 400 };
  }
}

export function findSecretField(value, path = "", depth = 0) {
  if (depth > 64) return path || "value";
  if (typeof value === "string") {
    if (FORBIDDEN_SECRET_VALUE.test(value.trim())) return path || "value";
    return null;
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      const hit = findSecretField(value[i], `${path}[${i}]`, depth + 1);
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
      const hit = findSecretField(nested, nextPath, depth + 1);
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

// Where the Kick webhook relay on its own server lives, when there is one (vps-relay/).
function relayOrigin(value) {
  const url = URL.parse(value?.trim() ?? "");
  return url?.protocol === "https:" && url.href === url.origin + "/" ? url.origin : null;
}

// What the desktop may use, read once when it needs it (before a sign-in opens the browser).
// A helper counts only with its switch on and both halves of its app set, so the desktop never
// sends a user through a provider login whose exchange can only fail here.
export function capabilities(env) {
  const set = (value) => typeof value === "string" && value.trim() !== "";
  const helper = (prefix) =>
    env[`${prefix}_ENABLED`] === "true" && set(env[`${prefix}_CLIENT_ID`]) && set(env[`${prefix}_CLIENT_SECRET`]);
  return {
    version: 1,
    ...(relayOrigin(env.KICK_RELAY_VPS_URL) && { kickRelayOrigin: relayOrigin(env.KICK_RELAY_VPS_URL) }),
    account: !!pilotSettings(env)?.enabled && env.DESKTOP_ENABLED === "true",
    kickFollows: !!pilotSettings(env)?.enabled && !!desktopSecret(env) && followsEnabled(env),
    setupBackup: !!pilotSettings(env)?.enabled && !!desktopSecret(env) && setupEnabled(env),
    helpers: {
      kick: helper("KICK"),
      streamlabs: helper("STREAMLABS"),
      streamelements: helper("STREAMELEMENTS"),
    },
  };
}

export async function handle(request, env, upstream = fetch) {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method;

  if (path === "/api/releases/latest") {
    if (method !== "GET") return json({ error: "method_not_allowed" }, 405, { Allow: "GET" });
    let tag = null;
    try {
      // Read GitHub's latest stable release redirect without the REST API quota.
      const response = await upstream(downloads, {
        redirect: "manual",
        signal: AbortSignal.timeout(3000),
        cf: { cacheEverything: true, cacheTtlByStatus: { "301-308": 900, "400-599": 60 } },
      });
      if (response.status >= 300 && response.status < 400) {
        const target = URL.parse(response.headers.get("Location") ?? "", downloads);
        if (target?.href.startsWith(RELEASE_TAG_PREFIX)) {
          const version = target.href.slice(RELEASE_TAG_PREFIX.length);
          if (/^v?[0-9]+\.[0-9]+\.[0-9]+$/.test(version)) tag = version;
        }
      }
    } catch {
      // Keep the GitHub latest download links usable during upstream outages.
    }
    return json({ tag }, 200, { "Cache-Control": tag ? "public, max-age=300" : "public, max-age=60" });
  }

  if (path === "/api/v1/capabilities") {
    if (method !== "GET") return json({ error: "method_not_allowed" }, 405, { Allow: "GET" });
    return json(capabilities(env), 200, { "Cache-Control": "public, max-age=60" });
  }

  if (path === hook) return kickEvent(request, env, upstream, readJsonBody);
  if (path.startsWith("/api/v1/kick/")) {
    return handleKick(request, env, upstream, { json, readJsonBody });
  }

  if (path.startsWith("/api/v1/streamlabs/")) {
    return handleStreamlabs(request, env, upstream, { json, readJsonBody });
  }

  if (path.startsWith("/api/v1/streamelements/")) {
    return handleStreamElements(request, env, upstream, { json, readJsonBody });
  }

  const settings = pilotSettings(env);

  // Answer before sign-in so a disabled feature looks the same to everyone.
  if (path.startsWith(SETUP_PATH) && !setupEnabled(env)) {
    return json({ error: "setup_backup_disabled" }, 404);
  }

  if (path.startsWith("/api/v1/desktop/")) {
    return handleDesktop(request, env, upstream, handleDesktopDomain, {
      settings, json, readJsonBody, callRpc,
    });
  }

  if (path === "/healthz") {
    if (method !== "GET") return json({ error: "method_not_allowed" }, 405, { Allow: "GET" });
    if (!settings) return json({ error: "pilot_configuration_incomplete" }, 503);
    return json({ status: "ok" });
  }

  if (path === "/api/pilot") {
    if (method !== "GET") return json({ error: "method_not_allowed" }, 405, { Allow: "GET" });
    if (!settings) return json({ error: "pilot_configuration_incomplete" }, 503);
    const out = {
      enabled: settings.enabled,
      contact: settings.contact,
      openSignups: settings.openSignups,
    };
    if (settings.enabled) {
      out.url = settings.url;
      out.key = settings.key;
      if (env.PILOT_GOOGLE_ENABLED === "true") out.googleEnabled = true;
      if (desktopSecret(env)) out.desktopEnabled = true;
    }
    return json(out);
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
      const reason = res.data?.reason ?? "backup_rejected";
      const status = reason === "backup_too_large" ? 413 : reason === "secret_field_blocked" ? 400 : 409;
      return json({ error: reason }, status);
    }
    return json({
      id,
      checksum_sha256: res.data.checksum_sha256 ?? checksum,
      size_bytes: res.data.size_bytes ?? sizeBytes,
      summary: res.data.summary ?? summary,
    }, 201);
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
    return json({ error: "oauth_not_configured" }, 501);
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
    const url = new URL(request.url);
    // The same page over http would be a second copy of the site to a search engine.
    if (url.protocol === "http:" && url.origin === siteOrigin.replace("https:", "http:")) {
      url.protocol = "https:";
      const status = request.method === "GET" || request.method === "HEAD" ? 301 : 308;
      return new Response(null, { status, headers: { Location: url.href } });
    }
    if (url.pathname === "/account/" || url.pathname === "/account") {
      const pair = url.searchParams.get("pair");
      // Existing desktop releases validate the old host before opening the browser.
      if (request.method === "GET" && url.hostname === "streamerz.streamerz-web.workers.dev" &&
          url.searchParams.size === 1 && UUID.test(pair ?? "")) {
        const target = new URL("/account/", siteOrigin);
        target.searchParams.set("pair", pair);
        return new Response(null, {
          status: 302,
          headers: { Location: target.href, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" },
        });
      }
    }
    if (url.pathname === "/healthz" || url.pathname.startsWith("/api/")) return handle(request, env);
    return servePage(request, env);
  },
};

/** Serves a built page in the visitor's language at its plain URL. */
export async function servePage(request, env) {
  const url = new URL(request.url);
  const built = splitLocalePath(url.pathname);
  if (built.locale !== "en") {
    // Search engines read Portuguese at /pt-br/. A person who lands there keeps that language at the plain URLs.
    const found = await env.ASSETS.fetch(request);
    if (found.status === 404) return Response.redirect(new URL(built.path + url.search, url).href, 302);
    const page = new Response(found.body, found);
    page.headers.append("Set-Cookie", `${LANGUAGE_COOKIE}=${built.locale}; Path=/; Max-Age=31536000; SameSite=Lax; Secure`);
    page.headers.set("Content-Language", built.locale);
    if (url.hostname.endsWith(".workers.dev")) page.headers.set("X-Robots-Tag", "noindex");
    return page;
  }

  const locale = negotiateLocale(request.headers.get("Cookie"), request.headers.get("Accept-Language"));
  let response = null;
  let served = "en";
  if (locale !== "en" && (request.method === "GET" || request.method === "HEAD")) {
    const translated = new URL(url);
    translated.pathname = LOCALE_PREFIX[locale] + url.pathname;
    const candidate = await env.ASSETS.fetch(new Request(translated, request));
    // Untranslated pages and asset redirects fall back to the English build. 304: the browser has this page already.
    if (candidate.status === 200 || candidate.status === 304) {
      response = candidate;
      served = locale;
    }
  }
  response ??= await env.ASSETS.fetch(request);
  if (!(response.headers.get("Content-Type") ?? "").startsWith("text/html")) return response;

  const page = new Response(response.body, response);
  if (url.hostname.endsWith(".workers.dev")) page.headers.set("X-Robots-Tag", "noindex");
  page.headers.append("Vary", "Accept-Language, Cookie");
  page.headers.set("Content-Language", served);
  return page;
}
