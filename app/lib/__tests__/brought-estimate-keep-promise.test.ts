// npx tsx app/lib/__tests__/brought-estimate-keep-promise.test.ts（決定論・LLM/DB なし）
// 2026-12-12 作業員R2（台帳 #598・BROUGHT_ESTIMATE_KEEP_PROMISE 既定 off・竹内さんの決め 0f475703・9de893ed）
import assert from "node:assert/strict";
import { narrowPromiseOrNow, resolvePromiseOrNow, isBroughtEstimatePromiseSource, broughtEstimateKeepPromiseOn } from "../two-choice";
import { STAGED_SWITCHES } from "../switch-stage";

let n = 0; const ok = (c: unknown, m: string) => { assert.ok(c, m); n++; };
const BROUGHT = "rule:two_stage_promise(brought_estimate)";
// 本番の番 21317（12/08・持ち込みの SUUMO の画面＋「この物件だとお見積もりどうなりますでしょうか」）と同じ形の2択
const p = resolvePromiseOrNow({ finalAix: null, twoStageKind: "estimate", decisionSource: BROUGHT, customerText: "何度もすみません💦\nこの物件だとお見積もりどうなりますでしょうか？💦", firstContact: false, postApply: false, alreadyTwo: false, nowSide: true });
ok(p && p.kind === "estimate" && p.side === "promise", "持ち込みの見積の約束は2択の見積の約束の側");

// 1. 出どころの見分け
ok(isBroughtEstimatePromiseSource(BROUGHT), "brought_estimate");
ok(isBroughtEstimatePromiseSource(`${BROUGHT}+something`), "後ろに続く");
ok(!isBroughtEstimatePromiseSource("rule:two_stage_promise(estimate)"), "こちらが送った物件の見積の約束は別");
ok(!isBroughtEstimatePromiseSource("rule:two_stage_promise(brought_both)"), "空きも聞いた持ち込みは別（確認の2択）");
ok(!isBroughtEstimatePromiseSource("llm") && !isBroughtEstimatePromiseSource(null), "LLM・無し");

// 2. off（既定）は今まで通り見積書で決め切る
ok(!broughtEstimateKeepPromiseOn({}), "既定 off");
const off = narrowPromiseOrNow(p!, false, { decisionSource: BROUGHT, broughtEstimateKeep: false });
ok(!off.keep && off.decide === "aix_estimate", "off: AIX【見積書送る】で決め切る（今まで通り）");
ok(!broughtEstimateKeepPromiseOn({ BROUGHT_ESTIMATE_KEEP_PROMISE: "off" }) && broughtEstimateKeepPromiseOn({ BROUGHT_ESTIMATE_KEEP_PROMISE: "on" }), "env で on");

// 3. on: 持ち込みの見積の約束は約束のまま
const on = narrowPromiseOrNow(p!, false, { decisionSource: BROUGHT, broughtEstimateKeep: true });
ok(!on.keep && on.decide === "keep_final", "on: 約束のまま（募集状況の確認と見積の約束）");
// on でも変えない番（2026-12-27 作業員W1・#1491: こちらが送った物件・LLM の見積の約束は ESTIMATE_PROMISE_FIRST=off の道で見る。既定 all では約束のまま＝estimate-promise-first.test）
ok((() => { const v = narrowPromiseOrNow(p!, false, { decisionSource: "rule:two_stage_promise(estimate)", broughtEstimateKeep: true, estimatePromiseFirst: false }); return !v.keep && v.decide === "aix_estimate"; })(), "on: 見積の後の費用の質問（9758）は今まで通り見積書");
ok((() => { const v = narrowPromiseOrNow(p!, false, { decisionSource: "llm", broughtEstimateKeep: true, estimatePromiseFirst: false }); return !v.keep && v.decide === "aix_estimate"; })(), "on: 出どころが LLM の見積の約束は今まで通り");
const now = resolvePromiseOrNow({ finalAix: "estimate_sheet", twoStageKind: null, decisionSource: BROUGHT, customerText: "この物件の初期費用いくらですか？", firstContact: false, postApply: false, alreadyTwo: false, nowSide: true });
ok(now && (() => { const v = narrowPromiseOrNow(now, false, { decisionSource: BROUGHT, broughtEstimateKeep: true }); return !v.keep && v.decide === "keep_final"; })(), "on: その場の側（ブレインが見積書）は今まで通り keep_final（AIX のまま）");
const chk = resolvePromiseOrNow({ finalAix: null, twoStageKind: "check", decisionSource: "rule:two_stage_promise(brought_both)", customerText: "[画像] 【物件の画面（ポータル）】 空きありますか？", firstContact: false, postApply: false, alreadyTwo: false, nowSide: true });
ok(chk && narrowPromiseOrNow(chk, false, { decisionSource: "rule:two_stage_promise(brought_both)", broughtEstimateKeep: true, checkPromise: false }).keep === true, "on: 確認の2択（持ち込みの空き）は今まで通り残す");

// 4. 段の名簿
ok(STAGED_SWITCHES.find((x) => x.name === "BROUGHT_ESTIMATE_KEEP_PROMISE")?.defaultStage.kind === "off", "段の名簿・既定 off");

console.log(`brought-estimate-keep-promise: ${n} passed`);
