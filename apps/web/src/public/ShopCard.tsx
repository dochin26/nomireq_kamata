import { useId } from "react";
import { Link } from "react-router";
import type { PublicShopSummary } from "./api";
import { VisitedBadge } from "./VisitedBadge";
import { budgetLabel, karaokeLabel, seatLabel } from "./format";

/** 店舗のカード（一覧用）。押すと店舗詳細へ */
export function ShopCard({ shop }: { shop: PublicShopSummary }) {
  const details = [seatLabel(shop), karaokeLabel(shop), budgetLabel(shop)].filter((v): v is string => v !== null);
  const id = useId();
  return (
    <Link
      to={`/shops/${shop.id}`}
      // カード全体がリンクなので、読み上げではリンクの名前を店名にし、エリア・ジャンル・紹介文・席などは説明として伝える
      aria-labelledby={`${id}-name`}
      aria-describedby={`${id}-tags ${id}-intro${details.length > 0 ? ` ${id}-details` : ""}`}
      className="block overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-stone-200 transition hover:ring-brand-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
    >
      <div>
        {/* 写真がなくてもカードの高さをそろえる */}
        <div className="aspect-[4/3] bg-stone-100">
          {shop.image ? (
            <img
              src={shop.image.small}
              // 高解像度の画面では大きいサイズを使う。カードは 1 列（画面幅）か、640px 以上で 2 列（本文の幅 768px の半分ほど）
              srcSet={`${shop.image.small} 600w, ${shop.image.large} 1600w`}
              sizes="(min-width: 768px) 368px, (min-width: 640px) 50vw, 100vw"
              alt=""
              loading="lazy"
              decoding="async"
              className="h-full w-full object-cover"
            />
          ) : (
            <div className="flex h-full items-center justify-center text-sm text-stone-400">写真なし</div>
          )}
        </div>
        <div className="space-y-2 p-4">
          <div id={`${id}-tags`} className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
            <VisitedBadge visited={shop.visited} />
            <span className="rounded-full bg-brand-50 px-2 py-0.5 font-medium text-brand-700">{shop.area.name}</span>
            {shop.genres.map((g) => (
              <span key={g.slug} className="rounded-full bg-stone-100 px-2 py-0.5 text-stone-600">
                {g.name}
              </span>
            ))}
          </div>
          <h3 id={`${id}-name`} className="text-lg font-bold text-stone-800">{shop.name}</h3>
          <p id={`${id}-intro`} className="line-clamp-3 text-sm leading-relaxed text-stone-600">{shop.introduction}</p>
          {details.length > 0 && (
            <ul id={`${id}-details`} className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-stone-500">
              {details.map((d) => (
                <li key={d}>{d}</li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Link>
  );
}
