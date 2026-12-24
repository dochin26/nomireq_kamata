/** TanStack Query のキー（画面をまたいで同じデータを指すので 1 か所にまとめる） */
export const queryKeys = {
  shops: ["admin", "shops"] as const,
  shop: (id: number) => ["admin", "shop", id] as const,
  /** エリア・ジャンル（店舗の選択肢と、エリア・ジャンルの管理画面の両方で使う） */
  masters: ["admin", "masters"] as const,
};
