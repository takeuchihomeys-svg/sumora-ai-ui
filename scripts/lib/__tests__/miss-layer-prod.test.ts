// scripts/lib/__tests__/miss-layer-prod.test.ts — 2027-01-01 作業員W1（台帳 #2217）外れの層の組み手（本番の番・試験の答案）の純関数
//   実行: npx tsx scripts/lib/__tests__/miss-layer-prod.test.ts
//   値は全部つくり物（会話の id・時刻・AIX の種類・駅の id だけ・お客様の言葉は使わない）。本番と試験で同じ層・同じ印の名前になるか・結び・木の3つの段・
//   出口の上書きの線（brain-gap-finder と同じ）・見た層と見ていない層・壊れた印 0 を見る。
import {
  prodMissLayerInputOf, prodMissLayerOf, linkTableRow, netFlagsOf, treeFlagsOf, partFlagsOf, ruleOverrideOf, prodTreeOf, PROD_LINK_MS,
  mapTreeStageOf, factOnlyMissOf, MISS_LAYER_SWITCH_GATED, TREE_SWITCH_OFF_NOTE,
  type ProdTableRow, type ProdWatchRow, type TreeNodeLite,
} from "../miss-layer-prod";
import { examMissLayerInputOf, examMissLayerOf, recInAccept, examMissFilesOf, stageOfStation, h3UnseenNotesOf, tableUnlinkedWhyOf, type ExamMissRow, type ExamSpecLite } from "../miss-layer-exam";
import { checkMissLayerMark, missLayerOf, missLayerTally, type MissLayerMark } from "../../../app/lib/miss-layer";
import { mapTreeKeysOf, MAP_TREE_JOIN } from "../../../app/lib/map-tree-key";
import { ROUTE_NODES } from "../../../app/lib/apply-route-map";
import { MAP_TREE_MARK, MAP_TREE_SWITCH, MAP_TREE_TIMEOUT_MARK } from "../../../app/lib/map-tree-read";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { MISS_LAYER_WATCH_SELECT } from "../miss-layer-read";
import type { PartReach } from "../../../app/lib/part-reach";
import type { DecisionRow, PressRow } from "../aix-miss-watch";

let pass = 0, fail = 0;
const t = (name: string, ok: boolean) => { if (ok) { pass++; console.log(`  OK  ${name}`); } else { fail++; console.log(`  NG  ${name}`); } };
const all: MissLayerMark[] = [];
const keep = (m: MissLayerMark | null) => { if (m) all.push(m); return m; };
const T0 = Date.parse("2026-12-20T03:00:00Z");
const iso = (h: number) => new Date(T0 + h * 3_600_000).toISOString();
const CONV = "aaaaaaaa-0000-0000-0000-000000000001";
const w = (o: Partial<ProdWatchRow> = {}): ProdWatchRow => ({
  id: 1, conversation_id: CONV, customer_turn_at: iso(0), customer_last_at: iso(0.01), brain_at: iso(0.02), brain_analyzed_msg_ts: iso(0.01), staff_first_at: iso(0.5),
  staff_aix: [], decision_id: "d1", verdict: "different", reason: "acts_missing", uncertain: false, factKinds: [],
  blocks: { empty: [], chars: { aixHistory: 50, sentProps: 50, companyFacts: 30, aixCatalog: 900, customerState: 40 }, customerStage: "searching" }, ...o,
});
const dec = (digest: Record<string, unknown> = {}): DecisionRow => ({ id: "d1", digest: { sg: "searching", cp: "hearing", mtk: "", aix: "", ...digest }, suggested_next_steps: [] });
const row = (o: Partial<ProdTableRow> = {}): ProdTableRow => ({ conv8: CONV.slice(0, 8), atMs: T0 + 30_000, station: "hearing", scene: null, ck: null, actKind: "reply", aixType: null, direction: null, ...o });
const keys = mapTreeKeysOf({ station: "hearing", scene: null, ck: null, act: null, actOwn: false }, ROUTE_NODES)!;
const k3 = keys[2];
const node = (key: string, depth: number, n: number, convs: number, act: string | null = null, parent: string | null = null): TreeNodeLite => ({ key, depth, act, parent, n, convs });
const thickTree = prodTreeOf([node(k3, 3, 40, 10), node(`${k3}${MAP_TREE_JOIN}reply:question_answer`, 4, 20, 6, "reply:question_answer", k3), node(`${k3}${MAP_TREE_JOIN}aix:estimate_sheet`, 4, 2, 1, "aix:estimate_sheet", k3)]);
const table = (r: ProdTableRow = row()) => new Map([[r.conv8, [r]]]);

