// scripts/lib/__tests__/apply-stage-audit.test.ts — 申込へ！の先走りの上限の案と、節目の後に段が戻る番の下限の案の数え（台帳 #1733 E・2026-12-25 作業員W1）の試験（合成の値だけ・DB/LLM なし）
// 実行: npx tsx scripts/lib/__tests__/apply-stage-audit.test.ts（リポジトリの根から）
// 見る物: 申込へ！の番の選び方とスタッフの手の分け（合う／早い／押さない・72時間の境・その番の押した分を後に入れない）・前に押した印（番より前だけ）・
//   地図から拾う申込へ！の所（駅の次・腕・別の次・分かれ道）と、分かれ道が駅の次に代わる決まり・上限の案4つの止め方と数え（和が番の数に合う）・
//   下限の1行の作り方（72時間の境・一番高い節目・同じ段は新しい方・節目の後の手の種類）が aix-miss-layer の H3 stage_behind と同じ線か・
//   その番の手の分け・下限の案3つの数え・お客様の文の窓・名前が本番（AIX の表・段の並び・地図）に実在するか・夜の台本の形
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  writerOf, stageIdx, parseAr, turnPressesOf, applyRowOf, mapPushOf, mapAllowsPush, MAP_PUSH, CAPS, tallyCaps, featureKeyOf,
  floorRowOf, actClassOf, FLOORS, tallyFloors, turnCustomerText, APPLY_AIX, RESEARCH_AIX, ACT_STAGE, PUSH_CLASSES, BETWEENS, ACT_CLASSES, WRITERS,
  type WatchApplyRow, type DecisionMarks, type Press, type ApplyRow, type FloorRow,
} from "../apply-stage-audit";
import { aixMissLayerOf, STAGE_ORDER, MILESTONE_STAGE } from "../../../app/lib/aix-miss-layer";
import { ROUTE_NODES, ROUTE_BRANCHES, MAIN_ROUTE } from "../../../app/lib/apply-route-map";
import { AIX_BUTTON_LABELS } from "../../../app/lib/aix-taxonomy";

let pass = 0, fail = 0;
const t = (name: string, cond: boolean, info?: unknown) => { if (cond) pass++; else { fail++; console.log(`  ✗ ${name}${info === undefined ? "" : ` ${JSON.stringify(info).slice(0, 300)}`}`); } };
const ROOT = join(__dirname, "..", "..", "..");
const src = (p: string) => readFileSync(join(ROOT, p), "utf8");
const H = 3_600_000;
const T = Date.parse("2026-12-20T03:00:00Z");
const iso = (ms: number) => new Date(ms).toISOString();
const row = (o: Partial<WatchApplyRow> = {}): WatchApplyRow => ({
  id: "w1", conversation_id: "abcdef12-0000-0000-0000-000000000000", customer_turn_at: iso(T), customer_last_at: iso(T + 60_000),
  staff_aix: [], vd_staff_aix: null, decision_id: "d1", aix_verdict: "not_pressed", brain_aix: APPLY_AIX, writer: "employee", bcs: null, ...o,
});
const dm = (o: Partial<DecisionMarks> = {}): DecisionMarks => ({ cp: "applying", sg: "proposing", ar: null, ...o });
const pr = (key: string, h: number): Press => ({ key, t: T + h * H });

