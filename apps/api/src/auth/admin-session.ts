import type { Context } from "hono";
import { getCookie } from "hono/cookie";
import { createMiddleware } from "hono/factory";
import type { Db } from "../db/client.js";
import { findSessionAdmin, type SessionAdmin } from "./session.js";

/** secureHeadersNonce は CSP の nonce（管理画面の HTML に入れる。secure-headers ミドルウェアが作る） */
export type AdminEnv = { Variables: { admin: SessionAdmin; secureHeadersNonce?: string } };

export const ADMIN_SESSION_COOKIE = "kamata_admin_session";

/** 本番は __Host- 接頭辞（Secure 必須・Path=/・Domain 指定なし） */
export function sessionCookiePrefix(secureCookie: boolean) {
  return secureCookie ? ("host" as const) : undefined;
}

export function readSessionToken(c: Context, secureCookie: boolean): string | undefined {
  return getCookie(c, ADMIN_SESSION_COOKIE, sessionCookiePrefix(secureCookie));
}

/** ログイン中の管理者だけを通すミドルウェア。通したときは c.get("admin") で管理者を取れる */
export function createRequireAdmin(db: Db, opts: { secureCookie: boolean }) {
  return createMiddleware<AdminEnv>(async (c, next) => {
    const token = readSessionToken(c, opts.secureCookie);
    const admin = token ? await findSessionAdmin(db, token) : null;
    if (!admin) return c.json({ error: "ログインが必要です" }, 401);
    c.set("admin", admin);
    await next();
  });
}
