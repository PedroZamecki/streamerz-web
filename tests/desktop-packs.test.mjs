import { generateKeyPairSync } from "node:crypto";
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { strFromU8, unzipSync } from "fflate";
import { createSignedPilotPack } from "../dev/sign-pilot-pack.mjs";
import { handleDesktopPacks, packSha256 } from "../service/desktop-packs.mjs";

const listingId = "ac000000-0000-4000-8000-000000000001";
const listPath = "/api/v1/desktop/packs";
const packPath = listPath + "/" + listingId;

test("pilot signing emits an inert format-1 overlay and delivery verifies its exact bytes", async () => {
  const source = {
    listing_id: listingId,
    name: "Protected break screen",
    title: '<script>alert("unexpected")</script>',
    subtitle: "Be right back",
    min_desktop_version: "1.11.0",
    version: "1.0.0",
  };
  const { privateKey } = generateKeyPairSync("ed25519");
  const pack = await createSignedPilotPack(source, "pilot", privateKey);
  await assert.rejects(createSignedPilotPack({ ...source, text_color: "red; }" }, "pilot", privateKey), /Invalid/);
  const unpacked = unzipSync(pack.archive);
  assert.deepEqual(Object.keys(unpacked).sort(), ["files/index.html", "template.json"]);
  const template = JSON.parse(strFromU8(unpacked["template.json"]));
  assert.equal(template.format, 1);
  assert.deepEqual(template.meta.permissions, []);
  assert.match(strFromU8(unpacked["files/index.html"]), /&lt;script&gt;/);
  assert.doesNotMatch(strFromU8(unpacked["files/index.html"]), /<script>/);
  // OBS Browser Source CSS clears the body background, so the card must paint its own box.
  assert.match(strFromU8(unpacked["files/index.html"]), /\nmain \{[^}]*height: 100%[^}]*background: #/);
  assert.doesNotMatch(strFromU8(unpacked["files/index.html"]), /\nbody \{[^}]*background/);

  const files = new Map([
    [pack.prefix + "signed-manifest.json", Buffer.from(JSON.stringify(pack.descriptor))],
    [pack.prefix + "pack.streamerz", pack.archive],
  ]);
  const reads = [];
  const env = {
    DESKTOP_PACKS_ENABLED: "true",
    DESKTOP_PACK_PUBLIC_KEYS: JSON.stringify({ pilot: pack.publicKey }),
    DESKTOP_PACKS: {
      get: async (key) => {
        reads.push(key);
        const file = files.get(key);
        return file ? { size: file.length, arrayBuffer: async () => file } : null;
      },
    },
  };
  const json = (value, status, headers) => Response.json(value, {
    status, headers: { "Cache-Control": "no-store", ...headers },
  });
  const access = "ab".repeat(32);
  const rpc = async (name, args) => {
    assert.equal(args.p_access_digest, access);
    if (name === "desktop_list_packs") return { data: [{ id: listingId, title: source.title }] };
    assert.equal(name, "desktop_get_pack");
    assert.equal(args.p_listing_id, listingId);
    return { data: { id: listingId, ...pack.release } };
  };
  const call = (extra) => handleDesktopPacks({
    path: packPath, method: "GET", session: { access_digest: access }, env, rpc, json, ...extra,
  });
  assert.equal(await call({ path: "/api/v1/desktop/account" }), null);
  assert.equal((await call({ path: packPath + "/unexpected" })).status, 404);
  assert.equal((await call({ env: {}, rpc: () => assert.fail("feature disabled") })).status, 404);
  assert.equal((await call({ method: "POST" })).status, 405);
  assert.equal((await call({ session: null })).status, 401);
  assert.equal((await call({ rpc: async () => ({ data: null }) })).status, 404);
  assert.equal((await call({ rpc: async () => ({ data: { rate_limited: true } }) })).status, 429);
  assert.deepEqual(await (await call({ path: listPath })).json(), { packs: [{ id: listingId, title: source.title }] });
  assert.equal(reads.length, 0);

  const response = await call();
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  const download = await response.json();
  assert.equal(download.manifest, pack.descriptor.manifest);
  assert.equal(download.signature, pack.descriptor.signature);
  assert.equal(download.key_id, "pilot");
  assert.equal(await packSha256(Buffer.from(download.archive, "base64url")), pack.release.archive_sha256);
  assert.deepEqual(reads, Array.from(files.keys()));

  const other = await createSignedPilotPack(source, "pilot", generateKeyPairSync("ed25519").privateKey);
  reads.length = 0;
  files.set(pack.prefix + "signed-manifest.json", Buffer.from(JSON.stringify(other.descriptor)));
  assert.equal((await call()).status, 503);
  assert.deepEqual(reads, [pack.prefix + "signed-manifest.json"]);

  files.set(pack.prefix + "signed-manifest.json", Buffer.from(JSON.stringify(pack.descriptor)));
  const corrupted = Uint8Array.from(pack.archive);
  corrupted[0] ^= 1;
  files.set(pack.prefix + "pack.streamerz", corrupted);
  assert.equal((await call()).status, 503);
});

