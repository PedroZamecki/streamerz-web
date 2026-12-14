const BASE = "/api/v1/desktop";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BASE64URL_256 = /^[A-Za-z0-9_-]{43}$/;
const STATE = /^[A-Za-z0-9_-]{43,128}$/;
const VERIFIER = /^[A-Za-z0-9._~-]{43,128}$/;
const VERSION = /^v?[0-9]+\.[0-9]+\.[0-9]+$/;
const LOOPBACK = /^http:\/\/127\.0\.0\.1:([1-9][0-9]{0,4})\/callback$/;
const ACCESS = /^sza_[A-Za-z0-9_-]{43}$/;
const REFRESH = /^szr_[A-Za-z0-9_-]{43}$/;
const CODE = /^szc_[A-Za-z0-9_-]{43}$/;
const LEGACY_JWT = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;

export function desktopSecret(env) {
  if (env.DESKTOP_ENABLED !== "true") return null;
  if (/^sb_secret_[A-Za-z0-9_-]+$/.test(env.SUPABASE_SECRET_KEY ?? "")) {
    return env.SUPABASE_SECRET_KEY;
  }
  if (LEGACY_JWT.test(env.SUPABASE_SERVICE_ROLE_KEY ?? "")) {
    return env.SUPABASE_SERVICE_ROLE_KEY;
  }
  return null;
}

