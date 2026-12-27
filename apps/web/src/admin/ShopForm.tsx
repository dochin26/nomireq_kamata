import {
  BUDGET_RANGE_LABELS,
  BUDGET_RANGES,
  type BudgetRange,
  type FieldErrors,
  KARAOKE_MODEL_LABELS,
  KARAOKE_MODELS,
  PAYMENT_METHOD_LABELS,
  PAYMENT_METHODS,
  SEAT_TYPE_LABELS,
  SEAT_TYPES,
  SHOP_LIMITS,
  todayInTokyo,
} from "@kamata/shared";
import { type ChangeEvent, useState } from "react";
import { ApiError, geocodeAddress, type Masters } from "./api";
import { geolocationErrorMessage, roundCoordinate } from "./location";
import { GoogleLocationMap, type ReferencePosition } from "./GoogleLocationMap";
import { PlaceSuggest } from "./PlaceSuggest";
import {
  moveMenu,
  newMenuRow,
  numberFromInput,
  selectableItems,
  setHasKaraoke,
  type ShopFormState,
  toggleInList,
  toggleKaraokeModel,
} from "./shop-form";
import { buttonClass, errorsFor, Field, FieldErrorText, inputClass, Section } from "./ui";

const PUBLISH_REQUIRED = "公開時に必須";

type Props = {
  /** 編集中の店舗の ID（新規登録では null） */
  shopId: number | null;
  form: ShopFormState;
  onChange: (update: (form: ShopFormState) => ShopFormState) => void;
  errors: FieldErrors;
  masters: Masters;
  disabled: boolean;
};

