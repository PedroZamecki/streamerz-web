import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, randomBytes, sign } from "node:crypto";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { request as httpRequest } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { HOOK, SUPPORTED_EVENTS, createRelay, readConfig } from "./server.mjs";

const SECRET = "s".repeat(40);
const newKey = () => generateKeyPairSync("rsa", { modulusLength: 2048 });
const kickKey = newKey();

const until = async (check, label = "condition") => {
  for (let i = 0; i < 300; i++) {
    if (check()) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.fail("timed out waiting for " + label);
};

/** Kick and the Streamerz account endpoint, as far as the relay calls them. */
function fakeKick() {
  const kick = {
    key: kickKey, calls: [], subs: [], keyFetches: 0, down: false, refuse: new Set(),
    accounts: { "sza_ok": ["kick_follows"], "sza_free": [] },
    owners: { "kick-42": 42, "kick-43": 43 },
    of: (method) => kick.calls.filter((c) => c.method === method && c.path === "/public/v1/events/subscriptions"),
  };
  kick.fetch = async (input, init = {}) => {
    const url = new URL(input);
    const method = init.method ?? "GET";
    const token = new Headers(init.headers).get("Authorization")?.slice(7);
    kick.calls.push({ method, path: url.pathname, query: url.search, body: init.body });
    assert.equal(init.redirect, "manual");
    if (kick.down) throw new TypeError("network");
    if (url.host === "streamerz.test") {
      const features = kick.accounts[token];
      return features ? Response.json({ features }) : Response.json({}, { status: 401 });
    }
    if (url.pathname === "/oauth/token") {
      assert.equal(init.body.get("client_secret"), "client-secret");
      return Response.json({ access_token: "app-token", expires_in: 3600 });
    }
    if (url.pathname === "/public/v1/public-key") {
      kick.keyFetches++;
      return Response.json({ data: { public_key: kick.key.publicKey.export({ type: "spki", format: "pem" }) } });
    }
    if (url.pathname === "/public/v1/users") {
      const user = kick.owners[token];
      return user ? Response.json({ data: [{ user_id: user }] }) : Response.json({}, { status: 401 });
    }
    assert.equal(token, "app-token");
    if (method === "GET") return Response.json({ data: kick.subs });
    if (method === "DELETE") {
      const ids = url.searchParams.getAll("id");
      kick.subs = kick.subs.filter((s) => !ids.includes(s.id));
      return new Response(null, { status: 204 });
    }
    const { broadcaster_user_id, events } = JSON.parse(init.body);
    return Response.json({ data: events.map(({ name, version }) => {
      if (kick.refuse.has(name)) return { name, version, error: "no" };
      const id = "sub-" + name + "-" + broadcaster_user_id;
      kick.subs.push({ id, event: name, version, broadcaster_user_id, method: "webhook" });
      return { name, version, subscription_id: id };
    }) });
  };
  return kick;
}

async function start(t, { env = {}, options = {}, kick = fakeKick(), dir } = {}) {
  if (!dir) {
    dir = mkdtempSync(join(tmpdir(), "relay-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
  }
  const relay = createRelay({
    KICK_CLIENT_ID: "client-id", KICK_CLIENT_SECRET: "client-secret", RELAY_SHARED_SECRET: SECRET,
    DATA_DIR: dir, ...env,
  }, { upstream: kick.fetch, log: () => {}, ...options });
  const { port } = await relay.listen(0, "127.0.0.1");
  t.after(() => relay.close());
  const http = "http://127.0.0.1:" + port;
  return { relay, kick, dir, http, port, ws: "ws://127.0.0.1:" + port };
}

const owner = { Authorization: "Bearer " + SECRET };

/** A desktop listening on a feed. */
async function listen(t, server, path = "events/42", headers = owner) {
  const socket = new WebSocket(server.ws + "/api/v1/desktop/kick/" + path, { headers });
  const got = [];
  let closed = null;
  socket.addEventListener("message", (e) => got.push(JSON.parse(e.data)));
  socket.addEventListener("close", (e) => { closed = { code: e.code, reason: e.reason }; });
  t.after(() => socket.close());
  await new Promise((resolve, reject) => {
    socket.addEventListener("open", resolve);
    socket.addEventListener("error", () => reject(new Error("websocket refused")));
  });
  return { socket, got, get closed() { return closed; }, ids: () => got.map((m) => m.id) };
}

/** The HTTP answer to a refused upgrade. */
function refused(server, path, headers = owner) {
  return new Promise((resolve, reject) => {
    const req = httpRequest(server.http + "/api/v1/desktop/kick/" + path, { headers: {
      Connection: "Upgrade", Upgrade: "websocket", "Sec-WebSocket-Version": "13",
      "Sec-WebSocket-Key": randomBytes(16).toString("base64"), ...headers,
    } });
    req.on("response", (res) => {
      let body = "";
      res.on("data", (chunk) => { body += chunk; });
      res.on("end", () => resolve([res.statusCode, JSON.parse(body).error]));
    });
    req.on("upgrade", (_, socket) => { socket.destroy(); resolve([101]); });
    req.on("error", reject);
    req.end();
  });
}

let sequence = 0;
const ulid = () => "01JFGT0Y9Z" + String(++sequence).padStart(16, "0");

function envelope(type, payload, { id = ulid(), time = new Date().toISOString(), key = kickKey } = {}) {
  const body = typeof payload === "string" ? payload : JSON.stringify(payload);
  const signature = sign("sha256", Buffer.from(id + "." + time + "." + body), key.privateKey).toString("base64");
  return { id, time, signature, eventType: type, eventVersion: "1", body };
}

const post = (server, m, { body = m.body, headers = {} } = {}) => fetch(server.http + HOOK, {
  method: "POST", body,
  headers: {
    "Content-Type": "application/json", "Kick-Event-Type": m.eventType, "Kick-Event-Version": m.eventVersion,
    "Kick-Event-Message-Id": m.id, "Kick-Event-Message-Timestamp": m.time, "Kick-Event-Signature": m.signature,
    ...headers,
  },
});

const broadcaster = { user_id: 42, username: "me", channel_slug: "me" };
const fan = { user_id: 7, username: "Fan", channel_slug: "fan", is_anonymous: false };
const follow = (options) => envelope("channel.followed", { broadcaster, follower: fan }, options);
const payloads = {
  "channel.followed": { broadcaster, follower: fan },
  "livestream.status.updated": { broadcaster, is_live: true, title: "Hi", started_at: "2026-12-14T10:00:00Z" },
  "livestream.metadata.updated": { broadcaster, metadata: { title: "New", category: { id: 1, name: "Games" } } },
  "channel.subscription.new": { broadcaster, subscriber: fan, duration: 1 },
  "channel.subscription.renewal": { broadcaster, subscriber: fan, duration: 3 },
  "channel.subscription.gifts": { broadcaster, gifter: fan, giftees: [fan] },
  "moderation.banned": { broadcaster, moderator: broadcaster, banned_user: fan, metadata: { reason: "spam" } },
  "kicks.gifted": { broadcaster, sender: fan, gift: { amount: 10, name: "Full Send" } },
  "chat.message.sent": { message_id: "m1", broadcaster, sender: fan, content: "héllo 👋" },
};

test("settings are checked before the relay starts", () => {
  const kick = { KICK_CLIENT_ID: "id", KICK_CLIENT_SECRET: "secret" };
  assert.throws(() => readConfig({}), /KICK_CLIENT_ID/);
  assert.throws(() => readConfig(kick), /RELAY_SHARED_SECRET/);
  assert.throws(() => readConfig({ ...kick, RELAY_SHARED_SECRET: "short" }), /32 characters/);
  assert.throws(() => readConfig({ ...kick, AUTH_MODE: "none" }), /AUTH_MODE/);
  assert.throws(() => readConfig({ ...kick, AUTH_MODE: "streamerz" }), /STREAMERZ_VERIFY_URL/);
  assert.throws(() => readConfig({ ...kick, AUTH_MODE: "streamerz", STREAMERZ_VERIFY_URL: "http://example.org/a" }), /https/);
  assert.equal(readConfig({ ...kick, RELAY_SHARED_SECRET: SECRET }).idleMs, 600000);
});

test("every signed event type reaches the desktop with Kick's exact body", async (t) => {
  const server = await start(t);
  const all = await listen(t, server, "events/42?events=" + SUPPORTED_EVENTS.join(","));
  const usual = await listen(t, server);
  const follows = await listen(t, server, "follows/42");
  assert.deepEqual(server.kick.subs.map((s) => s.event).sort(), [...SUPPORTED_EVENTS].sort());
  const sent = SUPPORTED_EVENTS.map((type) => envelope(type, payloads[type]));
  for (const m of sent) assert.equal((await post(server, m)).status, 204, m.eventType);
  await until(() => all.got.length === sent.length, "all events");
  assert.deepEqual(all.got, sent);
  await until(() => usual.got.length === sent.length - 1, "events without chat");
  assert.ok(!usual.got.some((m) => m.eventType === "chat.message.sent"));
  await until(() => follows.got.length === 1, "the follow");
  assert.deepEqual(follows.got.map((m) => m.eventType), ["channel.followed"]);
  // Spacing and key order are kept byte for byte.
  const spaced = envelope("channel.followed", '{"broadcaster": {"user_id": 42},"follower":{"user_id":8} }');
  await post(server, spaced);
  await until(() => follows.got.length === 2);
  assert.equal(follows.got[1].body, spaced.body);
});

test("forged, altered, stale and repeated webhooks are refused or dropped", async (t) => {
  const server = await start(t);
  const desktop = await listen(t, server);
  const good = follow();
  assert.equal((await post(server, good, { body: good.body.replace("Fan", "Fam") })).status, 403, "altered body");
  assert.equal((await post(server, follow({ key: newKey() }))).status, 403, "someone else's key");
  const old = follow({ time: new Date(Date.now() - 301000).toISOString() });
  assert.equal((await post(server, old)).status, 403, "replayed after five minutes");
  assert.equal((await post(server, follow({ time: new Date(Date.now() + 301000).toISOString() }))).status, 403);
  assert.equal((await post(server, good, { headers: { "Kick-Event-Message-Id": "nope" } })).status, 403);
  assert.equal((await post(server, good, { headers: { "Kick-Event-Signature": "c2ln" } })).status, 403);
  assert.equal((await post(server, good, { headers: { "Kick-Event-Version": "2" } })).status, 204);
  assert.equal((await post(server, good, { headers: { "Kick-Event-Type": "unknown.event" } })).status, 204);
  for (const payload of [
    { follower: fan },
    { broadcaster: { user_id: "42" }, follower: fan },
    { broadcaster, broadcaster_user_id: 43, follower: fan },
    { broadcaster },
  ]) assert.equal((await post(server, envelope("channel.followed", payload))).status, 400, JSON.stringify(payload));
  assert.equal((await post(server, envelope("channel.followed", "not json"))).status, 400);
  const huge = envelope("channel.followed", { broadcaster, follower: fan, pad: "a".repeat(70000) });
  assert.equal((await post(server, huge)).status, 413);
  const chunked = await fetch(server.http + HOOK, { method: "POST", duplex: "half",
    body: new Blob([huge.body]).stream(), headers: { "Kick-Event-Type": huge.eventType, "Kick-Event-Version": "1",
      "Kick-Event-Message-Id": huge.id, "Kick-Event-Message-Timestamp": huge.time, "Kick-Event-Signature": huge.signature } });
  assert.equal(chunked.status, 413);
  assert.equal(desktop.got.length, 0);
  assert.equal((await post(server, good)).status, 204);
  assert.equal((await post(server, good)).status, 204);
  await post(server, envelope("channel.followed", { broadcaster_user_id: 42, follower: fan }));
  await until(() => desktop.got.length === 2);
  assert.equal(desktop.got.filter((m) => m.id === good.id).length, 1, "a repeat is sent once");
  const other = envelope("channel.followed", { broadcaster: { user_id: 99 }, follower: fan });
  assert.equal((await post(server, other)).status, 204);
  assert.ok(!readdirSync(server.dir).some((name) => name.startsWith("99.")), "nothing kept for unknown channels");
});

test("Kick's key is cached and fetched again after it changes", async (t) => {
  let clock = Date.now();
  const server = await start(t, { options: { now: () => clock } });
  await listen(t, server);
  const at = () => ({ time: new Date(clock).toISOString() });
  await post(server, follow(at()));
  await post(server, follow(at()));
  assert.equal(server.kick.keyFetches, 1);
  server.kick.key = newKey();
  assert.equal((await post(server, follow({ ...at(), key: server.kick.key }))).status, 403, "just fetched: no refetch");
  assert.equal(server.kick.keyFetches, 1);
  clock += 61000;
  assert.equal((await post(server, follow({ ...at(), key: server.kick.key }))).status, 204);
  assert.equal(server.kick.keyFetches, 2);
  clock += 3600001;
  server.kick.down = true;
  assert.equal((await post(server, follow({ ...at(), key: server.kick.key }))).status, 503, "Kick retries later");
});

test("queued events survive a restart and resume after the desktop's last one", async (t) => {
  const first = await start(t);
  const desktop = await listen(t, first);
  const sent = [follow(), envelope("kicks.gifted", payloads["kicks.gifted"]), follow()];
  for (const m of sent) await post(first, m);
  await until(() => desktop.got.length === 3);
  desktop.socket.close();
  const later = follow();
  await post(first, later);
  await first.relay.close();

  const second = await start(t, { dir: first.dir, kick: first.kick });
  assert.equal((await post(second, later)).status, 204, "still known as a repeat");
  const missed = follow();
  assert.equal((await post(second, missed)).status, 204, "the subscription is remembered");
  const resumed = await listen(t, second, "events/42?after=" + sent[2].id);
  await until(() => resumed.got.length === 2);
  assert.deepEqual(resumed.ids(), [later.id, missed.id]);
  const all = await listen(t, second, "events/42?after=01JFGT0Y9ZABCDEFGHJKMNPQRS");
  await until(() => all.got.length === 5, "an unknown cursor sends everything");
  assert.deepEqual(all.got[0], sent[0]);
  const follows = await listen(t, second, "follows/42?after=" + sent[0].id);
  await until(() => follows.got.length === 3);
  assert.deepEqual(follows.ids(), [sent[2].id, later.id, missed.id]);
});

test("the queue drops chat first, then the oldest, and expires after its time", async (t) => {
  let clock = Date.now();
  const server = await start(t, { options: { cap: 3, ttl: 1000000, now: () => clock } });
  const desktop = await listen(t, server, "events/42?events=" + SUPPORTED_EVENTS.join(","));
  const chat = () => envelope("chat.message.sent", payloads["chat.message.sent"]);
  const sent = [follow(), chat(), follow(), follow(), chat(), follow()];
  for (const m of sent) await post(server, m);
  await until(() => desktop.got.length === 6);
  const replayed = await listen(t, server, "events/42?events=" + SUPPORTED_EVENTS.join(","));
  await until(() => replayed.got.length === 3);
  assert.deepEqual(replayed.ids(), [sent[2].id, sent[3].id, sent[5].id]);
  for (let i = 0; i < 60; i++) await post(server, follow());
  const lines = readFileSync(join(server.dir, "42.jsonl"), "utf8").trim().split("\n");
  assert.ok(lines.length <= 19, "the file is compacted: " + lines.length);
  clock += 1100000;
  desktop.socket.close();
  replayed.socket.close();
  await until(() => desktop.closed && replayed.closed);
  server.relay.sweep();
  assert.equal(readFileSync(join(server.dir, "42.jsonl"), "utf8"), "");
});

test("the shared secret guards the feeds and the relay's routes", async (t) => {
  const server = await start(t);
  assert.deepEqual(await refused(server, "events/42", {}), [401, "relay_secret_required"]);
  assert.deepEqual(await refused(server, "events/42", { Authorization: "Bearer " + "x".repeat(40) }), [401, "relay_secret_required"]);
  assert.deepEqual(await refused(server, "follows/42", { ...owner, Origin: "https://evil.invalid" }), [403, "origin_denied"]);
  assert.deepEqual(await refused(server, "events/42?events=nope"), [400, "invalid_input"]);
  assert.deepEqual(await refused(server, "events/42?after=nope"), [400, "invalid_input"]);
  assert.deepEqual(await refused(server, "events/0"), [404, "not_found"]);
  assert.equal(server.kick.calls.length, 0, "no Kick call for a refused desktop");
  await listen(t, server, "events/42", { "X-Relay-Secret": SECRET });
  assert.equal((await fetch(server.http + "/api/v1/desktop/kick/events/42", { headers: owner })).status, 400);
  assert.equal((await fetch(server.http + "/api/v1/relay/status")).status, 401);
  assert.equal((await fetch(server.http + "/api/v1/relay/test", { method: "POST" })).status, 401);
  assert.equal((await fetch(server.http + "/api/v1/relay/test", { headers: owner })).status, 405);
  assert.equal((await fetch(server.http + HOOK)).status, 405);
  assert.equal((await fetch(server.http + "/nothing")).status, 404);
});

test("streamerz mode needs the account feature and the channel's owner", async (t) => {
  let clock = Date.now();
  const server = await start(t, {
    env: { AUTH_MODE: "streamerz", STREAMERZ_VERIFY_URL: "https://streamerz.test/api/v1/desktop/account" },
    options: { heartbeatMs: 120, renewMs: 5000, now: () => clock },
  });
  const mine = { Authorization: "Bearer sza_ok", "Kick-Authorization": "Bearer kick-42" };
  assert.deepEqual(await refused(server, "events/42", owner), [401, "sign_in_required"], "no shared secret here");
  assert.deepEqual(await refused(server, "events/42", {}), [401, "sign_in_required"]);
  assert.deepEqual(await refused(server, "events/42", { ...mine, Authorization: "Bearer sza_no" }), [401, "sign_in_required"]);
  assert.deepEqual(await refused(server, "events/42", { ...mine, Authorization: "Bearer sza_free" }),
    [403, "kick_follows_not_enabled"]);
  assert.deepEqual(await refused(server, "events/42", { Authorization: "Bearer sza_ok" }), [401, "kick_sign_in_required"]);
  assert.deepEqual(await refused(server, "events/42", { ...mine, "Kick-Authorization": "Bearer stale" }),
    [401, "kick_sign_in_required"]);
  assert.deepEqual(await refused(server, "events/42", { ...mine, "Kick-Authorization": "Bearer kick-43" }),
    [403, "kick_channel_not_yours"]);
  assert.equal(server.kick.of("POST").length, 0);
  const desktop = await listen(t, server, "follows/42", mine);
  await listen(t, server, "follows/43", { ...mine, "Kick-Authorization": "Bearer kick-43" });
  const status = await (await fetch(server.http + "/api/v1/relay/status", { headers: mine })).json();
  assert.deepEqual(status.broadcasters.map((b) => b.id), [42], "only the caller's channel");
  for (const name of readdirSync(server.dir)) {
    assert.doesNotMatch(readFileSync(join(server.dir, name), "utf8"), /sza_|kick-4/);
  }
  clock += 5001;
  await until(() => desktop.closed, "the renewal");
  assert.deepEqual(desktop.closed, { code: 1000, reason: "Renew" });
  server.kick.down = true;
  assert.deepEqual(await refused(server, "events/42", mine), [503, "account_unavailable"]);
});

test("subscriptions start with a desktop and end after the idle grace", async (t) => {
  const kick = fakeKick();
  // Made elsewhere: used, never removed.
  kick.subs.push({ id: "theirs", event: "channel.followed", version: 1, broadcaster_user_id: 42, method: "webhook" });
  const server = await start(t, { kick, env: { IDLE_UNSUBSCRIBE_MS: "250" } });
  const one = await listen(t, server, "events/42?events=channel.followed,kicks.gifted");
  assert.deepEqual(JSON.parse(kick.of("POST")[0].body), {
    method: "webhook", broadcaster_user_id: 42, events: [{ name: "kicks.gifted", version: 1 }],
  });
  const two = await listen(t, server, "events/42?events=kicks.gifted");
  assert.equal(kick.of("GET").length, 1, "nothing new to ask Kick");
  one.socket.close();
  await until(() => one.closed);
  await new Promise((resolve) => setTimeout(resolve, 350));
  assert.equal(kick.of("DELETE").length, 0, "another desktop still listens");
  two.socket.close();
  await until(() => two.closed);
  const back = await listen(t, server, "events/42?events=kicks.gifted");
  await new Promise((resolve) => setTimeout(resolve, 350));
  assert.equal(kick.of("DELETE").length, 0, "back within the grace");
  back.socket.close();
  await until(() => kick.of("DELETE").length === 1, "the unsubscribe");
  assert.equal(kick.of("DELETE")[0].query, "?id=sub-kicks.gifted-42");
  assert.deepEqual(kick.subs.map((s) => s.id), ["theirs"]);
  const late = follow();
  assert.equal((await post(server, late)).status, 204);
  assert.ok(!readdirSync(server.dir).includes("42.json"));
  const again = await listen(t, server, "events/42?after=" + ulid());
  assert.equal(again.got.length, 0, "nothing is kept without a subscription");
});

test("Kick refusing or failing keeps the desktop out until it retries", async (t) => {
  const server = await start(t);
  server.kick.refuse.add("kicks.gifted");
  assert.deepEqual(await refused(server, "events/42?events=kicks.gifted"), [503, "kick_unavailable"]);
  await listen(t, server, "events/42?events=kicks.gifted,channel.followed");
  const status = await (await fetch(server.http + "/api/v1/relay/status", { headers: owner })).json();
  assert.deepEqual(status.broadcasters[0].refused, ["kicks.gifted"]);
  server.kick.down = true;
  assert.deepEqual(await refused(server, "events/43"), [503, "kick_unavailable"]);
});

test("health, status and the self-check report the relay without secrets", async (t) => {
  const server = await start(t);
  const health = await (await fetch(server.http + "/healthz")).json();
  assert.deepEqual({ ...health, uptimeSec: 0 }, {
    ok: true, mode: "shared_secret", uptimeSec: 0, connectedClients: 0, activeBroadcasters: 0,
    supportedEvents: SUPPORTED_EVENTS,
  });
  await listen(t, server, "follows/42");
  await post(server, follow());
  assert.equal((await (await fetch(server.http + "/healthz")).json()).connectedClients, 1);
  const read = await fetch(server.http + "/api/v1/relay/status", { headers: owner });
  assert.equal(read.headers.get("Cache-Control"), "no-store");
  const status = await read.json();
  assert.equal(status.publicKey.cached, true);
  assert.ok(Date.parse(status.lastWebhookAt));
  assert.deepEqual(status.broadcasters.map((b) => ({ ...b, lastEventAt: null })), [{
    id: 42, clients: 1, refused: [], queuedEvents: 1, lastEventAt: null,
    subscriptions: [{ event: "channel.followed", id: "sub-channel.followed-42", owned: true }],
  }]);
  const check = async () => (await fetch(server.http + "/api/v1/relay/test", { method: "POST", headers: owner })).json();
  const good = await check();
  assert.equal(good.ok, true);
  assert.deepEqual(good.checks, { appCredentials: { ok: true }, publicKey: { ok: true }, subscriptions: { ok: true } });
  server.kick.down = true;
  const bad = await check();
  assert.equal(bad.ok, false);
  assert.deepEqual(bad.checks.publicKey, { ok: false, error: "kick_unreachable" });
  assert.doesNotMatch(JSON.stringify([status, good, bad]), /client-secret|app-token|sssss/);
});

test("the socket answers pings and closes a desktop that sends data", async (t) => {
  const server = await start(t, { options: { heartbeatMs: 80 } });
  const desktop = await listen(t, server);
  await new Promise((resolve) => setTimeout(resolve, 260));
  assert.equal(desktop.closed, null, "a live desktop answers each ping");
  desktop.socket.send("hello");
  await until(() => desktop.closed);
  assert.equal(desktop.closed.code, 1008);
});
