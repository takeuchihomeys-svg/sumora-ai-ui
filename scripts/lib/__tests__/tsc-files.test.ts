// npx tsx scripts/lib/__tests__/tsc-files.test.ts — 変えたファイルだけの型の点検（2026-12-25 作業員W1・統括役 12/25 07時「mini-tc の穴」）
//   Next の型が入る（`{A: "1"} as NodeJS.ProcessEnv` を TS2352 で止める・process.env.NODE_ENV が Next の3つの値）・unknown を通す形は通す・
//   渡したファイルの外の誤りは出さない・Next の型が入らない形は nextTypes=false（点検が本物と違うと分かる）
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { checkFiles, NEXT_ENV_SRC } from "../tsc-files";

const ROOT = join(__dirname, "..", "..", "..");
let ok = 0;
const t = (name: string, fn: () => void) => { try { fn(); ok++; console.log(`  OK  ${name}`); } catch (e) { console.log(`  NG  ${name}: ${e instanceof Error ? e.message : String(e)}`); process.exitCode = 1; } };
const d = mkdtempSync(join(tmpdir(), "tscf-"));
try {
  const bad = join(d, "bad.ts"), good = join(d, "good.ts"), env = join(d, "env.ts"), other = join(d, "other.ts"), user = join(d, "user.ts");
  writeFileSync(bad, 'const e = {A: "1"} as NodeJS.ProcessEnv;\nexport const n = Object.keys(e).length;\n');
  writeFileSync(good, 'const e = {A: "1"} as unknown as NodeJS.ProcessEnv;\nexport const n = Object.keys(e).length;\n');
  writeFileSync(env, 'export const k: "development" | "production" | "test" = process.env.NODE_ENV;\n');
  writeFileSync(other, 'export const broken: number = "x";\n');
  writeFileSync(user, 'import { broken } from "./other";\nexport const m: number = broken;\n');
  const r = checkFiles(ROOT, [bad, good, env, user]);
  t("tsconfig を読み、Next の型（next/types/global.d.ts）が入る", () => { assert.equal(r.configError, null); assert.equal(r.nextTypes, true); });
  t("12/25 の穴: `{A: \"1\"} as NodeJS.ProcessEnv` は TS2352（前の手元の点検は 0 と出した）・unknown を通す形は通す・NODE_ENV は Next の3つの値", () => {
    assert.deepEqual(r.diags.map((x) => `${x.file ? basename(x.file) : "-"}:${x.line}:${x.code}`), ["bad.ts:1:2352"]);
  });
  t("渡したファイルの外（読み込んだ先 other.ts）の誤りは出さない（全体の tsc の番）", () => { assert.ok(!r.diags.some((x) => x.file && basename(x.file) === "other.ts")); });
  t("渡したファイルの中の誤りは出す（other.ts を渡すと TS2322）", () => {
    assert.deepEqual(checkFiles(ROOT, [other]).diags.map((x) => `${basename(x.file ?? "-")}:${x.code}`), ["other.ts:2322"]);
  });
  t("tsconfig の決まりを使う（isolatedModules: 型の再輸出に export type が要る＝TS1205・手で書いた決まりでは出ない）", () => {
    const tm = join(d, "tm.ts"), re = join(d, "re.ts");
    writeFileSync(tm, "export type T = { a: number };\n");
    writeFileSync(re, 'export { T } from "./tm";\n');
    assert.deepEqual(checkFiles(ROOT, [re]).diags.map((x) => `${basename(x.file ?? "-")}:${x.code}`), ["re.ts:1205"]);
  });
  t("自己点検: 仮の next-env の中身は Next が作る next-env.d.ts と同じ参照", () => { assert.match(NEXT_ENV_SRC, /^\/\/\/ <reference types="next" \/>\n/); });
  t("自己点検: tsconfig の無い置き場は configError（0 と言わない）", () => {
    const r2 = checkFiles(d, [good]);
    assert.ok(r2.configError, "tsconfig が無いのに読めた形"); assert.equal(r2.nextTypes, false);
  });
} finally { rmSync(d, { recursive: true, force: true }); }
console.log(`tsc-files ok ${ok}`);
