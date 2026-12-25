import {
  EMPTY_PUBLIC_SEARCH,
  KARAOKE_MODEL_LABELS,
  KARAOKE_SEARCH_MODELS,
  PUBLIC_SEARCH_LIMITS,
  SEAT_TYPE_LABELS,
  SEAT_TYPES,
  toPublicSearchParams,
  type PublicSearch,
} from "@kamata/shared";
import { useState, type ReactNode } from "react";
import { useNavigate } from "react-router";
import type { PublicMasters } from "./api";

/**
 * 店舗の検索フォーム。送ると /shops?…（条件は URL のクエリ）へ移る。
 * initial が変わったとき（戻る・進む、別の条件の URL）は、呼び出し側で key を変えて作り直すこと。
 */
export function SearchForm({ masters, initial }: { masters: PublicMasters | undefined; initial: PublicSearch }) {
  const navigate = useNavigate();
  const [search, setSearch] = useState<PublicSearch>({ ...initial, page: 1 });
  const update = (patch: Partial<PublicSearch>) => setSearch((s) => ({ ...s, ...patch }));
  const toggle = <T,>(list: readonly T[], value: T) => (list.includes(value) ? list.filter((v) => v !== value) : [...list, value]);

  return (
    <form
      role="search"
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        const query = toPublicSearchParams({ ...search, page: 1 }).toString();
        navigate(query ? `/shops?${query}` : "/shops");
      }}
    >
      <label className="block space-y-1">
        <span className="text-sm font-bold text-sumi">キーワード</span>
        <input
          type="search"
          value={search.q}
          maxLength={PUBLIC_SEARCH_LIMITS.keyword}
          onChange={(e) => update({ q: e.target.value })}
          placeholder="店名・料理・メニューなど"
          className="h-12 w-full rounded-md border-2 border-sumi bg-washi-light px-3 text-base text-sumi placeholder:text-sumi-mute focus:outline-none focus:ring-2 focus:ring-shu focus:ring-offset-2 focus:ring-offset-washi-light"
        />
      </label>

      <label className="block space-y-1">
        <span className="text-sm font-bold text-sumi">エリア</span>
        <select
          value={search.area ?? ""}
          onChange={(e) => update({ area: e.target.value || null })}
          className="h-12 w-full rounded-md border-2 border-sumi bg-washi-light px-3 text-base text-sumi placeholder:text-sumi-mute focus:outline-none focus:ring-2 focus:ring-shu focus:ring-offset-2 focus:ring-offset-washi-light"
        >
          <option value="">すべて</option>
          {masters?.areas.map((a) => (
            <option key={a.slug} value={a.slug}>
              {a.shopCount > 0 ? `${a.name}（${a.shopCount}）` : a.name}
            </option>
          ))}
        </select>
      </label>

      <ChipGroup legend="ジャンル" hint="どれかに当てはまるお店">
        {masters?.genres.map((g) => (
          <Chip
            key={g.slug}
            label={g.name}
            checked={search.genres.includes(g.slug)}
            empty={g.shopCount === 0}
            onChange={() => update({ genres: toggle(search.genres, g.slug) })}
          />
        ))}
      </ChipGroup>

      <ChipGroup legend="席" hint="どれかに当てはまるお店">
        {SEAT_TYPES.map((s) => (
          <Chip key={s} label={SEAT_TYPE_LABELS[s]} checked={search.seats.includes(s)} onChange={() => update({ seats: toggle(search.seats, s) })} />
        ))}
      </ChipGroup>

      <ChipGroup legend="カラオケ" hint="機種は、どれかが置いてあるお店（機種不明のお店も含みます）">
        <Chip
          label="カラオケあり"
          checked={search.karaoke}
          // 「あり」を外したら機種も外す
          onChange={() => update(search.karaoke ? { karaoke: false, models: [] } : { karaoke: true })}
        />
        {KARAOKE_SEARCH_MODELS.map((m) => (
          <Chip
            key={m}
            label={KARAOKE_MODEL_LABELS[m]}
            checked={search.models.includes(m)}
            // 機種を選んだら「あり」も付ける
            onChange={() => {
              const models = toggle(search.models, m);
              update({ models, karaoke: search.karaoke || models.length > 0 });
            }}
          />
        ))}
      </ChipGroup>

      <ChipGroup legend="そのほか" hint="管理人が行ったことのあるお店">
        <Chip label="✓ 管理人訪問済のお店だけ" checked={search.visited} onChange={() => update({ visited: !search.visited })} />
      </ChipGroup>

      <div className="flex flex-wrap items-center gap-3 pt-1">
        <button type="submit" className="rounded-md bg-shu px-6 py-3 font-bold text-white hover:bg-shu-dark">
          この条件で探す
        </button>
        <button
          type="button"
          onClick={() => setSearch(EMPTY_PUBLIC_SEARCH)}
          className="px-1 py-3 text-sm text-sumi underline underline-offset-4 hover:text-shu"
        >
          条件をクリア
        </button>
      </div>
    </form>
  );
}

function ChipGroup({ legend, hint, children }: { legend: string; hint: string; children: ReactNode }) {
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-bold text-sumi">
        {legend}
        <span className="ml-2 text-xs font-normal text-sumi-mute">{hint}</span>
      </legend>
      <div className="flex flex-wrap gap-2">{children}</div>
    </fieldset>
  );
}

/** チェックボックスを札の見た目にしたもの（キーボードでも選べる） */
function Chip({ label, checked, empty = false, onChange }: { label: string; checked: boolean; empty?: boolean; onChange: () => void }) {
  const style = checked
    ? "border-shu bg-shu font-bold text-white"
    : empty
      ? "border-dashed border-[#8a7f73] text-sumi-mute"
      : "border-sumi bg-washi-light text-sumi hover:border-shu hover:text-shu";
  return (
    <label
      title={empty ? "まだ紹介しているお店はありません" : undefined}
      className={`cursor-pointer rounded-sm border px-3 py-2 text-sm transition has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-shu has-[:focus-visible]:ring-offset-1 ${style}`}
    >
      <input type="checkbox" checked={checked} onChange={onChange} className="sr-only" />
      {label}
    </label>
  );
}
