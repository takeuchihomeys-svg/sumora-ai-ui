// npx tsx scripts/lib/__tests__/map-tree-hit.test.ts
// 2026-12-28 作業員W1（台帳 #2012 ②・竹内さん 12/28 13時台・KB 7425f2fc）: 地図の木の枝ごとの判断の当たり（純関数・作り物の番だけ・本番の DB は読まない）
//   結び（会話の頭8字＋一番近い時刻・±2分）／試し・結べない・木の外・数えない理由を別に数える／判断は classifyTurn と同じ／当たり＝判断が合い AIX の種類も同じ／
//   返信＋AIX の番は both の枝で数える／直す順は外れの多い順／quality_daily の行に会話 id と本文が入らない
import assert from "node:assert/strict";
import { buildMapTree, type MapTreeRow } from "../map-tree";
import {
  MAP_TREE_HIT_LINK_MS, MAP_TREE_HIT_WATCH_COLS, mapTreeHitKeyJa, mapTreeHitLinesOf, mapTreeHitMissOf, mapTreeHitOf, mapTreeHitQualityRow, mapTreeHitTurnsOf,
} from "../map-tree-hit";
import { classifyTurn, type WatchTurn } from "../reply-match-daily";
import { MAP_TREE_HIT_METRIC, MAP_TREE_JOIN, MAP_TREE_V } from "../../../app/lib/map-tree-key";
import { DIRECTION_AFTER_APPLY } from "../turn-backdata";
import { REACTION_JA } from "../../../app/lib/customer-reaction-predict";

const NOW = Date.parse("2026-12-28T00:00:00.000Z");
const T = (days: number, min = 0) => NOW - days * 86_400_000 + min * 60_000;
const R = (o: Partial<MapTreeRow> & { conv: string }): MapTreeRow => ({
  atMs: T(3), station: "pickup", scene: "cost", ck: "question", nck: "thanks", act: "reply:answer", actOwn: true,
  actKind: "reply", aixType: null, later: [], stage: "open", ap30: false, direction: "前進", linked: true, ...o,
});
const TK = { staff_writer: "takeuchi" };
const W = (conv: string, atMs: number, o: Partial<WatchTurn> = {}): WatchTurn => ({
  conversation_id: `${conv}-0000-test`, customer_turn_at: new Date(atMs).toISOString(), verdict: "same", conv_status: "active",
  verdict_detail: { ...TK, reason: "exact", path: "返信" }, brain_reply_mode: "auto_reply", brain_action: null, staff_texts: ["作り文の返信です"], staff_aix: [], draft_last: "作り文の返信です", ...o,
});
const AIXW = (conv: string, atMs: number, staffAix: string, brain: string | null, av: string, reason: string, o: Partial<WatchTurn> = {}): WatchTurn => W(conv, atMs, {
  verdict_detail: { ...TK, reason, path: brain ? "AIX" : "返信", aix_verdict: av }, brain_reply_mode: brain ? "aix" : "auto_reply", brain_action: brain,
  staff_aix: [{ aix_type: staffAix }], staff_texts: ["作り文の一言です"], ...o,
});

// 木（全部の節を厚くする）と見張りの番
const rows: MapTreeRow[] = [
  R({ conv: "cvboth01", act: "aix:estimate_sheet", actKind: "both", aixType: "estimate_sheet" }),
  R({ conv: "cvboth02", act: "aix:estimate_sheet", actKind: "both", aixType: "estimate_sheet" }),
  R({ conv: "cvaix001", act: "aix:estimate_sheet", actKind: "aix", aixType: "estimate_sheet" }),
  R({ conv: "cvrep001" }),
  R({ conv: "cvrep002", atMs: T(40) }),
  R({ conv: "cvapply1", direction: DIRECTION_AFTER_APPLY }),
  R({ conv: "cvnosta1", station: null }),
];
const watch: WatchTurn[] = [
  AIXW("cvboth01", T(3), "estimate_sheet", "estimate_sheet", "same", "aix_same"), // 返信＋AIX・ブレインも同じ AIX＝当たり
  AIXW("cvboth02", T(3, 1.5), "estimate_sheet", null, "unexpected", "text_but_aix"), // 返信＋AIX・ブレインは返信＝外れ（±2分の内で結ぶ）
  AIXW("cvaix001", T(3), "estimate_sheet", "property_send", "other", "aix_other"), // AIX・ブレインは別の AIX＝判断は合うが種類違い
  W("cvrep001", T(3)), // 返信・返信＝当たり
  W("cvrep002", T(40)), // 窓の外の当たり（28日の窓に入らない）
  W("cvrep001", T(3, 3)), // 3分ずれ＝結べない
  W("cvzzzz99", T(3)), // 表に無い会話＝結べない
  W("cvapply1", T(3)), // 申込以降＝木の外
  W("cvnosta1", T(3)), // 駅なし＝木の外
  W("cvrep001", T(3), { verdict: "na", verdict_detail: { ...TK, reason: "pending" } }), // 数えない理由
  W("cvtest01", T(3)), // 試し
  W("cvrep001", T(3), { brain_reply_mode: null, verdict_detail: { ...TK, reason: "exact" } }), // ブレインの判断が無い（7〜8月の埋め戻しの形）＝測れない（返信と読まない）
];
const b = buildMapTree(rows, { thinN: 1, thinConvs: 1 });
const x = mapTreeHitTurnsOf(rows, watch, { nowMs: NOW, isTest: (c) => c.startsWith("cvtest01") });

