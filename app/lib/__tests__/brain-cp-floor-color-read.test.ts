// app/lib/__tests__/brain-cp-floor-color-read.test.ts — 2026-12-30 作業員W1（台帳 #2125 案1・統括役 12/30 16:50 の OK・竹内さん cd550b96）
//   BRAIN_CP_FLOOR_COLOR_READ（段階・既定 off）: 入口の catalog はブレインに「床の色について（mgmt_floor_color）」を見せているのに、
//   出口の名簿（normalizeBrainCheckPattern）が捨てていた＝静かな壊れ。on の時だけ読む。off は今まで通り（プロンプトも答えも同じ）。
//   LLM 0・DB 0。実行: npx tsx app/lib/__tests__/brain-cp-floor-color-read.test.ts
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { brainCpFloorColorReadOn, normalizeBrainCheckPattern, resolveCheckKindWithBrain, BRAIN_CHECK_PATTERN_VALUES, brainCheckPatternSchemaField } from "../brain-check-pattern";
import { propertyCheckKindFor, detectPropertyCheckPattern, availabilityKind } from "../aix-taxonomy";
import { brainAixButtonLabel } from "../aix-button-view";
import { FLOOR_CHECK_PATTERN, HOLD_CHECK_PATTERN, FLOOR_PICKER_LABEL } from "../aix-hold-floor-picker";
import { AIX_PICKERS } from "../aix-pickers";
import { catalogBlockForBrain } from "../aix-catalog";
import * as ss from "../switch-stage";
import { brainPathCode, judgePath } from "../../../scripts/lib/brain-exam-score";

let pass = 0, fail = 0;
const t = (name: string, ok: boolean) => { if (ok) { pass++; console.log(`  OK  ${name}`); } else { fail++; console.log(`  NG  ${name}`); } };
const NAME = "BRAIN_CP_FLOOR_COLOR_READ";
const withEnv = <T>(vals: Record<string, string | undefined>, f: () => T): T => {
  const keep: Record<string, string | undefined> = {};
  for (const k of Object.keys(vals)) { keep[k] = process.env[k]; if (vals[k] == null) delete process.env[k]; else process.env[k] = vals[k]; }
  try { return f(); } finally { for (const k of Object.keys(keep)) { if (keep[k] == null) delete process.env[k]; else process.env[k] = keep[k]; } }
};
const OFF = { [NAME]: undefined, AIX_HOLD_FLOOR_PICKER: undefined };
const ON = { [NAME]: "on", AIX_HOLD_FLOOR_PICKER: undefined };
const src = (p: string) => readFileSync(join(__dirname, "..", p), "utf8");
const ruleKind = availabilityKind(); // 決まりの網の答え（何でもよい・off で変わらない事を見る）
const resolve = (brainValue: unknown, rk: ReturnType<typeof availabilityKind> | null = ruleKind, ruleDecided = false) =>
  resolveCheckKindWithBrain({ finalAix: "property_check_result", brainValue, ruleKind: rk, ruleDecided });

// ── スイッチ
t("既定 off", withEnv(OFF, () => brainCpFloorColorReadOn()) === false && brainCpFloorColorReadOn({}) === false);
t("env on で on", brainCpFloorColorReadOn({ [NAME]: "on" }) === true);
t("名簿にある（既定 off）", ss.STAGED_SWITCHES.some((r) => r.name === NAME && r.defaultStage.kind === "off"));
t("表の all で on・表の off は env が on でも off", ss.runWithSwitchStage({ conversationId: "c1", overrides: [{ switch_name: NAME, stage: "all" }], loadedAt: 0, fellBack: false } as never, () => withEnv(OFF, () => normalizeBrainCheckPattern(FLOOR_CHECK_PATTERN))) === FLOOR_CHECK_PATTERN
  && ss.runWithSwitchStage({ conversationId: "c1", overrides: [{ switch_name: NAME, stage: "off" }], loadedAt: 0, fellBack: false } as never, () => withEnv(ON, () => normalizeBrainCheckPattern(FLOOR_CHECK_PATTERN))) === null);
