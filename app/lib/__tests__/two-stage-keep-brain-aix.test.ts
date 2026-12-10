// 2段の約束がブレインの AIX を書き換える番を名簿の種類だけ材料に下げる（two-stage-keep-brain-aix.ts・2026-12-11 作業員F）
// 実行: npx tsx app/lib/__tests__/two-stage-keep-brain-aix.test.ts
import { twoStageUnlessBrainAix, twoStageKindOf, keepBrainAixKinds } from "../two-stage-keep-brain-aix";
import type { DemotedOverride } from "../override-demote";
let pass = 0, fail = 0;
const t = (n: string, ok: boolean, d?: unknown) => { if (ok) pass++; else { fail++; console.log("  NG  " + n + (d !== undefined ? "  " + JSON.stringify(d) : "")); } };
const ON = { TWO_STAGE_KEEP_BRAIN_AIX: "on" };
const V = (kind: string) => ({ kind: "check", source: `rule:two_stage_promise(${kind})`, direction: "d", keyTopic: "k" });
const base = (kind: string, extra: Record<string, unknown> = {}) => { const demoted: DemotedOverride[] = []; const marks: Record<string, number> = {}; return { demoted, marks, args: { twoStage: V(kind), llmOwnAix: "property_send", finalAix: "property_send", decisionSource: "llm", demoted, marks, env: ON, ...extra } }; };

t("出所の種類", twoStageKindOf("no_aix:rule:two_stage_promise(pickup_unless_ack)") === "pickup_unless_ack" && twoStageKindOf("llm") === null);
t("既定の名簿は悪くなる番0の種類だけ", keepBrainAixKinds({}).join() === "check_question,pickup");
t("名簿は env で広げられる", keepBrainAixKinds({ TWO_STAGE_KEEP_BRAIN_AIX_KINDS: "pickup, brought_estimate" }).join() === "pickup,brought_estimate");
{ const b = base("pickup"); const r = twoStageUnlessBrainAix(b.args);
  t("on × 名簿の種類 × ブレインの AIX ＝最終 → 約束にしない（null）・材料に下げた記録・印", r === null && b.demoted.length === 1 && b.demoted[0].src.endsWith("(brain_aix)") && b.demoted[0].brain === "property_send" && b.marks.two_stage_keep_brain_aix === 1, { r, d: b.demoted }); }
{ const b = base("pickup", { env: {} }); t("既定 off は今まで通り約束", twoStageUnlessBrainAix(b.args) !== null && b.demoted.length === 0); }
{ const b = base("pickup_unless_ack"); t("守り: 名簿の外（pickup_unless_ack は 30日 直る34・悪くなる34）", twoStageUnlessBrainAix(b.args) !== null && b.demoted.length === 0); }
{ const b = base("brought_both"); t("守り: 名簿の外（brought_both 25・16）", twoStageUnlessBrainAix(b.args) !== null); }
{ const b = base("pickup", { llmOwnAix: null }); t("守り: ブレイン自身は AIX を選んでいない", twoStageUnlessBrainAix(b.args) !== null); }
{ const b = base("pickup", { llmOwnAix: "property_check_result" }); t("守り: ブレインの AIX と最終の AIX が違う（他の決まりが変えた）", twoStageUnlessBrainAix(b.args) !== null); }
{ const b = base("pickup", { decisionSource: "guard:first_contact" }); t("守り: 初回の挨拶の番（B22）", twoStageUnlessBrainAix(b.args) !== null); }
{ const b = base("pickup", { postApply: true }); t("守り: 申込の後", twoStageUnlessBrainAix(b.args) !== null); }
{ const b = base("brought_estimate", { env: { ...ON, TWO_STAGE_KEEP_BRAIN_AIX_KINDS: "brought_estimate" } }); t("名簿を広げた種類は下げる", twoStageUnlessBrainAix(b.args) === null); }
console.log(`two-stage-keep-brain-aix: ${pass} pass / ${fail} fail`);
process.exit(fail ? 1 : 0);
