import { type ShopInput, shopInputSchema } from "@kamata/shared";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { ADMIN_PUBLIC_PATHS, createApp } from "../src/app.js";
import { hashPassword } from "../src/auth/password.js";
import { createDb } from "../src/db/client.js";
import { admins, areas, genres, shops } from "../src/db/schema.js";
import { seedMasters } from "../src/db/seed.js";
import { loadEnv } from "../src/env.js";
import { TEST_DATABASE_URL } from "./global-setup.js";

const ORIGIN = "http://localhost:5173";
const EMAIL = "owner@example.com";
const PASSWORD = "correct-horse-battery";

const { db, pool } = createDb(TEST_DATABASE_URL);
const app = createApp({ db, env: loadEnv({ DATABASE_URL: TEST_DATABASE_URL, ADMIN_ORIGIN: ORIGIN, NODE_ENV: "test" }) });

let passwordHash: string;
let cookie: string;

beforeEach(async () => {
  await db.execute(sql`truncate table
    shop_genres, shop_images, shop_menus, shops, genres, areas, login_attempts, sessions, admins
    restart identity cascade`);
  await seedMasters(db);
  passwordHash ??= await hashPassword(PASSWORD);
  await db.insert(admins).values({ email: EMAIL, passwordHash });
  const res = await app.request("/api/admin/login", {
    method: "POST",
    headers: { "content-type": "application/json", origin: ORIGIN },
    body: JSON.stringify({ email: EMAIL, password: PASSWORD }),
  });
  cookie = (res.headers.get("set-cookie") ?? "").split(";")[0]!;
});

afterAll(async () => {
  await pool.end();
});

