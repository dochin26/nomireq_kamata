/**
 * ジャンルの絵文字（公開サイトのジャンル選びのボタン用）。
 * ジャンルは管理画面で追加できるので、ここにない slug は共通の絵文字にする。
 * 新しいジャンルに絵文字を付けたいときは、ここに slug を足す。
 */
const GENRE_ICONS: Record<string, string> = {
  gyoza: "🥟",
  chinese: "🥡",
  ramen: "🍜",
  izakaya: "🏮",
  "yakiniku-horumon": "🍖",
  "sushi-washoku": "🍣",
  yoshoku: "🍝",
  cafe: "☕",
  bar: "🍸",
  snack: "🎤",
  seafood: "🐟",
  meat: "🥩",
  french: "🍷",
  yakiton: "🐷",
  kushi: "🍢",
};

export const DEFAULT_GENRE_ICON = "🍽️";

export function genreIcon(slug: string): string {
  return Object.hasOwn(GENRE_ICONS, slug) ? GENRE_ICONS[slug]! : DEFAULT_GENRE_ICON;
}
