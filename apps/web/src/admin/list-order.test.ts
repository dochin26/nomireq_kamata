import { describe, expect, it } from "vitest";
import { moveItem } from "./list-order";

describe("一覧の並び替え", () => {
  it("上下に入れ替え、端や範囲外では動かさない", () => {
    expect(moveItem(["A", "B", "C"], 1, -1)).toEqual(["B", "A", "C"]);
    expect(moveItem(["A", "B", "C"], 1, 1)).toEqual(["A", "C", "B"]);
    expect(moveItem(["A", "B", "C"], 0, -1)).toEqual(["A", "B", "C"]);
    expect(moveItem(["A", "B", "C"], 2, 1)).toEqual(["A", "B", "C"]);
    expect(moveItem(["A", "B", "C"], 5, -1)).toEqual(["A", "B", "C"]);
  });

  it("元の配列は変えない", () => {
    const list = ["A", "B"];
    moveItem(list, 0, 1);
    expect(list).toEqual(["A", "B"]);
  });
});
