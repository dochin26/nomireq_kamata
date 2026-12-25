import { describe, expect, it } from "vitest";
import { mapEmbedUrl, mapLinkUrl } from "./map";

const withPlace = { googlePlaceId: "ChIJ-test", latitude: 35.5625, longitude: 139.716 };
const withoutPlace = { ...withPlace, googlePlaceId: null };

describe("地図の URL", () => {
  it("埋め込み（Maps Embed API）は CSP で許している https://www.google.com から読む", () => {
    const url = new URL(mapEmbedUrl("test-key", withPlace));
    expect(url.origin).toBe("https://www.google.com");
    expect(url.pathname).toBe("/maps/embed/v1/place");
    expect(url.searchParams.get("key")).toBe("test-key");
  });

  it("埋め込みは、場所の ID があればその場所（店名が出る）、なければ緯度経度にピンを立てる", () => {
    expect(new URL(mapEmbedUrl("k", withPlace)).searchParams.get("q")).toBe("place_id:ChIJ-test");
    expect(new URL(mapEmbedUrl("k", withoutPlace)).searchParams.get("q")).toBe("35.5625,139.716");
  });

  it("「Google マップで開く」は、場所の ID があればその場所を開く。キーは含めない", () => {
    const linked = new URL(mapLinkUrl(withPlace));
    expect(linked.searchParams.get("query_place_id")).toBe("ChIJ-test");
    expect(linked.searchParams.get("query")).toBe("35.5625,139.716");
    expect(linked.searchParams.has("key")).toBe(false);
    expect(new URL(mapLinkUrl(withoutPlace)).searchParams.has("query_place_id")).toBe(false);
  });
});
