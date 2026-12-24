/**
 * 公開サイト向けの読み取り（ログイン不要）。
 * - 公開中（status = published）の店舗だけを返す。下書きは返さない
 * - 管理用の項目（search_text・google_place_id・更新日時など）は返さない
 * - エリア・ジャンルは「表示中」か「公開中の店舗が使っている」ものを返す
 *   （非表示は管理画面の選択肢だけに効き、公開中の店舗が使っている間は公開サイトに出す。docs/spec.md）
 */
import type { BudgetRange, KaraokeModel, SeatType } from "@kamata/shared";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import type { DbExecutor } from "../db/client.js";
import { areas, genres, shopGenres, shops } from "../db/schema.js";
import { listMasterItems } from "../masters/admin-masters.js";

export type PublicMaster = { slug: string; name: string; /** 公開中の店舗の数 */ shopCount: number };

export type PublicShopSummary = {
  id: number;
  name: string;
  introduction: string;
  area: { slug: string; name: string };
  genres: { slug: string; name: string }[];
  seatTypes: SeatType[];
  hasKaraoke: boolean;
  karaokeModels: KaraokeModel[];
  budgetLunch: BudgetRange | null;
  budgetDinner: BudgetRange | null;
  visitedOn: string | null;
  firstPublishedAt: string;
};

export async function listPublicMasters(db: DbExecutor): Promise<{ areas: PublicMaster[]; genres: PublicMaster[] }> {
  const toPublic = (items: Awaited<ReturnType<typeof listMasterItems>>) =>
    items
      .filter((item) => item.isActive || item.publishedShopCount > 0)
      .map((item) => ({ slug: item.slug, name: item.name, shopCount: item.publishedShopCount }));
  return {
    areas: toPublic(await listMasterItems(db, "areas")),
    genres: toPublic(await listMasterItems(db, "genres")),
  };
}

/** 新着の公開店舗（初公開日時の新しい順）。areaSlug を指定するとそのエリアだけ */
export async function listLatestPublicShops(
  db: DbExecutor,
  opts: { limit: number; areaSlug?: string },
): Promise<PublicShopSummary[]> {
  const rows = await db
    .select({
      id: shops.id,
      name: shops.name,
      introduction: shops.introduction,
      areaSlug: areas.slug,
      areaName: areas.name,
      seatTypes: shops.seatTypes,
      hasKaraoke: shops.hasKaraoke,
      karaokeModels: shops.karaokeModels,
      budgetLunch: shops.budgetLunch,
      budgetDinner: shops.budgetDinner,
      visitedOn: shops.visitedOn,
      firstPublishedAt: shops.firstPublishedAt,
    })
    .from(shops)
    // 公開中の店舗はエリアが必須（CHECK 制約）なので inner join で落ちる店舗はない
    .innerJoin(areas, eq(areas.id, shops.areaId))
    .where(and(eq(shops.status, "published"), opts.areaSlug ? eq(areas.slug, opts.areaSlug) : undefined))
    .orderBy(desc(shops.firstPublishedAt), desc(shops.id))
    .limit(opts.limit);
  if (rows.length === 0) return [];

  const genreRows = await db
    .select({ shopId: shopGenres.shopId, slug: genres.slug, name: genres.name })
    .from(shopGenres)
    .innerJoin(genres, eq(genres.id, shopGenres.genreId))
    .where(inArray(shopGenres.shopId, rows.map((r) => r.id)))
    .orderBy(asc(genres.sortOrder), asc(genres.id));
  const genresByShop = new Map<number, { slug: string; name: string }[]>();
  for (const { shopId, slug, name } of genreRows) {
    genresByShop.set(shopId, [...(genresByShop.get(shopId) ?? []), { slug, name }]);
  }

  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    // 公開中の店舗は紹介文・カラオケの有無・初公開日時が必須（CHECK 制約）
    introduction: r.introduction!,
    area: { slug: r.areaSlug, name: r.areaName },
    genres: genresByShop.get(r.id) ?? [],
    seatTypes: r.seatTypes,
    hasKaraoke: r.hasKaraoke!,
    karaokeModels: r.karaokeModels,
    budgetLunch: r.budgetLunch,
    budgetDinner: r.budgetDinner,
    visitedOn: r.visitedOn,
    firstPublishedAt: r.firstPublishedAt!.toISOString(),
  }));
}
