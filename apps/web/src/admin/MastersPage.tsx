import { type FieldErrors, MASTER_LIMITS } from "@kamata/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import {
  ApiError,
  createMasterItem,
  deleteMasterItem,
  fetchMasters,
  type MasterItem,
  type MasterKind,
  reorderMasterItems,
  updateMasterItem,
} from "./api";
import { moveItem } from "./list-order";
import { queryKeys } from "./query-keys";
import { buttonClass, errorsFor, Field, inputClass, Notice, Section } from "./ui";

const LABELS: Record<MasterKind, string> = { areas: "エリア", genres: "ジャンル" };

/** エリア・ジャンルの管理（/masters） */
export function MastersPage() {
  const masters = useQuery({ queryKey: queryKeys.masters, queryFn: fetchMasters });

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold text-stone-800">ジャンル・エリア</h1>
        <p className="mt-1 text-sm text-stone-500">
          店舗の登録画面と公開サイトの選択肢です。店舗に使われている項目は削除できないので、使わなくなったら「非表示」にしてください。
        </p>
      </div>
      {masters.isPending && <p className="text-sm text-stone-500">読み込み中…</p>}
      {masters.isError && <Notice tone="error">{masters.error.message}</Notice>}
      {masters.data && (
        <>
          <MasterSection kind="genres" items={masters.data.genres} />
          <MasterSection kind="areas" items={masters.data.areas} />
        </>
      )}
    </div>
  );
}

function MasterSection({ kind, items }: { kind: MasterKind; items: MasterItem[] }) {
  const label = LABELS[kind];
  const queryClient = useQueryClient();
  const [notice, setNotice] = useState<{ tone: "success" | "error" | "warning"; text: string } | null>(null);

  const refresh = async () => {
    // 名前の変更は店舗一覧のエリア名にも出るので、店舗一覧も読み直す
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.masters }),
      queryClient.invalidateQueries({ queryKey: queryKeys.shops }),
    ]);
  };
  const onError = (e: Error) => setNotice({ tone: "error", text: e.message });

  const reorder = useMutation({
    mutationFn: (ids: number[]) => reorderMasterItems(kind, ids),
    onSuccess: async () => {
      setNotice(null);
      await refresh();
    },
    onError: async (e) => {
      // ほかの画面で項目が増えた・消えた（409）ときは、最新の並びに戻す
      const conflict = e instanceof ApiError && e.isConflict;
      setNotice({ tone: conflict ? "warning" : "error", text: conflict ? (e.fieldErrors.ids?.[0] ?? e.message) : e.message });
      if (conflict) await refresh();
    },
  });

  const toggle = useMutation({
    mutationFn: (item: MasterItem) => updateMasterItem(kind, item.id, { isActive: !item.isActive }),
    onSuccess: async (item) => {
      setNotice({ tone: "success", text: `「${item.name}」を${item.isActive ? "表示" : "非表示"}にしました` });
      await refresh();
    },
    onError,
  });

  const remove = useMutation({
    mutationFn: (item: MasterItem) => deleteMasterItem(kind, item.id).then(() => item),
    onSuccess: async (item) => {
      setNotice({ tone: "success", text: `「${item.name}」を削除しました` });
      await refresh();
    },
    onError,
  });

  const onDelete = (item: MasterItem) => {
    // 店舗に使われている項目は API も削除を拒否する。押した時点で理由を伝える
    if (item.shopCount > 0) {
      setNotice({
        tone: "warning",
        text: `「${item.name}」は ${item.shopCount} 店舗で使われているため削除できません。選択肢から隠すには「非表示」にしてください`,
      });
      return;
    }
    if (window.confirm(`${label}「${item.name}」を削除しますか？`)) remove.mutate(item);
  };

  const busy = reorder.isPending || toggle.isPending || remove.isPending;

  return (
    <Section title={`${label}（${items.length}）`}>
      {notice && <Notice tone={notice.tone}>{notice.text}</Notice>}
      <ol className="divide-y divide-stone-200 rounded-xl ring-1 ring-stone-200">
        {items.map((item, i) => (
          <MasterRow
            key={item.id}
            kind={kind}
            item={item}
            index={i}
            count={items.length}
            busy={busy}
            onMove={(delta) => reorder.mutate(moveItem(items, i, delta).map((it) => it.id))}
            onToggle={() => toggle.mutate(item)}
            onDelete={() => onDelete(item)}
            onRenamed={async (renamed) => {
              setNotice({ tone: "success", text: `名前を「${renamed.name}」に変更しました` });
              await refresh();
            }}
          />
        ))}
      </ol>
      <AddMasterForm kind={kind} onAdded={async (item) => {
        setNotice({ tone: "success", text: `「${item.name}」を追加しました` });
        await refresh();
      }} />
    </Section>
  );
}

type RowProps = {
  kind: MasterKind;
  item: MasterItem;
  index: number;
  count: number;
  busy: boolean;
  onMove: (delta: -1 | 1) => void;
  onToggle: () => void;
  onDelete: () => void;
  onRenamed: (item: MasterItem) => Promise<void>;
};

