import { eq } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { admins, sessions } from "../db/schema.js";
import { hashPassword } from "./password.js";

/**
 * 管理者を作成する。既存のメールアドレスならパスワードを更新し、
 * 漏えいしたかもしれない既存セッションを同じトランザクションですべて無効にする。
 * @returns 無効にしたセッションの件数
 */
export async function upsertAdmin(db: Db, email: string, password: string): Promise<{ revokedSessions: number }> {
  const passwordHash = await hashPassword(password);
  return db.transaction(async (tx) => {
    const [admin] = await tx
      .insert(admins)
      .values({ email, passwordHash })
      .onConflictDoUpdate({ target: admins.email, set: { passwordHash, updatedAt: new Date() } })
      .returning({ id: admins.id });
    const revoked = await tx.delete(sessions).where(eq(sessions.adminId, admin!.id)).returning({ id: sessions.id });
    return { revokedSessions: revoked.length };
  });
}
