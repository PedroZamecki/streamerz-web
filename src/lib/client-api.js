// Shared browser client for Streamerz Web API, optional Supabase Auth, and .streamerz downloads.
import { translator } from "./i18n.js";
import { FONT_FILES, packageOverlay } from "./templates.js";

let pilotPromise = null;
let authPromise = null;

export function getPilotConfig() {
  if (!pilotPromise) {
    pilotPromise = fetch("/api/pilot").then(async (res) => {
      if (!res.ok) throw new Error("pilot_unavailable");
      return res.json();
    });
  }
  return pilotPromise;
}

export async function getAuthClient() {
  const config = await getPilotConfig();
  if (!config.enabled) return { config, auth: null };
  if (!authPromise) {
    authPromise = import("@supabase/auth-js").then(({ AuthClient }) => {
      return new AuthClient({
        url: config.url + "/auth/v1",
        headers: { apikey: config.key, Authorization: "Bearer " + config.key },
        storageKey: "streamerz-pilot-" + new URL(config.url).host,
        flowType: "pkce",
      });
    });
  }
  return { config, auth: await authPromise };
}

export async function getCurrentSession() {
  try {
    const { config, auth } = await getAuthClient();
    if (!auth) return { config, auth: null, session: null };
    const { data } = await auth.getSession();
    return { config, auth, session: data?.session ?? null };
  } catch {
    return { config: { enabled: false }, auth: null, session: null };
  }
}

export async function apiJson(path, { method = "GET", token = null, body = undefined } = {}) {
  const headers = { Accept: "application/json" };
  if (token) headers.Authorization = "Bearer " + token;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const res = await fetch(path, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || "request_failed");
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

let fontsPromise = null;
function studioFonts() {
  fontsPromise ??= Promise.all(FONT_FILES.map(async (name) => {
    const res = await fetch("/studio-fonts/" + name, { signal: AbortSignal.timeout(20_000) });
    if (!res.ok) throw new Error("font_unavailable");
    return [name, new Uint8Array(await res.arrayBuffer())];
  })).then(Object.fromEntries).catch((error) => {
    // The next export tries again.
    fontsPromise = null;
    throw error;
  });
  return fontsPromise;
}

export async function downloadOverlayZip(design) {
  const bytes = packageOverlay(design, await studioFonts());
  const url = URL.createObjectURL(new Blob([bytes], { type: "application/zip" }));
  const safeName =
    (design.title || design.template_kind || "overlay")
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 50) || "overlay";
  const a = document.createElement("a");
  a.href = url;
  a.download = safeName + ".streamerz";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

export function formatMoney(cents, currency = "USD", locale = "en-US") {
  if (!cents) return translator(locale)("Free");
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency: currency === "BRL" ? "BRL" : "USD",
  }).format(cents / 100);
}
