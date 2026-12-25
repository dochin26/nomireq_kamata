import type { AppType } from "@kamata/api/app";
import { toPublicSearchParams, type PublicSearch } from "@kamata/shared";
import { hc, type InferResponseType } from "hono/client";

const client = hc<AppType>("/");
const publicApi = client.api.public;

export type PublicMasters = InferResponseType<typeof publicApi.masters.$get, 200>;
export type PublicMaster = PublicMasters["areas"][number];
export type PublicShopSummary = InferResponseType<typeof publicApi.shops.latest.$get, 200>["shops"][number];
export type PublicShopDetail = InferResponseType<(typeof publicApi.shops)[":id{[0-9]+}"]["$get"], 200>["shop"];
export type PublicSearchResult = InferResponseType<typeof publicApi.shops.$get, 200>;

const LOAD_FAILED = "読み込めませんでした。時間をおいて再度お試しください";

export async function fetchPublicMasters(): Promise<PublicMasters> {
  const res = await publicApi.masters.$get();
  if (!res.ok) throw new Error(LOAD_FAILED);
  return res.json();
}

/** 新着の公開店舗。area（エリアの slug）を指定するとそのエリアだけ */
export async function fetchLatestShops(opts: { limit?: number; area?: string } = {}): Promise<PublicShopSummary[]> {
  const res = await publicApi.shops.latest.$get({
    query: { ...(opts.limit && { limit: String(opts.limit) }), ...(opts.area && { area: opts.area }) },
  });
  if (!res.ok) throw new Error(LOAD_FAILED);
  return (await res.json()).shops;
}

/** エリアを選んだ後のジャンル（数はそのエリアの公開中の店舗だけ）。公開サイトに出ないエリアなら null */
export async function fetchAreaGenres(areaSlug: string): Promise<PublicMaster[] | null> {
  const res = await publicApi.areas[":slug"].genres.$get({ param: { slug: areaSlug } });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(LOAD_FAILED);
  return (await res.json()).genres;
}

/** 店舗の検索（URL と同じ形のクエリで送る） */
export async function searchShops(search: PublicSearch): Promise<PublicSearchResult> {
  const res = await publicApi.shops.$get({ query: Object.fromEntries(toPublicSearchParams(search)) });
  if (!res.ok) throw new Error(LOAD_FAILED);
  return res.json();
}

/** 公開中の店舗の詳細。下書き・存在しない店舗なら null */
export async function fetchPublicShop(id: string): Promise<PublicShopDetail | null> {
  const res = await publicApi.shops[":id{[0-9]+}"].$get({ param: { id } });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(LOAD_FAILED);
  return (await res.json()).shop;
}
