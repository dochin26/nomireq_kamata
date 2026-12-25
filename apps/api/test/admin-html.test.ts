import { describe, expect, it } from "vitest";
import { withNonce } from "../src/admin-html.js";

const html = `<!doctype html><html><head>
<script type="module" crossorigin src="/admin-assets/index.js"></script>
<link rel="stylesheet" crossorigin href="/admin-assets/index.css">
<link rel="icon" href="/favicon.ico">
</head><body><div id="root"></div></body></html>`;

describe("管理画面の HTML の nonce", () => {
  it("<script> と <link rel=stylesheet> に nonce を入れ、ほかの <link> には入れない", () => {
    const out = withNonce(html, "abc123+/=");
    expect(out).toContain('<script nonce="abc123+/=" type="module"');
    expect(out).toContain('<link nonce="abc123+/=" rel="stylesheet"');
    expect(out).toContain('<link rel="icon"');
    // Google の地図が nonce を写せるよう、nonce 付きの空の <style> を足す
    expect(out).toContain('<style nonce="abc123+/="></style>');
  });

  it("nonce の形が正しくなければ使わない（HTML を壊さない）", () => {
    expect(() => withNonce(html, "")).toThrow();
    expect(() => withNonce(html, '"><script>')).toThrow();
  });
});
