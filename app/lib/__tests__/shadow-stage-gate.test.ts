// 実行: npx tsx app/lib/__tests__/shadow-stage-gate.test.ts
// 2027-01-01 統括役（#2183・KB ef2faeff）: 段上げの影の関所（純関数）。数は本番の shadow_brain_runs（12/08〜12/29・採点済み 160行）の実際の形
import { shadowTallies, shadowGateVerdictOf, shadowGateBlocks, shadowOnLost, shadowOnLostLines, stageIsOn, shadowTallyText, SHADOW_GATE_MIN_LOST, SHADOW_GATE_WINDOW_DAYS, type ShadowHitRow } from "../shadow-stage-gate";
import { stageUpCandidates, stageUpMorningLines } from "../stage-up-candidates";

let pass = 0, fail = 0;
function t(name: string, cond: boolean, note = "") { if (cond) { pass++; console.log(`  ✓ ${name}`); } else { fail++; console.log(`  ✗ ${name} ${note}`); } }
const eq = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

const NOW = Date.parse("2027-01-01T00:00:00Z");
const daysAgo = (d: number) => new Date(NOW - d * 864e5).toISOString();
/** 名前と [両方当たり, off だけ当たり, on だけ当たり, 両方外れ] の数から行を作る */
function rowsOf(name: string, both: number, offOnly: number, onOnly: number, neither: number, at = daysAgo(5)): ShadowHitRow[] {
  const out: ShadowHitRow[] = [];
  const push = (n: number, off: boolean, on: boolean) => { for (let i = 0; i < n; i++) out.push({ switch_name: name, off_hit: off, on_hit: on, created_at: at }); };
  push(both, true, true); push(offOnly, true, false); push(onOnly, false, true); push(neither, false, false);
  return out;
}
// 本番の数（30日）: PREF_MAP_BRAIN 13番 off 9・on 7・減 2／CHECK_ORDER_GUIDE 2番 off 2・on 1・減 1／APPLY_ROUTE_BACKPLAN 17番 off 14・on 14・増 1・減 1
//   SENT_CONFIRMED_NOTE 12番 off 8・on 2・減 6／CONDITION_TIERS_BARE_UNITS 6番 off 3・on 1・減 2／ACK_FORM_COUNT_WITH_AIX 13番 off 10・on 10
const REAL: ShadowHitRow[] = [
  ...rowsOf("PREF_MAP_BRAIN", 7, 2, 0, 4),
  ...rowsOf("CHECK_ORDER_GUIDE", 1, 1, 0, 0),
  ...rowsOf("APPLY_ROUTE_BACKPLAN", 13, 1, 1, 2),
  ...rowsOf("SENT_CONFIRMED_NOTE", 2, 6, 0, 4),
  ...rowsOf("CONDITION_TIERS_BARE_UNITS", 1, 2, 0, 3),
  ...rowsOf("ACK_FORM_COUNT_WITH_AIX", 10, 0, 0, 3),
];

console.log("数え");
{
  const m = shadowTallies([...REAL, { switch_name: "PREF_MAP_BRAIN", off_hit: null, on_hit: true, created_at: daysAgo(1) }, { switch_name: "", off_hit: true, on_hit: false }]);
  const p = m.get("PREF_MAP_BRAIN")!;
  t("本番の形どおり（13番・off 9・on 7・増 0・減 2）", p.n === 13 && p.offHits === 9 && p.onHits === 7 && p.gained === 0 && p.lost === 2, JSON.stringify(p));
  const a = m.get("APPLY_ROUTE_BACKPLAN")!;
  t("増と減の両方（17番・増 1・減 1）", a.n === 17 && a.gained === 1 && a.lost === 1 && a.offHits === 14 && a.onHits === 14, JSON.stringify(a));
  t("採点の前（off_hit が null）と名前の無い行は数えない", m.size === 6 && m.get("PREF_MAP_BRAIN")!.n === 13);
  const old = shadowTallies([...rowsOf("X", 0, 3, 0, 0, daysAgo(40)), ...rowsOf("X", 1, 0, 0, 0, daysAgo(2))], { sinceMs: NOW - 30 * 864e5 });
  t("sinceMs より前の行は入れない", old.get("X")!.n === 1 && old.get("X")!.lost === 0, JSON.stringify(old.get("X")));
  const noAt = shadowTallies([{ switch_name: "Y", off_hit: true, on_hit: false }], { sinceMs: NOW - 864e5 });
  t("期間を切る時は時刻の無い行を入れない（古さが分からない）", !noAt.has("Y"));
  t("期間の字（JST の日）", shadowTallyText(m.get("CHECK_ORDER_GUIDE")!).includes("減 1・増 0・2番（off 2・on 1）"), shadowTallyText(m.get("CHECK_ORDER_GUIDE")!));
}

