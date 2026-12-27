/**
 * 管理画面の店舗の一覧・取得・保存・削除。
 * 入力の形式（必須項目・値の一覧・URL など）は共有スキーマ（shopInputSchema）で検証済みの前提で、
 * ここでは DB を見ないと分からない確認（エリア・ジャンルの存在と表示 / 非表示）と、
 * 保存時に API が決める値（初公開日時・検索用の文字列）を扱う。
 */
import { buildShopSearchText, type FieldErrors, type ShopData } from "@kamata/shared";
import { asc, desc, eq, inArray } from "drizzle-orm";
import type { Db, DbExecutor } from "../db/client.js";
import {
  deleteFilesQuietly,
  firstImageByShop,
  listShopImages,
  type ShopImage,
  shopImageKeys,
} from "../images/shop-images.js";
import type { ObjectStorage } from "../storage/object-storage.js";
import { areas, genres, shopGenres, shopMenus, shops } from "../db/schema.js";

/** 一覧に出す項目（当面はページ送りなしで全件を返す。蒲田の店舗数なら数百件の想定） */
export type AdminShopSummary = {
  id: number;
  name: string;
  status: ShopData["status"];
  areaName: string | null;
  visitedOn: string | null;
  firstPublishedAt: string | null;
  updatedAt: string;
  /** 1 枚目の画像（一覧の見分け用）。なければ null */
  image: ShopImage | null;
};

