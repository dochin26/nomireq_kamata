import { useEffect, useId, useRef, useState } from "react";
import { Link } from "react-router";
import { ApiError, fetchPlace, type PlaceDetail, type PlaceSuggestion, searchPlaces } from "./api";

const MIN_LENGTH = 2;
const DEBOUNCE_MS = 400;

/**
 * 店名の入力から Google の場所の候補を出し、選ぶと onSelect に場所の詳細を渡す
 * （保存するのは場所の ID だけ。住所・緯度経度は Google の利用規約により保存せず、地図の参考にだけ使う）。
 * 入力が止まってから問い合わせる（打つたびに問い合わせると料金がかさむため）。
 * 候補の表示から詳細の取得までは同じ session（1 回の検索）にまとめる。
 */
export function PlaceSuggest({
  query,
  active,
  currentShopId,
  onSelect,
  onClose,
}: {
  /** 店名の入力欄の値 */
  query: string;
  /** 店名を打っている間だけ true（開いた直後の値では問い合わせない） */
  active: boolean;
  /** 編集中の店舗（自分自身は「登録済み」にしない） */
  currentShopId: number | null;
  onSelect: (place: PlaceDetail) => void;
  onClose: () => void;
}) {
  const listId = useId();
  const session = useRef<string>(crypto.randomUUID());
  const [suggestions, setSuggestions] = useState<PlaceSuggestion[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const q = query.trim();
    if (!active || q.length < MIN_LENGTH) {
      setSuggestions(null);
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        setSuggestions(await searchPlaces(q, session.current, controller.signal));
        setError(null);
      } catch (e) {
        if (controller.signal.aborted) return;
        setSuggestions(null);
        setError(e instanceof ApiError ? e.message : "候補を取得できませんでした");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, active]);

  if (!active) return null;
  if (error) return <p className="mt-1 text-xs text-amber-700">{error}</p>;
  if (loading && !suggestions) return <p className="mt-1 text-xs text-stone-500">Google の候補を探しています…</p>;
  if (!suggestions) return null;

  return (
    <div className="mt-1 rounded-lg border border-stone-200 bg-white shadow-sm">
      <div className="flex items-center justify-between px-3 py-1.5 text-xs text-stone-500">
        <span>Google の候補（選ぶと Google の場所と連携します）</span>
        <button type="button" className="underline-offset-2 hover:underline" onClick={onClose}>
          閉じる
        </button>
      </div>
      {suggestions.length === 0 ? (
        <p className="px-3 pb-2 text-sm text-stone-500">候補が見つかりませんでした。住所などを手で入力してください。</p>
      ) : (
        <ul id={listId} className="divide-y divide-stone-100" aria-label="Google の場所の候補">
          {suggestions.map((s) => {
            const registeredElsewhere = s.registeredShopId !== null && s.registeredShopId !== currentShopId;
            return (
              <li key={s.placeId}>
                {registeredElsewhere ? (
                  // 同じ場所は 1 店舗だけなので、ほかの店舗で登録済みの場所は選べない
                  <div className="px-3 py-2 text-sm text-stone-400">
                    <span className="font-medium">{s.name}</span>
                    <span className="ml-2 text-xs">{s.address}</span>
                    <Link to={`/shops/${s.registeredShopId}`} className="ml-2 text-xs text-brand-700 underline">
                      登録済み
                    </Link>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="block w-full px-3 py-2 text-left text-sm hover:bg-brand-50 focus-visible:bg-brand-50 focus-visible:outline-none"
                    onClick={async () => {
                      try {
                        const place = await fetchPlace(s.placeId, session.current);
                        session.current = crypto.randomUUID(); // 詳細を取ったら 1 回の検索はおしまい
                        onSelect(place);
                      } catch (e) {
                        setError(e instanceof ApiError ? e.message : "場所の詳細を取得できませんでした");
                      }
                    }}
                  >
                    <span className="font-medium text-stone-800">{s.name}</span>
                    <span className="ml-2 text-xs text-stone-500">{s.address}</span>
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
