import { EMPTY_PUBLIC_SEARCH, PUBLIC_SEARCH_LIMITS } from "@kamata/shared";
import { describe, expect, it } from "vitest";
import { describeSearch, pageCount, resolveSearch } from "./search";

const masters = {
  areas: [{ slug: "higashiguchi", name: "東口", shopCount: 2 }],
  genres: [
    { slug: "izakaya", name: "居酒屋", shopCount: 1 },
    { slug: "snack", name: "スナック", shopCount: 0 },
  ],
};

describe("URL の検索条件", () => {
  it("存在するエリア・ジャンルはそのまま使う", () => {
    const search = { ...EMPTY_PUBLIC_SEARCH, area: "higashiguchi", genres: ["izakaya", "snack"] };
    expect(resolveSearch(masters, search)).toEqual({ search, dropped: false });
  });

  it("存在しないエリア・ジャンルは外し、dropped で知らせる", () => {
    const search = { ...EMPTY_PUBLIC_SEARCH, area: "foo", genres: ["izakaya", "bar"], q: "餃子" };
    expect(resolveSearch(masters, search)).toEqual({
      search: { ...EMPTY_PUBLIC_SEARCH, genres: ["izakaya"], q: "餃子" },
      dropped: true,
    });
  });

  it("一覧がまだないときはそのまま返す", () => {
    const search = { ...EMPTY_PUBLIC_SEARCH, area: "foo" };
    expect(resolveSearch(undefined, search)).toEqual({ search, dropped: false });
  });
});

describe("検索条件の表示", () => {
  it("選んだ条件を 1 行にまとめる", () => {
    expect(
      describeSearch(masters, {
        ...EMPTY_PUBLIC_SEARCH,
        area: "higashiguchi",
        genres: ["izakaya", "snack"],
        seats: ["counter"],
        karaoke: true,
        models: ["dam"],
        visited: true,
        q: "餃子",
      }),
    ).toBe("東口・居酒屋 / スナック・カウンター・カラオケ DAM・管理人訪問済・「餃子」");
    expect(describeSearch(masters, { ...EMPTY_PUBLIC_SEARCH, karaoke: true })).toBe("カラオケあり");
  });

  it("条件がなければ null", () => {
    expect(describeSearch(masters, EMPTY_PUBLIC_SEARCH)).toBeNull();
  });
});

describe("ページ数", () => {
  it("件数を 1 ページの件数で割って切り上げる（0 件でも 1 ページ）", () => {
    expect(pageCount(0, 12)).toBe(1);
    expect(pageCount(12, 12)).toBe(1);
    expect(pageCount(13, 12)).toBe(2);
  });

  it("API が受け付けるページ番号の上限を超えない", () => {
    expect(pageCount(12 * PUBLIC_SEARCH_LIMITS.maxPage + 1, 12)).toBe(PUBLIC_SEARCH_LIMITS.maxPage);
  });
});
