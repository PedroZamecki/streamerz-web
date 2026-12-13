import test from "node:test";
import assert from "node:assert/strict";
import { handle } from "../service/worker.mjs";
import { KickFollows } from "../service/kick-follows.mjs";

const KICK_URL = "https://id.kick.com/oauth/token";
const DEFAULT_REDIRECT = "http://127.0.0.1:45563/callback";
const VALID_CODE = "kc_code.123_~-ABC";
const VALID_VERIFIER = "v".repeat(43);
const VALID_REFRESH = "kr_refresh.123_~+/=-XYZ";

const kickEnv = {
  KICK_ENABLED: "true",
  KICK_CLIENT_ID: "kick_client_id_fixture",
  KICK_CLIENT_SECRET: "kick_client_secret_fixture_do_not_leak",
};

function makeRequest(path, { method = "POST", headers = {}, body = undefined, rawBody = undefined } = {}) {
  const finalHeaders = { ...headers };
  let payload = rawBody;
  if (rawBody === undefined && body !== undefined) {
    if (!Object.keys(finalHeaders).some((k) => k.toLowerCase() === "content-type")) {
      finalHeaders["Content-Type"] = "application/json";
    }
    payload = JSON.stringify(body);
  }
  return new Request("https://streamerz.example" + path, {
    method,
    headers: finalHeaders,
    body: payload,
  });
}

function assertJsonNoStore(res) {
  assert.equal(res.headers.get("Cache-Control"), "no-store");
  assert.match(res.headers.get("Content-Type") ?? "", /^application\/json\b/i);
  assert.equal(res.headers.get("X-Content-Type-Options"), "nosniff");
  assert.equal(res.headers.get("Referrer-Policy"), "no-referrer");
  assert.equal(res.headers.get("X-Frame-Options"), "DENY");
}

test("kick routes return 404 like unknown routes when disabled", async () => {
  const unused = () => assert.fail("disabled kick route must not call upstream");
  for (const env of [{}, { KICK_ENABLED: "false" }, { KICK_ENABLED: "1" }, { ...kickEnv, KICK_ENABLED: "false" }]) {
    for (const path of ["/api/v1/kick/token", "/api/v1/kick/refresh", "/api/v1/kick/other"]) {
      for (const method of ["POST", "GET"]) {
        const res = await handle(
          makeRequest(path, {
            method,
            headers: { Origin: "https://browser.invalid" },
            body: method === "POST" ? {} : undefined,
          }),
          env,
          unused,
        );
        assert.equal(res.status, 404, `${method} ${path}`);
        assertJsonNoStore(res);
        assert.deepEqual(await res.json(), { error: "not_found" });
      }
    }
  }
});

test("kick routes return 503 when enabled with missing client id or secret", async () => {
  const unused = () => assert.fail("misconfigured kick route must not call upstream");
  const badConfigs = [
    { KICK_ENABLED: "true" },
    { KICK_ENABLED: "true", KICK_CLIENT_ID: "id_only" },
    { KICK_ENABLED: "true", KICK_CLIENT_SECRET: "secret_only" },
    { KICK_ENABLED: "true", KICK_CLIENT_ID: "   ", KICK_CLIENT_SECRET: "secret" },
    { KICK_ENABLED: "true", KICK_CLIENT_ID: "id", KICK_CLIENT_SECRET: "   " },
  ];
  for (const env of badConfigs) {
    for (const path of ["/api/v1/kick/token", "/api/v1/kick/refresh"]) {
      const res = await handle(makeRequest(path, { body: {} }), env, unused);
      assert.equal(res.status, 503);
      assertJsonNoStore(res);
      assert.deepEqual(await res.json(), { error: "kick_unavailable" });
    }
  }
});

