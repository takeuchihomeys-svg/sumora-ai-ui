// 2026-12-23 作業員W1（台帳 #1461・竹内さんの決め 730c727e「アリバイ会社のところだけ AIX で対応…確認したにしようか」）:
//   アリバイ会社（在籍確認の代行）の問いの「お仕事面サポート」の返信の書き換えを下げる（BRAIN_DEMOTE_WORK_SUPPORT 既定 off）＋
//   決めを状況の表（kb-situations の work_verification）でブレインに届ける（BRAIN_PRIORITY_KB_SITUATION の時だけ引かれる）
//   実行: npx tsx app/lib/__tests__/work-support-demote.test.ts
import { resolveTwoStage, resolveTwoStageOrDirect, type TwoStageInput } from "../two-stage";
import { overrideDemoted } from "../override-demote";
import { triggersOf, knowerOf, turnSituationOf, matchKbSituations, normalizeKbSituation, type KbSituation } from "../brain-kb-situation";
import { STAGED_SWITCHES } from "../switch-stage";
import kbSituationsJson from "../kb-situations.json";
let pass = 0, fail = 0;
const t = (name: string, ok: boolean, info?: unknown) => { if (ok) { pass++; console.log(`  OK  ${name}`); } else { fail++; console.log(`  NG  ${name}`, info === undefined ? "" : JSON.stringify(info)); } };

console.log("① スイッチ");
t("既定 off・on で下げる", overrideDemoted("work_support", {}) === false && overrideDemoted("work_support", { BRAIN_DEMOTE_WORK_SUPPORT: "on" }) === true);
t("段階の名簿にあり既定 off", STAGED_SWITCHES.some((s) => s.name === "BRAIN_DEMOTE_WORK_SUPPORT" && s.defaultStage.kind === "off"));

console.log("② 2段の書き換え（お客様の実物の型の文）");
const base: TwoStageInput = { finalAix: null, decisionSource: "llm", pickupReady: false, postApply: false, ackOnly: false };
const asks = ["夜職なのですがアリバイ会社使えますか？", "アリバイって使えますか？ 費用もお聞きしたいです", "お仕事先用意してもらえますか？"];
process.env.BRAIN_DEMOTE_WORK_SUPPORT = "";
for (const a of ["property_check_result", "acknowledge_check", "guarantor_info"]) {
  for (const c of asks) {
    const off = resolveTwoStage({ ...base, finalAix: a, customerText: c });
    t(`off: ${a}「${c.slice(0, 12)}」→ 今まで通りお仕事面サポートの返信`, off?.source === "rule:two_stage_promise(work_support)", off);
  }
}
process.env.BRAIN_DEMOTE_WORK_SUPPORT = "on";
for (const a of ["property_check_result", "acknowledge_check", "guarantor_info"]) {
  for (const c of asks) {
    const on = resolveTwoStage({ ...base, finalAix: a, customerText: c });
    t(`on: ${a}「${c.slice(0, 12)}」→ 書き換えない（ブレインの AIX のまま）`, on === null, on);
  }
}
const onDirect = resolveTwoStageOrDirect({ ...base, finalAix: "property_check_result", customerText: "夜職なのですがアリバイ会社使えますか？" });
t("on: 2段の判定が無い＝返信の約束にしない", onDirect.verdict === null, onDirect);
const vacancy = resolveTwoStage({ ...base, finalAix: "property_check_result", customerText: "ここ空いてますか？" });
t("on: アリバイでない空きの問いは今まで通り確認の2段", vacancy?.kind === "check" && vacancy.source !== "rule:two_stage_promise(work_support)", vacancy);
process.env.BRAIN_DEMOTE_WORK_SUPPORT = "";

console.log("③ 状況のきっかけ");
const tr = (s: string) => triggersOf(s);
t("アリバイの問い → work_verification", ["夜職なのですがアリバイ会社使えますか？", "アリバイって使えますか？", "勤務先って用意してもらえたりしますか", "在籍確認の代行ってお願いできますか？", "お仕事先用意してもらえますか？"].every((s) => tr(s).includes("work_verification")), ["夜職なのですがアリバイ会社使えますか？", "在籍確認の代行ってお願いできますか？"].map(tr));
t("「在籍確認はありますか」だけは入れない（管理会社・保証会社に聞く審査の問い）", !tr("在籍確認ってありますか？").includes("work_verification"), tr("在籍確認ってありますか？"));
t("「アリバイ会社を紹介して」は物件の条件（conditions）にしない", !tr("アリバイ会社を紹介してもらえますか").includes("conditions") && tr("アリバイ会社を紹介してもらえますか").includes("work_verification"), tr("アリバイ会社を紹介してもらえますか"));
t("物件の紹介の頼みは今まで通り conditions", tr("他にも物件紹介してもらえますか？").includes("conditions"), tr("他にも物件紹介してもらえますか？"));
t("知っているのはスタッフ", knowerOf("work_verification", { estimate_sent: false, properties_sent: false, viewing_booked: false, promise_open: false, applied: false }) === "staff");

console.log("④ 状況の表で 730c727e に当たる");
const items = ((kbSituationsJson as { items: unknown[] }).items ?? []).map((x) => normalizeKbSituation(String((x as { id: string }).id), x)).filter((x): x is KbSituation => !!x);
const alibi = items.find((x) => x.id.startsWith("730c727e"));
t("表に 730c727e（きっかけ work_verification・AIX・スタッフ）", !!alibi && alibi.triggers.join() === "work_verification" && alibi.action === "aix" && alibi.knower === "staff", alibi);
const sit = turnSituationOf({ text: "夜職なのですがアリバイ会社使えますか？", status: "proposing", propertiesSent: 2 });
const hits = matchKbSituations(items, sit, 3);
t("アリバイの番で 730c727e が上位3に入る", hits.some((h) => h.id.startsWith("730c727e")), hits);
const sit2 = turnSituationOf({ text: "ここ空いてますか？", status: "proposing", propertiesSent: 2 });
t("空きの問いの番には当たらない", !matchKbSituations(items, sit2, 10).some((h) => h.id.startsWith("730c727e")));

console.log(`\n${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
