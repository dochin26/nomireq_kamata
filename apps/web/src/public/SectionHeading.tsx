import type { ReactNode } from "react";

/** 見出し（明朝・朱の丸）。和モダンのデザインの節の見出し */
export function SectionHeading({ id, children, level = 2 }: { id?: string; children: ReactNode; level?: 1 | 2 }) {
  const Tag = level === 1 ? "h1" : "h2";
  return (
    <Tag id={id} className="flex items-center gap-2.5 font-mincho text-xl font-black text-sumi">
      <span className="inline-block size-2.5 shrink-0 rounded-full bg-shu" aria-hidden="true" />
      {children}
    </Tag>
  );
}