/** 店舗の入力欄（値の保持・送信は呼び出し側） */
export function ShopForm({ form, onChange, errors, masters, disabled, shopId }: Props) {
  // 店名を打っている間だけ Google の候補を出す（開いた直後の店名では問い合わせない）
  const [suggesting, setSuggesting] = useState(false);
  const [locating, setLocating] = useState<"address" | "current" | null>(null);
  const [locationMessage, setLocationMessage] = useState<string | null>(null);
  // Google の情報（候補・住所から求めた位置）。Google の利用規約により保存しないので、地図の参考の印と文言にだけ使う
  const [reference, setReference] = useState<(ReferencePosition & { address?: string }) | null>(null);
  const setPosition = (p: { latitude: number; longitude: number }) => onChange((f) => ({ ...f, latitude: p.latitude, longitude: p.longitude }));

  async function locateFromAddress() {
    setLocating("address");
    setLocationMessage(null);
    try {
      const location = await geocodeAddress(form.address);
      setReference({ ...location, label: form.address });
      setLocationMessage("地図の灰色の印が、住所から求めた位置です。地図で確かめて、タップしてピンを置いてください");
    } catch (e) {
      setLocationMessage(e instanceof ApiError ? e.message : "住所から位置を求められませんでした");
    } finally {
      setLocating(null);
    }
  }

  function locateFromCurrentPosition() {
    if (!("geolocation" in navigator)) {
      setLocationMessage("このブラウザでは現在地を使えません");
      return;
    }
    setLocating("current");
    setLocationMessage(null);
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setPosition({ latitude: roundCoordinate(p.coords.latitude), longitude: roundCoordinate(p.coords.longitude) });
        setLocating(null);
      },
      (e) => {
        setLocationMessage(geolocationErrorMessage(e));
        setLocating(null);
      },
      { enableHighAccuracy: true, timeout: 15_000 },
    );
  }

  const set =
    <K extends keyof ShopFormState>(key: K) =>
    (value: ShopFormState[K]) =>
      onChange((f) => ({ ...f, [key]: value }));
  const text = (key: keyof ShopFormState) => (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    onChange((f) => ({ ...f, [key]: e.target.value }));
  const invalid = (key: string) => errorsFor(errors, key).length > 0;

  const areas = selectableItems(masters.areas, form.areaId === null ? [] : [form.areaId]);
  const genres = selectableItems(masters.genres, form.genreIds);

  return (
    <fieldset disabled={disabled} className="space-y-5">
      <Section title="基本情報">
        <Field label="店名" htmlFor="name" badge="必須" errors={errorsFor(errors, "name")}>
          <input
            id="name"
            className={inputClass}
            value={form.name}
            onChange={(e) => {
              text("name")(e);
              setSuggesting(true);
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") setSuggesting(false);
            }}
            maxLength={SHOP_LIMITS.name}
            aria-invalid={invalid("name")}
            autoComplete="off"
          />
          <PlaceSuggest
            query={form.name}
            active={suggesting && !disabled}
            currentShopId={shopId}
            onClose={() => setSuggesting(false)}
            onSelect={(place) => {
              // Google の利用規約により、保存してよいのは場所の ID だけ。住所・緯度経度は参考として見せるだけにする
              setSuggesting(false);
              set("googlePlaceId")(place.placeId);
              setReference({ latitude: place.latitude, longitude: place.longitude, label: place.name, address: place.address });
              setLocationMessage("Google の場所と連携しました。住所を入力し、地図の灰色の印を見ながら、タップしてピンを置いてください");
            }}
          />
        </Field>

        <Field
          label="紹介文"
          htmlFor="introduction"
          badge={PUBLISH_REQUIRED}
          hint={`${form.introduction.length} / ${SHOP_LIMITS.introduction} 文字`}
          errors={errorsFor(errors, "introduction")}
        >
          <textarea
            id="introduction"
            rows={5}
            className={inputClass}
            value={form.introduction}
            onChange={text("introduction")}
            maxLength={SHOP_LIMITS.introduction}
            aria-invalid={invalid("introduction")}
          />
        </Field>

        <Field label="エリア" htmlFor="areaId" badge={PUBLISH_REQUIRED} errors={errorsFor(errors, "areaId")}>
          <select
            id="areaId"
            className={inputClass}
            value={form.areaId ?? ""}
            onChange={(e) => set("areaId")(e.target.value === "" ? null : Number(e.target.value))}
            aria-invalid={invalid("areaId")}
          >
            <option value="">選択してください</option>
            {areas.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
                {a.isActive ? "" : "（非表示）"}
              </option>
            ))}
          </select>
        </Field>

        <Field label="ジャンル" badge={`複数可・${SHOP_LIMITS.genres}件まで`} errors={errorsFor(errors, "genreIds")}>
          <div className="flex flex-wrap gap-2">
            {genres.map((g) => (
              <CheckChip
                key={g.id}
                label={g.isActive ? g.name : `${g.name}（非表示）`}
                checked={form.genreIds.includes(g.id)}
                onChange={(checked) => set("genreIds")(toggleInList(form.genreIds, g.id, checked))}
              />
            ))}
          </div>
        </Field>
      </Section>

      <Section title="場所">
        <Field label="住所" htmlFor="address" badge={PUBLISH_REQUIRED} errors={errorsFor(errors, "address")}>
          <input id="address" className={inputClass} value={form.address} onChange={text("address")} maxLength={SHOP_LIMITS.address} aria-invalid={invalid("address")} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="緯度" htmlFor="latitude" badge={PUBLISH_REQUIRED} errors={errorsFor(errors, "latitude")}>
            <input
              id="latitude"
              type="number"
              step="any"
              inputMode="decimal"
              className={inputClass}
              value={form.latitude ?? ""}
              onChange={(e) => set("latitude")(numberFromInput(e.target))}
              aria-invalid={invalid("latitude")}
            />
          </Field>
          <Field label="経度" htmlFor="longitude" badge={PUBLISH_REQUIRED} errors={errorsFor(errors, "longitude")}>
            <input
              id="longitude"
              type="number"
              step="any"
              inputMode="decimal"
              className={inputClass}
              value={form.longitude ?? ""}
              onChange={(e) => set("longitude")(numberFromInput(e.target))}
              aria-invalid={invalid("longitude")}
            />
          </Field>
        </div>
        <div className="space-y-2">
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={buttonClass.small}
              onClick={locateFromAddress}
              disabled={locating !== null || form.address.trim() === ""}
            >
              {locating === "address" ? "探しています…" : "住所の位置を地図で見る"}
            </button>
            <button type="button" className={buttonClass.small} onClick={locateFromCurrentPosition} disabled={locating !== null}>
              {locating === "current" ? "取得しています…" : "現在地を使う"}
            </button>
          </div>
          {locationMessage && <p className="text-xs text-amber-700">{locationMessage}</p>}
          {reference && (
            <p className="rounded-lg bg-stone-100 px-3 py-2 text-xs text-stone-600">
              参考（Google の情報。保存しません）: {reference.label}
              {reference.address ? `／${reference.address}` : ""}
            </p>
          )}
          <GoogleLocationMap latitude={form.latitude} longitude={form.longitude} reference={reference} onPick={setPosition} disabled={disabled} />
          <p className="text-xs text-stone-500">地図をタップするか、ピンを動かすと緯度・経度が入ります。入力欄で直接直すこともできます。</p>
        </div>
        <Field label="Google の場所" errors={errorsFor(errors, "googlePlaceId")}>
          {form.googlePlaceId ? (
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="text-stone-700">連携済み（公開サイトの地図に、Google の店名・営業時間などが出ます）</span>
              <button type="button" className={buttonClass.small} onClick={() => set("googlePlaceId")(null)}>
                連携を外す
              </button>
            </div>
          ) : (
            <p className="text-sm text-stone-500">未連携（店名を入力して Google の候補から選ぶと連携します。住所・緯度経度は入りません）</p>
          )}
        </Field>
      </Section>

      <Section title="店内・設備">
        <Field label="席タイプ" badge="複数可" errors={errorsFor(errors, "seatTypes")}>
          <div className="flex flex-wrap gap-2">
            {SEAT_TYPES.map((s) => (
              <CheckChip
                key={s}
                label={SEAT_TYPE_LABELS[s]}
                checked={form.seatTypes.includes(s)}
                onChange={(checked) => set("seatTypes")(toggleInList(form.seatTypes, s, checked))}
              />
            ))}
          </div>
        </Field>

        <Field label="カラオケ" badge={PUBLISH_REQUIRED} errors={errorsFor(errors, "hasKaraoke")}>
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="カラオケの有無">
            {(
              [
                [null, "未確認"],
                [true, "あり"],
                [false, "なし"],
              ] as const
            ).map(([value, label]) => (
              <RadioChip
                key={label}
                name="hasKaraoke"
                label={label}
                checked={form.hasKaraoke === value}
                onChange={() => onChange((f) => setHasKaraoke(f, value))}
              />
            ))}
          </div>
        </Field>

        <Field
          label="カラオケの機種"
          badge="複数可"
          hint={form.hasKaraoke === true ? "分からなければ「機種不明」を選んでください" : "カラオケが「あり」のときに選べます"}
          errors={errorsFor(errors, "karaokeModels")}
        >
          <div className="flex flex-wrap gap-2">
            {KARAOKE_MODELS.map((m) => (
              <CheckChip
                key={m}
                label={KARAOKE_MODEL_LABELS[m]}
                checked={form.karaokeModels.includes(m)}
                disabled={form.hasKaraoke !== true}
                onChange={(checked) => set("karaokeModels")(toggleKaraokeModel(form.karaokeModels, m, checked))}
              />
            ))}
          </div>
        </Field>
      </Section>

      <Section title="予算・営業">
        <div className="grid gap-4 sm:grid-cols-2">
          <BudgetSelect id="budgetLunch" label="昼の予算" value={form.budgetLunch} onChange={set("budgetLunch")} errors={errorsFor(errors, "budgetLunch")} />
          <BudgetSelect id="budgetDinner" label="夜の予算" value={form.budgetDinner} onChange={set("budgetDinner")} errors={errorsFor(errors, "budgetDinner")} />
        </div>
        <Field label="営業時間" htmlFor="businessHours" hint="例: 17:00〜24:00（金土は翌2:00まで）" errors={errorsFor(errors, "businessHours")}>
          <input id="businessHours" className={inputClass} value={form.businessHours} onChange={text("businessHours")} maxLength={SHOP_LIMITS.freeText} />
        </Field>
        <Field label="定休日" htmlFor="regularHoliday" hint="例: 日曜・祝日" errors={errorsFor(errors, "regularHoliday")}>
          <input id="regularHoliday" className={inputClass} value={form.regularHoliday} onChange={text("regularHoliday")} maxLength={SHOP_LIMITS.freeText} />
        </Field>
        <Field label="決済方法" badge="複数可" hint="選ばなければ公開サイトには出しません" errors={errorsFor(errors, "paymentMethods")}>
          <div className="flex flex-wrap gap-2">
            {PAYMENT_METHODS.map((m) => (
              <CheckChip
                key={m}
                label={PAYMENT_METHOD_LABELS[m]}
                checked={form.paymentMethods.includes(m)}
                onChange={(checked) => set("paymentMethods")(toggleInList(form.paymentMethods, m, checked))}
              />
            ))}
          </div>
        </Field>
      </Section>

      <Section title="訪問">
        <Field
          label="訪問日"
          htmlFor="visitedOn"
          hint="空欄は未訪問（公開サイトでは「気になる」と表示）。日付は公開サイトには出さず、訪問済みかどうかだけを出す。いつ行ったかが分からないよう、訪問してすぐではなく何日か置いてから入れる"
          errors={errorsFor(errors, "visitedOn")}
        >
          <div className="flex flex-wrap items-center gap-2">
            <input
              id="visitedOn"
              type="date"
              className={`${inputClass} w-auto`}
              value={form.visitedOn ?? ""}
              max={todayInTokyo()}
              onChange={(e) => set("visitedOn")(e.target.value || null)}
              aria-invalid={invalid("visitedOn")}
            />
            <button type="button" className={buttonClass.small} onClick={() => set("visitedOn")(todayInTokyo())}>
              今日
            </button>
            {form.visitedOn !== null && (
              <button type="button" className={buttonClass.small} onClick={() => set("visitedOn")(null)}>
                未訪問に戻す
              </button>
            )}
          </div>
        </Field>
      </Section>

      <Section title="リンク">
        {(
          [
            ["websiteUrl", "公式サイト", "https://"],
            ["instagramUrl", "Instagram", "https://www.instagram.com/…"],
            ["xUrl", "X", "https://x.com/…"],
            ["tabelogUrl", "食べログ", "https://tabelog.com/…"],
          ] as const
        ).map(([key, label, placeholder]) => (
          <Field key={key} label={label} htmlFor={key} errors={errorsFor(errors, key)}>
            <input
              id={key}
              type="url"
              inputMode="url"
              placeholder={placeholder}
              className={inputClass}
              value={form[key]}
              onChange={text(key)}
              maxLength={SHOP_LIMITS.url}
              aria-invalid={invalid(key)}
            />
          </Field>
        ))}
      </Section>

      <Section title="おすすめメニュー">
        <FieldErrorText messages={errors.menus ?? []} />
        {form.menus.length === 0 && <p className="text-sm text-stone-500">まだありません。</p>}
        <ol className="space-y-3">
          {form.menus.map((menu, i) => {
            const update = (patch: Partial<typeof menu>) =>
              onChange((f) => ({ ...f, menus: f.menus.map((m) => (m.key === menu.key ? { ...m, ...patch } : m)) }));
            return (
              <li key={menu.key} className="space-y-3 rounded-xl bg-stone-50 p-3 ring-1 ring-stone-200">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-medium text-stone-600">{i + 1} 品目</span>
                  <div className="flex gap-1">
                    <button type="button" className={buttonClass.small} onClick={() => onChange((f) => ({ ...f, menus: moveMenu(f.menus, i, -1) }))} disabled={i === 0} aria-label={`${i + 1} 品目を上へ`}>
                      ↑
                    </button>
                    <button type="button" className={buttonClass.small} onClick={() => onChange((f) => ({ ...f, menus: moveMenu(f.menus, i, 1) }))} disabled={i === form.menus.length - 1} aria-label={`${i + 1} 品目を下へ`}>
                      ↓
                    </button>
                    <button type="button" className={buttonClass.small} onClick={() => onChange((f) => ({ ...f, menus: f.menus.filter((m) => m.key !== menu.key) }))} aria-label={`${i + 1} 品目を削除`}>
                      削除
                    </button>
                  </div>
                </div>
                <div className="grid gap-3 sm:grid-cols-[1fr_8rem]">
                  <Field label="メニュー名" htmlFor={`${menu.key}-name`} badge="必須" errors={errorsFor(errors, `menus.${i}.name`)}>
                    <input id={`${menu.key}-name`} className={inputClass} value={menu.name} onChange={(e) => update({ name: e.target.value })} maxLength={SHOP_LIMITS.menuName} aria-invalid={invalid(`menus.${i}.name`)} />
                  </Field>
                  <Field label="価格（円）" htmlFor={`${menu.key}-price`} errors={errorsFor(errors, `menus.${i}.price`)}>
                    <input
                      id={`${menu.key}-price`}
                      type="number"
                      min={0}
                      step={1}
                      inputMode="numeric"
                      className={inputClass}
                      value={menu.price ?? ""}
                      onChange={(e) => update({ price: numberFromInput(e.target) })}
                      aria-invalid={invalid(`menus.${i}.price`)}
                    />
                  </Field>
                </div>
                <Field label="ひとこと" htmlFor={`${menu.key}-comment`} errors={errorsFor(errors, `menus.${i}.comment`)}>
                  <input id={`${menu.key}-comment`} className={inputClass} value={menu.comment} onChange={(e) => update({ comment: e.target.value })} maxLength={SHOP_LIMITS.menuComment} />
                </Field>
              </li>
            );
          })}
        </ol>
        <button
          type="button"
          className={buttonClass.secondary}
          onClick={() => onChange((f) => ({ ...f, menus: [...f.menus, newMenuRow()] }))}
          disabled={form.menus.length >= SHOP_LIMITS.menus}
        >
          ＋ メニューを追加（{form.menus.length} / {SHOP_LIMITS.menus}）
        </button>
      </Section>
    </fieldset>
  );
}