console.log("■ 結び（map-tree-hit と同じ: 会話の頭8字・±2分で一番近い行）");
{
  const byConv = new Map([[CONV.slice(0, 8), [row({ atMs: T0 + 90_000 }), row({ atMs: T0 + 30_000, station: "pickup" }), row({ atMs: T0 - 10 * 60_000, station: "inquiry" })]]]);
  t("一番近い行（30秒）", linkTableRow(w(), byConv)?.station === "pickup");
  t("2分の外は結ばない", linkTableRow(w({ customer_turn_at: iso(1) }), byConv) === null && PROD_LINK_MS === 120_000);
  t("別の会話は結ばない", linkTableRow(w({ conversation_id: "bbbbbbbb-1" }), byConv) === null);
}

console.log("■ 網の当たり → 層（H8→時間・H2／H1→部品の届き・H3→駅）");
{
  const f = netFlagsOf([{ layer: "H8", sub: "no_brain" }, { layer: "H8", sub: "after_staff" }, { layer: "H2", sub: "fact_cut:money" }, { layer: "H2", sub: "sent_props_cut" }, { layer: "H1", sub: "catalog_cut" }, { layer: "H3", sub: "phase_ahead" }, { layer: "H3", sub: "stage_behind" }]);
  const s = f.flags.map((x) => `${x.layer}/${x.part}:${x.stage}`);
  t("判断が無い＝判断×持つ", s.includes("no_decision/判断:has"));
  t("スタッフの後は注だけ（印にしない）", f.notes.includes("after_staff") && !f.flags.some((x) => x.sub === "after_staff"));
  t("事実の塊が全部空＝塊×持つ（金額＝送った物件＋会社の事実）", s.includes("parts/sentProps+companyFacts:has"));
  t("前に押した物の塊が空＝塊×届く", s.includes("parts/sentProps:delivered") && s.includes("parts/aixCatalog:delivered"));
  t("段のずれ＝駅×使う・節目の後の遅れ＝駅×持つ", s.includes("station/駅:used") && s.includes("station/駅:has"));
}

console.log("■ 木の3つの段（節が薄い・枝が薄い・厚いのに届かない）");
{
  t("節が木に無い → node_thin（木×持つ）", treeFlagsOf(row(), prodTreeOf([]), [], "on").flags[0]?.sub === "node_thin");
  t("返信の枝の合計が厚い・木の印なし・木の1行が on → not_delivered（木×届く）", (() => { const x = treeFlagsOf(row(), thickTree, [], "on").flags[0]; return x?.sub === "not_delivered" && x.stage === "delivered"; })());
  t("木の印があれば当たりなし", treeFlagsOf(row(), thickTree, [MAP_TREE_MARK], "on").flags.length === 0);
  t("AIX の枝が薄い → branch_thin", treeFlagsOf(row({ actKind: "aix", aixType: "estimate_sheet" }), thickTree, [], "on").flags[0]?.sub === "branch_thin");
  t("木に無い AIX の枝 → branch_thin", treeFlagsOf(row({ actKind: "aix", aixType: "viewing_invite" }), thickTree, [], "on").flags[0]?.sub === "branch_thin");
  t("一手の種類が分からない番は節までで見る（注）", (() => { const x = treeFlagsOf(row({ actKind: null }), thickTree, [], "on"); return x.seen && !x.flags.length && x.notes.includes("tree_move_unknown"); })());
  t("地図に無い駅は木を見ていない", treeFlagsOf(row({ station: "no_such_station" }), thickTree, [], "on").seen === false);
}

