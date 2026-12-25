/**
 * 公開サイト向けの読み取り（ログイン不要）。
 * - 公開中（status = published）の店舗だけを返す。下書きは返さない
 * - 管理用の項目（search_text・google_place_id・更新日時など）は返さない
 * - エリア・ジャンルは「表示中」か「公開中の店舗が使っている」ものを返す
 *   （非表示は管理画面の選択肢だけに効き、公開中の店舗が使っている間は公開サイトに出す。docs/spec.md）
 */
import type { BudgetRange, KaraokeModel, SeatType } from "@kamata/shared";
import { and, asc, desc, eq, inArray, or, sql } from "drizzle-orm";
import type { DbExecutor } from "../db/client.js";
import { areas, genres, shopGenres, shops } from "../db/schema.js";
import { firstImageByShop, type ImageUrls } from "../images/shop-images.js";
import { MASTER_TABLES, type MasterKind, publishedShopCountSql } from "../masters/master-counts.js";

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
  /** 訪問済みか。訪問日は公開しない（管理者がいつどの店にいたかが分かってしまうため。日付は管理画面だけで使う） */
  visited: boolean;
  /** 1 枚目の写真（なければ null） */
  image: ImageUrls | null;
  firstPublishedAt: string;
};

/** 公開サイトに出すエリア・ジャンル（表示中か、公開中の店舗が使っているもの。並び順） */
async function listPublicMasterItems(db: DbExecutor, kind: MasterKind): Promise<PublicMaster[]> {
  const table = MASTER_TABLES[kind];
  const count = publishedShopCountSql(kind);
  return db
    .select({ slug: table.slug, name: table.name, shopCount: count })
    .from(table)
    .where(or(eq(table.isActive, true), sql`${count} > 0`))
    .orderBy(asc(table.sortOrder), asc(table.id));
}

export async function listPublicMasters(db: DbExecutor): Promise<{ areas: PublicMaster[]; genres: PublicMaster[] }> {
  return { areas: await listPublicMasterItems(db, "areas"), genres: await listPublicMasterItems(db, "genres") };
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
      visitedOn: shops.visitedOn, // visited の判定だけに使い、日付は返さない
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

  const firstImages = await firstImageByShop(db, rows.map((r) => r.id));

  return rows.map((r) => {
    const image = firstImages.get(r.id);
    return {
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
    visited: r.visitedOn !== null,
    image: image ? { small: image.small, large: image.large } : null,
    firstPublishedAt: r.firstPublishedAt!.toISOString(),
    };
  });
}
