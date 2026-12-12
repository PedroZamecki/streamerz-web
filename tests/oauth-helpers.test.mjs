import test from "node:test";
import assert from "node:assert/strict";
import { handle } from "../service/worker.mjs";

const PROVIDERS = [
  {
    name: "streamlabs",
    tokenPath: "/api/v1/streamlabs/token",
    refreshPath: "/api/v1/streamlabs/refresh",
    otherPath: "/api/v1/streamlabs/other",
    revokePath: "/api/v1/streamlabs/revoke",
    upstreamUrl: "https://streamlabs.com/api/v2.0/token",
    defaultRedirect: "http://127.0.0.1:45565/callback",
    envPrefix: "STREAMLABS",
    limiterKey: "STREAMLABS_EDGE_LIMIT",
    unavailableError: "streamlabs_unavailable",
    rejectedError: "streamlabs_rejected",
    upstreamError: "streamlabs_upstream",
  },
  {
    name: "streamelements",
    tokenPath: "/api/v1/streamelements/token",
    refreshPath: "/api/v1/streamelements/refresh",
    otherPath: "/api/v1/streamelements/other",
    revokePath: "/api/v1/streamelements/revoke",
    upstreamUrl: "https://api.streamelements.com/oauth2/token",
    defaultRedirect: "http://127.0.0.1:45566/callback",
    envPrefix: "STREAMELEMENTS",
    limiterKey: "STREAMELEMENTS_EDGE_LIMIT",
    unavailableError: "streamelements_unavailable",
    rejectedError: "streamelements_rejected",
    upstreamError: "streamelements_upstream",
  },
];

const VALID_CODE = "oa_code.123_~-ABC";
const VALID_VERIFIER = "v".repeat(43);
const VALID_REFRESH = "oa_refresh.123_~+/=-XYZ";

function makeEnv(provider, overrides = {}) {
  const p = provider.envPrefix;
  return {
    [`${p}_ENABLED`]: "true",
    [`${p}_CLIENT_ID`]: `${provider.name}_client_id_fixture`,
    [`${p}_CLIENT_SECRET`]: `${provider.name}_client_secret_fixture_do_not_leak`,
    ...overrides,
  };
}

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