console.log("■ 2027-01-02 #2289: スイッチが off の番の「届く」は型にしない（木の1行 MAP_TREE_LINE）");
{
  const off = treeFlagsOf(row(), thickTree, [], "off");
  t("off の番: 枝は厚く木の印なしでも印なし・注 tree_switch_off・木は見た", off.flags.length === 0 && off.notes.includes("tree_switch_off") && off.seen === true);
  t("off の番でも持つの段（節・枝が薄い）は今まで通り印", treeFlagsOf(row(), prodTreeOf([]), [], "off").flags[0]?.sub === "node_thin" && treeFlagsOf(row({ actKind: "aix", aixType: "estimate_sheet" }), thickTree, [], "off").flags[0]?.sub === "branch_thin");
  t("段: 木の印・読みの時間切れの印・読みの時間（mtt）のどれかで on・どれも無ければ off", mapTreeStageOf([MAP_TREE_MARK], null) === "on" && mapTreeStageOf([MAP_TREE_TIMEOUT_MARK], null) === "on" && mapTreeStageOf([], "120|0") === "on" && mapTreeStageOf(["condition_tiers"], undefined) === "off" && mapTreeStageOf([], "") === "off");
  t("表: 正本は1行（木 not_delivered ↔ MAP_TREE_LINE ↔ 注）", MISS_LAYER_SWITCH_GATED.length === 1 && MISS_LAYER_SWITCH_GATED[0].switch === MAP_TREE_SWITCH && MISS_LAYER_SWITCH_GATED[0].sub === "not_delivered" && TREE_SWITCH_OFF_NOTE === "tree_switch_off");
  // 壊す試し（つなぎ）: 本番と試験の組み手が、その番の段を mapTreeStageOf で渡している（"on" の決め打ち・段を外すと下の振る舞いの試験と一緒に落ちる）
  const prodSrc = readFileSync(join(__dirname, "..", "miss-layer-prod.ts"), "utf8"), examSrc = readFileSync(join(__dirname, "..", "miss-layer-exam.ts"), "utf8");
  const calls = (s: string) => [...s.matchAll(/treeFlagsOf\(([^;\n]*)\)/g)].map((m) => m[1]).filter((a) => !a.startsWith("row: ProdTableRow"));
  t("つなぎ: 本番の組み手は treeFlagsOf に mapTreeStageOf(…, dg?.mtt) を渡す（1か所）", calls(prodSrc).length === 1 && calls(prodSrc)[0].includes("mapTreeStageOf(mtkOf(dg), dg?.mtt)"));
  t("つなぎ: 試験の組み手は treeFlagsOf に mapTreeStageOf(…, fm?.mtt) を渡す（1か所）", calls(examSrc).length === 1 && calls(examSrc)[0].includes("mapTreeStageOf(mtk, fm?.mtt)"));
}

console.log("■ 2027-01-02 #2289: 一手が合って事実だけが違う外れ → 書き手（exit_writer:fact）・駅と木は注");
{
  t("fact_one_side は一手が合った番", factOnlyMissOf({ reason: "fact_one_side" }));
  t("fact_conflict は一手の違いが両方空の番だけ", factOnlyMissOf({ reason: "fact_conflict", missing_acts: [], extra_acts: [] }) && !factOnlyMissOf({ reason: "fact_conflict", missing_acts: ["check_promise"], extra_acts: [] }) && !factOnlyMissOf({ reason: "fact_conflict" }));
  t("ほかの訳は事実の外れでない", !factOnlyMissOf({ reason: "acts_missing", missing_acts: [], extra_acts: [] }) && !factOnlyMissOf({ reason: "wording_far" }));
  t("つなぎ: 見張りの番の読みが一手の違いの欄を読む（無いと fact_conflict が全部 false）", MISS_LAYER_WATCH_SELECT.includes("missing_acts:verdict_detail->missing_acts") && MISS_LAYER_WATCH_SELECT.includes("extra_acts:verdict_detail->extra_acts"));
}

console.log("■ 出口の上書き（brain-gap-finder の rule_override と同じ線）");
t("決まりが LLM の AIX を変え、竹内さんは LLM の方", ruleOverrideOf({ ds: "rule:two_stage_promise(p=4)", la: "estimate_sheet", aix: "property_send" }, ["estimate_sheet"]) === "rule_override:rule:two_stage_promise");
t("竹内さんが決まりの方を押した → 当たりなし", ruleOverrideOf({ ds: "rule:x", la: "estimate_sheet", aix: "property_send" }, ["property_send"]) === null);
t("LLM は AIX なし・決まりが AIX・竹内さんは文だけ → 上書き", ruleOverrideOf({ ds: "correction_y", la: "", aix: "viewing_invite" }, []) === "rule_override:correction_y");
t("LLM の決め（ds llm）は上書きでない", ruleOverrideOf({ ds: "llm", la: "a", aix: "b" }, ["a"]) === null);

