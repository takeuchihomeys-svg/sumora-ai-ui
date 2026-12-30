// scripts/lib/__tests__/must-do-pillars.test.ts — 絶対リストの止まり（scripts/lib/must-do-pillars.ts・流れの点検 must_do_pillar_stall・台帳 #1949・KB 8a553342・9e0ef8e5）
//   実行: npx tsx scripts/lib/__tests__/must-do-pillars.test.ts
//   2026-12-27 統括役: 12/27 19時の見回りで手で見つけた形（今と違う行の作り中・未着手のまま手が空いている）と、hook と同じ読み（並び・24時間）が赤になるか。
//   台帳は木（柱 → 子 → 孫）: 柱の孫（#1931・#1944 は柱7 の今 #1882 の子）を「柱の下に無い」と誤って赤にしない事、今の行の進みを下の作りかけで見る事も確かめる。
//   悪い入力（柱の行そのものが building／今いない作業員の古い行／竹内さん待ちの今／親が輪になった行）を赤にしない・止める自己点検も見る。
import assert from "node:assert/strict";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  currentKid, mustDoStalls, mustDoPillarVerdict, mustDoPillarFacts, pillarName, pillarPathOf,
  mustDoWaitOf, mustDoWaitHolds, mustDoWaits,
  MUST_DO_ACTIVE_STALE_HOURS, MUST_DO_MADE_STALE_HOURS, MUST_DO_READ_LIMIT, MUST_DO_MAX_DEPTH, PILLAR_TITLE_PREFIX,
  MUST_DO_WAIT_GRACE_HOURS, MUST_DO_WAIT_MAX_AHEAD_HOURS,
  type MustDoFact, type PillarKid, type PillarRow, type WipRow, type AncestorRow,
} from "../must-do-pillars";
import { IMPROVE_FLOW_BOTTLENECKS, judgeFlow, type FlowFacts } from "../improve-flow-bottlenecks";

let n = 0;
const ok = (name: string, fn: () => void) => { fn(); n++; void name; };
const NOW = Date.parse("2026-12-27T10:50:00Z"); // 12/27 19:50 JST
const ago = (h: number) => new Date(NOW - h * 3_600_000).toISOString();
const P = (id: number, no: number, owner: string | null): PillarRow => ({ id, title: `【絶対・柱${no}】柱${no}の題: 説明`, owner });
const K = (id: number, parent: number, stage: string, owner: string | null, o: { order?: number | null; progressH?: number | null; createdH?: number; title?: string } = {}): PillarKid => ({
  id, title: o.title ?? `子 ${id}`, stage, owner, parent_id: parent, pillar_order: o.order === undefined ? null : o.order,
  created_at: ago(o.createdH ?? 100), progress_at: o.progressH == null ? null : ago(o.progressH),
});
const Wp = (id: number, stage: string, owner: string | null, parent: number | null, o: { title?: string; progressH?: number | null; createdH?: number } = {}): WipRow => ({
  id, title: o.title ?? `作りかけ ${id}`, stage, owner, parent_id: parent, created_at: ago(o.createdH ?? 100), progress_at: o.progressH == null ? null : ago(o.progressH),
});
const A = (id: number, parent: number | null): AncestorRow => ({ id, parent_id: parent, title: `親 ${id}`, stage: "done" });
const kinds = (f: MustDoFact, now = NOW) => mustDoStalls(f, now).map((x) => `${x.kind}:${x.id ?? x.owner}`).sort();

ok("柱の名", () => {
  assert.equal(pillarName("【絶対・柱8】やり切る仕組み: 決め"), "柱8");
  assert.equal(pillarName("【絶対・柱12】x"), "柱12");
});

ok("今やる1つ＝済みでない子のうち並びが一番前（無い並びは後ろ・同じなら id 順・済み／やめた／on と柱の題は飛ばす）", () => {
  const kids = [
    K(10, 1, "done", "W", { order: 0 }),
    K(11, 1, "todo", "W", { order: null }),
    K(12, 1, "built_off", "W", { order: 2 }),
    K(13, 1, "on", "W", { order: 1 }),
    K(14, 1, "todo", "W", { order: 2 }),
    K(15, 1, "testing", "W", { order: 3, title: `${PILLAR_TITLE_PREFIX}9】紛れた柱` }),
    K(20, 2, "todo", "W", { order: 0 }),
  ];
  assert.equal(currentKid(kids, 1)?.id, 12);
  assert.equal(currentKid(kids, 2)?.id, 20);
  assert.equal(currentKid(kids, 3), null);
  assert.equal(currentKid([K(30, 3, "todo", "W"), K(31, 3, "todo", "W", { order: 5 })], 3)?.id, 31, "並びのある物が並びの無い物より前");
  assert.equal(currentKid([K(41, 4, "todo", "W"), K(40, 4, "todo", "W")], 4)?.id, 40, "どちらも並び無しなら id 順");
});

