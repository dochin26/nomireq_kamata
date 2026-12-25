import { describe, expect, it } from "vitest";
import { geolocationErrorMessage, hasValidPosition, roundCoordinate } from "./location";

describe("店舗の位置の入力", () => {
  it("緯度経度は小数 7 桁に丸める", () => {
    expect(roundCoordinate(35.562612345678)).toBe(35.5626123);
    expect(roundCoordinate(139.7)).toBe(139.7);
  });

  it("地図に出せる値か（空・範囲外・数でない値は出さない）", () => {
    expect(hasValidPosition(35.56, 139.71)).toBe(true);
    expect(hasValidPosition(null, 139.71)).toBe(false);
    expect(hasValidPosition(35.56, null)).toBe(false);
    expect(hasValidPosition(91, 139.71)).toBe(false);
    expect(hasValidPosition(Number.NaN, 139.71)).toBe(false);
  });

  it("現在地の取得の失敗は、理由に合わせて伝える", () => {
    expect(geolocationErrorMessage({ code: 1 })).toMatch(/許可/);
    expect(geolocationErrorMessage({ code: 3 })).toMatch(/時間切れ/);
    expect(geolocationErrorMessage({ code: 2 })).toBe("現在地を取得できませんでした");
  });
});
