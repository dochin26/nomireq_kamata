import { zValidator } from "@hono/zod-validator";
import { IMAGE_LIMITS, shopImageOrderSchema, toFieldErrors } from "@kamata/shared";
import { Hono } from "hono";
import { z } from "zod";
import type { AdminEnv } from "../auth/admin-session.js";
import type { Db } from "../db/client.js";
import { addShopImage, deleteShopImage, ImageInputError, listShopImages, reorderShopImages } from "../images/shop-images.js";
import type { ObjectStorage } from "../storage/object-storage.js";

const SHOP_NOT_FOUND = "店舗が見つかりません";
const NO_STORAGE = "画像の保存先が設定されていません";
const MAX_MB = IMAGE_LIMITS.maxBytes / 1024 / 1024;

const shopIdParam = zValidator("param", z.object({ id: z.coerce.number().int().positive() }), (result, c) => {
  if (!result.success) return c.json({ error: SHOP_NOT_FOUND }, 404);
});
const imageParam = zValidator(
  "param",
  z.object({ id: z.coerce.number().int().positive(), imageId: z.coerce.number().int().positive() }),
  (result, c) => {
    if (!result.success) return c.json({ error: "画像が見つかりません" }, 404);
  },
);

/**
 * 店舗の画像の管理 API（/api/admin/shops/:id/images 配下）。ログイン確認は app.ts で /api/admin 全体にかけている。
 * アップロードは multipart/form-data（file 欄）で受ける。フォームの形なので csrf ミドルウェアが Origin を確かめる
 */
export function createAdminShopImageRoutes(db: Db, storage: ObjectStorage | null) {
  return new Hono<AdminEnv>()
    .get("/shops/:id/images", shopIdParam, async (c) => c.json({ images: await listShopImages(db, c.req.valid("param").id) }, 200))
    .post("/shops/:id/images", shopIdParam, async (c) => {
      if (!storage) return c.json({ error: NO_STORAGE }, 503);
      const form = await c.req.formData().catch(() => null);
      const file = form?.get("file");
      if (!(file instanceof File)) return c.json({ error: "画像のファイルを選んでください" }, 400);
      if (file.size > IMAGE_LIMITS.maxBytes) return c.json({ error: `画像は ${MAX_MB}MB 以下にしてください` }, 413);
      try {
        const result = await addShopImage(db, storage, c.req.valid("param").id, new Uint8Array(await file.arrayBuffer()));
        if (result.kind === "not_found") return c.json({ error: SHOP_NOT_FOUND }, 404);
        if (result.kind === "too_many") return c.json({ error: `画像は 1 店舗 ${IMAGE_LIMITS.perShop} 枚までです` }, 409);
        return c.json({ images: result.images }, 201);
      } catch (e) {
        if (e instanceof ImageInputError) return c.json({ error: e.message }, 400);
        throw e;
      }
    })
    .put(
      "/shops/:id/images/order",
      shopIdParam,
      zValidator("json", shopImageOrderSchema, (result, c) => {
        if (!result.success) return c.json({ error: "入力内容を確認してください", fieldErrors: toFieldErrors(result.error) }, 400);
      }),
      async (c) => {
        const result = await reorderShopImages(db, c.req.valid("param").id, c.req.valid("json").ids);
        if (result.kind === "not_found") return c.json({ error: SHOP_NOT_FOUND }, 404);
        if (result.kind === "conflict") {
          return c.json({ error: "ほかの画面で画像が追加・削除されています。再読み込みしてから並び替えてください" }, 409);
        }
        return c.json({ images: result.images }, 200);
      },
    )
    .delete("/shops/:id/images/:imageId", imageParam, async (c) => {
      if (!storage) return c.json({ error: NO_STORAGE }, 503);
      const { id, imageId } = c.req.valid("param");
      const result = await deleteShopImage(db, storage, id, imageId);
      if (result.kind === "not_found") return c.json({ error: "画像が見つかりません" }, 404);
      return c.json({ images: result.images }, 200);
    });
}
