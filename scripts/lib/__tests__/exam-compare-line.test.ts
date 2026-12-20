// 比べた問題の線（scripts/lib/exam-compare-line.ts）の単体テスト（LLM も DB も使わない）
// 実行: npx tsx scripts/lib/__tests__/exam-compare-line.test.ts（全 PASS で exit 0）
import { compareLine, compareLineEffOn, missReasonOf } from "../exam-compare-line";

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean, detail = "") => { if (cond) pass++; else { fail++; console.error(`✗ ${name}${detail ? `\n   ${detail}` : ""}`); } };

ok("スイッチは既定 off", !compareLineEffOn({}) && compareLineEffOn({ EXAM_COMPARE_LINE_EFF: "on" }));
// 12/09 areaunread-p1: 5問（守り q187＝従業員の番で回らず）・4問比べた
const a = compareLine({ ids: ["q065", "q336", "q008", "q110", "q187"], compared: ["q065", "q336", "q008", "q110"], guards: ["q187"], reasons: { q187: "従業員の番" } });
ok("守りだけ欠け・狙い全部・4/5≥4 → 使う", a.usable && a.need === 4 && a.guardMissing.join() === "q187" && a.line.includes("守り 1問欠け"), JSON.stringify(a));
ok("欠けは名前と理由を出す", a.missNote === "欠け: q187（従業員の番）");
// movein-p1: 5問・2問比べた
const m = compareLine({ ids: ["q071", "q097", "q109", "q137", "q150"], compared: ["q071", "q109"], reasons: { q097: "網の null", q137: "網の null", q150: "網の null" } });
ok("狙いが欠ける → 使わない・狙いの欠けを出す", !m.usable && m.line.includes("狙いの欠け q097,q137,q150"), m.line);
// --eff が狙いを絞る: 狙い2問は比べた・比べた 4/5
const e = compareLine({ ids: ["q1", "q2", "q3", "q4", "q5"], compared: ["q1", "q2", "q3", "q4"], eff: ["q1", "q2"] });
ok("--eff の狙いが全部比べられ・8割以上なら使う（守りでない問題の欠けでも）", e.usable && e.targets.join() === "q1,q2");
ok("--eff の狙いが欠けたら使わない", !compareLine({ ids: ["q1", "q2", "q3", "q4", "q5"], compared: ["q2", "q3", "q4", "q5"], eff: ["q1"] }).usable);
ok("3問未満は使わない（2/2 でも線 3）", !compareLine({ ids: ["q1", "q2"], compared: ["q1", "q2"] }).usable);
ok("8割に足りなければ使わない（10問で7問）", !compareLine({ ids: ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j"], compared: ["a", "b", "c", "d", "e", "f", "g"], eff: ["a"] }).usable);
ok("理由: 従業員の番（両方なし）", missReasonOf({ cur: "なし", base: "なし", employee: true }) === "従業員の番");
ok("理由: 網の null", missReasonOf({ cur: "網", base: "網", employee: false }) === "網の null" && missReasonOf({ cur: "ok", base: "網", employee: false }) === "網の null");
ok("理由: 前の基準なし", missReasonOf({ cur: "ok", base: "なし", employee: false }) === "前の基準なし");
ok("理由: 今の回なし", missReasonOf({ cur: "なし", base: "ok", employee: false }) === "今の回なし");
ok("理由: その他の失敗", missReasonOf({ cur: "null", base: "ok", employee: false }) === "その他の失敗");

console.log(fail ? `FAIL ${fail}（PASS ${pass}）` : `ALL PASS ${pass}`);
process.exit(fail ? 1 : 0);
