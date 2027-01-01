// scripts/lib/__tests__/backlog-queues.test.ts — 放置の地図の名簿・数え・判定・第2の竹内と動ける範囲（台帳 #2234・#2233 S0・KB 2fc83c3a・09fb006e・77a90990）
// 実行: npx tsx scripts/lib/__tests__/backlog-queues.test.ts
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import {
  BACKLOG_QUEUES, BACKLOG_GAP_ITEMS, BACKLOG_METRIC_HEAD, BACKLOG_OVERRUN_RED, queueSnapshot, seriesSnapshot, backlogQualityRows, backlogMapVerdict, backlogMapLines,
  st2CertaintyOf, st2ConfidenceOf, closeAuthority, auditSampleOf, registryProblems, ST2_SURE_MIN_N, itemsOf, backlogDaysOf,
  type BacklogQueue, type QueueItem, type QueueSnapshot, type BacklogDay,
} from "../backlog-queues";
import { IMPROVE_FLOW_BOTTLENECKS } from "../improve-flow-bottlenecks";

let ok = 0;
const t = (name: string, fn: () => void) => { try { fn(); ok++; } catch (e) { console.error(`✗ ${name}`); throw e; } };
const D = 86_400_000;
// 2027-01-01 20:00 JST
const NOW = Date.parse("2027-01-01T11:00:00.000Z");
const ROOT = join(__dirname, "..", "..", "..");
const watcherIds = new Set(IMPROVE_FLOW_BOTTLENECKS.map((r) => r.id));
const ctx = { exists: (p: string) => existsSync(join(ROOT, p)), watcherIds };
const q = (id: string) => BACKLOG_QUEUES.find((x) => x.id === id)!;

t("名簿の点検: 今の名簿は問題 0（やめる道具が実在・見張りが流れの点検にある・第2の竹内の役目と質へのつながりがある）", () => {
  assert.deepEqual(registryProblems(BACKLOG_QUEUES, ctx), []);
});

t("名簿の点検: 悪い名簿を止める（道も道を作る行も無い・見張りが無い・道具が無い・状態の重なり・役目が空）", () => {
  const base = q("ledger");
  const bad: BacklogQueue[] = [
    { ...base, id: "no_drop", drop: { tool: null, how: "x" } },
    { ...base, id: "no_watch", watchers: [] },
    { ...base, id: "ghost_watch", watchers: ["無い行"] },
    { ...base, id: "ghost_tool", drop: { tool: "scripts/無い道具.ts", how: "x" } },
    { ...base, id: "dup_state", openStates: ["todo"], reflectStates: ["todo"] },
    { ...base, id: "no_st2", st2: { judges: "", reads: [], actOn: [] } },
    { ...base, id: "no_quality", quality: { metric: "", order: "" } },
    { ...base, id: "Bad-Id" },
    { ...base, id: "no_item", ledgerItem: 0 },
    { ...base, id: "series_no_metric", kind: "series", metric: undefined },
  ];
  const ps = registryProblems(bad, ctx);
  for (const id of ["no_drop", "no_watch", "ghost_watch", "ghost_tool", "dup_state", "no_st2", "no_quality", "Bad-Id", "no_item", "series_no_metric"]) {
    assert.ok(ps.some((p) => p.startsWith(`行列 ${id}:`)), `${id} を止める（${ps.join(" / ")}）`);
  }
  assert.ok(registryProblems([base, base], ctx).some((p) => p.includes("id が重なる")));
});

t("名簿: 竹内さんの指摘はやめる道が無い＝道を作る台帳の行がある・道のある行列は gapItem を持たない", () => {
  assert.equal(q("owner_pointers").drop.tool, null);
  assert.ok(BACKLOG_GAP_ITEMS.pointers > 0 && q("owner_pointers").drop.gapItem === BACKLOG_GAP_ITEMS.pointers);
  for (const x of BACKLOG_QUEUES.filter((y) => y.drop.tool)) assert.equal(x.drop.gapItem, undefined, `${x.id}`);
});

t("名簿: 並びは質への効き目の順（試験で分かったのに本番に出ていない物・台帳・作ったまま off が先・誰も読まない物差しと枝は後ろ）", () => {
  const ids = BACKLOG_QUEUES.map((x) => x.id);
  assert.deepEqual(ids.slice(0, 3), ["exam_not_reflected", "ledger", "off_backlog"]);
  assert.ok(ids.indexOf("metric_floating") > ids.indexOf("aix_suggestions"));
  assert.equal(ids[ids.length - 1], "branches");
});

