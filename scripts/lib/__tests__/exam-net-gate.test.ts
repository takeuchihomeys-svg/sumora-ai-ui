// 2026-12-24 作業員W2（台帳 #1669 ②）: 積む前の関所（審査の事情の網）を $0 で数える（exam-net-gate）
// 実行: npx tsx scripts/lib/__tests__/exam-net-gate.test.ts（env 不要・全 OK で exit 0）
import { sceneNetHits, decideNetGate, type NetProblem } from "../exam-net-gate";

let passed = 0, failed = 0;
function t(name: string, cond: boolean, extra?: unknown) {
  if (cond) { passed++; console.log("  OK  " + name); } else { failed++; console.log("  NG  " + name + (extra !== undefined ? "  " + JSON.stringify(extra).slice(0, 300) : "")); }
}

// 網は差し替えて試す（本物の網の語はここに書かない）
const fake = (t: string) => (t.includes("【網A】") ? { category: "借金" as never, word: "A" } : t.includes("【網B】") ? { category: "国籍" as never, word: "B" } : null);
const P = (id: string, ...lines: string[]): NetProblem => ({ id, context: lines.slice(0, -1).map((x) => ({ t: x })), customer: lines[lines.length - 1] ?? "" });
const ps: NetProblem[] = [P("q1", "こんにちは", "物件を探しています"), P("q2", "【網A】の話", "はい"), P("q3", "よろしく", "【網B】です"), P("q4", "【網A】", "【網B】")];
const hits = sceneNetHits(ps, fake);
t("場面の文とお客様の今の文を見る・1問1つ（最初に当たった区分）", hits.map((h) => `${h.id}:${h.category}`).join() === "q2:借金,q3:国籍,q4:借金", hits);
t("文が無い・null の行で落ちない", sceneNetHits([{ id: "x", context: [null, { t: null }], customer: null }], fake).length === 0);