console.log("■ part-reach の切れ（届く false＝部品の届き・使う false で勧めが正しい＝考え方）");
{
  const P = (o: Partial<PartReach>): PartReach => ({ key: "check_promise_flow", kind: "move", has: true, delivered: true, used: true, reflected: true, rec: "property_check_result", anchors: [], why: [], ...o });
  const f = partFlagsOf([P({ key: "route_type_material", kind: null, delivered: false }), P({ used: false, reflected: true }), P({ key: "pickup_promise_flow", used: false, reflected: false }), P({ key: "x", has: false, delivered: false })]);
  t("届く false → 部品の届き×届く", f.some((x) => x.layer === "parts" && x.part === "route_type_material" && x.stage === "delivered"));
  t("使う false・竹内さんは勧めどおり → 考え方×使う", f.some((x) => x.layer === "thinking" && x.part === "check_promise_flow" && x.stage === "used"));
  t("使う false・勧めも外れ → 印にしない", !f.some((x) => x.part === "pickup_promise_flow"));
  t("持たない部品は見ない", !f.some((x) => x.part === "x"));
  t("試験は勧めが正解の道に入るかで見る", partFlagsOf([P({ used: false, reflected: null })], () => true).some((x) => x.layer === "thinking") && !partFlagsOf([P({ used: false, reflected: null })], () => false).length);
}

