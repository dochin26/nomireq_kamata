import { type FieldErrors, SHOP_STATUS_LABELS, SHOP_STATUSES } from "@kamata/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useEffect, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router";
import { ApiError, createShop, deleteShop, fetchMasters, fetchShop, type Masters, type ShopDetail, updateShop } from "./api";
import { ShopForm } from "./ShopForm";
import { StatusBadge, shopsQueryKey } from "./ShopListPage";
import { emptyShopForm, formFromShop, type ShopFormState, toShopInput, toShopUpdateInput, validateShopForm } from "./shop-form";
import { buttonClass, errorsFor, formatDateTime, Notice } from "./ui";

const mastersQueryKey = ["admin", "masters"] as const;
const shopQueryKey = (id: number) => ["admin", "shop", id] as const;

/** 入力欄がある項目。これ以外のエラー（入力欄のない項目など）は上部の帯にまとめて出す */
const FIELDS_WITH_INPUT = [
  "name", "introduction", "areaId", "genreIds", "address", "latitude", "longitude", "seatTypes", "hasKaraoke",
  "karaokeModels", "budgetLunch", "budgetDinner", "businessHours", "regularHoliday", "websiteUrl", "instagramUrl",
  "xUrl", "tabelogUrl", "menus", "status",
];
const OTHER_FIELD_LABELS: Record<string, string> = {
  googlePlaceId: "Google の場所",
  visitedOn: "訪問日",
  expectedUpdatedAt: "更新日時",
};

/** 新規登録（/shops/new） */
export function ShopNewPage() {
  const masters = useQuery({ queryKey: mastersQueryKey, queryFn: fetchMasters });
  if (masters.isPending) return <p className="text-sm text-stone-500">読み込み中…</p>;
  if (masters.isError) return <Notice tone="error">{masters.error.message}</Notice>;
  return <ShopEditor shop={null} masters={masters.data} />;
}

/** 編集（/shops/:id） */
export function ShopEditPage() {
  const id = Number(useParams().id);
  const masters = useQuery({ queryKey: mastersQueryKey, queryFn: fetchMasters });
  const shop = useQuery({ queryKey: shopQueryKey(id), queryFn: () => fetchShop(id), enabled: Number.isInteger(id) });
  const location = useLocation();
  const navigate = useNavigate();
  // お知らせは、保存でフォームを作り直しても消えないようにこの画面で持つ
  const [notice, setNotice] = useState<string | null>(() =>
    (location.state as { justCreated?: boolean } | null)?.justCreated ? "登録しました" : null,
  );
  // 登録直後の目印は一度読んだら消す（再読み込みでまた「登録しました」と出さない）
  useEffect(() => {
    if (location.state) navigate(location.pathname, { replace: true, state: null });
  }, [location, navigate]);

  if (masters.isPending || shop.isPending) return <p className="text-sm text-stone-500">読み込み中…</p>;
  if (shop.isError) {
    return (
      <div className="space-y-4">
        <Notice tone="error">{shop.error.message}</Notice>
        <Link to="/" className={buttonClass.secondary}>
          一覧へ戻る
        </Link>
      </div>
    );
  }
  if (masters.isError) return <Notice tone="error">{masters.error.message}</Notice>;
  // 保存や再読み込みで更新日時が変わったら、フォームをその内容で作り直す
  return <ShopEditor key={shop.data.updatedAt} shop={shop.data} masters={masters.data} notice={notice} onNotice={setNotice} />;
}

type EditorProps = {
  shop: ShopDetail | null;
  masters: Masters;
  /** 保存後のお知らせ（編集画面では、フォームを作り直しても消えないよう呼び出し側で持つ） */
  notice?: string | null;
  onNotice?: (notice: string | null) => void;
};

