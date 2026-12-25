import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createDb } from "../src/db/client.js";
import { areas, shopImages, shops } from "../src/db/schema.js";
import { seedMasters } from "../src/db/seed.js";
import { escapeHtml, OG_DESCRIPTION_LENGTH, renderPublicHtml, SITE_DESCRIPTION, toOgDescription } from "../src/public/ogp.js";
import { TEST_DATABASE_URL } from "./global-setup.js";

const { db, pool } = createDb(TEST_DATABASE_URL);
const ORIGIN = "https://kamata.example.com";
// 実際の公開サイトの HTML（ビルド後も <title>・description・</head> の形は変わらない）
const template = readFileSync(resolve(import.meta.dirname, "../../web/index.html"), "utf8");

beforeEach(async () => {
  await db.execute(sql`truncate table shop_genres, shop_images, shop_menus, shops, genres, areas restart identity cascade`);
  await seedMasters(db);
});

afterAll(async () => {
  await pool.end();
});

async function insertShop(opts: { name: string; introduction?: string; published?: boolean }) {
  const [area] = await db.select({ id: areas.id }).from(areas).where(eq(areas.slug, "higashiguchi"));
  const published = opts.published ?? true;
  const [shop] = await db
    .insert(shops)
    .values({
      name: opts.name,
      introduction: opts.introduction ?? `${opts.name}の紹介文`,
      address: "東京都大田区蒲田5丁目",
      areaId: area!.id,
      latitude: 35.56,
      longitude: 139.71,
      hasKaraoke: false,
      status: published ? "published" : "draft",
      firstPublishedAt: published ? new Date("2026-12-01T00:00:00Z") : null,
    })
    .returning();
  return shop!;
}

/** HTML から <meta property|name="key" content="…"> の値を取り出す（エスケープは戻さない） */
function meta(html: string, key: string): string | undefined {
  return new RegExp(`<meta (?:property|name)="${key}" content="([^"]*)" />`).exec(html)?.[1];
}
const title = (html: string) => /<title>([^<]*)<\/title>/.exec(html)?.[1];

describe("共有したときのプレビュー（OGP）", () => {
  it("公開中の店舗の詳細は、店名・紹介文・1 枚目の写真（大きいサイズ）を絶対 URL で入れる", async () => {
    const shop = await insertShop({ name: "蒲田酒場", introduction: "羽根つき餃子と\nハイボールが名物。" });
    const key = (n: number) => `shops/${shop.id}/0000000${n}-0000-4000-8000-000000000000`;
    await db.insert(shopImages).values([
      { shopId: shop.id, objectKey: key(1), sortOrder: 20 },
      { shopId: shop.id, objectKey: key(2), sortOrder: 10 },
    ]);
    const html = (await renderPublicHtml(db, template, `/shops/${shop.id}`, ORIGIN)).html;
    expect(title(html)).toBe("蒲田酒場 | 蒲田しよか！");
    expect(meta(html, "og:title")).toBe("蒲田酒場 | 蒲田しよか！");
    expect(meta(html, "og:description")).toBe("羽根つき餃子と ハイボールが名物。");
    expect(meta(html, "description")).toBe("羽根つき餃子と ハイボールが名物。");
    // 写真は、アップロード時に作ったプレビュー用の JPEG（1200×630）
    expect(meta(html, "og:image")).toBe(`${ORIGIN}/img/${key(2)}-og.jpg`);
    expect(meta(html, "og:image:type")).toBe("image/jpeg");
    expect([meta(html, "og:image:width"), meta(html, "og:image:height")]).toEqual(["1200", "630"]);
    expect(meta(html, "og:url")).toBe(`${ORIGIN}/shops/${shop.id}`);
    expect(meta(html, "og:type")).toBe("article");
    expect(meta(html, "twitter:card")).toBe("summary_large_image");
    // 差し込んだ後も 1 つずつ（元の <title>・description が残って 2 つにならない）
    expect(html.match(/<title>/g)).toHaveLength(1);
    expect(html.match(/name="description"/g)).toHaveLength(1);
    expect(html).toContain('<div id="root"></div>');
  });

  it("写真がない店舗は、サイト共通の画像にする", async () => {
    const shop = await insertShop({ name: "写真のない店" });
    const html = (await renderPublicHtml(db, template, `/shops/${shop.id}`, ORIGIN)).html;
    expect(meta(html, "og:image")).toBe(`${ORIGIN}/assets/og-default.png`);
    expect(meta(html, "og:image:type")).toBe("image/png");
  });

  it("店舗詳細の形の URL なのに公開中の店舗がないときは 404、ほかのページと公開中の店舗は 200", async () => {
    const shop = await insertShop({ name: "公開の店" });
    const draft = await insertShop({ name: "下書きの店", published: false });
    const status = async (path: string) => (await renderPublicHtml(db, template, path, ORIGIN)).status;
    expect(await status(`/shops/${shop.id}`)).toBe(200);
    for (const path of [`/shops/${draft.id}`, "/shops/999999", "/shops/abc", "/shops/0"]) {
      expect(await status(path), path).toBe(404);
    }
    for (const path of ["/", "/shops", "/shops?genre=snack", "/genres"]) {
      expect(await status(path), path).toBe(200);
    }
  });

  it("下書き・存在しない店舗・数値でない ID・ほかのページはサイト共通の値にし、下書きの店名は出さない", async () => {
    const draft = await insertShop({ name: "まだ秘密の店", published: false });
    for (const path of [`/shops/${draft.id}`, "/shops/999999", "/shops/abc", "/shops/99999999999", "/", "/genres?area=higashiguchi"]) {
      const html = (await renderPublicHtml(db, template, path, ORIGIN)).html;
      expect(html, path).not.toContain("まだ秘密の店");
      expect(title(html), path).toBe("蒲田しよか！");
      expect(meta(html, "og:description"), path).toBe(SITE_DESCRIPTION);
      expect(meta(html, "og:image"), path).toBe(`${ORIGIN}/assets/og-default.png`);
      expect(meta(html, "og:type"), path).toBe("website");
    }
  });

  it("検索結果などの URL は、クエリも含めて og:url にする", async () => {
    const html = (await renderPublicHtml(db, template, "/shops?genre=snack&karaoke=1", ORIGIN)).html;
    expect(meta(html, "og:url")).toBe(`${ORIGIN}/shops?genre=snack&amp;karaoke=1`);
  });

  it("店名・紹介文は HTML エスケープしてから差し込む（タグや属性を壊さない）", async () => {
    const shop = await insertShop({ name: `<script>alert("x")</script>&'店`, introduction: `"><img src=x onerror=alert(1)>` });
    const html = (await renderPublicHtml(db, template, `/shops/${shop.id}`, ORIGIN)).html;
    expect(html).not.toContain("<script>alert");
    expect(html).not.toContain("<img src=x");
    expect(title(html)).toBe("&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;&amp;&#39;店 | 蒲田しよか！");
    expect(meta(html, "og:description")).toBe("&quot;&gt;&lt;img src=x onerror=alert(1)&gt;");
  });

  it("紹介文が長ければ、説明文は短く切る", async () => {
    const long = "あ".repeat(OG_DESCRIPTION_LENGTH + 50);
    expect([...toOgDescription(long)]).toHaveLength(OG_DESCRIPTION_LENGTH);
    expect(toOgDescription(long).endsWith("…")).toBe(true);
    expect(toOgDescription("短い  紹介文\n")).toBe("短い 紹介文");
    expect(escapeHtml(`&<>"'`)).toBe("&amp;&lt;&gt;&quot;&#39;");
  });
});
