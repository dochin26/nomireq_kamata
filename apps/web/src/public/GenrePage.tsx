import { EMPTY_PUBLIC_SEARCH, toPublicSearchParams } from "@kamata/shared";
import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router";
import { fetchAreaGenres, fetchPublicMasters } from "./api";
import { resolveArea } from "./area";
import { ChoiceGrid, ChoiceTile } from "./BigChoice";
import { genreIcon } from "./genre-icons";

/**
 * ジャンル選び（/genres?area=…。area がなければすべての地域）。
 * ジャンルを押すと、その地域・ジャンルの検索結果（/shops?…）へ進む。
 */
export function GenrePage() {
  const [params] = useSearchParams();
  const masters = useQuery({ queryKey: ["public", "masters"], queryFn: fetchPublicMasters });
  // 存在しない地域の URL（打ち間違い・古いリンク）は、すべての地域として扱う
  const { selected, unknown } = resolveArea(masters.data?.areas, params.get("area"));
  const area = selected?.slug ?? null;

  // 存在しない地域は URL から外す（検索結果の画面と同じく、お知らせは履歴の state で引き継ぐ）
  const navigate = useNavigate();
  const location = useLocation();
  useEffect(() => {
    if (unknown) navigate({ search: "" }, { replace: true, state: { dropped: true } });
  }, [unknown, navigate]);
  const showUnknown = unknown || (location.state as { dropped?: boolean } | null)?.dropped === true;

  // 地域を選んでいれば、その地域のお店の数で出す
  const areaGenres = useQuery({
    queryKey: ["public", "area-genres", area],
    queryFn: () => fetchAreaGenres(area!),
    enabled: area !== null,
  });
  const genres = area === null ? masters.data?.genres : (areaGenres.data ?? undefined);
  const pending = masters.isPending || (area !== null && areaGenres.isPending);
  const error = masters.error ?? areaGenres.error;
  const total = area === null ? masters.data?.areas.reduce((sum, a) => sum + a.shopCount, 0) : selected?.shopCount;
  const resultsUrl = (genre: string | null) => {
    const query = toPublicSearchParams({ ...EMPTY_PUBLIC_SEARCH, area, genres: genre ? [genre] : [] }).toString();
    return query ? `/shops?${query}` : "/shops";
  };

  return (
    <div className="space-y-6">
      <p className="text-sm">
        <Link to="/" className="text-shu underline underline-offset-4 hover:text-shu-dark">
          ← 地域を選び直す
        </Link>
      </p>
      <section className="space-y-4" aria-labelledby="genre-heading">
        <h1 id="genre-heading" className="font-mincho text-[32px] font-black leading-[1.3] text-sumi">
          {selected ? (
            <>
              {selected.name}で、
              <br />
              何食べよか。
            </>
          ) : (
            "何食べよか。"
          )}
        </h1>
        <p className="text-[15px] text-sumi-soft">ジャンルを選んでください。</p>
        {showUnknown && <p className="text-sm text-sumi-mute">指定の地域が見つからないため、すべての地域で探します。</p>}
        {pending && <p className="text-sm text-sumi-mute">読み込み中…</p>}
        {error && <p className="text-sm text-shu">{error.message}</p>}
        {!pending && genres && (
          <ChoiceGrid label="ジャンル">
            <ChoiceTile to={resultsUrl(null)} icon="✨" label="すべてのジャンル" count={total} />
            {genres.map((g) => (
              <ChoiceTile key={g.slug} to={resultsUrl(g.slug)} icon={genreIcon(g.slug)} label={g.name} count={g.shopCount} />
            ))}
          </ChoiceGrid>
        )}
      </section>
    </div>
  );
}
