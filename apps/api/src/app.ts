import { IMAGE_LIMITS } from "@kamata/shared";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { csrf } from "hono/csrf";
import { NONCE, secureHeaders } from "hono/secure-headers";
import { type AdminEnv, createRequireAdmin, readSessionToken } from "./auth/admin-session.js";
import type { AccessVerifier } from "./auth/cf-access.js";
import type { Db } from "./db/client.js";
import type { Env } from "./env.js";
import { findImageForDelivery } from "./images/shop-images.js";
import { findSessionAdmin } from "./auth/session.js";
import type { PlacesClient } from "./places/google-places.js";
import type { ObjectStorage } from "./storage/object-storage.js";
import { createAdminAuthRoutes } from "./routes/admin-auth.js";
import { createAdminMasterRoutes } from "./routes/admin-masters.js";
import { createAdminPlaceRoutes } from "./routes/admin-places.js";
import { createAdminShopImageRoutes } from "./routes/admin-shop-images.js";
import { createAdminShopRoutes } from "./routes/admin-shops.js";
import { createPublicRoutes } from "./routes/public.js";

export type AppDeps = {
  db: Db;
  env: Env;
  /** Cloudflare Access の JWT 検証。未指定なら検証しない（ローカル開発・テスト） */
  verifyAccess?: AccessVerifier;
  /** 店舗画像の保存先。未指定なら画像のアップロード・配信は 503 / 404 */
  storage?: ObjectStorage | null;
  /** Google の場所の連携。未指定なら候補の表示と住所の位置の取得は 503 */
  places?: PlacesClient | null;
};

/** 店舗画像のキャッシュの期間（1 日）。URL はアップロードごとに変わるが、削除した写真が長く残らないよう短めにする */
export const IMAGE_CACHE_SECONDS = 24 * 60 * 60;

/** 画像のアップロード（multipart）。ここだけ本文の上限を広げる */
const IMAGE_UPLOAD_PATH = /^\/api\/admin\/shops\/\d+\/images$/;

/** ログインなしで呼べる管理 API。これ以外の /api/admin 配下はすべてログインが必要 */
export const ADMIN_PUBLIC_PATHS: ReadonlySet<string> = new Set(["/api/admin/login", "/api/admin/logout"]);

export function hostOf(hostHeader: string | undefined): string {
  return (hostHeader ?? "").replace(/:\d+$/, "").toLowerCase();
}

