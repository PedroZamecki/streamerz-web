const MAX_BODY_BYTES = 4096;
const UPSTREAM_TIMEOUT_MS = 10_000;

const CODE_RE = /^[A-Za-z0-9._~-]{1,512}$/;
const VERIFIER_RE = /^[A-Za-z0-9._~-]{43,128}$/;
const REFRESH_TOKEN_RE = /^[A-Za-z0-9._~+/=-]{1,2048}$/;

function isJsonContentType(request) {
  const raw = request.headers.get("Content-Type") ?? "";
  const mediaType = raw.split(";", 1)[0].trim().toLowerCase();
  return mediaType === "application/json";
}

function allowedRedirectUris(env, redirectUrisKey, defaultRedirectUri) {
  const raw =
    typeof env[redirectUrisKey] === "string" && env[redirectUrisKey].trim()
      ? env[redirectUrisKey]
      : defaultRedirectUri;
  return new Set(
    raw
      .split(",")
      .map((uri) => uri.trim())
      .filter(Boolean),
  );
}

function filterTokenResponse(data, strictResponse) {
  if (!data || typeof data !== "object" || Array.isArray(data)) return null;
  const { access_token, refresh_token, scope, token_type } = data;
  if (typeof access_token !== "string" || access_token.length === 0) {
    return null;
  }

  const out = { access_token };

  if (refresh_token !== undefined) {
    if (typeof refresh_token !== "string" || refresh_token.length === 0) return null;
    out.refresh_token = refresh_token;
  } else if (strictResponse) {
    return null;
  }

  if (data.expires_in !== undefined) {
    // Some providers serialize lifetimes as numeric strings, so accept positive integer strings too.
    const expires_in =
      typeof data.expires_in === "string" && /^[1-9][0-9]{0,9}$/.test(data.expires_in)
        ? Number(data.expires_in)
        : data.expires_in;
    if (typeof expires_in !== "number" || !Number.isSafeInteger(expires_in) || expires_in <= 0) {
      return null;
    }
    out.expires_in = expires_in;
  } else if (strictResponse) {
    return null;
  }

  if (scope !== undefined) {
    if (typeof scope !== "string") return null;
    out.scope = scope;
  } else if (strictResponse) {
    return null;
  }

  if (token_type !== undefined) {
    if (typeof token_type !== "string" || token_type.length === 0) return null;
    out.token_type = token_type;
  } else if (strictResponse) {
    return null;
  }

  return out;
}

export function createOAuthHelper({
  provider,
  tokenUrl,
  defaultRedirectUri,
  envPrefix,
  rateLimitBinding,
  requireCodeVerifier = false,
  strictResponse = false,
}) {
  const tokenPath = `/api/v1/${provider}/token`;
  const refreshPath = `/api/v1/${provider}/refresh`;
  const enabledKey = `${envPrefix}_ENABLED`;
  const clientIdKey = `${envPrefix}_CLIENT_ID`;
  const clientSecretKey = `${envPrefix}_CLIENT_SECRET`;
  const redirectUrisKey = `${envPrefix}_REDIRECT_URIS`;
  const unavailableError = `${provider}_unavailable`;
  const rejectedError = `${provider}_rejected`;
  const upstreamError = `${provider}_upstream`;

  return async function handleOAuth(request, env, upstream, helpers) {
    const { json, readJsonBody } = helpers;
    const path = new URL(request.url).pathname;
    const isToken = path === tokenPath;
    const isRefresh = path === refreshPath;

    if ((!isToken && !isRefresh) || env[enabledKey] !== "true") {
      return json({ error: "not_found" }, 404);
    }

    if (request.method !== "POST") {
      return json({ error: "method_not_allowed" }, 405, { Allow: "POST" });
    }

    if (request.headers.has("Origin")) {
      return json({ error: "origin_denied" }, 403);
    }

    const clientId = typeof env[clientIdKey] === "string" ? env[clientIdKey].trim() : "";
    const clientSecret =
      typeof env[clientSecretKey] === "string" ? env[clientSecretKey].trim() : "";
    if (!clientId || !clientSecret) {
      return json({ error: unavailableError }, 503);
    }

    // Cloudflare supplies its client address at ingress. Never use forwarded client-controlled headers.
    const source =
      request.headers.get("CF-Connecting-IP") ??
      (env.ALLOW_LOCAL_SUPABASE === "true" ? "local" : "unknown");
    const limiter = env[rateLimitBinding];
    if (limiter) {
      try {
        const { success } = await limiter.limit({ key: source });
        if (!success) return json({ error: "rate_limited" }, 429, { "Retry-After": "60" });
      } catch {
        return json({ error: unavailableError }, 503);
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
      const allowedUris = allowedRedirectUris(env, redirectUrisKey, defaultRedirectUri);
      const hasVerifier = code_verifier !== undefined;
      if (
        typeof code !== "string" ||
        !CODE_RE.test(code) ||
        (requireCodeVerifier && !hasVerifier) ||
        (hasVerifier && (typeof code_verifier !== "string" || !VERIFIER_RE.test(code_verifier))) ||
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
        ...(hasVerifier ? { code_verifier } : {}),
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
      response = await upstream(tokenUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Accept: "application/json",
        },
        body: params.toString(),
        redirect: "manual",
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      });
    } catch {
      return json({ error: upstreamError }, 502);
    }

    if (response.status >= 300 && response.status < 400) {
      await response.body?.cancel?.().catch(() => {});
      return json({ error: upstreamError }, 502);
    }
    if (response.status === 400 || response.status === 401 || response.status === 403) {
      await response.body?.cancel?.().catch(() => {});
      return json({ error: rejectedError }, 400);
    }
    if (response.status !== 200) {
      await response.body?.cancel?.().catch(() => {});
      return json({ error: upstreamError }, 502);
    }

    let raw;
    try {
      raw = await response.json();
    } catch {
      return json({ error: upstreamError }, 502);
    }

    const filtered = filterTokenResponse(raw, strictResponse);
    if (!filtered) {
      return json({ error: upstreamError }, 502);
    }
    return json(filtered);
  };
}
