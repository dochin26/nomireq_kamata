/**
 * 店舗フォームの値と、API とのやり取りの変換（画面から切り離してテストする）。
 * 検証のルールは共有スキーマ（shopInputSchema）に任せ、ここではフォームの扱い方だけを決める。
 */
import {
  type BudgetRange,
  type FieldErrors,
  type KaraokeModel,
  type PaymentMethod,
  type SeatType,
  type ShopInput,
  shopInputSchema,
  type ShopStatus,
  type ShopUpdateInput,
  toFieldErrors,
} from "@kamata/shared";
import type { MasterItem, ShopDetail } from "./api";
import { moveItem } from "./list-order";

export type MenuRow = {
  /** 並び替え・削除で React が行を見分けるためのキー（API には送らない） */
  key: string;
  name: string;
  comment: string;
  price: number | null;
};

export type ShopFormState = {
  name: string;
  introduction: string;
  address: string;
  latitude: number | null;
  longitude: number | null;
  /** #8（Google Places）で入れる。#5 の画面では編集しないが、保存時に消さないよう持っておく */
  googlePlaceId: string | null;
  areaId: number | null;
  genreIds: number[];
  seatTypes: SeatType[];
  paymentMethods: PaymentMethod[];
  hasKaraoke: boolean | null;
  karaokeModels: KaraokeModel[];
  budgetLunch: BudgetRange | null;
  budgetDinner: BudgetRange | null;
  businessHours: string;
  regularHoliday: string;
  websiteUrl: string;
  instagramUrl: string;
  xUrl: string;
  tabelogUrl: string;
  /** #12 で入力欄を作る。#5 の画面では編集しないが、保存時に消さないよう持っておく */
  visitedOn: string | null;
  status: ShopStatus;
  menus: MenuRow[];
};

let menuKeySeq = 0;
export function newMenuRow(values: Partial<Omit<MenuRow, "key">> = {}): MenuRow {
  menuKeySeq += 1;
  return { key: `menu-${menuKeySeq}`, name: "", comment: "", price: null, ...values };
}

export function emptyShopForm(): ShopFormState {
  return {
    name: "",
    introduction: "",
    address: "",
    latitude: null,
    longitude: null,
    googlePlaceId: null,
    areaId: null,
    genreIds: [],
    seatTypes: [],
    paymentMethods: [],
    hasKaraoke: null,
    karaokeModels: [],
    budgetLunch: null,
    budgetDinner: null,
    businessHours: "",
    regularHoliday: "",
    websiteUrl: "",
    instagramUrl: "",
    xUrl: "",
    tabelogUrl: "",
    visitedOn: null,
    status: "draft",
    menus: [],
  };
}

/** 取得した店舗をフォームの値にする（null の文字列項目は空欄にする） */
export function formFromShop(shop: ShopDetail): ShopFormState {
  return {
    name: shop.name,
    introduction: shop.introduction ?? "",
    address: shop.address ?? "",
    latitude: shop.latitude,
    longitude: shop.longitude,
    googlePlaceId: shop.googlePlaceId,
    areaId: shop.areaId,
    genreIds: shop.genreIds,
    seatTypes: shop.seatTypes,
    paymentMethods: shop.paymentMethods,
    hasKaraoke: shop.hasKaraoke,
    karaokeModels: shop.karaokeModels,
    budgetLunch: shop.budgetLunch,
    budgetDinner: shop.budgetDinner,
    businessHours: shop.businessHours ?? "",
    regularHoliday: shop.regularHoliday ?? "",
    websiteUrl: shop.websiteUrl ?? "",
    instagramUrl: shop.instagramUrl ?? "",
    xUrl: shop.xUrl ?? "",
    tabelogUrl: shop.tabelogUrl ?? "",
    visitedOn: shop.visitedOn,
    status: shop.status,
    menus: shop.menus.map((m) => newMenuRow({ name: m.name, comment: m.comment ?? "", price: m.price })),
  };
}

/**
 * API に送る値（全項目）。空欄の扱い（前後の空白を除いて空なら null）は共有スキーマに任せ、ここでは形だけをそろえる。
 * 更新では全項目が必要なので、登録でも同じ形で送る。
 */
