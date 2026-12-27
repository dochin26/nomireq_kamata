import { normalizeForSearch, PUBLIC_SEARCH_LIMITS } from "@kamata/shared";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { createDb } from "../src/db/client.js";
import { areas, genres, shopGenres, shopImages, shopMenus, shops } from "../src/db/schema.js";
import { seedMasters } from "../src/db/seed.js";
import { loadEnv } from "../src/env.js";
import { TEST_DATABASE_URL } from "./global-setup.js";

const { db, pool } = createDb(TEST_DATABASE_URL);
const app = createApp({
  db,
  env: loadEnv({ DATABASE_URL: TEST_DATABASE_URL, ADMIN_ORIGIN: "http://localhost:5173", NODE_ENV: "test" }),
});

beforeEach(async () => {
  await db.execute(sql`truncate table shop_genres, shop_images, shop_menus, shops, genres, areas restart identity cascade`);
  await seedMasters(db);
});

afterAll(async () => {
  await pool.end();
});

async function idOf(table: typeof areas | typeof genres, slug: string) {
  const [row] = await db.select({ id: table.id }).from(table).where(eq(table.slug, slug));
  return row!.id;
}

/** 店舗を DB に直接入れる（公開中なら必須項目をそろえる） */
async function insertShop(opts: {
  name: string;
  area?: string;
  genres?: string[];
  published?: boolean;
  firstPublishedAt?: string;
  extra?: Partial<typeof shops.$inferInsert>;
}) {
  const published = opts.published ?? true;
  const [shop] = await db
    .insert(shops)
    .values({
      name: opts.name,
      introduction: `${opts.name}の紹介文`,
      address: "東京都大田区蒲田5丁目",
      areaId: await idOf(areas, opts.area ?? "higashiguchi"),
      latitude: 35.56,
      longitude: 139.71,
      hasKaraoke: false,
      status: published ? "published" : "draft",
      firstPublishedAt: published || opts.firstPublishedAt ? new Date(opts.firstPublishedAt ?? "2026-12-01T00:00:00Z") : null,
      searchText: "検索用の文字列",
      googlePlaceId: `place-${opts.name}`,
      ...opts.extra,
    })
    .returning();
  for (const slug of opts.genres ?? []) {
    await db.insert(shopGenres).values({ shopId: shop!.id, genreId: await idOf(genres, slug) });
  }
  return shop!;
}

const get = (path: string) => app.request(`/api/public${path}`);

