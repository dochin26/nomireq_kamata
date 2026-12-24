import type { FieldErrors } from "@kamata/shared";
import type { ReactNode } from "react";

export const inputClass =
  "block w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-base outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/30 disabled:bg-stone-100 aria-[invalid=true]:border-red-500";

export const buttonClass = {
  primary:
    "rounded-lg bg-brand-600 px-4 py-2.5 font-bold text-white transition hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-50",
  secondary:
    "rounded-lg border border-stone-300 bg-white px-4 py-2.5 font-medium text-stone-700 transition hover:bg-stone-100 disabled:cursor-not-allowed disabled:opacity-50",
  danger:
    "rounded-lg border border-red-300 bg-white px-4 py-2.5 font-medium text-red-700 transition hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50",
  small:
    "rounded-md border border-stone-300 bg-white px-2 py-1 text-sm text-stone-700 hover:bg-stone-100 disabled:cursor-not-allowed disabled:opacity-40",
} as const;

/**
 * 項目のエラー。配列の項目（例: "genreIds"）は、要素ごとのエラー（"genreIds.0"）もまとめて出す。
 */
export function errorsFor(errors: FieldErrors, key: string): string[] {
  return Object.entries(errors)
    .filter(([k]) => k === key || k.startsWith(`${key}.`))
    .flatMap(([, messages]) => messages);
}

export function FieldErrorText({ messages, id }: { messages: string[]; id?: string }) {
  if (messages.length === 0) return null;
  return (
    <ul id={id} className="mt-1 space-y-0.5 text-sm text-red-700">
      {messages.map((m) => (
        <li key={m}>{m}</li>
      ))}
    </ul>
  );
}

type FieldProps = {
  label: string;
  htmlFor?: string;
  /** 「必須」「公開時に必須」などの目印 */
  badge?: string;
  hint?: ReactNode;
  errors?: string[];
  children: ReactNode;
};

export function Field({ label, htmlFor, badge, hint, errors = [], children }: FieldProps) {
  const LabelTag = htmlFor ? "label" : "p";
  return (
    <div className="space-y-1.5">
      <LabelTag {...(htmlFor ? { htmlFor } : {})} className="flex items-center gap-2 text-sm font-medium text-stone-700">
        {label}
        {badge && <span className="rounded bg-stone-100 px-1.5 py-0.5 text-xs font-normal text-stone-500">{badge}</span>}
      </LabelTag>
      {children}
      {hint && <p className="text-xs text-stone-500">{hint}</p>}
      <FieldErrorText messages={errors} />
    </div>
  );
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-5 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-stone-200">
      <h2 className="text-base font-bold text-stone-800">{title}</h2>
      {children}
    </section>
  );
}

type Tone = "info" | "success" | "error" | "warning";
const toneClass: Record<Tone, string> = {
  info: "bg-sky-50 text-sky-800 ring-sky-200",
  success: "bg-emerald-50 text-emerald-800 ring-emerald-200",
  error: "bg-red-50 text-red-800 ring-red-200",
  warning: "bg-amber-50 text-amber-900 ring-amber-200",
};

export function Notice({ tone, children }: { tone: Tone; children: ReactNode }) {
  return (
    <div role={tone === "error" || tone === "warning" ? "alert" : "status"} className={`rounded-lg px-4 py-3 text-sm ring-1 ${toneClass[tone]}`}>
      {children}
    </div>
  );
}

const dateTimeFormat = new Intl.DateTimeFormat("ja-JP", {
  timeZone: "Asia/Tokyo",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});

/** 日時を東京の時刻で表示する（例: 2026/12/24 19:05） */
export function formatDateTime(iso: string): string {
  return dateTimeFormat.format(new Date(iso));
}
