import { sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { hashPassword } from "../src/auth/password.js";
import { createDb } from "../src/db/client.js";
import { admins, shops } from "../src/db/schema.js";
import { loadEnv } from "../src/env.js";
import {
  cleanJapaneseAddress,
  createGooglePlacesClient,
  type PlacesClient,
  PlacesApiError,
} from "../src/places/google-places.js";
import { TEST_DATABASE_URL } from "./global-setup.js";

const ORIGIN = "http://localhost:5173";
const EMAIL = "owner@example.com";
const PASSWORD = "correct-horse-battery";
const { db, pool } = createDb(TEST_DATABASE_URL);
const env = loadEnv({ DATABASE_URL: TEST_DATABASE_URL, ADMIN_ORIGIN: ORIGIN, NODE_ENV: "test" });

/** Google の代わり（呼ばれた引数を記録する） */
function fakePlaces(overrides: Partial<PlacesClient> = {}) {
  const calls: unknown[][] = [];
  const client: PlacesClient = {
    async autocomplete(input, session) {
      calls.push(["autocomplete", input, session]);
      return [
        { placeId: "place-a", name: "蒲田酒場", address: "東京都大田区蒲田5丁目" },
        { placeId: "place-b", name: "蒲田酒場 2号店", address: "東京都大田区西蒲田7丁目" },
      ];
    },
    async details(id, session) {
      calls.push(["details", id, session]);
      return id === "place-a"
        ? { placeId: "place-a", name: "蒲田酒場", address: "東京都大田区蒲田5丁目1-1", latitude: 35.5626, longitude: 139.716 }
        : null;
    },
    async geocode(address) {
      calls.push(["geocode", address]);
      return address.includes("蒲田") ? { latitude: 35.56, longitude: 139.71 } : null;
    },
    ...overrides,
  };
  return { client, calls };
}

let cookie: string;
let passwordHash: string;
beforeEach(async () => {
  await db.execute(sql`truncate table shop_genres, shop_images, shop_menus, shops, login_attempts, sessions, admins restart identity cascade`);
  passwordHash ??= await hashPassword(PASSWORD);
  await db.insert(admins).values({ email: EMAIL, passwordHash });
  const res = await createApp({ db, env }).request("/api/admin/login", {
    method: "POST",
    headers: { "content-type": "application/json", origin: ORIGIN },
    body: JSON.stringify({ email: EMAIL, password: PASSWORD }),
  });
  cookie = (res.headers.get("set-cookie") ?? "").split(";")[0]!;
});

afterAll(async () => {
  await pool.end();
});

const get = (app: ReturnType<typeof createApp>, path: string, loggedIn = true) =>
  app.request(`/api/admin${path}`, { headers: loggedIn ? { cookie } : {} });

describe("住所の補完の管理 API", () => {
  it("店名から候補を返し、すでに登録した場所には店舗の ID を付ける", async () => {
    const { client, calls } = fakePlaces();
    const [registered] = await db.insert(shops).values({ name: "登録済み", googlePlaceId: "place-b" }).returning();
    const res = await get(createApp({ db, env, places: client }), `/places/autocomplete?q=${encodeURIComponent("蒲田 酒場")}&session=s-1`);
    expect(res.status).toBe(200);
    expect((await res.json()).suggestions).toEqual([
      { placeId: "place-a", name: "蒲田酒場", address: "東京都大田区蒲田5丁目", registeredShopId: null },
      { placeId: "place-b", name: "蒲田酒場 2号店", address: "東京都大田区西蒲田7丁目", registeredShopId: registered!.id },
    ]);
    expect(calls).toEqual([["autocomplete", "蒲田 酒場", "s-1"]]);
  });

  it("候補を選ぶと、住所・緯度経度・場所の ID を返す（同じ検索の印を渡す）", async () => {
    const { client, calls } = fakePlaces();
    const app = createApp({ db, env, places: client });
    const res = await get(app, "/places/details?id=place-a&session=s-1");
    expect(res.status).toBe(200);
    expect((await res.json()).place).toEqual({
      placeId: "place-a",
      name: "蒲田酒場",
      address: "東京都大田区蒲田5丁目1-1",
      latitude: 35.5626,
      longitude: 139.716,
    });
    expect(calls).toEqual([["details", "place-a", "s-1"]]);
    expect((await get(app, "/places/details?id=unknown")).status).toBe(404);
  });

  it("住所から緯度経度を求める。見つからなければ 404", async () => {
    const app = createApp({ db, env, places: fakePlaces().client });
    const res = await get(app, `/geocode?address=${encodeURIComponent("東京都大田区蒲田5丁目")}`);
    expect(res.status).toBe(200);
    expect((await res.json()).location).toEqual({ latitude: 35.56, longitude: 139.71 });
    expect((await get(app, `/geocode?address=${encodeURIComponent("どこにもない住所")}`)).status).toBe(404);
  });

  it("ログインしていなければ 401（Google には問い合わせない）", async () => {
    const { client, calls } = fakePlaces();
    const app = createApp({ db, env, places: client });
    for (const path of ["/places/autocomplete?q=a&session=s", "/places/details?id=place-a", "/geocode?address=a"]) {
      expect((await get(app, path, false)).status, path).toBe(401);
    }
    expect(calls).toEqual([]);
  });

  it("キーが設定されていなければ 503", async () => {
    const app = createApp({ db, env });
    for (const path of ["/places/autocomplete?q=a&session=s", "/places/details?id=place-a", "/geocode?address=a"]) {
      const res = await get(app, path);
      expect(res.status, path).toBe(503);
      expect((await res.json()).error, path).toMatch(/API キー/);
    }
  });

  it("Google が失敗したら 502（キーなどの詳しい理由は画面に出さない）", async () => {
    const failing = fakePlaces({
      autocomplete: async () => {
        throw new PlacesApiError("API key not valid: secret-detail");
      },
    }).client;
    const res = await get(createApp({ db, env, places: failing }), "/places/autocomplete?q=a&session=s");
    expect(res.status).toBe(502);
    expect(await res.text()).not.toContain("secret-detail");
  });

  it("不正な入力は 400（Google には問い合わせない）", async () => {
    const { client, calls } = fakePlaces();
    const app = createApp({ db, env, places: client });
    for (const path of [
      "/places/autocomplete?q=&session=s",
      "/places/autocomplete?q=a",
      `/places/autocomplete?q=${"a".repeat(101)}&session=s`,
      "/places/autocomplete?q=a&session=bad%20token",
      "/places/details?id=../../etc",
      "/geocode?address=",
    ]) {
      expect((await get(app, path)).status, path).toBe(400);
    }
    expect(calls).toEqual([]);
  });
});

describe("Google の API の呼び方", () => {
  /** 送ったリクエストを記録し、決まった応答を返す fetch */
  function fakeFetch(response: unknown, status = 200) {
    const requests: { url: string; init: RequestInit }[] = [];
    const impl = (async (url: string, init: RequestInit = {}) => {
      requests.push({ url, init });
      return new Response(JSON.stringify(response), { status, headers: { "content-type": "application/json" } });
    }) as unknown as typeof fetch;
    return { impl, requests };
  }

  it("候補: Places API (New) に、蒲田の近くを優先して日本語で頼む。キーはヘッダーで送り、URL には入れない", async () => {
    const { impl, requests } = fakeFetch({
      suggestions: [
        {
          placePrediction: {
            placeId: "ChIJ-1",
            text: { text: "蒲田酒場、日本、〒144-0052 東京都大田区蒲田５丁目" },
            structuredFormat: { mainText: { text: "蒲田酒場" }, secondaryText: { text: "日本、〒144-0052 東京都大田区蒲田５丁目" } },
          },
        },
        { queryPrediction: { text: { text: "蒲田 酒場" } } }, // 場所でない候補は捨てる
      ],
    });
    const result = await createGooglePlacesClient("server-key", impl).autocomplete("蒲田 酒場", "s-1");
    expect(result).toEqual([{ placeId: "ChIJ-1", name: "蒲田酒場", address: "東京都大田区蒲田５丁目" }]);
    const [req] = requests;
    expect(req!.url).toBe("https://places.googleapis.com/v1/places:autocomplete");
    expect(req!.url).not.toContain("server-key");
    expect((req!.init.headers as Record<string, string>)["x-goog-api-key"]).toBe("server-key");
    expect(JSON.parse(req!.init.body as string)).toMatchObject({
      input: "蒲田 酒場",
      sessionToken: "s-1",
      languageCode: "ja",
      locationBias: { circle: { radius: 3000 } },
    });
  });

  it("詳細: 必要な項目だけを頼み、住所から国名と郵便番号を外す", async () => {
    const { impl, requests } = fakeFetch({
      id: "ChIJ-1",
      displayName: { text: "蒲田酒場" },
      formattedAddress: "日本、〒144-0052 東京都大田区蒲田５丁目１−１",
      location: { latitude: 35.5626, longitude: 139.716 },
    });
    const place = await createGooglePlacesClient("server-key", impl).details("ChIJ-1", "s-1");
    expect(place).toEqual({ placeId: "ChIJ-1", name: "蒲田酒場", address: "東京都大田区蒲田５丁目１−１", latitude: 35.5626, longitude: 139.716 });
    const url = new URL(requests[0]!.url);
    expect(url.pathname).toBe("/v1/places/ChIJ-1");
    expect(url.searchParams.get("sessionToken")).toBe("s-1");
    expect((requests[0]!.init.headers as Record<string, string>)["x-goog-fieldmask"]).toBe("id,displayName,formattedAddress,location");
  });

  it("住所から位置: Geocoding API の結果を使い、見つからなければ null、失敗は PlacesApiError", async () => {
    const ok = fakeFetch({ status: "OK", results: [{ geometry: { location: { lat: 35.56, lng: 139.71 } } }] });
    expect(await createGooglePlacesClient("k", ok.impl).geocode("東京都大田区蒲田5丁目")).toEqual({ latitude: 35.56, longitude: 139.71 });
    expect(new URL(ok.requests[0]!.url).searchParams.get("region")).toBe("jp");
    // Geocoding API だけはキーを URL のクエリで送る形（Google がこの形を求めるため）
    expect(new URL(ok.requests[0]!.url).searchParams.get("key")).toBe("k");

    expect(await createGooglePlacesClient("k", fakeFetch({ status: "ZERO_RESULTS", results: [] }).impl).geocode("x")).toBeNull();
    await expect(
      createGooglePlacesClient("k", fakeFetch({ status: "REQUEST_DENIED", error_message: "bad key" }).impl).geocode("x"),
    ).rejects.toBeInstanceOf(PlacesApiError);
    await expect(createGooglePlacesClient("k", fakeFetch({ error: { message: "x" } }, 403).impl).autocomplete("a", "s")).rejects.toBeInstanceOf(
      PlacesApiError,
    );
    // 失敗の文言に、キーの入った URL を含めない
    const denied = await createGooglePlacesClient("secret-key", fakeFetch({ status: "REQUEST_DENIED" }).impl)
      .geocode("x")
      .catch((e: Error) => e.message);
    expect(denied).not.toContain("secret-key");
  });

  it("住所の整形", () => {
    expect(cleanJapaneseAddress("日本、〒144-0052 東京都大田区蒲田5丁目")).toBe("東京都大田区蒲田5丁目");
    expect(cleanJapaneseAddress("〒1440052 東京都大田区")).toBe("東京都大田区");
    expect(cleanJapaneseAddress("東京都大田区蒲田")).toBe("東京都大田区蒲田");
  });
});
