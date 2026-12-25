// 2026-12-25 作業員W1（台帳 #1719）: 切れ目の物差し（つなぎ別・scripts/lib/link-break-metrics.ts）
// 実行: npx tsx scripts/lib/__tests__/link-break-metrics.test.ts（自己完結・LLM も DB も使わない・数は作り物）
import { linkBreaks, linkBreakLines, linkBreakBlock, linkPct, LINKS, type LbRow } from "../link-break-metrics";
import { qualityChainNightSteps } from "../exam-night-jobs";
import { readFileSync } from "node:fs";
import { join } from "node:path";

let passed = 0, failed = 0;
const t = (name: string, c: boolean, d?: unknown) => { if (c) passed++; else { failed++; console.log("  NG  " + name + (d !== undefined ? "  " + JSON.stringify(d) : "")); } };

const NOW = Date.parse("2026-12-25T22:30:00Z"); // JST 12/26 07:30 → 昨夜＝2026-12-25 の晩
const dl = (day: string, scope: string, seen: number, turns: number, gen: number): LbRow => ({ day, metric: "brain_dir_loss:all", scope, value: turns + 3, n: seen, detail: { days: 30, turns, gen_turns: gen } });
const am = (day: string, scope: string, n: number, hit: number, b: number | null, p: number | null): LbRow => ({ day, metric: "aix_match:all", scope, value: Math.round((hit / n) * 1000) / 10, n, detail: { hit, picker_rate: 80, picker_n: 10, ...(b != null ? { button_miss: b } : {}), ...(p != null ? { picker_miss: p } : {}) } });

{ // 昨夜の数えがそろう → 2つのつなぎを同じ形で
  const rows = [dl("2026-12-25", "takeuchi", 200, 30, 20), dl("2026-12-24", "takeuchi", 190, 31, 21), dl("2026-12-25", "all", 400, 70, 50), am("2026-12-25", "takeuchi", 15, 5, 7, 3), am("2026-12-25", "all", 40, 20, 15, 5)];
  const xs = linkBreaks(rows, NOW);
  t("2つのつなぎ（ブレイン→文・ブレイン→AIX）の順", xs.map((x) => x.id).join(",") === "brain_text,brain_aix");
  t("①: 手が文で消えた例 / 方向のある例・前の晩・スタッフ全体", xs[0].fresh && xs[0].cur?.broken === 30 && xs[0].cur?.seen === 200 && xs[0].prev?.day === "2026-12-24" && xs[0].all?.seen === 400, xs[0]);
  t("②: 竹内さんと違う番＝n − hit・内訳はボタンとピッカー", xs[1].cur?.broken === 10 && xs[1].cur?.seen === 15 && xs[1].cur?.parts.map(([k, n]) => `${k}${n}`).join(",") === "ボタン7,ピッカー3" && xs[1].partsOk, xs[1]);
  const lines = linkBreakLines(rows, NOW);
  t("頭の行: 晩と昨夜の数えのあるつなぎの数", lines[0].includes("2026-12-25 の晩") && lines[0].includes("昨夜の数えあり 2/2 つなぎ"), lines[0]);
  t("①の行: 15%（30/200例・うち生成で 20・前の晩 16.3% から −1.3点）〔スタッフ全体 17.5%〕", lines[1] === "  - ① ブレイン→文（ブレインの手が文で消えた）: 15%（30/200例・うち生成で 20・前の晩（2026-12-24）16.3% から −1.3点）〔スタッフ全体 17.5%（70/400例）〕", lines[1]);
  t("②の行: 66.7%（10/15番・ボタン 7・ピッカー 3・前の晩の数えなし）", lines[2] === "  - ② ブレイン→AIX（ボタン・ピッカーが竹内さんと違う）: 66.7%（10/15番・ボタン 7・ピッカー 3・前の晩の数えなし）〔スタッフ全体 50%（20/40番）〕", lines[2]);
}
{ // 止まった・形が古い・無い（数を作らない）
  const old = [{ day: "2026-12-10", metric: "brain_dir_loss:all", scope: "all", value: 32, n: 388, detail: { days: 30, gen_keys: 4 } } as LbRow, am("2026-12-10", "takeuchi", 15, 5, null, null)];
  const lines = linkBreakLines(old, NOW);
  t("①: 竹内さん本人の行が無い（12/10 は全体だけ・turns なし）＝数えが無い・最後の行の日", lines[1] === "  - ① ブレイン→文（ブレインの手が文で消えた）: 数えが無い（最後の行 2026-12-10・竹内さん本人の番の数えの形が無い）", lines[1]);
  t("②: 12/10 の行（内訳なし）は数を出し、昨夜の数えが無いと付ける", lines[2].startsWith("  - ② ブレイン→AIX（ボタン・ピッカーが竹内さんと違う）: 66.7%（10/15番・前の晩の数えなし）") && lines[2].endsWith("（⚠ 昨夜の数えが無い・最後 2026-12-10）"), lines[2]);
  t("頭の行: 昨夜の数えあり 0/2", lines[0].includes("昨夜の数えあり 0/2"));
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
}
{ // 書く側と読む側の名前が同じ（つなぎの数は晩の費用0の仕事が書く）
  const ROOT = join(__dirname, "..", "..", "..");
  const dSrc = readFileSync(join(ROOT, "scripts", "audit-brain-direction-loss.ts"), "utf8");
  const aSrc = readFileSync(join(ROOT, "scripts", "audit-aix-takeuchi-root.ts"), "utf8");
  t("書く側①: brain_dir_loss:all に竹内さん本人の行（scope takeuchi）と turns・gen_turns", /metric: "brain_dir_loss:all", scope: w, value: split\[w\]\.hands, n: split\[w\]\.seen, detail: \{ days, turns: split\[w\]\.turns, gen_turns: split\[w\]\.genTurns/.test(dSrc) && /\["takeuchi", "employee"\] as const/.test(dSrc));
  t("書く側②: aix_match:all の detail に hit・button_miss・picker_miss", /metric: "aix_match:all", scope: w, value: m\.rate, n: m\.n, detail: \{ hit: m\.hit, [^}]*button_miss: mm\.buttonMiss, picker_miss: mm\.pickerMiss/.test(aSrc));
  t("書く2本は晩の費用0の仕事にある（止まると ⚠ 昨夜の数えが無い）", ["scripts/audit-brain-direction-loss.ts", "scripts/audit-aix-takeuchi-root.ts"].every((f) => qualityChainNightSteps({}).some((s) => s.args[0] === f)));
  t("自己点検: つなぎの名簿は2本・metric は書く側の名前", LINKS.length === 2 && LINKS.map((l) => l.metric).join(",") === "brain_dir_loss:all,aix_match:all");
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
  t("読み: quality_daily のつなぎの metric と竹内さん本人・全体の scope・30日だけ", seen.includes("from:quality_daily") && seen.includes("metric:brain_dir_loss:all|aix_match:all") && seen.includes("scope:takeuchi|all") && seen.includes("day>=2026-11-25"), seen);
  t("読み: 行が読めれば2つのつなぎの行", good.length === 3 && good[1].includes("15%") && good[2].includes("66.7%"), good);
  const bad = await linkBreakBlock({ from: () => q(true) }, NOW);
  t("読み: 読めない時は1行（数を作らない）", bad.length === 1 && bad[0].startsWith("- 切れ目の物差し（つなぎ別）: 読めない（") && bad[0].includes("boom"), bad);
  console.log(`link-break-metrics: ${passed} OK / ${failed} NG`);
  if (failed) process.exit(1);
})();