ok("親をたどって柱に着く（子・孫・済みの子の下の孫）／着かない（親なし・知らない親・輪・段の上限）", () => {
  const f: MustDoFact = {
    pillars: [P(1782, 7, "統括役")],
    kids: [K(1882, 1782, "built_off", "統括役", { order: 0 })],
    wip: [Wp(1882, "testing", "統括役", 1782), Wp(1931, "testing", "作業員W2", 1882), Wp(2001, "testing", "統括役", 1500), Wp(2002, "testing", "統括役", null), Wp(2003, "testing", "統括役", 9001)],
    ancestors: [A(1500, 1400), A(1400, 1782), A(9001, 9002), A(9002, 9001)],
  };
  assert.deepEqual(pillarPathOf(1882, f), { pillar: 1782, via: 1882 }, "柱の子はその行が via");
  assert.deepEqual(pillarPathOf(1931, f), { pillar: 1782, via: 1882 }, "柱の孫は柱の子 #1882 が via（12/27 の実物）");
  assert.deepEqual(pillarPathOf(2001, f), { pillar: 1782, via: 1400 }, "済みの子（ancestors）の下でも柱に着く");
  assert.equal(pillarPathOf(2002, f), null, "親なし");
  assert.equal(pillarPathOf(2003, f), null, "親が輪");
  assert.equal(pillarPathOf(7777, f), null, "知らない行");
  const chain: AncestorRow[] = Array.from({ length: MUST_DO_MAX_DEPTH + 2 }, (_, i) => A(3000 + i, i === MUST_DO_MAX_DEPTH + 1 ? 1782 : 3001 + i));
  assert.equal(pillarPathOf(3000, { ...f, ancestors: chain }), null, `${MUST_DO_MAX_DEPTH}段を越える鎖は止める`);
});

