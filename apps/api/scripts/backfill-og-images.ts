/**
 * 共有したときのプレビュー用の画像（-og.jpg）がない店舗画像に、大きいサイズから作って足す。
 * プレビュー用の画像を作るようにする前にアップロードした画像のため。何度実行しても、足りない分だけを作る。
 *   pnpm images:backfill-og
 */
import { createDb } from "../src/db/client.js";
import { loadEnv, s3Configured } from "../src/env.js";
import { backfillOgImages } from "../src/images/shop-images.js";
import { createS3Storage } from "../src/storage/object-storage.js";

const env = loadEnv();
if (!s3Configured(env)) throw new Error("画像の保存先（S3_*）が設定されていません");

const { db, pool } = createDb(env.DATABASE_URL);
const storage = createS3Storage({
  endpoint: env.S3_ENDPOINT,
  region: env.S3_REGION,
  bucket: env.S3_BUCKET,
  accessKeyId: env.S3_ACCESS_KEY_ID,
  secretAccessKey: env.S3_SECRET_ACCESS_KEY,
  forcePathStyle: env.S3_FORCE_PATH_STYLE,
});

try {
  const added = await backfillOgImages(db, storage);
  console.log(added > 0 ? `プレビュー用の画像を ${added} 件作りました` : "足りないプレビュー用の画像はありません");
} finally {
  await pool.end();
}
