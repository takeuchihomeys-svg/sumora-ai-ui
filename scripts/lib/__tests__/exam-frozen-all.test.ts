// 2026-11-30 作業員L（q353・昼と夜で答えが変わる揺れ）: EXAM_FROZEN_CLOCK_ALL（12/27 から既定 on・=off で止まる・#1944）で、写しの使い回しと YUMA のレーンでも時計を元の番の時刻に固定する
// 実行: npx tsx scripts/lib/__tests__/exam-frozen-all.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { frozenClockAllOn, frozenSceneNow } from "../exam-frozen-input";

assert.equal(frozenClockAllOn({}), true, "既定 on（12/27 #1944: 12/09 の決め all が env だけを読むここに届いていなかった）");
assert.equal(frozenClockAllOn({ EXAM_FROZEN_CLOCK_ALL: "off" }), false, "=off で止まる");
assert.equal(frozenClockAllOn({ EXAM_FROZEN_CLOCK_ALL: " OFF " }), false, "大文字・空白でも止まる");
assert.equal(frozenClockAllOn({ EXAM_FROZEN_CLOCK_ALL: "on" }), true);
// 固定の今は元の番と同じ曜日・時刻（7日の倍数）＝昼に回しても夜に回しても同じ
const at = Date.parse("2026-11-10T03:00:00Z");
const day = frozenSceneNow(at, Date.parse("2026-11-29T03:00:00Z")).nowMs, night = frozenSceneNow(at, Date.parse("2026-11-29T15:32:00Z")).nowMs;
assert.equal(day, night);
const src = readFileSync(join(__dirname, "../../brain-exam.ts"), "utf8");
assert.ok(src.includes("FROZEN_CLOCK && (FROZEN_ALL || (!REUSE_FIXTURE && isNoLineTestConversation(S().conv)))"), "off の時は今まで通りの条件");
assert.ok(src.includes("if (reuse && !frozen) examClock.setExamClockOffset("), "固定した回は使い回しの戻しを重ねない");
assert.ok(src.includes("if (frozen && (!reuse || FROZEN_ALL) &&"), "使い回す回も呼ぶ直前に合わせ直す（on の時だけ）");
console.log("exam-frozen-all ok 4");
