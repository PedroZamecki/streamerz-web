import test from "node:test";
import assert from "node:assert/strict";
import worker, { handle, findSecretField } from "../service/worker.mjs";

const config = {
  PILOT_ENABLED: "true",
  PILOT_CONTACT: "test@example.org",
  SUPABASE_URL: "https://fixture.invalid",
  SUPABASE_PUBLISHABLE_KEY: "sb_publishable_fixture",
};

function request(path, method = "GET", auth = "", body = undefined) {
  const headers = {};
  if (auth) headers.Authorization = "Bearer " + auth;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  return new Request("http://localhost" + path, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

test("desktop API validates callback, grant and browser origin before upstream calls", async () => {
  const desktop = { ...config, DESKTOP_ENABLED: "true", SUPABASE_SECRET_KEY: "sb_secret_fixture" };
  const unused = () => assert.fail("invalid request made an upstream call");
  const base = "/api/v1/desktop";
  const options = {
    device_name: "Test PC",
    platform: "linux",
    app_version: "1.11.0",
    state: "s".repeat(43),
    code_challenge: "a".repeat(43),
  };
  assert.equal((await handle(request(base + "/account"), config, unused)).status, 503);
  assert.equal((await handle(request(base + "/account", "GET", "web.jwt.token"), desktop, unused)).status, 401);
  assert.equal((await handle(request(base + "/token", "POST", "", { grant_type: "unknown" }), desktop, unused)).status, 400);
  for (const redirect_uri of [
    "http://localhost:3000/callback",
    "https://127.0.0.1:3000/callback",
    "http://127.0.0.1:65536/callback",
    "http://127.0.0.1:3000/callback?code=foo",
    "http://127.0.0.1:3000/wrong",
    "http://127.0.0.1:3000@external.invalid/callback",
  ]) {
    const res = await handle(request(base + "/pair/start", "POST", "", { ...options, redirect_uri }), desktop, unused);
    assert.equal(res.status, 400, redirect_uri);
  }
  const decision = base + "/pair/d0000000-0000-4000-8000-000000000001/approve";
  const denied = await handle(request(decision, "POST", "web.jwt.token", {}), desktop, unused);
  assert.equal(denied.status, 403);
  assert.equal(denied.headers.get("Cache-Control"), "no-store");
  const rejected = await handle(request(base + "/pair/start", "POST", "", {
    ...options, device_name: "a".repeat(2500),
  }), desktop, unused);
  assert.equal(rejected.status, 413);
  const pilot = await (await handle(request("/api/pilot"), desktop, unused)).json();
  assert.equal(pilot.desktopEnabled, true);
  assert.equal(JSON.stringify(pilot).includes(desktop.SUPABASE_SECRET_KEY), false);
});

test("desktop rate limit rejects at the edge without touching storage", async () => {
  const env = {
    ...config,
    DESKTOP_ENABLED: "true",
    SUPABASE_SECRET_KEY: "sb_secret_fixture",
    ALLOW_LOCAL_SUPABASE: "true",
    DESKTOP_EDGE_LIMIT: {
      limit({ key }) {
        assert.equal(key, "local");
        return { success: false };
      },
    },
  };
  const limited = await handle(
    request("/api/v1/desktop/pair/start", "POST", "", {}),
    env,
    () => assert.fail("rate-limited request made an upstream call"),
  );
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get("Retry-After"), "60");
});

test("public service runs without accounts or credentials", async () => {
  const health = await handle(request("/healthz"), {});
  assert.equal(health.headers.get("X-Content-Type-Options"), "nosniff");
  assert.equal(health.headers.get("Referrer-Policy"), "no-referrer");
  assert.equal(health.headers.get("X-Frame-Options"), "DENY");
  assert.equal(health.headers.get("Cache-Control"), "no-store");
  assert.deepEqual(await health.json(), {
    status: "ok",
  });
  assert.deepEqual(await (await handle(request("/api/pilot"), {})).json(), {
    enabled: false,
    contact: null,
    openSignups: false,
  });
  assert.deepEqual(
    await (await handle(request("/api/pilot"), { ...config, PILOT_OPEN_SIGNUPS: "true" })).json(),
    {
      enabled: true,
      contact: config.PILOT_CONTACT,
      openSignups: true,
      url: config.SUPABASE_URL,
      key: config.SUPABASE_PUBLISHABLE_KEY,
    },
  );
  assert.deepEqual(await (await handle(request("/api/marketplace"), {})).json(), {
    listings: [],
    communityEnabled: false,
  });
  assert.equal((await handle(request("/api/backup-interest"), {})).status, 503);
  assert.equal((await handle(request("/api/backups"), {})).status, 503);
});

test("incomplete pilot settings fail closed without exposing secrets", async () => {
  for (const overrides of [
    { SUPABASE_PUBLISHABLE_KEY: "sb_secret_fixture" },
    { SUPABASE_URL: "http://fixture.invalid" },
    { SUPABASE_URL: "http://127.0.0.1:18788" }, // rejected unless ALLOW_LOCAL_SUPABASE=true
    { PILOT_CONTACT: "" },
  ]) {
    const response = await handle(request("/api/pilot"), {
      ...config,
      ...overrides,
    });
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), {
      error: "pilot_configuration_incomplete",
    });
  }
});

