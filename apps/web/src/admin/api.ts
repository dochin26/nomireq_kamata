import type { AppType } from "@kamata/api/app";
import type { LoginInput } from "@kamata/shared";
import { hc } from "hono/client";

const client = hc<AppType>("/", { init: { credentials: "same-origin" } });
const admin = client.api.admin;

export type Admin = { id: number; email: string };

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function errorFrom(res: Response): Promise<ApiError> {
  const body = (await res.json().catch(() => null)) as { error?: string } | null;
  return new ApiError(body?.error ?? "通信に失敗しました。時間をおいて再度お試しください", res.status);
}

/** ログイン中の管理者。未ログインなら null */
export async function fetchMe(): Promise<Admin | null> {
  const res = await admin.me.$get();
  // 401 は認証ミドルウェアが返すため RPC の型には現れない
  if ((res.status as number) === 401) return null;
  if (!res.ok) throw await errorFrom(res);
  return (await res.json()).admin;
}

export async function login(input: LoginInput): Promise<Admin> {
  const res = await admin.login.$post({ json: input });
  if (!res.ok) throw await errorFrom(res);
  return (await res.json()).admin;
}

export async function logout(): Promise<void> {
  const res = await admin.logout.$post();
  if (!res.ok) throw await errorFrom(res);
}
