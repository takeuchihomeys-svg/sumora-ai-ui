// 台本の LLM の費用の記録の決まり（scripts/lib/script-usage-record.ts）と、手元の記録の読みの二重の外し方の単体テスト（LLM も DB も使わない）
// 実行: npx tsx scripts/lib/__tests__/script-usage-record.test.ts（全 PASS で exit 0）
// 2026-12-27 作業員W2（台帳 #600）
import { scriptNameOf, aixEvalActionOf, deepseekUsageInput, dbUsageRecordOn, judgeDbLogged, judgeRoutesInDb, judgeRouteCandidates, localJudgeInDb, JUDGE_LOCAL_TOOL } from "../script-usage-record";
import { readLocalSpendToday, appendLocalSpend } from "../brain-self-review-io";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

let fail = 0, pass = 0;
function ok(name: string, cond: boolean, detail = "") { if (cond) pass++; else { fail++; console.error(`✗ ${name}${detail ? `\n   ${detail}` : ""}`); } }

// ─── ① 名札と1行の形 ───
ok("scriptNameOf: Windows の道・.ts を外す", scriptNameOf("C:\\Users\\x\\repo\\scripts\\now-button-label.ts") === "now-button-label");
ok("scriptNameOf: / の道・.mjs", scriptNameOf("/repo/scripts/aix-why-anatomy.mjs") === "aix-why-anatomy");
ok("scriptNameOf: 読めない時は unknown（undefined・空・記号だけ）", scriptNameOf(undefined) === "unknown" && scriptNameOf("") === "unknown" && scriptNameOf("/x/日本語.ts") === "unknown");
ok("scriptNameOf: 60字で切る", scriptNameOf(`/x/${"a".repeat(80)}.ts`).length === 60);
ok("aixEvalActionOf: aix_eval:<台本>", aixEvalActionOf("C:\\r\\scripts\\nightly-learning.ts") === "aix_eval:nightly-learning");

const base = { model: "deepseek-v4-flash", action: "aix_eval:now-button-label", status: 200, replay: false, durationMs: 1234.4, sys: "あ".repeat(120), maxTokens: 200 };
const r1 = deepseekUsageInput({ ...base, usage: { prompt_cache_miss_tokens: 900, prompt_cache_hit_tokens: 128, completion_tokens: 40 } });
ok("deepseekUsageInput: 当たらなかった入力＝input_tokens・当たった入力＝cache_read・出力", !!r1 && r1.usage.input_tokens === 900 && r1.usage.cache_read_input_tokens === 128 && r1.usage.output_tokens === 40, JSON.stringify(r1));
ok("deepseekUsageInput: 秒は丸め・system の頭は 80字・会話は持たない", !!r1 && r1.durationMs === 1234 && r1.sysHead.length === 80 && r1.conversationId === null && r1.errorType === null && r1.maxTokens === 200);
ok("deepseekUsageInput: usage が無い答えも1行（0で数える＝回数は残る）", JSON.stringify(deepseekUsageInput({ ...base, usage: null })?.usage) === JSON.stringify({ input_tokens: 0, cache_read_input_tokens: 0, output_tokens: 0 }));
// 悪い入力（書いてはいけない回）
ok("deepseekUsageInput: 録った答えの再生は書かない（払っていない）", deepseekUsageInput({ ...base, replay: true, usage: { completion_tokens: 5 } }) === null);
ok("deepseekUsageInput: 2xx でない回は書かない（500・429・0）", [500, 429, 0, 302].every((s) => deepseekUsageInput({ ...base, status: s, usage: { completion_tokens: 5 } }) === null));
ok("deepseekUsageInput: 負の数は 0 に", deepseekUsageInput({ ...base, usage: { prompt_cache_miss_tokens: -3, completion_tokens: -1 } })?.usage.input_tokens === 0);

