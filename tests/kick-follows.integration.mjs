// Real Worker, Durable Object, desktop session and WebSocket. Only Kick is simulated.
import { readdirSync } from "node:fs";
import { Miniflare, Response, convertV4MiniflareOptions } from "miniflare";
import { generateKeyPairSync, sign, verify } from "node:crypto";
import { spawn } from "node:child_process";
import { once } from "node:events";
import assert from "node:assert/strict";
import { feed, hook } from "../service/kick-follows.mjs";
import { runFeature } from "../dev/feature.mjs";

export async function kickFollowJourney(env, token) {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const pem = publicKey.export({ type: "spki", format: "pem" });
  const subscriptions = [];
  const mf = new Miniflare(convertV4MiniflareOptions({
    modules: ["service/worker.mjs", ...readdirSync("service").filter((f) => f.endsWith(".mjs") && f !== "worker.mjs")
      .map((f) => "service/" + f), "src/lib/release.js", "src/lib/site.js", "src/lib/locale.js"]
      .map((path) => ({ type: "ESModule", path })),
    compatibilityDate: "2026-11-01",
    durableObjects: { KICK_FOLLOWS: { className: "KickFollows", useSQLite: true } },
    bindings: { ...env, KICK_FOLLOWS_ENABLED: "true", KICK_CLIENT_ID: "example", KICK_CLIENT_SECRET: "fixture" },
    outboundService: async (request) => {
      const url = new URL(request.url);
      if (url.origin === env.SUPABASE_URL) {
        const res = await fetch(request.url, { method: request.method, headers: request.headers, body: await request.text() });
        return new Response(await res.text(), { status: res.status });
      }
      if (url.href === "https://api.kick.com/public/v1/public-key") return Response.json({ data: { public_key: pem } });
      if (url.href === "https://api.kick.com/public/v1/users") {
        // The token's own user: "user-<id>".
        const id = request.headers.get("Authorization")?.match(/^Bearer user-(\d+)$/)?.[1];
        return id ? Response.json({ data: [{ user_id: Number(id), name: "user" + id }] }) : new Response("{}", { status: 401 });
      }
      if (url.href === "https://id.kick.com/oauth/token") {
        assert.equal((await request.formData()).get("grant_type"), "client_credentials");
        return Response.json({ access_token: "app-test" });
      }
      assert.equal(url.origin + url.pathname, "https://api.kick.com/public/v1/events/subscriptions");
      assert.equal(request.headers.get("Authorization"), "Bearer app-test");
      if (request.method === "GET") {
        assert.equal(url.searchParams.get("broadcaster_user_id"), "42");
        return Response.json({ data: subscriptions });
      }
      assert.deepEqual(await request.json(), { broadcaster_user_id: 42, method: "webhook", events: [{ name: "channel.followed", version: 1 }] });
      subscriptions.push({ id: "sub", broadcaster_user_id: 42, event: "channel.followed", version: 1, method: "webhook" });
      return Response.json({ data: [{ subscription_id: "sub", name: "channel.followed", version: 1 }] });
    },
  }));
  const send = async (n, alter = false, channel = 42) => {
    const id = String(n).padStart(26, "0");
    const time = new Date().toISOString();
    const body = JSON.stringify({ broadcaster: { user_id: channel }, follower: { username: "Fan" + n, user_id: n, channel_slug: "fan" + n } });
    const sig = sign("sha256", Buffer.from(id + "." + time + "." + body), privateKey).toString("base64");
    return (await mf.dispatchFetch("http://localhost" + hook, { method: "POST", body: body + (alter ? " " : ""), headers: {
      "Kick-Event-Type": "channel.followed", "Kick-Event-Version": "1", "Kick-Event-Message-Id": id,
      "Kick-Event-Message-Timestamp": time, "Kick-Event-Signature": sig,
    } })).status;
  };
  const open = (suffix, session, kick = "user-42") => mf.dispatchFetch("http://localhost" + feed + "42" + suffix, { headers: {
    Upgrade: "websocket", ...(session && { Authorization: "Bearer " + session }),
    ...(kick && { "Kick-Authorization": "Bearer " + kick }),
  } });
  // The owner's script (npm run feature) with the service key.
  const feature = (...args) => runFeature(args, { url: env.SUPABASE_URL, key: env.SUPABASE_SECRET_KEY });
  const account = async () => (await (await mf.dispatchFetch("http://localhost/api/v1/desktop/account",
    { headers: { Authorization: "Bearer " + token } })).json()).features;
  let child;
  let accountId;
  try {
    assert.equal((await open("", null)).status, 401);
    assert.deepEqual(await account(), []);
    const off = await open("", token);
    assert.deepEqual([off.status, await off.json()], [403, { error: "kick_follows_not_enabled" }]);
    accountId = (await (await mf.dispatchFetch("http://localhost/api/v1/desktop/account",
      { headers: { Authorization: "Bearer " + token } })).json()).account_id;
    assert.deepEqual((await feature("grant", accountId, "kick_follows", "integration")).features,
      ["kick_follows"]);
    assert.deepEqual(await account(), ["kick_follows"]);
    assert.deepEqual((await feature("list", accountId)).map((row) => [row.feature, row.note]), [["kick_follows", "integration"]]);
    await assert.rejects(feature("grant", "nobody@streamerz.invalid", "kick_follows"), /no account/);
    const other = await open("", token, "user-43");
    assert.deepEqual([other.status, await other.json()], [403, { error: "kick_channel_not_yours" }]);
    const signedOut = await open("", token, null);
    assert.deepEqual([signedOut.status, await signedOut.json()], [401, { error: "kick_sign_in_required" }]);
    const stream = await open("", token);
    if (stream.status !== 101) console.error("follow stream", stream.status, await stream.text());
    assert.equal(stream.status, 101);
    const socket = stream.webSocket;
    const delivered = [];
    socket.addEventListener("message", (event) => delivered.push(JSON.parse(event.data)));
    socket.accept();
    let exit;
    if (process.env.STREAMERZ_KICK_TEST) {
      child = spawn(process.env.STREAMERZ_KICK_TEST, ["--ignored", "--exact", "--nocapture", "kick::follows::tests::through_worker"],
        { stdio: ["pipe", "pipe", "inherit"] });
      exit = once(child, "exit");
      const ready = new Promise((resolve, reject) => {
        let output = "";
        child.stdout.on("data", (data) => { output += data; if (output.includes("listening for follows")) resolve(); });
        child.on("exit", () => reject(new Error("client exited before subscription")));
      });
      // Line 3: the Kick user token the desktop sends as Kick-Authorization.
      child.stdin.end((await mf.ready).port + " " + token + "\n" + JSON.stringify(pem) + "\nuser-42\n");
      await ready;
    }
    assert.equal(await send(99, true), 403);
    assert.equal(await send(98, false, 43), 204);
    for (let n = 1; n <= 16; n++) assert.equal(await send(n), 204);
    assert.equal(await send(16), 204);
    const resume = await open("?after=" + "15".padStart(26, "0"), token);
    assert.equal(resume.status, 101);
    const replay = new Promise((resolve) => resume.webSocket.addEventListener("message", (e) => resolve(JSON.parse(e.data))));
    resume.webSocket.accept();
    assert.equal(JSON.parse((await replay).body).follower.username, "Fan16");
    // What the desktop does: check Kick's signature over the message as received.
    for (const item of delivered) {
      assert.deepEqual(Object.keys(item), ["id", "time", "signature", "eventType", "eventVersion", "body"]);
      assert.ok(verify("sha256", Buffer.from(item.id + "." + item.time + "." + item.body), publicKey,
        Buffer.from(item.signature, "base64")), "Kick's signature verifies on the desktop");
    }
    assert.deepEqual(delivered.map((item) => JSON.parse(item.body).follower.username),
      Array.from({ length: 16 }, (_, i) => "Fan" + (i + 1)));
    assert.equal(subscriptions.length, 1);
    socket.close();
    resume.webSocket.close();
    if (child) assert.equal((await exit)[0], 0);
    assert.deepEqual((await feature("revoke", accountId, "kick_follows")).features, []);
    const revoked = await open("", token);
    assert.deepEqual([revoked.status, await revoked.json()], [403, { error: "kick_follows_not_enabled" }]);
  } finally {
    if (child?.exitCode === null) child.kill();
    await mf.dispose();
  }
}
