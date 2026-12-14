// One subscription per watched broadcaster. Only the Worker holds the app credentials.
// Kick delivers signed events to the public route. Only paired desktops can listen.
export const hook = "/api/v1/kick/events";
export const feed = "/api/v1/desktop/kick/follows/";
const api = "https://api.kick.com/public/v1";
const follow = "channel.followed";
// What KICK_WEBHOOK_EVENTS may add to the follows, for a relay that passes more than follows.
const optional = [
  "livestream.status.updated", "livestream.metadata.updated", "channel.subscription.new",
  "channel.subscription.renewal", "channel.subscription.gifts", "moderation.banned", "kicks.gifted",
  "chat.message.sent",
];
const ulid = /^[0-9A-HJKMNP-TV-Z]{26}$/i;
const integer = (n) => Number.isSafeInteger(n) && n > 0;
const bytes = (base64) => Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
const encoder = new TextEncoder();
const empty = (status) => new Response(null, { status });
const options = () => ({ redirect: "manual", signal: AbortSignal.timeout(6000) });

export function followsEnabled(env) {
  return env.KICK_FOLLOWS_ENABLED === "true" && !!env.KICK_FOLLOWS &&
    !!env.KICK_CLIENT_ID?.trim() && !!env.KICK_CLIENT_SECRET?.trim();
}

export function webhookEvents(env) {
  const wanted = (env.KICK_WEBHOOK_EVENTS ?? "").split(",").map((name) => name.trim());
  return [follow, ...optional.filter((name) => wanted.includes(name))];
}

let cachedKey;
async function publicKey(upstream) {
  if (cachedKey && cachedKey.until > Date.now() && cachedKey.source === upstream) return cachedKey.key;
  const response = await upstream(api + "/public-key", options());
  if (!response.ok) throw new Error("public_key_unavailable");
  const pem = (await response.json()).data.public_key;
  const key = await crypto.subtle.importKey("spki",
    bytes(pem.replace(/-----[^-]+-----|\s/g, "")),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  cachedKey = { key, until: Date.now() + 3600000, source: upstream, since: Date.now() };
  return key;
}

export async function kickEvent(request, env, upstream, readJsonBody) {
  if (!followsEnabled(env)) return empty(404);
  if (request.method !== "POST") return empty(405);
  const h = request.headers;
  const eventType = h.get("Kick-Event-Type");
  const eventVersion = h.get("Kick-Event-Version");
  if (!webhookEvents(env).includes(eventType) || eventVersion !== "1") return empty(204);
  const id = h.get("Kick-Event-Message-Id");
  const time = h.get("Kick-Event-Message-Timestamp");
  const signature = h.get("Kick-Event-Signature");
  if (!ulid.test(id) || !(Math.abs(Date.now() - Date.parse(time)) < 300000) ||
      !/^[A-Za-z0-9+/]{300,700}={0,2}$/.test(signature)) return empty(403);
  const parsed = await readJsonBody(request, eventType === follow ? 16384 : 65536, true);
  if (parsed.error) return empty(parsed.status);
  const { broadcaster, follower } = parsed.data;
  const uid = broadcaster?.user_id;
  if (!integer(uid)) return empty(400);
  // Kick doesn't sign the type header: a follow has to look like one.
  if (eventType === follow && (!integer(follower?.user_id) || follower.is_anonymous ||
      typeof follower.username !== "string" || !follower.username.trim() || follower.username.length > 100)) return empty(400);
  try {
    const key = await publicKey(upstream);
    if (!await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, bytes(signature),
        encoder.encode(id + "." + time + "." + parsed.raw))) {
      if (Date.now() - cachedKey.since > 60000) cachedKey = undefined;
      return empty(403);
    }
    // The desktop checks Kick's signature itself, so it gets the message exactly as Kick signed it.
    const room = env.KICK_FOLLOWS.getByName(String(uid));
    return await room.fetch("https://internal/deliver", { method: "POST",
      body: JSON.stringify({ id, time, signature, eventType, eventVersion, body: parsed.raw }) });
  } catch {
    return empty(503);
  }
}

