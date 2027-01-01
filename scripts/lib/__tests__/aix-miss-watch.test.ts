// scripts/lib/__tests__/aix-miss-watch.test.ts — 2026-12-25 作業員W1（台帳 #1727）本番の見張りの外れ1番 → aix-miss-layer の入力（純関数）
//   実行: npx tsx scripts/lib/__tests__/aix-miss-watch.test.ts
//   値は全部つくり物（会話の id・時刻・AIX の種類だけ）。窓（後72時間・前14日）・その番の押下を後に入れない・書き手・見ていない欄の区別を見る。
import { watchMissInput, watchWriterOf, watchConditionOf, type WatchMissRow, type PressRow, type DecisionRow } from "../aix-miss-watch";
import { aixMissLayerOf } from "../../../app/lib/aix-miss-layer";

let pass = 0, fail = 0;
const t = (name: string, ok: boolean) => { if (ok) { pass++; console.log(`  OK  ${name}`); } else { fail++; console.log(`  NG  ${name}`); } };
const T0 = Date.parse("2026-11-10T03:00:00Z");
const iso = (hFromTurn: number) => new Date(T0 + hFromTurn * 3_600_000).toISOString();
const vocab = new Set(["availability", "available", "unavailable", "mgmt_pet"]);
const row = (o: Partial<WatchMissRow> = {}): WatchMissRow => ({
  id: "r1", conversation_id: "conv-a", customer_turn_at: iso(0), customer_last_at: iso(0.01), brain_at: iso(0.02), brain_analyzed_msg_ts: iso(0.01),
  staff_first_at: iso(0.5), staff_aix: [], decision_id: "d1", verdict: "different", aix_verdict: "not_pressed", reason: "aix_but_text",
  brain_aix: "estimate_sheet", vd_staff_aix: [], writer: "takeuchi", should_be: null, blocks: null, ...o,
});
const dec: DecisionRow = { id: "d1", digest: { rw: null, cp: "proposing", sg: "interested" }, suggested_next_steps: ["Step1（今すぐ）: 約束", "Step2: AIX【見積書送る】で送る"] };
const press = (h: number, aix: string, o: Partial<PressRow> = {}): PressRow => ({ conversation_id: "conv-a", aix_type: aix, check_pattern: null, created_at: iso(h), ...o });

let b = watchMissInput(row(), dec, [press(0.5, "estimate_sheet"), press(80, "viewing_invite"), press(-30, "property_send"), press(-400, "condition_hearing"), press(5, "estimate_sheet", { conversation_id: "conv-b" })], vocab)!;
t("後は72時間まで・前は14日まで・別の会話は入れない", JSON.stringify(b.input.after) === JSON.stringify([{ act: "aix:estimate_sheet", h: 0.5 }]) && JSON.stringify(b.input.before) === JSON.stringify([{ act: "aix:property_send", h: 30 }]));
t("書き手 takeuchi → 竹内さん・番の時刻", b.writer === "竹内さん" && b.turnMs === T0);
t("判断の記録があり rw なし → rewrite は null（見た・上書きなし）", b.input.rewrite === null);
t("段: digest の cp・sg", b.input.brainPhase === "proposing" && b.input.customerStage === "interested");
t("返信の番でなければ計画の AIX は読まない", b.input.brainNext === null);
t("物件確認した を押していない番はピッカーのずれを見ない（null）", b.input.dictGaps === null);
t("時間の印: 判断あり・古くない・スタッフの前", b.input.timing?.noBrain === false && b.input.timing?.stale === false && b.input.timing?.afterStaff === false);

