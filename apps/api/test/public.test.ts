import { eq, sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { createDb } from "../src/db/client.js";
import { areas, genres, shopGenres, shopImages, shops } from "../src/db/schema.js";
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
      firstPublishedAt: "2026-12-01T00:00:00.000Z",
    });
    for (const key of ["searchText", "googlePlaceId", "updatedAt", "createdAt", "status", "visitedOn"]) {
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
