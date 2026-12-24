import { useQuery } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router";
import { fetchLatestShops, fetchPublicMasters } from "./api";
import { ShopCard } from "./ShopCard";

export const LATEST_LIMIT = 12;

/** トップ（/）。エリアを選ぶと、そのエリアの新着に絞り込む（選んだエリアは ?area= に入れて共有できるようにする） */
export function TopPage() {
  const [params] = useSearchParams();
  const area = params.get("area") ?? undefined;

  const masters = useQuery({ queryKey: ["public", "masters"], queryFn: fetchPublicMasters });
  const latest = useQuery({
    queryKey: ["public", "latest", area ?? null],
    queryFn: () => fetchLatestShops({ limit: LATEST_LIMIT, area }),
  });

  const selectedArea = masters.data?.areas.find((a) => a.slug === area);
  // 存在しないエリアの URL（打ち間違い・古いリンク）は「すべて」として扱う
  const unknownArea = area !== undefined && masters.data !== undefined && selectedArea === undefined;

  return (
    <div className="space-y-8">
      <section className="space-y-2 pt-2">
        <h1 className="text-2xl font-black leading-snug text-stone-800">
          蒲田で、どこ行こか。
        </h1>
        <p className="text-sm leading-relaxed text-stone-600">
          蒲田のおすすめの飲食店を紹介しています。エリアから探せます。
        </p>
      </section>

      <section className="space-y-3" aria-labelledby="area-heading">
        <h2 id="area-heading" className="text-base font-bold text-stone-800">
          エリアから探す
        </h2>
        {masters.isError && <p className="text-sm text-red-700">{masters.error.message}</p>}
        <nav className="flex flex-wrap gap-2" aria-label="エリア">
          <AreaChip to="/" label="すべて" active={area === undefined || unknownArea} />
          {masters.data?.areas.map((a) => (
            <AreaChip key={a.slug} to={`/?area=${encodeURIComponent(a.slug)}`} label={`${a.name}（${a.shopCount}）`} active={a.slug === area} />
          ))}
        </nav>
      </section>

      <section className="space-y-3" aria-labelledby="latest-heading">
        <h2 id="latest-heading" className="text-base font-bold text-stone-800">
          {selectedArea ? `${selectedArea.name}の新着` : "新着のお店"}
        </h2>
        {unknownArea && <p className="text-sm text-stone-500">指定のエリアが見つからないため、すべてのエリアを表示しています。</p>}
        {latest.isPending && <p className="text-sm text-stone-500">読み込み中…</p>}
        {latest.isError && <p className="text-sm text-red-700">{latest.error.message}</p>}
        {latest.data && latest.data.length === 0 && (
          <p className="rounded-2xl bg-white p-6 text-center text-sm text-stone-500 ring-1 ring-stone-200">
            {selectedArea ? `${selectedArea.name}のお店はまだ紹介していません。` : "紹介しているお店はまだありません。"}
          </p>
        )}
        {latest.data && latest.data.length > 0 && (
          <div className="grid gap-4 sm:grid-cols-2">
            {latest.data.map((shop) => (
              <ShopCard key={shop.id} shop={shop} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

function AreaChip({ to, label, active }: { to: string; label: string; active: boolean }) {
  return (
    <Link
      to={to}
      aria-current={active ? "page" : undefined}
      className={`rounded-full border px-3 py-1.5 text-sm transition ${
        active ? "border-brand-500 bg-brand-500 font-medium text-white" : "border-stone-300 bg-white text-stone-700 hover:bg-stone-50"
      }`}
    >
      {label}
    </Link>
  );
}
