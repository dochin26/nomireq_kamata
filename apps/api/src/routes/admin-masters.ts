import { zValidator } from "@hono/zod-validator";
import {
  masterCreateSchema,
  masterOrderSchema,
  masterUpdateSchema,
  toFieldErrors,
  type ValidationErrorBody,
} from "@kamata/shared";
import { Hono } from "hono";
import { z } from "zod";
import type { AdminEnv } from "../auth/admin-session.js";
import type { Db } from "../db/client.js";
import {
  createMaster,
  deleteMaster,
  listMasterItems,
  type MasterKind,
  reorderMasters,
  updateMaster,
} from "../masters/admin-masters.js";

const INVALID_INPUT = "入力内容を確認してください";
const NOT_FOUND = { areas: "エリアが見つかりません", genres: "ジャンルが見つかりません" } as const;

function invalidBody(fieldErrors: ValidationErrorBody["fieldErrors"]): ValidationErrorBody {
  return { error: INVALID_INPUT, fieldErrors };
}

function body<T extends z.ZodType>(schema: T) {
  return zValidator("json", schema, (result, c) => {
    if (!result.success) return c.json(invalidBody(toFieldErrors(result.error)), 400);
  });
}

/**
 * エリア（/areas）・ジャンル（/genres）の管理 API（/api/admin 配下）。
 * ログイン確認は app.ts で /api/admin 全体にかけている。
 */
function masterRoutes(db: Db, kind: MasterKind) {
  const idParam = zValidator("param", z.object({ id: z.coerce.number().int().positive() }), (result, c) => {
    if (!result.success) return c.json({ error: NOT_FOUND[kind] }, 404);
  });

  return new Hono<AdminEnv>()
    .get("/", async (c) => c.json({ items: await listMasterItems(db, kind) }, 200))
    .post("/", body(masterCreateSchema), async (c) => {
      const result = await createMaster(db, kind, c.req.valid("json"));
      if (result.kind === "invalid") return c.json(invalidBody(result.fieldErrors), 400);
      if (result.kind === "not_found") return c.json({ error: NOT_FOUND[kind] }, 404);
      return c.json({ item: result.item }, 201);
    })
    .put("/order", body(masterOrderSchema), async (c) => {
      const result = await reorderMasters(db, kind, c.req.valid("json").ids);
      if (result.kind === "invalid") return c.json(invalidBody(result.fieldErrors), 409);
      return c.json({ items: result.items }, 200);
    })
    .patch("/:id", idParam, body(masterUpdateSchema), async (c) => {
      const result = await updateMaster(db, kind, c.req.valid("param").id, c.req.valid("json"));
      if (result.kind === "invalid") return c.json(invalidBody(result.fieldErrors), 400);
      if (result.kind === "not_found") return c.json({ error: NOT_FOUND[kind] }, 404);
      return c.json({ item: result.item }, 200);
    })
    .delete("/:id", idParam, async (c) => {
      const result = await deleteMaster(db, kind, c.req.valid("param").id);
      if (result.kind === "not_found") return c.json({ error: NOT_FOUND[kind] }, 404);
      if (result.kind === "in_use") return c.json({ error: result.message }, 409);
      return c.body(null, 204);
    });
}

export function createAdminMasterRoutes(db: Db) {
  return new Hono<AdminEnv>().route("/areas", masterRoutes(db, "areas")).route("/genres", masterRoutes(db, "genres"));
}
