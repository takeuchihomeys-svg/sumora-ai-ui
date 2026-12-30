// npx tsx scripts/lib/__tests__/flex-daily.test.ts
// 2026-11-22 作業員N2（台帳 #512）: 臨機応変の毎日の数
import assert from "node:assert/strict";
import { flexMetricsOf } from "../flex-daily";

const j = { days: 30, n: 100, groups: {
  "竹内:normal": { n: 40, match: 30 }, "竹内:scene_other": { n: 6, match: 2 }, "竹内:word_brain_mismatch": { n: 4, match: 1 },
  "竹内:mismatch:返信:質問→conditions": { n: 4, match: 1 }, "全体:normal": { n: 80, match: 50 },
} };
const m = flexMetricsOf(j);
assert.equal(m.turns, 50, "竹内さんの番だけ・mismatch の内訳は二重に数えない");
assert.equal(m.off, 10);
assert.equal(m.offRate, 20);
assert.equal(m.offMatch, 30);
assert.equal(m.normalMatch, 75);
assert.equal(flexMetricsOf({ days: 30, n: 0, groups: {} }).offRate, null);
console.log("flex-daily: ok");
import { trustMetricsOf } from "../flex-daily";
const t = trustMetricsOf([{ state: "in_time", writer: "takeuchi" }, { state: "late", writer: "takeuchi" }, { state: "overdue", writer: "employee" }, { state: "in_time", writer: "employee" }, { state: "n/a" }, { state: "pending" }]);
assert.equal(t.judged, 4, "判定なし・期限前は分母外");
assert.equal(t.rate, 50);
assert.equal(t.tkJudged, 2);
assert.equal(t.tkRate, 50);
assert.equal(t.overdue, 1);
console.log("trust-daily: ok");

// 2026-11-23 作業員N2: 申込までの地図の駅ごとの一致（sg の時代だけ）・つなぎの割合
import { routeSgMatchRowsOf, tsunagiRowsOf } from "../flex-daily";
{
  const rs = routeSgMatchRowsOf([
    { at: "2026-11-01T00:00", node: "viewing_arrange", digestNode: "proposing" }, // cp の時代＝外す
    { at: "2026-11-10T00:00", node: "hearing", digestNode: "pickup" }, // 同じに数える
    { at: "2026-11-10T00:00", node: "hearing", digestNode: "hearing" },
    { at: "2026-11-11T00:00", node: "estimate", digestNode: "viewing_arrange" },
    { at: "2026-11-12T00:00", node: null, digestNode: "pickup" }, // 駅なし＝外す
  ]);
  const g = (m: string) => rs.find((r) => r.metric === m);
  assert.equal(g("route:sg_match")?.n, 3);
  assert.equal(g("route:sg_match")?.value, 66.7);
  assert.equal(g("route:sg_match:hearing")?.value, 100);
  assert.equal(g("route:sg_match:estimate")?.value, 0);
  const ts = tsunagiRowsOf({ n: 10, by: { 全体: { 全体: { n: 10, apply: 1, viewing: 3, none: 6 } } } });
  assert.equal(ts.find((r) => r.metric === "foundation:link:tsunagi_rate")?.value, 40);
  assert.equal(ts.find((r) => r.metric === "foundation:link:kind:none")?.value, 60);
  assert.equal(tsunagiRowsOf({}).length, 0);
  console.log("route-sg-match・tsunagi-daily: ok");
}

