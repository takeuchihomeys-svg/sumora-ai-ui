// 実行: npx tsx scripts/lib/__tests__/relation-subdivide.test.ts（#878 関係の地図の②細分化・④つなぎの案）
import assert from "node:assert/strict";
import { relationAxesOf, RELATION_LINKS } from "../../relation-subdivide";
import { CONDUCTOR_DUTY } from "../conductor-duty";
import { LINKAGE_MAP } from "../../../app/lib/linkage-map";

assert.deepEqual(relationAxesOf("ご返答まだでしょうか？初期費用はいくらですか"), { chase: "催促あり", deep: "費用" });
assert.deepEqual(relationAxesOf("ありがとうございます"), { chase: "なし", deep: "なし" });
// つなぎの表: 土台は受け持ち表に・統括の先は連携の地図にある名前だけ
const duty = new Set(CONDUCTOR_DUTY.map((d) => d.id)), link = new Set(LINKAGE_MAP.map((r) => r.id));
for (const l of RELATION_LINKS) {
  assert.ok(duty.has(l.foundation), l.foundation);
  assert.ok(link.has(l.conductor.split("（")[0]), l.conductor);
  assert.ok(/^relation_[a-z_]+$/.test(l.mark), l.mark);
}
console.log("relation-subdivide: PASS");
