// scripts/lib/__tests__/pillar-intake.test.ts — 柱の外の行を柱の列へ入れる決まりの試験（台帳 #1837・KB e237c114）
import assert from "node:assert/strict";
import { IMPROVE_FLOW_BOTTLENECKS, MECHANISM_PARTS, mechanismParts, mechanismLines, type FlowResult } from "../improve-flow-bottlenecks";
import type { FlowFacts } from "../improve-flow-bottlenecks";
import { weaknessBundles, weakBundleTitle, weakBundleHead, weakBundleNext, weakBundleGaps, weakBundlePatch, weakBlockStampMs, isWeakBlockStart, WEAK_AREA_FALLBACK, type WeakRow } from "../weakness-bridge";
import { syncWeaknessBundles } from "../weakness-bridge-run";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import { headOf, countOf, bundleKeys, rankRows, pickPillar, pickPillarBalanced, pillarMembership, outsidePillars, closedWithoutMeasure, closedWaiting, closedBeforeLine, closeBasis, measureWait, DONE_LINE_SINCE, hasProductionMeasure, bundleKeyOfTitle, openBundles, rowBundleKey, nextOrders, placeFloating, rootsToPlace, intakeLine, type IntakeRow, type PillarLedgerRow, type PillarPick } from "../pillar-intake";

let ok = 0;
const t = (name: string, fn: () => void) => { fn(); ok++; void name; };

t("頭: 見つける道具の行の頭を取る", () => {
  assert.equal(headOf("ブレインの健康: 届き: RELATION_DEEP_LINE（w3-b1c）"), "ブレインの健康");
  assert.equal(headOf("効きの外れ: UPTAKE_TO_AIX_DESK（全部 on の組 悪 4・良 2）"), "効きの外れ");
  assert.equal(headOf("連携: 印が DB に残らない W2（AIX）"), "連携");
});
t("頭: 長い頭・スイッチの名前だけ・区切りなしは束ねない", () => {
  assert.equal(headOf("返信の外れの最初に切れたつなぎ ⓪「ブレインの判断が無い・届かない」106番（竹内さんの全部の記録の外れ 321番の33%）"), null);
  assert.equal(headOf("REPLY_NO_UNASKED_MUST_INCLUDE: 答えるだけの番の条件"), null);
  assert.equal(headOf("区切りの無い題"), null);
});
t("件数: 番・件・本の一番大きい数・#id や日付や % は数えない", () => {
  assert.equal(countOf("返信の外れ ⓪ 106番（外れ 321番の33%・7〜8月が86番）"), 321);
  assert.equal(countOf("#1460 の続き・12/02〜19 の外れ"), 0);
  assert.equal(countOf("物差しが無いスイッチ 229個・1,226件"), 1226);
  assert.equal(countOf("33%・2.5本"), 0);
});
const row = (id: number, title: string, origin: string, stage = "todo", d = "2026-12-01T00:00:00Z"): IntakeRow => ({ id, title, origin, stage, created_at: d });
t("束: 頭が3本以上の物だけ・竹内さんの頼みは束ねない・作ったまま off は1束", () => {
  const rows = [
    row(1, "ブレインの健康: 届き: A（x）", "found_gap"), row(2, "ブレインの健康: 届き: B（x）", "found_gap"), row(3, "ブレインの健康: 使う: C（x）", "found_gap"),
    row(4, "効きの外れ: X（悪 2）", "found_gap"), row(5, "効きの外れ: Y（悪 1）", "found_gap"),
    row(6, "ブレインの健康: 竹内さんの頼み（x）", "owner_request"),
    row(7, "SWITCH_A: 作った（x）", "built_off", "built_off"),
  ];
  const k = bundleKeys(rows);
  assert.equal(k.get(1), "ブレインの健康"); assert.equal(k.get(3), "ブレインの健康");
  assert.equal(k.has(4), false, "2本だけの頭は束ねない");
  assert.equal(k.has(6), false, "竹内さんの頼みは束ねない");
  assert.equal(k.get(7), "built_off");
});
t("順: 件数の多い順 → 竹内さんの頼み → 古い順", () => {
  const r = rankRows([
    row(1, "古い found_gap", "found_gap", "todo", "2026-11-01T00:00:00Z"),
    row(2, "竹内さんの頼み", "owner_request", "todo", "2026-12-20T00:00:00Z"),
    row(3, "外れ 106番", "found_gap", "todo", "2026-12-25T00:00:00Z"),
    row(4, "新しい found_gap", "found_gap", "todo", "2026-12-24T00:00:00Z"),
  ]);
  assert.deepEqual(r.map((x) => x.id), [3, 2, 1, 4]);
});
t("柱: 近い行の多い柱を選ぶ・割れている時と遠い時は迷う", () => {
  const p = pickPillar([{ pillar: 10, sim: 0.6 }, { pillar: 10, sim: 0.55 }, { pillar: 20, sim: 0.5 }, { pillar: 10, sim: 0.45 }]);
  assert.equal(p.pillar, 10); assert.ok(p.conf >= 0.45);
  const split = pickPillar([{ pillar: 10, sim: 0.5 }, { pillar: 20, sim: 0.5 }, { pillar: 30, sim: 0.5 }, { pillar: 40, sim: 0.5 }]);
  assert.equal(split.pillar, null, "4つに割れたら迷う");
  const far = pickPillar([{ pillar: 10, sim: 0.2 }, { pillar: 10, sim: 0.19 }]);
  assert.equal(far.pillar, null, "一番近くても 0.3 未満なら迷う");
  assert.equal(pickPillar([]).pillar, null);
});
console.log(`pillar-intake: ok ${ok}`);

