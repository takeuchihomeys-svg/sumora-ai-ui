// 実行: npx tsx app/lib/__tests__/adapt-promise.test.ts
// 2026-12-16 作業員W1（統括役の頼み・根本の③）: 物件確認した の言い直し（adapt）が 10/01 に外した探す約束を戻す件（ADAPT_NO_PICKUP_PROMISE 既定 off）
//   文は本番の実物（90日の監査 scripts/audit-adapt-promise.ts の下書き・名前は伏せ済み）と #827 の試験の生成
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { hasPickupPromise, pickupPromiseLines, UNAVAILABLE_TEMPLATE_RE, adaptNoPickupPromiseOn, adaptStaticWithoutPromise, ADAPT_PICKUP_EXAMPLE_LINE, ADAPT_NO_PROMISE_LINE, ADAPT_NO_PROMISE_FORM } from "../adapt-promise";

let pass = 0, fail = 0;
function t(name: string, fn: () => void) { try { fn(); pass++; console.log(`  ok  ${name}`); } catch (e) { fail++; console.log(`  NG  ${name}\n      ${e instanceof Error ? e.message.split("\n")[0] : String(e)}`); } }

const TPL = "YUMAさんお送り頂きました物件3件につきまして募集状況確認させて頂きましたところ、現在募集に出ていないお部屋となっております！！";
t("物差し: 本番の下書きの約束（ピックアップ／探させて頂き…お送り）を拾う", () => {
  for (const l of ["YUMAさんにオススメできるお部屋をピックアップして随時お送りさせて頂きますので、何卒よろしくお願い致します😌！！",
    "引き続き梅田・南森YUMAさんにオススメできるお部屋をピックアップ出来次第お送りさせて頂きます😌！！",
    "YUMAさんのご条件にあったオススメ出来るお部屋探させて頂き新しく新着で募集に出次第お送りさせていただきます！！"]) assert.equal(hasPickupPromise(`${TPL}\n${l}`), true, l);
});
t("物差し: 定型だけ・ご査収・サポート宣言は約束にしない", () => {
  assert.equal(hasPickupPromise(TPL), false);
  assert.equal(hasPickupPromise(`${TPL}\nお手隙の際にご査収ください😌！！`), false);
  assert.equal(hasPickupPromise(`${TPL}\nYUMAさんご満足頂くお部屋が見つかるまで全力でサポートさせて頂きます！！`), false);
  assert.equal(UNAVAILABLE_TEMPLATE_RE.test(TPL), true);
  assert.equal(pickupPromiseLines("").length, 0);
});
t("既定 off（指示は今のまま）", () => {
  assert.equal(adaptNoPickupPromiseOn({}), false);
  const r = adaptStaticWithoutPromise(`前\n${ADAPT_PICKUP_EXAMPLE_LINE}\n後`, "property_check_result", {});
  assert.equal(r.applied, false); assert.ok(r.text.includes(ADAPT_PICKUP_EXAMPLE_LINE));
});
t("on（今の形 drop）: 物件確認した だけ例の行を消す・新しい指示は足さない", () => {
  const ON = { ADAPT_NO_PICKUP_PROMISE: "on" };
  assert.equal(ADAPT_NO_PROMISE_FORM, "drop");
  const d = adaptStaticWithoutPromise(`前\n${ADAPT_PICKUP_EXAMPLE_LINE}\n後`, "property_check_result", ON);
  assert.equal(d.applied, true); assert.equal(d.text, "前\n後");
  const dv = adaptStaticWithoutPromise(`前\n${ADAPT_PICKUP_EXAMPLE_LINE}\n後`, "viewing_invite", ON);
  assert.equal(dv.applied, false);
});
t("on（形 replace・使わない）: 例の行を置き換える", () => {
  const ON = { ADAPT_NO_PICKUP_PROMISE: "on" };
  const r = adaptStaticWithoutPromise(`前\n${ADAPT_PICKUP_EXAMPLE_LINE}\n後`, "property_check_result", ON, "replace");
  assert.equal(r.applied, true); assert.ok(!r.text.includes("満室のご報告の後に")); assert.ok(r.text.includes(ADAPT_NO_PROMISE_LINE));
  const v = adaptStaticWithoutPromise(`前\n${ADAPT_PICKUP_EXAMPLE_LINE}\n後`, "viewing_invite", ON, "replace");
  assert.equal(v.applied, false); assert.ok(v.text.includes(ADAPT_PICKUP_EXAMPLE_LINE));
});
const src = readFileSync("app/api/aix/action/route.ts", "utf8").replace(/\r\n/g, "\n");
t("配線: 言い直しの指示に例の行がそのままある（置き換えの的が外れていない）", () => assert.ok(src.includes(ADAPT_PICKUP_EXAMPLE_LINE)));
t("配線: adapt の呼び出しが置き換えた指示を使い・印を付ける", () => {
  assert.match(src, /const adaptNoPromise = adaptStaticWithoutPromise\(adaptStaticSystem, actionLabel\);\n\s*if \(adaptNoPromise\.applied\) noteWriterMark\("adapt_no_pickup_promise"\);\n\s*const raw = await callClaude\(\n\s*adaptNoPromise\.text,/);
});
t("出口で消さない（文を書き換える物を足していない）", () => assert.doesNotMatch(src, /pickupPromiseLines|hasPickupPromise/));
t("brain-core に行を足さない", () => assert.doesNotMatch(readFileSync("app/lib/brain-core.ts", "utf8"), /ADAPT_NO_PICKUP_PROMISE/));

console.log(`\nadapt-promise: ${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