ok("作り中・試験中の今が24時間進まない＝赤（進んだ時刻が無ければ作った時刻・hook と同じ線）", () => {
  const f = (h: number | null, created = 5): MustDoFact => ({ pillars: [P(1, 1, "作業員W2")], kids: [K(1835, 1, "testing", "作業員W2", { order: 0, progressH: h, createdH: created })], wip: [Wp(1835, "testing", "作業員W2", 1)] });
  assert.deepEqual(kinds(f(MUST_DO_ACTIVE_STALE_HOURS - 3)), []);
  assert.deepEqual(kinds(f(MUST_DO_ACTIVE_STALE_HOURS)), ["stale_active:1835"]);
  assert.deepEqual(kinds(f(null, 30)), ["stale_active:1835"], "進んだ時刻が無ければ作った時刻で見る");
  const x = mustDoStalls(f(25), NOW)[0];
  assert.equal(x.hours, 25);
  assert.match(x.text, /柱1 の今 #1835（試験中・作業員W2）が 25時間進んでいない$/);
});

ok("作った・off／試験通過の今が48時間進まない＝赤（47時間は赤にしない）", () => {
  const f = (stage: string, h: number): MustDoFact => ({ pillars: [P(7, 7, "統括役")], kids: [K(1882, 7, stage, "統括役", { order: 0, progressH: h })], wip: [Wp(1888, "testing", "統括役", 7, { progressH: 1 })] });
  assert.deepEqual(kinds(f("built_off", MUST_DO_MADE_STALE_HOURS - 1)), []);
  assert.deepEqual(kinds(f("built_off", MUST_DO_MADE_STALE_HOURS)), ["stale_made:1882"]);
  assert.deepEqual(kinds(f("passed", 60)), ["stale_made:1882"]);
  assert.match(mustDoStalls(f("built_off", 50), NOW)[0].text, /作った・off・統括役）が 50時間 試験にも on にも進んでいない/);
});

ok("今の行の進みは、その下で動いている作りかけの一番新しい進みでも数える（12/27 柱7 の今 #1882 は作った・off のまま・孫 #1944 が試験に進んだ）", () => {
  const f = (grandH: number): MustDoFact => ({
    pillars: [P(1782, 7, "統括役")],
    kids: [K(1882, 1782, "built_off", "統括役", { order: 0, progressH: 60 })],
    wip: [Wp(1944, "testing", "統括役", 1882, { progressH: grandH }), Wp(1931, "testing", "作業員W2", 1882, { progressH: grandH + 10 })],
  });
  assert.deepEqual(kinds(f(2)), [], "孫が2時間前に進んだ＝止まりではない");
  assert.deepEqual(kinds(f(MUST_DO_MADE_STALE_HOURS - 2)), [], "今の行だけなら 60時間で赤だが、孫の 46時間で見る＝まだ赤でない");
  const late = mustDoStalls(f(MUST_DO_MADE_STALE_HOURS + 1), NOW);
  assert.deepEqual(late.map((x) => x.kind), ["stale_made"], "今の行 60時間・孫 49時間＝新しい方の 49時間で赤");
  assert.match(late[0].text, /49時間 試験にも on にも進んでいない（下の作りかけの進みで数えた）$/);
  const curNewer = mustDoStalls({ ...f(80), kids: [K(1882, 1782, "built_off", "統括役", { order: 0, progressH: 50 })] }, NOW);
  assert.deepEqual(curNewer.map((x) => x.kind), ["stale_made"]);
  assert.match(curNewer[0].text, /50時間 試験にも on にも進んでいない$/, "今の行の方が新しければ注記なし");
});

ok("竹内さん待ち・詰まった の今は何時間でも赤にしない", () => {
  for (const s of ["waiting_owner", "blocked"]) {
    const f: MustDoFact = { pillars: [P(6, 6, "作業員W1")], kids: [K(1771, 6, s, "作業員W1", { order: 0, progressH: 300 })], wip: [] };
    assert.deepEqual(kinds(f), [], s);
  }
});

ok("未着手の今＝持ち主に作り中・試験中が1本も無ければ手が空いている赤・あれば順番待ち（赤にしない）・持ち主が無ければ赤", () => {
  const base = (wip: WipRow[], owner: string | null = "統括役"): MustDoFact => ({ pillars: [P(9, 9, "統括役")], kids: [K(1886, 9, "todo", owner, { order: 0 })], wip });
  assert.deepEqual(kinds(base([])), ["idle:1886"]);
  assert.deepEqual(kinds(base([Wp(1888, "testing", "統括役", 9)])), [], "試験中が1本あれば順番待ち");
  assert.deepEqual(kinds(base([Wp(1888, "building", "作業員W1", 9)])), ["idle:1886"], "別の人の作り中では埋まらない");
  assert.match(mustDoStalls(base([]), NOW)[0].text, /柱9 の今 #1886 は未着手で、統括役 に作り中・試験中が1本も無い/);
  const noOwner = mustDoStalls(base([], null), NOW);
  assert.equal(noOwner.length, 1);
  assert.match(noOwner[0].text, /持ち主が無い/);
});

ok("1人1つ: 作り中（building）が2本以上の人は赤・試験中は数えない", () => {
  const f: MustDoFact = {
    pillars: [P(6, 6, "作業員W1")],
    kids: [K(1943, 6, "building", "作業員W1", { order: 0, progressH: 1 }), K(598, 6, "building", "作業員W1", { order: 1, progressH: 1 })],
    wip: [Wp(1943, "building", "作業員W1", 6), Wp(598, "building", "作業員W1", 6), Wp(1793, "testing", "作業員W1", 6)],
  };
  const got = mustDoStalls(f, NOW).filter((x) => x.kind === "over_building");
  assert.equal(got.length, 1);
  assert.deepEqual(got[0].ids, [1943, 598]);
  const one: MustDoFact = { ...f, wip: [Wp(1943, "building", "作業員W1", 6), Wp(598, "testing", "作業員W1", 6)] };
  assert.equal(mustDoStalls(one, NOW).filter((x) => x.kind === "over_building").length, 0);
});

ok("柱の下に無い作りかけ（親なし・柱に着かない親）＝赤・柱の子と孫は赤にしない", () => {
  const f: MustDoFact = {
    pillars: [P(8, 8, "統括役"), P(1, 1, "作業員W2"), P(1782, 7, "統括役")],
    kids: [K(1888, 8, "testing", "統括役", { order: 0, progressH: 1 }), K(1835, 1, "testing", "作業員W2", { order: 0, progressH: 1 }), K(1882, 1782, "built_off", "統括役", { order: 0, progressH: 1 })],
    wip: [Wp(1888, "testing", "統括役", 8), Wp(1944, "testing", "統括役", 1882), Wp(1931, "testing", "作業員W2", 1500), Wp(1835, "testing", "作業員W2", 1), Wp(2100, "testing", "統括役", null)],
  };
  assert.deepEqual(kinds(f), ["off_list:1931", "off_list:2100"]);
  assert.match(mustDoStalls(f, NOW).find((x) => x.id === 2100)!.text, /#2100（試験中・統括役）が柱の下に無い/);
});

ok("今と違う行の作り中（12/27 19時 柱6 の実物）＝赤・今が作り中なら赤にしない・作っている行が今なら赤にしない", () => {
  const mk = (curStage: string, curOwner = "作業員W1"): MustDoFact => ({
    pillars: [P(1781, 6, "作業員W1")],
    kids: [K(1491, 1781, curStage, curOwner, { order: 0, progressH: 1 }), K(1943, 1781, "building", "作業員W1", { order: 131, progressH: 1 })],
    wip: [Wp(1943, "building", "作業員W1", 1781)],
  });
  const got = mustDoStalls(mk("built_off"), NOW);
  assert.deepEqual(got.map((x) => x.kind), ["now_mismatch"]);
  assert.match(got[0].text, /作業員W1 は #1943 を作っているのに、柱6 の今は並びの一番前の #1491（作った・off）/);
  assert.deepEqual(kinds({ ...mk("building", "作業員W2"), wip: [Wp(1943, "building", "作業員W1", 1781), Wp(1491, "building", "作業員W2", 1781)] }), [], "今が別の人の作り中なら並びは合っている");
  const fixed: MustDoFact = { ...mk("built_off"), kids: [K(1491, 1781, "built_off", "作業員W1", { order: 0, progressH: 1 }), K(1943, 1781, "building", "作業員W1", { order: -1, progressH: 1 })] };
  assert.deepEqual(kinds(fixed), [], "並びを直せば消える");
  assert.deepEqual(kinds(mk("todo")).filter((k) => k.startsWith("now_mismatch")), ["now_mismatch:1943"], "今が未着手のまま次を作る＝赤");
  assert.deepEqual(kinds(mk("passed")).filter((k) => k.startsWith("now_mismatch")), ["now_mismatch:1943"]);
  for (const s of ["testing", "waiting_owner", "blocked"]) assert.deepEqual(kinds(mk(s)), [], `今が ${s} の間に次を作るのは正しい`);
});

ok("今の行の下（孫）を作っているのは今と違う行に数えない・別の子の下の孫は数える", () => {
  const f = (grandParent: number): MustDoFact => ({
    pillars: [P(1782, 7, "統括役")],
    kids: [K(1882, 1782, "built_off", "統括役", { order: 0, progressH: 1 }), K(1827, 1782, "todo", "統括役", { order: 1 })],
    wip: [Wp(2200, "building", "統括役", grandParent, { progressH: 1 })],
  });
  assert.deepEqual(kinds(f(1882)), [], "今 #1882 の下を作っている");
  const got = mustDoStalls(f(1827), NOW);
  assert.deepEqual(got.map((x) => x.kind), ["now_mismatch"]);
  assert.match(got[0].text, /統括役 は #2200（柱の子 #1827 の下） を作っているのに、柱7 の今は並びの一番前の #1882（作った・off）/);
});

ok("12/27 W2 の実物: 柱1 の今 #1835 が試験中の間に #1941 を作る＝赤にしない", () => {
  const f: MustDoFact = {
    pillars: [P(1776, 1, "作業員W2")],
    kids: [K(1835, 1776, "testing", "作業員W2", { order: 0, progressH: 2 }), K(1941, 1776, "building", "作業員W2", { order: 4, progressH: 1 })],
    wip: [Wp(1835, "testing", "作業員W2", 1776), Wp(1941, "building", "作業員W2", 1776)],
  };
  assert.deepEqual(kinds(f), []);
});

ok("悪い入力の自己点検: 柱の行そのもの（building・題が【絶対・柱）は作りかけに数えない／今いない作業員の古い行は数えない", () => {
  const f: MustDoFact = {
    pillars: [P(1783, 8, "統括役")],
    kids: [K(1888, 1783, "testing", "統括役", { order: 0, progressH: 1 })],
    wip: [
      Wp(1888, "testing", "統括役", 1783),
      Wp(1783, "building", "統括役", null, { title: "【絶対・柱8】やり切る仕組み: 決め" }),
      Wp(1784, "building", "統括役", null, { title: "【絶対・柱9】DB の整理" }),
      Wp(700, "building", "作業員W3", null), Wp(701, "building", "作業員W3", null),
    ],
  };
  assert.deepEqual(kinds(f), []);
});

ok("判定: 読んでいない・読めない・柱0 は？／止まりがあれば赤（理由に件数と中身）／無ければ緑（柱ごとの今を出す）", () => {
  assert.deepEqual(mustDoPillarVerdict(undefined, NOW), { state: "unknown", why: "読んでいない" });
  assert.equal(mustDoPillarVerdict(null, NOW).state, "unknown");
  assert.match(mustDoPillarVerdict(null, NOW).why, new RegExp(`${MUST_DO_READ_LIMIT}行`));
  assert.equal(mustDoPillarVerdict({ pillars: [], kids: [], wip: [] }, NOW).state, "unknown");
  const red = mustDoPillarVerdict({ pillars: [P(9, 9, "統括役")], kids: [K(1886, 9, "todo", "統括役", { order: 0 })], wip: [] }, NOW);
  assert.equal(red.state, "bad");
  assert.match(red.why, /^絶対リストの止まり 1（柱9 の今 #1886 は未着手/);
  const green = mustDoPillarVerdict({ pillars: [P(9, 9, "統括役"), P(3, 3, "作業員W1")], kids: [K(1886, 9, "todo", "統括役", { order: 0 })], wip: [Wp(1888, "testing", "統括役", 9)] }, NOW);
  assert.equal(green.state, "ok");
  assert.match(green.why, /柱 2本の今: 柱9 #1886（未着手）・柱3 子なし／柱でない作りかけ 1本/);
});

ok("12/27 19時の台帳の形を通すと、出るのは柱6 の今と違う行の作り中だけ（柱の孫 #1931・#1944 は柱7 の下・柱1 の #1835 は 21時間＝3時間後に赤）", () => {
  const f: MustDoFact = {
    pillars: [P(1776, 1, "作業員W2"), P(1781, 6, "作業員W1"), P(1782, 7, "統括役"), P(1783, 8, "統括役"), P(1785, 9, "統括役")],
    kids: [
      K(1835, 1776, "testing", "作業員W2", { order: 0, progressH: 21 }),
      K(1941, 1776, "building", "作業員W2", { order: 4, progressH: 1 }),
      K(1491, 1781, "built_off", "作業員W1", { order: 0, progressH: 1 }),
      K(1943, 1781, "building", "作業員W1", { order: 131, progressH: 1 }),
      K(1882, 1782, "built_off", "統括役", { order: 0, progressH: 24 }),
      K(1942, 1782, "testing", "統括役", { order: 3, progressH: 3 }),
      K(1888, 1783, "testing", "統括役", { order: 1, progressH: 1 }),
      K(1886, 1785, "todo", "統括役", { order: 0 }),
    ],
    wip: [
      Wp(1943, "building", "作業員W1", 1781, { progressH: 1 }), Wp(1941, "building", "作業員W2", 1776, { progressH: 1 }),
      Wp(1931, "testing", "作業員W2", 1882, { progressH: 1.5 }), Wp(1835, "testing", "作業員W2", 1776, { progressH: 21 }),
      Wp(1944, "testing", "統括役", 1882, { progressH: 1 }), Wp(1942, "testing", "統括役", 1782, { progressH: 3 }), Wp(1888, "testing", "統括役", 1783, { progressH: 1 }),
    ],
  };
  assert.deepEqual(kinds(f), ["now_mismatch:1943"]);
  assert.deepEqual(kinds(f, NOW + 3 * 3_600_000).filter((k) => k.startsWith("stale")), ["stale_active:1835"]);
});

// ── 2026-12-31 統括役（台帳 #2083）: blocker の「待ち: MM/DD HH:MM 何の数」の時刻＋幅までは進みの線を越えても赤にしない ──
const NOW2 = Date.parse("2026-12-30T18:55:00Z"); // 12/31 03:55 JST（12/31 の見回りの時刻）
const jst = (s: string) => Date.parse(`${s}+09:00`);
const W1966 = "待ち: 12/31 06:40 地図の朝の数（backdata:map・② の2朝目）・01/01 06:40 に3朝目";
const W1832 = "待ち: 12/30 朝の audit-near-opinion-daily（--hours=168）の数（今夜の見張りの採点の後）・W1 に確かめ中（12/29 18:46 統括役の見回り）";

ok("待ちの読み: 待ちの書き方でない（none）／時刻が無い（no_time）／読めた（at・最初の時刻・JST・1桁・全角のコロン）", () => {
  for (const b of [null, undefined, "", "詰まり: 係が止まっている", "待つ: 12/31 06:40 の数", "（待ち: 12/31 06:40）"]) assert.deepEqual(mustDoWaitOf(b, NOW2), { kind: "none" }, String(b));
  assert.equal(mustDoWaitOf(W1832, NOW2).kind, "no_time", "12/29 の #1832 の形（「朝」で時刻が無い）");
  assert.equal(mustDoWaitOf("待ち：朝の数", NOW2).kind, "no_time", "全角のコロンの頭も待ちの書き方");
  assert.equal(mustDoWaitOf("待ち: 12/31 06:400 の数", NOW2).kind, "no_time", "分が3桁＝時刻として読まない");
  const w = mustDoWaitOf(W1966, NOW2);
  assert.equal(w.kind, "at");
  if (w.kind !== "at") return;
  assert.equal(w.atMs, jst("2026-12-31T06:40:00"), "最初の時刻（12/31 06:40）・後ろの 01/01 06:40 は読まない");
  assert.equal(w.label, "12/31 06:40");
  const one = mustDoWaitOf("待ち: 1/1 6:40 の数", NOW2);
  assert.ok(one.kind === "at" && one.label === "01/01 06:40" && one.atMs === jst("2027-01-01T06:40:00"), "1桁の月日と時・12/31 に 01/01 は来年");
  const zen = mustDoWaitOf("待ち：12/31 06：40 の数", NOW2);
  assert.ok(zen.kind === "at" && zen.atMs === jst("2026-12-31T06:40:00"), "全角のコロン");
  const prev = mustDoWaitOf("待ち: 12/31 23:00 の数", jst("2027-01-01T01:00:00"));
  assert.ok(prev.kind === "at" && prev.atMs === jst("2026-12-31T23:00:00"), "01/01 に 12/31 は去年");
});

ok("待ちの読み（悪い入力は崩れ＝bad・赤のまま）: 13月・25時・60分・無い日付・閏年でない 2/29・72時間より先", () => {
  const bad = (b: string, now = NOW2) => { const r = mustDoWaitOf(b, now); assert.equal(r.kind, "bad", b); return r.kind === "bad" ? r.why : ""; };
  assert.match(bad("待ち: 13/40 06:40 の数"), /月日か時刻が読めない/);
  assert.match(bad("待ち: 12/31 25:00 の数"), /月日か時刻が読めない/);
  assert.match(bad("待ち: 12/31 06:60 の数"), /月日か時刻が読めない/);
  assert.match(bad("待ち: 02/30 06:40 の数"), /無い日付/);
  assert.match(bad("待ち: 02/29 06:40 の数"), /無い日付/, "12/30 から見た 2025・2026・2027 はどれも閏年でない");
  const far = bad("待ち: 01/05 06:40 の数");
  assert.match(far, new RegExp(`01/05 06:40 が ${MUST_DO_WAIT_MAX_AHEAD_HOURS}時間より先`), "5日先の待ちで赤を黙らせない");
  const edge = mustDoWaitOf("待ち: 01/03 03:55 の数", NOW2);
  assert.equal(edge.kind, "at", `ちょうど ${MUST_DO_WAIT_MAX_AHEAD_HOURS}時間先は受け取る`);
});

ok("待ちの幅: 時刻＋6時間の前は待ち・ちょうど6時間で赤に戻る", () => {
  const w = mustDoWaitOf(W1966, NOW2);
  const at = jst("2026-12-31T06:40:00");
  assert.equal(mustDoWaitHolds(w, NOW2), true);
  assert.equal(mustDoWaitHolds(w, at + MUST_DO_WAIT_GRACE_HOURS * 3_600_000 - 60_000), true);
  assert.equal(mustDoWaitHolds(w, at + MUST_DO_WAIT_GRACE_HOURS * 3_600_000), false);
  assert.equal(mustDoWaitHolds(mustDoWaitOf(W1832, NOW2), NOW2), false, "時刻の無い待ちは待ちにしない");
  assert.equal(mustDoWaitHolds({ kind: "none" }, NOW2), false);
});

ok("止まり×待ち: 試験中・作った・off の今は待ちの間は赤にしない（待ちに出す）・過ぎた／時刻なし／崩れは赤で訳を足す・blocker なしは今と1字も同じ", () => {
  const f = (stage: string, h: number, blocker: string | null | undefined): MustDoFact => ({
    pillars: [P(1779, 4, "作業員W1")],
    kids: [{ ...K(1966, 1779, stage, "作業員W2", { order: 0, progressH: h }), blocker }],
    wip: [Wp(1966, stage, "作業員W2", 1779, { progressH: h })],
  });
  const fa = (h: number, b: string | null | undefined) => f("testing", h, b);
  // NOW（12/27 19:50 JST）を基準に、待ちの時刻を前後に置く
  assert.deepEqual(kinds(fa(47, "待ち: 12/28 06:40 地図の朝の数")), [], "試験中 47時間・待ちの時刻の前＝赤にしない");
  assert.deepEqual(mustDoWaits(fa(47, "待ち: 12/28 06:40 地図の朝の数"), NOW).map((w) => `${w.pillar}:${w.id}:${w.label}:${w.hours}`), ["柱4:1966:12/28 06:40:47"]);
  assert.deepEqual(kinds(f("built_off", 50, "待ち: 12/28 06:40 の数")), [], "作った・off 50時間も待ちの間は赤にしない");
  const past = mustDoStalls(fa(47, "待ち: 12/27 13:50 の数"), NOW);
  assert.deepEqual(past.map((x) => x.kind), ["stale_active"], "時刻＋6時間ちょうど＝赤に戻る");
  assert.match(past[0].text, /47時間進んでいない（待ち 12\/27 13:50 を6時間過ぎた＝数を読んで進めるか次の時刻を書く）$/);
  assert.match(mustDoStalls(fa(30, W1832), NOW)[0].text, /30時間進んでいない（待ちに時刻が無い＝「待ち: MM\/DD HH:MM 何の数」と書けば時刻まで待ちと出る）$/);
  assert.match(mustDoStalls(fa(30, "待ち: 13/40 06:40 の数"), NOW)[0].text, /30時間進んでいない（待ちの書き方が読めない: 月日か時刻が読めない（13\/40 06:40））$/);
  assert.match(mustDoStalls(fa(30, "待ち: 01/05 06:40 の数"), NOW)[0].text, /（待ちの書き方が読めない: 待ちの時刻 01\/05 06:40 が 72時間より先/);
  for (const b of [null, undefined, "", "詰まり: 係が止まっている"]) {
    const x = mustDoStalls(fa(25, b), NOW);
    assert.equal(x.length, 1);
    assert.match(x[0].text, /柱4 の今 #1966（試験中・作業員W2）が 25時間進んでいない$/, `待ちの書き方でない blocker（${String(b)}）は今と1字も同じ`);
  }
  assert.deepEqual(kinds(fa(10, "待ち: 12/27 13:50 の数")), [], "線の前は待ちの時刻を過ぎていても何も出さない");
  assert.deepEqual(mustDoWaits(fa(10, "待ち: 12/28 06:40 の数"), NOW), [], "線の前は待ちにも出さない（越えた物だけ）");
});

ok("待ちは進みの線だけに効く: 未着手の手が空いている・1人1つ・今と違う行の作り中は blocker に待ちがあっても赤", () => {
  const idle: MustDoFact = { pillars: [P(9, 9, "統括役")], kids: [{ ...K(1886, 9, "todo", "統括役", { order: 0 }), blocker: "待ち: 12/28 06:40 の数" }], wip: [] };
  assert.deepEqual(kinds(idle), ["idle:1886"]);
  const mismatch: MustDoFact = {
    pillars: [P(1781, 6, "作業員W1")],
    kids: [{ ...K(1491, 1781, "built_off", "作業員W1", { order: 0, progressH: 1 }), blocker: "待ち: 12/28 06:40 の数" }, K(1943, 1781, "building", "作業員W1", { order: 131, progressH: 1 })],
    wip: [Wp(1943, "building", "作業員W1", 1781)],
  };
  assert.deepEqual(kinds(mismatch), ["now_mismatch:1943"]);
});

ok("待ちと下の作りかけの注記は両方付く（下の進みで数えても線を越え、待ちの時刻も過ぎた）", () => {
  const f: MustDoFact = {
    pillars: [P(1782, 7, "統括役")],
    kids: [{ ...K(1882, 1782, "built_off", "統括役", { order: 0, progressH: 80 }), blocker: "待ち: 12/27 13:50 の数" }],
    wip: [Wp(1944, "testing", "統括役", 1882, { progressH: 49 })],
  };
  assert.match(mustDoStalls(f, NOW)[0].text, /49時間 試験にも on にも進んでいない（下の作りかけの進みで数えた）（待ち 12\/27 13:50 を6時間過ぎた/);
});

ok("判定: 待ちだけなら緑で、文に待ちの今と時刻を出す／赤と待ちが両方あれば赤で、文に待ちも出す", () => {
  const f = (extra: PillarKid[] = []): MustDoFact => ({
    pillars: [P(1779, 4, "作業員W1"), ...(extra.length ? [P(1782, 7, "統括役")] : [])],
    kids: [{ ...K(1966, 1779, "testing", "作業員W2", { order: 0, progressH: 47 }), blocker: "待ち: 12/28 06:40 地図の朝の数" }, ...extra],
    wip: [Wp(1966, "testing", "作業員W2", 1779, { progressH: 47 }), ...extra.map((k) => Wp(k.id, k.stage, k.owner, k.parent_id, { progressH: 25 }))],
  });
  const g = mustDoPillarVerdict(f(), NOW);
  assert.equal(g.state, "ok");
  assert.match(g.why, new RegExp(`／待ち 1（柱4 #1966 は 12/28 06:40 の数の待ち・進み 47時間前・時刻＋${MUST_DO_WAIT_GRACE_HOURS}時間まで赤にしない）$`));
  const r = mustDoPillarVerdict(f([K(2009, 1782, "testing", "統括役", { order: 0, progressH: 25 })]), NOW);
  assert.equal(r.state, "bad");
  assert.match(r.why, /^絶対リストの止まり 1（柱7 の今 #2009（試験中・統括役）が 25時間進んでいない）／/);
  assert.match(r.why, /／待ち 1（柱4 #1966 は 12\/28 06:40 の数の待ち/);
  assert.doesNotMatch(mustDoPillarVerdict({ pillars: [P(9, 9, "統括役")], kids: [K(1886, 9, "todo", "統括役", { order: 0 })], wip: [Wp(1888, "testing", "統括役", 9)] }, NOW).why, /待ち/, "待ちが無ければ文に出さない");
});

ok("12/31 03:55 の台帳の形: 柱4 #1966 は 12/31 06:40 の待ち（12:40 まで）・柱2 #1832 は線の前（時刻の無い待ち＝08:10 から赤）・柱7 #2009 は赤", () => {
  const at = (iso: string) => new Date(Date.parse(iso)).toISOString();
  const k = (id: number, parent: number, owner: string, progress: string, blocker: string | null): PillarKid => ({ id, title: `子 ${id}`, stage: "testing", owner, parent_id: parent, pillar_order: 0, created_at: at("2026-12-20T00:00:00Z"), progress_at: at(progress), blocker });
  const kids = [
    k(1966, 1779, "作業員W2", "2026-12-29T04:16:51Z", W1966),
    k(1832, 1777, "作業員W1", "2026-12-29T23:10:25Z", W1832),
    k(2009, 1782, "統括役", "2026-12-29T18:52:52Z", null),
  ];
  const f: MustDoFact = { pillars: [P(1779, 4, "作業員W1"), P(1777, 2, "作業員W1"), P(1782, 7, "統括役")], kids, wip: kids.map((x): WipRow => ({ id: x.id, title: x.title, stage: "testing", owner: x.owner, parent_id: x.parent_id, created_at: x.created_at, progress_at: x.progress_at })) };
  const at0355 = mustDoStalls(f, NOW2).map((x) => `${x.kind}:${x.id}`);
  assert.deepEqual(at0355, ["stale_active:2009"], "03:55 は #2009 だけ赤（#1966 は待ち・#1832 は 19時間）");
  assert.deepEqual(mustDoWaits(f, NOW2).map((w) => `${w.id}:${w.label}`), ["1966:12/31 06:40"]);
  const at0900 = mustDoStalls(f, jst("2026-12-31T09:00:00"));
  assert.deepEqual(at0900.map((x) => `${x.kind}:${x.id}`).sort(), ["stale_active:1832", "stale_active:2009"], "09:00 は #1832 も赤（時刻の無い待ち）・#1966 はまだ待ち");
  assert.match(at0900.find((x) => x.id === 1832)!.text, /待ちに時刻が無い/);
  const at1240 = mustDoStalls(f, jst("2026-12-31T12:40:00"));
  assert.deepEqual(at1240.map((x) => x.id).sort(), [1832, 1966, 2009], "12:40（06:40＋6時間）で #1966 も赤に戻る");
  assert.match(at1240.find((x) => x.id === 1966)!.text, /（待ち 12\/31 06:40 を6時間過ぎた/);
});

ok("正本に1行あり、判定は facts.mustDo を使う（行が消える・別の事実を読む形に変わると止まる）", () => {
  const row = IMPROVE_FLOW_BOTTLENECKS.find((r) => r.id === "must_do_pillar_stall");
  assert.ok(row, "正本に must_do_pillar_stall が無い");
  assert.equal(row!.owner, "統括役");
  assert.ok(row!.kb?.includes("8a553342") && row!.kb?.includes("9e0ef8e5"));
  assert.equal(row!.ledgerItem, undefined, "赤の時は止まりごとに直す人が違う＝決まった台帳の行に結ばない");
  assert.ok(row!.must.includes(`その時刻＋${MUST_DO_WAIT_GRACE_HOURS}時間までは待ち`) && row!.must.includes(`${MUST_DO_WAIT_MAX_AHEAD_HOURS}時間より先は赤のまま`), "must に待ちの決まり（#2083）");
  assert.ok(row!.next.includes(`その時刻＋${MUST_DO_WAIT_GRACE_HOURS}時間まで待ちと出る`), "next の待ちの時間が定数とずれていない（定数を変えたら next も直す）");
  const facts = { nowMs: NOW, mustDo: { pillars: [P(9, 9, "統括役")], kids: [K(1886, 9, "todo", "統括役", { order: 0 })], wip: [] } } as unknown as FlowFacts;
  const res = judgeFlow(facts, [row!]);
  assert.equal(res.length, 1);
  assert.equal(res[0].state, "bad");
  assert.equal(judgeFlow({ nowMs: NOW } as unknown as FlowFacts, [row!])[0].state, "unknown");
});

// 事実の読み: DB の偽物（呼んだ鎖を残す）。読めない・上限に届いた＝null／柱0＝空の事実／柱に着かない親は段ごとに読み足す
type Call = { table: string; chain: Array<[string, unknown[]]> };
function fakeSb(results: Array<{ data: unknown[] | null; error: { message: string } | null }>, calls: Call[]): SupabaseClient {
  let i = 0;
  const from = (table: string) => {
    const call: Call = { table, chain: [] };
    calls.push(call);
    const q: Record<string, unknown> = {};
    for (const m of ["select", "like", "not", "order", "limit", "in"]) q[m] = (...a: unknown[]) => { call.chain.push([m, a]); return q; };
    q.then = (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => Promise.resolve(results[i++] ?? { data: [], error: null }).then(res, rej);
    return q;
  };
  return { from } as unknown as SupabaseClient;
}

async function factsTests() {
  const calls: Call[] = [];
  const pillars = [P(1783, 8, "統括役")];
  const kids = [K(1888, 1783, "testing", "統括役", { order: 1 })];
  const wip = [Wp(1888, "testing", "統括役", 1783)];
  const f = await mustDoPillarFacts(fakeSb([{ data: pillars, error: null }, { data: kids, error: null }, { data: wip, error: null }], calls));
  assert.deepEqual(f, { pillars, kids, wip, ancestors: [] });
  assert.equal(calls.length, 3, "途中の親が要らない時は読みは3つ");
  assert.ok(calls.every((c) => c.table === "work_items"));
  const limits = calls.map((c) => c.chain.find(([m]) => m === "limit")?.[1][0] as number);
  assert.ok(limits.every((l) => typeof l === "number" && l < 1000), `limit は 1,000 未満（${limits.join(",")}）`);
  assert.deepEqual(calls[0].chain.find(([m]) => m === "like")?.[1], ["title", `${PILLAR_TITLE_PREFIX}%`]);
  assert.deepEqual(calls[1].chain.find(([m]) => m === "in")?.[1], ["parent_id", [1783]]);
  assert.ok(String(calls[1].chain.find(([m]) => m === "select")?.[1][0]).split(",").includes("blocker"), "柱の子の読みに blocker（待ちの時刻・#2083）");
  assert.deepEqual(calls[2].chain.find(([m]) => m === "in")?.[1], ["stage", ["building", "testing"]]);
  n++;
  // 孫の親が済みの子（kids に無い）→ 1段目で済みの子・2段目は柱に着く＝読み足しは1回
  const calls2: Call[] = [];
  const wip2 = [Wp(2001, "testing", "統括役", 1500)];
  const f2 = await mustDoPillarFacts(fakeSb([{ data: pillars, error: null }, { data: kids, error: null }, { data: wip2, error: null }, { data: [A(1500, 1783)], error: null }], calls2));
  assert.deepEqual(f2?.ancestors, [A(1500, 1783)]);
  assert.equal(calls2.length, 4);
  assert.deepEqual(calls2[3].chain.find(([m]) => m === "in")?.[1], ["id", [1500]]);
  assert.deepEqual(pillarPathOf(2001, f2!), { pillar: 1783, via: 1500 });
  n++;
  assert.equal(await mustDoPillarFacts(fakeSb([{ data: null, error: { message: "x" } }], [])), null);
  assert.equal(await mustDoPillarFacts(fakeSb([{ data: pillars, error: null }, { data: null, error: { message: "y" } }], [])), null);
  assert.equal(await mustDoPillarFacts(fakeSb([{ data: pillars, error: null }, { data: kids, error: null }, { data: wip2, error: null }, { data: null, error: { message: "z" } }], [])), null, "途中の親が読めない＝null");
  const full = Array.from({ length: MUST_DO_READ_LIMIT }, (_, j) => K(5000 + j, 1783, "todo", "統括役"));
  assert.equal(await mustDoPillarFacts(fakeSb([{ data: pillars, error: null }, { data: full, error: null }], [])), null, "上限に届いたら切れた扱い");
  assert.deepEqual(await mustDoPillarFacts(fakeSb([{ data: [], error: null }], [])), { pillars: [], kids: [], wip: [], ancestors: [] });
  n++;
}

factsTests().then(() => console.log(`must-do-pillars ok ${n}`)).catch((e) => { console.error(e); process.exit(1); });
