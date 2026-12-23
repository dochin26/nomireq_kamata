import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { csrf } from "hono/csrf";
import { secureHeaders } from "hono/secure-headers";
import type { AccessVerifier } from "./auth/cf-access.js";
import type { Db } from "./db/client.js";
import type { Env } from "./env.js";
import { createAdminAuthRoutes } from "./routes/admin-auth.js";

export type AppDeps = {
  db: Db;
  env: Env;
  /** Cloudflare Access の JWT 検証。未指定なら検証しない（ローカル開発・テスト） */
  verifyAccess?: AccessVerifier;
};

export function hostOf(hostHeader: string | undefined): string {
  return (hostHeader ?? "").replace(/:\d+$/, "").toLowerCase();
}

export function createApp({ db, env, verifyAccess }: AppDeps) {
  const adminHost = env.ADMIN_HOST?.toLowerCase();
  const app = new Hono();

  app.use("*", secureHeaders());

  // 管理ホストへのリクエストは、静的ファイルも含めてすべて Access の JWT を要求する
  app.use("*", async (c, next) => {
    const isAdminHost = adminHost !== undefined && hostOf(c.req.header("host")) === adminHost;
    if (isAdminHost && verifyAccess) {
      const token = c.req.header("cf-access-jwt-assertion");
      if (!token || !(await verifyAccess(token))) return c.text("Forbidden", 403);
    }
    // 管理 API は管理ホスト以外から呼ばせない
    if (adminHost && !isAdminHost && c.req.path.startsWith("/api/admin")) {
      return c.notFound();
    }
    await next();
  });

  app.use("/api/admin/*", csrf({ origin: env.ADMIN_ORIGIN }));
  app.use("/api/*", bodyLimit({ maxSize: 64 * 1024 }));

  const routes = app
    .get("/api/health", (c) => c.json({ ok: true }))
    .route("/api/admin", createAdminAuthRoutes(db, { secureCookie: env.NODE_ENV === "production" }));

  return routes;
}

export type AppType = ReturnType<typeof createApp>;