export function createApp({ db, env, verifyAccess, storage = null, places = null }: AppDeps) {
  const adminHost = env.ADMIN_HOST?.toLowerCase();
  // 管理 API ではログイン確認のミドルウェアが c.get("admin") を設定する
  const app = new Hono<AdminEnv>();

  // SPA は同一オリジンのスクリプト・スタイル・API だけを使う
  const baseCsp = {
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
  };
  // 公開サイト: 店舗詳細の地図は Google の Maps Embed API（iframe）で出すので、その読み込み先だけを許す
  const publicHeaders = secureHeaders({ contentSecurityPolicy: { ...baseCsp, frameSrc: ["https://www.google.com"] } });
  // 管理画面: 店舗の位置を選ぶ地図に Google の Maps JavaScript API を使う。Google が勧める、リクエストごとの nonce を使う
  // 厳しい CSP にする（nonce を付けたスクリプトと、そこから読み込まれたものだけを動かす。'strict-dynamic'）。
  // HTML の <script>・<link rel="stylesheet"> には index.ts で同じ nonce を入れる。
  // 'unsafe-eval'・blob: と Google の画像・通信・フォントの読み込み先は Google の案内のとおり（管理用ホストだけ）。
  // https: は 'strict-dynamic' を知らない古いブラウザ向けの予備で、対応するブラウザでは無視される
  const adminHeaders = secureHeaders({
    contentSecurityPolicy: {
      ...baseCsp,
      scriptSrc: [NONCE, "'strict-dynamic'", "'unsafe-eval'", "https:", "blob:"],
      styleSrc: ["'self'", NONCE, "https://fonts.googleapis.com"],
      imgSrc: ["'self'", "data:", "https://*.googleapis.com", "https://*.gstatic.com", "*.google.com", "*.googleusercontent.com"],
      connectSrc: ["'self'", "https://*.googleapis.com", "*.google.com", "https://*.gstatic.com", "data:", "blob:"],
      fontSrc: ["'self'", "https://fonts.gstatic.com"],
      frameSrc: ["*.google.com"],
      workerSrc: ["blob:"],
    },
    // API キーを管理用ホストのドメインに制限して使うため、Google への通信にはオリジンを送る（公開サイトは no-referrer のまま）
    referrerPolicy: "strict-origin-when-cross-origin",
  });
  app.use("*", (c, next) =>
    (adminHost !== undefined && hostOf(c.req.header("host")) === adminHost ? adminHeaders : publicHeaders)(c, next),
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
  // 本文の上限は 64KB。画像のアップロードだけは 1 枚の上限（10MB）に multipart の余白を足した大きさまで受ける
  const defaultLimit = bodyLimit({ maxSize: 64 * 1024 });
  const imageUploadLimit = bodyLimit({
    maxSize: IMAGE_LIMITS.maxBytes + 1024 * 1024,
    onError: (c) => c.json({ error: `画像は ${IMAGE_LIMITS.maxBytes / 1024 / 1024}MB 以下にしてください` }, 413),
  });
  app.use("/api/*", (c, next) =>
    c.req.method === "POST" && IMAGE_UPLOAD_PATH.test(c.req.path) ? imageUploadLimit(c, next) : defaultLimit(c, next),
  );

  const secureCookie = env.NODE_ENV === "production";

  // 管理 API は、ログイン不要と明示したものを除いてすべてログインを必須にする（新しい API で書き忘れても安全側に倒れる）
  const requireAdmin = createRequireAdmin(db, { secureCookie });
  app.use("/api/admin/*", (c, next) => (ADMIN_PUBLIC_PATHS.has(c.req.path) ? next() : requireAdmin(c, next)));

  // 店舗画像の配信
  // - DB に行がある画像だけを出す（削除し損ねたファイルは出さない）
  // - 公開中の店舗の写真は誰にでも出し、1 日キャッシュさせる（削除した写真も最大 1 日でキャッシュから消える）
  // - 下書きの店舗の写真は、ログイン中の管理者にだけ出す。途中のキャッシュ（CDN）に残らないよう private にする
  //   （管理者かどうかはホスト名ではなくセッションの Cookie で見るので、開発時も本番も同じに動く）
  app.get("/img/*", async (c) => {
    const key = c.req.path.slice("/img/".length);
    if (!storage) return c.notFound();
    const image = await findImageForDelivery(db, key);
    if (!image) return c.notFound();
    if (!image.published) {
      const token = readSessionToken(c, secureCookie);
      if (!token || !(await findSessionAdmin(db, token))) return c.notFound();
    }
    const object = await storage.get(key);
    if (!object) return c.notFound();
    return c.body(object.body as Uint8Array<ArrayBuffer>, 200, {
      "content-type": object.contentType,
      "cache-control": `${image.published ? "public" : "private"}, max-age=${IMAGE_CACHE_SECONDS}`,
    });
  });

  const routes = app
    .get("/api/health", (c) => c.json({ ok: true }))
    .route("/api/admin", createAdminAuthRoutes(db, { secureCookie }))
    .route("/api/admin", createAdminShopRoutes(db, storage))
    .route("/api/admin", createAdminShopImageRoutes(db, storage))
    .route("/api/admin", createAdminMasterRoutes(db))
    .route("/api/admin", createAdminPlaceRoutes(db, places))
    .route("/api/public", createPublicRoutes(db));

  return routes;
}

export type AppType = ReturnType<typeof createApp>;
