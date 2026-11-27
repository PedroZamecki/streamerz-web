function json(body, status = 200, headers = {}) {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "no-store", ...headers },
  });
}

function pilotSettings(env) {
  const contact = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(env.PILOT_CONTACT ?? "")
    ? env.PILOT_CONTACT
    : null;
  if (env.PILOT_ENABLED !== "true") return { enabled: false, contact };
  const origin = URL.parse(env.SUPABASE_URL ?? "");
  if (
    !origin ||
    origin.protocol !== "https:" ||
    origin.href !== origin.origin + "/" ||
    !/^sb_publishable_[A-Za-z0-9_-]+$/.test(
      env.SUPABASE_PUBLISHABLE_KEY ?? "",
    ) ||
    !contact
  ) {
    return null;
  }
  return {
    enabled: true,
    contact,
    url: origin.origin,
    key: env.SUPABASE_PUBLISHABLE_KEY,
  };
}

export async function handle(request, env, upstream = fetch) {
  const path = new URL(request.url).pathname;
  const method = request.method;
  const allowed =
    path === "/api/backup-interest" ? ["GET", "PUT", "DELETE"] : ["GET"];
  if (!["/healthz", "/api/pilot", "/api/backup-interest"].includes(path)) {
    return json({ error: "not_found" }, 404);
  }
  if (!allowed.includes(method))
    return json({ error: "method_not_allowed" }, 405, {
      Allow: allowed.join(", "),
    });

  const settings = pilotSettings(env);
  if (!settings) return json({ error: "pilot_configuration_incomplete" }, 503);
  if (path === "/healthz") return json({ status: "ok" });
  if (path === "/api/pilot") return json(settings);
  if (!settings.enabled) return json({ error: "pilot_closed" }, 503);

  const authorization = request.headers.get("Authorization") ?? "";
  if (!/^Bearer [^\s]+$/i.test(authorization))
    return json({ error: "sign_in_required" }, 401);
  const rpc = method === "GET" ? "get_backup_interest" : "set_backup_interest";
  try {
    const response = await upstream(settings.url + "/rest/v1/rpc/" + rpc, {
      method: "POST",
      headers: {
        apikey: settings.key,
        Authorization: authorization,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(
        method === "GET" ? {} : { interested: method === "PUT" },
      ),
      redirect: "error",
      signal: AbortSignal.timeout(5000),
    });
    if (response.status === 401 || response.status === 403) {
      return json({ error: "access_denied" }, response.status);
    }
    if (!response.ok) return json({ error: "storage_unavailable" }, 503);
    const interested = await response.json();
    if (typeof interested !== "boolean")
      return json({ error: "unexpected_response" }, 502);
    return json({ interested });
  } catch {
    return json({ error: "storage_unavailable" }, 503);
  }
}

export default {
  fetch(request, env) {
    return handle(request, env);
  },
};