test("only supported authenticated operations reach storage", async () => {
  let calls = 0;
  const unexpected = () => {
    calls++;
    throw new Error();
  };
  assert.equal((await handle(request("/api/backup-interest"), config, unexpected)).status, 401);
  assert.equal((await handle(request("/api/profile"), config, unexpected)).status, 401);
  assert.equal((await handle(request("/api/designs"), config, unexpected)).status, 401);
  assert.equal((await handle(request("/api/backups"), config, unexpected)).status, 401);
  assert.equal((await handle(request("/api/connections"), config, unexpected)).status, 401);
  assert.equal((await handle(request("/api/devices"), config, unexpected)).status, 401);
  assert.equal(
    (await handle(request("/api/backup-interest", "POST", "fixture"), config, unexpected)).status,
    405,
  );
  assert.equal((await handle(request("/api/absent"), config, unexpected)).status, 404);
  assert.equal(calls, 0);
});

test("maps preferences to fixed account-scoped RPCs", async () => {
  for (const method of ["GET", "PUT", "DELETE"]) {
    const response = await handle(
      request("/api/backup-interest?user_id=other", method, "user-session"),
      config,
      async (url, options) => {
        assert.equal(
          url,
          config.SUPABASE_URL +
            "/rest/v1/rpc/" +
            (method === "GET" ? "get" : "set") +
            "_backup_interest",
        );
        assert.equal(options.headers.Authorization, "Bearer user-session");
        assert.equal(options.headers.apikey, config.SUPABASE_PUBLISHABLE_KEY);
        assert.equal(options.redirect, "manual");
        assert.deepEqual(
          JSON.parse(options.body),
          method === "GET" ? {} : { interested: method === "PUT" },
        );
        return Response.json(method !== "DELETE");
      },
    );
    assert.equal(response.headers.get("Cache-Control"), "no-store");
    assert.deepEqual(await response.json(), {
      interested: method !== "DELETE",
    });
  }
});