for (const provider of PROVIDERS) {
  const baseEnv = makeEnv(provider);
  const p = provider.envPrefix;

  test(`${provider.name} routes return 404 like unknown routes when disabled`, async () => {
    const unused = () => assert.fail(`disabled ${provider.name} route must not call upstream`);
    const disabledEnvs = [
      {},
      { [`${p}_ENABLED`]: "false" },
      { [`${p}_ENABLED`]: "1" },
      { ...baseEnv, [`${p}_ENABLED`]: "false" },
    ];
    for (const env of disabledEnvs) {
      for (const path of [provider.tokenPath, provider.refreshPath, provider.otherPath]) {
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

  test(`${provider.name} routes return 503 when enabled with missing client id or secret`, async () => {
    const unused = () => assert.fail(`misconfigured ${provider.name} route must not call upstream`);
    const badConfigs = [
      { [`${p}_ENABLED`]: "true" },
      { [`${p}_ENABLED`]: "true", [`${p}_CLIENT_ID`]: "id_only" },
      { [`${p}_ENABLED`]: "true", [`${p}_CLIENT_SECRET`]: "secret_only" },
      { [`${p}_ENABLED`]: "true", [`${p}_CLIENT_ID`]: "   ", [`${p}_CLIENT_SECRET`]: "secret" },
      { [`${p}_ENABLED`]: "true", [`${p}_CLIENT_ID`]: "id", [`${p}_CLIENT_SECRET`]: "   " },
    ];
    for (const env of badConfigs) {
      for (const path of [provider.tokenPath, provider.refreshPath]) {
        const res = await handle(makeRequest(path, { body: {} }), env, unused);
        assert.equal(res.status, 503);
        assertJsonNoStore(res);
        assert.deepEqual(await res.json(), { error: provider.unavailableError });
      }
    }
  });

  test(`${provider.name} routes allow only POST and reject any Origin header`, async () => {
    const unused = () => assert.fail(`rejected ${provider.name} request must not call upstream`);

    for (const path of [provider.tokenPath, provider.refreshPath]) {
      for (const method of ["GET", "PUT", "DELETE", "PATCH", "OPTIONS"]) {
        const res = await handle(makeRequest(path, { method }), baseEnv, unused);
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
          baseEnv,
          unused,
        );
        assert.equal(res.status, 403, `Origin=${JSON.stringify(origin)} ${path}`);
        assertJsonNoStore(res);
        assert.deepEqual(await res.json(), { error: "origin_denied" });
      }
    }

    const unknown = await handle(makeRequest(provider.revokePath, { body: {} }), baseEnv, unused);
    assert.equal(unknown.status, 404);
    assertJsonNoStore(unknown);
    assert.deepEqual(await unknown.json(), { error: "not_found" });
  });

  test(`${provider.name} routes validate content type, body size, JSON and all fields without calling upstream`, async () => {
    const unused = () => assert.fail(`invalid ${provider.name} request must not call upstream`);
    const secret = baseEnv[`${p}_CLIENT_SECRET`];

    for (const path of [provider.tokenPath, provider.refreshPath]) {
      for (const contentType of [
        undefined,
        "",
        "text/plain",
        "application/x-www-form-urlencoded",
        "application/json-patch+json",
      ]) {
        const headers = contentType !== undefined ? { "Content-Type": contentType } : {};
        const res = await handle(
          makeRequest(path, { headers, rawBody: JSON.stringify({ refresh_token: VALID_REFRESH }) }),
          baseEnv,
          unused,
        );
        assert.equal(res.status, 415, `${path} Content-Type=${String(contentType)}`);
        assertJsonNoStore(res);
        assert.deepEqual(await res.json(), { error: "unsupported_media_type" });
      }

      const oversized = JSON.stringify({ pad: "a".repeat(4097) });
      const tooBig = await handle(
        makeRequest(path, { headers: { "Content-Type": "application/json" }, rawBody: oversized }),
        baseEnv,
        unused,
      );
      assert.equal(tooBig.status, 413, `${path} oversized`);
      assertJsonNoStore(tooBig);
      assert.deepEqual(await tooBig.json(), { error: "payload_too_large" });

      const malformed = await handle(
        makeRequest(path, { headers: { "Content-Type": "application/json" }, rawBody: "{not-json" }),
        baseEnv,
        unused,
      );
      assert.equal(malformed.status, 400);
      assertJsonNoStore(malformed);
      assert.deepEqual(await malformed.json(), { error: "invalid_json" });

      for (const rawBody of ["null", "[]", '"text"', "42", ""]) {
        const res = await handle(
          makeRequest(path, { headers: { "Content-Type": "application/json" }, rawBody }),
          baseEnv,
          unused,
        );
        assert.equal(res.status, 400, `${path} raw=${rawBody}`);
        assertJsonNoStore(res);
        assert.deepEqual(await res.json(), { error: "invalid_input" });
      }
    }

    const baseToken = {
      code: VALID_CODE,
      redirect_uri: provider.defaultRedirect,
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
      { ...baseToken, code_verifier: null },
      { ...baseToken, code_verifier: "" },
      { ...baseToken, code_verifier: "v".repeat(42) },
      { ...baseToken, code_verifier: "v".repeat(129) },
      { ...baseToken, code_verifier: 123 },
      { ...baseToken, code_verifier: "v".repeat(42) + "+" },
      { ...baseToken, code_verifier: "v".repeat(42) + "/" },
      { ...baseToken, code_verifier: "v".repeat(42) + "=" },
      { ...baseToken, code_verifier: "v".repeat(42) + " " },
      { ...baseToken, redirect_uri: undefined },
      { ...baseToken, redirect_uri: 123 },
      { ...baseToken, redirect_uri: provider.defaultRedirect + "/" },
      { ...baseToken, redirect_uri: provider.defaultRedirect + "?x=1" },
      { ...baseToken, redirect_uri: " " + provider.defaultRedirect },
      { ...baseToken, redirect_uri: provider.defaultRedirect.replace("127.0.0.1", "localhost") },
      { ...baseToken, redirect_uri: "https://evil.invalid/callback" },
    ];
    for (const body of badTokenPayloads) {
      const res = await handle(makeRequest(provider.tokenPath, { body }), baseEnv, unused);
      assert.equal(res.status, 400, JSON.stringify(body));
      assertJsonNoStore(res);
      const text = await res.text();
      assert.deepEqual(JSON.parse(text), { error: "invalid_input" });
      assert.equal(text.includes(VALID_CODE), false);
      assert.equal(text.includes(secret), false);
    }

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
      const res = await handle(makeRequest(provider.refreshPath, { body }), baseEnv, unused);
      assert.equal(res.status, 400, JSON.stringify(body));
      assertJsonNoStore(res);
      const text = await res.text();
      assert.deepEqual(JSON.parse(text), { error: "invalid_input" });
      assert.equal(text.includes(secret), false);
    }
  });

  test(`${provider.name} token exchange works without code_verifier and filters response fields`, async () => {
    const env = makeEnv(provider, {
      [`${p}_TOKEN_URL`]: "https://evil.invalid/override",
    });

    let seenUrl = null;
    let seenOptions = null;
    const res = await handle(
      makeRequest(provider.tokenPath, {
        headers: { "Content-Type": "Application/JSON; charset=utf-8" },
        body: {
          code: VALID_CODE,
          redirect_uri: provider.defaultRedirect,
          token_url: "https://evil.invalid/override",
          extra_param: "ignored",
        },
      }),
      env,
      async (url, options) => {
        seenUrl = url;
        seenOptions = options;
        return Response.json({
          access_token: `${provider.name}_access_123`,
          refresh_token: `${provider.name}_refresh_456`,
          expires_in: 3600,
          scope: "alerts.read",
          token_type: "Bearer",
          id_token: "must_be_filtered_out",
          extra_debug: { internal: true },
        });
      },
    );

    assert.equal(res.status, 200);
    assertJsonNoStore(res);
    assert.equal(seenUrl, provider.upstreamUrl);
    assert.equal(seenOptions.method, "POST");
    assert.equal(seenOptions.redirect, "manual");
    assert.equal(seenOptions.headers["Content-Type"], "application/x-www-form-urlencoded");
    assert.equal(seenOptions.headers.Accept, "application/json");
    assert.ok(seenOptions.signal instanceof AbortSignal);

    const form = new URLSearchParams(seenOptions.body);
    assert.deepEqual(Object.fromEntries(form.entries()), {
      grant_type: "authorization_code",
      client_id: env[`${p}_CLIENT_ID`],
      client_secret: env[`${p}_CLIENT_SECRET`],
      redirect_uri: provider.defaultRedirect,
      code: VALID_CODE,
    });

    assert.deepEqual(await res.json(), {
      access_token: `${provider.name}_access_123`,
      refresh_token: `${provider.name}_refresh_456`,
      expires_in: 3600,
      scope: "alerts.read",
      token_type: "Bearer",
    });
  });

  test(`${provider.name} token exchange forwards optional code_verifier and supports custom redirect allowlist and minimal responses`, async () => {
    const customRedirect = `http://localhost:49000/${provider.name}/callback`;
    const env = makeEnv(provider, {
      [`${p}_REDIRECT_URIS`]: `${provider.defaultRedirect}, ${customRedirect}`,
    });
    const verifier = "A0._~-" + "x".repeat(122);
    const code = "C".repeat(512);

    let seenOptions = null;
    const res = await handle(
      makeRequest(provider.tokenPath, {
        body: {
          code,
          code_verifier: verifier,
          redirect_uri: customRedirect,
        },
      }),
      env,
      async (_url, options) => {
        seenOptions = options;
        return Response.json({
          access_token: `${provider.name}_minimal_access`,
          unexpected: "drop_me",
        });
      },
    );

    assert.equal(res.status, 200);
    assertJsonNoStore(res);

    const form = new URLSearchParams(seenOptions.body);
    assert.deepEqual(Object.fromEntries(form.entries()), {
      grant_type: "authorization_code",
      client_id: env[`${p}_CLIENT_ID`],
      client_secret: env[`${p}_CLIENT_SECRET`],
      redirect_uri: customRedirect,
      code_verifier: verifier,
      code,
    });

    assert.deepEqual(await res.json(), {
      access_token: `${provider.name}_minimal_access`,
    });
  });

  test(`${provider.name} refresh sends exact fixed upstream request and filters response fields`, async () => {
    const maxRefresh = "aA0._~+/=-" + "r".repeat(2038);
    let seenUrl = null;
    let seenOptions = null;

    const res = await handle(
      makeRequest(provider.refreshPath, {
        body: { refresh_token: maxRefresh, grant_type: "client_credentials" },
      }),
      baseEnv,
      async (url, options) => {
        seenUrl = url;
        seenOptions = options;
        return Response.json({
          access_token: `${provider.name}_access_new`,
          expires_in: "7200",
          token_type: "Bearer",
          unexpected_field: "drop_me",
        });
      },
    );

    assert.equal(res.status, 200);
    assertJsonNoStore(res);
    assert.equal(seenUrl, provider.upstreamUrl);
    assert.equal(seenOptions.method, "POST");
    assert.equal(seenOptions.redirect, "manual");
    assert.equal(seenOptions.headers["Content-Type"], "application/x-www-form-urlencoded");
    assert.ok(seenOptions.signal instanceof AbortSignal);

    const form = new URLSearchParams(seenOptions.body);
    assert.deepEqual(Object.fromEntries(form.entries()), {
      grant_type: "refresh_token",
      client_id: baseEnv[`${p}_CLIENT_ID`],
      client_secret: baseEnv[`${p}_CLIENT_SECRET`],
      refresh_token: maxRefresh,
    });

    assert.deepEqual(await res.json(), {
      access_token: `${provider.name}_access_new`,
      expires_in: 7200,
      token_type: "Bearer",
    });
  });

  test(`${provider.name} upstream errors, redirects and malformed responses map cleanly without leaking secrets`, async () => {
    const sensitiveCode = "secret_code_value_999";
    const sensitiveVerifier = "secret_verifier_" + "v".repeat(30);
    const sensitiveRefresh = "secret_refresh_token_888";
    const upstreamSecret = "upstream_private_detail_777";
    const clientSecret = baseEnv[`${p}_CLIENT_SECRET`];

    const cases = [
      [() => Response.json({ error: upstreamSecret }, { status: 400 }), 400, provider.rejectedError],
      [() => Response.json({ error: upstreamSecret }, { status: 401 }), 400, provider.rejectedError],
      [() => Response.json({ error: upstreamSecret }, { status: 403 }), 400, provider.rejectedError],
      [() => new Response(upstreamSecret, { status: 301, headers: { Location: "https://evil.invalid" } }), 502, provider.upstreamError],
      [() => new Response(upstreamSecret, { status: 302, headers: { Location: "https://evil.invalid" } }), 502, provider.upstreamError],
      [() => new Response(upstreamSecret, { status: 307, headers: { Location: "https://evil.invalid" } }), 502, provider.upstreamError],
      [() => Response.json({ error: upstreamSecret }, { status: 404 }), 502, provider.upstreamError],
      [() => Response.json({ error: upstreamSecret }, { status: 429 }), 502, provider.upstreamError],
      [() => Response.json({ error: upstreamSecret }, { status: 500 }), 502, provider.upstreamError],
      [() => Response.json({ error: upstreamSecret }, { status: 503 }), 502, provider.upstreamError],
      [() => new Response("<html>" + upstreamSecret + "</html>", { status: 200 }), 502, provider.upstreamError],
      [() => Response.json(null), 502, provider.upstreamError],
      [() => Response.json([]), 502, provider.upstreamError],
      [() => Response.json({ access_token: "" }), 502, provider.upstreamError],
      [() => Response.json({ refresh_token: "r" }), 502, provider.upstreamError],
      [() => Response.json({ access_token: upstreamSecret, refresh_token: "" }), 502, provider.upstreamError],
      [() => Response.json({ access_token: upstreamSecret, expires_in: 0 }), 502, provider.upstreamError],
      [() => Response.json({ access_token: upstreamSecret, expires_in: -10 }), 502, provider.upstreamError],
      [() => Response.json({ access_token: upstreamSecret, expires_in: 12.5 }), 502, provider.upstreamError],
      [() => Response.json({ access_token: upstreamSecret, expires_in: "7200s" }), 502, provider.upstreamError],
      [() => Response.json({ access_token: upstreamSecret, scope: null }), 502, provider.upstreamError],
      [() => Response.json({ access_token: upstreamSecret, token_type: "" }), 502, provider.upstreamError],
      [() => { throw new Error(upstreamSecret); }, 502, provider.upstreamError],
    ];

    for (const [upstream, expectedStatus, expectedError] of cases) {
      const tokenRes = await handle(
        makeRequest(provider.tokenPath, {
          body: { code: sensitiveCode, code_verifier: sensitiveVerifier, redirect_uri: provider.defaultRedirect },
        }),
        baseEnv,
        upstream,
      );
      assert.equal(tokenRes.status, expectedStatus);
      assertJsonNoStore(tokenRes);
      const tokenText = await tokenRes.text();
      assert.deepEqual(JSON.parse(tokenText), { error: expectedError });
      for (const leak of [sensitiveCode, sensitiveVerifier, upstreamSecret, clientSecret]) {
        assert.equal(tokenText.includes(leak), false, `token error leaked ${leak}`);
      }

      const refreshRes = await handle(
        makeRequest(provider.refreshPath, { body: { refresh_token: sensitiveRefresh } }),
        baseEnv,
        upstream,
      );
      assert.equal(refreshRes.status, expectedStatus);
      assertJsonNoStore(refreshRes);
      const refreshText = await refreshRes.text();
      assert.deepEqual(JSON.parse(refreshText), { error: expectedError });
      for (const leak of [sensitiveRefresh, upstreamSecret, clientSecret]) {
        assert.equal(refreshText.includes(leak), false, `refresh error leaked ${leak}`);
      }
    }
  });

  test(`${provider.name} rate limit enforces per-IP CF-Connecting-IP quota at the edge`, async () => {
    const unused = () => assert.fail("rate-limited request must not call upstream");
    const seenKeys = [];
    const limitedEnv = {
      ...baseEnv,
      [provider.limiterKey]: {
        limit({ key }) {
          seenKeys.push(key);
          return { success: false };
        },
      },
    };

    for (const path of [provider.tokenPath, provider.refreshPath]) {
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
      ...baseEnv,
      [provider.limiterKey]: {
        limit() {
          throw new Error("limiter backend error");
        },
      },
    };
    const failedClosed = await handle(makeRequest(provider.tokenPath, { body: {} }), brokenLimiterEnv, unused);
    assert.equal(failedClosed.status, 503);
    assertJsonNoStore(failedClosed);
    assert.deepEqual(await failedClosed.json(), { error: provider.unavailableError });
  });
}