console.log("判定");
{
  const m = shadowTallies(REAL);
  t(`負け（減 ≧${SHADOW_GATE_MIN_LOST} かつ 減 > 増）は block: PREF_MAP_BRAIN・SENT_CONFIRMED_NOTE・CONDITION_TIERS_BARE_UNITS`,
    ["PREF_MAP_BRAIN", "SENT_CONFIRMED_NOTE", "CONDITION_TIERS_BARE_UNITS"].every((n) => shadowGateVerdictOf(m.get(n)).state === "block"));
  t("減 1・増 0 は watch（1番の揺れで止めすぎない）", shadowGateVerdictOf(m.get("CHECK_ORDER_GUIDE")).state === "watch");
  t("増 = 減 は ok・増も減も0は ok", shadowGateVerdictOf(m.get("APPLY_ROUTE_BACKPLAN")).state === "ok" && shadowGateVerdictOf(m.get("ACK_FORM_COUNT_WITH_AIX")).state === "ok");
  t("行が無いのは none（止めない）", shadowGateVerdictOf(undefined).state === "none" && shadowGateVerdictOf(m.get("NOT_MEASURED")).state === "none");
  const edge = shadowTallies([...rowsOf("L2W1", 0, 2, 1, 0), ...rowsOf("L2W2", 0, 2, 2, 0), ...rowsOf("L3W2", 0, 3, 2, 0)]);
  t("境目: 減 2・増 1 は block／減 2・増 2 は ok／減 3・増 2 は block",
    shadowGateVerdictOf(edge.get("L2W1")).state === "block" && shadowGateVerdictOf(edge.get("L2W2")).state === "ok" && shadowGateVerdictOf(edge.get("L3W2")).state === "block");
  t("理由に減・増・番を出す", shadowGateVerdictOf(m.get("PREF_MAP_BRAIN")).why.includes("減 2・増 0・13番"), shadowGateVerdictOf(m.get("PREF_MAP_BRAIN")).why);
}

console.log("段上げで上げない（直近30日）");
{
  const b = shadowGateBlocks(REAL, NOW);
  t("block の3本だけ", eq([...b.keys()].sort(), ["CONDITION_TIERS_BARE_UNITS", "PREF_MAP_BRAIN", "SENT_CONFIRMED_NOTE"]), JSON.stringify([...b.keys()]));
  const aged = shadowGateBlocks(rowsOf("OLD_LOSER", 0, 5, 0, 0, daysAgo(SHADOW_GATE_WINDOW_DAYS + 1)), NOW);
  t(`${SHADOW_GATE_WINDOW_DAYS}日より古い負けでは止めない（直した後の古い負けで止め続けない）`, aged.size === 0);
}

