// app/lib/__tests__/check-result-aims.test.ts — #827 c の2 確認の結果の表（AIX_READ_CARD_FIRST_RESULT_AIMS・既定 off）
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CHECK_RESULT_AIMS, CHECK_RESULT_AIMS_1215, CHECK_RESULT_OPEN_QUESTIONS, checkResultAimsFor, checkResultAimsOn } from "../check-result-aims";
import { aixReadCardFirstNote, aixReadCardFirstResultAimsUsed, aixReadCardFirstLiveUsed } from "../aix-brain-read-card";
import { AIX_CATALOG } from "../aix-catalog";
import { SWITCH_WRITER_MARK } from "../../../scripts/lib/writer-marks-table";

let pass = 0, fail = 0;
const t = (name: string, fn: () => void) => { try { fn(); pass++; console.log("  OK  " + name); } catch (e) { fail++; console.log("  NG  " + name + "\n      " + (e as Error).message); } };
const ON = { AIX_READ_CARD_FIRST: "on", AIX_READ_CARD_FIRST_RESULT_AIMS: "on" };

t("既定 off＝表を引かない・札は今のまま", () => {
  assert.equal(checkResultAimsOn({}), false);
  assert.equal(checkResultAimsFor("available", {}), null);
  assert.equal(aixReadCardFirstNote(null, "property_check_result", { AIX_READ_CARD_FIRST: "on" }, { checkPattern: "available" }), "");
});
t("表の行は全部 物件確認した のピッカーの値（下位の値は お部屋止めの 申込可能）・KB id（8字）付き・目的と中期がある", () => {
  const vals = new Set(AIX_CATALOG.filter((c) => c.aixType === "property_check_result" && c.picker).map((c) => c.picker!.value));
  for (const [k, v] of Object.entries({ ...CHECK_RESULT_AIMS, ...CHECK_RESULT_AIMS_1215 })) {
    const [p, sub] = k.split(":");
    assert.ok(vals.has(p), k);
    if (sub) assert.ok(p === "mgmt_room_hold" && (sub === "申込可能" || sub === "申込不可"), k);
    assert.ok(v.kb.length && v.kb.every((id) => /^[0-9a-f]{8}$/.test(id)), k);
    assert.ok(v.turnAim && v.midAim, k);
  }
});
t("決めの中身が表に写っている（推測の語を足していない）", () => {
  assert.match(CHECK_RESULT_AIMS.unavailable.midAim, /良い1件なら物件オススメ・複数なら物件ピックアップ/); // 5cb4bd2f
  assert.match(CHECK_RESULT_AIMS.unavailable.midAim, /都度確認＋引き続きピックアップ/); // 357b2fb6
  assert.match(CHECK_RESULT_AIMS.unavailable.turnAim, /お気に召されたらは付けない/); // f13c2187
  assert.match(CHECK_RESULT_AIMS.alternative.midAim, /申込で押さえる（残り1部屋の時）/); // 857788d6
  assert.match(CHECK_RESULT_AIMS.available.midAim, /乗ってきたら内覧へ/); // 233150cd
  assert.match(CHECK_RESULT_AIMS.mgmt_application_status.midAim, /並行で別の物件も探す/); // ec4d5990
});
t("12/15 の竹内さんの答え4本が表にある（afd42bea・c3506046・73fac451・8891263c）", () => {
  const T = CHECK_RESULT_AIMS_1215;
  assert.deepEqual(T.exclusive.kb, ["afd42bea"]); assert.match(T.exclusive.midAim, /代わりの物件/);
  assert.deepEqual(T["mgmt_room_hold:申込可能"].kb, ["c3506046"]); assert.match(T["mgmt_room_hold:申込可能"].midAim, /お客様の返事を待つ/);
  for (const k of ["mgmt_move_in", "move_in_date"]) { assert.deepEqual(T[k].kb, ["73fac451"]); assert.equal(T[k].midAim, "内覧へ"); }
  for (const k of ["mgmt_pet", "mgmt_equipment", "mgmt_two_person", "mgmt_parking"]) { assert.deepEqual(T[k].kb, ["8891263c"]); assert.match(T[k].midAim, /合えば内覧へ（内覧済みなら申込へ）・合わなければ代わりの物件/); }
  for (const k of ["mgmt_initial_cost", "mgmt_rent_negotiation"]) { assert.deepEqual(T[k].kb, ["8891263c"]); assert.match(T[k].midAim, /下がったら内覧へ（内覧済みなら申込へ）・下がらなければ代わりの物件/); }
});
t("お部屋止め: 申込可能＝返事を待つ（c3506046）・申込不可＝代わりの物件（49e67f6b）・下位の値なしは行なし", () => {
  assert.equal(checkResultAimsFor("mgmt_room_hold", ON, "申込可能"), CHECK_RESULT_AIMS_1215["mgmt_room_hold:申込可能"]);
  assert.deepEqual(checkResultAimsFor("mgmt_room_hold", ON, "申込不可")?.kb, ["49e67f6b"]);
  assert.match(checkResultAimsFor("mgmt_room_hold", ON, "申込不可")!.midAim, /代わりの物件/);
  assert.equal(checkResultAimsFor("mgmt_room_hold", ON, null), null);
  assert.match(aixReadCardFirstNote(null, "property_check_result", ON, { checkPattern: "mgmt_room_hold", checkSub: "申込可能" }), /お客様の返事を待つ/);
  assert.match(aixReadCardFirstNote(null, "property_check_result", ON, { checkPattern: "mgmt_room_hold", checkSub: "申込不可" }), /代わりの物件/);
});
t("条件の確認は種類を問わず同じ向き（7e8d31e9）・条件の確認ではない物は入れない・問いは 0", () => {
  for (const k of ["mgmt_occupant", "nearby_parking", "mgmt_contract_terms", "mgmt_floor_color", "mgmt_lifeline", "mgmt_proxy", "mgmt_guarantor", "mgmt_surroundings"]) {
    const r = checkResultAimsFor(k, ON)!; assert.ok(r, k); assert.ok(r.kb.includes("7e8d31e9"), k);
    assert.match(r.midAim, /合えば内覧へ（内覧済みなら申込へ）・合わなければ代わりの物件/, k);
  }
  for (const k of ["mgmt_company", "mgmt_screening", "interior_photo", "other_room_check", "vacate_date", "room_vacancies", "owner_other"]) assert.equal(checkResultAimsFor(k, ON), null, k);
  assert.equal(CHECK_RESULT_OPEN_QUESTIONS.length, 0);
});
t("on: 記録に目的・中期が無い時は表から札に載る・印は表の側", () => {
  const o = { checkPattern: "unavailable" };
  const c = aixReadCardFirstNote({ main_point: "空き" }, "property_check_result", ON, o);
  assert.match(c, /この番の目的: 募集が無かった結果を伝える/);
  assert.match(c, /次の2〜3番の狙い: 代わりの物件/);
  assert.match(c, /要点: 空き/);
  assert.equal(aixReadCardFirstResultAimsUsed({ main_point: "空き" }, ON, o, c), true);
  assert.equal(aixReadCardFirstLiveUsed({ main_point: "空き" }, ON, o, c), false);
});
t("ピッカーの鍵の形（property_check_result/available）も読む", () => {
  assert.equal(checkResultAimsFor("property_check_result/available", ON), CHECK_RESULT_AIMS.available);
});
t("記録に目的がある時は記録のまま（表は使わない）", () => {
  const c = aixReadCardFirstNote({ turn_aims_after: { turnAim: "記録の目的" } }, "property_check_result", ON, { checkPattern: "available" });
  assert.match(c, /この番の目的: 記録の目的/); assert.doesNotMatch(c, /募集中の結果/);
});
t("古い判断でも表は使う（判断は捨てる・結果は今の番の入力）", () => {
  const c = aixReadCardFirstNote({ main_point: "古い要点", analyzed_msg_ts: "2026-12-15T03:00:00.000Z" }, "property_check_result", ON, { checkPattern: "alternative", lastCustomerAt: "2026-12-15T04:00:00.000Z" });
  assert.match(c, /同じ建物の別の部屋が募集中/); assert.doesNotMatch(c, /古い要点/);
});
t("表に無い結果は今まで通り（網が off なら空）", () => {
  assert.equal(aixReadCardFirstNote(null, "property_check_result", ON, { checkPattern: "mgmt_company" }), "");
});
t("配線: aix/action は check_pattern を渡し・印 aix_card_first_result_aims／表と段の名簿", () => {
  const src = readFileSync("app/api/aix/action/route.ts", "utf8");
  assert.match(src, /checkPattern: typeof check_pattern === "string" \? check_pattern : null, checkSub: typeof body\.room_hold_result === "string" \? body\.room_hold_result : null/);
  assert.match(src, /aixReadCardFirstResultAimsUsed\(aixBrainMeta, process\.env, aixCardFirstOpts, aixReadCardFirst\)\) noteWriterMark\("aix_card_first_result_aims"\)/);
  assert.deepEqual(SWITCH_WRITER_MARK.AIX_READ_CARD_FIRST_RESULT_AIMS, { mark: "aix_card_first_result_aims", path: "aix", ledger: 827 });
  assert.match(readFileSync("app/lib/switch-stage.ts", "utf8"), /\{ name: "AIX_READ_CARD_FIRST_RESULT_AIMS", defaultStage: \{ kind: "off" \} \}/);
  assert.doesNotMatch(readFileSync("app/lib/brain-core.ts", "utf8"), /check-result-aims|AIX_READ_CARD_FIRST_RESULT_AIMS/);
  assert.match(readFileSync("app/lib/check-result-aims.ts", "utf8"), /0 円/);
});

console.log(`\ncheck-result-aims: ${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
