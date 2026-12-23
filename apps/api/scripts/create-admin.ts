/**
 * 管理者アカウントを作成する（既存のメールアドレスならパスワードを更新する）。
 *   pnpm admin:create
 * 対話なしで実行する場合は ADMIN_EMAIL / ADMIN_PASSWORD を環境変数で渡す。
 */
import { stdin, stdout } from "node:process";
import { createInterface } from "node:readline/promises";
import { hashPassword } from "../src/auth/password.js";
import { createDb } from "../src/db/client.js";
import { admins } from "../src/db/schema.js";

const MIN_PASSWORD_LENGTH = 12;

async function prompt(question: string, hidden = false): Promise<string> {
  const rl = createInterface({ input: stdin, output: stdout, terminal: true });
  if (hidden) {
    // 入力中のパスワードを画面に表示しない
    const write = (rl as unknown as { _writeToOutput: (s: string) => void })._writeToOutput.bind(rl);
    (rl as unknown as { _writeToOutput: (s: string) => void })._writeToOutput = (s) => {
      write(s.startsWith(question) ? question : "");
    };
  }
  const answer = await rl.question(question);
  rl.close();
  if (hidden) stdout.write("\n");
  return answer;
}

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL が設定されていません");

const email = (process.env.ADMIN_EMAIL ?? (await prompt("メールアドレス: "))).trim().toLowerCase();
const password = process.env.ADMIN_PASSWORD ?? (await prompt("パスワード: ", true));
if (!process.env.ADMIN_PASSWORD) {
  const confirm = await prompt("パスワード（確認）: ", true);
  if (confirm !== password) throw new Error("パスワードが一致しません");
}
if (!/^[^@\s]+@[^@\s]+$/.test(email)) throw new Error("メールアドレスの形式が正しくありません");
if (password.length < MIN_PASSWORD_LENGTH) throw new Error(`パスワードは${MIN_PASSWORD_LENGTH}文字以上にしてください`);

const { db, pool } = createDb(url);
const passwordHash = await hashPassword(password);
await db
  .insert(admins)
  .values({ email, passwordHash })
  .onConflictDoUpdate({ target: admins.email, set: { passwordHash, updatedAt: new Date() } });
await pool.end();
console.log(`管理者 ${email} を登録しました`);
