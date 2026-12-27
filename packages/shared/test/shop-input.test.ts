import { describe, expect, it } from "vitest";
import {
  buildShopSearchText,
  loginSchema,
  masterCreateSchema,
  masterOrderSchema,
  masterUpdateSchema,
  normalizeForSearch,
  SHOP_LIMITS,
  SHOP_INPUT_KEYS,
  shopInputSchema,
  shopUpdateSchema,
  todayInTokyo,
  toFieldErrors,
  toSearchTerms,
  type ShopInput,
} from "@kamata/shared";

const publishable: ShopInput = {
  name: "テスト酒場",
  introduction: "羽根つき餃子が名物",
  address: "東京都大田区蒲田5丁目",
  areaId: 1,
  hasKaraoke: false,
  latitude: 35.5626,
  longitude: 139.7161,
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
  it("決済方法は現金・クレジット・PayPay から複数選べ、重複は除き、知らない値は受け付けない", () => {
    const ok = shopInputSchema.safeParse({ name: "店", paymentMethods: ["cash", "paypay", "cash"] });
    expect(ok.data?.paymentMethods).toEqual(["cash", "paypay"]);
    expect(shopInputSchema.safeParse({ name: "店", paymentMethods: ["bitcoin"] }).success).toBe(false);
    expect(shopInputSchema.safeParse({ name: "店" }).data?.paymentMethods).toEqual([]);
  });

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
      hasKaraoke: null,
      karaokeModels: [],
      paymentMethods: [],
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

  it("公開には紹介文・住所・エリア・カラオケの有無・緯度経度が必要", () => {
    expect(shopInputSchema.safeParse(publishable).success).toBe(true);
    expect(Object.keys(errorsOf({ name: "店", status: "published" })).sort()).toEqual([
      "address",
      "areaId",
      "hasKaraoke",
      "introduction",
      "latitude",
    ]);
    expect(errorsOf({ ...publishable, latitude: null, longitude: null }).latitude).toEqual([
      "公開するには地図の位置（緯度・経度）が必要です",
    ]);
    // 片方だけのときは「両方入力してください」だけを出す（公開時の必須エラーと二重にしない）
    expect(errorsOf({ ...publishable, longitude: null }).latitude).toEqual(["緯度と経度は両方入力してください"]);
    expect(errorsOf({ ...publishable, introduction: "  " }).introduction).toEqual(["公開するには紹介文が必要です"]);
    expect(errorsOf({ ...publishable, hasKaraoke: null }).hasKaraoke).toEqual(["公開するにはカラオケの有無が必要です"]);
  });

  describe("カラオケ", () => {
    it("下書きは未確認のまま保存できる", () => {
      expect(shopInputSchema.parse({ name: "店" })).toMatchObject({ hasKaraoke: null, karaokeModels: [] });
    });

    it("「あり」なら機種が 1 つ以上必要で、複数選べる（重複は除く）", () => {
      expect(errorsOf({ name: "店", hasKaraoke: true }).karaokeModels).toEqual([
        "カラオケの機種を選んでください（分からなければ「機種不明」）",
      ]);
      const shop = shopInputSchema.parse({ ...publishable, hasKaraoke: true, karaokeModels: ["dam", "joysound", "dam"] });
      expect(shop.karaokeModels).toEqual(["dam", "joysound"]);
    });

    it("「なし」「未確認」のときは機種を選べない", () => {
      for (const hasKaraoke of [false, null]) {
        expect(errorsOf({ name: "店", hasKaraoke, karaokeModels: ["dam"] }).karaokeModels).toEqual([
          "カラオケが「あり」のときだけ機種を選べます",
        ]);
      }
    });

    it("「機種不明」は単独でのみ選べる", () => {
      expect(shopInputSchema.parse({ name: "店", hasKaraoke: true, karaokeModels: ["unknown"] }).karaokeModels).toEqual([
        "unknown",
      ]);
      expect(errorsOf({ name: "店", hasKaraoke: true, karaokeModels: ["unknown", "dam"] }).karaokeModels).toEqual([
        "「機種不明」はほかの機種と同時に選べません",
      ]);
    });

    it("存在しない機種は受け付けない", () => {
      expect(errorsOf({ name: "店", hasKaraoke: true, karaokeModels: ["uga"] })["karaokeModels.0"]).toBeDefined();
    });
  });

  it("URL は http(s) のみ受け付ける", () => {
    for (const bad of ["javascript:alert(1)", "JavaScript:alert(1)", "ftp://example.com", "example.com", "data:text/html,x"]) {
      expect(errorsOf({ name: "店", websiteUrl: bad }).websiteUrl).toBeDefined();
    }
  });

  it("URL は入力のまま保存し、スキームだけ小文字にする（日本語のドメイン・パスも読める形のまま）", () => {
    const shop = shopInputSchema.parse({
      name: "店",
      websiteUrl: "HTTPS://Example.com/Menu",
      instagramUrl: " https://www.instagram.com/kamata ",
      xUrl: "http://x.com/kamata",
    });
    expect(shop).toMatchObject({
      websiteUrl: "https://Example.com/Menu",
      instagramUrl: "https://www.instagram.com/kamata",
      xUrl: "http://x.com/kamata",
    });
    expect(shopInputSchema.parse({ name: "店", websiteUrl: "https://例え.jp/パス" }).websiteUrl).toBe(
      "https://例え.jp/パス",
    );
  });

  it("URL の途中の空白は弾き、前後の空白だけなら取り除いて通す", () => {
    for (const bad of ["https://example.com/a b", "https://example.com/a\tb", "https://example.com/a　b"]) {
      expect(errorsOf({ name: "店", websiteUrl: bad }).websiteUrl).toEqual(["URL に空白を含めないでください"]);
    }
    expect(errorsOf({ name: "店", instagramUrl: "https://www.instagram.com/a b" }).instagramUrl).toEqual([
      "URL に空白を含めないでください",
    ]);
    expect(shopInputSchema.parse({ name: "店", websiteUrl: "  https://example.com/ab\n" }).websiteUrl).toBe(
      "https://example.com/ab",
    );
  });

  it("SNS・食べログの欄は、そのサービスのドメインだけを受け付ける", () => {
    const ok = shopInputSchema.parse({
      name: "店",
      instagramUrl: "https://instagram.com/kamata",
      xUrl: "https://twitter.com/kamata",
      tabelogUrl: "https://tabelog.com/tokyo/A1315/A131503/",
    });
    expect(ok.xUrl).toBe("https://twitter.com/kamata");
    expect(shopInputSchema.parse({ name: "店", tabelogUrl: "https://s.tabelog.com/tokyo/" }).tabelogUrl).toBeTruthy();

    expect(errorsOf({ name: "店", instagramUrl: "https://tabelog.com/tokyo/" }).instagramUrl).toEqual([
      "Instagram の URL を入力してください",
    ]);
    // 似た名前の別ドメインは通さない
    for (const bad of ["https://evilinstagram.com/x", "https://instagram.com.example.com/x"]) {
      expect(errorsOf({ name: "店", instagramUrl: bad }).instagramUrl).toBeDefined();
    }
    expect(errorsOf({ name: "店", xUrl: "https://example.com/x" }).xUrl).toEqual(["X の URL を入力してください"]);
    // 公式サイトの欄はドメインを問わない
    expect(shopInputSchema.parse({ name: "店", websiteUrl: "https://tabelog.com/x" }).websiteUrl).toBeTruthy();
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

  it("訪問日に未来の日付は指定できない（東京の今日までは可）", () => {
    const today = todayInTokyo();
    expect(shopInputSchema.parse({ name: "店", visitedOn: today }).visitedOn).toBe(today);
    expect(errorsOf({ name: "店", visitedOn: "2999-01-01" }).visitedOn).toEqual([
      "訪問日に未来の日付は指定できません",
    ]);
  });

  it("東京の今日の日付は、UTC では前日の時刻でも東京の日付になる", () => {
    // UTC 2026-12-23 15:30 は東京では 2026-12-24 00:30
    expect(todayInTokyo(new Date("2026-12-23T15:30:00Z"))).toBe("2026-12-24");
    expect(todayInTokyo(new Date("2026-12-23T14:59:59Z"))).toBe("2026-12-23");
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

describe("検索用の正規化", () => {
  it("ひらがな / カタカナ（全角・半角）の揺れが同じ文字列になる", () => {
    const expected = normalizeForSearch("らーめん");
    expect(normalizeForSearch("ラーメン")).toBe(expected);
    expect(normalizeForSearch("ﾗｰﾒﾝ")).toBe(expected);
    expect(normalizeForSearch("カラオケ")).toBe(normalizeForSearch("ｶﾗｵｹ"));
    expect(normalizeForSearch("ｶﾗｵｹ")).toBe("からおけ");
  });

  it("全角 / 半角の英数字と大文字・小文字の揺れが同じ文字列になる", () => {
    expect(normalizeForSearch("ＪＯＹ")).toBe("joy");
    expect(normalizeForSearch("JOYSOUND")).toBe(normalizeForSearch("ｊｏｙｓｏｕｎｄ"));
    expect(normalizeForSearch("ＤＡＭ ２台")).toBe("dam 2台");
  });

  it("濁点・半濁点付きの半角カナや「ヴ」も正しく変換する", () => {
    expect(normalizeForSearch("ｷﾞｮｳｻﾞ")).toBe("ぎょうざ");
    expect(normalizeForSearch("ﾊﾟｽﾀ")).toBe("ぱすた");
    expect(normalizeForSearch("ヴィーガン")).toBe("ゔぃーがん");
  });

  it("連続する空白・改行・全角空白は半角空白 1 つにまとめ、前後は除く", () => {
    expect(normalizeForSearch("  焼き\n\nとん　串  ")).toBe("焼き とん 串");
  });

  it("漢字・記号はそのまま残す", () => {
    expect(normalizeForSearch("羽根つき餃子・生ビール！")).toBe("羽根つき餃子・生びーる!");
  });

  it("店舗の検索用文字列は、店名・紹介文・エリア名・ジャンル名・おすすめメニュー名をつなげて正規化する", () => {
    const text = buildShopSearchText({
      name: "蒲田ﾗｰﾒﾝ",
      introduction: "ＪＯＹＳＯＵＮＤあり",
      areaName: "東口",
      genreNames: ["中華", "スナック"],
      menus: [{ name: "羽根つき餃子" }, { name: "ハイボール" }],
    });
    expect(text).toBe("蒲田らーめん joysoundあり 東口 中華 すなっく 羽根つき餃子 はいぼーる");
    expect(text.includes(normalizeForSearch("ラーメン"))).toBe(true);
    expect(text.includes(normalizeForSearch("ﾊｲﾎﾞｰﾙ"))).toBe(true);
    // ジャンル名でも当たる
    expect(text.includes(normalizeForSearch("ｽﾅｯｸ"))).toBe(true);
  });

  it("紹介文・エリア・ジャンル・メニューが空でも作れる", () => {
    expect(buildShopSearchText({ name: "店", introduction: null, areaName: null, genreNames: [], menus: [] })).toBe("店");
  });
});

describe("検索語の分割", () => {
  it("正規化したうえで空白区切りの語に分け、重複は除く", () => {
    expect(toSearchTerms("  ラーメン　餃子  ﾗｰﾒﾝ ")).toEqual(["らーめん", "餃子"]);
  });

  it("空・空白だけなら語はない", () => {
    expect(toSearchTerms("")).toEqual([]);
    expect(toSearchTerms(" 　\n")).toEqual([]);
  });

  it("% や _ は語の一部としてそのまま残す（SQL でのエスケープは呼び出し側で行う）", () => {
    expect(toSearchTerms("100% 生_ビール")).toEqual(["100%", "生_びーる"]);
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

describe("入力エラーの形式", () => {
  it("項目ごとのメッセージに、パスを . でつないだキーでまとめる", () => {
    const result = shopInputSchema.safeParse({ name: "", menus: [{ name: "" }], status: "published" });
    expect(result.success).toBe(false);
    const errors = toFieldErrors(result.error!);
    expect(errors.name).toEqual(["店名を入力してください"]);
    expect(errors["menus.0.name"]).toEqual(["メニュー名を入力してください"]);
    expect(Object.keys(errors)).toContain("introduction");
  });
});

describe("店舗の更新の入力", () => {
  const allKeys = () => ({
    ...shopInputSchema.parse({ name: "店" }),
    expectedUpdatedAt: "2026-12-24T10:00:00.000Z",
  });

  it("全項目と編集を始めたときの更新日時がそろっていれば通る", () => {
    const parsed = shopUpdateSchema.parse(allKeys());
    expect(parsed).toMatchObject({ name: "店", expectedUpdatedAt: "2026-12-24T10:00:00.000Z" });
  });

  it("送り忘れた項目は、黙って空にせず項目ごとのエラーにする", () => {
    const { websiteUrl: _w, hasKaraoke: _h, ...rest } = allKeys();
    const result = shopUpdateSchema.safeParse(rest);
    expect(result.success).toBe(false);
    expect(toFieldErrors(result.error!)).toEqual({
      websiteUrl: ["この項目を送ってください（更新では全項目が必要です）"],
      hasKaraoke: ["この項目を送ってください（更新では全項目が必要です）"],
    });
  });

  it("null は「空にする」として受け付ける", () => {
    expect(shopUpdateSchema.parse({ ...allKeys(), websiteUrl: null, hasKaraoke: null }).websiteUrl).toBeNull();
  });

  it("編集を始めたときの更新日時がない・形式が違うとエラー", () => {
    const { expectedUpdatedAt: _e, ...withoutTime } = allKeys();
    expect(toFieldErrors(shopUpdateSchema.safeParse(withoutTime).error!)).toHaveProperty("expectedUpdatedAt");
    expect(toFieldErrors(shopUpdateSchema.safeParse({ ...allKeys(), expectedUpdatedAt: "昨日" }).error!)).toEqual({
      expectedUpdatedAt: ["更新日時の形式が正しくありません"],
    });
  });

  it("登録と同じルール（公開時の必須項目など）で検証する", () => {
    const errors = toFieldErrors(shopUpdateSchema.safeParse({ ...allKeys(), status: "published" }).error!);
    expect(Object.keys(errors).sort()).toEqual(["address", "areaId", "hasKaraoke", "introduction", "latitude"]);
  });

  it("項目名の一覧は、登録の入力の項目と一致する", () => {
    expect([...SHOP_INPUT_KEYS].sort()).toEqual(Object.keys(shopInputSchema.parse({ name: "店" })).sort());
  });
});

describe("緯度・経度のエラーメッセージ", () => {
  it("範囲外は日本語のメッセージを返す", () => {
    const errors = toFieldErrors(shopInputSchema.safeParse({ name: "店", latitude: 91, longitude: 181 }).error!);
    expect(errors.latitude).toEqual(["緯度は -90〜90 の範囲で入力してください"]);
    expect(errors.longitude).toEqual(["経度は -180〜180 の範囲で入力してください"]);
  });
});

describe("エリア・ジャンルの入力", () => {
  it("名前と slug で追加できる（前後の空白は除く）", () => {
    expect(masterCreateSchema.parse({ name: " 焼き鳥 ", slug: " yakitori " })).toEqual({ name: "焼き鳥", slug: "yakitori" });
    expect(masterCreateSchema.parse({ name: "蒲田駅西口", slug: "kamata-nishi-2" }).slug).toBe("kamata-nishi-2");
  });

  it("slug は英小文字・数字をハイフンでつないだ形だけ", () => {
    for (const bad of ["Yakitori", "やきとり", "yaki_tori", "-yaki", "yaki-", "yaki--tori", "yaki tori", ""]) {
      expect(masterCreateSchema.safeParse({ name: "焼き鳥", slug: bad }).success, bad).toBe(false);
    }
  });

  it("名前は必須で、上限は 30 文字", () => {
    expect(toFieldErrors(masterCreateSchema.safeParse({ name: " ", slug: "a" }).error!).name).toEqual(["名前を入力してください"]);
    expect(masterCreateSchema.safeParse({ name: "あ".repeat(31), slug: "a" }).success).toBe(false);
  });

  it("変更は名前・slug・表示 / 非表示のいずれかが必要", () => {
    expect(masterUpdateSchema.parse({ isActive: false })).toEqual({ isActive: false });
    expect(masterUpdateSchema.parse({ name: "焼き鳥・串" })).toEqual({ name: "焼き鳥・串" });
    expect(masterUpdateSchema.parse({ slug: " yakitori " })).toEqual({ slug: "yakitori" });
    expect(masterUpdateSchema.safeParse({ slug: "Bad Slug" }).success).toBe(false);
    expect(masterUpdateSchema.safeParse({}).success).toBe(false);
  });

  it("並び順は重複のない ID の配列", () => {
    expect(masterOrderSchema.safeParse({ ids: [3, 1, 2] }).success).toBe(true);
    expect(masterOrderSchema.safeParse({ ids: [1, 1] }).success).toBe(false);
    expect(masterOrderSchema.safeParse({ ids: [] }).success).toBe(false);
  });
});
