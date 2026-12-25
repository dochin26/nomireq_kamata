/**
 * 店舗詳細の地図。Google の Maps Embed API（iframe）で出す。
 * API キーはビルド時の環境変数 VITE_GOOGLE_MAPS_EMBED_KEY で渡す（iframe の URL に入るので、ブラウザから見える前提のキー。
 * Google Cloud 側で「Maps Embed API だけ」「公開サイトのドメインからだけ」に制限して使う）。
 * キーがないときは地図を埋め込まず、「Google マップで開く」のリンクだけを出す。
 */
export const MAPS_EMBED_KEY: string | undefined = import.meta.env.VITE_GOOGLE_MAPS_EMBED_KEY || undefined;

type MapPlace = { googlePlaceId: string | null; latitude: number; longitude: number };

/**
 * 埋め込みの地図の URL。Google の場所の ID があればその場所（店名・営業時間・口コミが出る）、
 * なければ緯度経度にピンを立てる
 */
export function mapEmbedUrl(key: string, place: MapPlace): string {
  const q = place.googlePlaceId ? `place_id:${place.googlePlaceId}` : `${place.latitude},${place.longitude}`;
  const params = new URLSearchParams({ key, q, zoom: "17", language: "ja" });
  return `https://www.google.com/maps/embed/v1/place?${params}`;
}

/** Google マップのアプリ・サイトで開く URL（キー不要）。場所の ID があればその場所を開く（query は ID が使えないときの予備） */
export function mapLinkUrl(place: MapPlace): string {
  const params = new URLSearchParams({ api: "1", query: `${place.latitude},${place.longitude}` });
  if (place.googlePlaceId) params.set("query_place_id", place.googlePlaceId);
  return `https://www.google.com/maps/search/?${params}`;
}
