import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link, Outlet, useNavigate } from "react-router";
import { logout } from "./api";
import { meQueryKey, useMe } from "./auth";
import { Notice } from "./ui";

/** ログイン後の画面の共通の枠（ヘッダーとログアウト） */
export function AdminLayout() {
  const { data: admin } = useMe();
  const queryClient = useQueryClient();
  const navigate = useNavigate();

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
      <header className="sticky top-0 z-10 flex items-center justify-between border-b border-stone-200 bg-white px-4 py-3">
        <Link to="/" className="font-black text-brand-700">
          蒲田しよか！ 管理
        </Link>
        <div className="flex items-center gap-3 text-sm">
          <span className="hidden text-stone-500 sm:inline">{admin?.email}</span>
          <button
            type="button"
            onClick={() => signOut.mutate()}
            disabled={signOut.isPending}
            className="rounded-lg border border-stone-300 px-3 py-1.5 hover:bg-stone-100 disabled:opacity-50"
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
