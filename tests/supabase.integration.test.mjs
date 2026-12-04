// Real fullstack integration suite:
//   HTTP -> exact service/worker.mjs -> real Supabase GoTrue + Mailpit + PostgREST -> real PostgreSQL 17 RLS.
// Requires local Supabase CLI (`npm run db:start`).
import test from "node:test";
import assert from "node:assert/strict";
import { startApiServer } from "../dev/api-server.mjs";
import { resolveSupabaseEnv } from "../dev/supabase-env.mjs";
import { clearMailpit, waitForOtpCode } from "./mailpit.mjs";

const resolved = resolveSupabaseEnv({ preferLocal: true });

if (resolved.source !== "local-supabase") {
  test("real Supabase integration suite requires local Supabase CLI (`npm run db:start`)", () => {
    assert.fail(
      "Local Supabase CLI is not running. Start it with `npm run db:start` before running `npm run test:integration`.",
    );
  });
} else {
  const { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } = resolved.env;
  const mailpitUrl = resolved.mailpitUrl;

  async function realOtpLogin(email, { createUser = false } = {}) {
    await clearMailpit(mailpitUrl);
    const otpRes = await fetch(`${SUPABASE_URL}/auth/v1/otp`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: SUPABASE_PUBLISHABLE_KEY,
      },
      body: JSON.stringify({ email, create_user: createUser }),
    });
    const otpText = await otpRes.text();
    assert.equal(otpRes.status, 200, `OTP send failed for ${email}: ${otpText}`);

    const code = await waitForOtpCode(mailpitUrl, email);
    const verifyRes = await fetch(`${SUPABASE_URL}/auth/v1/verify`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: SUPABASE_PUBLISHABLE_KEY,
      },
      body: JSON.stringify({ email, token: code, type: "email" }),
    });
    const verifyText = await verifyRes.text();
    assert.equal(verifyRes.status, 200, `OTP verify failed for ${email}: ${verifyText}`);
    return JSON.parse(verifyText);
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
    return {
      status: res.status,
      headers: res.headers,
      data: await res.json().catch(() => ({})),
    };
  }

  test("real Supabase (Postgres 17 + GoTrue + Mailpit + PostgREST) multi-user journey", async (t) => {
    const { server, url: apiBase } = await startApiServer({
      port: 0,
      env: resolved.env,
    });
    const cleanups = [];
    t.after(async () => {
      for (const fn of cleanups.reverse()) {
        await fn().catch(() => {});
      }
      server.close();
    });

    // 1. Public endpoints work unauthenticated, send security headers, and mask paid configs.
    const health = await req(apiBase, "/healthz");
    assert.equal(health.status, 200);
    assert.equal(health.data.status, "ok");
    assert.equal(health.headers.get("x-content-type-options"), "nosniff");
    assert.equal(health.headers.get("x-frame-options"), "DENY");

    const pilot = await req(apiBase, "/api/pilot");
    assert.equal(pilot.status, 200);
    assert.equal(pilot.data.enabled, true);
    assert.equal(pilot.data.url, SUPABASE_URL);

    const publicMarket = await req(apiBase, "/api/marketplace");
    assert.equal(publicMarket.status, 200);
    assert.equal(publicMarket.data.communityEnabled, true);
    assert.ok(publicMarket.data.listings.length >= 4);
    const seededPaid = publicMarket.data.listings.find((l) => l.price_cents > 0);
    const seededFree = publicMarket.data.listings.find((l) => l.price_cents === 0);
    assert.deepEqual(seededPaid.config, {}, "Paid listing config must be masked for anon");
    assert.ok(Object.keys(seededFree.config).length > 0, "Free listing config should be visible");

    // 2. Real GoTrue + Mailpit OTP login for seeded users Alice and Bob.
    const aliceAuth = await realOtpLogin("alice@streamerz.local");
    const bobAuth = await realOtpLogin("bob@streamerz.local");
    const aliceToken = aliceAuth.access_token;
    const bobToken = bobAuth.access_token;
    assert.ok(aliceToken && bobToken);

    // 3. PostgREST must never expose the private schema even to authenticated users.
    const directPrivate = await fetch(`${SUPABASE_URL}/rest/v1/profiles`, {
      headers: {
        apikey: SUPABASE_PUBLISHABLE_KEY,
        Authorization: `Bearer ${aliceToken}`,
        "Accept-Profile": "private",
      },
    });
    assert.notEqual(directPrivate.status, 200, "private schema must not be exposed via PostgREST");

    // 4. Alice saves an overlay design and grants private access to @bob_live.
    const designId = crypto.randomUUID();
    const saved = await req(apiBase, `/api/designs/${designId}`, {
      method: "PUT",
      token: aliceToken,
      body: {
        template_kind: "goal",
        title: "Real Postgres Goal",
        config: { label: "Sub Goal", current: 12, target: 50, unit: "subs" },
      },
    });
    assert.equal(saved.status, 200);
    assert.equal(saved.data.saved, true);

    cleanups.push(() => req(apiBase, `/api/designs/${designId}`, { method: "DELETE", token: aliceToken }));

    const granted = await req(apiBase, `/api/designs/${designId}/grants`, {
      method: "PUT",
      token: aliceToken,
      body: { recipient: "@bob_live" },
    });
    assert.equal(granted.status, 200);
    assert.equal(granted.data.ok, true);

    // Bob sees the shared design as read-only and cannot overwrite or delete it.
    const bobDesigns = await req(apiBase, "/api/designs", { token: bobToken });
    assert.equal(bobDesigns.status, 200);
    const shared = bobDesigns.data.designs.find((d) => d.id === designId);
    assert.ok(shared);
    assert.equal(shared.owned, false);

    const hijack = await req(apiBase, `/api/designs/${designId}`, {
      method: "PUT",
      token: bobToken,
      body: { template_kind: "goal", title: "Hijacked", config: {} },
    });
    assert.equal(hijack.status, 403);

    // 5. Marketplace: Alice publishes a free pack and a paid pack.
    const nonce = Date.now().toString(36);
    const freePub = await req(apiBase, "/api/marketplace", {
      method: "POST",
      token: aliceToken,
      body: {
        slug: `int-free-${nonce}`,
        title: "Integration Free Clock",
        summary: "Minimal frosted OBS clock verified on real Postgres 17.",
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
        slug: `int-paid-${nonce}`,
        title: "Integration Paid Goal",
        summary: "Paid goal pack verified on real PostgREST + RLS.",
        category: "goals",
        platforms: ["twitch", "kick"],
        permissions: ["alerts"],
        price_cents: 1500,
        currency: "USD",
        template_kind: "goal",
        config: { target: 250 },
        version: "1.0.0",
      },
    });
    assert.equal(paidPub.status, 201);

    cleanups.push(
      () => req(apiBase, `/api/marketplace/${freePub.data.id}`, { method: "DELETE", token: aliceToken }),
      () => req(apiBase, `/api/marketplace/${paidPub.data.id}`, { method: "DELETE", token: aliceToken }),
    );

    // Before grant, Bob sees masked config for paid pack, can claim free (200), blocked on paid (402).
    const bobMarketBefore = await req(apiBase, "/api/marketplace", { token: bobToken });
    const paidBefore = bobMarketBefore.data.listings.find((l) => l.id === paidPub.data.id);
    assert.deepEqual(paidBefore.config, {});

    assert.equal(
      (await req(apiBase, `/api/marketplace/${freePub.data.id}/claim`, { method: "POST", token: bobToken })).status,
      200,
    );
    assert.equal(
      (await req(apiBase, `/api/marketplace/${paidPub.data.id}/claim`, { method: "POST", token: bobToken })).status,
      402,
    );

    // After Alice grants paid pack to @bob_live, Bob receives full config and entitlement.
    assert.equal(
      (
        await req(apiBase, `/api/marketplace/${paidPub.data.id}/grants`, {
          method: "PUT",
          token: aliceToken,
          body: { recipient: "@bob_live" },
        })
      ).status,
      200,
    );
    const bobMarketAfter = await req(apiBase, "/api/marketplace", { token: bobToken });
    const paidAfter = bobMarketAfter.data.listings.find((l) => l.id === paidPub.data.id);
    assert.deepEqual(paidAfter.config, { target: 250 });

    // 6. Backups: secret field blocked, valid snapshot isolated from Bob.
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
        label: `Integration Snapshot ${nonce}`,
        desktop_version: "v1.10.1",
        payload: { actions: [{ name: "Raid" }], commands: [{ name: "!so" }], timers: [] },
      },
    });
    assert.equal(goodBackup.status, 201);
    cleanups.push(() => req(apiBase, `/api/backups/${goodBackup.data.id}`, { method: "DELETE", token: aliceToken }));

    assert.equal((await req(apiBase, `/api/backups/${goodBackup.data.id}`, { token: aliceToken })).status, 200);
    assert.equal((await req(apiBase, `/api/backups/${goodBackup.data.id}`, { token: bobToken })).status, 404);

    // 7. Simulated OAuth writes remain blocked (501); devices pair/revoke cleanly and stay isolated.
    assert.equal(
      (
        await req(apiBase, "/api/connections/kick", {
          method: "PUT",
          token: aliceToken,
          body: { role: "broadcaster", status: "connected", external_name: "alice", scopes: ["chat:write"] },
        })
      ).status,
      501,
    );

    const dev = await req(apiBase, "/api/devices/pair", {
      method: "POST",
      token: aliceToken,
      body: { device_name: `Int Rig ${nonce}`, platform: "linux", app_version: "v1.10.1" },
    });
    assert.equal(dev.status, 201);
    assert.equal((await req(apiBase, `/api/devices/${dev.data.id}`, { method: "DELETE", token: aliceToken })).status, 200);
    assert.equal((await req(apiBase, "/api/devices", { token: bobToken })).data.devices.length, 0);
  });
}