// ─── ② 記録の口が DB に書けるか ───
const env = { NEXT_PUBLIC_SUPABASE_URL: "https://x.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "k" };
ok("dbUsageRecordOn: URL と鍵がある", dbUsageRecordOn(env));
ok("dbUsageRecordOn: 公開キーだけでも書ける（記録の口と同じ）", dbUsageRecordOn({ NEXT_PUBLIC_SUPABASE_URL: "https://x", NEXT_PUBLIC_SUPABASE_ANON_KEY: "a" }));
ok("dbUsageRecordOn: LLM_USAGE_RECORD=off・URL なし・鍵なしは書けない", !dbUsageRecordOn({ ...env, LLM_USAGE_RECORD: "off" }) && !dbUsageRecordOn({ SUPABASE_SERVICE_ROLE_KEY: "k" }) && !dbUsageRecordOn({ NEXT_PUBLIC_SUPABASE_URL: "https://x" }));
ok("judgeDbLogged: 既定は DB に書く＝手元に足さない", judgeDbLogged(env));
ok("judgeDbLogged: EXAM_JUDGE_USAGE_LOG=off（大文字・空白も）は手元に足す", !judgeDbLogged({ ...env, EXAM_JUDGE_USAGE_LOG: " OFF " }));
ok("judgeDbLogged: DB に書けない時は手元に足す", !judgeDbLogged({ ...env, LLM_USAGE_RECORD: "off" }));

// ─── ③ 判定の二重（DB の route と手元の label） ───
const dbRows = [
  { route: "script:brain-exam-shd1226-off", action: "exam_judge" },
  { route: "script:brain-exam-w1-1565-retest-1224", action: "exam_judge_draft" },
  { route: "script:brain-exam-shd1226-bp", action: "brain_full" },          // 判定でない名札
  { route: "script:now-button-label", action: "exam_judge" },               // brain-exam の route でない
  { route: null, action: "exam_judge" },
  { route: "script:brain-exam-jc-cmp1", action: "exam_judge" },
  { route: `script:${`brain-exam-${"L".repeat(70)}`.slice(0, 60)}`, action: "exam_judge" },
];
const set = judgeRoutesInDb(dbRows);
ok("judgeRoutesInDb: 判定の名札（exam_judge・exam_judge_draft）で brain-exam の route だけ", set.size === 4 && set.has("script:brain-exam-shd1226-off") && set.has("script:brain-exam-w1-1565-retest-1224") && !set.has("script:brain-exam-shd1226-bp") && !set.has("script:now-button-label"), [...set].join(","));
ok("judgeRouteCandidates: 本の回・jc・sel（60字で切る）", JSON.stringify(judgeRouteCandidates("x")) === JSON.stringify(["script:brain-exam-x", "script:brain-exam-jc-x", "script:brain-exam-sel-x"]));
ok("localJudgeInDb: 同じ名前の判定が DB にある手元の判定は重なる", localJudgeInDb({ tool: JUDGE_LOCAL_TOOL, label: "shd1226-off" }, set));
ok("localJudgeInDb: 判定の比べ（jc）の回も重なる", localJudgeInDb({ tool: JUDGE_LOCAL_TOOL, label: "cmp1" }, set));
ok("localJudgeInDb: 長い名前（route は 60字で切れる）も重なる", localJudgeInDb({ tool: JUDGE_LOCAL_TOOL, label: "L".repeat(70) }, set));
// 悪い入力（外してはいけない行）
ok("localJudgeInDb: DB に無い名前の判定は数える（DB に書けなかった回）", !localJudgeInDb({ tool: JUDGE_LOCAL_TOOL, label: "own-only" }, set));
ok("localJudgeInDb: 判定でない道具（ブレインの自己点検・係の読み手）は数える", !localJudgeInDb({ tool: "brain-self-review", label: "shd1226-off" }, set) && !localJudgeInDb({ tool: "exam-aix-text-judge", label: "shd1226-off" }, set));
ok("localJudgeInDb: 名前の無い行・DB の判定が0の晩は数える", !localJudgeInDb({ tool: JUDGE_LOCAL_TOOL, label: "" }, set) && !localJudgeInDb({ tool: JUDGE_LOCAL_TOOL, label: "shd1226-off" }, new Set()));
ok("localJudgeInDb: 名前の一部だけ同じは重ならない（shd1226 と shd1226-off）", !localJudgeInDb({ tool: JUDGE_LOCAL_TOOL, label: "shd1226" }, set));

// ─── ④ 手元の記録の読み（今日の分・二重を外す） ───
{
  const dir = mkdtempSync(join(tmpdir(), "sur-")); const f = join(dir, "spend.jsonl");
  const now = new Date("2026-12-27T03:00:00Z"); // JST 12:00
  const at = "2026-12-27T01:00:00Z", old = "2026-12-25T01:00:00Z";
  // 本番の形: shd1226-off は DB と手元に同じ判定が 31回（12/26 の数え）＝手元の分は外す
  for (let i = 0; i < 31; i++) appendLocalSpend({ at, tool: JUDGE_LOCAL_TOOL, usd: 0.002, calls: 1, model: "deepseek-flash", label: "shd1226-off" }, f);
  appendLocalSpend({ at, tool: JUDGE_LOCAL_TOOL, usd: 0.01, calls: 1, label: "own-only" }, f);   // DB に書けなかった回
  appendLocalSpend({ at, tool: "brain-self-review", usd: 0.03, calls: 1 }, f);                    // DB に書かない道具
  appendLocalSpend({ at: old, tool: JUDGE_LOCAL_TOOL, usd: 5, calls: 1, label: "own-only" }, f);  // 昨日より前
  const plain = readLocalSpendToday(now, f);
  const dedup = readLocalSpendToday(now, f, { skip: (s) => localJudgeInDb(s, set) });
  ok("readLocalSpendToday: 外さない時は今まで通り（今日の分の和・skipped 0）", Math.abs(plain.usd - (0.062 + 0.01 + 0.03)) < 1e-9 && plain.skipped.n === 0, JSON.stringify(plain));
  ok("readLocalSpendToday: DB と重なる判定 31回を外す（残りは自分だけの判定と自己点検）", Math.abs(dedup.usd - 0.04) < 1e-9 && dedup.skipped.n === 31 && Math.abs(dedup.skipped.usd - 0.062) < 1e-9, JSON.stringify(dedup));
  ok("readLocalSpendToday: 道具ごとの和にも外した分は入らない", Math.abs((dedup.byTool[JUDGE_LOCAL_TOOL] ?? 0) - 0.01) < 1e-9 && Math.abs((dedup.byTool["brain-self-review"] ?? 0) - 0.03) < 1e-9);
  rmSync(dir, { recursive: true, force: true });
}

console.log(`script-usage-record: ${pass} 通過 / ${fail} 失敗`);
if (fail) process.exit(1);