console.log("■ 本番の1番（層の順・見た層・注）");
{
  const presses: PressRow[] = [{ conversation_id: CONV, aix_type: "property_send", check_pattern: null, created_at: iso(-30) }];
  let m = keep(prodMissLayerOf(w({ uncertain: true }), dec(), presses, { table: table(), tree: thickTree }))!;
  t("判定が不確か → 外す（正解の揺れ）が主", m.layer === "set_aside" && m.sub === "verdict_uncertain");
  m = keep(prodMissLayerOf(w({ brain_analyzed_msg_ts: iso(-1) }), dec(), presses, { table: table(), tree: thickTree }))!;
  t("古い番を読んだ → 判断が届かない（時間）・判断×届く", m.layer === "no_decision" && m.sub === "stale" && m.brk?.part === "判断" && m.brk.stage === "delivered");
  m = keep(prodMissLayerOf(w(), dec(), presses, { table: table(row({ station: null })), tree: thickTree }))!;
  t("表の行に駅が無い → 駅（駅×持つ・駅が足りない）", m.layer === "station" && m.sub === "no_station");
  m = keep(prodMissLayerOf(w(), dec({ sg: "viewed" }), presses, { table: table(), tree: thickTree }))!;
  t("ブレインに渡した段と地図の駅が違う → 駅 sg_differs", m.layer === "station" && m.flags.some((f) => f.sub === "sg_differs"));
  m = keep(prodMissLayerOf(w(), dec({ mtt: "120|1" }), presses, { table: table(), tree: thickTree }))!;
  t("駅が合い、木は厚いのに届いていない（木の1行が on の番）→ 木×届く", m.layer === "tree" && m.sub === "not_delivered");
  m = keep(prodMissLayerOf(w(), dec(), presses, { table: table(), tree: thickTree }))!;
  t("#2289 木の1行が off の番（mtt も木の印も無い）→ 木×届くにしない（注 tree_switch_off・次の層へ）", m.layer !== "tree" && !m.flags.some((f) => f.sub === "not_delivered") && m.notes.includes("tree_switch_off"));
  m = keep(prodMissLayerOf(w({ reason: "fact_conflict", missing_acts: [], extra_acts: [] }), dec({ sg: "viewed", mtt: "120|1" }), presses, { table: table(), tree: thickTree }))!;
  t("#2289 一手が合った事実の外れ → 書き手（exit_writer:fact）・駅と木の印は注へ", m.layer === "exit_writer" && m.sub === "fact" && m.brk?.part === "書き手" && !m.flags.some((f) => f.layer === "station" || f.layer === "tree") && m.notes.includes("station:sg_differs@fact_only") && m.notes.includes("tree:not_delivered@fact_only"));
  m = keep(prodMissLayerOf(w({ reason: "fact_conflict", missing_acts: ["pickup_promise"], extra_acts: [] }), dec({ mtt: "120|1" }), presses, { table: table(), tree: thickTree }))!;
  t("#2289 一手も違う fact_conflict は今まで通り（木×届く）", m.layer === "tree" && m.sub === "not_delivered");
  m = keep(prodMissLayerOf(w({ reason: "fact_one_side", uncertain: true }), dec({ mtt: "120|1" }), presses, { table: table(), tree: thickTree }))!;
  t("#2289 事実の外れでも判定が不確かなら外すが先（層の順は変えない）", m.layer === "set_aside" && m.flags.some((f) => f.sub === "fact"));
  m = keep(prodMissLayerOf(w({ reason: "fact_one_side", factKinds: ["money"], blocks: { empty: ["sentProps", "companyFacts"], chars: { aixHistory: 50, aixCatalog: 900 }, customerStage: "searching" } }), dec({ mtt: "120|1" }), [], { table: table(), tree: thickTree }))!;
  t("#2289 事実の外れでも事実の塊が空なら部品の届きが先（部品の印は残す）", m.layer === "parts" && m.sub === "fact_cut:money" && m.flags.some((f) => f.sub === "fact"));
  t("#2289 一致の番は事実の書き手の印を付けない", !prodMissLayerInputOf(w({ verdict: "same", reason: "fact_one_side" }), dec(), presses, { table: table(), tree: thickTree }).flags.some((f) => f.sub === "fact"));
  m = keep(prodMissLayerOf(w({ factKinds: ["money"], blocks: { empty: ["sentProps", "companyFacts"], chars: { aixHistory: 50, aixCatalog: 900 }, customerStage: "searching" } }), dec({ mtk: MAP_TREE_MARK }), [], { table: table(), tree: thickTree }))!;
  t("木が届き、金額の塊が全部空 → 部品の届き（送った物件・会社の事実×持つ）", m.layer === "parts" && m.sub === "fact_cut:money" && m.brk?.stage === "has");
  m = keep(prodMissLayerOf(w({ factKinds: ["money"], blocks: { empty: ["sentProps", "companyFacts"], chars: { aixHistory: 50, aixCatalog: 900 }, customerStage: "searching" } }), dec({ mtk: MAP_TREE_MARK }), presses, { table: table(), tree: thickTree }))!;
  t("前に物件を送ったのに送った物件の塊が空 → 先に sent_props_cut（届く）・事実の切れも印に残る", m.sub === "sent_props_cut" && m.brk?.stage === "delivered" && m.flags.some((f) => f.sub === "fact_cut:money"));
  m = keep(prodMissLayerOf(w({ reason: "wording_far" }), dec({ mtk: MAP_TREE_MARK }), presses, { table: table(), tree: thickTree }))!;
  t("言い回しだけ → 出口・書き手（書き手×反映）", m.layer === "exit_writer" && m.sub === "wording");
  m = keep(prodMissLayerOf(w(), dec({ mtk: MAP_TREE_MARK }), presses, { table: table(), tree: thickTree }))!;
  t("全部見て当たりが無い → 考え方（消去法）", m.layer === "thinking" && m.sub === "elimination");
  m = keep(prodMissLayerOf(w(), dec(), presses, { table: null, tree: thickTree }))!;
  t("表の行を読まない → 駅と木を見ていない → 分からない", m.layer === "unknown" && m.unseen.includes("station") && m.unseen.includes("tree") && m.notes.includes("table_not_read"));
  m = keep(prodMissLayerOf(w(), null, presses, { table: table(), tree: thickTree }))!;
  t("判断の記録が無い → 出口と書き手を見ていない（注 no_decision_log）", m.unseen.includes("exit_writer") && m.notes.includes("no_decision_log"));
  m = keep(prodMissLayerOf(w({ verdict: "same_meaning" }), dec({ mtt: "120|1" }), presses, { table: table(), tree: thickTree }))!;
  t("一致の番は層なし・印は残す（比べの側）", m.ok && m.layer == null && m.flags.some((f) => f.sub === "not_delivered"));
  m = keep(prodMissLayerOf(w(), dec(), presses, { table: table(row({ direction: "申込以降" })), tree: thickTree }))!;
  t("申込の後の行は駅を見た（地図の外＝注）・木は見ない", m.notes.includes("after_apply") && !m.unseen.includes("station") && m.unseen.includes("tree"));
  const x = prodMissLayerInputOf(w(), dec({ mm: ["a"] }), presses, { table: table(), tree: thickTree });
  t("自己申告（mm）は注だけ（印にしない）", (x.notes ?? []).includes("self_report_mm") && !x.flags.some((f) => f.sub.includes("mm")));
}

