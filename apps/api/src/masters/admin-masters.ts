/**
 * 管理画面のエリア・ジャンル（マスタ）の一覧・追加・変更・並び替え・削除。
 * エリアとジャンルは列の構成が同じなので、同じ処理を種類（kind）ごとの設定で使い分ける。
 */
import { type FieldErrors, type MasterCreateInput, type MasterUpdateInput, normalizeForSearch } from "@kamata/shared";
import { asc, eq, sql } from "drizzle-orm";
import type { Db, DbExecutor } from "../db/client.js";
import { areas, genres, shopGenres, shops } from "../db/schema.js";
import { rebuildShopSearchText } from "../db/search-text.js";

export type MasterKind = "areas" | "genres";

export type MasterItem = {
  id: number;
  name: string;
  slug: string;
  sortOrder: number;
  isActive: boolean;
  /** この項目を使っている店舗の数（下書きを含む） */
  shopCount: number;
  /** この項目を使っている公開中の店舗の数（非表示にしても公開サイトには出続ける店舗） */
  publishedShopCount: number;
};

// genres は areas と同じ列の構成なので、同じ型として扱う
type MasterTable = typeof areas;

const CONFIG: Record<
  MasterKind,
  {
    table: MasterTable;
    label: string;
    /**
     * この項目を使っている店舗の数を数える SQL（一覧の shopCount）。
     * Drizzle は単一テーブルの select の中で列をテーブル名なし（"id"）で書き出すため、
     * サブクエリでは外側の列と取り違えないよう、テーブル名付きで書く。
     * 文字列で書いているのでテーブル名・列名を変えても型チェックでは気づけないが、
     * 「使っていない項目は 0 件」のテスト（admin-masters.test.ts）で気づける。
     */
    countSql: () => ReturnType<typeof sql<number>>;
    /** この項目を使っている公開中の店舗の数を数える SQL（publishedShopCount）。書き方の注意は countSql と同じ */
    publishedCountSql: () => ReturnType<typeof sql<number>>;
    /** この項目を使っている店舗の ID */
    shopIdsUsing: (tx: DbExecutor, id: number) => Promise<number[]>;
  }
> = {
  areas: {
    table: areas,
    label: "エリア",
    countSql: () => sql<number>`(select count(*)::int from "shops" where "shops"."area_id" = "areas"."id")`,
    publishedCountSql: () =>
      sql<number>`(select count(*)::int from "shops" where "shops"."area_id" = "areas"."id" and "shops"."status" = 'published')`,
    shopIdsUsing: async (tx, id) =>
      (await tx.select({ id: shops.id }).from(shops).where(eq(shops.areaId, id))).map((r) => r.id),
  },
  genres: {
    table: genres as unknown as MasterTable,
    label: "ジャンル",
    countSql: () => sql<number>`(select count(*)::int from "shop_genres" where "shop_genres"."genre_id" = "genres"."id")`,
    publishedCountSql: () =>
      sql<number>`(select count(*)::int from "shop_genres" join "shops" on "shops"."id" = "shop_genres"."shop_id" where "shop_genres"."genre_id" = "genres"."id" and "shops"."status" = 'published')`,
    shopIdsUsing: async (tx, id) =>
      (await tx.select({ id: shopGenres.shopId }).from(shopGenres).where(eq(shopGenres.genreId, id))).map((r) => r.id),
  },
};

const UNIQUE_VIOLATION = "23505";
const RESTRICT_VIOLATION = "23001";

/**
 * ロックの順番（デッドロックを防ぐため、すべての処理でこの順に取る）:
 *   エリア・ジャンルの表（share row exclusive）→ その行（ID 順）→ 店舗の行（ID 順）
 * 店舗の保存（shops/admin-shops.ts）も、店舗の行より先にエリア・ジャンルの行を取る。
 * 表のロック（share row exclusive）は自分自身と衝突するので、同じ種類のマスタへの書き込みは 1 件ずつ順番に進む。
 */
async function lockMasterTable(tx: DbExecutor, kind: MasterKind): Promise<void> {
  await tx.execute(sql`lock table ${CONFIG[kind].table} in share row exclusive mode`);
}

export type MasterResult =
  | { kind: "ok"; item: MasterItem }
  | { kind: "invalid"; fieldErrors: FieldErrors }
  | { kind: "not_found" };

