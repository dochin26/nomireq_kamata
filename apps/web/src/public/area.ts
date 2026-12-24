import type { PublicMaster } from "./api";

/**
 * URL の ?area= を、実際に絞り込むエリアにする。
 * 存在しない slug（打ち間違い・古いリンク）は絞り込まず「すべて」にし、unknown で知らせる。
 * エリアの一覧がまだない（読み込み中・失敗）ときは判断できないので selected も unknown も立てない。
 */
export function resolveArea(
  areas: readonly PublicMaster[] | undefined,
  slug: string | null,
): { selected: PublicMaster | undefined; unknown: boolean } {
  if (!slug || !areas) return { selected: undefined, unknown: false };
  const selected = areas.find((a) => a.slug === slug);
  return { selected, unknown: selected === undefined };
}
