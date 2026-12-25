import { describe, expect, it } from "vitest";
import { mapsScriptUrl } from "./google-maps";

describe("Google の地図の読み込み", () => {
  it("非同期の読み込みで、日本語・日本向けに読み込む", () => {
    const url = new URL(mapsScriptUrl("browser-key"));
    expect(url.origin + url.pathname).toBe("https://maps.googleapis.com/maps/api/js");
    expect(Object.fromEntries(url.searchParams)).toMatchObject({ key: "browser-key", loading: "async", language: "ja", region: "JP" });
    expect(url.searchParams.get("callback")).toBeTruthy();
  });
});
