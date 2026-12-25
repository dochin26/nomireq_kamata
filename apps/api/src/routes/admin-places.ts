import { zValidator } from "@hono/zod-validator";
import { inArray } from "drizzle-orm";
import { Hono, type MiddlewareHandler } from "hono";
import { z } from "zod";
import type { AdminEnv } from "../auth/admin-session.js";
import type { Db } from "../db/client.js";
import { shops } from "../db/schema.js";
import { type PlacesClient, PlacesApiError } from "../places/google-places.js";

const NO_KEY = "Google の API キーが設定されていないため、候補の表示と住所からの位置の取得は使えません";
const FAILED = "Google から取得できませんでした。時間をおいて再度お試しください";

/** 候補の表示から詳細の取得までを 1 回の検索として数えてもらう印（ブラウザで作る UUID など） */
const sessionToken = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);

const invalid = (result: { success: boolean }, c: { json: (body: unknown, status: 400) => Response }) => {
  if (!result.success) return c.json({ error: "入力が正しくありません" }, 400);
};

/**
 * Google の場所の連携の管理 API（/api/admin/places 配下）。Google は API サーバーから呼び、キーはブラウザに出さない。
 * ログイン確認は app.ts で /api/admin 全体にかけている。キーがなければ 503
 */
export function createAdminPlaceRoutes(db: Db, places: PlacesClient | null) {
  const app = new Hono<AdminEnv>();
  // キーがなければ 503
  const requireKey: MiddlewareHandler<AdminEnv> = async (c, next) => {
    if (!places) return c.json({ error: NO_KEY }, 503);
    await next();
  };
  app.use("/places/*", requireKey);
  app.use("/geocode", requireKey);
  // Google が失敗したら 502（キーの誤りなどの詳しい理由はログにだけ残し、画面には出さない）
  app.onError((e, c) => {
    if (!(e instanceof PlacesApiError)) throw e;
    console.error(e.message);
    return c.json({ error: FAILED }, 502);
  });

  return app
    .get(
      "/places/autocomplete",
      zValidator("query", z.object({ q: z.string().trim().min(1).max(100), session: sessionToken }), invalid),
      async (c) => {
        const { q, session } = c.req.valid("query");
        const suggestions = await places!.autocomplete(q, session);
        // すでに登録した場所には印を付ける（同じ場所は 1 店舗だけなので、選んでも保存できない）
        const ids = suggestions.map((s) => s.placeId);
        const registered =
          ids.length === 0
            ? []
            : await db.select({ id: shops.id, placeId: shops.googlePlaceId }).from(shops).where(inArray(shops.googlePlaceId, ids));
        const shopByPlace = new Map(registered.map((r) => [r.placeId, r.id]));
        return c.json({ suggestions: suggestions.map((s) => ({ ...s, registeredShopId: shopByPlace.get(s.placeId) ?? null })) }, 200);
      },
    )
    .get(
      "/places/details",
      zValidator("query", z.object({ id: z.string().regex(/^[A-Za-z0-9_-]{1,300}$/), session: sessionToken.optional() }), invalid),
      async (c) => {
        const { id, session } = c.req.valid("query");
        const place = await places!.details(id, session);
        if (!place) return c.json({ error: "場所が見つかりません" }, 404);
        return c.json({ place }, 200);
      },
    )
    .get("/geocode", zValidator("query", z.object({ address: z.string().trim().min(1).max(200) }), invalid), async (c) => {
      const location = await places!.geocode(c.req.valid("query").address);
      if (!location) return c.json({ error: "この住所の位置が見つかりませんでした" }, 404);
      return c.json({ location }, 200);
    });
}
