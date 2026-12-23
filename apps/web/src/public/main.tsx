import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "../index.css";

// 公開サイト。店舗一覧・検索は店舗登録機能の後に実装する
function App() {
  return (
    <main className="grid min-h-dvh place-items-center bg-brand-50 px-4 text-center">
      <div>
        <h1 className="text-4xl font-black tracking-tight text-brand-700">蒲田しよか！</h1>
        <p className="mt-2 text-stone-600">蒲田のおすすめ飲食店、準備中です。</p>
      </div>
    </main>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
