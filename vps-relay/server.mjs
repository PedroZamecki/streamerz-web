// Self-hosted Kick webhook relay. Kick posts signed events here; paired desktops listen on a
// WebSocket and check Kick's signature themselves, so the relay can't invent or change an event.
import { createHash, timingSafeEqual } from "node:crypto";
import { createServer, STATUS_CODES } from "node:http";
import { fileURLToPath } from "node:url";
import { createKick, integer } from "./kick.mjs";
import { createStore } from "./store.mjs";
import { accept, wantsWebSocket } from "./ws.mjs";

export const SUPPORTED_EVENTS = Object.freeze([
  "channel.followed",
  "livestream.status.updated",
  "livestream.metadata.updated",
  "channel.subscription.new",
  "channel.subscription.renewal",
  "channel.subscription.gifts",
  "moderation.banned",
  "kicks.gifted",
  "chat.message.sent",
]);
// Chat is heavy and the desktop already reads it, so it is only sent when asked for.
const DEFAULT_EVENTS = SUPPORTED_EVENTS.filter((name) => name !== "chat.message.sent");
const FOLLOW = "channel.followed";

export const HOOK = "/api/v1/kick/events";
const FEED = /^\/api\/v1\/desktop\/kick\/(events|follows)\/([1-9][0-9]{0,15})$/;
const ULID = /^[0-9A-HJKMNP-TV-Z]{26}$/i;
const BEARER = /^Bearer [\w.~+/-]+=*$/;
const SIGNATURE = /^[A-Za-z0-9+/]{300,700}={0,2}$/;
const BODY_LIMIT = 64 * 1024;
const CLIENTS_PER_BROADCASTER = 8;
const HEADERS = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "X-Frame-Options": "DENY",
};

const OWN_ERRORS = new Set([
  "public_key_unavailable", "kick_app_credentials_refused", "kick_subscriptions_unavailable",
]);

const loopback = (host) => host === "127.0.0.1" || host === "localhost" || host === "[::1]";
const digest = (value) => createHash("sha256").update(value).digest();

export function readConfig(env) {
  const need = (name) => {
    const value = env[name]?.trim();
    if (!value) throw new Error(name + " is required");
    return value;
  };
  const number = (name, fallback) => {
    const value = env[name]?.trim() ? Number(env[name]) : fallback;
    if (!Number.isInteger(value) || value < 0 || value > 2147483647) throw new Error(name + " must be a number");
    return value;
  };
  const mode = env.AUTH_MODE?.trim() || "shared_secret";
  const config = {
    mode,
    clientId: need("KICK_CLIENT_ID"),
    clientSecret: need("KICK_CLIENT_SECRET"),
    host: env.HOST?.trim() || "127.0.0.1",
    port: number("PORT", 8787),
    dataDir: env.DATA_DIR?.trim() || "./data",
    idleMs: number("IDLE_UNSUBSCRIBE_MS", 600000),
  };
  if (mode === "shared_secret") {
    config.secret = need("RELAY_SHARED_SECRET");
    if (config.secret.length < 32) throw new Error("RELAY_SHARED_SECRET must have at least 32 characters");
  } else if (mode === "streamerz") {
    const url = URL.parse(need("STREAMERZ_VERIFY_URL"));
    if (!url || !(url.protocol === "https:" || (url.protocol === "http:" && loopback(url.hostname)))) {
      throw new Error("STREAMERZ_VERIFY_URL must be an https URL");
    }
    config.verifyUrl = url.href;
    config.feature = env.STREAMERZ_REQUIRED_FEATURE?.trim() || "kick_follows";
  } else {
    throw new Error("AUTH_MODE must be shared_secret or streamerz");
  }
  return config;
}

/** The channel a payload belongs to, or null when it doesn't name exactly one. */
function broadcasterOf(payload) {
  const ids = [payload?.broadcaster?.user_id, payload?.broadcaster_user_id].filter((id) => id !== undefined);
  return ids.length && ids.every((id) => integer(id) && id === ids[0]) ? ids[0] : null;
}

