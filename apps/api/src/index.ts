import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { createApp, hostOf } from "./app.js";
import { createAccessVerifier } from "./auth/cf-access.js";
import { createDb } from "./db/client.js";
import { loadEnv, s3Configured } from "./env.js";
import { renderPublicHtml } from "./public/ogp.js";
import { withNonce } from "./admin-html.js";
import { createGooglePlacesClient } from "./places/google-places.js";
import { createS3Storage } from "./storage/object-storage.js";

const env = loadEnv();
const { db } = createDb(env.DATABASE_URL);
const verifyAccess =
  env.CF_ACCESS_TEAM_DOMAIN && env.CF_ACCESS_AUD
    ? createAccessVerifier(env.CF_ACCESS_TEAM_DOMAIN, env.CF_ACCESS_AUD)
    : undefined;

// 店舗画像の保存先（本番では必須。開発で未設定なら画像の API は 503 を返す）
const storage = s3Configured(env)
  ? createS3Storage({
      endpoint: env.S3_ENDPOINT,
      region: env.S3_REGION,
      bucket: env.S3_BUCKET,
      accessKeyId: env.S3_ACCESS_KEY_ID,
      secretAccessKey: env.S3_SECRET_ACCESS_KEY,
      forcePathStyle: env.S3_FORCE_PATH_STYLE,
    })
  : null;
if (storage && env.NODE_ENV === "development") {
  // 開発用のストレージには、起動時にバケットを用意する（本番のバケットは別途用意する）
  await storage.ensureBucket().catch((e) => console.warn("開発用のバケットを用意できませんでした", e));
}
if (!storage) console.warn("画像の保存先（S3_*）が設定されていないため、画像のアップロードは使えません");

// 管理画面の Google の場所の連携（未設定なら候補の表示と住所の位置の取得は 503）
const places = env.GOOGLE_MAPS_SERVER_KEY ? createGooglePlacesClient(env.GOOGLE_MAPS_SERVER_KEY) : null;
if (!places) console.warn("Google の API キー（GOOGLE_MAPS_SERVER_KEY）が設定されていないため、Google の場所の連携は使えません");

const app = createApp({ db, env, verifyAccess, storage, places });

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
  // 本番では必須（loadEnv で確かめている）
  const publicOrigin = env.PUBLIC_ORIGIN!;
  app.get("*", async (c) => {
    if (["/api/", "/img/", "/assets/", "/admin-assets/"].some((prefix) => c.req.path.startsWith(prefix))) {
      return c.notFound();
    }
    // 管理画面は、CSP の nonce を <script>・<link rel="stylesheet"> に入れて返す（リクエストごとに変わる）
    if (isAdminHost(c.req.header("host"))) return c.html(withNonce(adminHtml, c.get("secureHeadersNonce") ?? ""));
    // 共有したときのプレビュー（OGP）とタイトルを、ページごとに差し込む（店舗詳細は店名・紹介文・写真）
    // 店舗詳細の形の URL なのに公開中の店舗がないときは 404（画面は同じ HTML で「お店が見つかりません」を出す）
    const url = new URL(c.req.url);
    const page = await renderPublicHtml(db, publicHtml, url.pathname + url.search, publicOrigin);
    return c.html(page.html, page.status);
  });
}

serve({ fetch: app.fetch, port: env.PORT }, (info) => {
  console.log(`api listening on http://localhost:${info.port}`);
});
