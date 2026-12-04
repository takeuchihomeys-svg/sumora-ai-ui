// 2026-12-04 作業員L 2代目（台帳 #664 ① 見つける・PROMISE_KIND_WIDE3 既定 off）
// 実行: npx tsx app/lib/__tests__/promise-kind-wide3.test.ts
// 文は 60日の「その他」の残りの実物の形（伏せた形・名前と数は伏せた）
import assert from "node:assert/strict";
import { promiseWide3KindOf, promiseKindWide3On, promiseKindNameOf, promiseDropKindOf } from "../promise-drop-watch";
import { STAGED_SWITCHES } from "../switch-stage";

let n = 0; const t = (name: string, ok: boolean) => { assert.ok(ok, name); n++; };
const ON = { PROMISE_KIND_WIDE3: "on" };
t("既定 off・名簿に off", !promiseKindWide3On({}) && STAGED_SWITCHES.some((s) => s.name === "PROMISE_KIND_WIDE3" && s.defaultStage.kind === "off"));
// 探す
for (const s of ["までにご入居可能なお部屋も並行して探させていただきます😊!", "〇様がご入居頂けるお部屋見つかるまで探させて頂きます!", "吉田駅・荒本駅周辺全域から探させていただきます!", "洋室0畳以上のお部屋も候補に加えさせていただきます😌!", "のお部屋ご希望でしたらご条件に加えさせていただきます😊!"]) t(`探す: ${s.slice(0, 14)}`, promiseWide3KindOf(s) === "pickup");
// 見積
for (const s of ["最大限割引しました初期費用御見積しお送りさせて頂きます!", "ご入居日での日割家賃を含めた費用御見積させて頂きます!", "初期費用御見積しお送りさせていただきます😌!"]) t(`見積: ${s.slice(0, 14)}`, promiseWide3KindOf(s) === "estimate");
// 足さない
for (const s of ["最大限初期費用割引させて頂きます!", "月曜日に室内写真撮影しお送りさせて頂きます!", "お探しのお部屋がございましたらお知らせください", "見積もりはご用意できかねます", "ご条件に加えてお探しすることも可能です"]) t(`足さない: ${s.slice(0, 14)}`, promiseWide3KindOf(s) === null);
// 配線: off は今まで通り・on で種類が付く（見張りと B1 の網の両方）
const pick = "〇様がご入居頂けるお部屋見つかるまで探させて頂きます!";
t("off: 見張りの網は今まで通り拾わない", promiseDropKindOf(pick, {}) === null);
t("on: 見張りの網（promiseDropKindOf）で探す", promiseDropKindOf(pick, ON) === "pickup");
t("on: 種類の名前（promiseKindNameOf）で見積", promiseKindNameOf("最大限割引しました初期費用御見積しお送りさせて頂きます!", ON) === "estimate");
t("on でも新着の随時は期日の無い約束のまま（拾わない）", promiseDropKindOf("新着で〇〇様達にオススメできるお部屋随時探させて頂きます!", ON) === null);
console.log(`promise-kind-wide3 ok ${n}`);
