import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { handleDesktopBackups } from "../service/desktop-backups.mjs";

test("desktop snapshots preserve bytes, enforce access and use bounded idempotent writes", async (t) => {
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
    "20261204000004_desktop_backups.sql",
  ]) {
    await db.exec(await readFile(new URL("../supabase/migrations/" + file, import.meta.url), "utf8"));
  }
  const alice = crypto.randomUUID();
  const bob = crypto.randomUUID();
  const aliceDevice = crypto.randomUUID();
  const bobDevice = crypto.randomUUID();
  const access = "a".repeat(64);
  const otherAccess = "b".repeat(64);
  const key = crypto.randomUUID();
  const payload = '{ "locale": "", "theme":"dark", "animations":false }';

  await db.query("insert into auth.users (id) values ($1), ($2)", [alice, bob]);
  await db.query(`
    insert into private.desktop_devices(id, owner_id, device_name, platform, app_version, pairing_fingerprint)
    values ($1, $2, 'Rig', 'linux', '1.11.0', 'test-alice'), ($3, $4, 'Rig', 'windows', '1.11.0', 'test-bob')
  `, [aliceDevice, alice, bobDevice, bob]);
  await db.query(`
    insert into private.desktop_sessions(device_id, access_digest, access_expires_at, refresh_digest, refresh_expires_at)
    values ($1, $2, now() + interval '1 hour', repeat('c',64), now() + interval '1 day'),
      ($3, $4, now() + interval '1 hour', repeat('d',64), now() + interval '1 day')
  `, [aliceDevice, access, bobDevice, otherAccess]);
  const sql = async (expr, args) => (await db.query(`select ${expr} as result`, args)).rows[0].result;
  await db.exec("set role authenticated");
  await sql("set_config('request.jwt.claim.sub', $1, false)", [alice]);
  await assert.rejects(sql("public.desktop_list_backups($1)", [access]), /permission denied/);
  const legacyId = crypto.randomUUID();
  const legacy = async (id, body) => sql(
    "public.save_backup($1, 'Browser snapshot', '1.10.2', 1, 1, repeat('a',64), '{}', $2)", [id, body],
  );
  const legacyWrite = await legacy(legacyId, '{"actions":[]}');
  assert.equal(legacyWrite.ok, true);
  assert.equal(legacyWrite.summary.actions, 0);
  assert.notEqual(legacyWrite.size_bytes, 1);
  assert.equal((await legacy(crypto.randomUUID(), '{"items":[{"refresh_token":"blocked"}]}')).reason, "secret_field_blocked");
  assert.equal((await legacy(crypto.randomUUID(), JSON.stringify({ text: "é".repeat(55_000) }))).reason, "backup_too_large");

  await db.exec("reset role; set role service_role");
  const save = (retryKey, data, auth = access) =>
    sql("public.desktop_save_backup($1, $2, 'Preferences', '1.11.0', 1, $3)", [auth, retryKey, data]);
  const created = await save(key, payload);
  assert.equal(created.created, true);
  assert.equal(created.size_bytes, Buffer.byteLength(payload));
  assert.equal(created.checksum_sha256, createHash("sha256").update(payload).digest("hex"));
  assert.equal((await save(key, payload)).id, created.id);
  assert.equal((await save(key, payload)).created, false);
  assert.equal((await save(key, payload.replace("dark", "light"))).reason, "idempotency_conflict");
  assert.equal((await save(crypto.randomUUID(), payload.replace('"dark"', '"dark", "theme":"light"'))).reason, "invalid_snapshot");
  assert.equal((await save(crypto.randomUUID(), payload.replace('"locale":', '"token":"extra","locale":'))).reason, "invalid_snapshot");
  assert.equal((await save(crypto.randomUUID(), payload, "0".repeat(64))).reason, "access_denied");
  const get = (digest, id) => sql("public.desktop_get_backup($1, $2)", [digest, id]);
  assert.equal((await get(access, created.id)).payload, payload);
  assert.equal((await get(access, legacyId)).portable, false);
  assert.deepEqual((await get(access, legacyId)).payload, { actions: [] });
  assert.equal(await get(otherAccess, created.id), null);
  for (let i = 0; i < 3; i++) assert.equal((await save(crypto.randomUUID(), payload)).created, true);
  assert.equal((await save(crypto.randomUUID(), payload)).reason, "snapshot_limit_reached");
  assert.equal((await save(key, payload)).id, created.id);
  await db.exec("reset role");
  await db.query("update private.desktop_devices set revoked_at = now() where id = $1", [aliceDevice]);
  assert.equal(await get(access, created.id), null);
});

test("desktop backup request validation rejects oversized and mismatched payloads before storage", async () => {
  const path = "/api/v1/desktop/backups";
  const body = { idempotency_key: crypto.randomUUID(), label: "Prefs", desktop_version: "1.11.0", schema_version: 1 };
  const send = (payload) => {
    const data = { ...body, payload };
    return handleDesktopBackups({
      request: new Request("https://example.invalid" + path, { method: "POST", body: JSON.stringify(data) }),
      path,
      method: "POST",
      session: { access_digest: "a".repeat(64) },
      rpc: () => assert.fail("invalid requests must not reach storage"),
      json: (value, status) => Response.json(value, { status }),
      readJsonBody: async (request) => ({ data: await request.json() }),
    });
  };
  assert.equal((await send({ theme: "light" })).status, 400);
  assert.equal((await send("é".repeat(50_001))).status, 413);
});