const skipRow = row({ staff_aix: [{ at: iso(0.5), aix_type: "property_check_result" }], aix_verdict: "other", brain_aix: "estimate_sheet", vd_staff_aix: ["property_check_result"] });
b = watchMissInput(skipRow, dec, [press(0.5, "property_check_result")], vocab, { turnsAt: [iso(0), iso(6), iso(100)] })!;
t("会話が続いた印: お客様の次の番（72時間の中・その番は入れない）を turn:customer で後に入れる", JSON.stringify(b.input.after) === JSON.stringify([{ act: "turn:customer", h: 6 }]));
t("前の駅を押して行き先が出ず、お客様の次の番がある → H4 skip_back", aixMissLayerOf(b.input).directionSub === "skip_back" && aixMissLayerOf(b.input).cause === "H4");
b = watchMissInput(skipRow, dec, [press(0.5, "property_check_result")], vocab)!;
t("次の番を渡さない（会話が続いたか分からない）→ skip_quiet（分からない）", aixMissLayerOf(b.input).directionSub === "skip_quiet" && aixMissLayerOf(b.input).direction === "unknown");
b = watchMissInput(skipRow, dec, [press(0.5, "property_check_result"), press(30, "estimate_sheet")], vocab, { turnsAt: [iso(6)] })!;
t("前の駅の後に行き先（見積書）が出た → H5 skip のまま", aixMissLayerOf(b.input).directionSub === "skip" && aixMissLayerOf(b.input).cause === "H5");

b = watchMissInput(row({ staff_aix: [{ at: iso(0.5), aix_type: "estimate_sheet" }], aix_verdict: "other", brain_aix: "property_check_result", vd_staff_aix: ["estimate_sheet"] }), dec, [press(0.5, "estimate_sheet"), press(10, "viewing_invite")], vocab)!;
t("その番に押した物（staff_aix の at）は後に入れない", JSON.stringify(b.input.after) === JSON.stringify([{ act: "aix:viewing_invite", h: 10 }]) && JSON.stringify(b.input.staffAix) === JSON.stringify(["estimate_sheet"]));
t("印: 確認→見積はブレインが遅い（behind）", aixMissLayerOf(b.input).directionSub === "behind");

b = watchMissInput(row({ decision_id: null }), null, [], vocab)!;
t("判断の記録が無い → rewrite は undefined（H6 は見ていない）", b.input.rewrite === undefined && aixMissLayerOf(b.input).unseen.includes("H6"));
b = watchMissInput(row({ brain_at: null, brain_analyzed_msg_ts: null }), dec, [], vocab)!;
t("ブレインが動いていない → H8 no_brain・古さは分からない（null）", b.input.timing?.noBrain === true && b.input.timing?.stale === null && aixMissLayerOf(b.input).cause === "H8");
b = watchMissInput(row({ brain_analyzed_msg_ts: iso(-1) }), dec, [], vocab)!;
t("前の発言への判断 → stale", b.input.timing?.stale === true);
b = watchMissInput(row({ brain_at: iso(0.6) }), dec, [], vocab)!;
t("スタッフの後の判断 → afterStaff", b.input.timing?.afterStaff === true);

b = watchMissInput(row({ aix_verdict: "unexpected", brain_aix: null, staff_aix: [{ at: iso(0.5), aix_type: "estimate_sheet" }], vd_staff_aix: ["estimate_sheet"] }), dec, [press(0.5, "estimate_sheet")], vocab)!;
t("返信の番: 計画の AIX を次の一手の文から読む", JSON.stringify(b.input.brainNext) === JSON.stringify(["estimate_sheet"]) && b.input.brainAix === null && aixMissLayerOf(b.input).directionSub === "behind");

b = watchMissInput(row({ aix_verdict: "other", brain_aix: "property_send", staff_aix: [{ at: iso(0.5), aix_type: "property_recommendation" }], vd_staff_aix: ["property_recommendation"] }), dec, [press(0.5, "property_recommendation", { pickup_type: null })], vocab)!;
t("物件の束で pickup_type が空 → pickupTypeEmpty", b.input.label?.pickupTypeEmpty === true && aixMissLayerOf(b.input).cause === "H7");
b = watchMissInput(row({ aix_verdict: "other", brain_aix: "property_send", staff_aix: [{ at: iso(0.5), aix_type: "property_recommendation" }], vd_staff_aix: ["property_recommendation"] }), dec, [press(0.5, "property_recommendation", { pickup_type: "pickup" })], vocab)!;
t("pickup_type があれば付けない", !b.input.label?.pickupTypeEmpty);

