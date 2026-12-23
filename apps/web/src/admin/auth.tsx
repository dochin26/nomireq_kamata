import { useQuery } from "@tanstack/react-query";
import { Navigate, Outlet, useLocation } from "react-router";
import { fetchMe } from "./api";

export const meQueryKey = ["admin", "me"] as const;

export function useMe() {
  return useQuery({ queryKey: meQueryKey, queryFn: fetchMe, staleTime: 60_000 });
}

/** 未ログインならログインページへ。ログイン後は元のページに戻す */
export function RequireAdmin() {
  const me = useMe();
  const location = useLocation();

  if (me.isPending) return <FullScreenMessage>読み込み中…</FullScreenMessage>;
  if (me.isError) return <FullScreenMessage>{me.error.message}</FullScreenMessage>;
  if (!me.data) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  return <Outlet />;
}

export function FullScreenMessage({ children }: { children: React.ReactNode }) {
  return <div className="grid min-h-dvh place-items-center text-sm text-stone-500">{children}</div>;
}
