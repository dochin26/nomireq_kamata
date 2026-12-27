/**
 * API（apps/api）とフロント（apps/web）で共有する定数・Zod スキーマ。
 *
 * ■ 読み込み方式
 * ビルドせずに TypeScript のまま参照する（本番の Node も型除去で直接読み込む）。
 * そのため、型注釈以外の TypeScript 固有の構文（enum など）は使わず、相対 import もしない。
 * Node は node_modules の中にある .ts には型除去をしない（ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING）。
 * 今は pnpm のワークスペースが node_modules/@kamata/shared を packages/shared へのシンボリックリンクに
 * しているので動いている。`pnpm deploy` / `pnpm install --prod` のように依存を node_modules へ
 * 実ファイルとして複製する配置や、`--preserve-symlinks` での起動をする場合は、shared を tsc で
 * JS にビルドする方式に切り替えること（CI の起動確認で検知できる）。
 *
 * ■ フォームから値を渡すときの注意
 * 数値の項目（latitude / longitude / areaId / genreIds / menus[].price）は z.number() で受ける。
 * <input type="number"> の値は文字列なので、フォーム側で valueAsNumber を使い、空欄（NaN）は null に
 * してから渡すこと。z.coerce.number() は空欄を 0 にしてしまう（価格 0 円・エリア ID 0）ので使わない。
 */
import { z } from "zod";

// ---------------------------------------------------------------------------
// 列挙値と表示名（DB で許す値を決める CHECK 制約もここから作る）
// ---------------------------------------------------------------------------

export const SEAT_TYPES = ["standing", "counter", "table"] as const;
export type SeatType = (typeof SEAT_TYPES)[number];
export const SEAT_TYPE_LABELS: Record<SeatType, string> = {
  standing: "立ち飲み",
  counter: "カウンター",
  table: "テーブル",
};