b = watchMissInput(row({ aix_verdict: "other", brain_aix: "estimate_sheet", staff_aix: [{ at: iso(0.5), aix_type: "property_check_result", check_pattern: "other_room_check" }, { at: iso(0.6), aix_type: "property_check_result", check_pattern: "available" }], vd_staff_aix: ["property_check_result"] }), dec, [], vocab)!;
t("物件確認した のピッカーが名簿の外 → picker:<値>（名簿の内は入れない）", JSON.stringify(b.input.dictGaps) === JSON.stringify(["picker:other_room_check"]));
b = watchMissInput(row({ aix_verdict: "other", brain_aix: "estimate_sheet", staff_aix: [{ at: iso(0.5), aix_type: "property_check_result", check_pattern: "mgmt_pet" }], vd_staff_aix: ["property_check_result"] }), dec, [], vocab)!;
t("名簿の内だけ → ずれ無し（[]＝見た）", Array.isArray(b.input.dictGaps) && b.input.dictGaps.length === 0);

b = watchMissInput(row({ verdict: "same", reason: "exact" }), dec, [], vocab)!;
t("見張りの文の判定 same → 注記 draft_same・H7 にしない", b.input.label?.draftSame === true && !aixMissLayerOf(b.input).hits.some((h) => h.layer === "H7") && aixMissLayerOf(b.input).notes.includes("draft_same"));
b = watchMissInput(row({ should_be: { key: "viewing_invite", via: "hand", match: "false" } }), dec, [], vocab)!;
t("手書きがブレインと違う AIX → staffHandAix", b.input.staffHandAix === "viewing_invite");
t("外れの種類でない番は null", watchMissInput(row({ aix_verdict: "same" }), dec, [], vocab) === null && watchMissInput(row({ aix_verdict: null }), dec, [], vocab) === null);
t("書き手の3つ", watchWriterOf("takeuchi") === "竹内さん" && watchWriterOf("employee") === "従業員" && watchWriterOf(null) === "不明");

// 2027-01-01 作業員W1（#2217）: 種類によらない欄（前の14日・塊・時間・段）は一致の番（比べの側）にも組む。外れの番は watchMissInput と同じ値
console.log("■ 種類によらない欄（watchConditionOf・#2217）");
{
  const ps = [press(0.5, "estimate_sheet"), press(-30, "property_send"), press(-400, "condition_hearing"), press(-2, "viewing_invite", { conversation_id: "conv-b" })];
  const hitRow = row({ aix_verdict: "same", verdict: "same", blocks: { empty: ["sentProps"], chars: { customerState: 10 }, customerStage: "viewed" } });
  const c = watchConditionOf(hitRow, dec, ps);
  t("一致の番（aix_verdict same）にも組める（watchMissInput は null）", !!c && watchMissInput(hitRow, dec, ps, vocab) === null);
  t("前は14日まで・同じ会話だけ・その番より後は入れない", JSON.stringify(c?.before) === JSON.stringify([{ act: "aix:property_send", h: 30 }]));
  t("段と時間と塊", c?.brainPhase === "proposing" && c?.customerStage === "interested" && c?.timing?.stale === false && (c?.blocks?.empty ?? []).includes("sentProps"));
  const m = watchMissInput(row(), dec, ps, vocab)!, c2 = watchConditionOf(row(), dec, ps)!;
  t("外れの番は watchMissInput と同じ値（前・塊・時間・段）", JSON.stringify([m.input.before, m.input.blocks, m.input.timing, m.input.brainPhase, m.input.customerStage]) === JSON.stringify([c2.before, c2.blocks, c2.timing, c2.brainPhase, c2.customerStage]));
  t("判断の記録が無い番: 段は塊の customerStage・ブレインの段は null", (() => { const x = watchConditionOf(hitRow, null, ps); return x?.brainPhase === null && x?.customerStage === "viewed"; })());
  t("番の時刻が読めない番は null", watchConditionOf(row({ customer_turn_at: "x" }), dec, ps) === null);
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
