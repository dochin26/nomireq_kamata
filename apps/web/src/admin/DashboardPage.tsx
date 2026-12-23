import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router";
import { logout } from "./api";
import { meQueryKey, useMe } from "./auth";

/** ログイン後のトップ。店舗管理機能はこの下に追加していく */
export function DashboardPage() {
  const { data: admin } = useMe();
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const signOut = useMutation({
    mutationFn: logout,
    onSuccess: () => {
      queryClient.setQueryData(meQueryKey, null);
      navigate("/login", { replace: true });
    },
  });

  return (
    <div className="min-h-dvh bg-stone-50">
      <header className="flex items-center justify-between border-b border-stone-200 bg-white px-4 py-3">
        <h1 className="font-black text-brand-700">蒲田しよか！ 管理</h1>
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
        <p role="alert" className="border-b border-red-200 bg-red-50 px-4 py-2 text-sm text-red-700">
          ログアウトに失敗しました：{signOut.error.message}
        </p>
      )}
      <main className="mx-auto max-w-3xl px-4 py-8">
        <p className="text-stone-600">店舗管理機能は準備中です。</p>
      </main>
    </div>
  );
}