console.log("on のまま負け（期間を区切らない）");
{
  const stage = new Map<string, string>([
    ["PREF_MAP_BRAIN", "pct:50"], ["CHECK_ORDER_GUIDE", "all"], ["CONDITION_TIERS_BARE_UNITS", "all"], ["SENT_CONFIRMED_NOTE", "off"], ["APPLY_ROUTE_BACKPLAN", "all"],
  ]);
  const xs = shadowOnLost(REAL, stage);
  t("本番の4本の形: block 2（BARE_UNITS all・PREF_MAP pct:50）＋ watch 1（CHECK_ORDER all）・off と勝ち負けなしは出さない",
    eq(xs.map((x) => [x.name, x.stage, x.state]), [["CONDITION_TIERS_BARE_UNITS", "all", "block"], ["PREF_MAP_BRAIN", "pct:50", "block"], ["CHECK_ORDER_GUIDE", "all", "watch"]]), JSON.stringify(xs.map((x) => [x.name, x.stage, x.state])));
  const old = shadowOnLost(rowsOf("ALL_SINCE_LONG", 0, 4, 0, 1, daysAgo(90)), new Map([["ALL_SINCE_LONG", "all"]]));
  t("全部 on で影の新しい行が出ない物は、古い負けでも出す（30日で消える見せかけの0にしない）", old.length === 1 && old[0].state === "block");
  t("段の分からない名前は出さない（off 扱い）", shadowOnLost(REAL, new Map()).length === 0);
  const lines = shadowOnLostLines(xs);
  t("朝の行: block があれば 🔴・本数・#2183", lines[0].includes("🔴") && lines[0].includes("on のまま本番の影で負け: 2本（ほか負け気味 1本）") && lines[0].includes("#2183"), lines[0]);
  t("名前ごとの行（負け／負け気味・今の段）", lines.some((l) => l.includes("負け PREF_MAP_BRAIN（今 pct:50）")) && lines.some((l) => l.includes("負け気味 CHECK_ORDER_GUIDE（今 all）")), JSON.stringify(lines));
  t("watch だけなら 🟡・無ければ空", shadowOnLostLines(xs.filter((x) => x.state === "watch"))[0].includes("🟡") && shadowOnLostLines([]).length === 0);
  t("段の字: 空・off は off／all・pct・yuma は on", !stageIsOn("") && !stageIsOn(" OFF ") && !stageIsOn(null) && stageIsOn("all") && stageIsOn("pct:10") && stageIsOn("yuma"));
}

console.log("段上げの候補につなぐ");
{
  const ago = (h: number) => new Date(NOW - h * 3_600_000).toISOString();
  const rows = [
    { switch_name: "PREF_MAP_BRAIN", stage: "pct:50", reason: "統括役 12/31", set_by: "統括役 12/31", updated_at: ago(30) },
    { switch_name: "YOUNG_LOSER", stage: "pct:10", reason: "x", set_by: "統括役", updated_at: ago(3) },
    { switch_name: "OK_ONE", stage: "pct:10", reason: "x", set_by: "統括役", updated_at: ago(40) },
  ];
  const shadow = new Map([["PREF_MAP_BRAIN", "本番の影で負け（減 2・増 0・13番）"], ["YOUNG_LOSER", "本番の影で負け（減 3・増 0・4番）"]]);
  const r = stageUpCandidates(rows, NOW, [], new Map(), shadow);
  t("影で負けは候補にしない・1日未満でも先に出す", eq(r.candidates.map((c) => c.name), ["OK_ONE"]) && eq(r.shadowLost.map((x) => x.name), ["PREF_MAP_BRAIN", "YOUNG_LOSER"]) && r.young.length === 0, JSON.stringify(r));
  r.shadowOnLost = shadowOnLost(REAL, new Map([["CONDITION_TIERS_BARE_UNITS", "all"]]));
  const lines = stageUpMorningLines(r);
  t("朝の1行に「本番の影で負け 2」・名前ごとの上げない行・on のまま負けの行", lines[0].includes("本番の影で負け 2") && lines.some((l) => l.includes("上げない（本番の影で負け・#2183）: PREF_MAP_BRAIN（今 pct:50・30時間）")) && lines.some((l) => l.includes("負け CONDITION_TIERS_BARE_UNITS（今 all）")), JSON.stringify(lines));
  const plain = stageUpCandidates(rows, NOW);
  t("shadow を渡さなければ今まで通り（影の行も字も無い）", plain.shadowLost.length === 0 && plain.candidates.length === 2 && !stageUpMorningLines(plain).some((l) => l.includes("影")), JSON.stringify(stageUpMorningLines(plain)));
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
