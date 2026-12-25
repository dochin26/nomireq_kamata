/**
 * 店舗詳細の地図。Google の Maps Embed API（iframe）で出す。
 * API キーはビルド時の環境変数 VITE_GOOGLE_MAPS_EMBED_KEY で渡す（iframe の URL に入るので、ブラウザから見える前提のキー。
 * Google Cloud 側で「Maps Embed API だけ」「公開サイトのドメインからだけ」に制限して使う）。
 * キーがないときは地図を埋め込まず、「Google マップで開く」のリンクだけを出す。
 */
export const MAPS_EMBED_KEY: string | undefined = import.meta.env.VITE_GOOGLE_MAPS_EMBED_KEY || undefined;

/** 埋め込みの地図の URL（ピンは緯度経度に立てる） */
export function mapEmbedUrl(key: string, latitude: number, longitude: number): string {
  const params = new URLSearchParams({ key, q: `${latitude},${longitude}`, zoom: "17", language: "ja" });
  return `https://www.google.com/maps/embed/v1/place?${params}`;
}

/** Google マップのアプリ・サイトで開く URL（キー不要） */
export function mapLinkUrl(latitude: number, longitude: number): string {
  return `https://www.google.com/maps/search/?${new URLSearchParams({ api: "1", query: `${latitude},${longitude}` })}`;
}