test("pack authorization and account download limits are enforced by SQL", async (t) => {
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
    "20261204000005_desktop_packs.sql",
  ]) {
    await db.exec(await readFile(new URL("../supabase/migrations/" + file, import.meta.url), "utf8"));
  }

  const accounts = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()];
  const sessions = ["a", "b", "c"].map((seed) => seed.repeat(64));
  const devices = accounts.map(() => crypto.randomUUID());
  for (const [i, account] of accounts.entries()) {
    await db.query("insert into auth.users (id) values ($1)", [account]);
    await db.query(`
      insert into private.desktop_devices (id, owner_id, device_name, platform, app_version, pairing_fingerprint)
      values ($1, $2, 'Rig', 'linux', '1.11.0', 'test-rig')
    `, [devices[i], account]);
    await db.query(`
      insert into private.desktop_sessions(device_id, access_digest, access_expires_at, refresh_digest, refresh_expires_at)
      values ($1, $2, now() + interval '1 hour', repeat($3,64), now() + interval '1 day')
    `, [devices[i], sessions[i], String(i)]);
  }
  await db.query(`
    insert into private.marketplace_listings
      (id, slug, owner_id, title, summary, category, template_kind, price_cents, version, status)
    values ($1, 'protected-pack', $2, 'Static break card', 'The protected break screen.', 'screens', 'pack', 500, '1.0.0', 'unlisted');
  `, [listingId, accounts[0]]);
  await db.query(`
    insert into private.marketplace_pack_releases
      (listing_id, version, manifest_sha256, archive_sha256, archive_size_bytes, min_desktop_version)
    values ($1, '1.0.0', repeat('0',64), repeat('1',64), 123, '1.11.0');
  `, [listingId]);
  await db.query(`
    insert into private.listing_grants (listing_id, owner_id, recipient_id, grant_type)
    values ($1, $2, $3, 'creator_grant');
  `, [listingId, accounts[0], accounts[1]]);

  const runAs = async (role) => db.exec("reset role; set role " + role);
  const query = async (call, args) => (await db.query(`select ${call} as result`, args)).rows[0].result;
  const list = (access) => query("public.desktop_list_packs($1)", [access]);
  const get = (access) => query("public.desktop_get_pack($1, $2)", [access, listingId]);
  await runAs("anon");
  assert.deepEqual(await query("public.browse_marketplace(null, null, null)"), []);
  await assert.rejects(get(sessions[1]), /permission denied/);
  await runAs("authenticated");
  await assert.rejects(list(sessions[1]), /permission denied/);
  await assert.rejects(db.query("select * from private.marketplace_pack_releases"), /permission denied/);
  await runAs("service_role");
  assert.deepEqual(await list(sessions[2]), []);
  assert.equal(await get(sessions[2]), null);
  assert.equal(await get("a".repeat(63)), null);
  const pack = (await list(sessions[1]))[0];
  assert.deepEqual(Object.keys(pack).sort(), ["id", "min_desktop_version", "permissions", "summary", "title", "version"]);
  assert.equal(pack.id, listingId);
  assert.equal((await list(sessions[0]))[0].id, listingId);
  for (let i = 0; i < 30; i++) assert.equal((await get(sessions[1])).archive_size_bytes, 123);
  assert.deepEqual(await get(sessions[1]), { rate_limited: true });
  assert.equal((await get(sessions[0])).archive_size_bytes, 123);

  await db.exec("reset role");
  await db.query("update private.desktop_devices set revoked_at = now() where id = $1", [devices[1]]);
  await db.query("update private.desktop_sessions set access_expires_at = now() where device_id = $1", [devices[0]]);
  await runAs("service_role");
  assert.deepEqual(await list(sessions[1]), []);
  assert.equal(await get(sessions[1]), null);
  assert.deepEqual(await list(sessions[0]), []);
  assert.equal(await get(sessions[0]), null);
});