function ShopEditor({ shop, masters, notice = null, onNotice }: EditorProps) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [form, setForm] = useState<ShopFormState>(() => (shop ? formFromShop(shop) : emptyShopForm()));
  const [errors, setErrors] = useState<FieldErrors>({});
  const [localNotice, setLocalNotice] = useState<string | null>(null);
  const message = onNotice ? notice : localNotice;
  const setMessage = onNotice ?? setLocalNotice;
  const [conflict, setConflict] = useState(false);

  const handleError = (e: Error) => {
    setMessage(null);
    if (e instanceof ApiError && e.isConflict) {
      setConflict(true);
    } else if (e instanceof ApiError) {
      setErrors(e.fieldErrors);
    }
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const save = useMutation({
    mutationFn: (f: ShopFormState) => (shop ? updateShop(shop.id, toShopUpdateInput(f, shop.updatedAt)) : createShop(toShopInput(f))),
    onSuccess: (saved) => {
      void queryClient.invalidateQueries({ queryKey: shopsQueryKey });
      // 上部の「登録しました」「保存しました」が見えるようにする
      window.scrollTo({ top: 0, behavior: "smooth" });
      if (shop) {
        setMessage("保存しました");
        // 更新日時が変わるので、ShopEditPage がこの内容でフォームを作り直す
        queryClient.setQueryData(shopQueryKey(saved.id), saved);
      } else {
        queryClient.setQueryData(shopQueryKey(saved.id), saved);
        navigate(`/shops/${saved.id}`, { replace: true, state: { justCreated: true } });
      }
    },
    onError: handleError,
  });

  const remove = useMutation({
    mutationFn: () => deleteShop(shop!.id),
    onSuccess: () => {
      queryClient.removeQueries({ queryKey: shopQueryKey(shop!.id) });
      void queryClient.invalidateQueries({ queryKey: shopsQueryKey });
      navigate("/", { replace: true, state: { deletedName: shop!.name } });
    },
    onError: handleError,
  });

  const reload = async () => {
    if (!shop) return;
    setConflict(false);
    await queryClient.invalidateQueries({ queryKey: shopQueryKey(shop.id) });
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    setMessage(null);
    // API と同じ共有スキーマで先に検証し、誤りは送信せずに伝える
    const clientErrors = validateShopForm(form);
    if (clientErrors) {
      setErrors(clientErrors);
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    setErrors({});
    save.mutate(form);
  };

  const onDelete = () => {
    if (!shop) return;
    if (window.confirm(`「${shop.name}」を削除しますか？\nおすすめメニューも一緒に削除され、元に戻せません。`)) remove.mutate();
  };

  const errorCount = Object.keys(errors).length;
  const otherErrors = Object.entries(errors).filter(([key]) => !FIELDS_WITH_INPUT.some((f) => key === f || key.startsWith(`${f}.`)));
  const busy = save.isPending || remove.isPending;

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-5 pb-28">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <Link to="/" className="text-sm text-stone-500 hover:underline">
            ← 店舗一覧
          </Link>
          <h1 className="mt-1 flex items-center gap-2 text-xl font-bold text-stone-800">
            {shop ? (
              <>
                <StatusBadge status={shop.status} />
                <span className="truncate">{shop.name}</span>
              </>
            ) : (
              "店舗の新規登録"
            )}
          </h1>
          {shop && (
            <p className="mt-1 text-xs text-stone-500">
              更新: {formatDateTime(shop.updatedAt)}
              {shop.firstPublishedAt && `　初公開: ${formatDateTime(shop.firstPublishedAt)}`}
            </p>
          )}
        </div>
        {shop && (
          <button type="button" className={buttonClass.danger} onClick={onDelete} disabled={busy}>
            削除
          </button>
        )}
      </div>

      {message && <Notice tone="success">{message}</Notice>}
      {conflict && (
        <Notice tone="warning">
          <p>ほかの画面で更新されています。保存していない変更は失われますが、最新の内容を読み込んでから編集し直してください。</p>
          <button type="button" className={`${buttonClass.secondary} mt-2`} onClick={reload}>
            最新の内容を読み込む
          </button>
        </Notice>
      )}
      {(save.isError || remove.isError) && !conflict && errorCount === 0 && (
        <Notice tone="error">{(save.error ?? remove.error)?.message}</Notice>
      )}
      {errorCount > 0 && (
        <Notice tone="error">
          <p>入力内容を確認してください（{errorCount} 件）</p>
          {otherErrors.length > 0 && (
            <ul className="mt-1 list-disc pl-5">
              {otherErrors.map(([key, messages]) => (
                <li key={key}>
                  {OTHER_FIELD_LABELS[key] ?? key}: {messages.join(" / ")}
                </li>
              ))}
            </ul>
          )}
        </Notice>
      )}

      <ShopForm form={form} onChange={setForm} errors={errors} masters={masters} disabled={busy} />

      <div className="fixed inset-x-0 bottom-0 z-10 border-t border-stone-200 bg-white/95 px-4 py-3 backdrop-blur">
        <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2" role="radiogroup" aria-label="公開の設定">
            {SHOP_STATUSES.map((s) => (
              <label key={s} className="inline-flex items-center gap-1.5 text-sm">
                <input
                  type="radio"
                  name="status"
                  className="accent-brand-600"
                  checked={form.status === s}
                  onChange={() => setForm((f) => ({ ...f, status: s }))}
                  disabled={busy}
                />
                {SHOP_STATUS_LABELS[s]}
              </label>
            ))}
            {errorsFor(errors, "status").length > 0 && <span className="text-sm text-red-700">{errorsFor(errors, "status").join(" / ")}</span>}
          </div>
          <button type="submit" className={buttonClass.primary} disabled={busy}>
            {save.isPending ? "保存中…" : form.status === "published" ? "公開して保存" : "下書きとして保存"}
          </button>
        </div>
      </div>
    </form>
  );
}
