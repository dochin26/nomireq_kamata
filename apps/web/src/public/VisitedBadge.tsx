/** 管理人訪問済 / 気になる（未訪問）のバッジ。訪問日は公開しないので、日付は出さない */
export function VisitedBadge({ visited }: { visited: boolean }) {
  return visited ? (
    <span className="rounded-full bg-emerald-600 px-2 py-0.5 font-bold text-white">✓ 管理人訪問済</span>
  ) : (
    <span className="rounded-full bg-white px-2 py-0.5 font-medium text-stone-600 ring-1 ring-stone-300">気になる（未訪問）</span>
  );
}
