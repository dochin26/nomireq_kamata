import type { DbExecutor } from "./client.js";
import { areas, genres } from "./schema.js";

type Master = { slug: string; name: string };

export const AREA_SEEDS: readonly Master[] = [
  { slug: "higashiguchi", name: "東口" },
  { slug: "nishiguchi", name: "西口" },
  { slug: "keikyu-kamata", name: "京急蒲田" },
  { slug: "hasunuma-yaguchi", name: "蓮沼・矢口" },
];

export const GENRE_SEEDS: readonly Master[] = [
  { slug: "gyoza", name: "餃子" },
  { slug: "chinese", name: "中華" },
  { slug: "ramen", name: "ラーメン" },
  { slug: "izakaya", name: "居酒屋" },
  { slug: "yakiniku-horumon", name: "焼肉・ホルモン" },
  { slug: "sushi-washoku", name: "寿司・和食" },
  { slug: "yoshoku", name: "洋食" },
  { slug: "cafe", name: "カフェ" },
  { slug: "bar", name: "バー" },
  { slug: "snack", name: "スナック" },
  { slug: "seafood", name: "海鮮" },
  { slug: "meat", name: "肉" },
  { slug: "french", name: "フレンチ" },
  { slug: "yakiton", name: "焼きとん" },
  { slug: "kushi", name: "串" },
];

const withOrder = (rows: readonly Master[]) => rows.map((r, i) => ({ ...r, sortOrder: (i + 1) * 10 }));

/**
 * エリア・ジャンルの初期データを投入する。何度実行しても重複しない。
 * 既にある slug・名前の行には触れないので、管理画面で変更した名前や並び順は上書きされない。
 * ただし管理画面で「削除」したものは再投入で戻ってくるため、本番では最初に 1 回だけ実行する。
 * @returns 新しく追加した件数
 */
export async function seedMasters(db: DbExecutor): Promise<{ areas: number; genres: number }> {
  const insertedAreas = await db
    .insert(areas)
    .values(withOrder(AREA_SEEDS))
    .onConflictDoNothing()
    .returning({ id: areas.id });
  const insertedGenres = await db
    .insert(genres)
    .values(withOrder(GENRE_SEEDS))
    .onConflictDoNothing()
    .returning({ id: genres.id });
  return { areas: insertedAreas.length, genres: insertedGenres.length };
}
