import test from "node:test";
import assert from "node:assert/strict";
import { startLocalSupabase } from "../dev/local-supabase.mjs";
import { startApiServer } from "../dev/api-server.mjs";

async function login(apiBase, email) {
  const otp = await fetch(apiBase + "/_local-supabase/auth/v1/otp", {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: "sb_publishable_localdev" },
    body: JSON.stringify({ email, create_user: false }),
  });
  assert.equal(otp.status, 200);
  const ver = await fetch(apiBase + "/_local-supabase/auth/v1/verify", {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: "sb_publishable_localdev" },
    body: JSON.stringify({ email, token: "123456", type: "email" }),
  });
  assert.equal(ver.status, 200);
  return ver.json();
}

async function req(apiBase, path, { method = "GET", token = null, body = undefined } = {}) {
  const headers = { Accept: "application/json" };
  if (token) headers.Authorization = "Bearer " + token;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const res = await fetch(apiBase + path, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, data: await res.json().catch(() => ({})) };
}

test("fullstack HTTP -> Worker -> PostgreSQL (PGlite) multi-user journey", async (t) => {
  process.env.LOCAL_SUPABASE_DATA = ":memory:";
  const dbPort = 19188;
  const apiPort = 19187;
  const { server: dbServer, db } = await startLocalSupabase(dbPort);
  const { server: apiServer, url: apiBase } = await startApiServer({
    port: apiPort,
    supabaseUrl: `http://127.0.0.1:${dbPort}`,
  });
  t.after(async () => {
    apiServer.close();
    dbServer.close();
    await db.close();
  });

  // 1. Public endpoints work unauthenticated and return seeded creator packs.
  const health = await req(apiBase, "/healthz");
  assert.equal(health.status, 200);
  assert.equal(health.data.status, "ok");

  const publicMarket = await req(apiBase, "/api/marketplace");
  assert.equal(publicMarket.status, 200);
  assert.equal(publicMarket.data.communityEnabled, true);
  assert.ok(publicMarket.data.listings.length >= 4);
  const seededPaid = publicMarket.data.listings.find((l) => l.price_cents > 0);
  const seededFree = publicMarket.data.listings.find((l) => l.price_cents === 0);
  assert.deepEqual(seededPaid.config, {});
  assert.ok(Object.keys(seededFree.config).length > 0);

  // 2. Real OTP sign-in for Alice (creator) and Bob (streamer).
  const aliceAuth = await login(apiBase, "alice@streamerz.local");
  const bobAuth = await login(apiBase, "bob@streamerz.local");
  const aliceToken = aliceAuth.access_token;
  const bobToken = bobAuth.access_token;

  // 3. Alice saves an overlay in Studio and grants private access to @bob_live.
  const designId = "55555555-0000-4000-8000-000000000001";
  const saved = await req(apiBase, `/api/designs/${designId}`, {
    method: "PUT",
    token: aliceToken,
    body: {
      template_kind: "goal",
      title: "Hype Train Goal",
      config: { label: "Hype Goal", current: 12, target: 50, unit: "subs" },
    },
  });
  assert.equal(saved.status, 200);
  assert.equal(saved.data.saved, true);

  const granted = await req(apiBase, `/api/designs/${designId}/grants`, {
    method: "PUT",
    token: aliceToken,
    body: { recipient: "@bob_live" },
  });
  assert.equal(granted.status, 200);
  assert.equal(granted.data.ok, true);

  // Bob sees the shared overlay as read-only and cannot modify it.
  const bobDesigns = await req(apiBase, "/api/designs", { token: bobToken });
  assert.equal(bobDesigns.status, 200);
  const shared = bobDesigns.data.designs.find((d) => d.id === designId);
  assert.ok(shared);
  assert.equal(shared.owned, false);

  const hijack = await req(apiBase, `/api/designs/${designId}`, {
    method: "PUT",
    token: bobToken,
    body: { template_kind: "goal", title: "Stolen", config: {} },
  });
  assert.equal(hijack.status, 400);

  // 4. Alice publishes a free pack and a paid ($15) pack.
  const freePub = await req(apiBase, "/api/marketplace", {
    method: "POST",
    token: aliceToken,
    body: {
      slug: "clean-clock-pack",
      title: "Clean Clock Pack",
      summary: "Minimal frosted OBS clock tested in fullstack.",
      category: "clocks",
      platforms: ["local"],
      permissions: ["settings"],
      price_cents: 0,
      currency: "USD",
      template_kind: "clock",
      config: { label: "LIVE" },
      version: "1.0.0",
    },
  });
  assert.equal(freePub.status, 201);

  const paidPub = await req(apiBase, "/api/marketplace", {
    method: "POST",
    token: aliceToken,
    body: {
      slug: "pro-alerts-pack",
      title: "Pro Alerts Pack",
      summary: "Premium custom overlay pack for Twitch and Kick.",
      category: "alerts",
      platforms: ["twitch", "kick"],
      permissions: ["alerts"],
      price_cents: 1500,
      currency: "USD",
      template_kind: "goal",
      config: { target: 100 },
      version: "1.0.0",
    },
  });
  assert.equal(paidPub.status, 201);

  // Bob claims free pack (200), is blocked from claiming paid pack (402).
  assert.equal((await req(apiBase, `/api/marketplace/${freePub.data.id}/claim`, { method: "POST", token: bobToken })).status, 200);
  assert.equal((await req(apiBase, `/api/marketplace/${paidPub.data.id}/claim`, { method: "POST", token: bobToken })).status, 402);

  // Alice grants Bob private access to the paid pack; Bob now has both unlocked.
  assert.equal(
    (await req(apiBase, `/api/marketplace/${paidPub.data.id}/grants`, {
      method: "PUT",
      token: aliceToken,
      body: { recipient: "@bob_live" },
    })).status,
    200,
  );
  const bobEnt = await req(apiBase, "/api/entitlements", { token: bobToken });
  assert.equal(bobEnt.status, 200);
  assert.equal(bobEnt.data.unlocked.length, 2);

  // 5. Backups: secret field blocked, clean snapshot stored & isolated from Bob.
  const badBackup = await req(apiBase, "/api/backups", {
    method: "POST",
    token: aliceToken,
    body: { label: "Leaked", payload: { twitch: { refresh_token: "secret_123" } } },
  });
  assert.equal(badBackup.status, 400);
  assert.equal(badBackup.data.error, "secret_field_blocked");

  const goodBackup = await req(apiBase, "/api/backups", {
    method: "POST",
    token: aliceToken,
    body: {
      label: "Stream Night",
      desktop_version: "v1.10.1",
      payload: { actions: [{ name: "Raid" }], commands: [{ name: "!so" }], timers: [] },
    },
  });
  assert.equal(goodBackup.status, 201);
  assert.equal((await req(apiBase, `/api/backups/${goodBackup.data.id}`, { token: aliceToken })).status, 200);
  assert.equal((await req(apiBase, `/api/backups/${goodBackup.data.id}`, { token: bobToken })).status, 404);

  // 6. Connections & desktop devices isolated per account.
  assert.equal(
    (await req(apiBase, "/api/connections/kick", {
      method: "PUT",
      token: aliceToken,
      body: { role: "broadcaster", status: "connected", external_name: "alice_kick", scopes: ["chat:write"] },
    })).status,
    200,
  );
  const dev = await req(apiBase, "/api/devices/pair", {
    method: "POST",
    token: aliceToken,
    body: { device_name: "Studio Rig", platform: "linux", app_version: "v1.10.1" },
  });
  assert.equal(dev.status, 201);
  assert.equal((await req(apiBase, `/api/devices/${dev.data.id}`, { method: "DELETE", token: aliceToken })).status, 200);

  assert.equal((await req(apiBase, "/api/connections", { token: bobToken })).data.connections.length, 0);
  assert.equal((await req(apiBase, "/api/devices", { token: bobToken })).data.devices.length, 0);
});