/** 一覧（並び順。非表示の項目も含める）。店舗の選択肢と、エリア・ジャンルの管理画面の両方で使う */
export async function listMasterItems(db: DbExecutor, kind: MasterKind): Promise<MasterItem[]> {
  const { table, countSql, publishedCountSql } = CONFIG[kind];
  return db
    .select({
      id: table.id,
      name: table.name,
      slug: table.slug,
      sortOrder: table.sortOrder,
      isActive: table.isActive,
      shopCount: countSql(),
      publishedShopCount: publishedCountSql(),
    })
    .from(table)
    .orderBy(asc(table.sortOrder), asc(table.id));
}

export async function listMasters(db: DbExecutor) {
  return { areas: await listMasterItems(db, "areas"), genres: await listMasterItems(db, "genres") };
}

async function getItem(db: DbExecutor, kind: MasterKind, id: number): Promise<MasterItem | null> {
  return (await listMasterItems(db, kind)).find((item) => item.id === id) ?? null;
}

/**
 * 名前が、表記の揺れ（ひらがな / カタカナ、全角 / 半角、空白）を除いて既存の項目と同じなら、そのエラー。
 * 「ラーメン」と「ﾗｰﾒﾝ」のように、検索で区別できない名前が並ぶのを防ぐ。
 */
async function similarNameErrors(tx: DbExecutor, kind: MasterKind, name: string, exceptId?: number): Promise<FieldErrors | null> {
  const { table, label } = CONFIG[kind];
  // 同時に追加・変更して揺れ違いの名前が両方入らないよう、表をロックしてから比べる（取得済みなら何もしない）
  await lockMasterTable(tx, kind);
  const key = normalizeForSearch(name);
  const rows = await tx.select({ id: table.id, name: table.name }).from(table);
  const same = rows.find((r) => r.id !== exceptId && normalizeForSearch(r.name) === key);
  if (!same) return null;
  return { name: [same.name === name ? `同じ名前の${label}があります` : `表記の揺れを除くと「${same.name}」と同じ名前です`] };
}

/** 追加する。並び順は末尾 */
export async function createMaster(db: Db, kind: MasterKind, input: MasterCreateInput): Promise<MasterResult> {
  const { table } = CONFIG[kind];
  try {
    return await db.transaction(async (tx) => {
      const similar = await similarNameErrors(tx, kind, input.name);
      if (similar) return { kind: "invalid", fieldErrors: similar } as const;
      const [{ max }] = (await tx
        .select({ max: sql<number>`coalesce(max(${table.sortOrder}), 0)::int` })
        .from(table)) as [{ max: number }];
      const [row] = await tx
        .insert(table)
        .values({ name: input.name, slug: input.slug, sortOrder: max + 10 })
        .returning({ id: table.id });
      return { kind: "ok", item: (await getItem(tx, kind, row!.id))! } as const;
    });
  } catch (e) {
    const errors = uniqueErrors(kind, e);
    if (errors) return { kind: "invalid", fieldErrors: errors };
    throw e;
  }
}

/**
 * 名前・slug・表示 / 非表示を変える。
 * - 名前を変えたときは、その項目を使っている店舗の search_text（エリア名・ジャンル名を含む）を同じトランザクションで作り直す
 * - slug は公開側の URL に使うので、どの店舗にも使われていない間だけ変えられる
 */
export async function updateMaster(db: Db, kind: MasterKind, id: number, input: MasterUpdateInput): Promise<MasterResult> {
  const { table } = CONFIG[kind];
  try {
    return await db.transaction(async (tx) => {
      // 行の FOR UPDATE より先に表をロックする（並び替えとロックの順番をそろえる）
      await lockMasterTable(tx, kind);
      const [current] = await tx
        .select({ name: table.name, slug: table.slug })
        .from(table)
        .where(eq(table.id, id))
        .for("update");
      if (!current) return { kind: "not_found" } as const;

      if (input.name !== undefined && input.name !== current.name) {
        const similar = await similarNameErrors(tx, kind, input.name, id);
        if (similar) return { kind: "invalid", fieldErrors: similar } as const;
      }
      if (input.slug !== undefined && input.slug !== current.slug) {
        const used = (await CONFIG[kind].shopIdsUsing(tx, id)).length;
        if (used > 0) {
          return {
            kind: "invalid",
            fieldErrors: { slug: [`${used} 店舗で使われているため slug は変えられません（公開サイトの URL が変わるため）`] },
          } as const;
        }
      }

      await tx
        .update(table)
        .set({
          ...(input.name !== undefined && { name: input.name }),
          ...(input.slug !== undefined && { slug: input.slug }),
          ...(input.isActive !== undefined && { isActive: input.isActive }),
        })
        .where(eq(table.id, id));

      if (input.name !== undefined && input.name !== current.name) {
        await rebuildShopSearchText(tx, await CONFIG[kind].shopIdsUsing(tx, id));
      }
      return { kind: "ok", item: (await getItem(tx, kind, id))! } as const;
    });
  } catch (e) {
    const errors = uniqueErrors(kind, e);
    if (errors) return { kind: "invalid", fieldErrors: errors };
    throw e;
  }
}

