/** 店舗の位置の入力（画面から切り離してテストする） */

/** 地図の最初の中心（JR 蒲田駅のあたり） */
export const KAMATA_CENTER = { latitude: 35.5626, longitude: 139.716 } as const;

/** 緯度経度を小数 7 桁（約 1cm）に丸める。地図のタップ・現在地で出る長い小数を入力欄に入れないため */
export function roundCoordinate(value: number): number {
  return Math.round(value * 1e7) / 1e7;
}

/** 入力欄の緯度経度が、地図に出せる値か */
export function hasValidPosition(latitude: number | null, longitude: number | null): latitude is number {
  return (
    latitude !== null &&
    longitude !== null &&
    Number.isFinite(latitude) &&
    Number.isFinite(longitude) &&
    Math.abs(latitude) <= 90 &&
    Math.abs(longitude) <= 180
  );
}

/** 現在地の取得に失敗したときの文言 */
export function geolocationErrorMessage(error: { code: number }): string {
  switch (error.code) {
    case 1:
      return "現在地の利用が許可されていません。ブラウザの設定で位置情報を許可してください";
    case 3:
      return "現在地を取得できませんでした（時間切れ）。もう一度お試しください";
    default:
      return "現在地を取得できませんでした";
  }
}
