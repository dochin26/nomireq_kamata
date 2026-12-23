import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { createApp, hostOf } from "./app.js";
import { createAccessVerifier } from "./auth/cf-access.js";
import { createDb } from "./db/client.js";
import { loadEnv } from "./env.js";

const env = loadEnv();
const { db } = createDb(env.DATABASE_URL);
const verifyAccess =
  env.CF_ACCESS_TEAM_DOMAIN && env.CF_ACCESS_AUD
    ? createAccessVerifier(env.CF_ACCESS_TEAM_DOMAIN, env.CF_ACCESS_AUD)
    : undefined;

const app = createApp({ db, env, verifyAccess });

// 本番はビルド済み SPA を Host ごとに出し分ける（開発時は Vite が配信する）
if (env.NODE_ENV === "production") {
  const dist = resolve(env.WEB_DIST_DIR);
  const publicHtml = readFileSync(resolve(dist, "index.html"), "utf8");
  const adminHtml = readFileSync(resolve(dist, "admin/index.html"), "utf8");
  const adminHost = env.ADMIN_HOST?.toLowerCase();

  app.use("/assets/*", serveStatic({ root: dist }));
  app.get("*", (c) => {
    if (c.req.path.startsWith("/api/")) return c.notFound();
    const isAdmin = adminHost !== undefined && hostOf(c.req.header("host")) === adminHost;
    return c.html(isAdmin ? adminHtml : publicHtml);
  });
}

serve({ fetch: app.fetch, port: env.PORT }, (info) => {
  console.log(`api listening on http://localhost:${info.port}`);
});
