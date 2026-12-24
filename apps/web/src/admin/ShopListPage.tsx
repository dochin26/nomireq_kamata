import { SHOP_STATUS_LABELS, type ShopStatus } from "@kamata/shared";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { fetchShops } from "./api";
import { queryKeys } from "./query-keys";
import { buttonClass, formatDateTime, Notice } from "./ui";


const statusClass: Record<ShopStatus, string> = {
  draft: "bg-stone-100 text-stone-600",
  published: "bg-emerald-100 text-emerald-800",
};

export function StatusBadge({ status }: { status: ShopStatus }) {
  return (
    <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${statusClass[status]}`}>
      {SHOP_STATUS_LABELS[status]}
    </span>
  );
}

/** 店舗一覧（下書きを含む。更新日時の新しい順） */
export function ShopListPage() {
  const shops = useQuery({ queryKey: queryKeys.shops, queryFn: fetchShops });
  const location = useLocation();
  const navigate = useNavigate();
  // お知らせはこの画面で持ち、履歴の状態は一度読んだら消す（再読み込みでまた「削除しました」と出さない）
  const [deletedName] = useState(() => (location.state as { deletedName?: string } | null)?.deletedName);
  useEffect(() => {
    if (location.state) navigate(location.pathname, { replace: true, state: null });
  }, [location, navigate]);

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-xl font-bold text-stone-800">店舗一覧</h1>
        <Link to="/shops/new" className={buttonClass.primary}>
          新規登録
        </Link>
      </div>

      {deletedName && <Notice tone="success">「{deletedName}」を削除しました</Notice>}

      {shops.isPending && <p className="text-sm text-stone-500">読み込み中…</p>}
      {shops.isError && <Notice tone="error">{shops.error.message}</Notice>}

      {shops.data && shops.data.length === 0 && (
        <div className="rounded-2xl bg-white p-8 text-center text-sm text-stone-500 ring-1 ring-stone-200">
          まだ店舗がありません。「新規登録」から登録してください。
        </div>
      )}

      {shops.data && shops.data.length > 0 && (
        <>
          <p className="text-sm text-stone-500">{shops.data.length} 件</p>
          <ul className="divide-y divide-stone-200 overflow-hidden rounded-2xl bg-white ring-1 ring-stone-200">
            {shops.data.map((shop) => (
              <li key={shop.id}>
                <Link to={`/shops/${shop.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-stone-50">
                  {/* 1 枚目の写真（文字だけだと店を見分けにくいため） */}
                  <div className="aspect-[4/3] w-20 shrink-0 overflow-hidden rounded-lg bg-stone-100 ring-1 ring-stone-200">
                    {shop.image ? (
                      <img src={shop.image.small} alt="" className="h-full w-full object-cover" loading="lazy" />
                    ) : (
                      <div className="grid h-full place-items-center text-[10px] text-stone-400">写真なし</div>
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <StatusBadge status={shop.status} />
                      <span className="truncate font-medium text-stone-800">{shop.name}</span>
                    </div>
                    <div className="mt-1 flex flex-wrap gap-x-4 gap-y-0.5 text-xs text-stone-500">
                      <span>{shop.areaName ?? "エリア未設定"}</span>
                      <span>{shop.visitedOn ? `訪問済み（${shop.visitedOn}）` : "未訪問"}</span>
                      <span>更新: {formatDateTime(shop.updatedAt)}</span>
                    </div>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
