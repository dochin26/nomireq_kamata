import { shopInputSchema, shopUpdateSchema } from "@kamata/shared";
import { describe, expect, it } from "vitest";
import type { MasterItem, ShopDetail } from "./api";
import {
  draftTextSummary,
  emptyShopForm,
  formFromShop,
  isFormDirty,
  moveMenu,
  newMenuRow,
  selectableItems,
  setHasKaraoke,
  toggleInList,
  toggleKaraokeModel,
  toShopInput,
  toShopUpdateInput,
  validateShopForm,
} from "./shop-form";

const detail: ShopDetail = {
  id: 1,
  name: "蒲田酒場",
  introduction: null,
  address: "東京都大田区蒲田5丁目",
  latitude: 35.5626,
  longitude: 139.7161,
  googlePlaceId: "place-1",
  areaId: 2,
  genreIds: [3, 1],
  seatTypes: ["counter"],
  hasKaraoke: true,
  karaokeModels: ["dam"],
  paymentMethods: ["cash", "paypay"],
  budgetLunch: null,
  budgetDinner: "2000_3000",
  businessHours: null,
  regularHoliday: "日曜",
  websiteUrl: null,
  instagramUrl: "https://instagram.com/kamata",
  xUrl: null,
  tabelogUrl: null,
  visitedOn: "2026-12-20",
  status: "draft",
  menus: [{ name: "餃子", comment: null, price: 400 }],
  images: [{ id: 1, small: "/img/shops/1/x-s.webp", large: "/img/shops/1/x-l.webp" }],
  firstPublishedAt: null,
  createdAt: "2026-12-24T00:00:00.000Z",
  updatedAt: "2026-12-24T01:00:00.000Z",
};

describe("フォームと API の値の変換", () => {
  it("取得した店舗をフォームにすると、null の文字列は空欄になり、編集しない項目も持っておく", () => {
    const form = formFromShop(detail);
    expect(form).toMatchObject({ introduction: "", businessHours: "", regularHoliday: "日曜", websiteUrl: "" });
    expect(form.googlePlaceId).toBe("place-1"); // #8 で編集する項目
    expect(form.visitedOn).toBe("2026-12-20");
    expect(form.menus).toEqual([{ key: expect.any(String), name: "餃子", comment: "", price: 400 }]);
  });

  it("フォーム → API → フォームで値が変わらない（空欄は null として送られる）", () => {
    const parsed = shopInputSchema.parse(toShopInput(formFromShop(detail)));
    // 画像は店舗の保存とは別の API で扱うので、店舗の保存では送らない
    const { id: _id, firstPublishedAt: _f, createdAt: _c, updatedAt: _u, images: _i, ...input } = detail;
    expect(parsed).toEqual(input);
  });

  it("送る値にはメニューのキーを含めない", () => {
    const form = { ...emptyShopForm(), name: "店", menus: [newMenuRow({ name: "餃子" })] };
    expect(toShopInput(form).menus).toEqual([{ name: "餃子", comment: "", price: null }]);
  });

  it("更新では全項目と、編集を始めたときの更新日時を送る（更新用スキーマを通る）", () => {
    const input = toShopUpdateInput(formFromShop(detail), detail.updatedAt);
    expect(shopUpdateSchema.safeParse(input).success).toBe(true);
    expect(input.expectedUpdatedAt).toBe(detail.updatedAt);
  });

  it("空のフォームも更新用スキーマの全項目そろっている（店名だけ足せば通る）", () => {
    const input = toShopUpdateInput({ ...emptyShopForm(), name: "店" }, detail.updatedAt);
    expect(shopUpdateSchema.safeParse(input).success).toBe(true);
  });
});

describe("送信前の検証", () => {
  it("問題がなければ null、あれば項目ごとのエラー", () => {
    expect(validateShopForm({ ...emptyShopForm(), name: "店" })).toBeNull();
    expect(validateShopForm({ ...emptyShopForm(), name: "店", status: "published" })).toMatchObject({
      introduction: ["公開するには紹介文が必要です"],
      latitude: ["公開するには地図の位置（緯度・経度）が必要です"],
    });
  });
});