// ── 小さな部品
t("書き手: takeuchi→竹内さん・employee→従業員・無し→不明", writerOf("takeuchi") === "竹内さん" && writerOf("employee") === "従業員" && writerOf(null) === "不明" && writerOf("x") === "不明");
t("段の位置: 並びの中・外・空", stageIdx("estimate_sent") === STAGE_ORDER.indexOf("estimate_sent") && stageIdx("dropped") === -1 && stageIdx(null) === -1 && stageIdx("") === -1);
t("駅の記録: 駅|分かれ道|中の段|版 → 駅と分かれ道・空は null",
  JSON.stringify(parseAr("estimate|competing_estimate|x|v1")) === JSON.stringify({ node: "estimate", branch: "competing_estimate" })
  && JSON.stringify(parseAr("viewed||sub|v1")) === JSON.stringify({ node: "viewed", branch: null })
  && JSON.stringify(parseAr(null)) === JSON.stringify({ node: null, branch: null }) && JSON.stringify(parseAr("  ")) === JSON.stringify({ node: null, branch: null }));
{
  const a = turnPressesOf({ staff_aix: [{ at: iso(T + 5 * 60_000), aix_type: "estimate_sheet" }], vd_staff_aix: ["application_push"] });
  const b = turnPressesOf({ staff_aix: [{ at: iso(T + 5 * 60_000), aix_type: "estimate_sheet" }, { aix_type: " " }], vd_staff_aix: null });
  t("その番に押した AIX: 判定の鍵（verdict_detail.staff_aix）が先・無ければ押した記録の種類・時刻は押した記録から", a.nowKeys.join() === "application_push" && a.nowMs.length === 1 && b.nowKeys.join() === "estimate_sheet", { a, b });
  t("その番に押した AIX: 形の崩れた値でも落ちない", turnPressesOf({ staff_aix: "x", vd_staff_aix: [null, 3, "meeting_place"] }).nowKeys.join() === "meeting_place");
}

// ── (i) 申込へ！の番
t("申込へ！の番でない（ブレインもスタッフも申込へ！でない）は null", applyRowOf(row({ brain_aix: "estimate_sheet" }), dm(), [], null) === null);
t("番の時刻が読めない番は null", applyRowOf(row({ customer_turn_at: "x" }), dm(), [], null) === null);
{
  const same = applyRowOf(row({ aix_verdict: "same", staff_aix: [{ at: iso(T + 300_000), aix_type: APPLY_AIX }] }), dm(), [pr(APPLY_AIX, 300_000 / H)], true)!;
  t("合う: ブレインもスタッフもその番に申込へ！", same.pushClass === "合う" && same.brainPush && same.staffPushNow && same.writer === "従業員" && same.conv === "abcdef12", same);
  const byText = applyRowOf(row({ aix_verdict: "by_text" }), dm(), [], null)!;
  t("合う: 見張りが文で同じと見た（by_text）", byText.pushClass === "合う" && !byText.staffPushNow);
  const early = applyRowOf(row(), dm(), [pr(APPLY_AIX, 10)], null)!;
  t("早い: その番は押さず72時間の中で申込へ！", early.pushClass === "早い");
  t("72時間ちょうどは早い・越えたら押さない", applyRowOf(row(), dm(), [pr(APPLY_AIX, 72)], null)!.pushClass === "早い" && applyRowOf(row(), dm(), [pr(APPLY_AIX, 72.1)], null)!.pushClass === "押さない");
  const nowOther = applyRowOf(row({ aix_verdict: "other", staff_aix: [{ at: iso(T + 300_000), aix_type: "estimate_sheet" }], vd_staff_aix: ["estimate_sheet"] }), dm(), [pr("estimate_sheet", 300_000 / H), pr(APPLY_AIX, 30)], null)!;
  t("その番の押した分は後に入れない・後の申込へ！は早い", nowOther.pushClass === "早い" && !nowOther.staffPushNow, nowOther);
  const before = applyRowOf(row(), dm(), [pr("estimate_sheet", -30), pr("meeting_place", -2), pr(APPLY_AIX, -100), pr("viewing_invite", 5)], null)!;
  t("前に押した印は番より前だけ（後の内覧日調整は数えない）", before.estimateBefore && before.viewingBefore && before.pushBefore && before.pushClass === "押さない", before);
  const late = applyRowOf(row(), dm(), [pr("viewing_invite", 5), pr("estimate_sheet", 1)], null)!;
  t("前に押した印: 後の見積書・内覧日調整は数えない", !late.estimateBefore && !late.viewingBefore && !late.pushBefore);
  const staffOnly = applyRowOf(row({ brain_aix: "estimate_sheet", aix_verdict: "other", vd_staff_aix: [APPLY_AIX], writer: "takeuchi" }), dm({ sg: "estimate_sent" }), [], false)!;
  t("スタッフだけ申込へ！: ブレインは別・その番に押した＝合う", !!staffOnly && !staffOnly.brainPush && staffOnly.staffPushNow && staffOnly.pushClass === "合う" && staffOnly.writer === "竹内さん");
  const fb = applyRowOf(row({ bcs: "viewed" }), dm({ sg: null, ar: "viewed||x|v1" }), [], null)!;
  t("段は digest.sg が無ければ入力の塊の段・駅と分かれ道は digest.ar から", fb.sg === "viewed" && fb.node === "viewed" && fb.branch === null && fb.cp === "applying");
  const noDec = applyRowOf(row({ bcs: null }), null, [], null)!;
  t("判断の記録が無い番も落ちない（段・駅は null）", noDec.sg === null && noDec.node === null && noDec.cp === null);
}

