import { parsePublicSearch, toPublicSearchParams, type PublicSearch } from "@kamata/shared";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router";
import { fetchPublicMasters, searchShops } from "./api";
import { describeSearch, pageCount, resolveSearch } from "./search";
import { SearchForm } from "./SearchForm";
import { ShopCard } from "./ShopCard";

/** 店舗の検索結果（/shops?…）。条件は URL のクエリに入れ、URL を共有すると同じ結果が出る */
export function SearchPage() {
  const [params] = useSearchParams();
  const masters = useQuery({ queryKey: ["public", "masters"], queryFn: fetchPublicMasters });
  // 存在しないエリア・ジャンル（打ち間違い・古いリンク）は外して検索する
  const { search, dropped } = resolveSearch(masters.data, parsePublicSearch(params));
  const queryString = toPublicSearchParams(search).toString();

  // 外した条件が URL に残らないよう、URL を外した後の条件に置き換える（共有される URL をきれいにする）。
  // 外したことのお知らせは、置き換えた後も出せるよう履歴の state で引き継ぐ（共有した相手には出ない）
  const navigate = useNavigate();
  const location = useLocation();
  useEffect(() => {
    if (dropped) navigate({ search: queryString }, { replace: true, state: { dropped: true } });
  }, [dropped, queryString, navigate]);
  const showDropped = dropped || (location.state as { dropped?: boolean } | null)?.dropped === true;

  // エリア・ジャンルが存在するかは一覧で決まるので、一覧を読み込んでから検索する
  // （一覧の読み込みに失敗したときは、URL の条件のまま検索する）
  const result = useQuery({
    queryKey: ["public", "search", queryString],
    queryFn: () => searchShops(search),
    enabled: !masters.isPending,
    placeholderData: keepPreviousData, // ページを送る間、前の結果を出したままにする
  });
  const summary = describeSearch(masters.data, search);
  const pages = result.data ? pageCount(result.data.total, result.data.perPage) : 1;

  return (
    <div className="space-y-6">
      <section className="space-y-2 pt-2">
        <h1 className="text-2xl font-black text-stone-800">お店を探す</h1>
        <p className="text-sm text-stone-600">{summary ? `条件: ${summary}` : "すべてのお店（新しく紹介した順）"}</p>
        {showDropped && <p className="text-sm text-stone-500">見つからないエリア・ジャンルは条件から外しました。</p>}
      </section>

      {/* 条件があるときは結果を先に見せ、フォームは開いたときだけ出す */}
      <details open={summary === null} className="group rounded-2xl bg-white p-4 shadow-sm ring-1 ring-stone-200">
        <summary className="cursor-pointer select-none font-bold text-stone-800">
          条件を{summary ? "変える" : "選ぶ"}
        </summary>
        <div className="pt-4">
          {masters.isError && <p className="mb-3 text-sm text-red-700">{masters.error.message}</p>}
          {/* 戻る・進むや別の条件の URL で、フォームを URL の条件に作り直す */}
          <SearchForm key={`${queryString}:${masters.isSuccess}`} masters={masters.data} initial={search} />
        </div>
      </details>

      <section className="space-y-3" aria-labelledby="result-heading" aria-busy={result.isFetching}>
        <h2 id="result-heading" className="text-base font-bold text-stone-800">
          {result.data ? `${result.data.total} 件` : "検索結果"}
        </h2>
        {(masters.isPending || result.isPending) && <p className="text-sm text-stone-500">読み込み中…</p>}
        {result.isError && <p className="text-sm text-red-700">{result.error.message}</p>}
        {result.data && result.data.total === 0 && (
          <div className="space-y-2 rounded-2xl bg-white p-6 text-center text-sm text-stone-500 ring-1 ring-stone-200">
            <p>条件に合うお店が見つかりませんでした。</p>
            <p>条件を減らすか、キーワードを変えてお試しください。</p>
          </div>
        )}
        {result.data && result.data.total > 0 && result.data.shops.length === 0 && (
          <p className="rounded-2xl bg-white p-6 text-center text-sm text-stone-500 ring-1 ring-stone-200">
            このページにはお店がありません。<Link to={searchUrl(search, 1)} className="text-brand-700 underline">1 ページ目へ</Link>
          </p>
        )}
        {result.data && result.data.shops.length > 0 && (
          <div className={`grid gap-4 sm:grid-cols-2 ${result.isPlaceholderData ? "opacity-60" : ""}`}>
            {result.data.shops.map((shop) => (
              <ShopCard key={shop.id} shop={shop} />
            ))}
          </div>
        )}
        {result.data && pages > 1 && <Pager search={search} page={search.page} pages={pages} />}
      </section>
    </div>
  );
}

function searchUrl(search: PublicSearch, page: number): string {
  const query = toPublicSearchParams({ ...search, page }).toString();
  return query ? `/shops?${query}` : "/shops";
}

function Pager({ search, page, pages }: { search: PublicSearch; page: number; pages: number }) {
  const linkClass = "rounded-lg border border-stone-300 bg-white px-4 py-2 text-sm text-stone-700 hover:bg-stone-50";
  const disabledClass = "rounded-lg border border-stone-200 px-4 py-2 text-sm text-stone-300";
  return (
    <nav className="flex items-center justify-between gap-3 pt-2" aria-label="ページ送り">
      {page > 1 ? (
        <Link to={searchUrl(search, page - 1)} className={linkClass} rel="prev">
          ← 前へ
        </Link>
      ) : (
        <span className={disabledClass} aria-hidden="true">← 前へ</span>
      )}
      <span className="text-sm text-stone-600">
        {page} / {pages} ページ
      </span>
      {page < pages ? (
        <Link to={searchUrl(search, page + 1)} className={linkClass} rel="next">
          次へ →
        </Link>
      ) : (
        <span className={disabledClass} aria-hidden="true">次へ →</span>
      )}
    </nav>
  );
}