test("kick routes allow only POST and reject any Origin header", async () => {
  const unused = () => assert.fail("rejected kick request must not call upstream");

  for (const path of ["/api/v1/kick/token", "/api/v1/kick/refresh"]) {
    for (const method of ["GET", "PUT", "DELETE", "PATCH", "OPTIONS"]) {
      const res = await handle(makeRequest(path, { method }), kickEnv, unused);
      assert.equal(res.status, 405, `${method} ${path}`);
      assert.equal(res.headers.get("Allow"), "POST");
      assertJsonNoStore(res);
      assert.deepEqual(await res.json(), { error: "method_not_allowed" });
    }

    for (const origin of ["https://evil.invalid", "http://localhost:4321", "null", ""]) {
      const res = await handle(
        makeRequest(path, {
          headers: { Origin: origin },
          body: { refresh_token: VALID_REFRESH },
        }),
        kickEnv,
        unused,
      );
      assert.equal(res.status, 403, `Origin=${JSON.stringify(origin)} ${path}`);
      assertJsonNoStore(res);
      assert.deepEqual(await res.json(), { error: "origin_denied" });
    }
  }

  const unknown = await handle(makeRequest("/api/v1/kick/revoke", { body: {} }), kickEnv, unused);
  assert.equal(unknown.status, 404);
  assertJsonNoStore(unknown);
});

test("kick routes strictly validate content type, body size, JSON and all fields without calling upstream", async () => {
  const unused = () => assert.fail("invalid kick request must not call upstream");

  // Non-JSON Content-Type rejected on both endpoints
  for (const path of ["/api/v1/kick/token", "/api/v1/kick/refresh"]) {
    for (const contentType of [undefined, "", "text/plain", "application/x-www-form-urlencoded", "application/json-patch+json"]) {
      const headers = contentType !== undefined ? { "Content-Type": contentType } : {};
      const res = await handle(
        makeRequest(path, { headers, rawBody: JSON.stringify({ refresh_token: VALID_REFRESH }) }),
        kickEnv,
        unused,
      );
      assert.equal(res.status, 415, `${path} Content-Type=${String(contentType)}`);
      assertJsonNoStore(res);
      assert.deepEqual(await res.json(), { error: "unsupported_media_type" });
    }

    // Oversized body (> 4096 bytes) rejected via Content-Length and streaming size check
    const oversized = JSON.stringify({ pad: "a".repeat(4097) });
    const tooBig = await handle(
      makeRequest(path, { headers: { "Content-Type": "application/json" }, rawBody: oversized }),
      kickEnv,
      unused,
    );
    assert.equal(tooBig.status, 413, `${path} oversized`);
    assertJsonNoStore(tooBig);
    assert.deepEqual(await tooBig.json(), { error: "payload_too_large" });

    // Malformed JSON and non-object JSON
    const malformed = await handle(
      makeRequest(path, { headers: { "Content-Type": "application/json" }, rawBody: "{not-json" }),
      kickEnv,
      unused,
    );
    assert.equal(malformed.status, 400);
    assertJsonNoStore(malformed);
    assert.deepEqual(await malformed.json(), { error: "invalid_json" });

    for (const rawBody of ["null", "[]", '"text"', "42", ""]) {
      const res = await handle(
        makeRequest(path, { headers: { "Content-Type": "application/json" }, rawBody }),
        kickEnv,
        unused,
      );
      assert.equal(res.status, 400, `${path} raw=${rawBody}`);
      assertJsonNoStore(res);
      assert.deepEqual(await res.json(), { error: "invalid_input" });
    }
  }

  // Invalid /api/v1/kick/token inputs
  const baseToken = {
    code: VALID_CODE,
    code_verifier: VALID_VERIFIER,
    redirect_uri: DEFAULT_REDIRECT,
  };
  const badTokenPayloads = [
    { ...baseToken, code: undefined },
    { ...baseToken, code: "" },
    { ...baseToken, code: 123 },
    { ...baseToken, code: "a".repeat(513) },
    { ...baseToken, code: "bad code" },
    { ...baseToken, code: "bad/code" },
    { ...baseToken, code: "bad+code" },
    { ...baseToken, code: "bad=code" },
    { ...baseToken, code: "bad&code" },
    { ...baseToken, code_verifier: undefined },
    { ...baseToken, code_verifier: "v".repeat(42) },
    { ...baseToken, code_verifier: "v".repeat(129) },
    { ...baseToken, code_verifier: 123 },
    { ...baseToken, code_verifier: "v".repeat(42) + "+" },
    { ...baseToken, code_verifier: "v".repeat(42) + "/" },
    { ...baseToken, code_verifier: "v".repeat(42) + "=" },
    { ...baseToken, code_verifier: "v".repeat(42) + " " },
    { ...baseToken, redirect_uri: undefined },
    { ...baseToken, redirect_uri: 123 },
    { ...baseToken, redirect_uri: "http://127.0.0.1:45563/callback/" },
    { ...baseToken, redirect_uri: "http://127.0.0.1:45563/callback?x=1" },
    { ...baseToken, redirect_uri: " http://127.0.0.1:45563/callback" },
    { ...baseToken, redirect_uri: "http://localhost:45563/callback" },
    { ...baseToken, redirect_uri: "https://evil.invalid/kick/callback" },
  ];
  for (const body of badTokenPayloads) {
    const res = await handle(makeRequest("/api/v1/kick/token", { body }), kickEnv, unused);
    assert.equal(res.status, 400, JSON.stringify(body));
    assertJsonNoStore(res);
    const text = await res.text();
    assert.deepEqual(JSON.parse(text), { error: "invalid_input" });
    assert.equal(text.includes(VALID_CODE), false);
    assert.equal(text.includes(VALID_VERIFIER), false);
    assert.equal(text.includes(kickEnv.KICK_CLIENT_SECRET), false);
  }

  // Invalid /api/v1/kick/refresh inputs
  const badRefreshPayloads = [
    {},
    { refresh_token: "" },
    { refresh_token: null },
    { refresh_token: 999 },
    { refresh_token: "r".repeat(2049) },
    { refresh_token: "bad token" },
    { refresh_token: "bad&token" },
    { refresh_token: "bad?token" },
    { refresh_token: "bad%20token" },
    { refresh_token: "bad\ntoken" },
  ];
  for (const body of badRefreshPayloads) {
    const res = await handle(makeRequest("/api/v1/kick/refresh", { body }), kickEnv, unused);
    assert.equal(res.status, 400, JSON.stringify(body));
    assertJsonNoStore(res);
    const text = await res.text();
    assert.deepEqual(JSON.parse(text), { error: "invalid_input" });
    assert.equal(text.includes(kickEnv.KICK_CLIENT_SECRET), false);
  }
});

