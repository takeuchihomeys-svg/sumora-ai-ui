// app/lib/__tests__/override-watch.test.ts — 毎朝の見張り①「上書きの検出」（effba46a 22003 の実物）
import assert from "node:assert/strict";
import { detectOverrides, summarizeOverrides, overrideReportLine, dsFamily, dsSub, isMatchedOverride, textOverrider, overrideMorningVerdict, overrideMorningLine, overrideWatchMorningOn, type WatchTurn, type Override } from "../override-watch";

let pass = 0, fail = 0;
const t = (name: string, fn: () => void) => { try { fn(); pass++; console.log("  OK  " + name); } catch (e) { fail++; console.log("  NG  " + name + "\n      " + (e as Error).message); } };
const PREV = "〇〇さん、はじめまして😊！！この度ご連絡頂きありがとうございます！！お部屋探しを担当させて頂きます鈴木と申します！！\n\n桜川・大国町・南船場・島之内・本町周辺全域から、家賃4〜8万円以内・1K・トイレとお風呂が別・2階以上で〇〇さんにオススメできるお部屋ピックアップしてお送りさせて頂きます！！";
const DRAFT = "お願いします、承知です。「そうきゅうに」とのことで、お急ぎでご入居をお探しなのですね。\n\nはい😊！！\nお急ぎとのことですので、桜川・大国・南船場・島之内・本町周辺全域から、家賃4〜8万円以内・1K・トイレとお風呂が別・2階以上で、〇〇さんにオススメできるお部屋を急ぎピックアップしてお送りさせて頂きます！！\nピックアップ出来次第お送りさせて頂きますので、何卒よろしくお願い致します😌！！";
const T22003: WatchTurn = {
  id: 22003, c8: "effba46a", caller: "manual_hint", tier: "T3", draft: DRAFT, prevStaff: [PREV], fcRevisions: 1,
  fcRemoved: [{ x: "final_check_revision", w: ["NANISOTSU_MISPLACED:warning", "FABRICATED_PROPERTY:block"], r: ["お急ぎとのことですので、桜川・大国町…"] }],
  brain: { ds: "no_aix:rule:two_stage_promise(pickup_unless_ack)", rw: "property_send→返信@rule:two_stage_promise(pickup_unless_ack", rc: "promise" },
};

t("家族の名前", () => { assert.equal(dsFamily("no_aix:rule:two_stage_promise(pickup_unless_ack)"), "rule:two_stage_promise"); assert.equal(dsFamily(null), "?"); });
t("文の段の上書き手の順（✨＞T3＞点検＞書き手）", () => {
  assert.equal(textOverrider({ caller: "manual_hint", tier: "T3", fcRevisions: 1 }), "ヒントの欄（✨）");
  assert.equal(textOverrider({ caller: "manual", tier: "T3", fcRevisions: 0 }), "ブレイン届かず（T3）");
  assert.equal(textOverrider({ caller: "bg_async_direct", tier: "T1", fcRevisions: 2 }), "書き手＋最終の点検の直し");
  assert.equal(textOverrider({ caller: null, tier: "T1", fcRevisions: 0 }), "書き手");
});
t("22003: 判断の決め打ち・言い直し・こだま・出口の直しを全部拾う", () => {
  const o = detectOverrides(T22003);
  assert.ok(o.some((x) => x.stage === "判断" && x.by === "決め打ち:rule:two_stage_promise"));
  assert.ok(o.some((x) => x.stage === "文" && x.by === "ヒントの欄（✨）" && /もう言った文の言い直し/.test(x.what)));
  assert.ok(o.some((x) => x.stage === "文" && /1行目のこだま/.test(x.what)));
  assert.ok(o.some((x) => x.stage === "出口" && /final_check_revision/.test(x.by) && /NANISOTSU_MISPLACED・FABRICATED_PROPERTY で 1文/.test(x.what)));
});
t("竹内さんの実送信の形は食い違いにならない", () => {
  const ok = "はい😊！！\n〇〇さんご希望の地域全域から、〇〇さんにオススメできるお部屋を急ぎピックアップしてお送りさせて頂きます！！\nピックアップ出来次第お送りさせて頂きますので、何卒よろしくお願い致します😌！！";
  assert.deepEqual(detectOverrides({ ...T22003, draft: ok, fcRemoved: [], brain: { ds: "llm", rw: null, rc: "promise" } }), []);
});
t("ブレインが約束にしていない番の確認の約束", () => {
  const o = detectOverrides({ ...T22003, prevStaff: [], fcRemoved: [], draft: "かしこまりました！！募集状況確認させて頂きます！！", brain: { ds: "llm", rw: null, rc: "keep" } });
  assert.equal(o.length, 1); assert.match(o[0].what, /約束にしていない（keep）/);
  assert.equal(detectOverrides({ ...T22003, prevStaff: [], fcRemoved: [], draft: "確認させて頂きます！！", brain: { ds: "llm", rw: null, rc: "promise" } }).length, 0);
});
t("挨拶の言い直しは数えない", () => {
  assert.deepEqual(detectOverrides({ ...T22003, draft: "〇〇さんお世話になっております！！\nかしこまりました！！", prevStaff: ["〇〇さんお世話になっております！！\n本日中にお送りさせて頂きます！！"], fcRemoved: [], brain: null }), []);
});
t("実際の一手と合っている上書き（two_stage_promise の3型）・brought_estimate は外さない", () => {
  assert.equal(dsSub("no_aix:rule:two_stage_promise(pickup_unless_ack)"), "pickup_unless_ack");
  assert.equal(dsSub("rule:two_stage_promise(pickup_unless_ack"), "pickup_unless_ack");
  assert.equal(dsSub("llm"), null);
  const j = detectOverrides(T22003).find((x) => x.stage === "判断")!;
  assert.equal(isMatchedOverride(j), true);
  const est = detectOverrides({ ...T22003, brain: { ds: "rule:two_stage_promise(brought_estimate)", rw: "property_check_result→返信@rule:two_stage_promise(brought_estimate)", rc: null } }).find((x) => x.stage === "判断")!;
  assert.equal(isMatchedOverride(est), false);
  assert.equal(isMatchedOverride(detectOverrides(T22003).find((x) => x.stage === "文")!), false);
});
t("まとめと朝の1段", () => {
  const s = summarizeOverrides(10, detectOverrides(T22003));
  assert.equal(s.hitTurns, 1); assert.equal(s.byStage["判断"], 1);
  const line = overrideReportLine("2026-12-09", s);
  assert.match(line, /^【上書きの検出 2026-12-09】下書きのある番 10 のうちブレインの答えと食い違った番 1（判断1・文\d+・出口1）。上位: /);
  assert.match(overrideReportLine("2026-12-09", summarizeOverrides(0, [])), /数えられない/);
});