test("backup upload blocks secret fields and oversized payloads before calling storage", async () => {
  let calls = 0;
  const unexpected = () => {
    calls++;
    throw new Error();
  };

  assert.equal(findSecretField({ twitch: { access_token: "abc123" } }), "twitch.access_token");
  assert.equal(
    findSecretField({ notes: "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcdefghijk" }),
    "notes",
  );
  assert.equal(findSecretField({ actions: [{ name: "Welcome", enabled: true }] }), null);

  const secretRes = await handle(
    request("/api/backups", "POST", "user-session", {
      label: "Unsafe backup",
      payload: { kick: { client_secret: "super-secret" } },
    }),
    config,
    unexpected,
  );
  assert.equal(secretRes.status, 400);
  assert.equal((await secretRes.json()).error, "secret_field_blocked");

  const hugeRes = await handle(
    request("/api/backups", "POST", "user-session", {
      label: "Too big",
      payload: { blob: "x".repeat(100_500) },
    }),
    config,
    unexpected,
  );
  assert.equal(hugeRes.status, 413);
  assert.equal(calls, 0);

  // Valid clean backup computes SHA-256 and reaches save_backup RPC.
  let seenRpc = null;
  const okRes = await handle(
    request("/api/backups", "POST", "user-session", {
      label: "Clean snapshot",
      desktop_version: "v1.10.1",
      payload: { actions: [{ name: "Raid shoutout" }], commands: [{ name: "!so" }], timers: [] },
    }),
    config,
    async (url, options) => {
      seenRpc = url.split("/").pop();
      const sent = JSON.parse(options.body);
      assert.match(sent.p_checksum_sha256, /^[0-9a-f]{64}$/);
      assert.equal(sent.p_summary.actions, 1);
      assert.equal(sent.p_summary.commands, 1);
      return Response.json({ ok: true, id: sent.p_id });
    },
  );
  assert.equal(okRes.status, 201);
  assert.equal(seenRpc, "save_backup");
});

test("profile, designs, marketplace, connections, and devices validate inputs strictly", async () => {
  const calls = [];
  const mockUpstream = async (url, options) => {
    const rpc = url.split("/").pop();
    const body = JSON.parse(options.body);
    calls.push([rpc, body]);
    if (rpc === "upsert_profile") return Response.json({ handle: body.p_handle, display_name: body.p_display_name });
    if (rpc === "save_design") return Response.json(true);
    if (rpc === "set_connection_state") return Response.json({ ok: true, provider: body.p_provider, status: body.p_status });
    if (rpc === "pair_device") return Response.json({ ok: true, id: body.p_id });
    return Response.json([]);
  };

  assert.equal(
    (await handle(request("/api/profile", "PUT", "tok", { handle: "BAD HANDLE!", display_name: "A" }), config, mockUpstream)).status,
    400,
  );
  assert.equal(
    (await handle(request("/api/profile", "PUT", "tok", { handle: "valid_user", display_name: "Valid User", creator_enabled: true }), config, mockUpstream)).status,
    200,
  );
  assert.equal(
    (await handle(request("/api/designs/not-a-uuid", "PUT", "tok", { template_kind: "clock", title: "X", config: {} }), config, mockUpstream)).status,
    400,
  );
  assert.equal(
    (await handle(request("/api/designs/10000000-0000-4000-8000-000000000001", "PUT", "tok", { template_kind: "clock", title: "Clock", config: { color: "#ffffff" } }), config, mockUpstream)).status,
    200,
  );
  assert.equal(
    (await handle(request("/api/connections/invalid", "PUT", "tok", {}), config, mockUpstream)).status,
    404,
  );
  // Simulated connection writes are permanently disabled until real server-side OAuth lands.
  assert.equal(
    (await handle(request("/api/connections/kick", "PUT", "tok", { role: "broadcaster", status: "connected", external_name: "alice", scopes: ["chat:write"] }), config, mockUpstream)).status,
    501,
  );
  assert.equal(
    (await handle(request("/api/devices/pair", "POST", "tok", { device_name: "Main Rig", platform: "linux", app_version: "v1.10.1" }), config, mockUpstream)).status,
    201,
  );
  assert.equal(
    (await handle(
      request("/api/devices/pair", "POST", "tok", { device_name: "Over Limit", platform: "linux", app_version: "v1.10.1" }),
      config,
      async () => Response.json({ ok: false, reason: "device_limit_reached" }),
    )).status,
    409,
  );
  assert.deepEqual(
    calls.map((c) => c[0]),
    ["upsert_profile", "save_design", "pair_device"],
  );
});

