// 見張り: DeepSeek を直に fetch する所は、費用を記録の口に残す（llm_usage_logs の recordAltUsage／手元の appendLocalSpend）か、名簿に訳つきで載っている事
// 実行: npx tsx scripts/lib/__tests__/deepseek-direct-record.test.ts（全 PASS で exit 0・LLM も DB も使わない・app と scripts の .ts を読むだけ）
//
// 2026-12-27 作業員W2（台帳 #600・柱1 の費用の記録の穴）: 記録の包み（llm-usage-recorder）は Anthropic 宛てだけを見るので、DeepSeek を直に fetch する所は
//   自分で recordAltUsage を呼ばないと llm_usage_logs に1行も残らない（12/26 夜の now-button-label 493回 $0.2303 が 0行・拡張の点数 evaluate-property も 0行だった）。
//   直したのは共通の deepseekJson（scripts/lib/aix-eval-common）・app/api/evaluate-property・app/lib/kb-insert-judge。
//   名簿（UNRECORDED）は 12/27 に数えた「手で回す台本」18本＝夜の鎖・試験の係から呼ばれない（呼ぶ前に recordAltUsage を足す＝柱1 の子の候補）。
//   新しく直に呼ぶ所が記録なしで増えたら止める。名簿の物が記録するようになった・消えた時も止める（名簿を短くする）。
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join, sep } from "node:path";

let fail = 0, pass = 0;
function ok(name: string, cond: boolean, detail = "") { if (cond) pass++; else { fail++; console.error(`✗ ${name}${detail ? `\n   ${detail}` : ""}`); } }

/** DeepSeek の宛先（直の URL・llm-alt-provider の DEEPSEEK_ENDPOINT・物件の画像の読みの PROPERTY_IMAGE_ENDPOINT）
 *  2026-12-29 作業員W2（台帳 #2037）: 残高の口「https://api.deepseek.com/user/balance」（GET・トークンを使わない＝記録する費用が無い・scripts/cost-record-watch.ts）は宛先にしない。
 *  2027-01-01（#2199）: 口の置き場は scripts/lib/ds-balance-read.ts の1つ（費用の見張りと係の関所がそれを使う）。
 *  外すのは引用符ですぐ閉じるその道ちょうどだけ（llm-reach の LLM_CALL_SIGN と同じ形・/user/balance/… と /chat は今まで通り宛先） */
