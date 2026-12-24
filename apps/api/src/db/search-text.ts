import { buildShopSearchText } from "@kamata/shared";
import { asc, eq, inArray } from "drizzle-orm";
import type { DbExecutor } from "./client.js";
import { areas, genres, shopGenres, shopMenus, shops } from "./schema.js";

/**
 * 店舗の search_text を、保存済みの店名・紹介文・エリア名・ジャンル名・おすすめメニュー名から作り直す。
 * 正規化のルールを変えたとき（全店舗）や、ジャンル名・エリア名を変えたとき（関係する店舗）に使う。
 * 内容の編集ではないので、最終更新日時（updated_at）は変えない。
 * @param shopIds 指定したときはその店舗だけ。省略すると全店舗
 * @returns 作り直した店舗の件数
 */
export async function rebuildShopSearchText(db: DbExecutor, shopIds?: readonly number[]): Promise<number> {
  if (shopIds && shopIds.length === 0) return 0;

  const rows = await db
    .select({ id: shops.id, name: shops.name, introduction: shops.introduction, areaName: areas.name })
    .from(shops)
    .leftJoin(areas, eq(areas.id, shops.areaId))
    .where(shopIds ? inArray(shops.id, [...shopIds]) : undefined)
    // 店舗の行は ID 順に更新する（エリア名とジャンル名の変更が同時に走っても、互いを待たないように）
    .orderBy(asc(shops.id));
  if (rows.length === 0) return 0;
  const ids = rows.map((r) => r.id);

  const genreRows = await db
    .select({ shopId: shopGenres.shopId, name: genres.name })
    .from(shopGenres)
    .innerJoin(genres, eq(genres.id, shopGenres.genreId))
    .where(inArray(shopGenres.shopId, ids))
    .orderBy(asc(genres.sortOrder), asc(genres.id));
  const menuRows = await db
    .select({ shopId: shopMenus.shopId, name: shopMenus.name })
    .from(shopMenus)
    .where(inArray(shopMenus.shopId, ids))
    .orderBy(asc(shopMenus.sortOrder), asc(shopMenus.id));

  const genresByShop = groupNames(genreRows);
  const menusByShop = groupNames(menuRows);

  for (const row of rows) {
    const searchText = buildShopSearchText({
      name: row.name,
      introduction: row.introduction,
      areaName: row.areaName,
      genreNames: genresByShop.get(row.id) ?? [],
      menus: (menusByShop.get(row.id) ?? []).map((name) => ({ name })),
    });
    await db
      .update(shops)
      // updated_at は $onUpdate で自動更新されるので、元の値を入れ直して変えないようにする
      .set({ searchText, updatedAt: shops.updatedAt })
      .where(eq(shops.id, row.id));
  }
  return rows.length;
}

function groupNames(rows: readonly { shopId: number; name: string }[]): Map<number, string[]> {
  const map = new Map<number, string[]>();
  for (const { shopId, name } of rows) {
    const names = map.get(shopId);
    if (names) names.push(name);
    else map.set(shopId, [name]);
  }
  return map;
}
