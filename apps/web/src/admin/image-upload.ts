/** 画像を送る前の確認（API も同じルールで確かめる。画面では送る前に分かるものを先に伝える） */
import { IMAGE_LIMITS } from "@kamata/shared";

const TYPES: readonly string[] = IMAGE_LIMITS.types;
const MAX_MB = IMAGE_LIMITS.maxBytes / 1024 / 1024;

/**
 * 選ばれたファイルのうち、送るものと、送らない理由（ファイル名付き）に分ける。
 * remaining はその店舗にあと何枚登録できるか。超えた分は送らない。
 */
export function checkImageFiles(
  files: readonly Pick<File, "name" | "type" | "size">[],
  remaining: number,
): { accepted: number[]; rejected: string[] } {
  const accepted: number[] = [];
  const rejected: string[] = [];
  files.forEach((file, i) => {
    if (!TYPES.includes(file.type)) rejected.push(`${file.name}: JPEG・PNG・WebP の画像を選んでください`);
    else if (file.size > IMAGE_LIMITS.maxBytes) rejected.push(`${file.name}: ${MAX_MB}MB 以下の画像にしてください`);
    else if (accepted.length >= remaining) rejected.push(`${file.name}: 画像は 1 店舗 ${IMAGE_LIMITS.perShop} 枚までです`);
    else accepted.push(i);
  });
  return { accepted, rejected };
}