test("kick token exchange sends exact fixed upstream request and filters response fields", async () => {
  const customRedirect = "http://localhost:49000/kick/callback";
  const env = {
    ...kickEnv,
    KICK_REDIRECT_URIS: `${DEFAULT_REDIRECT}, ${customRedirect}`,
    KICK_TOKEN_URL: "https://evil.invalid/override",
  };
  const verifier = "A0._~-" + "x".repeat(122); // 128 chars exact max
  const code = "C".repeat(512); // 512 chars exact max

  let seenUrl = null;
  let seenOptions = null;
  const res = await handle(
    makeRequest("/api/v1/kick/token", {
      headers: { "Content-Type": "Application/JSON; charset=utf-8" },
      body: {
        code,
        code_verifier: verifier,
        redirect_uri: customRedirect,
        token_url: "https://evil.invalid/override",
        extra_param: "ignored",
      },
    }),
    env,
    async (url, options) => {
      seenUrl = url;
      seenOptions = options;
      return Response.json({
        access_token: "kick_access_123",
        refresh_token: "kick_refresh_456",
        expires_in: 7200,
        scope: "user:read channel:read chat:write",
        token_type: "Bearer",
        id_token: "must_be_filtered_out",
        extra_debug: { internal: true },
      });
    },
  );

  assert.equal(res.status, 200);
  assertJsonNoStore(res);
  assert.equal(seenUrl, KICK_URL);
  assert.equal(seenOptions.method, "POST");
  assert.equal(seenOptions.redirect, "manual");
  assert.equal(seenOptions.headers["Content-Type"], "application/x-www-form-urlencoded");
  assert.ok(seenOptions.signal instanceof AbortSignal);

  const form = new URLSearchParams(seenOptions.body);
  assert.deepEqual(Object.fromEntries(form.entries()), {
    grant_type: "authorization_code",
    client_id: kickEnv.KICK_CLIENT_ID,
    client_secret: kickEnv.KICK_CLIENT_SECRET,
    redirect_uri: customRedirect,
    code_verifier: verifier,
    code,
  });

  assert.deepEqual(await res.json(), {
    access_token: "kick_access_123",
    refresh_token: "kick_refresh_456",
    expires_in: 7200,
    scope: "user:read channel:read chat:write",
    token_type: "Bearer",
  });
});

