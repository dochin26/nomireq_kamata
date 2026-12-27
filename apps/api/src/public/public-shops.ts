/**
 * 公開サイト向けの読み取り（ログイン不要）。
 * - 公開中（status = published）の店舗だけを返す。下書きは返さない
 * - 管理用の項目（search_text・更新日時など）は返さない。初公開日時も返さない（訪問したその日に公開すると、
 *   時刻から訪問日時が分かってしまうため。新着の並び替えはサーバー側で行う）。google_place_id は店舗詳細でだけ返す（地図で Google の店舗情報を出すため。Google の公開情報の ID）
 * - エリア・ジャンルは「表示中」か「公開中の店舗が使っている」ものを返す
 *   （非表示は管理画面の選択肢だけに効き、公開中の店舗が使っている間は公開サイトに出す。docs/spec.md）
 */
import { PAYMENT_METHODS, toSearchTerms, type BudgetRange, type KaraokeModel, type PaymentMethod, type PublicSearch, type SeatType } from "@kamata/shared";
import { and, asc, desc, eq, inArray, isNotNull, like, or, sql, type SQL } from "drizzle-orm";
import type { DbExecutor } from "../db/client.js";
import { areas, genres, shopGenres, shopMenus, shops } from "../db/schema.js";
import { firstImageByShop, listShopImages, type ImageUrls } from "../images/shop-images.js";
import { MASTER_TABLES, type MasterKind, publishedGenreCountInAreaSql, publishedShopCountSql } from "../masters/master-counts.js";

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

/**
 * 指定のエリアで選べるジャンル（並び順）。出すジャンルは /masters と同じで、数はそのエリアの公開中の店舗だけを数える。
 * @returns 公開サイトに出ないエリア（存在しない・非表示で公開中の店舗もない）なら null
 */
export async function listPublicGenresInArea(db: DbExecutor, areaSlug: string): Promise<PublicMaster[] | null> {
  const areaList = await listPublicMasterItems(db, "areas");
  if (!areaList.some((a) => a.slug === areaSlug)) return null;
  const table = MASTER_TABLES.genres;
  return db
    .select({ slug: table.slug, name: table.name, shopCount: publishedGenreCountInAreaSql(areaSlug) })
    .from(table)
    .where(or(eq(table.isActive, true), sql`${publishedShopCountSql("genres")} > 0`))
    .orderBy(asc(table.sortOrder), asc(table.id));
}

/** LIKE の特殊文字（\\・%・_）をエスケープする（「100%」で全件に当たらないように） */
function escapeLike(term: string): string {
  return term.replace(/[\\%_]/g, (c) => `\\${c}`);
}

type ShopFilters = Omit<PublicSearch, "page">;

/**
 * 公開中の店舗の絞り込み条件。異なる条件どうしは AND、同じ条件の中は OR（docs/spec.md の検索仕様）
 */
function publicShopWhere(filters: Partial<ShopFilters>): SQL {
  const conditions: (SQL | undefined)[] = [eq(shops.status, "published")];
  if (filters.area) conditions.push(eq(areas.slug, filters.area));
  if (filters.genres?.length) {
    conditions.push(sql`exists (
      select 1 from ${shopGenres} inner join ${genres} on ${genres.id} = ${shopGenres.genreId}
      where ${shopGenres.shopId} = ${shops.id} and ${inArray(genres.slug, filters.genres)}
    )`);
  }
  if (filters.seats?.length) {
    conditions.push(sql`${shops.seatTypes} && ${sql.param(filters.seats)}::text[]`);
  }
  if (filters.karaoke || filters.models?.length) conditions.push(eq(shops.hasKaraoke, true));
  if (filters.models?.length) {
    // 機種不明の店舗は、どの機種で絞り込んでも含める（その機種が置いてある可能性があるため）
    conditions.push(sql`${shops.karaokeModels} && ${sql.param([...filters.models, "unknown"])}::text[]`);
  }
  // 訪問済みのみ（訪問日の有無だけで判定する。日付そのものは公開しない）
  if (filters.visited) conditions.push(isNotNull(shops.visitedOn));
  // search_text は保存時に normalizeForSearch で正規化してあるので、検索語も同じ関数で正規化して比べる。
  // 空白で区切った語は、すべてを含む店舗だけ（AND）
  for (const term of toSearchTerms(filters.q ?? "")) {
    conditions.push(like(shops.searchText, `%${escapeLike(term)}%`));
  }
  return and(...conditions)!;
}

const summaryColumns = {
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
};

/** 公開中の店舗を、初公開日時の新しい順に取る（filters で絞り込む） */
async function selectPublicShops(
  db: DbExecutor,
  filters: Partial<ShopFilters>,
  page: { limit: number; offset: number },
): Promise<PublicShopSummary[]> {
  const rows = await db
    .select(summaryColumns)
    .from(shops)
    // 公開中の店舗はエリアが必須（CHECK 制約）なので inner join で落ちる店舗はない
    .innerJoin(areas, eq(areas.id, shops.areaId))
    .where(publicShopWhere(filters))
    .orderBy(desc(shops.firstPublishedAt), desc(shops.id))
    .limit(page.limit)
    .offset(page.offset);
  if (rows.length === 0) return [];

  const ids = rows.map((r) => r.id);
  const genreRows = await db
    .select({ shopId: shopGenres.shopId, slug: genres.slug, name: genres.name })
    .from(shopGenres)
    .innerJoin(genres, eq(genres.id, shopGenres.genreId))
    .where(inArray(shopGenres.shopId, ids))
    .orderBy(asc(genres.sortOrder), asc(genres.id));
  const genresByShop = new Map<number, { slug: string; name: string }[]>();
  for (const { shopId, slug, name } of genreRows) {
    genresByShop.set(shopId, [...(genresByShop.get(shopId) ?? []), { slug, name }]);
  }
  const firstImages = await firstImageByShop(db, ids);

  return rows.map((r) => {
    const image = firstImages.get(r.id);
    return {
      id: r.id,
      name: r.name,
      // 公開中の店舗は紹介文・カラオケの有無が必須（CHECK 制約）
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
    };
  });
}

