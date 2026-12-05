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
    account_id: alice, device_id: device, display_name: "alice@example.org",
  });
  const rotate = "public.desktop_session_refresh($1,$2,$3)";
  assert.equal((await query(rotate, [refresh, nextAccess, nextRefresh])).ok, true);
  assert.equal(await query("public.desktop_session_account($1)", [access]), null);
  assert.equal((await query("public.desktop_session_account($1)", [nextAccess])).account_id, alice);
  assert.equal((await query(rotate, [refresh, nextAccess, nextRefresh])).reason, "invalid_grant");
  assert.equal(await query("public.desktop_session_account($1)", [nextAccess]), null);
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
