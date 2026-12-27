import { BUDGET_RANGES, KARAOKE_MODELS, PAYMENT_METHODS, SEAT_TYPES, SHOP_STATUSES } from "@kamata/shared";
import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  boolean,
  check,
  date,
  doublePrecision,
  index,
  integer,
  pgEnum,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
} from "drizzle-orm/pg-core";

const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
/**
 * 更新日時。`$onUpdate` は Drizzle の `update()` 経由のときにアプリ側で値を入れる仕組みなので、
 * `db.execute(sql`update ...`)` などの生 SQL で更新するときは `updated_at` も自分で設定すること。
 */
const updatedAt = () =>
  timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());

export const admins = pgTable("admins", {
  id: serial("id").primaryKey(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const sessions = pgTable(
  "sessions",
  {
    /** セッショントークンの SHA-256（hex）。生のトークンは保存しない */
    id: text("id").primaryKey(),
    adminId: integer("admin_id")
      .notNull()
      .references(() => admins.id, { onDelete: "cascade" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("sessions_admin_id_idx").on(t.adminId)],
);

export const loginAttempts = pgTable(
  "login_attempts",
  {
    id: serial("id").primaryKey(),
    ip: text("ip").notNull(),
    email: text("email").notNull(),
    succeeded: boolean("succeeded").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("login_attempts_ip_created_at_idx").on(t.ip, t.createdAt),
    index("login_attempts_email_created_at_idx").on(t.email, t.createdAt),
  ],
);

// ---------------------------------------------------------------------------
// 店舗
// ---------------------------------------------------------------------------

/**
 * 値の一覧（席タイプ・予算帯・カラオケの機種）は enum ではなく text と CHECK 制約で持つ。
 * enum は値を消す・名前を変えるのが難しいため。許す値は API とフロントで共有する定数（@kamata/shared）から作るので、
 * 定数を変えたらマイグレーションも生成すること。
 * 下書き / 公開（shop_status）は増減しないので enum のままにする。
 */
export const shopStatus = pgEnum("shop_status", SHOP_STATUSES);

/** 定数から `ARRAY['a', 'b']::text[]` の SQL を作る（値は定数なので埋め込んでよい） */
function textArrayLiteral(values: readonly string[]) {
  return sql.raw(`ARRAY[${values.map((v) => `'${v.replaceAll("'", "''")}'`).join(", ")}]::text[]`);
}
/** 列の値が values のどれか（NULL は可） */
const valueIn = (name: string, column: AnyPgColumn, values: readonly string[]) =>
  check(name, sql`${column} = any(${textArrayLiteral(values)})`);
/** 配列の要素がすべて values のどれか（空配列は可。NULL の要素は不可） */
const valuesIn = (name: string, column: AnyPgColumn, values: readonly string[]) =>
  check(name, sql`${column} <@ ${textArrayLiteral(values)}`);

/** エリア（1 店舗に 1 つ） */
export const areas = pgTable("areas", {
  id: serial("id").primaryKey(),
  name: text("name").notNull().unique(),
  slug: text("slug").notNull().unique(),
  sortOrder: integer("sort_order").notNull().default(0),
  /** false にすると選択肢から隠す（店舗が使っていて削除できない項目にも使う） */
  isActive: boolean("is_active").notNull().default(true),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/** ジャンル（1 店舗に複数） */
export const genres = pgTable("genres", {
  id: serial("id").primaryKey(),
  name: text("name").notNull().unique(),
  slug: text("slug").notNull().unique(),
  sortOrder: integer("sort_order").notNull().default(0),
  /** false にすると選択肢から隠す（店舗が使っていて削除できない項目にも使う） */
  isActive: boolean("is_active").notNull().default(true),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/** 公開画面でリンクにする URL 列。javascript: などによる XSS を防ぐため http(s) のみ許可する */
const httpUrlCheck = (name: string, column: AnyPgColumn) => check(name, sql`${column} ~ '^https?://'`);

/**
 * 店舗。下書きは店名だけで保存でき、紹介文・住所・エリア・カラオケの有無・緯度経度は公開時に必須（CHECK 制約で保証）。
 */
export const shops = pgTable(
  "shops",
  {
    id: serial("id").primaryKey(),
    name: text("name").notNull(),
    introduction: text("introduction"),
    address: text("address"),
    latitude: doublePrecision("latitude"),
    longitude: doublePrecision("longitude"),
    googlePlaceId: text("google_place_id").unique(),
    // 店舗が使っているエリアは削除させない
    areaId: integer("area_id").references(() => areas.id, { onDelete: "restrict" }),
    // 配列なので重複も保存できてしまう。保存前に API 側で一意にすること
    seatTypes: text("seat_types", { enum: SEAT_TYPES }).array().notNull().default(sql`'{}'`),
    /** カラオケの有無。NULL は未確認（下書きのみ）、true はあり、false はなし */
    hasKaraoke: boolean("has_karaoke"),
    /** カラオケの機種（あり のときだけ 1 つ以上）。重複は保存前に API 側で除く */
    karaokeModels: text("karaoke_models", { enum: KARAOKE_MODELS }).array().notNull().default(sql`'{}'`),
    /** 決済方法（空は未入力）。重複は保存前に API 側で除く */
    paymentMethods: text("payment_methods", { enum: PAYMENT_METHODS }).array().notNull().default(sql`'{}'`),
    budgetLunch: text("budget_lunch", { enum: BUDGET_RANGES }),
    budgetDinner: text("budget_dinner", { enum: BUDGET_RANGES }),
    businessHours: text("business_hours"),
    regularHoliday: text("regular_holiday"),
    websiteUrl: text("website_url"),
    instagramUrl: text("instagram_url"),
    xUrl: text("x_url"),
    tabelogUrl: text("tabelog_url"),
    /** 訪問日。NULL は未訪問 */
    visitedOn: date("visited_on", { mode: "string" }),
    status: shopStatus("status").notNull().default("draft"),
    /**
     * 初めて公開した日時。非公開→再公開では変えない（「新着店舗」はこの新しい順）。
     * 最終更新日時は updated_at を使う。
     */
    firstPublishedAt: timestamp("first_published_at", { withTimezone: true }),
    /**
     * 検索用の文字列。店名・紹介文・おすすめメニュー名をつなげて正規化したもの
     * （@kamata/shared の buildShopSearchText）。保存のたびに API で作り直す。
     */
    searchText: text("search_text").notNull().default(""),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("shops_area_id_idx").on(t.areaId),
    index("shops_status_first_published_at_idx").on(t.status, t.firstPublishedAt.desc()),
    check("shops_latitude_range", sql`${t.latitude} between -90 and 90`),
    check("shops_longitude_range", sql`${t.longitude} between -180 and 180`),
    // 緯度と経度は両方そろっているか、両方ないかのどちらか
    check("shops_lat_lng_pair", sql`(${t.latitude} is null) = (${t.longitude} is null)`),
    // 公開中の店舗は、初公開日時・紹介文・住所・エリア・カラオケの有無・緯度経度がそろっている
    // （緯度と経度は shops_lat_lng_pair で両方そろうので、緯度だけ見れば足りる）
    check(
      "shops_published_fields_required",
      sql`${t.status} <> 'published' or (
        ${t.firstPublishedAt} is not null
        and ${t.latitude} is not null
        and coalesce(btrim(${t.introduction}), '') <> ''
        and coalesce(btrim(${t.address}), '') <> ''
        and ${t.areaId} is not null
        and ${t.hasKaraoke} is not null
      )`,
    ),
    // カラオケ「あり」なら機種が 1 つ以上、それ以外（なし・未確認）なら機種は空
    check(
      "shops_karaoke_models_consistent",
      sql`(${t.hasKaraoke} is true) = (cardinality(${t.karaokeModels}) > 0)`,
    ),
    // 「機種不明」は他の機種と同時に選べない
    check(
      "shops_karaoke_unknown_alone",
      sql`not ('unknown' = any(${t.karaokeModels})) or cardinality(${t.karaokeModels}) = 1`,
    ),
    httpUrlCheck("shops_website_url_http", t.websiteUrl),
    httpUrlCheck("shops_instagram_url_http", t.instagramUrl),
    httpUrlCheck("shops_x_url_http", t.xUrl),
    httpUrlCheck("shops_tabelog_url_http", t.tabelogUrl),
    valuesIn("shops_seat_types_valid", t.seatTypes, SEAT_TYPES),
    valuesIn("shops_karaoke_models_valid", t.karaokeModels, KARAOKE_MODELS),
    valuesIn("shops_payment_methods_valid", t.paymentMethods, PAYMENT_METHODS),
    valueIn("shops_budget_lunch_valid", t.budgetLunch, BUDGET_RANGES),
    valueIn("shops_budget_dinner_valid", t.budgetDinner, BUDGET_RANGES),
  ],
);

export const shopGenres = pgTable(
  "shop_genres",
  {
    shopId: integer("shop_id")
      .notNull()
      .references(() => shops.id, { onDelete: "cascade" }),
    // 店舗が使っているジャンルは削除させない
    genreId: integer("genre_id")
      .notNull()
      .references(() => genres.id, { onDelete: "restrict" }),
  },
  (t) => [primaryKey({ columns: [t.shopId, t.genreId] }), index("shop_genres_genre_id_idx").on(t.genreId)],
);

/** 店舗画像（1 店舗最大 5 枚。上限はアプリ側で制御する） */
export const shopImages = pgTable(
  "shop_images",
  {
    id: serial("id").primaryKey(),
    shopId: integer("shop_id")
      .notNull()
      .references(() => shops.id, { onDelete: "cascade" }),
    /** オブジェクトストレージ上のキー */
    objectKey: text("object_key").notNull().unique(),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [index("shop_images_shop_id_sort_order_idx").on(t.shopId, t.sortOrder)],
);

/** おすすめメニュー */
export const shopMenus = pgTable(
  "shop_menus",
  {
    id: serial("id").primaryKey(),
    shopId: integer("shop_id")
      .notNull()
      .references(() => shops.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    comment: text("comment"),
    /** 税込価格（円）。任意 */
    price: integer("price"),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("shop_menus_shop_id_sort_order_idx").on(t.shopId, t.sortOrder),
    check("shop_menus_price_non_negative", sql`${t.price} >= 0`),
  ],
);
