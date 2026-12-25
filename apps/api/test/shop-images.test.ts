import { sql } from "drizzle-orm";
import sharp from "sharp";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { hashPassword } from "../src/auth/password.js";
import { createDb } from "../src/db/client.js";
import { admins } from "../src/db/schema.js";
import { seedMasters } from "../src/db/seed.js";
import { loadEnv } from "../src/env.js";
import { backfillOgImages, findOrphanImageFiles } from "../src/images/shop-images.js";
import { createMemoryStorage } from "../src/storage/object-storage.js";
import { TEST_DATABASE_URL } from "./global-setup.js";

const ORIGIN = "http://localhost:5173";
const EMAIL = "owner@example.com";
const PASSWORD = "correct-horse-battery";

const { db, pool } = createDb(TEST_DATABASE_URL);
const env = loadEnv({ DATABASE_URL: TEST_DATABASE_URL, ADMIN_ORIGIN: ORIGIN, NODE_ENV: "test" });
let storage = createMemoryStorage();
let app = createApp({ db, env, storage });

let passwordHash: string;
let cookie: string;

beforeEach(async () => {
  await db.execute(sql`truncate table
    shop_genres, shop_images, shop_menus, shops, genres, areas, login_attempts, sessions, admins
    restart identity cascade`);
  await seedMasters(db);
  storage = createMemoryStorage();
  app = createApp({ db, env, storage });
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

async function createShop(name = "店") {
  return (await (await call("POST", "/shops", { name })).json()).shop as { id: number };
}

/** テスト用の画像（既定は 3000×2000 の JPEG、撮影場所の代わりに著作権欄の EXIF 付き） */
async function makeImage(opts: { width?: number; height?: number; format?: "jpeg" | "png" | "webp" | "gif"; orientation?: number } = {}) {
  let img = sharp({ create: { width: opts.width ?? 3000, height: opts.height ?? 2000, channels: 3, background: "#c2410c" } });
  const format = opts.format ?? "jpeg";
  img = format === "gif" ? img.gif() : format === "png" ? img.png() : format === "webp" ? img.webp() : img.jpeg();
  img = img.withExif({ IFD0: { Copyright: "secret-location-test" } });
  if (opts.orientation) img = img.withMetadata({ orientation: opts.orientation });
  return new Uint8Array(await img.toBuffer());
}

function upload(shopId: number, bytes: Uint8Array, opts: { origin?: string; filename?: string; type?: string } = {}) {
  const form = new FormData();
  form.append("file", new File([bytes as Uint8Array<ArrayBuffer>], opts.filename ?? "photo.jpg", { type: opts.type ?? "image/jpeg" }));
  return app.request(`/api/admin/shops/${shopId}/images`, {
    method: "POST",
    headers: { origin: opts.origin ?? ORIGIN, cookie },
    body: form,
  });
}

/** 配信 URL から画像を取得する（既定はログイン中。下書きの店舗の写真はログイン中の管理者にだけ配信する） */
function getImage(url: string, opts: { loggedIn?: boolean } = {}) {
  return app.request(url, { headers: (opts.loggedIn ?? true) ? { cookie } : {} });
}

/** 配信 URL から画像を取得し、WebP として大きさとメタデータを調べる */
async function fetchImage(url: string) {
  const res = await getImage(url);
  const bytes = new Uint8Array(await res.arrayBuffer());
  return { res, meta: res.status === 200 ? await sharp(bytes).metadata() : null };
}

describe("アップロード", () => {
  it("JPEG を WebP の大（長辺 1600px）・小（長辺 600px）にして保存する", async () => {
    const shop = await createShop();
    const res = await upload(shop.id, await makeImage());
    expect(res.status).toBe(201);
    const { images } = await res.json();
    expect(images).toEqual([{ id: expect.any(Number), small: expect.stringMatching(/^\/img\/shops\/1\/[0-9a-f-]{36}-s\.webp$/), large: expect.stringMatching(/-l\.webp$/) }]);
    expect(storage.keys()).toHaveLength(3);

    const large = await fetchImage(images[0].large);
    expect(large.meta).toMatchObject({ format: "webp", width: 1600, height: 1067 });
    const small = await fetchImage(images[0].small);
    expect(small.meta).toMatchObject({ format: "webp", width: 600, height: 400 });
  });

  it("共有したときのプレビュー用に、1200×630 に切り抜いた JPEG も作る（縦長の写真でも同じ大きさ）", async () => {
    for (const [width, height] of [
      [3000, 2000],
      [1500, 3000],
      [400, 300], // 小さい画像も 1200×630 にする（各サービスが勧める大きさ）
    ] as const) {
      const { images } = await (await upload((await createShop()).id, await makeImage({ width, height }))).json();
      const res = await getImage(images[0].large.replace(/-l\.webp$/, "-og.jpg"));
      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toBe("image/jpeg");
      const meta = await sharp(new Uint8Array(await res.arrayBuffer())).metadata();
      expect(meta).toMatchObject({ format: "jpeg", width: 1200, height: 630 });
      expect(meta.exif).toBeUndefined();
    }
  });

  it("撮影場所などのメタデータ（EXIF）は残さない", async () => {
    const original = await makeImage();
    expect((await sharp(original).metadata()).exif).toBeDefined();
    const { images } = await (await upload((await createShop()).id, original)).json();
    expect((await fetchImage(images[0].large)).meta!.exif).toBeUndefined();
  });

  it("撮影時の向き（Orientation）に合わせて回転する", async () => {
    // 横長で保存され、「90 度回して表示」と記録された写真
    const { images } = await (await upload((await createShop()).id, await makeImage({ width: 800, height: 400, orientation: 6 }))).json();
    expect((await fetchImage(images[0].large)).meta).toMatchObject({ width: 400, height: 800 });
  });

  it("小さい画像は拡大しない", async () => {
    const { images } = await (await upload((await createShop()).id, await makeImage({ width: 300, height: 200, format: "png" }))).json();
    expect((await fetchImage(images[0].large)).meta).toMatchObject({ width: 300, height: 200 });
  });

  it("PNG・WebP も受け付け、GIF や画像でないファイルは受け付けない（中身で判定する）", async () => {
    const shop = await createShop();
    expect((await upload(shop.id, await makeImage({ format: "png" }), { filename: "a.png", type: "image/png" })).status).toBe(201);
    expect((await upload(shop.id, await makeImage({ format: "webp" }), { filename: "a.webp", type: "image/webp" })).status).toBe(201);

    const gif = await upload(shop.id, await makeImage({ format: "gif", width: 50, height: 50 }), { filename: "a.gif", type: "image/gif" });
    expect(gif.status).toBe(400);
    expect((await gif.json()).error).toBe("JPEG・PNG・WebP の画像を選んでください");
    // 拡張子・Content-Type を JPEG と偽っても、中身が画像でなければ受け付けない
    const fake = await upload(shop.id, new TextEncoder().encode("not an image"), { filename: "evil.jpg", type: "image/jpeg" });
    expect(fake.status).toBe(400);
    expect(storage.keys()).toHaveLength(6); // PNG と WebP の 2 枚分だけ（1 枚につき大・小・プレビュー用の 3 つ）
  });

  it("画素数が 5000 万を超える画像は、展開する前に断る（ファイルが小さくても）", async () => {
    // 単色の PNG は圧縮が効くので、8000×8000（6400 万画素）でもファイルは小さい
    const huge = new Uint8Array(await sharp({ create: { width: 8000, height: 8000, channels: 3, background: "#fff" } }).png().toBuffer());
    expect(huge.byteLength).toBeLessThan(1024 * 1024);
    const res = await upload((await createShop()).id, huge, { filename: "huge.png", type: "image/png" });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("画像の画素数が大きすぎます（5000 万画素まで）");
    expect(storage.keys()).toEqual([]);
  });

  it("10MB を超える画像は受け付けない", async () => {
    const shop = await createShop();
    const res = await upload(shop.id, new Uint8Array(10 * 1024 * 1024 + 1));
    expect(res.status).toBe(413);
    expect((await res.json()).error).toBe("画像は 10MB 以下にしてください");
    // multipart の余白を超える大きさは、本文を読む前に断る
    expect((await upload(shop.id, new Uint8Array(12 * 1024 * 1024))).status).toBe(413);
    expect(storage.keys()).toEqual([]);
  });

  it("1 店舗 5 枚まで。上限を超えた分はストレージにも残さない", async () => {
    const shop = await createShop();
    const image = await makeImage({ width: 100, height: 100 });
    for (let i = 0; i < 5; i++) expect((await upload(shop.id, image)).status).toBe(201);
    const res = await upload(shop.id, image);
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe("画像は 1 店舗 5 枚までです");
    expect(storage.keys()).toHaveLength(15);
  });

  it("同時にアップロードしても 5 枚を超えない", async () => {
    const shop = await createShop();
    const image = await makeImage({ width: 100, height: 100 });
    const statuses = (await Promise.all(Array.from({ length: 8 }, () => upload(shop.id, image)))).map((r) => r.status);
    expect(statuses.filter((s) => s === 201)).toHaveLength(5);
    expect(statuses.filter((s) => s === 409)).toHaveLength(3);
    expect(storage.keys()).toHaveLength(15);
  });

  it("存在しない店舗には 404 で、ストレージにも残さない", async () => {
    expect((await upload(9999, await makeImage({ width: 100, height: 100 }))).status).toBe(404);
    expect(storage.keys()).toEqual([]);
  });

  it("他サイトからのアップロードは CSRF として拒否する", async () => {
    const res = await upload((await createShop()).id, await makeImage({ width: 100, height: 100 }), { origin: "https://evil.example" });
    expect(res.status).toBe(403);
  });

  it("保存先が設定されていなければ 503", async () => {
    app = createApp({ db, env, storage: null });
    expect((await upload((await createShop()).id, await makeImage({ width: 100, height: 100 }))).status).toBe(503);
  });
});

describe("並び替え・削除", () => {
  async function shopWithImages(count: number) {
    const shop = await createShop();
    let images: { id: number; small: string; large: string }[] = [];
    for (let i = 0; i < count; i++) {
      images = (await (await upload(shop.id, await makeImage({ width: 100 + i, height: 100 }))).json()).images;
    }
    return { shop, images };
  }

  it("並び替えると、1 枚目が店舗一覧の画像になる", async () => {
    const { shop, images } = await shopWithImages(3);
    const ids = images.map((i) => i.id);
    const res = await call("PUT", `/shops/${shop.id}/images/order`, { ids: [ids[2], ids[0], ids[1]] });
    expect(res.status).toBe(200);
    expect((await res.json()).images.map((i: { id: number }) => i.id)).toEqual([ids[2], ids[0], ids[1]]);

    const { shops: list } = await (await call("GET", "/shops")).json();
    expect(list[0].image).toEqual(images[2]);
    const { shop: detail } = await (await call("GET", `/shops/${shop.id}`)).json();
    expect(detail.images.map((i: { id: number }) => i.id)).toEqual([ids[2], ids[0], ids[1]]);
  });

  it("画像のない店舗は、一覧の画像が null", async () => {
    await createShop();
    const { shops: list } = await (await call("GET", "/shops")).json();
    expect(list[0].image).toBeNull();
  });

  it("並び替えで、ほかの画面で画像が増えていたら 409", async () => {
    const { shop, images } = await shopWithImages(2);
    await upload(shop.id, await makeImage({ width: 100, height: 100 }));
    const res = await call("PUT", `/shops/${shop.id}/images/order`, { ids: images.map((i) => i.id).reverse() });
    expect(res.status).toBe(409);
  });

  it("1 枚削除すると、ストレージのファイル（大・小・プレビュー用）も消える", async () => {
    const { shop, images } = await shopWithImages(2);
    const res = await call("DELETE", `/shops/${shop.id}/images/${images[0]!.id}`);
    expect(res.status).toBe(200);
    expect((await res.json()).images).toEqual([images[1]]);
    expect(storage.keys()).toHaveLength(3);
    expect((await getImage(images[0]!.large)).status).toBe(404);
    expect((await call("DELETE", `/shops/${shop.id}/images/${images[0]!.id}`)).status).toBe(404);
  });

  it("ほかの店舗の画像は削除できない", async () => {
    const { images } = await shopWithImages(1);
    const other = await createShop("別の店");
    expect((await call("DELETE", `/shops/${other.id}/images/${images[0]!.id}`)).status).toBe(404);
    expect(storage.keys()).toHaveLength(3);
  });

  it("店舗を削除すると、その店舗の画像ファイルもすべて消える", async () => {
    const { shop } = await shopWithImages(3);
    const { shop: other } = await shopWithImages(1);
    expect((await call("DELETE", `/shops/${shop.id}`)).status).toBe(204);
    expect(storage.keys()).toHaveLength(3);
    expect(storage.keys().every((k) => k.startsWith(`shops/${other.id}/`))).toBe(true);
  });
});

describe("配信（/img）", () => {
  /** 公開中の店舗（公開に必要な項目をそろえる） */
  async function createPublishedShop() {
    const areas = (await (await call("GET", "/masters")).json()).areas;
    const res = await call("POST", "/shops", {
      name: "公開の店",
      introduction: "紹介文",
      address: "東京都大田区蒲田5丁目",
      areaId: areas[0].id,
      latitude: 35.56,
      longitude: 139.71,
      hasKaraoke: false,
      status: "published",
    });
    expect(res.status).toBe(201);
    return (await res.json()).shop as { id: number };
  }

  it("公開中の店舗の写真は、ログインなしで配信し、1 日キャッシュさせる", async () => {
    const { images } = await (await upload((await createPublishedShop()).id, await makeImage({ width: 100, height: 100 }))).json();
    const res = await getImage(images[0].small, { loggedIn: false });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/webp");
    expect(res.headers.get("cache-control")).toBe("public, max-age=86400");
  });

  it("下書きの店舗の写真は、ログイン中の管理者にだけ配信し、途中のキャッシュに残さない（private）", async () => {
    const { images } = await (await upload((await createShop()).id, await makeImage({ width: 100, height: 100 }))).json();
    expect((await getImage(images[0].small, { loggedIn: false })).status).toBe(404);

    const res = await getImage(images[0].small);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("private, max-age=86400");
  });

  it("DB に行のないファイル（削除し損ねたものなど）は、ストレージにあっても配信しない", async () => {
    const orphan = "shops/1/00000000-0000-4000-8000-000000000000";
    await storage.put(`${orphan}-s.webp`, await makeImage({ width: 10, height: 10, format: "webp" }), "image/webp");
    expect((await getImage(`/img/${orphan}-s.webp`)).status).toBe(404);
  });

  it("決まった形以外のパスはストレージを見に行かずに 404", async () => {
    await storage.put("secret.txt", new TextEncoder().encode("secret"), "text/plain");
    for (const path of ["/img/secret.txt", "/img/shops/1/../../secret.txt", "/img/shops/1/x-l.webp"]) {
      expect((await app.request(path)).status, path).toBe(404);
    }
  });
});

describe("プレビュー用の画像の追加（images:backfill-og）", () => {
  it("プレビュー用の画像がない画像にだけ、大きいサイズから作って足す", async () => {
    const shop = await createShop();
    const { images } = await (await upload(shop.id, await makeImage({ width: 800, height: 600 }))).json();
    await upload(shop.id, await makeImage({ width: 800, height: 600 }));
    // 1 枚目だけ、プレビュー用の画像を作るようにする前にアップロードした形にする
    const ogKey = images[0].large.slice("/img/".length).replace(/-l\.webp$/, "-og.jpg");
    await storage.delete([ogKey]);
    expect(storage.keys()).toHaveLength(5);

    expect(await backfillOgImages(db, storage)).toBe(1);
    expect(storage.keys()).toHaveLength(6);
    const og = await storage.get(ogKey);
    expect(og?.contentType).toBe("image/jpeg");
    expect(await sharp(og!.body).metadata()).toMatchObject({ format: "jpeg", width: 1200, height: 630 });
    expect(await backfillOgImages(db, storage)).toBe(0); // 2 回目は何もしない
  });
});

describe("削除し損ねたファイルの掃除（images:gc）", () => {
  const ORPHAN = "shops/1/00000000-0000-4000-8000-000000000000";
  const later = () => new Date(Date.now() + 60_000);

  it("DB に行のない画像ファイルだけを返し、登録済みの画像やアプリが作らない形のファイルは返さない", async () => {
    const shop = await createShop();
    await upload(shop.id, await makeImage({ width: 100, height: 100 }));
    for (const size of ["l", "s"]) await storage.put(`${ORPHAN}-${size}.webp`, new Uint8Array([1]), "image/webp");
    await storage.put(`${ORPHAN}-og.jpg`, new Uint8Array([1]), "image/jpeg");
    await storage.put("shops/memo.txt", new Uint8Array([1]), "text/plain");
    await storage.put("other/x-l.webp", new Uint8Array([1]), "image/webp");

    expect(await findOrphanImageFiles(db, storage, later())).toEqual([`${ORPHAN}-l.webp`, `${ORPHAN}-og.jpg`, `${ORPHAN}-s.webp`]);
  });

  it("保存した直後のファイル（アップロードの途中で、まだ DB に行がないもの）は返さない", async () => {
    await storage.put(`${ORPHAN}-l.webp`, new Uint8Array([1]), "image/webp");
    expect(await findOrphanImageFiles(db, storage, new Date(Date.now() - 60 * 60_000))).toEqual([]);
  });
});
