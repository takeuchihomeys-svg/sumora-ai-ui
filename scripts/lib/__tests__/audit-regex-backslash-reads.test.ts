// scripts/audit-regex-backslash-reads.ts（#1725・\ の抜けの直しで読みが変わる通を数える夜の台本）の試験。文は作った物だけ
// 実行: npx tsx scripts/lib/__tests__/audit-regex-backslash-reads.test.ts
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { TARGETS, NOT_CUSTOMER, revertedSource, diffOf, oldPathOf } from "../../audit-regex-backslash-reads";

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean, extra?: unknown) => { if (cond) pass++; else { fail++; console.error("✕", name, extra !== undefined ? JSON.stringify(extra) : ""); } };
const ROOT = join(__dirname, "..", "..", "..");

// 戻し（純）
{
  const src = String.raw`const A = /x\s*y/; const B = /p\s+q/;`;
  const r = revertedSource(src, [String.raw`/x\s*y/`]);
  ok("戻し: 指した所だけ \\s → s", r.ok && r.text === String.raw`const A = /xs*y/; const B = /p\s+q/;`, r);
  const two = revertedSource(String.raw`/a\s/ /a\s/`, [String.raw`/a\s/`]);
  ok("戻し: 2回ある所は誤り（1回であるべき）", !two.ok && /2 回/.test(two.ok ? "" : two.why), two);
  const none = revertedSource("abc", [String.raw`/z\s/`]);
  ok("戻し: 無い所は誤り", !none.ok, none);
  const noS = revertedSource("/zz/", ["/zz/"]);
  ok("戻し: \\s の無い所は誤り（直した所でない）", !noS.ok, noS);
  ok("戻し: 置き換えの $（$& $$ $1）を特別扱いしない", (() => { const x = revertedSource(String.raw`.replace(/a\s*b/g, "$&$$$1")`, [String.raw`.replace(/a\s*b/g, "$&$$$1")`]); return x.ok && x.text === `.replace(/as*b/g, "$&$$$1")`; })());
}
// 違いの種類（純）
{
  ok("違い: 同じ", diffOf({ a: 1 }, { a: 1 }) === "same" && diffOf(null, undefined) === "same");
  ok("違い: 無→有", diffOf(null, "x") === "null_to_value" && diffOf(false, true) === "null_to_value");
  ok("違い: 有→無", diffOf("x", null) === "value_to_null");
  ok("違い: 値が変わる", diffOf({ a: 1 }, { a: 2 }) === "value_changed");
}
// 表と今のコード（戻す所が今のファイルにちょうど1回ある＝表が直しの今の形と合っている）
{
  for (const t of TARGETS) {
    const r = revertedSource(readFileSync(join(ROOT, t.file), "utf8"), t.fragments);
    ok(`表: ${t.file} の戻す所が今のファイルに1回ずつ`, r.ok, r.ok ? undefined : r.why);
    ok(`表: ${t.file} の関数が1つ以上`, t.fns.length > 0);
  }
  ok("表: 写しの名は .__w1old.ts（コミットしない名）", TARGETS.every((t) => oldPathOf(t.file).endsWith(".__w1old.ts") && oldPathOf(t.file) !== t.file));
  ok("表: お客様の文を読む5つ・読まない直しの名あり", TARGETS.length === 5 && NOT_CUSTOMER.length >= 5);
  const src = readFileSync(join(ROOT, "scripts/audit-regex-backslash-reads.ts"), "utf8");
  ok("構造: 写しは finally で消す", /finally \{ cleanup\(made\); \}/.test(src));
  ok("構造: 昼は止める（--self-test と --force-day だけ通す）", /jstH >= 8 && jstH < 22 && !has\("force-day"\)/.test(src) && /!selfTest &&/.test(src));
  ok("構造: DB に書かない", !/\.(?:insert|update|upsert|delete)\(/.test(src));
  ok("構造: 段は本番と同じ読み（loadSwitchStageCtx・runWithSwitchStage）", /runWithSwitchStage\(ctx, \(\) => compare\(/.test(src));
  ok("構造: YUMA の会話は除く", src.includes("dd34f5b0-03bf-4dfb-a598-a4d18ebb8df7") && src.includes("r.conversation_id !== YUMA"));
}

console.log(`audit-regex-backslash-reads: ${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