// 2026-12-31 作業員W2（台帳 #2136）: 同じに数える決めは正本の表（apply-route-map.STAGE_NODES_OF）を route-record.sameStation で読む（写し 0）
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { sameRouteStation, DIGEST_NODE_STAGE } from "../flex-daily";
import { STAGE_NODES_OF, ROUTE_NODES } from "../../../app/lib/apply-route-map";
import type { CustomerStage } from "../../../app/lib/customer-state";
import { nodeOfStage } from "../guide-measure";
import { codeLinesOf } from "../llm-reach";
import { MAP_ROOTS, COUNT_VERSION } from "../../../app/lib/metric-map";
{
  const stages = Object.keys(STAGE_NODES_OF) as CustomerStage[];
  const withNode = stages.filter((s) => nodeOfStage(s) !== null);
  // ① 段の語に戻す表: nodeOfStage の逆（1つの駅に段は1つ・駅のない段は入れない）
  assert.equal(DIGEST_NODE_STAGE.size, withNode.length, "nodeOfStage が2つの段を同じ駅に寄せると逆が1つに決まらない（表が潰れる）");
  for (const [n, s] of DIGEST_NODE_STAGE) assert.equal(nodeOfStage(s), n, `逆: ${n} ← ${s}`);
  assert.deepEqual([...DIGEST_NODE_STAGE.values()].sort(), [...withNode].sort());
  assert.equal(DIGEST_NODE_STAGE.get("pickup"), "searching");
  assert.equal(DIGEST_NODE_STAGE.get("inquiry"), "first");
  assert.equal(DIGEST_NODE_STAGE.has("hearing"), false, "古い checkpoint の hearing は段の語でない＝戻さない");
  // ② 表を読む: 戻せる駅は表の駅の集まりと同じ・戻せない駅は同じ駅だけ
  const nodes = Object.keys(ROUTE_NODES);
  for (const d of nodes) for (const n of nodes) {
    const st = DIGEST_NODE_STAGE.get(d);
    const want = n === d || (!!st && (STAGE_NODES_OF[st] as readonly string[]).includes(n));
    assert.equal(sameRouteStation(n, d), want, `${d}→${n}`);
  }
  // ③ 今までの決め（9064393cf の写し・ROUTE_SG_FIRST_HEARING は既定 on）と全部の駅×全部の駅・空・知らない語で同じ＝毎日の数は変わらない
  //   表（STAGE_NODES_OF の first・searching など）を変えて落ちた時は、毎日の数が変わる＝app/lib/metric-map.ts の COUNT_VERSION に route:sg_match の版を足してから、この写しを直す
  const oldSame = (node: string | null | undefined, digestNode: string | null | undefined): boolean => {
    if (node === digestNode) return true;
    if (digestNode === "pickup" && ["hearing", "pickup", "proposing"].includes(node ?? "")) return true;
    if (digestNode === "inquiry" && node === "hearing") return true;
    return false;
  };
  const words: Array<string | null | undefined> = [...nodes, null, undefined, "", "x", "first", "searching", "dropped"];
  let diff = 0;
  for (const d of words) for (const n of words) if (sameRouteStation(n, d) !== oldSame(n, d)) diff++;
  assert.equal(diff, 0, "今までの決めと違う組がある");
  assert.equal(COUNT_VERSION["route:sg_match"], undefined, "数え方は変えていない＝版を足さない（足す時は上の写しも直す）");
  // ④ スイッチを読まない（表の first と同じ意味）・env を変えても答えは同じ
  const prev = process.env.ROUTE_SG_FIRST_HEARING;
  process.env.ROUTE_SG_FIRST_HEARING = "off";
  try { assert.equal(sameRouteStation("hearing", "inquiry"), true, "=off でも表の first の2つ"); } finally { if (prev === undefined) delete process.env.ROUTE_SG_FIRST_HEARING; else process.env.ROUTE_SG_FIRST_HEARING = prev; }
  const src = readFileSync(join(__dirname, "..", "flex-daily.ts"), "utf8");
  const code = codeLinesOf(src).join("\n");
  assert.ok(!/ROUTE_SG_FIRST_HEARING/.test(code), "コードの行でスイッチを読まない");
  assert.ok(!/["']hearing["'],\s*["']pickup["'],\s*["']proposing["']/.test(code), "駅の集まりの字の写しを持たない");
  assert.ok(/return !!st && sameStation\(node, st\) === true;/.test(code), "正本 sameStation で照らす");
  // ⑤ 地図の数の出所の字が実際の数え方と同じ
  const def = MAP_ROOTS.find((m) => m.metric === "route:sg_match");
  assert.ok(def, "route:sg_match の定義");
  assert.ok(/flex-daily の sameRouteStation/.test(def!.source) && /STAGE_NODES_OF/.test(def!.source) && /#2136/.test(def!.source), def!.source);
  assert.ok(!/sameStation で駅の id に寄せて比べる/.test(def!.source), "古い字が残っていない");
  console.log("route-sg-match の照らしは正本の表: ok");
}