// ── 毎朝の点検の数え（#1837 ②・#1838 ①）──
const NOW = Date.parse("2026-12-26T08:00:00Z");
const L = (id: number, parent: number | null, stage: string, extra: Partial<PillarLedgerRow> = {}): PillarLedgerRow => ({ id, parent_id: parent, stage, origin: "found_gap", title: `行 ${id}`, owner: "統括役", created_at: "2026-12-01T00:00:00Z", ...extra });
const ledger: PillarLedgerRow[] = [
  L(1, null, "building", { title: "【絶対・柱1】バックデータ" }),
  L(2, 1, "todo"), L(3, 2, "todo"),                       // 柱の子と孫
  L(4, null, "todo"), L(5, null, "waiting_owner", { origin: "owner_request", created_at: "2026-11-26T08:00:00Z" }), // 柱の外
  L(6, 9, "todo"), L(9, null, "done"),                     // 閉じた親の下＝柱の外
  L(7, null, "done"), L(8, null, "dropped"),               // 閉じた物は数えない
];
t("柱の木: 子と孫は柱の中・閉じた親の下の開いた行は柱の外", () => {
  const m = pillarMembership(ledger);
  assert.equal(m.get(2), 1); assert.equal(m.get(3), 1); assert.equal(m.has(6), false); assert.equal(m.has(1), false, "柱の行そのものは入れない");
});
t("柱の外の開いた行: 数・竹内さんの頼み・一番古い日数", () => {
  const o = outsidePillars(ledger, NOW);
  assert.deepEqual(o.ids, [4, 5, 6]); assert.equal(o.req, 1); assert.equal(o.oldestDays, 30);
});
t("本番の数: 数の欄・点検で緑・本番の数と数字があれば数あり・言葉だけは数なし", () => {
  assert.equal(hasProductionMeasure({ measured_at: "2026-12-25T00:00:00Z" }), true);
  assert.equal(hasProductionMeasure({ next_step: "点検で緑に戻った（2026-12-25T00:00Z）: ok" }), true);
  // 2027-01-02 統括役（01/02 00:38 の赤 #723・#722・#720）: 点検の自動の閉じの残り2つの形も数あり
  assert.equal(hasProductionMeasure({ next_step: "点検で線の下に戻った（01/01 07:21・朝の自己改善・#2162）: 今朝の地図で外れ 1/6（穴の線 3 の下）" }), true);
  assert.equal(hasProductionMeasure({ next_step: "点検で線が届いた（2026-12-31T00:00Z）: 持つ 3・届く 3" }), true);
  assert.equal(hasProductionMeasure({ next_step: "次: 点検で線の下に戻ったら閉じる" }), false, "予定の文（「（」の無い形）は数でない");
  assert.equal(hasProductionMeasure({ next_step: "本番で 2/2 届いた・時間切れ 0" }), true);
  assert.equal(hasProductionMeasure({ next_step: "持つ 12・届く 9・使う 7・反映 5" }), true);
  assert.equal(hasProductionMeasure({ next_step: "sha が main に入った" }), false);
  assert.equal(hasProductionMeasure({ next_step: "次: 本番で届くか見る" }), false, "数字の無い予定は数でない");
  // 2026-12-26 統括役（#1888・KB ec2da13e）: 12/26 の実物の間違った緑（#1790・#1765・#1789）を止める
  assert.equal(hasProductionMeasure({ next_step: "[12/26 16:41 統括役・済みの線 f06c2a00 で数え直し] 本番の数はまだ: 3日の llm_usage_logs に request_id が batch: の行は 0" }), false, "「本番の数はまだ」は数でない（#1790）");
  assert.equal(hasProductionMeasure({ next_step: "統括役が段を上げたら本番の数（audit-near-opinion-daily の T2 の行・時計の数）を2日で見て済み" }), false, "名前の数字（T2）と期間（2日で）は数でない（#1765）");
  assert.equal(hasProductionMeasure({ next_step: "#1770 の「届く」も、これが無いと時計と空が混ざる。W1 の案（NearOpinionTrace に why）" }), false, "「届く」の近くの名前（W1）は数でない（#1789）");
  assert.equal(hasProductionMeasure({ next_step: "本番の数: 12/27 に見る" }), false, "日付だけは数でない");
  assert.equal(hasProductionMeasure({ next_step: "本番の数は無い（呼び出しが 0 なのか印が無いのか分からない）" }), false);
  assert.equal(hasProductionMeasure({ next_step: "[x] 本番の数: 12/26 に quality_daily へ tidy:* が 18本（台帳 7）" }), true, "日付の後の単位つきの数は数");
  assert.equal(hasProductionMeasure({ next_step: "本番の数: 3日で env=local:deepseek-all の呼び出し 6,963回のうち、Claude に行って通った物 0" }), true);
  assert.equal(hasProductionMeasure({ next_step: "本番の数: 0（バッチの呼び出しが無かった）" }), true, "「: 0」は数");
  assert.equal(hasProductionMeasure({ next_step: "時間切れ 0・黙る 46・届く 15（材料に載った 14）・使う 0・反映① 5" }), true, "持つ→届く→使う→反映のすぐ後の数");
});
t("数の無い閉じ: 7日以内の on／done だけ・数のある物と古い物と柱の行は除く", () => {
  const rows: PillarLedgerRow[] = [
    L(11, null, "on", { done_at: "2026-12-25T00:00:00Z", next_step: "sha が main" }),
    L(12, null, "done", { done_at: "2026-12-25T00:00:00Z", measured_at: "2026-12-25T00:00:00Z" }),
    L(13, null, "on", { progress_at: "2026-12-10T00:00:00Z" }),
    L(14, null, "on", { done_at: "2026-12-26T00:00:00Z", title: "【絶対・柱8】やり切る" }),
    L(15, null, "todo", { done_at: "2026-12-26T00:00:00Z" }),
  ];
  assert.deepEqual(closedWithoutMeasure(rows, NOW, 7, 0).map((r) => r.id), [11], "線を当てない（sinceMs=0）時は 7日の窓だけ");
});
t("流れの点検の2行: 柱の外と数の無い閉じは赤・0 なら緑・読めなければ分からない・赤は台帳の #1837／#1838 に結ぶ", () => {
  const row = (id: string) => IMPROVE_FLOW_BOTTLENECKS.find((r) => r.id === id)!;
  const f = (x: Partial<FlowFacts>) => ({ nowMs: NOW, ...x }) as FlowFacts;
  assert.equal(row("work_outside_pillars").judge(f({ pillarOutside: { open: 726, req: 154, oldestDays: 70 } })).state, "bad");
  assert.match(row("work_outside_pillars").judge(f({ pillarOutside: { open: 726, req: 154, oldestDays: 70 } })).why, /726本.*竹内さんの頼み 154本/);
  assert.equal(row("work_outside_pillars").judge(f({ pillarOutside: { open: 0, req: 0, oldestDays: null } })).state, "ok");
  assert.equal(row("work_outside_pillars").judge(f({ pillarOutside: null })).state, "unknown");
  assert.equal(row("closed_without_measure").judge(f({ closedNoMeasure: [{ id: 1800, title: "道具", owner: "統括役", origin: "found_gap" }] })).state, "bad");
  assert.equal(row("closed_without_measure").judge(f({ closedNoMeasure: [] })).state, "ok");
  assert.equal(row("work_outside_pillars").ledgerItem, 1837); assert.equal(row("closed_without_measure").ledgerItem, 1838);
});
t("柱の選び方（偏らない）: 子の多い柱でも上位3本の平均で比べる・差が小さい時と遠い時は迷う", () => {
  const many = Array.from({ length: 30 }, () => ({ pillar: 3, sim: 0.4 }));
  assert.equal(pickPillarBalanced([...many, { pillar: 5, sim: 0.6 }, { pillar: 5, sim: 0.58 }, { pillar: 5, sim: 0.55 }]).pillar, 5, "本数でなく近さで選ぶ");
  assert.equal(pickPillarBalanced([{ pillar: 3, sim: 0.5 }, { pillar: 5, sim: 0.495 }]).pillar, null, "差が小さいと迷う");
  assert.equal(pickPillarBalanced([{ pillar: 3, sim: 0.3 }]).pillar, null, "遠いと迷う");
});
// ── 自動の入口（#1837 ①・3時間ごとの流れの点検と朝の自己改善の後）──
t("柱の外の猶予: 作って 6時間以内の行は fresh（自動の入口を待つ）・過ぎた行だけ open", () => {
  const rows: PillarLedgerRow[] = [
    L(1, null, "building", { title: "【絶対・柱1】バックデータ" }),
    L(21, null, "todo", { created_at: "2026-12-26T05:00:00Z" }),  // 3時間前＝待つ
    L(22, null, "todo", { created_at: "2026-12-26T01:00:00Z" }),  // 7時間前＝入口が止まっている
  ];
  const o = outsidePillars(rows, NOW, 6);
  assert.equal(o.open, 1); assert.equal(o.fresh, 1); assert.deepEqual(o.ids, [22]);
  assert.equal(outsidePillars(rows, NOW).open, 2, "猶予なし（既定）は全部 open");
  const row = IMPROVE_FLOW_BOTTLENECKS.find((r) => r.id === "work_outside_pillars")!;
  const f = (x: Partial<FlowFacts>) => ({ nowMs: NOW, ...x }) as FlowFacts;
  const g = row.judge(f({ pillarOutside: { open: 0, fresh: 4, req: 0, oldestDays: null } }));
  assert.equal(g.state, "ok", "待つ行だけなら緑"); assert.match(g.why, /6時間以内の 4本/);
  assert.match(row.judge(f({ pillarOutside: { open: 2, fresh: 0, req: 0, oldestDays: 1 } })).why, /自動の入口.*止まっている/);
});
t("束の題の鍵: 頭の束・作ったまま off の束・束でない行", () => {
  assert.equal(bundleKeyOfTitle("束: 「地図の穴」18 本（柱 #1778 の分・12/26 16:37 に柱の外から集めた）— 同じ型は1行で直す"), "地図の穴");
  assert.equal(bundleKeyOfTitle("束: 「土台「成約データの流れ」3 本（柱 #1778 の分・…）"), "土台「成約データの流れ", "頭に「が入っても切れない");
  assert.equal(bundleKeyOfTitle("束: 作ったまま off 93 本（柱 #1778 の分・12/26 16:37 に柱の外から集めた）"), "built_off");
  assert.equal(bundleKeyOfTitle("地図の穴: 内覧の後の番"), null);
  assert.equal(bundleKeyOfTitle(null), null);
});
t("行の束の鍵: 竹内さんの頼みは束ねない・作ったまま off は built_off・他は頭", () => {
  assert.equal(rowBundleKey({ title: "地図の穴: 内覧の後", origin: "owner_request", stage: "todo" }), null);
  assert.equal(rowBundleKey({ title: "X_SWITCH: 何か", origin: "built_off", stage: "built_off" }), "built_off");
  assert.equal(rowBundleKey({ title: "地図の穴: 内覧の後", origin: "found_gap", stage: "todo" }), "地図の穴");
});
// 柱 1・2・束 30（柱1「地図の穴」）・31（柱2「地図の穴」）・32（柱2 作ったまま off）・33（閉じた束）
const tree: PillarLedgerRow[] = [
  L(1, null, "building", { title: "【絶対・柱1】バックデータ" }), L(2, null, "building", { title: "【絶対・柱2】届ける" }),
  L(30, 1, "todo", { title: "束: 「地図の穴」5 本（柱 #1 の分・…）" }), L(31, 2, "todo", { title: "束: 「地図の穴」3 本（柱 #2 の分・…）" }),
  L(32, 2, "todo", { title: "束: 作ったまま off 4 本（柱 #2 の分・…）" }), L(33, 1, "done", { title: "束: 「連携」3 本（柱 #1 の分・…）" }),
];
const pick = (pillar: number | null, top: number | null = pillar, second: number | null = null): PillarPick => ({ pillar, conf: 0.02, topSim: 0.5, second, top });
t("開いた束: 柱の木の中の開いた束だけ・柱は木の中の場所", () => {
  const b = openBundles(tree, pillarMembership(tree));
  assert.deepEqual(b.map((x) => [x.id, x.pillar, x.key]), [[30, 1, "地図の穴"], [31, 2, "地図の穴"], [32, 2, "built_off"]]);
});
t("並び: 柱の直下の子の最大 + 1・100 から", () => {
  const o = nextOrders([{ parent_id: 1, pillar_order: 0 }, { parent_id: 1, pillar_order: 104 }, { parent_id: 2, pillar_order: null }, { parent_id: 30, pillar_order: 500 }], [1, 2]);
  assert.equal(o.get(1), 105); assert.equal(o.get(2), 100, "孫の並びは見ない");
});
t("置き場: 同じ型の束（近さの柱の束を先に）→ 束が1つならそれ → 無ければ柱の最後・迷っても一番の柱・決まらない行は置かない", () => {
  const bundles = openBundles(tree, pillarMembership(tree));
  const rows = [
    { id: 40, title: "地図の穴: 内覧の後の番", origin: "found_gap", stage: "todo" },     // 近さは柱2 → 柱2 の束 31
    { id: 41, title: "地図の穴: 申込の前", origin: "found_gap", stage: "todo" },         // 近さが無い（埋め込み失敗）でも束が2つ＝決まらない
    { id: 42, title: "X_ON: 作った", origin: "built_off", stage: "built_off" },           // 近さは柱1 だが作ったまま off の束は柱2 の1つだけ → 束 32
    { id: 43, title: "新しい型: 何か", origin: "found_gap", stage: "todo" },              // 束なし → 柱1 の最後
    { id: 44, title: "迷う行: 何か", origin: "found_gap", stage: "todo" },                // 迷う（pillar null・一番は柱2）→ 柱2・二番は柱1
    { id: 45, title: "地図の穴: 竹内さんの頼み", origin: "owner_request", stage: "todo" }, // 頼みは束ねない → 柱1
  ];
  const picks = new Map<number, PillarPick>([[40, pick(2)], [42, pick(1)], [43, pick(1)], [44, pick(null, 2, 1)], [45, pick(1)]]);
  const next = new Map([[1, 110], [2, 100]]);
  const p = placeFloating(rows, picks, bundles, next);
  const by = new Map(p.map((x) => [x.id, x]));
  assert.equal(by.get(40)?.parent, 31); assert.equal(by.get(40)?.via, "bundle"); assert.equal(by.get(40)?.order, null);
  assert.equal(by.has(41), false, "近さが無く束も1つに決まらない行は置かない（推測で入れない）");
  assert.equal(by.get(42)?.parent, 32); assert.equal(by.get(42)?.pillar, 2);
  assert.deepEqual([by.get(43)?.parent, by.get(43)?.order, by.get(43)?.unsure], [1, 110, false]);
  assert.deepEqual([by.get(44)?.parent, by.get(44)?.order, by.get(44)?.unsure, by.get(44)?.second], [2, 100, true, 1]);
  assert.deepEqual([by.get(45)?.parent, by.get(45)?.order, by.get(45)?.via], [1, 111, "pillar"], "並びは柱ごとに進む");
  assert.equal(next.get(1), 112);
});
t("動かす行: 親が無い行と親の木が閉じた行だけ（開いた親の下の子は親と一緒に入る）", () => {
  const all = [{ id: 50, parent_id: null, stage: "todo" }, { id: 51, parent_id: 50, stage: "todo" }, { id: 52, parent_id: 53, stage: "todo" }, { id: 53, parent_id: null, stage: "done" }, { id: 54, parent_id: 99, stage: "todo" }];
  assert.deepEqual(rootsToPlace(all.filter((r) => r.stage !== "done"), all).map((r) => r.id), [50, 52, 54], "51 は親 50 と一緒・54 は親が消えた");
});
t("入口の1行: 0 の時は埋め込みなし・動かない時は赤になると書く・置けない行の数", () => {
  const z = { floating: 0, placed: 0, toBundle: 0, toPillar: 0, unsure: 0, left: 0, tokens: 0, ids: [] as number[] };
  assert.match(intakeLine(z), /柱の外の開いた行 0/);
  assert.match(intakeLine({ ...z, floating: 3, error: "台帳を読めなかった" }), /動かなかった.*6時間を過ぎると点検が赤/);
  assert.match(intakeLine({ ...z, floating: 5, placed: 4, toBundle: 1, toPillar: 3, unsure: 1, left: 1, tokens: 900 }), /柱の外 5本 → 柱の列へ 4本（束へ 1・柱へ 3・うち迷い 1）・置けなかった 1本/);
});

