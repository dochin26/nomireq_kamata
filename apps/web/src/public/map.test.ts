import { describe, expect, it } from "vitest";
import { mapEmbedUrl, mapLinkUrl } from "./map";

describe("地図の URL", () => {
  it("埋め込み（Maps Embed API）は緯度経度にピンを立てる。CSP で許している https://www.google.com から読む", () => {
    const url = new URL(mapEmbedUrl("test-key", 35.5625, 139.716));
    expect(url.origin).toBe("https://www.google.com");
    expect(url.pathname).toBe("/maps/embed/v1/place");
    expect(url.searchParams.get("key")).toBe("test-key");
    expect(url.searchParams.get("q")).toBe("35.5625,139.716");
  });

  it("「Google マップで開く」はキーを含めない", () => {
    const url = new URL(mapLinkUrl(35.5625, 139.716));
    expect(url.searchParams.get("query")).toBe("35.5625,139.716");
    expect(url.searchParams.has("key")).toBe(false);
  });
});
