/**
 * 店舗の画像の登録・並び替え・削除と、配信する URL。
 * - 受け付けるのは JPEG・PNG・WebP（ファイル名や Content-Type ではなく、中身を sharp で読んで判定する）
 * - 保存する前に、撮影時の向きに合わせて回転し、WebP の大（詳細用）・小（一覧用）と、
 *   共有したときのプレビュー用（OGP。1200×630 に切り抜いた JPEG。LINE などは WebP を表示しないことがあるため）の 3 つを作る。
 *   sharp は既定でメタデータ（EXIF の撮影場所など）を書き出さないので、位置情報は残らない
 * - 画像ファイルはオブジェクトストレージ、並び順などは shop_images に持つ
 *   （object_key は "shops/<店舗ID>/<UUID>"。実際のファイルは "<object_key>-l.webp"・"-s.webp"・"-og.jpg"）
 */
import { randomUUID } from "node:crypto";
import { IMAGE_LIMITS } from "@kamata/shared";
import { asc, eq, inArray, sql } from "drizzle-orm";
import sharp, { type Metadata, type Sharp } from "sharp";
import type { Db, DbExecutor } from "../db/client.js";
import { shopImages, shops } from "../db/schema.js";
import type { ObjectStorage } from "../storage/object-storage.js";

export type ShopImage = { id: number; small: string; large: string };
export type ImageUrls = Omit<ShopImage, "id">;

/** 共有したときのプレビューの画像の大きさ（各サービスが勧める 1.91:1） */
export const OG_IMAGE_SIZE = { width: 1200, height: 630 } as const;

/** 1 枚の画像から作るファイル（object_key のあとに付ける名前と形式） */
const VARIANTS = {
  l: { suffix: "-l.webp", contentType: "image/webp" },
  s: { suffix: "-s.webp", contentType: "image/webp" },
  og: { suffix: "-og.jpg", contentType: "image/jpeg" },
} as const;
type Variant = keyof typeof VARIANTS;
const VARIANT_NAMES = Object.keys(VARIANTS) as Variant[];

/** 共有したときのプレビューの画像の URL（/img/<object_key>-og.jpg） */
export function ogImageUrl(objectKey: string): string {
  return `/img/${objectKey}${VARIANTS.og.suffix}`;
}

/** 配信する URL（/img/<object_key>-<l|s>.webp） */
export function imageUrls(objectKey: string): ImageUrls {
  return { small: `/img/${objectKey}-s.webp`, large: `/img/${objectKey}-l.webp` };
}

/** ストレージ上のファイル（大・小・プレビュー用） */
function fileKeys(objectKey: string): string[] {
  return VARIANT_NAMES.map((v) => `${objectKey}${VARIANTS[v].suffix}`);
}

/** /img/ のあとに来てよいファイル名（ほかのパスでストレージの中身を読ませない） */
export const IMAGE_FILE_PATTERN = /^(shops\/\d+\/[0-9a-f-]{36})-(l\.webp|s\.webp|og\.jpg)$/;

/**
 * 配信してよい画像か。DB に行がある画像だけを配信し（削除し損ねたファイルは出さない）、
 * 店舗が公開中かどうかを返す（下書きの店舗の写真は、ログイン中の管理者にだけ配信する）。
 * @returns 配信できない形のパス・DB にない画像なら null
 */
export async function findImageForDelivery(db: DbExecutor, filePath: string): Promise<{ published: boolean } | null> {
  const match = IMAGE_FILE_PATTERN.exec(filePath);
  if (!match) return null;
  const [row] = await db
    .select({ status: shops.status })
    .from(shopImages)
    .innerJoin(shops, eq(shops.id, shopImages.shopId))
    .where(eq(shopImages.objectKey, match[1]!))
    .limit(1);
  return row ? { published: row.status === "published" } : null;
}

export class ImageInputError extends Error {}

/** 共有したときのプレビュー用の画像（1200×630 に切り抜いた JPEG。メタデータは書き出さない） */
function toOgImage(image: Sharp): Promise<Buffer> {
  return image
    .resize({ ...OG_IMAGE_SIZE, fit: "cover", position: "attention" }) // 目立つ部分（看板・料理）が残るように切り抜く
    .jpeg({ quality: 82, mozjpeg: true })
    .toBuffer();
}

