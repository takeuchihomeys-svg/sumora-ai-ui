// npx tsx app/lib/__tests__/aix-family.test.ts
// 2026-11-22 作業員K2（台帳 #313）: AIX の系統の名前を1か所に（AIX_FAMILY_ONE・既定 off）
// 2026-12-31 作業員W1（台帳 #2149・案 甲）: 家に入らない種類を「家」か「訳つきの名簿」のどちらかに（版 f2）。図録と aix-pickers の種類は全部どちらか一方（穴 0）
import assert from "node:assert/strict";
import { aixFamilyOf, aixFamilyOneOn, aixFamilyPlaceOf, aixFreshKeysOf, aixFamilyGapOf, AIX_FAMILIES, AIX_FAMILY_OUTSIDE, AIX_FAMILY_MOVED, AIX_FAMILY_V } from "../aix-family";
import { aixContentFamily } from "../line-watch-judge";
import { aixFamily as yardFamily } from "../../../scripts/lib/prod-yardstick-db";
import { AIX_CATALOG } from "../aix-catalog";
import { AIX_PICKERS } from "../aix-pickers";
import { AIX_BUTTON_LABELS } from "../aix-taxonomy";

let n = 0;
const t = (name: string, f: () => void) => { f(); n++; console.log("ok", name); };
// 見張りが系統に入れる種類と、名簿の種類（どちらも見張りと同じ答え）。内覧挨拶は f2 から家だけ内覧（下の試験）
const KEYS = ["property_send", "property_recommendation", "property_search", "zenryoku_support", "property_check_result", "acknowledge_check", "guarantor_info", "estimate_sheet", "cost_explain", "cost_breakdown", "viewing_invite", "meeting_place", "phone_call", "condition_hearing", "followup_revive"];
/** 画面にある AIX の種類の全部（図録・ピッカーの表・ボタン名の表） */
const SCREEN_KINDS = [...new Set([
  ...AIX_CATALOG.map((e) => e.aixType),
  ...Object.keys(AIX_PICKERS),
  ...Object.values(AIX_PICKERS).map((s) => s.aixType),
  ...Object.keys(AIX_BUTTON_LABELS),
].filter((k): k is string => typeof k === "string" && !!k))];