function base64url(bytes) {
  return btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

function token(prefix) {
  return prefix + base64url(crypto.getRandomValues(new Uint8Array(32)));
}

async function digest(value) {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
}

async function digestHex(value) {
  return Array.from(await digest(value), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function validLoopback(value) {
  if (typeof value !== "string") return false;
  const match = value.match(LOOPBACK);
  return Boolean(match && Number(match[1]) <= 65535);
}

async function browserAccount(request, settings, upstream) {
  const authorization = request.headers.get("Authorization") ?? "";
  if (authorization.length > 8192 || !/^Bearer [\w.-]+$/.test(authorization)) {
    return { error: "sign_in_required", status: 401 };
  }
  try {
    const response = await upstream(settings.url + "/auth/v1/user", {
      headers: { apikey: settings.key, Authorization: authorization },
      redirect: "manual",
      signal: AbortSignal.timeout(5000),
    });
    if (response.status === 401 || response.status === 403) {
      return { error: "sign_in_required", status: 401 };
    }
    if (!response.ok) return { error: "account_unavailable", status: 503 };
    const { id, is_anonymous } = await response.json();
    if (typeof id !== "string" || !UUID.test(id) || is_anonymous) {
      return { error: "sign_in_required", status: 401 };
    }
    return { id };
  } catch {
    return { error: "account_unavailable", status: 503 };
  }
}

export async function handleDesktop(request, env, upstream, handleDomain, helpers) {
  const { json, readJsonBody, callRpc, settings } = helpers;
  const url = new URL(request.url);
  const path = url.pathname;
  const { method } = request;
  const secret = desktopSecret(env);
  if (!settings?.enabled || !secret) {
    return json({ error: "desktop_unavailable" }, 503);
  }
  // Cloudflare supplies its client address at ingress. Never use forwarded client-controlled headers.
  const source = request.headers.get("CF-Connecting-IP") ??
    (env.ALLOW_LOCAL_SUPABASE === "true" ? "local" : "unknown");
  if (env.DESKTOP_EDGE_LIMIT) {
    try {
      const { success } = await env.DESKTOP_EDGE_LIMIT.limit({ key: source });
      if (!success) return json({ error: "rate_limited" }, 429, { "Retry-After": "60" });
    } catch {
      return json({ error: "desktop_unavailable" }, 503);
    }
  }
  const privileged = { url: settings.url, key: secret };
  const rpcAuthorization = LEGACY_JWT.test(secret) ? "Bearer " + secret : null;
  const rpc = (name, body) => callRpc(privileged, upstream, name, body, rpcAuthorization);
  const errorResponse = (result) => json({ error: result.error }, result.status);
  const invalid = () => json({ error: "invalid_input" }, 400);
  const invalidGrant = () => json({ error: "invalid_grant" }, 401);
  const only = (allow) => json({ error: "method_not_allowed" }, 405, { Allow: allow });

  if (path === BASE + "/pair/start") {
    if (method !== "POST") return only("POST");
    const parsed = await readJsonBody(request, 2000);
    if (parsed.error) return errorResponse(parsed);
    const { device_name, platform, app_version, redirect_uri, state, code_challenge } = parsed.data;
    if (
      typeof device_name !== "string" ||
      !device_name.trim() || device_name.length > 60 || /[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(device_name) ||
      (platform !== "linux" && platform !== "windows") ||
      typeof app_version !== "string" || app_version.length > 30 || !VERSION.test(app_version) ||
      !validLoopback(redirect_uri) ||
      typeof state !== "string" || !STATE.test(state) ||
      typeof code_challenge !== "string" || !BASE64URL_256.test(code_challenge)
    ) return invalid();

    const id = crypto.randomUUID();
    const verificationPhrase = (crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).toString().padStart(6, "0");
    const result = await rpc("desktop_pair_start", {
      p_id: id,
      p_device_name: device_name.trim(),
      p_platform: platform,
      p_app_version: app_version,
      p_redirect_uri: redirect_uri,
      p_state: state,
      p_code_challenge: code_challenge,
      p_verification_phrase: verificationPhrase,
      p_source_digest: await digestHex(secret + ":" + source),
    });
    if (result.error) return errorResponse(result);
    if (result.data !== true) {
      return json({ error: "pairing_rate_limited" }, 429, { "Retry-After": "300" });
    }
    const authorizationUrl = new URL("/account/", url.origin);
    authorizationUrl.searchParams.set("pair", id);
    return json({ authorization_url: authorizationUrl.href, verification_phrase: verificationPhrase }, 201);
  }

  const pairMatch = path.match(/^\/api\/v1\/desktop\/pair\/([a-f0-9-]+)(?:\/(approve|deny))?$/i);
  if (pairMatch && UUID.test(pairMatch[1])) {
    const [, id, decision] = pairMatch;
    if (method !== (decision ? "POST" : "GET")) return only(decision ? "POST" : "GET");
    if (decision && request.headers.get("Origin") !== url.origin) {
      return json({ error: "origin_denied" }, 403);
    }
    const browser = await browserAccount(request, settings, upstream);
    if (browser.error) return errorResponse(browser);
    if (!decision) {
      const result = await rpc("desktop_pair_details", { p_id: id });
      if (result.error) return errorResponse(result);
      if (!result.data) return json({ error: "pairing_unavailable" }, 404);
      return json(result.data);
    }
    const code = decision === "approve" ? token("szc_") : null;
    const result = await rpc("desktop_pair_decide", {
      p_id: id, p_owner: browser.id, p_code_digest: code ? await digestHex(code) : null,
    });
    if (result.error) return errorResponse(result);
    if (!result.data) return json({ error: "pairing_unavailable" }, 404);
    if (!validLoopback(result.data.redirect_uri)) return errorResponse({ error: "storage_unavailable", status: 503 });
    const callback = new URL(result.data.redirect_uri);
    callback.searchParams.set("state", result.data.state);
    if (code) callback.searchParams.set("code", code);
    else callback.searchParams.set("error", "access_denied");
    return json({ callback_url: callback.href });
  }

  if (path === BASE + "/token") {
    if (method !== "POST") return only("POST");
    const parsed = await readJsonBody(request, 2000);
    if (parsed.error) return errorResponse(parsed);
    const { grant_type, code, code_verifier, redirect_uri, refresh_token } = parsed.data;
    const access = token("sza_");
    const refresh = token("szr_");
    const accessDigest = await digestHex(access);
    const refreshDigest = await digestHex(refresh);
    let result;
    if (grant_type === "authorization_code") {
      if (
        typeof code !== "string" || !CODE.test(code) ||
        typeof code_verifier !== "string" || !VERIFIER.test(code_verifier) ||
        !validLoopback(redirect_uri)
      ) return invalid();
      result = await rpc("desktop_pair_exchange", {
        p_code_digest: await digestHex(code),
        p_code_challenge: base64url(await digest(code_verifier)),
        p_redirect_uri: redirect_uri,
        p_device_id: crypto.randomUUID(),
        p_access_digest: accessDigest,
        p_refresh_digest: refreshDigest,
      });
    } else if (grant_type === "refresh_token") {
      if (typeof refresh_token !== "string" || !REFRESH.test(refresh_token)) return invalid();
      result = await rpc("desktop_session_refresh", {
        p_refresh_digest: await digestHex(refresh_token),
        p_access_digest: accessDigest,
        p_next_refresh_digest: refreshDigest,
      });
    } else {
      return invalid();
    }
    if (result.error) return errorResponse(result);
    if (result.data?.reason === "device_limit_reached") {
      return json({ error: "device_limit_reached" }, 409);
    }
    if (!result.data?.ok) return invalidGrant();
    return json({
      access_token: access, refresh_token: refresh, expires_in: result.data.expires_in ?? 600,
    });
  }

  if (path === BASE + "/account" && method !== "GET") return only("GET");
  if (path === BASE + "/session" && method !== "DELETE") return only("DELETE");
  const access = request.headers.get("Authorization")?.match(/^Bearer ([\w-]+)$/i)?.[1];
  if (!access || !ACCESS.test(access)) return json({ error: "sign_in_required" }, 401);
  const accessDigest = await digestHex(access);
  if (path === BASE + "/session") {
    const result = await rpc("desktop_session_end", { p_access_digest: accessDigest });
    if (result.error) return errorResponse(result);
    if (result.data !== true) return invalidGrant();
    return json({ revoked: true });
  }
  const result = await rpc("desktop_session_account", { p_access_digest: accessDigest });
  if (result.error) return errorResponse(result);
  if (!result.data) return invalidGrant();

  if (path === BASE + "/account") return json(result.data);
  const session = { ...result.data, access_digest: accessDigest };
  return (await handleDomain({ request, path, method, session, rpc, json, readJsonBody, env, upstream }))
    ?? json({ error: "not_found" }, 404);
}