const g0 = decideNetGate({ total: 132, hits: [], finalClaude: false });
t("当たる問題 0＝流す（行は書く）", !g0.hold && g0.measurable === 132 && g0.line.includes("当たる 0"), g0);
const h15 = Array.from({ length: 15 }, (_, i) => ({ id: `q${i}`, category: i < 9 ? "借金" : "国籍" }));
const g1 = decideNetGate({ total: 132, hits: h15, finalClaude: false });
t("12/23 の形（132問のうち 15）＝流す・区分と数を書く", !g1.hold && g1.measurable === 117 && g1.line.includes("借金 9") && g1.line.includes("国籍 6") && g1.line.includes("測れる 117"), g1);
const g2 = decideNetGate({ total: 3, hits: [{ id: "a", category: "借金" }, { id: "b", category: "借金" }, { id: "c", category: "職業" }], finalClaude: false });
t("全部当たる（測れる 0）＝$0 で止める", g2.hold && g2.measurable === 0 && g2.line.includes("流さない"), g2);
const h12 = Array.from({ length: 12 }, (_, i) => ({ id: `p${i}`, category: "借金" }));
const g3 = decideNetGate({ total: 20, hits: h12, finalClaude: false });
t("10問以上で測れる問題が半分に届かない（20 のうち 8）＝止める", g3.hold && g3.measurable === 8, g3);
const g4 = decideNetGate({ total: 4, hits: [{ id: "a", category: "借金" }, { id: "b", category: "借金" }, { id: "c", category: "借金" }], finalClaude: false });
t("10問より少ない組は測れる問題が1つでもあれば止めない（手で選んだ数問）", !g4.hold && g4.measurable === 1, g4);
const g5 = decideNetGate({ total: 3, hits: g2.line ? [{ id: "a", category: "借金" }, { id: "b", category: "借金" }, { id: "c", category: "職業" }] : [], finalClaude: true });
t("最後の Claude の回は止めない（網に当たっても Claude で答える）", !g5.hold && g5.line.includes("最後の Claude"), g5);
const g6 = decideNetGate({ total: 3, hits: [{ id: "a", category: "借金" }, { id: "b", category: "借金" }, { id: "c", category: "職業" }], finalClaude: false, env: { EXAM_NET_GATE: "shadow" } });
t("shadow＝止めずに「本当なら止める」と書く", !g6.hold && g6.line.includes("shadow"), g6);
const g7 = decideNetGate({ total: 3, hits: [{ id: "a", category: "借金" }], finalClaude: false, env: { EXAM_NET_GATE: "off" } });
t("off＝何もしない", !g7.hold && g7.line === "", g7);
const g8 = decideNetGate({ total: 2, hits: [{ id: "a", category: "借金" }, { id: "a", category: "国籍" }, { id: "b", category: "借金" }], finalClaude: false, force: true });
t("同じ問題の重なりは1つに数える・力ずくの印で止めない", !g8.hold && g8.measurable === 0 && g8.line.includes("FORCE"), g8);
const g9 = decideNetGate({ total: 0, hits: [], finalClaude: false });
t("問題 0＝何もしない", !g9.hold && g9.line === "");
// 2026-12-25 作業員W2（#1680・KB 061d883d）: OpenAI の余りの道で測れる見込みの問題は測れる問題に数える（網に当たる数より多くは数えない）
const g10 = decideNetGate({ total: 20, hits: h12, finalClaude: false, spareProblems: 5 });
t("余りで測れる 5問を足すと 20 のうち 13＝止めない・行に書く", !g10.hold && g10.measurable === 13 && g10.line.includes("うち OpenAI の余りで測る見込み 5"), g10);
const g11 = decideNetGate({ total: 3, hits: [{ id: "a", category: "借金" }, { id: "b", category: "借金" }, { id: "c", category: "職業" }], finalClaude: false, spareProblems: 99 });
t("余りの見込みは網に当たる数まで（全部当たる 3問＋余り 99＝測れる 3）", !g11.hold && g11.measurable === 3, g11);
const g12 = decideNetGate({ total: 20, hits: h12, finalClaude: false, spareProblems: 0 });
t("余りの見込み 0＝今まで通り（20 のうち 8＝止める）", g12.hold && g12.measurable === 8 && !g12.line.includes("余りで測る"), g12);
// 2026-12-25 作業員W2（#1707）: 係が毎晩積む前の関所は、材料が欠ける見込みの問題（写しの日に流れておらず下ごしらえもしない）も同じ線で数える。brain-exam は渡さない＝今まで通り
const g13 = decideNetGate({ total: 20, hits: [], finalClaude: false, materialGap: Array.from({ length: 12 }, (_, i) => `m${i}`) });
t("網 0・材料が欠ける見込み 12＝20 のうち 8＝止める（網が 0 でも数える）", g13.hold && g13.measurable === 8 && g13.line.includes("材料が欠ける見込み 12"), g13);
const g14 = decideNetGate({ total: 4, hits: [{ id: "a", category: "借金" }, { id: "b", category: "国籍" }], finalClaude: false, materialGap: ["b", "c"] });
t("網と材料の両方に当たる問題は1つに数える（a・b・c の3つ＝測れる 1）", !g14.hold && g14.measurable === 1, g14);
const g15 = decideNetGate({ total: 4, hits: [{ id: "a", category: "借金" }], finalClaude: false, materialGap: ["b", "c"], spareProblems: 5 });
t("OpenAI の余りが救うのは網の問題だけ（4−1−2＋1＝2）", g15.measurable === 2, g15);
const g16 = decideNetGate({ total: 20, hits: h12, finalClaude: false, materialGap: [] });
t("材料の欠けが空＝今まで通りの行", g16.line === g12.line && g16.hold === g12.hold, { g16: g16.line, g12: g12.line });
const g17 = decideNetGate({ total: 20, hits: [], finalClaude: false, materialGap: ["m1"], env: { EXAM_NET_GATE: "off" } });
t("EXAM_NET_GATE=off は材料の欠けも止めない（同じ関数）", !g17.hold && g17.line === "", g17);

console.log(`\n${passed} OK / ${failed} NG`);
if (failed) process.exit(1);
