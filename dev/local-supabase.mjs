// Local PostgreSQL (PGlite) Supabase-compatible dev server.
// Runs real PostgreSQL migrations + RLS locally so `npm run dev` exercises the exact
// same SQL, schemas, policies, and RPCs as production Supabase with zero external accounts.
import { createServer } from "node:http";
import { mkdirSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

const PORT = Number(process.env.LOCAL_SUPABASE_PORT || 18788);

const SEED_USERS = [
  {
    id: "a0000000-0000-4000-8000-000000000001",
    email: "alice@streamerz.local",
    handle: "alice_fx",
    displayName: "Alice FX",
    bio: "Building glass OBS overlays and Twitch subathon tools.",
    creator: true,
  },
  {
    id: "b0000000-0000-4000-8000-000000000002",
    email: "bob@streamerz.local",
    handle: "bob_live",
    displayName: "Bob Live",
    bio: "Variety streamer running Streamerz on Linux + OBS.",
    creator: false,
  },
  {
    id: "c0000000-0000-4000-8000-000000000003",
    email: "studio@streamerz.local",
    handle: "studio_labs",
    displayName: "Studio Labs",
    bio: "Audio-reactive music widgets and broadcast screens for OBS.",
    creator: true,
  },
];

const SEED_LISTINGS = [
  {
    id: "90000000-0000-4000-8000-000000000001",
    owner: SEED_USERS[0].id,
    slug: "liquid-glass-clock",
    title: "Liquid Glass Stream Clock",
    summary: "Frosted translucent 24h/12h clock pill with crisp tabular digits and zero CPU drag in OBS.",
    category: "clocks",
    platforms: ["local"],
    permissions: ["settings"],
    price_cents: 0,
    currency: "USD",
    template_kind: "clock",
    config: { title: "Liquid Glass Clock", label: "LOCAL TIME", color: "#f8fafc", accent: "#22d3ee", size: 64, seconds: false, hours12: false, preset: "glass" },
    version: "1.2.0",
    installs: 428,
  },
  {
    id: "90000000-0000-4000-8000-000000000002",
    owner: SEED_USERS[0].id,
    slug: "subathon-pulse-bar",
    title: "Subathon Pulse Goal Bar",
    summary: "High-contrast progress meter with live percentage, neon rim, and automatic reset settings.",
    category: "goals",
    platforms: ["twitch", "kick", "youtube"],
    permissions: ["alerts", "settings"],
    price_cents: 800,
    currency: "USD",
    template_kind: "goal",
    config: { title: "Subathon Goal", label: "Monthly Sub Goal", current: 74, target: 100, unit: "subs", accent: "#a855f7", secondary: "#22d3ee", preset: "glass", showPercent: true },
    version: "2.1.0",
    installs: 194,
  },
  {
    id: "90000000-0000-4000-8000-000000000003",
    owner: SEED_USERS[2].id,
    slug: "spotify-vinyl-glass",
    title: "Spotify Vinyl Glass Card",
    summary: "Reads your local Spotify track with zero API login, showing cover accent glow and live progress.",
    category: "music",
    platforms: ["spotify", "local"],
    permissions: ["song"],
    price_cents: 0,
    currency: "USD",
    template_kind: "now-playing",
    config: { title: "Now Playing", accent: "#22d3ee", preset: "glass", showProgress: true, sampleTrack: "Midnight Signal", sampleArtist: "Kairo Wave" },
    version: "1.4.0",
    installs: 612,
  },
  {
    id: "90000000-0000-4000-8000-000000000004",
    owner: SEED_USERS[2].id,
    slug: "broadcast-starting-soon",
    title: "Broadcast Starting Soon Suite",
    summary: "Full 1080p animated countdown backdrop with live schedule text, subtle liquid shimmer, and audio cue.",
    category: "screens",
    platforms: ["local", "obs"],
    permissions: ["settings"],
    price_cents: 1200,
    currency: "USD",
    template_kind: "starting-soon",
    config: { title: "Starting Soon", headline: "Stream starts shortly", subtext: "Grab a drink, checking audio and scenes", minutes: 5, accent: "#6366f1", secondary: "#22d3ee", preset: "glass" },
    version: "1.1.0",
    installs: 147,
  },
];

const RPC_PARAMS = {
  get_backup_interest: [],
  set_backup_interest: ["interested"],
  get_profile: [],
  upsert_profile: ["p_handle", "p_display_name", "p_bio", "p_creator_enabled"],
  list_designs: [],
  save_design: ["p_id", "p_template_kind", "p_title", "p_config"],
  delete_design: ["p_id"],
  set_design_grant: ["p_design_id", "p_recipient", "p_enabled"],
  browse_marketplace: ["p_category", "p_platform", "p_search"],
  publish_listing: [
    "p_id", "p_slug", "p_title", "p_summary", "p_category",
    "p_platforms", "p_permissions", "p_price_cents", "p_currency",
    "p_template_kind", "p_config", "p_version", "p_status",
  ],
  delete_listing: ["p_id"],
  claim_free_listing: ["p_listing_id"],
  grant_listing_access: ["p_listing_id", "p_recipient", "p_enabled"],
  my_entitlements: [],
  list_backups: [],
  get_backup: ["p_id"],
  save_backup: [
    "p_id", "p_label", "p_desktop_version", "p_schema_version",
    "p_size_bytes", "p_checksum_sha256", "p_summary", "p_payload",
  ],
  delete_backup: ["p_id"],
  list_connections: [],
  set_connection_state: [
    "p_provider", "p_role", "p_status", "p_external_id",
    "p_external_name", "p_scopes", "p_expires_at",
  ],
  disconnect_provider: ["p_provider", "p_role"],
  list_devices: [],
  pair_device: ["p_id", "p_device_name", "p_platform", "p_app_version", "p_fingerprint"],
  revoke_device: ["p_id"],
};

function makeToken(user) {
  const b64 = (obj) => Buffer.from(JSON.stringify(obj)).toString("base64url");
  const exp = Math.floor(Date.now() / 1000) + 86400 * 7;
  return [b64({ alg: "HS256", typ: "JWT" }), b64({ sub: user.id, email: user.email, role: "authenticated", exp }), "localdev"].join(".");
}

function decodeToken(header) {
  const match = (header ?? "").match(/^Bearer\s+([^\s]+)$/i);
  if (!match) return null;
  const parts = match[1].split(".");
  if (parts.length !== 3) return null;
  try {
    const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
    if (!payload.sub || typeof payload.sub !== "string") return null;
    return payload;
  } catch {
    return null;
  }
}

async function initDatabase(dataDir = process.env.LOCAL_SUPABASE_DATA || ".local-db/pglite") {
  if (dataDir !== ":memory:") mkdirSync(dataDir, { recursive: true });
  const db = new PGlite(dataDir === ":memory:" ? undefined : dataDir);
  const check = await db.query(
    "select exists(select 1 from information_schema.tables where table_schema='private' and table_name='profiles') as ready",
  );
  if (!check.rows[0].ready) {
    await db.exec(`
      do $$ begin create role authenticated; exception when duplicate_object then null; end $$;
      do $$ begin create role anon; exception when duplicate_object then null; end $$;
      create schema if not exists auth;
      create table if not exists auth.users (id uuid primary key, email text unique);
      create or replace function auth.uid() returns uuid language sql stable
        as $$select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid$$;
      grant usage on schema auth to authenticated;
    `);
    for (const file of [
      "001_backup_interest.sql",
      "002_platform_mvp.sql",
    ]) {
      const sql = await readFile(
        new URL("../supabase/migrations/" + file, import.meta.url),
        "utf8",
      );
      await db.exec(sql);
    }
    for (const u of SEED_USERS) {
      await db.query("insert into auth.users (id, email) values ($1, $2) on conflict do nothing", [u.id, u.email]);
      await db.query(
        `insert into private.profiles (user_id, handle, display_name, bio, creator_enabled)
         values ($1, $2, $3, $4, $5) on conflict do nothing`,
        [u.id, u.handle, u.displayName, u.bio, u.creator],
      );
    }
    for (const l of SEED_LISTINGS) {
      await db.query(
        `insert into private.marketplace_listings
         (id, slug, owner_id, title, summary, category, platforms, permissions, price_cents, currency, template_kind, config, version, status, install_count)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb,$13,'published',$14) on conflict do nothing`,
        [
          l.id, l.slug, l.owner, l.title, l.summary, l.category, l.platforms, l.permissions,
          l.price_cents, l.currency, l.template_kind, JSON.stringify(l.config), l.version, l.installs,
        ],
      );
    }
    // Seed one sample design and one paired device for Alice so first visit looks alive.
    await db.query(
      `insert into private.overlay_designs (id, owner_id, template_kind, title, config)
       values ($1, $2, 'clock', 'Stream Corner Clock', $3::jsonb) on conflict do nothing`,
      [
        "80000000-0000-4000-8000-000000000001",
        SEED_USERS[0].id,
        JSON.stringify({ title: "Stream Corner Clock", label: "LIVE CLOCK", color: "#f8fafc", accent: "#22d3ee", size: 64, seconds: false, hours12: false, preset: "glass" }),
      ],
    );
    await db.query(
      `insert into private.platform_connections (owner_id, provider, role, status, external_id, external_name, scopes)
       values ($1, 'twitch', 'broadcaster', 'connected', 'tw_101', 'alice_fx', array['chat:read','chat:edit','channel:manage:broadcast'])
       on conflict do nothing`,
      [SEED_USERS[0].id],
    );
    await db.query(
      `insert into private.desktop_devices (id, owner_id, device_name, platform, app_version, pairing_fingerprint)
       values ($1, $2, 'Streaming Rig (Linux)', 'linux', 'v1.10.1', 'sz_dev_9911aa22')
       on conflict do nothing`,
      ["70000000-0000-4000-8000-000000000001", SEED_USERS[0].id],
    );
  }
  return db;
}

function sendJson(res, status, body) {
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Authorization, apikey, Content-Type, X-Client-Info",
    "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  });
  res.end(JSON.stringify(body));
}

async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const text = Buffer.concat(chunks).toString("utf8");
  return text ? JSON.parse(text) : {};
}

