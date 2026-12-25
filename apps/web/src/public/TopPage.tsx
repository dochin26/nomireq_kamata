import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { fetchLatestShops, fetchPublicMasters } from "./api";
import { BigChoice, BigChoiceGrid } from "./BigChoice";
import { KeywordSearch } from "./KeywordSearch";
import { ShopCard } from "./ShopCard";

export const LATEST_LIMIT = 6;

/**
 * トップ（/）。キーワードで探すか、地域 → ジャンルの順に大きなボタンを押して探す。
 * 地域を押すとジャンル選び（/genres?area=…）、ジャンルを押すと検索結果（/shops?…）へ進む。
 */
export function TopPage() {
  const masters = useQuery({ queryKey: ["public", "masters"], queryFn: fetchPublicMasters });
  const latest = useQuery({ queryKey: ["public", "latest", null], queryFn: () => fetchLatestShops({ limit: LATEST_LIMIT }) });
  const total = masters.data?.areas.reduce((sum, a) => sum + a.shopCount, 0);

  return (
    <div className="space-y-8">
      <section className="space-y-3 pt-2">
        <h1 className="text-2xl font-black leading-snug text-stone-800">蒲田で、どこ行こか。</h1>
        <p className="text-sm leading-relaxed text-stone-600">蒲田のおすすめの飲食店を紹介しています。</p>
        <KeywordSearch />
      </section>

      <section className="space-y-3" aria-labelledby="area-heading">
        <h2 id="area-heading" className="text-base font-bold text-stone-800">
          地域から探す
        </h2>
        {masters.isPending && <p className="text-sm text-stone-500">読み込み中…</p>}
        {masters.isError && <p className="text-sm text-red-700">{masters.error.message}</p>}
        {masters.data && (
          <BigChoiceGrid label="地域">
            {masters.data.areas.map((a) => (
              <BigChoice key={a.slug} to={`/genres?area=${encodeURIComponent(a.slug)}`} label={a.name} count={a.shopCount} />
            ))}
            <BigChoice to="/genres" label="すべての地域" count={total} />
          </BigChoiceGrid>
        )}
        <p className="text-right text-sm">
          <Link to="/shops" className="text-brand-700 underline-offset-2 hover:underline">
            席・カラオケなど細かい条件で探す →
          </Link>
        </p>
      </section>

      <section className="space-y-3" aria-labelledby="latest-heading">
        <h2 id="latest-heading" className="text-base font-bold text-stone-800">
          新着のお店
        </h2>
        {latest.isPending && <p className="text-sm text-stone-500">読み込み中…</p>}
        {latest.isError && <p className="text-sm text-red-700">{latest.error.message}</p>}
        {latest.data && latest.data.length === 0 && (
          <p className="rounded-2xl bg-white p-6 text-center text-sm text-stone-500 ring-1 ring-stone-200">
            紹介しているお店はまだありません。
          </p>
        )}
        {latest.data && latest.data.length > 0 && (
          <>
            <div className="grid gap-4 sm:grid-cols-2">
              {latest.data.map((shop) => (
                <ShopCard key={shop.id} shop={shop} />
              ))}
            </div>
            <p className="pt-1 text-center">
              <Link
                to="/shops"
                className="inline-block rounded-lg border border-stone-300 bg-white px-4 py-2 text-sm text-stone-700 hover:bg-stone-50"
              >
                すべてのお店を見る
              </Link>
            </p>
          </>
        )}
      </section>
    </div>
  );
}
