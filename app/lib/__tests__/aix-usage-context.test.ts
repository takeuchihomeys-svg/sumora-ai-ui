// 実行: npx tsx app/lib/__tests__/aix-usage-context.test.ts（台帳 #688・AIX の種類ごとの使い方の表）
import assert from "node:assert/strict";
import { oursKindOf, contextOf, contextKey, buildUsageProfiles, usageProfileLine, contextDistributionLine, type Decision } from "../aix-usage-context";
import { AIX_USAGE_CONTEXT } from "../aix-usage-context-learned";
import { aixUsageContextLineFor, aixUsageContextLineOn } from "../aix-usage-context-server";

// 前のこちらの通の種類
assert.equal(oursKindOf("管理会社に確認してご連絡致します"), "確認の約束");
assert.equal(oursKindOf("条件に合うお部屋をお探しして、揃い次第お送りします"), "探す約束");
assert.equal(oursKindOf("内覧は土曜の14時でいかがでしょうか"), "内覧の日程");
assert.equal(oursKindOf("初期費用のお見積りです"), "見積の案内");
assert.equal(oursKindOf("ご希望のエリアはありますか？"), "問い返し");
assert.equal(oursKindOf(""), "なし");

// 表の作り方: 同じ状況で竹内さんが選んだ他の一手（境目）と、前提（30日以内にあった AIX）
const ctxA = contextOf({ customerText: "ありがとうございます", prevOursText: "管理会社に確認してご連絡致します", prevAix: "property_send" });
const mk = (action: string, n: number, priors: string[] = ["property_send"]): Decision[] => Array.from({ length: n }, () => ({ action, ctx: ctxA, gapMin: 10, priors }));
const ds = [...mk("property_check_result", 8), ...mk("返信", 2), ...mk("estimate_sheet", 1, [])];
const t = buildUsageProfiles(ds, { min: 5 });
assert.deepEqual(Object.keys(t), ["property_check_result"]); // 5回未満の種類・返信は表にしない
const p = t.property_check_result;
assert.equal(p.n, 8); assert.equal(p.gapMedianMin, 10);
assert.deepEqual(p.priors, [["property_send", 1]]);
assert.equal(p.neighbors[0].ctx, contextKey(ctxA)); assert.equal(p.neighbors[0].n, 11);
assert.equal(p.neighbors[0].self, 0.73);
assert.deepEqual(p.neighbors[0].others.map(([a]) => a), ["返信", "estimate_sheet"]);
const line = usageProfileLine("property_check_result", "物件確認した", p)!;
assert.ok(line.includes("8回") && line.includes("物件を送った 100%"), line);

// 今の番と同じ状況の分布（記録・決まりではない）
const dl = contextDistributionLine(ctxA, t, { property_check_result: "物件確認した", estimate_sheet: "見積書送る", property_send: "物件ピックアップした" })!;
assert.ok(dl.includes("11番") && dl.includes("AIX【物件確認した】 73%") && dl.includes("返信 18%") && dl.includes("直前の AIX: 物件ピックアップした"), dl);
assert.equal(contextDistributionLine(contextOf({ customerText: "内覧したいです", prevOursText: null, prevAix: null }), t, {}), null);

// 生成物の形（数だけ・本文を持たない）
for (const [k, v] of Object.entries(AIX_USAGE_CONTEXT)) {
  assert.ok(v.n >= 5, k);
  assert.ok(!JSON.stringify(v).match(/https?:|様|号室/), `${k} に本文らしい物`);
}

// 読む側: 既定 off・新しい順の会話から状況を作る
assert.equal(aixUsageContextLineOn({}), false);
assert.equal(aixUsageContextLineOn({ AIX_USAGE_CONTEXT_LINE: "on" }), true);
const now = Date.parse("2026-11-20T03:00:00Z");
const iso = (m: number) => new Date(now - m * 60_000).toISOString();
const msgs = [
  { sender: "customer", text: "ありがとうございます", created_at: iso(1) },
  { sender: "staff", text: "管理会社に確認してご連絡致します", created_at: iso(5) },
  { sender: "customer", text: "ここ空いてますか", created_at: iso(6) },
];
// 実際の表に同じ状況が無ければ null（あれば1行）＝どちらでも型は崩れない
const r = aixUsageContextLineFor(msgs, [{ aix_type: "property_send", created_at: iso(60) }]);
assert.ok(r === null || r.startsWith("【竹内さんの実際の一手"), String(r));
assert.equal(aixUsageContextLineFor([{ sender: "staff", text: "x", created_at: iso(1) }], []), null);
console.log("aix-usage-context: PASS");
