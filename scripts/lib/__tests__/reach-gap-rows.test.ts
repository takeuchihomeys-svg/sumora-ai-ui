// npx tsx scripts/lib/__tests__/reach-gap-rows.test.ts
// 2026-12-27 統括役（#1879・竹内さん 12/26 17時台「届いたと本番の数で確かめられるまで直し切る輪」）: 連携の切れ→台帳→測り直し→数で閉じる の純関数。
//   部品の数は 12/26 の晩の本番の quality_daily own:*（scope all）をそのまま使う（本文・会話は無い）。
import assert from "node:assert/strict";
import {
  reachNightsOf, linkStageOf, reflectDown, liftZ, stagePartsOf, planReachGapLedger, reachGapVerdict, lastRecordedParts, appendReachLine,
  reachLedgerTitle, REACH_LEDGER_PREFIX, REACH_AUTO_HEAD, type OwnQualityRow, type ReachNight, type ReachLedgerRow,
} from "../reach-gap-rows";
import { hasProductionMeasure } from "../pillar-intake";

let ok = 0;
const t = (name: string, f: () => void) => { f(); ok++; console.log("ok", name); };

type P = { v: number | null; hold: number; via?: string | null; mech?: boolean; used: [number, number]; refl: [number, number]; gaps?: string[]; lift?: [number, number, number, number] | null };
/** 12/26 の晩の本番の数（used・refl は [ok, of]・lift は [closeOn, judgedOn, closeOff, judgedOff]） */
const REAL_1226: Record<string, P> = {
  decision_map: { v: null, hold: 50, via: "record", used: [6, 50], refl: [12, 49], gaps: ["届く: 記録だけ（ブレインへ渡さない）"], lift: [11, 23, 56, 88] },
  decision_feel: { v: null, hold: 10, via: "record", used: [0, 10], refl: [1, 10], gaps: ["届く: 記録だけ（ブレインへ渡さない）"], lift: [5, 7, 62, 104] },
  now_fulfillable: { v: 100, hold: 239, used: [56, 239], refl: [101, 239], lift: [67, 111, 0, 0] },
  conductor_todos: { v: 100, hold: 253, used: [212, 224], refl: [80, 131], lift: [67, 111, 0, 0] },
  ack_confirm: { v: 100, hold: 36, used: [0, 0], refl: [0, 0], gaps: ["使う: 1行の目印が作れない（1行の文が記録に無い）"], lift: [9, 13, 58, 98] },
  condition_tiers: { v: 100, hold: 249, used: [0, 0], refl: [0, 0], gaps: ["使う: 1行の目印が作れない（1行の文が記録に無い）", "反映: 1行の目印が作れない"], lift: [64, 108, 3, 3] },
  topic_state: { v: 100, hold: 26, used: [0, 0], refl: [0, 0], gaps: ["使う: 1行の目印が作れない（1行の文が記録に無い）"], lift: [7, 16, 60, 95] },
  unanswered: { v: 100, hold: 96, used: [0, 0], refl: [0, 0], gaps: ["使う: 1行の目印が作れない（1行の文が記録に無い）"], lift: [21, 39, 46, 72] },
  brief_read_extra: { v: 100, hold: 245, mech: true, used: [0, 0], refl: [0, 0], gaps: ["型: 仕組みの印（材料の並べ方・読み方を変える（1行を渡さない））＝使うは数えない・反映は lift"], lift: [61, 104, 6, 7] },
  near_opinion: { v: null, hold: 8, used: [8, 8], refl: [2, 4], gaps: ["届く: ブレインへの届きの印が無い"], lift: [0, 4, 67, 107] },
  relation_reply_speed: { v: null, hold: 16, via: "intake", used: [0, 0], refl: [0, 0], gaps: ["型: (a)(b)(c) が決まらない（表は外へ渡すだけ・1行の目印も作れない）", "届く: 入口の統括へ渡す"], lift: [3, 8, 64, 103] },
};
function rowsOf(day: string, parts: Record<string, P>): OwnQualityRow[] {
  const out: OwnQualityRow[] = [{ day, metric: "own:_reach:summary", value: 9, n: 37, detail: { parts: 152, held: 37 } }];
  for (const [k, p] of Object.entries(parts)) {
    out.push({ day, metric: `own:${k}:delivered`, value: p.v, n: p.hold, detail: { via: p.via ?? null, mech: !!p.mech, hold: p.hold, used: { ok: p.used[0], of: p.used[1] }, reflected: { ok: p.refl[0], of: p.refl[1] }, gaps: p.gaps ?? [] } });
    if (p.lift !== null) {
      const l = p.lift ?? [0, 0, 0, 0];
      out.push({ day, metric: `own:${k}:lift`, value: null, n: l[1], detail: { closeOn: l[0], judgedOn: l[1], closeOff: l[2], judgedOff: l[3], verdict: "—" } });
    }
  }
  return out;
}
const night = (day: string, parts: Record<string, P>): ReachNight => reachNightsOf(rowsOf(day, parts))[0];
const partOf = (n: ReachNight, k: string) => n.parts.find((p) => p.key === k)!;
const N26 = night("2026-12-26", REAL_1226);
const N27 = night("2026-12-27", REAL_1226);
const OPEN_1770: ReachLedgerRow = { id: 1770, title: "試験と本番で連携を数える", stage: "todo" };

