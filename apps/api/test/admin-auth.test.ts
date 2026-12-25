import { sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { upsertAdmin } from "../src/auth/admin-account.js";
import { hashPassword } from "../src/auth/password.js";
import { createDb } from "../src/db/client.js";
import { admins } from "../src/db/schema.js";
import { loadEnv, type Env } from "../src/env.js";
import { TEST_DATABASE_URL } from "./global-setup.js";

const DATABASE_URL = TEST_DATABASE_URL;
const ORIGIN = "http://localhost:5173";
const EMAIL = "owner@example.com";
const PASSWORD = "correct-horse-battery";

const { db, pool } = createDb(DATABASE_URL);
const baseEnv: Env = loadEnv({ DATABASE_URL, ADMIN_ORIGIN: ORIGIN, NODE_ENV: "test" });

let passwordHash: string;

beforeEach(async () => {
  await db.execute(sql`truncate table login_attempts, sessions, admins restart identity cascade`);
  passwordHash ??= await hashPassword(PASSWORD);
  await db.insert(admins).values({ email: EMAIL, passwordHash });
});

afterAll(async () => {
  await pool.end();
});

function login(app: ReturnType<typeof createApp>, body: unknown, ip = "203.0.113.1") {
  return app.request("/api/admin/login", {
    method: "POST",
    headers: { "content-type": "application/json", origin: ORIGIN, "cf-connecting-ip": ip },
    body: JSON.stringify(body),
  });
}

function sessionCookie(res: Response): string {
  const setCookie = res.headers.get("set-cookie") ?? "";
  return setCookie.split(";")[0]!;
}

describe("管理者ログイン", () => {
  const app = createApp({ db, env: baseEnv });

  it("正しい認証情報でログインでき、/me で管理者を取得できる", async () => {
    const res = await login(app, { email: EMAIL, password: PASSWORD });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ admin: { id: 1, email: EMAIL } });

    const setCookie = res.headers.get("set-cookie")!;
    expect(setCookie).toMatch(/HttpOnly/i);
    expect(setCookie).toMatch(/SameSite=Strict/i);

    const me = await app.request("/api/admin/me", { headers: { cookie: sessionCookie(res) } });
    expect(me.status).toBe(200);
    expect(await me.json()).toEqual({ admin: { id: 1, email: EMAIL } });
  });

  it("メールアドレスは大文字小文字・前後の空白を無視する", async () => {
    const res = await login(app, { email: "  Owner@Example.com ", password: PASSWORD });
    expect(res.status).toBe(200);
  });

  it("パスワード誤りと存在しないメールで同じエラーを返す", async () => {
    const wrongPassword = await login(app, { email: EMAIL, password: "nope" });
    const unknownEmail = await login(app, { email: "who@example.com", password: PASSWORD });
    expect(wrongPassword.status).toBe(401);
    expect(unknownEmail.status).toBe(401);
    expect(await wrongPassword.json()).toEqual(await unknownEmail.json());
    expect(wrongPassword.headers.get("set-cookie")).toBeNull();
  });

  it("未ログインの /me は 401", async () => {
    const res = await app.request("/api/admin/me");
    expect(res.status).toBe(401);
  });

  it("ログアウトするとセッションが無効になる", async () => {
    const cookie = sessionCookie(await login(app, { email: EMAIL, password: PASSWORD }));
    const out = await app.request("/api/admin/logout", {
      method: "POST",
      headers: { cookie, origin: ORIGIN },
    });
    expect(out.status).toBe(204);
    const me = await app.request("/api/admin/me", { headers: { cookie } });
    expect(me.status).toBe(401);
  });

  it("同一IPで5回失敗すると、正しいパスワードでも 429 になる", async () => {
    for (let i = 0; i < 5; i++) {
      expect((await login(app, { email: EMAIL, password: "wrong" })).status).toBe(401);
    }
    expect((await login(app, { email: EMAIL, password: PASSWORD })).status).toBe(429);
  });

  it("同一メールで5回失敗すると、別IPからでも 429 になる", async () => {
    for (let i = 0; i < 5; i++) {
      await login(app, { email: EMAIL, password: "wrong" }, `198.51.100.${i}`);
    }
    expect((await login(app, { email: EMAIL, password: PASSWORD }, "192.0.2.9")).status).toBe(429);
  });

  it("ログインに成功すると失敗回数がリセットされる", async () => {
    for (let i = 0; i < 4; i++) await login(app, { email: EMAIL, password: "wrong" });
    expect((await login(app, { email: EMAIL, password: PASSWORD })).status).toBe(200);
    for (let i = 0; i < 4; i++) await login(app, { email: EMAIL, password: "wrong" });
    expect((await login(app, { email: EMAIL, password: PASSWORD })).status).toBe(200);
  });

  it("同時に大量の誤ったリクエストを送っても、失敗として処理されるのは5回まで", async () => {
    const results = await Promise.all(
      Array.from({ length: 10 }, () => login(app, { email: EMAIL, password: "wrong" })),
    );
    const statuses = results.map((r) => r.status).sort();
    expect(statuses.filter((s) => s === 401)).toHaveLength(5);
    expect(statuses.filter((s) => s === 429)).toHaveLength(5);
  });

  it("パスワードを変更すると既存のセッションが無効になる", async () => {
    const cookie = sessionCookie(await login(app, { email: EMAIL, password: PASSWORD }));
    const { revokedSessions } = await upsertAdmin(db, EMAIL, "another-strong-password");
    expect(revokedSessions).toBe(1);
    expect((await app.request("/api/admin/me", { headers: { cookie } })).status).toBe(401);
    expect((await login(app, { email: EMAIL, password: "another-strong-password" })).status).toBe(200);
  });

  it("他オリジンからのフォーム送信は CSRF として拒否する", async () => {
    const res = await app.request("/api/admin/login", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", origin: "https://evil.example" },
      body: `email=${EMAIL}&password=${PASSWORD}`,
    });
    expect(res.status).toBe(403);
  });

  it("不正な入力は 400", async () => {
    const res = await login(app, { email: "not-an-email", password: "" });
    expect(res.status).toBe(400);
  });
});

