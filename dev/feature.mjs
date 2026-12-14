// Turn a feature on or off for one account by hand: npm run feature -- grant|revoke|list [<email or user id>] [feature] [note]
// Uses SUPABASE_URL and SUPABASE_SECRET_KEY (or SUPABASE_SERVICE_ROLE_KEY) from the shell, else the local stack.
// Never commit or save those keys: set them in the shell only for the run.
import { readLocalSupabaseStatus } from "./supabase-env.mjs";

export const features = ["kick_follows"];

export function featureCall(args) {
  const [op, user, feature, ...note] = args;
  if (op === "list") {
    if (feature && !features.includes(feature)) return null;
    return { rpc: "list_account_features", body: { p_user: user ?? null, p_feature: feature ?? null } };
  }
  if ((op !== "grant" && op !== "revoke") || !user || !features.includes(feature)) return null;
  if (op === "revoke") return { rpc: "revoke_account_feature", body: { p_user: user, p_feature: feature } };
  return { rpc: "grant_account_feature", body: { p_user: user, p_feature: feature, p_note: note.join(" ") || null } };
}

export async function runFeature(args, { url, key }, upstream = fetch) {
  const call = featureCall(args);
  if (!call) throw new Error("usage: npm run feature -- grant|revoke|list [<email or user id>] [" + features.join("|") + "] [note]");
  const headers = { apikey: key, "Content-Type": "application/json" };
  if (!key.startsWith("sb_secret_")) headers.Authorization = "Bearer " + key;
  const response = await upstream(url.replace(/\/$/, "") + "/rest/v1/rpc/" + call.rpc,
    { method: "POST", headers, body: JSON.stringify(call.body), redirect: "manual" });
  const text = await response.text();
  if (!response.ok) {
    let message = text;
    try { message = JSON.parse(text).message ?? text; } catch { /* plain text */ }
    throw new Error(call.rpc + " failed (" + response.status + "): " + message);
  }
  return JSON.parse(text);
}

if (import.meta.url === "file://" + process.argv[1]) {
  let url = process.env.SUPABASE_URL;
  let key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    const local = readLocalSupabaseStatus();
    if (!local?.secretKey) {
      console.error("Set SUPABASE_URL and SUPABASE_SECRET_KEY in the shell, or start the local stack (npm run db:start).");
      process.exit(2);
    }
    ({ apiUrl: url, secretKey: key } = local);
  }
  try {
    console.error("Supabase: " + new URL(url).host);
    console.log(JSON.stringify(await runFeature(process.argv.slice(2), { url, key }), null, 2));
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}
