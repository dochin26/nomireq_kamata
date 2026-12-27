import { describe, expect, it } from "vitest";
import { budgetLabel, karaokeDetailLabel, karaokeLabel, paymentLabel, priceLabel, seatLabel } from "./format";

describe("公開サイトの表示", () => {
  it("カラオケは機種を並べ、機種不明はそのまま出す", () => {
    expect(karaokeLabel({ hasKaraoke: true, karaokeModels: ["dam", "joysound"] })).toBe("カラオケ DAM・JOYSOUND");
    expect(karaokeLabel({ hasKaraoke: true, karaokeModels: ["unknown"] })).toBe("カラオケ 機種不明");
    expect(karaokeLabel({ hasKaraoke: false, karaokeModels: [] })).toBe("カラオケなし");
  });

  it("店舗詳細のカラオケの欄は、あり（機種）/ なし", () => {
    expect(karaokeDetailLabel({ hasKaraoke: true, karaokeModels: ["dam", "joysound"] })).toBe("あり（DAM・JOYSOUND）");
    expect(karaokeDetailLabel({ hasKaraoke: true, karaokeModels: ["unknown"] })).toBe("あり（機種不明）");
    expect(karaokeDetailLabel({ hasKaraoke: false, karaokeModels: [] })).toBe("なし");
  });

  it("予算は夜を先に、あるものだけ出す", () => {
    expect(budgetLabel({ budgetLunch: "under_1000", budgetDinner: "2000_3000" })).toBe("夜 2,000〜3,000円 / 昼 〜1,000円");
    expect(budgetLabel({ budgetLunch: null, budgetDinner: "over_5000" })).toBe("夜 5,000円〜");
    expect(budgetLabel({ budgetLunch: null, budgetDinner: null })).toBeNull();
  });

  it("席タイプは登録順に並べ、なければ null", () => {
    expect(seatLabel({ seatTypes: ["counter", "standing"] })).toBe("カウンター・立ち飲み");
    expect(seatLabel({ seatTypes: [] })).toBeNull();
  });

  it("メニューの価格は桁区切りの円で、なければ null", () => {
    expect(priceLabel(1200)).toBe("1,200円");
    expect(priceLabel(0)).toBe("0円");
    expect(priceLabel(null)).toBeNull();
  });

  it("決済方法は「・」でつなぎ、なければ null", () => {
    expect(paymentLabel({ paymentMethods: ["cash", "credit", "paypay"] })).toBe("現金・クレジット・PayPay");
    expect(paymentLabel({ paymentMethods: ["paypay"] })).toBe("PayPay");
    expect(paymentLabel({ paymentMethods: [] })).toBeNull();
  });
});
