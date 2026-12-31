// 2026-12-25 作業員W1（台帳 #1679）: 朝の1行（Claude の線を越えた後の OpenAI・場面ごとの一致）の純関数
// 実行: npx tsx scripts/lib/__tests__/over-line-morning.test.ts
import assert from "node:assert/strict";
import { providerOfModel, brainProviderOfTurn, overLineSceneStats, overLineRoleCounts, overLineMorningLine, overLineAutoSendClaude, type OlTurn, type OlCall } from "../over-line-morning";

let n = 0;
const t = (name: string, cond: boolean) => { assert.ok(cond, name); n++; };

t("相手の見分け", providerOfModel("gpt-6.2-sol") === "openai" && providerOfModel("claude-sonnet-5-5") === "claude" && providerOfModel("deepseek-v4-pro") === null && providerOfModel(null) === null);

const turn = (o: Partial<OlTurn>): OlTurn => ({ conversation_id: "c1", customer_turn_at: "2026-12-25T01:00:00Z", staff_first_at: "2026-12-25T01:20:00Z", draft_last_at: "2026-12-25T01:05:00Z", scene_key: "物件の質問", verdict: "same", ...o });
const call = (o: Partial<OlCall>): OlCall => ({ conversation_id: "c1", action: "brain_fresh", model: "gpt-6.2-sol", route: "/api/line-webhook", created_at: "2026-12-25T01:01:00Z", ...o });

t("番の中のブレインの呼び出しの相手", brainProviderOfTurn(turn({}), [call({})]) === "openai");
t("一番遅い呼び出しで決める", brainProviderOfTurn(turn({}), [call({}), call({ model: "claude-sonnet-5-5", created_at: "2026-12-25T01:04:00Z" })]) === "claude");
t("下書きの最後＋2分までは入る・その後は入らない", brainProviderOfTurn(turn({}), [call({ created_at: "2026-12-25T01:06:59Z" })]) === "openai" && brainProviderOfTurn(turn({}), [call({ created_at: "2026-12-25T01:07:01Z" })]) === null);
t("お客様の番より前は入らない", brainProviderOfTurn(turn({}), [call({ created_at: "2026-12-25T00:59:00Z" })]) === null);
t("裏の読み直し（brain-sweep）は数えない", brainProviderOfTurn(turn({}), [call({ route: "/api/cron/brain-sweep" })]) === null);
t("別の会話・ブレインでない名札は数えない", brainProviderOfTurn(turn({}), [call({ conversation_id: "c2" }), call({ action: "reply_generate" })]) === null);
t("下書きもスタッフの通も無い番は30分＋2分まで", brainProviderOfTurn(turn({ draft_last_at: null, staff_first_at: null }), [call({ created_at: "2026-12-25T01:31:00Z" })]) === "openai");

const turns: OlTurn[] = [
  turn({ conversation_id: "a", verdict: "same" }), turn({ conversation_id: "b", verdict: "same_meaning" }), turn({ conversation_id: "c", verdict: "different" }),
  turn({ conversation_id: "d", verdict: "partial", scene_key: "内覧" }), turn({ conversation_id: "e", verdict: "na" }), turn({ conversation_id: "f", verdict: null }),
  turn({ conversation_id: "g", verdict: "same" }),
];
const calls: OlCall[] = [
  call({ conversation_id: "a" }), call({ conversation_id: "b" }), call({ conversation_id: "c" }), call({ conversation_id: "d" }), call({ conversation_id: "e" }), call({ conversation_id: "f" }),
  call({ conversation_id: "g", model: "claude-sonnet-5-5" }),
];
const st = overLineSceneStats(turns, calls);
const q = st.find((s) => s.scene === "物件の質問")!;
t("場面ごと: same／same_meaning は合う・different／partial は外れ・na と空は数えない", q.openai.agree === 2 && q.openai.judged === 3 && q.claude.agree === 1 && q.claude.judged === 1);
t("OpenAI の判定が多い場面が先", st[0].scene === "物件の質問" && st[1].scene === "内覧" && st[1].openai.judged === 1);
t("相手が分からない番は数えない", overLineSceneStats([turn({ conversation_id: "z" })], calls).length === 0);

