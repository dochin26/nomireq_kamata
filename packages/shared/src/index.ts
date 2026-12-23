/**
 * API（apps/api）とフロント（apps/web）で共有する定数・Zod スキーマ。
 *
 * ビルドせずに TypeScript のまま参照する（本番の Node も型除去で直接読み込む）。
 * そのため、型注釈以外の TypeScript 固有の構文（enum など）は使わず、
 * 相対 import もしない（必要になったらビルド方式を見直す）。
 */
import { z } from "zod";

// ---------------------------------------------------------------------------
// 列挙値と表示名（DB の enum もここから作る）
// ---------------------------------------------------------------------------

export const SEAT_TYPES = ["standing", "counter", "table"] as const;
export type SeatType = (typeof SEAT_TYPES)[number];
export const SEAT_TYPE_LABELS: Record<SeatType, string> = {
  standing: "立ち飲み",
  counter: "カウンター",
  table: "テーブル",
};

export const BUDGET_RANGES = ["under_1000", "1000_2000", "2000_3000", "3000_5000", "over_5000"] as const;
export type BudgetRange = (typeof BUDGET_RANGES)[number];
export const BUDGET_RANGE_LABELS: Record<BudgetRange, string> = {
  under_1000: "〜1,000円",
  "1000_2000": "1,000〜2,000円",
  "2000_3000": "2,000〜3,000円",
  "3000_5000": "3,000〜5,000円",
  over_5000: "5,000円〜",
};

export const SHOP_STATUSES = ["draft", "published"] as const;
export type ShopStatus = (typeof SHOP_STATUSES)[number];
export const SHOP_STATUS_LABELS: Record<ShopStatus, string> = {
  draft: "下書き",
  published: "公開",
};

// ---------------------------------------------------------------------------
// 入力の上限
// ---------------------------------------------------------------------------

export const SHOP_LIMITS = {
  name: 100,
  introduction: 2000,
  address: 200,
  googlePlaceId: 300,
  freeText: 500, // 営業時間・定休日
  url: 2000,
  genres: 10,
  menus: 20,
  menuName: 100,
  menuComment: 200,
  menuPrice: 1_000_000,
} as const;

// ---------------------------------------------------------------------------
// 部品
// ---------------------------------------------------------------------------

/** 前後の空白を除き、空文字は null にする任意のテキスト */
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `${max}文字以内で入力してください`)
    .nullish()
    .transform((v) => (v ? v : null));

/**
 * 任意の URL。公開画面でリンクにするため http(s) のみ受け付ける（javascript: などによる XSS 対策）。
 * DB の CHECK 制約（小文字の ^https?://）に合わせ、`URL` で正規化して返す。
 */
const optionalHttpUrl = z
  .string()
  .trim()
  .max(SHOP_LIMITS.url, `${SHOP_LIMITS.url}文字以内で入力してください`)
  .nullish()
  .transform((v) => (v ? v : null))
  .pipe(
    z
      .url({ protocol: /^https?$/, error: "http:// または https:// で始まる URL を入力してください" })
      .transform((v) => new URL(v).href)
      .nullable(),
  );

const id = z.number().int().positive();

/** 重複を除いた配列にする */
const uniqueArray = <T extends z.ZodType>(item: T, max: number, label: string) =>
  z
    .array(item)
    .transform((values) => [...new Set(values)])
    .refine((values) => values.length <= max, `${label}は${max}件までです`);

// ---------------------------------------------------------------------------
// 管理者ログイン
// ---------------------------------------------------------------------------

export const loginSchema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .max(254)
    .pipe(z.email("メールアドレスの形式が正しくありません")),
  password: z.string().min(1, "パスワードを入力してください").max(256),
});
export type LoginInput = z.input<typeof loginSchema>;

// ---------------------------------------------------------------------------
// 店舗
// ---------------------------------------------------------------------------

export const shopMenuSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "メニュー名を入力してください")
    .max(SHOP_LIMITS.menuName, `${SHOP_LIMITS.menuName}文字以内で入力してください`),
  comment: optionalText(SHOP_LIMITS.menuComment),
  price: z
    .number()
    .int("価格は整数で入力してください")
    .min(0, "価格は0円以上で入力してください")
    .max(SHOP_LIMITS.menuPrice, "価格が大きすぎます")
    .nullish()
    .transform((v) => v ?? null),
});

/**
 * 店舗の登録・更新の入力。
 * 下書きは店名だけで保存でき、公開時は紹介文・住所・エリアが必須（DB の CHECK 制約と同じルール）。
 */
export const shopInputSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, "店名を入力してください")
      .max(SHOP_LIMITS.name, `${SHOP_LIMITS.name}文字以内で入力してください`),
    introduction: optionalText(SHOP_LIMITS.introduction),
    address: optionalText(SHOP_LIMITS.address),
    latitude: z.number().min(-90).max(90).nullish().transform((v) => v ?? null),
    longitude: z.number().min(-180).max(180).nullish().transform((v) => v ?? null),
    googlePlaceId: optionalText(SHOP_LIMITS.googlePlaceId),
    areaId: id.nullish().transform((v) => v ?? null),
    genreIds: uniqueArray(id, SHOP_LIMITS.genres, "ジャンル").default([]),
    seatTypes: uniqueArray(z.enum(SEAT_TYPES), SEAT_TYPES.length, "席タイプ").default([]),
    budgetLunch: z.enum(BUDGET_RANGES).nullish().transform((v) => v ?? null),
    budgetDinner: z.enum(BUDGET_RANGES).nullish().transform((v) => v ?? null),
    businessHours: optionalText(SHOP_LIMITS.freeText),
    regularHoliday: optionalText(SHOP_LIMITS.freeText),
    websiteUrl: optionalHttpUrl,
    instagramUrl: optionalHttpUrl,
    xUrl: optionalHttpUrl,
    tabelogUrl: optionalHttpUrl,
    /** 訪問日（YYYY-MM-DD）。null は未訪問 */
    visitedOn: z.iso
      .date("日付の形式が正しくありません")
      .nullish()
      .transform((v) => v ?? null),
    status: z.enum(SHOP_STATUSES).default("draft"),
    menus: z.array(shopMenuSchema).max(SHOP_LIMITS.menus, `おすすめメニューは${SHOP_LIMITS.menus}件までです`).default([]),
  })
  .superRefine((shop, ctx) => {
    if ((shop.latitude === null) !== (shop.longitude === null)) {
      ctx.addIssue({ code: "custom", path: ["latitude"], message: "緯度と経度は両方入力してください" });
    }
    if (shop.status === "published") {
      const required = [
        ["introduction", "公開するには紹介文が必要です"],
        ["address", "公開するには住所が必要です"],
        ["areaId", "公開するにはエリアが必要です"],
      ] as const;
      for (const [key, message] of required) {
        if (shop[key] === null) ctx.addIssue({ code: "custom", path: [key], message });
      }
    }
  });

/** フォームから送る値 */
export type ShopInput = z.input<typeof shopInputSchema>;
/** 検証・正規化後の値（API が DB に保存する形） */
export type ShopData = z.output<typeof shopInputSchema>;
