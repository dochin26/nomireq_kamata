import { loginSchema } from "@kamata/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Navigate, useLocation, useNavigate } from "react-router";
import { login } from "./api";
import { FullScreenMessage, meQueryKey, useMe } from "./auth";

export function LoginPage() {
  const me = useMe();
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const from = (location.state as { from?: string } | null)?.from ?? "/";

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [inputError, setInputError] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: login,
    onSuccess: (admin) => {
      queryClient.setQueryData(meQueryKey, admin);
      navigate(from, { replace: true });
    },
    onError: () => setPassword(""),
  });

  if (me.isPending) return <FullScreenMessage>読み込み中…</FullScreenMessage>;
  if (me.data) return <Navigate to={from} replace />;

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    // API と同じスキーマで先に検証し、形式の誤りは送信せずに伝える
    const parsed = loginSchema.safeParse({ email, password });
    if (!parsed.success) {
      setInputError(parsed.error.issues[0]?.message ?? "入力内容を確認してください");
      return;
    }
    setInputError(null);
    mutation.mutate(parsed.data);
  };

  const errorMessage = inputError ?? (mutation.isError ? mutation.error.message : null);

  return (
    <main className="grid min-h-dvh place-items-center bg-brand-50 px-4">
      <div className="w-full max-w-sm">
        <header className="mb-8 text-center">
          <h1 className="text-3xl font-black tracking-tight text-brand-700">蒲田しよか！</h1>
          <p className="mt-1 text-sm text-stone-500">店舗管理画面</p>
        </header>

        <form onSubmit={onSubmit} className="space-y-5 rounded-2xl bg-white p-6 shadow-sm ring-1 ring-stone-200" noValidate>
          {errorMessage && (
            <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
              {errorMessage}
            </p>
          )}

          <div className="space-y-1.5">
            <label htmlFor="email" className="block text-sm font-medium text-stone-700">
              メールアドレス
            </label>
            <input
              id="email"
              type="email"
              autoComplete="username"
              required
              autoFocus
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="block w-full rounded-lg border border-stone-300 px-3 py-2 text-base outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/30"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="password" className="block text-sm font-medium text-stone-700">
              パスワード
            </label>
            <input
              id="password"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="block w-full rounded-lg border border-stone-300 px-3 py-2 text-base outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/30"
            />
          </div>

          <button
            type="submit"
            disabled={mutation.isPending || !email || !password}
            className="w-full rounded-lg bg-brand-600 px-4 py-2.5 font-bold text-white transition hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {mutation.isPending ? "ログイン中…" : "ログイン"}
          </button>
        </form>
      </div>
    </main>
  );
}
