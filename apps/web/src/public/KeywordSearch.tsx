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
      className="flex overflow-hidden rounded-md border-2 border-sumi bg-washi-light focus-within:ring-2 focus-within:ring-shu focus-within:ring-offset-2 focus-within:ring-offset-washi"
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
        placeholder="店名・料理・メニュー"
        className="h-12 min-w-0 flex-1 bg-transparent px-4 text-base text-sumi placeholder:text-sumi-mute focus:outline-none"
      />
      <button type="submit" className="shrink-0 border-l-2 border-sumi bg-sumi px-5 font-bold text-washi hover:bg-shu">
        検索
      </button>
    </form>
  );
}
