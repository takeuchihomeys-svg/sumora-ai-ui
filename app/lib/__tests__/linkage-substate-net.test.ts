// npx tsx app/lib/__tests__/linkage-substate-net.test.ts
// 2026-12-30 作業員W2（#2108・統括役の決め 12/30 8時台）: 連携の地図の「判断の前に網を読む道」の3行（read.substate_chain・read.substate_fact・read.substate_near）。
//   見るのは構造: 行の並びと作り（道ごとに 作る側のスイッチ・分母・印）・網の種類の欄がコードの呼び方と同じか・分母の番は必ず状態の届く番か・
//   毎朝の1行の数と混ざり・数え方の変わり目の印・朝の報告につながっているか。悪い入力（網の呼び方の取り違え・状態の無い番・時間切れ）も止める。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  LINKAGE_MAP, SUBSTATE_CHAIN_PARTS, SUBSTATE_CHAIN_DENOM, SUBSTATE_HAS_DENOM, NEAR_SUB_DENOM, SUB_NET_KINDS,
  metaFills, rowStatus, switchStateOf, substateNetReadLine, mapSwitchNames, type LinkageRow, type SubNetKind,
} from "../linkage-map";
import { CHAIN_PATTERNS, chainInsightLine, featuresOf } from "../chain-patterns";
import { CHAIN_PATTERNS_REPLY } from "../chain-patterns-reply";
import { LINKAGE_SWITCH_DEFAULTS } from "../linkage-switch-defaults";
import { COUNT_CHANGE_MARKS, countChangeMorningLine } from "../../../scripts/lib/count-change-marks";
import { NEAR_MAP_SUB_MARK } from "../near-map-key";

let n = 0;
const t = (name: string, f: () => void) => { f(); n++; console.log("ok", name); };
const ROOT = join(__dirname, "..", "..", "..");
const src = (rel: string) => readFileSync(join(ROOT, rel), "utf8").replace(/\r\n/g, "\n");
const byId = (id: string) => { const r = LINKAGE_MAP.find((x) => x.id === id); assert.ok(r, id); return r!; };
const NET_IDS = ["read.substate_chain", "read.substate_fact", "read.substate_near"];

t("道ごとの3行: 凍結の行のすぐ後に3行・どれも判断の前（段 read・読む側 read.brain）・作る側のスイッチと印と分母を持つ", () => {
  const ids = LINKAGE_MAP.map((r) => r.id);
  const i = ids.indexOf("read.route_substate");
  assert.deepEqual(ids.slice(i, i + 4), ["read.route_substate", ...NET_IDS], "凍結の行は消さずに、その後に3行");
  for (const id of NET_IDS) {
    const r = byId(id);
    assert.equal(r.stage, "read"); assert.deepEqual(r.readers, ["read.brain"]); assert.equal(r.layer, "連携"); assert.equal(r.owner, "作業員W2");
    assert.equal(r.fill.src, "meta"); assert.ok(r.fill.src === "meta" && r.fill.path.startsWith("material_marks."), `${id}: 届く＝材料の印`);
    assert.ok(r.denomWhere?.test && r.denomWhere.why, `${id}: 持つ＝分母`);
    assert.ok((r.subNet ?? []).length > 0, `${id}: 網の種類`);
  }
  assert.deepEqual(byId("read.substate_chain").switches, ["CHAIN_INSIGHT_LINE"]);
  assert.deepEqual(byId("read.substate_fact").switches, ["SUBSTATE_FACT_LINE"]);
  assert.deepEqual(byId("read.substate_near").switches, ["CONDUCTOR_NEAR_OPINION", "NEAR_MAP_KEY"]);
  assert.deepEqual([byId("read.substate_chain"), byId("read.substate_fact"), byId("read.substate_near")].map((r) => r.fill.src === "meta" ? r.fill.path : ""), ["material_marks.chain_insight", "material_marks.substate_fact", "material_marks.near_map_key"]);
  // 凍結の行: 作る側はそのまま・網を読まない（subNet なし）・注
  const fr = byId("read.route_substate");
  assert.deepEqual(fr.switches, ["APPLY_ROUTE_SUBSTATE"]); assert.equal(fr.subNet, undefined);
  const line = src("app/lib/linkage-map.ts").split("\n").find((l) => l.includes("2026-12-30 作業員W2（#2108・統括役の決め 12/30 8時台）: 凍結（11/12）")) ?? "";
  assert.match(line, /凍結（11\/12）・off のまま・道は下の3行/);
  // 網の種類の欄を持つのは判断の前の行だけ（地図のほかの行は網を読まない）
  for (const r of LINKAGE_MAP.filter((x) => x.subNet)) { assert.equal(r.stage, "read", r.id); assert.ok(r.readers.includes("read.brain"), r.id); for (const k of r.subNet!) assert.ok(SUB_NET_KINDS.includes(k), `${r.id}: ${k}`); }
  assert.deepEqual(LINKAGE_MAP.filter((x) => x.subNet).map((x) => x.id), NET_IDS);
});

