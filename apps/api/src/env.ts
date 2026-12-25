import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().default(8787),
  DATABASE_URL: z.string().url(),
  /** 管理画面のオリジン。CSRF の Origin 検証に使う */
  ADMIN_ORIGIN: z.string().url(),
  /**
   * 公開サイトのオリジン（例: https://kamata.example.com）。本番では必須。
   * 共有したときのプレビュー（OGP）の画像・ページの URL を絶対 URL にするのに使う
   */
  PUBLIC_ORIGIN: z.string().url().optional(),
  /** 本番の管理用ホスト名。設定時はこのホスト以外からの /api/admin を拒否する */
  ADMIN_HOST: z.string().optional(),
  /** 設定時は Cloudflare Access の JWT を検証する */
  CF_ACCESS_TEAM_DOMAIN: z.string().optional(),
  CF_ACCESS_AUD: z.string().optional(),
  /** ビルド済み SPA の置き場所（本番のみ使用）。未指定なら apps/web/dist */
  WEB_DIST_DIR: z.string().optional(),
  /**
   * 店舗画像の保存先（S3 互換のオブジェクトストレージ）。本番では必須。
   * 開発・テストで未設定のときは画像の API が 503 を返す（テストはメモリ上の保存先を使う）
   */
  S3_ENDPOINT: z.string().url().optional(),
  S3_REGION: z.string().default("us-east-1"),
  S3_BUCKET: z.string().optional(),
  S3_ACCESS_KEY_ID: z.string().optional(),
  S3_SECRET_ACCESS_KEY: z.string().optional(),
  /**
   * 管理画面の住所の補完に使う Google の API キー（Places API (New)・Geocoding API）。API サーバーからだけ使い、ブラウザには出さない。
   * 未設定なら候補の表示と住所からの位置の取得は 503（現在地・地図・手入力は使える）
   */
  GOOGLE_MAPS_SERVER_KEY: z.string().min(1).optional(),
  /** バケット名をホスト名ではなくパスに入れる（多くの S3 互換ストレージで必要） */
  S3_FORCE_PATH_STYLE: z
    .enum(["true", "false"])
    .default("true")
    .transform((v) => v === "true"),
});

export type Env = z.infer<typeof envSchema>;

export function loadEnv(source: Record<string, string | undefined> = process.env): Env {
  const env = envSchema.parse(source);
  if (Boolean(env.CF_ACCESS_TEAM_DOMAIN) !== Boolean(env.CF_ACCESS_AUD)) {
    throw new Error("CF_ACCESS_TEAM_DOMAIN と CF_ACCESS_AUD は両方設定してください");
  }
  if (env.NODE_ENV === "production") {
    // どれかが欠けると、管理 API が Access を経由せずに公開ホストから届いてしまう
    if (!env.CF_ACCESS_TEAM_DOMAIN) {
      throw new Error("本番では Cloudflare Access の設定（CF_ACCESS_TEAM_DOMAIN / CF_ACCESS_AUD）が必須です");
    }
    if (!env.ADMIN_HOST) {
      throw new Error("本番では ADMIN_HOST（管理用ホスト名）が必須です");
    }
    if (!env.PUBLIC_ORIGIN) {
      throw new Error("本番では PUBLIC_ORIGIN（公開サイトのオリジン）が必須です");
    }
    if (!s3Configured(env)) {
      throw new Error("本番では画像の保存先（S3_ENDPOINT / S3_BUCKET / S3_ACCESS_KEY_ID / S3_SECRET_ACCESS_KEY）が必須です");
    }
  }
  return env;
}

/** 画像の保存先（S3）の設定がそろっているか */
export function s3Configured(env: Env): env is Env & {
  S3_ENDPOINT: string;
  S3_BUCKET: string;
  S3_ACCESS_KEY_ID: string;
  S3_SECRET_ACCESS_KEY: string;
} {
  return Boolean(env.S3_ENDPOINT && env.S3_BUCKET && env.S3_ACCESS_KEY_ID && env.S3_SECRET_ACCESS_KEY);
}
