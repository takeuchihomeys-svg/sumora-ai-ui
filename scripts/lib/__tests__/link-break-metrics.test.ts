// 2026-12-25 作業員W1（台帳 #1719）: 切れ目の物差し（つなぎ別・scripts/lib/link-break-metrics.ts）
// 実行: npx tsx scripts/lib/__tests__/link-break-metrics.test.ts（自己完結・LLM も DB も使わない・数は作り物）
import { linkBreaks, linkBreakLines, linkBreakBlock, linkPct, LINKS, type LbRow } from "../link-break-metrics";
import { qualityChainNightSteps } from "../exam-night-jobs";
import { chainQualityRows, CHAIN_QUALITY_VERSION, type ChainOut } from "../reply-miss-chain";
import { AIX_ROOT_DEF } from "../aix-root-layer";
import { readFileSync } from "node:fs";
import { join } from "node:path";

let passed = 0, failed = 0;
const t = (name: string, c: boolean, d?: unknown) => { if (c) passed++; else { failed++; console.log("  NG  " + name + (d !== undefined ? "  " + JSON.stringify(d) : "")); } };

const NOW = Date.parse("2026-12-25T22:30:00Z"); // JST 12/26 07:30 → 昨夜＝2026-12-25 の晩
const dl = (day: string, scope: string, seen: number, turns: number, gen: number): LbRow => ({ day, metric: "brain_dir_loss:all", scope, value: turns + 3, n: seen, detail: { days: 30, turns, gen_turns: gen } });
// 2026-12-25 W1（#1722 ②）: ③ 統括→ブレイン（root_chain:focus:28d・n＝外れの番・value＝最初に重点で切れた番）
const rc = (day: string, scope: string, n: number, first: number, any: number, doubt: number, v = 1): LbRow => ({ day, metric: "root_chain:focus:28d", scope, value: first, n, detail: { v, ruler: "now", window: "28d", any, doubt, keys: {} } });
const am = (day: string, scope: string, n: number, hit: number, b: number | null, p: number | null): LbRow => ({ day, metric: "aix_match:all", scope, value: Math.round((hit / n) * 1000) / 10, n, detail: { hit, picker_rate: 80, picker_n: 10, ...(b != null ? { button_miss: b } : {}), ...(p != null ? { picker_miss: p } : {}) } });

