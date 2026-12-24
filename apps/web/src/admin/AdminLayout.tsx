import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router";
import { logout } from "./api";
import { meQueryKey, useMe } from "./auth";
import { Notice } from "./ui";

/** ログイン後の画面の共通の枠（ヘッダーとログアウト） */
export function AdminLayout() {
  const { data: admin } = useMe();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { pathname } = useLocation();

  const signOut = useMutation({
    mutationFn: logout,
    onSuccess: () => {
      queryClient.clear();
      queryClient.setQueryData(meQueryKey, null);
      navigate("/login", { replace: true });
    },
  });

  return (
    <div className="min-h-dvh bg-stone-50">
      {/* スマホの幅では 1 行目にタイトルとログアウト、2 行目にメニューを並べる */}
      <header className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-stone-200 bg-white px-4 py-3">
        <Link to="/" className="shrink-0 whitespace-nowrap font-black text-brand-700">
          蒲田しよか！ 管理
        </Link>
        <nav className="order-last flex w-full gap-1 text-sm sm:order-none sm:w-auto sm:flex-1" aria-label="管理メニュー">
          {(
            [
              ["/", "店舗"],
              ["/masters", "ジャンル・エリア"],
            ] as const
          ).map(([to, label]) => (
            <NavLink
              key={to}
              to={to}
              // 店舗の登録・編集（/shops/...）でも「店舗」を選択中にする
              className={({ isActive }) =>
                `whitespace-nowrap rounded-md px-2 py-1 ${isActive || (to === "/" && pathname.startsWith("/shops")) ? "bg-brand-50 font-medium text-brand-700" : "text-stone-600 hover:bg-stone-100"}`
              }
              end={to === "/"}
            >
              {label}
            </NavLink>
          ))}
        </nav>
        <div className="flex items-center gap-3 text-sm">
          <span className="hidden text-stone-500 md:inline">{admin?.email}</span>
          <button
            type="button"
            onClick={() => signOut.mutate()}
            disabled={signOut.isPending}
            className="whitespace-nowrap rounded-lg border border-stone-300 px-3 py-1.5 hover:bg-stone-100 disabled:opacity-50"
          >
            ログアウト
          </button>
        </div>
      </header>
      {signOut.isError && (
        <div className="mx-auto max-w-3xl px-4 pt-4">
          <Notice tone="error">ログアウトに失敗しました：{signOut.error.message}</Notice>
        </div>
      )}
      <main className="mx-auto max-w-3xl px-4 py-6">
        <Outlet />
      </main>
    </div>
  );
}
