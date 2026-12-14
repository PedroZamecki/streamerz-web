import test from "node:test";
import assert from "node:assert/strict";
import { handle } from "../service/worker.mjs";
import { generateKeyPairSync, sign } from "node:crypto";
import { KickFollows, cap, desktopFollows, feed, hook, keep, subscribe, webhookEvents } from "../service/kick-follows.mjs";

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

// Cloudflare's Durable Object storage API, kept in memory with its key order.
function memoryStorage() {
  const map = new Map();
  let alarm = null;
  const sorted = () => [...map.keys()].sort();
  return {
    map,
    get alarm() { return alarm; },
    async get(key) { return map.get(key); },
    async put(key, value) {
      if (typeof key === "object") for (const [k, v] of Object.entries(key)) map.set(k, v);
      else map.set(key, value);
    },
    async delete(keys) { for (const key of [keys].flat()) map.delete(key); },
    async deleteAll() { map.clear(); },
    async setAlarm(time) { alarm = time; },
    async list({ prefix = "", start, startAfter, end, limit = Infinity } = {}) {
      const out = new Map();
      for (const key of sorted()) {
        if (!key.startsWith(prefix) || (start && key < start) || (startAfter && key <= startAfter) || (end && key >= end)) continue;
        if (out.size >= limit) break;
        out.set(key, map.get(key));
      }
      return out;
    },
  };
}

function room(storage, sockets = []) {
  const state = {
    storage,
    getWebSockets: () => sockets,
    blockConcurrencyWhile: (fn) => fn(),
  };
  return new KickFollows(state, {});
}

const message = (n, time = new Date().toISOString()) => JSON.stringify({
  id: String(n).padStart(26, "0"), time, signature: "c2ln", body: JSON.stringify({ follower: { user_id: n } }),
});
const deliver = (target, data) => target.fetch(new Request("https://internal/deliver", { method: "POST", body: data }));

test("the follow room relays each signed message once, unchanged, and keeps at most the cap", async () => {
  const storage = memoryStorage();
  const sent = [];
  const target = room(storage, [{ send: (data) => sent.push(data) }]);
  assert.equal((await deliver(target, message(1))).status, 204);
  assert.equal(sent.length, 0, "nothing without a Kick subscription");
  await storage.put("subscription", { id: "sub", owned: true });
  const first = message(1);
  await deliver(target, first);
  await deliver(target, first);
  assert.deepEqual(sent, [first], "repeats are dropped and the message is passed through as is");
  for (let n = 2; n <= cap + 2; n++) await deliver(target, message(n));
  const kept = await storage.list({ prefix: "e:" });
  assert.equal(kept.size, cap);
  assert.equal(JSON.parse([...kept.values()][0]).id, "3".padStart(26, "0"), "the oldest go first");
  assert.equal(await storage.get("id:" + "1".padStart(26, "0")), undefined);
  assert.equal(await storage.get("id:" + "2".padStart(26, "0")), undefined);
  assert.equal(await storage.get("id:" + String(cap + 2).padStart(26, "0")), cap + 2);
});

test("the follow room keeps missed follows for a day after the subscription ends", async () => {
  const storage = memoryStorage();
  const target = room(storage);
  await storage.put("subscription", { id: "sub", owned: false });
  const old = new Date(Date.now() - keep - 1000).toISOString();
  const recent = new Date(Date.now() - 60000).toISOString();
  await deliver(target, message(1, old));
  await deliver(target, message(2, recent));
  await target.alarm();
  assert.deepEqual([...(await storage.list({ prefix: "e:" })).values()].map((v) => JSON.parse(v).id),
    [String(2).padStart(26, "0")], "expired follows leave");
  assert.equal(await storage.get("id:" + "1".padStart(26, "0")), undefined);
  assert.equal(await storage.get("subscription"), undefined, "no desktop: the subscription ends");
  assert.equal(storage.alarm, Date.parse(recent) + keep, "wakes when the last kept follow expires");
  assert.equal((await deliver(target, message(3))).status, 204);
  assert.equal(await storage.get("id:" + "3".padStart(26, "0")), undefined, "nothing new without a subscription");
  assert.ok(storage.map.has("e:000000000002"));
  storage.map.set("e:000000000002", message(2, old));
  await target.alarm();
  assert.equal(storage.map.size, 0, "everything is cleared once the last follow expires");
});

