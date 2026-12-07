// 2026-12-04 作業員L 2代目（台帳 #664 ① 見つける・PROMISE_KIND_WIDE3 既定 off）
// 実行: npx tsx app/lib/__tests__/promise-kind-wide3.test.ts
// 文は 60日の「その他」の残りの実物の形（伏せた形・名前と数は伏せた）
import assert from "node:assert/strict";
import { promiseWide3KindOf, promiseKindWide3On, promiseKindNameOf, promiseDropKindOf, promiseFulfilledBy, overduePromisesOf, PICKUP_SEARCHED_RE } from "../promise-drop-watch";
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
// 2026-12-05 作業員L 2代目（q077 の悪化・統括役の決め (A)+(B)）: 済んだ形は拾わない・探した結果の報告で閉じる（文は q077 の実物・名前は伏せた）
t("(B) 探させて頂きました（済んだ形）は拾わない", promiseWide3KindOf("住吉区から中型犬以上飼育可能なお部屋を改めて探させて頂きましたが、現在の募集状況では見つかりませんでした。") === null && promiseWide3KindOf("平野区もご条件に加えさせて頂きました！") === null);
t("(B) 約束の形は今まで通り拾う", promiseWide3KindOf("住吉区もご条件エリアに加え中型犬以上飼育可能なお部屋探させていただきます！！") === "pickup" && promiseWide3KindOf("平野区もご条件に加えさせて頂きます！") === "pickup");
const iso = (h: number) => new Date(Date.parse("2026-09-01T00:00:00Z") + h * 3600_000).toISOString();
const promiseTxt = "かしこまりました！！\n住吉区もご条件エリアに加え中型犬以上飼育可能なお部屋探させていただきます！！";
const report = "〇〇様お待たせ致しました！！\n\n住吉区から中型犬以上飼育可能なお部屋を改めて探させて頂きましたが、現在の募集状況では中型犬の飼育可能なお部屋が見つかりませんでした。\n\n引き続き住吉区もご条件に加え中型犬以上飼育可能なお部屋で次第お送りさせていただきます！！";
const evq = { msgs: [{ sender: "staff", is_aix_generated: false, created_at: iso(0), text: promiseTxt }, { sender: "staff", is_aix_generated: true, created_at: iso(1), text: report }], aix: [], sent: [] } as never;
t("(A) on: 探した結果の報告（q077 は AIX の文）で閉じる", JSON.stringify(promiseFulfilledBy({ at: iso(0), kind: "pickup", text: promiseTxt }, evq, { env: ON })) === JSON.stringify({ by: "aix_text:searched", at: iso(1) }));
t("(A) off: 今まで通り閉じない", promiseFulfilledBy({ at: iso(0), kind: "pickup", text: promiseTxt }, evq, { env: {} }) === null);
t("(A) 約束の文そのもの・前の報告では閉じない", !PICKUP_SEARCHED_RE.test(promiseTxt) && promiseFulfilledBy({ at: iso(2), kind: "pickup", text: promiseTxt }, evq, { env: ON }) === null);
{ const prev = process.env.PROMISE_KIND_WIDE3; process.env.PROMISE_KIND_WIDE3 = "on"; try { const od = overduePromisesOf({ status: null, msgs: (evq as { msgs: unknown[] }).msgs, aix: [], sent: [] } as never, Date.parse(iso(24 * 5))); t("q077 の形: on でも期日超えの約束は 0（前は1）", od.length === 0); } finally { if (prev === undefined) delete process.env.PROMISE_KIND_WIDE3; else process.env.PROMISE_KIND_WIDE3 = prev; } }
console.log(`promise-kind-wide3 ok ${n}`);