/** 決済方法（複数選べる。空は未入力で、公開サイトには出さない） */
export const PAYMENT_METHODS = ["cash", "credit", "paypay"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  cash: "現金",
  credit: "クレジット",
  paypay: "PayPay",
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

/**
 * カラオケの機種（1 店舗に複数）。unknown（機種不明）は「あるのは確かだが機種は分からない」を表し、
 * 他の機種と同時には選べない。
 */
export const KARAOKE_MODELS = ["dam", "joysound", "other", "unknown"] as const;
export type KaraokeModel = (typeof KARAOKE_MODELS)[number];
export const KARAOKE_MODEL_LABELS: Record<KaraokeModel, string> = {
  dam: "DAM",
  joysound: "JOYSOUND",
  other: "その他",
  unknown: "機種不明",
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

/** SNS・グルメサイトの URL 欄で受け付けるドメイン（サブドメインも可） */
export const SNS_DOMAINS = {
  instagram: ["instagram.com"],
  x: ["x.com", "twitter.com"],
  tabelog: ["tabelog.com"],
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

/** ホスト名が domain そのものか、そのサブドメインか */
const isHostOf = (hostname: string, domain: string) => hostname === domain || hostname.endsWith(`.${domain}`);

/**
 * 任意の URL。公開画面でリンクにするため http(s) のみ受け付ける（javascript: などによる XSS 対策）。
 * 保存するのは入力された文字列のまま（スキームだけ小文字にする）。`new URL().href` で正規化すると
 * 日本語のドメイン・パスが xn--… や %E3… になって編集欄や画面で読めなくなるため。
 * スキームを小文字にするのは、DB の CHECK 制約（小文字の ^https?://）に合わせるため。
 * @param domains 指定したときは、そのドメイン（またはサブドメイン）の URL だけを受け付ける
 */
const optionalHttpUrl = (domains?: { list: readonly string[]; label: string }) =>
  z
    .string()
    .trim()
    .max(SHOP_LIMITS.url, `${SHOP_LIMITS.url}文字以内で入力してください`)
    // 入力のまま保存するので、途中の空白は通さない（前後の空白は trim で除いてある）
    .refine((v) => !/\s/.test(v), "URL に空白を含めないでください")
    .nullish()
    .transform((v) => (v ? v : null))
    .pipe(
      z
        .url({ protocol: /^https?$/, error: "http:// または https:// で始まる URL を入力してください" })
        .refine(
          (v) => !domains || domains.list.some((d) => isHostOf(new URL(v).hostname, d)),
          domains ? `${domains.label} の URL を入力してください` : undefined,
        )
        .transform((v) => v.replace(/^https?:/i, (scheme) => scheme.toLowerCase()))
        .nullable(),
    );

/** 東京の今日の日付（YYYY-MM-DD）。サーバーとブラウザのタイムゾーンに関係なく同じ値にする */
export function todayInTokyo(now: Date = new Date()): string {
  // en-CA ロケールは YYYY-MM-DD 形式で日付を返す
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tokyo" }).format(now);
}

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

/** 店舗の各項目（項目をまたぐチェックは refineShop） */
const shopFields = z.object({
    name: z
      .string()
      .trim()
      .min(1, "店名を入力してください")
      .max(SHOP_LIMITS.name, `${SHOP_LIMITS.name}文字以内で入力してください`),
    introduction: optionalText(SHOP_LIMITS.introduction),
    address: optionalText(SHOP_LIMITS.address),
    latitude: z
      .number("緯度は数値で入力してください")
      .min(-90, "緯度は -90〜90 の範囲で入力してください")
      .max(90, "緯度は -90〜90 の範囲で入力してください")
      .nullish()
      .transform((v) => v ?? null),
    longitude: z
      .number("経度は数値で入力してください")
      .min(-180, "経度は -180〜180 の範囲で入力してください")
      .max(180, "経度は -180〜180 の範囲で入力してください")
      .nullish()
      .transform((v) => v ?? null),
    googlePlaceId: optionalText(SHOP_LIMITS.googlePlaceId),
    areaId: id.nullish().transform((v) => v ?? null),
    genreIds: uniqueArray(id, SHOP_LIMITS.genres, "ジャンル").default([]),
    seatTypes: uniqueArray(z.enum(SEAT_TYPES), SEAT_TYPES.length, "席タイプ").default([]),
    /** カラオケの有無。null は未確認（下書きのみ可） */
    hasKaraoke: z.boolean().nullish().transform((v) => v ?? null),
    karaokeModels: uniqueArray(z.enum(KARAOKE_MODELS), KARAOKE_MODELS.length, "カラオケの機種").default([]),
    paymentMethods: uniqueArray(z.enum(PAYMENT_METHODS), PAYMENT_METHODS.length, "決済方法").default([]),
    budgetLunch: z.enum(BUDGET_RANGES).nullish().transform((v) => v ?? null),
    budgetDinner: z.enum(BUDGET_RANGES).nullish().transform((v) => v ?? null),
    businessHours: optionalText(SHOP_LIMITS.freeText),
    regularHoliday: optionalText(SHOP_LIMITS.freeText),
    websiteUrl: optionalHttpUrl(),
    // SNS・グルメサイトの欄は、そのサービスのドメインだけを受け付ける（貼り間違い防止）
    instagramUrl: optionalHttpUrl({ list: SNS_DOMAINS.instagram, label: "Instagram" }),
    xUrl: optionalHttpUrl({ list: SNS_DOMAINS.x, label: "X" }),
    tabelogUrl: optionalHttpUrl({ list: SNS_DOMAINS.tabelog, label: "食べログ" }),
    /** 訪問日（YYYY-MM-DD）。null は未訪問。「訪問済み」の意味から、東京の今日以前に限る */
    visitedOn: z.iso
      .date("日付の形式が正しくありません")
      // YYYY-MM-DD どうしは文字列の比較で日付の前後が判定できる
      .refine((v) => v <= todayInTokyo(), "訪問日に未来の日付は指定できません")
      .nullish()
      .transform((v) => v ?? null),
    status: z.enum(SHOP_STATUSES).default("draft"),
    menus: z.array(shopMenuSchema).max(SHOP_LIMITS.menus, `おすすめメニューは${SHOP_LIMITS.menus}件までです`).default([]),
});

/** 店舗の項目をまたぐチェック。下書きは店名だけで保存でき、公開時は必須項目がそろっている（DB の CHECK 制約と同じルール） */
function refineShop(shop: z.output<typeof shopFields>, ctx: z.RefinementCtx): void {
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
    if (shop.hasKaraoke === null) {
      ctx.addIssue({ code: "custom", path: ["hasKaraoke"], message: "公開するにはカラオケの有無が必要です" });
    }
    // 緯度と経度は両方そろっているか両方ないかなので、片方だけ見れば足りる（片方だけのときは上のエラーが出る）
    if (shop.latitude === null && shop.longitude === null) {
      ctx.addIssue({ code: "custom", path: ["latitude"], message: "公開するには地図の位置（緯度・経度）が必要です" });
    }
  }

  // カラオケの機種（DB の CHECK 制約 shops_karaoke_models_consistent / shops_karaoke_unknown_alone と同じルール）
  const models = shop.karaokeModels;
  if (shop.hasKaraoke === true && models.length === 0) {
    ctx.addIssue({ code: "custom", path: ["karaokeModels"], message: "カラオケの機種を選んでください（分からなければ「機種不明」）" });
  }
  if (shop.hasKaraoke !== true && models.length > 0) {
    ctx.addIssue({ code: "custom", path: ["karaokeModels"], message: "カラオケが「あり」のときだけ機種を選べます" });
  }
  if (models.includes("unknown") && models.length > 1) {
    ctx.addIssue({ code: "custom", path: ["karaokeModels"], message: "「機種不明」はほかの機種と同時に選べません" });
  }
}

/**
 * 店舗の登録の入力。
 * 下書きは店名だけで保存でき、公開時は紹介文・住所・エリア・カラオケの有無・緯度経度が必須（DB の CHECK 制約と同じルール）。
 * 省略した項目は空（null / 空配列）として扱う。
 */
export const shopInputSchema = shopFields.superRefine(refineShop);

/** 店舗の項目名（更新で全項目を送っているかの確認に使う） */
export const SHOP_INPUT_KEYS = Object.keys(shopFields.shape) as (keyof z.input<typeof shopFields>)[];

/**
 * 店舗の更新（丸ごと入れ替え）の入力。登録と同じルールに加えて、
 * - 全項目を送る（null や空配列は可、省略は不可）。送り忘れた項目が黙って空で上書きされるのを防ぐ
 * - 編集を始めたときの更新日時（expectedUpdatedAt）を送る。別の画面で更新されていたら API が 409 を返す
 */
export const shopUpdateSchema = z
  .looseObject({})
  .superRefine((raw, ctx) => {
    for (const key of [...SHOP_INPUT_KEYS, "expectedUpdatedAt"]) {
      if (!(key in raw)) {
        ctx.addIssue({ code: "custom", path: [key], message: "この項目を送ってください（更新では全項目が必要です）" });
      }
    }
  })
  .pipe(
    shopFields
      .extend({
        expectedUpdatedAt: z.iso.datetime({ offset: true, error: "更新日時の形式が正しくありません" }),
      })
      .superRefine(refineShop),
  );

/** フォームから送る値 */
export type ShopInput = z.input<typeof shopInputSchema>;
/** 更新で送る値（全項目 + 編集を始めたときの更新日時） */
export type ShopUpdateInput = { [K in keyof ShopInput]-?: ShopInput[K] } & { expectedUpdatedAt: string };
/** 検証・正規化後の値（API が DB に保存する形） */
export type ShopData = z.output<typeof shopInputSchema>;

// ---------------------------------------------------------------------------
// 検索用の正規化
// ---------------------------------------------------------------------------

// カタカナ（ァ U+30A1 〜 ヶ U+30F6）。長音「ー」（U+30FC）は対象外。
// 「ヷ」〜「ヺ」（U+30F7〜30FA）は対応するひらがながないので変換しない（店名で使われることもまずない）
const KATAKANA = /[\u30a1-\u30f6]/g;
const HIRAGANA_OFFSET = 0x60;

/**
 * 検索で表記の揺れを吸収するための正規化。店舗の search_text と検索語の両方に同じ関数を使う。
 * - NFKC 正規化: 全角英数・記号 → 半角、半角カナ → 全角カナ（ＪＯＹ → JOY、ｶﾗｵｹ → カラオケ）
 * - 英字を小文字に（JOY → joy）
 * - カタカナ → ひらがな（ラーメン → らーめん）
 * - 連続する空白（改行・全角空白を含む）を半角空白 1 つにまとめ、前後の空白を除く
 *
 * ルールを変えたら、保存済みの search_text は古いルールのままになり検索で当たらなくなるので、
 * `pnpm db:reindex-search` で全店舗の search_text を作り直すこと。
 */
export function normalizeForSearch(text: string): string {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .replace(KATAKANA, (c) => String.fromCharCode(c.charCodeAt(0) - HIRAGANA_OFFSET))
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * 検索語を、正規化したうえで空白区切りの語に分ける（重複は除く）。
 * 検索では、すべての語を含む店舗だけを出す（AND）。
 * SQL の LIKE / ILIKE に使うときは、各語の `\`・`%`・`_` をエスケープしてから `'%' || 語 || '%'` で比べること。
 */
export function toSearchTerms(query: string): string[] {
  const normalized = normalizeForSearch(query);
  return normalized ? [...new Set(normalized.split(" "))] : [];
}

/**
 * 店舗の検索用文字列（shops.search_text）を作る。
 * 店名・紹介文・エリア名・ジャンル名・おすすめメニュー名を対象にする（閲覧者がジャンルやエリアを
 * キーワード欄に打っても当たるように）。項目をまたいで語がつながって誤ってヒットしないよう、
 * 改行で区切ってから正規化する（正規化で改行は空白になる）。
 *
 * ジャンル名・エリア名を変えたときは、関係する店舗の search_text も作り直すこと。
 */
export function buildShopSearchText(shop: {
  name: string;
  introduction: string | null;
  areaName: string | null;
  genreNames: readonly string[];
  menus: readonly { name: string }[];
}): string {
  return normalizeForSearch(
    [shop.name, shop.introduction ?? "", shop.areaName ?? "", ...shop.genreNames, ...shop.menus.map((m) => m.name)].join(
      "\n",
    ),
  );
}

// ---------------------------------------------------------------------------
// 入力エラー
// ---------------------------------------------------------------------------

/** 項目ごとのエラーメッセージ。キーは項目のパスを "." でつないだもの（例: "menus.0.name"） */
export type FieldErrors = Record<string, string[]>;

/** API の入力エラーの返り値（400） */
export type ValidationErrorBody = { error: string; fieldErrors: FieldErrors };

/**
 * Zod の検証エラーを、項目ごとのエラーメッセージにする。API の 400 応答とフォームの表示で同じ形を使う。
 * zod-validator が渡す内部のエラー型（$ZodError）も受け取れるよう、使う issues だけを型にしている。
 */
export function toFieldErrors(error: {
  issues: readonly { path: readonly PropertyKey[]; message: string }[];
}): FieldErrors {
  const errors: FieldErrors = {};
  for (const issue of error.issues) {
    const key = issue.path.map(String).join(".");
    (errors[key] ??= []).push(issue.message);
  }
  return errors;
}

// ---------------------------------------------------------------------------
// エリア・ジャンル（マスタ）の管理
// ---------------------------------------------------------------------------

export const MASTER_LIMITS = { name: 30, slug: 50 } as const;

const masterName = z
  .string()
  .trim()
  .min(1, "名前を入力してください")
  .max(MASTER_LIMITS.name, `${MASTER_LIMITS.name}文字以内で入力してください`);

/** 公開側の URL に使う英数字の識別子（例: 餃子 → gyoza）。英小文字・数字をハイフンでつないだ形だけ */
const masterSlug = z
  .string()
  .trim()
  .max(MASTER_LIMITS.slug, `${MASTER_LIMITS.slug}文字以内で入力してください`)
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "英小文字・数字をハイフンでつないで入力してください（例: yaki-ton）");

/** エリア・ジャンルの追加 */
export const masterCreateSchema = z.object({ name: masterName, slug: masterSlug });
export type MasterCreateInput = z.input<typeof masterCreateSchema>;

/**
 * エリア・ジャンルの変更（名前・slug・表示 / 非表示のいずれか）。
 * slug は公開側の URL に使うので、どの店舗にも使われていない間だけ変えられる（打ち間違いを直す用。API が確かめる）。
 */
export const masterUpdateSchema = z
  .object({
    name: masterName.optional(),
    slug: masterSlug.optional(),
    isActive: z.boolean().optional(),
  })
  .refine((v) => v.name !== undefined || v.slug !== undefined || v.isActive !== undefined, "変更する項目がありません");
export type MasterUpdateInput = z.input<typeof masterUpdateSchema>;

/** エリア・ジャンルの並び順（すべての ID を新しい順番で送る） */
export const masterOrderSchema = z.object({
  ids: z
    .array(z.number().int().positive())
    .min(1)
    .refine((ids) => new Set(ids).size === ids.length, "同じ ID が含まれています"),
});

// ---------------------------------------------------------------------------
// 店舗の画像
// ---------------------------------------------------------------------------

export const IMAGE_LIMITS = {
  /** 1 店舗あたりの枚数 */
  perShop: 5,
  /** アップロードできる 1 枚の大きさ */
  maxBytes: 10 * 1024 * 1024,
  /**
   * 画素数の上限（縦 × 横）。PNG は圧縮が効くので 10MB 以下でも数万ピクセル四方の画像を作れ、
   * 展開するとメモリを使い切るおそれがある。スマホの写真なら 5000 万画素で足りる
   */
  maxPixels: 50_000_000,
  /** 受け付ける形式（ファイルの中身で判定する） */
  types: ["image/jpeg", "image/png", "image/webp"],
  /** 保存する大きさ（長辺の px）。大は詳細画面、小は一覧のカード用 */
  largeSize: 1600,
  smallSize: 600,
} as const;

/** 画像の並び順（その店舗のすべての画像 ID を新しい順番で送る。1 枚目が一覧のカードに出る） */
export const shopImageOrderSchema = z.object({
  ids: z
    .array(z.number().int().positive())
    .min(1)
    .max(IMAGE_LIMITS.perShop)
    .refine((ids) => new Set(ids).size === ids.length, "同じ ID が含まれています"),
});

// ---------------------------------------------------------------------------
// 公開サイトの店舗検索（URL のクエリ ⇔ 検索条件）
// ---------------------------------------------------------------------------

/**
 * URL のクエリの形（公開サイトの /shops と、API の GET /api/public/shops で同じ形を使う）:
 *   area=<slug>  genre=<slug>,<slug>  seat=counter,table  karaoke=1  model=dam,joysound  visited=1  q=<キーワード>  page=<n>
 * 複数選べる条件はカンマ区切り。既定値（すべて・指定なし・1 ページ目）はクエリに入れない。
 */
export const PUBLIC_SEARCH_LIMITS = {
  /** 1 ページの件数 */
  perPage: 12,
  /** ページ番号の上限（大きすぎる OFFSET を DB に投げない） */
  maxPage: 100,
  /** キーワードの文字数 */
  keyword: 100,
  /** ジャンルを同時に選べる数 */
  genres: 20,
} as const;

/** 絞り込みに使えるカラオケの機種（機種不明の店舗は、どの機種で絞り込んでも含める。docs/spec.md） */
export const KARAOKE_SEARCH_MODELS = ["dam", "joysound", "other"] as const;
export type KaraokeSearchModel = (typeof KARAOKE_SEARCH_MODELS)[number];

export type PublicSearch = {
  /** エリアの slug（なし = すべて） */
  area: string | null;
  /** ジャンルの slug（どれかに当てはまれば OK） */
  genres: string[];
  /** 席タイプ（どれかに当てはまれば OK） */
  seats: SeatType[];
  /** カラオケありだけ。機種を選んだときも true になる */
  karaoke: boolean;
  /** カラオケの機種（どれかに当てはまれば OK） */
  models: KaraokeSearchModel[];
  /** 訪問済みのお店だけ */
  visited: boolean;
  /** キーワード（前後の空白は除く） */
  q: string;
  page: number;
};

export const EMPTY_PUBLIC_SEARCH: PublicSearch = {
  area: null,
  genres: [],
  seats: [],
  karaoke: false,
  models: [],
  visited: false,
  q: "",
  page: 1,
};

/** カンマ区切りの値を、空を除き重複をなくした配列にする */
function splitList(value: string | null | undefined): string[] {
  return [...new Set((value ?? "").split(",").map((v) => v.trim()).filter(Boolean))];
}

function listParam<T extends z.ZodType<string, string>>(item: T, max: number) {
  return z
    .string()
    .optional()
    .transform(splitList)
    .pipe(z.array(item).max(max));
}

/**
 * API で受け付けるクエリ（不正な値は 400 にする）。
 * 画面側は共有された URL をそのまま開くので、こちらではなく寛容な parsePublicSearch を使う。
 */
export const publicSearchQuerySchema = z
  .object({
    area: z.string().trim().min(1).max(MASTER_LIMITS.slug).optional(),
    genre: listParam(z.string().max(MASTER_LIMITS.slug), PUBLIC_SEARCH_LIMITS.genres),
    seat: listParam(z.enum(SEAT_TYPES), SEAT_TYPES.length),
    karaoke: z.enum(["1"]).optional(),
    model: listParam(z.enum(KARAOKE_SEARCH_MODELS), KARAOKE_SEARCH_MODELS.length),
    visited: z.enum(["1"]).optional(),
    q: z.string().max(PUBLIC_SEARCH_LIMITS.keyword).optional(),
    page: z.coerce.number().int().min(1).max(PUBLIC_SEARCH_LIMITS.maxPage).default(1),
  })
  .transform(
    (v): PublicSearch => ({
      area: v.area ?? null,
      genres: v.genre,
      seats: v.seat,
      karaoke: v.karaoke === "1" || v.model.length > 0,
      models: v.model,
      visited: v.visited === "1",
      q: v.q?.trim() ?? "",
      page: v.page,
    }),
  );

const isSeatType = (v: string): v is SeatType => (SEAT_TYPES as readonly string[]).includes(v);
const isSearchModel = (v: string): v is KaraokeSearchModel => (KARAOKE_SEARCH_MODELS as readonly string[]).includes(v);

/**
 * 画面の URL のクエリを検索条件にする。共有された URL や古いリンクでも開けるよう、
 * 知らない値は捨てて残りで検索する（エラーにはしない）。
 */
export function parsePublicSearch(params: { get(key: string): string | null }): PublicSearch {
  const models = splitList(params.get("model")).filter(isSearchModel);
  const page = Number(params.get("page") ?? "1");
  return {
    area: params.get("area")?.trim().slice(0, MASTER_LIMITS.slug) || null,
    genres: splitList(params.get("genre"))
      .filter((v) => v.length <= MASTER_LIMITS.slug)
      .slice(0, PUBLIC_SEARCH_LIMITS.genres),
    seats: splitList(params.get("seat")).filter(isSeatType),
    karaoke: params.get("karaoke") === "1" || models.length > 0,
    models,
    visited: params.get("visited") === "1",
    q: (params.get("q") ?? "").trim().slice(0, PUBLIC_SEARCH_LIMITS.keyword),
    page: Number.isInteger(page) && page >= 1 && page <= PUBLIC_SEARCH_LIMITS.maxPage ? page : 1,
  };
}

/** 検索条件を URL のクエリにする（既定値は入れない。同じ条件なら同じ URL になるよう並び順もそろえる） */
export function toPublicSearchParams(search: PublicSearch): URLSearchParams {
  const params = new URLSearchParams();
  if (search.area) params.set("area", search.area);
  if (search.genres.length > 0) params.set("genre", [...new Set(search.genres)].join(","));
  if (search.seats.length > 0) params.set("seat", SEAT_TYPES.filter((s) => search.seats.includes(s)).join(","));
  if (search.karaoke || search.models.length > 0) params.set("karaoke", "1");
  if (search.models.length > 0) params.set("model", KARAOKE_SEARCH_MODELS.filter((m) => search.models.includes(m)).join(","));
  if (search.visited) params.set("visited", "1");
  const q = search.q.trim();
  if (q) params.set("q", q);
  if (search.page > 1) params.set("page", String(search.page));
  return params;
}
