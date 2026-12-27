import type { ReactNode } from "react";
import { Link } from "react-router";

/**
 * 地域・ジャンル選びの選択肢。まだお店のない項目は押せなくし、薄く表示する（押しても 0 件の画面になるだけなので）。
 * 和モダンのデザインで、地域は罫線で区切った一覧（ChoiceList / ChoiceRow）、ジャンルは枠付きの札（ChoiceGrid / ChoiceTile）。
 */
const countLabel = (count: number | undefined) => (count === undefined ? null : count === 0 ? "まだありません" : `${count} 件`);

const Chevron = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M9 6l6 6-6 6" />
  </svg>
);

/** 罫線で区切った一覧の 1 行（地域用） */
export function ChoiceRow({ to, label, count }: { to: string; label: string; count?: number }) {
  const base = "flex min-h-15 items-center justify-between gap-3 border-b border-sumi px-1";
  if (count === 0) {
    return (
      <span aria-disabled="true" className={`${base} text-sumi-mute`}>
        <span className="text-lg font-bold">{label}</span>
        <span className="text-xs">{countLabel(count)}</span>
      </span>
    );
  }
  return (
    <Link to={to} className={`${base} text-sumi hover:bg-washi-light focus-visible:bg-washi-light focus-visible:outline-none`}>
      <span className="text-lg font-bold">{label}</span>
      <span className="flex items-center gap-2.5 text-xs text-sumi-mute">
        {countLabel(count)}
        <Chevron />
      </span>
    </Link>
  );
}

export function ChoiceList({ label, children }: { label: string; children: ReactNode }) {
  return (
    <nav aria-label={label} className="flex flex-col border-t border-sumi">
      {children}
    </nav>
  );
}

/** 枠付きの札（ジャンル用）。絵文字と名前と件数 */
export function ChoiceTile({ to, icon, label, count }: { to: string; icon?: string; label: string; count?: number }) {
  const empty = count === 0;
  const body = (
    <>
      {icon && (
        <span className={`text-3xl leading-none ${empty ? "opacity-50 grayscale" : ""}`} aria-hidden="true">
          {icon}
        </span>
      )}
      <span className="font-mincho text-base font-black leading-snug">{label}</span>
      {count !== undefined && <span className={`text-xs ${empty ? "" : "text-sumi-mute"}`}>{countLabel(count)}</span>}
    </>
  );
  const base = "flex min-h-26 flex-col items-center justify-center gap-1.5 rounded-md p-3 text-center transition";
  if (empty) {
    return (
      <span aria-disabled="true" className={`${base} border border-dashed border-[#8a7f73] text-sumi-mute`}>
        {body}
      </span>
    );
  }
  return (
    <Link
      to={to}
      className={`${base} border border-sumi bg-washi-light text-sumi hover:border-shu hover:text-shu focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-shu`}
    >
      {body}
    </Link>
  );
}

/** 札を並べる枠（スマホで 2 列、広い画面で 3 列） */
export function ChoiceGrid({ label, children }: { label: string; children: ReactNode }) {
  return (
    <nav aria-label={label} className="grid grid-cols-2 gap-3 sm:grid-cols-3">
      {children}
    </nav>
  );
}