t("読み: own:<部品>:delivered・lift を晩ごとに・_reach の行は部品でない・新しい晩が先", () => {
  const ns = reachNightsOf([...rowsOf("2026-12-26", REAL_1226), ...rowsOf("2026-12-27", { decision_map: REAL_1226.decision_map })]);
  assert.deepEqual(ns.map((n) => n.day), ["2026-12-27", "2026-12-26"]);
  assert.equal(ns[1].parts.length, Object.keys(REAL_1226).length);
  assert.ok(!ns[1].parts.some((p) => p.key.startsWith("_")));
  const dm = partOf(ns[1], "decision_map");
  assert.deepEqual([dm.hold, dm.via, dm.deliveredPct, dm.used.ok, dm.used.of], [50, "record", null, 6, 50]);
  assert.deepEqual(dm.lift, { closeOn: 11, judgedOn: 23, closeOff: 56, judgedOff: 88 });
});

t("段（12/26 の本番の数）: 記録だけ＝届かない・目印なし＝数えられない・使われた 23%＝使われない・仕組みの印と使われる部品は切れでない", () => {
  const st = Object.fromEntries(N26.parts.map((p) => [p.key, linkStageOf(p)]));
  assert.equal(st.decision_map, "deliver");
  assert.equal(st.decision_feel, "deliver");
  assert.equal(st.now_fulfillable, "use", "使う 56/239（23%）");
  for (const k of ["ack_confirm", "condition_tiers", "topic_state", "unanswered", "relation_reply_speed"]) assert.equal(st[k], "measure", k);
  assert.equal(st.near_opinion, "measure", "ブレインへ渡すのに届くの印が無い");
  assert.equal(st.brief_read_extra, null, "仕組みの印は使うを数えない");
  assert.equal(st.conductor_todos, null, "使う 212/224");
});

t("遠のいた: 12/26 の「遠のいた」は揺れの幅の中（片側 8番未満か z > −1.96）＝行にしない・幅の外の差だけ載せる", () => {
  for (const k of ["decision_map", "topic_state", "unanswered", "relation_reply_speed", "near_opinion", "condition_tiers", "brief_read_extra"]) assert.equal(reflectDown(partOf(N26, k)), false, k);
  assert.equal(liftZ(partOf(N26, "near_opinion").lift), null, "届いた番 4＜8");
  assert.equal(liftZ(partOf(N26, "condition_tiers").lift), null, "届かない番 3＜8");
  const z = liftZ(partOf(N26, "topic_state").lift)!;
  assert.ok(z > -1.96 && z < -1.3, `topic_state z ${z}`);
  assert.deepEqual(stagePartsOf(N26).reflect, []);
  const strong = night("2026-12-26", { x: { v: 100, hold: 60, used: [30, 40], refl: [10, 40], lift: [10, 40, 60, 80] } });
  assert.equal(reflectDown(partOf(strong, "x")), true, "25% 対 75%・z −5");
  assert.deepEqual(stagePartsOf(strong).reflect, ["x"]);
});

