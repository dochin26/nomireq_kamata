import { type ReactNode, useId } from "react";
import { Link } from "react-router";
import type { PublicShopSummary } from "./api";
import { TagLabel, VisitedBadge } from "./VisitedBadge";
import { budgetLabel, karaokeLabel, seatLabel } from "./format";

/** 店舗のカード（一覧用）。押すと店舗詳細へ。和モダンのデザインで、箱で囲まず、写真・札・明朝の店名を縦に並べる */
export function ShopCard({ shop }: { shop: PublicShopSummary }) {
  const details = [seatLabel(shop), karaokeLabel(shop), budgetLabel(shop)].filter((v): v is string => v !== null);
  const id = useId();
  return (
    <Link
      to={`/shops/${shop.id}`}
      // カード全体がリンクなので、読み上げではリンクの名前を店名にし、エリア・ジャンル・紹介文・席などは説明として伝える
      aria-labelledby={`${id}-name`}
      aria-describedby={`${id}-tags ${id}-intro${details.length > 0 ? ` ${id}-details` : ""}`}
      className="group block focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-shu focus-visible:ring-offset-4 focus-visible:ring-offset-washi"
    >
      <div className="space-y-3">
        {/* 写真がなくてもカードの高さをそろえる */}
        <div className="aspect-[4/3] overflow-hidden rounded bg-washi-deep">
          {shop.image ? (
            <img
              src={shop.image.small}
              // 高解像度の画面では大きいサイズを使う。カードは 1 列（画面幅）か、640px 以上で 2 列（本文の幅 768px の半分ほど）
              srcSet={`${shop.image.small} 600w, ${shop.image.large} 1600w`}
              sizes="(min-width: 768px) 360px, (min-width: 640px) 50vw, 100vw"
              alt=""
              loading="lazy"
              decoding="async"
              className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.02]"
            />
          ) : (
            <div className="flex h-full items-center justify-center text-sm text-sumi-mute">写真なし</div>
          )}
        </div>
        <div id={`${id}-tags`} className="flex flex-wrap items-center gap-1.5 text-xs">
          <VisitedBadge visited={shop.visited} />
          <TagLabel>{shop.area.name}</TagLabel>
          {shop.genres.map((g) => (
            <TagLabel key={g.slug}>{g.name}</TagLabel>
          ))}
        </div>
        <h3 id={`${id}-name`} className="font-mincho text-[22px] font-black leading-snug text-sumi group-hover:text-shu">
          {shop.name}
        </h3>
        <p id={`${id}-intro`} className="line-clamp-3 text-sm leading-[1.8] text-sumi-soft">
          {shop.introduction}
        </p>
        {details.length > 0 && (
          <p id={`${id}-details`} className="text-xs text-sumi-mute">
            {details.join("｜")}
          </p>
        )}
      </div>
    </Link>
  );
}

/** カードを並べる枠。スマホでは点線で区切って縦に、広い画面では 2 列 */
export function ShopCardList({ children }: { children: ReactNode }) {
  return (
    <div className="grid gap-x-6 gap-y-6 sm:grid-cols-2 [&>*]:border-b [&>*]:border-dashed [&>*]:border-[#8a7f73] [&>*]:pb-6 sm:[&>*]:border-b-0 sm:[&>*]:pb-0">
      {children}
    </div>
  );
}
