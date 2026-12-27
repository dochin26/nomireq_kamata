import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PhotoCarousel } from "./PhotoCarousel";

const photos = (n: number) => Array.from({ length: n }, (_, i) => ({ small: `/img/${i}-s.webp`, large: `/img/${i}-l.webp` }));
const render = (n: number, initialIndex?: number) =>
  renderToStaticMarkup(<PhotoCarousel images={photos(n)} name="テスト酒場" initialIndex={initialIndex} />);
/** aria-label からその要素の開きタグを取り出す */
const tagWithLabel = (html: string, label: string) => html.match(new RegExp(`<[a-z]+[^>]*aria-label="${label}"[^>]*>`))?.[0] ?? "";

describe("店舗詳細の写真（PhotoCarousel）", () => {
  it("2 枚以上はカルーセルとして読み上げ、各写真は「写真 2 / 5」と読める", () => {
    const html = render(5);
    expect(html).toContain('aria-roledescription="カルーセル"');
    expect(tagWithLabel(html, "写真")).toContain("<section");
    expect(tagWithLabel(html, "写真 2 / 5")).toContain('role="group"');
    expect(tagWithLabel(html, "写真 2 / 5 を拡大表示")).toContain("<button");
  });

  it("各写真の右下に枚数を出す", () => {
    const html = render(5);
    for (const n of [1, 2, 3, 4, 5]) expect(html).toContain(`>${n} / 5</span>`);
  });

  it("点は枚数分あり、表示中の写真の点に aria-current が付く", () => {
    const html = render(5, 2);
    expect(html.match(/aria-label="写真 \d を表示"/g)).toHaveLength(5);
    expect(tagWithLabel(html, "写真 3 を表示")).toContain('aria-current="true"');
    expect(tagWithLabel(html, "写真 1 を表示")).not.toContain("aria-current");
  });

  it("矢印は端で押せない（最初は「前」、最後は「次」）", () => {
    const first = render(5);
    expect(tagWithLabel(first, "前の写真")).toContain('disabled=""');
    expect(tagWithLabel(first, "次の写真")).not.toContain('disabled=""');
    const last = render(5, 4);
    expect(tagWithLabel(last, "前の写真")).not.toContain('disabled=""');
    expect(tagWithLabel(last, "次の写真")).toContain('disabled=""');
  });

  it("1 枚なら横幅いっぱいで、枚数・点・矢印は出さず、拡大表示だけ使える", () => {
    const html = render(1);
    expect(html).not.toContain("カルーセル");
    expect(html).not.toContain("1 / 1");
    expect(html).not.toContain("を表示");
    expect(html).not.toContain("前の写真");
    expect(html).toContain("w-full");
    expect(tagWithLabel(html, "写真を拡大表示")).toContain('aria-haspopup="dialog"');
  });

  it("拡大表示は、写真を押すまで出さない", () => {
    expect(render(5)).not.toContain("<dialog");
  });
});
