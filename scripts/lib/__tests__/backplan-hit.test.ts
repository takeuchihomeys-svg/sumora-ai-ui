// scripts/lib/__tests__/backplan-hit.test.ts — 逆算の計画の この先 の当たりを材料の太い道で数える（#745 2手先の物差し・純関数・DB 0・LLM 0）
// 実行: npx tsx scripts/lib/__tests__/backplan-hit.test.ts
// 2026-12-25 作業員W2（台帳 #745）: 2手先は材料が出す太い道（aheadOf）の2駅目で数える（本線の固定の2駅で数えない）・1手先は今の route:backplan_thick_hit1 と同じ定義・
//   2つ目の変わり目が無い番と太い道に2手先が無い番は分母の外・分母0は null・晩の台本と朝の1枚の口の形（\r?\n で分ける）
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { thickHitsOf, thickHit2Row, pctOf, type HitOut } from "../backplan-hit";
import { aheadOf } from "../../../app/lib/route-backplan";
import { MAIN_ROUTE, type RouteNodeId } from "../../../app/lib/apply-route-map";

let pass = 0, fail = 0;
const t = (name: string, fn: () => void) => { try { fn(); pass++; console.log(`  ✓ ${name}`); } catch (e) { fail++; console.log(`  ✗ ${name}: ${e instanceof Error ? e.message.slice(0, 300) : String(e)}`); } };
const out = (node: RouteNodeId, changes: string[]): HitOut & { ahead: string[] } => {
  const k = MAIN_ROUTE.indexOf(node);
  return { node, thick: aheadOf(node, "内覧あり"), changes, ahead: MAIN_ROUTE.slice(k + 1, k + 3) as string[] };
};

t("太い道の形の前提: pickup の この先は 提案中→見積→内覧の調整（本線の2駅 interested… とは違う＝2手先を本線で数えると材料の2手先にならない）", () => {
  assert.deepEqual(aheadOf("pickup", "内覧あり"), ["proposing", "estimate", "viewing_arrange"]);
  const k = MAIN_ROUTE.indexOf("pickup");
  assert.notDeepEqual(MAIN_ROUTE.slice(k + 1, k + 3), aheadOf("pickup", "内覧あり").slice(0, 2));
});
t("数え方: 1手先＝1つ目の変わり目がある番が分母／2手先＝2つ目の変わり目があり太い道に2手先がある番が分母・位置で当たり・3駅のどれかは別に", () => {
  const xs = [
    out("pickup", ["proposing", "estimate"]),          // 1手先○ 2手先○ 3駅○
    out("proposing", ["estimate", "apply_prep"]),      // 1手先○ 2手先× 3駅×（太い道 内覧あり＝見積→内覧の調整→内覧の日時）
    out("hearing", ["proposing", "pickup"]),           // 1手先×（太い道は pickup）2手先×（太い道の2駅目は proposing）3駅○（pickup が入る）
    out("estimate", ["viewing_arrange"]),              // 1手先○ 2つ目なし＝2手先の分母の外
    out("inquiry", []),                                // 変わり目なし＝どちらも分母の外
    out("inquiry", ["hearing", "pickup"]),             // 1手先○ 2手先○（2駅目で当てる・1駅目の hearing では当たらない）3駅○
  ];
  const h = thickHitsOf(xs);
  assert.deepEqual(h, { n1: 5, h1: 4, n2: 4, h2: 2, in3: 3 });
  // 今の thick_hit1 の定義（audit-route-backplan-miss: changes[0] がある番・thick[0] と同じ）と同じ
  assert.equal(h.n1, xs.filter((o) => o.changes[0]).length);
  assert.equal(h.h1, xs.filter((o) => o.changes[0]).filter((o) => o.thick[0] === o.changes[0]).length);
});
t("太い道に2手先が無い駅（内覧した→申込準備だけ）は2手先の分母に入れない", () => {
  assert.equal(aheadOf("viewed", "内覧あり").length, 1);
  assert.deepEqual(thickHitsOf([out("viewed", ["apply_prep", "applying"])]), { n1: 1, h1: 1, n2: 0, h2: 0, in3: 0 });
});
t("quality_daily の行: route:backplan_thick_hit2・takeuchi・detail に3駅のどれかと本線の2手先・分母0は null（0% と読ませない）", () => {
  const r = thickHit2Row("2026-12-24", { n1: 199, h1: 77, n2: 89, h2: 16, in3: 45 }, "src", 9.9);
  assert.deepEqual({ ...r }, { day: "2026-12-24", metric: "route:backplan_thick_hit2", scope: "takeuchi", value: 18, n: 89, detail: { in3: 50.6, hit: 16, in3_hit: 45, main_hit2: 9.9 }, source: "src" });
  const z = thickHit2Row("2026-12-24", { n1: 0, h1: 0, n2: 0, h2: 0, in3: 0 }, "src");
  assert.equal(z.value, null); assert.equal(z.detail.in3, null); assert.equal("main_hit2" in z.detail, false);
  assert.equal(pctOf(1, 3), 33.3); assert.equal(pctOf(0, 0), null);
});
t("晩の台本: audit-route-backplan-miss が thickHitsOf(outs) を数え、--write の行に thickHit2Row を足す（1手先と竹内さんの先読みの行はそのまま）", () => {
  const src = readFileSync(join(__dirname, "..", "..", "audit-route-backplan-miss.ts"), "utf8").split(/\r?\n/);
  const at = (re: RegExp) => src.findIndex((l) => re.test(l));
  assert.ok(at(/import \{ thickHitsOf, thickHit2Row \} from "\.\/lib\/backplan-hit"/) > 0);
  const th = at(/const th = thickHitsOf\(outs\)/), w = at(/process\.argv\.includes\("--write"\)/), row = at(/thickHit2Row\(day, th, /);
  assert.ok(th > 0 && th < w && w < row, "数えてから --write の中で行にする");
  assert.ok(at(/metric: "route:backplan_thick_hit1"/) > 0 && at(/metric: "route:backplan_takeuchi_match"/) > 0, "前からの2行は残す");
});
t("朝の1枚: 地図の先読みの行が route:backplan_thick_hit1／thick_hit2 を読み「材料の太い道」で並べる（本線は「並べて見る」のまま）", () => {
  const si = readFileSync(join(__dirname, "..", "..", "self-improve.ts"), "utf8").split(/\r?\n/);
  const i = si.findIndex((l) => l.includes('"route:backplan_thick_hit2"') && l.includes("quality_daily"));
  assert.ok(i > 0, "読む");
  const body = si.slice(i, i + 8).join("\n");
  assert.match(body, /材料の太い道: 1手先 \$\{t1\?\.value/);
  assert.match(body, /2つ目の変わり目が この先3駅のどれか \$\{t2\?\.detail\?\.in3/);
  assert.match(body, /並べて見る: 本線の1手先/);
  assert.match(si[i], /\.limit\(10\)/, "5つの物差し×2日");
});

console.log(`\n${pass} ok / ${fail} fail`);
if (fail) process.exit(1);