/** 網の呼び方の種類（matchSubstateOf の2つ目の引数）: {}＝v1固定・{ ROUTE_SUBSTATE_NET_V2: "on" }＝v2固定・無し＝env */
function netKindOfCall(call: string): SubNetKind | null {
  const m = /matchSubstateOf\(([^()]*(?:\([^()]*\)[^()]*)*)\)/.exec(call);
  if (!m) return null;
  const args = m[1];
  if (/,\s*\{\s*\}\s*$/.test(args)) return "v1固定";
  if (/,\s*\{\s*ROUTE_SUBSTATE_NET_V2:\s*"on"\s*\}\s*$/.test(args)) return "v2固定";
  if (!/,\s*\{/.test(args) && !/,\s*[A-Za-z_]+\s*$/.test(args)) return "env";
  return null;
}
t("網の種類の欄はコードの呼び方と同じ（連鎖＝v1 固定・事実＝env・近い番＝v2 固定）・印の名はコードに実在する", () => {
  // 自己点検（悪い入力）: 呼び方の取り違えを読み分ける
  assert.equal(netKindOfCall(`matchSubstateOf(unrepliedTurn.text ?? "", {})`), "v1固定");
  assert.equal(netKindOfCall(`matchSubstateOf(b.join("\\n"), { ROUTE_SUBSTATE_NET_V2: "on" })`), "v2固定");
  assert.equal(netKindOfCall(`matchSubstateOf(unrepliedTurn.text ?? "")`), "env");
  assert.equal(netKindOfCall(`matchSubstateOf(text, env)`), null, "env を渡す形は決めない（種類が読めない）");
  const bc = src("app/lib/brain-core.ts");
  // 連鎖: chain-patterns を読む塊の中の今の番の状態（SUBSTATE_CONTEXT=off の側）
  const c0 = bc.indexOf(`const cpm = await import("@/app/lib/chain-patterns");`), c1 = bc.indexOf("materialMarks.chain_insight = cl.length", c0);
  assert.ok(c0 > 0 && c1 > c0, "連鎖の塊と印");
  const chainCall = /matchSubstateOf\(unrepliedTurn\.text \?\? "", \{\}\)/.exec(bc.slice(c0, c1))?.[0] ?? "";
  assert.equal(netKindOfCall(chainCall), "v1固定");
  assert.ok(byId("read.substate_chain").subNet!.includes(netKindOfCall(chainCall)!));
  // 事実の1行
  const f0 = bc.indexOf("sf.substateFactLine(matchSubstateOf(");
  assert.ok(f0 > 0 && bc.indexOf("materialMarks.substate_fact = ln.length", f0) > f0, "事実の1行と印");
  const factCall = /matchSubstateOf\(unrepliedTurn\.text \?\? ""\)/.exec(bc.slice(f0, f0 + 200))?.[0] ?? "";
  assert.equal(netKindOfCall(factCall), "env");
  assert.deepEqual(byId("read.substate_fact").subNet, ["env"]);
  // 近い番: 今の番の鍵（nearMapQueryOf）と印の名・brain-core は受け取りで材料の印を渡す
  const nm = src("app/lib/near-map-key.ts");
  const q0 = nm.indexOf("export function nearMapQueryOf("), q1 = nm.indexOf("\n}\n", q0);
  const nearCall = /matchSubstateOf\(b\.join\("\\n"\), \{ ROUTE_SUBSTATE_NET_V2: "on" \}\)/.exec(nm.slice(q0, q1))?.[0] ?? "";
  assert.equal(netKindOfCall(nearCall), "v2固定");
  assert.deepEqual(byId("read.substate_near").subNet, ["v2固定", "llm"]);
  assert.match(nm, /export const NEAR_MAP_MARK = "near_map_key";/);
  assert.match(bc, /nearOpinionAtTake\([^\n]*\{ marks: materialMarks \}\)/);
});

t("連鎖の分母の組は本物の型の表の 駅＋状態 の組と同じ・その組の番は必ず状態入りの1行（印が付く）", () => {
  const all = [...CHAIN_PATTERNS, ...CHAIN_PATTERNS_REPLY].filter((p) => p.parts.some((x) => x.startsWith("状態:")));
  // 状態＋印の組（3つ以上）は分母を作れない＝できたら決め直す
  for (const p of all) assert.equal(p.parts.length, 2, `${p.key}: 状態＋印の組は印が meta に無く分母を作れない（決め直す）`);
  assert.deepEqual(SUBSTATE_CHAIN_PARTS, all.map((p) => ({ station: p.parts[0], sub: p.parts[1].slice(3) })));
  assert.deepEqual(SUBSTATE_CHAIN_PARTS, [{ station: "hearing", sub: "cost_over_budget" }, { station: "hearing", sub: "apply_screening_worry" }], "12/30 の表");
  const at = "2026-12-30T00:00:00.000Z";
  for (const p of SUBSTATE_CHAIN_PARTS) {
    for (const sentBefore of [{}, { estimate_sheet: "2026-12-29T23:00:00.000Z", property_send: "2026-12-20T00:00:00.000Z" }] as Array<Record<string, string>>) {
      const line = chainInsightLine(featuresOf({ node: p.station, branch: null, sub1: p.sub, sentBefore, at }));
      assert.ok(line.includes(`状態:${p.sub}`), `${p.station}＋${p.sub}: 状態入りの1行`);
    }
    assert.equal(SUBSTATE_CHAIN_DENOM.test!({ apply_route: { node: p.station, branch: null, substate: p.sub } }), true);
  }
  // 悪い入力: 型の無い状態・分かれ道の番・状態の無い番・記録の無い番は分母に入れない（その番は状態入りの1行にならない）
  assert.equal(chainInsightLine(featuresOf({ node: "hearing", branch: null, sub1: "not_a_state", at })), "");
  assert.equal(SUBSTATE_CHAIN_DENOM.test!({ apply_route: { node: "hearing", branch: null, substate: "not_a_state" } }), false);
  assert.equal(SUBSTATE_CHAIN_DENOM.test!({ apply_route: { node: "hearing", branch: "move_in_later", substate: "cost_over_budget" } }), false, "分かれ道の番の駅は 分:<id>");
  assert.equal(SUBSTATE_CHAIN_DENOM.test!({ apply_route: { node: "pickup", branch: null, substate: "cost_over_budget" } }), false);
  assert.equal(SUBSTATE_CHAIN_DENOM.test!({ apply_route: { node: "hearing", branch: null, substate: null } }), false);
  assert.equal(SUBSTATE_CHAIN_DENOM.test!({ apply_route: "hearing" }), false);
  assert.equal(SUBSTATE_CHAIN_DENOM.test!({}), false);
});

t("事実・近い番の分母と meta の数え（持つ→届く）", () => {
  assert.equal(SUBSTATE_HAS_DENOM.test!({ apply_route: { node: "pickup", substate: "sent_waiting" } }), true);
  assert.equal(SUBSTATE_HAS_DENOM.test!({ apply_route: { node: "pickup", substate: "" } }), false);
  assert.equal(SUBSTATE_HAS_DENOM.test!({ apply_route: { node: "pickup" } }), false);
  // 近い番の分母＝持つの印（#1890 の次の手・統括役の決め 12/30 9時台「NEAR_MAP_KEY の分母を「状態を持つ番」に締める」）
  assert.equal(NEAR_SUB_DENOM.test!({ material_marks: { [NEAR_MAP_SUB_MARK]: 1 } }), true, "印の名は near-map-key が書く名と同じ");
  assert.equal(NEAR_SUB_DENOM.test!({ material_marks: { near_map_key: 1 } }), false, "届きの印だけ（細かい状態の無い番の並べ替え）は分母の外");
  assert.equal(NEAR_SUB_DENOM.test!({ near_opinion: "返信|0.71|3" }), false, "近い番の意見が出ただけ（前の分母）では入れない");
  for (const bad of [0, -1, "1", null, Number.NaN]) assert.equal(NEAR_SUB_DENOM.test!({ material_marks: { near_map_sub: bad } }), false, String(bad));
  assert.equal(NEAR_SUB_DENOM.test!({ material_marks: null }), false);
  assert.equal(NEAR_SUB_DENOM.test!({ material_marks: "near_map_sub" }), false);
  assert.equal(NEAR_SUB_DENOM.test!({}), false);
  assert.equal(byId("read.substate_near").denomWhere, NEAR_SUB_DENOM, "近い番の行の分母は持つの印");
  const metas = [
    { apply_route: { node: "hearing", branch: null, substate: "cost_over_budget" }, material_marks: { chain_insight: 88, near_map_sub: 1 }, near_opinion: "返信|0.7|2", },
    { apply_route: { node: "hearing", branch: null, substate: "apply_screening_worry" }, material_marks: {}, near_opinion: "timeout" },
    { apply_route: { node: "pickup", branch: null, substate: "sent_waiting" }, material_marks: { substate_fact: 30, near_map_sub: 1, near_map_key: 1 }, near_opinion: "AIX|0.6|4" },
    { apply_route: { node: "pickup", branch: null, substate: null }, material_marks: {} },
    { material_marks: { near_map_key: 1 }, near_opinion: "返信|0.8|5" }, // 細かい状態の無い番の並べ替え（届きの印だけ）＝近い番の分母の外
  ];
  const rows = NET_IDS.map(byId);
  const f = metaFills(metas, rows);
  assert.deepEqual(f["read.substate_chain"], { rate: 0.5, n: 2 }, "分母は状態で決まる組の2番・届いたのは1番");
  assert.deepEqual(f["read.substate_fact"], { rate: 1 / 3, n: 3 });
  assert.deepEqual(f["read.substate_near"], { rate: 0.5, n: 2 }, "分母は持つの印の番だけ（時間切れ・細かい状態の無い番は外）・届いたのは1番");
});

t("行の状態: 連鎖は段の表で all なら親が off にならない・事実と近い番は off の間は on 待ち", () => {
  const stage = { table: { CHAIN_INSIGHT_LINE: "all" }, staged: new Set(["CHAIN_INSIGHT_LINE", "SUBSTATE_FACT_LINE", "NEAR_MAP_KEY", "CONDUCTOR_NEAR_OPINION"]) };
  const sw = (name: string) => switchStateOf(name, {}, LINKAGE_SWITCH_DEFAULTS, [""], stage);
  assert.equal(rowStatus(byId("read.substate_chain"), sw, { "read.substate_chain": { rate: 1, n: 2 } }).status, "connected");
  assert.equal(rowStatus(byId("read.substate_chain"), sw, { "read.substate_chain": { rate: 0, n: 0 } }).status, "few", "分母の番が無い日は数が少ない（切れと言わない）");
  assert.equal(rowStatus(byId("read.substate_fact"), sw, { "read.substate_fact": { rate: 0, n: 9 } }).status, "parent_off");
  assert.equal(rowStatus(byId("read.substate_near"), sw, { "read.substate_near": { rate: 0, n: 9 } }).status, "parent_off");
  // 段の表を渡さない（前の見張り）と連鎖も親が off に見える＝入れ物の穴（970b643b5 で直した）
  const swOld = (name: string) => switchStateOf(name, {}, LINKAGE_SWITCH_DEFAULTS, [""]);
  assert.equal(rowStatus(byId("read.substate_chain"), swOld, { "read.substate_chain": { rate: 1, n: 2 } }).status, "parent_off");
  for (const s of ["CHAIN_INSIGHT_LINE", "SUBSTATE_FACT_LINE", "NEAR_MAP_KEY"]) { assert.ok(mapSwitchNames().includes(s), s); assert.equal(LINKAGE_SWITCH_DEFAULTS[s], "off", `${s} のコードの既定`); }
});

t("毎朝の1行: 道の数・本番 on の道・網の種類の数・混ざり（測れない行も数える）", () => {
  const res = (st: Record<string, string>) => Object.entries(st).map(([id, status]) => ({ id, status: status as "connected" }));
  const a = substateNetReadLine(res({ "read.substate_chain": "connected", "read.substate_fact": "parent_off", "read.substate_near": "parent_off" }));
  assert.equal(a, "- 判断の前に網を読む道 3（本番 on 1: read.substate_chain）: 網の種類 v1 固定 1・v2 固定 1・env を読む 1・LLM 1｜本番 on の道の網: v1 固定＝混ざり なし");
  const b = substateNetReadLine(res({ "read.substate_chain": "few", "read.substate_fact": "connected", "read.substate_near": "parent_off" }));
  assert.match(b, /本番 on 2: read\.substate_chain・read\.substate_fact）/);
  assert.match(b, /本番 on の道の網: v1 固定・env を読む＝混ざり あり$/);
  const c = substateNetReadLine(res({ "read.substate_chain": "connected", "read.substate_fact": "parent_off", "read.substate_near": "sparse" }));
  assert.match(c, /本番 on の道の網: v1 固定・v2 固定・LLM＝混ざり あり$/);
  const d = substateNetReadLine(res({ "read.substate_chain": "parent_off", "read.substate_fact": "parent_off", "read.substate_near": "parent_off" }));
  assert.match(d, /本番 on 0: なし）.*本番 on の道の網: なし＝混ざり なし$/);
  const e = substateNetReadLine([]);
  assert.match(e, /本番 on 0: なし・測れない 3）/, "見張りの結果が無い行は測れない");
  // 悪い入力: 網の種類の欄の無い地図は道 0（数が嘘をつかない）
  const plain: LinkageRow[] = LINKAGE_MAP.filter((r) => !r.subNet);
  assert.match(substateNetReadLine(res({ "read.substate_chain": "connected" }), plain), /^- 判断の前に網を読む道 0（本番 on 0: なし）/);
});

t("朝の報告につながる（check-linkage が1行を返し self-improve が連携の段の下に出す）・数え方の変わり目の印", () => {
  const cl = src("scripts/check-linkage.ts");
  assert.match(cl, /const preNow = Date\.now\(\);\n  return \{ \.\.\.r, netLine: `\$\{substateNetReadLine\(rep\.results\)\}｜\$\{preDecisionMorningPart\(preDecision, preNow\)\}\$\{preDecisionWeekPart\(preDecision, preNow\)\}` \};/, "網の道の1行の隣に段を上げる前の probe の組の数（#2108 統括役 12/30 10時台）と、その後ろに7日の訳の数（#2117・同じ時刻で数える）");
  assert.match(cl, /preDecision = loadPreDecisionSaved\(preDecisionSaveDir\(examCacheRoot\(\)\)\); \} catch \{ preDecision = null; \}/, "読めない時は null＝未（置き場を読めない）");
  assert.match(cl, /console\.log\(r\.netLine\);/);
  const si = src("scripts/self-improve.ts");
  const i0 = si.indexOf("lines.push(`### 芯: 連携が弱い（地図のつながり"), i1 = si.indexOf("if (cl.netLine) lines.push(cl.netLine);");
  assert.ok(i0 > 0 && i1 > i0 && i1 - i0 < 1200, "連携の段の行のすぐ下");
  const mk = COUNT_CHANGE_MARKS.filter((m) => m.what.includes("read.substate_chain"));
  assert.equal(mk.length, 1);
  for (const s of ["CHAIN_INSIGHT_LINE", "SUBSTATE_FACT_LINE", "NEAR_MAP_KEY", "PROMISE_READ_UNIFIED"]) assert.ok(mk[0].switches.includes(s), s);
  assert.match(mk[0].what, /core:linkage と core:on_wait の母数が変わる/);
  assert.match(countChangeMorningLine(mk[0].day) ?? "", /read\.substate_chain・read\.substate_fact・read\.substate_near/);
});

console.log(`linkage-substate-net ok ${n}`);
