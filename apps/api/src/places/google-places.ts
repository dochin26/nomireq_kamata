/**
 * Google の Places API (New)・Geocoding API を API サーバーから呼ぶ（管理画面の場所の連携用）。
 * キーはサーバーの環境変数（GOOGLE_MAPS_SERVER_KEY）だけに置き、ブラウザには出さない。
 *
 * Google の利用規約により、ここで取った住所・緯度経度は店舗に保存しない（保存してよいのは place_id だけ。
 * 緯度経度の一時的な保存も 30 日まで）。管理画面では Google の地図の上に参考として出すだけにし、
 * 店舗の住所・緯度経度は管理者が入力する・地図で置く・現在地を使うのどれかで決める。
 * テストでは fetch を差し替えて、Google には問い合わせない。
 */

/** 候補を蒲田の近くに寄せる（JR 蒲田駅のあたりを中心に半径 3km） */
export const KAMATA_CENTER = { latitude: 35.5626, longitude: 139.716 } as const;
const BIAS_RADIUS_METERS = 3000;
const TIMEOUT_MS = 8000;

export type PlaceSuggestion = { placeId: string; name: string; address: string };
export type PlaceDetail = { placeId: string; name: string; address: string; latitude: number; longitude: number };
export type GeoPoint = { latitude: number; longitude: number };

export interface PlacesClient {
  /** 店名などの入力から候補を出す。sessionToken は候補の表示から詳細の取得までを 1 回の検索として数えてもらうためのもの */
  autocomplete(input: string, sessionToken: string): Promise<PlaceSuggestion[]>;
  /** 場所の詳細（住所・緯度経度）。見つからなければ null */
  details(placeId: string, sessionToken: string | undefined): Promise<PlaceDetail | null>;
  /** 住所から緯度経度を求める。見つからなければ null */
  geocode(address: string): Promise<GeoPoint | null>;
}

/** Google の応答が失敗したとき（キーの設定の誤り・利用の上限など） */
export class PlacesApiError extends Error {}

/**
 * Google の住所は「日本、〒144-0052 東京都大田区…」の形なので、国名と郵便番号を外す
 * （店舗の住所の欄は「東京都大田区…」から書く）
 */
export function cleanJapaneseAddress(address: string): string {
  return address
    .replace(/^日本、\s*/, "")
    .replace(/^〒\s*\d{3}-?\d{4}\s*/, "")
    .trim();
}

type Fetch = typeof fetch;

export function createGooglePlacesClient(apiKey: string, fetchImpl: Fetch = fetch): PlacesClient {
  async function call<T>(url: string, init: RequestInit = {}): Promise<{ status: number; body: T }> {
    let res: Response;
    try {
      res = await fetchImpl(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch (e) {
      throw new PlacesApiError(`Google に接続できませんでした: ${(e as Error).message}`);
    }
    const body = (await res.json().catch(() => ({}))) as T;
    return { status: res.status, body };
  }

  return {
    async autocomplete(input, sessionToken) {
      const { status, body } = await call<{
        suggestions?: { placePrediction?: { placeId: string; structuredFormat?: { mainText?: { text: string }; secondaryText?: { text: string } }; text?: { text: string } } }[];
        error?: { message?: string };
      }>("https://places.googleapis.com/v1/places:autocomplete", {
        method: "POST",
        headers: { "content-type": "application/json", "x-goog-api-key": apiKey },
        body: JSON.stringify({
          input,
          sessionToken,
          languageCode: "ja",
          regionCode: "jp",
          includedRegionCodes: ["jp"],
          locationBias: { circle: { center: KAMATA_CENTER, radius: BIAS_RADIUS_METERS } },
        }),
      });
      if (status !== 200) throw new PlacesApiError(`候補の取得に失敗しました（${status}）: ${body.error?.message ?? ""}`);
      return (body.suggestions ?? []).flatMap(({ placePrediction: p }) =>
        p
          ? [
              {
                placeId: p.placeId,
                name: p.structuredFormat?.mainText?.text ?? p.text?.text ?? "",
                address: cleanJapaneseAddress(p.structuredFormat?.secondaryText?.text ?? ""),
              },
            ]
          : [],
      );
    },

    async details(placeId, sessionToken) {
      const params = new URLSearchParams({ languageCode: "ja", regionCode: "jp" });
      if (sessionToken) params.set("sessionToken", sessionToken);
      const { status, body } = await call<{
        id: string;
        displayName?: { text: string };
        formattedAddress?: string;
        location?: { latitude: number; longitude: number };
        error?: { message?: string };
      }>(`https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}?${params}`, {
        // 必要な項目だけを頼む（頼んだ項目によって料金が変わる）
        headers: { "x-goog-api-key": apiKey, "x-goog-fieldmask": "id,displayName,formattedAddress,location" },
      });
      if (status === 404) return null;
      if (status !== 200) throw new PlacesApiError(`場所の取得に失敗しました（${status}）: ${body.error?.message ?? ""}`);
      if (!body.location) return null;
      return {
        placeId: body.id,
        name: body.displayName?.text ?? "",
        address: cleanJapaneseAddress(body.formattedAddress ?? ""),
        latitude: body.location.latitude,
        longitude: body.location.longitude,
      };
    },

    async geocode(address) {
      // Geocoding API はキーを URL のクエリで受け取る形なので、ここだけはキーが URL に入る（サーバーからの呼び出しなので
      // ブラウザには出ない）。キーが残らないよう、この URL はログやエラーの文言に出さないこと
      const params = new URLSearchParams({ address, key: apiKey, language: "ja", region: "jp" });
      const { status, body } = await call<{
        status: string;
        results?: { geometry: { location: { lat: number; lng: number } } }[];
        error_message?: string;
      }>(`https://maps.googleapis.com/maps/api/geocode/json?${params}`);
      if (body.status === "ZERO_RESULTS") return null;
      if (status !== 200 || body.status !== "OK") {
        throw new PlacesApiError(`住所から位置を求められませんでした（${body.status ?? status}）: ${body.error_message ?? ""}`);
      }
      const location = body.results?.[0]?.geometry.location;
      return location ? { latitude: location.lat, longitude: location.lng } : null;
    },
  };
}
