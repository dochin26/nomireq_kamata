/** 公開サイトの表示用の文言（画面から切り離してテストする） */
import { BUDGET_RANGE_LABELS, KARAOKE_MODEL_LABELS, PAYMENT_METHOD_LABELS, type PaymentMethod, SEAT_TYPE_LABELS } from "@kamata/shared";
import type { PublicShopSummary } from "./api";

/** カラオケの表示。「あり」なら機種を並べ、機種不明なら「機種不明」とする */
export function karaokeLabel(shop: Pick<PublicShopSummary, "hasKaraoke" | "karaokeModels">): string {
  if (!shop.hasKaraoke) return "カラオケなし";
  return `カラオケ ${shop.karaokeModels.map((m) => KARAOKE_MODEL_LABELS[m]).join("・")}`;
}

/** 店舗詳細のカラオケの欄（「あり（DAM・JOYSOUND）」「あり（機種不明）」「なし」） */
export function karaokeDetailLabel(shop: Pick<PublicShopSummary, "hasKaraoke" | "karaokeModels">): string {
  if (!shop.hasKaraoke) return "なし";
  return `あり（${shop.karaokeModels.map((m) => KARAOKE_MODEL_LABELS[m]).join("・")}）`;
}

/** 予算の表示（夜を先に。どちらもなければ null） */
export function budgetLabel(shop: Pick<PublicShopSummary, "budgetLunch" | "budgetDinner">): string | null {
  const parts = [
    shop.budgetDinner && `夜 ${BUDGET_RANGE_LABELS[shop.budgetDinner]}`,
    shop.budgetLunch && `昼 ${BUDGET_RANGE_LABELS[shop.budgetLunch]}`,
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(" / ") : null;
}

/** 席タイプの表示（なければ null） */
export function seatLabel(shop: Pick<PublicShopSummary, "seatTypes">): string | null {
  return shop.seatTypes.length > 0 ? shop.seatTypes.map((s) => SEAT_TYPE_LABELS[s]).join("・") : null;
}

/** メニューの価格（税込。なければ null） */
export function priceLabel(price: number | null): string | null {
  return price === null ? null : `${price.toLocaleString("ja-JP")}円`;
}

/**
 * 決済方法の表示（「現金・クレジット・PayPay」。なければ null）。
 * 現金だけのお店は「現金のみ」にする（「現金も使える」ではなく「カードや PayPay は使えない」と分かるように）
 */
export function paymentLabel(shop: { paymentMethods: readonly PaymentMethod[] }): string | null {
  const methods = shop.paymentMethods;
  if (methods.length === 0) return null;
  if (methods.length === 1 && methods[0] === "cash") return `${PAYMENT_METHOD_LABELS.cash}のみ`;
  return methods.map((m) => PAYMENT_METHOD_LABELS[m]).join("・");
}
