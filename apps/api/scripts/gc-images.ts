/**
 * 削除し損ねた画像ファイル（DB に行がないもの）を探して消す。
 * 画像や店舗の削除では DB の行を先に消すので、ストレージの削除に失敗するとファイルだけが残る。
 *   pnpm images:gc           … 消す対象を表示するだけ
 *   pnpm images:gc --delete  … 実際に消す
 * アップロードの途中のファイルを消さないよう、1 時間より前に保存されたファイルだけを対象にする。
 */
import { createDb } from "../src/db/client.js";
import { loadEnv, s3Configured } from "../src/env.js";
import { findOrphanImageFiles } from "../src/images/shop-images.js";
import { createS3Storage } from "../src/storage/object-storage.js";

const MIN_AGE_MS = 60 * 60 * 1000;
const BATCH = 1000; // S3 の一括削除は 1 回 1000 件まで

const env = loadEnv();
if (!s3Configured(env)) throw new Error("画像の保存先（S3_*）が設定されていません");
const shouldDelete = process.argv.includes("--delete");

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
  const orphans = await findOrphanImageFiles(db, storage, new Date(Date.now() - MIN_AGE_MS));
  for (const key of orphans) console.log(key);
  if (orphans.length === 0) {
    console.log("削除し損ねた画像ファイルはありません");
  } else if (!shouldDelete) {
    console.log(`${orphans.length} 件見つかりました。消すには --delete を付けて実行してください`);
  } else {
    for (let i = 0; i < orphans.length; i += BATCH) await storage.delete(orphans.slice(i, i + BATCH));
    console.log(`${orphans.length} 件を削除しました`);
  }
} finally {
  await pool.end();
}
