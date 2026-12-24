// scripts/lib/__tests__/exam-queue-flow.test.ts — 係の列の流れ（2026-12-06 作業員D）
import assert from "node:assert/strict";
import { jobSpecificWhy, noHeadBlockOn, finalClaudeDayHoldOn, finalClaudeDayHoldWhy, nextJstDayIso, smokeStoppedByClaudeCap, smokeEnvOf } from "../exam-queue-flow";
import { smokeVerdictOf } from "../exam-night-smoke";
import { jstDayStartIso } from "../../../app/lib/llm-test-mode";

let n = 0;
const t = (name: string, ok: boolean) => { assert.ok(ok, name); n++; console.log("  ✓ " + name); };

console.log("■ ① 依頼だけの理由は後ろを止めない");
for (const w of ["保留（竹内さん待ち）", "2026-12-05T17:00:00.000Z から", "夜だけの依頼（JST 22〜9）", "最後の Claude の1日の上限（今日 66回＋この組 8回 ＞ 上限 60回）＝…", "昼（JST 8〜22時）は DeepSeek の試験を流さない（…）", "晩の実際の額（12-20 12時から）: 試験の実際の呼び出し $9.20＋この依頼の見込み $1.50 ＞ 晩の上限 $10.00（…）"]) t(`依頼だけ: ${w.slice(0, 20)}`, jobSpecificWhy(w));
for (const w of ["試験が 2本（上限 2）", "tsc が動いている", "空きメモリ 800MB（1000 未満）", "DeepSeek の混雑の時間（平日 10〜13・15〜19・急ぎなら --urgent）", "晩の煙の1問で止めた（q034・…）", "漏れの番人（…）"]) t(`全体: ${w.slice(0, 20)}`, !jobSpecificWhy(w));
t("スイッチは既定 on・off で止まる", noHeadBlockOn({}) && !noHeadBlockOn({ EXAM_NO_HEAD_BLOCK: "off" }) && finalClaudeDayHoldOn({}) && !finalClaudeDayHoldOn({ EXAM_FINAL_CLAUDE_DAY_HOLD: "off" }));

console.log("■ ② 最後の Claude の組は日付が変わるまで後ろに回す");
const at = Date.parse("2026-12-05T22:46:00+09:00");
t("今日 66＋8 ＞ 60 は後ろに回す・JST の 0時の時刻を書く", (finalClaudeDayHoldWhy({ used: 66, planned: 8, max: 60, nowMs: at }) ?? "").includes("12-06 00:00"));
t("今日 40＋8 ≦ 60 は流す", finalClaudeDayHoldWhy({ used: 40, planned: 8, max: 60, nowMs: at }) === null);
t("ちょうど上限は流す", finalClaudeDayHoldWhy({ used: 52, planned: 8, max: 60, nowMs: at }) === null);
t("上限なし・数えられない時は止めない（今と同じ）", finalClaudeDayHoldWhy({ used: 99, planned: 8, max: null, nowMs: at }) === null && finalClaudeDayHoldWhy({ used: null, planned: 8, max: 60, nowMs: at }) === null);
t("後ろに回す理由は依頼だけの理由", jobSpecificWhy(finalClaudeDayHoldWhy({ used: 66, planned: 8, max: 60, nowMs: at })!));
t("JST の次の0時", nextJstDayIso(at) === "2026-12-05T15:00:00.000Z" && nextJstDayIso(Date.parse("2026-12-06T01:30:00+09:00")) === "2026-12-06T15:00:00.000Z");
console.log("■ 1日の数え始めは JST の0時（01:30 JST は 12/06 の0時から）");
t("01:30 JST の今日の始まり", jstDayStartIso(Date.parse("2026-12-06T01:30:00+09:00")) === "2026-12-05T15:00:00.000Z");
t("22:46 JST の今日の始まり", jstDayStartIso(at) === "2026-12-04T15:00:00.000Z");

console.log("■ ③ 煙の1問");
const capOut = "=== この回の API（…）\n  名札ごと（呼んだ/再生/止めた）: brain_full 0/0/5\n⛔ テストの歯止めで止めた呼び出し 5回\n  [llm-test-mode] ⛔ 最後の Claude（LLM_TEST_FINAL_CLAUDE=1）は今日 66回で上限 60回に達したので止めました（名札: brain_full）。";
t("今の判定は「届かない」になる（12/05 の晩の形）", smokeVerdictOf(capOut).ok === false);
t("最後の Claude の上限で止まった形を見分ける", smokeStoppedByClaudeCap(capOut) && !smokeStoppedByClaudeCap("ブレインの呼び出しが1回も届かない（止めた 3回・場面の網）"));
t("煙の1問の env は最後の Claude の印を外す（他は残す）", JSON.stringify(smokeEnvOf({ LLM_TEST_FINAL_CLAUDE: "1", X: "on" })) === JSON.stringify({ X: "on" }));

console.log(`\nexam-queue-flow: ${n} pass`);
