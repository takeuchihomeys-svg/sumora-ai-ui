// scripts/lib/__tests__/must-see.test.ts — 絶対に見る物（scripts/lib/must-see.ts・KB b180ea8a・599027c6・CLAUDE.md 絶対ルール 9・10・台帳 #2283）
//   実行: npx tsx scripts/lib/__tests__/must-see.test.ts
//   2027-01-02 統括役: 一覧の id が流れの点検に全部あるか（名を変えたら止める）・悪い一覧（重なり・訳が空・無い id・長すぎ）を止めるか・
//   赤と行の無い物が先頭に出て緑は1行にまとまるか・芯の朝の1枚の一番上に出るか・控えの1行の形（quality_daily の決まりの scope all）を見る。
import assert from "node:assert/strict";
import { MUST_SEE, MUST_SEE_MAX, MUST_SEE_METRIC, mustSeeLines, mustSeeListProblems, mustSeeQdRow, mustSeeRows, mustSeeSnapshot, type MustSeeItem } from "../must-see";
import { IMPROVE_FLOW_BOTTLENECKS, flowMorningLines, type FlowResult } from "../improve-flow-bottlenecks";

let n = 0;
const ok = (name: string, fn: () => void) => { fn(); n++; void name; };
const NOW = Date.parse("2027-01-02T02:30:00Z"); // 01/02 11:30 JST
const res = (id: string, state: FlowResult["state"], extra: Partial<FlowResult> = {}): FlowResult => ({ id, label: `行 ${id}`, state, why: `訳 ${id}`, owner: "統括役", next: `次 ${id}`, ...extra });
const allIds = new Set(IMPROVE_FLOW_BOTTLENECKS.map((r) => r.id));

ok("一覧の id は全部、流れの点検の行にある（名を変えたらここで止まる）", () => {
  assert.deepEqual(mustSeeListProblems(MUST_SEE, allIds), []);
  assert.ok(MUST_SEE.length <= MUST_SEE_MAX, "長さの上限");
  assert.ok(MUST_SEE.some((m) => m.rule === "9 外れから学ぶ") && MUST_SEE.some((m) => m.rule === "10 入れた物を落とさない") && MUST_SEE.some((m) => m.rule === "10 やり切る"), "3つの絶対の向きがそろう");
});

ok("悪い一覧を止める: 重なり・訳が空・無い id・長すぎ", () => {
  const bad: MustSeeItem[] = [
    { id: "watch_running", rule: "10 入れた物を落とさない", why: "a" },
    { id: "watch_running", rule: "10 入れた物を落とさない", why: "b" },
    { id: "no_such_row", rule: "10 やり切る", why: " " },
  ];
  const p = mustSeeListProblems(bad, allIds);
  assert.ok(p.some((x) => x.startsWith("重なり: watch_running")), "重なり");
  assert.ok(p.some((x) => x.startsWith("訳が空: no_such_row")), "訳が空");
  assert.ok(p.some((x) => x.startsWith("流れの点検に無い id: no_such_row")), "無い id");
  const long = Array.from({ length: MUST_SEE_MAX + 1 }, (_, i) => ({ id: `x${i}`, rule: "10 やり切る" as const, why: "w" }));
  assert.ok(mustSeeListProblems(long).some((x) => x.startsWith("長すぎる")), "長すぎる");
});

