/**
 * 管理者アカウントを作成する（既存のメールアドレスならパスワードを更新する）。
 *   pnpm admin:create
 * 対話なしで実行する場合は ADMIN_EMAIL / ADMIN_PASSWORD を環境変数で渡す。
 */
import { stdin, stdout } from "node:process";
import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { upsertAdmin } from "../src/auth/admin-account.js";
import { createDb } from "../src/db/client.js";

const MIN_PASSWORD_LENGTH = 12;

// 入力中のパスワードを画面に表示しないよう、画面への出力を間に挟み、質問を出した後は止められるようにする
// （readline の非公開の機能には頼らない。Node.js のバージョンで変わるため）。
// 読み取りは 1 つにして続けて聞く（質問ごとに作り直すと、先に届いた入力を取りこぼす）
let muted = false;
const output = new Writable({
  write(chunk, encoding, callback) {
    if (!muted) stdout.write(chunk, encoding);
    callback();
  },
});
const rl = createInterface({ input: stdin, output, terminal: Boolean(stdin.isTTY) });

async function prompt(question: string, hidden = false): Promise<string> {
  const answer = rl.question(question); // 質問はこの時点で画面に出る
  muted = hidden;
  try {
    return await answer;
  } finally {
    muted = false;
    if (hidden) stdout.write("\n");
  }
}

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL が設定されていません");

const email = (process.env.ADMIN_EMAIL ?? (await prompt("メールアドレス: "))).trim().toLowerCase();
const password = process.env.ADMIN_PASSWORD ?? (await prompt("パスワード: ", true));
if (!process.env.ADMIN_PASSWORD) {
  const confirm = await prompt("パスワード（確認）: ", true);
  if (confirm !== password) throw new Error("パスワードが一致しません");
}
rl.close();
if (!/^[^@\s]+@[^@\s]+$/.test(email)) throw new Error("メールアドレスの形式が正しくありません");
if (password.length < MIN_PASSWORD_LENGTH) throw new Error(`パスワードは${MIN_PASSWORD_LENGTH}文字以上にしてください`);

const { db, pool } = createDb(url);
const { revokedSessions } = await upsertAdmin(db, email, password);
await pool.end();
console.log(`管理者 ${email} を登録しました${revokedSessions ? `（既存のセッション ${revokedSessions} 件を無効化）` : ""}`);
