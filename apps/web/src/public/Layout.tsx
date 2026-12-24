import { Link, Outlet } from "react-router";

/** 公開サイトの共通の枠（ヘッダー・フッター） */
export function Layout() {
  return (
    <div className="flex min-h-dvh flex-col bg-brand-50/40">
      <header className="sticky top-0 z-10 border-b border-brand-100 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-3xl items-center px-4 py-3">
          <Link to="/" className="text-xl font-black tracking-tight text-brand-700">
            蒲田しよか！
          </Link>
        </div>
      </header>
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-6">
        <Outlet />
      </main>
      <footer className="border-t border-stone-200 bg-white">
        <div className="mx-auto max-w-3xl space-y-1 px-4 py-6 text-xs text-stone-500">
          <p>掲載情報は訪問時のものです。最新の営業情報は各店舗にご確認ください。</p>
          <p>© 蒲田しよか！</p>
        </div>
      </footer>
    </div>
  );
}
