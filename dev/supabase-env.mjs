// Resolves real Supabase configuration from:
//   1. Process env / .dev.vars (hosted staging/production or explicit local URL)
//   2. Running official Supabase CLI (`npx supabase status -o json`)
//   3. Static-only fallback (`PILOT_ENABLED=false`) when no Supabase stack is configured.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

export function parseDevVars(filePath = resolve(".dev.vars")) {
  if (!existsSync(filePath)) return {};
  const out = {};
  for (const rawLine of readFileSync(filePath, "utf8").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    out[key] = val;
  }
  return out;
}

export function readLocalSupabaseStatus() {
  const bin = resolve("node_modules/.bin/supabase");
  const cmd = existsSync(bin) ? bin : "supabase";
  try {
    const stdout = execFileSync(cmd, ["status", "-o", "json"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 8000,
    });
    const data = JSON.parse(stdout);
    const apiUrl = data.API_URL || data.api_url;
    const publishableKey = data.PUBLISHABLE_KEY || data.publishable_key;
    if (!apiUrl || !publishableKey) return null;
    return {
      apiUrl,
      publishableKey,
      secretKey: data.SECRET_KEY || data.secret_key || data.SERVICE_ROLE_KEY || null,
      dbUrl: data.DB_URL || data.db_url || null,
      studioUrl: data.STUDIO_URL || data.studio_url || "http://127.0.0.1:54323",
      mailpitUrl: data.MAILPIT_URL || data.INBUCKET_URL || data.inbucket_url || "http://127.0.0.1:54324",
    };
  } catch {
    return null;
  }
}

function kickEnv(merged) {
  if (merged.KICK_ENABLED !== "true") return {};
  return {
    KICK_ENABLED: "true",
    KICK_CLIENT_ID: merged.KICK_CLIENT_ID || "",
    KICK_CLIENT_SECRET: merged.KICK_CLIENT_SECRET || "",
    ...(merged.KICK_REDIRECT_URIS ? { KICK_REDIRECT_URIS: merged.KICK_REDIRECT_URIS } : {}),
  };
}

export function resolveSupabaseEnv({ preferLocal = false } = {}) {
  const fileVars = parseDevVars();
  const merged = { ...fileVars, ...process.env };

  if (!preferLocal && merged.PILOT_ENABLED === "true" && merged.SUPABASE_URL && merged.SUPABASE_PUBLISHABLE_KEY) {
    return {
      source: "env",
      env: {
        PILOT_ENABLED: "true",
        PILOT_OPEN_SIGNUPS: merged.PILOT_OPEN_SIGNUPS === "true" ? "true" : "false",
        PILOT_GOOGLE_ENABLED: merged.PILOT_GOOGLE_ENABLED === "true" ? "true" : "false",
        PILOT_CONTACT: merged.PILOT_CONTACT || "support@streamerz.app",
        SUPABASE_URL: merged.SUPABASE_URL,
        SUPABASE_PUBLISHABLE_KEY: merged.SUPABASE_PUBLISHABLE_KEY,
        ALLOW_LOCAL_SUPABASE: merged.ALLOW_LOCAL_SUPABASE === "true" ? "true" : "false",
        ...(merged.DESKTOP_ENABLED === "true" ? {
          DESKTOP_ENABLED: "true",
          SUPABASE_SECRET_KEY: merged.SUPABASE_SECRET_KEY || "",
          SUPABASE_SERVICE_ROLE_KEY: merged.SUPABASE_SERVICE_ROLE_KEY || "",
          DESKTOP_BACKUP_WRITES_ENABLED: merged.DESKTOP_BACKUP_WRITES_ENABLED || "true",
        } : {}),
        ...kickEnv(merged),
      },
      mailpitUrl: merged.MAILPIT_URL || null,
      studioUrl: null,
      dbUrl: merged.DB_URL || null,
      secretKey: merged.SUPABASE_SECRET_KEY || null,
    };
  }

  const local = readLocalSupabaseStatus();
  if (local) {
    return {
      source: "local-supabase",
      env: {
        PILOT_ENABLED: "true",
        PILOT_OPEN_SIGNUPS: merged.PILOT_OPEN_SIGNUPS === "true" ? "true" : "false",
        PILOT_GOOGLE_ENABLED: merged.PILOT_GOOGLE_ENABLED === "true" ? "true" : "false",
        PILOT_CONTACT: merged.PILOT_CONTACT || "dev@streamerz.local",
        SUPABASE_URL: local.apiUrl,
        SUPABASE_PUBLISHABLE_KEY: local.publishableKey,
        ALLOW_LOCAL_SUPABASE: "true",
        ...(merged.DESKTOP_ENABLED === "true" ? {
          DESKTOP_ENABLED: "true",
          [local.secretKey?.startsWith("sb_secret_") ? "SUPABASE_SECRET_KEY" : "SUPABASE_SERVICE_ROLE_KEY"]: local.secretKey,
          DESKTOP_BACKUP_WRITES_ENABLED: merged.DESKTOP_BACKUP_WRITES_ENABLED || "true",
        } : {}),
        ...kickEnv(merged),
      },
      mailpitUrl: local.mailpitUrl,
      studioUrl: local.studioUrl,
      dbUrl: local.dbUrl,
      secretKey: local.secretKey,
    };
  }

  return {
    source: "static-only",
    env: {
      PILOT_ENABLED: "false",
      PILOT_OPEN_SIGNUPS: "false",
      PILOT_CONTACT: merged.PILOT_CONTACT || "",
      ...kickEnv(merged),
    },
    mailpitUrl: null,
    studioUrl: null,
    dbUrl: null,
    secretKey: null,
  };
}
