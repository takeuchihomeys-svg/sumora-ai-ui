// npx tsx app/lib/__tests__/customer-from-freetext.test.ts
// 2026-12-10 作業員L2: 送る前の自由文から行を作る欄（エリア＋間取りか家賃が揃った時だけ）。お客様の文は 516631e4 の言い方（名前なし）
import assert from "node:assert/strict";
import { freetextCustomerFields, autoCustomerFromFreetextOn } from "../customer-from-freetext";

const KAWA = "お世話になっております。 浪速区、天王寺区エリアで１LDK初期費用ゼロの物件ありますでしょうか？";
const f = freetextCustomerFields([KAWA, "かしこまりました。 宜しくお願い致します！"], {});
assert.ok(f && f.desired_area === "浪速区・天王寺区" && f.floor_plan === "1LDK", JSON.stringify(f));
assert.equal(f!.other_requests, "天王寺区エリアで1LDK初期費用ゼロの物件ありますでしょうか?", "ゼロの節は元の言い方のまま other_requests へ");
assert.equal(f!.preferences, undefined, "ZERO_INITIAL_COST_COND off は preferences を書かない");
const on = freetextCustomerFields([KAWA], { ZERO_INITIAL_COST_COND: "on" });
assert.equal(on!.preferences, "敷金礼金なし（初期費用ゼロ）");
assert.equal(freetextCustomerFields(["1LDKで探してます"], {}), null, "エリアが無い");
assert.equal(freetextCustomerFields(["天王寺区エリアで探してます"], {}), null, "間取りも家賃も無い");
const rent = freetextCustomerFields(["難波周辺で家賃7万以内"], {});
assert.ok(rent && rent.rent_max === 70000 && !rent.other_requests, JSON.stringify(rent));
assert.equal(freetextCustomerFields([], {}), null);
assert.equal(autoCustomerFromFreetextOn({}), false, "既定 off");
assert.equal(freetextCustomerFields(["梅田周辺で1K"], {})!.desired_area, "梅田周辺", "並びでない時は読みのまま");
console.log("customer-from-freetext: ok");
