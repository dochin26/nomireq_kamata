import { Link } from "react-router";

export function NotFoundPage({
  title = "ページが見つかりません",
  message = "URL が間違っているか、ページが移動・削除された可能性があります。",
}: { title?: string; message?: string }) {
  return (
    <div className="space-y-4 py-10 text-center">
      <h1 className="font-mincho text-2xl font-black text-sumi">{title}</h1>
      <p className="text-sm text-sumi-soft">{message}</p>
      <Link to="/" className="inline-block rounded-md bg-shu px-5 py-3 font-bold text-white hover:bg-shu-dark">
        トップへ戻る
      </Link>
    </div>
  );
}
