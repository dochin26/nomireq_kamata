/** 管理人訪問済 / 気になる（未訪問）のバッジ。訪問日は公開しないので、日付は出さない */
export function VisitedBadge({ visited }: { visited: boolean }) {
  return visited ? (
    <span className="rounded-sm bg-shu px-2.5 py-0.5 font-bold text-white">✓ 管理人訪問済</span>
  ) : (
    <span className="rounded-sm border border-dashed border-sumi px-2.5 py-0.5 text-sumi">気になる（未訪問）</span>
  );
}

/** エリア・ジャンルの札（墨の細い枠） */
export function TagLabel({ children }: { children: string }) {
  return <span className="rounded-sm border border-sumi px-2.5 py-0.5 text-sumi">{children}</span>;
}
