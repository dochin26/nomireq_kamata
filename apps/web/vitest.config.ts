import { defineConfig } from "vitest/config";

// 画面から切り離したロジック（src/**/*.test.ts）と、描画した HTML（*.test.tsx、サーバー側の描画で確かめる）の単体テスト。
// 操作して動く画面の確認はブラウザで行う
export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.test.ts", "src/**/*.test.tsx"],
  },
});
