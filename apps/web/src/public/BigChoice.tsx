import type { ReactNode } from "react";
import { Link } from "react-router";

/**
 * 大きな選択ボタン（地域・ジャンル選び用）。まだお店のない項目は押せなくし、薄く表示する
 * （押しても 0 件の画面になるだけなので）。
 */
export function BigChoice({ to, icon, label, count }: { to: string; icon?: string; label: string; count?: number }) {
  const empty = count === 0;
  const body = (
    <>
      {icon && (
        <span className="text-3xl leading-none" aria-hidden="true">
          {icon}
        </span>
      )}
      <span className="text-base font-bold leading-snug">{label}</span>
      {count !== undefined && <span className={`text-xs ${empty ? "" : "text-stone-500"}`}>{empty ? "まだありません" : `${count} 件`}</span>}
    </>
  );
  const base = "flex min-h-24 flex-col items-center justify-center gap-1.5 rounded-2xl p-3 text-center ring-1 transition";
  if (empty) {
    return (
      <span aria-disabled="true" className={`${base} bg-stone-50 text-stone-400 ring-stone-200`}>
        {body}
      </span>
    );
  }
  return (
    <Link
      to={to}
      className={`${base} bg-white text-stone-800 shadow-sm ring-stone-200 hover:bg-brand-50 hover:ring-brand-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500`}
    >
      {body}
    </Link>
  );
}

/** 大きな選択ボタンを並べる枠（スマホで 2 列、広い画面で 3 列） */
export function BigChoiceGrid({ label, children }: { label: string; children: ReactNode }) {
  return (
    <nav aria-label={label} className="grid grid-cols-2 gap-3 sm:grid-cols-3">
      {children}
    </nav>
  );
}
