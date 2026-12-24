import { eq, sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { hashPassword } from "../src/auth/password.js";
import { createDb } from "../src/db/client.js";
import { admins, areas, genres, shops } from "../src/db/schema.js";
import { seedMasters } from "../src/db/seed.js";
import { loadEnv } from "../src/env.js";
import { TEST_DATABASE_URL } from "./global-setup.js";

const ORIGIN = "http://localhost:5173";
const EMAIL = "owner@example.com";
const PASSWORD = "correct-horse-battery";

const { db, pool } = createDb(TEST_DATABASE_URL);
const app = createApp({ db, env: loadEnv({ DATABASE_URL: TEST_DATABASE_URL, ADMIN_ORIGIN: ORIGIN, NODE_ENV: "test" }) });

let passwordHash: string;
let cookie: string;

beforeEach(async () => {
  await db.execute(sql`truncate table
    shop_genres, shop_images, shop_menus, shops, genres, areas, login_attempts, sessions, admins
    restart identity cascade`);
  await seedMasters(db);
  passwordHash ??= await hashPassword(PASSWORD);
  await db.insert(admins).values({ email: EMAIL, passwordHash });
  const res = await app.request("/api/admin/login", {
    method: "POST",
    headers: { "content-type": "application/json", origin: ORIGIN },
    body: JSON.stringify({ email: EMAIL, password: PASSWORD }),
  });
  cookie = (res.headers.get("set-cookie") ?? "").split(";")[0]!;
});

afterAll(async () => {
  await pool.end();
});

function call(method: string, path: string, body?: unknown) {
  return app.request(`/api/admin${path}`, {
    method,
    headers: { origin: ORIGIN, cookie, ...(body === undefined ? {} : { "content-type": "application/json" }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function idOf(table: typeof areas | typeof genres, slug: string) {
  const [row] = await db.select({ id: table.id }).from(table).where(eq(table.slug, slug));
  return row!.id;
}

/** 店舗を登録する（店舗 API 経由なので search_text も作られる） */
async function createShop(input: Record<string, unknown>) {
  const res = await call("POST", "/shops", input);
  expect(res.status).toBe(201);
  return (await res.json()).shop as { id: number };
}

async function searchTextOf(id: number) {
  const [row] = await db.select({ searchText: shops.searchText }).from(shops).where(eq(shops.id, id));
  return row!.searchText;
}

for (const [kind, label, slug, sample] of [
  ["areas", "エリア", "higashiguchi", "東口"],
  ["genres", "ジャンル", "snack", "スナック"],
] as const) {
  describe(`${label}（/${kind}）`, () => {
    it("一覧は並び順で、非表示の項目も含め、使っている店舗の数を返す", async () => {
      const id = await idOf(kind === "areas" ? areas : genres, slug);
      await createShop(kind === "areas" ? { name: "店", areaId: id } : { name: "店", genreIds: [id] });
      const { items } = await (await call("GET", `/${kind}`)).json();
      expect(items[0]).toMatchObject({ isActive: true });
      expect(items.find((i: { slug: string }) => i.slug === slug)).toMatchObject({ name: sample, shopCount: 1 });
    });

    it("店舗の数は項目ごとに数える（使っていない項目は 0）", async () => {
      const table = kind === "areas" ? areas : genres;
      const used = await idOf(table, slug);
      // 使う項目とは別の ID の店舗を複数作り、ID の取り違えがあれば数がずれるようにする
      for (const n of [1, 2, 3]) {
        await createShop(kind === "areas" ? { name: `店${n}`, areaId: used } : { name: `店${n}`, genreIds: [used] });
      }
      const { items } = await (await call("GET", `/${kind}`)).json();
      for (const item of items as { id: number; shopCount: number }[]) {
        expect(item.shopCount, `id=${item.id}`).toBe(item.id === used ? 3 : 0);
      }
    });

    it("公開中の店舗の数は、下書きの店舗を数えない", async () => {
      const table = kind === "areas" ? areas : genres;
      const id = await idOf(table, slug);
      const use = kind === "areas" ? { areaId: id } : { genreIds: [id] };
      await createShop({ name: "下書きの店", ...use });
      const published = {
        introduction: "紹介文",
        address: "東京都大田区蒲田5丁目",
        areaId: await idOf(areas, "higashiguchi"),
        latitude: 35.56,
        longitude: 139.71,
        hasKaraoke: false,
        status: "published",
      };
      await createShop({ name: "公開の店", ...published, ...use });
      const { items } = await (await call("GET", `/${kind}`)).json();
      expect(items.find((i: { id: number }) => i.id === id)).toMatchObject({ shopCount: 2, publishedShopCount: 1 });
    });

    it("表記の揺れを除くと同じ名前は、追加でも名前の変更でもエラーにする", async () => {
      await call("POST", `/${kind}`, { name: "テスト酒場", slug: "test-sakaba" });
      const create = await call("POST", `/${kind}`, { name: "ﾃｽﾄ酒場", slug: "test-sakaba-2" });
      expect(create.status).toBe(400);
      expect((await create.json()).fieldErrors).toEqual({ name: ["表記の揺れを除くと「テスト酒場」と同じ名前です"] });

      const { item } = await (await call("POST", `/${kind}`, { name: "別の項目", slug: "another" })).json();
      const rename = await call("PATCH", `/${kind}/${item.id}`, { name: "てすと酒場" });
      expect(rename.status).toBe(400);
      expect((await rename.json()).fieldErrors).toEqual({ name: ["表記の揺れを除くと「テスト酒場」と同じ名前です"] });
    });

    it("自分自身の表記を変える（揺れ違いにする）のは許す", async () => {
      const { item } = await (await call("POST", `/${kind}`, { name: "テスト酒場", slug: "test-sakaba" })).json();
      const res = await call("PATCH", `/${kind}/${item.id}`, { name: "ﾃｽﾄ酒場" });
      expect(res.status).toBe(200);
      expect((await res.json()).item.name).toBe("ﾃｽﾄ酒場");
    });

    it("slug は、どの店舗にも使われていない間だけ変えられる", async () => {
      const { item } = await (await call("POST", `/${kind}`, { name: "打ち間違い", slug: "uchimachigai-typo" })).json();
      const fixed = await call("PATCH", `/${kind}/${item.id}`, { slug: "uchimachigai" });
      expect(fixed.status).toBe(200);
      expect((await fixed.json()).item.slug).toBe("uchimachigai");

      const id = await idOf(kind === "areas" ? areas : genres, slug);
      await createShop(kind === "areas" ? { name: "店", areaId: id } : { name: "店", genreIds: [id] });
      const used = await call("PATCH", `/${kind}/${id}`, { slug: "changed" });
      expect(used.status).toBe(400);
      expect((await used.json()).fieldErrors).toEqual({
        slug: ["1 店舗で使われているため slug は変えられません（公開サイトの URL が変わるため）"],
      });
    });

    it("slug を別の項目と同じにはできない", async () => {
      const { item } = await (await call("POST", `/${kind}`, { name: "新しい項目", slug: "new-item" })).json();
      const res = await call("PATCH", `/${kind}/${item.id}`, { slug });
      expect(res.status).toBe(400);
      expect((await res.json()).fieldErrors).toEqual({ slug: [`同じ slug の${label}があります`] });
    });

    it("追加すると末尾に並ぶ", async () => {
      const res = await call("POST", `/${kind}`, { name: "新しい項目", slug: "new-item" });
      expect(res.status).toBe(201);
      const { item } = await res.json();
      expect(item).toMatchObject({ name: "新しい項目", slug: "new-item", isActive: true, shopCount: 0, publishedShopCount: 0 });
      const { items } = await (await call("GET", `/${kind}`)).json();
      expect(items.at(-1).id).toBe(item.id);
    });

    it("名前・slug の重複と、slug の形式の誤りは項目ごとのエラー", async () => {
      const dupName = await call("POST", `/${kind}`, { name: sample, slug: "other" });
      expect(dupName.status).toBe(400);
      expect((await dupName.json()).fieldErrors).toEqual({ name: [`同じ名前の${label}があります`] });

      const dupSlug = await call("POST", `/${kind}`, { name: "別の名前", slug });
      expect((await dupSlug.json()).fieldErrors).toEqual({ slug: [`同じ slug の${label}があります`] });

      const badSlug = await call("POST", `/${kind}`, { name: "別の名前", slug: "Bad Slug" });
      expect(badSlug.status).toBe(400);
      expect(Object.keys((await badSlug.json()).fieldErrors)).toEqual(["slug"]);
    });

    it("名前を変えると、その項目を使っている店舗の search_text が作り直される", async () => {
      const id = await idOf(kind === "areas" ? areas : genres, slug);
      const using = await createShop(kind === "areas" ? { name: "使う店", areaId: id } : { name: "使う店", genreIds: [id] });
      const other = await createShop({ name: "使わない店" });

      const res = await call("PATCH", `/${kind}/${id}`, { name: "新しい名前" });
      expect(res.status).toBe(200);
      expect((await res.json()).item).toMatchObject({ id, name: "新しい名前", slug });
      expect(await searchTextOf(using.id)).toBe("使う店 新しい名前");
      expect(await searchTextOf(other.id)).toBe("使わない店");
    });

    it("名前を別の項目と同じにはできない", async () => {
      const id = await idOf(kind === "areas" ? areas : genres, slug);
      const { items } = await (await call("GET", `/${kind}`)).json();
      const another = items.find((i: { id: number }) => i.id !== id).name;
      const res = await call("PATCH", `/${kind}/${id}`, { name: another });
      expect(res.status).toBe(400);
      expect((await res.json()).fieldErrors).toEqual({ name: [`同じ名前の${label}があります`] });
    });

    it("非表示にでき、店舗に使われている項目も非表示にできる", async () => {
      const id = await idOf(kind === "areas" ? areas : genres, slug);
      await createShop(kind === "areas" ? { name: "店", areaId: id } : { name: "店", genreIds: [id] });
      const res = await call("PATCH", `/${kind}/${id}`, { isActive: false });
      expect(res.status).toBe(200);
      expect((await res.json()).item).toMatchObject({ isActive: false, shopCount: 1 });
      expect((await (await call("PATCH", `/${kind}/${id}`, { isActive: true })).json()).item.isActive).toBe(true);
    });

    it("並び替えると、送った順に並ぶ", async () => {
      const { items } = await (await call("GET", `/${kind}`)).json();
      const reversed = items.map((i: { id: number }) => i.id).reverse();
      const res = await call("PUT", `/${kind}/order`, { ids: reversed });
      expect(res.status).toBe(200);
      expect((await res.json()).items.map((i: { id: number }) => i.id)).toEqual(reversed);
    });

    it("並び替えで、ほかの画面で増えた・消えた項目があれば 409 にし、並び順を変えない", async () => {
      const { items } = await (await call("GET", `/${kind}`)).json();
      const ids = items.map((i: { id: number }) => i.id);
      await call("POST", `/${kind}`, { name: "別の画面で追加", slug: "added" });

      const res = await call("PUT", `/${kind}/order`, { ids: [...ids].reverse() });
      expect(res.status).toBe(409);
      expect((await res.json()).fieldErrors.ids[0]).toContain("再読み込み");
      const after = (await (await call("GET", `/${kind}`)).json()).items.map((i: { id: number }) => i.id);
      expect(after.slice(0, ids.length)).toEqual(ids);
    });

    it("店舗に使われていない項目は削除できる", async () => {
      const { item } = await (await call("POST", `/${kind}`, { name: "消す項目", slug: "to-delete" })).json();
      expect((await call("DELETE", `/${kind}/${item.id}`)).status).toBe(204);
      expect((await call("DELETE", `/${kind}/${item.id}`)).status).toBe(404);
    });

    it("店舗に使われている項目は削除できず、理由を返す", async () => {
      const id = await idOf(kind === "areas" ? areas : genres, slug);
      for (const n of [1, 2]) {
        await createShop(kind === "areas" ? { name: `店${n}`, areaId: id } : { name: `店${n}`, genreIds: [id] });
      }
      const res = await call("DELETE", `/${kind}/${id}`);
      expect(res.status).toBe(409);
      expect((await res.json()).error).toBe(
        `「${sample}」は 2 店舗で使われているため削除できません。選択肢から隠すには「非表示」にしてください`,
      );
      expect((await (await call("GET", `/${kind}`)).json()).items.some((i: { id: number }) => i.id === id)).toBe(true);
    });

    it("存在しない項目は 404", async () => {
      expect((await call("PATCH", `/${kind}/9999`, { isActive: false })).status).toBe(404);
      expect((await call("PATCH", `/${kind}/abc`, { isActive: false })).status).toBe(404);
      expect((await call("DELETE", `/${kind}/9999`)).status).toBe(404);
    });

    it("変更する項目がなければ 400", async () => {
      const id = await idOf(kind === "areas" ? areas : genres, slug);
      expect((await call("PATCH", `/${kind}/${id}`, {})).status).toBe(400);
    });
  });
}

describe("選択肢（/masters）", () => {
  it("店舗のフォーム用に、エリア・ジャンルを slug と使っている店舗の数付きで返す", async () => {
    const { areas: areaList, genres: genreList } = await (await call("GET", "/masters")).json();
    expect(areaList[0]).toEqual({
      id: expect.any(Number),
      name: "東口",
      slug: "higashiguchi",
      sortOrder: 10,
      isActive: true,
      shopCount: 0,
      publishedShopCount: 0,
    });
    expect(genreList).toHaveLength(15);
  });
});

describe("同時に書き込んだとき", () => {
  // ロックの順番（エリア・ジャンルの表 → その行 → 店舗の行）がそろっていないとデッドロック（40P01）で 500 になる。
  // 修正前は 4 種類を同時に 40 回走らせると約半数が 500 になった
  it("並び替え・名前の変更・表示の切り替え・店舗の保存・削除を同時に走らせても 500 にならない", async () => {
    const shop = await createShop({ name: "店", areaId: await idOf(areas, "higashiguchi"), genreIds: [1, 2, 3] });
    const statuses: number[] = [];
    for (let i = 0; i < 15; i++) {
      const current = (await (await call("GET", `/shops/${shop.id}`)).json()).shop;
      const { id: _id, firstPublishedAt: _f, createdAt: _c, updatedAt, ...input } = current;
      const responses = await Promise.all([
        call("PATCH", "/areas/1", { name: i % 2 ? "東口" : "東口エリア" }),
        call("PUT", "/areas/order", { ids: [4, 3, 2, 1].sort(() => Math.random() - 0.5) }),
        call("PATCH", "/areas/1", { isActive: true }),
        call("PATCH", "/genres/2", { name: i % 2 ? "中華" : "中華料理" }),
        call("PUT", "/genres/order", { ids: Array.from({ length: 15 }, (_, k) => k + 1).sort(() => Math.random() - 0.5) }),
        call("PUT", `/shops/${shop.id}`, { ...input, regularHoliday: `日曜${i}`, expectedUpdatedAt: updatedAt }),
        call("DELETE", "/areas/1"),
      ]);
      statuses.push(...responses.map((r) => r.status));
    }
    expect(statuses.filter((s) => s >= 500)).toEqual([]);
  }, 30_000);
});