test("kick refresh sends exact fixed upstream request and filters response fields", async () => {
  const maxRefresh = "aA0._~+/=-" + "r".repeat(2038); // 2048 chars exact max
  let seenUrl = null;
  let seenOptions = null;

  const res = await handle(
    makeRequest("/api/v1/kick/refresh", {
      body: { refresh_token: maxRefresh, grant_type: "client_credentials" },
    }),
    kickEnv,
    async (url, options) => {
      seenUrl = url;
      seenOptions = options;
      return Response.json({
        access_token: "kick_access_new",
        refresh_token: "kick_refresh_new",
        // Kick may send the lifetime as a string.
        expires_in: "3600",
        scope: "",
        token_type: "Bearer",
        unexpected_field: "drop_me",
      });
    },
  );

  assert.equal(res.status, 200);
  assertJsonNoStore(res);
  assert.equal(seenUrl, KICK_URL);
  assert.equal(seenOptions.method, "POST");
  assert.equal(seenOptions.redirect, "manual");
  assert.equal(seenOptions.headers["Content-Type"], "application/x-www-form-urlencoded");
  assert.ok(seenOptions.signal instanceof AbortSignal);

  const form = new URLSearchParams(seenOptions.body);
  assert.deepEqual(Object.fromEntries(form.entries()), {
    grant_type: "refresh_token",
    client_id: kickEnv.KICK_CLIENT_ID,
    client_secret: kickEnv.KICK_CLIENT_SECRET,
    refresh_token: maxRefresh,
  });

  assert.deepEqual(await res.json(), {
    access_token: "kick_access_new",
    refresh_token: "kick_refresh_new",
    expires_in: 3600,
    scope: "",
    token_type: "Bearer",
  });
});

test("kick upstream errors, redirects and malformed responses map cleanly without leaking secrets", async () => {
  const sensitiveCode = "secret_code_value_999";
  const sensitiveVerifier = "secret_verifier_" + "v".repeat(30);
  const sensitiveRefresh = "secret_refresh_token_888";
  const upstreamSecret = "upstream_private_detail_777";

  const cases = [
    [() => Response.json({ error: upstreamSecret }, { status: 400 }), 400, "kick_rejected"],
    [() => Response.json({ error: upstreamSecret }, { status: 401 }), 400, "kick_rejected"],
    [() => Response.json({ error: upstreamSecret }, { status: 403 }), 400, "kick_rejected"],
    [() => new Response(upstreamSecret, { status: 301, headers: { Location: "https://evil.invalid" } }), 502, "kick_upstream"],
    [() => new Response(upstreamSecret, { status: 302, headers: { Location: "https://evil.invalid" } }), 502, "kick_upstream"],
    [() => new Response(upstreamSecret, { status: 307, headers: { Location: "https://evil.invalid" } }), 502, "kick_upstream"],
    [() => Response.json({ error: upstreamSecret }, { status: 404 }), 502, "kick_upstream"],
    [() => Response.json({ error: upstreamSecret }, { status: 429 }), 502, "kick_upstream"],
    [() => Response.json({ error: upstreamSecret }, { status: 500 }), 502, "kick_upstream"],
    [() => Response.json({ error: upstreamSecret }, { status: 503 }), 502, "kick_upstream"],
    [() => new Response("<html>" + upstreamSecret + "</html>", { status: 200 }), 502, "kick_upstream"],
    [() => Response.json(null), 502, "kick_upstream"],
    [() => Response.json([]), 502, "kick_upstream"],
    [() => Response.json({ access_token: upstreamSecret, refresh_token: "r", expires_in: 0, scope: "", token_type: "Bearer" }), 502, "kick_upstream"],
    [() => Response.json({ access_token: upstreamSecret, refresh_token: "r", expires_in: -10, scope: "", token_type: "Bearer" }), 502, "kick_upstream"],
    [() => Response.json({ access_token: upstreamSecret, refresh_token: "r", expires_in: 12.5, scope: "", token_type: "Bearer" }), 502, "kick_upstream"],
    [() => Response.json({ access_token: upstreamSecret, refresh_token: "r", expires_in: "7200s", scope: "", token_type: "Bearer" }), 502, "kick_upstream"],
    [() => Response.json({ access_token: "", refresh_token: "r", expires_in: 7200, scope: "", token_type: "Bearer" }), 502, "kick_upstream"],
    [() => Response.json({ access_token: "a", refresh_token: "", expires_in: 7200, scope: "", token_type: "Bearer" }), 502, "kick_upstream"],
    [() => Response.json({ access_token: "a", refresh_token: "r", expires_in: 7200, scope: null, token_type: "Bearer" }), 502, "kick_upstream"],
    [() => Response.json({ access_token: "a", refresh_token: "r", expires_in: 7200, scope: "", token_type: "" }), 502, "kick_upstream"],
    [() => { throw new Error(upstreamSecret); }, 502, "kick_upstream"],
  ];

  for (const [upstream, expectedStatus, expectedError] of cases) {
    const tokenRes = await handle(
      makeRequest("/api/v1/kick/token", {
        body: { code: sensitiveCode, code_verifier: sensitiveVerifier, redirect_uri: DEFAULT_REDIRECT },
      }),
      kickEnv,
      upstream,
    );
    assert.equal(tokenRes.status, expectedStatus);
    assertJsonNoStore(tokenRes);
    const tokenText = await tokenRes.text();
    assert.deepEqual(JSON.parse(tokenText), { error: expectedError });
    for (const leak of [sensitiveCode, sensitiveVerifier, upstreamSecret, kickEnv.KICK_CLIENT_SECRET]) {
      assert.equal(tokenText.includes(leak), false, `token error leaked ${leak}`);
    }

    const refreshRes = await handle(
      makeRequest("/api/v1/kick/refresh", { body: { refresh_token: sensitiveRefresh } }),
      kickEnv,
      upstream,
    );
    assert.equal(refreshRes.status, expectedStatus);
    assertJsonNoStore(refreshRes);
    const refreshText = await refreshRes.text();
    assert.deepEqual(JSON.parse(refreshText), { error: expectedError });
    for (const leak of [sensitiveRefresh, upstreamSecret, kickEnv.KICK_CLIENT_SECRET]) {
      assert.equal(refreshText.includes(leak), false, `refresh error leaked ${leak}`);
    }
  }
});

