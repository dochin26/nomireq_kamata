import { describe, expect, it } from "vitest";
import { checkImageFiles } from "./image-upload";

const file = (name: string, type: string, size = 1000) => ({ name, type, size });

describe("画像を送る前の確認", () => {
  it("JPEG・PNG・WebP の 10MB 以下を送り、それ以外は理由付きで外す", () => {
    const result = checkImageFiles(
      [file("a.jpg", "image/jpeg"), file("b.gif", "image/gif"), file("c.png", "image/png", 11 * 1024 * 1024), file("d.webp", "image/webp")],
      5,
    );
    expect(result.accepted).toEqual([0, 3]);
    expect(result.rejected).toEqual(["b.gif: JPEG・PNG・WebP の画像を選んでください", "c.png: 10MB 以下の画像にしてください"]);
  });

  it("残りの枚数を超えた分は送らない", () => {
    const result = checkImageFiles([file("a.jpg", "image/jpeg"), file("b.jpg", "image/jpeg"), file("c.jpg", "image/jpeg")], 2);
    expect(result.accepted).toEqual([0, 1]);
    expect(result.rejected).toEqual(["c.jpg: 画像は 1 店舗 5 枚までです"]);
  });

  it("iPhone の HEIC など、ブラウザが種類を判定できないファイルも外す", () => {
    expect(checkImageFiles([file("IMG_0001.HEIC", "")], 5).rejected).toHaveLength(1);
  });
});
