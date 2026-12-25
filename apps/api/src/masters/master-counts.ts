/**
 * エリア・ジャンルを使っている店舗の数を数える SQL（管理画面と公開サイトの両方で使う）。
 * 一覧のクエリ自体は管理画面（admin-masters.ts）と公開サイト（public/public-shops.ts）で別々に持ち、
 * 片方の都合でもう片方が変わらないようにする。
 *
 * Drizzle は単一テーブルの select の中で列をテーブル名なし（"id"）で書き出すため、
 * サブクエリでは外側の列と取り違えないよう、テーブル名付きの文字列で書く。
 * テーブル名・列名を変えても型チェックでは気づけないが、「使っていない項目は 0 件」のテスト
 * （admin-masters.test.ts）で気づける。
 */
import { sql } from "drizzle-orm";
import { areas, genres } from "../db/schema.js";

export type MasterKind = "areas" | "genres";

// genres は areas と同じ列の構成なので、同じ型として扱う
export type MasterTable = typeof areas;
export const MASTER_TABLES: Record<MasterKind, MasterTable> = {
  areas,
  genres: genres as unknown as MasterTable,
};

/** この項目を使っている店舗の数（下書きを含む） */
export function shopCountSql(kind: MasterKind) {
  return kind === "areas"
    ? sql<number>`(select count(*)::int from "shops" where "shops"."area_id" = "areas"."id")`
    : sql<number>`(select count(*)::int from "shop_genres" where "shop_genres"."genre_id" = "genres"."id")`;
}

/** この項目を使っている公開中の店舗の数 */
export function publishedShopCountSql(kind: MasterKind) {
  return kind === "areas"
    ? sql<number>`(select count(*)::int from "shops" where "shops"."area_id" = "areas"."id" and "shops"."status" = 'published')`
    : sql<number>`(select count(*)::int from "shop_genres" join "shops" on "shops"."id" = "shop_genres"."shop_id" where "shop_genres"."genre_id" = "genres"."id" and "shops"."status" = 'published')`;
}

/** このジャンルを使っている、指定のエリアの公開中の店舗の数（公開サイトのジャンル選び用） */
export function publishedGenreCountInAreaSql(areaSlug: string) {
  return sql<number>`(select count(*)::int from "shop_genres"
    join "shops" on "shops"."id" = "shop_genres"."shop_id"
    join "areas" on "areas"."id" = "shops"."area_id"
    where "shop_genres"."genre_id" = "genres"."id" and "shops"."status" = 'published' and "areas"."slug" = ${areaSlug})`;
}
