// 2027-01-02 作業員W2（#2253 Q4・#40 BRAIN_DEMOTE_SEARCH_EXHAUSTED）: 出し切りの上書きを下げた番の印 demote_search_exhausted の自己点検。
//   統括役の決め「off の時に印が立たない事を確かめる」: off・D案の核の勝ち・記録だけの addDemoted では立たず、スイッチ自身が下げた番だけ立つ
//   実行: npx tsx app/lib/__tests__/search-exhausted-demote-mark.test.ts
import { applyOverride, addDemoted, markCoreWins, markDemotedFamilies, overrideDemoted, type DemotedOverride } from "../override-demote";
import { SWITCH_TARGET_MARK } from "../../../scripts/lib/exam-snapshot-need";
import allow from "../../../scripts/lib/switch-mark-allowlist.json";
let pass = 0, fail = 0;
const t = (name: string, ok: boolean, info?: unknown) => { if (ok) { pass++; console.log(`  OK  ${name}`); } else { fail++; console.log(`  NG  ${name}`, info === undefined ? "" : JSON.stringify(info)); } };
const ON = { BRAIN_DEMOTE_SEARCH_EXHAUSTED: "on" }, OFF = { BRAIN_DEMOTE_SEARCH_EXHAUSTED: "off" };
const marksOf = (list: DemotedOverride[]) => { const m: Record<string, number> = {}; markDemotedFamilies(m, list); return m; };

console.log("① スイッチ");
t("既定 off・on で下げる", overrideDemoted("search_exhausted", {}) === false && overrideDemoted("search_exhausted", ON) === true);

console.log("② off では印が立たない（自己点検）");
for (const env of [{}, OFF]) {
  const l: DemotedOverride[] = [];
  const over = applyOverride(l, "search_exhausted", "rule:search_exhausted(weak)", "zenryoku_support", "property_send", env);
  t(`off(${JSON.stringify(env)}): 上書きのまま・印なし`, over === true && !("demote_search_exhausted" in marksOf(l)), marksOf(l));
  const g: DemotedOverride[] = [];
  applyOverride(g, "search_exhausted", "rule:search_split(reply_to_aix)", "property_send", "reply", env);
  t(`off(${JSON.stringify(env)}): 左右の関所も印なし`, !("demote_search_exhausted" in marksOf(g)), marksOf(g));
}
{
  const l: DemotedOverride[] = []; markCoreWins(l);
  const over = applyOverride(l, "search_exhausted", "rule:search_exhausted(weak)", "zenryoku_support", "property_send", OFF);
  t("off＋D案の核の勝ち: 記録は残るが印なし（核の勝ちはこのスイッチの効きでない）", over === false && l.length === 1 && !("demote_search_exhausted" in marksOf(l)), { l, m: marksOf(l) });
}
for (const env of [OFF, ON]) {
  const l: DemotedOverride[] = [];
  addDemoted(l, { family: "search_exhausted", src: "rule:exhausted_condition_reply", would: null, brain: "property_send" });
  addDemoted(l, { family: "search_exhausted", src: "rule:search_split(reply_to_aix,weak)", would: "property_send", brain: "reply" });
  t(`記録だけの addDemoted（出し切りの後の条件・左右の weak）は ${env.BRAIN_DEMOTE_SEARCH_EXHAUSTED} でも印なし`, !("demote_search_exhausted" in marksOf(l)), marksOf(l));
}

console.log("③ on でスイッチが下げた番だけ立つ");
{
  const l: DemotedOverride[] = [];
  const over = applyOverride(l, "search_exhausted", "rule:search_exhausted(weak)", "zenryoku_support", "property_send", ON);
  t("on: 上書きしない・記録1・印1", over === false && l.length === 1 && marksOf(l).demote_search_exhausted === 1, { l, m: marksOf(l) });
  const g: DemotedOverride[] = [];
  applyOverride(g, "search_exhausted", "rule:search_split(reply_to_aix)", "property_send", "reply", ON);
  t("on: 左右の関所（明示の印）も印1", marksOf(g).demote_search_exhausted === 1, marksOf(g));
  const same: DemotedOverride[] = [];
  applyOverride(same, "search_exhausted", "rule:search_exhausted(weak)", "zenryoku_support", "zenryoku_support", ON);
  t("on: ブレインと規則が同じ番も届いた印は立つ（記録は無し）", same.length === 0 && marksOf(same).demote_search_exhausted === 1, marksOf(same));
  t("fired の印は書かない（出し切りの家族に fired の名は無い）", !Object.keys(marksOf(l)).some((k) => k.endsWith("_fired")), marksOf(l));
}

console.log("④ 今ある家族は今まで通り");
{
  const l: DemotedOverride[] = [];
  applyOverride(l, "signal", "signal:scene_S3_guarantor", "guarantor_info", "property_check_result", { BRAIN_DEMOTE_SIGNAL_GUARANTOR: "on" });
  const m = marksOf(l);
  t("保証会社の信号: fired と demote の両方", m.guarantor_signal_fired === 1 && m.demote_signal_guarantor === 1, m);
  const o: DemotedOverride[] = [];
  applyOverride(o, "signal", "signal:scene_S3_guarantor", "guarantor_info", "property_check_result", {});
  t("保証会社の信号 off: fired だけ", JSON.stringify(marksOf(o)) === JSON.stringify({ guarantor_signal_fired: 1 }), marksOf(o));
}

console.log("⑤ 試験の表");
t("SWITCH_TARGET_MARK に demote_search_exhausted", SWITCH_TARGET_MARK.BRAIN_DEMOTE_SEARCH_EXHAUSTED === "demote_search_exhausted");
t("印なしの許し（11/27）から外した", !(allow as { switches?: string[] }).switches?.includes("BRAIN_DEMOTE_SEARCH_EXHAUSTED") && !JSON.stringify(allow).includes("\"BRAIN_DEMOTE_SEARCH_EXHAUSTED\""));

console.log(`\nsearch-exhausted-demote-mark: ok ${pass} / ng ${fail}`);
if (fail) process.exit(1);