describe("新着の店舗（/shops/latest）", () => {
  it("ログインなしで、公開中の店舗だけを初公開日時の新しい順に返す", async () => {
    await insertShop({ name: "古い店", firstPublishedAt: "2026-12-01T00:00:00Z" });
    await insertShop({ name: "新しい店", firstPublishedAt: "2026-12-20T00:00:00Z" });
    await insertShop({ name: "下書きの店", published: false });

    const res = await get("/shops/latest");
    expect(res.status).toBe(200);
    const { shops: list } = await res.json();
    expect(list.map((s: { name: string }) => s.name)).toEqual(["新しい店", "古い店"]);
  });

  it("公開サイトに必要な項目だけを返し、管理用の項目は返さない", async () => {
    await insertShop({
      name: "蒲田酒場",
      genres: ["snack", "chinese"],
      extra: { hasKaraoke: true, karaokeModels: ["dam"], seatTypes: ["counter"], budgetDinner: "2000_3000", visitedOn: "2026-12-10" },
    });
    const [shop] = (await (await get("/shops/latest")).json()).shops;
    expect(shop).toEqual({
      id: expect.any(Number),
      name: "蒲田酒場",
      introduction: "蒲田酒場の紹介文",
      area: { slug: "higashiguchi", name: "東口" },
      // ジャンルは並び順（中華 → スナック）
      genres: [
        { slug: "chinese", name: "中華" },
        { slug: "snack", name: "スナック" },
      ],
      seatTypes: ["counter"],
      hasKaraoke: true,
      karaokeModels: ["dam"],
      budgetLunch: null,
      budgetDinner: "2000_3000",
      visited: true,
      image: null,
    });
    // 初公開日時も返さない（訪問したその日に公開すると、時刻から訪問日時が分かってしまう）
    for (const key of ["searchText", "googlePlaceId", "updatedAt", "createdAt", "status", "visitedOn", "firstPublishedAt"]) {
      expect(shop, key).not.toHaveProperty(key);
    }
  });

  it("訪問日は公開せず、訪問済みかどうかだけを返す（管理者がいつどの店にいたかを出さない）", async () => {
    await insertShop({ name: "訪問済みの店", extra: { visitedOn: "2026-12-10" } });
    await insertShop({ name: "気になる店" });
    const res = await get("/shops/latest");
    const body = await res.text();
    expect(body).not.toContain("2026-12-10");
    const list = JSON.parse(body).shops as { name: string; visited: boolean }[];
    expect(Object.fromEntries(list.map((s) => [s.name, s.visited]))).toEqual({ 訪問済みの店: true, 気になる店: false });
  });

  it("1 枚目の写真（並び順の先頭）の URL を返す", async () => {
    const withImages = await insertShop({ name: "写真のある店", firstPublishedAt: "2026-12-02T00:00:00Z" });
    await insertShop({ name: "写真のない店" });
    const key = (n: number) => `shops/${withImages.id}/0000000${n}-0000-4000-8000-000000000000`;
    await db.insert(shopImages).values([
      { shopId: withImages.id, objectKey: key(1), sortOrder: 20 },
      { shopId: withImages.id, objectKey: key(2), sortOrder: 10 },
    ]);
    const list = (await (await get("/shops/latest")).json()).shops as { name: string; image: unknown }[];
    expect(Object.fromEntries(list.map((s) => [s.name, s.image]))).toEqual({
      写真のある店: { small: `/img/${key(2)}-s.webp`, large: `/img/${key(2)}-l.webp` },
      写真のない店: null,
    });
  });

  it("1 分キャッシュさせる（エラーはキャッシュさせない）", async () => {
    expect((await get("/shops/latest")).headers.get("cache-control")).toBe("public, max-age=60");
    expect((await get("/masters")).headers.get("cache-control")).toBe("public, max-age=60");
    expect((await get("/shops/latest?limit=0")).headers.get("cache-control")).toBeNull();
  });

  it("件数の上限（既定 6 件、最大 24 件）", async () => {
    for (let i = 1; i <= 8; i++) {
      await insertShop({ name: `店${i}`, firstPublishedAt: `2026-12-${String(i).padStart(2, "0")}T00:00:00Z` });
    }
    expect((await (await get("/shops/latest")).json()).shops).toHaveLength(6);
    expect((await (await get("/shops/latest?limit=3")).json()).shops.map((s: { name: string }) => s.name)).toEqual([
      "店8",
      "店7",
      "店6",
    ]);
    expect((await get("/shops/latest?limit=25")).status).toBe(400);
    expect((await get("/shops/latest?limit=0")).status).toBe(400);
  });

  it("エリアの slug で絞り込める", async () => {
    await insertShop({ name: "東口の店", area: "higashiguchi" });
    await insertShop({ name: "西口の店", area: "nishiguchi" });
    const names = (await (await get("/shops/latest?area=nishiguchi")).json()).shops.map((s: { name: string }) => s.name);
    expect(names).toEqual(["西口の店"]);
    expect((await (await get("/shops/latest?area=unknown")).json()).shops).toEqual([]);
  });

  it("非公開に戻して再公開した店舗は、初公開日時の位置のまま並ぶ", async () => {
    const early = await insertShop({ name: "早く公開した店", firstPublishedAt: "2026-12-01T00:00:00Z" });
    await insertShop({ name: "後から公開した店", firstPublishedAt: "2026-12-10T00:00:00Z" });
    await db.update(shops).set({ status: "draft" }).where(eq(shops.id, early.id));
    await db.update(shops).set({ status: "published" }).where(eq(shops.id, early.id));
    const names = (await (await get("/shops/latest")).json()).shops.map((s: { name: string }) => s.name);
    expect(names).toEqual(["後から公開した店", "早く公開した店"]);
  });

  it("公開中の店舗がなければ空", async () => {
    await insertShop({ name: "下書きの店", published: false });
    expect((await (await get("/shops/latest")).json()).shops).toEqual([]);
  });
});

