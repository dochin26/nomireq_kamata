/** 公開サイトの検索条件（画面から切り離してテストする） */
import { KARAOKE_MODEL_LABELS, PUBLIC_SEARCH_LIMITS, SEAT_TYPE_LABELS, type PublicSearch } from "@kamata/shared";
import type { PublicMasters } from "./api";

/**
 * URL の検索条件のうち、存在しないエリア・ジャンル（打ち間違い・古いリンク・削除されたもの）を外す。
 * 外したものがあれば dropped で知らせる。エリア・ジャンルの一覧がまだない（読み込み中・失敗）ときはそのまま返す。
 */
export function resolveSearch(masters: PublicMasters | undefined, search: PublicSearch): { search: PublicSearch; dropped: boolean } {
  if (!masters) return { search, dropped: false };
  const areaKnown = search.area === null || masters.areas.some((a) => a.slug === search.area);
  const genres = search.genres.filter((slug) => masters.genres.some((g) => g.slug === slug));
  return {
    search: { ...search, area: areaKnown ? search.area : null, genres },
    dropped: !areaKnown || genres.length !== search.genres.length,
  };
}

/** 検索条件を「東口・居酒屋 / スナック・カウンター・カラオケ DAM・管理人訪問済・「餃子」」のような 1 行にする（なければ null） */
export function describeSearch(masters: PublicMasters | undefined, search: PublicSearch): string | null {
  const nameOf = (list: { slug: string; name: string }[] | undefined, slug: string) => list?.find((m) => m.slug === slug)?.name ?? slug;
  const parts = [
    search.area && nameOf(masters?.areas, search.area),
    search.genres.length > 0 && search.genres.map((g) => nameOf(masters?.genres, g)).join(" / "),
    search.seats.length > 0 && search.seats.map((s) => SEAT_TYPE_LABELS[s]).join(" / "),
    search.karaoke &&
      (search.models.length > 0 ? `カラオケ ${search.models.map((m) => KARAOKE_MODEL_LABELS[m]).join(" / ")}` : "カラオケあり"),
    search.visited && "管理人訪問済",
    search.q && `「${search.q}」`,
  ].filter((p): p is string => Boolean(p));
  return parts.length > 0 ? parts.join("・") : null;
}

/**
 * 全体の件数からページ数を出す（0 件でも 1 ページ）。
 * API が受け付けるページ番号の上限（PUBLIC_SEARCH_LIMITS.maxPage）を超えないようにする（その先は 400 になるため）
 */
export function pageCount(total: number, perPage: number): number {
  return Math.min(Math.max(1, Math.ceil(total / perPage)), PUBLIC_SEARCH_LIMITS.maxPage);
}
