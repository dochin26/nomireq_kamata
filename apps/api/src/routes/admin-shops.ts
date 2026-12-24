import { zValidator } from "@hono/zod-validator";
import { shopInputSchema, toFieldErrors, type ValidationErrorBody } from "@kamata/shared";
import { Hono } from "hono";
import { z } from "zod";
import { type AdminEnv, createRequireAdmin } from "../auth/admin-session.js";
import type { Db } from "../db/client.js";
import { deleteAdminShop, getAdminShop, listAdminShops, listMasters, saveAdminShop } from "../shops/admin-shops.js";

const INVALID_INPUT = "入力内容を確認してください";
const NOT_FOUND = "店舗が見つかりません";

const idParam = zValidator("param", z.object({ id: z.coerce.number().int().positive() }), (result, c) => {
  if (!result.success) return c.json({ error: NOT_FOUND }, 404);
});

const shopBody = zValidator("json", shopInputSchema, (result, c) => {
  if (!result.success) {
    return c.json({ error: INVALID_INPUT, fieldErrors: toFieldErrors(result.error) } satisfies ValidationErrorBody, 400);
  }
});

/** 管理画面の店舗 API（/api/admin 配下）。すべてログインが必要 */
export function createAdminShopRoutes(db: Db, opts: { secureCookie: boolean }) {
  const requireAdmin = createRequireAdmin(db, opts);

  return new Hono<AdminEnv>()
    // "/shops/*" は "/shops" にも当たる（一覧・登録も含めて 1 回だけ確認する）
    .use("/shops/*", requireAdmin)
    .use("/masters", requireAdmin)
    .get("/masters", async (c) => c.json(await listMasters(db), 200))
    .get("/shops", async (c) => c.json({ shops: await listAdminShops(db) }, 200))
    .get("/shops/:id", idParam, async (c) => {
      const shop = await getAdminShop(db, c.req.valid("param").id);
      return shop ? c.json({ shop }, 200) : c.json({ error: NOT_FOUND }, 404);
    })
    .post("/shops", shopBody, async (c) => {
      const result = await saveAdminShop(db, c.req.valid("json"));
      if (result.kind === "invalid") {
        return c.json({ error: INVALID_INPUT, fieldErrors: result.fieldErrors } satisfies ValidationErrorBody, 400);
      }
      if (result.kind === "not_found") return c.json({ error: NOT_FOUND }, 404);
      return c.json({ shop: result.shop }, 201);
    })
    .put("/shops/:id", idParam, shopBody, async (c) => {
      const result = await saveAdminShop(db, c.req.valid("json"), c.req.valid("param").id);
      if (result.kind === "invalid") {
        return c.json({ error: INVALID_INPUT, fieldErrors: result.fieldErrors } satisfies ValidationErrorBody, 400);
      }
      if (result.kind === "not_found") return c.json({ error: NOT_FOUND }, 404);
      return c.json({ shop: result.shop }, 200);
    })
    .delete("/shops/:id", idParam, async (c) => {
      const deleted = await deleteAdminShop(db, c.req.valid("param").id);
      return deleted ? c.body(null, 204) : c.json({ error: NOT_FOUND }, 404);
    });
}
