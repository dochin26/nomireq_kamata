import { resolve } from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

/** 開発時、/admin/ 配下のリロードでも管理用 SPA を返す */
function adminSpaFallback(): Plugin {
  return {
    name: "admin-spa-fallback",
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        const path = req.url?.split("?")[0] ?? "";
        if (path.startsWith("/admin") && !path.includes(".") && req.headers.accept?.includes("text/html")) {
          req.url = "/admin/index.html";
        }
        next();
      });
    },
  };
}

// 本番ビルドは公開用と管理用を別々に行い、管理用の JS は管理用ホストからだけ配信する。
//   vite build              → dist/public（アセットは /assets/*）
//   vite build --mode admin → dist/admin  （アセットは /admin-assets/*）
// 開発時（vite）は両方の HTML を 1 つのサーバーで配信する。
export default defineConfig(({ mode }) => {
  const isAdmin = mode === "admin";
  return {
    plugins: [react(), tailwindcss(), adminSpaFallback()],
    server: {
      port: 5173,
      // API と店舗画像（/img）は API サーバーへ中継する
      proxy: { "/api": "http://localhost:8787", "/img": "http://localhost:8787" },
    },
    // public/ のファイル（共有したときのプレビューの画像など）は公開サイトだけで使う
    publicDir: isAdmin ? false : "public",
    build: {
      outDir: isAdmin ? "dist/admin" : "dist/public",
      assetsDir: isAdmin ? "admin-assets" : "assets",
      emptyOutDir: true,
      rollupOptions: {
        input: isAdmin
          ? resolve(import.meta.dirname, "admin/index.html")
          : resolve(import.meta.dirname, "index.html"),
      },
    },
  };
});
