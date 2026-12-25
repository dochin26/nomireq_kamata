import { EMPTY_PUBLIC_SEARCH, PUBLIC_SEARCH_LIMITS, toPublicSearchParams } from "@kamata/shared";
import { useState } from "react";
import { useNavigate } from "react-router";

/** キーワードだけの検索欄（トップ用）。送ると検索結果（/shops?q=…）へ移る。空なら条件なしの一覧へ */
export function KeywordSearch() {
  const navigate = useNavigate();
  const [q, setQ] = useState("");
  return (
    <form
      role="search"
      className="flex gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        const query = toPublicSearchParams({ ...EMPTY_PUBLIC_SEARCH, q }).toString();
        navigate(query ? `/shops?${query}` : "/shops");
      }}
    >
      <input
        type="search"
        aria-label="キーワード"
        value={q}
        maxLength={PUBLIC_SEARCH_LIMITS.keyword}
        onChange={(e) => setQ(e.target.value)}
        placeholder="店名・料理・メニューで探す"
        className="min-w-0 flex-1 rounded-xl border border-stone-300 bg-white px-4 py-3 text-base focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-100"
      />
      <button type="submit" className="shrink-0 rounded-xl bg-brand-600 px-5 py-3 font-bold text-white hover:bg-brand-700">
        検索
      </button>
    </form>
  );
}