test("upstream errors do not disclose request details or imply success", async () => {
  for (const [upstream, expected] of [
    [() => Response.json("private", { status: 401 }), 401],
    [() => Response.json("private", { status: 403 }), 403],
    [() => new Response(null, { status: 302, headers: { Location: "https://evil.invalid" } }), 503],
    [() => Response.json("private", { status: 500 }), 503],
    [() => Response.json({ token: "private" }), 502],
    [
      () => {
        throw new Error("private");
      },
      503,
    ],
  ]) {
    const response = await handle(
      request("/api/backup-interest", "PUT", "fixture"),
      config,
      upstream,
    );
    assert.equal(response.status, expected);
    assert.doesNotMatch(await response.text(), /private/);
  }
});

test("latest release reports only a stable tag and keeps the response usable when GitHub is unavailable", async () => {
  const path = "/api/releases/latest";
  const repo = "https://github.com/PedroZamecki/streamerz";
  const latestTag = "/releases/tag/v1.11.0";
  const latest = await handle(request(path), {}, async (url, options) => {
    assert.equal(url, repo + "/releases/latest");
    assert.equal(options.redirect, "manual");
    return Response.redirect(repo + latestTag, 302);
  });
  assert.deepEqual(await latest.json(), { tag: "v1.11.0" });
  assert.match(latest.headers.get("Cache-Control"), /^public/);
  for (const response of [
    Response.redirect(repo + latestTag + "-rc.1", 302),
    Response.redirect("https://github.com/a-different/repo" + latestTag, 302),
    Response.redirect("https://example.org/PedroZamecki/streamerz" + latestTag, 302),
    new Response("unexpected body"),
    new Response(null, { status: 302 }),
    new Response(null, { status: 429 }),
  ]) {
    assert.deepEqual(await (await handle(request(path), {}, async () => response)).json(), { tag: null });
  }
  assert.deepEqual(await (await handle(request(path), {}, async () => { throw new Error("unavailable"); })).json(), { tag: null });
  assert.equal((await handle(request(path, "POST"), {})).status, 405);
});

test("Google sign-in requires both account service and explicit provider configuration", async () => {
  const google = { PILOT_GOOGLE_ENABLED: "true" };
  const disabled = await handle(request("/api/pilot"), google);
  assert.equal((await disabled.json()).googleEnabled, undefined);
  const enabled = await handle(request("/api/pilot"), { ...config, ...google });
  assert.equal((await enabled.json()).googleEnabled, true);
});

test("legacy desktop pairing keeps its expected API origin and redirects only the browser", async () => {
  const req = new Request("https://streamerz.streamerz-web.workers.dev/api/v1/desktop/pair/start", {
    method: "POST",
    body: JSON.stringify({
      device_name: "Test PC", platform: "linux", app_version: "1.11.0",
      state: "s".repeat(43), code_challenge: "a".repeat(43), redirect_uri: "http://127.0.0.1:3000/callback",
    }),
  });
  const response = await handle(req, {
    ...config, DESKTOP_ENABLED: "true", SUPABASE_SECRET_KEY: "sb_secret_fixture",
  }, async () => Response.json(true));
  assert.equal(response.status, 201);
  const authorizationUrl = new URL((await response.json()).authorization_url);
  assert.equal(authorizationUrl.origin + authorizationUrl.pathname, "https://streamerz.streamerz-web.workers.dev/account/");
  assert.match(authorizationUrl.searchParams.get("pair"), /^[a-f0-9-]{36}$/);
  const redirect = await worker.fetch(new Request(authorizationUrl), {});
  assert.equal(redirect.status, 302);
  assert.equal(redirect.headers.get("Location"), "https://streamerz.app/account/" + authorizationUrl.search);

  authorizationUrl.searchParams.set("code", "existing-pkce-callback");
  const served = await worker.fetch(new Request(authorizationUrl), {
    ASSETS: { fetch: () => new Response("account page") },
  });
  assert.equal(await served.text(), "account page");
});