describe("カラオケ", () => {
  it("「あり」以外にしたら、機種の選択を空にする", () => {
    const form = { ...emptyShopForm(), hasKaraoke: true, karaokeModels: ["dam", "joysound"] as const };
    expect(setHasKaraoke({ ...form, karaokeModels: [...form.karaokeModels] }, false).karaokeModels).toEqual([]);
    expect(setHasKaraoke({ ...form, karaokeModels: [...form.karaokeModels] }, null).karaokeModels).toEqual([]);
    expect(setHasKaraoke({ ...form, karaokeModels: [...form.karaokeModels] }, true).karaokeModels).toEqual(["dam", "joysound"]);
  });

  it("「機種不明」を選ぶとほかの機種は外れ、ほかの機種を選ぶと「機種不明」は外れる", () => {
    expect(toggleKaraokeModel(["dam", "joysound"], "unknown", true)).toEqual(["unknown"]);
    expect(toggleKaraokeModel(["unknown"], "dam", true)).toEqual(["dam"]);
    expect(toggleKaraokeModel(["dam"], "joysound", true)).toEqual(["dam", "joysound"]);
    expect(toggleKaraokeModel(["dam", "joysound"], "dam", false)).toEqual(["joysound"]);
  });
});

describe("選択肢", () => {
  const items: MasterItem[] = [
    { id: 1, name: "東口", slug: "higashiguchi", sortOrder: 10, isActive: true, shopCount: 0, publishedShopCount: 0 },
    { id: 2, name: "西口", slug: "nishiguchi", sortOrder: 20, isActive: false, shopCount: 1, publishedShopCount: 1 },
    { id: 3, name: "京急蒲田", slug: "keikyu-kamata", sortOrder: 30, isActive: false, shopCount: 0, publishedShopCount: 0 },
  ];

  it("表示中の項目と、既に選ばれている非表示の項目だけを出す", () => {
    expect(selectableItems(items, []).map((i) => i.name)).toEqual(["東口"]);
    expect(selectableItems(items, [2]).map((i) => i.name)).toEqual(["東口", "西口"]);
  });

  it("複数選択の切り替え", () => {
    expect(toggleInList([1, 2], 3, true)).toEqual([1, 2, 3]);
    expect(toggleInList([1, 2], 1, false)).toEqual([2]);
    expect(toggleInList([1, 2], 2, true)).toEqual([1, 2]);
  });
});

describe("おすすめメニューの並び替え", () => {
  const menus = [newMenuRow({ name: "A" }), newMenuRow({ name: "B" }), newMenuRow({ name: "C" })];

  it("上下に入れ替え、端では動かさない", () => {
    expect(moveMenu(menus, 1, -1).map((m) => m.name)).toEqual(["B", "A", "C"]);
    expect(moveMenu(menus, 1, 1).map((m) => m.name)).toEqual(["A", "C", "B"]);
    expect(moveMenu(menus, 0, -1).map((m) => m.name)).toEqual(["A", "B", "C"]);
    expect(moveMenu(menus, 2, 1).map((m) => m.name)).toEqual(["A", "B", "C"]);
  });

  it("メニューの行ごとに別のキーが付く", () => {
    expect(new Set(menus.map((m) => m.key)).size).toBe(3);
  });
});

describe("変更の有無", () => {
  it("同じ内容なら変更なし（メニューのキーが違っても）", () => {
    expect(isFormDirty(formFromShop(detail), formFromShop(detail))).toBe(false);
  });

  it("どれか 1 項目でも変われば変更あり", () => {
    const initial = formFromShop(detail);
    expect(isFormDirty({ ...initial, regularHoliday: "月曜" }, initial)).toBe(true);
    expect(isFormDirty({ ...initial, menus: [] }, initial)).toBe(true);
    expect(isFormDirty({ ...initial, hasKaraoke: false, karaokeModels: [] }, initial)).toBe(true);
  });
});

describe("読み込む前の入力内容", () => {
  it("文章の項目とおすすめメニューを、コピーしやすいテキストにする", () => {
    const form = {
      ...emptyShopForm(),
      name: "蒲田酒場",
      introduction: "長い紹介文\n2行目",
      menus: [newMenuRow({ name: "餃子", price: 400, comment: "名物" }), newMenuRow({ name: "" })],
    };
    expect(draftTextSummary(form)).toBe(
      "【店名】\n蒲田酒場\n\n【紹介文】\n長い紹介文\n2行目\n\n【おすすめメニュー】\n・餃子（400円） 名物",
    );
  });

  it("何も入力されていなければ空", () => {
    expect(draftTextSummary(emptyShopForm())).toBe("");
  });
});