export async function startLocalSupabase(port = PORT) {
  const db = await initDatabase();
  const server = createServer(async (req, res) => {
    if (req.method === "OPTIONS") {
      res.writeHead(204, {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Headers": "Authorization, apikey, Content-Type, X-Client-Info",
        "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
      });
      res.end();
      return;
    }

    const url = new URL(req.url, `http://127.0.0.1:${port}`);
    const path = url.pathname;

    try {
      // Auth endpoints matching @supabase/auth-js
      if (path === "/auth/v1/otp" && req.method === "POST") {
        const body = await readBody(req);
        const email = (body.email ?? "").trim().toLowerCase();
        const found = await db.query("select id, email from auth.users where lower(email) = $1", [email]);
        if (!found.rows.length) {
          return sendJson(res, 422, { error: "otp_disabled", msg: "Email is not invited." });
        }
        console.log(`[local-supabase] Sign-in code for ${email}: 123456`);
        return sendJson(res, 200, {});
      }

      if (path === "/auth/v1/verify" && req.method === "POST") {
        const body = await readBody(req);
        const email = (body.email ?? "").trim().toLowerCase();
        if (body.token !== "123456") {
          return sendJson(res, 403, { error: "invalid_otp", msg: "Use code 123456 in local dev." });
        }
        const found = await db.query("select id, email from auth.users where lower(email) = $1", [email]);
        if (!found.rows.length) return sendJson(res, 403, { error: "user_not_found" });
        const user = {
          id: found.rows[0].id,
          email: found.rows[0].email,
          role: "authenticated",
          aud: "authenticated",
          app_metadata: {},
          user_metadata: {},
        };
        return sendJson(res, 200, {
          user,
          access_token: makeToken(user),
          refresh_token: "localdev-refresh-" + user.id,
          token_type: "bearer",
          expires_in: 86400 * 7,
        });
      }

      if (path === "/auth/v1/user" && req.method === "GET") {
        const jwt = decodeToken(req.headers.authorization);
        if (!jwt) return sendJson(res, 401, { error: "unauthorized" });
        const found = await db.query("select id, email from auth.users where id = $1", [jwt.sub]);
        if (!found.rows.length) return sendJson(res, 401, { error: "unauthorized" });
        return sendJson(res, 200, {
          id: found.rows[0].id,
          email: found.rows[0].email,
          role: "authenticated",
          aud: "authenticated",
          app_metadata: {},
          user_metadata: {},
        });
      }

      if (path === "/auth/v1/logout" && req.method === "POST") {
        res.writeHead(204, { "Access-Control-Allow-Origin": "*" });
        res.end();
        return;
      }

      // PostgREST RPC endpoint executing real PostgreSQL functions under RLS!
      const rpcMatch = path.match(/^\/rest\/v1\/rpc\/([a-z0-9_]+)$/);
      if (rpcMatch && req.method === "POST") {
        const fn = rpcMatch[1];
        const paramNames = RPC_PARAMS[fn];
        if (!paramNames) return sendJson(res, 404, { error: "rpc_not_found" });

        const body = await readBody(req);
        const jwt = decodeToken(req.headers.authorization);
        const role = jwt ? "authenticated" : "anon";
        const sub = jwt ? jwt.sub : "";

        const values = paramNames.map((name) => (Object.hasOwn(body, name) ? body[name] : null));
        const placeholders = paramNames.map((name, idx) => `${name} => $${idx + 1}`).join(", ");

        await db.exec("begin");
        try {
          await db.query("select set_config('request.jwt.claim.sub', $1, true)", [sub]);
          await db.exec(`set local role ${role}`);
          const result = await db.query(`select public.${fn}(${placeholders}) as out`, values);
          await db.exec("commit");
          return sendJson(res, 200, result.rows[0]?.out ?? null);
        } catch (err) {
          await db.exec("rollback").catch(() => {});
          const msg = String(err?.message ?? "");
          if (/permission denied/i.test(msg)) return sendJson(res, 403, { error: "forbidden" });
          if (/check constraint|unique|invalid input|violates|row-level security/i.test(msg)) {
            return sendJson(res, 400, { error: "invalid_input" });
          }
          return sendJson(res, 500, { error: "db_error" });
        }
      }

      sendJson(res, 404, { error: "not_found" });
    } catch {
      sendJson(res, 400, { error: "bad_request" });
    }
  });

  await new Promise((resolve) => server.listen(port, "127.0.0.1", resolve));
  console.log(`[local-supabase] PostgreSQL (PGlite) ready at http://127.0.0.1:${port}`);
  console.log(`[local-supabase] Seeded accounts (OTP code 123456): ${SEED_USERS.map((u) => u.email).join(", ")}`);
  return { server, db };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { server, db } = await startLocalSupabase(PORT);
  const shutdown = async () => {
    server.close();
    await db.close();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}
