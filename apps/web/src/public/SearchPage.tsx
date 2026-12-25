import { parsePublicSearch, toPublicSearchParams, type PublicSearch } from "@kamata/shared";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router";
import { fetchPublicMasters, searchShops } from "./api";
import { describeSearch, pageCount, resolveSearch } from "./search";
import { SearchForm } from "./SearchForm";
import { SectionHeading } from "./SectionHeading";
import { ShopCard, ShopCardList } from "./ShopCard";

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
      <section className="space-y-2">
        <h1 className="font-mincho text-[32px] font-black leading-[1.3] text-sumi">お店を探す</h1>
        <p className="text-[15px] text-sumi-soft">{summary ? `条件: ${summary}` : "すべてのお店（新しく紹介した順）"}</p>
        {showDropped && <p className="text-sm text-sumi-mute">見つからないエリア・ジャンルは条件から外しました。</p>}
      </section>

      {/* 条件があるときは結果を先に見せ、フォームは開いたときだけ出す */}
      <details open={summary === null} className="group rounded-md border-2 border-sumi bg-washi-light p-4">
        <summary className="cursor-pointer select-none font-mincho text-lg font-black text-sumi">
          条件を{summary ? "変える" : "選ぶ"}
        </summary>
        <div className="pt-4">
          {masters.isError && <p className="mb-3 text-sm text-shu">{masters.error.message}</p>}
          {/* 戻る・進むや別の条件の URL で、フォームを URL の条件に作り直す */}
          <SearchForm key={`${queryString}:${masters.isSuccess}`} masters={masters.data} initial={search} />
        </div>
      </details>

      <section className="space-y-4" aria-labelledby="result-heading" aria-busy={result.isFetching}>
        <SectionHeading id="result-heading">{result.data ? `${result.data.total} 件` : "検索結果"}</SectionHeading>
        {(masters.isPending || result.isPending) && <p className="text-sm text-sumi-mute">読み込み中…</p>}
        {result.isError && <p className="text-sm text-shu">{result.error.message}</p>}
        {result.data && result.data.total === 0 && (
          <div className="space-y-2 border-y border-sumi py-6 text-center text-sm text-sumi-mute">
            <p>条件に合うお店が見つかりませんでした。</p>
            <p>条件を減らすか、キーワードを変えてお試しください。</p>
          </div>
        )}
        {result.data && result.data.total > 0 && result.data.shops.length === 0 && (
          <p className="border-y border-sumi py-6 text-center text-sm text-sumi-mute">
            このページにはお店がありません。<Link to={searchUrl(search, 1)} className="text-shu underline underline-offset-4">1 ページ目へ</Link>
          </p>
        )}
        {result.data && result.data.shops.length > 0 && (
          <div className={result.isPlaceholderData ? "opacity-60" : ""}>
            <ShopCardList>
              {result.data.shops.map((shop) => (
                <ShopCard key={shop.id} shop={shop} />
              ))}
            </ShopCardList>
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
  const linkClass = "rounded-md border-2 border-sumi bg-washi-light px-4 py-2.5 text-sm font-bold text-sumi hover:border-shu hover:text-shu";
  const disabledClass = "rounded-md border border-dashed border-[#8a7f73] px-4 py-2.5 text-sm text-sumi-mute";
  return (
    <nav className="flex items-center justify-between gap-3 pt-2" aria-label="ページ送り">
      {page > 1 ? (
        <Link to={searchUrl(search, page - 1)} className={linkClass} rel="prev">
          ← 前へ
        </Link>
      ) : (
        <span className={disabledClass} aria-hidden="true">← 前へ</span>
      )}
      <span className="text-sm text-sumi-soft">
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
