/**
 * 管理画面の HTML の <script> と <link rel="stylesheet"> に CSP の nonce を入れる。
 * 管理画面の CSP は nonce を付けたものだけを動かす（app.ts）。Google の Maps JavaScript API は、
 * ページにある nonce 付きの <script>・<style> を見つけて、自分が足す要素にも同じ nonce を付ける。
 * <style> は管理画面の HTML にないので、nonce を写してもらうための空の <style> を足す
 * （これがないと、地図が足す <style> が CSP で止められる）。
 */
export function withNonce(html: string, nonce: string): string {
  if (!/^[A-Za-z0-9+/=_-]+$/.test(nonce)) throw new Error("CSP の nonce の形が正しくありません");
  return html
    .replace(/<script\b/g, `<script nonce="${nonce}"`)
    .replace(/<link\b(?=[^>]*\brel="stylesheet")/g, `<link nonce="${nonce}"`)
    .replace("</head>", `<style nonce="${nonce}"></style>\n  </head>`);
}