function call(method: string, path: string, body?: unknown, withCookie = true) {
  return app.request(`/api/admin${path}`, {
    method,
    headers: {
      origin: ORIGIN,
      ...(withCookie ? { cookie } : {}),
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function idOf(table: typeof areas | typeof genres, slug: string) {
  const [row] = await db.select({ id: table.id }).from(table).where(eq(table.slug, slug));
  return row!.id;
}

/** 公開に必要な項目がそろった入力 */
async function publishable(overrides: Partial<ShopInput> = {}): Promise<ShopInput> {
  return {
    name: "蒲田ﾗｰﾒﾝ",
    introduction: "ＪＯＹＳＯＵＮＤあり",
    address: "東京都大田区蒲田5丁目",
    areaId: await idOf(areas, "higashiguchi"),
    latitude: 35.5626,
    longitude: 139.7161,
    hasKaraoke: true,
    karaokeModels: ["joysound"],
    genreIds: [await idOf(genres, "snack"), await idOf(genres, "chinese")],
    menus: [{ name: "羽根つき餃子", price: 400 }, { name: "ハイボール" }],
    status: "published",
    ...overrides,
  };
}

/** 更新: 今の更新日時を取得し、省略した項目を空にした全項目と一緒に送る（画面の保存と同じ形） */
async function put(id: number, input: ShopInput) {
  const current = await (await call("GET", `/shops/${id}`)).json();
  return call("PUT", `/shops/${id}`, {
    ...shopInputSchema.parse(input),
    expectedUpdatedAt: current.shop.updatedAt,
  });
}

async function searchTextOf(id: number) {
  const [row] = await db.select({ searchText: shops.searchText }).from(shops).where(eq(shops.id, id));
  return row!.searchText;
}

describe("認証", () => {
  it("/api/admin 配下のルートは、ログイン不要と明示したもの以外すべて未ログインで 401", async () => {
    const adminRoutes = app.routes.filter(
      (r) => r.path.startsWith("/api/admin/") && r.method !== "ALL" && !ADMIN_PUBLIC_PATHS.has(r.path),
    );
    // ルートが増えたらここに現れる（店舗 API・選択肢・ログイン中の管理者）
    expect(adminRoutes.length).toBeGreaterThanOrEqual(7);
    for (const r of adminRoutes) {
      const path = r.path.replace(/:[a-zA-Z]+/g, "1");
      const res = await app.request(path, {
        method: r.method,
        headers: { origin: ORIGIN, "content-type": "application/json" },
        body: r.method === "GET" || r.method === "HEAD" ? undefined : "{}",
      });
      expect(res.status, `${r.method} ${r.path}`).toBe(401);
    }
  });

  it("ログイン不要と明示しているのはログインとログアウトだけ", () => {
    expect([...ADMIN_PUBLIC_PATHS].sort()).toEqual(["/api/admin/login", "/api/admin/logout"]);
  });

  it("ログインしていなければ、どの店舗 API も 401", async () => {
    for (const [method, path] of [
      ["GET", "/shops"],
      ["GET", "/shops/1"],
      ["POST", "/shops"],
      ["PUT", "/shops/1"],
      ["DELETE", "/shops/1"],
      ["GET", "/masters"],
    ] as const) {
      const res = await call(method, path, method === "POST" || method === "PUT" ? { name: "店" } : undefined, false);
      expect(res.status, `${method} ${path}`).toBe(401);
    }
  });
});

describe("登録", () => {
  it("下書きは店名だけで登録でき、初公開日時は入らない", async () => {
    const res = await call("POST", "/shops", { name: "気になる店" });
    expect(res.status).toBe(201);
    const { shop } = await res.json();
    expect(shop).toMatchObject({ name: "気になる店", status: "draft", firstPublishedAt: null, genreIds: [], menus: [] });
    expect(await searchTextOf(shop.id)).toBe("気になる店");
  });

  it("公開する店舗を登録すると初公開日時が入り、search_text がエリア・ジャンル・メニューを含めて作られる", async () => {
    const res = await call("POST", "/shops", await publishable());
    expect(res.status).toBe(201);
    const { shop } = await res.json();
    expect(shop.status).toBe("published");
    expect(shop.firstPublishedAt).not.toBeNull();
    expect(shop.name).toBe("蒲田ﾗｰﾒﾝ"); // 表示用の値は入力のまま
    expect(shop.menus).toEqual([
      { name: "羽根つき餃子", comment: null, price: 400 },
      { name: "ハイボール", comment: null, price: null },
    ]);
    // ジャンルは並び順（中華 → スナック）で返す
    expect(shop.genreIds).toEqual([await idOf(genres, "chinese"), await idOf(genres, "snack")]);
    expect(await searchTextOf(shop.id)).toBe("蒲田らーめん joysoundあり 東口 中華 すなっく 羽根つき餃子 はいぼーる");
  });

  it("公開時の必須項目が欠けていれば、項目ごとのエラーを返す", async () => {
    const res = await call("POST", "/shops", { name: "店", status: "published" });
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toBe("入力内容を確認してください");
    expect(Object.keys(body.fieldErrors).sort()).toEqual(["address", "areaId", "hasKaraoke", "introduction", "latitude"]);
  });

  it("存在しないエリア・ジャンルは、項目ごとのエラーになる", async () => {
    const res = await call("POST", "/shops", { name: "店", areaId: 9999, genreIds: [9999] });
    expect(res.status).toBe(400);
    const { fieldErrors } = await res.json();
    expect(fieldErrors).toEqual({
      areaId: ["選択したエリアが見つかりません"],
      genreIds: ["選択したジャンルが見つかりません"],
    });
  });

  it("非表示のエリア・ジャンルは新しく選べない", async () => {
    await db.update(areas).set({ isActive: false }).where(eq(areas.slug, "nishiguchi"));
    await db.update(genres).set({ isActive: false }).where(eq(genres.slug, "bar"));
    const res = await call("POST", "/shops", {
      name: "店",
      areaId: await idOf(areas, "nishiguchi"),
      genreIds: [await idOf(genres, "bar")],
    });
    expect(res.status).toBe(400);
    const { fieldErrors } = await res.json();
    expect(fieldErrors).toEqual({
      areaId: ["「西口」は非表示のため選べません"],
      genreIds: ["「バー」は非表示のため選べません"],
    });
  });

  it("同じ Google の場所は 2 つの店舗に登録できない", async () => {
    expect((await call("POST", "/shops", { name: "店1", googlePlaceId: "place-1" })).status).toBe(201);
    const res = await call("POST", "/shops", { name: "店2", googlePlaceId: "place-1" });
    expect(res.status).toBe(400);
    expect((await res.json()).fieldErrors).toEqual({ googlePlaceId: ["この場所は別の店舗で登録済みです"] });
  });

  it("カラオケの機種・席タイプ・決済方法の重複は除いて保存する", async () => {
    const res = await call("POST", "/shops", {
      name: "店",
      hasKaraoke: true,
      karaokeModels: ["dam", "dam", "joysound"],
      seatTypes: ["counter", "counter"],
      paymentMethods: ["paypay", "cash", "paypay"],
    });
    expect(res.status).toBe(201);
    const { shop } = await res.json();
    expect(shop.karaokeModels).toEqual(["dam", "joysound"]);
    expect(shop.seatTypes).toEqual(["counter"]);
    expect(shop.paymentMethods).toEqual(["paypay", "cash"]);
  });

  it("決済方法は省略すると空（未入力）、知らない値は項目ごとのエラー", async () => {
    expect((await (await call("POST", "/shops", { name: "店" })).json()).shop.paymentMethods).toEqual([]);
    const res = await call("POST", "/shops", { name: "店", paymentMethods: ["bitcoin"] });
    expect(res.status).toBe(400);
    expect(Object.keys((await res.json()).fieldErrors)).toContain("paymentMethods.0");
  });
});

describe("更新", () => {
  it("ジャンルとメニューは送った内容で入れ替わり、search_text も作り直される", async () => {
    const { shop } = await (await call("POST", "/shops", await publishable())).json();
    const res = await put(
      shop.id,
      await publishable({ genreIds: [await idOf(genres, "ramen")], menus: [{ name: "醤油ラーメン", comment: "あっさり" }] }),
    );
    expect(res.status).toBe(200);
    const { shop: updated } = await res.json();
    expect(updated.genreIds).toEqual([await idOf(genres, "ramen")]);
    expect(updated.menus).toEqual([{ name: "醤油ラーメン", comment: "あっさり", price: null }]);
    expect(await searchTextOf(shop.id)).toBe("蒲田らーめん joysoundあり 東口 らーめん 醤油らーめん");
  });

  it("初公開日時は、非公開に戻して再公開しても変わらない", async () => {
    const { shop } = await (await call("POST", "/shops", await publishable())).json();
    const first = shop.firstPublishedAt;

    const draft = await (await put(shop.id, await publishable({ status: "draft" }))).json();
    expect(draft.shop).toMatchObject({ status: "draft", firstPublishedAt: first });

    const again = await (await put(shop.id, await publishable())).json();
    expect(again.shop).toMatchObject({ status: "published", firstPublishedAt: first });
  });

  it("下書きを初めて公開したときに初公開日時が入る", async () => {
    const { shop } = await (await call("POST", "/shops", { name: "店" })).json();
    expect(shop.firstPublishedAt).toBeNull();
    const { shop: published } = await (await put(shop.id, await publishable())).json();
    expect(published.firstPublishedAt).not.toBeNull();
  });

  it("既に選ばれているエリア・ジャンルは、非表示にした後も残せる", async () => {
    const input = await publishable();
    const { shop } = await (await call("POST", "/shops", input)).json();
    await db.update(areas).set({ isActive: false }).where(eq(areas.slug, "higashiguchi"));
    await db.update(genres).set({ isActive: false }).where(eq(genres.slug, "snack"));

    const res = await put(shop.id, { ...input, name: "名前を変えた店" });
    expect(res.status).toBe(200);
    expect((await res.json()).shop).toMatchObject({ name: "名前を変えた店", areaId: input.areaId });
  });

  it("存在しない店舗は 404", async () => {
    const body = { ...shopInputSchema.parse({ name: "店" }), expectedUpdatedAt: new Date().toISOString() };
    expect((await call("PUT", "/shops/9999", body)).status).toBe(404);
    expect((await call("PUT", "/shops/abc", body)).status).toBe(404);
  });

  it("送り忘れた項目は、黙って空にせず 400 にする", async () => {
    const { shop } = await (await call("POST", "/shops", await publishable())).json();
    const { websiteUrl: _w, ...withoutWebsite } = shopInputSchema.parse(await publishable());
    const res = await call("PUT", `/shops/${shop.id}`, { ...withoutWebsite, expectedUpdatedAt: shop.updatedAt });
    expect(res.status).toBe(400);
    expect((await res.json()).fieldErrors).toEqual({
      websiteUrl: ["この項目を送ってください（更新では全項目が必要です）"],
    });
  });

  it("編集を始めた後に別の画面で更新されていたら 409 にし、上書きしない", async () => {
    const { shop } = await (await call("POST", "/shops", await publishable())).json();
    const startedAt = shop.updatedAt; // 画面 A で編集を始める

    // 画面 B で先に保存する
    expect((await put(shop.id, await publishable({ name: "画面 B の変更" }))).status).toBe(200);

    // 画面 A が古い更新日時のまま保存する
    const res = await call("PUT", `/shops/${shop.id}`, {
      ...shopInputSchema.parse(await publishable({ name: "画面 A の変更" })),
      expectedUpdatedAt: startedAt,
    });
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe("ほかの画面で更新されています。再読み込みしてから編集してください");
    expect((await (await call("GET", `/shops/${shop.id}`)).json()).shop.name).toBe("画面 B の変更");
  });
});

describe("一覧・取得・削除", () => {
  it("一覧には下書きも含め、更新日時の新しい順に並ぶ", async () => {
    const a = (await (await call("POST", "/shops", { name: "下書きの店" })).json()).shop;
    const b = (await (await call("POST", "/shops", await publishable({ name: "公開の店" }))).json()).shop;
    await put(a.id, { name: "下書きの店（更新）" });

    const { shops: list } = await (await call("GET", "/shops")).json();
    expect(list.map((s: { id: number }) => s.id)).toEqual([a.id, b.id]);
    expect(list[0]).toMatchObject({ name: "下書きの店（更新）", status: "draft", areaName: null });
    expect(list[1]).toMatchObject({ name: "公開の店", status: "published", areaName: "東口" });
  });

  it("1 件を取得でき、存在しなければ 404", async () => {
    const { shop } = await (await call("POST", "/shops", await publishable())).json();
    const res = await call("GET", `/shops/${shop.id}`);
    expect(res.status).toBe(200);
    expect((await res.json()).shop).toEqual(shop);
    expect((await call("GET", "/shops/9999")).status).toBe(404);
  });

  it("削除でき、削除済み・存在しない店舗は 404", async () => {
    const { shop } = await (await call("POST", "/shops", await publishable())).json();
    expect((await call("DELETE", `/shops/${shop.id}`)).status).toBe(204);
    expect((await call("GET", `/shops/${shop.id}`)).status).toBe(404);
    expect((await call("DELETE", `/shops/${shop.id}`)).status).toBe(404);
  });
});

describe("選択肢", () => {
  it("エリア・ジャンルを並び順で、非表示の項目も含めて返す", async () => {
    await db.update(genres).set({ isActive: false }).where(eq(genres.slug, "bar"));
    const res = await call("GET", "/masters");
    expect(res.status).toBe(200);
    const { areas: areaList, genres: genreList } = await res.json();
    expect(areaList.map((a: { name: string }) => a.name)).toEqual(["東口", "西口", "京急蒲田", "蓮沼・矢口"]);
    expect(genreList).toHaveLength(15);
    expect(genreList.find((g: { name: string }) => g.name === "バー").isActive).toBe(false);
  });
});