test("kick rate limit enforces per-IP CF-Connecting-IP quota at the edge", async () => {
  const unused = () => assert.fail("rate-limited request must not call upstream");
  const seenKeys = [];
  const limitedEnv = {
    ...kickEnv,
    KICK_EDGE_LIMIT: {
      limit({ key }) {
        seenKeys.push(key);
        return { success: false };
      },
    },
  };

  for (const path of ["/api/v1/kick/token", "/api/v1/kick/refresh"]) {
    const res = await handle(
      makeRequest(path, {
        headers: {
          "CF-Connecting-IP": "203.0.113.42",
          "X-Forwarded-For": "198.51.100.99",
        },
        body: {},
      }),
      limitedEnv,
      unused,
    );
    assert.equal(res.status, 429);
    assert.equal(res.headers.get("Retry-After"), "60");
    assertJsonNoStore(res);
    assert.deepEqual(await res.json(), { error: "rate_limited" });
  }
  assert.deepEqual(seenKeys, ["203.0.113.42", "203.0.113.42"]);

  const brokenLimiterEnv = {
    ...kickEnv,
    KICK_EDGE_LIMIT: {
      limit() {
        throw new Error("limiter backend error");
      },
    },
  };
  const failedClosed = await handle(makeRequest("/api/v1/kick/token", { body: {} }), brokenLimiterEnv, unused);
  assert.equal(failedClosed.status, 503);
  assertJsonNoStore(failedClosed);
  assert.deepEqual(await failedClosed.json(), { error: "kick_unavailable" });
});

test("the last desktop can renew without losing the Kick subscription or replay buffer", async () => {
  let connected = true;
  let alarm;
  let cleared = false;
  const socket = {
    deserializeAttachment: () => Date.now() - 900001,
    close(code, reason) {
      assert.equal(code, 1000);
      assert.equal(reason, "Renew");
      connected = false;
    },
  };
  const state = {
    getWebSockets: () => connected ? [socket] : [],
    storage: {
      list: async () => new Map(),
      get: async () => ({ owned: false }),
      deleteAll: async () => { cleared = true; },
      setAlarm: async (time) => { alarm = time; },
    },
  };
  const room = new KickFollows(state, {});
  await room.alarm();
  assert.equal(connected, false);
  assert.equal(cleared, false);
  assert.ok(alarm > Date.now());
  await room.alarm();
  assert.equal(cleared, true);
});
