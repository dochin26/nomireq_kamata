import type { PublicShopSummary } from "./api";
import { budgetLabel, karaokeLabel, seatLabel } from "./format";

/** 店舗のカード（一覧用）。店舗詳細（#11）ができたら詳細へのリンクにする */
export function ShopCard({ shop }: { shop: PublicShopSummary }) {
  const details = [seatLabel(shop), karaokeLabel(shop), budgetLabel(shop)].filter((v): v is string => v !== null);
  return (
    <article className="space-y-2 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-stone-200">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
        <span className="rounded-full bg-brand-50 px-2 py-0.5 font-medium text-brand-700">{shop.area.name}</span>
        {shop.genres.map((g) => (
          <span key={g.slug} className="rounded-full bg-stone-100 px-2 py-0.5 text-stone-600">
            {g.name}
          </span>
        ))}
      </div>
      <h3 className="text-lg font-bold text-stone-800">{shop.name}</h3>
      <p className="line-clamp-3 text-sm leading-relaxed text-stone-600">{shop.introduction}</p>
      {details.length > 0 && (
        <ul className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-stone-500">
          {details.map((d) => (
            <li key={d}>{d}</li>
          ))}
        </ul>
      )}
    </article>
  );
}