export function toShopInput(form: ShopFormState): Required<ShopInput> {
  const { menus, ...rest } = form;
  return {
    ...rest,
    menus: menus.map(({ name, comment, price }) => ({ name, comment, price })),
  };
}

export function toShopUpdateInput(form: ShopFormState, expectedUpdatedAt: string): ShopUpdateInput {
  return { ...toShopInput(form), expectedUpdatedAt };
}

/** 送信前の検証。問題がなければ null（API と同じ共有スキーマで検証する） */
export function validateShopForm(form: ShopFormState): FieldErrors | null {
  const result = shopInputSchema.safeParse(toShopInput(form));
  return result.success ? null : toFieldErrors(result.error);
}

/** <input type="number"> の値。空欄や数値でない入力（valueAsNumber が NaN）は null にする（0 にしない） */
export function numberFromInput(input: HTMLInputElement): number | null {
  return Number.isNaN(input.valueAsNumber) ? null : input.valueAsNumber;
}

/** カラオケの有無を変える。「あり」以外にしたら、機種の選択を空にする（API は「あり」以外の機種を受け付けない） */
export function setHasKaraoke(form: ShopFormState, hasKaraoke: boolean | null): ShopFormState {
  return { ...form, hasKaraoke, karaokeModels: hasKaraoke === true ? form.karaokeModels : [] };
}

/**
 * カラオケの機種のチェックを切り替える。
 * 「機種不明」とほかの機種は同時に選べないので、片方を選んだらもう片方は外す。
 */
export function toggleKaraokeModel(models: readonly KaraokeModel[], model: KaraokeModel, checked: boolean): KaraokeModel[] {
  if (!checked) return models.filter((m) => m !== model);
  if (model === "unknown") return ["unknown"];
  return [...models.filter((m) => m !== "unknown" && m !== model), model];
}

/** 複数選択のチェックを切り替える（並び順は選んだ順） */
export function toggleInList<T>(list: readonly T[], value: T, checked: boolean): T[] {
  const without = list.filter((v) => v !== value);
  return checked ? [...without, value] : without;
}

/**
 * 選択肢に出すエリア・ジャンル。表示中の項目と、この店舗で既に選ばれている非表示の項目だけを出す
 * （既に選ばれている項目を勝手に外さないため。API も同じルールで受け付ける）。
 */
export function selectableItems(items: readonly MasterItem[], selectedIds: readonly number[]): MasterItem[] {
  return items.filter((item) => item.isActive || selectedIds.includes(item.id));
}

/** おすすめメニューの並び替え（上へ -1 / 下へ +1）。範囲外なら何もしない */
export function moveMenu(menus: readonly MenuRow[], index: number, delta: -1 | 1): MenuRow[] {
  return moveItem(menus, index, delta);
}

/** 入力に変更があるか（送る値で比べるので、メニューのキーの違いは無視する） */
export function isFormDirty(form: ShopFormState, initial: ShopFormState): boolean {
  return JSON.stringify(toShopInput(form)) !== JSON.stringify(toShopInput(initial));
}

/**
 * 「最新の内容を読み込む」前の入力内容のうち、書き直すのが大変な文章の項目を、コピーしやすいテキストにする。
 * 何も入力されていなければ空文字。
 */
export function draftTextSummary(form: ShopFormState): string {
  const lines: string[] = [];
  const add = (label: string, value: string) => {
    if (value.trim()) lines.push(`【${label}】\n${value.trim()}`);
  };
  add("店名", form.name);
  add("紹介文", form.introduction);
  add("住所", form.address);
  add("営業時間", form.businessHours);
  add("定休日", form.regularHoliday);
  const menus = form.menus
    .filter((m) => m.name.trim() || m.comment.trim())
    .map((m) => `・${m.name.trim()}${m.price === null ? "" : `（${m.price}円）`}${m.comment.trim() ? ` ${m.comment.trim()}` : ""}`);
  if (menus.length > 0) lines.push(`【おすすめメニュー】\n${menus.join("\n")}`);
  return lines.join("\n\n");
}
