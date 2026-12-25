import { Link, Outlet, ScrollRestoration } from "react-router";

/** 公開サイトの共通の枠（ヘッダー・フッター）。和モダンのデザイン（生成りの地・墨の線・朱のアクセント） */
export function Layout() {
  return (
    <div className="flex min-h-dvh flex-col bg-washi font-gothic text-sumi">
      <header className="sticky top-0 z-10 border-b-2 border-sumi bg-washi/95 backdrop-blur">
        <div className="mx-auto flex max-w-3xl items-center px-5 py-3">
          <Link to="/" className="font-mincho text-[22px] font-black text-sumi">
            蒲田しよか！
          </Link>
          <Link to="/shops" className="ml-auto px-1 py-2.5 text-sm text-sumi underline underline-offset-4 hover:text-shu">
            お店を探す
          </Link>
        </div>
      </header>
      <main className="mx-auto w-full max-w-3xl flex-1 px-5 py-8">
        <Outlet />
      </main>
      {/* ページを移ったら先頭から表示し、戻ったときは元の位置に戻す */}
      <ScrollRestoration />
      <footer className="bg-sumi">
        <div className="mx-auto max-w-3xl space-y-1 px-5 py-6 text-xs leading-relaxed text-[#d8cfc1]">
          <p>掲載情報は訪問時のものです。最新の営業情報は各店舗にご確認ください。</p>
          <p>© 蒲田しよか！</p>
        </div>
      </footer>
    </div>
  );
}