// ── 地図から拾う申込へ！の所
{
  const fake = mapPushOf(
    { a: { id: "a", next: { aix: [APPLY_AIX] } }, b: { id: "b", next: { aix: [] }, arms: [{ step: { aix: [] } }, { step: { aix: [APPLY_AIX] } }] },
      c: { id: "c", next: { aix: ["estimate_sheet"] }, altNext: { aix: [APPLY_AIX] } }, d: { id: "d", next: { aix: ["viewing_invite"] } } },
    { x: { id: "x", next: { aix: [APPLY_AIX, "property_recommendation"] } }, y: { id: "y", next: { aix: [] } } });
  t("作った地図: 駅の次・腕の一手は nodes・別の次だけは altNodes・分かれ道の次は branches・無い所は入れない",
    fake.nodes.join() === "a,b" && fake.altNodes.join() === "c" && fake.branches.join() === "x", fake);
  t("本番の地図: 内覧後と申込準備の駅は申込へ！を次に持つ", MAP_PUSH.nodes.includes("viewed") && MAP_PUSH.nodes.includes("apply_prep"), MAP_PUSH);
  t("本番の地図: 申込の意思の時の別の次は 提案中・興味・見積 の駅（竹内さんの成約の記録から・変わったら数えの読みを直す）", MAP_PUSH.altNodes.join() === "proposing,interested,estimate", MAP_PUSH.altNodes);
  t("本番の地図: 内覧に来られない・番手の分かれ道は申込へ！を次に持つ", MAP_PUSH.branches.includes("cannot_come_soon") && MAP_PUSH.branches.includes("rank_offered"), MAP_PUSH.branches);
  t("本番の地図: 拾った駅はどれも地図の駅・分かれ道はどれも地図の分かれ道",
    [...MAP_PUSH.nodes, ...MAP_PUSH.altNodes].every((n) => n in ROUTE_NODES) && MAP_PUSH.branches.every((b) => b in ROUTE_BRANCHES) && MAP_PUSH.altNodes.every((n) => (MAIN_ROUTE as readonly string[]).includes(n)));
  t("許すか: 駅の記録が無い→null", mapAllowsPush(null, null, true) === null);
  t("許すか: 申込へ！の分かれ道→許す・ほかの分かれ道は駅が内覧後でも許さない（分かれ道の次が駅の次に代わる）",
    mapAllowsPush("estimate", "cannot_come_soon", null) === true && mapAllowsPush("viewed", "competing_estimate", true) === false);
  t("許すか: 内覧後の駅→許す・見積の駅は申込の意思しだい（読めない→null）・条件ヒアリングの駅→許さない",
    mapAllowsPush("viewed", null, null) === true && mapAllowsPush("estimate", null, true) === true && mapAllowsPush("estimate", null, false) === false
    && mapAllowsPush("estimate", null, null) === null && mapAllowsPush("hearing", null, true) === false);
  t("許すか: 作った地図を渡せる", mapAllowsPush("c", null, true, fake) === true && mapAllowsPush("viewed", null, true, fake) === false);
}

