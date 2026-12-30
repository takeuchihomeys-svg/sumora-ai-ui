// app/lib/__tests__/brain-route-answer-wire.test.ts — 判断する道の答えの欄のつなぎ（#2003 L2 の4段目・作り物だけ・LLM 0・DB 0）
// 実行: npx tsx app/lib/__tests__/brain-route-answer-wire.test.ts
// 2026-12-31 4時台 作業員W1（統括役 12/30 21時台の決め）: 根拠 → flow_marks.rfc（interest-leaf）・頼みは地図の文の最後（apply-route-map）・digest の rfa（brain-layers）・
//   brain-core は型の1行と meta の式に値を入れる1行だけ・書き手の受け口は none（案1）・試験の答案の欄（scripts/lib/exam-plan-keys）。頼んでいない番は印も flow_marks も digest も答案も今と1字も同じ
//   （地図の文の段と根拠の並びは route-map-extras.test.ts・② の読みの駅の地図の行に頼みが付かない事は brain-route-similar-store.test.ts）
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { BRAIN_ROUTE_ASK_HEAD, brainRouteAnswerFieldOf, brainRouteAnswerOf, brainRouteFitViasEvidenceOf } from "../brain-route-answer";
import { routeEvidenceMarks, ROUTE_EXTRA_DROPPED } from "../interest-leaf";
import { toFreshDigest } from "../brain-layers";
import { buildApplyRouteBrainText, APPLY_ROUTE_TEXT_MAX, type ApplyRouteLocation } from "../apply-route-map";
import { BRAIN_FIELD_ROUTE, HANDOFF_FIELDS } from "../compose-sentence-plan";
import { PLAN_KEYS, planOf } from "../../../scripts/lib/exam-plan-keys";

let pass = 0;
const t = (name: string, fn: () => void) => { fn(); pass++; console.log(`ok - ${name}`); };
const VIAS = ["proposing", "estimate", "viewing_arrange"];
const VE = brainRouteFitViasEvidenceOf(VIAS);
const BE = "判断する道:3:1:0:0";
const NX = "次の一手を番で選び直し:作り物";

t("interest-leaf: 段が残った番の根拠だけ flow_marks.rfc に写す（材料の印は今のまま・落とした形は写さない）", () => {
  const mk: Record<string, number> = {}, fm: { rfc?: string } = {};
  routeEvidenceMarks([NX, BE, VE], mk, fm);
  assert.equal(fm.rfc, VIAS.join(","));
  const mk0: Record<string, number> = {}, fm0: { rfc?: string } = {};
  routeEvidenceMarks([NX, BE], mk0, fm0);
  assert.deepEqual([mk, mk0, fm0], [{ route_next_by_turn: 1, brain_route_fit: 3 }, { route_next_by_turn: 1, brain_route_fit: 3 }, {}], "駅の id の根拠は材料の印を変えない・無い番は flow_marks に何も足さない");
  const mk1: Record<string, number> = {}, fm1: { rfc?: string } = {};
  routeEvidenceMarks([`${ROUTE_EXTRA_DROPPED}${BE}`, `${ROUTE_EXTRA_DROPPED}${VE}`], mk1, fm1);
  assert.deepEqual([fm1, mk1], [{}, { brain_route_fit_dropped: 3 }], "落とした形の根拠は rfc にしない（_dropped の印は今のまま）");
  const fm2: { rfc?: string } = {};
  routeEvidenceMarks([BE, "判断する道の駅:Proposing,estimate"], {}, fm2);
  assert.deepEqual(fm2, {}, "形の違う駅の id は写さない");
});

t("brain-layers: digest の rfa は頼んだ番（rfc がある番）だけ・ほかの鍵は1字も同じ", () => {
  const base = { action: "作り文", customer_intent: "question", flow_marks: { cpf: "a" } };
  const d0 = toFreshDigest(base, null) as Record<string, unknown>;
  assert.equal("rfa" in d0, false);
  const m: Record<string, number> = {};
  const answer = brainRouteAnswerOf({ route_fit: { roads: [{ n: 1, fit: "yes", why: "words" }, { n: 2, fit: "no", why: "facts" }, { n: 3, fit: "yes", why: "mood" }], to: 3 } }, { rfc: VIAS.join(",") }, m);
  assert.deepEqual(m, {}, "向かう道が当てはまる道なら印は付けない");
  assert.deepEqual(toFreshDigest({ ...base, route_fit: answer }, null), d0, "rfc の無い番は欄があっても digest は同じ");
  const withRfc = { ...base, flow_marks: { ...base.flow_marks, rfc: VIAS.join(",") } };
  const d1 = toFreshDigest({ ...withRfc, route_fit: answer }, null) as Record<string, unknown>;
  assert.deepEqual(d1, { ...d0, rfa: "2/3:3" }, "足すのは rfa だけ（rfc そのものは digest に出さない）");
  assert.equal((toFreshDigest({ ...withRfc, route_fit: null }, null) as Record<string, unknown>).rfa, "?/3", "頼んだのに形が違う答え");
  assert.equal((toFreshDigest(withRfc, null) as Record<string, unknown>).rfa, "?/3", "頼んだのに欄が無い");
  const mc: Record<string, number> = {};
  const clash = brainRouteAnswerOf({ route_fit: { roads: [{ n: 1, fit: "yes", why: "words" }, { n: 2, fit: "no", why: "facts" }, { n: 3, fit: "no", why: "other" }], to: 2 } }, { rfc: VIAS.join(",") }, mc);
  assert.deepEqual([mc, (toFreshDigest({ ...withRfc, route_fit: clash }, null) as Record<string, unknown>).rfa], [{ brain_route_fit_clash: 1 }, "1/3:!"], "当てはまらない道へ向かう答え");
});