describe("店舗の検索（/shops）", () => {
  const names = async (query: string) => {
    const res = await get(`/shops?${query}`);
    expect(res.status, query).toBe(200);
    return ((await res.json()).shops as { name: string }[]).map((s) => s.name).sort();
  };
  /** 検索用の文字列（保存時に API が作るものと同じく正規化する） */
  const searchText = (text: string) => normalizeForSearch(text);

  it("条件なしなら公開中の店舗をすべて、初公開日時の新しい順に返す（下書きは返さない）", async () => {
    await insertShop({ name: "古い店", firstPublishedAt: "2026-12-01T00:00:00Z" });
    await insertShop({ name: "新しい店", firstPublishedAt: "2026-12-20T00:00:00Z" });
    await insertShop({ name: "下書きの店", published: false });
    const body = await (await get("/shops")).json();
    expect(body.shops.map((s: { name: string }) => s.name)).toEqual(["新しい店", "古い店"]);
    expect(body).toMatchObject({ total: 2, page: 1, perPage: PUBLIC_SEARCH_LIMITS.perPage });
    expect(body.shops[0]).not.toHaveProperty("visitedOn");
  });

  it("エリア・ジャンル・席タイプ: 同じ条件の中は OR、異なる条件どうしは AND", async () => {
    await insertShop({ name: "東口の居酒屋", area: "higashiguchi", genres: ["izakaya"], extra: { seatTypes: ["counter"] } });
    await insertShop({ name: "東口のスナック", area: "higashiguchi", genres: ["snack"], extra: { seatTypes: ["table"] } });
    await insertShop({ name: "東口の中華", area: "higashiguchi", genres: ["chinese"], extra: { seatTypes: ["counter", "table"] } });
    await insertShop({ name: "西口の居酒屋", area: "nishiguchi", genres: ["izakaya", "kushi"], extra: { seatTypes: ["standing"] } });

    expect(await names("area=higashiguchi")).toEqual(["東口のスナック", "東口の中華", "東口の居酒屋"].sort());
    expect(await names("genre=izakaya,snack")).toEqual(["東口のスナック", "東口の居酒屋", "西口の居酒屋"].sort());
    expect(await names("seat=standing,table")).toEqual(["東口のスナック", "東口の中華", "西口の居酒屋"].sort());
    expect(await names("area=higashiguchi&genre=izakaya,snack&seat=table")).toEqual(["東口のスナック"]);
    expect(await names("genre=kushi")).toEqual(["西口の居酒屋"]); // 複数のジャンルを持つ店舗も 1 回だけ
    expect(await names("area=unknown")).toEqual([]);
  });

  it("カラオケ: 「あり」で絞り込め、機種の中は OR。機種不明の店舗はどの機種でも含め、「その他」は「その他」だけ", async () => {
    await insertShop({ name: "カラオケなし", extra: { hasKaraoke: false } });
    await insertShop({ name: "DAM", extra: { hasKaraoke: true, karaokeModels: ["dam"] } });
    await insertShop({ name: "JOYSOUND", extra: { hasKaraoke: true, karaokeModels: ["joysound"] } });
    await insertShop({ name: "その他", extra: { hasKaraoke: true, karaokeModels: ["other"] } });
    await insertShop({ name: "機種不明", extra: { hasKaraoke: true, karaokeModels: ["unknown"] } });

    expect(await names("karaoke=1")).toEqual(["DAM", "JOYSOUND", "その他", "機種不明"].sort());
    expect(await names("model=dam")).toEqual(["DAM", "機種不明"].sort());
    expect(await names("karaoke=1&model=dam,joysound")).toEqual(["DAM", "JOYSOUND", "機種不明"].sort());
    expect(await names("model=other")).toEqual(["その他", "機種不明"].sort());
  });

  it("キーワード: 表記の揺れ（ひらがな / カタカナ、全角 / 半角、大文字 / 小文字）を吸収し、複数の語はすべてを含む店舗だけ", async () => {
    await insertShop({ name: "ラーメン屋", extra: { searchText: searchText("ラーメン屋\n醤油ラーメン\nJOYSOUND で歌える") } });
    await insertShop({ name: "餃子屋", extra: { searchText: searchText("餃子屋\n羽根つき餃子\nハイボール") } });

    expect(await names(`q=${encodeURIComponent("らーめん")}`)).toEqual(["ラーメン屋"]);
    expect(await names(`q=${encodeURIComponent("ﾗｰﾒﾝ")}`)).toEqual(["ラーメン屋"]);
    expect(await names(`q=${encodeURIComponent("ＪＯＹ")}`)).toEqual(["ラーメン屋"]);
    expect(await names(`q=${encodeURIComponent("餃子　ハイボール")}`)).toEqual(["餃子屋"]); // 全角の空白でも区切る
    expect(await names(`q=${encodeURIComponent("餃子 ラーメン")}`)).toEqual([]);
  });

  it("訪問済みのみで絞り込める（ほかの条件とは AND）", async () => {
    await insertShop({ name: "訪問済みの居酒屋", genres: ["izakaya"], extra: { visitedOn: "2026-12-10" } });
    await insertShop({ name: "訪問済みのスナック", genres: ["snack"], extra: { visitedOn: "2026-11-01" } });
    await insertShop({ name: "気になる居酒屋", genres: ["izakaya"] });
    expect(await names("visited=1")).toEqual(["訪問済みのスナック", "訪問済みの居酒屋"].sort());
    expect(await names("visited=1&genre=izakaya")).toEqual(["訪問済みの居酒屋"]);
    expect(await names("")).toHaveLength(3);
    const body = await (await get("/shops?visited=1")).text();
    expect(body).not.toContain("2026-12-10");
  });

  it("キーワードの % や _ は文字として扱う（全件に当たらない）", async () => {
    await insertShop({ name: "100%の店", extra: { searchText: searchText("100%の店") } });
    await insertShop({ name: "ふつうの店", extra: { searchText: searchText("ふつうの店") } });
    expect(await names("q=%25")).toEqual(["100%の店"]);
    expect(await names("q=_")).toEqual([]);
    expect(await names(`q=${encodeURIComponent("\\")}`)).toEqual([]);
  });

  it("ページ送り: 1 ページの件数で区切り、全体の件数を返す", async () => {
    const count = PUBLIC_SEARCH_LIMITS.perPage + 2;
    for (let i = 1; i <= count; i++) {
      await insertShop({ name: `店${i}`, firstPublishedAt: new Date(Date.UTC(2026, 11, i)).toISOString() });
    }
    const page1 = await (await get("/shops")).json();
    const page2 = await (await get("/shops?page=2")).json();
    expect(page1.shops).toHaveLength(PUBLIC_SEARCH_LIMITS.perPage);
    expect(page1.shops[0].name).toBe(`店${count}`);
    expect(page2.shops.map((s: { name: string }) => s.name)).toEqual(["店2", "店1"]);
    expect(page2).toMatchObject({ total: count, page: 2 });
    expect((await (await get("/shops?page=3")).json()).shops).toEqual([]);
  });

  it("不正な条件は 400（キャッシュさせない）", async () => {
    for (const query of ["seat=sofa", "model=unknown", "visited=true", "page=0", "page=abc", `q=${"a".repeat(PUBLIC_SEARCH_LIMITS.keyword + 1)}`]) {
      const res = await get(`/shops?${query}`);
      expect(res.status, query).toBe(400);
      expect(res.headers.get("cache-control"), query).toBeNull();
    }
    expect((await get("/shops")).headers.get("cache-control")).toBe("public, max-age=60");
  });
});

