import type { AppType } from "@kamata/api/app";
import type { FieldErrors, LoginInput, MasterCreateInput, MasterUpdateInput, ShopInput, ShopUpdateInput } from "@kamata/shared";
import { hc, type InferResponseType } from "hono/client";

const client = hc<AppType>("/", { init: { credentials: "same-origin" } });
const admin = client.api.admin;

export type Admin = { id: number; email: string };
export type Masters = InferResponseType<typeof admin.masters.$get, 200>;
export type MasterItem = Masters["areas"][number];
export type ShopSummary = InferResponseType<typeof admin.shops.$get, 200>["shops"][number];
export type ShopDetail = InferResponseType<(typeof admin.shops)[":id"]["$get"], 200>["shop"];

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    /** 入力エラー（400）のときの項目ごとのメッセージ */
    readonly fieldErrors: FieldErrors = {},
  ) {
    super(message);
  }

  /** ログインしていない・ログインの有効期限が切れた（401） */
  get isUnauthorized() {
    return this.status === 401;
  }

  /** 別の画面で更新されていた（409） */
  get isConflict() {
    return this.status === 409;
  }
}

async function errorFrom(res: Response): Promise<ApiError> {
  const body = (await res.json().catch(() => null)) as { error?: string; fieldErrors?: FieldErrors } | null;
  return new ApiError(
    body?.error ?? "通信に失敗しました。時間をおいて再度お試しください",
    res.status,
    body?.fieldErrors ?? {},
  );
}

/** ログイン中の管理者。未ログインなら null */
export async function fetchMe(): Promise<Admin | null> {
  const res = await admin.me.$get();
  // 401 は認証ミドルウェアが返すため RPC の型には現れない
  if ((res.status as number) === 401) return null;
  if (!res.ok) throw await errorFrom(res);
  return (await res.json()).admin;
}

export async function login(input: LoginInput): Promise<Admin> {
  const res = await admin.login.$post({ json: input });
  if (!res.ok) throw await errorFrom(res);
  return (await res.json()).admin;
}

export async function logout(): Promise<void> {
  const res = await admin.logout.$post();
  if (!res.ok) throw await errorFrom(res);
}

// ---------------------------------------------------------------------------
// 店舗
// ---------------------------------------------------------------------------

export async function fetchMasters(): Promise<Masters> {
  const res = await admin.masters.$get();
  if (!res.ok) throw await errorFrom(res);
  return res.json();
}

export async function fetchShops(): Promise<ShopSummary[]> {
  const res = await admin.shops.$get();
  if (!res.ok) throw await errorFrom(res);
  return (await res.json()).shops;
}

export async function fetchShop(id: number): Promise<ShopDetail> {
  const res = await admin.shops[":id"].$get({ param: { id: String(id) } });
  if (!res.ok) throw await errorFrom(res);
  return (await res.json()).shop;
}

export async function createShop(input: ShopInput): Promise<ShopDetail> {
  const res = await admin.shops.$post({ json: input });
  if (!res.ok) throw await errorFrom(res);
  return (await res.json()).shop;
}

export async function updateShop(id: number, input: ShopUpdateInput): Promise<ShopDetail> {
  const res = await admin.shops[":id"].$put({ param: { id: String(id) }, json: input });
  if (!res.ok) throw await errorFrom(res);
  return (await res.json()).shop;
}

export async function deleteShop(id: number): Promise<void> {
  const res = await admin.shops[":id"].$delete({ param: { id: String(id) } });
  if (!res.ok) throw await errorFrom(res);
}

// ---------------------------------------------------------------------------
// エリア・ジャンル
// ---------------------------------------------------------------------------

export type MasterKind = "areas" | "genres";

export async function createMasterItem(kind: MasterKind, input: MasterCreateInput): Promise<MasterItem> {
  const res = await admin[kind].$post({ json: input });
  if (!res.ok) throw await errorFrom(res);
  return (await res.json()).item;
}

export async function updateMasterItem(kind: MasterKind, id: number, input: MasterUpdateInput): Promise<MasterItem> {
  const res = await admin[kind][":id"].$patch({ param: { id: String(id) }, json: input });
  if (!res.ok) throw await errorFrom(res);
  return (await res.json()).item;
}

export async function reorderMasterItems(kind: MasterKind, ids: number[]): Promise<MasterItem[]> {
  const res = await admin[kind].order.$put({ json: { ids } });
  if (!res.ok) throw await errorFrom(res);
  return (await res.json()).items;
}

export async function deleteMasterItem(kind: MasterKind, id: number): Promise<void> {
  const res = await admin[kind][":id"].$delete({ param: { id: String(id) } });
  if (!res.ok) throw await errorFrom(res);
}

// ---------------------------------------------------------------------------
// 店舗の画像
// ---------------------------------------------------------------------------

export type ShopImage = ShopDetail["images"][number];

/** 画像を 1 枚アップロードする（multipart/form-data。追加後のその店舗の画像の一覧を返す） */
export async function uploadShopImage(shopId: number, file: File): Promise<ShopImage[]> {
  const form = new FormData();
  form.append("file", file);
  const res = await fetch(`/api/admin/shops/${shopId}/images`, { method: "POST", body: form, credentials: "same-origin" });
  if (!res.ok) throw await errorFrom(res);
  return ((await res.json()) as { images: ShopImage[] }).images;
}

export async function reorderShopImages(shopId: number, ids: number[]): Promise<ShopImage[]> {
  const res = await admin.shops[":id"].images.order.$put({ param: { id: String(shopId) }, json: { ids } });
  if (!res.ok) throw await errorFrom(res);
  return (await res.json()).images;
}

export async function deleteShopImage(shopId: number, imageId: number): Promise<ShopImage[]> {
  const res = await admin.shops[":id"].images[":imageId"].$delete({ param: { id: String(shopId), imageId: String(imageId) } });
  if (!res.ok) throw await errorFrom(res);
  return (await res.json()).images;
}

// ---------------------------------------------------------------------------
// Google の場所の連携（Google は API サーバーから呼ぶ。キーはブラウザに出さない。住所・緯度経度は保存しない）
// ---------------------------------------------------------------------------

export type PlaceSuggestion = InferResponseType<typeof admin.places.autocomplete.$get, 200>["suggestions"][number];
export type PlaceDetail = InferResponseType<typeof admin.places.details.$get, 200>["place"];
export type GeoPoint = InferResponseType<typeof admin.geocode.$get, 200>["location"];

/** 店名などから場所の候補を出す。session は候補の表示から詳細の取得までを 1 回の検索にまとめる印 */
export async function searchPlaces(q: string, session: string, signal?: AbortSignal): Promise<PlaceSuggestion[]> {
  const res = await admin.places.autocomplete.$get({ query: { q, session } }, { init: { signal } });
  if (!res.ok) throw await errorFrom(res);
  return (await res.json()).suggestions;
}

export async function fetchPlace(id: string, session: string): Promise<PlaceDetail> {
  const res = await admin.places.details.$get({ query: { id, session } });
  if (!res.ok) throw await errorFrom(res);
  return (await res.json()).place;
}

/** 住所から緯度経度を求める */
export async function geocodeAddress(address: string): Promise<GeoPoint> {
  const res = await admin.geocode.$get({ query: { address } });
  if (!res.ok) throw await errorFrom(res);
  return (await res.json()).location;
}
