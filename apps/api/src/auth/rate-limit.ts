import { sql } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { loginAttempts } from "../db/schema.js";

export const MAX_FAILURES = 5;
export const WINDOW_MINUTES = 15;

/**
 * 同一 IP または同一メールで、直近 15 分（かつ最後の成功以降）に 5 回失敗していればロック中とみなす。
 */
export async function isLockedOut(db: Db, ip: string, email: string): Promise<boolean> {
  const result = await db.execute<{ ip_failures: number; email_failures: number }>(sql`
    select
      (select count(*)::int from ${loginAttempts} a
        where a.ip = ${ip} and not a.succeeded
          and a.created_at > now() - make_interval(mins => ${WINDOW_MINUTES})
          and a.created_at > coalesce(
            (select max(s.created_at) from ${loginAttempts} s where s.ip = ${ip} and s.succeeded),
            '-infinity'::timestamptz)
      ) as ip_failures,
      (select count(*)::int from ${loginAttempts} a
        where a.email = ${email} and not a.succeeded
          and a.created_at > now() - make_interval(mins => ${WINDOW_MINUTES})
          and a.created_at > coalesce(
            (select max(s.created_at) from ${loginAttempts} s where s.email = ${email} and s.succeeded),
            '-infinity'::timestamptz)
      ) as email_failures
  `);
  const row = result.rows[0];
  return (row?.ip_failures ?? 0) >= MAX_FAILURES || (row?.email_failures ?? 0) >= MAX_FAILURES;
}

export async function recordLoginAttempt(db: Db, ip: string, email: string, succeeded: boolean): Promise<void> {
  await db.insert(loginAttempts).values({ ip, email, succeeded });
}