// ── 閉じの根拠（#1838 ⑦・KB f06c2a00）──
t("数待ちの印: 最後の印・年の無い日は閉じた日に近い年・形の違う物は印でない", () => {
  const base = Date.parse("2026-12-26T08:00:00Z");
  const w = measureWait("作った\n数待ち: 今夜の晩の数（12/27 に見る）\n数待ち: 明日の朝の行（12/28 に見る）", base)!;
  assert.equal(w.what, "明日の朝の行"); assert.equal(new Date(w.dueMs + 9 * 3_600_000).toISOString().slice(0, 10), "2026-12-28");
  assert.equal(new Date(measureWait("数待ち: 年明けの数（1/02 に見る）", base)!.dueMs + 9 * 3_600_000).toISOString().slice(0, 10), "2027-01-02", "年をまたぐ");
  assert.equal(measureWait("今夜 22時の初回を確かめる", base), null, "自然文の予定は印でない");
});
t("閉じの根拠: 本番の数 → 竹内さんの OK → 数待ち（期限の中・閉じてから7日まで）→ 無し", () => {
  const closed = Date.parse("2026-12-26T08:00:00Z");
  assert.equal(closeBasis({ next_step: "本番で 3/3 届いた" }, closed, closed), "measure");
  assert.equal(closeBasis({ next_step: "[12/25 09:58 統括役] 竹内さんの答え「済みにしてよい（おすすめ）」（問い db2a1233）で済みにした" }, closed, closed), "owner_ok");
  // 2027-01-02 統括役（01/02 00:38 の赤 #2009・#686 ほか5本）: 問いの id を書いて閉じた2つの形も竹内さんの OK
  assert.equal(closeBasis({ next_step: "[12/31 23:04 統括役] 竹内さんの OK で閉じた（12/31 22時台 選択式「#2009 を閉じる（オススメ）」・問い 67a6caad）。4点: なぜ=…" }, closed, closed), "owner_ok");
  assert.equal(closeBasis({ next_step: "[01/01 20:42 統括役] 竹内さん 01/01 20時台「おすすめですすめていって」（問 9daea444＝イ）で閉じた: 中身は上の (b) の1行の含んだ行が持つ" }, closed, closed), "owner_ok");
  assert.notEqual(closeBasis({ next_step: "竹内さんの OK を待つ（問 9daea444）" }, closed, closed), "owner_ok", "待つ・頼む文は閉じの OK でない");
  assert.notEqual(closeBasis({ next_step: "竹内さんの OK で閉じた（朝に話した）" }, closed, closed), "owner_ok", "問いの id の無い OK は読まない");
  assert.equal(closeBasis({ next_step: "数待ち: 今夜の晩の数（12/27 に見る）" }, closed, Date.parse("2026-12-27T10:00:00Z")), "wait", "期限の日の中は待つ");
  assert.equal(closeBasis({ next_step: "数待ち: 今夜の晩の数（12/27 に見る）" }, closed, Date.parse("2026-12-28T10:00:00Z")), "wait_overdue");
  assert.equal(closeBasis({ next_step: "数待ち: 4週間の窓（1/20 に見る）" }, closed, closed), "wait_far", "7日を超える待ちは段を passed のまま置く");
  assert.equal(closeBasis({ next_step: "sha が main に入った" }, closed, closed), null);
});
t("済みの線: 線の後の根拠なしは赤・数待ち（期限の中）は待ち・線の前は見直しの数・竹内さんの OK は数えない", () => {
  const now = DONE_LINE_SINCE + 20 * 3_600_000;
  const after = new Date(DONE_LINE_SINCE + 3_600_000).toISOString(), before = new Date(DONE_LINE_SINCE - 24 * 3_600_000).toISOString();
  const rows: PillarLedgerRow[] = [
    L(61, null, "on", { done_at: after, next_step: "sha が main" }),
    L(62, null, "on", { done_at: after, next_step: "数待ち: 今夜の晩の数（12/27 に見る）" }),
    L(63, null, "done", { done_at: before, next_step: "sha が main" }),
    L(64, null, "done", { done_at: before, next_step: "竹内さんの答え「済みにしてよい」" }),
    L(65, null, "on", { done_at: after, next_step: "数待ち: 4週間（1/20 に見る）" }),
    // 2026-12-26 統括役（#1888）: 12/26 の #1837 の実物の形（日付が前・（MM/DD に見る）が無い）は「書き方が違う」と出す
    L(66, null, "on", { done_at: after, next_step: "数待ち: 12/27 朝の流れの点検（pillar_next_ranked・weakness_table_linked）" }),
  ];
  assert.deepEqual(closedWithoutMeasure(rows, now).map((r) => [r.id, r.why]), [[66, "数待ちの書き方が違う"], [65, "数待ちの期限が遠い"], [61, "数なし"]]);
  assert.deepEqual(closedWaiting(rows, now).map((r) => r.id), [62]);
  assert.deepEqual(closedBeforeLine(rows, now), [63], "竹内さんの OK の 64 は見直しに入れない");
  const row = IMPROVE_FLOW_BOTTLENECKS.find((r) => r.id === "closed_without_measure")!;
  const f = (x: Partial<FlowFacts>) => ({ nowMs: now, ...x }) as FlowFacts;
  const g = row.judge(f({ closedNoMeasure: [], closedWaiting: 2, closedBeforeLine: 40 }));
  assert.equal(g.state, "ok"); assert.match(g.why, /数待ち（期限の中）2本.*見直しの行で見る/);
  assert.match(row.judge(f({ closedNoMeasure: [{ id: 61, title: "x", owner: null, origin: null, why: "数待ちの期限切れ" }] })).why, /数待ちの期限切れ 1本/);
});

