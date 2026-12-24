import { IMAGE_LIMITS } from "@kamata/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type ChangeEvent, useRef, useState } from "react";
import { deleteShopImage, reorderShopImages, type ShopDetail, type ShopImage, uploadShopImage } from "./api";
import { checkImageFiles } from "./image-upload";
import { moveItem } from "./list-order";
import { queryKeys } from "./query-keys";
import { buttonClass, Notice, Section } from "./ui";

/**
 * 店舗の写真（編集画面）。写真の追加・並び替え・削除は、店舗の保存とは別にすぐ反映する。
 * 店舗の取得データ（更新日時）は変えないので、入力中のフォームは作り直されない。
 */
export function ShopImages({ shop }: { shop: ShopDetail }) {
  const queryClient = useQueryClient();
  const [images, setImages] = useState<ShopImage[]>(shop.images);
  const [messages, setMessages] = useState<string[]>([]);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const apply = (next: ShopImage[]) => {
    setImages(next);
    // 店舗の取得データにも反映する（更新日時は変わらないのでフォームは作り直されない）。一覧の 1 枚目も読み直す
    queryClient.setQueryData<ShopDetail>(queryKeys.shop(shop.id), (old) => (old ? { ...old, images: next } : old));
    void queryClient.invalidateQueries({ queryKey: queryKeys.shops });
  };

  const reorder = useMutation({
    mutationFn: (ids: number[]) => reorderShopImages(shop.id, ids),
    onSuccess: (next) => {
      setMessages([]);
      apply(next);
    },
    onError: (e) => setMessages([e.message]),
  });

  const remove = useMutation({
    mutationFn: (imageId: number) => deleteShopImage(shop.id, imageId),
    onSuccess: (next) => {
      setMessages([]);
      apply(next);
    },
    onError: (e) => setMessages([e.message]),
  });

  const onSelect = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = [...(e.target.files ?? [])];
    e.target.value = ""; // 同じファイルを選び直せるようにする
    if (files.length === 0) return;
    const { accepted, rejected } = checkImageFiles(files, IMAGE_LIMITS.perShop - images.length);
    const errors = [...rejected];
    setProgress({ done: 0, total: accepted.length });
    // 1 枚ずつ送る（まとめて送ると上限の 10MB × 枚数になり、途中で失敗したときに分かりにくい）
    for (const [n, index] of accepted.entries()) {
      try {
        apply(await uploadShopImage(shop.id, files[index]!));
      } catch (err) {
        errors.push(`${files[index]!.name}: ${(err as Error).message}`);
      }
      setProgress({ done: n + 1, total: accepted.length });
    }
    setProgress(null);
    setMessages(errors);
  };

  const busy = progress !== null || reorder.isPending || remove.isPending;
  const remaining = IMAGE_LIMITS.perShop - images.length;

  return (
    <Section title={`写真（${images.length} / ${IMAGE_LIMITS.perShop}）`}>
      <p className="text-xs text-stone-500">
        1 枚目が一覧のカードに出ます。写真はすぐに保存され、撮影場所などの情報は取り除かれます。
      </p>
      {messages.length > 0 && (
        <Notice tone="error">
          <ul className="space-y-0.5">
            {messages.map((m) => (
              <li key={m}>{m}</li>
            ))}
          </ul>
        </Notice>
      )}
      {images.length > 0 && (
        <ol className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {images.map((image, i) => (
            <li key={image.id} className="overflow-hidden rounded-xl bg-stone-50 ring-1 ring-stone-200">
              <div className="relative aspect-[4/3] bg-stone-100">
                <img src={image.small} alt={`${i + 1} 枚目の写真`} className="h-full w-full object-cover" loading="lazy" />
                {i === 0 && (
                  <span className="absolute left-2 top-2 rounded bg-brand-600 px-1.5 py-0.5 text-xs font-medium text-white">
                    一覧に表示
                  </span>
                )}
              </div>
              <div className="flex items-center justify-between gap-1 p-2">
                <div className="flex gap-1">
                  <button
                    type="button"
                    className={buttonClass.small}
                    onClick={() => reorder.mutate(moveItem(images, i, -1).map((im) => im.id))}
                    disabled={busy || i === 0}
                    aria-label={`${i + 1} 枚目の写真を前へ`}
                  >
                    ←
                  </button>
                  <button
                    type="button"
                    className={buttonClass.small}
                    onClick={() => reorder.mutate(moveItem(images, i, 1).map((im) => im.id))}
                    disabled={busy || i === images.length - 1}
                    aria-label={`${i + 1} 枚目の写真を後ろへ`}
                  >
                    →
                  </button>
                </div>
                <button
                  type="button"
                  className={buttonClass.small}
                  onClick={() => {
                    if (window.confirm(`${i + 1} 枚目の写真を削除しますか？`)) remove.mutate(image.id);
                  }}
                  disabled={busy}
                  aria-label={`${i + 1} 枚目の写真を削除`}
                >
                  削除
                </button>
              </div>
            </li>
          ))}
        </ol>
      )}
      <div>
        <input
          ref={inputRef}
          type="file"
          accept={IMAGE_LIMITS.types.join(",")}
          multiple
          className="hidden"
          onChange={onSelect}
          aria-label="追加する写真"
        />
        <button type="button" className={buttonClass.secondary} onClick={() => inputRef.current?.click()} disabled={busy || remaining <= 0}>
          {progress ? `アップロード中…（${progress.done} / ${progress.total}）` : remaining > 0 ? `＋ 写真を追加（あと ${remaining} 枚）` : `写真は ${IMAGE_LIMITS.perShop} 枚までです`}
        </button>
        <p className="mt-1 text-xs text-stone-500">JPEG・PNG・WebP、1 枚 {IMAGE_LIMITS.maxBytes / 1024 / 1024}MB まで</p>
      </div>
    </Section>
  );
}

/** 新規登録の画面では、店舗を保存してから写真を追加する */
export function ShopImagesPlaceholder() {
  return (
    <Section title="写真">
      <p className="text-sm text-stone-500">写真は、店舗を保存したあとに追加できます。</p>
    </Section>
  );
}
