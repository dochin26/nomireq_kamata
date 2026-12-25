import { useQuery } from "@tanstack/react-query";
import { useEffect, type ReactNode } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router";
import { fetchPublicShop, type PublicShopDetail } from "./api";
import { SectionHeading } from "./SectionHeading";
import { TagLabel, VisitedBadge } from "./VisitedBadge";
import { budgetLabel, karaokeDetailLabel, priceLabel, seatLabel } from "./format";
import { MAPS_EMBED_KEY, mapEmbedUrl, mapLinkUrl } from "./map";
import { NotFoundPage } from "./NotFoundPage";

/** 店舗詳細（/shops/:id）。下書き・存在しない店舗・数値でない ID は「お店が見つかりません」 */
export function ShopDetailPage() {
  const { id = "" } = useParams();
  const valid = /^[1-9][0-9]{0,9}$/.test(id);
  const shop = useQuery({ queryKey: ["public", "shop", id], queryFn: () => fetchPublicShop(id), enabled: valid });

  useEffect(() => {
    if (!shop.data) return;
    document.title = `${shop.data.name} | 蒲田しよか！`;
    return () => {
      document.title = "蒲田しよか！";
    };
  }, [shop.data]);

  if (!valid || shop.data === null) {
    return <NotFoundPage title="お店が見つかりません" message="URL が間違っているか、掲載を終了した可能性があります。" />;
  }
  return (
    <div className="space-y-6">
      <BackLink />
      {shop.isPending && <p className="text-sm text-sumi-mute">読み込み中…</p>}
      {shop.isError && <p className="text-sm text-shu">{shop.error.message}</p>}
      {shop.data && <ShopDetail shop={shop.data} />}
    </div>
  );
}

/** 一覧などから来たときはそこへ戻り、URL を直接開いたときは検索へ */
function BackLink() {
  const navigate = useNavigate();
  const location = useLocation();
  const hasHistory = location.key !== "default";
  return (
    <p className="pt-2 text-sm">
      <Link
        to="/shops"
        onClick={(e) => {
          if (!hasHistory) return;
          e.preventDefault();
          navigate(-1);
        }}
        className="text-shu underline underline-offset-4 hover:text-shu-dark"
      >
        ← {hasHistory ? "戻る" : "お店を探す"}
      </Link>
    </p>
  );
}

function ShopDetail({ shop }: { shop: PublicShopDetail }) {
  const info: [string, string | null][] = [
    ["住所", shop.address],
    ["営業時間", shop.businessHours],
    ["定休日", shop.regularHoliday],
    ["席", seatLabel(shop)],
    ["予算", budgetLabel(shop)],
    ["カラオケ", karaokeDetailLabel(shop)],
  ];
  const links = [
    { label: "公式サイト", url: shop.links.website },
    { label: "Instagram", url: shop.links.instagram },
    { label: "X", url: shop.links.x },
    { label: "食べログ", url: shop.links.tabelog },
  ].filter((l): l is { label: string; url: string } => l.url !== null);

  return (
    <article className="space-y-8">
      {shop.images.length > 0 && <Photos shop={shop} />}

      <header className="space-y-3">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
          <VisitedBadge visited={shop.visited} />
          <TagLabel>{shop.area.name}</TagLabel>
          {shop.genres.map((g) => (
            <TagLabel key={g.slug}>{g.name}</TagLabel>
          ))}
        </div>
        <h1 className="font-mincho text-[32px] font-black leading-[1.3] text-sumi">{shop.name}</h1>
        <p className="whitespace-pre-line text-[15px] leading-[1.9] text-sumi-soft">{shop.introduction}</p>
      </header>

      {shop.menus.length > 0 && (
        <Section title="おすすめメニュー">
          <ul className="divide-y divide-sumi border-y border-sumi">
            {shop.menus.map((m, i) => (
              <li key={i} className="space-y-1 px-1 py-3.5">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="font-bold text-sumi">{m.name}</span>
                  {m.price !== null && <span className="shrink-0 font-mincho text-base font-bold text-sumi">{priceLabel(m.price)}</span>}
                </div>
                {m.comment && <p className="text-sm text-sumi-mute">{m.comment}</p>}
              </li>
            ))}
          </ul>
        </Section>
      )}

      <Section title="お店の情報">
        <dl className="divide-y divide-sumi border-y border-sumi text-sm">
          {info
            .filter((row): row is [string, string] => row[1] !== null && row[1] !== "")
            .map(([label, value]) => (
              <div key={label} className="grid grid-cols-[5.5rem_1fr] gap-3 px-1 py-3.5">
                <dt className="font-bold text-sumi-mute">{label}</dt>
                <dd className="whitespace-pre-line text-sumi">{value}</dd>
              </div>
            ))}
        </dl>
        {links.length > 0 && (
          <ul className="flex flex-wrap gap-2 pt-1">
            {links.map((l) => (
              <li key={l.label}>
                <a
                  href={l.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-block rounded-md border-2 border-sumi bg-washi-light px-4 py-2.5 text-sm font-bold text-sumi hover:border-shu hover:text-shu"
                >
                  {l.label} ↗
                </a>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="地図">
        {MAPS_EMBED_KEY && (
          <div className="aspect-[4/3] overflow-hidden rounded border border-sumi bg-washi-deep sm:aspect-video">
            <iframe
              title={`${shop.name}の地図`}
              src={mapEmbedUrl(MAPS_EMBED_KEY, shop)}
              className="h-full w-full border-0"
              loading="lazy"
              // サイト全体は Referrer を送らない設定（no-referrer）。API キーを公開サイトのドメインに制限して使うため、
              // 地図の読み込みだけはオリジン（ドメイン）を送る
              referrerPolicy="strict-origin-when-cross-origin"
              allowFullScreen
            />
          </div>
        )}
        <p>
          <a
            href={mapLinkUrl(shop)}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-block rounded-md border-2 border-sumi bg-washi-light px-4 py-2.5 text-sm font-bold text-sumi hover:border-shu hover:text-shu"
          >
            Google マップで開く ↗
          </a>
        </p>
      </Section>
    </article>
  );
}

/** 写真（横にスクロール。1 枚だけなら横幅いっぱい） */
function Photos({ shop }: { shop: PublicShopDetail }) {
  const single = shop.images.length === 1;
  return (
    <div className="-mx-4 flex snap-x snap-mandatory gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0" aria-label="写真">
      {shop.images.map((img, i) => (
        <div
          key={img.large}
          className={`aspect-[4/3] shrink-0 snap-center overflow-hidden rounded bg-washi-deep ${single ? "w-full" : "w-[85%] sm:w-[70%]"}`}
        >
          <img
            src={img.large}
            srcSet={`${img.small} 600w, ${img.large} 1600w`}
            sizes="(min-width: 768px) 540px, 85vw"
            alt={`${shop.name}の写真 ${i + 1}`}
            loading={i === 0 ? "eager" : "lazy"}
            decoding="async"
            className="h-full w-full object-cover"
          />
        </div>
      ))}
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-4">
      <SectionHeading>{title}</SectionHeading>
      {children}
    </section>
  );
}