// ── 質を上げる仕組みの8つの部品（KB 4b0a6d3c）──
/** まだ作っていない部品の行（作った人はこの名簿から外す＝外さないと下の試験が落ちる） */
// 2026-12-26 統括役（#1838）: four_counts_tool を作った（scripts/lib/four-counts-flow.ts）＝名簿から外した
// 2026-12-26 統括役（#1837 ③）: pillar_rank_hits を作った（scripts/lib/pillar-rank-hits.ts）＝名簿から外した
// 2026-12-26 作業員W2（#1835・統括役 21時台）: exam_from_all_records を作った（scripts/lib/exam-all-records-flow.ts）＝名簿から外した
const MECHANISM_NOT_BUILT = new Set(["auto_stage_moves"]);
t("8つの部品: 結ぶ行はどれも流れの点検にあるか、まだ作っていない名簿にある（打ち間違いで「未」のまま残さない）", () => {
  const ids = new Set(IMPROVE_FLOW_BOTTLENECKS.map((r) => r.id));
  assert.equal(MECHANISM_PARTS.length, 8);
  for (const p of MECHANISM_PARTS) for (const id of p.rows) assert.ok(ids.has(id) || MECHANISM_NOT_BUILT.has(id), `${p.no} の ${id} が流れの点検にも名簿にも無い`);
  for (const id of MECHANISM_NOT_BUILT) assert.ok(!ids.has(id), `${id} はもう流れの点検にある＝MECHANISM_NOT_BUILT から外す`);
});
t("8つの部品の状態: 行が無い＝未・一部だけ＝半・赤があれば赤・全部緑＝緑", () => {
  const ok = (id: string): FlowResult => ({ id, label: id, state: "ok", why: "", owner: "統括役", next: "" });
  const all = IMPROVE_FLOW_BOTTLENECKS.map((r) => ok(r.id));
  const ps = new Map(mechanismParts(all).map((p) => [p.no, p.state]));
  // 2026-12-26 統括役（#1882）: ⑤に試験と第2の竹内の輪の2行を足した＝全部の記録の行はまだ＝半
  // 2026-12-26 統括役（#1838）: ⑦の4つの数の行を作った＝全部緑なら⑦は緑
  // 2026-12-26 統括役（#1837 ③）: ④の当たりの行を作った＝全部緑なら④は緑
  // 2026-12-26 作業員W2（#1835）: ⑤の全部の記録の行を作った＝全部緑なら⑤は緑
  assert.deepEqual([...ps.values()], ["緑", "緑", "緑", "緑", "緑", "未", "緑", "緑"]);
  const withBad = all.map((r) => (r.id === "closed_without_measure" ? { ...r, state: "bad" as const, why: "根拠の無い閉じ 3本" } : r));
  assert.equal(mechanismParts(withBad).find((p) => p.no === "⑦")?.state, "赤");
  const lines = mechanismLines(all);
  assert.match(lines[0], /^- 仕組みの8つの部品: 緑 7\/8（KB 4b0a6d3c・完全＝8つとも緑）｜①緑 ②緑 ③緑 ④緑 ⑤緑 ⑥未 ⑦緑 ⑧緑$/);
  assert.ok(!lines.some((l) => l.includes("exam_from_all_records がまだ")), lines.join("\n"));
  // ⑤の行の1つが？（最初の数の前＝次の回待ち）なら⑤は？（緑にしない）
  const waitFirst = all.map((r) => (r.id === "exam_from_all_records" ? { ...r, state: "unknown" as const, why: "次の回待ち" } : r));
  assert.equal(mechanismParts(waitFirst).find((p) => p.no === "⑤")?.state, "？");
  assert.ok(!lines.some((l) => l.includes("pillar_rank_hits がまだ")), lines.join("\n"));
  assert.ok(!lines.some((l) => l.includes("four_counts_tool がまだ")), lines.join("\n"));
});