console.log("■ 試験の答案（同じ層・同じ印の名前）");
{
  const spec: ExamSpecLite = { id: "q1", conv: CONV, at: iso(0), station: "hearing", accept: ["AIX:property_check_result"] };
  const R = (o: Partial<ExamMissRow> = {}): ExamMissRow => ({ id: "q1", rep: 0, brain: { material_marks: { condition_tiers: 1 }, reply_mode: "auto_reply" }, path: { ok: false, code: "返信" }, essence: { ok: false, code: "返信" }, score: { pass: false, path: false }, matGap: 0, trace: { checkpoint_stage: "hearing" }, ...o });
  t("誤りの行・合否の無い行は数えない", examMissLayerInputOf(R({ error: "x" }), spec) === null && examMissLayerInputOf(R({ score: { pass: null } }), spec) === null);
  t("試験の材料の欠け → 外す", keep(examMissLayerOf(R({ matGap: 2 }), spec))?.layer === "set_aside");
  t("素の答えは正解・最後の道が外れ → 出口（出口×反映）", (() => { const m = keep(examMissLayerOf(R({ essence: { ok: true } }), spec)); return m?.layer === "exit_writer" && m.sub === "exit_rewrite"; })());
  t("道は正解・依頼の答えなどで外れ → 書き手", keep(examMissLayerOf(R({ path: { ok: true }, essence: { ok: true } }), spec))?.sub === "writer");
  t("ブレインの段が2段以上先 → 駅×使う", (() => { const m = keep(examMissLayerOf(R({ trace: { checkpoint_stage: "applying" } }), spec)); return m?.layer === "station" && m.brk?.stage === "used"; })());
  t("表の行を読まない昼は木を見ていない → 当たりが無ければ分からない", (() => { const m = keep(examMissLayerOf(R(), spec)); return m?.layer === "unknown" && m.unseen.includes("tree"); })());
  t("夜（表の行と木）は本番と同じ木の印（木の1行が on の脚＝flow_marks.mtt）", (() => { const m = keep(examMissLayerOf(R({ brain: { material_marks: { condition_tiers: 1 }, reply_mode: "auto_reply", flow_marks: { mtt: "90|1" } } }), spec, { table: table(), tree: thickTree })); return m?.layer === "tree" && m.sub === "not_delivered"; })());
  t("#2289 試験の off の脚（mtt も木の印も無い）は木×届くにしない・注 tree_switch_off", (() => { const x = examMissLayerInputOf(R(), spec, { table: table(), tree: thickTree }); return !!x && !x.flags.some((f) => f.sub === "not_delivered") && (x.notes ?? []).includes("tree_switch_off"); })());
  t("合格の答案は一致の番（比べの側）", keep(examMissLayerOf(R({ score: { pass: true }, path: { ok: true } }), spec))?.ok === true);
  t("駅の id → 段（一番細かい段）", stageOfStation("proposing") === "proposing" && stageOfStation("pickup") === "searching" && stageOfStation("estimate") === "estimate_sent" && stageOfStation("x") === null);
  // 2027-01-02 作業員W2（台帳 #2290）: 駅と表を見ていない訳の注（型にしない・何番ずつかを数える）
  const J = (x: unknown) => JSON.stringify(x);
  t("#2290 段の比べを見ていない訳: 問題に駅が無い・段の表に無い・答案に段が無い・5段の名でない（2つ付く事もある・傘は h3_unseen）",
    J(h3UnseenNotesOf(null, "hearing")) === J(["h3_unseen", "h3_unseen:no_station"]) && J(h3UnseenNotesOf("x", "hearing")) === J(["h3_unseen", "h3_unseen:station_off_map"])
    && J(h3UnseenNotesOf("hearing", "")) === J(["h3_unseen", "h3_unseen:no_brain_phase"]) && J(h3UnseenNotesOf("", "searching")) === J(["h3_unseen", "h3_unseen:no_station", "h3_unseen:brain_phase_unknown"])
    && J(h3UnseenNotesOf("hearing", "hearing")) === J(["h3_unseen", "h3_unseen:other"]));
  t("#2290 答案: 駅の無い問題は注 h3_unseen:no_station（駅を見ていない）・駅と段が揃えば注なし（段の比べを見た）", (() => {
    const a = examMissLayerInputOf(R(), { ...spec, station: null }), b = examMissLayerInputOf(R(), spec), c = examMissLayerInputOf(R({ trace: null }), spec);
    return !!a && (a.notes ?? []).includes("h3_unseen:no_station") && !a.seen.includes("station") && !!b && !(b.notes ?? []).some((n) => n.startsWith("h3_unseen")) && b.seen.includes("station")
      && !!c && (c.notes ?? []).includes("h3_unseen:no_brain_phase");
  })());
  t("#2290 表の行に結べない訳（傘 table_unlinked は今まで通り）: 会話の行が無い・2分の外（1時間未満／1日未満／1日以上）・問題に時刻が無い・問題が無い", (() => {
    const far = (h: number) => examMissLayerInputOf(R(), spec, { table: table(row({ atMs: T0 + h * 3_600_000 })), tree: thickTree });
    const other = examMissLayerInputOf(R(), spec, { table: table(row({ conv8: "bbbbbbbb" })), tree: thickTree });
    const noKey = examMissLayerInputOf(R(), { ...spec, at: null }, { table: table(), tree: thickTree });
    const has = (x: ReturnType<typeof examMissLayerInputOf>, n: string) => !!x && (x.notes ?? []).includes("table_unlinked") && (x.notes ?? []).includes(n) && (x.notes ?? []).filter((k) => k.startsWith("table_unlinked:")).length === 1;
    return has(other, "table_unlinked:no_conv_rows") && has(far(0.5), "table_unlinked:far_lt1h") && has(far(5), "table_unlinked:far_lt1d") && has(far(30), "table_unlinked:far_ge1d")
      && has(noKey, "table_unlinked:no_key") && tableUnlinkedWhyOf(null, table()) === "table_unlinked:no_problem";
  })());
  t("#2290 結べた番は table_unlinked の注なし", (() => { const x = examMissLayerInputOf(R(), spec, { table: table(), tree: thickTree }); return !!x && !(x.notes ?? []).some((n) => n.startsWith("table_unlinked")); })());
  t("勧め → 正解の道: 返信は 返信／2段・AIX は鍵の頭", recInAccept("", ["2段:check"]) === true && recInAccept("aix:*", ["返信"]) === false && recInAccept("property_check_result", ["AIX:property_check_result/available"]) === true && recInAccept("a+b", ["AIX:bx"]) === true && recInAccept("x", []) === null);
}