// ── 上限の案
{
  const base: ApplyRow = { conv: "c", at: T, writer: "従業員", brainPush: true, staffPushNow: false, pushClass: "押さない", sg: "proposing", cp: "applying", node: "proposing", branch: null,
    estimateBefore: false, viewingBefore: false, pushBefore: false, intent: false };
  const cap = (id: string) => CAPS.find((c) => c.id === id)!;
  t("案の名簿: U1・U2・U3・M", CAPS.map((c) => c.id).join() === "U1,U2,U3,M");
  t("U1: 見積の前で見積書なし→止める・見積書を押した後／段が見積済から先→止めない・段が読めない／見送り→分からない",
    cap("U1").blocks(base) === true && cap("U1").blocks({ ...base, estimateBefore: true }) === false && cap("U1").blocks({ ...base, sg: "estimate_sent" }) === false
    && cap("U1").blocks({ ...base, sg: null }) === null && cap("U1").blocks({ ...base, sg: "dropped" }) === null);
  t("U2: 内覧予定より手前で内覧の AIX なし→止める・内覧の AIX あり／内覧後→止めない",
    cap("U2").blocks({ ...base, sg: "estimate_sent" }) === true && cap("U2").blocks({ ...base, sg: "estimate_sent", viewingBefore: true }) === false && cap("U2").blocks({ ...base, sg: "viewed" }) === false);
  t("U3: U2 で止める番でも見積書の後・申込の意思なら残す・意思が読めない→分からない・U2 で止めない番は止めない",
    cap("U3").blocks({ ...base, estimateBefore: true }) === false && cap("U3").blocks({ ...base, intent: true }) === false && cap("U3").blocks(base) === true
    && cap("U3").blocks({ ...base, intent: null }) === null && cap("U3").blocks({ ...base, sg: "viewed" }) === false && cap("U3").blocks({ ...base, sg: null }) === null);
  t("M: 提案中の駅は申込の意思しだい・条件ヒアリングの駅は止める・駅の記録なし→分からない",
    cap("M").blocks(base) === true && cap("M").blocks({ ...base, intent: true }) === false && cap("M").blocks({ ...base, node: "hearing", intent: true }) === true && cap("M").blocks({ ...base, node: null }) === null);

  const rows: ApplyRow[] = [
    { ...base },                                                    // U1 止める・押さない → 直る
    { ...base, pushClass: "早い" },                                  // 早い
    { ...base, pushClass: "合う", staffPushNow: true },             // 壊す
    { ...base, sg: "viewed" },                                      // 止めない
    { ...base, sg: null },                                          // 分からない
    { ...base, brainPush: false, staffPushNow: true, pushClass: "合う" }, // スタッフだけ・U1 はここを禁じる → 食い違い
    { ...base, brainPush: false, staffPushNow: true, pushClass: "合う", sg: "viewed" }, // スタッフだけ・禁じない
    { ...base, writer: "竹内さん" },                                 // 竹内さんの直る
  ];
  const tc = tallyCaps(rows);
  const u1e = tc.get("U1")!.get("従業員")!, u1t = tc.get("U1")!.get("竹内さん")!;
  t("数え U1 従業員: 直る1・早い1・壊す1・止めない1・分からない1・スタッフだけ2（食い違い1）",
    u1e.直る === 1 && u1e.早い === 1 && u1e.壊す === 1 && u1e.止めない === 1 && u1e.分からない === 1 && u1e.スタッフだけ === 2 && u1e.食い違い === 1, u1e);
  t("数え: 書き手を分ける（竹内さんの直る1）", u1t.直る === 1 && u1t.壊す === 0 && tc.get("U1")!.get("不明")!.直る === 0);
  let sums = true;
  for (const c of CAPS) for (const w of WRITERS) {
    const cell = tc.get(c.id)!.get(w)!;
    const brain = rows.filter((r) => r.writer === w && r.brainPush).length, staff = rows.filter((r) => r.writer === w && !r.brainPush).length;
    if (cell.直る + cell.早い + cell.壊す + cell.止めない + cell.分からない !== brain || cell.スタッフだけ !== staff || cell.食い違い > cell.スタッフだけ) sums = false;
  }
  t("数えの和: どの案・書き手でも ブレインが申込へ！の番の数＝直る＋早い＋壊す＋止めない＋分からない・食い違い≦スタッフだけ", sums);
  t("組の札", featureKeyOf({ estimateBefore: true, viewingBefore: false, intent: null }) === "見積済・内覧の AIX なし・意思?" && featureKeyOf({ estimateBefore: false, viewingBefore: true, intent: true }) === "見積なし・内覧の AIX あり・意思あり");
}