describe("店舗の詳細（/shops/:id）", () => {
  it("公開中の店舗の詳細を返す（写真・メニューは並び順。管理用の項目と訪問日は返さない）", async () => {
    const shop = await insertShop({
      name: "蒲田酒場",
      genres: ["snack", "chinese"],
      extra: {
        hasKaraoke: true,
        karaokeModels: ["unknown"],
        seatTypes: ["counter"],
        budgetDinner: "2000_3000",
        businessHours: "17:00〜24:00",
        paymentMethods: ["paypay", "cash"],
        websiteUrl: "https://example.com/",
        instagramUrl: "https://www.instagram.com/kamata/",
        visitedOn: "2026-12-10",
      },
    });
    const key = (n: number) => `shops/${shop.id}/0000000${n}-0000-4000-8000-000000000000`;
    await db.insert(shopImages).values([
      { shopId: shop.id, objectKey: key(1), sortOrder: 20 },
      { shopId: shop.id, objectKey: key(2), sortOrder: 10 },
    ]);
    await db.insert(shopMenus).values([
      { shopId: shop.id, name: "ハイボール", price: 400, sortOrder: 20 },
      { shopId: shop.id, name: "羽根つき餃子", comment: "名物", price: null, sortOrder: 10 },
    ]);

    const res = await get(`/shops/${shop.id}`);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("public, max-age=60");
    const body = await res.text();
    expect(body).not.toContain("2026-12-10");
    expect(JSON.parse(body).shop).toEqual({
      id: shop.id,
      name: "蒲田酒場",
      introduction: "蒲田酒場の紹介文",
      area: { slug: "higashiguchi", name: "東口" },
      genres: [
        { slug: "chinese", name: "中華" },
        { slug: "snack", name: "スナック" },
      ],
      seatTypes: ["counter"],
      hasKaraoke: true,
      karaokeModels: ["unknown"],
      budgetLunch: null,
      budgetDinner: "2000_3000",
      visited: true,
      address: "東京都大田区蒲田5丁目",
      googlePlaceId: "place-蒲田酒場", // 地図で Google の店舗情報を出すため、詳細でだけ返す
      latitude: 35.56,
      longitude: 139.71,
      businessHours: "17:00〜24:00",
      regularHoliday: null,
      paymentMethods: ["cash", "paypay"], // 並びは現金・クレジット・PayPay の順にそろえる
      links: { website: "https://example.com/", instagram: "https://www.instagram.com/kamata/", x: null, tabelog: null },
      images: [
        { small: `/img/${key(2)}-s.webp`, large: `/img/${key(2)}-l.webp` },
        { small: `/img/${key(1)}-s.webp`, large: `/img/${key(1)}-l.webp` },
      ],
      menus: [
        { name: "羽根つき餃子", comment: "名物", price: null },
        { name: "ハイボール", comment: null, price: 400 },
      ],
    });
  });

  it("地図（Maps Embed API の iframe）の読み込み先だけを CSP で許す", async () => {
    const csp = (await get("/masters")).headers.get("content-security-policy") ?? "";
    expect(csp).toContain("frame-src https://www.google.com");
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
  });

  it("下書き・存在しない店舗・数値でない ID は 404（キャッシュさせない）", async () => {
    const draft = await insertShop({ name: "下書きの店", published: false });
    for (const path of [`/shops/${draft.id}`, "/shops/999999", "/shops/99999999999999999999", "/shops/abc", "/shops/1.5"]) {
      const res = await get(path);
      expect(res.status, path).toBe(404);
      expect(res.headers.get("cache-control"), path).toBeNull();
    }
  });
});