/** アップロードされた画像を、保存するファイル（WebP の大・小と、プレビュー用の JPEG）にする */
export async function processImage(input: Uint8Array): Promise<Record<Variant, Uint8Array>> {
  // 画素数の上限を超える画像は、展開する前に断る。metadata はヘッダーだけを読み展開しないので、
  // ここでは上限を付けずに読んで理由を伝え（付けると「読み込めない」と区別できない）、展開するときだけ上限を付ける
  const options = { limitInputPixels: IMAGE_LIMITS.maxPixels };
  let meta: Metadata;
  try {
    meta = await sharp(input).metadata();
  } catch {
    throw new ImageInputError("画像として読み込めませんでした。JPEG・PNG・WebP の画像を選んでください");
  }
  if (!meta.format || !["jpeg", "png", "webp"].includes(meta.format)) {
    throw new ImageInputError("JPEG・PNG・WebP の画像を選んでください");
  }
  if ((meta.width ?? 0) * (meta.height ?? 0) > IMAGE_LIMITS.maxPixels) {
    throw new ImageInputError(`画像の画素数が大きすぎます（${IMAGE_LIMITS.maxPixels / 10_000} 万画素まで）`);
  }
  // 展開は 1 回にし、それぞれのファイルはその複製から作る
  const base = sharp(input, options).rotate(); // 撮影時の向き（EXIF の Orientation）に合わせて回転する
  const webp = (px: number) =>
    base.clone().resize({ width: px, height: px, fit: "inside", withoutEnlargement: true }).webp({ quality: 80 }).toBuffer();
  return {
    l: await webp(IMAGE_LIMITS.largeSize),
    s: await webp(IMAGE_LIMITS.smallSize),
    og: await toOgImage(base.clone()),
  };
}

export async function listShopImages(db: DbExecutor, shopId: number): Promise<ShopImage[]> {
  const rows = await db
    .select({ id: shopImages.id, objectKey: shopImages.objectKey })
    .from(shopImages)
    .where(eq(shopImages.shopId, shopId))
    .orderBy(asc(shopImages.sortOrder), asc(shopImages.id));
  return rows.map((r) => ({ id: r.id, ...imageUrls(r.objectKey) }));
}

/** 店舗の 1 枚目の画像の object_key（なければ null） */
export async function firstImageKey(db: DbExecutor, shopId: number): Promise<string | null> {
  const [row] = await db
    .select({ objectKey: shopImages.objectKey })
    .from(shopImages)
    .where(eq(shopImages.shopId, shopId))
    .orderBy(asc(shopImages.sortOrder), asc(shopImages.id))
    .limit(1);
  return row?.objectKey ?? null;
}

/** 店舗ごとの 1 枚目の画像（一覧のカード用） */
export async function firstImageByShop(db: DbExecutor, shopIds: readonly number[]): Promise<Map<number, ShopImage>> {
  if (shopIds.length === 0) return new Map();
  const rows = await db
    .select({ id: shopImages.id, shopId: shopImages.shopId, objectKey: shopImages.objectKey })
    .from(shopImages)
    .where(inArray(shopImages.shopId, [...shopIds]))
    .orderBy(asc(shopImages.shopId), asc(shopImages.sortOrder), asc(shopImages.id));
  const first = new Map<number, ShopImage>();
  for (const r of rows) if (!first.has(r.shopId)) first.set(r.shopId, { id: r.id, ...imageUrls(r.objectKey) });
  return first;
}

export type AddImageResult =
  | { kind: "ok"; images: ShopImage[] }
  | { kind: "not_found" }
  | { kind: "too_many" };

/**
 * 画像を追加する（並び順は末尾）。
 * 先にストレージへ保存し、DB に行を足せなかったとき（店舗がない・枚数の上限）は保存したファイルを消す。
 */
export async function addShopImage(db: Db, storage: ObjectStorage, shopId: number, input: Uint8Array): Promise<AddImageResult> {
  const files = await processImage(input);
  const objectKey = `shops/${shopId}/${randomUUID()}`;
  await Promise.all(VARIANT_NAMES.map((v) => storage.put(`${objectKey}${VARIANTS[v].suffix}`, files[v], VARIANTS[v].contentType)));

  let result: AddImageResult;
  try {
    result = await db.transaction(async (tx) => {
      // 同時に追加しても上限を超えないよう、店舗の行をロックしてから数える
      const [shop] = await tx.select({ id: shops.id }).from(shops).where(eq(shops.id, shopId)).for("update");
      if (!shop) return { kind: "not_found" } as const;
      const [{ count, max }] = (await tx
        .select({ count: sql<number>`count(*)::int`, max: sql<number>`coalesce(max(${shopImages.sortOrder}), 0)::int` })
        .from(shopImages)
        .where(eq(shopImages.shopId, shopId))) as [{ count: number; max: number }];
      if (count >= IMAGE_LIMITS.perShop) return { kind: "too_many" } as const;
      await tx.insert(shopImages).values({ shopId, objectKey, sortOrder: max + 10 });
      return { kind: "ok", images: await listShopImages(tx, shopId) } as const;
    });
  } catch (e) {
    await storage.delete(fileKeys(objectKey)).catch(() => {});
    throw e;
  }
  if (result.kind !== "ok") await storage.delete(fileKeys(objectKey));
  return result;
}

/**
 * 画像の並び順を保存する。ids はその店舗のすべての画像 ID を新しい順番で並べたもの。
 * 別の画面で画像が増えた・消えたときは、取り違えないよう保存しない（conflict）。
 */
