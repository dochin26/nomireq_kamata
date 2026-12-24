import { type KaraokeModel, shopInputSchema } from "@kamata/shared";
import { count, eq, sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createDb } from "../src/db/client.js";
import { AREA_SEEDS, GENRE_SEEDS, seedMasters } from "../src/db/seed.js";
import { areas, genres, shopGenres, shopImages, shopMenus, shops } from "../src/db/schema.js";
import { TEST_DATABASE_URL } from "./global-setup.js";

const { db, pool } = createDb(TEST_DATABASE_URL);

beforeEach(async () => {
  await db.execute(
    sql`truncate table shop_genres, shop_images, shop_menus, shops, genres, areas restart identity cascade`,
  );
});

afterAll(async () => {
  await pool.end();
});

/** Postgres のエラーコード（Drizzle がラップしている場合は cause から取る） */
async function pgErrorCode(promise: Promise<unknown>): Promise<string | undefined> {
  try {
    await promise;
    return undefined;
  } catch (e) {
    const err = e as { code?: string; cause?: { code?: string } };
    return err.cause?.code ?? err.code;
  }
}
// ON DELETE RESTRICT で拒否されたときのコード（通常の外部キー違反 23503 とは別）
const RESTRICT_VIOLATION = "23001";
const CHECK_VIOLATION = "23514";

async function countOf(table: typeof areas | typeof genres) {
  const [row] = await db.select({ n: count() }).from(table);
  return row!.n;
}

async function insertShop(overrides: Partial<typeof shops.$inferInsert> = {}) {
  const [area] = await db.select().from(areas).limit(1);
  const [shop] = await db
    .insert(shops)
    .values({ name: "テスト酒場", introduction: "紹介文", address: "東京都大田区蒲田5丁目", areaId: area!.id, ...overrides })
    .returning();
  return shop!;
}

describe("初期データ", () => {
  it("エリア・ジャンルを投入できる", async () => {
    expect(await seedMasters(db)).toEqual({ areas: AREA_SEEDS.length, genres: GENRE_SEEDS.length });
    expect(await countOf(areas)).toBe(4);
    expect(await countOf(genres)).toBe(15);

    const names = (await db.select({ name: areas.name }).from(areas).orderBy(areas.sortOrder)).map((r) => r.name);
    expect(names).toEqual(["東口", "西口", "京急蒲田", "蓮沼・矢口"]);
  });

  it("何度実行しても重複しない", async () => {
    await seedMasters(db);
    expect(await seedMasters(db)).toEqual({ areas: 0, genres: 0 });
    expect(await countOf(areas)).toBe(4);
    expect(await countOf(genres)).toBe(15);
  });

  it("管理画面で変えた名前や並び順は、再投入で上書きされない", async () => {
    await seedMasters(db);
    await db.update(genres).set({ name: "羽根つき餃子", sortOrder: 999 }).where(eq(genres.slug, "gyoza"));
    await seedMasters(db);

    const [gyoza] = await db.select().from(genres).where(eq(genres.slug, "gyoza"));
    expect(gyoza).toMatchObject({ name: "羽根つき餃子", sortOrder: 999 });
    expect(await countOf(genres)).toBe(15);
  });
});

