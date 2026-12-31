// scripts/route-first-compare.ts — A8 道を先に決めてから、その道の中で地図の位置ごとに竹内さんの過去の一手を引く（台帳 #1726 A8・LLM 0・DB 0・本文なし・会話 id は出さない）
//
// 2026-12-25 作業員W2（統括役 12/25 19:30）。純関数と理解の書面は scripts/lib/route-first-compare.ts の頭。
//   読む（全部手元・書かない）: <dir>/turns.jsonl・convs.jsonl・summary.json（表）・<dir>/turn-pickers.jsonl（#1736・無ければボタン＋ピッカーの粒は空）・
//         <exam-cache>/rag-compare/brain-moves.json（rag-vector-compare --fetch の見張りの番の brain_action・無ければ (c) は出さない）
//   書く: <exam-cache>/rag-compare/A8-<表の日>-<地図の版>.json（固定の写しの中は書かない）
// 実行: npx tsx scripts/route-first-compare.ts --dir=<固定の写し> [--out=<結果の json>]
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { execFileSync } from "node:child_process";
import { DEFAULT_OPTS, type CmpTurn } from "./lib/rag-map-compare";
import { matchRowsToTurns, brainActOf } from "./lib/rag-vector-compare";
import { currentMapVocab, tableMapVersionOf } from "./lib/route-map-version";
import { R_METHOD_NOTE, SUBSETS, fixedBroken, rfBrier, rfDiffCI, rfHitRow, routeFirstRecords, routeHit, turnKeyOf, type RGrain, type RMethod, type RfRec } from "./lib/route-first-compare";
import { OUTCOME_LABELS, type Milestones } from "./lib/turn-outcomes";
import { PICK_KNOWN, type TurnPick } from "./lib/turn-pickers";

const argv = process.argv.slice(2);
const arg = (k: string, d = "") => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
/** scripts/lib/llm-cassette.examCacheRoot と同じ決まり（LLM の口を読み込まないために写した・rag-map-compare と同じ） */
function cacheRoot(): string {
  const e = String(process.env.EXAM_CACHE_DIR ?? "").trim();
  if (e) return resolve(e);
  try { return join(dirname(execFileSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { stdio: ["ignore", "pipe", "ignore"] }).toString().trim()), ".claude", "exam-cache"); }
  catch { return resolve("scripts/.exam-cache"); }
}
const readJsonl = <T>(f: string): T[] => readFileSync(f, "utf8").split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l) as T);
type BrainFile = { at: string; rows: Array<{ conv: string; sec: number; a: string | null }> };