t("最初の晩だけ: 何も書かない・点検は？（次の晩の回待ち）", () => {
  const p = planReachGapLedger([N26], [OPEN_1770]);
  assert.equal(p.waiting, true);
  assert.deepEqual([p.create.length, p.update.length, p.close.length], [0, 0, 0]);
  const v = reachGapVerdict({ plan: p });
  assert.equal(v.state, "unknown");
  assert.equal(v.stall, "wait_next_run");
  assert.match(v.why, /2晩目の後に台帳へ写す/);
  assert.equal(reachGapVerdict(null).state, "unknown");
});

t("2晩続いた: 段ごとに1行（題は決まり・名簿は持つの多い順）・数えられないは開いた #1770 に結ぶ・遠のいたは 0 なので作らない", () => {
  const p = planReachGapLedger([N26, N27], [OPEN_1770], { linkTo: { measure: 1770 }, names: new Map([["decision_map", "判断書の勧め: 地図の次の手"]]) });
  assert.equal(p.waiting, false);
  assert.deepEqual(p.create.map((c) => c.stage), ["deliver", "use"]);
  const d = p.create[0];
  assert.equal(d.title, reachLedgerTitle("deliver"));
  assert.ok(d.title.startsWith(REACH_LEDGER_PREFIX));
  assert.deepEqual(d.parts.map((x) => x.key), ["decision_map", "decision_feel"]);
  assert.match(d.next, /〔部品: decision_map,decision_feel〕/);
  assert.match(d.next, /decision_map（判断書の勧め: 地図の次の手） 持つ 50・記録だけ（ブレインへ渡さない）・使う 6\/50（12%）/);
  assert.match(d.next, /12\/26・12\/27 の晩の4つの数で2晩続いた/);
  assert.match(p.create[1].next, /now_fulfillable 持つ 239・使う 56\/239（23%）/);
  assert.deepEqual(p.linked.map((l) => [l.stage, l.ledgerId, l.parts.length]), [["measure", 1770, 6]]);
  const v = reachGapVerdict({ plan: p });
  assert.equal(v.state, "bad", "作る物が残っている＝晩の仕事が回っていない");
  assert.match(v.why, /作る 2/);
  // 作った後（同じ名簿の行が開いている）＝書く物なし＝緑
  const made: ReachLedgerRow[] = p.create.map((c, i) => ({ id: 1900 + i, title: c.title, stage: "todo", next_step: c.next }));
  const p2 = planReachGapLedger([N26, N27], [OPEN_1770, ...made], { linkTo: { measure: 1770 } });
  assert.deepEqual([p2.create.length, p2.update.length, p2.close.length], [0, 0, 0]);
  const v2 = reachGapVerdict({ plan: p2 });
  assert.equal(v2.state, "ok", v2.why);
  assert.match(v2.why, /届かない 2・数えられない 6・使われない 1・遠のいた 0/);
  assert.match(v2.why, /結んだ: 使うが数えられない→#1770/);
});

t("結ぶ先が閉じた: #1770 が done なら数えられないも自分の行で回す（取りこぼさない）", () => {
  const p = planReachGapLedger([N26, N27], [{ ...OPEN_1770, stage: "done" }], { linkTo: { measure: 1770 } });
  assert.deepEqual(p.create.map((c) => c.stage), ["deliver", "measure", "use"]);
  assert.equal(p.linked.length, 0);
});

t("1晩だけ出た部品は待つ（揺れで行を作らない）", () => {
  const one = night("2026-12-27", { ...REAL_1226, x_new: { v: null, hold: 5, via: "record", used: [0, 5], refl: [0, 5] } });
  const p = planReachGapLedger([N26, one], [OPEN_1770], { linkTo: { measure: 1770 } });
  assert.deepEqual(p.persistent.deliver, ["decision_map", "decision_feel"]);
  assert.deepEqual(p.latest.deliver.sort(), ["decision_feel", "decision_map", "x_new"]);
});

const DELIVER_ROW = (next: string): ReachLedgerRow => ({ id: 1901, title: reachLedgerTitle("deliver"), stage: "building", next_step: `人の書いた1行\n[12/27 ${REACH_AUTO_HEAD}] 今 2部品〔部品: decision_map,decision_feel〕: …${next}` });

t("名簿の書き直し: 2晩この段の外に出た部品は「直った」・1晩だけ外れたのは残す", () => {
  const delivered = { ...REAL_1226, decision_feel: { ...REAL_1226.decision_feel, via: null, v: 100, used: [6, 10] as [number, number] } };
  const n28 = night("2026-12-28", delivered), n29 = night("2026-12-29", delivered);
  const p = planReachGapLedger([n28, n29], [OPEN_1770, DELIVER_ROW("")], { linkTo: { measure: 1770 } });
  assert.equal(p.update.length, 1);
  const u = p.update[0];
  assert.deepEqual([u.ledgerId, u.fixed, u.added, u.parts.map((x) => x.key)], [1901, ["decision_feel"], [], ["decision_map"]]);
  assert.match(u.line, /直った（2晩この段の外）: decision_feel/);
  assert.match(u.line, /〔部品: decision_map〕/);
  // 1晩だけ外れた（12/28 は届いた・12/29 はまた記録だけ）＝残す＝書き直さない
  const p2 = planReachGapLedger([n28, night("2026-12-29", REAL_1226)], [OPEN_1770, DELIVER_ROW("")], { linkTo: { measure: 1770 } });
  assert.equal(p2.update.length, 0);
});

t("閉じる: 2晩続けて段の部品が 0 ＝数つきで閉じる（済みの線の点検 hasProductionMeasure が数ありと読む）", () => {
  const fixedAll = { ...REAL_1226, decision_map: { ...REAL_1226.decision_map, via: null, v: 100 }, decision_feel: { ...REAL_1226.decision_feel, via: null, v: 100, used: [6, 10] as [number, number] } };
  const p = planReachGapLedger([night("2026-12-30", fixedAll), night("2026-12-31", fixedAll)], [OPEN_1770, DELIVER_ROW("")], { linkTo: { measure: 1770 } });
  assert.equal(p.close.length, 1);
  const c = p.close[0];
  assert.deepEqual([c.ledgerId, c.stage, c.before], [1901, "deliver", 2]);
  assert.match(c.line, /本番の数: 持つのに届かない（記録だけ・届く 90% 未満）の部品 2個→0個（12\/30・12\/31 の晩の4つの数・2晩続けて 0）/);
  assert.equal(hasProductionMeasure({ measured_at: null, measured_after: null, next_step: c.line }), true);
  assert.deepEqual(lastRecordedParts(c.line), []);
});

t("名簿の印: 最後の〔部品: …〕を読む・無ければ null", () => {
  assert.equal(lastRecordedParts("人の書いた行だけ"), null);
  assert.deepEqual(lastRecordedParts("〔部品: b,a〕\n…〔部品: c〕"), ["c"]);
});

t("足し方: 長くなったら輪の古い行から落とす・人の書いた行は残す", () => {
  const human = "人の書いた大事な行";
  const auto = (i: number) => `[12/${10 + i} ${REACH_AUTO_HEAD}] 今 1部品〔部品: k${i}〕: ${"x".repeat(80)}`;
  let s = human;
  for (let i = 0; i < 10; i++) s = appendReachLine(s, auto(i), 400);
  assert.ok(s.length <= 400, String(s.length));
  assert.ok(s.startsWith(human));
  assert.ok(s.endsWith(auto(9)));
  assert.ok(!s.includes("k0〕"));
});

console.log(`\nreach-gap-rows ok ${ok}`);
