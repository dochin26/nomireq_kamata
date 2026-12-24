import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { csrf } from "hono/csrf";
import { secureHeaders } from "hono/secure-headers";
import { type AdminEnv, createRequireAdmin } from "./auth/admin-session.js";
import type { AccessVerifier } from "./auth/cf-access.js";
import type { Db } from "./db/client.js";
import type { Env } from "./env.js";
import { createAdminAuthRoutes } from "./routes/admin-auth.js";
import { createAdminMasterRoutes } from "./routes/admin-masters.js";
import { createAdminShopRoutes } from "./routes/admin-shops.js";
import { createPublicRoutes } from "./routes/public.js";

export type AppDeps = {
  db: Db;
  env: Env;
  /** Cloudflare Access の JWT 検証。未指定なら検証しない（ローカル開発・テスト） */
  verifyAccess?: AccessVerifier;
};

/** ログインなしで呼べる管理 API。これ以外の /api/admin 配下はすべてログインが必要 */
export const ADMIN_PUBLIC_PATHS: ReadonlySet<string> = new Set(["/api/admin/login", "/api/admin/logout"]);

export function hostOf(hostHeader: string | undefined): string {
  return (hostHeader ?? "").replace(/:\d+$/, "").toLowerCase();
}

export function createApp({ db, env, verifyAccess }: AppDeps) {
  const adminHost = env.ADMIN_HOST?.toLowerCase();
  // 管理 API ではログイン確認のミドルウェアが c.get("admin") を設定する
  const app = new Hono<AdminEnv>();

  app.use(
    "*",
    secureHeaders({
      // SPA は同一オリジンのスクリプト・スタイル・API だけを使う。Google Maps 導入時はその分を足す
      contentSecurityPolicy: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'"],
        imgSrc: ["'self'", "data:"],
        connectSrc: ["'self'"],
        fontSrc: ["'self'"],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
      },
    }),
  );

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

  // CSRF 対策は次の 3 つの組み合わせで成り立っている。
  // 1. セッション Cookie が SameSite=Strict（他サイトからのリクエストには Cookie が付かない）
  // 2. 下の csrf ミドルウェア: フォーム送信と同じ Content-Type（urlencoded / multipart / text/plain、
  //    および Content-Type なし）の非 GET リクエストだけ Origin を検証する。JSON は検証しない
  // 3. JSON API は zValidator("json") で Content-Type が JSON 以外を 400 にする
  //    （他サイトから JSON を送るには CORS のプリフライトが必要で、CORS は許可していない）
  // API を足すときは、JSON で受けるか、フォームで受けるならこの csrf の対象になることを確認する。
  app.use("/api/admin/*", csrf({ origin: env.ADMIN_ORIGIN }));
  app.use("/api/*", bodyLimit({ maxSize: 64 * 1024 }));

  const secureCookie = env.NODE_ENV === "production";

  // 管理 API は、ログイン不要と明示したものを除いてすべてログインを必須にする（新しい API で書き忘れても安全側に倒れる）
  const requireAdmin = createRequireAdmin(db, { secureCookie });
  app.use("/api/admin/*", (c, next) => (ADMIN_PUBLIC_PATHS.has(c.req.path) ? next() : requireAdmin(c, next)));

  const routes = app
    .get("/api/health", (c) => c.json({ ok: true }))
    .route("/api/admin", createAdminAuthRoutes(db, { secureCookie }))
    .route("/api/admin", createAdminShopRoutes(db))
    .route("/api/admin", createAdminMasterRoutes(db))
    .route("/api/public", createPublicRoutes(db));

  return routes;
}

export type AppType = ReturnType<typeof createApp>;
