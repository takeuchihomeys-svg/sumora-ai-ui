// app/lib/__tests__/cp-nodes-of.test.ts — 段の点検（cp）の語→地図の駅の集まり（route-record.CP_NODES_OF・台帳 #1965・統括役 12/31 の決め）の形の試験（LLM 0・DB 0）
// 実行: npx tsx app/lib/__tests__/cp-nodes-of.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROUTE_NODES, MAIN_ROUTE } from "../apply-route-map";
import { CP_NODES_OF, CP_NODES_EXCLUDED, sameCheckpointStation, sameStation } from "../route-record";
import { digestFieldOf } from "../grasp-dictionary";

let ok = 0;
const t = (name: string, fn: () => void) => { try { fn(); ok++; } catch (e) { console.error(`NG ${name}`); throw e; } };
const groups = Object.entries(CP_NODES_OF) as Array<[string, readonly string[]]>;
const excluded = CP_NODES_EXCLUDED as Readonly<Record<string, string | undefined>>;

t("形: 地図の駅はどれも、どれか1つの語の集まりにだけ入るか、外す名簿（訳つき）に入る（集まりにも名簿にも両方は入らない）", () => {
  const nodes = Object.keys(ROUTE_NODES);
  assert.ok(nodes.length >= 12, "地図の駅を全部読む");
  for (const n of nodes) {
    const ws = groups.filter(([, xs]) => xs.includes(n)).map(([w]) => w);
    const why = excluded[n];
    if (why !== undefined) {
      assert.deepEqual(ws, [], `外す駅は集まりに入れない: ${n}（今 ${ws.join("・")}）`);
      assert.ok(why.trim().length >= 10, `外す訳を書く: ${n}`);
    } else {
      assert.equal(ws.length, 1, `駅 ${n} は語1つにだけ入る（今 ${ws.join("・") || "どの語にも入らない"}）`);
    }
  }
  for (const [w, xs] of groups) {
    assert.ok(xs.length > 0, `空の集まりを作らない: ${w}`);
    for (const n of xs) assert.ok(nodes.includes(n), `地図に無い駅を集まりに入れない: ${w}→${n}`);
    assert.equal(new Set(xs).size, xs.length, `同じ集まりに同じ駅を2回入れない: ${w}`);
  }
  for (const n of Object.keys(excluded)) assert.ok(nodes.includes(n), `地図に無い駅を外す名簿に入れない: ${n}`);
  for (const n of MAIN_ROUTE) assert.ok(groups.some(([, xs]) => xs.includes(n)), `本線の駅は外さない: ${n}`);
});

t("外す名簿: 成約の駅だけ・cp の語 contract は申込より後で対象外（訳に書く）", () => {
  assert.deepEqual(Object.keys(excluded), ["won"]);
  assert.match(excluded.won ?? "", /contract/);
  assert.match(excluded.won ?? "", /申込より後/);
  assert.match(excluded.won ?? "", /対象外/);
});

t("語: cp の語は把握の辞書の段の点検の値（5つ）＝集まりの4つ＋外す contract", () => {
  const vals = String(digestFieldOf("cp")?.values ?? "").split("・").map((s) => s.trim()).filter(Boolean).sort();
  assert.deepEqual(vals, [...Object.keys(CP_NODES_OF), "contract"].sort());
});

t("中身（統括役 12/31 の決め）: pickup・estimate・interested は proposing・hearing は問い合わせと条件ヒアリング・viewing は内覧の3駅・applying は申込準備と申込", () => {
  assert.deepEqual(CP_NODES_OF, {
    hearing: ["inquiry", "hearing"],
    proposing: ["pickup", "proposing", "interested", "estimate"],
    viewing: ["viewing_arrange", "viewing_scheduled", "viewed"],
    applying: ["apply_prep", "applying"],
  });
});

t("照らし: 集まりで照らす・駅が無い・語が空・集まりの無い語（contract・知らない語・物の名）は null・駅1つの照らし sameStation は変えない", () => {
  assert.equal(sameCheckpointStation("pickup", "proposing"), true);
  assert.equal(sameCheckpointStation("estimate", "proposing"), true);
  assert.equal(sameCheckpointStation("interested", "proposing"), true);
  assert.equal(sameCheckpointStation("pickup", "hearing"), false);
  assert.equal(sameCheckpointStation("inquiry", "hearing"), true);
  assert.equal(sameCheckpointStation("viewed", "viewing"), true);
  assert.equal(sameCheckpointStation("viewing_scheduled", "viewing"), true);
  assert.equal(sameCheckpointStation("apply_prep", "applying"), true);
  assert.equal(sameCheckpointStation("applying", "proposing"), false);
  assert.equal(sameCheckpointStation("proposing", " proposing "), true, "前後の空白は外して読む");
  assert.equal(sameCheckpointStation("won", "contract"), null, "contract は照らさない（対象外）");
  assert.equal(sameCheckpointStation(null, "proposing"), null);
  assert.equal(sameCheckpointStation("proposing", ""), null);
  assert.equal(sameCheckpointStation("proposing", null), null);
  assert.equal(sameCheckpointStation("proposing", "なにか"), null);
  assert.equal(sameCheckpointStation("proposing", "toString"), null, "物の名（prototype）を語と取り違えない");
  assert.equal(sameStation("pickup", "proposing"), false, "駅1つの照らし（sg・ar が使う）はそのまま");
  assert.equal(sameStation("viewing_scheduled", "viewing"), false);
});

t("注記: brain-need の STAGE_GROUP との食い違いを両方に書く（STAGE_GROUP は入口が段＝この形の試験の外・on にする前にそろえる行 #2150）", () => {
  const rr = readFileSync(join(__dirname, "..", "route-record.ts"), "utf8");
  const bn = readFileSync(join(__dirname, "..", "brain-need.ts"), "utf8");
  for (const s of ["STAGE_GROUP", "試験の外", "#2150", "BRAIN_MATERIAL_PROVENANCE"]) assert.ok(rr.includes(s), `route-record の注記: ${s}`);
  for (const s of ["CP_NODES_OF", "試験の外", "#2150", "BRAIN_MATERIAL_PROVENANCE"]) assert.ok(bn.includes(s), `brain-need の注記: ${s}`);
  assert.ok(bn.includes('searching: "hearing"'), "STAGE_GROUP の表はこの行では変えない");
});

console.log(`cp-nodes-of ok ${ok}`);
