/**
 * 公開サイトの HTML に、共有したときのプレビュー（OGP）とページのタイトルを差し込む。
 * 公開サイトは SPA で、LINE や X のプレビューは JavaScript を動かさずに HTML だけを読むので、
 * 店舗詳細（/shops/:id）だけはサーバーで店名・紹介文・1 枚目の写真を入れて返す。
 * ほかのページ、下書き・存在しない店舗はサイト共通の値にする（下書きの店名などは出さない）。
 */
import type { DbExecutor } from "../db/client.js";
import { firstImageKey, OG_IMAGE_SIZE, ogImageUrl } from "../images/shop-images.js";
import { getPublicShop } from "./public-shops.js";

export const SITE_NAME = "蒲田しよか！";
export const SITE_DESCRIPTION = "蒲田のおすすめ飲食店を紹介するサイトです。エリアやジャンルからお店を探せます。";
/** 写真がないときのプレビューの画像（apps/web/public/assets/og-default.png。店舗の写真のプレビュー用と同じ 1200×630） */
export const DEFAULT_OG_IMAGE = "/assets/og-default.png";
/** プレビューの説明文の長さ（長いと各サービスで省略されるので、先に短くする） */
export const OG_DESCRIPTION_LENGTH = 100;

type PageMeta = {
  title: string;
  description: string;
  /** プレビューの画像（絶対 URL）と形式。大きさはどれも OG_IMAGE_SIZE */
  image: { url: string; type: "image/jpeg" | "image/png" };
  url: string;
  type: "website" | "article";
  /** 店舗詳細の形の URL なのに、公開中の店舗がない（下書き・存在しない・数値でない ID）。HTTP では 404 を返す */
  notFound: boolean;
};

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

/** 店舗詳細の形の URL（数値でない ID も含める。画面では「お店が見つかりません」になる） */
const SHOP_PATH = /^\/shops\/([^/]+)\/?$/;

/**
 * ページの URL から、差し込む値を決める。
 * @param pathAndQuery 開かれたページのパスとクエリ（検索結果の URL を共有したときも、その条件の URL にする）
 */
export async function pageMeta(db: DbExecutor, pathAndQuery: string, origin: string): Promise<PageMeta> {
  const path = pathAndQuery.split("?")[0]!;
  const site: PageMeta = {
    title: SITE_NAME,
    description: SITE_DESCRIPTION,
    image: { url: new URL(DEFAULT_OG_IMAGE, origin).href, type: "image/png" },
    url: new URL(pathAndQuery, origin).href,
    type: "website",
    notFound: false,
  };
  const match = SHOP_PATH.exec(path);
  if (!match) return site;
  const id = /^[1-9][0-9]{0,9}$/.test(match[1]!) ? Number(match[1]) : null;
  const shop = id !== null && id <= 2_147_483_647 ? await getPublicShop(db, id) : null;
  if (!shop) return { ...site, notFound: true };
  const imageKey = await firstImageKey(db, shop.id);
  return {
    title: `${shop.name} | ${SITE_NAME}`,
    description: toOgDescription(shop.introduction),
    // 写真は、アップロード時に作ったプレビュー用の JPEG（1200×630 に切り抜いたもの）を使う
    image: imageKey ? { url: new URL(ogImageUrl(imageKey), origin).href, type: "image/jpeg" } : site.image,
    url: new URL(`/shops/${shop.id}`, origin).href,
    type: "article",
    notFound: false,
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
    ["property", "og:image", meta.image.url],
    ["property", "og:image:type", meta.image.type],
    // 大きさがあると、初めて共有したときもプレビューの画像が出やすい
    ["property", "og:image:width", String(OG_IMAGE_SIZE.width)],
    ["property", "og:image:height", String(OG_IMAGE_SIZE.height)],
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

/**
 * 公開サイトの HTML を、そのページ用の値を差し込んで返す。
 * 店舗詳細の形の URL なのに公開中の店舗がないときは status を 404 にする（掲載をやめた店舗の URL が
 * 検索結果に残らないように。画面は同じ HTML で「お店が見つかりません」を出す）
 */
export async function renderPublicHtml(
  db: DbExecutor,
  template: string,
  pathAndQuery: string,
  origin: string,
): Promise<{ html: string; status: 200 | 404 }> {
  const meta = await pageMeta(db, pathAndQuery, origin);
  return { html: injectMeta(template, meta), status: meta.notFound ? 404 : 200 };
}
