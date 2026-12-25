import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import {
  clampIndex,
  currentSlideIndex,
  indexForKey,
  lightboxKeyAction,
  scrollLeftFor,
  slideLabel,
  type SlideBox,
} from "./photo-carousel";

export type Photo = { small: string; large: string };

// 写真の上の飾りでないボタン（矢印・点・閉じる）のフォーカスの見え方
const focusRing = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-shu focus-visible:ring-offset-2";
// 写真のボタンはスクロールの枠で外側が切れるので、写真の内側に朱の枠を重ねる
const photoFocusRing =
  "focus-visible:outline-none after:pointer-events-none after:absolute after:inset-0 after:rounded focus-visible:after:ring-4 focus-visible:after:ring-inset focus-visible:after:ring-shu";
// 生成り地・墨の線の丸い ‹ › ボタン（PC だけ）
const arrowBase = `absolute top-1/2 hidden size-11 -translate-y-1/2 items-center justify-center rounded-full border-2 border-sumi bg-washi-light text-2xl leading-none text-sumi shadow-sm hover:text-shu disabled:cursor-default disabled:opacity-30 disabled:hover:text-sumi sm:flex ${focusRing}`;
const arrowButton = `${arrowBase} focus-visible:ring-offset-washi`;
const lightboxArrowButton = `${arrowBase} focus-visible:ring-offset-sumi`;
// スクロールバーは出さない（スマホはスワイプ、PC は矢印と点で送る）
const hideScrollbar = "[scrollbar-width:none] [&::-webkit-scrollbar]:hidden";

function scrollBehavior(): ScrollBehavior {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
}

function slideBoxes(slides: (HTMLElement | null)[]): SlideBox[] {
  return slides.map((el) => ({ left: el?.offsetLeft ?? 0, width: el?.offsetWidth ?? 0 }));
}

/** スクロールの位置から表示中の写真の番号を追う */
function useCurrentSlide(trackRef: RefObject<HTMLElement | null>, slidesRef: RefObject<(HTMLElement | null)[]>, initial: number) {
  const [index, setIndex] = useState(initial);
  const frame = useRef(0);
  const onScroll = useCallback(() => {
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
      const track = trackRef.current;
      if (!track) return;
      setIndex(currentSlideIndex(track.scrollLeft, track.clientWidth, slideBoxes(slidesRef.current)));
    });
  }, [trackRef, slidesRef]);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);
  const scrollTo = useCallback(
    (i: number, behavior: ScrollBehavior) => {
      const track = trackRef.current;
      const box = slideBoxes(slidesRef.current)[i];
      if (!track || !box) return;
      track.scrollTo({ left: scrollLeftFor(box, track.clientWidth, track.scrollWidth), behavior });
      setIndex(i);
    },
    [trackRef, slidesRef],
  );
  return { index, onScroll, scrollTo };
}

/**
 * 店舗詳細の写真。2 枚以上なら横にスクロールするスライダー（次の写真の端が見える幅・枚数・点・PC の矢印）。
 * 1 枚なら横幅いっぱい。どちらも写真を押すと全画面の拡大表示
 */
