import { createPrivateKey, createPublicKey, sign } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { strToU8, zipSync } from "fflate";
import { PACK_KEY_ID, PACK_UUID, PACK_VERSION, packObjectPrefix, packSha256 } from "../service/desktop-packs.mjs";

const TEXT = /[\p{Cc}\p{Cf}]/u;
const COLOR = /^#[0-9a-f]{6}$/i;
const HTML_CHARACTERS = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

function text(value, maximum) {
  return typeof value === "string" && value.length <= maximum && !TEXT.test(value);
}

function escapeHtml(value) {
  return value.replace(/[&<>"']/g, (char) => HTML_CHARACTERS[char]);
}

export async function createSignedPilotPack(source, keyId, privateKey) {
  const {
    listing_id, version, min_desktop_version, name, title, subtitle = "",
    text_color = "#ffffff", background_color = "#27272a", description = "Streamerz Marketplace pilot pack.",
  } = source;
  if (typeof listing_id !== "string" || !PACK_UUID.test(listing_id)
    || typeof version !== "string" || !PACK_VERSION.test(version)
    || typeof min_desktop_version !== "string" || !PACK_VERSION.test(min_desktop_version)
    || !text(name, 70) || !name.trim() || !text(title, 100) || !title.trim() || !text(subtitle, 160)
    || typeof text_color !== "string" || !COLOR.test(text_color)
    || typeof background_color !== "string" || !COLOR.test(background_color)
    || !text(description, 200) || !description.trim()
    || typeof keyId !== "string" || !PACK_KEY_ID.test(keyId) || privateKey.asymmetricKeyType !== "ed25519") {
    throw new Error("Invalid declarative pack metadata or signing key");
  }

  const template = {
    format: 1,
    name: name.trim(),
    meta: {
      description: description.trim(),
      permissions: [],
      files: [{ name: "index.html" }],
      template: {
        id: "streamerz.marketplace." + listing_id,
        version,
        pages: [{ file: "index.html", title: name.trim(), width: 540, height: 180 }],
      },
    },
  };
  const html = `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>${escapeHtml(name.trim())}</title>
<style>
html, body { margin: 0; height: 100%; }
/* OBS Browser Source CSS makes body transparent by default, so the card paints its own box. */
main { box-sizing: border-box; height: 100%; display: grid; place-content: center; padding: 16px; font: 24px system-ui, sans-serif; text-align: center; color: ${text_color}; background: ${background_color}; }
h1, p { margin: 0; overflow-wrap: anywhere; }
h1 { font-size: 36px; }
p { margin-top: 8px; }
</style>
<main><h1>${escapeHtml(title.trim())}</h1>${subtitle.trim() ? `<p>${escapeHtml(subtitle.trim())}</p>` : ""}</main>
</html>
`;
  const archive = zipSync({
    "template.json": strToU8(JSON.stringify(template)),
    "files/index.html": strToU8(html),
  }, { level: 0, mtime: new Date(2000, 0, 1) });
  const archiveHash = await packSha256(archive);
  const manifest = strToU8(JSON.stringify({
    format: 1,
    key_id: keyId,
    listing_id,
    version,
    sha256: archiveHash,
    size_bytes: archive.length,
    min_desktop_version,
    permissions: [],
  }));
  const signature = sign(null, manifest, privateKey);
  const manifestHash = await packSha256(manifest);
  return {
    prefix: packObjectPrefix(listing_id, version, manifestHash),
    archive,
    descriptor: {
      key_id: keyId,
      signature: signature.toString("base64url"),
      manifest: Buffer.from(manifest).toString("base64url"),
    },
    release: {
      listing_id,
      version,
      manifest_sha256: manifestHash,
      archive_sha256: archiveHash,
      archive_size_bytes: archive.length,
      min_desktop_version,
    },
    publicKey: createPublicKey(privateKey).export({ format: "jwk" }).x,
  };
}

async function main() {
  const [sourcePath, keyId, keyPath, out] = process.argv.slice(2);
  if (!out || process.argv.length !== 6) {
    throw new Error("Usage: node dev/sign-pilot-pack.mjs <source.json> <key-id> <ed25519-key.pem> <output-directory>");
  }
  const source = JSON.parse(await readFile(sourcePath, "utf8"));
  const privateKey = createPrivateKey(await readFile(keyPath));
  const pack = await createSignedPilotPack(source, keyId, privateKey);
  await mkdir(out, { mode: 0o700 });
  const options = { flag: "wx", mode: 0o600 };
  await Promise.all([
    writeFile(join(out, "pack.streamerz"), pack.archive, options),
    writeFile(join(out, "signed-manifest.json"), JSON.stringify(pack.descriptor), options),
    writeFile(join(out, "release.json"), JSON.stringify(pack.release, null, 2) + "\n", options),
  ]);
  console.log(JSON.stringify({ object_prefix: pack.prefix, public_keys: { [keyId]: pack.publicKey } }, null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
