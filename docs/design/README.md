# デザイン

公開サイトのデザインの記録。採用中は **B 案（和モダン）**。ほかの案も、いつでも戻したり取り入れたりできるよう、画像と元データを残している。

| 案 | 画像 | 元データ |
|---|---|---|
| 以前のデザイン（オレンジ・白のカード） | [current/](current/)（トップ・ジャンル選び・検索結果・店舗詳細） | コミット `c547f7e` の `apps/web/src/public/`（`git switch --detach c547f7e` で動かして見られる） |
| A 案 夜の横丁（ダーク・琥珀色） | [proposals/a-yokocho-dark.png](proposals/a-yokocho-dark.png) | [proposals/a-yokocho-dark.dc.html](proposals/a-yokocho-dark.dc.html) |
| **B 案 下町の帳面（和モダン・採用中）** | [proposals/b-washi-modern.png](proposals/b-washi-modern.png) | [proposals/b-washi-modern.dc.html](proposals/b-washi-modern.dc.html) |
| C 案 まるっとポップ（明るいカード） | [proposals/c-pop-cards.png](proposals/c-pop-cards.png) | [proposals/c-pop-cards.dc.html](proposals/c-pop-cards.dc.html) |

- A〜C 案の画像は、スマホの幅（390px）のトップ画面。`.dc.html` はデザイン用のキャンバスの形式で、色（`{{accent}}`）などは実際の画面に移すときに置き換える
- どの案も、今の機能（キーワード検索・地域とジャンルの大きなボタン・まだお店のない項目は押せない・「✓ 管理人訪問済」「気になる（未訪問）」）を入れてある

## 採用中の B 案の決まり

配色と文字は `apps/web/src/index.css` の `@theme` にまとめてある（公開サイトだけで使う。管理画面は `brand-*` のまま）。

| 名前 | 色 | 使うところ |
|---|---|---|
| `washi` | #f6f1e7 | 地（生成りの紙） |
| `washi-light` | #fffdf8 | 入力欄・箱の地 |
| `washi-deep` | #e7dfd0 | 写真の枠 |
| `sumi` | #1f1b16 | 文字・罫線・ボタン |
| `sumi-soft` | #4a4239 | 本文 |
| `sumi-mute` | #6b6258 | 補足（地の上で 5:1 以上） |
| `shu` | #b3261e | 朱のアクセント（主なボタン・訪問済み・見出しの丸） |

- 文字: 見出し・店名は明朝（Zen Old Mincho）、本文はゴシック（Zen Kaku Gothic New）。どちらも `@fontsource` でサーバーから配信する（公開サイトの CSP は外部のフォントを許していない）
- 形: 角は小さく（2〜6px）、墨の線と罫線で区切る。地域は罫線の一覧、ジャンルは枠付きの札、お店は箱で囲まず点線で区切る