export function PhotoCarousel({ images, name, initialIndex = 0 }: { images: Photo[]; name: string; initialIndex?: number }) {
  const count = images.length;
  const single = count === 1;
  const trackRef = useRef<HTMLDivElement>(null);
  const slidesRef = useRef<(HTMLElement | null)[]>([]);
  const photoButtons = useRef<(HTMLButtonElement | null)[]>([]);
  const { index, onScroll, scrollTo } = useCurrentSlide(trackRef, slidesRef, clampIndex(initialIndex, count));
  const [lightbox, setLightbox] = useState<number | null>(null);

  useEffect(() => {
    if (initialIndex > 0) scrollTo(clampIndex(initialIndex, count), "instant");
    // 最初に表示するときだけ
  }, []);

  const go = (i: number) => scrollTo(clampIndex(i, count), scrollBehavior());

  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (single) return;
    const next = indexForKey(e.key, index, count);
    if (next === null) return;
    e.preventDefault();
    go(next);
    // 写真にフォーカスがあるときは、移った先の写真へフォーカスも移す
    if (photoButtons.current.includes(e.target as HTMLButtonElement)) {
      photoButtons.current[next]?.focus({ preventScroll: true });
    }
  };

  // 拡大表示を閉じたら、最後に見ていた写真（送っていなければ開いた写真）にフォーカスを戻す
  const closeLightbox = (last: number) => {
    setLightbox(null);
    scrollTo(last, "instant");
    photoButtons.current[last]?.focus({ preventScroll: true });
  };

  return (
    <section
      {...(single ? {} : { "aria-roledescription": "カルーセル" })}
      aria-label="写真"
      onKeyDown={onKeyDown}
      className="-mx-5 sm:mx-0"
    >
      <div className="relative">
        <div
          ref={trackRef}
          onScroll={onScroll}
          className={`relative flex snap-x snap-mandatory gap-2 overflow-x-auto scroll-smooth px-5 motion-reduce:scroll-auto sm:px-0 ${hideScrollbar}`}
        >
          {images.map((img, i) => {
            const label = `写真 ${slideLabel(i, count)}`;
            return (
              <div
                key={img.large}
                ref={(el) => {
                  slidesRef.current[i] = el;
                }}
                {...(single ? {} : { role: "group", "aria-roledescription": "スライド", "aria-label": label })}
                className={`relative aspect-[4/3] shrink-0 snap-center overflow-hidden rounded bg-washi-deep ${single ? "w-full" : "w-[85%] sm:w-[70%]"}`}
              >
                <button
                  type="button"
                  ref={(el) => {
                    photoButtons.current[i] = el;
                  }}
                  onClick={() => setLightbox(i)}
                  aria-label={single ? "写真を拡大表示" : `${label} を拡大表示`}
                  aria-haspopup="dialog"
                  className={`relative block h-full w-full cursor-zoom-in ${photoFocusRing}`}
                >
                  <img
                    src={img.large}
                    srcSet={`${img.small} 600w, ${img.large} 1600w`}
                    sizes="(min-width: 768px) 540px, 85vw"
                    alt={`${name}の写真 ${i + 1}`}
                    loading={i === 0 ? "eager" : "lazy"}
                    decoding="async"
                    className="h-full w-full object-cover"
                  />
                </button>
                {!single && (
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute right-2 bottom-2 rounded-sm bg-sumi/85 px-2 py-0.5 text-xs font-bold tracking-wider text-washi"
                  >
                    {slideLabel(i, count)}
                  </span>
                )}
              </div>
            );
          })}
        </div>
        {!single && (
          <>
            <button
              type="button"
              onClick={() => go(index - 1)}
              disabled={index === 0}
              aria-label="前の写真"
              className={`left-3 ${arrowButton}`}
            >
              <span aria-hidden="true" className="-mt-0.5">‹</span>
            </button>
            <button
              type="button"
              onClick={() => go(index + 1)}
              disabled={index === count - 1}
              aria-label="次の写真"
              className={`right-3 ${arrowButton}`}
            >
              <span aria-hidden="true" className="-mt-0.5">›</span>
            </button>
          </>
        )}
      </div>
      {!single && (
        <div className="flex justify-center pt-2">
          {images.map((img, i) => (
            <button
              key={img.large}
              type="button"
              onClick={() => go(i)}
              aria-label={`写真 ${i + 1} を表示`}
              aria-current={i === index ? "true" : undefined}
              className={`flex h-6 items-center justify-center rounded-sm px-1 ${focusRing} focus-visible:ring-offset-washi`}
            >
              <span
                aria-hidden="true"
                className={`block h-1.5 rounded-sm transition-[width] motion-reduce:transition-none ${i === index ? "w-5 bg-shu" : "w-1.5 bg-sumi-mute/60"}`}
              />
            </button>
          ))}
        </div>
      )}
      {lightbox !== null && <Lightbox images={images} name={name} startIndex={lightbox} onClose={closeLightbox} />}
    </section>
  );
}

