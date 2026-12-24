/**
 * 全店舗の search_text を作り直す。
 * 正規化のルール（@kamata/shared の normalizeForSearch / buildShopSearchText）を変えたときに実行する。
 *   pnpm db:reindex-search
 */
import { createDb } from "../src/db/client.js";
import { rebuildShopSearchText } from "../src/db/search-text.js";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL が設定されていません");

const { db, pool } = createDb(url);
const count = await db.transaction((tx) => rebuildShopSearchText(tx));
await pool.end();
console.log(`検索用の文字列を作り直しました（${count} 件）`);
