import { describe, expect, it } from "vitest";
import { resolveArea } from "./area";

const areas = [
  { slug: "higashiguchi", name: "東口", shopCount: 2 },
  { slug: "nishiguchi", name: "西口", shopCount: 0 },
];

describe("URL のエリア", () => {
  it("存在するエリアなら、そのエリアで絞り込む", () => {
    expect(resolveArea(areas, "nishiguchi")).toEqual({ selected: areas[1], unknown: false });
  });

  it("存在しないエリアは絞り込まず、unknown で知らせる", () => {
    expect(resolveArea(areas, "foo")).toEqual({ selected: undefined, unknown: true });
  });

  it("指定がない・一覧がまだないときは絞り込まない", () => {
    expect(resolveArea(areas, null)).toEqual({ selected: undefined, unknown: false });
    expect(resolveArea(undefined, "nishiguchi")).toEqual({ selected: undefined, unknown: false });
  });
});
