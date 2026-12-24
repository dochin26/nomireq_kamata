import { zValidator } from "@hono/zod-validator";
import { shopInputSchema, shopUpdateSchema, toFieldErrors, type ValidationErrorBody } from "@kamata/shared";
import { Hono } from "hono";
import { z } from "zod";
import type { AdminEnv } from "../auth/admin-session.js";
import type { Db } from "../db/client.js";
import type { ObjectStorage } from "../storage/object-storage.js";
import { listMasters } from "../masters/admin-masters.js";
import { deleteAdminShop, getAdminShop, listAdminShops, saveAdminShop } from "../shops/admin-shops.js";

const INVALID_INPUT = "入力内容を確認してください";
const NOT_FOUND = "店舗が見つかりません";
const CONFLICT = "ほかの画面で更新されています。再読み込みしてから編集してください";

const idParam = zValidator("param", z.object({ id: z.coerce.number().int().positive() }), (result, c) => {
  if (!result.success) return c.json({ error: NOT_FOUND }, 404);
});

const createBody = zValidator("json", shopInputSchema, (result, c) => {
  if (!result.success) {
    return c.json({ error: INVALID_INPUT, fieldErrors: toFieldErrors(result.error) } satisfies ValidationErrorBody, 400);
  }
});

/** 更新は全項目と、編集を始めたときの更新日時が必要（shopUpdateSchema） */
const updateBody = zValidator("json", shopUpdateSchema, (result, c) => {
  if (!result.success) {
    return c.json({ error: INVALID_INPUT, fieldErrors: toFieldErrors(result.error) } satisfies ValidationErrorBody, 400);
  }
});

/** 管理画面の店舗 API（/api/admin 配下）。ログイン確認は app.ts で /api/admin 全体にかけている */
export function createAdminShopRoutes(db: Db, storage: ObjectStorage | null) {
  return new Hono<AdminEnv>()
    .get("/masters", async (c) => c.json(await listMasters(db), 200))
    .get("/shops", async (c) => c.json({ shops: await listAdminShops(db) }, 200))
    .get("/shops/:id", idParam, async (c) => {
      const shop = await getAdminShop(db, c.req.valid("param").id);
      return shop ? c.json({ shop }, 200) : c.json({ error: NOT_FOUND }, 404);
    })
    .post("/shops", createBody, async (c) => {
      const result = await saveAdminShop(db, c.req.valid("json"));
      if (result.kind === "invalid") {
        return c.json({ error: INVALID_INPUT, fieldErrors: result.fieldErrors } satisfies ValidationErrorBody, 400);
      }
      // 登録では起こらないが、型をそろえるため更新と同じ扱いにする
      if (result.kind === "not_found") return c.json({ error: NOT_FOUND }, 404);
      if (result.kind === "conflict") return c.json({ error: CONFLICT }, 409);
      return c.json({ shop: result.shop }, 201);
    })
    .put("/shops/:id", idParam, updateBody, async (c) => {
      const { expectedUpdatedAt, ...data } = c.req.valid("json");
      const result = await saveAdminShop(db, data, { id: c.req.valid("param").id, expectedUpdatedAt });
      if (result.kind === "invalid") {
        return c.json({ error: INVALID_INPUT, fieldErrors: result.fieldErrors } satisfies ValidationErrorBody, 400);
      }
      if (result.kind === "not_found") return c.json({ error: NOT_FOUND }, 404);
      if (result.kind === "conflict") return c.json({ error: CONFLICT }, 409);
      return c.json({ shop: result.shop }, 200);
    })
    .delete("/shops/:id", idParam, async (c) => {
      const deleted = await deleteAdminShop(db, storage, c.req.valid("param").id);
      return deleted ? c.body(null, 204) : c.json({ error: NOT_FOUND }, 404);
    });
}