export async function reorderShopImages(
  db: Db,
  shopId: number,
  ids: readonly number[],
): Promise<{ kind: "ok"; images: ShopImage[] } | { kind: "not_found" } | { kind: "conflict" }> {
  return db.transaction(async (tx) => {
    const [shop] = await tx.select({ id: shops.id }).from(shops).where(eq(shops.id, shopId)).for("update");
    if (!shop) return { kind: "not_found" } as const;
    const existing = (await tx.select({ id: shopImages.id }).from(shopImages).where(eq(shopImages.shopId, shopId))).map((r) => r.id);
    if (existing.length !== ids.length || !existing.every((id) => ids.includes(id))) return { kind: "conflict" } as const;
    for (const [i, id] of ids.entries()) {
      await tx.update(shopImages).set({ sortOrder: (i + 1) * 10 }).where(eq(shopImages.id, id));
    }
    return { kind: "ok", images: await listShopImages(tx, shopId) } as const;
  });
}

/** 画像を 1 枚削除する。DB の行を消してから、ストレージのファイルを消す */
export async function deleteShopImage(
  db: Db,
  storage: ObjectStorage,
  shopId: number,
  imageId: number,
): Promise<{ kind: "ok"; images: ShopImage[] } | { kind: "not_found" }> {
  const result = await db.transaction(async (tx) => {
    await tx.select({ id: shops.id }).from(shops).where(eq(shops.id, shopId)).for("update");
    const [row] = await tx
      .delete(shopImages)
      .where(sql`${shopImages.id} = ${imageId} and ${shopImages.shopId} = ${shopId}`)
      .returning({ objectKey: shopImages.objectKey });
    if (!row) return { kind: "not_found" } as const;
    return { kind: "ok", objectKey: row.objectKey, images: await listShopImages(tx, shopId) } as const;
  });
  if (result.kind === "not_found") return result;
  await deleteFilesQuietly(storage, [result.objectKey]);
  return { kind: "ok", images: result.images };
}

/** 店舗の画像の object_key（店舗の削除の前に集める） */
export async function shopImageKeys(db: DbExecutor, shopId: number): Promise<string[]> {
  return (await db.select({ objectKey: shopImages.objectKey }).from(shopImages).where(eq(shopImages.shopId, shopId))).map(
    (r) => r.objectKey,
  );
}

/**
 * ストレージのファイルを消す。DB の行は消した後なので、失敗しても画面には出さず記録だけ残す
 * （ファイルが残っても URL は推測できず、公開サイトからは参照されない）。
 */
export async function deleteFilesQuietly(storage: ObjectStorage, objectKeys: readonly string[]): Promise<void> {
  try {
    await storage.delete(objectKeys.flatMap(fileKeys));
  } catch (e) {
    console.error("画像ファイルの削除に失敗しました", objectKeys, e);
  }
}

/**
 * 削除し損ねた画像ファイル（DB に行がない shops/ 配下のファイル）を探す。
 * アップロードは「ファイルを保存 → DB に行を足す」の順なので、保存した直後のファイルは
 * まだ行がないことがある。olderThan より前に保存されたファイルだけを対象にする。
 */
export async function findOrphanImageFiles(db: DbExecutor, storage: ObjectStorage, olderThan: Date): Promise<string[]> {
  const files = await storage.list("shops/");
  const known = new Set((await db.select({ objectKey: shopImages.objectKey }).from(shopImages)).map((r) => r.objectKey));
  return files
    .filter((f) => {
      const match = IMAGE_FILE_PATTERN.exec(f.key);
      // アプリが作る形でないファイルには触らない
      return match !== null && !known.has(match[1]!) && f.lastModified < olderThan;
    })
    .map((f) => f.key)
    .sort();
}

/**
 * プレビュー用の画像（-og.jpg）がない画像に、大きいサイズ（-l.webp）から作って足す。
 * プレビュー用の画像を作るようにする前にアップロードした画像のため（pnpm images:backfill-og）。
 * @returns 足した数
 */
export async function backfillOgImages(db: DbExecutor, storage: ObjectStorage): Promise<number> {
  const existing = new Set((await storage.list("shops/")).map((f) => f.key));
  const rows = await db.select({ objectKey: shopImages.objectKey }).from(shopImages).orderBy(asc(shopImages.id));
  let added = 0;
  for (const { objectKey } of rows) {
    const ogKey = `${objectKey}${VARIANTS.og.suffix}`;
    if (existing.has(ogKey)) continue;
    const large = await storage.get(`${objectKey}${VARIANTS.l.suffix}`);
    if (!large) {
      console.warn(`大きいサイズの画像がないため、プレビュー用の画像を作れませんでした: ${objectKey}`);
      continue;
    }
    await storage.put(ogKey, await toOgImage(sharp(large.body)), VARIANTS.og.contentType);
    added++;
  }
  return added;
}