test("the last desktop can renew without losing the Kick subscription or replay buffer", async () => {
  let connected = true;
  const socket = {
    deserializeAttachment: () => Date.now() - 900001,
    close(code, reason) {
      assert.equal(code, 1000);
      assert.equal(reason, "Renew");
      connected = false;
    },
  };
  const storage = memoryStorage();
  await storage.put("subscription", { id: "sub", owned: false });
  const state = { storage, getWebSockets: () => connected ? [socket] : [] };
  const target = new KickFollows(state, {});
  await target.alarm();
  assert.equal(connected, false);
  assert.deepEqual(await storage.get("subscription"), { id: "sub", owned: false });
  assert.ok(storage.alarm > Date.now());
  await target.alarm();
  assert.equal(storage.map.size, 0);
});

test("the follow relay forwards Kick's id, time, signature and exact body to the room", async () => {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const pem = publicKey.export({ type: "spki", format: "pem" });
  const delivered = [];
  const env = {
    KICK_FOLLOWS_ENABLED: "true", KICK_CLIENT_ID: "id", KICK_CLIENT_SECRET: "secret",
    KICK_FOLLOWS: { getByName: (name) => ({ fetch: async (url, init) => {
      delivered.push({ name, url, body: init.body });
      return new Response(null, { status: 204 });
    } }) },
  };
  const upstream = async (url) => {
    assert.equal(url, "https://api.kick.com/public/v1/public-key");
    return Response.json({ data: { public_key: pem } });
  };
  const id = "01JFGT0Y9ZABCDEFGHJKMNPQRS";
  const time = new Date().toISOString();
  // Kick's spacing and key order are kept byte for byte.
  const body = '{"broadcaster": {"user_id": 42},"follower":{"user_id":7,"username":"Fan","channel_slug":"fan"} }';
  const signature = sign("sha256", Buffer.from(id + "." + time + "." + body), privateKey).toString("base64");
  const post = (raw) => handle(new Request("https://streamerz.example" + hook, { method: "POST", body: raw, headers: {
    "Content-Type": "application/json", "Kick-Event-Type": "channel.followed", "Kick-Event-Version": "1",
    "Kick-Event-Message-Id": id, "Kick-Event-Message-Timestamp": time, "Kick-Event-Signature": signature,
  } }), env, upstream);
  assert.equal((await post(body.replace("Fan", "Fam"))).status, 403, "a changed body fails the Worker's own check");
  assert.equal(delivered.length, 0);
  assert.equal((await post(body)).status, 204);
  assert.equal(delivered.length, 1);
  assert.equal(delivered[0].name, "42");
  assert.equal(delivered[0].url, "https://internal/deliver");
  assert.deepEqual(JSON.parse(delivered[0].body),
    { id, time, signature, eventType: "channel.followed", eventVersion: "1", body });
});

test("other webhook types are relayed only when KICK_WEBHOOK_EVENTS names them", async () => {
  assert.deepEqual(webhookEvents({}), ["channel.followed"]);
  assert.deepEqual(webhookEvents({ KICK_WEBHOOK_EVENTS: " kicks.gifted, nope,channel.followed " }),
    ["channel.followed", "kicks.gifted"]);
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const pem = publicKey.export({ type: "spki", format: "pem" });
  const delivered = [];
  const env = {
    KICK_FOLLOWS_ENABLED: "true", KICK_CLIENT_ID: "id", KICK_CLIENT_SECRET: "secret",
    KICK_FOLLOWS: { getByName: (name) => ({ fetch: async (url, init) => {
      delivered.push({ name, message: JSON.parse(init.body) });
      return new Response(null, { status: 204 });
    } }) },
  };
  const upstream = async () => Response.json({ data: { public_key: pem } });
  const time = new Date().toISOString();
  const body = JSON.stringify({ broadcaster: { user_id: 42 }, sender: { user_id: 7 }, gift: { amount: 10 } });
  const post = (extra, type = "kicks.gifted", id = "01JFGT0Y9ZABCDEFGHJKMNPQRT") => handle(
    new Request("https://streamerz.example" + hook, { method: "POST", body, headers: {
      "Kick-Event-Type": type, "Kick-Event-Version": "1", "Kick-Event-Message-Id": id,
      "Kick-Event-Message-Timestamp": time,
      "Kick-Event-Signature": sign("sha256", Buffer.from(id + "." + time + "." + body), privateKey).toString("base64"),
    } }), { ...env, ...extra }, upstream);
  assert.equal((await post({})).status, 204);
  assert.equal(delivered.length, 0, "not asked for");
  assert.equal((await post({ KICK_WEBHOOK_EVENTS: "kicks.gifted" })).status, 204);
  assert.equal(delivered.length, 1);
  assert.equal(delivered[0].name, "42");
  assert.equal(delivered[0].message.eventType, "kicks.gifted");
  assert.equal(delivered[0].message.body, body);
  assert.equal((await post({}, "channel.followed")).status, 400, "another event under the follow type");
});