const cnt = overLineRoleCounts([...calls, call({ action: "reply_generate_claude_writer", model: "claude-sonnet-5-5" }), call({ action: "reply_generate" }), call({ action: "aix_template", model: "claude-sonnet-5-5" }), call({ route: "/api/cron/brain-sweep" })]);
t("係ごとの回数（裏の読み直しは除く）", cnt["ブレイン"].openai === 6 && cnt["ブレイン"].claude === 1 && cnt["書き手"].openai === 1 && cnt["書き手"].claude === 1 && cnt["AIX の文"].claude === 1 && cnt["物件"].openai === 0);

const line = overLineMorningLine({ on: true, claudeSpendUsd: 195, lineUsd: 190, days: 7, counts: cnt, stats: st, minJudged: 3 });
t("線を越えた・回数・全体と場面の一致が1行に出る", line.includes("Claude $195.00 ≥ 線 $190＝回している") && line.includes("ブレイン 6/7") && line.includes("全体 OpenAI 2/4（50%）・Claude 1/1（100%）") && line.includes("物件の質問 OpenAI 2/3（67%）・Claude 1/1（100%）") && !line.includes("内覧 OpenAI") && !line.includes("\n"));
t("線の手前", overLineMorningLine({ on: true, claudeSpendUsd: 170, lineUsd: 190, days: 7, counts: cnt, stats: [] }).includes("Claude $170.00（線 $190 まで $20.00）＝まだ回していない"));
t("段 off・読めない", overLineMorningLine({ on: false, claudeSpendUsd: 200, lineUsd: 190, days: 7, counts: cnt, stats: [] }).includes("段 off") && overLineMorningLine({ on: true, claudeSpendUsd: null, lineUsd: 190, days: 7, counts: cnt, stats: [] }).includes("読めない"));
t("判定のある場面が無い時の言い方", overLineMorningLine({ on: true, claudeSpendUsd: 195, lineUsd: 190, days: 7, counts: cnt, stats: [] }).includes("OpenAI のブレインで判定のある場面はまだ無い"));
// 自動返信の会話で Claude に残った番（統括役 12/25: 9/19 の歯止めは残す・数を出して見直す時期を知る）
const auto = overLineAutoSendClaude([
  call({ conversation_id: "as1", model: "claude-sonnet-5-5" }), call({ conversation_id: "as1", action: "reply_generate_claude_writer", model: "claude-sonnet-5-5" }),
  call({ conversation_id: "as2", model: "gpt-6.2-sol" }), call({ conversation_id: "as2", model: "claude-sonnet-5-5", route: "/api/cron/brain-sweep" }),
  call({ conversation_id: "as2", action: "resolve_area", model: "claude-sonnet-5-5" }), call({ conversation_id: "x9", model: "claude-sonnet-5-5" }),
], new Set(["as1", "as2"]));
t("自動返信の会話の Claude の番だけ数える（OpenAI・裏の読み直し・表に無い名札・自動返信でない会話は数えない）", auto.calls === 2 && auto.convs === 1);
const lineA = overLineMorningLine({ on: true, claudeSpendUsd: 195, lineUsd: 190, days: 7, counts: cnt, stats: st, autoSendClaude: auto });
t("朝の1行に自動返信の会話で Claude に残った番", lineA.includes("自動返信の会話で Claude に残った番 2回（1会話") && !lineA.includes("\n"));
t("数が読めない時は出さない", !overLineMorningLine({ on: true, claudeSpendUsd: 195, lineUsd: 190, days: 7, counts: cnt, stats: st, autoSendClaude: null }).includes("自動返信"));
console.log(`over-line-morning ok ${n}`);