ok("赤と行の無い物を先頭に1行ずつ（なぜ絶対と次の1手つき）・緑は1行にまとめる", () => {
  const list: MustSeeItem[] = [
    { id: "a", rule: "9 外れから学ぶ", why: "外れが流れない" },
    { id: "b", rule: "10 入れた物を落とさない", why: "黙って落ちる" },
    { id: "c", rule: "10 やり切る", why: "止まる" },
    { id: "gone", rule: "10 やり切る", why: "名が変わった" },
  ];
  const lines = mustSeeLines([res("a", "ok"), res("b", "bad", { ledgerItem: 2282 }), res("c", "unknown")], list);
  assert.match(lines[0], /^### 絶対に見る物（赤 2\/4・CLAUDE\.md 絶対ルール 9・10/);
  assert.match(lines[1], /^- 赤｜\[10 入れた物を落とさない\] 行 b｜訳 b｜なぜ絶対: 黙って落ちる｜→ 次 b（統括役・#2282）$/);
  assert.match(lines[2], /^- 無｜\[10 やり切る\] gone｜流れの点検にこの id の行が無い/);
  assert.match(lines[3], /^- ？｜\[10 やり切る\] 行 c/);
  assert.equal(lines[4], "- 緑 1: a");
  assert.equal(lines.length, 5);
});

ok("全部緑なら見出しと緑の1行だけ（長くしない）", () => {
  const list: MustSeeItem[] = [{ id: "a", rule: "9 外れから学ぶ", why: "w" }, { id: "b", rule: "10 やり切る", why: "w" }];
  assert.deepEqual(mustSeeLines([res("a", "ok"), res("b", "ok")], list).slice(1), ["- 緑 2: a・b"]);
});

// 2027-01-02 統括役（竹内さん 01/02「そのまま放置して俺が聞かれるまで答えへんようになってるんかな」・KB 180ef0ef）: 出口の数は緑でも数を一番上に出す
ok("always の行は緑でも一番上に数つきで出る・赤ならその次の1手も・？でも一番上（ほかの赤より前）", () => {
  const list: MustSeeItem[] = [{ id: "a", rule: "9 外れから学ぶ", why: "w" }, { id: "x", rule: "10 やり切る", why: "出口", always: true }, { id: "b", rule: "10 やり切る", why: "w" }];
  const long = "数".repeat(300);
  const green = mustSeeLines([res("a", "bad"), res("x", "ok", { why: long }), res("b", "ok")], list);
  assert.match(green[0], /赤 1\/3/);
  assert.equal(green[1], `- 緑｜[10 やり切る] 行 x｜${long}`);
  assert.match(green[2], /^- 赤｜\[9 外れから学ぶ\] 行 a/);
  assert.equal(green[3], "- 緑 1: b");
  assert.equal(green.length, 4);
  const red = mustSeeLines([res("a", "bad"), res("x", "bad", { why: `切れた手: 積む｜${long}` }), res("b", "ok")], list);
  assert.match(red[0], /赤 2\/3/);
  assert.match(red[1], /^- 赤｜\[10 やり切る\] 行 x｜切れた手: 積む｜数{300}｜なぜ絶対: 出口｜→ 次 x/);
  assert.match(red[2], /^- 赤｜\[9 外れから学ぶ\] 行 a/);
  assert.equal(red.length, 4);
  assert.match(mustSeeLines([res("a", "bad"), res("x", "unknown"), res("b", "ok")], list)[1], /^- ？｜\[10 やり切る\] 行 x/);
});

ok("一覧の一番上は出口の数（always はこの1本だけ＝増やすと埋もれる）・控えの文も長めに残す", () => {
  assert.equal(MUST_SEE[0].id, "exit_chain");
  assert.deepEqual(MUST_SEE.filter((m) => m.always).map((m) => m.id), ["exit_chain"]);
  const snap = mustSeeSnapshot([res("exit_chain", "bad", { why: "数".repeat(400) }), res("watch_running", "bad", { why: "数".repeat(400) })], NOW);
  assert.equal(snap.rows[0].id, "exit_chain");
  assert.equal(snap.rows[0].reason.length, 360);
  assert.equal(snap.rows.find((r) => r.id === "watch_running")?.reason.length, 160);
});

ok("芯の朝の1枚の一番上に絶対に見る物が出る（芯の見出しより前）", () => {
  const results = MUST_SEE.map((m) => res(m.id, "ok"));
  const lines = flowMorningLines(results);
  assert.match(lines[0], /^### 絶対に見る物（赤 0\//);
  const core = lines.findIndex((l) => l.startsWith("### 芯: 改善の流れの詰まり"));
  assert.ok(core > 0, "芯の見出しは後");
});

ok("控えの1行: metric must_see:red・scope all（表の決まりの内）・day は JST・value＝赤の数", () => {
  const snap = mustSeeSnapshot([res("watch_running", "bad")], NOW);
  assert.equal(snap.total, MUST_SEE.length);
  assert.equal(snap.red, MUST_SEE.length, "結果に無い id は行が無い＝赤に数える");
  const row = mustSeeQdRow(snap, NOW);
  assert.equal(row.metric, MUST_SEE_METRIC);
  assert.equal(row.scope, "all");
  assert.equal(row.day, "2027-01-02");
  assert.equal(row.value, snap.red);
  assert.equal(row.n, snap.total);
  assert.equal(row.detail.rows.find((r) => r.id === "watch_running")?.state, "赤");
});

ok("行の状態は点検の結果のまま（判定を二重に持たない）", () => {
  const rows = mustSeeRows([res("watch_running", "bad", { why: "見張りが dry" })]);
  const w = rows.find((r) => r.id === "watch_running");
  assert.equal(w?.state, "bad");
  assert.equal(w?.reason, "見張りが dry");
});

console.log(`must-see: ${n} ok`);
