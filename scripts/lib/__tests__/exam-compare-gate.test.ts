// 積む前の比べた問題の線の関所（scripts/lib/exam-compare-gate.ts）の単体テスト（LLM も DB も使わない）
// 実行: npx tsx scripts/lib/__tests__/exam-compare-gate.test.ts（全 PASS で exit 0）
import { compareGate, compareGateMode } from "../exam-compare-gate";

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean, detail = "") => { if (cond) pass++; else { fail++; console.error(`✗ ${name}${detail ? `\n   ${detail}` : ""}`); } };

ok("既定は記録だけ（warn）", compareGateMode({}) === "warn");
ok("on／off／大文字", compareGateMode({ EXAM_ADD_COMPARE_GATE: "on" }) === "on" && compareGateMode({ EXAM_ADD_COMPARE_GATE: " OFF " }) === "off" && compareGateMode({ EXAM_ADD_COMPARE_GATE: "x" }) === "warn");

// 実物 12/10 c-pair-brain-f-1210: 2問（線 3問に届かない）
const a = compareGate([{ label: "c-pair-brain-f-1210", ids: ["q597", "q594"] }], { compareLineOn: true });
ok("2問 → 線 3問に届かない", a.hits.length === 1 && a.hits[0].need === 3 && a.hits[0].why.includes("線 3問に届かない"), JSON.stringify(a));
// 実物 12/09 f-ack-addon-q572b-1209n: 1問
ok("1問 → 届かない", compareGate([{ label: "f", ids: ["q572"] }], { compareLineOn: true }).hits.length === 1);
// 実物 12/09 c-equip-defer-bringin-1209n-p2: 分けた側に狙い q034 が無い（5/5問比べたのに使えなかった）
const b = compareGate([
  { label: "c-equip-defer-bringin-1209n-p1", ids: ["q034", "q120", "q121", "q122", "q413"] },
  { label: "c-equip-defer-bringin-1209n-p2", ids: ["q137", "q011", "q372", "q563", "q413"] },
], { eff: ["q034"], guards: ["q413"], compareLineOn: true });
ok("分けた側に狙いが0 → p2 だけ出す", b.hits.length === 1 && b.hits[0].label.endsWith("-p2") && b.hits[0].why.includes("狙い（--eff=q034）が1つも入っていない"), JSON.stringify(b));
// 使える依頼は出さない（3問・5問・守り付き）
ok("3問 → 出さない", compareGate([{ label: "x", ids: ["q1", "q2", "q3"] }], { compareLineOn: true }).hits.length === 0);
ok("5問・守り1・狙いあり → 出さない", compareGate([{ label: "x", ids: ["q1", "q2", "q3", "q4", "q5"] }], { eff: ["q1"], guards: ["q5"], compareLineOn: true }).hits.length === 0);
ok("守りだけ → 出す", compareGate([{ label: "x", ids: ["q1", "q2", "q3"] }], { guards: ["q1", "q2", "q3"], compareLineOn: true }).hits[0]?.why === "守りの問題だけ");
// 線を使わない作業ツリー・掘りは何も出さない（今の判断のまま）
ok("線が off → 出さない", compareGate([{ label: "x", ids: ["q1"] }], { compareLineOn: false }).hits.length === 0);
ok("掘り → 出さない", compareGate([{ label: "x", ids: ["q1"] }], { compareLineOn: true, dig: true }).hits.length === 0);
ok("行の文に本数と名前", a.line.startsWith("全部解けても判断に使えない依頼 1本: c-pair-brain-f-1210（"), a.line);
ok("空の分けは数えない", compareGate([{ label: "x", ids: [] }], { compareLineOn: true }).hits.length === 0);

console.log(`exam-compare-gate: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
