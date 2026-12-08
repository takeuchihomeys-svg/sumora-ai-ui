// scripts/lib/__tests__/brain-reach.test.ts — 7日後の突き合わせの「ブレインへの届き」3段（作業員D・2026-12-07）
import { reachMarkOf, reachOf, reachLineOf, reachTitleOf, noMarkTitleOf, type ReachDecision } from "../brain-reach";
import { ledgerKeyOf } from "../system-check";
let pass = 0, fail = 0;
const t = (n: string, ok: boolean, info?: unknown) => { if (ok) pass++; else { fail++; console.log(`  NG ${n} → ${JSON.stringify(info)}`); } };
const NOW = Date.parse("2026-12-07T00:00:00Z"), D = 86_400_000;

// 印の選び
t("印: 試験の表が先（APPLY_ROUTE_BACKPLAN → route_backplan）", reachMarkOf("APPLY_ROUTE_BACKPLAN")?.mark === "route_backplan");
t("印: 部品の表の名前から（OUR_PARTS_PROMISE_WIDE → our_parts_wide）", reachMarkOf("OUR_PARTS_PROMISE_WIDE")?.mark === "our_parts_wide");
t("印: 名前の一部だけでは当てない（OUR_PARTS_PROMISE は無し）", reachMarkOf("OUR_PARTS_PROMISE") === null);
t("印: 決まっていない直しは null", reachMarkOf("NO_SUCH_SWITCH_X") === null);

// 3段（本番の digest の形: mtk はキーの並び・mpr は mp-v2|s|-|<先頭>|）
const start = NOW - 10 * D;
const mk = (i: number, mtk: string, mpr = "mp-v2|s|-||"): ReachDecision => ({ id: `d${i}`, atMs: start + (i + 1) * 3600e3 * 12, digest: { mtk, mpr } });
const ds: ReachDecision[] = [
  ...[0, 1, 2, 3].map((i) => mk(i, `core_promise,route_backplan`, i < 2 ? "mp-v2|s|-|route_backplan|" : undefined)),
  ...[4, 5, 6, 7].map((i) => mk(i, "core_promise,send_combo")),
  { id: "late", atMs: start + 8 * D, digest: { mtk: "route_backplan" } }, // 窓の外
];
const watch = new Map<string, string | null>([["d0", "same"], ["d1", "same_meaning"], ["d2", "partial"], ["d3", "same"], ["d4", "different"], ["d5", "partial"], ["d6", "same"], ["d7", "na"]]);
{ const r = reachOf("APPLY_ROUTE_BACKPLAN", start, ds, watch, NOW);
  t("届いた: 持つ 4/8（窓の外は数えない）・使う 先頭の2以上", r.verdict === "届いた" && r.hold === 4 && r.turns === 8 && r.used >= 2, r);
  t("反映: 印あり 3/4 ＞ 印なし 1/3（na は判定に入れない）→ 近づいた", r.closeOn === 3 && r.judgedOn === 4 && r.closeOff === 1 && r.judgedOff === 3 && r.reflect === "近づいた", r);
  t("行: 数が読める", /持つ 4\/8番/.test(reachLineOf(1, "APPLY_ROUTE_BACKPLAN", r)) && /近づいた/.test(reachLineOf(1, "APPLY_ROUTE_BACKPLAN", r))); }
{ const r = reachOf("OUR_PARTS_PROMISE_WIDE", start, ds, watch, NOW);
  t("届いていない: 7日が過ぎて印0回", r.verdict === "届いていない" && r.hold === 0 && r.reflect === "—", r); }
{ const r = reachOf("OUR_PARTS_PROMISE_WIDE", NOW - 3 * D, ds, watch, NOW);
  t("窓の途中: 7日が過ぎるまでは届いていないと言わない", r.verdict === "窓の途中", r); }
{ const r = reachOf("NO_SUCH_SWITCH_X", start, ds, watch, NOW); t("印なし: 数えられない", r.verdict === "印なし" && /印なし/.test(reachLineOf(2, "NO_SUCH_SWITCH_X", r)), r); }
{ const r = reachOf("APPLY_ROUTE_BACKPLAN", start, ds.slice(0, 2), new Map([["d0", "same"]]), NOW); t("反映: 判定が3番より少なければ 少ない", r.reflect === "少ない", r); }

// 台帳の鍵: 直しごとに別の鍵（「（」の前にスイッチ名）
t("鍵: スイッチごとに分かれる", ledgerKeyOf(`${reachTitleOf("A_X")}（7日で0回）`) !== ledgerKeyOf(`${reachTitleOf("B_Y")}（7日で0回）`) && ledgerKeyOf(`${reachTitleOf("A_X")}（…）`) === reachTitleOf("A_X"));

t("鍵: 印が無いは持ち主ごと", ledgerKeyOf(`${noMarkTitleOf("作業員A")}（材料の直し 3件）`) === noMarkTitleOf("作業員A") && noMarkTitleOf("作業員A") !== noMarkTitleOf("作業員L"));
{ const { MARK_EXEMPT } = require("../../audit-switch-marks") as { MARK_EXEMPT: Record<string, string> };
  t("振り分け: 道具の側（見張り・試験）は MARK_EXEMPT・材料の側（統括の指示書）は載せない", !!MARK_EXEMPT.EXAM_CLOUD && !!MARK_EXEMPT.LINK_HUB && !MARK_EXEMPT.CONDUCTOR_BRIEF && !MARK_EXEMPT.MATERIAL_ON_HAND); }
console.log(`brain-reach: ${pass} 通過・${fail} 失敗`);
if (fail) process.exitCode = 1;
