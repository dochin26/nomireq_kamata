import { defineConfig } from "vitest/config";

// 画面から切り離したロジック（src/**/*.test.ts）の単体テスト。画面の確認はブラウザで行う
export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
  },
});