t("名簿: 消す物と竹内さんが決める物は第2の竹内の「分かる」でも統括役が動かない（AIX の提案のやめる・枝・第2の竹内の考えの確かめ）", () => {
  assert.ok(!q("aix_suggestions").st2.actOn.includes("drop"));
  assert.ok(!q("branches").st2.actOn.includes("drop"));
  assert.ok(!q("st2_thoughts").st2.actOn.includes("drop"));
});

const item = (o: Partial<{ created: number; closed: number | null; as: "reflect" | "drop" | null; move: number | null; waiting: boolean }>): QueueItem => ({
  createdMs: NOW - (o.created ?? 1) * D, closedMs: o.closed != null ? NOW - o.closed * D : null, closedAs: o.as ?? null,
  lastMoveMs: o.move != null ? NOW - o.move * D : null, waiting: o.waiting,
});

t("数え: 7日の入った・反映・やめた・止まり・作る＞閉じるの日数（今日は入れない・待ちは止まりに数えない）", () => {
  const items = [
    item({ created: 1 }), item({ created: 1 }), item({ created: 2 }), // 入った 3（開いたまま）
    item({ created: 30, closed: 1, as: "reflect" }), item({ created: 30, closed: 3, as: "drop" }), // 閉じた 2
    item({ created: 0.1 }), // 今日作った＝入ったに数えない
    item({ created: 40, move: 20 }), item({ created: 40, move: 20, waiting: true }), item({ created: 40, move: 2 }), // 止まり 1（待ちと動いた物を除く）
    item({ created: 40, closed: 0.1, as: "reflect" }), // 今日閉じた＝閉じたに数えない・開いたにも数えない
  ];
  const s = queueSnapshot("ledger", "rows", items, NOW, 14);
  assert.equal(s.created, 3);
  assert.equal(s.reflected, 1);
  assert.equal(s.dropped, 1);
  assert.equal(s.open, 7);
  assert.equal(s.stalled, 1);
  assert.equal(s.oldestStalledDays, 20);
  assert.equal(s.overRun, 2, "昨日・一昨日は作った＞閉じた（3日前は閉じた 1＞作った 0）");
});

t("数え: 動いた時刻が無い物は作った時刻で止まりを見る", () => {
  const s = queueSnapshot("x", "rows", [item({ created: 15 }), item({ created: 13 })], NOW, 14);
  assert.equal(s.stalled, 1);
});

t("quality_daily の行: backlog:<行列>・value＝止まり・n＝開いた・detail＝数の全部", () => {
  const rows = backlogQualityRows([seriesSnapshot("off_backlog", 210)], "2027-01-02");
  assert.deepEqual(rows[0], { day: "2027-01-02", metric: `${BACKLOG_METRIC_HEAD}:off_backlog`, scope: "all", value: 210, n: 210, detail: seriesSnapshot("off_backlog", 210) });
});

const snap = (id: string, o: Partial<QueueSnapshot>): QueueSnapshot => ({ id, kind: "rows", open: 10, stalled: 5, created: 3, reflected: 3, dropped: 0, overRun: 0, oldestStalledDays: 20, ...o });
const two: BacklogQueue[] = [q("ledger"), q("off_backlog")];
const latestOf = (xs: Array<[string, QueueSnapshot, string?]>) => new Map<string, BacklogDay>(xs.map(([id, s, day]) => [id, { day: day ?? "2027-01-01", snap: s }]));

t("判定: 閉じる速さが追いつき止まりが減っている＝緑", () => {
  const v = backlogMapVerdict(two, latestOf([["ledger", snap("ledger", {})], ["off_backlog", seriesSnapshot("off_backlog", 200)]]), new Map([["ledger", snap("ledger", { stalled: 9 })], ["off_backlog", seriesSnapshot("off_backlog", 210)]]), NOW);
  assert.equal(v.state, "ok", v.why);
});

t("判定: 作る＞閉じるが続く・止まりが減らない・series が減らない＝赤（台帳の行に結ぶ）", () => {
  const v = backlogMapVerdict(two,
    latestOf([["ledger", snap("ledger", { created: 30, reflected: 5, dropped: 2, overRun: BACKLOG_OVERRUN_RED })], ["off_backlog", seriesSnapshot("off_backlog", 210)]]),
    new Map([["ledger", snap("ledger", { stalled: 5 })], ["off_backlog", seriesSnapshot("off_backlog", 170)]]), NOW);
  assert.equal(v.state, "bad");
  assert.equal(v.bad.length, 2);
  assert.match(v.bad[0].why, /7日で入った 30・閉じた 7/);
  assert.match(v.bad[0].why, /止まり 5→5/);
  assert.match(v.bad[1].why, /止まり 170→210/);
  assert.equal(v.bad[0].ledgerItem, 2233);
});