test("extra events are subscribed beside follows and only those made here are removed", async () => {
  const env = { KICK_CLIENT_ID: "id", KICK_CLIENT_SECRET: "secret", KICK_WEBHOOK_EVENTS: "kicks.gifted" };
  const row = (id, event) => ({ id, event, version: 1, broadcaster_user_id: 42, method: "webhook" });
  let list = [row("theirs", "channel.followed")];
  const posted = [];
  const deleted = [];
  const upstream = async (url, init) => {
    if (url === KICK_URL) return Response.json({ access_token: "app" });
    if (init.method === "GET") return Response.json({ data: list });
    if (init.method === "DELETE") {
      deleted.push(new URL(url).searchParams.getAll("id"));
      return new Response(null, { status: 204 });
    }
    const { events } = JSON.parse(init.body);
    posted.push(events.map((e) => e.name));
    return Response.json({ data: events.map((e) => ({ ...e, subscription_id: "made-" + e.name })) });
  };
  const first = await subscribe(env, 42, upstream);
  assert.deepEqual(first, { id: "theirs", owned: false, extra: ["made-kicks.gifted"] });
  assert.deepEqual(posted, [["kicks.gifted"]]);
  list = [...list, row("made-kicks.gifted", "kicks.gifted")];
  assert.deepEqual(await subscribe(env, 42, upstream, first), first, "still ours on the next connection");
  assert.deepEqual(await subscribe({ ...env, KICK_WEBHOOK_EVENTS: "" }, 42, upstream, first), first,
    "no longer asked for, still ours to remove");
  assert.equal(posted.length, 1);

  const storage = memoryStorage();
  await storage.put("subscription", first);
  const realFetch = globalThis.fetch;
  globalThis.fetch = upstream;
  try {
    await new KickFollows({ storage, getWebSockets: () => [] }, env).alarm();
  } finally {
    globalThis.fetch = realFetch;
  }
  assert.deepEqual(deleted, [["made-kicks.gifted"]]);
});

