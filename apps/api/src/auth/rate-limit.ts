import { lt, sql } from "drizzle-orm";
import type { DbExecutor } from "../db/client.js";
import { loginAttempts } from "../db/schema.js";

export const MAX_FAILURES = 5;
export const WINDOW_MINUTES = 15;
/** これより古い試行記録は判定に使わないので削除する */
const RETENTION_MS = 24 * 60 * 60 * 1000;

/**
 * 同じメールアドレス・同じ IP のログイン処理を 1 件ずつ直列にする（トランザクション終了で解放）。
 * 「ロック判定 → パスワード検証 → 記録」の間に同時リクエストが割り込み、
 * 上限を超えて試行できてしまうのを防ぐ。
 * デッドロックを避けるため、必ずメール → IP の順で取得する。
 */
export async function acquireLoginLocks(tx: DbExecutor, ip: string, email: string): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`login:email:${email}`}, 0))`);
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`login:ip:${ip}`}, 0))`);
}

/**
 * 同一 IP または同一メールで、直近 15 分（かつ最後の成功以降）に 5 回失敗していればロック中とみなす。
 */
export async function isLockedOut(tx: DbExecutor, ip: string, email: string): Promise<boolean> {
  const result = await tx.execute<{ ip_failures: number; email_failures: number }>(sql`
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

export async function recordLoginAttempt(tx: DbExecutor, ip: string, email: string, succeeded: boolean): Promise<void> {
  await tx.insert(loginAttempts).values({ ip, email, succeeded });
  await tx.delete(loginAttempts).where(lt(loginAttempts.createdAt, new Date(Date.now() - RETENTION_MS)));
}