test("pages are served in the visitor's language at the same URL", async () => {
  const { browserLocale, negotiateLocale } = await import("../src/lib/locale.js");
  assert.equal(browserLocale("pt-BR,pt;q=0.9,en;q=0.8"), "pt-BR");
  assert.equal(browserLocale("en-US,pt;q=0.5"), "en");
  assert.equal(browserLocale("fr-FR,pt-PT;q=0.7"), "pt-BR");
  assert.equal(browserLocale("de, en;q=0, pt;q=0"), "en");
  assert.equal(negotiateLocale("a=1; streamerz-language=en", "pt-BR"), "en");
  assert.equal(negotiateLocale("streamerz-language=xx", "pt-BR"), "pt-BR");

  const built = new Set(["/", "/pt-br/", "/guides/chat/", "/pt-br/guides/chat/", "/dev/"]);
  const seen = [];
  const env = {
    ASSETS: {
      fetch(req) {
        const { pathname } = new URL(req.url);
        seen.push(pathname);
        const ETag = `"${pathname}"`;
        if (built.has(pathname) && req.headers.get("If-None-Match") === ETag) return new Response(null, { status: 304, headers: { ETag } });
        return built.has(pathname)
          ? new Response(pathname, { headers: { "Content-Type": "text/html; charset=utf-8", ETag } })
          : new Response("not found", { status: 404, headers: { "Content-Type": "text/html" } });
      },
    },
  };
  const page = (path, headers = {}) => worker.fetch(new Request("https://streamerz.app" + path, { headers }), env);
  // The overlay maker had its own page. Links to it lead to the overlays, in either language.
  for (const path of ["/studio", "/studio/", "/studio/?template=goal", "/pt-br/studio/"]) {
    const moved = await page(path);
    assert.equal(moved.status, 301, path);
    assert.equal(moved.headers.get("Location"), "https://streamerz.app/marketplace/");
  }

  let res = await page("/guides/chat/", { "Accept-Language": "pt-BR,en;q=0.5" });
  assert.equal(await res.text(), "/pt-br/guides/chat/");
  assert.equal(res.headers.get("Content-Language"), "pt-BR");
  assert.match(res.headers.get("Vary"), /Accept-Language, Cookie/);

  res = await page("/guides/chat/", { "Accept-Language": "pt-BR", Cookie: "streamerz-language=en" });
  assert.equal(await res.text(), "/guides/chat/");
  assert.equal(res.headers.get("Content-Language"), "en");

  // A page the browser kept stays in its language when it asks again.
  const kept = { "If-None-Match": '"/pt-br/guides/chat/"' };
  assert.equal((await page("/guides/chat/", { ...kept, "Accept-Language": "pt-BR" })).status, 304);
  assert.equal((await page("/pt-br/guides/chat/", kept)).status, 304);
  res = await page("/guides/chat/", { ...kept, "Accept-Language": "en" });
  assert.equal(await res.text(), "/guides/chat/");

  // Pages without a translated build fall back to English.
  res = await page("/dev/", { Cookie: "streamerz-language=pt-BR" });
  assert.equal(await res.text(), "/dev/");
  assert.equal(res.headers.get("Content-Language"), "en");

  // The Portuguese address answers by itself, for search engines, and the visitor keeps the language.
  res = await page("/pt-br/guides/chat/?x=1");
  assert.equal(res.status, 200);
  assert.equal(await res.text(), "/pt-br/guides/chat/");
  assert.equal(res.headers.get("Content-Language"), "pt-BR");
  assert.match(res.headers.get("Set-Cookie"), /^streamerz-language=pt-BR; Path=\/;.*Secure/);
  res = await page("/pt-br/dev/?x=1");
  assert.equal(res.status, 302);
  assert.equal(res.headers.get("Location"), "https://streamerz.app/dev/?x=1");

  // API routes never reach the asset fetch.
  seen.length = 0;
  res = await worker.fetch(new Request("https://streamerz.app/api/nope"), { ...env });
  assert.equal(res.status, 404);
  assert.deepEqual(seen, []);
});

