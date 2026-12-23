import { migrate } from "drizzle-orm/node-postgres/migrator";
import { createDb } from "../src/db/client.js";

export const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? "postgres://kamata:kamata@127.0.0.1:5433/kamata_test";

/** テスト開始前に、テスト用 DB を最新のマイグレーションまで進める */
export default async function setup() {
  // テストは開始時に全テーブルを truncate するので、開発用 DB を指していたら止める
  if (!new URL(TEST_DATABASE_URL).pathname.endsWith("_test")) {
    throw new Error("テスト用 DB（名前が _test で終わる DB）を TEST_DATABASE_URL に指定してください");
  }
  const { db, pool } = createDb(TEST_DATABASE_URL);
  try {
    await migrate(db, { migrationsFolder: new URL("../drizzle", import.meta.url).pathname });
  } finally {
    await pool.end();
  }
}
