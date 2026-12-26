// scripts/lib/__tests__/pillar-intake.test.ts — 柱の外の行を柱の列へ入れる決まりの試験（台帳 #1837・KB e237c114）
import assert from "node:assert/strict";
import { IMPROVE_FLOW_BOTTLENECKS } from "../improve-flow-bottlenecks";
import type { FlowFacts } from "../improve-flow-bottlenecks";
import { headOf, countOf, bundleKeys, rankRows, pickPillar, pickPillarBalanced, pillarMembership, outsidePillars, closedWithoutMeasure, hasProductionMeasure, type IntakeRow, type PillarLedgerRow } from "../pillar-intake";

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
  assert.equal(hasProductionMeasure({ next_step: "本番で 2/2 届いた・時間切れ 0" }), true);
  assert.equal(hasProductionMeasure({ next_step: "持つ 12・届く 9・使う 7・反映 5" }), true);
  assert.equal(hasProductionMeasure({ next_step: "sha が main に入った" }), false);
  assert.equal(hasProductionMeasure({ next_step: "次: 本番で届くか見る" }), false, "数字の無い予定は数でない");
});
t("数の無い閉じ: 7日以内の on／done だけ・数のある物と古い物と柱の行は除く", () => {
  const rows: PillarLedgerRow[] = [
    L(11, null, "on", { done_at: "2026-12-25T00:00:00Z", next_step: "sha が main" }),
    L(12, null, "done", { done_at: "2026-12-25T00:00:00Z", measured_at: "2026-12-25T00:00:00Z" }),
    L(13, null, "on", { progress_at: "2026-12-10T00:00:00Z" }),
    L(14, null, "on", { done_at: "2026-12-26T00:00:00Z", title: "【絶対・柱8】やり切る" }),
    L(15, null, "todo", { done_at: "2026-12-26T00:00:00Z" }),
  ];
  assert.deepEqual(closedWithoutMeasure(rows, NOW, 7).map((r) => r.id), [11]);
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
console.log(`pillar-intake（点検の数え）: ok`);