/**
 * 並び順を保存する。ids はすべての項目を新しい順番で並べたもの。
 * 別の画面で項目が増えた・消えたときは、取り違えないよう保存しない。
 */
export async function reorderMasters(
  db: Db,
  kind: MasterKind,
  ids: readonly number[],
): Promise<{ kind: "ok"; items: MasterItem[] } | { kind: "invalid"; fieldErrors: FieldErrors }> {
  const { table } = CONFIG[kind];
  return db.transaction(async (tx) => {
    // 同時に並び替えたときに食い違わないよう、表全体をロックしてから確かめる
    await lockMasterTable(tx, kind);
    const existing = (await tx.select({ id: table.id }).from(table)).map((r) => r.id);
    const sameSet = existing.length === ids.length && existing.every((id) => ids.includes(id));
    if (!sameSet) {
      return {
        kind: "invalid",
        fieldErrors: { ids: ["ほかの画面で項目が追加・削除されています。再読み込みしてから並び替えてください"] },
      } as const;
    }
    // 行のロックは ID 順に取る（店舗の保存が ID 順に FOR SHARE で読むのとそろえる）
    const orderOf = new Map(ids.map((id, i) => [id, (i + 1) * 10]));
    for (const id of [...ids].sort((a, b) => a - b)) {
      await tx.update(table).set({ sortOrder: orderOf.get(id)! }).where(eq(table.id, id));
    }
    return { kind: "ok", items: await listMasterItems(tx, kind) } as const;
  });
}

/** 削除する。店舗に使われている項目は削除しない（DB の ON DELETE RESTRICT でも守っている） */
export async function deleteMaster(
  db: Db,
  kind: MasterKind,
  id: number,
): Promise<{ kind: "ok" } | { kind: "not_found" } | { kind: "in_use"; message: string }> {
  const { table, label } = CONFIG[kind];
  try {
    return await db.transaction(async (tx) => {
      await lockMasterTable(tx, kind);
      const [current] = await tx.select({ name: table.name }).from(table).where(eq(table.id, id)).for("update");
      if (!current) return { kind: "not_found" } as const;
      const count = (await CONFIG[kind].shopIdsUsing(tx, id)).length;
      if (count > 0) return { kind: "in_use", message: inUseMessage(current.name, count) } as const;
      await tx.delete(table).where(eq(table.id, id));
      return { kind: "ok" } as const;
    });
  } catch (e) {
    // 確かめてから削除するまでの間に店舗で使われた場合
    if (pgError(e)?.code === RESTRICT_VIOLATION) {
      return { kind: "in_use", message: `この${label}は店舗で使われているため削除できません` };
    }
    throw e;
  }
}

export function inUseMessage(name: string, count: number): string {
  return `「${name}」は ${count} 店舗で使われているため削除できません。選択肢から隠すには「非表示」にしてください`;
}

function uniqueErrors(kind: MasterKind, e: unknown): FieldErrors | null {
  const err = pgError(e);
  if (err?.code !== UNIQUE_VIOLATION) return null;
  const { label } = CONFIG[kind];
  if (err.constraint === `${kind}_name_unique`) return { name: [`同じ名前の${label}があります`] };
  if (err.constraint === `${kind}_slug_unique`) return { slug: [`同じ slug の${label}があります`] };
  return null;
}

function pgError(e: unknown): { code?: string; constraint?: string } | undefined {
  const err = e as { code?: string; constraint?: string; cause?: { code?: string; constraint?: string } };
  return err?.cause ?? err;
}
