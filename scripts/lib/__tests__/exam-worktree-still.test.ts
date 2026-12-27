// 2026-12-27 統括役（台帳 #1939・作業員W2 の見つけ）: 試験を流している最中に exam-night が動いた回を数える点検（exam_worktree_still）。
//   12/27 の実物: タスクスケジューラ SumoraExamNight の run.cmd が30分ごと（毎時 :29／:59）に checkout し、
//   pfn-on-1227 の最中（14:59:05）と pfn20-off-1227 の最中（15:59:03）に exam-night の版が変わった。
// 実行: npx tsx scripts/lib/__tests__/exam-worktree-still.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { examRunSpans, reflogMoves, movesDuringRuns, RUN_SPAN_CAP_MS } from "../stall-detectors";
import { examWorktreeMovesVerdict, IMPROVE_FLOW_BOTTLENECKS } from "../improve-flow-bottlenecks";
import { STALL_TYPE_BY_ID } from "../stall-types";

let n = 0;
const t = (name: string, ok: boolean) => { assert.ok(ok, name); n++; };
const EN = "C:\\Users\\竹内 悠馬\\sumora-ai-ui\\.claude\\worktrees\\exam-night";
const BF = "C:/Users/竹内 悠馬/sumora-ai-ui/.claude/worktrees/boss-fix-1227e";
const Z = (s: string) => Date.parse(s);

// 係の conductor.log の行（12/27 の実物の形）
const LOG = [
  `2026-12-27T05:40:00.000Z 流す: pfn-on-1227（作業員W1・PICKUP_FIT_NOW_LINE・1本・${EN}）`,
  `2026-12-27T06:05:00.000Z   済み: pfn-on-1227 → 流し終えた（採点は依頼者）`,
  `2026-12-27T06:43:55.129Z 流す: tsc-night-1227（統括役・tsc-gh・${BF}・枝 tsc/tsc-night-1227-815825）`,
  `2026-12-27T06:46:00.435Z 流す: pfn20-off-1227（作業員W1・PICKUP_FIT_NOW_LINE・1本・${EN}）`,
  `2026-12-27T06:47:44.330Z   済み: tsc-night-1227 → tsc 0（GitHub）`,
  `2026-12-27T07:02:58.912Z   済み: pfn20-off-1227 → 流し終えた（採点は依頼者）`,
  `2026-12-27T07:09:11.192Z 流す: pfn20-on-1227（作業員W1・PICKUP_FIT_NOW_LINE・1本・${EN}）`,
  `2026-12-27T07:10:00.000Z 順番待ちは空 → 待ち続ける（60秒ごとに見る）`,
];
const NOW = Z("2026-12-27T07:30:00Z");
const spans = examRunSpans(LOG, NOW);
const by = (l: string) => spans.find((s) => s.label === l);

// ① 流している間を切り出す
t("始めと済みで1本", by("pfn20-off-1227")?.startMs === Z("2026-12-27T06:46:00.435Z") && by("pfn20-off-1227")?.endMs === Z("2026-12-27T07:02:58.912Z"));
t("作業ツリーは（）の中の場所の形の所（tsc は最後が「枝 …」でも場所を拾う）", by("tsc-night-1227")?.cwd === BF && by("pfn-on-1227")?.cwd === EN);
t("まだ済みの無い回は今まで", by("pfn20-on-1227")?.endMs === NOW);
{
  const s2 = examRunSpans([
    `2026-12-27T01:00:00.000Z 流す: a-1227（作業員W1・X・1本・${EN}）`,
    `2026-12-27T02:00:00.000Z 流す: b-1227（作業員W1・X・1本・${EN}）`,
    `2026-12-27T02:30:00.000Z   済み: b-1227 → 流し終えた`,
  ], NOW);
  t("済みが無くても同じ作業ツリーの次の回が始まれば前の回は終わり", s2.find((s) => s.label === "a-1227")?.endMs === Z("2026-12-27T02:00:00.000Z"));
  const s3 = examRunSpans([`2026-12-26T10:00:00.000Z 流す: c-1226（作業員W2・X・1本・${EN}）`], NOW);
  t(`済みの無い古い回は ${RUN_SPAN_CAP_MS / 3_600_000}時間で切る`, s3[0]?.endMs === Z("2026-12-26T10:00:00.000Z") + RUN_SPAN_CAP_MS);
  const s4 = examRunSpans([
    `2026-12-26T23:08:07.157Z 流す: night-oa-2026-12-26（夜の2つ目の目（OpenAI）・（OpenAI のブレイン）・1本・${EN}）`,
    "2026-12-26T23:12:49.755Z   ⏹ night-oa-2026-12-26: 固まり: 取った印から 672分（上限の2倍を越えた）→ 係が済みに移して枠を空けた",
    "2026-12-26T23:13:00.000Z   ⏹ 本番の調子が悪い → 止める（本番の失敗 直近10分 LLM 6）",
  ], NOW);
  t("固まりで係が済みに移した回（⏹ <名>: ）も終わり・名の無い ⏹ は数えない・（）の中の（）があっても場所を拾う", s4.length === 1 && s4[0].endMs === Z("2026-12-26T23:12:49.755Z") && s4[0].cwd === EN);
  t("時刻の読めない行・場所の無い行は数えない", examRunSpans(["流す: x（a・b）", "2026-12-27T01:00:00.000Z 流す: y（統括役・rag・1回）"], NOW).length === 0);
}

