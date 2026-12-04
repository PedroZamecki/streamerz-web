import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

test("PostgreSQL enforces ownership, retry safety, withdrawal and account deletion", async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  const alice = "a0000000-0000-4000-8000-000000000001";
  const bob = "b0000000-0000-4000-8000-000000000002";
  // Supabase supplies these roles, the users table and auth.uid() in staging.
  await db.exec(`
    create role authenticated; create role anon;
    create schema auth;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable
      as $$select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid$$;
    grant usage on schema auth to authenticated;
  `);
  await db.query("insert into auth.users values ($1), ($2)", [alice, bob]);
  const migration = await readFile(
    new URL("../supabase/migrations/20261127000001_backup_interest.sql", import.meta.url),
    "utf8",
  );
  await db.exec(migration);
  const get = async () =>
    (await db.query("select public.get_backup_interest() as interested"))
      .rows[0].interested;
  const set = async (value) =>
    (
      await db.query("select public.set_backup_interest($1) as interested", [
        value,
      ])
    ).rows[0].interested;
  const actAs = (id) =>
    db.query("select set_config('request.jwt.claim.sub', $1, false)", [id]);

  await db.exec("set role anon");
  await assert.rejects(get(), /permission denied/);
  await assert.rejects(set(true), /permission denied/);
  await db.exec("reset role; set role authenticated");
  await actAs(alice);
  assert.equal(await get(), false);
  assert.equal(await set(true), true);
  assert.equal(await set(true), true);
  await actAs(bob);
  assert.equal(await get(), false);
  assert.equal(
    (await db.query("select user_id from private.backup_interest")).rows.length,
    0,
  );
  assert.equal(await set(false), false);
  await actAs(alice);
  assert.equal(await get(), true);
  assert.equal(await set(false), false);
  assert.equal(await get(), false);
  assert.equal(await set(false), false);
  await assert.rejects(
    db.query("insert into private.backup_interest values ($1)", [bob]),
    /row-level security/,
  );
  await set(true);
  await db.exec("reset role");
  await db.query("delete from auth.users where id = $1", [alice]);
  assert.equal(
    (await db.query("select * from private.backup_interest")).rows.length,
    0,
  );
});
