// 2026-12-24 作業員W2（台帳 #1669 ②）: 積む前の関所（審査の事情の網）を $0 で数える（exam-net-gate）
// 実行: npx tsx scripts/lib/__tests__/exam-net-gate.test.ts（env 不要・全 OK で exit 0）
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sceneNetHits, decideNetGate, pcNetHits, historyNetHits, materialNetHits, netStopRecsOf, mergeNetStops, readNetStops, NET_STOPS_FILE, type NetProblem, type NetStopsFile } from "../exam-net-gate";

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

// 2026-12-25 作業員W2（#1669 ②）: ブレインが受け取る材料の全部の文で数える（場面の文＋条件の欄＋前の回の網の止まり）・brain-exam と係の関所は同じ関数
{
  const pcs: NetProblem[] = [
    { id: "a", customer: "はい", pc: { other_requests: "【網A】の事情", rent_max: 80000 } },
    { id: "b", customer: "はい", pc: { ai_summary_json: { notes: ["x", { deep: "【網B】" }] } } },
    { id: "c", customer: "はい", pc: null },
    { id: "d", context: [{ t: "【網B】" }], customer: "はい", pc: { other_requests: "【網A】" } },
  ];
  const ph = pcNetHits(pcs, fake);
  t("条件の欄（入れ子の文も）で当たる問題・数や null の欄で落ちない", ph.map((h) => `${h.id}:${h.category}:${h.where}`).join() === "a:借金:pc,b:国籍:pc,d:借金:pc", ph);
  const NOW = Date.parse("2026-12-25T20:00:00Z");
  const hist: NetStopsFile = { updatedAt: "2026-12-25T19:00:00Z", byProblem: {
    e: { at: "2026-12-25T18:00:00Z", labels: ["rt-main-1225"], reps: 1, nulls: 1, net: 1, cats: ["職業"], field: false },
    f: { at: "2026-12-25T18:00:00Z", labels: ["rt-main-1225"], reps: 1, nulls: 1, net: 1, cats: ["借金"], field: true },
    g: { at: "2026-12-20T18:00:00Z", labels: ["rt-main-1220"], reps: 1, nulls: 1, net: 1, cats: ["借金"], field: false },
    h: { at: "2026-12-25T18:00:00Z", labels: ["rt-main-1225"], reps: 2, nulls: 0, net: 0, cats: [], field: false },
    d: { at: "2026-12-25T18:00:00Z", labels: ["rt-main-1225"], reps: 1, nulls: 1, net: 1, cats: ["国籍"], field: false },
  } };
  const hh = historyNetHits([{ id: "e" }, { id: "f" }, { id: "g" }, { id: "h" }, { id: "z" }], hist, { nowMs: NOW });
  t("前の回の止まり: 欄で当たっていた止まり（f）・3日より古い（g）・止まらなかった（h）・控えに無い（z）は数えない", hh.map((h) => `${h.id}:${h.category}:${h.where}`).join() === "e:職業:history", hh);
  const all = materialNetHits([...pcs, { id: "e", customer: "はい" }, { id: "f", customer: "はい" }], { history: hist, nowMs: NOW, signal: fake });
  t("全部の文: 1問1つ・場面 → 条件の欄 → 前の回の順（d は場面で数え、前の回の止まりでは重ねない）", all.map((h) => `${h.id}:${h.where}`).join() === "d:scene,a:pc,b:pc,e:history", all);
  t("控えが無い＝場面と条件の欄だけ", materialNetHits(pcs, { signal: fake }).map((h) => h.id).join() === "d,a,b");
  // 前の回に欄で当たっていても止まらなかった問題は欄の当たりで数えない（流れた回があり止まり 0・欄の印あり・3日以内）
  const cleared: NetStopsFile = { updatedAt: "x", byProblem: {
    a: { at: "2026-12-25T18:00:00Z", labels: ["rt-main-1225"], reps: 2, nulls: 0, net: 0, cats: [], field: true },
    b: { at: "2026-12-25T18:00:00Z", labels: ["rt-main-1225"], reps: 2, nulls: 0, net: 0, cats: [], field: false },
    d: { at: "2026-12-20T18:00:00Z", labels: ["rt-main-1220"], reps: 2, nulls: 0, net: 0, cats: [], field: true },
  } };
  const mc = materialNetHits(pcs, { history: cleared, nowMs: NOW, signal: fake });
  t("前の回に欄で当たって止まらなかった a は数えない・欄の印の無い回の b と古い回の d は今の欄で数える", mc.map((h) => `${h.id}:${h.where}`).join() === "d:scene,b:pc", mc);
  const gw = decideNetGate({ total: 20, hits: all, finalClaude: false });
  t("関所の行に どこで当たったか（場面 1・条件の欄 2・前の回の止まり 1）", gw.line.includes("場面の文・条件の欄・前の回の止まり／伏せた後") && gw.line.includes("場面 1・条件の欄 2・前の回の止まり 1") && gw.measurable === 16 && !gw.hold, gw.line);
  t("where の無い当たり（前の版の数え）は前と同じ行", !g1.line.includes("条件の欄") && g1.line.includes("場面の文・伏せた後"), g1.line);
  // 控え: 口の行 → 問題ごとの止まり → 重ね書き
  const recs = netStopRecsOf([
    { label: "rt-main-1225", rows: [{ id: "q1", brainNull: true, screenStop: true, cats: ["職業"] }, { id: "q1", brainNull: true, screenStop: true, cats: ["職業", "借金"] }, { id: "q2", brainNull: false, screenStop: false }] },
    { label: "rt-on-1225", rows: [{ id: "q1", brainNull: false, screenStop: false }, { id: "q3", brainNull: true, screenStop: false }] },
  ], new Set(["q2"]), "2026-12-25T20:00:00Z");
  t("口の行の数え: 回・null・網・区分（3つまで・重ねない）・組・欄で当たる印", recs.q1.reps === 3 && recs.q1.nulls === 2 && recs.q1.net === 2 && recs.q1.cats.join() === "職業,借金" && recs.q1.labels.join() === "rt-main-1225,rt-on-1225" && !recs.q1.field && recs.q2.field && recs.q2.net === 0 && recs.q3.nulls === 1 && recs.q3.net === 0, recs);
  const merged = mergeNetStops({ updatedAt: "x", byProblem: { q1: { ...recs.q1, net: 0, at: "2026-12-24T20:00:00Z" }, q9: { ...recs.q2, at: "2026-12-24T20:00:00Z" }, old: { ...recs.q2, at: "2026-11-01T00:00:00Z" } } }, recs, "2026-12-25T20:00:00Z");
  t("重ね書き: 今の回の問題は上書き・ほかは残す・30日より古い行は落とす", merged.byProblem.q1.net === 2 && !!merged.byProblem.q9 && !merged.byProblem.old && merged.updatedAt === "2026-12-25T20:00:00Z", Object.keys(merged.byProblem));
  const dir = mkdtempSync(join(tmpdir(), "w2-netstops-"));
  t("控えが無い・壊れている＝null", readNetStops(join(dir, NET_STOPS_FILE)) === null && (writeFileSync(join(dir, "bad.json"), "{"), readNetStops(join(dir, "bad.json")) === null));
  writeFileSync(join(dir, NET_STOPS_FILE), JSON.stringify(merged));
  t("書いた控えを読み直せる", readNetStops(join(dir, NET_STOPS_FILE))?.byProblem.q1?.net === 2);
  // 同じ関数: brain-exam の積む前の関所と係の関所（realmiss-table-run --auto-gate）はどちらも materialNetHits（場面だけの sceneNetHits で関所を数えない）
  const root = join(__dirname, "..", "..", "..");
  const be = readFileSync(join(root, "scripts", "brain-exam.ts"), "utf8"), rt = readFileSync(join(root, "scripts", "realmiss-table-run.ts"), "utf8");
  const gateCall = (src: string) => (src.match(/decideNetGate\(\{[^\n]*/g) ?? []).join("\n");
  t("brain-exam の関所は materialNetHits（控え付き）", /hits: materialNetHits\(/.test(gateCall(be)) && !/sceneNetHits\(/.test(gateCall(be)) && /readNetStops\(join\(examCacheRoot\(\), NET_STOPS_FILE\)\)/.test(be), gateCall(be).slice(0, 200));
  t("係の関所も materialNetHits（控え付き）", /const hits = materialNetHits\(probs, \{ history: readNetStops\(join\(examCacheRoot\(\), NET_STOPS_FILE\)\) \}\)/.test(rt) && !/sceneNetHits\(probs\)/.test(rt));
  t("控えは2つの組が今の版で流れた時だけ書く（版が違う口の比べ直しで、新しく伏せた問題の止まりを DB の文と取り違えない）", /const sameHead = !!mn\?\.head && !!on2\?\.head && mn\.head === curHead && on2\.head === curHead;/.test(rt) && /if \(opts\.morning && sameHead\) \{/.test(rt));
  t("控えを書くのは表の比べ（両方の組の口から・前の控えに重ねる）", /const file = join\(examCacheRoot\(\), NET_STOPS_FILE\);\s*writeFileSync\(file, JSON\.stringify\(mergeNetStops\(readNetStops\(file\), recs, nowIso\)/.test(rt) && /netStopRecsOf\(\[\.\.\.nullMain, \.\.\.nullOn\]/.test(rt));
}

console.log(`\n${passed} OK / ${failed} NG`);
if (failed) process.exit(1);
