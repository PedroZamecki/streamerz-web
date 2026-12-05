// Lightweight Node HTTP adapter running the exact production Worker `handle()` locally.
// Pairs with real local Supabase CLI (Postgres 17 + GoTrue + PostgREST) or hosted Supabase via .dev.vars.
import { createServer } from "node:http";
import { handle } from "../service/worker.mjs";
import { resolveSupabaseEnv } from "./supabase-env.mjs";

export async function startApiServer({
  port = Number(process.env.DEV_API_PORT || 18787),
  env = null,
  publicOrigin = null,
} = {}) {
  const resolved = env ? { source: "explicit", env } : resolveSupabaseEnv();
  const workerEnv = resolved.env;

  const server = createServer(async (req, res) => {
    try {
      const origin = publicOrigin ?? `http://${req.headers.host || `127.0.0.1:${port}`}`;
      const chunks = [];
      if (req.method !== "GET" && req.method !== "HEAD") {
        for await (const c of req) chunks.push(c);
      }
      const webReq = new Request(origin + req.url, {
        method: req.method,
        headers: req.headers,
        body: chunks.length ? Buffer.concat(chunks) : undefined,
      });
      const webRes = await handle(webReq, workerEnv);
      const headers = Object.fromEntries(webRes.headers.entries());
      res.writeHead(webRes.status, headers);
      res.end(Buffer.from(await webRes.arrayBuffer()));
    } catch {
      res.writeHead(500, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "dev_api_error" }));
    }
  });

  await new Promise((resolveListen) => server.listen(port, "127.0.0.1", resolveListen));
  const actualPort = server.address().port;
  console.log(`[api] Worker handle() ready at http://127.0.0.1:${actualPort} (mode: ${resolved.source})`);
  return { server, port: actualPort, url: `http://127.0.0.1:${actualPort}`, resolved };
}
