/**
 * Google の Maps JavaScript API を読み込む（管理画面の、店舗の位置を選ぶ地図用）。
 * キーはビルド時の環境変数 VITE_GOOGLE_MAPS_BROWSER_KEY（ブラウザから見えるキー。Google Cloud 側で
 * 「Maps JavaScript API だけ」「管理画面のドメインからだけ」に制限して使う）。キーがなければ地図は出さない。
 */
export const MAPS_BROWSER_KEY: string | undefined = import.meta.env.VITE_GOOGLE_MAPS_BROWSER_KEY || undefined;
/** 高度なマーカー（AdvancedMarkerElement）に要る地図の ID。未設定なら Google の開発用の ID */
export const MAPS_MAP_ID: string = import.meta.env.VITE_GOOGLE_MAPS_MAP_ID || "DEMO_MAP_ID";

const CALLBACK = "__kamataGoogleMapsLoaded";

/** 読み込む URL（loading=async で、読み込み終わったら callback を呼ぶ） */
export function mapsScriptUrl(key: string): string {
  const params = new URLSearchParams({ key, v: "weekly", loading: "async", callback: CALLBACK, language: "ja", region: "JP" });
  return `https://maps.googleapis.com/maps/api/js?${params}`;
}

let loading: Promise<void> | null = null;

/** 1 回だけ読み込む。CSP の nonce は、ページにある nonce 付きの script から写す */
export function loadGoogleMaps(key: string): Promise<void> {
  loading ??= new Promise<void>((resolve, reject) => {
    (window as unknown as Record<string, () => void>)[CALLBACK] = () => resolve();
    const script = document.createElement("script");
    script.src = mapsScriptUrl(key);
    script.async = true;
    const nonce = document.querySelector<HTMLScriptElement>("script[nonce]")?.nonce;
    if (nonce) script.nonce = nonce;
    script.onerror = () => {
      loading = null; // 次に開いたときにやり直せるようにする
      reject(new Error("Google の地図を読み込めませんでした"));
    };
    document.head.append(script);
  });
  return loading;
}
