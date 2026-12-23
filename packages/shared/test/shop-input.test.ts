import { describe, expect, it } from "vitest";
import { loginSchema, SHOP_LIMITS, shopInputSchema, type ShopInput } from "@kamata/shared";

const publishable: ShopInput = {
  name: "テスト酒場",
  introduction: "羽根つき餃子が名物",
  address: "東京都大田区蒲田5丁目",
  areaId: 1,
  status: "published",
};

/** 失敗したときの、項目ごとのメッセージ */
function errorsOf(input: unknown): Record<string, string[]> {
  const result = shopInputSchema.safeParse(input);
  if (result.success) return {};
  const errors: Record<string, string[]> = {};
  for (const issue of result.error.issues) {
    (errors[issue.path.join(".")] ??= []).push(issue.message);
  }
  return errors;
}

describe("店舗の入力", () => {
  it("下書きは店名だけで保存でき、未入力の項目は null / 空配列になる", () => {
    expect(shopInputSchema.parse({ name: "気になる店" })).toEqual({
      name: "気になる店",
      introduction: null,
      address: null,
      latitude: null,
      longitude: null,
      googlePlaceId: null,
      areaId: null,
      genreIds: [],
      seatTypes: [],
      budgetLunch: null,
      budgetDinner: null,
      businessHours: null,
      regularHoliday: null,
      websiteUrl: null,
      instagramUrl: null,
      xUrl: null,
      tabelogUrl: null,
      visitedOn: null,
      status: "draft",
      menus: [],
    });
  });

  it("店名は必須で、前後の空白は除かれる", () => {
    expect(errorsOf({ name: "   " }).name).toBeDefined();
    expect(shopInputSchema.parse({ name: "  テスト酒場 " }).name).toBe("テスト酒場");
  });

  it("空文字は null として扱う", () => {
    const shop = shopInputSchema.parse({ name: "店", introduction: "  ", websiteUrl: "", businessHours: "" });
    expect(shop).toMatchObject({ introduction: null, websiteUrl: null, businessHours: null });
  });

  it("公開には紹介文・住所・エリアが必要", () => {
    expect(shopInputSchema.safeParse(publishable).success).toBe(true);
    expect(Object.keys(errorsOf({ name: "店", status: "published" })).sort()).toEqual([
      "address",
      "areaId",
      "introduction",
    ]);
    expect(errorsOf({ ...publishable, introduction: "  " }).introduction).toEqual(["公開するには紹介文が必要です"]);
  });

  it("URL は http(s) のみ受け付け、正規化して返す", () => {
    for (const bad of ["javascript:alert(1)", "ftp://example.com", "example.com", "data:text/html,x"]) {
      expect(errorsOf({ name: "店", websiteUrl: bad }).websiteUrl).toBeDefined();
    }
    const shop = shopInputSchema.parse({
      name: "店",
      websiteUrl: "HTTPS://Example.com",
      instagramUrl: " https://www.instagram.com/kamata ",
      xUrl: "http://x.com/kamata",
    });
    expect(shop).toMatchObject({
      websiteUrl: "https://example.com/",
      instagramUrl: "https://www.instagram.com/kamata",
      xUrl: "http://x.com/kamata",
    });
  });

  it("席タイプ・ジャンルの重複は除く", () => {
    const shop = shopInputSchema.parse({
      name: "店",
      seatTypes: ["counter", "counter", "table"],
      genreIds: [3, 1, 3],
    });
    expect(shop.seatTypes).toEqual(["counter", "table"]);
    expect(shop.genreIds).toEqual([3, 1]);
  });

  it("存在しない席タイプ・予算帯は受け付けない", () => {
    expect(errorsOf({ name: "店", seatTypes: ["sofa"] })["seatTypes.0"]).toBeDefined();
    expect(errorsOf({ name: "店", budgetDinner: "free" }).budgetDinner).toBeDefined();
  });

  it("ジャンル・メニューの件数に上限がある", () => {
    const tooManyGenres = Array.from({ length: SHOP_LIMITS.genres + 1 }, (_, i) => i + 1);
    expect(errorsOf({ name: "店", genreIds: tooManyGenres }).genreIds).toBeDefined();

    const tooManyMenus = Array.from({ length: SHOP_LIMITS.menus + 1 }, (_, i) => ({ name: `メニュー${i}` }));
    expect(errorsOf({ name: "店", menus: tooManyMenus }).menus).toBeDefined();
  });

  it("緯度と経度は両方そろえる", () => {
    expect(errorsOf({ name: "店", latitude: 35.56 }).latitude).toEqual(["緯度と経度は両方入力してください"]);
    expect(shopInputSchema.parse({ name: "店", latitude: 35.5626, longitude: 139.7161 })).toMatchObject({
      latitude: 35.5626,
      longitude: 139.7161,
    });
  });

  it("訪問日は YYYY-MM-DD の実在する日付", () => {
    expect(shopInputSchema.parse({ name: "店", visitedOn: "2026-12-20" }).visitedOn).toBe("2026-12-20");
    expect(errorsOf({ name: "店", visitedOn: "2026-13-01" }).visitedOn).toBeDefined();
    expect(errorsOf({ name: "店", visitedOn: "2026/12/20" }).visitedOn).toBeDefined();
  });

  it("メニューの価格は 0 以上の整数で、未入力は null", () => {
    expect(errorsOf({ name: "店", menus: [{ name: "餃子", price: -1 }] })["menus.0.price"]).toBeDefined();
    expect(errorsOf({ name: "店", menus: [{ name: "餃子", price: 1.5 }] })["menus.0.price"]).toBeDefined();
    expect(shopInputSchema.parse({ name: "店", menus: [{ name: "餃子" }] }).menus).toEqual([
      { name: "餃子", comment: null, price: null },
    ]);
  });
});

describe("ログインの入力", () => {
  it("メールアドレスは小文字にし、前後の空白を除く", () => {
    expect(loginSchema.parse({ email: "  Owner@Example.com ", password: "x" }).email).toBe("owner@example.com");
  });

  it("形式が誤っていれば日本語のメッセージを返す", () => {
    const result = loginSchema.safeParse({ email: "not-an-email", password: "" });
    expect(result.success).toBe(false);
    expect(result.error?.issues.map((i) => i.message)).toEqual([
      "メールアドレスの形式が正しくありません",
      "パスワードを入力してください",
    ]);
  });
});