const DEST_RE = /api\.deepseek\.com(?!\/user\/balance["'`])|\bDEEPSEEK_ENDPOINT\b|\bPROPERTY_IMAGE_ENDPOINT\b/;
const FETCH_RE = /\bfetch\s*\(/;
/** 費用を残す口（DB の記録の口・書けたかを返す口・中で記録する callDeepSeek の口・手元の記録・共通の deepseekJson の記録） */
const RECORD_RE = /recordAltUsage(Auto|Checked)?\s*\(|appendLocalSpend\s*\(|recordAixEvalUsage\s*\(/;

type DirectKind = "none" | "recorded" | "unrecorded";
/** 1つのファイルの中身を分ける（純関数）: DeepSeek を直に呼ばない／呼んで記録する／呼んで記録しない */
function directKindOf(src: string): DirectKind {
  if (!DEST_RE.test(src) || !FETCH_RE.test(src)) return "none";
  return RECORD_RE.test(src) ? "recorded" : "unrecorded";
}

/** 12/27 の数えの名簿（手で回す台本・夜の鎖と試験の係から呼ばれない）。直したら名簿から外す */
const UNRECORDED: ReadonlyArray<string> = [
  "scripts/aix-desk-eval.ts", "scripts/audit-customer-mindset.ts", "scripts/audit-image-detail-reasoning.ts", "scripts/audit-reaction-predict.ts",
  "scripts/audit-turn-read-1111.ts", "scripts/audit-vision-recommend.ts", "scripts/audit-vision-swap.ts", "scripts/brain-exam-rejudge.ts",
  "scripts/check-deepseek.ts", "scripts/compare-checkpoint-deepseek.ts", "scripts/compare-models.ts", "scripts/parts-eval.ts",
  "scripts/verify-deepseek-vision.ts", "scripts/verify-deepseek-vision2.ts", "scripts/verify-detail-prompt-variants.ts", "scripts/verify-detail-side-by-side.ts",
  "scripts/verify-reading-amounts-prompt.ts", "scripts/weak-scene-learn.ts",
];
/** 12/27 に直した所（記録していないと止める） */
const MUST_RECORD: ReadonlyArray<string> = ["scripts/lib/aix-eval-common.ts", "app/api/evaluate-property/route.ts", "app/lib/kb-insert-judge.ts", "scripts/brain-exam.ts"];

// ─── 悪い入力の自己点検（分け方そのものが崩れていないか） ───
ok("自己点検: 直に fetch して記録が無い物は unrecorded", directKindOf(`const r = await fetch(DEEPSEEK_ENDPOINT, { method: "POST" });`) === "unrecorded");
ok("自己点検: 直の URL でも unrecorded", directKindOf(`await fetch("https://api.deepseek.com/v1/chat/completions", {})`) === "unrecorded");
ok("自己点検: recordAltUsage を呼ぶ物は recorded", directKindOf(`await fetch(DEEPSEEK_ENDPOINT, {}); recordAltUsage({ model });`) === "recorded");
ok("自己点検: 手元の記録（appendLocalSpend）も recorded", directKindOf(`await fetch(DEEPSEEK_ENDPOINT, {}); appendLocalSpend({ usd });`) === "recorded");
ok("自己点検: 宛先の名前だけ（fetch しない）は none", directKindOf(`import { DEEPSEEK_ENDPOINT } from "./llm-alt-provider"; export const X = DEEPSEEK_ENDPOINT;`) === "none");
ok("自己点検: fetch しても DeepSeek 宛てでなければ none", directKindOf(`await fetch("https://api.anthropic.com/v1/messages", {})`) === "none");
ok("自己点検: 記録の口の名前を言うだけ（呼ばない）は recorded にしない", directKindOf(`await fetch(DEEPSEEK_ENDPOINT, {}); // recordAltUsage は呼ばない`) === "unrecorded");
// 2026-12-29 作業員W2（#2037）: 残高の口だけは宛先にしない（3つの引用符とも）。道が続く・別の口が同じファイルにある時は今まで通り
ok("自己点検 #2037: 残高の口（引用符で閉じる /user/balance）だけの fetch は none（3つの引用符とも）",
  ['"https://api.deepseek.com/user/balance"', "'https://api.deepseek.com/user/balance'", "`https://api.deepseek.com/user/balance`"].every((u) => directKindOf(`await fetch(${u}, { headers })`) === "none"));
ok("自己点検 #2037: 道が続く /user/balance/x は宛先のまま（unrecorded）", directKindOf(`await fetch("https://api.deepseek.com/user/balance/x", {})`) === "unrecorded");
ok("自己点検 #2037: 残高の口と /chat が同じファイルにあれば宛先（unrecorded）", directKindOf(`await fetch("https://api.deepseek.com/user/balance", {}); await fetch("https://api.deepseek.com/chat/completions", {})`) === "unrecorded");
ok("自己点検 #2037: 残高の口と DEEPSEEK_ENDPOINT が同じファイルにあれば宛先（unrecorded）", directKindOf(`await fetch("https://api.deepseek.com/user/balance", {}); await fetch(DEEPSEEK_ENDPOINT, {})`) === "unrecorded");

// ─── 倉庫の全部の .ts（app と scripts・__tests__・tmp-・_ で始まる置き場は外す） ───
const ROOT = process.cwd();
function walk(rel: string, out: string[]): void {
  const abs = join(ROOT, rel);
  if (!existsSync(abs)) return;
  for (const e of readdirSync(abs, { withFileTypes: true })) {
    const r = `${rel}/${e.name}`;
    if (e.isDirectory()) { if (e.name === "node_modules" || e.name === ".next" || e.name === "__tests__" || e.name.startsWith("_")) continue; walk(r, out); }
    else if (/\.(ts|tsx)$/.test(e.name) && !/^tmp-/.test(e.name)) out.push(r);
  }
}
const files: string[] = [];
walk("app", files); walk("scripts", files);
ok("倉庫の .ts を読めた（app と scripts）", files.length > 500, String(files.length));
const kinds = new Map(files.map((f) => [f.split(sep).join("/"), directKindOf(readFileSync(join(ROOT, f), "utf8"))] as const));
const unrecorded = [...kinds].filter(([, k]) => k === "unrecorded").map(([f]) => f).sort();
const extra = unrecorded.filter((f) => !UNRECORDED.includes(f));
ok("DeepSeek を直に呼んで記録しない所が名簿の外に増えていない（増えたら recordAltUsage を足す）", extra.length === 0, extra.join("・"));
const stale = UNRECORDED.filter((f) => kinds.get(f) !== "unrecorded");
ok("名簿の物は今も記録していない（記録した・消えた物は名簿から外す）", stale.length === 0, stale.map((f) => `${f}=${kinds.get(f) ?? "無い"}`).join("・"));
for (const f of MUST_RECORD) ok(`直した所は記録する: ${f}`, kinds.get(f) === "recorded", String(kinds.get(f)));
// 2026-12-29 作業員W2（#2037）: 残高を読む見張りは LLM を呼ばない（宛先に数えない）。残高の口の外に DeepSeek を呼ぶ所が増えたら none でなくなって止まる
ok("#2037: 残高を読む見張り scripts/cost-record-watch.ts は宛先に数えない（none）", kinds.get("scripts/cost-record-watch.ts") === "none", String(kinds.get("scripts/cost-record-watch.ts")));
// 2027-01-01 作業員W2（#2199）: 残高の口は lib（scripts/lib/ds-balance-read.ts）の1か所に移した（係の関所と費用の見張りの両方が使う）。
//   lib も宛先に数えない。口の外の宛先（コメントの中の宛先の字も読む＝コメントを外さない読み）が増えたら none でなくなって止まる
ok("#2199: 残高の口の lib scripts/lib/ds-balance-read.ts は宛先に数えない（none）", kinds.get("scripts/lib/ds-balance-read.ts") === "none", String(kinds.get("scripts/lib/ds-balance-read.ts")));
ok("#2199: 係の本体 scripts/exam-conductor.ts は宛先に数えない（none・残高の口を書かない）", kinds.get("scripts/exam-conductor.ts") === "none", String(kinds.get("scripts/exam-conductor.ts")));
// 共通の deepseekJson は答えが返った回だけ記録の1行を作る（形の決まりは script-usage-record の純関数）
{
  const s = readFileSync(join(ROOT, "scripts/lib/aix-eval-common.ts"), "utf8");
  ok("aix-eval-common: 記録は script-usage-record の形（deepseekUsageInput）と名札（aixEvalActionOf）を通す", /recordAixEvalUsage\(deepseekUsageInput\(\{[^\n]*aixEvalActionOf\(process\.argv\[1\]\)/.test(s));
  ok("aix-eval-common: 記録は cost に足した後（同じ呼び出しを数える）", s.indexOf("cost.calls++") > 0 && s.indexOf("cost.calls++") < s.indexOf("await recordAixEvalUsage("));
}
{
  const s = readFileSync(join(ROOT, "scripts/nightly-learning.ts"), "utf8");
  ok("nightly-learning: まとめの1行（llm_usage_logs への直の insert）を書かない＝1回ごとの行と二重にしない", !/from\("llm_usage_logs"\)\.insert/.test(s) && /flushAixEvalUsage\(\)/.test(s));
}
{
  // 2026-12-27（統括役 12/27 の①②）: 判定の費用は DB に書けたかを待ち、書けた時は手元に足さない・書けなかった時だけ手元に足す（1回の印を両方に）
  const s = readFileSync(join(ROOT, "scripts/brain-exam.ts"), "utf8");
  ok("brain-exam: 判定の DB の1行は書けたかを返す口（recordAltUsageChecked）で・1回の印（requestId）つき", /writeDb = \(\) => recordAltUsageChecked\(\{[^\n]*exam_judge[^\n]*requestId: reqId \}/.test(s));
  ok("brain-exam: 判定の手元の1行は書けなかった時の口（appendLocal）の中だけ・同じ印（reqId）つき", /appendLocal = \(\) => appendLocalSpend\(\{[^\n]*tool: "brain-exam-judge"[^\n]*reqId \}\)/.test(s));
  ok("brain-exam: 書き先は makeDbElseLocal が決める（DB に書けた時だけ手元に足さない）", /const judgeSpendTo = makeDbElseLocal\(/.test(s) && /await judgeSpendTo\(\{ dbOn: [^\n]*writeDb, appendLocal \}\)/.test(s));
  ok("brain-exam: 判定を書きっぱなしの口（recordAltUsage・書けたかを返さない）で書いていない＝両方に書く形に戻っていない", !/recordAltUsage\s*\(\{[^\n]*exam_judge/.test(s) && (s.match(/appendLocalSpend\(\{[^\n]*tool: "brain-exam-judge"/g) ?? []).length === 1);
}

console.log(`deepseek-direct-record: ${pass} 通過 / ${fail} 失敗（直に呼ぶ所 ${[...kinds.values()].filter((k) => k !== "none").length}・記録なしの名簿 ${UNRECORDED.length}）`);
if (fail) process.exit(1);
