# 蒲田しよか！

蒲田のおすすめ飲食店を紹介するアプリ。仕様は [docs/spec.md](docs/spec.md)。

## ローカル開発

```sh
pnpm install
cp apps/api/.env.example apps/api/.env
cp apps/web/.env.example apps/web/.env   # 店舗詳細の地図を出すときだけ、Maps Embed API のキーを入れる（なくてもリンクだけで動く）
# 管理画面の Google の場所の連携は apps/api/.env の GOOGLE_MAPS_SERVER_KEY、位置を選ぶ地図は apps/web/.env の VITE_GOOGLE_MAPS_BROWSER_KEY にキーを入れる（なくても手入力・現在地で動く）
pnpm db:up          # PostgreSQL 19（127.0.0.1:5433、テスト用 DB kamata_test も作成）と、店舗画像の保存先（S3 互換、127.0.0.1:8333）
pnpm db:migrate
pnpm db:seed        # エリア・ジャンルの初期データ（重複はしないが、削除したものは戻るので本番では初回のみ）
pnpm admin:create   # 管理者アカウントを対話式で作成
pnpm dev            # API: http://localhost:8787 / Web: http://localhost:5173
```

- 検索の正規化のルール（`packages/shared` の `normalizeForSearch` / `buildShopSearchText`）を変えたときは、`pnpm db:reindex-search` で全店舗の検索用の文字列を作り直す
- `pnpm images:gc` は、削除し損ねた店舗画像のファイル（DB に行がないもの）を探す。まず付けずに実行して対象を確かめ、`pnpm images:gc --delete` で消す。月 1 回くらいで十分（保存から 1 時間たっていないファイルは対象外）
- `pnpm images:backfill-og` は、共有したときのプレビュー用の画像（`-og.jpg`）がない店舗画像に、大きいサイズから作って足す（プレビュー用の画像を作るようにする前にアップロードした画像のため。何度実行してもよい）

- 公開サイト: http://localhost:5173/
- 管理画面: http://localhost:5173/admin/ （本番は `kamata-admin.<ドメイン>` の直下）

## テスト

```sh
pnpm test        # 共有スキーマ・画面のロジックの単体テストと、API の結合テスト（kamata_test DB を使用。マイグレーションは自動で適用）
pnpm typecheck
```
