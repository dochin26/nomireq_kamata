import type { AppType } from "@kamata/api/app";
import { hc, type InferResponseType } from "hono/client";

const client = hc<AppType>("/");
const publicApi = client.api.public;

export type PublicMasters = InferResponseType<typeof publicApi.masters.$get, 200>;
export type PublicMaster = PublicMasters["areas"][number];
export type PublicShopSummary = InferResponseType<typeof publicApi.shops.latest.$get, 200>["shops"][number];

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