{ // 昨夜の数えがそろう → 3つのつなぎを同じ形で
  const rows = [dl("2026-12-25", "takeuchi", 200, 30, 20), dl("2026-12-24", "takeuchi", 190, 31, 21), dl("2026-12-25", "all", 400, 70, 50), am("2026-12-25", "takeuchi", 15, 5, 7, 3), am("2026-12-25", "all", 40, 20, 15, 5), rc("2026-12-25", "takeuchi", 80, 12, 20, 2)];
  const xs = linkBreaks(rows, NOW);
  t("3つのつなぎ（ブレイン→文・ブレイン→AIX・統括→ブレイン）の順", xs.map((x) => x.id).join(",") === "brain_text,brain_aix,conductor_brain");
  t("③: 最初に重点で切れた番 / 外れの番・内訳はどこかで切れた番と判定の迷い（足しても切れた数にならない＝和は見ない）", xs[2].fresh && xs[2].cur?.broken === 12 && xs[2].cur?.seen === 80 && xs[2].cur?.parts.map(([k, n]) => `${k}${n}`).join(",") === "どこかで重点が切れた20,うち判定の迷い2" && xs[2].partsOk && xs[2].all === null, xs[2]);
  t("①: 手が文で消えた例 / 方向のある例・前の晩・スタッフ全体", xs[0].fresh && xs[0].cur?.broken === 30 && xs[0].cur?.seen === 200 && xs[0].prev?.day === "2026-12-24" && xs[0].all?.seen === 400, xs[0]);
  t("②: 竹内さんと違う番＝n − hit・内訳はボタンとピッカー", xs[1].cur?.broken === 10 && xs[1].cur?.seen === 15 && xs[1].cur?.parts.map(([k, n]) => `${k}${n}`).join(",") === "ボタン7,ピッカー3" && xs[1].partsOk, xs[1]);
  const lines = linkBreakLines(rows, NOW);
  t("頭の行: 晩と昨夜の数えのあるつなぎの数", lines[0].includes("2026-12-25 の晩") && lines[0].includes("昨夜の数えあり 3/3 つなぎ"), lines[0]);
  t("③の行: 15%（12/80番・どこかで重点が切れた 20・うち判定の迷い 2・前の晩の数えなし）・全体の行は無い", lines[3] === "  - ③ 統括→ブレイン（返信の外れのうち、最初に統括の重点で切れた番）: 15%（12/80番・どこかで重点が切れた 20・うち判定の迷い 2・前の晩の数えなし）", lines[3]);
  t("①の行: 15%（30/200例・うち生成で 20・前の晩 16.3% から −1.3点）〔スタッフ全体 17.5%〕", lines[1] === "  - ① ブレイン→文（ブレインの手が文で消えた）: 15%（30/200例・うち生成で 20・前の晩（2026-12-24）16.3% から −1.3点）〔スタッフ全体 17.5%（70/400例）〕", lines[1]);
  t("②の行: 66.7%（10/15番・ボタン 7・ピッカー 3・前の晩の数えなし）", lines[2] === "  - ② ブレイン→AIX（ボタン・ピッカーが竹内さんと違う）: 66.7%（10/15番・ボタン 7・ピッカー 3・前の晩の数えなし）〔スタッフ全体 50%（20/40番）〕", lines[2]);
}
{ // 止まった・形が古い・無い（数を作らない）
  const old = [{ day: "2026-12-10", metric: "brain_dir_loss:all", scope: "all", value: 32, n: 388, detail: { days: 30, gen_keys: 4 } } as LbRow, am("2026-12-10", "takeuchi", 15, 5, null, null)];
  const lines = linkBreakLines(old, NOW);
  t("①: 竹内さん本人の行が無い（12/10 は全体だけ・turns なし）＝数えが無い・最後の行の日", lines[1] === "  - ① ブレイン→文（ブレインの手が文で消えた）: 数えが無い（最後の行 2026-12-10・竹内さん本人の番の数えの形が無い）", lines[1]);
  t("②: 12/10 の行（内訳なし）は数を出し、昨夜の数えが無いと付ける", lines[2].startsWith("  - ② ブレイン→AIX（ボタン・ピッカーが竹内さんと違う）: 66.7%（10/15番・前の晩の数えなし）") && lines[2].endsWith("（⚠ 昨夜の数えが無い・最後 2026-12-10）"), lines[2]);
  t("頭の行: 昨夜の数えあり 0/3", lines[0].includes("昨夜の数えあり 0/3"));
  t("③: 行が無い＝30日に行なし", lines[3] === "  - ③ 統括→ブレイン（返信の外れのうち、最初に統括の重点で切れた番）: 数えが無い（30日に行なし）", lines[3]);
  t("行が1つも無い＝30日に行なし", linkBreakLines([], NOW).slice(1).every((l) => l.endsWith("数えが無い（30日に行なし）")));
}
{ // 悪い入力（自己点検）
  const bad = [am("2026-12-25", "takeuchi", 10, 12, 0, 0), dl("2026-12-25", "takeuchi", 10, 11, 0)];
  t("hit や消えた例が見た数より多い行は数にしない（壊れた行）", linkBreaks(bad, NOW).every((x) => x.cur === null));
  const sumBad = linkBreaks([am("2026-12-25", "takeuchi", 15, 5, 4, 3)], NOW)[1];
  t("内訳の和が切れた数と合わない時は ⚠", !sumBad.partsOk && linkBreakLines([am("2026-12-25", "takeuchi", 15, 5, 4, 3)], NOW)[2].includes("⚠ 内訳の和が合わない"));
  t("見た数 0 は割合を出さない（—）", linkPct({ broken: 0, seen: 0, parts: [] }) === null && linkBreakLines([dl("2026-12-25", "takeuchi", 0, 0, 0)], NOW)[1].includes(": —%（0/0例"));
  const dup = [dl("2026-12-25", "takeuchi", 200, 30, 20), dl("2026-12-25", "takeuchi", 200, 30, 20)];
  t("同じ晩の同じ行が2つでも前の晩にしない", linkBreaks(dup, NOW)[0].prev === null);
  t("別の scope（employee）は竹内さん本人の数に混ぜない", linkBreaks([dl("2026-12-25", "employee", 100, 50, 10)], NOW)[0].cur === null);
  t("③: 形の版が違う行・最初に切れた番が外れの番より多い行は数にしない", linkBreaks([rc("2026-12-25", "takeuchi", 80, 12, 20, 2, 2)], NOW)[2].cur === null && linkBreaks([rc("2026-12-25", "takeuchi", 10, 12, 12, 0)], NOW)[2].cur === null);
}
{ // 2026-12-30 W1（台帳 #598 (1)・統括役「毎朝の1行に「物差しを見張りに揃えた（中身の改善ではない）」と v1・v2 の両方」）: ② の行の物差しの版
  const v2r = (day: string, scope: string, n: number, hit: number, b: number, p: number, v1: Record<string, unknown> | null): LbRow => ({ day, metric: "aix_match:all", scope, value: Math.round((hit / n) * 1000) / 10, n, detail: { hit, picker_rate: 80, picker_n: 10, button_miss: b, picker_miss: p, def: "v2", ...(v1 ? { v1 } : {}) } });
  const cur = v2r("2026-12-25", "takeuchi", 265, 149, 90, 26, { n: 273, value: 49.8, hit: 136, button_miss: 95, picker_miss: 42 });
  const rows = [cur, v2r("2026-12-25", "all", 365, 199, 130, 36, { n: 377, value: 48.5, hit: 183, button_miss: 135, picker_miss: 59 }), am("2026-12-24", "takeuchi", 270, 132, 90, 48)];
  const x = linkBreaks(rows, NOW)[1];
  t("②: v2 の行に並ぶ v1（古い数え方）を読む・前の晩は v1・今の晩は v2", x.cur?.broken === 116 && x.curV1?.broken === 137 && x.curV1?.seen === 273 && x.allV1?.broken === 194 && x.prevV2 === false && x.curV2 === true, x);
  t("②の行（v2 の最初の晩）: 数は v2・前の晩との差は v1 どうし（50.2% − 51.1% ＝ −0.9点・v2 との差 −7.3 は出さない）・v1 の数を並べる",
    linkBreakLines(rows, NOW)[2] === "  - ② ブレイン→AIX（ボタン・ピッカーが竹内さんと違う）: 43.8%（116/265番・ボタン 90・ピッカー 26・前の晩（2026-12-24）51.1% から −0.9点（v1 どうし））〔スタッフ全体 45.5%（166/365番）〕〔物差しを見張りに揃えた v2（中身の改善ではない）・古い数え方 v1 では 50.2%（137/273番）・スタッフ全体 v1 51.5%（194/377番）〕", linkBreakLines(rows, NOW)[2]);
  const rows2 = [cur, v2r("2026-12-24", "takeuchi", 266, 140, 96, 30, { n: 274, value: 48.9, hit: 134, button_miss: 100, picker_miss: 40 })];
  t("②の行（前の晩も v2）: 差は v2 どうし（43.8% − 47.4% ＝ −3.6点）・「v1 どうし」は付けない・v1 の数は並べる",
    linkBreakLines(rows2, NOW)[2] === "  - ② ブレイン→AIX（ボタン・ピッカーが竹内さんと違う）: 43.8%（116/265番・ボタン 90・ピッカー 26・前の晩（2026-12-24）47.4% から −3.6点）〔物差しを見張りに揃えた v2（中身の改善ではない）・古い数え方 v1 では 50.2%（137/273番）〕", linkBreakLines(rows2, NOW)[2]);
  const am24 = am("2026-12-24", "takeuchi", 270, 132, 90, 48);
  const cross = "  - ② ブレイン→AIX（ボタン・ピッカーが竹内さんと違う）: 43.8%（116/265番・ボタン 90・ピッカー 26・前の晩（2026-12-24）は古い数え方 v1（差は出さない））";
  t("悪い入力: v2 の晩に v1 が並ばず前の晩が v1＝差を出さない（物差しをまたいで比べない）・注も出さない", linkBreakLines([v2r("2026-12-25", "takeuchi", 265, 149, 90, 26, null), am24], NOW)[2] === cross, linkBreakLines([v2r("2026-12-25", "takeuchi", 265, 149, 90, 26, null), am24], NOW)[2]);
  t("悪い入力: v1 の hit が見た数より多い・数が文字の v1 は数にしない（差も出さない）", linkBreakLines([v2r("2026-12-25", "takeuchi", 265, 149, 90, 26, { n: 10, hit: 12 }), am24], NOW)[2] === cross && linkBreakLines([v2r("2026-12-25", "takeuchi", 265, 149, 90, 26, { n: "273", hit: "136" }), am24], NOW)[2] === cross);
  const stray = am("2026-12-25", "takeuchi", 15, 5, 7, 3); stray.detail = { ...(stray.detail ?? {}), v1: { n: 20, hit: 1, button_miss: 10, picker_miss: 9 } };
  t("悪い入力: def の無い行（12/30 より前）に v1 があっても読まない（今までと同じ行）", linkBreaks([stray], NOW)[1].curV1 === null && linkBreakLines([stray], NOW)[2] === "  - ② ブレイン→AIX（ボタン・ピッカーが竹内さんと違う）: 66.7%（10/15番・ボタン 7・ピッカー 3・前の晩の数えなし）", linkBreakLines([stray], NOW)[2]);
  t("① と ③ のつなぎは物差しの版を持たない（v1 も v2 の印も無い）", [0, 2].every((i) => { const y = linkBreaks(rows, NOW)[i]; return y.curV1 === null && y.curV2 === false; }));
}
{ // 書く側と読む側の名前が同じ（つなぎの数は晩の費用0の仕事が書く）
  const ROOT = join(__dirname, "..", "..", "..");
  const dSrc = readFileSync(join(ROOT, "scripts", "audit-brain-direction-loss.ts"), "utf8");
  const aSrc = readFileSync(join(ROOT, "scripts", "audit-aix-takeuchi-root.ts"), "utf8");
  t("書く側①: brain_dir_loss:all に竹内さん本人の行（scope takeuchi）と turns・gen_turns", /metric: "brain_dir_loss:all", scope: w, value: split\[w\]\.hands, n: split\[w\]\.seen, detail: \{ days, turns: split\[w\]\.turns, gen_turns: split\[w\]\.genTurns/.test(dSrc) && /\["takeuchi", "employee"\] as const/.test(dSrc));
  t("書く側②: aix_match:all の detail に hit・button_miss・picker_miss", /metric: "aix_match:all", scope: w, value: m\.rate, n: m\.n, detail: \{ hit: m\.hit, [^}]*button_miss: mm\.buttonMiss, picker_miss: mm\.pickerMiss/.test(aSrc));
  t("書く側②（#598 (1)）: aix_match:all の detail に def（今の版＝読む側が見る \"v2\"）と v1 の n・hit・button_miss・picker_miss（② の読む名前）",
    AIX_ROOT_DEF === "v2" && /picker_miss: mm\.pickerMiss, def: AIX_ROOT_DEF, \.\.\.v1\(\{ n: m1\.n, value: m1\.rate, hit: m1\.hit, button_miss: mm1\.buttonMiss, picker_miss: mm1\.pickerMiss \}\)/.test(aSrc));
  t("書く2本は晩の費用0の仕事にある（止まると ⚠ 昨夜の数えが無い）", ["scripts/audit-brain-direction-loss.ts", "scripts/audit-aix-takeuchi-root.ts"].every((f) => qualityChainNightSteps({}).some((s) => s.args[0] === f)));
  t("自己点検: つなぎの名簿は3本・metric は書く側の名前", LINKS.length === 3 && LINKS.map((l) => l.metric).join(",") === "brain_dir_loss:all,aix_match:all,root_chain:focus:28d");
  // ③ 書く側（reply-miss-chain の chainQualityRows）の行をそのまま読む側に渡す（名前・形の版・数の向きがそろっている）
  const at = (d: number) => new Date(NOW - d * 86_400_000).toISOString();
  const o = (id: number, d: number, first: ChainOut["first"], broken: ChainOut["broken"], doubt = false): ChainOut => ({ id, at: at(d), first, broken, why: broken.map((l) => `${l}:x`), focusRef: null, doubt });
  const outs = [o(1, 3, "focus", ["focus", "gen"], true), o(2, 5, "material", ["material", "focus"]), o(3, 10, "gen", ["gen"]), o(4, 40, "focus", ["focus"]), o(5, 2, "wording", [])];
  const wr = chainQualityRows(outs, { day: "2026-12-25", recentFromMs: NOW - 28 * 86_400_000, recentDays: 28, ruler: "now", source: "test" });
  const c3 = linkBreaks(wr.map((r) => ({ ...r, value: r.value, n: r.n, detail: r.detail })), NOW)[2];
  t("書く側③: chainQualityRows の root_chain:focus:28d を読む側がそのまま読める（28日の外れ4・最初に重点 1・どこかで重点 2・迷い 1）", CHAIN_QUALITY_VERSION === 1 && c3.cur?.broken === 1 && c3.cur?.seen === 4 && c3.cur?.parts.map(([k, n]) => `${k}${n}`).join(",") === "どこかで重点が切れた2,うち判定の迷い1" && c3.fresh, c3);
  const rSrc = readFileSync(join(ROOT, "scripts", "reply-miss-chain.ts"), "utf8");
  t("書く側③: 台本は --write で今の物差し・全部の記録・点検に問題なしの時だけ・晩の鍵の日・28日が既定", /RECENT = Number\(arg\("recent"\) \|\| 28\)/.test(rSrc) && /if \(RC_RULER !== "now"\) console\.log\("書かない: /.test(rSrc) && /else if \(DAYS > 0\) console\.log\("書かない: /.test(rSrc) && /else if \(bad\.length\) console\.log\("書かない: /.test(rSrc)
    && /const day = nightKeyOf\(Date\.now\(\)\);/.test(rSrc) && /chainQualityRows\(outs, \{ day, recentFromMs: recentFrom, recentDays: RECENT, ruler: RC_RULER,/.test(rSrc) && /upsert\(q, \{ onConflict: "day,metric,scope" \}\)/.test(rSrc));
  // 朝の出力: self-improve の質のブロックで、質の仕組みの1行のすぐ後（ブレインの手が文で消える型・AIX のボタン・ピッカーの塊より前＝切れ目の最初の物差し）
  const si = readFileSync(join(ROOT, "scripts", "self-improve.ts"), "utf8").replace(/\r\n/g, "\n");
  const iQ = si.indexOf("    if (qHealth) lines.push(qHealth.line);\n"), iL = si.indexOf("await linkBreakBlock(sb as never)"), iB = si.indexOf("await brainLossBlock(sb as never)"), iA = si.indexOf("await aixRootBlock(sb as never)");
  t("朝の出力: 質の仕組みの1行の次の行で切れ目の物差し・手が消える型と AIX の塊より前", iQ > 0 && iL > iQ && si.slice(iQ, iL).split("\n").length === 2 && iB > iL && iA > iB && /import \{ linkBreakBlock \} from "\.\/lib\/link-break-metrics"/.test(si), { iQ, iL, iB, iA });
}
void (async () => {
  // 読み: 偽の DB（読む metric・scope・日の範囲・頁）
  const seen: string[] = [];
  const rows = [dl("2026-12-25", "takeuchi", 200, 30, 20), am("2026-12-25", "takeuchi", 15, 5, 7, 3)];
  const q = (err: boolean) => {
    const o: Record<string, unknown> = {};
    for (const k of ["select", "order"]) o[k] = (..._a: unknown[]) => o;
    o.in = (c: string, v: string[]) => { seen.push(`${c}:${v.join("|")}`); return o; };
    o.gte = (c: string, v: string) => { seen.push(`${c}>=${v}`); return o; };
    o.range = (a: number, b: number) => Promise.resolve(err ? { data: null, error: { message: "boom" } } : { data: rows.slice(a, b + 1), error: null });
    return o;
  };
  const good = await linkBreakBlock({ from: (tb: string) => { seen.push(`from:${tb}`); return q(false); } }, NOW);
  t("読み: quality_daily のつなぎの metric と竹内さん本人・全体の scope・30日だけ", seen.includes("from:quality_daily") && seen.includes("metric:brain_dir_loss:all|aix_match:all|root_chain:focus:28d") && seen.includes("scope:takeuchi|all") && seen.includes("day>=2026-11-25"), seen);
  t("読み: 行が読めれば3つのつなぎの行（③は行が無い＝数えが無い）", good.length === 4 && good[1].includes("15%") && good[2].includes("66.7%") && good[3].endsWith("数えが無い（30日に行なし）"), good);
  const bad = await linkBreakBlock({ from: () => q(true) }, NOW);
  t("読み: 読めない時は1行（数を作らない）", bad.length === 1 && bad[0].startsWith("- 切れ目の物差し（つなぎ別）: 読めない（") && bad[0].includes("boom"), bad);
  console.log(`link-break-metrics: ${passed} OK / ${failed} NG`);
  if (failed) process.exit(1);
})();