// ② reflog の動き（exam-night の 12/27 の実物）
const REFLOG = [
  "HEAD@{2026-12-27T15:59:03+09:00}\tcheckout: moving from 67a6f9ab760aec6cf166d8989af591ec20eb736b to origin/main",
  "HEAD@{2026-12-27T14:59:05+09:00}\tcheckout: moving from e05e517991127d9fc6fb12c964b64677942201e7 to origin/main",
  "HEAD@{2026-12-27T15:45:00+09:00}\tmerge origin/main: Fast-forward",
  "HEAD@{2026-12-27T10:53:35+09:00}\tmerge origin/main: Fast-forward",
  "HEAD@{2026-12-27T15:50:00+09:00}\tcommit: その作業ツリーで作った物",
  "壊れた行",
];
const mv = reflogMoves(REFLOG);
t("checkout・merge を拾い、commit と壊れた行は拾わない", mv.length === 4 && mv.every((m) => /^(checkout|merge)/.test(m.what)));

// ③ 流している最中の動き
const hit = movesDuringRuns(mv, spans);
t("12/27 の2回（14:59:05 は pfn-on-1227・15:59:03 は pfn20-off-1227 の最中）を見つける", hit.length === 2 && hit[0].label === "pfn-on-1227" && hit[1].label === "pfn20-off-1227");
t("この記録で回の無い時刻（10:53:35）と、別の作業ツリーの tsc の最中（15:45:00＝06:45Z は boss-fix の tsc だけ）は数えない", !hit.some((h) => h.atMs === Z("2026-12-27T01:53:35Z") || h.atMs === Z("2026-12-27T06:45:00Z")));
t("端（始めと同じ時刻）は数えない＝係の早送りは「流す:」の前", movesDuringRuns([{ atMs: Z("2026-12-27T06:46:00.435Z"), what: "merge origin/main: Fast-forward" }], spans).length === 0);
t("作業ツリーの名で絞る（回の無い名なら0・boss-fix の名なら boss-fix の tsc の回だけを見る）", movesDuringRuns(mv, spans, "pin-1933").length === 0 && movesDuringRuns(mv, spans, "boss-fix-1227e").map((h) => h.label).join() === "tsc-night-1227");

// ④ 判定と点検の行
t("読めない＝？", examWorktreeMovesVerdict(null).state === "unknown");
t("動き0＝緑", examWorktreeMovesVerdict({ moves: [], spans: 12, days: 7 }).state === "ok");
const v = examWorktreeMovesVerdict({ moves: hit, spans: 3, days: 7 });
t("12/27 の実物は赤・回数と名が出る・40桁の sha は9桁に縮める", v.state === "bad" && v.why.includes("2回") && v.why.includes("pfn20-off-1227") && !/[0-9a-f]{40}/.test(v.why) && v.why.includes("67a6f9ab7"));
const row = IMPROVE_FLOW_BOTTLENECKS.find((r) => r.id === "exam_worktree_still");
t("正本の点検の行にある・持ち主は統括役・判定は facts を読む", !!row && row.owner === "統括役" && row.judge({ examWorktreeMoves: { moves: hit, spans: 3, days: 7 } } as Parameters<NonNullable<typeof row>["judge"]>[0]).state === "bad");
t("止まりの型の表にある（直す守りがまだ無い＝not_built）", STALL_TYPE_BY_ID.exam_worktree_still === "not_built");
{
  // 点検の台本が事実を集めて渡している（集めないと毎回？のまま）・読むのは exam-night の reflog と係の記録
  const src = readFileSync(join(__dirname, "..", "..", "check-improve-flow.ts"), "utf8");
  t("collectFlowFacts の返す物に examWorktreeMoves がある", /\n\s*examWorktreeMoves: localExamWorktreeMoveFacts\(\),/.test(src));
  t("reflog は exam-night の作業ツリーで読み、係の記録は conductor.log", /worktrees[\\/"', ]+exam-night/.test(src) && src.includes("conductor.log") && /"reflog",\s*"--date=iso-strict"/.test(src));
}

console.log(`exam-worktree-still: ${n} pass / 0 fail`);