test("search engines see one copy of each page", async () => {
  const env = { ASSETS: { fetch: async () => new Response("page", { headers: { "Content-Type": "text/html" } }) } };
  const visit = (url, init) => worker.fetch(new Request(url, init), env);
  let res = await visit("http://streamerz.app/guides/?a=1");
  assert.equal(res.status, 301);
  assert.equal(res.headers.get("Location"), "https://streamerz.app/guides/?a=1");
  assert.equal((await visit("http://streamerz.app/api/health", { method: "POST" })).status, 308);
  res = await visit("https://streamerz.app/guides/");
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("X-Robots-Tag"), null);
  for (const path of ["/", "/pt-br/"]) {
    res = await visit("https://streamerz.streamerz-web.workers.dev" + path);
    assert.equal(res.headers.get("X-Robots-Tag"), "noindex");
  }
  // A local server has no certificate and is left alone.
  assert.equal((await visit("http://127.0.0.1:8787/")).status, 200);
});

test("capabilities report a helper only when its switch and whole app are set", async () => {
  const read = async (env) => (await handle(request("/api/v1/capabilities"), env)).json();
  const off = await read({});
  assert.deepEqual(off, {
    version: 1,
    account: false,
    setupBackup: false,
    kickFollows: false,
    helpers: { kick: false, streamlabs: false, streamelements: false },
  });
  const half = await read({ STREAMLABS_ENABLED: "true", STREAMLABS_CLIENT_ID: "id" });
  assert.equal(half.helpers.streamlabs, false);
  const on = await read({
    ...config,
    DESKTOP_ENABLED: "true",
    STREAMLABS_ENABLED: "true",
    STREAMLABS_CLIENT_ID: "id",
    STREAMLABS_CLIENT_SECRET: "secret",
  });
  assert.equal(on.helpers.streamlabs, true);
  assert.equal(on.account, true);
  assert.equal(on.kickFollows, false, "the relay needs its switch, binding and Kick app");
  assert.ok(!JSON.stringify(on).includes("secret"));
  const follows = await read({
    ...config, DESKTOP_ENABLED: "true", SUPABASE_SECRET_KEY: "sb_secret_fixture", KICK_FOLLOWS_ENABLED: "true",
    KICK_FOLLOWS: {}, KICK_CLIENT_ID: "id", KICK_CLIENT_SECRET: "secret",
  });
  assert.equal(follows.kickFollows, true);
  assert.equal((await read({ KICK_RELAY_VPS_URL: "https://relay.example.org/" })).kickRelayOrigin, "https://relay.example.org");
  for (const bad of ["", "relay.example.org", "http://relay.example.org", "wss://relay.example.org",
    "https://relay.example.org/path", "https://relay.example.org/?a=1", "https://user@relay.example.org"]) {
    assert.ok(!("kickRelayOrigin" in await read({ KICK_RELAY_VPS_URL: bad })), bad);
  }
  const post = await handle(request("/api/v1/capabilities", "POST"), {});
  assert.equal(post.status, 405);
});

test("setup backups stay off without their switch and bucket, before any sign-in", async () => {
  const desktop = { ...config, DESKTOP_ENABLED: "true", SUPABASE_SECRET_KEY: "sb_secret_fixture" };
  const bucket = { put() {}, get() {}, delete() {} };
  const unused = () => assert.fail("a disabled setup backup reached storage");
  for (const env of [{}, desktop, { ...desktop, SETUP_BACKUP_ENABLED: "true" },
    { ...desktop, SETUP_BACKUP_ENABLED: "false", SETUP_BACKUPS: bucket }]) {
    const res = await handle(request("/api/v1/desktop/setup/quota"), env, unused);
    assert.equal(res.status, 404);
    assert.deepEqual(await res.json(), { error: "setup_backup_disabled" });
    assert.equal(res.headers.get("X-Content-Type-Options"), "nosniff");
    assert.equal(res.headers.get("Cache-Control"), "no-store");
    assert.equal((await (await handle(request("/api/v1/capabilities"), env)).json()).setupBackup, false);
  }
  const on = { ...desktop, SETUP_BACKUP_ENABLED: "true", SETUP_BACKUPS: bucket };
  assert.equal((await (await handle(request("/api/v1/capabilities"), on)).json()).setupBackup, true);
  assert.equal((await handle(request("/api/v1/desktop/setup/quota"), on, unused)).status, 401);
  assert.equal((await handle(request("/api/v1/desktop/setup/quota", "GET", "web.jwt.token"), on, unused)).status, 401);
});

