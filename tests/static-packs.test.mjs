import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { STATIC_PACKS, publishStaticPack } from "../dev/publish-static-pack.mjs";
import { PACK_MAX_BYTES, PACK_UUID, PACK_VERSION, packSha256, verifyDescriptor } from "../service/desktop-packs.mjs";

// Every listed free pack must verify exactly as Streamerz will check it, from the committed files alone.
async function checkFolder(root) {
  const index = JSON.parse(await readFile(join(root, "index.json"), "utf8"));
  const keys = JSON.parse(await readFile(join(root, "keys.json"), "utf8"));
  assert.equal(index.format, 1);
  assert.ok(Array.isArray(index.packs));
  for (const [id, key] of Object.entries(keys)) {
    assert.equal(Buffer.from(key, "base64url").length, 32, id + " is an Ed25519 public key");
  }
  assert.equal(new Set(index.packs.map((pack) => pack.id)).size, index.packs.length, "one entry per pack");
  for (const pack of index.packs) {
    assert.match(pack.id, PACK_UUID);
    assert.match(pack.version, PACK_VERSION);
    const dir = join(root, pack.id, pack.version);
    const archive = await readFile(join(dir, "pack.streamerz"));
    assert.ok(archive.length <= PACK_MAX_BYTES && archive.length === pack.size_bytes);
    const descriptor = await readFile(join(dir, "signed-manifest.json"));
    const manifest = JSON.parse(Buffer.from(JSON.parse(descriptor).manifest, "base64url"));
    await verifyDescriptor(descriptor, {
      id: pack.id, version: pack.version, min_desktop_version: pack.min_desktop_version,
      manifest_sha256: await packSha256(Buffer.from(JSON.parse(descriptor).manifest, "base64url")),
      archive_sha256: manifest.sha256, archive_size_bytes: manifest.size_bytes,
    }, keys);
    assert.equal(await packSha256(archive), manifest.sha256, "archive matches its signed hash");
  }
  return index;
}

test("the committed free packs verify with their listed keys", async () => {
  await checkFolder(STATIC_PACKS);
});

test("publishing adds a signed immutable version and replaces the listed entry", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "streamerz-static-packs-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const { privateKey } = generateKeyPairSync("ed25519");
  const source = {
    listing_id: "5f0c9a52-6b7e-4c1d-9d2a-0c3f7a6b1e01", version: "1.0.0", min_desktop_version: "1.11.0",
    name: "Starting soon", title: "Starting soon", description: "A simple starting screen.",
  };
  await publishStaticPack(source, "test-1", privateKey, root);
  await assert.rejects(publishStaticPack(source, "test-1", privateKey, root), /EEXIST/, "a version never changes");
  await publishStaticPack({ ...source, version: "1.0.1" }, "test-1", privateKey, root);
  const index = await checkFolder(root);
  assert.deepEqual(index.packs.map((pack) => pack.version), ["1.0.1"]);
  assert.ok((await stat(join(root, source.listing_id, "1.0.0", "pack.streamerz"))).isFile(), "old versions stay");
  const other = generateKeyPairSync("ed25519").privateKey;
  await assert.rejects(
    publishStaticPack({ ...source, version: "2.0.0" }, "test-1", other, root),
    /different public key/,
  );
});