// ── 朝の1行（2026-12-12 作業員C2・竹内さん「最終チェックの部分もボトルネックになっていないか連動して確認」）──
const ex = (id: number, x: string): Override => ({ stage: "出口", by: `最終の点検の直し（${x}）`, what: "", id, c8: "x" });
const jd = (id: number): Override => ({ stage: "判断", by: "決め打ち:rule:two_stage_promise", what: "", id, c8: "x" });
// 12/11 の出口の実物（番 14・出口10・出口の番8・id は実物）。判断4・文1 の番 id は仮
const D1211: Override[] = [jd(22520), jd(22560), jd(22600), jd(22700),
  { stage: "文", by: "書き手", what: "", id: 22610, c8: "x" },
  ex(22533, "final_check_revision"), ex(22621, "final_check_regen"), ex(22621, "wording_1002"), ex(22645, "final_check_regen"), ex(22645, "final_check_revision"),
  ex(22676, "final_check_revision"), ex(22715, "wording_1002"), ex(22847, "wording_1002"), ex(22867, "wording_1002"), ex(22882, "final_check_regen")];
t("12/11: 出口が判断より多い・出口の番が半分超え → 🔴", () => {
  const v = overrideMorningVerdict(14, D1211);
  assert.equal(v.red, true); assert.equal(v.exitTurns, 8); assert.equal(v.why.length, 2);
  assert.deepEqual(v.exitTop.map((x) => `${x.by}:${x.n}`).sort(), ["final_check_regen:3", "final_check_revision:3", "wording_1002:4"]); assert.equal(v.exitTop[0].by, "wording_1002");
  const line = overrideMorningLine("2026-12-11", 14, D1211);
  assert.match(line, /^- 🔴 上書きの検出（2026-12-11）: 下書きのある番 14 のうち食い違い 13（判断4・文1・出口10）・出口の上位3: wording_1002 4/);
});
t("12/07: 判断だけ（出口0）→ 赤くない", () => {
  const all = Array.from({ length: 15 }, (_, i) => jd(20650 + i));
  const v = overrideMorningVerdict(19, all); assert.equal(v.red, false);
  assert.match(overrideMorningLine("2026-12-07", 19, all), /^- 上書きの検出.*出口0）・出口の上位3: なし（/);
});
t("出口の番がちょうど半分・判断の方が多い → 赤くない（超えたら赤）", () => {
  const all = [jd(1), jd(2), jd(3), jd(4), jd(5), ex(1, "wording_1002"), ex(2, "wording_1002")];
  assert.equal(overrideMorningVerdict(4, all).red, false);
  assert.equal(overrideMorningVerdict(3, all).red, true);
});
t("番0は数えられない・スイッチは既定 on／off で止まる", () => {
  assert.match(overrideMorningLine("2026-12-12", 0, []), /数えられない/);
  assert.equal(overrideWatchMorningOn({}), true); assert.equal(overrideWatchMorningOn({ OVERRIDE_WATCH_MORNING: " OFF " }), false);
});

console.log(`\n${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