function BudgetSelect(props: {
  id: string;
  label: string;
  value: BudgetRange | null;
  onChange: (value: BudgetRange | null) => void;
  errors: string[];
}) {
  return (
    <Field label={props.label} htmlFor={props.id} errors={props.errors}>
      <select
        id={props.id}
        className={inputClass}
        value={props.value ?? ""}
        onChange={(e) => props.onChange(e.target.value === "" ? null : (e.target.value as BudgetRange))}
      >
        <option value="">未設定</option>
        {BUDGET_RANGES.map((b) => (
          <option key={b} value={b}>
            {BUDGET_RANGE_LABELS[b]}
          </option>
        ))}
      </select>
    </Field>
  );
}

const chipClass =
  "inline-flex cursor-pointer select-none items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm transition has-[:checked]:border-brand-500 has-[:checked]:bg-brand-50 has-[:checked]:text-brand-700 has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-40 border-stone-300 bg-white text-stone-700";

function CheckChip(props: { label: string; checked: boolean; disabled?: boolean; onChange: (checked: boolean) => void }) {
  return (
    <label className={chipClass}>
      <input type="checkbox" className="accent-brand-600" checked={props.checked} disabled={props.disabled} onChange={(e) => props.onChange(e.target.checked)} />
      {props.label}
    </label>
  );
}

function RadioChip(props: { name: string; label: string; checked: boolean; onChange: () => void }) {
  return (
    <label className={chipClass}>
      <input type="radio" className="accent-brand-600" name={props.name} checked={props.checked} onChange={props.onChange} />
      {props.label}
    </label>
  );
}