t("既定 on（11/29 記録だけ）・=off で止まる", () => { assert.equal(aixFamilyOneOn({}), true); assert.equal(aixFamilyOneOn({ AIX_FAMILY_ONE: "off" }), false); });
t("見張りの系統と同じ答え（見張りが系統に入れる種類・名簿の種類とも）", () => { for (const k of KEYS) assert.equal(aixFamilyOf(k), aixContentFamily(k), k); });
t("物差しだけにあった 申込 を足す・ピッカー付きの鍵も読む", () => { assert.equal(aixFamilyOf("application_push"), "申込"); assert.equal(aixFamilyOf("property_check_result/available"), "確認"); });
t("物差しは off の時は今まで通り（見積・サポート）・on の時は見張りと同じ（費用・物件）", () => {
  const prev = process.env.AIX_FAMILY_ONE;
  process.env.AIX_FAMILY_ONE = "off"; // 11/29 既定 on になった＝=off の時の今までの形
  assert.equal(yardFamily("estimate_sheet"), "見積"); assert.equal(yardFamily("zenryoku_support"), "サポート"); assert.equal(yardFamily(null), "返信");
  process.env.AIX_FAMILY_ONE = "on";
  assert.equal(yardFamily("estimate_sheet"), "費用"); assert.equal(yardFamily("zenryoku_support"), "物件"); assert.equal(yardFamily("guarantor_info"), "確認"); assert.equal(yardFamily(null), "返信");
  assert.equal(yardFamily("greeting_viewing"), "内覧"); assert.equal(yardFamily("condition_hearing"), "condition_hearing"); // f2: 内覧挨拶は内覧・名簿は種類のまま
  if (prev === undefined) delete process.env.AIX_FAMILY_ONE; else process.env.AIX_FAMILY_ONE = prev;
});
t("f2: 内覧挨拶は内覧・電話の後のまとめは電話（ピッカー付きも）。見張りの aixContentFamily は変えない＝内覧挨拶だけ答えが違う", () => {
  assert.equal(aixFamilyOf("greeting_viewing"), "内覧"); assert.equal(aixFamilyOf("greeting_viewing/内覧前"), "内覧"); assert.equal(aixFamilyOf("greeting_viewing/内覧後→申込"), "内覧");
  assert.equal(aixFamilyOf("phone_followup"), "電話");
  assert.equal(aixContentFamily("greeting_viewing"), "greeting_viewing");
  assert.equal(AIX_FAMILY_V, "f2-2026-12-31");
});
t("画面の種類は全部「家か名簿」の一方（穴 0）", () => {
  assert.ok(SCREEN_KINDS.length >= 18, `種類 ${SCREEN_KINDS.length}`);
  const g = aixFamilyGapOf(SCREEN_KINDS);
  assert.equal(g.gap, 0, `穴: ${Object.keys(g.gapKinds).join(",")}`);
  assert.equal(g.empty, 0);
  for (const k of SCREEN_KINDS) {
    const inFam = (AIX_FAMILIES as readonly string[]).includes(aixFamilyOf(k));
    const listed = Object.prototype.hasOwnProperty.call(AIX_FAMILY_OUTSIDE, k);
    assert.ok(inFam !== listed, `${k}: 家 ${inFam}・名簿 ${listed}（どちらか一方だけ）`);
  }
  assert.deepEqual(Object.keys(g.listedKinds).sort(), ["condition_hearing", "followup_revive"]);
});
t("名簿: 訳が空でない・種類のまま返す・家の名と重ならない・移した種類と重ならない・画面にある種類", () => {
  for (const [k, why] of Object.entries(AIX_FAMILY_OUTSIDE)) {
    assert.ok(why.trim().length >= 20, `${k} の訳が短い`);
    assert.equal(aixFamilyOf(k), k); assert.equal(aixFamilyOf(`${k}/x`), k);
    assert.ok(!(AIX_FAMILIES as readonly string[]).includes(k), k);
    assert.ok(!Object.prototype.hasOwnProperty.call(AIX_FAMILY_MOVED, k), k);
    assert.ok(SCREEN_KINDS.includes(k), `${k} は画面に無い`);
    assert.equal(aixFamilyPlaceOf(k), "名簿");
  }
});
t("移した種類: 移した先は6つの家のどれか・aixFamilyOf がその家を返す・画面にある種類", () => {
  for (const [k, to] of Object.entries(AIX_FAMILY_MOVED)) {
    assert.ok((AIX_FAMILIES as readonly string[]).includes(to), `${k}→${to}`);
    assert.equal(aixFamilyOf(k), to); assert.equal(aixFamilyPlaceOf(k), "家");
    assert.ok(SCREEN_KINDS.includes(k), `${k} は画面に無い`);
  }
});
t("置き場: 空は null・家・名簿・穴（作り物の種類）", () => {
  assert.equal(aixFamilyPlaceOf(null), null); assert.equal(aixFamilyPlaceOf(""), null); assert.equal(aixFamilyPlaceOf(" /x"), null);
  assert.equal(aixFamilyPlaceOf("property_send"), "家"); assert.equal(aixFamilyPlaceOf("property_check_result/available"), "家");
  assert.equal(aixFamilyPlaceOf("followup_revive/apply_supplement"), "名簿");
  assert.equal(aixFamilyPlaceOf("made_up_button"), "穴");
});
t("押した AIX の数えの行: 家の行・移した種類だけ種類の行も（毎日の数の名前を切らない）", () => {
  assert.deepEqual(aixFreshKeysOf("greeting_viewing"), ["内覧", "greeting_viewing"]);
  assert.deepEqual(aixFreshKeysOf("greeting_viewing/内覧前"), ["内覧", "greeting_viewing"]);
  assert.deepEqual(aixFreshKeysOf("phone_followup"), ["電話", "phone_followup"]);
  assert.deepEqual(aixFreshKeysOf("property_send"), ["物件"]);
  assert.deepEqual(aixFreshKeysOf("meeting_place"), ["内覧"]);
  assert.deepEqual(aixFreshKeysOf("condition_hearing"), ["condition_hearing"]);
  assert.deepEqual(aixFreshKeysOf(""), [""]);
});
t("家の穴の数: 家・名簿・穴・空を分けて数える（作り物の並び）", () => {
  const g = aixFamilyGapOf(["property_send", "greeting_viewing/内覧前", "condition_hearing", "made_up_button", "", null, "followup_revive/apply_supplement", "made_up_button"]);
  assert.deepEqual({ v: g.v, n: g.n, family: g.family, listed: g.listed, gap: g.gap, empty: g.empty }, { v: AIX_FAMILY_V, n: 8, family: 2, listed: 2, gap: 2, empty: 2 });
  assert.deepEqual(g.gapKinds, { made_up_button: 2 });
  assert.deepEqual(g.listedKinds, { condition_hearing: 1, followup_revive: 1 });
  assert.deepEqual(aixFamilyGapOf([]), { v: AIX_FAMILY_V, n: 0, family: 0, listed: 0, gap: 0, empty: 0, gapKinds: {}, listedKinds: {} });
});
t("壊す試し: 画面に家にも名簿にも無い種類が足されると穴に数える", () => {
  const g = aixFamilyGapOf([...SCREEN_KINDS, "new_button_x"]);
  assert.equal(g.gap, 1); assert.deepEqual(g.gapKinds, { new_button_x: 1 });
});
console.log(`${n} ok`);