t("判定: 作る＞閉じるが1日だけの山は待つ・止まりが 0 なら7日前と同じでも緑", () => {
  const v = backlogMapVerdict([q("ledger")], latestOf([["ledger", snap("ledger", { created: 9, reflected: 1, overRun: 1, stalled: 0 })]]), new Map([["ledger", snap("ledger", { stalled: 0 })]]), NOW);
  assert.equal(v.state, "ok", v.why);
});

t("判定: 最初の週（7日前の数が無い）は流入と流出だけで見る", () => {
  const v = backlogMapVerdict([q("ledger")], latestOf([["ledger", snap("ledger", { stalled: 100 })]]), new Map(), NOW);
  assert.equal(v.state, "ok", v.why);
});

t("判定: やめる道が無い行列はいつも赤・数えが止まった・数が無い行列も赤・全部無ければ ？", () => {
  const v = backlogMapVerdict([q("owner_pointers"), q("ledger"), q("aix_suggestions")],
    latestOf([["owner_pointers", snap("owner_pointers", { stalled: 0 })], ["ledger", snap("ledger", {}), "2026-12-28"]]), new Map(), NOW);
  assert.equal(v.state, "bad");
  assert.match(v.bad.find((b) => b.id === "owner_pointers")!.why, /やめる・閉じる道が無い/);
  assert.match(v.bad.find((b) => b.id === "ledger")!.why, /2026-12-28 から止まっている/);
  assert.match(v.bad.find((b) => b.id === "aix_suggestions")!.why, /数が無い/);
  assert.equal(backlogMapVerdict(two, new Map(), new Map(), NOW).state, "unknown");
});

