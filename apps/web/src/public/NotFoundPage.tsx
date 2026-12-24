import { Link } from "react-router";

export function NotFoundPage() {
  return (
    <div className="space-y-4 py-10 text-center">
      <h1 className="text-xl font-bold text-stone-800">ページが見つかりません</h1>
      <p className="text-sm text-stone-600">URL が間違っているか、ページが移動・削除された可能性があります。</p>
      <Link to="/" className="inline-block rounded-lg bg-brand-600 px-4 py-2.5 font-bold text-white hover:bg-brand-700">
        トップへ戻る
      </Link>
    </div>
  );
}
