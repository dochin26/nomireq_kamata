import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { fetchLatestShops, fetchPublicMasters } from "./api";
import { ChoiceList, ChoiceRow } from "./BigChoice";
import { KeywordSearch } from "./KeywordSearch";
import { SectionHeading } from "./SectionHeading";
import { ShopCard, ShopCardList } from "./ShopCard";

export const LATEST_LIMIT = 6;

/**
 * トップ（/）。キーワードで探すか、地域 → ジャンルの順に押して探す。
 * 地域を押すとジャンル選び（/genres?area=…）、ジャンルを押すと検索結果（/shops?…）へ進む。
 */
export function TopPage() {
  const masters = useQuery({ queryKey: ["public", "masters"], queryFn: fetchPublicMasters });
  const latest = useQuery({ queryKey: ["public", "latest", null], queryFn: () => fetchLatestShops({ limit: LATEST_LIMIT }) });
  const total = masters.data?.areas.reduce((sum, a) => sum + a.shopCount, 0);

  return (
    <div className="space-y-10">
      <section className="space-y-4">
        <div className="flex items-stretch gap-4">
          <h1 className="flex-1 font-mincho text-[38px] font-black leading-[1.25] text-sumi">
            蒲田で、
            <br />
            どこ行こか。
          </h1>
          {/* 縦書きの札 */}
          <p className="flex w-13 shrink-0 items-center justify-center rounded bg-shu py-2 font-mincho text-[15px] font-bold tracking-[0.3em] text-[#fff8ef] [writing-mode:vertical-rl]">
            管理人の帳面
          </p>
        </div>
        <p className="text-[15px] leading-[1.8] text-sumi-soft">管理人が通う、蒲田の飲み屋の覚え書き。地域とジャンルで、ひょいと探せます。</p>
        <KeywordSearch />
      </section>

      <section className="space-y-3" aria-labelledby="area-heading">
        <SectionHeading id="area-heading">地域から探す</SectionHeading>
        {masters.isPending && <p className="text-sm text-sumi-mute">読み込み中…</p>}
        {masters.isError && <p className="text-sm text-shu">{masters.error.message}</p>}
        {masters.data && (
          <>
            <ChoiceList label="地域">
              {masters.data.areas.map((a) => (
                <ChoiceRow key={a.slug} to={`/genres?area=${encodeURIComponent(a.slug)}`} label={a.name} count={a.shopCount} />
              ))}
            </ChoiceList>
            {total === 0 ? (
              <span aria-disabled="true" className="flex h-14 items-center justify-center rounded-md border border-dashed border-sumi-mute text-sumi-mute">
                まだお店はありません
              </span>
            ) : (
              <Link to="/genres" className="flex h-14 items-center justify-center rounded-md bg-shu font-bold text-white hover:bg-shu-dark">
                すべての地域から探す
              </Link>
            )}
          </>
        )}
        <p className="text-right text-sm">
          <Link to="/shops" className="text-shu underline underline-offset-4 hover:text-shu-dark">
            席・カラオケなど細かい条件で探す →
          </Link>
        </p>
      </section>

      <section className="space-y-4" aria-labelledby="latest-heading">
        <div className="flex items-baseline justify-between">
          <SectionHeading id="latest-heading">新着のお店</SectionHeading>
          <Link to="/shops" className="py-2 text-sm text-shu underline underline-offset-4 hover:text-shu-dark">
            すべて見る
          </Link>
        </div>
        {latest.isPending && <p className="text-sm text-sumi-mute">読み込み中…</p>}
        {latest.isError && <p className="text-sm text-shu">{latest.error.message}</p>}
        {latest.data && latest.data.length === 0 && (
          <p className="border-y border-sumi py-6 text-center text-sm text-sumi-mute">紹介しているお店はまだありません。</p>
        )}
        {latest.data && latest.data.length > 0 && (
          <ShopCardList>
            {latest.data.map((shop) => (
              <ShopCard key={shop.id} shop={shop} />
            ))}
          </ShopCardList>
        )}
      </section>
    </div>
  );
}