// ── 弱い所の表の結び（#1837 ③）──
t("弱い所の束: 開いた物だけ・直近14日に出た物を出た回数の順・古い物は数だけ・直近の無い分野は束にしない・分野の無い物は柱8", () => {
  const now = Date.parse("2026-12-26T08:00:00Z");
  const W = (key: string, area: string | null, status: string, occ: number, last: string): WeakRow => ({ key, title: `題 ${key}`, area, status, occurrences: occ, last_seen: last });
  const rows = [
    W("b1", "brain", "open", 5, "2026-12-25T00:00:00Z"), W("b2", "brain", "in_progress", 50, "2026-12-20T00:00:00Z"), W("b3", "brain", "open", 999, "2026-11-01T00:00:00Z"),
    W("b4", "brain", "fixed", 70, "2026-12-25T00:00:00Z"), W("m1", "memory", "open", 600, "2026-11-05T00:00:00Z"), W("x1", "new_area", "open", 3, "2026-12-24T00:00:00Z"),
  ];
  const bs = weaknessBundles(rows, now);
  assert.deepEqual(bs.map((b) => [b.area, b.pillar, b.active.map((r) => r.key), b.activeOcc, b.stale]), [["brain", 1780, ["b2", "b1"], 55, 1], ["new_area", WEAK_AREA_FALLBACK.pillar, ["x1"], 3, 0]]);
  const t0 = weakBundleTitle(bs[0]);
  assert.ok(t0.startsWith(weakBundleHead(bs[0])), "頭は毎日同じ（重ねない）"); assert.match(t0, /直近14日に出た 2件・出た回数 55/);
  assert.equal(countOf(t0), 2, "列の並びは件数で数える");
  const nx = weakBundleNext(bs[0], "12/26 17:40");
  assert.match(nx, /・b2（50回・最後 12-20）/); assert.match(nx, /古い物（14日出ていない・開いたまま）1件/);
});
t("弱い所の束の点検: 束が無い分野・36時間より古い束は赤の材料・新しい束は緑", () => {
  const now = Date.parse("2026-12-26T08:00:00Z");
  const b = (area: string, label: string) => ({ area, label, active: [{ key: "k", title: null, area, status: "open", occurrences: 1, last_seen: null }] });
  const ledger = [{ title: "弱い所の表: ブレインの読みと判断（brain・…）", updated_at: "2026-12-26T01:00:00Z" }, { title: "弱い所の表: 試験（exam・…）", updated_at: "2026-12-23T00:00:00Z" }];
  assert.deepEqual(weakBundleGaps([b("brain", "ブレインの読みと判断"), b("exam", "試験"), b("aix", "AIX")], ledger, now), [{ area: "exam", why: "束が古い" }, { area: "aix", why: "束が無い" }]);
  const row = IMPROVE_FLOW_BOTTLENECKS.find((r) => r.id === "weakness_table_linked")!;
  const f = (x: Partial<FlowFacts>) => ({ nowMs: now, ...x }) as FlowFacts;
  assert.equal(row.judge(f({ weakLink: { active: 53, areas: 6, gaps: [] } })).state, "ok");
  assert.equal(row.judge(f({ weakLink: { active: 53, areas: 6, gaps: [{ area: "aix", why: "束が無い" }] } })).state, "bad");
  assert.equal(row.judge(f({ weakLink: null })).state, "unknown"); assert.equal(row.ledgerItem, 1837);
});