console.log("■ 試験の答案のファイル（本物の外れの表の main の組の一番新しい晩）");
{
  const fs = [{ name: "rt-main-1230-m.jsonl", mtimeMs: 10 }, { name: "rt-main-1230-a.jsonl", mtimeMs: 11 }, { name: "rt-main-1231-m.jsonl", mtimeMs: 20 }, { name: "rt-on-1231-m.jsonl", mtimeMs: 21 }, { name: "main-abc.jsonl", mtimeMs: 30 }];
  t("一番新しい晩の main の組だけ（on の組・ほかは混ぜない）", JSON.stringify(examMissFilesOf(fs, { nowMs: 40 })) === JSON.stringify({ night: "1231", names: ["rt-main-1231-m.jsonl"] }));
  t("晩の名指し", JSON.stringify(examMissFilesOf(fs, { night: "1230", nowMs: 40 }).names) === JSON.stringify(["rt-main-1230-a.jsonl", "rt-main-1230-m.jsonl"]));
  t("本物の外れの表が無ければ日数の内の全部", examMissFilesOf([{ name: "x.jsonl", mtimeMs: 39 }, { name: "y.jsonl", mtimeMs: 1 }], { nowMs: 40, days: 0.0000001 }).names.join() === "x.jsonl");
}

console.log("■ 自己点検（作った印は全部 壊れ 0・本番と試験で数え方が同じ）");
t("作った印は全部 壊れ 0", all.length > 15 && all.every((m) => checkMissLayerMark(m).length === 0));
t("比べ: 数えると主の層の合計＝外れの数", (() => { const T = missLayerTally(all); return Object.values(T.byLayer).reduce((a, b) => a + b, 0) === T.misses; })());
t("壊れた入力（順に無い層の印）は自己点検が止める", checkMissLayerMark(missLayerOf({ ok: false, flags: [{ layer: "unknown", sub: "x", part: "p", stage: "has" }], seen: [] })).length > 0);

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exitCode = 1;
