import { migrate } from "drizzle-orm/node-postgres/migrator";
import { createDb } from "../src/db/client.js";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL が設定されていません");

const { db, pool } = createDb(url);
await migrate(db, { migrationsFolder: new URL("../drizzle", import.meta.url).pathname });
await pool.end();
console.log("migrated");