describe("店舗", () => {
  beforeEach(async () => {
    await seedMasters(db);
  });

  it("席タイプを複数持て、既定値は下書き・未訪問になる", async () => {
    const shop = await insertShop({ seatTypes: ["counter", "table"], budgetDinner: "2000_3000" });
    expect(shop).toMatchObject({
      seatTypes: ["counter", "table"],
      budgetDinner: "2000_3000",
      budgetLunch: null,
      status: "draft",
      visitedOn: null,
      publishedAt: null,
    });
  });

  it("店舗を削除すると、ジャンルとの紐付け・画像・メニューも消える", async () => {
    const shop = await insertShop();
    const [genre] = await db.select().from(genres).limit(1);
    await db.insert(shopGenres).values({ shopId: shop.id, genreId: genre!.id });
    await db.insert(shopImages).values({ shopId: shop.id, objectKey: "shops/1/a.webp" });
    await db.insert(shopMenus).values({ shopId: shop.id, name: "羽根つき餃子", price: 400 });

    await db.delete(shops).where(eq(shops.id, shop.id));

    expect(await db.select().from(shopGenres)).toHaveLength(0);
    expect(await db.select().from(shopImages)).toHaveLength(0);
    expect(await db.select().from(shopMenus)).toHaveLength(0);
    expect(await countOf(genres)).toBe(15);
  });

  it("店舗が使っているエリアは削除できない", async () => {
    const shop = await insertShop();
    expect(await pgErrorCode(db.delete(areas).where(eq(areas.id, shop.areaId!)))).toBe(RESTRICT_VIOLATION);
  });

  it("店舗が使っているジャンルは削除できない", async () => {
    const shop = await insertShop();
    const [genre] = await db.select().from(genres).limit(1);
    await db.insert(shopGenres).values({ shopId: shop.id, genreId: genre!.id });
    expect(await pgErrorCode(db.delete(genres).where(eq(genres.id, genre!.id)))).toBe(RESTRICT_VIOLATION);
  });

  it("下書きは店名だけで保存できる", async () => {
    const [shop] = await db.insert(shops).values({ name: "気になる店" }).returning();
    expect(shop).toMatchObject({ name: "気になる店", introduction: null, address: null, areaId: null, status: "draft" });
  });

  it("公開中の店舗は、公開日時・紹介文・住所・エリア・カラオケの有無がすべて必須", async () => {
    const published = { status: "published" as const, publishedAt: new Date(), hasKaraoke: false };
    expect(await pgErrorCode(insertShop({ status: "published", hasKaraoke: false }))).toBe(CHECK_VIOLATION);
    expect(await pgErrorCode(insertShop({ ...published, introduction: null }))).toBe(CHECK_VIOLATION);
    expect(await pgErrorCode(insertShop({ ...published, introduction: "  " }))).toBe(CHECK_VIOLATION);
    expect(await pgErrorCode(insertShop({ ...published, address: "" }))).toBe(CHECK_VIOLATION);
    expect(await pgErrorCode(insertShop({ ...published, areaId: null }))).toBe(CHECK_VIOLATION);
    expect(await pgErrorCode(insertShop({ ...published, hasKaraoke: null }))).toBe(CHECK_VIOLATION);

    const shop = await insertShop(published);
    expect(shop.status).toBe("published");
  });

  describe("カラオケ", () => {
    it("下書きは未確認（NULL）・機種なしが既定値", async () => {
      const shop = await insertShop();
      expect(shop).toMatchObject({ hasKaraoke: null, karaokeModels: [] });
    });

    it("「あり」なら複数の機種を保存できる", async () => {
      const shop = await insertShop({ hasKaraoke: true, karaokeModels: ["dam", "joysound"] });
      expect(shop.karaokeModels).toEqual(["dam", "joysound"]);
    });

    // DB の CHECK 制約と、共有スキーマ（API・フォームの検証）が同じ判定をすることを確かめる
    const cases: { label: string; hasKaraoke: boolean | null; karaokeModels: KaraokeModel[]; ok: boolean }[] = [
      { label: "未確認・機種なし", hasKaraoke: null, karaokeModels: [], ok: true },
      { label: "なし・機種なし", hasKaraoke: false, karaokeModels: [], ok: true },
      { label: "あり・DAM", hasKaraoke: true, karaokeModels: ["dam"], ok: true },
      { label: "あり・DAM と JOYSOUND", hasKaraoke: true, karaokeModels: ["dam", "joysound"], ok: true },
      { label: "あり・機種不明", hasKaraoke: true, karaokeModels: ["unknown"], ok: true },
      { label: "あり・機種なし", hasKaraoke: true, karaokeModels: [], ok: false },
      { label: "なし・DAM", hasKaraoke: false, karaokeModels: ["dam"], ok: false },
      { label: "未確認・DAM", hasKaraoke: null, karaokeModels: ["dam"], ok: false },
      { label: "あり・機種不明と DAM", hasKaraoke: true, karaokeModels: ["unknown", "dam"], ok: false },
    ];
    for (const c of cases) {
      it(`${c.label}: DB と共有スキーマの判定が一致する（${c.ok ? "受け付ける" : "拒否する"}）`, async () => {
        const parsed = shopInputSchema.safeParse({ name: "店", hasKaraoke: c.hasKaraoke, karaokeModels: c.karaokeModels });
        expect(parsed.success).toBe(c.ok);

        const dbError = await pgErrorCode(insertShop({ hasKaraoke: c.hasKaraoke, karaokeModels: c.karaokeModels }));
        expect(dbError).toBe(c.ok ? undefined : CHECK_VIOLATION);
      });
    }
  });

  it("下書きの店舗を、必須項目が欠けたまま公開に切り替えることはできない", async () => {
    const [draft] = await db.insert(shops).values({ name: "気になる店" }).returning();
    const publish = db
      .update(shops)
      .set({ status: "published", publishedAt: new Date() })
      .where(eq(shops.id, draft!.id));
    expect(await pgErrorCode(publish)).toBe(CHECK_VIOLATION);
  });

  it("URL 項目は http(s) のみ受け付ける", async () => {
    for (const column of ["websiteUrl", "instagramUrl", "xUrl", "tabelogUrl"] as const) {
      expect(await pgErrorCode(insertShop({ [column]: "javascript:alert(1)" }))).toBe(CHECK_VIOLATION);
      expect(await pgErrorCode(insertShop({ [column]: "ftp://example.com" }))).toBe(CHECK_VIOLATION);
    }
    const shop = await insertShop({
      websiteUrl: "https://example.com",
      instagramUrl: "https://www.instagram.com/example",
      xUrl: "http://x.com/example",
      tabelogUrl: null,
    });
    expect(shop.websiteUrl).toBe("https://example.com");
  });

  it("緯度と経度は両方そろえる必要があり、範囲外は受け付けない", async () => {
    expect(await pgErrorCode(insertShop({ latitude: 35.56 }))).toBe(CHECK_VIOLATION);
    expect(await pgErrorCode(insertShop({ latitude: 91, longitude: 139.7 }))).toBe(CHECK_VIOLATION);
    const shop = await insertShop({ latitude: 35.5626, longitude: 139.7161 });
    expect(shop).toMatchObject({ latitude: 35.5626, longitude: 139.7161 });
  });

  it("メニューの価格は 0 以上", async () => {
    const shop = await insertShop();
    expect(await pgErrorCode(db.insert(shopMenus).values({ shopId: shop.id, name: "x", price: -1 }))).toBe(
      CHECK_VIOLATION,
    );
  });

  it("訪問日を日付で保存できる", async () => {
    const shop = await insertShop({ visitedOn: "2026-12-20" });
    expect(shop.visitedOn).toBe("2026-12-20");
  });
});