describe("環境変数", () => {
  const prod = {
    NODE_ENV: "production",
    DATABASE_URL,
    ADMIN_ORIGIN: "https://kamata-admin.example.com",
    ADMIN_HOST: "kamata-admin.example.com",
    PUBLIC_ORIGIN: "https://kamata.example.com",
    CF_ACCESS_TEAM_DOMAIN: "team.cloudflareaccess.com",
    CF_ACCESS_AUD: "aud",
    S3_ENDPOINT: "https://storage.example.com",
    S3_BUCKET: "images",
    S3_ACCESS_KEY_ID: "key",
    S3_SECRET_ACCESS_KEY: "secret",
  };

  it("本番で必要な設定がそろっていれば起動できる", () => {
    expect(() => loadEnv(prod)).not.toThrow();
  });

  it("本番で ADMIN_HOST がないと起動に失敗する", () => {
    expect(() => loadEnv({ ...prod, ADMIN_HOST: undefined })).toThrow(/ADMIN_HOST/);
  });

  it("本番で PUBLIC_ORIGIN がないと起動に失敗する", () => {
    expect(() => loadEnv({ ...prod, PUBLIC_ORIGIN: undefined })).toThrow(/PUBLIC_ORIGIN/);
  });

  it("本番で画像の保存先（S3）の設定がないと起動に失敗する", () => {
    expect(() => loadEnv({ ...prod, S3_BUCKET: undefined })).toThrow(/画像の保存先/);
    expect(() => loadEnv({ ...prod, S3_SECRET_ACCESS_KEY: undefined })).toThrow(/画像の保存先/);
  });

  it("本番で Cloudflare Access の設定がないと起動に失敗する", () => {
    expect(() => loadEnv({ ...prod, CF_ACCESS_TEAM_DOMAIN: undefined, CF_ACCESS_AUD: undefined })).toThrow(/Access/);
  });
});

describe("本番設定", () => {
  const env: Env = {
    ...baseEnv,
    NODE_ENV: "production",
    ADMIN_HOST: "kamata-admin.example.com",
    ADMIN_ORIGIN: "https://kamata-admin.example.com",
  };
  const app = createApp({ db, env, verifyAccess: async (token) => token === "valid-jwt" });
  const adminHeaders = {
    host: "kamata-admin.example.com",
    origin: "https://kamata-admin.example.com",
    "content-type": "application/json",
  };

  it("Access の JWT がない管理ホストへのリクエストは 403", async () => {
    const res = await app.request("https://kamata-admin.example.com/api/admin/me", { headers: adminHeaders });
    expect(res.status).toBe(403);
  });

  it("CSP: 管理用ホストは Google の地図のため nonce を使う形、公開ホストは地図の iframe（Google）だけを足す", async () => {
    const adminCsp = async () =>
      (await app.request("https://kamata-admin.example.com/api/admin/me", { headers: adminHeaders })).headers;
    const first = await adminCsp();
    const csp = first.get("content-security-policy")!;
    const nonce = /'nonce-([^']+)'/.exec(csp)?.[1];
    expect(nonce).toBeTruthy();
    expect(csp).toContain(`script-src 'nonce-${nonce}' 'strict-dynamic'`);
    expect(csp).toContain(`style-src 'self' 'nonce-${nonce}'`);
    expect(csp).toContain("img-src 'self' data: https://*.googleapis.com");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(first.get("referrer-policy")).toBe("strict-origin-when-cross-origin");
    // nonce はリクエストごとに変わる
    expect((await adminCsp()).get("content-security-policy")).not.toContain(nonce);

    const pub = await app.request("https://kamata.example.com/api/health", { headers: { host: "kamata.example.com" } });
    const pubCsp = pub.headers.get("content-security-policy")!;
    expect(pubCsp).toContain("script-src 'self';");
    expect(pubCsp).toContain("img-src 'self' data:;");
    expect(pubCsp).toContain("frame-src https://www.google.com");
    expect(pubCsp).not.toContain("nonce");
    expect(pub.headers.get("referrer-policy")).toBe("no-referrer");
  });

  it("公開ホストからの管理 API は 404", async () => {
    const res = await app.request("https://kamata.example.com/api/admin/me", {
      headers: { host: "kamata.example.com" },
    });
    expect(res.status).toBe(404);
  });

  it("Cookie は __Host- 接頭辞と Secure 付きで発行される", async () => {
    const res = await app.request("https://kamata-admin.example.com/api/admin/login", {
      method: "POST",
      headers: { ...adminHeaders, "cf-access-jwt-assertion": "valid-jwt" },
      body: JSON.stringify({ email: EMAIL, password: PASSWORD }),
    });
    expect(res.status).toBe(200);
    const setCookie = res.headers.get("set-cookie")!;
    expect(setCookie).toMatch(/^__Host-kamata_admin_session=/);
    expect(setCookie).toMatch(/Secure/);

    const me = await app.request("https://kamata-admin.example.com/api/admin/me", {
      headers: { ...adminHeaders, "cf-access-jwt-assertion": "valid-jwt", cookie: sessionCookie(res) },
    });
    expect(me.status).toBe(200);
  });
});