// Only the channel of the Kick login on that desktop: Kick says whose token it is.
async function kickOwner(request, upstream) {
  const authorization = request.headers.get("Kick-Authorization") ?? "";
  if (authorization.length > 4096 || !/^Bearer [\w.~+/-]+=*$/.test(authorization)) return { status: 401 };
  try {
    const response = await upstream(api + "/users", { ...options(), headers: { Authorization: authorization } });
    if (response.status === 401 || response.status === 403) return { status: 401 };
    if (!response.ok) return { status: 503 };
    const user = (await response.json())?.data?.[0]?.user_id;
    return integer(user) ? { user } : { status: 503 };
  } catch {
    return { status: 503 };
  }
}

export async function desktopFollows({ request, path, env, session, json, upstream }) {
  if (!path.startsWith(feed)) return null;
  if (!followsEnabled(env)) return json({ error: "kick_follows_disabled" }, 404);
  const id = path.slice(feed.length);
  const cursor = new URL(request.url).searchParams.get("after");
  if (!integer(Number(id)) || String(Number(id)) !== id || (cursor && !ulid.test(cursor))) return empty(400);
  if (request.method !== "GET" || request.headers.get("Upgrade")?.toLowerCase() !== "websocket" ||
      request.headers.has("Origin")) return empty(400);
  // Turned on by hand per account, later by plan.
  if (!session.features?.includes("kick_follows")) return json({ error: "kick_follows_not_enabled" }, 403);
  if (env.KICK_EDGE_LIMIT && !(await env.KICK_EDGE_LIMIT.limit({ key: "follow:" + session.account_id })).success) return empty(429);
  const owner = await kickOwner(request, upstream);
  if (owner.status === 401) return json({ error: "kick_sign_in_required" }, 401);
  if (owner.status) return json({ error: "kick_unavailable" }, 503);
  if (owner.user !== Number(id)) return json({ error: "kick_channel_not_yours" }, 403);
  // Never pass the desktop or Kick credentials to the room.
  return env.KICK_FOLLOWS.getByName(id).fetch("https://internal/" + id + (cursor ? "?after=" + cursor : ""),
    { headers: { Upgrade: "websocket" } });
}

async function subscriptions(env, upstream) {
  const response = await upstream("https://id.kick.com/oauth/token", {
    ...options(), method: "POST", body: new URLSearchParams({
      grant_type: "client_credentials", client_id: env.KICK_CLIENT_ID, client_secret: env.KICK_CLIENT_SECRET,
    }),
  });
  if (!response.ok) throw new Error("kick_auth");
  const token = (await response.json()).access_token;
  if (!token) throw new Error("kick_token");
  return async (method, suffix, data) => {
    const res = await upstream(api + "/events/subscriptions" + suffix, {
      ...options(), method, headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      body: data ? JSON.stringify(data) : undefined,
    });
    if (method === "DELETE" && (res.ok || res.status === 404)) return;
    if (!res.ok) throw new Error("kick_subscription");
    return (await res.json()).data;
  };
}

// The follow subscription as `id` and `owned`; `extra` lists the other events' ones made here.
export async function subscribe(env, uid, upstream = fetch, old) {
  const call = await subscriptions(env, upstream);
  const list = await call("GET", "?broadcaster_user_id=" + uid);
  const mine = new Set([old?.owned && old.id, ...old?.extra ?? []]);
  const ids = new Map();
  for (const name of webhookEvents(env)) {
    const found = list.find((s) => s.event === name && s.version === 1 && s.broadcaster_user_id === uid && s.method === "webhook");
    if (found?.id) ids.set(name, found.id);
  }
  const made = new Map();
  const missing = webhookEvents(env).filter((name) => !ids.has(name));
  if (missing.length) {
    const rows = await call("POST", "", {
      method: "webhook", broadcaster_user_id: uid, events: missing.map((name) => ({ name, version: 1 })),
    });
    for (const row of rows) {
      if (row.version === 1 && !row.error && row.subscription_id && missing.includes(row.name)) {
        made.set(row.name, row.subscription_id);
      }
    }
  }
  const id = ids.get(follow) ?? made.get(follow);
  if (!id) throw new Error("kick_refused");
  // Ones made earlier stay ours, even for an event no longer asked for, so they still get removed.
  const extra = [...new Set([...list.map((s) => s.id).filter((other) => mine.has(other)), ...made.values()])]
    .filter((other) => other !== id);
  return { id, owned: made.has(follow) || mine.has(id), ...(extra.length && { extra }) };
}