/** 新着の公開店舗（初公開日時の新しい順）。areaSlug を指定するとそのエリアだけ */
export async function listLatestPublicShops(
  db: DbExecutor,
  opts: { limit: number; areaSlug?: string },
): Promise<PublicShopSummary[]> {
  return selectPublicShops(db, { area: opts.areaSlug ?? null }, { limit: opts.limit, offset: 0 });
}

/** 公開中の店舗の検索（初公開日時の新しい順。ページ送り付き） */
export async function searchPublicShops(
  db: DbExecutor,
  search: PublicSearch,
  perPage: number,
): Promise<{ shops: PublicShopSummary[]; total: number; page: number; perPage: number }> {
  const { page, ...filters } = search;
  const [{ total }] = (await db
    .select({ total: sql<number>`count(*)::int` })
    .from(shops)
    .innerJoin(areas, eq(areas.id, shops.areaId))
    .where(publicShopWhere(filters))) as [{ total: number }];
  // 件数より後ろのページは、DB に問い合わせずに空を返す
  const offset = (page - 1) * perPage;
  const list = offset < total ? await selectPublicShops(db, filters, { limit: perPage, offset }) : [];
  return { shops: list, total, page, perPage };
}

export type PublicShopDetail = Omit<PublicShopSummary, "image"> & {
  address: string;
  /** Google の場所の ID（地図に店名などを出すのに使う。なければ緯度経度で出す） */
  googlePlaceId: string | null;
  latitude: number;
  longitude: number;
  businessHours: string | null;
  regularHoliday: string | null;
  /** 決済方法（並びは PAYMENT_METHODS の順。空は未入力） */
  paymentMethods: PaymentMethod[];
  links: { website: string | null; instagram: string | null; x: string | null; tabelog: string | null };
  /** 写真（並び順。なければ空） */
  images: ImageUrls[];
  /** おすすめメニュー（並び順） */
  menus: { name: string; comment: string | null; price: number | null }[];
};

/** 公開中の店舗の詳細。下書き・存在しない店舗は null（公開サイトからは「ない」ものとして扱う） */
export async function getPublicShop(db: DbExecutor, id: number): Promise<PublicShopDetail | null> {
  const [row] = await db
    .select({
      ...summaryColumns,
      address: shops.address,
      googlePlaceId: shops.googlePlaceId,
      latitude: shops.latitude,
      longitude: shops.longitude,
      businessHours: shops.businessHours,
      regularHoliday: shops.regularHoliday,
      paymentMethods: shops.paymentMethods,
      websiteUrl: shops.websiteUrl,
      instagramUrl: shops.instagramUrl,
      xUrl: shops.xUrl,
      tabelogUrl: shops.tabelogUrl,
    })
    .from(shops)
    .innerJoin(areas, eq(areas.id, shops.areaId))
    .where(and(eq(shops.id, id), eq(shops.status, "published")))
    .limit(1);
  if (!row) return null;

  const [genreRows, images, menus] = await Promise.all([
    db
      .select({ slug: genres.slug, name: genres.name })
      .from(shopGenres)
      .innerJoin(genres, eq(genres.id, shopGenres.genreId))
      .where(eq(shopGenres.shopId, id))
      .orderBy(asc(genres.sortOrder), asc(genres.id)),
    listShopImages(db, id),
    db
      .select({ name: shopMenus.name, comment: shopMenus.comment, price: shopMenus.price })
      .from(shopMenus)
      .where(eq(shopMenus.shopId, id))
      .orderBy(asc(shopMenus.sortOrder), asc(shopMenus.id)),
  ]);

  return {
    id: row.id,
    name: row.name,
    // 公開中の店舗は紹介文・住所・緯度経度・カラオケの有無が必須（CHECK 制約）
    introduction: row.introduction!,
    area: { slug: row.areaSlug, name: row.areaName },
    genres: genreRows,
    seatTypes: row.seatTypes,
    hasKaraoke: row.hasKaraoke!,
    karaokeModels: row.karaokeModels,
    budgetLunch: row.budgetLunch,
    budgetDinner: row.budgetDinner,
    visited: row.visitedOn !== null,
    address: row.address!,
    googlePlaceId: row.googlePlaceId,
    latitude: row.latitude!,
    longitude: row.longitude!,
    businessHours: row.businessHours,
    regularHoliday: row.regularHoliday,
    paymentMethods: PAYMENT_METHODS.filter((m) => row.paymentMethods.includes(m)),
    links: { website: row.websiteUrl, instagram: row.instagramUrl, x: row.xUrl, tabelog: row.tabelogUrl },
    images: images.map(({ small, large }) => ({ small, large })),
    menus,
  };
}
