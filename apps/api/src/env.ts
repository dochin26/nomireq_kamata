import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().default(8787),
  DATABASE_URL: z.string().url(),
  /** 管理画面のオリジン。CSRF の Origin 検証に使う */
  ADMIN_ORIGIN: z.string().url(),
  /** 本番の管理用ホスト名。設定時はこのホスト以外からの /api/admin を拒否する */
  ADMIN_HOST: z.string().optional(),
  /** 設定時は Cloudflare Access の JWT を検証する */
  CF_ACCESS_TEAM_DOMAIN: z.string().optional(),
  CF_ACCESS_AUD: z.string().optional(),
  /** ビルド済み SPA の置き場所（本番のみ使用）。未指定なら apps/web/dist */
  WEB_DIST_DIR: z.string().optional(),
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
  }
  return env;
}