/** 編集画面に渡す項目（入力の形 + API が決める値） */
export type AdminShopDetail = ShopData & {
  id: number;
  /** 画像（並び順。画像は店舗の保存とは別の API で登録・並び替え・削除する） */
  images: ShopImage[];
  firstPublishedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type SaveResult =
  | { kind: "ok"; shop: AdminShopDetail }
  | { kind: "invalid"; fieldErrors: FieldErrors }
  | { kind: "not_found" }
  | { kind: "conflict" };

const UNIQUE_VIOLATION = "23505";

export async function listAdminShops(db: Db): Promise<AdminShopSummary[]> {
  const rows = await db
    .select({
      id: shops.id,
      name: shops.name,
      status: shops.status,
      areaName: areas.name,
      visitedOn: shops.visitedOn,
      firstPublishedAt: shops.firstPublishedAt,
      updatedAt: shops.updatedAt,
    })
    .from(shops)
    .leftJoin(areas, eq(areas.id, shops.areaId))
    .orderBy(desc(shops.updatedAt), desc(shops.id));
  const firstImages = await firstImageByShop(db, rows.map((r) => r.id));
  return rows.map((r) => ({
    ...r,
    firstPublishedAt: r.firstPublishedAt?.toISOString() ?? null,
    updatedAt: r.updatedAt.toISOString(),
    image: firstImages.get(r.id) ?? null,
  }));
}

export async function getAdminShop(db: DbExecutor, id: number): Promise<AdminShopDetail | null> {
  const [shop] = await db.select().from(shops).where(eq(shops.id, id));
  if (!shop) return null;
  const genreRows = await db
    .select({ id: genres.id })
    .from(shopGenres)
    .innerJoin(genres, eq(genres.id, shopGenres.genreId))
    .where(eq(shopGenres.shopId, id))
    .orderBy(asc(genres.sortOrder), asc(genres.id));
  const menus = await db
    .select({ name: shopMenus.name, comment: shopMenus.comment, price: shopMenus.price })
    .from(shopMenus)
    .where(eq(shopMenus.shopId, id))
    .orderBy(asc(shopMenus.sortOrder), asc(shopMenus.id));

  return {
    id: shop.id,
    name: shop.name,
    introduction: shop.introduction,
    address: shop.address,
    latitude: shop.latitude,
    longitude: shop.longitude,
    googlePlaceId: shop.googlePlaceId,
    areaId: shop.areaId,
    genreIds: genreRows.map((g) => g.id),
    seatTypes: shop.seatTypes,
    hasKaraoke: shop.hasKaraoke,
    karaokeModels: shop.karaokeModels,
    paymentMethods: shop.paymentMethods,
    budgetLunch: shop.budgetLunch,
    budgetDinner: shop.budgetDinner,
    businessHours: shop.businessHours,
    regularHoliday: shop.regularHoliday,
    websiteUrl: shop.websiteUrl,
    instagramUrl: shop.instagramUrl,
    xUrl: shop.xUrl,
    tabelogUrl: shop.tabelogUrl,
    visitedOn: shop.visitedOn,
    status: shop.status,
    menus,
    images: await listShopImages(db, id),
    firstPublishedAt: shop.firstPublishedAt?.toISOString() ?? null,
    createdAt: shop.createdAt.toISOString(),
    updatedAt: shop.updatedAt.toISOString(),
  };
}

/**
 * 店舗を登録（id なし）または更新（id あり）する。
 * - エリア・ジャンルは存在するものだけ。非表示（is_active = false）の項目は、その店舗で既に選ばれている場合だけ残せる
 * - 初公開日時は、初めて公開したときだけ入れる（非公開→再公開では変えない）
 * - 検索用の文字列は保存のたびに作り直す
 * - ジャンルとおすすめメニューは、送られてきた内容で丸ごと入れ替える
 * - 更新では、編集を始めたときの更新日時（expectedUpdatedAt）が DB の値と違えば保存しない（conflict）。
 *   2 つの画面で同じ店舗を編集したときに、後から保存したほうが黙って上書きするのを防ぐ
 */
export async function saveAdminShop(
  db: Db,
  data: ShopData,
  update?: { id: number; expectedUpdatedAt: string },
): Promise<SaveResult> {
  try {
    return await db.transaction(async (tx) => {
      // ロックの順番をマスタの処理とそろえる: エリア・ジャンルの行（ID 順）→ 店舗の行
      await lockMastersForShare(tx, data);
      const existing = update === undefined ? undefined : await loadExisting(tx, update.id);
      if (existing === null) return { kind: "not_found" } as const;
      // updated_at はミリ秒まで比べる（JSON で受け渡す ISO 文字列の精度）
      if (existing && existing.updatedAt.getTime() !== new Date(update!.expectedUpdatedAt).getTime()) {
        return { kind: "conflict" } as const;
      }

      const checked = await checkMasters(tx, data, existing);
      if ("fieldErrors" in checked) return { kind: "invalid", fieldErrors: checked.fieldErrors } as const;

      const firstPublishedAt = existing?.firstPublishedAt ?? (data.status === "published" ? new Date() : null);
      const searchText = buildShopSearchText({
        name: data.name,
        introduction: data.introduction,
        areaName: checked.areaName,
        genreNames: checked.genreNames,
        menus: data.menus,
      });

      const { genreIds, menus, ...columns } = data;
      const values = { ...columns, firstPublishedAt, searchText };
      const shopId =
        existing === undefined
          ? (await tx.insert(shops).values(values).returning({ id: shops.id }))[0]!.id
          : (await tx.update(shops).set(values).where(eq(shops.id, existing.id)).returning({ id: shops.id }))[0]!.id;

      await tx.delete(shopGenres).where(eq(shopGenres.shopId, shopId));
      if (genreIds.length > 0) {
        await tx.insert(shopGenres).values(genreIds.map((genreId) => ({ shopId, genreId })));
      }
      await tx.delete(shopMenus).where(eq(shopMenus.shopId, shopId));
      if (menus.length > 0) {
        await tx.insert(shopMenus).values(menus.map((m, i) => ({ ...m, shopId, sortOrder: (i + 1) * 10 })));
      }

      return { kind: "ok", shop: (await getAdminShop(tx, shopId))! } as const;
    });
  } catch (e) {
    // 同じ Google の場所（google_place_id）は 1 店舗だけ
    if (pgError(e)?.code === UNIQUE_VIOLATION && pgError(e)?.constraint === "shops_google_place_id_unique") {
      return { kind: "invalid", fieldErrors: { googlePlaceId: ["この場所は別の店舗で登録済みです"] } };
    }
    throw e;
  }
}

/** 店舗を削除する。ジャンルとの紐付け・画像・メニューの行も一緒に消え、画像ファイルもストレージから消す */
export async function deleteAdminShop(db: Db, storage: ObjectStorage | null, id: number): Promise<boolean> {
  const keys = await db.transaction(async (tx) => {
    // 画像の追加も店舗の行をロックするので、削除の途中で画像が増えてファイルだけ残ることはない
    const [shop] = await tx.select({ id: shops.id }).from(shops).where(eq(shops.id, id)).for("update");
    if (!shop) return null;
    const imageKeys = await shopImageKeys(tx, id);
    await tx.delete(shops).where(eq(shops.id, id));
    return imageKeys;
  });
  if (keys === null) return false;
  // DB から消した後でファイルを消す（失敗しても店舗の削除は取り消さない）
  if (storage) await deleteFilesQuietly(storage, keys);
  return true;
}

/**
 * 店舗が使うエリア・ジャンルの行を FOR SHARE でロックする。
 * 名前の変更（行の FOR UPDATE → 店舗の search_text の作り直し）とロックの順番をそろえるため、店舗の行より先に取る。
 * 複数の行は ID 順に取る（並び替えも ID 順に更新する）。
 */
async function lockMastersForShare(tx: DbExecutor, data: ShopData): Promise<void> {
  if (data.areaId !== null) {
    await tx.select({ id: areas.id }).from(areas).where(eq(areas.id, data.areaId)).for("share");
  }
  if (data.genreIds.length > 0) {
    await tx.select({ id: genres.id }).from(genres).where(inArray(genres.id, data.genreIds)).orderBy(asc(genres.id)).for("share");
  }
}

type Existing = {
  id: number;
  areaId: number | null;
  firstPublishedAt: Date | null;
  updatedAt: Date;
  genreIds: Set<number>;
};

async function loadExisting(tx: DbExecutor, id: number): Promise<Existing | null> {
  // 同じ店舗の同時更新で初公開日時などが食い違わないよう、行をロックしてから読む
  const [row] = await tx
    .select({ id: shops.id, areaId: shops.areaId, firstPublishedAt: shops.firstPublishedAt, updatedAt: shops.updatedAt })
    .from(shops)
    .where(eq(shops.id, id))
    .for("update");
  if (!row) return null;
  const genreRows = await tx.select({ id: shopGenres.genreId }).from(shopGenres).where(eq(shopGenres.shopId, id));
  return { ...row, genreIds: new Set(genreRows.map((g) => g.id)) };
}

async function checkMasters(
  tx: DbExecutor,
  data: ShopData,
  existing: Existing | undefined,
): Promise<{ areaName: string | null; genreNames: string[] } | { fieldErrors: FieldErrors }> {
  const fieldErrors: FieldErrors = {};

  let areaName: string | null = null;
  if (data.areaId !== null) {
    // 行は lockMastersForShare で FOR SHARE 済み（名前の変更と同時に走っても古い名前で search_text を作らない）
    const [area] = await tx.select().from(areas).where(eq(areas.id, data.areaId));
    if (!area) {
      fieldErrors.areaId = ["選択したエリアが見つかりません"];
    } else if (!area.isActive && existing?.areaId !== area.id) {
      fieldErrors.areaId = [`「${area.name}」は非表示のため選べません`];
    } else {
      areaName = area.name;
    }
  }

  let genreNames: string[] = [];
  if (data.genreIds.length > 0) {
    const rows = await tx
      .select()
      .from(genres)
      .where(inArray(genres.id, data.genreIds))
      .orderBy(asc(genres.sortOrder), asc(genres.id));
    const found = new Set(rows.map((g) => g.id));
    const messages: string[] = [];
    if (data.genreIds.some((gid) => !found.has(gid))) messages.push("選択したジャンルが見つかりません");
    for (const g of rows) {
      if (!g.isActive && !existing?.genreIds.has(g.id)) messages.push(`「${g.name}」は非表示のため選べません`);
    }
    if (messages.length > 0) fieldErrors.genreIds = messages;
    genreNames = rows.map((g) => g.name);
  }

  return Object.keys(fieldErrors).length > 0 ? { fieldErrors } : { areaName, genreNames };
}

function pgError(e: unknown): { code?: string; constraint?: string } | undefined {
  const err = e as { code?: string; constraint?: string; cause?: { code?: string; constraint?: string } };
  return err?.cause ?? err;
}