/** 全画面の拡大表示。スワイプ・← → キーで送り、Esc と閉じるボタンで閉じる。開いている間は後ろのページをスクロールさせない */
function Lightbox({
  images,
  name,
  startIndex,
  onClose,
}: {
  images: Photo[];
  name: string;
  startIndex: number;
  onClose: (lastIndex: number) => void;
}) {
  const count = images.length;
  const single = count === 1;
  const dialogRef = useRef<HTMLDialogElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const slidesRef = useRef<(HTMLElement | null)[]>([]);
  const { index, onScroll, scrollTo } = useCurrentSlide(trackRef, slidesRef, startIndex);
  const indexRef = useRef(index);
  indexRef.current = index;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const root = document.documentElement;
    const previousOverflow = root.style.overflow;
    root.style.overflow = "hidden";
    if (!dialog.open) dialog.showModal();
    scrollTo(startIndex, "instant");
    return () => {
      root.style.overflow = previousOverflow;
      if (dialog.open) dialog.close();
    };
    // 開いたときだけ（送っても開き直さない）
  }, []);

  const close = () => {
    dialogRef.current?.close();
    onClose(indexRef.current);
  };
  const go = (i: number) => scrollTo(clampIndex(i, count), scrollBehavior());

  return (
    <dialog
      ref={dialogRef}
      aria-label="写真の拡大表示"
      onCancel={(e) => {
        // Esc や戻る操作。ダイアログを閉じるのはこちらで行う（フォーカスを戻すため）
        e.preventDefault();
        close();
      }}
      onKeyDown={(e) => {
        e.stopPropagation();
        const action = lightboxKeyAction(e.key, index, count);
        if (!action) return;
        e.preventDefault();
        if (action.type === "close") close();
        else go(action.index);
      }}
      className="m-0 h-dvh max-h-none w-screen max-w-none overflow-hidden bg-sumi p-0 text-washi backdrop:bg-sumi"
    >
      <div className="flex h-full flex-col">
        <div className="flex items-center justify-between gap-3 px-4 py-3">
          <p className="text-sm font-bold tracking-wider" aria-live="polite">
            {single ? "" : slideLabel(index, count)}
          </p>
          <button
            type="button"
            onClick={close}
            aria-label="拡大表示を閉じる"
            className="flex size-11 items-center justify-center rounded-md border-2 border-washi text-2xl leading-none text-washi hover:border-shu hover:text-shu focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-shu focus-visible:ring-offset-2 focus-visible:ring-offset-sumi"
          >
            <span aria-hidden="true">×</span>
          </button>
        </div>
        <div className="relative min-h-0 flex-1">
          <div
            ref={trackRef}
            onScroll={onScroll}
            className={`relative flex h-full snap-x snap-mandatory overflow-x-auto scroll-smooth motion-reduce:scroll-auto ${hideScrollbar}`}
          >
            {images.map((img, i) => (
              <div
                key={img.large}
                ref={(el) => {
                  slidesRef.current[i] = el;
                }}
                {...(single ? {} : { role: "group", "aria-roledescription": "スライド", "aria-label": `写真 ${slideLabel(i, count)}` })}
                className="flex h-full w-full shrink-0 snap-center items-center justify-center px-2 pb-4"
              >
                <img
                  src={img.large}
                  alt={`${name}の写真 ${i + 1}`}
                  loading={Math.abs(i - startIndex) <= 1 ? "eager" : "lazy"}
                  decoding="async"
                  className="max-h-full max-w-full object-contain"
                />
              </div>
            ))}
          </div>
          {!single && (
            <>
              <button
                type="button"
                onClick={() => go(index - 1)}
                disabled={index === 0}
                aria-label="前の写真"
                className={`left-4 ${lightboxArrowButton}`}
              >
                <span aria-hidden="true" className="-mt-0.5">‹</span>
              </button>
              <button
                type="button"
                onClick={() => go(index + 1)}
                disabled={index === count - 1}
                aria-label="次の写真"
                className={`right-4 ${lightboxArrowButton}`}
              >
                <span aria-hidden="true" className="-mt-0.5">›</span>
              </button>
            </>
          )}
        </div>
      </div>
    </dialog>
  );
}
