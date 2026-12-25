import { describe, expect, it } from "vitest";
import { DEFAULT_GENRE_ICON, genreIcon } from "./genre-icons";

describe("ジャンルの絵文字", () => {
  it("決めてある slug はその絵文字、ない slug（管理画面で足したもの）は共通の絵文字", () => {
    expect(genreIcon("ramen")).toBe("🍜");
    expect(genreIcon("new-genre")).toBe(DEFAULT_GENRE_ICON);
    expect(genreIcon("constructor")).toBe(DEFAULT_GENRE_ICON); // Object の組み込みの名前でも
  });
});