t("apply-route-map: 頼みは上限で切った後の最後の1行・無い番は今までと1バイトも同じ", () => {
  const loc: ApplyRouteLocation = { node: "pickup", branch: null, next: { label: "作り物の一手", aix: [] }, wayBack: null, aim: [], evidence: [BE, VE], extra: ["作り物の足した行"] };
  const ask = brainRouteAnswerFieldOf(3);
  const t0 = buildApplyRouteBrainText(loc);
  assert.ok(t0.length > 0 && !t0.includes(BRAIN_ROUTE_ASK_HEAD), "頼み（loc.ask）が無い番は付かない（根拠だけでは付けない＝付けるのは入口の withBrainRouteAsk）");
  assert.equal(buildApplyRouteBrainText({ ...loc, ask }), `${t0}\n${ask}`, "頼みは最後に足すだけ");
  const long: ApplyRouteLocation = { ...loc, next: { label: "一手".repeat(APPLY_ROUTE_TEXT_MAX), aix: [] } };
  const tl = buildApplyRouteBrainText({ ...long, ask });
  assert.ok(tl.endsWith(`…\n${ask}`) && tl.slice(0, -(ask.length + 1)) === buildApplyRouteBrainText(long), "上限で切る番も頼みは切らずに最後");
  assert.equal(buildApplyRouteBrainText({ ...loc, node: null, ask }), "", "位置が分からない番は空のまま（頼みも出さない）");
});

t("書き手の受け口: route_fit は none（案1・書き手は読まない）", () => {
  assert.equal(BRAIN_FIELD_ROUTE.route_fit, "none");
  assert.ok(!HANDOFF_FIELDS.some((h) => h.key === "route_fit" || h.key.startsWith("route_fit.")), "受け渡しの表に行を足さない");
});

t("試験の答案: route_fit は答案の欄（頼んだ番だけ残る・無い番は今と同じ・形が違う答えは残らない＝頼んだ番は flow_marks.rfc で数える）", () => {
  assert.ok((PLAN_KEYS as readonly string[]).includes("route_fit"));
  const ans = { roads: [{ n: 1, via: "proposing", fit: "yes", why: "words" }], to: 1 };
  assert.deepEqual(planOf({ action: "x", route_fit: ans, flow_marks: { rfc: "proposing" } }), { action: "x", route_fit: ans, flow_marks: { rfc: "proposing" } });
  assert.deepEqual([planOf({ action: "x" }), planOf({ action: "x", route_fit: undefined }), planOf({ action: "x", route_fit: null })], [{ action: "x" }, { action: "x" }, { action: "x" }]);
});

t("brain-core: 型の1行と、今ある meta の式に値を入れる1行だけ（文・分かれ道を足さない・印は書くだけの名簿の関数が書く）", () => {
  const core = readFileSync(join(__dirname, "..", "brain-core.ts"), "utf8").split(/\r?\n/);
  const codeOf = (l: string) => l.split(" // ")[0].trim();
  const uses = core.filter((l) => l.includes("brain-route-answer"));
  assert.equal(uses.length, 2, "brain-core が brain-route-answer を読むのは型と値の2行だけ");
  assert.equal(codeOf(uses[0]), 'route_fit?: import("@/app/lib/brain-route-answer").BrainRouteAnswer | null;', "型の1行");
  assert.equal(codeOf(uses[1]), 'route_fit: (await import("@/app/lib/brain-route-answer")).brainRouteAnswerOf(parsed, flowMarks, materialMarks),', "meta の式に値を入れるだけ（? も && も置かない）");
  const iItems = core.findIndex((l) => l.includes("condition_change_items: condScopeItemsOf(parsed, conditionChangeType),"));
  assert.equal(core.indexOf(uses[1]), iItems + 1, "meta の条件の項目の欄の次（同じ式の中）");
  const iCore = core.findIndex((l) => l.includes("const core: Record<string, string> = { core_sent_props"));
  assert.ok(iCore > 0 && iItems > iCore, "材料の印の後＝core-material-marks の名簿（brainRouteAnswerOf は書くだけ）が見張る所");
  const gate = readFileSync(join(__dirname, "core-material-marks.test.ts"), "utf8");
  assert.ok(gate.includes('{ fn: "brainRouteAnswerOf", file: "../brain-route-answer.ts", ref: "marks"'), "印を書くだけの関数の名簿にある");
});

console.log(`brain-route-answer-wire ok ${pass}`);
process.exitCode = 0;
