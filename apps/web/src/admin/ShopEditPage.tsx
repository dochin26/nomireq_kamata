import { type FieldErrors, SHOP_INPUT_KEYS, SHOP_STATUS_LABELS, SHOP_STATUSES } from "@kamata/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { Link, useBlocker, useHref, useLocation, useNavigate, useParams } from "react-router";
import { ApiError, createShop, deleteShop, fetchMasters, fetchShop, type Masters, type ShopDetail, updateShop } from "./api";
import { ShopForm } from "./ShopForm";
import { ShopImages, ShopImagesPlaceholder } from "./ShopImages";
import { queryKeys } from "./query-keys";
import { StatusBadge } from "./ShopListPage";
import {
  draftTextSummary,
  emptyShopForm,
  formFromShop,
  isFormDirty,
  type ShopFormState,
  toShopInput,
  toShopUpdateInput,
  validateShopForm,
} from "./shop-form";
import { buttonClass, errorsFor, formatDateTime, Notice } from "./ui";

const mastersQueryKey = queryKeys.masters;
const shopQueryKey = queryKeys.shop;
const shopsQueryKey = queryKeys.shops;

/** 画面に入力欄がない項目（#8・#12 で入力欄を作る）。これらのエラーは上部の帯にまとめて出す */
const FIELDS_WITHOUT_INPUT: readonly string[] = ["googlePlaceId", "visitedOn"];
/** 入力欄がある項目。共有スキーマの項目名から作るので、項目を足しても直し忘れない */
const FIELDS_WITH_INPUT = SHOP_INPUT_KEYS.filter((key) => !FIELDS_WITHOUT_INPUT.includes(key));
const OTHER_FIELD_LABELS: Record<string, string> = {
  googlePlaceId: "Google の場所",
  visitedOn: "訪問日",
  expectedUpdatedAt: "更新日時",
};
const LEAVE_CONFIRM = "保存していない変更があります。このページを離れますか？";

function NotFound() {
  return (
    <div className="space-y-4">
      <Notice tone="error">店舗が見つかりません</Notice>
      <Link to="/" className={buttonClass.secondary}>
        一覧へ戻る
      </Link>
    </div>
  );
}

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
  // 数値でない ID（打ち間違いなど）は取得しない。取得しないクエリは isPending のままなので、先に見つからない扱いにする
  const validId = Number.isInteger(id) && id > 0;
  const masters = useQuery({ queryKey: mastersQueryKey, queryFn: fetchMasters });
  const shop = useQuery({ queryKey: shopQueryKey(id), queryFn: () => fetchShop(id), enabled: validId });
  const location = useLocation();
  const navigate = useNavigate();
  // お知らせは、保存でフォームを作り直しても消えないようにこの画面で持つ
  const [notice, setNotice] = useState<string | null>(() =>
    (location.state as { justCreated?: boolean } | null)?.justCreated ? "登録しました" : null,
  );
  // 「最新の内容を読み込む」前の入力内容。フォームを作り直しても消えないようにこの画面で持つ
  const [discardedDraft, setDiscardedDraft] = useState<string | null>(null);
  // 登録直後の目印は一度読んだら消す（再読み込みでまた「登録しました」と出さない）
  useEffect(() => {
    if (location.state) navigate(location.pathname, { replace: true, state: null });
  }, [location, navigate]);

  if (!validId) return <NotFound />;
  if (masters.isPending || shop.isPending) return <p className="text-sm text-stone-500">読み込み中…</p>;
  if (shop.isError) {
    if (shop.error instanceof ApiError && shop.error.status === 404) return <NotFound />;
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
  return (
    <div className="space-y-5">
      {discardedDraft && (
        <Notice tone="info">
          <p>読み込む前に入力していた内容です。必要な部分をコピーして使ってください。</p>
          <textarea readOnly rows={8} value={discardedDraft} className="mt-2 block w-full rounded-lg border border-sky-200 bg-white p-2 text-sm text-stone-800" aria-label="読み込む前に入力していた内容" />
          <button type="button" className={`${buttonClass.small} mt-2`} onClick={() => setDiscardedDraft(null)}>
            閉じる
          </button>
        </Notice>
      )}
      {/* 保存や再読み込みで更新日時が変わったら、フォームをその内容で作り直す */}
      <ShopEditor
        key={shop.data.updatedAt}
        shop={shop.data}
        masters={masters.data}
        notice={notice}
        onNotice={setNotice}
        onDiscardDraft={setDiscardedDraft}
      />
    </div>
  );
}

