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
// 公開用と管理用はビルドを分けており、管理用の JS（/admin-assets/*）は管理用ホストからだけ配信する。
if (env.NODE_ENV === "production") {
  // 起動時のカレントディレクトリに依存しないよう、このファイルの位置（src/ か dist/）から解決する
  const dist = env.WEB_DIST_DIR ? resolve(env.WEB_DIST_DIR) : resolve(import.meta.dirname, "../../web/dist");
  const publicDist = resolve(dist, "public");
  const adminDist = resolve(dist, "admin");
  const publicHtml = readFileSync(resolve(publicDist, "index.html"), "utf8");
  const adminHtml = readFileSync(resolve(adminDist, "admin/index.html"), "utf8");
  const adminHost = env.ADMIN_HOST?.toLowerCase();
  const isAdminHost = (host: string | undefined) => adminHost !== undefined && hostOf(host) === adminHost;

  const servePublicAssets = serveStatic({ root: publicDist });
  const serveAdminAssets = serveStatic({ root: adminDist });
  app.use("/assets/*", (c, next) => (isAdminHost(c.req.header("host")) ? next() : servePublicAssets(c, next)));
  app.use("/admin-assets/*", (c, next) => (isAdminHost(c.req.header("host")) ? serveAdminAssets(c, next) : next()));
  app.get("*", (c) => {
    if (c.req.path.startsWith("/api/") || c.req.path.startsWith("/assets/") || c.req.path.startsWith("/admin-assets/")) {
      return c.notFound();
    }
    return c.html(isAdminHost(c.req.header("host")) ? adminHtml : publicHtml);
  });
}

serve({ fetch: app.fetch, port: env.PORT }, (info) => {
  console.log(`api listening on http://localhost:${info.port}`);
});