// ── (ii) 節目の後に段が戻る番
{
  const f = (presses: Press[], o: Partial<WatchApplyRow> = {}, sg: string | null = "interested") => floorRowOf(row({ aix_verdict: "not_pressed", brain_aix: "property_check_result", ...o }), dm({ sg }), presses);
  const a = f([pr("meeting_place", -10)])!;
  t("下限の1行: 待ち合わせを10時間前・段は興味→節目 待ち合わせ・下限 内覧予定・間の手なし・返信だけ・外れ",
    !!a && a.milestone === "meeting_place" && a.need === "viewing_scheduled" && a.sg === "interested" && a.between === "AIX なし" && a.act === "返信だけ" && a.agree === false, a);
  t("72時間ちょうどは数える・越えたら null", !!f([pr("meeting_place", -72)]) && f([pr("meeting_place", -72.1)]) === null);
  t("段が節目から先・同じなら null・段が読めないなら null", f([pr("estimate_sheet", -5)], {}, "estimate_sent") === null && f([pr("estimate_sheet", -5)], {}, "viewed") === null && f([pr("estimate_sheet", -5)], {}, null) === null && f([pr("estimate_sheet", -5)], {}, "dropped") === null);
  t("節目の後に物件を送った／確認の報告／ほかの AIX", f([pr("meeting_place", -10), pr("property_send", -3)])!.between === "物件を送った"
    && f([pr("meeting_place", -10), pr("property_check_result", -3)])!.between === "確認の報告" && f([pr("meeting_place", -10), pr("cost_breakdown", -3)])!.between === "その他の AIX"
    && f([pr("meeting_place", -10), pr("property_check_result", -3), pr("property_recommendation", -2)])!.between === "物件を送った");
  t("節目より前に押した物は節目の後に入れない", f([pr("property_send", -20), pr("meeting_place", -10)])!.between === "AIX なし");
  const hi = f([pr("meeting_place", -40), pr("estimate_sheet", -5)])!;
  t("節目が2つ: 一番高い段（待ち合わせ）を下限に・その後の見積書は節目の後のほかの AIX", hi.milestone === "meeting_place" && hi.need === "viewing_scheduled" && hi.between === "その他の AIX", hi);
  const two = f([pr("viewing_invite", -40), pr("property_send", -30), pr("viewing_invite", -5)])!;
  t("同じ段の節目が2つ: 新しい方から後を見る（その前の送付は入れない）", two.need === "viewing_arranging" && two.between === "AIX なし", two);
  t("番の後に押した節目は数えない", f([pr("meeting_place", 1)]) === null);
  t("見張りの AIX の判定: same／by_text→合う・判定なし→null", f([pr("meeting_place", -10)], { aix_verdict: "same" })!.agree === true && f([pr("meeting_place", -10)], { aix_verdict: "by_text" })!.agree === true && f([pr("meeting_place", -10)], { aix_verdict: null })!.agree === null);
  t("その番の手: 返信だけ／節目の段から先＝先の手／探し直し／間の手・先の手が一番前",
    actClassOf([], 5) === "返信だけ" && actClassOf(["meeting_place"], stageIdx("viewing_arranging")) === "先の手" && actClassOf(["greeting_viewing"], stageIdx("viewing_scheduled")) === "先の手"
    && actClassOf(["property_send"], stageIdx("viewing_scheduled")) === "探し直しの手" && actClassOf(["property_check_result"], stageIdx("viewing_scheduled")) === "間の手"
    && actClassOf(["property_send", "meeting_place"], stageIdx("viewing_scheduled")) === "先の手" && actClassOf(["estimate_sheet"], stageIdx("viewing_scheduled")) === "間の手");
  t("その番の手は押した記録から（f の行）", f([pr("meeting_place", -10)], { vd_staff_aix: ["meeting_place"] })!.act === "先の手" && f([pr("meeting_place", -10)], { vd_staff_aix: ["property_recommendation"] })!.act === "探し直しの手");
  t("後72時間の最初の AIX の手: 内覧挨拶→先の手・物件オススメ→探し直し・無し→なし・72時間を越えたら なし",
    f([pr("meeting_place", -10), pr("greeting_viewing", 20), pr("property_send", 30)])!.next72 === "先の手" && f([pr("meeting_place", -10), pr("property_recommendation", 5), pr("greeting_viewing", 20)])!.next72 === "探し直しの手"
    && a.next72 === "なし" && f([pr("meeting_place", -10), pr("greeting_viewing", 72.5)])!.next72 === "なし");
  t("後72時間の最初の AIX: その番に押した分は入れない", f([pr("meeting_place", -10), pr("property_send", 0.1), pr("greeting_viewing", 3)], { staff_aix: [{ at: iso(T + 0.1 * H), aix_type: "property_send" }] })!.next72 === "先の手");

  // aix-miss-layer の H3 stage_behind と同じ線か（節目・段・時間を総当たり）
  const milestones = Object.keys(MILESTONE_STAGE);
  let same = true, hits = 0, cases = 0; const diffs: unknown[] = [];
  for (const m of milestones) for (const sg of [...STAGE_ORDER, "dropped"]) for (const h of [1, 72, 72.5, 200]) {
    const mine = floorRowOf(row(), dm({ sg }), [pr(m, -h)]) != null;
    const mark = aixMissLayerOf({ kind: "not_pressed", brainAix: "property_check_result", staffAix: [], before: [{ act: `aix:${m}`, h }], after: [], customerStage: sg });
    const h3 = mark.hits.some((x) => x.layer === "H3" && x.sub === "stage_behind");
    if (mine !== h3) { same = false; diffs.push({ m, sg, h, mine, h3 }); }
    cases++; if (mine) hits++;
  }
  t("H3 stage_behind と同じ線（節目4×段12×時間4）", same, diffs.slice(0, 3));
  t("総当たりは空でない（当たる組と当たらない組の両方がある）", hits > 0 && hits < cases, { hits, cases });

  const fr = (o: Partial<FloorRow>): FloorRow => ({ conv: "c", at: T, writer: "従業員", agree: false, milestone: "meeting_place", need: "viewing_scheduled", sg: "interested", between: "AIX なし", act: "先の手", next72: "なし", ...o });
  const rows: FloorRow[] = [fr({}), fr({ agree: true }), fr({ agree: null, act: "返信だけ" }), fr({ between: "物件を送った", act: "探し直しの手" }), fr({ between: "確認の報告", act: "間の手" }), fr({ writer: "竹内さん", agree: true })];
  const tf = tallyFloors(rows);
  const e1 = tf.get("F1")!.get("従業員")!, e2 = tf.get("F2")!.get("従業員")!, e3 = tf.get("F3")!.get("従業員")!;
  t("案の名簿: F1・F2・F3", FLOORS.map((x) => x.id).join() === "F1,F2,F3");
  t("F1 は全部上げる: 先の手 外れ1・合う1／返信だけ 判定なし1／探し直し 外れ1／間の手 外れ1", e1.先の手.外れ === 1 && e1.先の手.合う === 1 && e1.返信だけ.判定なし === 1 && e1.探し直しの手.外れ === 1 && e1.間の手.外れ === 1 && e1.上げない === 0, e1);
  t("F2 は物件を送った後を上げない・F3 は確認の報告の後も上げない", e2.上げない === 1 && e2.探し直しの手.外れ === 0 && e2.間の手.外れ === 1 && e3.上げない === 2 && e3.間の手.外れ === 0, { e2, e3 });
  t("書き手を分ける", tf.get("F1")!.get("竹内さん")!.先の手.合う === 1 && tf.get("F1")!.get("従業員")!.先の手.合う === 1);
  let fsum = true;
  for (const x of FLOORS) for (const w of WRITERS) {
    const c = tf.get(x.id)!.get(w)!;
    const n = ACT_CLASSES.reduce((s, k) => s + c[k].合う + c[k].外れ + c[k].判定なし, 0) + c.上げない;
    if (n !== rows.filter((r) => r.writer === w).length) fsum = false;
  }
  t("数えの和: どの案・書き手でも 上げた番＋上げない＝その書き手の番", fsum);
}