test("the follow feed needs the account feature and the desktop's own Kick channel", async () => {
  const kickCalls = [];
  const opened = [];
  const env = {
    KICK_FOLLOWS_ENABLED: "true", KICK_CLIENT_ID: "id", KICK_CLIENT_SECRET: "secret",
    KICK_FOLLOWS: { getByName: (name) => ({ fetch: async (url, init) => {
      opened.push({ name, url, headers: init.headers });
      return new Response(null, { status: 204 });
    } }) },
  };
  let kick = (auth) => auth === "Bearer user-42" ? Response.json({ data: [{ user_id: 42, name: "me" }] })
    : new Response("{}", { status: 401 });
  const upstream = async (url, init) => {
    kickCalls.push({ url, authorization: init.headers.Authorization });
    return kick(init.headers.Authorization);
  };
  const json = (body, status = 200) => Response.json(body, { status });
  const open = async (features, headers = {}, id = "42", query = "") => {
    const request = new Request("https://streamerz.example" + feed + id + query,
      { headers: { Upgrade: "websocket", Authorization: "Bearer sza_x", ...headers } });
    const res = await desktopFollows({ request, path: feed + id, env, json, upstream,
      session: { account_id: "acct", features } });
    return [res.status, res.status === 204 ? null : await res.json().catch(() => null)];
  };
  const mine = { "Kick-Authorization": "Bearer user-42" };
  assert.deepEqual(await open([], mine), [403, { error: "kick_follows_not_enabled" }]);
  assert.deepEqual(await open(undefined, mine), [403, { error: "kick_follows_not_enabled" }]);
  assert.equal(kickCalls.length, 0, "no Kick call without the feature");
  assert.deepEqual(await open(["kick_follows"]), [401, { error: "kick_sign_in_required" }]);
  assert.deepEqual(await open(["kick_follows"], { "Kick-Authorization": "user-42" }), [401, { error: "kick_sign_in_required" }]);
  assert.equal(kickCalls.length, 0);
  assert.deepEqual(await open(["kick_follows"], { "Kick-Authorization": "Bearer expired" }), [401, { error: "kick_sign_in_required" }]);
  assert.deepEqual(await open(["kick_follows"], mine, "43"), [403, { error: "kick_channel_not_yours" }]);
  assert.deepEqual(kickCalls.at(-1), { url: "https://api.kick.com/public/v1/users", authorization: "Bearer user-42" },
    "no ids: Kick answers for the token's own user");
  assert.equal(opened.length, 0);
  assert.deepEqual(await open(["kick_follows"], mine, "42", "?after=01JFGT0Y9ZABCDEFGHJKMNPQRS"), [204, null]);
  assert.deepEqual(opened, [{ name: "42", url: "https://internal/42?after=01JFGT0Y9ZABCDEFGHJKMNPQRS",
    headers: { Upgrade: "websocket" } }], "no credential reaches the room");
  kick = () => new Response("down", { status: 502 });
  assert.deepEqual(await open(["kick_follows"], mine), [503, { error: "kick_unavailable" }]);
  kick = () => { throw new TypeError("network"); };
  assert.deepEqual(await open(["kick_follows"], mine), [503, { error: "kick_unavailable" }]);
  kick = () => Response.json({ data: [] });
  assert.deepEqual(await open(["kick_follows"], mine), [503, { error: "kick_unavailable" }]);
  kick = () => new Response(null, { status: 302, headers: { Location: "https://kick.com/" } });
  assert.deepEqual(await open(["kick_follows"], mine), [503, { error: "kick_unavailable" }]);
});

test("the feature script sends only known operations, with the service key", async () => {
  const { featureCall, runFeature } = await import("../dev/feature.mjs");
  assert.equal(featureCall([]), null);
  assert.equal(featureCall(["grant", "a@example.org"]), null);
  assert.equal(featureCall(["grant", "a@example.org", "everything"]), null);
  assert.equal(featureCall(["drop", "a@example.org", "kick_follows"]), null);
  assert.deepEqual(featureCall(["list"]), { rpc: "list_account_features", body: { p_user: null, p_feature: null } });
  assert.deepEqual(featureCall(["revoke", "a@example.org", "kick_follows"]),
    { rpc: "revoke_account_feature", body: { p_user: "a@example.org", p_feature: "kick_follows" } });
  const calls = [];
  const upstream = async (url, init) => {
    calls.push({ url, init });
    return Response.json({ user_id: "u", features: ["kick_follows"] });
  };
  await assert.rejects(runFeature(["grant"], { url: "http://db", key: "sb_secret_x" }, upstream), /usage/);
  assert.equal(calls.length, 0);
  await runFeature(["grant", "a@example.org", "kick_follows", "pilot", "run"], { url: "http://db/", key: "sb_secret_x" }, upstream);
  assert.equal(calls[0].url, "http://db/rest/v1/rpc/grant_account_feature");
  assert.deepEqual(calls[0].init.headers, { apikey: "sb_secret_x", "Content-Type": "application/json" });
  assert.deepEqual(JSON.parse(calls[0].init.body), { p_user: "a@example.org", p_feature: "kick_follows", p_note: "pilot run" });
  await runFeature(["list"], { url: "http://db", key: "a.b.c" }, upstream);
  assert.equal(calls[1].init.headers.Authorization, "Bearer a.b.c", "legacy service role keys go in Authorization too");
  await assert.rejects(runFeature(["list"], { url: "http://db", key: "sb_secret_x" },
    async () => Response.json({ message: "no account x" }, { status: 400 })), /list_account_features failed \(400\): no account x/);
});
