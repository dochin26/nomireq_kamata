import { zValidator } from "@hono/zod-validator";
import { loginSchema } from "@kamata/shared";
import { eq } from "drizzle-orm";
import { Hono, type Context } from "hono";
import { deleteCookie, setCookie } from "hono/cookie";
import { burnPasswordCheck, verifyPassword } from "../auth/password.js";
import { acquireLoginLocks, isLockedOut, recordLoginAttempt } from "../auth/rate-limit.js";
import { ADMIN_SESSION_COOKIE, type AdminEnv, readSessionToken, sessionCookiePrefix } from "../auth/admin-session.js";
import { createSession, deleteSession, SESSION_TTL_MS } from "../auth/session.js";
import type { Db } from "../db/client.js";
import { admins } from "../db/schema.js";

const LOGIN_FAILED = "メールアドレスまたはパスワードが正しくありません";
const LOCKED_OUT = "ログインの試行回数が上限に達しました。15分ほど時間をおいてから再度お試しください";

/**
 * 管理者のログイン・ログアウト・ログイン中の管理者の取得（/api/admin 配下）。
 * /login と /logout 以外のログイン確認は app.ts で /api/admin 全体にかけている。
 */
export function createAdminAuthRoutes(db: Db, opts: { secureCookie: boolean }) {
  const prefix = sessionCookiePrefix(opts.secureCookie);

  return new Hono<AdminEnv>()
    .post("/login", zValidator("json", loginSchema, (result, c) => {
      if (!result.success) return c.json({ error: LOGIN_FAILED }, 400);
    }), async (c) => {
      const { email, password } = c.req.valid("json");
      const ip = clientIp(c);

      const result = await db.transaction(async (tx) => {
        await acquireLoginLocks(tx, ip, email);
        if (await isLockedOut(tx, ip, email)) return { kind: "locked" } as const;

        const [admin] = await tx.select().from(admins).where(eq(admins.email, email)).limit(1);
        const ok = admin ? await verifyPassword(admin.passwordHash, password) : (await burnPasswordCheck(password), false);
        await recordLoginAttempt(tx, ip, email, ok);
        return admin && ok ? ({ kind: "ok", admin } as const) : ({ kind: "failed" } as const);
      });

      if (result.kind === "locked") return c.json({ error: LOCKED_OUT }, 429);
      if (result.kind === "failed") return c.json({ error: LOGIN_FAILED }, 401);
      const { admin } = result;

      const { token } = await createSession(db, admin.id);
      await db.update(admins).set({ lastLoginAt: new Date() }).where(eq(admins.id, admin.id));
      setCookie(c, ADMIN_SESSION_COOKIE, token, {
        httpOnly: true,
        secure: opts.secureCookie,
        sameSite: "Strict",
        path: "/",
        maxAge: Math.floor(SESSION_TTL_MS / 1000),
        prefix,
      });
      return c.json({ admin: { id: admin.id, email: admin.email } }, 200);
    })
    .post("/logout", async (c) => {
      const token = readSessionToken(c, opts.secureCookie);
      if (token) await deleteSession(db, token);
      deleteCookie(c, ADMIN_SESSION_COOKIE, { path: "/", secure: opts.secureCookie, prefix });
      return c.body(null, 204);
    })
    .get("/me", (c) => c.json({ admin: c.get("admin") }, 200));
}

/** Cloudflare 経由なら CF-Connecting-IP、ローカルでは接続元アドレス */
function clientIp(c: Context): string {
  const cf = c.req.header("cf-connecting-ip");
  if (cf) return cf;
  const incoming = (c.env as { incoming?: { socket?: { remoteAddress?: string } } } | undefined)?.incoming;
  return incoming?.socket?.remoteAddress ?? "unknown";
}
