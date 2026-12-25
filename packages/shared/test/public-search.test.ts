import { describe, expect, it } from "vitest";
import {
  EMPTY_PUBLIC_SEARCH,
  parsePublicSearch,
  PUBLIC_SEARCH_LIMITS,
  publicSearchQuerySchema,
  toPublicSearchParams,
  type PublicSearch,
} from "@kamata/shared";

const parseUrl = (query: string) => parsePublicSearch(new URLSearchParams(query));

describe("検索条件と URL のクエリ", () => {
  const full: PublicSearch = {
    area: "higashiguchi",
    genres: ["izakaya", "snack"],
    seats: ["counter", "table"],
    karaoke: true,
    models: ["dam", "joysound"],
    visited: true,
    q: "餃子 ハイボール",
    page: 2,
  };

  it("URL にして読み戻すと同じ条件になる（共有した URL で同じ結果が出る）", () => {
    expect(parsePublicSearch(toPublicSearchParams(full))).toEqual(full);
  });

  it("既定値はクエリに入れない", () => {
    expect(toPublicSearchParams(EMPTY_PUBLIC_SEARCH).toString()).toBe("");
  });

  it("選んだ順によらず同じ URL になる", () => {
    const a = toPublicSearchParams({ ...full, seats: ["table", "counter"], models: ["joysound", "dam"] });
    expect(a.toString()).toBe(toPublicSearchParams(full).toString());
  });

  it("訪問済みのみは visited=1、それ以外の値は無視する", () => {
    expect(toPublicSearchParams({ ...EMPTY_PUBLIC_SEARCH, visited: true }).toString()).toBe("visited=1");
    expect(parseUrl("visited=1").visited).toBe(true);
    expect(parseUrl("visited=yes").visited).toBe(false);
  });

  it("機種を選ぶと「カラオケあり」も付く", () => {
    expect(parseUrl("model=dam").karaoke).toBe(true);
    expect(toPublicSearchParams({ ...EMPTY_PUBLIC_SEARCH, models: ["other"] }).get("karaoke")).toBe("1");
  });

  it("画面では、知らない値を捨てて残りで検索する（古いリンクでも開ける）", () => {
    expect(parseUrl("seat=counter,sofa&model=dam,unknown,xxx&karaoke=yes&page=abc")).toEqual({
      ...EMPTY_PUBLIC_SEARCH,
      seats: ["counter"],
      karaoke: true,
      models: ["dam"],
    });
    expect(parseUrl("page=0").page).toBe(1);
    expect(parseUrl(`page=${PUBLIC_SEARCH_LIMITS.maxPage + 1}`).page).toBe(1);
    expect(parseUrl(`q=${"あ".repeat(200)}`).q).toHaveLength(PUBLIC_SEARCH_LIMITS.keyword);
    expect(parseUrl("genre=a,,a,b&area=%20").genres).toEqual(["a", "b"]);
    expect(parseUrl("area=%20").area).toBeNull();
  });
});

describe("検索 API のクエリ（publicSearchQuerySchema）", () => {
  const parse = (query: string) => publicSearchQuerySchema.safeParse(Object.fromEntries(new URLSearchParams(query)));

  it("URL のクエリを検索条件にする", () => {
    const result = parse(toPublicSearchParams({ ...EMPTY_PUBLIC_SEARCH, genres: ["snack"], models: ["dam"], q: " 餃子 " }).toString());
    expect(result.data).toEqual({ ...EMPTY_PUBLIC_SEARCH, genres: ["snack"], karaoke: true, models: ["dam"], q: "餃子" });
  });

  it("知らない席タイプ・機種、範囲外のページ、長すぎるキーワードは 400 にする", () => {
    for (const query of [
      "seat=sofa",
      "model=unknown", // 機種不明では絞り込めない（どの機種の絞り込みにも含める）
      "karaoke=true",
      "visited=true",
      "page=0",
      `page=${PUBLIC_SEARCH_LIMITS.maxPage + 1}`,
      `q=${"a".repeat(PUBLIC_SEARCH_LIMITS.keyword + 1)}`,
      `genre=${Array.from({ length: PUBLIC_SEARCH_LIMITS.genres + 1 }, (_, i) => `g${i}`).join(",")}`,
    ]) {
      expect(parse(query).success, query).toBe(false);
    }
  });
});