// ── お客様の文の窓
{
  const msgs = [
    { sender: "customer", text: "前の番", created_at: iso(T - 60_000) },
    { sender: "customer", text: "一通目", created_at: iso(T) },
    { sender: "staff", text: "スタッフ", created_at: iso(T + 30_000) },
    { sender: "customer", text: "二通目", created_at: iso(T + 60_000) },
    { sender: "customer", text: "  ", created_at: iso(T + 60_500) },
    { sender: "customer", text: "後の番", created_at: iso(T + 5 * 60_000) },
  ];
  t("番の初めから最後の通まで・お客様だけ・空は外す", turnCustomerText(msgs, iso(T), iso(T + 60_000)) === "一通目\n二通目");
  t("最後の通が無い→番の初めの通だけ・1通も無い→null・時刻が読めない→null",
    turnCustomerText(msgs, iso(T), null) === "一通目" && turnCustomerText(msgs, iso(T + 2 * 60_000), iso(T + 3 * 60_000)) === null && turnCustomerText(msgs, "x", null) === null);
}

// ── 名前が本番に実在するか（変わったら止まる）
t("申込へ！・探し直し・段の手の AIX は AIX の表にある", [APPLY_AIX, ...RESEARCH_AIX, ...Object.keys(ACT_STAGE)].every((k) => typeof AIX_BUTTON_LABELS[k] === "string"), [APPLY_AIX, ...RESEARCH_AIX, ...Object.keys(ACT_STAGE)].filter((k) => !AIX_BUTTON_LABELS[k]));
t("段の手の段は段の並びにある・上限の線（見積済・内覧予定）も並びにある", Object.values(ACT_STAGE).every((s) => stageIdx(s) >= 0) && stageIdx("estimate_sent") >= 0 && stageIdx("viewing_scheduled") > stageIdx("estimate_sent"));
t("名簿", PUSH_CLASSES.join() === "合う,早い,押さない" && BETWEENS.length === 4 && ACT_CLASSES.join() === "先の手,探し直しの手,間の手,返信だけ" && WRITERS.join() === "竹内さん,従業員,不明");