describe("エリア・ジャンル（/masters）", () => {
  it("並び順で、公開中の店舗の数（下書きは数えない）を付けて返す", async () => {
    await insertShop({ name: "公開の店", area: "nishiguchi", genres: ["snack"] });
    await insertShop({ name: "下書きの店", area: "nishiguchi", genres: ["snack"], published: false });
    const { areas: areaList, genres: genreList } = await (await get("/masters")).json();
    expect(areaList.map((a: { name: string }) => a.name)).toEqual(["東口", "西口", "京急蒲田", "蓮沼・矢口"]);
    expect(areaList.find((a: { slug: string }) => a.slug === "nishiguchi")).toEqual({ slug: "nishiguchi", name: "西口", shopCount: 1 });
    expect(genreList.find((g: { slug: string }) => g.slug === "snack").shopCount).toBe(1);
    expect(areaList[0]).not.toHaveProperty("isActive");
  });

  it("エリアごとのジャンル（/areas/:slug/genres）は、そのエリアの公開中の店舗だけを数える", async () => {
    await insertShop({ name: "東口のスナック", area: "higashiguchi", genres: ["snack"] });
    await insertShop({ name: "西口のスナック", area: "nishiguchi", genres: ["snack", "bar"] });
    await insertShop({ name: "東口の下書き", area: "higashiguchi", genres: ["bar"], published: false });
    const res = await get("/areas/higashiguchi/genres");
    expect(res.status).toBe(200);
    const list = (await res.json()).genres as { slug: string; shopCount: number }[];
    const count = (slug: string) => list.find((g) => g.slug === slug)?.shopCount;
    expect([count("snack"), count("bar"), count("ramen")]).toEqual([1, 0, 0]);
    expect(list.map((g) => g.slug)).toEqual((await (await get("/masters")).json()).genres.map((g: { slug: string }) => g.slug));
  });

  it("公開サイトに出ないエリアのジャンルは 404", async () => {
    await db.update(areas).set({ isActive: false }).where(eq(areas.slug, "nishiguchi"));
    expect((await get("/areas/nishiguchi/genres")).status).toBe(404);
    expect((await get("/areas/unknown/genres")).status).toBe(404);
  });

  it("非表示の項目は、公開中の店舗が使っていれば返し、使っていなければ返さない", async () => {
    await db.update(areas).set({ isActive: false }).where(eq(areas.slug, "nishiguchi"));
    await db.update(areas).set({ isActive: false }).where(eq(areas.slug, "keikyu-kamata"));
    await insertShop({ name: "西口の店", area: "nishiguchi" });
    await insertShop({ name: "京急蒲田の下書き", area: "keikyu-kamata", published: false });

    const slugs = (await (await get("/masters")).json()).areas.map((a: { slug: string }) => a.slug);
    expect(slugs).toContain("nishiguchi"); // 公開中の店舗が使っている
    expect(slugs).not.toContain("keikyu-kamata"); // 下書きの店舗しか使っていない
  });
});
