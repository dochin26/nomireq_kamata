/**
 * 公開サイトの HTML に、共有したときのプレビュー（OGP）とページのタイトルを差し込む。
 * 公開サイトは SPA で、LINE や X のプレビューは JavaScript を動かさずに HTML だけを読むので、
 * 店舗詳細（/shops/:id）だけはサーバーで店名・紹介文・1 枚目の写真を入れて返す。
 * ほかのページ、下書き・存在しない店舗はサイト共通の値にする（下書きの店名などは出さない）。
 */
import type { DbExecutor } from "../db/client.js";
import { getPublicShop } from "./public-shops.js";

export const SITE_NAME = "蒲田しよか！";
export const SITE_DESCRIPTION = "蒲田のおすすめ飲食店を紹介するサイトです。エリアやジャンルからお店を探せます。";
/** 写真がないときのプレビューの画像（apps/web/public/assets/og-default.png） */
export const DEFAULT_OG_IMAGE = "/assets/og-default.png";
/** プレビューの説明文の長さ（長いと各サービスで省略されるので、先に短くする） */
export const OG_DESCRIPTION_LENGTH = 100;

type PageMeta = { title: string; description: string; image: string; url: string; type: "website" | "article" };

const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => ESCAPES[c]!);
}

/** 説明文: 改行・連続する空白を 1 つの空白にして、長ければ「…」で切る */
export function toOgDescription(text: string, length = OG_DESCRIPTION_LENGTH): string {
  const flat = text.replace(/\s+/g, " ").trim();
  const chars = [...flat]; // 絵文字などを途中で切らないよう、文字単位で数える
  return chars.length > length ? `${chars.slice(0, length - 1).join("")}…` : flat;
}

const SHOP_PATH = /^\/shops\/([1-9][0-9]{0,9})\/?$/;

/**
 * ページの URL から、差し込む値を決める。
 * @param pathAndQuery 開かれたページのパスとクエリ（検索結果の URL を共有したときも、その条件の URL にする）
 */
export async function pageMeta(db: DbExecutor, pathAndQuery: string, origin: string): Promise<PageMeta> {
  const path = pathAndQuery.split("?")[0]!;
  const site: PageMeta = {
    title: SITE_NAME,
    description: SITE_DESCRIPTION,
    image: new URL(DEFAULT_OG_IMAGE, origin).href,
    url: new URL(pathAndQuery, origin).href,
    type: "website",
  };
  const match = SHOP_PATH.exec(path);
  const id = match ? Number(match[1]) : null;
  const shop = id !== null && id <= 2_147_483_647 ? await getPublicShop(db, id) : null;
  if (!shop) return site;
  return {
    title: `${shop.name} | ${SITE_NAME}`,
    description: toOgDescription(shop.introduction),
    image: shop.images[0] ? new URL(shop.images[0].large, origin).href : site.image,
    url: new URL(`/shops/${shop.id}`, origin).href,
    type: "article",
  };
}

/** HTML の <title> を置き換え、</head> の前に OGP などを差し込む（値はすべてエスケープする） */
export function injectMeta(html: string, meta: PageMeta): string {
  const tags = [
    ["property", "og:site_name", SITE_NAME],
    ["property", "og:type", meta.type],
    ["property", "og:title", meta.title],
    ["property", "og:description", meta.description],
    ["property", "og:url", meta.url],
    ["property", "og:image", meta.image],
    ["property", "og:locale", "ja_JP"],
    ["name", "twitter:card", "summary_large_image"],
  ]
    .map(([attr, key, value]) => `<meta ${attr}="${key}" content="${escapeHtml(value!)}" />`)
    .join("\n    ");
  return html
    .replace(/<title>[\s\S]*?<\/title>/, () => `<title>${escapeHtml(meta.title)}</title>`)
    .replace(/<meta name="description" content="[^"]*" \/>/, () => `<meta name="description" content="${escapeHtml(meta.description)}" />`)
    .replace("</head>", () => `  ${tags}\n  </head>`);
}

/** 公開サイトの HTML を、そのページ用の値を差し込んで返す */
export async function renderPublicHtml(db: DbExecutor, template: string, pathAndQuery: string, origin: string): Promise<string> {
  return injectMeta(template, await pageMeta(db, pathAndQuery, origin));
}
