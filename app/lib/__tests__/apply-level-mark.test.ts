// app/lib/__tests__/apply-level-mark.test.ts — 申込の近さの段の記録と、連携の地図の分母（作業員D・2026-12-09・台帳 #678）
import { applyLevelLogField, applyReadinessFillWhere, APPLY_HOT_WHERE, buildApplyReadinessBrainNote, detectApplyReadiness } from "../apply-readiness";
import { summarizeMaterialLog } from "../line-watch-materials";
let pass = 0, fail = 0;
const t = (n: string, ok: boolean, info?: unknown) => { if (ok) pass++; else { fail++; console.log(`  NG ${n} → ${JSON.stringify(info)}`); } };
const ON = { APPLY_READINESS_LEVEL_MARK: "on" }, OFF = {};
const BASE = { "verdict_detail->reopened": "isnull:" };
// 元: 塊は hot の番だけ作る（hot でない番は空＝届いていないのではない）
const low = detectApplyReadiness([{ sender: "customer", text: "こんにちは", createdAt: new Date().toISOString() }]);
t("hot でない番は塊が空", low.level !== "hot" && buildApplyReadinessBrainNote(low) === "", low);
// 記録の欄
t("off は欄なし", JSON.stringify(applyLevelLogField({ level: "hot" }, OFF)) === "{}");
t("on は段を残す", JSON.stringify(applyLevelLogField({ level: "warm" }, ON)) === JSON.stringify({ applyLevel: "warm" }));
t("材料が無い時は欄なし", JSON.stringify(applyLevelLogField(null, ON)) === "{}");
// 地図の分母
t("off は今の絞りのまま（同じ物）", applyReadinessFillWhere(BASE, OFF) === BASE);
t("on は hot の番だけ", JSON.stringify(applyReadinessFillWhere(BASE, ON)) === JSON.stringify({ ...BASE, ...APPLY_HOT_WHERE }));
// 見張りの要約に段が残る（log に有る時だけ）
const s1 = summarizeMaterialLog({ tag: "brain:blocks", mode: "full", chars: { applyReadiness: 120 }, applyLevel: "hot" });
t("見張りの要約に段", (s1?.summary as { applyLevel?: string }).applyLevel === "hot", s1);
const s0 = summarizeMaterialLog({ tag: "brain:blocks", mode: "full", chars: { applyReadiness: 0 } });
t("log に無ければ要約にも無い", !("applyLevel" in ((s0?.summary ?? {}) as object)), s0);
console.log(`apply-level-mark: ${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
