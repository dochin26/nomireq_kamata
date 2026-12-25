import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { PUBLIC_SEARCH_LIMITS, publicSearchQuerySchema } from "@kamata/shared";
import { z } from "zod";
import { getPublicShop, listLatestPublicShops, listPublicGenresInArea, listPublicMasters, searchPublicShops } from "../public/public-shops.js";
import type { Db } from "../db/client.js";

export const LATEST_SHOPS_LIMIT = { default: 6, max: 24 } as const;

const latestQuery = zValidator(
  "query",
  z.object({
    limit: z.coerce.number().int().min(1).max(LATEST_SHOPS_LIMIT.max).default(LATEST_SHOPS_LIMIT.default),
    area: z.string().trim().min(1).max(50).optional(),
  }),
  (result, c) => {
    if (!result.success) return c.json({ error: "検索条件が正しくありません" }, 400);
  },
);

const searchQuery = zValidator("query", publicSearchQuerySchema, (result, c) => {
  if (!result.success) return c.json({ error: "検索条件が正しくありません" }, 400);
});

/** 公開用 API のキャッシュ（店舗を更新してから公開サイトに反映されるまで最大 1 分。DB への問い合わせを減らす） */
export const PUBLIC_CACHE_CONTROL = "public, max-age=60";

/** 公開サイト向けの API（/api/public 配下。ログイン不要・読み取りのみ） */
export function createPublicRoutes(db: Db) {
  return new Hono()
    .use("*", async (c, next) => {
      await next();
      if (c.res.status === 200) c.header("cache-control", PUBLIC_CACHE_CONTROL);
    })
    .get("/masters", async (c) => c.json(await listPublicMasters(db), 200))
    // エリアを選んだ後のジャンル選び（数はそのエリアの公開中の店舗だけ）
    .get("/areas/:slug/genres", async (c) => {
      const list = await listPublicGenresInArea(db, c.req.param("slug"));
      if (!list) return c.json({ error: "エリアが見つかりません" }, 404);
      return c.json({ genres: list }, 200);
    })
    .get("/shops/latest", latestQuery, async (c) => {
      const { limit, area } = c.req.valid("query");
      return c.json({ shops: await listLatestPublicShops(db, { limit, areaSlug: area }) }, 200);
    })
    // 店舗の検索（条件は URL のクエリ。形は @kamata/shared の toPublicSearchParams）
    .get("/shops", searchQuery, async (c) =>
      c.json(await searchPublicShops(db, c.req.valid("query"), PUBLIC_SEARCH_LIMITS.perPage), 200),
    )
    // 店舗の詳細。下書き・存在しない店舗・数値でない ID は 404（下書きがあることも分からないようにする）
    .get("/shops/:id{[0-9]+}", async (c) => {
      const id = Number(c.req.param("id"));
      const shop = Number.isSafeInteger(id) && id <= 2_147_483_647 ? await getPublicShop(db, id) : null;
      if (!shop) return c.json({ error: "お店が見つかりません" }, 404);
      return c.json({ shop }, 200);
    });
}
