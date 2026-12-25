/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** 店舗詳細の地図（Maps Embed API）の API キー。なければ地図を埋め込まずリンクだけを出す */
  readonly VITE_GOOGLE_MAPS_EMBED_KEY?: string;
}
