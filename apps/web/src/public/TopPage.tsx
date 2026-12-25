import { EMPTY_PUBLIC_SEARCH, toPublicSearchParams } from "@kamata/shared";
import { useQuery } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router";
import { fetchLatestShops, fetchPublicMasters } from "./api";
import { resolveArea } from "./area";
import { SearchForm } from "./SearchForm";
import { ShopCard } from "./ShopCard";

export const LATEST_LIMIT = 12;

/** トップ（/）。エリアを選ぶと、そのエリアの新着に絞り込む（選んだエリアは ?area= に入れて共有できるようにする） */
export function TopPage() {
  const [params] = useSearchParams();
  const masters = useQuery({ queryKey: ["public", "masters"], queryFn: fetchPublicMasters });
  // 存在しないエリアの URL（打ち間違い・古いリンク）は絞り込まず「すべて」として扱う
  const { selected: selectedArea, unknown: unknownArea } = resolveArea(masters.data?.areas, params.get("area"));
  const area = selectedArea?.slug;

  // エリアが存在するかはエリアの一覧で決まるので、一覧を読み込んでから新着を取る
  // （一覧の読み込みに失敗したときは、絞り込まずに取る）
  const latest = useQuery({
    queryKey: ["public", "latest", area ?? null],
    queryFn: () => fetchLatestShops({ limit: LATEST_LIMIT, area }),
    enabled: !masters.isPending,
  });

  const allShopsQuery = toPublicSearchParams({ ...EMPTY_PUBLIC_SEARCH, area: area ?? null }).toString();
  const allShopsUrl = allShopsQuery ? `/shops?${allShopsQuery}` : "/shops";

  return (
    <div className="space-y-8">
      <section className="space-y-2 pt-2">
        <h1 className="text-2xl font-black leading-snug text-stone-800">
          蒲田で、どこ行こか。
        </h1>
        <p className="text-sm leading-relaxed text-stone-600">
          蒲田のおすすめの飲食店を紹介しています。エリアや条件から探せます。
        </p>
      </section>

      <section className="space-y-3" aria-labelledby="area-heading">
        <h2 id="area-heading" className="text-base font-bold text-stone-800">
          エリアから探す
        </h2>
        {masters.isError && <p className="text-sm text-red-700">{masters.error.message}</p>}
        <nav className="flex flex-wrap gap-2" aria-label="エリア">
          <AreaChip to="/" label="すべて" active={area === undefined} />
          {masters.data?.areas.map((a) => (
            <AreaChip
              key={a.slug}
              to={`/?area=${encodeURIComponent(a.slug)}`}
              // まだ店舗のないエリアは件数を出さず薄くして、押す前に分かるようにする
              label={a.shopCount > 0 ? `${a.name}（${a.shopCount}）` : a.name}
              active={a.slug === area}
              empty={a.shopCount === 0}
            />
          ))}
        </nav>
      </section>

      {/* 条件の多いフォームなので、開いたときだけ出して新着を先に見せる */}
      <details className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-stone-200">
        <summary className="cursor-pointer select-none font-bold text-stone-800">ジャンル・席・カラオケ・キーワードで探す</summary>
        <div className="pt-4">
          {/* エリアを選んでいれば、フォームのエリアにも入れておく */}
          <SearchForm key={`${area ?? ""}:${masters.isSuccess}`} masters={masters.data} initial={{ ...EMPTY_PUBLIC_SEARCH, area: area ?? null }} />
        </div>
      </details>

      <section className="space-y-3" aria-labelledby="latest-heading">
        <h2 id="latest-heading" className="text-base font-bold text-stone-800">
          {selectedArea ? `${selectedArea.name}の新着` : "新着のお店"}
        </h2>
        {unknownArea && <p className="text-sm text-stone-500">指定のエリアが見つからないため、すべてのエリアを表示しています。</p>}
        {(masters.isPending || latest.isPending) && <p className="text-sm text-stone-500">読み込み中…</p>}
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
        {latest.data && latest.data.length > 0 && (
          <p className="pt-1 text-center">
            <Link to={allShopsUrl} className="inline-block rounded-lg border border-stone-300 bg-white px-4 py-2 text-sm text-stone-700 hover:bg-stone-50">
              {selectedArea ? `${selectedArea.name}のお店をすべて見る` : "すべてのお店を見る"}
            </Link>
          </p>
        )}
      </section>
    </div>
  );
}

function AreaChip({ to, label, active, empty = false }: { to: string; label: string; active: boolean; empty?: boolean }) {
  const style = active
    ? "border-brand-500 bg-brand-500 font-medium text-white"
    : empty
      ? "border-stone-200 bg-stone-50 text-stone-400 hover:bg-stone-100"
      : "border-stone-300 bg-white text-stone-700 hover:bg-stone-50";
  return (
    <Link
      to={to}
      aria-current={active ? "page" : undefined}
      title={empty ? "まだ紹介しているお店はありません" : undefined}
      className={`rounded-full border px-3 py-1.5 text-sm transition ${style}`}
    >
      {label}
    </Link>
  );
}
