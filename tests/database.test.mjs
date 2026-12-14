import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

async function bootDb(t) {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    create role authenticated;
    create role anon;
    create role service_role;
    create schema auth;
    create table auth.users (id uuid primary key, email text);
    create function auth.uid() returns uuid language sql stable
      as $$select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid$$;
    grant usage on schema auth to authenticated;
  `);
  for (const file of [
    "20261127000001_backup_interest.sql",
    "20261128000002_platform_mvp.sql",
    "20261204000003_desktop_sessions.sql",
    "20261213000006_setup_backups.sql",
    "20261213000007_account_features.sql",
  ]) {
    const sql = await readFile(
      new URL("../supabase/migrations/" + file, import.meta.url),
      "utf8",
    );
    await db.exec(sql);
  }
  return db;
}

const alice = "a0000000-0000-4000-8000-000000000001";
const bob = "b0000000-0000-4000-8000-000000000002";
const carol = "c0000000-0000-4000-8000-000000000003";

test("desktop session functions are private and consume codes and rotated refresh credentials", async (t) => {
  const db = await bootDb(t);
  await db.query("insert into auth.users values ($1, 'alice@example.org')", [alice]);
  const pair = "47000000-0000-4000-8000-000000000001";
  const device = "47000000-0000-4000-8000-000000000002";
  const uri = "http://127.0.0.1:12345/callback";
  const challenge = "a".repeat(43);
  const code = "b".repeat(64);
  const access = "c".repeat(64);
  const refresh = "d".repeat(64);
  const nextAccess = "e".repeat(64);
  const nextRefresh = "f".repeat(64);
  const query = async (sql, args) => (await db.query("select " + sql + " as result", args)).rows[0].result;

  await db.exec("set role anon");
  await assert.rejects(query("public.desktop_pair_details($1)", [pair]), /permission denied/);
  await db.exec("reset role; set role authenticated");
  await assert.rejects(query("public.desktop_session_account($1)", [access]), /permission denied/);
  await assert.rejects(db.query("update private.desktop_devices set revoked_at = null where id = $1", [device]), /permission denied/);

  await db.exec("reset role; set role service_role");
  assert.equal(await query("public.desktop_pair_start($1,'Studio Linux','linux','1.11.0',$2,$3,$4,'313712',$5)",
    [pair, uri, "x".repeat(43), challenge, "a".repeat(64)]), true);
  assert.equal((await query("public.desktop_pair_details($1)", [pair])).device_name, "Studio Linux");
  assert.equal((await query("public.desktop_pair_decide($1,$2,$3)", [pair, alice, code])).redirect_uri, uri);
  assert.equal(await query("public.desktop_pair_details($1)", [pair]), null);
  const exchange = "public.desktop_pair_exchange($1,$2,$3,$4,$5,$6)";
  const exchangeArgs = [code, challenge, uri, device, access, refresh];
  assert.equal((await query(exchange, [code, "z".repeat(43), uri, device, access, refresh])).reason, "invalid_grant");
  assert.equal((await query(exchange, exchangeArgs)).ok, true);
  assert.equal((await query(exchange, exchangeArgs)).reason, "invalid_grant");
  assert.deepEqual(await query("public.desktop_session_account($1)", [access]), {
    account_id: alice, device_id: device, display_name: "alice@example.org", features: [],
  });
  const rotate = "public.desktop_session_refresh($1,$2,$3)";
  assert.equal((await query(rotate, [refresh, nextAccess, nextRefresh])).ok, true);
  assert.equal(await query("public.desktop_session_account($1)", [access]), null);
  assert.equal((await query("public.desktop_session_account($1)", [nextAccess])).account_id, alice);
  assert.equal((await query(rotate, [refresh, nextAccess, nextRefresh])).reason, "invalid_grant");
  assert.equal(await query("public.desktop_session_account($1)", [nextAccess]), null);
});

test("account features are granted by the service role only and reach the desktop session", async (t) => {
  const db = await bootDb(t);
  const query = async (sql, args) => (await db.query("select " + sql + " as result", args)).rows[0].result;
  const device = "67000000-0000-4000-8000-000000000001";
  const access = "5".repeat(64);
  await db.query("insert into auth.users values ($1, 'Alice@Example.org'), ($2, 'bob@example.org')", [alice, bob]);
  await db.query(`insert into private.desktop_devices(id, owner_id, device_name, platform, app_version, pairing_fingerprint)
    values ($1, $2, 'Rig', 'linux', '1.15.0', 'test-features')`, [device, alice]);
  await db.query(`insert into private.desktop_sessions(device_id, access_digest, access_expires_at, refresh_digest, refresh_expires_at)
    values ($1, $2, now() + interval '1 hour', repeat('6', 64), now() + interval '1 day')`, [device, access]);

  for (const role of ["anon", "authenticated"]) {
    await db.exec("reset role; set role " + role);
    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [alice]);
    await assert.rejects(query("public.grant_account_feature($1,'kick_follows')", [alice]), /permission denied/);
    await assert.rejects(query("public.revoke_account_feature($1,'kick_follows')", [alice]), /permission denied/);
    await assert.rejects(query("public.list_account_features()"), /permission denied/);
    await assert.rejects(db.query("insert into private.account_features(user_id, feature) values ($1,'kick_follows')", [alice]),
      /permission denied/);
  }

  await db.exec("reset role; set role service_role");
  assert.deepEqual((await query("public.desktop_session_account($1)", [access])).features, []);
  assert.deepEqual(await query("public.grant_account_feature($1,'kick_follows','pilot')", ["alice@example.org"]),
    { user_id: alice, features: ["kick_follows"] }, "an email finds the account, case ignored");
  assert.deepEqual((await query("public.grant_account_feature($1,'kick_follows')", [alice])).features, ["kick_follows"],
    "granting twice keeps one row");
  await assert.rejects(query("public.grant_account_feature($1,'everything')", [alice]), /account_features_feature_check/);
  await assert.rejects(query("public.grant_account_feature('nobody@example.org','kick_follows')"), /no account/);
  assert.deepEqual((await query("public.desktop_session_account($1)", [access])).features, ["kick_follows"]);
  const listed = await query("public.list_account_features()");
  assert.deepEqual(listed.map(({ user_id, email, feature, note }) => ({ user_id, email, feature, note })),
    [{ user_id: alice, email: "Alice@Example.org", feature: "kick_follows", note: "pilot" }]);
  assert.deepEqual(await query("public.list_account_features($1)", [bob]), []);

  await db.exec("reset role; set role authenticated");
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [alice]);
  assert.deepEqual((await db.query("select feature from private.account_features")).rows, [{ feature: "kick_follows" }],
    "owners read their own features");
  await assert.rejects(db.query("delete from private.account_features"), /permission denied/);
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [bob]);
  assert.equal((await db.query("select * from private.account_features")).rows.length, 0, "others see none");

  await db.exec("reset role; set role service_role");
  assert.deepEqual((await query("public.revoke_account_feature($1,'kick_follows')", [alice])).features, []);
  assert.deepEqual((await query("public.desktop_session_account($1)", [access])).features, []);
  await db.exec("reset role");
});

test("setup backups keep sealed parts per owner, rotate snapshots and enforce plans", async (t) => {
  const db = await bootDb(t);
  const query = async (sql, args) => (await db.query("select " + sql + " as result", args)).rows[0].result;
  const devices = ["57000000-0000-4000-8000-000000000001", "57000000-0000-4000-8000-000000000002"];
  const [aliceAccess, bobAccess] = ["1".repeat(64), "2".repeat(64)];
  await db.query("insert into auth.users values ($1, 'alice@example.org'), ($2, 'bob@example.org')", [alice, bob]);
  await db.query(`insert into private.desktop_devices(id, owner_id, device_name, platform, app_version, pairing_fingerprint)
    values ($1, $2, 'Rig', 'linux', '1.15.0', 'test-setup-a'), ($3, $4, 'Rig', 'windows', '1.15.0', 'test-setup-b')`,
  [devices[0], alice, devices[1], bob]);
  await db.query(`insert into private.desktop_sessions(device_id, access_digest, access_expires_at, refresh_digest, refresh_expires_at)
    values ($1, $2, now() + interval '1 hour', repeat('3', 64), now() + interval '1 day'),
      ($3, $4, now() + interval '1 hour', repeat('4', 64), now() + interval '1 day')`,
  [devices[0], aliceAccess, devices[1], bobAccess]);

  await db.exec("set role authenticated");
  await assert.rejects(query("public.desktop_setup($1,'quota','{}')", [aliceAccess]), /permission denied/);
  await assert.rejects(query("public.grant_setup_plan($1,'plus100',null)", [alice]), /permission denied/);
  await assert.rejects(db.query("insert into private.setup_plans values ($1,'plus300',1,1,true,null)", [alice]),
    /permission denied/);
  await db.exec("reset role; set role anon");
  await assert.rejects(db.query("select * from private.setup_parts"), /permission denied/);
  await db.exec("reset role; set role service_role");

  const setup = (op, data = {}, access = aliceAccess) => query("public.desktop_setup($1,$2,$3)", [access, op, data]);
  assert.equal((await setup("quota", {}, "0".repeat(64))).error, "access_denied");
  const quota = await setup("quota");
  assert.deepEqual({ ...quota, salt: undefined }, {
    plan: "free", limitBytes: 5_000_000, maxSnapshots: 1, media: false, usedBytes: 0, salt: undefined,
  });
  assert.match(quota.salt, /^[0-9a-f-]{36}$/);
  assert.equal((await setup("quota")).salt, quota.salt, "the salt is made once");
  assert.notEqual((await setup("quota", {}, bobAccess)).salt, quota.salt);

  const hash = (n) => n.toString(16).padStart(64, "0");
  const upload = async (h, bytes, access) => {
    const reserved = await setup("reserve", { hash: h, bytes }, access);
    if (reserved.error || reserved.exists) return reserved;
    return setup("finish", { hash: h }, access);
  };
  assert.equal((await setup("reserve", { hash: "x", bytes: 100 })).error, "invalid_input");
  assert.equal((await setup("reserve", { hash: hash(1), bytes: 27 })).error, "invalid_input");
  assert.equal((await setup("reserve", { hash: hash(1), bytes: 5_000_001 })).error, "quota_exceeded");
  assert.deepEqual(await setup("reserve", { hash: hash(1), bytes: 3_000_000 }), {});
  assert.equal((await setup("reserve", { hash: hash(1), bytes: 3_000_000 })).error, "busy");
  assert.deepEqual((await setup("check", { hashes: [hash(1), hash(1)] })).missing, [hash(1)], "writing is not stored");
  assert.equal((await setup("read", { hash: hash(1) })).error, "not_found");
  await setup("finish", { hash: hash(1) });
  assert.equal((await setup("read", { hash: hash(1) })).bytes, 3_000_000);
  assert.equal((await setup("read", { hash: hash(1) }, bobAccess)).error, "not_found", "parts are per owner");
  assert.deepEqual((await setup("check", { hashes: [hash(1)] }, bobAccess)).missing, [hash(1)]);
  assert.equal((await upload(hash(1), 3_000_000)).exists, true, "a part is stored once");
  assert.equal((await setup("reserve", { hash: hash(2), bytes: 2_000_001 })).error, "quota_exceeded");

  const snapshot = (parts, kinds = ["scenes", "actions"]) =>
    ({ label: "", made: 1_765_600_000, kinds, manifest: "A".repeat(100), parts });
  assert.equal((await setup("save", snapshot([hash(1)], ["scenes", "media"]))).error, "media_not_in_plan");
  assert.equal((await setup("save", snapshot([hash(1)], ["sounds"]))).error, "media_not_in_plan");
  assert.equal((await setup("save", snapshot([hash(1), hash(9)]))).error, "missing_part");
  assert.equal((await setup("save", snapshot([hash(1)], ["unknown"]))).error, "invalid_input");
  assert.equal((await setup("save", { ...snapshot([hash(1)]), manifest: "short" })).error, "invalid_input");
  const first = await setup("save", snapshot([hash(1), hash(1)]));
  assert.deepEqual(first.garbage, []);
  assert.deepEqual(await setup("list"), [{
    id: first.id, label: "", made: 1_765_600_000, size: 3_000_100, kinds: ["actions", "scenes"],
  }]);
  assert.deepEqual(await setup("get", { id: first.id }), { manifest: "A".repeat(100), parts: [hash(1)] });
  assert.equal((await setup("get", { id: first.id }, bobAccess)).error, "not_found");
  assert.equal((await setup("get", { id: "nope" })).error, "not_found");
  assert.equal((await setup("quota")).usedBytes, 3_000_100);

  // The free plan keeps one snapshot: a new 4 MB one fits because the old one goes first.
  assert.deepEqual(await upload(hash(2), 4_000_000), {});
  assert.equal((await setup("quota")).usedBytes, 7_000_100, "over the plan only until the next snapshot");
  assert.equal((await setup("reserve", { hash: hash(3), bytes: 1_000_001 })).error, "quota_exceeded");
  const second = await setup("save", snapshot([hash(2)]));
  assert.deepEqual(second.garbage, [hash(1)], "the replaced snapshot's parts are retired");
  assert.equal((await setup("list")).length, 1);
  assert.equal((await setup("get", { id: first.id })).error, "not_found");
  assert.deepEqual((await setup("check", { hashes: [hash(1)] })).missing, [hash(1)]);
  assert.equal((await setup("reserve", { hash: hash(1), bytes: 3_000_000 })).error, "busy", "until R2 confirms");
  assert.deepEqual(await setup("purged", { hashes: [hash(1)] }), {});
  assert.equal((await setup("quota")).usedBytes, 4_000_100);

  // Two snapshots on a 100 MB plan that can't both fit 5 MB: the save is refused and nothing changes.
  assert.equal((await query("public.grant_setup_plan($1,'plus100',now() + interval '1 day')", [alice])).maxSnapshots, 5);
  await assert.rejects(query("public.grant_setup_plan($1,'gold',null)", [alice]), /unknown plan/);
  assert.deepEqual({ ...(await setup("quota")), salt: undefined, usedBytes: undefined },
    { plan: "plus100", limitBytes: 100_000_000, maxSnapshots: 5, media: true, salt: undefined, usedBytes: undefined });
  const media = await setup("save", snapshot([hash(2)], ["media", "sounds"]));
  assert.ok(media.id, "paid plans take media");
  for (let i = 0; i < 3; i++) assert.ok((await setup("save", snapshot([hash(2)]))).id);
  const listed = await setup("list");
  assert.equal(listed.length, 5);
  const oldest = listed.at(-1).id;
  assert.equal(oldest, second.id);
  assert.deepEqual((await setup("save", snapshot([hash(2)]))).garbage, [], "shared parts stay");
  assert.equal((await setup("list")).some((item) => item.id === oldest), false, "the oldest goes first");
  assert.equal((await setup("list")).length, 5);

  await query("public.grant_setup_plan($1,'plus300',null)", [alice]);
  assert.equal((await setup("quota")).maxSnapshots, 10);
  await db.exec("reset role");
  await db.query("update private.setup_plans set until = now() - interval '1 second' where owner_id = $1", [alice]);
  await db.exec("set role service_role");
  assert.equal((await setup("quota")).plan, "free", "an expired plan falls back to free");
  assert.equal((await setup("save", snapshot([hash(2)], ["media"]))).error, "media_not_in_plan");
  assert.ok((await setup("save", snapshot([hash(2)]))).id);
  assert.equal((await setup("list")).length, 1, "a smaller plan rotates down to its count");
  const before = await setup("list");
  assert.deepEqual(await upload(hash(7), 4_000_000), {});
  assert.equal((await setup("save", snapshot([hash(2), hash(7)]))).error, "quota_exceeded");
  assert.deepEqual(await setup("list"), before, "a refused save keeps the old snapshot");

  const last = (await setup("list"))[0].id;
  assert.equal((await setup("delete", { id: last }, bobAccess)).error, "not_found");
  assert.deepEqual(await setup("delete", { id: last }), { deleted: true, garbage: [hash(2)] });
  assert.equal((await setup("delete", { id: last })).error, "not_found");

  // Quota alone lets a full account recover from an abandoned upload.
  await db.exec("reset role");
  await db.query("update private.setup_parts set touched = now() - interval '2 days' where hash = $1", [hash(7)]);
  await db.exec("set role service_role");
  const recovered = await setup("quota");
  assert.deepEqual(recovered.garbage, [hash(7)]);
  assert.equal(recovered.usedBytes, 0);
  assert.equal((await setup("quota")).garbage, undefined);

  // A later write also collects abandoned uploads.
  assert.deepEqual(await setup("reserve", { hash: hash(5), bytes: 100 }), {});
  await db.exec("reset role");
  await db.query("update private.setup_parts set touched = now() - interval '2 days' where hash = $1", [hash(5)]);
  await db.exec("set role service_role");
  await upload(hash(6), 100);
  const kept = await setup("save", snapshot([hash(6)]));
  assert.deepEqual(kept.garbage, [hash(5)]);

  await db.exec("reset role; set role authenticated");
  await query("set_config('request.jwt.claim.sub', $1, false)", [bob]);
  assert.equal((await db.query("select * from private.setup_snapshots")).rows.length, 0, "RLS hides others' rows");
  await query("set_config('request.jwt.claim.sub', $1, false)", [alice]);
  assert.equal((await db.query("select * from private.setup_snapshots")).rows.length, 1);
  await db.exec("reset role");
  await db.query("delete from auth.users where id = $1", [alice]);
  assert.equal((await db.query("select * from private.setup_parts where owner_id = $1", [alice])).rows.length, 0);
});

test("full MVP schema enforces RLS isolation, grants, free claims, backup limits, and credential vault lock", async (t) => {
  const db = await bootDb(t);
  await db.query("insert into auth.users (id, email) values ($1, 'a@ex.org'), ($2, 'b@ex.org'), ($3, 'c@ex.org')", [
    alice,
    bob,
    carol,
  ]);
  const actAs = async (role, id = "") => {
    await db.exec("reset role");
    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [id]);
    await db.exec("set role " + role);
  };

  // Anon can browse published marketplace, but cannot touch profiles, designs, backups, connections, devices, or private schema.
  await actAs("anon");
  const initialMarket = (await db.query("select public.browse_marketplace(null, null, null) as rows")).rows[0].rows;
  assert.deepEqual(initialMarket, []);
  await assert.rejects(db.query("select public.get_profile()"), /permission denied/);
  await assert.rejects(db.query("select public.list_backups()"), /permission denied/);
  await assert.rejects(db.query("select * from private.profiles"), /permission denied/);
  await assert.rejects(db.query("select * from private.oauth_credentials"), /permission denied/);

  // Alice sets up profile, saves a Studio design, and shares it by handle with Bob.
  await actAs("authenticated", alice);
  const aliceProfile = (
    await db.query("select public.upsert_profile('alice_fx', 'Alice FX', 'OBS overlay maker', true) as p")
  ).rows[0].p;
  assert.equal(aliceProfile.handle, "alice_fx");
  assert.equal(aliceProfile.creator_enabled, true);

  await actAs("authenticated", bob);
  await db.query("select public.upsert_profile('bob_live', 'Bob Live', '', false)");

  // OAuth credentials vault must be completely unreachable even for authenticated users.
  await assert.rejects(db.query("select * from private.oauth_credentials"), /permission denied/);

  await actAs("authenticated", alice);
  const designId = "10000000-0000-4000-8000-000000000001";
  const saved = (
    await db.query("select public.save_design($1, 'goal', 'Sub Goal Glass', $2::jsonb) as ok", [
      designId,
      JSON.stringify({ label: "Sub goal", current: 18, target: 25, accent: "#22d3ee" }),
    ])
  ).rows[0].ok;
  assert.equal(saved, true);

  // Carol cannot see Alice's private design.
  await actAs("authenticated", carol);
  assert.deepEqual((await db.query("select public.list_designs() as rows")).rows[0].rows, []);

  // Alice grants Bob access using his handle (@bob_live).
  await actAs("authenticated", alice);
  const grantRes = (
    await db.query("select public.set_design_grant($1, '@bob_live', true) as res", [designId])
  ).rows[0].res;
  assert.equal(grantRes.ok, true);
  assert.equal(grantRes.recipient_id, bob);

  // Bob sees the shared design as read-only (owned=false) and cannot overwrite or delete it.
  await actAs("authenticated", bob);
  const bobDesigns = (await db.query("select public.list_designs() as rows")).rows[0].rows;
  assert.equal(bobDesigns.length, 1);
  assert.equal(bobDesigns[0].owned, false);
  await assert.rejects(
    db.query("select public.save_design($1, 'goal', 'Hijacked', '{}'::jsonb)", [designId]),
    /row-level security/,
  );
  assert.equal((await db.query("select public.delete_design($1) as ok", [designId])).rows[0].ok, false);

  // Marketplace: Alice publishes one free listing and one paid listing.
  await actAs("authenticated", alice);
  const freeId = "20000000-0000-4000-8000-000000000001";
  const paidId = "20000000-0000-4000-8000-000000000002";
  await db.query(
    `select public.publish_listing($1, 'glass-clock-free', 'Glass Clock Free',
      'Clean frosted clock overlay ready for OBS browser sources.', 'clocks',
      array['local'], array['settings'], 0, 'USD', 'clock', '{"color":"#22d3ee"}'::jsonb, '1.0.0', 'published')`,
    [freeId],
  );
  await db.query(
    `select public.publish_listing($1, 'pro-subathon-pack', 'Pro Subathon Pack',
      'Animated subathon bar and action rules for Twitch and Kick.', 'goals',
      array['twitch','kick'], array['alerts','actions.run'], 1200, 'USD', 'goal', '{"target":100}'::jsonb, '1.2.0', 'published')`,
    [paidId],
  );

  // Anon sees both published listings with Alice's creator handle, never her email,
  // and paid listing configs are masked until unlocked.
  await actAs("anon");
  const marketRows = (await db.query("select public.browse_marketplace(null, null, null) as rows")).rows[0].rows;
  assert.equal(marketRows.length, 2);
  assert.equal(marketRows[0].creator_handle, "alice_fx");
  assert.doesNotMatch(JSON.stringify(marketRows), /a@ex\.org/);
  const anonFree = marketRows.find((r) => r.id === freeId);
  const anonPaid = marketRows.find((r) => r.id === paidId);
  assert.deepEqual(anonFree.config, { color: "#22d3ee" });
  assert.deepEqual(anonPaid.config, {});

  // Bob can claim the free listing, cannot see paid config yet, and CANNOT self-claim the paid listing.
  await actAs("authenticated", bob);
  const bobBeforeGrant = (await db.query("select public.browse_marketplace(null, null, null) as rows")).rows[0].rows;
  assert.deepEqual(bobBeforeGrant.find((r) => r.id === paidId).config, {});
  const claimFree = (await db.query("select public.claim_free_listing($1) as res", [freeId])).rows[0].res;
  assert.equal(claimFree.ok, true);
  const claimPaid = (await db.query("select public.claim_free_listing($1) as res", [paidId])).rows[0].res;
  assert.equal(claimPaid.ok, false);
  assert.equal(claimPaid.reason, "payment_required");
  await assert.rejects(
    db.query("insert into private.listing_grants (listing_id, owner_id, recipient_id, grant_type) values ($1, $2, $3, 'free_claim')", [
      paidId,
      alice,
      bob,
    ]),
    /row-level security/,
  );

  // Alice explicitly grants Bob access to her paid pack; Bob now receives its config too.
  await actAs("authenticated", alice);
  const grantPaid = (
    await db.query("select public.grant_listing_access($1, 'bob_live', true) as res", [paidId])
  ).rows[0].res;
  assert.equal(grantPaid.ok, true);

  await actAs("authenticated", bob);
  const bobAfterGrant = (await db.query("select public.browse_marketplace(null, null, null) as rows")).rows[0].rows;
  assert.deepEqual(bobAfterGrant.find((r) => r.id === paidId).config, { target: 100 });
  const bobEntitlements = (await db.query("select public.my_entitlements() as e")).rows[0].e;
  assert.equal(bobEntitlements.unlocked.length, 2);

  // Backups: Alice saves 5 snapshots, 6th is rejected by limit; Bob sees 0.
  await actAs("authenticated", alice);
  const hash = "a".repeat(64);
  for (let i = 1; i <= 5; i++) {
    const res = (
      await db.query(
        "select public.save_backup($1, $2, 'v1.10.1', 1, 512, $3, '{\"actions\":4}'::jsonb, '{\"actions\":[]}'::jsonb) as res",
        [`30000000-0000-4000-8000-00000000000${i}`, `Backup ${i}`, hash],
      )
    ).rows[0].res;
    assert.equal(res.ok, true);
  }
  const sixth = (
    await db.query(
      "select public.save_backup($1, 'Backup 6', 'v1.10.1', 1, 512, $2, '{}'::jsonb, '{}'::jsonb) as res",
      ["30000000-0000-4000-8000-000000000006", hash],
    )
  ).rows[0].res;
  assert.equal(sixth.ok, false);
  assert.equal(sixth.reason, "snapshot_limit_reached");

  await actAs("authenticated", bob);
  assert.deepEqual((await db.query("select public.list_backups() as rows")).rows[0].rows, []);

  // Platform connections & Desktop devices isolation
  await actAs("authenticated", alice);
  await db.query(
    "select public.set_connection_state('kick', 'broadcaster', 'connected', 'kick_42', 'AliceKick', array['chat:write','user:read'], null)",
  );
  const devId = "40000000-0000-4000-8000-000000000001";
  await db.query("select public.pair_device($1, 'Studio Arch PC', 'linux', 'v1.10.1', 'fp_12345678')", [devId]);
  assert.equal((await db.query("select public.list_connections() as rows")).rows[0].rows.length, 1);
  assert.equal((await db.query("select public.list_devices() as rows")).rows[0].rows.length, 1);
  assert.equal((await db.query("select public.revoke_device($1) as ok", [devId])).rows[0].ok, true);

  // Active device cap (20) rejects the 21st active device while revoked ones do not count.
  for (let i = 1; i <= 20; i++) {
    const id = `41000000-0000-4000-8000-${String(i).padStart(12, "0")}`;
    const res = (await db.query("select public.pair_device($1, $2, 'linux', 'v1.10.1', $3) as res", [id, `Rig ${i}`, `fp_${String(i).padStart(8, "0")}`])).rows[0].res;
    assert.equal(res.ok, true);
  }
  const overDeviceCap = (
    await db.query("select public.pair_device('41000000-0000-4000-8000-000000000099', 'Rig 21', 'linux', 'v1.10.1', 'fp_00000099') as res")
  ).rows[0].res;
  assert.equal(overDeviceCap.ok, false);
  assert.equal(overDeviceCap.reason, "device_limit_reached");

  await actAs("authenticated", bob);
  assert.equal((await db.query("select public.list_connections() as rows")).rows[0].rows.length, 0);
  assert.equal((await db.query("select public.list_devices() as rows")).rows[0].rows.length, 0);

  // Account deletion cascades every record owned by Alice.
  await db.exec("reset role");
  await db.query("delete from auth.users where id = $1", [alice]);
  assert.equal((await db.query("select count(*)::int as c from private.profiles where user_id = $1", [alice])).rows[0].c, 0);
  assert.equal((await db.query("select count(*)::int as c from private.overlay_designs where owner_id = $1", [alice])).rows[0].c, 0);
  assert.equal((await db.query("select count(*)::int as c from private.marketplace_listings where owner_id = $1", [alice])).rows[0].c, 0);
  assert.equal((await db.query("select count(*)::int as c from private.backup_snapshots where owner_id = $1", [alice])).rows[0].c, 0);
  assert.equal((await db.query("select count(*)::int as c from private.platform_connections where owner_id = $1", [alice])).rows[0].c, 0);
  assert.equal((await db.query("select count(*)::int as c from private.desktop_devices where owner_id = $1", [alice])).rows[0].c, 0);
});