t("朝の1枚: 名簿の順・やめる道の無い行列に印", () => {
  const ls = backlogMapLines([q("ledger"), q("owner_pointers")], [snap("ledger", {}), snap("owner_pointers", {})]);
  assert.match(ls[1], /^- 台帳の行/);
  assert.match(ls[2], /🔴 やめる道なし→#/);
  assert.match(backlogMapLines([q("ledger")], [])[1], /読めない/);
});

t("第2の竹内の確かさ: 決めが直接当たる・前例の当たりが多い・確かめた考え＝分かる／採点 0 の考えや少ない前例＝仮説／材料なし＝分からない", () => {
  assert.equal(st2CertaintyOf({ direct: true, decisionPriority: 1 }), "分かる");
  assert.equal(st2CertaintyOf({ direct: true, decisionPriority: 2 }), "仮説", "P2 の知見は竹内さんの決めではない");
  assert.equal(st2CertaintyOf({ track: { hit: ST2_SURE_MIN_N, miss: 0 } }), "分かる");
  assert.equal(st2CertaintyOf({ track: { hit: 7, miss: 3 } }), "仮説", "当たり 7割は分かるにしない");
  assert.equal(st2CertaintyOf({ track: { hit: 3, miss: 0 } }), "仮説", "前例が少ない");
  assert.equal(st2CertaintyOf({ thoughts: [{ status: "hypothesis", hit_n: 0, miss_n: 0 }] }), "仮説", "01/01 の46本は全部これ");
  assert.equal(st2CertaintyOf({ thoughts: [{ status: "confirmed", hit_n: 9, miss_n: 1 }] }), "分かる");
  assert.equal(st2CertaintyOf({ thoughts: [{ status: "hypothesis", hit_n: 20, miss_n: 0 }] }), "仮説", "確かめていない考えは当たりが多くても仮説");
  assert.equal(st2CertaintyOf({}), "分からない");
  assert.deepEqual(["分かる", "仮説", "分からない"].map((c) => st2ConfidenceOf(c as never)), ["高", "中", "低"]);
});

t("動ける範囲: 竹内さんの頼み・消す物は竹内さんの確認／分からない・聞く→選択式／仮説は戻せる手だけ／分かるは名簿の actOn の中だけ", () => {
  const L = q("ledger"), A = q("aix_suggestions");
  assert.equal(closeAuthority(L, { action: "drop", certainty: "分かる", ownerRequest: true }), "owner_confirm");
  assert.equal(closeAuthority(L, { action: "keep", certainty: "分かる", ownerRequest: false, deletes: true }), "owner_confirm");
  assert.equal(closeAuthority(L, { action: "ask", certainty: "分かる", ownerRequest: false }), "ask_batch");
  assert.equal(closeAuthority(L, { action: "drop", certainty: "分からない", ownerRequest: false }), "ask_batch");
  assert.equal(closeAuthority(L, { action: "drop", certainty: "仮説", ownerRequest: false }), "ask_batch");
  assert.equal(closeAuthority(L, { action: "bundle", certainty: "仮説", ownerRequest: false }), "reversible_only");
  assert.equal(closeAuthority(L, { action: "keep", certainty: "仮説", ownerRequest: false }), "reversible_only");
  assert.equal(closeAuthority(L, { action: "drop", certainty: "分かる", ownerRequest: false }), "act");
  assert.equal(closeAuthority(A, { action: "drop", certainty: "分かる", ownerRequest: false }), "ask_batch", "AIX の提案の却下は竹内さん");
  assert.equal(closeAuthority(A, { action: "bundle", certainty: "分かる", ownerRequest: false }), "act");
});

t("抜き取り: 任せた物の5件に1件（少なくとも1件）を選択式に混ぜる・並びで決まる", () => {
  assert.deepEqual(auditSampleOf([9, 3, 7, 1, 5, 11]), [1, 11]);
  assert.deepEqual(auditSampleOf([4, 2], 5), [2]);
  assert.deepEqual(auditSampleOf([]), []);
});

t("そろえた行→数えの1件: 名簿の状態の組で 反映／やめた／待ち／開いた に分け、名簿に無い状態は開いたとして数えて件数を返す", () => {
  const { items, unknownStates } = itemsOf(q("aix_suggestions"), [
    { state: "pending", created_at: "2026-12-01T00:00:00Z", moved_at: "2026-12-02T00:00:00Z" },
    { state: "implemented", created_at: "2026-12-01T00:00:00Z", closed_at: "2026-12-30T00:00:00Z" },
    { state: "dismissed", created_at: "2026-12-01T00:00:00Z", closed_at: null, moved_at: "2026-12-29T00:00:00Z" },
    { state: "新しい状態", created_at: "2026-12-01T00:00:00Z" },
    { state: "pending", created_at: null },
  ]);
  assert.equal(items.length, 4, "作った時刻の無い行は数えない");
  assert.deepEqual(items.map((x) => x.closedAs), [null, "reflect", "drop", null]);
  assert.equal(items[2].closedMs, Date.parse("2026-12-29T00:00:00Z"), "閉じた時刻が無ければ動いた時刻");
  assert.deepEqual(unknownStates, { 新しい状態: 1 });
  const w = itemsOf(q("ledger"), [{ state: "waiting_owner", created_at: "2026-11-01T00:00:00Z" }]);
  assert.equal(w.items[0].waiting, true);
  assert.deepEqual(w.unknownStates, {});
});

t("判定: 名簿に無い状態が表に出たら赤（表の状態が増えた＝名簿を直す）", () => {
  const v = backlogMapVerdict([q("ledger")], latestOf([["ledger", snap("ledger", { unknownStates: { archived: 3 } })]]), new Map(), NOW);
  assert.equal(v.state, "bad");
  assert.match(v.why, /名簿に無い状態 archived 3/);
});

t("quality_daily の行→行列ごとの一番新しい日と 6〜8日前で7日に一番近い日・崩れた行は数えない", () => {
  const row = (day: string, id: string, stalled: number) => ({ day, metric: `${BACKLOG_METRIC_HEAD}:${id}`, detail: snap(id, { stalled }) });
  const { latest, weekAgo } = backlogDaysOf([
    row("2027-01-10", "ledger", 5), row("2027-01-09", "ledger", 6), row("2027-01-04", "ledger", 8), row("2027-01-03", "ledger", 9), row("2027-01-01", "ledger", 11),
    row("2027-01-10", "aix_suggestions", 3), row("2027-01-07", "aix_suggestions", 4),
    { day: "2027-01-10", metric: `${BACKLOG_METRIC_HEAD}:broken`, detail: { open: "x" } },
    { day: "2027-01-10", metric: "core:off_backlog", detail: snap("x", {}) },
  ]);
  assert.equal(latest.get("ledger")!.day, "2027-01-10");
  assert.equal(weekAgo.get("ledger")!.stalled, 9, "7日前（01/03）");
  assert.equal(weekAgo.has("aix_suggestions"), false, "3日前しか無い＝最初の週");
  assert.equal(latest.has("broken"), false);
  assert.equal(latest.size, 2);
});

console.log(`ok ${ok}`);