export function createRelay(env, {
  upstream = fetch, now = Date.now, log = console.log,
  cap = 5000, ttl = 86400000, heartbeatMs = 30000, renewMs = 900000,
} = {}) {
  const config = readConfig(env);
  const kick = createKick({ clientId: config.clientId, clientSecret: config.clientSecret, upstream, now });
  const store = createStore(config.dataDir, { cap, ttl, now });
  const started = now();
  let lastWebhookAt = null;
  let closed = false;

  // Per broadcaster, only while the process runs.
  const live = new Map();
  function state(uid) {
    let found = live.get(uid);
    if (!found) {
      found = { clients: new Set(), busy: 0, queue: Promise.resolve(), idle: null, refused: [] };
      live.set(uid, found);
    }
    return found;
  }

  // One Kick subscription change at a time for a broadcaster.
  function locked(uid, work) {
    const s = state(uid);
    s.busy++;
    const run = s.queue.then(work).finally(() => { s.busy--; });
    s.queue = run.catch(() => {});
    return run;
  }

  async function subscribe(uid, events) {
    const s = state(uid);
    const room = store.room(uid);
    // With another desktop listening, what is already subscribed needs no second look.
    if (s.clients.size && events.every((name) => room.subs[name])) return;
    const list = await kick.list(uid);
    const found = (name) => list.find((row) => row.event === name && row.version === 1 &&
      row.broadcaster_user_id === uid && row.method === "webhook")?.id;
    const next = { ...room.subs };
    const missing = [];
    for (const name of events) {
      const id = found(name);
      if (id) next[name] = { id, owned: room.subs[name]?.id === id && room.subs[name].owned };
      else {
        delete next[name];
        missing.push(name);
      }
    }
    s.refused = [];
    if (missing.length) {
      const rows = await kick.create(uid, missing);
      for (const name of missing) {
        const row = rows.find((r) => r.name === name && r.version === 1 && !r.error && r.subscription_id);
        if (row) next[name] = { id: row.subscription_id, owned: true };
        else s.refused.push(name);
      }
    }
    room.subs = next;
    store.saveSubscriptions(room);
    if (!events.some((name) => next[name])) throw new Error("kick_refused");
  }

  function scheduleIdle(uid, delay = config.idleMs) {
    const s = state(uid);
    clearTimeout(s.idle);
    // 0 keeps the subscriptions, so events queue while no desktop listens.
    if (closed || !config.idleMs || s.clients.size) return;
    s.idle = setTimeout(() => locked(uid, async () => {
      const room = store.rooms.get(uid);
      if (!room || s.clients.size) return;
      const owned = Object.values(room.subs).filter((sub) => sub.owned).map((sub) => sub.id);
      try {
        if (owned.length) await kick.remove(owned);
      } catch {
        scheduleIdle(uid, Math.max(delay, 60000));
        return;
      }
      room.subs = {};
      store.saveSubscriptions(room);
    }).catch((error) => log("unsubscribe failed: " + error.message)), delay).unref();
  }

  // Subscriptions held before a restart end too when no desktop comes back.
  for (const [uid, room] of store.rooms) if (Object.keys(room.subs).length) scheduleIdle(uid);

  function reply(res, status, body, headers = {}) {
    const text = body === undefined ? "" : JSON.stringify(body);
    res.writeHead(status, {
      ...HEADERS, ...headers, "Content-Length": Buffer.byteLength(text),
      ...(text && { "Content-Type": "application/json" }),
    });
    res.end(text);
  }

  async function readBody(request) {
    if (Number(request.headers["content-length"]) > BODY_LIMIT) return null;
    const chunks = [];
    let size = 0;
    // Read an oversized chunked body to its end, keeping none of it, so the answer gets through.
    for await (const chunk of request) {
      size += chunk.length;
      if (size <= BODY_LIMIT) chunks.push(chunk);
    }
    return size > BODY_LIMIT ? null : Buffer.concat(chunks);
  }

  async function webhook(request, res) {
    const h = request.headers;
    const id = h["kick-event-message-id"];
    const time = h["kick-event-message-timestamp"];
    const signature = h["kick-event-signature"];
    const type = h["kick-event-type"];
    const version = h["kick-event-version"];
    if (!SUPPORTED_EVENTS.includes(type) || version !== "1") return reply(res, 204);
    if (!ULID.test(id ?? "") || !(Math.abs(now() - Date.parse(time)) < 300000) || !SIGNATURE.test(signature ?? "")) {
      return reply(res, 403);
    }
    const raw = await readBody(request);
    if (!raw) return reply(res, 413, undefined, { Connection: "close" });
    let good;
    try {
      good = await kick.signed(Buffer.concat([Buffer.from(id + "." + time + "."), raw]), Buffer.from(signature, "base64"));
    } catch {
      return reply(res, 503);
    }
    if (!good) return reply(res, 403);
    let body, payload;
    try {
      body = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(raw);
      payload = JSON.parse(body);
    } catch {
      return reply(res, 400);
    }
    const uid = broadcasterOf(payload);
    // Kick signs the id, time and body, not the type header: a follow has to look like one.
    if (!uid || (type === FOLLOW && !integer(payload.follower?.user_id) && !payload.follower?.is_anonymous)) {
      return reply(res, 400);
    }
    lastWebhookAt = new Date(now()).toISOString();
    // Keep events only for channels a desktop asked for.
    const s = live.get(uid);
    const room = store.rooms.get(uid);
    if (!(s?.clients.size || s?.busy || (room && Object.keys(room.subs).length))) return reply(res, 204);
    const found = room ?? store.room(uid);
    if (store.has(found, id)) return reply(res, 204);
    const item = { id, time, signature, eventType: type, eventVersion: version, body };
    const data = JSON.stringify(item);
    try {
      store.append(found, item, data);
    } catch (error) {
      log("could not store an event: " + error.code);
      return reply(res, 503);
    }
    for (const client of s?.clients ?? []) if (client.events.has(type)) client.send(data);
    reply(res, 204);
  }

  /** Who is asking: `{ uid }` (null for the owner of a shared secret), or a status and error. */
  async function authenticate(request) {
    const h = request.headers;
    if (h.origin !== undefined) return { status: 403, error: "origin_denied" };
    const authorization = h.authorization ?? "";
    if (config.mode === "shared_secret") {
      const given = h["x-relay-secret"] ?? (authorization.startsWith("Bearer ") ? authorization.slice(7) : "");
      return timingSafeEqual(digest(given), digest(config.secret)) ? { uid: null }
        : { status: 401, error: "relay_secret_required" };
    }
    if (authorization.length > 4096 || !BEARER.test(authorization)) return { status: 401, error: "sign_in_required" };
    const kickAuthorization = h["kick-authorization"] ?? "";
    let account;
    try {
      const response = await upstream(config.verifyUrl, {
        headers: { Authorization: authorization }, redirect: "manual", signal: AbortSignal.timeout(6000),
      });
      if (response.status === 401 || response.status === 403) return { status: 401, error: "sign_in_required" };
      if (!response.ok) return { status: 503, error: "account_unavailable" };
      account = await response.json();
    } catch {
      return { status: 503, error: "account_unavailable" };
    }
    if (!Array.isArray(account?.features) || !account.features.includes(config.feature)) {
      return { status: 403, error: "kick_follows_not_enabled" };
    }
    if (kickAuthorization.length > 4096 || !BEARER.test(kickAuthorization)) {
      return { status: 401, error: "kick_sign_in_required" };
    }
    const owner = await kick.owner(kickAuthorization);
    if (owner.status === 401) return { status: 401, error: "kick_sign_in_required" };
    if (owner.status) return { status: 503, error: "kick_unavailable" };
    return { uid: owner.user };
  }

  function status(only) {
    const broadcasters = [];
    for (const uid of new Set([...store.rooms.keys(), ...live.keys()])) {
      if (only !== null && uid !== only) continue;
      const room = store.rooms.get(uid);
      const s = live.get(uid);
      if (!room && !s?.clients.size) continue;
      broadcasters.push({
        id: uid,
        clients: s?.clients.size ?? 0,
        subscriptions: Object.entries(room?.subs ?? {}).map(([event, sub]) => ({ event, id: sub.id, owned: sub.owned })),
        refused: s?.refused ?? [],
        queuedEvents: room?.index.size ?? 0,
        lastEventAt: room?.lastEventAt ? new Date(room.lastEventAt).toISOString() : null,
      });
    }
    return {
      ok: true, mode: config.mode, uptimeSec: Math.floor((now() - started) / 1000),
      lastWebhookAt, publicKey: kick.keyStatus(), supportedEvents: SUPPORTED_EVENTS, broadcasters,
    };
  }

  async function selfTest(uid) {
    const check = async (run) => {
      try {
        await run();
        return { ok: true };
      } catch (error) {
        // Only this relay's own error codes: nothing Kick or the network said.
        return { ok: false, error: OWN_ERRORS.has(error.message) ? error.message : "kick_unreachable" };
      }
    };
    const checks = {
      appCredentials: await check(() => kick.appToken(true)),
      publicKey: await check(() => kick.fetchKey()),
      subscriptions: await check(() => kick.list(uid)),
    };
    return { ok: Object.values(checks).every((c) => c.ok), checks, lastWebhookAt };
  }

  function health() {
    let connectedClients = 0;
    let activeBroadcasters = 0;
    for (const uid of new Set([...store.rooms.keys(), ...live.keys()])) {
      const clients = live.get(uid)?.clients.size ?? 0;
      connectedClients += clients;
      if (clients || Object.keys(store.rooms.get(uid)?.subs ?? {}).length) activeBroadcasters++;
    }
    return {
      ok: true, mode: config.mode, uptimeSec: Math.floor((now() - started) / 1000),
      connectedClients, activeBroadcasters, supportedEvents: SUPPORTED_EVENTS,
    };
  }

  async function route(request, res) {
    const path = request.url.split("?")[0];
    const only = (method) => request.method === method ||
      (reply(res, 405, { error: "method_not_allowed" }, { Allow: method }), false);
    if (path === HOOK) return only("POST") && webhook(request, res);
    if (path === "/healthz") return only("GET") && reply(res, 200, health());
    if (path === "/api/v1/relay/status" || path === "/api/v1/relay/test") {
      const test = path.endsWith("test");
      if (!only(test ? "POST" : "GET")) return;
      const auth = await authenticate(request);
      if (auth.status) return reply(res, auth.status, { error: auth.error });
      return reply(res, 200, test ? await selfTest(auth.uid) : status(auth.uid));
    }
    if (FEED.test(path)) return reply(res, 400, { error: "websocket_required" });
    reply(res, 404, { error: "not_found" });
  }

  const server = createServer({ requestTimeout: 10000, headersTimeout: 10000, maxHeaderSize: 16384 }, (request, res) => {
    route(request, res).catch((error) => {
      log("request failed: " + error.message);
      if (res.headersSent) res.destroy();
      else reply(res, 500, { error: "internal" });
    });
  });

  function refuse(socket, status, error) {
    const body = JSON.stringify({ error });
    socket.end("HTTP/1.1 " + status + " " + STATUS_CODES[status] + "\r\nContent-Type: application/json\r\n" +
      Object.entries(HEADERS).map(([k, v]) => k + ": " + v + "\r\n").join("") +
      "Content-Length: " + Buffer.byteLength(body) + "\r\nConnection: close\r\n\r\n" + body);
  }

  async function upgrade(request, socket, head) {
    const url = new URL(request.url, "http://relay");
    const match = url.pathname.match(FEED);
    if (!match) return refuse(socket, 404, "not_found");
    const [, feed, id] = match;
    const uid = Number(id);
    const after = url.searchParams.get("after") || null;
    const wanted = url.searchParams.get("events");
    // The follows feed is the one older desktops know: follows only.
    const events = new Set(feed === "follows" ? [FOLLOW] : wanted ? wanted.split(",") : DEFAULT_EVENTS);
    if (request.method !== "GET" || !wantsWebSocket(request) || head.length || !integer(uid) ||
        (after && !ULID.test(after)) || ![...events].every((name) => SUPPORTED_EVENTS.includes(name))) {
      return refuse(socket, 400, "invalid_input");
    }
    const auth = await authenticate(request);
    if (auth.status) return refuse(socket, auth.status, auth.error);
    if (auth.uid !== null && auth.uid !== uid) return refuse(socket, 403, "kick_channel_not_yours");
    try {
      await locked(uid, async () => {
        const s = state(uid);
        if (s.clients.size >= CLIENTS_PER_BROADCASTER) return refuse(socket, 429, "too_many_connections");
        clearTimeout(s.idle);
        try {
          await subscribe(uid, [...events]);
        } catch (error) {
          scheduleIdle(uid);
          throw error;
        }
        if (socket.destroyed) return scheduleIdle(uid);
        const client = accept(request, socket, (gone) => {
          s.clients.delete(gone);
          if (!s.clients.size) scheduleIdle(uid);
        });
        client.events = events;
        client.since = now();
        // Replay and join in one turn, so no live event lands between them.
        for (const data of store.replay(store.room(uid), after, events)) client.send(data);
        s.clients.add(client);
      });
    } catch (error) {
      log("subscribe failed: " + error.message);
      if (!socket.destroyed) refuse(socket, 503, "kick_unavailable");
    }
  }

  server.on("upgrade", (request, socket, head) => {
    socket.on("error", () => socket.destroy());
    upgrade(request, socket, head).catch((error) => {
      log("upgrade failed: " + error.message);
      socket.destroy();
    });
  });

  /** Pings, drops dead sockets and asks signed-in desktops to prove their session again. */
  function beat() {
    for (const s of live.values()) {
      for (const client of s.clients) {
        if (!client.alive) client.terminate();
        else if (config.mode === "streamerz" && now() - client.since >= renewMs) client.close(1000, "Renew");
        else {
          client.alive = false;
          client.ping();
        }
      }
    }
  }

  function sweep() {
    for (const [uid, room] of store.rooms) {
      const s = live.get(uid);
      store.sweep(room, !!(s?.clients.size || s?.busy));
    }
    for (const [uid, s] of live) if (!s.clients.size && !s.busy && !store.rooms.has(uid)) live.delete(uid);
  }

  const timers = [setInterval(beat, heartbeatMs), setInterval(sweep, 300000)];
  for (const timer of timers) timer.unref();

  return {
    config,
    server,
    sweep,
    listen: (port = config.port, host = config.host) => new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(port, host, () => resolve(server.address()));
    }),
    async close() {
      closed = true;
      timers.forEach(clearInterval);
      for (const s of live.values()) {
        clearTimeout(s.idle);
        for (const client of s.clients) client.terminate();
      }
      await new Promise((resolve) => {
        server.close(resolve);
        server.closeAllConnections();
      });
      await Promise.all([...live.values()].map((s) => s.queue));
    },
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  let relay;
  try {
    relay = createRelay(process.env);
  } catch (error) {
    console.error("Cannot start: " + error.message);
    process.exit(1);
  }
  const address = await relay.listen();
  console.log("Streamerz Kick relay (" + relay.config.mode + ") listening on " + address.address + ":" + address.port);
  const stop = () => relay.close().then(() => process.exit(0));
  process.once("SIGTERM", stop);
  process.once("SIGINT", stop);
}
