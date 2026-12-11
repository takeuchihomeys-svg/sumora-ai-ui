// npx tsx app/lib/__tests__/brain-shadow-scope.test.ts
// 2026-12-11 作業員D（統括役の頼み）: 影の比べの採点で、verdict が na の申込以降の番も外す（見張りと同じ postApplyAtTurn）。
//   材料は C の調べの実物（会話は伏せる「会話A」・時刻と記録の形はそのまま）: 申込へ 12/05 02:11Z・本人確認書類 12/05 03:20Z の後、
//   審査中（screening）の相談の番 12/09 02:22Z・02:32Z が verdict na のまま数えられていた。
import assert from "node:assert/strict";
import { shadowTurnPostApply } from "../brain-shadow-scope";
import { outcomeOf } from "../brain-shadow";

const tlA = { applicationPushes: ["2026-12-05T02:11:00Z"], idDocuments: ["2026-12-05T03:20:00Z", "2026-12-05T03:20:00Z"], statusManualBackAt: null, deepseekCutoffAt: null };
const turn = (at: string, verdict: string | null, conv_status: string | null = "screening") => ({ verdict, conv_status, customer_last_at: at, brain_analyzed_msg_ts: at });

// 会話A の2番（申込完了の後の相談・verdict na）
assert.equal(shadowTurnPostApply(turn("2026-12-09T02:22:49.868Z", "na"), tlA), true, "会話A 02:22Z（na・審査中・申込へと書類の後）は申込以降");
assert.equal(shadowTurnPostApply(turn("2026-12-09T02:33:47.805Z", "na"), tlA), true, "会話A 02:32Z の番（na）も申込以降");
assert.equal(outcomeOf("aix:check", "reply", ["reply"], { postApply: shadowTurnPostApply(turn("2026-12-09T02:22:49.868Z", "na"), tlA) }).outcome, "unknown", "申込以降は採点しない（unknown）");
// 印だけでも外す（今まで通り）
assert.equal(shadowTurnPostApply(turn("2026-12-01T00:00:00Z", "out_of_scope", "searching"), null), true, "out_of_scope の印は今まで通り外す");
// 申込の前の番は数える
assert.equal(shadowTurnPostApply(turn("2026-12-04T10:00:00Z", "na", "searching"), tlA), false, "申込へ・書類より前の番は数える");
// 審査中でなくても、申込へ・書類の後の番は申込以降（status の控えが遅れている会話・見張りの線と同じ）
assert.equal(shadowTurnPostApply(turn("2026-12-06T00:00:00Z", "na", "searching"), tlA), true, "status が遅れていても申込の記録の後は申込以降");
// 番が無い・時刻が無い
assert.equal(shadowTurnPostApply(null, tlA), false, "番が見つからない行は申込以降にしない（unknown は別の道で閉じる）");
assert.equal(shadowTurnPostApply({ verdict: "na", conv_status: "searching", customer_last_at: null, brain_analyzed_msg_ts: null }, tlA), false, "時刻の無い番は印だけで見る");
console.log("brain-shadow-scope ok 8");
