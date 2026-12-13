// Real fullstack integration suite:
//   HTTP -> exact service/worker.mjs -> real Supabase GoTrue + Mailpit + PostgREST -> real PostgreSQL 17 RLS.
// Requires local Supabase CLI (`npm run db:start`).
import test from "node:test";
import { kickFollowJourney } from "./kick-follows.integration.mjs";
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { createHash, createPrivateKey, generateKeyPairSync, randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { getPlatformProxy } from "wrangler";
import { startApiServer } from "../dev/api-server.mjs";
import { createSignedPilotPack } from "../dev/sign-pilot-pack.mjs";
import { resolveSupabaseEnv } from "../dev/supabase-env.mjs";
import { clearMailpit, waitForOtpCode } from "./mailpit.mjs";
import { nativeOrigin, nativePilot } from "./desktop-native.mjs";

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

  async function req(apiBase, path, { method = "GET", token = null, body = undefined, origin = null, source = null } = {}) {
    const headers = { Accept: "application/json" };
    if (origin) headers.Origin = origin;
    if (source) headers["CF-Connecting-IP"] = source;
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
    const protectedListingId = crypto.randomUUID();
    const nativeBinary = process.env.STREAMERZ_TEST_BINARY;
    const keyId = nativeBinary ? "native-test" : "integration";
    const privateKey = nativeBinary
      ? createPrivateKey(await readFile(process.env.STREAMERZ_TEST_PACK_KEY))
      : generateKeyPairSync("ed25519").privateKey;
    const pack = await createSignedPilotPack({
      listing_id: protectedListingId,
      name: "Integration Break Screen",
      title: "Be right back",
      background_color: "#14be46",
      min_desktop_version: "1.11.0",
      version: "1.0.0",
    }, keyId, privateKey);
    const storageDir = await mkdtemp(join(tmpdir(), "streamerz-integration-storage-"));
    t.after(() => rm(storageDir, { recursive: true, force: true }));
    const configPath = join(storageDir, "wrangler.json");
    await writeFile(configPath, JSON.stringify({
      name: "streamerz-test",
      compatibility_date: "2026-11-01",
      r2_buckets: [
        { binding: "DESKTOP_PACKS", bucket_name: "streamerz-test-packs" },
        { binding: "SETUP_BACKUPS", bucket_name: "streamerz-test-setup" },
      ],
    }));
    const platform = await getPlatformProxy({ configPath, persist: false });
    t.after(() => platform.dispose());
    const bucket = platform.env.DESKTOP_PACKS;
    await bucket.put(pack.prefix + "signed-manifest.json", JSON.stringify(pack.descriptor));
    await bucket.put(pack.prefix + "pack.streamerz", pack.archive);
    const { server, url: apiBase } = await startApiServer({
      port: 0,
      publicOrigin: nativeBinary ? nativeOrigin : null,
      env: {
        ...resolved.env,
        DESKTOP_ENABLED: "true",
        DESKTOP_PACKS_ENABLED: "true",
        DESKTOP_PACK_PUBLIC_KEYS: JSON.stringify({ [keyId]: pack.publicKey }),
        DESKTOP_PACKS: bucket,
        SETUP_BACKUP_ENABLED: "true",
        SETUP_BACKUPS: platform.env.SETUP_BACKUPS,
        SUPABASE_SECRET_KEY: resolved.secretKey,
      },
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
    assert.ok(!(await req(apiBase, "/api/devices", { token: bobToken })).data.devices.some((item) => item.id === dev.data.id));
    // 8. Real desktop exchange, scoped credentials and a cross-install snapshot restore.
    const desktopBase = "/api/v1/desktop";
    async function pair(token, platform) {
      const verifier = randomBytes(32).toString("base64url");
      const state = randomBytes(32).toString("base64url");
      const redirectUri = "http://127.0.0.1:46471/callback";
      const start = await req(apiBase, desktopBase + "/pair/start", {
        method: "POST",
        source: "fd00::" + randomBytes(2).toString("hex") + ":" + randomBytes(2).toString("hex"),
        body: {
          device_name: "Integration " + platform,
          platform,
          app_version: "1.11.0",
          redirect_uri: redirectUri,
          state,
          code_challenge: createHash("sha256").update(verifier).digest("base64url"),
        },
      });
      assert.equal(start.status, 201, JSON.stringify(start.data));
      const approvalId = new URL(start.data.authorization_url).searchParams.get("pair");
      assert.ok(approvalId);
      const approvalPath = desktopBase + "/pair/" + approvalId + "/approve";
      const foreignOrigin = await req(apiBase, approvalPath, {
        method: "POST", token, origin: "https://example.invalid", body: {},
      });
      assert.equal(foreignOrigin.status, 403);
      const approval = await req(apiBase, approvalPath, {
        method: "POST", token, origin: nativeBinary ? nativeOrigin : apiBase, body: {},
      });
      assert.equal(approval.status, 200, JSON.stringify(approval.data));
      const callback = new URL(approval.data.callback_url);
      assert.equal(callback.origin + callback.pathname, redirectUri);
      assert.equal(callback.searchParams.get("state"), state);
      const grant = {
        grant_type: "authorization_code",
        code: callback.searchParams.get("code"),
        code_verifier: verifier,
        redirect_uri: redirectUri,
      };
      const wrongVerifier = await req(apiBase, desktopBase + "/token", {
        method: "POST", body: { ...grant, code_verifier: randomBytes(32).toString("base64url") },
      });
      assert.equal(wrongVerifier.status, 401);
      const exchanged = await req(apiBase, desktopBase + "/token", { method: "POST", body: grant });
      assert.equal(exchanged.status, 200, "device token exchange");
      assert.ok(exchanged.data.access_token && exchanged.data.refresh_token);
      assert.equal((await req(apiBase, desktopBase + "/token", { method: "POST", body: grant })).status, 401);
      const account = await req(apiBase, desktopBase + "/account", { token: exchanged.data.access_token });
      assert.equal(account.status, 200);
      cleanups.push(() => req(apiBase, "/api/devices/" + account.data.device_id, { method: "DELETE", token }));
      return { ...exchanged.data, ...account.data };
    }

    const nativeAlice = await pair(aliceToken, "linux");
    const secondAlice = await pair(aliceToken, "windows");
    const nativeBob = await pair(bobToken, "windows");
    assert.equal(nativeAlice.account_id, aliceAuth.user.id);
    assert.equal(nativeBob.account_id, bobAuth.user.id);
    assert.equal((await req(apiBase, "/api/profile", { token: nativeAlice.access_token })).status, 401);
    const portable = {
      idempotency_key: crypto.randomUUID(),
      label: "Integration desktop preferences",
      desktop_version: "1.11.0",
      schema_version: 1,
      payload: '{ "theme":"light", "locale":"en_US", "animations":false }',
    };
    const savePortable = (body) => req(apiBase, desktopBase + "/backups", {
      method: "POST", token: nativeAlice.access_token, body,
    });
    const snap = await savePortable(portable);
    assert.equal(snap.status, 201, JSON.stringify(snap.data));
    cleanups.push(() => req(apiBase, "/api/backups/" + snap.data.id, { method: "DELETE", token: aliceToken }));
    const retry = await savePortable(portable);
    assert.equal(retry.status, 200);
    assert.equal(retry.data.id, snap.data.id);
    assert.equal((await savePortable({ ...portable, payload: portable.payload.replace("light", "dark") })).status, 409);
    const snapshotPath = desktopBase + "/backups/" + snap.data.id;
    const restored = await req(apiBase, snapshotPath, { token: secondAlice.access_token });
    assert.equal(restored.status, 200);
    assert.equal(restored.data.backup.payload, portable.payload);
    assert.equal(restored.data.backup.checksum_sha256, createHash("sha256").update(portable.payload).digest("hex"));
    assert.equal((await req(apiBase, snapshotPath, { token: nativeBob.access_token })).status, 404);
    assert.equal((await req(apiBase, desktopBase + "/backups", { token: aliceToken })).status, 401);
    const refresh = await req(apiBase, desktopBase + "/token", {
      method: "POST", body: { grant_type: "refresh_token", refresh_token: nativeAlice.refresh_token },
    });
    assert.equal(refresh.status, 200);
    assert.equal((await req(apiBase, desktopBase + "/account", { token: nativeAlice.access_token })).status, 401);
    assert.equal((await req(apiBase, desktopBase + "/account", { token: refresh.data.access_token })).status, 200);
    const devicePath = "/api/devices/" + nativeAlice.device_id;
    assert.equal((await req(apiBase, devicePath, { method: "DELETE", token: aliceToken })).status, 200);
    assert.equal((await req(apiBase, snapshotPath, { token: refresh.data.access_token })).status, 401);
    assert.equal((await req(apiBase, snapshotPath, { token: secondAlice.access_token })).status, 200);

    // Online setup backups: sealed parts in local R2, rows in real Postgres, owner-only.
    {
      const setupBucket = platform.env.SETUP_BACKUPS;
      const setupPath = desktopBase + "/setup/";
      const token = secondAlice.access_token;
      const setup = (suffix, method = "GET", body, as = token) => req(apiBase, setupPath + suffix, { method, body, token: as });
      const put = (hash, body, as = token) => fetch(apiBase + setupPath + "parts/" + hash, {
        method: "PUT", headers: { Authorization: "Bearer " + as, "Content-Type": "application/octet-stream" }, body,
      });
      const sealed = (size) => {
        const bytes = randomBytes(size);
        return { bytes, hash: createHash("sha256").update(bytes).digest("hex") };
      };
      const keyOf = (hash) => "u/" + secondAlice.account_id + "/" + hash;

      // Alice is a seeded account: start from the free plan with no snapshots, and end there.
      const grantPlan = (plan) => fetch(SUPABASE_URL + "/rest/v1/rpc/grant_setup_plan", {
        method: "POST",
        headers: { apikey: resolved.secretKey, "Content-Type": "application/json",
          ...(resolved.secretKey.startsWith("sb_secret_") ? {} : { Authorization: "Bearer " + resolved.secretKey }) },
        body: JSON.stringify({ p_owner: secondAlice.account_id, p_plan: plan, p_until: null }),
      });
      assert.equal((await grantPlan("free")).status, 200);
      cleanups.push(() => grantPlan("free"));
      for (const item of (await setup("snapshots")).data) await setup("snapshots/" + item.id, "DELETE");

      assert.equal((await req(apiBase, "/api/v1/capabilities")).data.setupBackup, true);
      assert.equal((await req(apiBase, setupPath + "quota")).status, 401, "a desktop sign-in is required");
      const quota = await setup("quota");
      assert.equal(quota.status, 200);
      assert.equal(quota.headers.get("X-Content-Type-Options"), "nosniff");
      assert.deepEqual({ ...quota.data, salt: null }, {
        plan: "free", limitBytes: 5_000_000, usedBytes: 0, maxSnapshots: 1, media: false, salt: null,
      });
      assert.equal((await setup("quota")).data.salt, quota.data.salt, "the salt is made once per account");
      assert.notEqual((await setup("quota", "GET", undefined, nativeBob.access_token)).data.salt, quota.data.salt);

      const one = sealed(3_000_000);
      assert.deepEqual((await setup("parts/check", "POST", { hashes: [one.hash] })).data.missing, [one.hash]);
      const forged = await put(one.hash, randomBytes(3_000_000));
      assert.equal(forged.status, 400, "R2 refuses bytes that don't match their hash");
      assert.deepEqual(await forged.json(), { error: "hash_mismatch" });
      assert.equal(await setupBucket.head(keyOf(one.hash)), null);
      assert.equal((await put(one.hash, one.bytes)).status, 201);
      assert.equal((await put(one.hash, one.bytes)).status, 200, "stored once");
      assert.equal((await setupBucket.head(keyOf(one.hash))).size, 3_000_000);
      assert.deepEqual((await setup("parts/check", "POST", { hashes: [one.hash] })).data.missing, []);
      assert.equal((await setup("parts/" + one.hash, "GET", undefined, nativeBob.access_token)).status, 404);
      const download = await fetch(apiBase + setupPath + "parts/" + one.hash, { headers: { Authorization: "Bearer " + token } });
      assert.equal(download.headers.get("Content-Type"), "application/octet-stream");
      assert.equal(download.headers.get("X-Frame-Options"), "DENY");
      assert.ok(Buffer.from(await download.arrayBuffer()).equals(one.bytes));

      const copy = (parts, kinds = ["scenes", "actions"]) =>
        ({ manifest: randomBytes(90).toString("base64"), label: "", made: 1_765_600_000, parts, kinds });
      const media = await setup("snapshots", "POST", copy([one.hash], ["media"]));
      assert.deepEqual([media.status, media.data], [403, { error: "media_not_in_plan" }]);
      assert.equal((await setup("snapshots", "POST", copy([one.hash, sealed(40).hash]))).status, 409);
      const first = await setup("snapshots", "POST", copy([one.hash]));
      assert.equal(first.status, 201);

      // Free keeps one snapshot: the next one replaces it and its unused part leaves R2.
      const two = sealed(4_000_000);
      const over = await put(sealed(5_000_001).hash, randomBytes(5_000_001));
      assert.deepEqual([over.status, await over.json()], [413, { error: "quota_exceeded" }]);
      assert.equal((await put(two.hash, two.bytes)).status, 201);
      const second = await setup("snapshots", "POST", copy([two.hash]));
      assert.equal(second.status, 201);
      const listed = await setup("snapshots");
      assert.deepEqual(listed.data.map((item) => item.id), [second.data.id]);
      assert.deepEqual(listed.data[0].kinds, ["actions", "scenes"]);
      assert.equal((await setup("snapshots/" + first.data.id)).status, 404);
      assert.equal(await setupBucket.head(keyOf(one.hash)), null, "an unused part is deleted from R2");
      assert.equal((await setup("quota")).data.usedBytes, 4_000_000 + 120);

      // A plan granted by the service role takes media and more snapshots.
      const grant = await grantPlan("plus100");
      assert.equal(grant.status, 200, await grant.clone().text());
      const denied = await fetch(SUPABASE_URL + "/rest/v1/rpc/grant_setup_plan", {
        method: "POST",
        headers: { apikey: SUPABASE_PUBLISHABLE_KEY, Authorization: "Bearer " + aliceToken, "Content-Type": "application/json" },
        body: JSON.stringify({ p_owner: secondAlice.account_id, p_plan: "plus300", p_until: null }),
      });
      assert.ok(denied.status === 401 || denied.status === 403 || denied.status === 404, "browsers can't grant plans");
      assert.equal((await setup("quota")).data.plan, "plus100");
      const withMedia = await setup("snapshots", "POST", copy([two.hash], ["media", "scenes"]));
      assert.equal(withMedia.status, 201);
      assert.equal((await setup("snapshots")).data.length, 2);
      const fetched = await setup("snapshots/" + withMedia.data.id);
      assert.deepEqual(fetched.data.parts, [two.hash]);
      assert.equal((await setup("snapshots/" + withMedia.data.id, "DELETE", undefined, nativeBob.access_token)).status, 404);
      assert.equal((await setup("snapshots/" + withMedia.data.id, "DELETE")).status, 200);
      assert.ok(await setupBucket.head(keyOf(two.hash)), "a part another snapshot uses stays");
      assert.equal((await setup("snapshots/" + second.data.id, "DELETE")).status, 200);
      assert.equal(await setupBucket.head(keyOf(two.hash)), null);
      assert.equal((await setup("parts/" + two.hash)).status, 404);
      assert.equal((await setup("quota")).data.usedBytes, 0);

      // Optional Rust client test. Pass only a disposable local session over stdin.
      if (process.env.STREAMERZ_SETUP_TEST) {
        const client = spawn(process.env.STREAMERZ_SETUP_TEST,
          ["--ignored", "--exact", "cloud::tests::setup_through_local_worker"],
          { stdio: ["pipe", "pipe", "inherit"] });
        let output = "";
        client.stdout.on("data", (chunk) => { output += chunk; });
        client.stdin.end(new URL(apiBase).port + " " + token + "\n");
        const [status] = await once(client, "exit");
        assert.equal(status, 0, output);
        assert.match(output, /1 passed/);
        assert.equal((await setup("quota")).data.usedBytes, 0);
      }
    }

    await kickFollowJourney({ ...resolved.env, SUPABASE_SECRET_KEY: resolved.secretKey, DESKTOP_ENABLED: "true" }, secondAlice.access_token);

    // 9. A reviewed overlay is installed from private storage only by its owner or grantee.
    const protectedListing = await req(apiBase, "/api/marketplace", {
      method: "POST",
      token: aliceToken,
      body: {
        id: protectedListingId,
        slug: "int-pack-" + protectedListingId,
        title: "Integration Break Screen",
        summary: "A protected overlay tested against PostgREST and local R2.",
        category: "screens",
        price_cents: 500,
        template_kind: "pack",
        config: {},
        status: "unlisted",
        version: "1.0.0",
      },
    });
    assert.equal(protectedListing.status, 201);
    cleanups.push(() => req(apiBase, "/api/marketplace/" + protectedListingId, { method: "DELETE", token: aliceToken }));
    const { release } = pack;
    // The release is registered by the local test operator, never through an authenticated browser RPC.
    execFileSync("node_modules/.bin/supabase", ["db", "query", `
      insert into private.marketplace_pack_releases
        (listing_id, version, manifest_sha256, archive_sha256, archive_size_bytes, min_desktop_version)
      values ('${protectedListingId}', '1.0.0', '${release.manifest_sha256}', '${release.archive_sha256}',
              ${release.archive_size_bytes}, '1.11.0');
    `], { stdio: "pipe" });

    const packsPath = desktopBase + "/packs";
    const downloadPath = packsPath + "/" + protectedListingId;
    assert.equal((await req(apiBase, downloadPath, { token: aliceToken })).status, 401);
    assert.equal((await req(apiBase, downloadPath, { token: nativeBob.access_token })).status, 404);
    const grantPath = "/api/marketplace/" + protectedListingId + "/grants";
    const grantBody = { recipient: "@bob_live" };
    assert.equal((await req(apiBase, grantPath, { method: "PUT", token: aliceToken, body: grantBody })).status, 200);
    const studio = await realOtpLogin("studio@streamerz.local");
    const nativeStudio = await pair(studio.access_token, "linux");
    assert.deepEqual((await req(apiBase, packsPath, { token: nativeStudio.access_token })).data.packs, []);
    assert.equal((await req(apiBase, downloadPath, { token: nativeStudio.access_token })).status, 404);

    const grantedPacks = await req(apiBase, packsPath, { token: nativeBob.access_token });
    assert.equal(grantedPacks.status, 200);
    assert.equal(grantedPacks.data.packs.find((item) => item.id === protectedListingId)?.title, "Integration Break Screen");
    const packResponse = await req(apiBase, downloadPath, { token: nativeBob.access_token });
    assert.equal(packResponse.status, 200);
    assert.equal(packResponse.headers.get("cache-control"), "no-store");
    assert.equal(packResponse.data.manifest, pack.descriptor.manifest);
    assert.equal(createHash("sha256").update(Buffer.from(packResponse.data.archive, "base64url")).digest("hex"), release.archive_sha256);
    assert.equal((await req(apiBase, grantPath, { method: "DELETE", token: aliceToken, body: grantBody })).status, 200);
    assert.equal((await req(apiBase, downloadPath, { token: nativeBob.access_token })).status, 404);
    assert.equal((await req(apiBase, downloadPath, { token: secondAlice.access_token })).status, 200);

    if (nativeBinary) {
      const site = spawn("node_modules/.bin/astro", [
        "dev", "--host", "127.0.0.1", "--port", new URL(nativeOrigin).port, "--ignore-lock",
      ], { env: { ...process.env, DEV_API_ORIGIN: apiBase }, stdio: "ignore" });
      t.after(async () => {
        if (site.exitCode !== null || site.signalCode !== null) return;
        const exited = once(site, "exit");
        site.kill();
        await exited;
      });
      const deadline = Date.now() + 20_000;
      let ready = false;
      while (!ready && Date.now() < deadline) {
        ready = await fetch(nativeOrigin + "/healthz").then((res) => res.ok, () => false);
        if (!ready) await delay(100);
      }
      assert.ok(ready, "native pilot site starts on the compiled desktop origin");
      const email = `native-${crypto.randomUUID()}@streamerz.local`;
      const admin = SUPABASE_URL + "/auth/v1/admin/users";
      const adminHeaders = { apikey: resolved.secretKey, "Content-Type": "application/json" };
      const provision = await fetch(admin, {
        method: "POST", headers: adminHeaders, body: JSON.stringify({ email, email_confirm: true }),
      });
      assert.ok(provision.ok, "create an isolated local test account");
      const { id } = await provision.json();
      cleanups.push(() => fetch(admin + "/" + id, { method: "DELETE", headers: adminHeaders }));
      const grantNative = await req(apiBase, grantPath, {
        method: "PUT", token: aliceToken, body: { recipient: id },
      });
      assert.equal(grantNative.status, 200);
      await nativePilot(t, {
        binary: nativeBinary, email, mailpitUrl, listingId: protectedListingId, title: "Integration Break Screen",
      });
    }
  });
}
