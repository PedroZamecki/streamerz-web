// Kick's public API: the webhook signing key, the channel behind a user token, and the app's
// event subscriptions. https://docs.kick.com
import { createPublicKey, verify } from "node:crypto";

const API = "https://api.kick.com/public/v1";
const TOKEN_URL = "https://id.kick.com/oauth/token";
export const integer = (n) => Number.isSafeInteger(n) && n > 0;

export function createKick({ clientId, clientSecret, upstream, now }) {
  const call = (url, init = {}) => upstream(url, { ...init, redirect: "manual", signal: AbortSignal.timeout(6000) });

  let cached = null;
  let fetching = null;
  function fetchKey() {
    fetching ??= (async () => {
      const response = await call(API + "/public-key");
      if (!response.ok) throw new Error("public_key_unavailable");
      const key = createPublicKey((await response.json())?.data?.public_key);
      if (key.asymmetricKeyType !== "rsa") throw new Error("public_key_unavailable");
      cached = { key, at: now() };
      return key;
    })().finally(() => { fetching = null; });
    return fetching;
  }

  /** Whether Kick signed `data`. Throws when its key can't be had. */
  async function signed(data, signature) {
    const key = cached && now() - cached.at < 3600000 ? cached.key : await fetchKey();
    if (verify("sha256", data, key, signature)) return true;
    // Kick may have changed its key: one more look, at most once a minute.
    if (now() - cached.at <= 60000) return false;
    return verify("sha256", data, await fetchKey(), signature);
  }

  /** The user id behind `Bearer <kick token>`, or the status to refuse with. */
  async function owner(authorization) {
    try {
      const response = await call(API + "/users", { headers: { Authorization: authorization } });
      if (response.status === 401 || response.status === 403) return { status: 401 };
      if (!response.ok) return { status: 503 };
      const user = (await response.json())?.data?.[0]?.user_id;
      return integer(user) ? { user } : { status: 503 };
    } catch {
      return { status: 503 };
    }
  }

  let app = null;
  async function appToken(fresh = false) {
    if (!fresh && app && app.until > now()) return app.token;
    const response = await call(TOKEN_URL, { method: "POST", body: new URLSearchParams({
      grant_type: "client_credentials", client_id: clientId, client_secret: clientSecret,
    }) });
    if (!response.ok) throw new Error("kick_app_credentials_refused");
    const body = await response.json();
    if (!body?.access_token) throw new Error("kick_app_credentials_refused");
    app = { token: body.access_token, until: now() + Math.max(0, (Number(body.expires_in) || 0) - 60) * 1000 };
    return app.token;
  }

  async function subscriptions(method, query, data) {
    const send = async (token) => call(API + "/events/subscriptions" + query, {
      method,
      headers: { Authorization: "Bearer " + token, ...(data && { "Content-Type": "application/json" }) },
      body: data && JSON.stringify(data),
    });
    let response = await send(await appToken());
    // Revoked before it expired.
    if (response.status === 401) response = await send(await appToken(true));
    if (method === "DELETE" && (response.ok || response.status === 404)) return null;
    if (!response.ok) throw new Error("kick_subscriptions_unavailable");
    const rows = (await response.json())?.data;
    return Array.isArray(rows) ? rows : [];
  }

  return {
    signed,
    owner,
    appToken,
    fetchKey,
    keyStatus: () => cached ? { cached: true, ageSec: Math.round((now() - cached.at) / 1000) } : { cached: false },
    list: (uid) => subscriptions("GET", uid ? "?broadcaster_user_id=" + uid : ""),
    create: (uid, events) => subscriptions("POST", "", {
      method: "webhook", broadcaster_user_id: uid, events: events.map((name) => ({ name, version: 1 })),
    }),
    remove: (ids) => subscriptions("DELETE", "?" + new URLSearchParams(ids.map((id) => ["id", id]))),
  };
}
