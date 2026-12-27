# 蒲田しよか！ 仕様書（MVP）

蒲田のおすすめ飲食店を紹介するアプリ。参考元は [nomirec](https://github.com/dochin26/nomirec)（Rails / MySQL）。
MVP では店舗登録は管理者（1名）のみが行い、一般利用者はユーザー登録なしで閲覧・検索できる。

## 1. アプリ構成

```
公開用ホスト → 公開サイト（SPA）
管理用ホスト → 管理画面（SPA）

app (Hono / Node LTS)
  Host ヘッダで公開用 SPA / 管理用 SPA を出し分け
  （ビルドも分け、管理用の JS は管理用ホストからだけ配信）
  /api/*  … API
  /img/*  … オブジェクトストレージの画像をプロキシ
```

- インフラ・運用の構成は非公開のため、このリポジトリには記載しない。

## 2. 技術スタック

| 層 | 採用 |
|---|---|
| モノレポ | pnpm workspace（`apps/api`, `apps/web`, `packages/shared`）。`packages/shared` は API とフロントで共有する列挙値・表示名・Zod スキーマ。ビルドせず TypeScript のまま参照する（本番の Node も型除去で直接読み込む） |
| API | Hono, Drizzle ORM, Zod, `@node-rs/argon2` |
| フロント | Vite, React, React Router, TanStack Query, Tailwind CSS。public / admin の 2 エントリ |
| 型共有 | Hono RPC (`hc`) |
| DB | PostgreSQL 19 |
| 画像 | S3 互換オブジェクトストレージ、アップロード時に sharp で WebP 変換（大・小 2 サイズ） |
| 地図 | Google Maps（公開サイトの表示は Maps Embed API、管理画面で位置を選ぶ地図は Maps JavaScript API）、Google Places API (New)・Geocoding API（登録時の店名→場所の連携、住所の位置の参考。API サーバーから呼ぶ） |

## 3. 管理者認証

| 項目 | 仕様 |
|---|---|
| アカウント | 管理者は 1 名。サインアップ画面なし。`pnpm admin:create` CLI で作成 |
| パスワード | argon2id でハッシュ化 |
| セッション | ランダムトークンを Cookie に保存（httpOnly / Secure / SameSite=Strict、本番は `__Host-` 接頭辞）。DB にはトークンの SHA-256 ハッシュのみ保存。有効期限 7 日 |
| ブルートフォース対策 | 同一 IP（`CF-Connecting-IP`）または同一メールで 15 分間に 5 回失敗するとロック。判定と記録はメール・IP 単位の advisory lock で直列化。試行記録は 24 時間で削除。**メール単位のロックは第三者が管理者を締め出す手段にもなるため、管理用ホストへのアクセスが前段で制限されていることが前提** |
| CSRF | ①セッション Cookie が SameSite=Strict ②Hono `csrf` ミドルウェア（フォーム送信と同じ Content-Type のときだけ Origin を検証。JSON は対象外）③JSON API は Content-Type が JSON 以外を 400 にし、CORS は許可しない。API を追加するときはこの前提を崩さない |
| CSP | `default-src 'self'` 基調の厳しめの CSP。公開サイトは店舗詳細の地図（Maps Embed API の iframe）のため `frame-src https://www.google.com` だけを足す。管理画面は Maps JavaScript API のため、Google の案内どおりのリクエストごとの nonce を使う CSP（`'strict-dynamic'`）にし、Google の画像・通信・フォントの読み込み先を足す。管理画面だけ Referrer はオリジンを送る（キーをドメインで制限するため） |
| パスワード変更 | `pnpm admin:create` で既存のメールアドレスを指定すると、パスワードを更新し、その管理者のセッションをすべて無効化 |
| 多層防御 | 管理ホストへのリクエストは `Cf-Access-Jwt-Assertion` を検証（本番のみ） |
| API | `POST /api/admin/login`, `POST /api/admin/logout`, `GET /api/admin/me` |
| 画面 | メールアドレス・パスワードを入力。失敗時のメッセージは共通（どちらが誤りかを伝えない） |

## 4. データモデル

- `admins`: id, email(unique), password_hash, last_login_at, created_at, updated_at
- `sessions`: id(token_hash), admin_id, expires_at, created_at
- `login_attempts`: id, ip, email, succeeded, created_at
- `areas`: id, name(unique), slug(unique), sort_order, is_active（1 店舗 1 エリア。店舗が使っているエリアは削除不可）
- `genres`: id, name(unique), slug(unique), sort_order, is_active ／ `shop_genres`: shop_id, genre_id（複数可。店舗が使っているジャンルは削除不可）
  - `is_active`（既定 true）を false にすると選択肢から隠す。店舗が使っていて削除できない項目にも使う
  - 非表示は**管理画面の選択肢だけ**に効く。公開中の店舗が使っている間は、公開サイトの検索の選択肢にも店舗詳細にも出す
    （非表示にしたことで、公開中の店舗がエリア・ジャンルで見つからなくならないように）。
    公開中の店舗が使っている項目を非表示にするときは、管理画面でそのことを確認してから切り替える
- 値の一覧（席タイプ・予算帯・カラオケの機種・決済方法）は enum ではなく text（配列は text[]）で持ち、許す値は CHECK 制約で決める。
  値は `packages/shared` の定数から作る（enum は値を消す・名前を変えるのが難しいため）。下書き / 公開（`shop_status`）だけは増減しないので enum
  - 席タイプ（`shops.seat_types`、複数）: standing（立ち飲み）, counter（カウンター）, table（テーブル）
  - カラオケの機種（`shops.karaoke_models`、複数）: dam（DAM）, joysound（JOYSOUND）, other（その他）, unknown（機種不明）
  - 予算帯（`shops.budget_lunch` / `budget_dinner`）: under_1000, 1000_2000, 2000_3000, 3000_5000, over_5000
- `shops`: id, name, introduction, address, latitude, longitude, google_place_id, area_id,
  budget_lunch, budget_dinner（予算帯）, business_hours, regular_holiday（自由入力）,
  payment_methods（text[]、空 = 未入力）, website_url, instagram_url, x_url, tabelog_url, visited_on（date、NULL = 未訪問）,
  status（draft / published）, first_published_at, search_text, created_at, updated_at
  - 下書きは店名だけで保存できる。公開時は first_published_at・紹介文・住所・エリア・カラオケの有無・緯度経度が必須（CHECK 制約。共有スキーマも同じルール）
  - `first_published_at`: 初めて公開した日時。非公開→再公開では変えない（「新着店舗」はこの新しい順）。最終更新日時は `updated_at`
  - `search_text`: 店名・紹介文・エリア名・ジャンル名・おすすめメニュー名をつなげて正規化した検索用の文字列（`buildShopSearchText`）。保存のたびに API で作り直す。
    ジャンル名・エリア名を変えたときは関係する店舗を、正規化のルールを変えたときは `pnpm db:reindex-search` で全店舗を作り直す
  - カラオケ: `has_karaoke`（NULL = 未確認、true = あり、false = なし）と `karaoke_models`。
    「あり」なら機種が 1 つ以上、それ以外なら機種は空。「機種不明」は単独でのみ選べる（CHECK 制約。共有スキーマも同じルール）
  - URL 列は `http://` / `https://` で始まる値のみ（`javascript:` などによる XSS 対策。API でも検証する）
  - 席タイプ・カラオケの機種・決済方法の重複は API 側で除く
- `shop_images`: id, shop_id, object_key, sort_order（1 店舗最大 5 枚。並び順の 1 枚目が一覧のカードに出る）
  - 画像ファイルは S3 互換のオブジェクトストレージに置く（アプリは S3 API だけで話す。開発は compose.dev.yaml の storage、テストはメモリ上）
  - object_key は `shops/<店舗ID>/<UUID>`。ファイルは WebP の大（長辺 1600px、`-l.webp`）と小（長辺 600px、`-s.webp`）と、共有したときのプレビュー用の JPEG（1200×630 に切り抜いたもの、`-og.jpg`。LINE などは WebP を表示しないことがあるため）
  - 受け付けるのは JPEG・PNG・WebP（中身で判定）、1 枚 10MB まで、5000 万画素まで（圧縮の効く PNG で展開時にメモリを使い切らないように）。
    撮影時の向きに合わせて回転し、撮影場所などのメタデータは残さない
  - 配信は `/img/<object_key>-<l|s>.webp`（プレビュー用は `-og.jpg`）。DB に行がある画像だけを配信する（削除し損ねたファイルは出さない）
    - 公開中の店舗の写真は誰にでも配信し、1 日キャッシュさせる（削除した写真も最大 1 日でキャッシュから消える）
    - 下書きの店舗の写真は、ログイン中の管理者にだけ配信し、途中のキャッシュに残さない（`private`）
  - 店舗や画像を削除したら、ストレージのファイルも消す
- `shop_menus`: id, shop_id, name, comment, price（任意）, sort_order（おすすめメニュー）

### マスタ初期値

`pnpm db:seed` で投入する。何度実行しても重複せず、既存の行（管理画面で変えた名前・並び順）は上書きしない。ただし管理画面で削除したものは再投入で戻るため、本番では最初に 1 回だけ実行する。

- エリア: 東口 / 西口 / 京急蒲田 / 蓮沼・矢口
- ジャンル: 餃子, 中華, ラーメン, 居酒屋, 焼肉・ホルモン, 寿司・和食, 洋食, カフェ, バー, スナック, 海鮮, 肉, フレンチ, 焼きとん, 串
- 席タイプ: 立ち飲み / カウンター / テーブル
- カラオケの機種: DAM / JOYSOUND / その他 / 機種不明
- 決済方法（複数）: 現金（cash）/ クレジット（credit）/ PayPay（paypay）。選ばなければ未入力として公開サイトには出さない。現金だけのお店は「現金のみ」と表示する
- 予算帯（昼・夜それぞれ）: 〜1,000円 / 1,000〜2,000円 / 2,000〜3,000円 / 3,000〜5,000円 / 5,000円〜

## 5. 画面

### 公開（ログイン不要）
- デザインは和モダン（生成りの地・墨の線・朱のアクセント、見出しは明朝）。ほかの案と決まりは `docs/design/README.md`
- よくある飲食店検索サイトより手軽に探せるよう、大きなボタンを押していくだけで結果まで進めるようにする
- トップ（`/`）: キーワード検索、地域の大きなボタン（＋すべての地域）、新着店舗（初公開日時の新しい順）
  - キーワードで検索すると検索結果（`/shops?q=…`）へ進む
  - 地域を押すとジャンル選び（`/genres?area=<slug>`）へ進む
  - まだ店舗のない地域・ジャンルは押せなくし、薄い色で「まだありません」と表示する
  - 席・カラオケなどの細かい条件は、検索結果の画面のフォーム（「細かい条件で探す」から開ける）で選ぶ
- ジャンル選び（`/genres?area=<slug>`。area なしはすべての地域）: ジャンルの大きなボタン（絵文字付き。＋すべてのジャンル）。押すと検索結果（`/shops?area=…&genre=…`）へ進む
  - 件数はその地域の公開中の店舗だけを数える
  - ジャンルの絵文字は slug ごとに画面側で決める（管理画面で足したジャンルは共通の絵文字）
  - 存在しない地域の URL は、すべての地域として扱う
- 公開用の API（ログイン不要・読み取りのみ）:
    - `GET /api/public/masters`: 公開サイトに出すエリア・ジャンル（表示中のものと、非表示でも公開中の店舗が使っているもの）と公開中の店舗の数
    - `GET /api/public/shops/latest?limit=&area=`: 公開中の店舗の新着（既定 6 件・最大 24 件）。管理用の項目（search_text・google_place_id・更新日時など）は返さない
    - `GET /api/public/areas/:slug/genres`: その地域で選べるジャンル（出すジャンルは masters と同じ）と、その地域の公開中の店舗の数。公開サイトに出ない地域は 404
    - `GET /api/public/shops/:id`: 公開中の店舗の詳細（写真・おすすめメニューは並び順）。下書き・存在しない店舗は 404。`google_place_id` は地図に Google の店舗情報を出すため、詳細でだけ返す（Google の公開情報の ID）
    - `GET /api/public/shops?area=&genre=&seat=&karaoke=&model=&visited=&q=&page=`: 店舗の検索（6. 検索仕様。初公開日時の新しい順、1 ページ 12 件・100 ページまで）。複数選べる条件はカンマ区切り。画面の URL（`/shops?…`）と同じ形で、URL を共有すると同じ結果になる。不正な値は 400
    - 訪問日は公開しない（管理者がいつどの店にいたかが分かってしまうため）。公開側には訪問済みかどうか（`visited`）だけを返し、日付は管理画面だけで使う
    - 同じ理由で、初公開日時（`first_published_at`）も公開用 API では返さない（訪問したその日に公開すると、時刻から訪問日時が分かってしまう）。新着の並び替えはサーバー側で行う
    - 「気になる」から「訪問済み」に変えると、公開サイトには最大 1 分で反映され、見ていれば変わったことが分かる。訪問してすぐではなく、何日か置いてから訪問済みにする（公開も同じ）運用で補う
    - 公開側の一覧のカード・店舗詳細には「✓ 管理人訪問済」または「気になる（未訪問）」のバッジを出す（だれが訪問したのか分かるよう「管理人」を付ける）。検索の絞り込みは「✓ 管理人訪問済のお店だけ」
    - 公開用 API は 1 分キャッシュさせる（`Cache-Control: public, max-age=60`。店舗を更新してから公開サイトに反映されるまで最大 1 分）
- 存在しないページは「ページが見つかりません」を表示する
- 店舗一覧（`/shops?…`）: 絞り込み結果、ページネーション
  - 存在しないエリア・ジャンルの URL は、その条件を外して検索し、外したことを表示する
- 店舗詳細（`/shops/:id`）: 写真、おすすめメニュー、店舗情報（決済方法、カラオケの有無・機種。機種不明は「機種不明」と表示。公開中の店舗は CHECK 制約で必ず あり / なし が入っており、未確認は下書きのみ）、各種リンク、訪問済みバッジ（訪問済みかどうかだけ。訪問日は出さない）、Google Map
  - 下書き・存在しない店舗・数値でない ID は「お店が見つかりません」（下書きがあることも分からないようにする）
  - 未入力の項目（営業時間・定休日・席・予算・リンク・メニューなど）は表示しない
  - 地図は Maps Embed API の iframe。`google_place_id` があればその場所（店名・営業時間・口コミが出る）、なければ緯度経度にピンを立てる。「Google マップで開く」も同じ。API キーはビルド時の環境変数 `VITE_GOOGLE_MAPS_EMBED_KEY`（ブラウザから見えるキーなので、Google Cloud 側で Maps Embed API だけ・公開サイトのドメインからだけに制限する）。キーがなければ埋め込まず「Google マップで開く」のリンクだけを出す
  - サイト全体は Referrer を送らない設定なので、キーをドメインで制限できるよう、地図の iframe だけはオリジンを送る（`referrerpolicy="strict-origin-when-cross-origin"`）
  - 共有したときのプレビュー（OGP）: 公開サイトは SPA なので、`/shops/:id` の HTML を返すときにサーバーが店名（`<title>` も）・紹介文（100 文字まで）・1 枚目の写真（プレビュー用の JPEG。`og:image:width` / `height` も）を `og:*` に差し込む
    - 画像・ページの URL は、環境変数 `PUBLIC_ORIGIN`（公開サイトのオリジン。本番では必須）を付けた絶対 URL にする
    - 写真がない店舗、ほかのページ、下書き・存在しない店舗はサイト共通の値（共通の画像は `apps/web/public/assets/og-default.png`）。下書きの店名などは出さない
    - 店名・紹介文は HTML エスケープしてから差し込む
    - 店舗詳細の形の URL なのに公開中の店舗がない（下書き・存在しない・数値でない ID）ときは、同じ HTML を 404 で返す（掲載をやめた店舗の URL が検索結果に残らないように）

### 管理
- ログイン
- 店舗一覧（下書き・未訪問を含む）、店舗の登録・編集・削除（Places 補完）
  - 画面: `/`（店舗一覧）、`/shops/new`（新規登録）、`/shops/:id`（編集・削除）
  - 送信前に共有スキーマで検証し、API の項目ごとのエラーも同じ場所に表示する
  - 別の画面で更新されていた（409）ときは、最新の内容を読み込み直すよう促す。読み込む前の文章の項目はコピーできるように残す
  - ログインの有効期限が切れた（401）ときは、入力内容を残したまま、別のタブでログインしてから保存し直すよう案内する
  - 入力に変更があるときは、画面内の移動やブラウザを閉じる・再読み込みする前に確認する
  - 数値でない ID や存在しない店舗の URL は「店舗が見つかりません」と表示する
  - カラオケを「あり」以外にしたら機種の選択を空にする。「機種不明」とほかの機種は同時に選べない
  - エリア・ジャンルの選択肢は、表示中の項目と、その店舗で既に選ばれている非表示の項目だけ
  - Google の利用規約により、Google（Places・Geocoding）から取った住所・緯度経度は店舗に保存しない（期限なしに保存してよいのは `place_id` だけ。緯度経度の一時的な保存も 30 日まで。Google 以外の地図と組み合わせてもいけない）。住所・緯度経度は管理者が入力する・Google の地図で置く・現在地を使うのどれかで決める
  - Google の場所の連携（Places）: 店名を入力すると、入力が止まってから Google の場所の候補を出す（蒲田駅の近くを優先）。選ぶと `google_place_id` だけが入り、Google の店名・住所は参考として表示し、地図に参考の印（灰色）を出す
    - Google は API サーバーから呼び（`GET /api/admin/places/autocomplete`・`/places/details`・`/geocode`）、キー（`GOOGLE_MAPS_SERVER_KEY`。Places API (New)・Geocoding API だけに制限し、呼び出し元をサーバーに絞る）はブラウザに出さない。キーがなければ 503 で、候補と「住所の位置を地図で見る」は使えない（ほかは使える）
    - Geocoding API だけはキーを URL のクエリで送る形なので、その URL はログやエラーの文言に出さない
    - 候補の表示から詳細の取得までは同じセッショントークンにまとめる（1 回の検索として数えてもらう）
    - ほかの店舗で登録済みの場所は、候補に「登録済み」と出して選べないようにする（同じ場所は 1 店舗だけ）
    - 「連携を外す」で `google_place_id` だけを空にできる
  - 緯度・経度の入力: Google の地図（Maps JavaScript API）をタップする・ピンを動かす /「現在地を使う」（ブラウザの位置情報）/ 数値の欄で直接入力。小数 7 桁に丸める
    - 「住所の位置を地図で見る」（Geocoding API）は、入力した住所の位置に参考の印を出すだけで、緯度経度は入れない
    - 地図のキーはビルド時の環境変数 `VITE_GOOGLE_MAPS_BROWSER_KEY`（Maps JavaScript API だけ・管理画面のドメインからだけに制限する）。高度なマーカーの地図 ID は `VITE_GOOGLE_MAPS_MAP_ID`（なければ Google の開発用の ID）。キーがなければ地図は出さない
  - 訪問日は日付で入力する（「今日」で今日の日付、「未訪問に戻す」で空にする）。未来の日付は選べない
- ジャンル・エリア管理（`/masters`。追加・名前の変更・並び替え・削除・表示 / 非表示）
  - 追加時に slug（公開サイトの URL に使う英数字。英小文字・数字をハイフンでつなぐ）を手で入力する。
    URL が変わらないよう、どの店舗にも使われていない間だけ変えられる（打ち間違いを直す用）
  - 名前は、表記の揺れ（ひらがな / カタカナ、全角 / 半角、空白）を除いて既存の項目と同じならエラー（検索で区別できない名前を並べない）
  - 並び替えは ↑↓ ボタン。押すたびに保存する
  - 店舗に使われている項目は削除できない（理由として使っている店舗の数を表示し、「非表示」を案内する）
  - 名前を変えたら、その項目を使っている店舗の検索用の文字列を同じトランザクションで作り直す

#### 店舗の管理 API（すべてログインが必要）

`/api/admin` 配下は、ログイン不要と明示したもの（`/login`・`/logout`）を除いてすべてログインを必須にしている（新しい API で書き忘れても安全側に倒れる）。

| API | 内容 |
|---|---|
| `GET /api/admin/shops` | 一覧（下書きを含む。更新日時の新しい順。当面はページ送りなしで全件） |
| `GET /api/admin/shops/:id` | 1 件（編集画面用。ジャンル ID・おすすめメニューを含む） |
| `POST /api/admin/shops` | 登録（201） |
| `PUT /api/admin/shops/:id` | 更新（丸ごと入れ替え。全項目と `expectedUpdatedAt` が必要。別の画面で更新されていたら 409） |
| `DELETE /api/admin/shops/:id` | 削除（204） |
| `GET /api/admin/masters` | 選択肢用のエリア・ジャンル（非表示の項目も `isActive: false` で含める。slug、使っている店舗の数、うち公開中の店舗の数付き） |
| `POST /api/admin/shops/:id/images` | 画像を 1 枚追加（multipart/form-data の file 欄。末尾に並ぶ。5 枚を超えると 409） |
| `PUT /api/admin/shops/:id/images/order` | 画像の並び順の保存（その店舗の全 ID を新しい順で送る。別の画面で増減していたら 409） |
| `DELETE /api/admin/shops/:id/images/:imageId` | 画像を 1 枚削除（ストレージのファイルも消す） |
| `GET/POST /api/admin/areas`・`/genres` | エリア・ジャンルの一覧・追加（名前と slug。末尾に並ぶ） |
| `PATCH /api/admin/areas/:id`・`/genres/:id` | 名前・slug・表示 / 非表示の変更（slug は店舗に使われていない間だけ） |
| `PUT /api/admin/areas/order`・`/genres/order` | 並び順の保存（全 ID を新しい順で送る。別の画面で増減していたら 409） |
| `DELETE /api/admin/areas/:id`・`/genres/:id` | 削除（店舗に使われていれば 409 で理由を返す） |

- 入力は共有スキーマ（`shopInputSchema`）で検証し、誤りは 400 で `{ error, fieldErrors }`（キーは項目のパス。例: `menus.0.name`）を返す
- エリア・ジャンルは存在するものだけ選べる。非表示の項目は、その店舗で既に選ばれている場合だけ残せる
- 保存時に API が決める値: 初公開日時（初めて公開したときだけ）、検索用の文字列（保存のたびに作り直す）
- 同じ Google の場所（`google_place_id`）は 1 店舗だけ
- 更新（`shopUpdateSchema`）は全項目を送る。`null` や空配列は「空にする」として受け付けるが、省略した項目は 400（送り忘れで黙って空になるのを防ぐ）
- 更新では、編集を始めたときの更新日時（取得した `updatedAt`）を `expectedUpdatedAt` で送り返す。DB の値と違えば 409 を返し、上書きしない（2 つの画面で同じ店舗を編集したとき用）

## 6. 検索仕様

- エリア: 単一選択（「すべて」あり）
- ジャンル・席タイプ: 複数選択、各条件内は OR
- カラオケ: 「あり」で絞り込み。機種（DAM / JOYSOUND / その他）も複数選択でき、機種の中は OR。
  - 機種不明の店舗は、DAM・JOYSOUND・その他のどれで絞り込んでも結果に含める（その機種が置いてある可能性があるため）
  - 「その他」は固有の区分として扱い、「その他」で絞り込んだときだけ含める（DAM・JOYSOUND の絞り込みには含めない）
- キーワード: 店名・紹介文・エリア名・ジャンル名・おすすめメニュー名の部分一致。`search_text` と検索語の両方を同じ関数（`normalizeForSearch`）で正規化してから比べる
  - 空白で区切った複数の語は、すべての語を含む店舗だけを出す（AND。`toSearchTerms` で語に分ける）
  - LIKE / ILIKE で比べるときは、各語の `\`・`%`・`_` をエスケープする（「100%」で全件に当たらないように）
  - NFKC 正規化（全角英数 → 半角、半角カナ → 全角カナ）、英字の小文字化、カタカナ → ひらがな、空白の統一
  - 「ラーメン / らーめん / ﾗｰﾒﾝ」「ＪＯＹ / JOY / joy」「ｶﾗｵｹ / カラオケ」などの表記の揺れを吸収する
- 訪問済みのみ: 任意のフィルタ（`visited=1`。訪問日の有無だけで判定し、日付は公開しない）
- 異なる条件どうしは AND
- 公開対象は `status = published` のみ。未訪問の店舗も公開する（「気になる（未訪問）」表示）

## 7. MVP 対象外

ユーザー登録、コメント、いいね、ブックマーク、SEO 対応（OGP は店舗詳細の共有のために MVP に含める）、訪問履歴の複数記録