// ── 2026-12-31 作業員W2（#1874・統括役 12/31 14時台）: 結びは束の行の頭の【線】と持ち主の行を消さない・updated_at は todo の行だけ ──
const SEN = "【線】直近14日の x が 0 の朝が2朝続く";
const OLD_WEAK = "今（12/30 07:03 の数え・scripts/lib/weakness-bridge-run.ts・#1837 ③）: 直近14日に出た 1件のうち上位 1件\n・old（1回・最後 12-29）題 old\n古い物（14日出ていない・開いたまま）2件＝直ったか測っていない。直ったと数で言える物だけ持ち主が fixed に";
const weakB = () => {
  const now = Date.parse("2026-12-31T06:00:00Z");
  return weaknessBundles([{ key: "b1", title: "題 b1", area: "brain", status: "open", occurrences: 5, last_seen: "2026-12-30T00:00:00Z" }], now)[0];
};
t("結びの塊: 頭の行は始まりの印に当たり、ほかの行（・の行・古い物の行）と線の行は当たらない", () => {
  const nx = weakBundleNext(weakB(), "12/31 07:03").split("\n");
  assert.ok(isWeakBlockStart(nx[0]), nx[0]);
  for (const l of nx.slice(1)) assert.ok(!isWeakBlockStart(l), l);
  assert.ok(isWeakBlockStart(OLD_WEAK.split("\n")[0]));
  assert.ok(!isWeakBlockStart(SEN) && !isWeakBlockStart(`  ${OLD_WEAK.split("\n")[0]}`), "線・頭に空白のある行は始まりでない");
});
t("結びの書く物: 今ある作り中の行は頭の【線】と持ち主の行を残して塊だけ替え、updated_at を持たない・todo の行と新しい行は updated_at を持つ", () => {
  const b = weakB(), iso = "2026-12-31T06:00:00.000Z";
  const block = weakBundleNext(b, "12/31 07:03");
  const prev = `${SEN}\n[12/31 15:10 作業員W2] 書面\n${OLD_WEAK}`;
  const p = weakBundlePatch(b, "12/31 07:03", { stage: "building", next_step: prev }, iso);
  assert.equal(p.next_step, `${SEN}\n[12/31 15:10 作業員W2] 書面\n${block}`);
  assert.equal(p.title, weakBundleTitle(b));
  assert.ok(!("updated_at" in p), "作り中の行の updated_at は進めない");
  for (const stage of ["testing", "blocked", "built_off"]) assert.ok(!("updated_at" in weakBundlePatch(b, "12/31 07:03", { stage, next_step: prev }, iso)), stage);
  assert.deepEqual(weakBundlePatch(b, "12/31 07:03", { stage: "todo", next_step: OLD_WEAK }, iso), { title: weakBundleTitle(b), next_step: block, updated_at: iso });
  assert.deepEqual(weakBundlePatch(b, "12/31 07:03", null, iso), { title: weakBundleTitle(b), next_step: block, updated_at: iso });
  const twice = weakBundlePatch(b, "12/31 07:03", { stage: "building", next_step: p.next_step }, iso);
  assert.equal(twice.next_step, p.next_step, "冪等");
});
t("塊の数えの時刻: MM/DD HH:MM は JST・年は今の年（今より1日を超えて先なら前の年）・無い日と塊の無い字は null", () => {
  const ns = (stamp: string) => `${SEN}\n書面\n今（${stamp} の数え・scripts/lib/weakness-bridge-run.ts・#1837 ③）: x`;
  assert.equal(weakBlockStampMs(ns("12/31 07:03"), Date.parse("2026-12-31T06:00:00Z")), Date.parse("2026-12-30T22:03:00Z"));
  assert.equal(weakBlockStampMs(ns("12/31 07:03"), Date.parse("2027-01-01T00:30:00Z")), Date.parse("2026-12-30T22:03:00Z"), "年をまたぐ");
  assert.equal(weakBlockStampMs(ns("01/01 07:03"), Date.parse("2027-01-01T00:30:00Z")), Date.parse("2026-12-31T22:03:00Z"));
  assert.equal(weakBlockStampMs(ns("02/30 07:03"), Date.parse("2026-12-31T06:00:00Z")), null);
  assert.equal(weakBlockStampMs(ns("13/01 07:03"), Date.parse("2026-12-31T06:00:00Z")), null);
  assert.equal(weakBlockStampMs(`${SEN}\n書面`, Date.parse("2026-12-31T06:00:00Z")), null);
  assert.equal(weakBlockStampMs(null, Date.parse("2026-12-31T06:00:00Z")), null);
});
t("束の点検の新しさ: updated_at が古くても塊の数えが新しい束（作り中）は古くない・両方古い束は古い・next_step の無い行は前と同じ", () => {
  const now = Date.parse("2026-12-31T06:00:00Z");
  const b = (area: string, label: string) => ({ area, label, active: [{ key: "k", title: null, area, status: "open", occurrences: 1, last_seen: null }] });
  const fresh = `${SEN}\n書面\n今（12/31 07:03 の数え・scripts/lib/weakness-bridge-run.ts・#1837 ③）: x`;
  const stale = `${SEN}\n今（12/28 07:03 の数え・scripts/lib/weakness-bridge-run.ts・#1837 ③）: x`;
  const ledger = [
    { title: "弱い所の表: ブレインの読みと判断（brain・…）", updated_at: "2026-12-27T00:00:00Z", next_step: fresh },
    { title: "弱い所の表: 試験（exam・…）", updated_at: "2026-12-27T00:00:00Z", next_step: stale },
    { title: "弱い所の表: AIX（aix・…）", updated_at: "2026-12-31T00:00:00Z" },
  ];
  assert.deepEqual(weakBundleGaps([b("brain", "ブレインの読みと判断"), b("exam", "試験"), b("aix", "AIX")], ledger, now), [{ area: "exam", why: "束が古い" }]);
});
t("配線: 流れの点検の束の読み（check-improve-flow.ts の weakLinkFacts）は next_step も読む（塊の数えの時刻で新しさを見る・読まないと作り中の束が36時間で古いに見える）", () => {
  const src = readFileSync(join(__dirname, "..", "..", "check-improve-flow.ts"), "utf8");
  const body = src.slice(src.indexOf("export async function weakLinkFacts"), src.indexOf("export async function weakLinkFacts") + 1500);
  const sel = /sb\.from\("work_items"\)\.select\("([^"]+)"\)\.like\("title", `\$\{WEAK_TITLE_HEAD\}%`\)/.exec(body);
  assert.ok(sel, "束の行の読みが見つからない");
  assert.ok(sel[1].split(",").includes("next_step"), sel[1]);
});
type FakeCall = { table: string; ops: Array<[string, unknown[]]> };
const fakeLedger = (answer: (c: FakeCall) => unknown): { sb: SupabaseClient; calls: FakeCall[] } => {
  const calls: FakeCall[] = [];
  const sb = {
    from(table: string) {
      const c: FakeCall = { table, ops: [] };
      calls.push(c);
      const chain: Record<string | symbol, unknown> = new Proxy({}, {
        get(_t, prop) {
          if (prop === "then") return (okFn: (v: unknown) => void) => okFn(answer(c));
          return (...args: unknown[]) => { c.ops.push([String(prop), args]); return chain; };
        },
      });
      return chain;
    },
  };
  return { sb: sb as unknown as SupabaseClient, calls };
};
const hasOp = (c: FakeCall, m: string) => c.ops.some(([k]) => k === m);
const argOf = (c: FakeCall, m: string) => c.ops.find(([k]) => k === m)?.[1] ?? [];
const asyncTests: Array<[string, () => Promise<void>]> = [];
asyncTests.push(["朝の結び（台本）: 作り中の束の行は線と持ち主の行を残して塊だけ替え updated_at を送らない・todo の束の行は送る・前の塊は残らない・行は作らない", async () => {
  const recent = new Date(Date.now() - 86_400_000).toISOString();
  const weak: WeakRow[] = [
    { key: "b1", title: "題 b1", area: "brain", status: "open", occurrences: 5, last_seen: recent },
    { key: "a1", title: "題 a1", area: "aix", status: "open", occurrences: 3, last_seen: recent },
  ];
  const open = [
    { id: 1874, title: "弱い所の表: ブレインの読みと判断（brain・直近14日に出た 1件・出た回数 5）", parent_id: 1780, pillar_order: 101, stage: "building", next_step: `${SEN}\n[12/31 15:10 作業員W2] 書面\n${OLD_WEAK}` },
    { id: 1875, title: "弱い所の表: AIX（aix・直近14日に出た 1件・出た回数 3）", parent_id: 1781, pillar_order: 102, stage: "todo", next_step: OLD_WEAK },
  ];
  const { sb, calls } = fakeLedger((c) => {
    if (c.table === "brain_weaknesses") return { data: weak, error: null };
    if (hasOp(c, "update")) return { error: null };
    if (hasOp(c, "insert")) return { data: { id: 9001 }, error: null };
    if (hasOp(c, "like")) return { data: open, error: null };
    return { data: [], error: null };
  });
  const run = await syncWeaknessBundles(sb);
  assert.deepEqual([run.updated, run.created, run.error], [[1874, 1875], [], undefined]);
  assert.ok(String(argOf(calls.find((c) => hasOp(c, "like"))!, "select")[0]).split(",").includes("next_step"), "束の行の next_step と段を読む");
  const ups = calls.filter((c) => hasOp(c, "update"));
  const patchOf = (id: number) => (argOf(ups.find((c) => argOf(c, "eq")[1] === id)!, "update")[0] ?? {}) as Record<string, unknown>;
  const p1874 = patchOf(1874), p1875 = patchOf(1875);
  assert.ok(String(p1874.next_step).startsWith(`${SEN}\n[12/31 15:10 作業員W2] 書面\n今（`), String(p1874.next_step).slice(0, 80));
  assert.match(String(p1874.next_step), /・b1（5回/);
  assert.ok(!String(p1874.next_step).includes("12/30 07:03") && !String(p1874.next_step).includes("・old（"), "前の塊は残らない");
  assert.ok(!("updated_at" in p1874), "作り中の束の行の updated_at は進めない");
  assert.ok("updated_at" in p1875, "todo の束の行は進める");
  assert.ok(String(p1875.next_step).startsWith("今（") && /・a1（3回/.test(String(p1875.next_step)));
  assert.ok(!calls.some((c) => hasOp(c, "insert")), "今ある束の行に書く（行を作らない）");
}]);

(async () => {
  for (const [name, fn] of asyncTests) { await fn(); ok++; void name; }
  console.log(`pillar-intake（点検の数え・自動の入口）: ok ${ok}`);
})().catch((e) => { console.error(e); process.exit(1); });
