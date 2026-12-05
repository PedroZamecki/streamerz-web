// Signs a declarative pack and adds it to the free packs served as static files under public/packs.
// Static files need no account and no Worker call: Streamerz downloads them and checks the signature
// against the pack keys pinned in the app. Sign with the production pack key on the operator machine.
// Usage: node dev/publish-static-pack.mjs <source.json> <key-id> <ed25519-key.pem> [packs folder]
import { createPrivateKey } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { createSignedPilotPack } from "./sign-pilot-pack.mjs";

export const STATIC_PACKS = "public/packs";

async function readJson(path, fallback) {
  try {
    return JSON.parse(await readFile(path, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return fallback;
    throw error;
  }
}

export async function publishStaticPack(source, keyId, privateKey, root = STATIC_PACKS) {
  const pack = await createSignedPilotPack(source, keyId, privateKey);
  const { listing_id: id, version, min_desktop_version } = pack.release;
  const keys = await readJson(join(root, "keys.json"), {});
  if (Object.hasOwn(keys, keyId) && keys[keyId] !== pack.publicKey) {
    throw new Error(`Key ${keyId} is already listed with a different public key`);
  }
  const index = await readJson(join(root, "index.json"), { format: 1, packs: [] });
  if (index.format !== 1 || !Array.isArray(index.packs)) throw new Error("Unsupported packs index");

  // A published version is immutable: a change needs a new version.
  const dir = join(root, id, version);
  await mkdir(join(root, id), { recursive: true });
  await mkdir(dir);
  await writeFile(join(dir, "pack.streamerz"), pack.archive, { flag: "wx" });
  await writeFile(join(dir, "signed-manifest.json"), JSON.stringify(pack.descriptor) + "\n", { flag: "wx" });

  const entry = {
    id, version, name: source.name.trim(), description: (source.description ?? "").trim(),
    min_desktop_version, size_bytes: pack.release.archive_size_bytes,
  };
  index.packs = index.packs.filter((listed) => listed.id !== id).concat(entry)
    .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  keys[keyId] = pack.publicKey;
  await writeFile(join(root, "index.json"), JSON.stringify(index, null, 2) + "\n");
  await writeFile(join(root, "keys.json"), JSON.stringify(keys, null, 2) + "\n");
  return entry;
}

async function main() {
  const [sourcePath, keyId, keyPath, root = STATIC_PACKS] = process.argv.slice(2);
  if (!keyPath || process.argv.length > 6) {
    throw new Error("Usage: node dev/publish-static-pack.mjs <source.json> <key-id> <ed25519-key.pem> [packs folder]");
  }
  const source = JSON.parse(await readFile(sourcePath, "utf8"));
  const privateKey = createPrivateKey(await readFile(keyPath));
  const entry = await publishStaticPack(source, keyId, privateKey, root);
  console.log(JSON.stringify(entry, null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