t("読み口は staged-global（名前を文字列で直書き＝段の点検が数える）・switch-stage は import しない",
  /stagedOnGlobal\("BRAIN_CP_FLOOR_COLOR_READ"/.test(src("brain-check-pattern.ts")) && !/from "\.\/switch-stage"/.test(src("brain-check-pattern.ts")));

// ── off は今まで通り（捨てる・決まりの網）
t("off: mgmt_floor_color は null", withEnv(OFF, () => normalizeBrainCheckPattern("mgmt_floor_color")) === null);
t("off: 細目は決まりの答えのまま（source rule）", withEnv(OFF, () => { const r = resolve("mgmt_floor_color"); return r.kind === ruleKind && r.source === "rule"; }));
t("off: 決まりが無ければ null のまま", withEnv(OFF, () => resolve("mgmt_floor_color", null).kind) === null);

// ── on は読む
t("on: mgmt_floor_color を読む（前後の空白も）", withEnv(ON, () => normalizeBrainCheckPattern(" mgmt_floor_color ")) === FLOOR_CHECK_PATTERN);
t("on: 細目は 確認した（条件・交渉）の床の色（source brain）", withEnv(ON, () => { const r = resolve("mgmt_floor_color"); return r.source === "brain" && r.kind?.check_pattern === "mgmt_floor_color" && r.kind?.ui_button === "確認した（条件・交渉）" && r.kind?.topic === "床の色"; }));
t("on: 決まりが AIX を決めた番（場面の信号）は今まで通り決まりの値", withEnv(ON, () => { const r = resolve("mgmt_floor_color", ruleKind, true); return r.kind === ruleKind && r.source === "rule"; }));
t("on でも AIX_HOLD_FLOOR_PICKER=off（入口で見せない）なら読まない", withEnv({ [NAME]: "on", AIX_HOLD_FLOOR_PICKER: "off" }, () => normalizeBrainCheckPattern(FLOOR_CHECK_PATTERN)) === null);
t("お部屋止め（mgmt_room_hold）は on でも off でも読まない（ffd6a7c2）", withEnv(ON, () => normalizeBrainCheckPattern(HOLD_CHECK_PATTERN)) === null && withEnv(OFF, () => normalizeBrainCheckPattern(HOLD_CHECK_PATTERN)) === null);
t("ほかの値は on/off で同じ", ["availability", "募集状況", "mgmt_pet", "mgmt_parking", "interior_photo", "mgmt_equipment", "xxx", "", null].every((v) => withEnv(ON, () => normalizeBrainCheckPattern(v)) === withEnv(OFF, () => normalizeBrainCheckPattern(v))));

// ── プロンプトは1文字も変わらない（名簿の定数・欄の文に足さない）
t("名簿の定数に mgmt_floor_color は無い", !(BRAIN_CHECK_PATTERN_VALUES as readonly string[]).includes("mgmt_floor_color"));
t("出力の欄の文は on/off で同じ", withEnv(ON, () => brainCheckPatternSchemaField(process.env)) === withEnv(OFF, () => brainCheckPatternSchemaField(process.env)));

// ── 入口（catalog）は既に見せている＝静かな壊れの前提
t("画面のピッカーに 床の色について がある", (AIX_PICKERS.property_check_result?.pickers ?? []).find((p) => p.key === "check_pattern")?.options?.some((o) => o.value === FLOOR_CHECK_PATTERN) === true);
t("catalog は AIX_HOLD_FLOOR_PICKER が off でない時に 床の色について を見せる", catalogBlockForBrain(null, { includeAll: true, env: {} }).includes(FLOOR_PICKER_LABEL)
  && !catalogBlockForBrain(null, { includeAll: true, env: { AIX_HOLD_FLOOR_PICKER: "off" } }).includes(FLOOR_PICKER_LABEL));

// ── 型の表（段を持たない・off では誰もこの値を渡さない）
const k = propertyCheckKindFor(FLOOR_CHECK_PATTERN);
t("型の表: 床の色は 確認した（条件・交渉）・サブパターンの名前入りの注", k?.ui_button === "確認した（条件・交渉）" && k?.check_pattern === "mgmt_floor_color" && /サブパターン: mgmt_floor_color/.test(k?.note ?? ""));
t("画面のカードの名前: AIX 確認した（条件・交渉）", brainAixButtonLabel("property_check_result", FLOOR_CHECK_PATTERN) === "AIX 確認した（条件・交渉）");
t("お部屋止めは型の表に足していない", propertyCheckKindFor(HOLD_CHECK_PATTERN) === null);
t("決まりの検出は床の色を出さない（答えは変わらない）", ["床の色は何色ですか？", "フローリングの色を教えてください", "床材は何ですか"].every((s) => detectPropertyCheckPattern(s)?.check_pattern !== "mgmt_floor_color"));

// ── 試験の採点: on の道は正解（AIX:property_check_result/mgmt_floor_color）に当たる・off（細目なし）は当たらない
const ACCEPT = ["AIX:property_check_result/mgmt_floor_color"];
const onCode = brainPathCode({ reply_mode: "aix", action: "property_check_result", check_pattern: "mgmt_floor_color" } as never);
const offCode = brainPathCode({ reply_mode: "aix", action: "property_check_result", check_pattern: null } as never);
t("採点: on の道は正解に当たる", judgePath(onCode, ACCEPT).ok === true);
t("採点: 細目なし（off で捨てた時）は当たらない", judgePath(offCode, ACCEPT).ok === false);

console.log(`\nbrain-cp-floor-color-read: ${pass} OK / ${fail} NG`);
process.exitCode = fail ? 1 : 0;