// Missed follows stay a day, at most `cap` per broadcaster (oldest out first), in arrival order:
// "e:<seq>" holds the message, "id:<message id>" its seq for repeats and `?after=`.
export const keep = 86400000;
export const cap = 5000;
const seqKey = (n) => "e:" + String(n).padStart(12, "0");

export class KickFollows {
  constructor(state, env) {
    this.state = state;
    this.env = env;
  }

  async fetch(request) {
    const url = new URL(request.url);
    const { storage } = this.state;
    if (url.pathname === "/deliver") {
      const data = await request.text();
      const { id } = JSON.parse(data);
      return this.state.blockConcurrencyWhile(async () => {
        if (!await storage.get("subscription")) return empty(204);
        if (await storage.get("id:" + id)) return empty(204);
        const seq = (await storage.get("seq") ?? 0) + 1;
        await storage.put({ seq, [seqKey(seq)]: data, ["id:" + id]: seq });
        if (seq > cap) await this.drop(await storage.list({ prefix: "e:", end: seqKey(seq - cap + 1) }));
        for (const ws of this.state.getWebSockets()) {
          try { ws.send(data); } catch { ws.close(1011, "Reconnect"); }
        }
        return empty(204);
      });
    }
    const uid = Number(url.pathname.slice(1));
    const cursor = url.searchParams.get("after");
    try {
      return await this.state.blockConcurrencyWhile(async () => {
        if (!this.state.getWebSockets().length) {
          const old = await storage.get("subscription");
          await storage.put("subscription", await subscribe(this.env, uid, fetch, old));
          await storage.setAlarm(Date.now() + 300000);
        }
        const pair = new WebSocketPair();
        this.state.acceptWebSocket(pair[1]);
        pair[1].serializeAttachment(Date.now());
        if (cursor) {
          // An unknown cursor is older than everything kept: send it all.
          const after = await storage.get("id:" + cursor);
          let from = after ? seqKey(after) : undefined;
          for (;;) {
            const page = await storage.list({ prefix: "e:", ...(from && { startAfter: from }), limit: 256 });
            for (const [key, data] of page) { pair[1].send(data); from = key; }
            if (page.size < 256) break;
          }
        }
        return new Response(null, { status: 101, webSocket: pair[0] });
      });
    } catch {
      return empty(503);
    }
  }

  async drop(entries) {
    const keys = [];
    for (const [key, data] of entries) keys.push(key, "id:" + JSON.parse(data).id);
    while (keys.length) await this.state.storage.delete(keys.splice(0, 128));
  }

  webSocketMessage(ws) { ws.close(1008, "Receive only"); }
  webSocketClose(ws, code) { if (code === 1000) ws.close(1000); }
  webSocketError(ws) { ws.close(1011, "Reconnect"); }

  async alarm() {
    const { storage } = this.state;
    const now = Date.now();
    // Require another desktop session check periodically. Reconnects can resume from the last event.
    const sockets = this.state.getWebSockets();
    for (const socket of sockets) {
      if (now - socket.deserializeAttachment() >= 900000) socket.close(1000, "Renew");
    }
    // Arrival order is time order (Kick's timestamp is checked on arrival), so stop at the first kept one.
    let oldest;
    for (;;) {
      const page = await storage.list({ prefix: "e:", limit: 128 });
      const expired = new Map();
      for (const [key, data] of page) {
        const time = Date.parse(JSON.parse(data).time);
        if (time > now - keep) { oldest = time; break; }
        expired.set(key, data);
      }
      await this.drop(expired);
      if (oldest || page.size < 128) break;
    }
    // Keep the subscription until the next alarm when the last socket renews.
    if (!sockets.length && !this.state.getWebSockets().length) {
      const active = await storage.get("subscription");
      if (active) {
        const owned = [...(active.owned ? [active.id] : []), ...active.extra ?? []];
        if (owned.length) {
          try {
            const call = await subscriptions(this.env, fetch);
            await call("DELETE", "?" + new URLSearchParams(owned.map((id) => ["id", id])));
          } catch {
            await storage.setAlarm(now + 300000);
            return;
          }
        }
        await storage.delete("subscription");
      }
      // No new follows arrive without a subscription. Keep the missed ones for a returning desktop.
      if (oldest) await storage.setAlarm(oldest + keep);
      else await storage.deleteAll();
      return;
    }
    await storage.setAlarm(now + 300000);
  }
}
