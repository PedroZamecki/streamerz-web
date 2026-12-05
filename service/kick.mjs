const KICK_TOKEN_URL = "https://id.kick.com/oauth/token";
const DEFAULT_REDIRECT_URI = "http://localhost:47815/kick/callback";
const MAX_BODY_BYTES = 4096;
const KICK_TIMEOUT_MS = 10_000;

const CODE_RE = /^[A-Za-z0-9._~-]{1,512}$/;
const VERIFIER_RE = /^[A-Za-z0-9._~-]{43,128}$/;
const REFRESH_TOKEN_RE = /^[A-Za-z0-9._~+/=-]{1,2048}$/;

function isJsonContentType(request) {
  const raw = request.headers.get("Content-Type") ?? "";
  const mediaType = raw.split(";", 1)[0].trim().toLowerCase();
  return mediaType === "application/json";
}

function allowedRedirectUris(env) {
  const raw =
    typeof env.KICK_REDIRECT_URIS === "string" && env.KICK_REDIRECT_URIS.trim()
      ? env.KICK_REDIRECT_URIS
      : DEFAULT_REDIRECT_URI;
  return new Set(
    raw
      .split(",")
      .map((uri) => uri.trim())
      .filter(Boolean),
  );
}

function filterTokenResponse(data) {
  if (!data || typeof data !== "object" || Array.isArray(data)) return null;
  const { access_token, refresh_token, scope, token_type } = data;
  // Kick's examples leave the lifetime blank, so a numeric string is accepted as well as a number.
  const expires_in =
    typeof data.expires_in === "string" && /^[1-9][0-9]{0,9}$/.test(data.expires_in)
      ? Number(data.expires_in)
      : data.expires_in;
  if (
    typeof access_token !== "string" ||
    access_token.length === 0 ||
    typeof refresh_token !== "string" ||
    refresh_token.length === 0 ||
    typeof expires_in !== "number" ||
    !Number.isSafeInteger(expires_in) ||
    expires_in <= 0 ||
    typeof scope !== "string" ||
    typeof token_type !== "string" ||
    token_type.length === 0
  ) {
    return null;
  }
  return { access_token, refresh_token, expires_in, scope, token_type };
}

export async function handleKick(request, env, upstream, helpers) {
  const { json, readJsonBody } = helpers;
  const path = new URL(request.url).pathname;
  const isToken = path === "/api/v1/kick/token";
  const isRefresh = path === "/api/v1/kick/refresh";

  if ((!isToken && !isRefresh) || env.KICK_ENABLED !== "true") {
    return json({ error: "not_found" }, 404);
  }

  if (request.method !== "POST") {
    return json({ error: "method_not_allowed" }, 405, { Allow: "POST" });
  }

  if (request.headers.has("Origin")) {
    return json({ error: "origin_denied" }, 403);
  }

  const clientId = typeof env.KICK_CLIENT_ID === "string" ? env.KICK_CLIENT_ID.trim() : "";
  const clientSecret =
    typeof env.KICK_CLIENT_SECRET === "string" ? env.KICK_CLIENT_SECRET.trim() : "";
  if (!clientId || !clientSecret) {
    return json({ error: "kick_unavailable" }, 503);
  }

  // Cloudflare supplies its client address at ingress. Never use forwarded client-controlled headers.
  const source =
    request.headers.get("CF-Connecting-IP") ??
    (env.ALLOW_LOCAL_SUPABASE === "true" ? "local" : "unknown");
  if (env.KICK_EDGE_LIMIT) {
    try {
      const { success } = await env.KICK_EDGE_LIMIT.limit({ key: source });
      if (!success) return json({ error: "rate_limited" }, 429, { "Retry-After": "60" });
    } catch {
      return json({ error: "kick_unavailable" }, 503);
    }
  }

  if (!isJsonContentType(request)) {
    return json({ error: "unsupported_media_type" }, 415);
  }

  const parsed = await readJsonBody(request, MAX_BODY_BYTES);
  if (parsed.error) {
    return json({ error: parsed.error }, parsed.status);
  }

  let params;
  if (isToken) {
    const { code, code_verifier, redirect_uri } = parsed.data;
    const allowedUris = allowedRedirectUris(env);
    if (
      typeof code !== "string" ||
      !CODE_RE.test(code) ||
      typeof code_verifier !== "string" ||
      !VERIFIER_RE.test(code_verifier) ||
      typeof redirect_uri !== "string" ||
      !allowedUris.has(redirect_uri)
    ) {
      return json({ error: "invalid_input" }, 400);
    }
    params = new URLSearchParams({
      grant_type: "authorization_code",
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri,
      code_verifier,
      code,
    });
  } else {
    const { refresh_token } = parsed.data;
    if (typeof refresh_token !== "string" || !REFRESH_TOKEN_RE.test(refresh_token)) {
      return json({ error: "invalid_input" }, 400);
    }
    params = new URLSearchParams({
      grant_type: "refresh_token",
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token,
    });
  }

  let response;
  try {
    response = await upstream(KICK_TOKEN_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json",
      },
      body: params.toString(),
      redirect: "manual",
      signal: AbortSignal.timeout(KICK_TIMEOUT_MS),
    });
  } catch {
    return json({ error: "kick_upstream" }, 502);
  }

  if (response.status >= 300 && response.status < 400) {
    await response.body?.cancel?.().catch(() => {});
    return json({ error: "kick_upstream" }, 502);
  }
  if (response.status === 400 || response.status === 401 || response.status === 403) {
    await response.body?.cancel?.().catch(() => {});
    return json({ error: "kick_rejected" }, 400);
  }
  if (response.status !== 200) {
    await response.body?.cancel?.().catch(() => {});
    return json({ error: "kick_upstream" }, 502);
  }

  let raw;
  try {
    raw = await response.json();
  } catch {
    return json({ error: "kick_upstream" }, 502);
  }

  const filtered = filterTokenResponse(raw);
  if (!filtered) {
    return json({ error: "kick_upstream" }, 502);
  }
  return json(filtered);
}