type EditorProps = {
  shop: ShopDetail | null;
  masters: Masters;
  /** 保存後のお知らせ（編集画面では、フォームを作り直しても消えないよう呼び出し側で持つ） */
  notice?: string | null;
  onNotice?: (notice: string | null) => void;
  /** 「最新の内容を読み込む」で捨てる入力内容（文章の項目）を呼び出し側に渡す */
  onDiscardDraft?: (draft: string | null) => void;
};

function ShopEditor({ shop, masters, notice = null, onNotice, onDiscardDraft }: EditorProps) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const loginHref = useHref("/login");
  const [initial] = useState<ShopFormState>(() => (shop ? formFromShop(shop) : emptyShopForm()));
  const [form, setForm] = useState<ShopFormState>(initial);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [sessionExpired, setSessionExpired] = useState(false);
  const dirty = isFormDirty(form, initial);
  // 登録後・削除後の画面移動は、離れるときの確認を出さない
  const allowLeave = useRef(false);

  // 入力に変更があるとき、画面内の移動（一覧へ戻る・ログアウトなど）の前に確かめる
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      dirty && !allowLeave.current && currentLocation.pathname !== nextLocation.pathname,
  );
  useEffect(() => {
    if (blocker.state !== "blocked") return;
    if (window.confirm(LEAVE_CONFIRM)) blocker.proceed();
    else blocker.reset();
  }, [blocker]);
  // ブラウザを閉じる・再読み込みする前にも確かめる
  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);
  const [localNotice, setLocalNotice] = useState<string | null>(null);
  const message = onNotice ? notice : localNotice;
  const setMessage = onNotice ?? setLocalNotice;
  const [conflict, setConflict] = useState(false);

  const handleError = (e: Error) => {
    setMessage(null);
    if (e instanceof ApiError && e.isUnauthorized) {
      // ログイン画面へ移すと入力中の内容が消えるので、別のタブでログインしてもらう
      setSessionExpired(true);
    } else if (e instanceof ApiError && e.isConflict) {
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
        allowLeave.current = true;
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
      allowLeave.current = true;
      navigate("/", { replace: true, state: { deletedName: shop!.name } });
    },
    onError: handleError,
  });

  const reload = async () => {
    if (!shop) return;
    setConflict(false);
    // 書き直すのが大変な文章の項目は、読み込んだ後もコピーできるように残す
    onDiscardDraft?.(dirty ? draftTextSummary(form) || null : null);
    await queryClient.invalidateQueries({ queryKey: shopQueryKey(shop.id) });
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    setMessage(null);
    setSessionExpired(false);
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
      {sessionExpired && (
        <Notice tone="warning">
          <p>ログインの有効期限が切れました。入力中の内容はこのまま残るので、別のタブでログインしてから、もう一度保存してください。</p>
          <a href={loginHref} target="_blank" rel="noopener" className={`${buttonClass.secondary} mt-2 inline-block`}>
            ログイン画面を新しいタブで開く
          </a>
        </Notice>
      )}
      {(save.isError || remove.isError) && !conflict && !sessionExpired && errorCount === 0 && (
        <Notice tone="error">{(save.error ?? remove.error)?.message}</Notice>
      )}
      {errorCount > 0 && (
        <Notice tone="error">
          <p>入力内容を確認してください（{errorCount} 件）</p>
          {otherErrors.length > 0 && (
            <ul className="mt-1 list-disc pl-5">
              {otherErrors.map(([key, messages]) => (
                <li key={key}>
                  {OTHER_FIELD_LABELS[key] ?? "その他の項目"}: {messages.join(" / ")}
                </li>
              ))}
            </ul>
          )}
        </Notice>
      )}

      {/* 写真は店舗の保存とは別にすぐ反映する。新規登録では店舗を保存してから追加する */}
      {shop ? <ShopImages shop={shop} /> : <ShopImagesPlaceholder />}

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
