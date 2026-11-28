import test from "node:test";
import assert from "node:assert/strict";
import { handle, findSecretField } from "../service/worker.mjs";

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
  });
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
  // Simulated connection writes are blocked outside localDev.
  assert.equal(
    (await handle(request("/api/connections/kick", "PUT", "tok", { role: "broadcaster", status: "connected", external_name: "alice", scopes: ["chat:write"] }), config, mockUpstream)).status,
    501,
  );
  const localDevConfig = {
    ...config,
    SUPABASE_URL: "http://127.0.0.1:18788",
    ALLOW_LOCAL_SUPABASE: "true",
    LOCAL_DEV_MODE: "true",
  };
  assert.equal(
    (await handle(request("/api/connections/kick", "PUT", "tok", { role: "broadcaster", status: "connected", external_name: "alice", scopes: ["chat:write"] }), localDevConfig, mockUpstream)).status,
    200,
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
    ["upsert_profile", "save_design", "set_connection_state", "pair_device"],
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
