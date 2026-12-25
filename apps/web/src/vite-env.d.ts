/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** 店舗詳細の地図（Maps Embed API）の API キー。なければ地図を埋め込まずリンクだけを出す */
  readonly VITE_GOOGLE_MAPS_EMBED_KEY?: string;
  /** 管理画面の、店舗の位置を選ぶ地図（Maps JavaScript API）の API キー。なければ地図を出さない */
  readonly VITE_GOOGLE_MAPS_BROWSER_KEY?: string;
  /** 管理画面の地図の ID（高度なマーカーに要る）。なければ Google の開発用の ID */
  readonly VITE_GOOGLE_MAPS_MAP_ID?: string;
}
