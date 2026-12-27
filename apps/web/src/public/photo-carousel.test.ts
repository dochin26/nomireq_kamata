import { describe, expect, it } from "vitest";
import { clampIndex, currentSlideIndex, indexForKey, lightboxKeyAction, scrollLeftFor, slideLabel } from "./photo-carousel";

// 幅 400 のスライダーに、幅 340（85%）の写真が 8px あけて並ぶ（左右に 20px の余白）
const slides = [0, 1, 2, 3, 4].map((i) => ({ left: 20 + i * 348, width: 340 }));
const viewport = 400;
const scrollWidth = 20 + 5 * 340 + 4 * 8 + 20;

describe("写真のスライダー", () => {
  it("枚数は「2 / 5」と出す", () => {
    expect(slideLabel(1, 5)).toBe("2 / 5");
    expect(slideLabel(4, 5)).toBe("5 / 5");
  });

  it("点を押すと、その写真が中央に来る位置へスクロールする（端はそれ以上スクロールしない）", () => {
    expect(scrollLeftFor(slides[2]!, viewport, scrollWidth)).toBe(20 + 2 * 348 + 170 - 200);
    expect(scrollLeftFor(slides[0]!, viewport, scrollWidth)).toBe(0);
    expect(scrollLeftFor(slides[4]!, viewport, scrollWidth)).toBe(scrollWidth - viewport);
  });

  it("スクロールの位置から表示中の写真を決める（スクロールしきった端でも最初・最後の写真になる）", () => {
    for (const i of [0, 1, 2, 3, 4]) {
      expect(currentSlideIndex(scrollLeftFor(slides[i]!, viewport, scrollWidth), viewport, slides)).toBe(i);
    }
    // 次の写真へ半分より手前までのスワイプなら、まだ今の写真
    expect(currentSlideIndex(348 * 0.4, viewport, slides)).toBe(0);
    expect(currentSlideIndex(348 * 0.6, viewport, slides)).toBe(1);
  });

  it("← → キーで 1 枚ずつ送り、端では止まる。Home / End で最初・最後へ", () => {
    expect(indexForKey("ArrowRight", 1, 5)).toBe(2);
    expect(indexForKey("ArrowLeft", 1, 5)).toBe(0);
    expect(indexForKey("ArrowLeft", 0, 5)).toBe(0);
    expect(indexForKey("ArrowRight", 4, 5)).toBe(4);
    expect(indexForKey("Home", 3, 5)).toBe(0);
    expect(indexForKey("End", 0, 5)).toBe(4);
    expect(indexForKey("Enter", 0, 5)).toBeNull();
    expect(clampIndex(9, 5)).toBe(4);
  });

  it("拡大表示は ← → で送り、Esc で閉じる", () => {
    expect(lightboxKeyAction("ArrowRight", 0, 3)).toEqual({ type: "go", index: 1 });
    expect(lightboxKeyAction("ArrowLeft", 2, 3)).toEqual({ type: "go", index: 1 });
    expect(lightboxKeyAction("Escape", 1, 3)).toEqual({ type: "close" });
    expect(lightboxKeyAction("a", 1, 3)).toBeNull();
  });
});
