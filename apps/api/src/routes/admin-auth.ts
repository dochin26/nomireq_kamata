import { zValidator } from "@hono/zod-validator";
import { eq } from "drizzle-orm";
import { Hono, type Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { createMiddleware } from "hono/factory";
import { z } from "zod";
import { burnPasswordCheck, verifyPassword } from "../auth/password.js";
import { acquireLoginLocks, isLockedOut, recordLoginAttempt } from "../auth/rate-limit.js";
import { createSession, deleteSession, findSessionAdmin, SESSION_TTL_MS, type SessionAdmin } from "../auth/session.js";
import type { Db } from "../db/client.js";
import { admins } from "../db/schema.js";

export type AdminEnv = { Variables: { admin: SessionAdmin } };

const COOKIE_NAME = "kamata_admin_session";

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  password: z.string().min(1).max(256),
});

const LOGIN_FAILED = "メールアドレスまたはパスワードが正しくありません";
const LOCKED_OUT = "ログインの試行回数が上限に達しました。15分ほど時間をおいてから再度お試しください";

export function createAdminAuthRoutes(db: Db, opts: { secureCookie: boolean }) {
  // 本番は __Host- 接頭辞（Secure 必須・Path=/・Domain 指定なし）
  const prefix = opts.secureCookie ? ("host" as const) : undefined;

  const readToken = (c: Context) => getCookie(c, COOKIE_NAME, prefix);

  const requireAdmin = createMiddleware<AdminEnv>(async (c, next) => {
    const token = readToken(c);
    const admin = token ? await findSessionAdmin(db, token) : null;
    if (!admin) return c.json({ error: "ログインが必要です" }, 401);
    c.set("admin", admin);
    await next();
  });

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
      setCookie(c, COOKIE_NAME, token, {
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
      const token = readToken(c);
      if (token) await deleteSession(db, token);
      deleteCookie(c, COOKIE_NAME, { path: "/", secure: opts.secureCookie, prefix });
      return c.body(null, 204);
    })
    .get("/me", requireAdmin, (c) => c.json({ admin: c.get("admin") }, 200));
}

/** Cloudflare 経由なら CF-Connecting-IP、ローカルでは接続元アドレス */
function clientIp(c: Context): string {
  const cf = c.req.header("cf-connecting-ip");
  if (cf) return cf;
  const incoming = (c.env as { incoming?: { socket?: { remoteAddress?: string } } } | undefined)?.incoming;
  return incoming?.socket?.remoteAddress ?? "unknown";
}
