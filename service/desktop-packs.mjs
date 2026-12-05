const PACK_PATH = "/api/v1/desktop/packs";
export const PACK_MAX_BYTES = 4 * 1024 * 1024;
export const PACK_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const PACK_VERSION = /^(0|[1-9][0-9]{0,8})\.(0|[1-9][0-9]{0,8})\.(0|[1-9][0-9]{0,8})$/;
export const PACK_KEY_ID = /^[a-z0-9][a-z0-9_-]{0,31}$/;
const SHA256 = /^[0-9a-f]{64}$/;
const BASE64URL = /^[a-zA-Z0-9_-]+$/;
const DESCRIPTOR_MAX_BYTES = 2_048;

export function packObjectPrefix(listingId, version, manifestSha256) {
  return `desktop-packs/${listingId}/${version}/${manifestSha256}/`;
}

export async function packSha256(bytes) {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function encodeBase64url(bytes) {
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 8192) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
  }
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

function decodeBase64url(encoded) {
  if (typeof encoded !== "string" || !BASE64URL.test(encoded)) throw new Error("invalid_encoding");
  const binary = atob(encoded.replaceAll("-", "+").replaceAll("_", "/"));
  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
  if (encodeBase64url(bytes) !== encoded) throw new Error("invalid_encoding");
  return bytes;
}

async function readObject(bucket, key, maximum, expectedSize = null) {
  const object = await bucket.get(key);
  if (!object || !Number.isSafeInteger(object.size) || object.size < 1 || object.size > maximum
    || (expectedSize !== null && object.size !== expectedSize)) {
    throw new Error("invalid_object");
  }
  const bytes = new Uint8Array(await object.arrayBuffer());
  if (bytes.length !== object.size) throw new Error("invalid_object");
  return bytes;
}

export async function verifyDescriptor(bytes, pack, keys) {
  const decoder = new TextDecoder("utf-8", { fatal: true });
  const descriptor = JSON.parse(decoder.decode(bytes));
  const { key_id, signature, manifest } = descriptor ?? {};
  if (typeof key_id !== "string" || !PACK_KEY_ID.test(key_id) || !Object.hasOwn(keys, key_id)) {
    throw new Error("key_unavailable");
  }
  const publicKey = decodeBase64url(keys[key_id]);
  const signatureBytes = decodeBase64url(signature);
  const manifestBytes = decodeBase64url(manifest);
  if (publicKey.length !== 32 || signatureBytes.length !== 64
    || await packSha256(manifestBytes) !== pack.manifest_sha256) {
    throw new Error("manifest_invalid");
  }
  const key = await crypto.subtle.importKey("raw", publicKey, "Ed25519", false, ["verify"]);
  if (!await crypto.subtle.verify("Ed25519", key, signatureBytes, manifestBytes)) {
    throw new Error("signature_invalid");
  }
  const signed = JSON.parse(decoder.decode(manifestBytes));
  if (signed?.format !== 1 || signed.key_id !== key_id || signed.listing_id !== pack.id
    || signed.version !== pack.version || signed.min_desktop_version !== pack.min_desktop_version
    || signed.sha256 !== pack.archive_sha256 || signed.size_bytes !== pack.archive_size_bytes
    || !Array.isArray(signed.permissions) || signed.permissions.length !== 0) {
    throw new Error("manifest_invalid");
  }
  return { key_id, signature, manifest };
}

export async function handleDesktopPacks({ path, method, session, rpc, json, env }) {
  if (path !== PACK_PATH && !path.startsWith(PACK_PATH + "/")) return null;
  const listingId = path === PACK_PATH ? null : path.slice(PACK_PATH.length + 1).toLowerCase();
  if (env.DESKTOP_PACKS_ENABLED !== "true" || (listingId !== null && !PACK_UUID.test(listingId))) {
    return json({ error: "not_found" }, 404);
  }
  if (method !== "GET") return json({ error: "method_not_allowed" }, 405, { Allow: "GET" });
  if (!session?.access_digest) return json({ error: "unauthorized" }, 401);

  const auth = { p_access_digest: session.access_digest };
  if (listingId === null) {
    const result = await rpc("desktop_list_packs", auth);
    if (result.error) return json({ error: result.error }, result.status);
    return json({ packs: result.data });
  }

  const result = await rpc("desktop_get_pack", { ...auth, p_listing_id: listingId });
  if (result.error) return json({ error: result.error }, result.status);
  const pack = result.data;
  if (!pack) return json({ error: "not_found" }, 404);
  if (pack.rate_limited === true) return json({ error: "rate_limited" }, 429, { "Retry-After": "600" });
  if (pack.id !== listingId || !PACK_VERSION.test(pack.version) || !PACK_VERSION.test(pack.min_desktop_version)
    || !SHA256.test(pack.manifest_sha256) || !SHA256.test(pack.archive_sha256)
    || !Number.isSafeInteger(pack.archive_size_bytes)
    || pack.archive_size_bytes < 1 || pack.archive_size_bytes > PACK_MAX_BYTES) {
    return json({ error: "pack_unavailable" }, 503);
  }
  const prefix = packObjectPrefix(listingId, pack.version, pack.manifest_sha256);
  try {
    const keys = JSON.parse(env.DESKTOP_PACK_PUBLIC_KEYS ?? "null");
    if (!keys || typeof keys !== "object" || Array.isArray(keys)) throw new Error("keys_unavailable");
    const bucket = env.DESKTOP_PACKS;
    const descriptor = await readObject(bucket, prefix + "signed-manifest.json", DESCRIPTOR_MAX_BYTES);
    const verified = await verifyDescriptor(descriptor, pack, keys);
    const archive = await readObject(bucket, prefix + "pack.streamerz", PACK_MAX_BYTES, pack.archive_size_bytes);
    if (await packSha256(archive) !== pack.archive_sha256) throw new Error("archive_invalid");
    return json({ ...verified, archive: encodeBase64url(archive) });
  } catch {
    return json({ error: "pack_unavailable" }, 503);
  }
}
