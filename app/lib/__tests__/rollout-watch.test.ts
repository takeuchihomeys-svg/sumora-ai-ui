// app/lib/__tests__/rollout-watch.test.ts — 段階のスイッチの夜の見張りの判断
//   実行: npx tsx app/lib/__tests__/rollout-watch.test.ts
import { decideRollout, watchedSwitches, isMatchVerdict, isJudgedVerdict, rolloutWatchMode, rolloutWatchEffectiveMode, rollbackLedgerLine, withLedgerLine, pctWindowStartMs, tableAllSinceMs, overrideSinceMs, diffSePt, judgeShadow, marksOfMtk, rolloutShadowRows, rolloutSeLineRows, prevOverOf, seLineDecision, seLineKey, SE_LINE_K, SE_LINE_LONG_DAYS, type ShadowTurn, type SeLineEntry } from "../rollout-watch";
let pass = 0, fail = 0;
const t = (name: string, ok: boolean) => { if (ok) { pass++; console.log(`  OK  ${name}`); } else { fail++; console.log(`  NG  ${name}`); } };
const pct10 = { kind: "pct", pct: 10 } as const, all = { kind: "all" } as const;
t("6pt 下がれば pct:10 → yuma", (() => { const d = decideRollout({ name: "X", stage: pct10, on: { n: 50, match: 30 }, off: { n: 50, match: 33 }, mode: "pct" }); return d.action === "down" && d.to === "yuma" && d.dropPt === 6; })());
t("4pt なら残す", decideRollout({ name: "X", stage: pct10, on: { n: 50, match: 31 }, off: { n: 50, match: 33 }, mode: "pct" }).action === "keep");
t("数が足りなければ戻さない", decideRollout({ name: "X", stage: pct10, on: { n: 19, match: 0 }, off: { n: 50, match: 40 }, mode: "pct" }).action === "thin");
t("all の前後比べは線 8pt（6pt は残す）", decideRollout({ name: "X", stage: all, on: { n: 50, match: 30 }, off: { n: 50, match: 33 }, mode: "all_change" }).action === "keep");
t("all の前後比べで 10pt 下がれば pct:50", decideRollout({ name: "X", stage: all, on: { n: 50, match: 28 }, off: { n: 50, match: 33 }, mode: "all_change" }).to === "pct:50");
t("良くなった時は残す", decideRollout({ name: "X", stage: pct10, on: { n: 50, match: 45 }, off: { n: 50, match: 30 }, mode: "pct" }).action === "keep");
t("見張る名前は pct・all の _STAGE だけ", watchedSwitches({ A_STAGE: "pct:10", B_STAGE: "yuma", C_STAGE: "all", D: "on", E_STAGE: "off" }).join(",") === "A,C");
t("一致は same・same_meaning", isMatchVerdict("same") && isMatchVerdict("same_meaning") && !isMatchVerdict("partial"));
t("na・未判定は数えない", !isJudgedVerdict("na") && !isJudgedVerdict(null) && isJudgedVerdict("different"));
t("既定 off", rolloutWatchMode({}) === "off" && rolloutWatchMode({ ROLLOUT_WATCH: "dry" }) === "dry");
// 2027-01-01 統括役（#2236・KB ea6e70ef）: 戻しの門は段の表で読む（env dry のまま8晩戻しが書かれなかった）。env off は非常口
t("門: env dry でも表の段が on なら on（12/24〜01/01 の抜けの直し）", rolloutWatchEffectiveMode({ ROLLOUT_WATCH: "dry" }, true) === "on");
t("門: 表の段が off なら env のまま（dry は見るだけ・空は off）", rolloutWatchEffectiveMode({ ROLLOUT_WATCH: "dry" }, false) === "dry" && rolloutWatchEffectiveMode({}, false) === "off");
t("門: env off は表が on でも止める（非常口）・env on は表が off でも on", rolloutWatchEffectiveMode({ ROLLOUT_WATCH: " OFF " }, true) === "off" && rolloutWatchEffectiveMode({ ROLLOUT_WATCH: "on" }, false) === "on");
t("門: env が空で表が on なら on", rolloutWatchEffectiveMode({}, true) === "on");
const RB = rollbackLedgerLine({ name: "SW_X", from: "pct:50", to: "pct:10", why: "一致 on 50%・off 60%" }, "01/02 03:40");
t("台帳の1行: 日時・係・名前・段の前後・理由・次の手", RB.startsWith("[01/02 03:40 rollout-watch]") && RB.includes("SW_X を pct:50 → pct:10") && RB.includes("一致 on 50%") && RB.includes("測り直して"));
t("台帳の1行: 【線】の行は線の次に入れる（線を押し下げない）", withLedgerLine("【線】数が届くまで閉じない\n[前の1行]", "L") === "【線】数が届くまで閉じない\nL\n[前の1行]" && withLedgerLine("【線】だけ", "L") === "【線】だけ\nL");
t("台帳の1行: 線の無い行・空の行は頭に", withLedgerLine("[前]", "L") === "L\n[前]" && withLedgerLine(null, "L") === "L" && withLedgerLine("", "L") === "L");
// 2026-12-23 統括役（KB 4704e294）: 段の表で pct にした物が見張られていなかった
const NOW = Date.parse("2026-12-23T10:00:00Z"), H = 3_600_000, D = 24 * H;
const roster = [{ name: "R1", defaultStage: { kind: "off" } as const }, { name: "R2", defaultStage: { kind: "off" } as const }, { name: "R3", defaultStage: { kind: "all" } as const }];
const tbl = [
  { switch_name: "R1", stage: "pct:10", updated_at: new Date(NOW - 2 * H).toISOString() },
  { switch_name: "R2", stage: "yuma", updated_at: new Date(NOW - D).toISOString() },
  { switch_name: "T_NEW_ALL", stage: "all", updated_at: new Date(NOW - 2 * D).toISOString() },
  { switch_name: "T_OLD_ALL", stage: "all", updated_at: new Date(NOW - 30 * D).toISOString() },
  { switch_name: "T_PCT50", stage: "pct:50", updated_at: new Date(NOW - 10 * D).toISOString() },
  { switch_name: "T_BAD", stage: "nonsense", updated_at: new Date(NOW - H).toISOString() },
];
const w = watchedSwitches({}, roster, tbl, NOW);
t("表の pct:10 の名前は見張る（前は表を読まずに外れていた）", w.includes("R1"));
t("表の yuma・読めない段は見張らない", !w.includes("R2") && !w.includes("T_BAD"));
t("表の all は7日以内に変えた物だけ", w.includes("T_NEW_ALL") && !w.includes("T_OLD_ALL"));
t("表の pct は古くても見張る", w.includes("T_PCT50"));
t("コードの既定 all の名簿の物は前と同じに見張る", w.includes("R3"));
t("表を渡さない時は前と同じ答え", watchedSwitches({ A_STAGE: "pct:10" }, roster).join(",") === "A,R3");
t("pct の比べの始まりは表で段を変えた時（7日より新しい時）", pctWindowStartMs("R1", tbl, NOW) === NOW - 2 * H);
t("表で段を変えたのが7日より前なら直近7日", pctWindowStartMs("T_PCT50", tbl, NOW) === NOW - 7 * D);
t("表の行が無い物は直近7日", pctWindowStartMs("NONE", tbl, NOW) === NOW - 7 * D);
t("表の all の時刻", tableAllSinceMs("T_NEW_ALL", tbl) === NOW - 2 * D && tableAllSinceMs("R1", tbl) === null && tableAllSinceMs("NONE", tbl) === null);
t("時刻の読めない行は null", overrideSinceMs("X", [{ switch_name: "X", stage: "pct:10", updated_at: "bad" }]) === null && overrideSinceMs("X", [{ switch_name: "X", stage: "pct:10" }]) === null);
// 2026-12-24 作業員W1（統括役の頼み）: 影の判定（記録だけ）— (b) 番の数に応じた線・(a) 印の付いた番だけ
const pct50 = { kind: "pct", pct: 50 } as const;
const G = (n: number, match: number) => ({ n, match });
t("差の標準誤差（合わせた一致率）: 64番と62番・6割で約 8.7pt／0番は null", (() => { const se = diffSePt(G(64, 36), G(62, 42))!; return Math.abs(se - 8.65) < 0.1 && diffSePt(G(0, 0), G(10, 5)) === null; })());
// 12/24 の手元の当て（本番の数）: 今の判定は down・影は線が2×標準誤差で keep
t("実物 AREA_MODE_DIST_MORE（on 36/64・off 42/62・11.5pt 下がる）: 今は down・影の線 17.3pt で keep", (() => {
  const now = decideRollout({ name: "A", stage: pct50, on: G(64, 36), off: G(62, 42), mode: "pct" });
  const s = judgeShadow(G(64, 36), G(62, 42), "pct", 20);
  return now.action === "down" && s.action === "keep" && s.linePt === 17.3 && s.dropPt === 11.5;
})());
t("影でも大きく下がれば down（200番ずつ・6割→4割＝20pt・線は今の 5pt より大きい 10pt）", (() => { const s = judgeShadow(G(200, 80), G(200, 120), "pct", 20); return s.action === "down" && s.linePt! > 5 && s.linePt! < 10.5; })());
t("番が多いと線は今の 5pt（下限）", judgeShadow(G(5000, 2500), G(5000, 2750), "pct", 20).linePt === 5);
t("all の前後比べの下限は 8pt", judgeShadow(G(5000, 2500), G(5000, 2500), "all_change", 20).linePt === 8);
t("影でも番が少なければ thin（判断しない）", judgeShadow(G(19, 0), G(50, 40), "pct", 20).action === "thin");
t("判断の印: 「名,名」と「名:数」・空", (() => { const m = marksOfMtk("check_partial_ack_close,move_in_line:52, core_ledger"); return m.has("check_partial_ack_close") && m.has("move_in_line") && m.has("core_ledger") && !m.has("move_in_line:52") && marksOfMtk(null).size === 0; })());
// 印の付いた番だけ: on の印の番と、同じ場面の off の番だけで比べる
const T = (c: string, v: string, scene: string | null, d: string | null): ShadowTurn => ({ conversationId: c, verdict: v, sceneKey: scene, decisionId: d });
const onRows: ShadowTurn[] = [
  ...Array.from({ length: 10 }, (_, i) => T(`c${i}`, "same", "返信:お礼", `d${i}`)), // 印のある番 10（全部一致）
  ...Array.from({ length: 30 }, (_, i) => T(`e${i}`, i < 5 ? "same" : "different", "返信:質問", `x${i}`)), // 印の無い番 30（5一致）
];
const offRows: ShadowTurn[] = [
  ...Array.from({ length: 12 }, (_, i) => T(`f${i}`, i < 6 ? "same" : "different", "返信:お礼", null)), // 同じ場面 12（6一致）
  ...Array.from({ length: 30 }, (_, i) => T(`g${i}`, i < 25 ? "same" : "partial", "返信:質問", null)), // 別の場面 30（25一致）
];
const marksOfDecision = new Map(Array.from({ length: 10 }, (_, i) => [`d${i}`, new Set(["check_partial_ack_close", "core_ledger"])] as const));
const nowD = decideRollout({ name: "CPA", stage: pct50, on: G(40, 15), off: G(42, 31), mode: "pct" });
const rows = rolloutShadowRows([{ name: "CPA", stage: pct50, mode: "pct", onRows, offRows, now: nowD }, { name: "NOMARK", stage: pct50, mode: "pct", onRows, offRows, now: nowD }], (n) => (n === "CPA" ? "check_partial_ack_close" : null), marksOfDecision);
t("印のある物: 全部の番では down（37.5% と 73.8%）でも、印の番 10/10 と同じ場面の off 6/12 なら keep", (() => { const r = rows[0]; return nowD.action === "down" && r.all.action === "down" && r.marked!.action === "keep" && r.marked!.on.n === 10 && r.marked!.off.n === 12 && r.marked!.markedTurns === 10 && r.marked!.scenes === 1 && r.shadow === "keep" && r.differs; })());
t("印の無い物は全部の番（影の線）のまま・印の欄は null", (() => { const r = rows[1]; return r.marked === null && r.shadow === r.all.action; })());
t("印の番が少なければ影は thin（今の判定は変えない＝記録だけ）", (() => { const few = new Map([["d0", new Set(["check_partial_ack_close"])]] as const); const r = rolloutShadowRows([{ name: "CPA", stage: pct50, mode: "pct", onRows, offRows, now: nowD }], () => "check_partial_ack_close", few)[0]; return r.marked!.action === "thin" && r.shadow === "thin" && r.now.action === "down"; })());
t("all の前後比べは印で絞らない（前の週に印が無い）", rolloutShadowRows([{ name: "CPA", stage: all, mode: "all_change", onRows, offRows, now: nowD }], () => "check_partial_ack_close", marksOfDecision)[0].marked === null);
// ── 新しい線（2026-12-24 W1・台帳 #1591・統括役の決め 1）──────────────
t("判断の印: 名の中の「:」は残す（company_fact:viewing_area）・後ろの「:数」だけ外す", (() => { const m = marksOfMtk("company_fact:viewing_area,company_fact:credit_card:3, plain"); return m.has("company_fact:viewing_area") && m.has("company_fact:credit_card") && !m.has("company_fact") && m.has("plain") && m.size === 3; })());
t("新しい線の倍数は 2.5・印の番を積む窓は28日", SE_LINE_K === 2.5 && SE_LINE_LONG_DAYS === 28);
t("実物 AREA_MODE_DIST_MORE（11.5pt）: 新しい線は 2.5×SE 8.7＝21.6pt で keep", (() => { const s = judgeShadow(G(64, 36), G(62, 42), "pct", 20, SE_LINE_K); return s.action === "keep" && s.linePt === 21.6; })());
const rowsOf = (n: number, match: number, tag: string, scene: string | null = "返信:質問", dec: (i: number) => string | null = () => null): ShadowTurn[] => Array.from({ length: n }, (_, i) => T(`${tag}${i}`, i < match ? "same" : "different", scene, dec(i)));
const pct50e = (name: string, on: ShadowTurn[], off: ShadowTurn[], extra: Partial<SeLineEntry> = {}): SeLineEntry => { const nowDec = decideRollout({ name, stage: pct50, on: G(on.length, on.filter((r) => r.verdict === "same").length), off: G(off.length, off.filter((r) => r.verdict === "same").length), mode: "pct" }); return { name, stage: pct50, mode: "pct", onRows: on, offRows: off, now: nowDec, ...extra }; };
const bigOn = rowsOf(200, 80, "on"), bigOff = rowsOf(200, 120, "off"); // 40% と 60%＝20pt・SE 5.0pt・線 12.5pt
const night1 = rolloutSeLineRows([pct50e("BIG", bigOn, bigOff)], () => null, new Map(), new Map());
t("1晩目: 線を超えても前の晩の記録が無ければ keep（over は true・prevOver は null）", night1[0].over === true && night1[0].shadow === "keep" && night1[0].prevOver === null && night1[0].line === "se" && night1[0].basis === "all" && night1[0].all.linePt === 12.5);
const prev1 = prevOverOf(JSON.parse(JSON.stringify(night1)));
t("前の晩の読み: 記録（JSON）から名前と段の鍵で over を読む", prev1.get(seLineKey("BIG", "pct:50")) === true && prev1.size === 1);
const night2 = rolloutSeLineRows([pct50e("BIG", bigOn, bigOff)], () => null, new Map(), prev1);
const dec2 = seLineDecision(night2[0], pct50);
t("2晩続けて超えたら down（pct:50 → pct:10）", night2[0].shadow === "down" && night2[0].prevOver === true && dec2.action === "down" && dec2.to === "pct:10" && dec2.dropPt === 20 && /2晩続けて/.test(dec2.why));
t("前の晩が超えていなければ keep", rolloutSeLineRows([pct50e("BIG", bigOn, bigOff)], () => null, new Map(), new Map([[seLineKey("BIG", "pct:50"), false]]))[0].shadow === "keep");
t("前の晩が別の段（pct:10）の超えなら続けてにしない（keep）", rolloutSeLineRows([pct50e("BIG", bigOn, bigOff)], () => null, new Map(), new Map([[seLineKey("BIG", "pct:10"), true]]))[0].shadow === "keep");
t("前の晩の読み: 前の線の形の行（line なし）・壊れた記録は読まない", prevOverOf([{ name: "BIG", from: "pct:50", over: true }, { name: "X", line: "se", over: true }, null]).size === 0 && prevOverOf({ error: "x" }).size === 0 && prevOverOf(undefined).size === 0);
t("今の線（5pt）なら down の小さな差（7pt・64番ずつ）は新しい線で keep（over も false）", (() => { const r = rolloutSeLineRows([pct50e("SMALL", rowsOf(64, 36, "a"), rowsOf(62, 39, "b"))], () => null, new Map(), new Map([[seLineKey("SMALL", "pct:50"), true]]))[0]; return r.now.action === "down" && r.over === false && r.shadow === "keep" && r.differs; })());
// 印の番は段を変えた時から積む（7日の窓で3番しか無くても、積んだ12番で判定）
const mk = new Map(Array.from({ length: 12 }, (_, i) => [`m${i}`, new Set(["mark_x"])] as const));
const weekOn = [...rowsOf(3, 3, "w", "返信:お礼", (i) => `m${i}`), ...rowsOf(40, 20, "wn")], weekOff = [...rowsOf(12, 6, "wo", "返信:お礼"), ...rowsOf(40, 30, "wf")];
const longOn = [...rowsOf(12, 2, "l", "返信:お礼", (i) => `m${i}`), ...rowsOf(80, 40, "ln")], longOff = [...rowsOf(30, 24, "lo", "返信:お礼"), ...rowsOf(80, 60, "lf")];
t("印の番: 7日だけ（3番）なら thin", rolloutSeLineRows([pct50e("MK", weekOn, weekOff)], () => "mark_x", mk, new Map())[0].shadow === "thin");
const mkRow = rolloutSeLineRows([pct50e("MK", weekOn, weekOff, { longOnRows: longOn, longOffRows: longOff })], () => "mark_x", mk, new Map())[0];
t("印の番: 段の時から積んだ12番（2/12）と同じ場面の off 30番（24/30）で判定＝線を超える（1晩目は keep）", mkRow.basis === "marked" && mkRow.marked!.on.n === 12 && mkRow.marked!.off.n === 30 && mkRow.marked!.markedTurns === 12 && mkRow.over === true && mkRow.shadow === "keep");
t("印の番が thin の時は、全部の番が線を超えても下げない（印の番で決める）", (() => { const r = rolloutSeLineRows([pct50e("MK", bigOn, bigOff)], () => "mark_x", new Map(), new Map([[seLineKey("MK", "pct:50"), true]]))[0]; return r.all.action === "down" && r.shadow === "thin" && r.over === false; })());
// all の前後比べ: 後ろが3日・40番そろうまで判定しない
const allE = (afterDays: number, on: ShadowTurn[]): SeLineEntry => ({ name: "AL", stage: all, mode: "all_change", onRows: on, offRows: rowsOf(200, 150, "bf"), now: decideRollout({ name: "AL", stage: all, on: G(on.length, on.filter((r) => r.verdict === "same").length), off: G(200, 150), mode: "all_change" }), afterDays });
t("all の前後比べ: 後ろが2日なら大きく下がっても thin", rolloutSeLineRows([allE(2, rowsOf(120, 30, "af"))], () => "mark_x", mk, new Map())[0].shadow === "thin");
t("all の前後比べ: 3日でも後ろが39番なら thin", rolloutSeLineRows([allE(3.2, rowsOf(39, 5, "af"))], () => "mark_x", mk, new Map())[0].shadow === "thin");
t("all の前後比べ: 3日・40番から判定（印では絞らない・線は max(8pt, 2.5×SE)）", (() => { const r = rolloutSeLineRows([allE(3.5, rowsOf(120, 30, "af"))], () => "mark_x", mk, new Map())[0]; return r.marked === null && r.basis === "all" && r.over === true && r.shadow === "keep" && r.all.linePt! >= 8; })());
t("all の前後比べの down は pct:50 へ", (() => { const r = rolloutSeLineRows([allE(4, rowsOf(120, 30, "af"))], () => null, new Map(), new Map([[seLineKey("AL", "all"), true]]))[0]; const d = seLineDecision(r, all); return d.action === "down" && d.to === "pct:50"; })());
t("thin の判断は dropPt を出さない・keep は差を残す", (() => { const th = seLineDecision(rolloutSeLineRows([pct50e("MK", weekOn, weekOff)], () => "mark_x", mk, new Map())[0], pct50); const kp = seLineDecision(night1[0], pct50); return th.action === "thin" && th.dropPt === null && kp.action === "keep" && kp.dropPt === 20; })());
console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
