// Lightweight Node HTTP adapter running the exact production Worker `handle()` locally.
// Gives Astro instant HMR with zero Wrangler rebuild delay during development.
import { createServer } from "node:http";
import { handle } from "../service/worker.mjs";

export async function startApiServer({
  port = Number(process.env.DEV_API_PORT || 18787),
  supabaseUrl = process.env.SUPABASE_URL || "http://127.0.0.1:18788",
  pilotEnabled = "true",
} = {}) {
  const env = {
    PILOT_ENABLED: pilotEnabled,
    ALLOW_LOCAL_SUPABASE: "true",
    LOCAL_DEV_MODE: "true",
    PILOT_CONTACT: "dev@streamerz.local",
    SUPABASE_URL: supabaseUrl,
    SUPABASE_PUBLISHABLE_KEY: "sb_publishable_localdev",
  };

  const server = createServer(async (req, res) => {
    try {
      const origin = `http://${req.headers.host || `127.0.0.1:${port}`}`;
      const chunks = [];
      if (req.method !== "GET" && req.method !== "HEAD") {
        for await (const c of req) chunks.push(c);
      }
      const webReq = new Request(origin + req.url, {
        method: req.method,
        headers: req.headers,
        body: chunks.length ? Buffer.concat(chunks) : undefined,
      });
      const webRes = await handle(webReq, env);
      const headers = Object.fromEntries(webRes.headers.entries());
      res.writeHead(webRes.status, headers);
      res.end(Buffer.from(await webRes.arrayBuffer()));
    } catch {
      res.writeHead(500, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "dev_api_error" }));
    }
  });

  await new Promise((resolve) => server.listen(port, "127.0.0.1", resolve));
  console.log(`[api] Worker handle() ready at http://127.0.0.1:${port}`);
  return { server, port, url: `http://127.0.0.1:${port}` };
}
