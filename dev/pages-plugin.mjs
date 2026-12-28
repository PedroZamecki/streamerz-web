// `npm run dev` twin of how the Worker's assets serve the pages under public/: /a/page is a/page.html and
// /a/folder/ is a/folder/index.html. Vite alone serves a public file only under its full name.
import { existsSync } from "node:fs";
import { join, normalize, sep } from "node:path";

export function publicPage(root, url) {
  const [, path, query = ""] = url.match(/^([^?]*)(\?.*)?$/);
  if (/\.[a-z0-9]+$/i.test(path)) return null;
  const file = normalize(join(root, path));
  if (!file.startsWith(normalize(root + sep))) return null;
  if (path.endsWith("/")) return existsSync(join(file, "index.html")) ? { url: path + "index.html" + query } : null;
  if (existsSync(file + ".html")) return { url: path + ".html" + query };
  return existsSync(join(file, "index.html")) ? { location: path + "/" + query } : null;
}

export function publicPagesPlugin() {
  return {
    name: "streamerz-public-pages",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (req.method !== "GET" && req.method !== "HEAD") return next();
        const found = publicPage(server.config.publicDir, req.url);
        if (found?.location) {
          res.writeHead(307, { Location: found.location });
          return res.end();
        }
        if (found) req.url = found.url;
        next();
      });
    },
  };
}
