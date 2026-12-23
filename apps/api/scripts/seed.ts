/**
 * エリア・ジャンルの初期データを投入する。何度実行しても重複しない。
 * 管理画面で削除したものは再投入で戻るため、本番では最初に 1 回だけ実行する。
 *   pnpm db:seed
 */
import { createDb } from "../src/db/client.js";
import { seedMasters } from "../src/db/seed.js";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL が設定されていません");

const { db, pool } = createDb(url);
const added = await seedMasters(db);
await pool.end();
console.log(`初期データを投入しました（追加: エリア ${added.areas} 件、ジャンル ${added.genres} 件）`);