test("setup backup requests are validated before storage", async () => {
  const { handleDesktopSetup, SETUP_PART_MAX } = await import("../service/desktop-setup.mjs");
  const base = "/api/v1/desktop/setup/";
  const hash = "ab".repeat(32);
  const env = {
    SETUP_BACKUP_ENABLED: "true",
    SETUP_BACKUPS: { put: unusedStorage, get: unusedStorage, delete: unusedStorage },
  };
  function unusedStorage() { assert.fail("an invalid request reached storage"); }
  const send = (route, method = "GET", { body, headers = {}, limit } = {}) => {
    const req = new Request("https://example.invalid" + base + route, {
      method, headers, body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
    });
    return handleDesktopSetup({
      request: req, path: base + route, method,
      session: { access_digest: "a".repeat(64), account_id: "a0000000-0000-4000-8000-000000000001" },
      env: limit ? { ...env, SETUP_BACKUP_EDGE_LIMIT: limit } : env,
      rpc: unusedStorage,
      json: (value, status = 200, extra = {}) => Response.json(value, { status, headers: extra }),
      readJsonBody: async (r, max) => {
        const text = await r.text();
        return text.length > max ? { error: "payload_too_large", status: 413 } : { data: JSON.parse(text || "{}") };
      },
    });
  };
  assert.equal((await send("nothing")).status, 404);
  assert.equal((await send("parts/" + hash.toUpperCase())).status, 400);
  assert.equal((await send("parts/" + hash + "/x")).status, 400);
  const wrong = await send("quota", "POST");
  assert.equal(wrong.status, 405);
  assert.equal(wrong.headers.get("Allow"), "GET");
  assert.equal((await send("snapshots/" + hash, "PUT")).headers.get("Allow"), "GET, DELETE");
  assert.equal((await send("snapshots/not-an-id")).status, 404);

  const put = (headers, body = "x") => send("parts/" + hash, "PUT", { headers, body });
  assert.equal((await put({})).status, 411);
  assert.equal((await put({ "Content-Length": "-1" })).status, 411);
  assert.equal((await put({ "Content-Length": String(SETUP_PART_MAX + 1) })).status, 413);
  assert.equal((await put({ "Content-Length": "27" })).status, 400);

  const check = (hashes) => send("parts/check", "POST", { body: { hashes } });
  assert.equal((await check([])).status, 400);
  assert.equal((await check(Array(1001).fill(hash))).status, 400);
  assert.equal((await check(["x"])).status, 400);

  const good = { manifest: "QUJD".repeat(20), parts: [hash], label: "", made: 1_765_600_000, kinds: ["scenes"] };
  for (const bad of [
    { manifest: "QUJD" },
    { manifest: "QUJD".repeat(20) + "!" },
    { manifest: "Q".repeat(1_000_004) },
    { parts: [] },
    { parts: ["x"] },
    { label: "a".repeat(81) },
    { label: "line\nbreak" },
    { made: 1.5 },
    { made: "1765600000" },
    { kinds: [] },
    { kinds: ["scenes", "passwords"] },
  ]) {
    assert.equal((await send("snapshots", "POST", { body: { ...good, ...bad } })).status, 400, JSON.stringify(bad).slice(0, 80));
  }

  const limited = await send("quota", "GET", {
    limit: {
      limit({ key }) {
        assert.equal(key, "a0000000-0000-4000-8000-000000000001");
        return { success: false };
      },
    },
  });
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get("Retry-After"), "60");
});
