import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // 同じテスト DB を使うためファイルを直列に実行する
    fileParallelism: false,
    globalSetup: ["./test/global-setup.ts"],
  },
});