// 結びと数えない番
{
  assert.equal(MAP_TREE_HIT_LINK_MS, 120_000);
  assert.deepEqual(x.link, { watch: 12, test: 1, unlinked: 2, outside: 2, skipped: { pending: 1, no_brain: 1 }, counted: 5 }, JSON.stringify(x.link));
  assert.equal(classifyTurn(watch[11]).aiRoute, "reply", "classifyTurn は道の無い番を返信と読む＝先に外す訳");
  assert.ok(MAP_TREE_HIT_WATCH_COLS.includes("verdict_detail") && MAP_TREE_HIT_WATCH_COLS.includes("staff_aix"), "audit-reply-match-daily と同じ列");
  // 判断は classifyTurn と同じ（足すと全体の数）
  for (const [i, w] of [[0, watch[0]], [1, watch[1]], [2, watch[2]], [3, watch[3]]] as const) assert.equal(x.turns[i].judge, classifyTurn(w).judgeMatch, `番 ${i}`);
  const [both1, both2, aix1, rep1, rep2] = x.turns;
  assert.deepEqual([both1.move, both1.judge, both1.kind, both1.hit], ["both", true, true, true]);
  assert.deepEqual([both2.move, both2.brain, both2.judge, both2.hit], ["both", "reply", false, false]);
  assert.deepEqual([aix1.move, aix1.judge, aix1.kind, aix1.hit, aix1.brainAix], ["aix", true, false, false, "property_send"], "判断は合うが種類違い＝外れ");
  assert.deepEqual([rep1.hit, rep1.kind, rep1.recent, rep2.recent], [true, null, true, false]);
  assert.equal(both1.keys[3], `pickup:cost${MAP_TREE_JOIN}question${MAP_TREE_JOIN}both:estimate_sheet`, "返信＋AIX の枝（#2012 ①）で数える");
  assert.equal(aix1.keys[3], `pickup:cost${MAP_TREE_JOIN}question${MAP_TREE_JOIN}aix:estimate_sheet`);
  assert.equal(mapTreeHitMissOf(both2), "返信＋AIX:estimate_sheet→ブレイン 返信");
  assert.equal(mapTreeHitMissOf(aix1), "AIX:estimate_sheet→ブレイン AIX:property_send（種類違い）");
}

// 節ごとの数と直す順（外れの多い順・下限）
{
  const h = mapTreeHitOf(b, x, { minN: 1 });
  const k3 = `pickup:cost${MAP_TREE_JOIN}question`;
  assert.equal(h.v, MAP_TREE_V);
  assert.deepEqual([h.all.n, h.all.hit, h.all.judge, h.all.kind], [5, 3, 4, [2, 1]]);
  assert.deepEqual(h.all.move, { both: [2, 1], aix: [1, 0], reply: [2, 2] });
  assert.deepEqual(h.all.recent, [4, 2], "28日の窓は横に置くだけ");
  assert.deepEqual([h.cells.pickup.n, h.cells[k3].n, h.cells[`${k3}${MAP_TREE_JOIN}both:estimate_sheet`].hit], [5, 5, 1]);
  assert.deepEqual(h.order.map((o) => [o.key, o.miss, o.n]), [[k3, 2, 5]]);
  assert.deepEqual(h.order[0].top, [["AIX:estimate_sheet→ブレイン AIX:property_send（種類違い）", 1], ["返信＋AIX:estimate_sheet→ブレイン 返信", 1]]);
  assert.deepEqual(h.order2.map((o) => o.key), ["pickup:cost"]);
  assert.deepEqual([mapTreeHitOf(b, x).order.length, mapTreeHitOf(b, x, { minN: 6 }).order.length], [1, 0], "数えた番が下限（既定 5）に足りない節は並べない");
  // 薄い節は数えない（木の線）
  const thin = mapTreeHitOf(buildMapTree(rows, { thinN: 99, thinConvs: 1 }), x, { minN: 1 });
  assert.deepEqual([Object.keys(thin.cells).length, thin.all.n], [0, 5], "厚い節だけ・全体は数える");
  // 朝の1行と DB の行: 会話 id・本文を入れない
  const q = mapTreeHitQualityRow(h, "2026-12-28", "2026-12-28T14:00:00.000Z");
  assert.deepEqual([q.metric, q.scope, q.value, q.n], [MAP_TREE_HIT_METRIC, "all", 60, 5]);
  const js = JSON.stringify(q);
  assert.ok(!/cv(both|aix|rep|apply|nosta|zzzz|test)/.test(js) && !js.includes("作り文"), "会話 id と本文を入れない");
  const lines = mapTreeHitLinesOf(h, { pickup: "物件ピックアップ" });
  assert.equal(lines.length, 5);
  assert.ok(lines[2].includes("返信＋AIX 50%（2）") && lines[2].includes("AIX の種類 50%（2）"), lines[2]);
  assert.ok(lines[3].startsWith("- 直す順") && lines[3].includes("物件ピックアップ:cost") && lines[3].includes("外れ 2/5"), lines[3]);
  assert.ok(!lines.join("\n").includes("作り文") && !/cv(both|aix|rep)/.test(lines.join("\n")));
  assert.equal(mapTreeHitKeyJa(`pickup:cost${MAP_TREE_JOIN}question${MAP_TREE_JOIN}both:estimate_sheet`, { pickup: "P" }), `P:cost${MAP_TREE_JOIN}${REACTION_JA.question}${MAP_TREE_JOIN}返信＋AIX estimate_sheet`);
}
console.log("map-tree-hit: ok");