// ── 夜の台本の形
{
  const s = src("scripts/audit-apply-stage.ts");
  t("台本: 昼（JST 8〜22時）は読まない・--force-day で外す", /h >= 8 && h < 22/.test(s) && s.includes("--force-day"));
  t("台本: 判断の記録は digest の cp・sg・ar だけを道で読む（digest をまるごと読まない）", s.includes("cp:digest->>cp, sg:digest->>sg, ar:digest->>ar") && !/select\("[^"]*\bdigest\b,/.test(s) && !/select\("[^"]*\bdigest"\)/.test(s));
  t("台本: お客様の文はお客様の通だけを番の窓で読み、申込の意思の真偽にする（読めない番は null）", s.includes('.eq("sender", "customer")')
    && s.includes("const txt = turnCustomerText(msgsOf.get(r.conversation_id) ?? [], r.customer_turn_at, r.customer_last_at);") && s.includes("const intent = txt == null ? null : isApplyIntentTurn(txt);"));
  t("台本: 本文は読み終えたら手放す（申込の意思の真偽だけ残す）", s.includes("msgsOf.clear();"));
  t("台本: 見張りの判定のある番だけ・na を外す・YUMA を外す", s.includes('.not("verdict", "is", null).neq("verdict", "na")') && s.includes("YUMA_CONV"));
  t("台本: 上限と下限の1行は純関数で作り、数えは純関数で", ["applyRowOf(", "floorRowOf(", "tallyCaps(", "tallyFloors("].every((k) => s.includes(k)));
  t("台本: 読みが落ちたら止める（止めた: で終わりの番号 1）", s.includes("止めた: ") && s.includes("process.exit(1)"));
  const logs = s.split(/\r?\n/).filter((l) => /console\.(log|error)\(/.test(l));
  const BAD = /\.text\b|\.name\b|property_name|building_key|customer_name|room_no|\bdigest\.(st|lp|mm)\b/;
  t("台本: 出す行に本文・物件名・お客様の名前を入れない", logs.length > 5 && logs.every((l) => !BAD.test(l)), logs.filter((l) => BAD.test(l)).map((l) => l.trim().slice(0, 80)));
  t("台本: DB に書かない（insert・upsert・update・delete が無い）", !/\.(insert|upsert|update|delete)\(/.test(s));
}

console.log(`apply-stage-audit: ${pass} pass / ${fail} fail`);
process.exit(fail ? 1 : 0);