function main() {
  const dir = arg("dir");
  if (!dir) throw new Error("--dir=<固定の写し> が要る");
  const turnsAll = readJsonl<CmpTurn>(join(dir, "turns.jsonl"));
  const convs = readJsonl<{ conv: string; milestones?: Milestones }>(join(dir, "convs.jsonl"));
  const summary = JSON.parse(readFileSync(join(dir, "summary.json"), "utf8")) as { at?: string; mapVersion?: unknown };
  const snapshotMs = Date.parse(summary.at ?? "");
  if (!Number.isFinite(snapshotMs)) throw new Error("summary.json の at が読めない（表を作った時刻）");
  const ms = new Map(convs.map((c) => [c.conv, c.milestones ?? {}]));
  const turns = turnsAll.filter((t) => t.scope === "in");
  const map = tableMapVersionOf(summary, turns, currentMapVocab());
  const L: string[] = [];
  // ── #1736 のボタン＋ピッカー ──
  const tpFile = join(dir, "turn-pickers.jsonl");
  const pick = new Map<string, string | null>();
  let tpNote = "無し（#1736 の --run の後に流し直す）";
  if (existsSync(tpFile)) {
    const tps = readJsonl<TurnPick>(tpFile);
    for (const p of tps) pick.set(turnKeyOf(p.conv, p.at), PICK_KNOWN.has(p.status) ? p.key : null);
    tpNote = `AIX の番 ${tps.length}・分かる ${tps.filter((p) => PICK_KNOWN.has(p.status)).length}`;
  }
  // ── ブレインの実際の道（見張りの番・09/06〜） ──
  const bf = join(cacheRoot(), "rag-compare", "brain-moves.json");
  const brain = new Map<string, string>();
  let brNote = "無し（夜に rag-vector-compare --fetch）";
  if (existsSync(bf)) {
    const b = JSON.parse(readFileSync(bf, "utf8")) as BrainFile;
    const rows = b.rows.map((r) => ({ conv: r.conv, atMs: r.sec * 1000, a: r.a }));
    // 全部の番（申込の後も）に当てる＝見張りの番が、その番の後の別の竹内さんの番に付かない
    const m = matchRowsToTurns(rows, turnsAll);
    const byAtMs = new Map(turnsAll.map((t) => [`${t.conv}|${Date.parse(t.at)}`, t]));
    let none = 0;
    for (const [k, ri] of m.byTurn) {
      const t = byAtMs.get(k);
      const a = brainActOf(rows[ri].a);
      if (!t || t.scope !== "in") continue;
      if (!a) { none++; continue; }
      brain.set(turnKeyOf(t.conv, t.at), a);
    }
    brNote = `${b.at} の ${b.rows.length}行・番に当たった ${m.byTurn.size}（一手あり ${brain.size}・回っていない ${none}）・会話が表に無い ${m.noConv}・7日の外 ${m.outside}`;
  }
  const recs = routeFirstRecords(turns, ms, snapshotMs, { pick, brain }, DEFAULT_OPTS);
  L.push(`# A8 道を先に決めてから引く（#1726・LLM 0・DB 0）表 ${summary.at}（${dir}・地図の版 ${map.v}）・竹内さんの番（申込より前）${turns.length}・数えた番 ${recs.length}（A1 と同じ・会話 ${new Set(recs.map((r) => r.conv)).size}）`);
  L.push(`ボタン＋ピッカー（#1736）: ${tpNote}`);
  L.push(`ブレインの実際の道: ${brNote}`);
  for (const [m, note] of Object.entries(R_METHOD_NOTE)) L.push(`  ${m}: ${note}`);
  const row = (xs: ReadonlyArray<RfRec>, g: RGrain, ms8: ReadonlyArray<RMethod>) => ms8.map((m) => `${m} ${rfHitRow(xs, m, g).map((v) => (v === null ? "—" : v)).join("/")}`).join(" → ");
  const fb = (xs: ReadonlyArray<RfRec>, g: RGrain, k: number, ms8: ReadonlyArray<RMethod>) => ms8.filter((m) => m !== "A1").map((m) => { const x = fixedBroken(xs, "A1", m, g, k); return `${m} +${x.fixed}/−${x.broken}`; }).join("・");
  const ci = (xs: ReadonlyArray<RfRec>, m: RMethod, g: RGrain, k: number) => { const c = rfDiffCI(xs, "A1", m, g, k); return c.diff === null ? "—" : `${c.diff}（${c.lo}〜${c.hi}・n${c.n}）`; };
  const block = (name: string, xs: ReadonlyArray<RfRec>, ms8: ReadonlyArray<RMethod>) => {
    const rep = xs.filter(SUBSETS.reply), aix = xs.filter(SUBSETS.aix), ap = xs.filter(SUBSETS.aixPick);
    L.push(`\n## ${name}（${xs.length}番・会話 ${new Set(xs.map((r) => r.conv)).size}・返信 ${rep.length}・AIX ${aix.length}・ピッカーの分かる AIX ${ap.length}）`);
    const rb = routeHit(xs, "b"), rc = routeHit(xs, "c");
    L.push(`  道の当たり: (b) 地図の駅の多さ ${rb.pct}%（${rb.n}）${rc.n ? `・(c) ブレイン ${rc.pct}%（${rc.n}）` : ""}・返信の番で (b) ${routeHit(rep, "b").pct}%・AIX の番で (b) ${routeHit(aix, "b").pct}%`);
    L.push(`  返信の番の返信の型 1〜4つ目: ${row(rep, "kind", ms8)}`);
    L.push(`  AIX の番のボタン 1〜4つ目: ${row(aix, "button", ms8)}`);
    L.push(`  AIX の番のボタン＋ピッカー 1〜4つ目（分かる番）: ${row(ap, "pick", ms8)}`);
    L.push(`  全部の番の型と AIX の鍵 1〜4つ目: ${row(xs, "kind", ms8)}`);
    L.push(`  直った/壊れた（A1 と比べ）: 全部の型 1つ目 ${fb(xs, "kind", 1, ms8)}｜2つ目まで ${fb(xs, "kind", 2, ms8)}｜返信の型 2つ目まで ${fb(rep, "kind", 2, ms8)}｜ボタン 2つ目まで ${fb(aix, "button", 2, ms8)}｜ボタン＋ピッカー 2つ目まで ${fb(ap, "pick", 2, ms8)}`);
    L.push(`  A8b−A1 の差（点・会話で束ねた95%）: 全部の型 2つ目まで ${ci(xs, "A8b", "kind", 2)}・返信の型 2つ目まで ${ci(rep, "A8b", "kind", 2)}・ボタン 2つ目まで ${ci(aix, "A8b", "button", 2)}・ボタン＋ピッカー 2つ目まで ${ci(ap, "A8b", "pick", 2)}`);
    if (ms8.includes("A8c")) L.push(`  A8c−A1 の差: 全部の型 2つ目まで ${ci(xs, "A8c", "kind", 2)}・ボタン＋ピッカー 2つ目まで ${ci(ap, "A8c", "pick", 2)}`);
    const bt = rfBrier(xs, ["A0", ...ms8]);
    L.push(`  行き先の Brier（小さいほど良い）: ${OUTCOME_LABELS.map((lab) => `${lab} n${bt[lab].n} 陽${bt[lab].base}% ${(["A0", ...ms8] as const).map((m) => `${m} ${bt[lab].by[m] ?? "—"}`).join(" ")}`).join("｜")}`);
    const lv = (m: RMethod) => { const c = new Map<string, number>(); for (const r of xs) { const v = r.level[m]; if (v) c.set(v, (c.get(v) ?? 0) + 1); } return ["L3", "L2", "L1", "L0", "G"].map((k) => `${k}${c.get(k) ?? 0}`).join("・"); };
    L.push(`  使った段: ${ms8.map((m) => `${m} ${lv(m)}`).join("｜")}`);
    return { n: xs.length, reply: rep.length, aix: aix.length, aixPick: ap.length, routeB: rb, routeC: rc, hit: Object.fromEntries(ms8.map((m) => [m, { replyKind: rfHitRow(rep, m, "kind"), aixButton: rfHitRow(aix, m, "button"), aixPick: rfHitRow(ap, m, "pick"), allKind: rfHitRow(xs, m, "kind") }])), brier: bt };
  };
  const main3: RMethod[] = ["A1", "A8a", "A8b"];
  const resAll = block("全部の番（道の決め方 (a)(b)）", recs, main3);
  const withC = recs.filter((r) => r.route.c);
  const resC = withC.length ? block("ブレインの記録がある番だけ（(c) を足す）", withC, ["A1", "A8a", "A8b", "A8c"]) : null;
  const out = arg("out") || join(cacheRoot(), "rag-compare", `A8-${new Date(snapshotMs + 9 * 3_600_000).toISOString().slice(0, 10)}-${map.v}.json`);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify({ at: new Date().toISOString(), table: summary.at, map: { v: map.v, dir }, opts: DEFAULT_OPTS, pickers: tpNote, brain: brNote, all: resAll, withBrain: resC }, null, 1));
  L.push(`\n結果: ${out}`);
  console.log(L.join("\n"));
}
main();
