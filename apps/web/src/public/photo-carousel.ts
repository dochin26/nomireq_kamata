/** 写真のスライダー（PhotoCarousel）の、画面から切り離した計算 */

export type SlideBox = { left: number; width: number };

/** 0〜count-1 に収める */
export function clampIndex(index: number, count: number): number {
  return Math.min(Math.max(index, 0), Math.max(count - 1, 0));
}

/** スライダーの中央にいちばん近い写真の番号（0 始まり）。スクロール位置から、表示中の写真を決める */
export function currentSlideIndex(scrollLeft: number, viewportWidth: number, slides: SlideBox[]): number {
  const center = scrollLeft + viewportWidth / 2;
  let best = 0;
  let bestDistance = Infinity;
  slides.forEach((s, i) => {
    const distance = Math.abs(s.left + s.width / 2 - center);
    if (distance < bestDistance) {
      best = i;
      bestDistance = distance;
    }
  });
  return best;
}

/** 写真を中央に置くスクロール位置（端の写真は端までしかスクロールしない） */
export function scrollLeftFor(slide: SlideBox, viewportWidth: number, scrollWidth: number): number {
  const target = slide.left + slide.width / 2 - viewportWidth / 2;
  return Math.min(Math.max(target, 0), Math.max(scrollWidth - viewportWidth, 0));
}

/** スライダーで押したキーから、移る先の写真の番号。関係ないキーは null */
export function indexForKey(key: string, index: number, count: number): number | null {
  switch (key) {
    case "ArrowLeft":
      return clampIndex(index - 1, count);
    case "ArrowRight":
      return clampIndex(index + 1, count);
    case "Home":
      return 0;
    case "End":
      return count - 1;
    default:
      return null;
  }
}

export type LightboxAction = { type: "go"; index: number } | { type: "close" } | null;

/** 拡大表示で押したキーの動き（← → で送る、Esc で閉じる） */
export function lightboxKeyAction(key: string, index: number, count: number): LightboxAction {
  if (key === "Escape") return { type: "close" };
  const next = indexForKey(key, index, count);
  return next === null ? null : { type: "go", index: next };
}

/** 「2 / 5」（番号は 0 始まりで受け取る） */
export function slideLabel(index: number, count: number): string {
  return `${index + 1} / ${count}`;
}
