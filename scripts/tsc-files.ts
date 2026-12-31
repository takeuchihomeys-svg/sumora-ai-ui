/**
 * 変えたファイルだけの型の点検（全体の tsc の代わりではない）。LLM 0・DB 0
 * 2026-12-25 作業員W1（統括役 12/25 07時「mini-tc の穴…拾う形にする」）: 決まりと数え方の正本は scripts/lib/tsc-files.ts（試験 scripts/lib/__tests__/tsc-files.test.ts）。
 *   tsconfig.json の決まりと Next の型（next-env.d.ts と同じ参照）で、渡したファイルの中の誤りだけ出す。作業員は sha を報告する前に回し、1行を報告に貼る。
 *
 *   npx tsx scripts/tsc-files.ts a.ts b.ts             そのファイルだけ
 *   npx tsx scripts/tsc-files.ts --base=<sha>          <sha> から今の作業中までに変えた .ts・.tsx（消したファイルは見ない）
 *   重い時は NODE_OPTIONS=--max-old-space-size=2048（2,200 ファイルほど読む・1〜2分）
 *   終わりの番号: 型の誤りがあれば 1・Next の型が入らない（点検が本物と違う）か tsconfig を読めなければ 3
 */
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join, relative } from "node:path";
import { checkFiles } from "./lib/tsc-files";

const ROOT = join(__dirname, "..");
const argv = process.argv.slice(2);
const base = argv.find((a) => a.startsWith("--base="))?.slice(7);
const git = (args: string[]) => execFileSync("git", args, { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 64 * 1024 * 1024 });
const fromGit = base ? git(["diff", "--name-only", "--diff-filter=ACMR", base]).split(/\r?\n/).map((x) => x.trim()).filter(Boolean) : [];
const files = [...new Set([...argv.filter((a) => !a.startsWith("--")), ...fromGit])].map((f) => f.replace(/\\/g, "/")).filter((f) => /\.tsx?$/.test(f) && existsSync(join(ROOT, f)));
if (!files.length) { console.log("型の点検: 見るファイル 0（.ts・.tsx が無い）"); process.exit(0); }
const t0 = Date.now();
const r = checkFiles(ROOT, files);
if (r.configError) { console.log(`型の点検: tsconfig を読めない（${r.configError}）`); process.exit(3); }
for (const d of r.diags) console.log(`${d.file ? relative(ROOT, d.file).replace(/\\/g, "/") : "（決まり）"}${d.line ? `:${d.line}:${d.col}` : ""} TS${d.code} ${d.msg.split("\n")[0].slice(0, 240)}`);
console.log(`型の点検（${base ? `--base=${base.slice(0, 9)}・` : ""}ファイル ${files.length}・読んだ ${r.files}）: 誤り ${r.diags.length}・Next の型 ${r.nextTypes ? "あり" : "⚠ 無い＝点検が本物と違う（0 を信じない）"}・${((Date.now() - t0) / 1000).toFixed(0)}秒`);
process.exitCode = !r.nextTypes ? 3 : r.diags.length ? 1 : 0;