function MasterRow({ kind, item, index, count, busy, onMove, onToggle, onDelete, onRenamed }: RowProps) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(item.name);
  const [errors, setErrors] = useState<FieldErrors>({});

  const rename = useMutation({
    mutationFn: () => updateMasterItem(kind, item.id, { name }),
    onSuccess: async (renamed) => {
      setEditing(false);
      setErrors({});
      await onRenamed(renamed);
    },
    onError: (e) => setErrors(e instanceof ApiError && Object.keys(e.fieldErrors).length > 0 ? e.fieldErrors : { name: [e.message] }),
  });

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (name.trim() === item.name) {
      setEditing(false);
      return;
    }
    rename.mutate();
  };

  const position = `${index + 1} 番目の「${item.name}」`;

  return (
    <li className="space-y-2 px-3 py-2.5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="flex gap-1">
          <button type="button" className={buttonClass.small} onClick={() => onMove(-1)} disabled={busy || index === 0} aria-label={`${position}を上へ`}>
            ↑
          </button>
          <button type="button" className={buttonClass.small} onClick={() => onMove(1)} disabled={busy || index === count - 1} aria-label={`${position}を下へ`}>
            ↓
          </button>
        </div>
        <div className="min-w-0 flex-1">
          <span className={item.isActive ? "font-medium text-stone-800" : "font-medium text-stone-400 line-through"}>{item.name}</span>
          {!item.isActive && <span className="ml-2 rounded bg-stone-100 px-1.5 py-0.5 text-xs text-stone-500">非表示</span>}
          <div className="text-xs text-stone-500">
            {item.slug}・{item.shopCount} 店舗
          </div>
        </div>
        <div className="flex flex-wrap gap-1">
          <button type="button" className={buttonClass.small} onClick={() => { setName(item.name); setEditing((v) => !v); setErrors({}); }} disabled={busy} aria-label={`「${item.name}」の名前を変更`}>
            名前を変更
          </button>
          <button type="button" className={buttonClass.small} onClick={onToggle} disabled={busy}>
            {item.isActive ? "非表示にする" : "表示する"}
          </button>
          <button type="button" className={buttonClass.small} onClick={onDelete} disabled={busy} aria-label={`「${item.name}」を削除`}>
            削除
          </button>
        </div>
      </div>
      {editing && (
        <form onSubmit={onSubmit} className="flex flex-wrap items-start gap-2 pl-0 sm:pl-16" noValidate>
          <div className="min-w-48 flex-1">
            <input
              className={inputClass}
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={MASTER_LIMITS.name}
              aria-label={`「${item.name}」の新しい名前`}
              aria-invalid={errorsFor(errors, "name").length > 0}
              autoFocus
            />
            {errorsFor(errors, "name").map((m) => (
              <p key={m} className="mt-1 text-sm text-red-700">{m}</p>
            ))}
            {item.shopCount > 0 && <p className="mt-1 text-xs text-stone-500">使っている {item.shopCount} 店舗の表示と検索にも反映されます</p>}
          </div>
          <button type="submit" className={buttonClass.primary} disabled={rename.isPending}>
            保存
          </button>
          <button type="button" className={buttonClass.secondary} onClick={() => setEditing(false)} disabled={rename.isPending}>
            キャンセル
          </button>
        </form>
      )}
    </li>
  );
}

function AddMasterForm({ kind, onAdded }: { kind: MasterKind; onAdded: (item: MasterItem) => Promise<void> }) {
  const label = LABELS[kind];
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});

  const add = useMutation({
    mutationFn: () => createMasterItem(kind, { name, slug }),
    onSuccess: async (item) => {
      setName("");
      setSlug("");
      setErrors({});
      await onAdded(item);
    },
    onError: (e) => setErrors(e instanceof ApiError && Object.keys(e.fieldErrors).length > 0 ? e.fieldErrors : { name: [e.message] }),
  });

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    add.mutate();
  };

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-3 rounded-xl bg-stone-50 p-3 ring-1 ring-stone-200">
      <p className="text-sm font-medium text-stone-700">{label}を追加</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="名前" htmlFor={`${kind}-new-name`} badge="必須" errors={errorsFor(errors, "name")}>
          <input id={`${kind}-new-name`} className={inputClass} value={name} onChange={(e) => setName(e.target.value)} maxLength={MASTER_LIMITS.name} aria-invalid={errorsFor(errors, "name").length > 0} />
        </Field>
        <Field
          label="slug"
          htmlFor={`${kind}-new-slug`}
          badge="必須・後から変更不可"
          hint="公開サイトの URL に使います。英小文字・数字をハイフンでつないでください（例: yaki-ton）"
          errors={errorsFor(errors, "slug")}
        >
          <input
            id={`${kind}-new-slug`}
            className={inputClass}
            value={slug}
            onChange={(e) => setSlug(e.target.value)}
            maxLength={MASTER_LIMITS.slug}
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            aria-invalid={errorsFor(errors, "slug").length > 0}
          />
        </Field>
      </div>
      <button type="submit" className={buttonClass.secondary} disabled={add.isPending}>
        {add.isPending ? "追加中…" : `${label}を追加`}
      </button>
    </form>
  );
}
