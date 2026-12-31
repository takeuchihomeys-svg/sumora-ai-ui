// 2027-01-01 作業員W2（台帳 #2196＝#2117 の子・統括役 01/01 5時台の決め）: 列の頭の追い越しの単体テスト（LLM も DB も使わない・git も呼ばない）
//   ① 取りの輪は落ちた理由で後ろを止める（exam-queue-flow の pickJob・headBlocks・blocksQueueWhy）
//   ② PC の測りは1回りに1回（onePassMeasure）・③ 飛ばした依頼の理由を捨てない（pickLogLines）
//   ④ 依頼でない早送り（毎朝の1枚・本物の外れの表の関所の前）の守り（exam-worktree-sync の queuePairPin・穴ア）
//   ⑤ 見張りの数え（stall-detectors の queueHeadOrderOf・queueLongWaitsOf）と正本の行（improve-flow-bottlenecks の queue_head_order・stall-types）
//   本番の係の conductor.log の 12/28 00:00Z〜12/31 20:08Z の行（流す・済み・足した・対の後ろ・早送り）をそのまま使う（場所は C:/Users/U に伏せ、済みの長い理由は切った）
// 実行: npx tsx scripts/lib/__tests__/queue-head-order.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { blocksQueueWhy, headBlocks, pickJob, pickLogLines, onePassMeasure, jobSpecificWhy, headBlockByReasonOn, gateOneMeasureOn, type QueueSkip } from "../exam-queue-flow";
import { queuePairPin, decidePairPin, syncExamWorktree, type PairPartnerRun } from "../exam-worktree-sync";
import { queueHeadOrderOf, queueLongWaitsOf, QUEUE_WAIT_RED_HOURS, type QueueWaitJob, type QueuePairCase } from "../stall-detectors";
import { timeGatesOpenAt } from "../exam-conductor-core";
import { queueHeadOrderVerdict, IMPROVE_FLOW_BOTTLENECKS } from "../improve-flow-bottlenecks";
import { STALL_TYPE_BY_ID } from "../stall-types";

let n = 0;
const t = (name: string, ok: boolean, info?: unknown) => { assert.ok(ok, info === undefined ? name : `${name} ${JSON.stringify(info).slice(0, 600)}`); n++; };
const Z = (s: string) => Date.parse(s);
const EN = "C:\\Users\\U\\sumora-ai-ui\\.claude\\worktrees\\exam-night";
const EN2 = "C:/Users/U/sumora-ai-ui/.claude/worktrees/exam-night";
const sha = (h9: string) => h9 + "0".repeat(40 - h9.length);

// 本番の係の conductor.log（12/28 00:00Z〜12/31 20:08Z）
const FIXTURE: string[] = [
  "2026-12-28T00:50:55.870Z 足した: fit-2026-12-28（統括役・・1本の試験）",
  "2026-12-28T00:52:49.502Z 足した: fit-2026-12-28-oa（統括役・・1本の試験）",
  "2026-12-28T06:07:25.925Z 足した: tsc-bundle-eve-1228a（統括役・・rag・1回）",
  "2026-12-28T06:07:32.881Z 流す: tsc-bundle-eve-1228a（統括役・tsc-gh・C:/Users/U/sumora-ai-ui/.claude/worktrees/boss-night-1227・枝 tsc/tsc-bundle-eve-1228a-045918）",
  "2026-12-28T06:10:42.139Z   済み: tsc-bundle-eve-1228a → tsc 型エラー（GitHub・main cac138508 より増えた 10件・6ファイル）",
  "2026-12-28T06:34:16.342Z 足した: tsc-w2-2022-1228（作業員W2・・rag・1回）",
  "2026-12-28T06:34:48.712Z 流す: tsc-w2-2022-1228（作業員W2・tsc-gh・C:/Users/U/tmp/wt-2022・枝 tsc/tsc-w2-2022-1228-656335）",
  "2026-12-28T06:37:56.363Z   済み: tsc-w2-2022-1228 → tsc 0（GitHub）",
  "2026-12-28T07:05:27.061Z 足した: tsc-bundle-eve-1228b（統括役・・rag・1回）",
  "2026-12-28T07:05:46.627Z 流す: tsc-bundle-eve-1228b（統括役・tsc-gh・C:/Users/U/sumora-ai-ui/.claude/worktrees/boss-night-1227・枝 tsc/tsc-bundle-eve-1228b-527055）",
  "2026-12-28T07:08:31.823Z   済み: tsc-bundle-eve-1228b → tsc 型エラー（GitHub・main cac138508 より増えた 4件・3ファイル）",
  "2026-12-28T07:19:43.414Z 足した: tsc-bundle-eve-1228c（統括役・・rag・1回）",
  "2026-12-28T07:19:56.340Z 流す: tsc-bundle-eve-1228c（統括役・tsc-gh・C:/Users/U/sumora-ai-ui/.claude/worktrees/boss-night-1227・枝 tsc/tsc-bundle-eve-1228c-383409）",
  "2026-12-28T07:24:08.676Z   済み: tsc-bundle-eve-1228c → tsc 0（GitHub）",
  "2026-12-28T07:45:16.943Z 足した: rs1893-1228（作業員W2・・1本の試験）",
  "2026-12-28T08:11:49.067Z 足した: nmk1890-off（作業員W2・・1本の試験）",
  "2026-12-28T08:12:17.214Z 足した: nmk1890-on（作業員W2・NEAR_MAP_KEY・1本の試験）",
  "2026-12-28T08:16:35.477Z 足した: w1-1759-cm-off（作業員W1・・1本の試験）",
  "2026-12-28T08:16:57.894Z 足した: w1-1759-cm-on（作業員W1・CONDITION_MAP_LINE・1本の試験）",
  "2026-12-28T08:49:21.616Z 足した: tsc-bundle-eve-1228e（統括役・・rag・1回）",
  "2026-12-28T08:50:01.294Z 流す: tsc-bundle-eve-1228e（統括役・tsc-gh・C:/Users/U/sumora-ai-ui/.claude/worktrees/boss-night-1227・枝 tsc/tsc-bundle-eve-1228e-761611）",
  "2026-12-28T08:54:30.504Z   済み: tsc-bundle-eve-1228e → tsc 型エラー（GitHub・main 071fc2196 より増えた 1件・1ファイル）",
  "2026-12-28T09:16:18.462Z 足した: tsc-bundle-eve-1228f（統括役・・rag・1回）",
  "2026-12-28T09:16:20.748Z 流す: tsc-bundle-eve-1228f（統括役・tsc-gh・C:/Users/U/sumora-ai-ui/.claude/worktrees/boss-night-1227・枝 tsc/tsc-bundle-eve-1228f-378458）",
  "2026-12-28T09:19:29.245Z   済み: tsc-bundle-eve-1228f → tsc 0（GitHub）",
  "2026-12-28T10:08:52.754Z 足した: tsc-bundle-eve-1228g（統括役・・rag・1回）",
  "2026-12-28T10:09:23.529Z 流す: tsc-bundle-eve-1228g（統括役・tsc-gh・C:/Users/U/sumora-ai-ui/.claude/worktrees/boss-night-1227・枝 tsc/tsc-bundle-eve-1228g-532750）",
  "2026-12-28T10:12:26.471Z   済み: tsc-bundle-eve-1228g → tsc 型エラー（GitHub・main 071fc2196 より増えた 1件・1ファイル）",
  "2026-12-28T10:12:30.294Z 流す: rs1893-1228（作業員W2・・1本・C:/Users/U/sumora-ai-ui/.claude/worktrees/exam-night）",
  "2026-12-28T10:14:45.804Z 足した: tsc-bundle-eve-1228h（統括役・・rag・1回）",
  "2026-12-28T10:15:37.230Z 流す: tsc-bundle-eve-1228h（統括役・tsc-gh・C:/Users/U/sumora-ai-ui/.claude/worktrees/boss-night-1227・枝 tsc/tsc-bundle-eve-1228h-885800）",
  "2026-12-28T10:19:19.781Z   済み: tsc-bundle-eve-1228h → tsc 0（GitHub）",
  "2026-12-28T10:45:06.752Z   済み: rs1893-1228 → 流し終えた（採点は依頼者）",
  "2026-12-28T10:45:53.555Z   作業ツリーを origin/main に合わせた（17個進めて 3dd8a9ea2・memory/ の未コミットの md はそのまま）",
  "2026-12-28T10:54:41.392Z 流す: w1-1759-cm-off（作業員W1・・1本・C:/Users/U/sumora-ai-ui/.claude/worktrees/exam-night）",
  "2026-12-28T11:11:15.238Z   済み: w1-1759-cm-off → 流し終えた（採点は依頼者）",
  "2026-12-28T11:32:06.873Z 流す: w1-1759-cm-on（作業員W1・CONDITION_MAP_LINE・1本・C:/Users/U/sumora-ai-ui/.claude/worktrees/exam-night）",
  "2026-12-28T11:48:21.146Z   済み: w1-1759-cm-on → 流し終えた（採点は依頼者）",
  "2026-12-28T13:06:53.572Z 足した: rt-main-1228（係・・1本の試験）",
  "2026-12-28T13:07:07.371Z 足した: rt-on-1228（係・・1本の試験）",
  "2026-12-28T15:35:55.111Z 流す: fit-2026-12-28-oa（統括役・・1本・C:/Users/U/sumora-ai-ui/.claude/worktrees/exam-night）",
  "2026-12-28T15:47:18.602Z   済み: fit-2026-12-28-oa → 流し終えた（採点は依頼者）",
  "2026-12-28T15:47:22.174Z 流す: rt-main-1228（係・・1本・C:/Users/U\\sumora-ai-ui\\.claude\\worktrees\\exam-night）",
  "2026-12-28T18:00:01.818Z   済み: rt-main-1228 → 流し終えた（採点は依頼者）",
  "2026-12-28T18:00:49.043Z   作業ツリーを origin/main に合わせた（1個進めて c2d220905・memory/ の未コミットの md はそのまま）",
  "2026-12-28T18:00:49.047Z 流す: rt-on-1228（係・・1本・C:/Users/U\\sumora-ai-ui\\.claude\\worktrees\\exam-night）",
  "2026-12-28T19:16:54.599Z   済み: rt-on-1228 → 失敗あり（終わりの番号 1）",
  "2026-12-28T19:21:31.904Z 流す: night-oa-2026-12-28（夜の2つ目の目（OpenAI）・（OpenAI のブレイン）・1本・C:/Users/U\\sumora-ai-ui\\.claude\\worktrees\\exam-night）",
  "2026-12-28T19:37:52.978Z   済み: night-oa-2026-12-28 → 流し終えた（採点は依頼者）",
  "2026-12-28T19:38:21.962Z 流す: night-base-2026-12-28（夜の基準・（夜の基準を作る）・1本・C:/Users/U\\sumora-ai-ui\\.claude\\worktrees\\exam-night）",
  "2026-12-28T20:07:09.680Z   済み: night-base-2026-12-28 → 流し終えた（採点は依頼者）",
  "2026-12-29T01:17:53.702Z 足した: shd1229-off（統括役・・1本の試験）",
  "2026-12-29T01:18:19.324Z 足した: shd1229-bp（統括役・APPLY_ROUTE_BACKPLAN・1本の試験）",
  "2026-12-29T01:18:41.172Z 足した: shd1229-bare（統括役・CONDITION_TIERS_BARE_UNITS・1本の試験）",
  "2026-12-29T01:19:03.306Z 足した: shd1229-tas（統括役・CONDITION_TIERS_TURN_AGE_SIZE・1本の試験）",
  "2026-12-29T01:19:25.284Z 足した: shd1229-unsc（統括役・UNSCORED_WISH_LINE・1本の試験）",
  "2026-12-29T01:19:45.644Z 足した: shd1229-img（統括役・CONDITION_TIERS_IMAGE・1本の試験）",
  "2026-12-29T01:20:05.540Z 足した: shd1229-scn（統括役・SENT_CONFIRMED_NOTE・1本の試験）",
  "2026-12-29T01:21:39.581Z 足した: tsc-bundle-day-1229a（統括役・・rag・1回）",
  "2026-12-29T01:22:06.747Z 流す: tsc-bundle-day-1229a（統括役・tsc-gh・C:/Users/U/sumora-ai-ui/.claude/worktrees/boss-night-1227・枝 tsc/tsc-bundle-day-1229a-299568）",
  "2026-12-29T01:26:01.124Z   済み: tsc-bundle-day-1229a → tsc 型エラー（GitHub・main c2d220905 より増えた 4件・3ファイル）",
  "2026-12-29T01:29:36.305Z 足した: tsc-bundle-day-1229b（統括役・・rag・1回）",
  "2026-12-29T01:30:34.384Z 流す: tsc-bundle-day-1229b（統括役・tsc-gh・C:/Users/U/sumora-ai-ui/.claude/worktrees/boss-night-1227・枝 tsc/tsc-bundle-day-1229b-776280）",
  "2026-12-29T01:33:40.359Z   済み: tsc-bundle-day-1229b → tsc 0（GitHub）",
  "2026-12-29T02:11:52.928Z 足した: tsc-bundle-eve-1229a（統括役・・rag・1回）",
  "2026-12-29T02:12:20.169Z 流す: tsc-bundle-eve-1229a（統括役・tsc-gh・C:/Users/U/sumora-ai-ui/.claude/worktrees/boss-night-1227・枝 tsc/tsc-bundle-eve-1229a-312917）",
  "2026-12-29T02:16:06.360Z   済み: tsc-bundle-eve-1229a → tsc 0（GitHub）",
  "2026-12-29T02:37:12.800Z 足した: tsc-bundle-eve-1229b（統括役・・rag・1回）",
  "2026-12-29T02:38:14.483Z 流す: tsc-bundle-eve-1229b（統括役・tsc-gh・C:/Users/U/sumora-ai-ui/.claude/worktrees/boss-night-1227・枝 tsc/tsc-bundle-eve-1229b-832791）",
  "2026-12-29T02:41:38.149Z   済み: tsc-bundle-eve-1229b → tsc 0（GitHub）",
  "2026-12-29T02:53:26.384Z 足した: cat1943e-off（作業員W1・AIX_CATALOG_DECIDED・1本の試験）",
  "2026-12-29T02:56:06.408Z 足した: cat1943e-off（作業員W1・AIX_CATALOG_DECIDED・1本の試験）",
  "2026-12-29T02:56:24.878Z 足した: cat1943e-on（作業員W1・AIX_CATALOG_DECIDED・1本の試験）",
  "2026-12-29T03:48:49.796Z 足した: se1964-off（作業員W1・STATION_EXPECT_LINE・1本の試験）",
  "2026-12-29T03:49:36.463Z 足した: se1964-on（作業員W1・STATION_EXPECT_LINE・1本の試験）",
  "2026-12-29T04:22:43.916Z 足した: tsc-bundle-eve2-1229a（統括役・・rag・1回）",
  "2026-12-29T04:23:01.406Z 流す: tsc-bundle-eve2-1229a（統括役・tsc-gh・C:/Users/U/sumora-ai-ui/.claude/worktrees/boss-night-1227・枝 tsc/tsc-bundle-eve2-1229a-163906）",
  "2026-12-29T04:26:55.633Z 流す: nmk1890-off（作業員W2・・1本・C:/Users/U/sumora-ai-ui/.claude/worktrees/exam-night）",
  "2026-12-29T04:27:13.981Z   済み: tsc-bundle-eve2-1229a → tsc 0（GitHub）",
  "2026-12-29T04:35:38.410Z 足した: tsc-bundle-eve2-1229b（統括役・・rag・1回）",
  "2026-12-29T04:36:19.909Z 流す: tsc-bundle-eve2-1229b（統括役・tsc-gh・C:/Users/U/sumora-ai-ui/.claude/worktrees/boss-night-1227・枝 tsc/tsc-bundle-eve2-1229b-938405）",
  "2026-12-29T04:40:02.722Z   済み: tsc-bundle-eve2-1229b → tsc 0（GitHub）",
  "2026-12-29T04:50:52.086Z   済み: nmk1890-off → 流し終えた（採点は依頼者）",
  "2026-12-29T04:50:58.563Z 流す: nmk1890-on（作業員W2・NEAR_MAP_KEY・1本・C:/Users/U/sumora-ai-ui/.claude/worktrees/exam-night）",
  "2026-12-29T04:52:30.116Z 足した: tsc-bundle-eve2-1229c（統括役・・rag・1回）",
  "2026-12-29T04:52:49.491Z 流す: tsc-bundle-eve2-1229c（統括役・tsc-gh・C:/Users/U/sumora-ai-ui/.claude/worktrees/boss-night-1227・枝 tsc/tsc-bundle-eve2-1229c-950111）",
  "2026-12-29T04:56:13.318Z   済み: tsc-bundle-eve2-1229c → tsc 型エラー（GitHub・main 74b702738 より増えた 1件・1ファイル）",
  "2026-12-29T04:57:29.049Z 足した: tsc-bundle-eve2-1229d（統括役・・rag・1回）",
  "2026-12-29T04:57:40.436Z 流す: tsc-bundle-eve2-1229d（統括役・tsc-gh・C:/Users/U/sumora-ai-ui/.claude/worktrees/boss-night-1227・枝 tsc/tsc-bundle-eve2-1229d-249040）",
  "2026-12-29T05:01:07.236Z   済み: tsc-bundle-eve2-1229d → tsc 0（GitHub）",
  "2026-12-29T05:15:33.202Z   済み: nmk1890-on → 流し終えた（採点は依頼者）",
  "2026-12-29T05:22:26.436Z 足した: tsc-bundle-eve2-1229e（統括役・・rag・1回）",
  "2026-12-29T05:22:42.200Z 流す: tsc-bundle-eve2-1229e（統括役・tsc-gh・C:/Users/U/sumora-ai-ui/.claude/worktrees/boss-night-1227・枝 tsc/tsc-bundle-eve2-1229e-746429）",
  "2026-12-29T05:26:54.120Z   済み: tsc-bundle-eve2-1229e → tsc 0（GitHub）",
  "2026-12-29T07:42:50.804Z 足した: tsc-bundle-eve2-1229f（統括役・・rag・1回）",
  "2026-12-29T07:43:33.711Z 流す: tsc-bundle-eve2-1229f（統括役・tsc-gh・C:/Users/U/sumora-ai-ui/.claude/worktrees/boss-night-1227・枝 tsc/tsc-bundle-eve2-1229f-170797）",
  "2026-12-29T07:48:01.822Z   済み: tsc-bundle-eve2-1229f → tsc 0（GitHub）",
  "2026-12-29T07:53:05.147Z 足した: tsc-bundle-eve2-1229g（統括役・・rag・1回）",
  "2026-12-29T07:53:06.310Z 流す: tsc-bundle-eve2-1229g（統括役・tsc-gh・C:/Users/U/sumora-ai-ui/.claude/worktrees/boss-night-1227・枝 tsc/tsc-bundle-eve2-1229g-785134）",
  "2026-12-29T07:56:32.762Z   済み: tsc-bundle-eve2-1229g → tsc 0（GitHub）",
  "2026-12-29T10:19:00.938Z 流す: nmk1890r-off-1229（作業員W2・・1本・C:/Users/U/sumora-ai-ui/.claude/worktrees/exam-night）",
  "2026-12-29T10:43:12.220Z   済み: nmk1890r-off-1229 → 流し終えた（採点は依頼者）",
  "2026-12-29T10:43:14.458Z   対の後ろ: 前の組 nmk1890r-off-1229 と同じ版 ad09680c4 のまま流す（早送りしない・2つの組を同じ版で比べる・止める EXAM_PAIR_PIN=off）",
  "2026-12-29T10:59:06.266Z 流す: nmk1890r-on-1229（作業員W2・NEAR_MAP_KEY・1本・C:/Users/U/sumora-ai-ui/.claude/worktrees/exam-night）",
  "2026-12-29T11:24:05.446Z   済み: nmk1890r-on-1229 → 流し終えた（採点は依頼者）",
  "2026-12-29T13:06:27.834Z 足した: rt-main-1229（係・・1本の試験）",
  "2026-12-29T15:55:35.374Z 流す: vo2008-off-1229（作業員W2・APPEAL_POSITIVE_VIEWING_OPTIONAL・1本・C:/Users/U/sumora-ai-ui/.claude/worktrees/exam-night）",
  "2026-12-29T16:00:27.243Z   済み: vo2008-off-1229 → 流し終えた（採点は依頼者）",
  "2026-12-29T16:00:29.391Z   対の後ろ: 前の組 vo2008-off-1229 と同じ版 ad09680c4 のまま流す（早送りしない・2つの組を同じ版で比べる・止める EXAM_PAIR_PIN=off）",
  "2026-12-29T16:03:33.398Z 流す: vo2008-on-1229（作業員W2・APPEAL_POSITIVE_VIEWING_OPTIONAL・1本・C:/Users/U/sumora-ai-ui/.claude/worktrees/exam-night）",
  "2026-12-29T16:07:38.635Z   済み: vo2008-on-1229 → 流し終えた（採点は依頼者）",
  "2026-12-29T16:07:42.990Z 流す: rs1893-1229（作業員W2・・1本・C:/Users/U/sumora-ai-ui/.claude/worktrees/exam-night）",
  "2026-12-29T16:11:39.795Z 足した: fit-p1-2026-12-29-oa（作業員W2・・1本の試験）",
  "2026-12-29T16:23:17.518Z   済み: rs1893-1229 → 流し終えた（採点は依頼者）",
  "2026-12-29T16:23:53.393Z 流す: rt-main-1229（係・・1本・C:/Users/U\\sumora-ai-ui\\.claude\\worktrees\\exam-night）",
  "2026-12-29T18:12:53.874Z   済み: rt-main-1229 → 流し終えた（採点は依頼者）",
  "2026-12-29T18:19:39.436Z 流す: cat1943e-off（作業員W1・AIX_CATALOG_DECIDED・1本・C:/Users/U/sumora-ai-ui/.claude/worktrees/exam-night）",
  "2026-12-29T18:35:36.756Z   済み: cat1943e-off → 流し終えた（採点は依頼者）",
  "2026-12-29T18:35:38.986Z   対の後ろ: 前の組 cat1943e-off と同じ版 ad09680c4 のまま流す（早送りしない・2つの組を同じ版で比べる・止める EXAM_PAIR_PIN=off）",
  "2026-12-29T18:41:32.312Z 流す: cat1943e-on（作業員W1・AIX_CATALOG_DECIDED・1本・C:/Users/U/sumora-ai-ui/.claude/worktrees/exam-night）",
  "2026-12-29T18:56:15.932Z   済み: cat1943e-on → 流し終えた（採点は依頼者）",
  "2026-12-29T18:56:21.380Z 流す: fit-p1-2026-12-29-oa（作業員W2・・1本・C:/Users/U/sumora-ai-ui/.claude/worktrees/exam-night）",
  "2026-12-29T18:56:26.164Z   済み: fit-p1-2026-12-29-oa → 失敗あり（終わりの番号 1）",
  "2026-12-29T18:56:29.180Z 流す: night-base-2026-12-29（夜の基準・（夜の基準を作る）・1本・C:/Users/U\\sumora-ai-ui\\.claude\\worktrees\\exam-night）",
  "2026-12-29T19:08:26.449Z 足した: fit-p1-2026-12-29-oa-r1（作業員W2・・1本の試験）",
  "2026-12-29T19:41:23.755Z   済み: night-base-2026-12-29 → 流し終えた（採点は依頼者）",
  "2026-12-29T19:42:42.039Z 流す: fit-p1-2026-12-29-oa-r1（作業員W2・・1本・C:/Users/U/sumora-ai-ui/.claude/worktrees/exam-night）",
  "2026-12-29T19:45:28.242Z 足した: rt-on-1229（統括役・・1本の試験）",
  "2026-12-29T19:47:10.174Z   済み: fit-p1-2026-12-29-oa-r1 → 失敗あり（終わりの番号 1）",
  "2026-12-29T19:47:33.057Z   対の後ろ: 前の組 rt-main-1229 と同じ版 ad09680c4 のまま流す（早送りしない・2つの組を同じ版で比べる・止める EXAM_PAIR_PIN=off）",
  "2026-12-29T19:47:33.096Z 流す: rt-on-1229（統括役・・1本・C:/Users/U\\sumora-ai-ui\\.claude\\worktrees\\exam-night）",
  "2026-12-29T19:55:53.871Z   済み: rt-on-1229 → 失敗あり（終わりの番号 1）",
  "2026-12-29T22:25:40.934Z 足した: tsc-bundle-1230（統括役・・rag・1回）",
  "2026-12-29T22:26:03.120Z 流す: tsc-bundle-1230（統括役・tsc-gh・C:/Users/U/sumora-ai-ui/.claude/worktrees/boss-night-1227・枝 tsc/tsc-bundle-1230-140924）",
  "2026-12-29T22:29:34.904Z   済み: tsc-bundle-1230 → tsc 型エラー（GitHub・main ad09680c4 より増えた 1件・1ファイル）",
  "2026-12-29T22:31:11.587Z 足した: tsc-bundle-1230b（統括役・・rag・1回）",
  "2026-12-29T22:31:13.311Z 流す: tsc-bundle-1230b（統括役・tsc-gh・C:/Users/U/sumora-ai-ui/.claude/worktrees/boss-night-1227・枝 tsc/tsc-bundle-1230b-471579）",
  "2026-12-29T22:34:16.273Z   済み: tsc-bundle-1230b → tsc 0（GitHub）",
  "2026-12-29T22:35:18.988Z 足した: tsc-bundle-1230c（統括役・・rag・1回）",
  "2026-12-29T22:35:32.254Z 流す: tsc-bundle-1230c（統括役・tsc-gh・C:/Users/U/sumora-ai-ui/.claude/worktrees/boss-night-1227・枝 tsc/tsc-bundle-1230c-718985）",
  "2026-12-29T22:39:35.662Z   済み: tsc-bundle-1230c → tsc 0（GitHub）",
  "2026-12-29T22:40:19.194Z 足した: tsc-bundle-1230d（統括役・・rag・1回）",
  "2026-12-29T22:40:50.092Z 流す: tsc-bundle-1230d（統括役・tsc-gh・C:/Users/U/sumora-ai-ui/.claude/worktrees/boss-night-1227・枝 tsc/tsc-bundle-1230d-019189）",
  "2026-12-29T22:44:52.080Z   済み: tsc-bundle-1230d → tsc 0（GitHub）",
  "2026-12-29T22:47:19.678Z 足した: tsc-bundle-1230e（統括役・・rag・1回）",
  "2026-12-29T22:48:15.171Z 流す: tsc-bundle-1230e（統括役・tsc-gh・C:/Users/U/sumora-ai-ui/.claude/worktrees/boss-night-1227・枝 tsc/tsc-bundle-1230e-439675）",
  "2026-12-29T22:52:21.567Z   済み: tsc-bundle-1230e → tsc 0（GitHub）",
  "2026-12-29T23:57:38.457Z 足した: 1230f（統括役・・rag・1回）",
  "2026-12-29T23:58:37.182Z 流す: 1230f（統括役・tsc-gh・C:/Users/U/sumora-ai-ui/.claude/worktrees/boss-night-1227・枝 tsc/1230f-658452）",
  "2026-12-30T00:02:42.849Z   済み: 1230f → tsc 0（GitHub）",
  "2026-12-30T02:13:30.448Z 足した: 1230g（統括役・・rag・1回）",
  "2026-12-30T02:13:36.030Z 流す: 1230g（統括役・tsc-gh・C:/Users/U/sumora-ai-ui/.claude/worktrees/boss-night-1227・枝 tsc/1230g-810442）",
  "2026-12-30T02:16:37.812Z   済み: 1230g → tsc 型エラー（GitHub・main e8f1521f8 より増えた 3件・2ファイル）",
  "2026-12-30T03:00:54.666Z 足した: nmk1890s-off-1230（作業員W2・・1本の試験）",
  "2026-12-30T03:01:24.036Z 足した: nmk1890s-on-1230（作業員W2・NEAR_MAP_KEY・1本の試験）",
  "2026-12-30T03:01:54.652Z 足した: frs-oa-2026-12-29（作業員W2・・1本の試験）",
  "2026-12-30T03:02:33.023Z 足した: vo2008-off-1230（作業員W2・APPEAL_POSITIVE_VIEWING_OPTIONAL・1本の試験）",
  "2026-12-30T03:02:58.639Z 足した: vo2008-on-1230（作業員W2・APPEAL_POSITIVE_VIEWING_OPTIONAL・1本の試験）",
  "2026-12-30T03:31:12.312Z 足した: 1230h（統括役・・rag・1回）",
  "2026-12-30T03:32:23.706Z 流す: 1230h（統括役・tsc-gh・C:/Users/U/sumora-ai-ui/.claude/worktrees/boss-night-1227・枝 tsc/1230h-472299）",
  "2026-12-30T03:35:37.456Z   済み: 1230h → tsc 型エラー（GitHub・main e8f1521f8 より増えた 1件・1ファイル）",
  "2026-12-30T03:37:29.041Z 足した: 1230i（統括役・・rag・1回）",
  "2026-12-30T03:37:51.956Z 流す: 1230i（統括役・tsc-gh・C:/Users/U/sumora-ai-ui/.claude/worktrees/boss-night-1227・枝 tsc/1230i-849035）",
  "2026-12-30T03:38:54.684Z 足した: rf1771-off-1230（作業員W1・BRAIN_AIX_REGISTRY_FACTS・1本の試験）",
  "2026-12-30T03:39:21.342Z 足した: rf1771-on-1230（作業員W1・BRAIN_AIX_REGISTRY_FACTS・1本の試験）",
  "2026-12-30T03:41:57.246Z   済み: 1230i → tsc 0（GitHub）",
  "2026-12-30T03:49:42.743Z 足した: q003r-off-1230（作業員W1・AIX_CATALOG_DECIDED・1本の試験）",
  "2026-12-30T03:49:57.300Z 足した: q003r-on-1230（作業員W1・AIX_CATALOG_DECIDED・1本の試験）",
  "2026-12-30T04:30:20.821Z   作業ツリーを origin/main に合わせた（28個進めて 439c3b934・memory/ の未コミットの md はそのまま）",
  "2026-12-30T04:37:02.029Z 流す: nmk1890s-off-1230（作業員W2・・1本・C:/Users/U/sumora-ai-ui/.claude/worktrees/exam-night）",
  "2026-12-30T05:00:20.724Z   済み: nmk1890s-off-1230 → 流し終えた（採点は依頼者）",
  "2026-12-30T05:00:23.213Z   対の後ろ: 前の組 nmk1890s-off-1230 と同じ版 439c3b934 のまま流す（早送りしない・2つの組を同じ版で比べる・止める EXAM_PAIR_PIN=off）",
  "2026-12-30T05:05:54.567Z 流す: nmk1890s-on-1230（作業員W2・NEAR_MAP_KEY・1本・C:/Users/U/sumora-ai-ui/.claude/worktrees/exam-night）",
  "2026-12-30T05:25:19.367Z   済み: nmk1890s-on-1230 → 流し終えた（採点は依頼者）",
  "2026-12-30T05:33:42.833Z 足した: 1230j（統括役・・rag・1回）",
  "2026-12-30T05:33:58.576Z 流す: 1230j（統括役・tsc-gh・C:/Users/U/sumora-ai-ui/.claude/worktrees/boss-night-1227・枝 tsc/1230j-822825）",
  "2026-12-30T05:37:22.355Z   済み: 1230j → tsc 0（GitHub）",
  "2026-12-30T05:47:54.994Z 流す: frs-oa-2026-12-29（作業員W2・・1本・C:/Users/U/sumora-ai-ui/.claude/worktrees/exam-night）",
  "2026-12-30T05:57:29.818Z 足した: 1230k（統括役・・rag・1回）",
  "2026-12-30T05:57:41.634Z 流す: 1230k（統括役・tsc-gh・C:/Users/U/sumora-ai-ui/.claude/worktrees/boss-night-1227・枝 tsc/1230k-249807）",
  "2026-12-30T06:01:44.175Z   済み: 1230k → tsc 0（GitHub）",
  "2026-12-30T06:32:02.094Z   済み: frs-oa-2026-12-29 → 流し終えた（採点は依頼者）",
  "2026-12-30T06:37:23.078Z 足した: fit-2026-12-30-oa（作業員W2・・1本の試験）",
  "2026-12-30T07:12:59.246Z 足した: 1230l（統括役・・rag・1回）",
  "2026-12-30T07:13:08.138Z 流す: 1230l（統括役・tsc-gh・C:/Users/U/sumora-ai-ui/.claude/worktrees/boss-night-1227・枝 tsc/1230l-779231）",
  "2026-12-30T07:17:43.780Z   済み: 1230l → tsc 0（GitHub）",
  "2026-12-30T07:57:26.483Z 足した: 1230m（統括役・・rag・1回）",
  "2026-12-30T07:57:38.053Z 流す: 1230m（統括役・tsc-gh・C:/Users/U/sumora-ai-ui/.claude/worktrees/boss-night-1227・枝 tsc/1230m-446475）",
  "2026-12-30T08:01:03.143Z   済み: 1230m → tsc 0（GitHub）",
  "2026-12-30T08:07:35.660Z 足した: 1230n（統括役・・rag・1回）",
  "2026-12-30T08:08:29.616Z 流す: 1230n（統括役・tsc-gh・C:/Users/U/sumora-ai-ui/.claude/worktrees/boss-night-1227・枝 tsc/1230n-055653）",
  "2026-12-30T08:12:01.331Z   済み: 1230n → tsc 0（GitHub）",
  "2026-12-30T10:04:03.427Z 足した: tsc-bundle-1230o（統括役・・rag・1回）",
  "2026-12-30T10:04:20.319Z 流す: tsc-bundle-1230o（統括役・tsc-gh・C:/Users/U/sumora-ai-ui/.claude/worktrees/boss-night-1227・枝 tsc/tsc-bundle-1230o-043414）",
  "2026-12-30T10:07:10.657Z   済み: tsc-bundle-1230o → tsc 0（GitHub）",
  "2026-12-30T10:11:35.562Z 足した: tsc-bundle-1230p（統括役・・rag・1回）",
  "2026-12-30T10:11:42.983Z 流す: tsc-bundle-1230p（統括役・tsc-gh・C:/Users/U/sumora-ai-ui/.claude/worktrees/boss-night-1227・枝 tsc/tsc-bundle-1230p-495552）",
  "2026-12-30T10:15:22.953Z   済み: tsc-bundle-1230p → tsc 0（GitHub）",
  "2026-12-30T13:05:14.637Z 足した: rt-main-1230（係・・1本の試験）",
  "2026-12-30T13:48:26.277Z 足した: fit-p1-2026-12-30-oa-r2（作業員W2・・1本の試験）",
  "2026-12-30T15:50:12.128Z 流す: vo2008-off-1230（作業員W2・APPEAL_POSITIVE_VIEWING_OPTIONAL・1本・C:/Users/U/sumora-ai-ui/.claude/worktrees/exam-night）",
  "2026-12-30T15:54:48.118Z   済み: vo2008-off-1230 → 失敗あり（終わりの番号 1）",
  "2026-12-30T15:54:55.041Z   対の後ろ: 前の組 vo2008-off-1230 と同じ版 cead28b90 のまま流す（早送りしない・2つの組を同じ版で比べる・止める EXAM_PAIR_PIN=off）",
  "2026-12-30T15:58:17.234Z 流す: vo2008-on-1230（作業員W2・APPEAL_POSITIVE_VIEWING_OPTIONAL・1本・C:/Users/U/sumora-ai-ui/.claude/worktrees/exam-night）",
  "2026-12-30T16:03:56.585Z   済み: vo2008-on-1230 → 失敗あり（終わりの番号 1）",
  "2026-12-30T16:12:24.549Z 流す: rf1771-off-1230（作業員W1・BRAIN_AIX_REGISTRY_FACTS・1本・C:/Users/U/sumora-ai-ui/.claude/worktrees/exam-night）",
  "2026-12-30T16:30:38.260Z   済み: rf1771-off-1230 → 失敗あり（終わりの番号 1）",
  "2026-12-30T16:31:30.726Z   対の後ろ: 前の組 rf1771-off-1230 と同じ版 cead28b90 のまま流す（早送りしない・2つの組を同じ版で比べる・止める EXAM_PAIR_PIN=off）",
  "2026-12-30T16:39:16.428Z 流す: rf1771-on-1230（作業員W1・BRAIN_AIX_REGISTRY_FACTS・1本・C:/Users/U/sumora-ai-ui/.claude/worktrees/exam-night）",
  "2026-12-30T16:53:42.013Z 足した: tsc-2065-1231（統括役・・rag・1回）",
  "2026-12-30T16:53:52.299Z 流す: tsc-2065-1231（統括役・tsc-gh・C:/Users/U/sumora-ai-ui/.claude/worktrees/boss-night-1227・枝 tsc/tsc-2065-1231-621994）",
  "2026-12-30T16:55:20.676Z 足した: tsc-2065-1231b（統括役・・rag・1回）",
  "2026-12-30T16:56:13.058Z 流す: tsc-2065-1231b（統括役・tsc-gh・C:/Users/U/sumora-ai-ui/.claude/worktrees/boss-night-1227・枝 tsc/tsc-2065-1231b-720664）",
  "2026-12-30T16:56:49.970Z   済み: rf1771-on-1230 → 失敗あり（終わりの番号 1）",
  "2026-12-30T16:58:55.184Z 流す: q003r-off-1230（作業員W1・AIX_CATALOG_DECIDED・1本・C:/Users/U/sumora-ai-ui/.claude/worktrees/exam-night）",
  "2026-12-30T17:00:23.239Z   済み: tsc-2065-1231b → tsc 0（GitHub）",
  "2026-12-30T17:01:24.247Z   済み: q003r-off-1230 → 流し終えた（採点は依頼者）",
  "2026-12-30T17:01:34.547Z   対の後ろ: 前の組 q003r-off-1230 と同じ版 cead28b90 のまま流す（早送りしない・2つの組を同じ版で比べる・止める EXAM_PAIR_PIN=off）",
  "2026-12-30T17:03:17.486Z 流す: q003r-on-1230（作業員W1・AIX_CATALOG_DECIDED・1本・C:/Users/U/sumora-ai-ui/.claude/worktrees/exam-night）",
  "2026-12-30T17:05:38.070Z   済み: q003r-on-1230 → 流し終えた（採点は依頼者）",
  "2026-12-30T17:05:51.247Z 流す: fit-2026-12-30-oa（作業員W2・・1本・C:/Users/U/sumora-ai-ui/.claude/worktrees/exam-night）",
  "2026-12-30T17:11:49.013Z   済み: fit-2026-12-30-oa → 流し終えた（採点は依頼者）",
  "2026-12-30T17:32:15.619Z 流す: rt-main-1230（係・・1本・C:/Users/U\\sumora-ai-ui\\.claude\\worktrees\\exam-night）",
  "2026-12-30T18:37:34.913Z 足した: rt-on-1230（統括役・・1本の試験）",
  "2026-12-30T19:15:31.800Z   済み: rt-main-1230 → 流し終えた（採点は依頼者）",
  "2026-12-30T19:15:55.400Z   対の後ろ: 前の組 rt-main-1230 と同じ版 cead28b90 のまま流す（早送りしない・2つの組を同じ版で比べる・止める EXAM_PAIR_PIN=off）",
  "2026-12-30T19:15:55.467Z 流す: rt-on-1230（統括役・・1本・C:/Users/U/sumora-ai-ui/.claude/worktrees/exam-night）",
  "2026-12-30T20:06:23.397Z   済み: rt-on-1230 → 流し終えた（採点は依頼者）",
  "2026-12-30T20:07:26.829Z 流す: night-base-2026-12-30（夜の基準・（夜の基準を作る）・1本・C:/Users/U\\sumora-ai-ui\\.claude\\worktrees\\exam-night）",
  "2026-12-30T21:00:05.117Z   済み: night-base-2026-12-30 → 流し終えた（採点は依頼者）",
  "2026-12-30T21:01:29.327Z 流す: fit-p1-2026-12-30-oa-r2（作業員W2・・1本・C:/Users/U/sumora-ai-ui/.claude/worktrees/exam-night）",
  "2026-12-30T21:04:31.855Z   済み: fit-p1-2026-12-30-oa-r2 → 流し終えた（採点は依頼者）",
  "2026-12-30T21:38:21.735Z 足した: fin-mindset-gap-near-only-1231（統括役（自動・#2059）・MINDSET_GAP_NEAR_ONLY・q553,q662,q671,q003,q638,q001・1回）",
  "2026-12-30T21:39:43.130Z 足した: fin-aims-after-aix-too-1231（統括役（自動・#2059）・AIMS_AFTER_AIX_TOO・q580,q045,q587,q581・1回）",
  "2026-12-30T21:40:04.461Z 足した: tsc-bundle-1231a（統括役・・rag・1回）",
  "2026-12-30T21:40:52.213Z 流す: tsc-bundle-1231a（統括役・tsc-gh・C:/Users/U/sumora-ai-ui/.claude/worktrees/boss-night-1227・枝 tsc/tsc-bundle-1231a-804447）",
  "2026-12-30T21:44:19.763Z   済み: tsc-bundle-1231a → tsc 型エラー（GitHub・main cead28b90 より増えた 9件・7ファイル）",
  "2026-12-30T22:03:45.700Z 足した: tsc-bundle-1231b（統括役・・rag・1回）",
  "2026-12-30T22:03:55.576Z 流す: tsc-bundle-1231b（統括役・tsc-gh・C:/Users/U/sumora-ai-ui/.claude/worktrees/boss-night-1227・枝 tsc/tsc-bundle-1231b-225689）",
  "2026-12-30T22:06:41.182Z   済み: tsc-bundle-1231b → tsc 0（GitHub）",
  "2026-12-30T22:25:37.522Z 足した: tsc-bundle-1231c（統括役・・rag・1回）",
  "2026-12-30T22:26:43.590Z 流す: tsc-bundle-1231c（統括役・tsc-gh・C:/Users/U/sumora-ai-ui/.claude/worktrees/boss-night-1227・枝 tsc/tsc-bundle-1231c-537507）",
  "2026-12-30T22:30:18.350Z   済み: tsc-bundle-1231c → tsc 0（GitHub）",
  "2026-12-30T22:34:02.887Z 足した: tsc-bundle-1231d（統括役・・rag・1回）",
  "2026-12-30T22:35:00.323Z 流す: tsc-bundle-1231d（統括役・tsc-gh・C:/Users/U/sumora-ai-ui/.claude/worktrees/boss-night-1227・枝 tsc/tsc-bundle-1231d-042872）",
  "2026-12-30T22:39:05.581Z   済み: tsc-bundle-1231d → tsc 0（GitHub）",
  "2026-12-30T22:40:49.406Z 足した: tsc-bundle-1231e（統括役・・rag・1回）",
  "2026-12-30T22:41:24.276Z 流す: tsc-bundle-1231e（統括役・tsc-gh・C:/Users/U/sumora-ai-ui/.claude/worktrees/boss-night-1227・枝 tsc/tsc-bundle-1231e-449395）",
  "2026-12-30T22:45:27.199Z   済み: tsc-bundle-1231e → tsc 0（GitHub）",
  "2026-12-30T23:04:21.282Z 足した: tsc-bundle-1231f（統括役・・rag・1回）",
  "2026-12-30T23:04:36.798Z 流す: tsc-bundle-1231f（統括役・tsc-gh・C:/Users/U/sumora-ai-ui/.claude/worktrees/boss-night-1227・枝 tsc/tsc-bundle-1231f-861270）",
  "2026-12-30T23:09:02.841Z   済み: tsc-bundle-1231f → tsc 0（GitHub）",
  "2026-12-30T23:26:20.167Z 足した: tsc-bundle-1231g（統括役・・rag・1回）",
  "2026-12-30T23:26:28.688Z 流す: tsc-bundle-1231g（統括役・tsc-gh・C:/Users/U/sumora-ai-ui/.claude/worktrees/boss-night-1227・枝 tsc/tsc-bundle-1231g-180153）",
  "2026-12-30T23:30:49.906Z   済み: tsc-bundle-1231g → tsc 0（GitHub）",
  "2026-12-30T23:43:23.691Z 足した: tsc-bundle-1231h（統括役・・rag・1回）",
  "2026-12-30T23:43:41.774Z 流す: tsc-bundle-1231h（統括役・tsc-gh・C:/Users/U/sumora-ai-ui/.claude/worktrees/boss-night-1227・枝 tsc/tsc-bundle-1231h-203680）",
  "2026-12-30T23:47:46.658Z   済み: tsc-bundle-1231h → tsc 0（GitHub）",
  "2026-12-31T00:05:36.699Z 足した: f60-off-1231（統括役・・1本の試験）",
  "2026-12-31T00:11:41.143Z 足した: f60-off-1231（統括役・・1本の試験）",
  "2026-12-31T00:12:08.640Z 足した: f60-on-1231（統括役・・1本の試験）",
  "2026-12-31T00:48:31.456Z 足した: shd1231-off（統括役・・1本の試験）",
  "2026-12-31T00:48:52.295Z 足した: shd1231-bp（統括役・APPLY_ROUTE_BACKPLAN・1本の試験）",
  "2026-12-31T00:49:13.224Z 足した: shd1231-bare（統括役・CONDITION_TIERS_BARE_UNITS・1本の試験）",
  "2026-12-31T00:49:35.576Z 足した: shd1231-img（統括役・CONDITION_TIERS_IMAGE・1本の試験）",
  "2026-12-31T02:10:51.436Z 足した: tsc-bundle-1231i（統括役・・rag・1回）",
  "2026-12-31T02:11:53.976Z 流す: tsc-bundle-1231i（統括役・tsc-gh・C:/Users/U/sumora-ai-ui/.claude/worktrees/boss-night-1227・枝 tsc/tsc-bundle-1231i-051424）",
  "2026-12-31T02:15:22.347Z   済み: tsc-bundle-1231i → tsc 型エラー（GitHub・main f19fd95cd より増えた 1件・1ファイル）",
  "2026-12-31T02:30:07.775Z 足した: tsc-bundle-1231j（統括役・・rag・1回）",
  "2026-12-31T02:30:56.024Z 流す: tsc-bundle-1231j（統括役・tsc-gh・C:/Users/U/sumora-ai-ui/.claude/worktrees/boss-night-1227・枝 tsc/tsc-bundle-1231j-207760）",
  "2026-12-31T02:34:24.821Z   済み: tsc-bundle-1231j → tsc 0（GitHub）",
  "2026-12-31T02:50:20.355Z 足した: tsc-bundle-1231k（統括役・・rag・1回）",
  "2026-12-31T02:50:59.336Z 流す: tsc-bundle-1231k（統括役・tsc-gh・C:/Users/U/sumora-ai-ui/.claude/worktrees/boss-night-1227・枝 tsc/tsc-bundle-1231k-420339）",
  "2026-12-31T02:55:10.652Z   済み: tsc-bundle-1231k → tsc 0（GitHub）",
  "2026-12-31T03:02:21.207Z 足した: rsn2-probe-off-1231（作業員W2・・1本の試験）",
  "2026-12-31T03:03:40.795Z 足した: tsc-bundle-1231l（統括役・・rag・1回）",
  "2026-12-31T03:04:18.362Z 流す: tsc-bundle-1231l（統括役・tsc-gh・C:/Users/U/sumora-ai-ui/.claude/worktrees/boss-night-1227・枝 tsc/tsc-bundle-1231l-220780）",
  "2026-12-31T03:07:18.435Z   済み: tsc-bundle-1231l → tsc 0（GitHub）",
  "2026-12-31T03:10:05.997Z 足した: rsn2-probe-on-1231（作業員W2・・1本の試験）",
  "2026-12-31T03:29:31.979Z 足した: tsc-bundle-1231m（統括役・・rag・1回）",
  "2026-12-31T03:29:40.170Z 流す: tsc-bundle-1231m（統括役・tsc-gh・C:/Users/U/sumora-ai-ui/.claude/worktrees/boss-night-1227・枝 tsc/tsc-bundle-1231m-771960）",
  "2026-12-31T03:32:24.168Z   済み: tsc-bundle-1231m → tsc 0（GitHub）",
  "2026-12-31T03:41:31.033Z 足した: tsc-bundle-1231n（統括役・・rag・1回）",
  "2026-12-31T03:42:00.532Z 流す: tsc-bundle-1231n（統括役・tsc-gh・C:/Users/U/sumora-ai-ui/.claude/worktrees/boss-night-1227・枝 tsc/tsc-bundle-1231n-491022）",
  "2026-12-31T03:45:53.193Z   済み: tsc-bundle-1231n → tsc 0（GitHub）",
  "2026-12-31T04:04:15.682Z 足した: tsc-bundle-1231o（統括役・・rag・1回）",
  "2026-12-31T04:04:30.957Z 流す: tsc-bundle-1231o（統括役・tsc-gh・C:/Users/U/sumora-ai-ui/.claude/worktrees/boss-night-1227・枝 tsc/tsc-bundle-1231o-855673）",
  "2026-12-31T04:08:54.633Z   済み: tsc-bundle-1231o → tsc 0（GitHub）",
  "2026-12-31T04:30:01.911Z 流す: shd1231-img（統括役・CONDITION_TIERS_IMAGE・1本・C:/Users/U/sumora-ai-ui/.claude/worktrees/exam-night）",
  "2026-12-31T04:30:52.704Z   済み: shd1231-img → 流し終えた（採点は依頼者）",
  "2026-12-31T04:54:31.517Z 流す: f60-off-1231（統括役・・1本・C:/Users/U/sumora-ai-ui/.claude/worktrees/exam-night）",
  "2026-12-31T05:07:05.254Z   済み: f60-off-1231 → 流し終えた（採点は依頼者）",
  "2026-12-31T05:07:12.008Z   対の後ろ: 前の組 f60-off-1231 と同じ版 f19fd95cd のまま流す（早送りしない・2つの組を同じ版で比べる・止める EXAM_PAIR_PIN=off）",
  "2026-12-31T05:13:52.728Z 流す: f60-on-1231（統括役・・1本・C:/Users/U/sumora-ai-ui/.claude/worktrees/exam-night）",
  "2026-12-31T05:21:45.711Z   済み: f60-on-1231 → 流し終えた（採点は依頼者）",
  "2026-12-31T05:22:29.171Z 流す: shd1231-off（統括役・・1本・C:/Users/U/sumora-ai-ui/.claude/worktrees/exam-night）",
  "2026-12-31T05:22:51.415Z   済み: shd1231-off → 流し終えた（採点は依頼者）",
  "2026-12-31T05:33:43.344Z 流す: shd1231-bp（統括役・APPLY_ROUTE_BACKPLAN・1本・C:/Users/U/sumora-ai-ui/.claude/worktrees/exam-night）",
  "2026-12-31T05:34:11.595Z   済み: shd1231-bp → 流し終えた（採点は依頼者）",
  "2026-12-31T05:34:46.256Z 流す: shd1231-bare（統括役・CONDITION_TIERS_BARE_UNITS・1本・C:/Users/U/sumora-ai-ui/.claude/worktrees/exam-night）",
  "2026-12-31T05:35:08.878Z   済み: shd1231-bare → 流し終えた（採点は依頼者）",
  "2026-12-31T07:32:14.821Z 足した: tsc-bundle-1231p（統括役・・rag・1回）",
  "2026-12-31T07:32:18.909Z 流す: tsc-bundle-1231p（統括役・tsc-gh・C:/Users/U/sumora-ai-ui/.claude/worktrees/boss-night-1227・枝 tsc/tsc-bundle-1231p-334808）",
  "2026-12-31T07:35:07.034Z   済み: tsc-bundle-1231p → tsc 0（GitHub）",
  "2026-12-31T13:02:36.370Z 足した: rt-main-1231（係・・1本の試験）",
  "2026-12-31T13:02:49.459Z 足した: rt-on-1231（係・・1本の試験）",
  "2026-12-31T13:03:14.309Z 足した: fit-2026-12-31-auto（係・・1本の試験）",
  "2026-12-31T14:25:41.939Z 足した: tsc-bundle-1231q（統括役・・rag・1回）",
  "2026-12-31T14:26:29.824Z 流す: tsc-bundle-1231q（統括役・tsc-gh・C:/Users/U/sumora-ai-ui/.claude/worktrees/boss-night-1227・枝 tsc/tsc-bundle-1231q-141924）",
  "2026-12-31T14:29:48.211Z   済み: tsc-bundle-1231q → tsc 0（GitHub）",
  "2026-12-31T15:45:56.548Z 足した: tsc-bundle-0101a（統括役・・rag・1回）",
  "2026-12-31T15:46:37.925Z 流す: tsc-bundle-0101a（統括役・tsc-gh・C:/Users/U/sumora-ai-ui/.claude/worktrees/boss-night-1227・枝 tsc/tsc-bundle-0101a-956538）",
  "2026-12-31T15:50:22.684Z   済み: tsc-bundle-0101a → tsc 0（GitHub）",
  "2026-12-31T16:16:26.517Z 足した: tsc-bundle-0101b（統括役・・rag・1回）",
  "2026-12-31T16:16:53.768Z 流す: tsc-bundle-0101b（統括役・tsc-gh・C:/Users/U/sumora-ai-ui/.claude/worktrees/boss-night-1227・枝 tsc/tsc-bundle-0101b-786504）",
  "2026-12-31T16:20:28.678Z   済み: tsc-bundle-0101b → tsc 型エラー（GitHub・main 164b99ac9 より増えた 1件・1ファイル）",
  "2026-12-31T16:22:13.657Z 流す: se1964-off（作業員W1・STATION_EXPECT_LINE・1本・C:/Users/U/sumora-ai-ui/.claude/worktrees/exam-night）",
  "2026-12-31T16:35:04.042Z   済み: se1964-off → 失敗あり（終わりの番号 1）",
  "2026-12-31T16:36:04.033Z   対の後ろ: 前の組 se1964-off と同じ版 164b99ac9 のまま流す（早送りしない・2つの組を同じ版で比べる・止める EXAM_PAIR_PIN=off）",
  "2026-12-31T16:39:21.914Z 足した: tsc-bundle-0101c（統括役・・rag・1回）",
  "2026-12-31T16:40:21.613Z 流す: tsc-bundle-0101c（統括役・tsc-gh・C:/Users/U/sumora-ai-ui/.claude/worktrees/boss-night-1227・枝 tsc/tsc-bundle-0101c-161903）",
  "2026-12-31T16:42:24.222Z 流す: se1964-on（作業員W1・STATION_EXPECT_LINE・1本・C:/Users/U/sumora-ai-ui/.claude/worktrees/exam-night）",
  "2026-12-31T16:44:32.314Z   済み: tsc-bundle-0101c → tsc 0（GitHub）",
  "2026-12-31T16:54:49.396Z   済み: se1964-on → 失敗あり（終わりの番号 1）",
  "2026-12-31T17:02:41.370Z 流す: fin-mindset-gap-near-only-1231（統括役（自動・#2059）・MINDSET_GAP_NEAR_ONLY・6問・1回・C:/Users/U\\sumora-ai-ui\\.claude\\worktrees\\exam-night）",
  "2026-12-31T17:47:25.456Z 足した: tsc-bundle-0101d（統括役・・rag・1回）",
  "2026-12-31T17:47:35.535Z 流す: tsc-bundle-0101d（統括役・tsc-gh・C:/Users/U/sumora-ai-ui/.claude/worktrees/boss-night-1227・枝 tsc/tsc-bundle-0101d-245444）",
  "2026-12-31T17:48:01.013Z   済み: fin-mindset-gap-near-only-1231 → 比べた問題が少ない（両方で解いた 2/6問・悪化0とは言わない・既定 on の判断に使わない）（1本の時間の上限 40分",
  "2026-12-31T17:51:50.983Z   済み: tsc-bundle-0101d → tsc 0（GitHub）",
  "2026-12-31T17:51:54.303Z 流す: fin-aims-after-aix-too-1231（統括役（自動・#2059）・AIMS_AFTER_AIX_TOO・4問・1回・C:/Users/U\\sumora-ai-ui\\.claude\\worktrees\\exam-night）",
  "2026-12-31T18:09:11.870Z   済み: fin-aims-after-aix-too-1231 → 確かな悪化0（比べた 4/4問）・使い回し: LLM 17/27回は録音・入力が main と同じ回 1/4・基準 16",
  "2026-12-31T18:10:28.310Z 足した: se1964oa-off（作業員W1・STATION_EXPECT_LINE・1本の試験）",
  "2026-12-31T18:11:10.250Z 足した: se1964oa-on（作業員W1・STATION_EXPECT_LINE・1本の試験）",
  "2026-12-31T18:48:13.943Z 足した: tsc-bundle-0101e（統括役・・rag・1回）",
  "2026-12-31T18:48:32.345Z 流す: tsc-bundle-0101e（統括役・tsc-gh・C:/Users/U/sumora-ai-ui/.claude/worktrees/boss-night-1227・枝 tsc/tsc-bundle-0101e-893937）",
  "2026-12-31T18:51:06.899Z 流す: rsn2-probe-off-1231（作業員W2・・1本・C:/Users/U/sumora-ai-ui/.claude/worktrees/exam-night）",
  "2026-12-31T18:52:00.731Z   済み: tsc-bundle-0101e → tsc 型エラー（GitHub・main 164b99ac9 より増えた 1件・1ファイル）",
  "2026-12-31T19:10:32.980Z 足した: tsc-bundle-0101f（統括役・・rag・1回）",
  "2026-12-31T19:11:36.738Z 流す: tsc-bundle-0101f（統括役・tsc-gh・C:/Users/U/sumora-ai-ui/.claude/worktrees/boss-night-1227・枝 tsc/tsc-bundle-0101f-232965）",
  "2026-12-31T19:15:36.156Z   済み: tsc-bundle-0101f → tsc 0（GitHub）",
  "2026-12-31T19:27:41.243Z   済み: rsn2-probe-off-1231 → 流し終えた（採点は依頼者）",
  "2026-12-31T19:28:05.975Z   作業ツリーを origin/main に合わせた（5個進めて da09e0a1a・memory/ の未コミットの md はそのまま）",
  "2026-12-31T19:28:06.036Z 流す: rt-main-1231（係・・1本・C:/Users/U\\sumora-ai-ui\\.claude\\worktrees\\exam-night）",
  "2026-12-31T19:30:24.239Z 足した: jl2191（作業員W1・・1本の試験）",
  "2026-12-31T20:04:09.281Z 足した: tsc-bundle-0101g（統括役・・rag・1回）",
  "2026-12-31T20:04:43.450Z 流す: tsc-bundle-0101g（統括役・tsc-gh・C:/Users/U/sumora-ai-ui/.claude/worktrees/boss-night-1227・枝 tsc/tsc-bundle-0101g-449272）",
  "2026-12-31T20:08:55.017Z   済み: tsc-bundle-0101g → tsc 0（GitHub）",
];
const NOW = Z("2026-12-31T20:30:00Z"); // 01/01 05:30 JST（rt-main-1231 が流れている最中）

async function main(): Promise<void> {
  // ── ① 落ちた理由で分ける（gate が返す理由の形） ──
  const JOB_WHYS = [
    "保留（統括役の確かめ待ち）", "2026-12-31T13:00:00.000Z から", "夜だけの依頼（JST 22〜9）",
    "昼（JST 8〜22時）は DeepSeek の試験を流さない（22時から・昼に流すなら統括役が --day-ok・止める EXAM_DAY_HOLD=off）",
    "最後の Claude の1日の上限（今日 66回＋この組 8回 ＞ 上限 60回）＝JST の日付が変わる 12-06 00:00 まで後ろに回す",
    "晩の実際の額 $9.10＋この依頼の見込み $1.20 ＞ 晩の上限 $10.00", "DeepSeek の混雑の時間（平日 10〜13・15〜19・急ぎなら --urgent）",
  ];
  const PC_WHYS = ["tsc が動いている", "試験が 1本（上限 1）", "空きメモリ 962MB（1000 未満）", "本番の失敗 直近10分 LLM 6・cron 0（上限 5）", "本番の調子を読めない: TypeError: fetch failed", "漏れの番人（exam-queue/near-leak-stop.json を確かめて消す）", "晩の煙の1問でブレインの呼び出しが届かなかった", "まだ知らない理由"];
  for (const w of JOB_WHYS) t(`依頼ごとの理由・時刻の関所は後ろを止めない: ${w.slice(0, 18)}`, !blocksQueueWhy(w));
  for (const w of PC_WHYS) t(`PC 全体の理由（知らない理由も）は後ろを止める: ${w.slice(0, 18)}`, blocksQueueWhy(w));
  t("混雑の時間は jobSpecificWhy では前の形のまま（印の形の EXAM_HEAD_BLOCK_BY_REASON=off が使う）", !jobSpecificWhy(JOB_WHYS[6]));
  t("スイッチは既定 on・off で止まる", headBlockByReasonOn({}) && !headBlockByReasonOn({ EXAM_HEAD_BLOCK_BY_REASON: "off" }) && gateOneMeasureOn({}) && !gateOneMeasureOn({ EXAM_GATE_ONE_MEASURE: " OFF " }));

  const ON = { label: "rsn2-probe-on-1231", runner: "cmd", nightOnly: true, notBefore: "2026-12-31T13:00:00.000Z" };
  const PLAIN = { label: "jl2191x", runner: "cmd" };
  const TSC = { label: "tsc-bundle-0101h", runner: "tsc-remote" };
  const MEM = "空きメモリ 962MB（1000 未満）";
  const OLD = { EXAM_HEAD_BLOCK_BY_REASON: "off" };
  t("今: 夜だけ・notBefore の頭でも PC 全体の理由で落ちたら後ろを止める（04:28 の形）", headBlocks(ON, MEM));
  t("今: 夜だけの時間の外で落ちた頭は後ろを止めない", !headBlocks(ON, "夜だけの依頼（JST 22〜9）"));
  t("tsc は落ちても試験を止めない", !headBlocks(TSC, MEM));
  t("off（前の印の形）: 夜だけ・notBefore の頭は PC 全体の理由でも止めない", !headBlocks(ON, MEM, OLD));
  t("off: 印の無い頭は PC 全体の理由で止める・依頼だけの理由では止めない", headBlocks(PLAIN, MEM, OLD) && !headBlocks(PLAIN, "夜だけの依頼（JST 22〜9）", OLD));
  t("off＋EXAM_NO_HEAD_BLOCK=off: 印の無い頭は依頼だけの理由でも止める（12/06 より前）", headBlocks(PLAIN, "夜だけの依頼（JST 22〜9）", { ...OLD, EXAM_NO_HEAD_BLOCK: "off" }));

  // ── 01/01 04:28 の並び（効く順: on 3・rt-main 4・rt-on 4・fit 4・fin 5・se1964oa 5・夜の2つ目の目 7・夜の基準 8）と係の gate の順の写し ──
  type QJ = { label: string; runner?: string; nightOnly?: boolean; notBefore?: string; hold?: string };
  type PcVal = { free: number; exams: number; tsc: boolean };
  const AT0428 = Z("2026-12-31T19:28:00Z");
  const fakeGate = (nowMs: number, m: { pc: () => PcVal; prod: () => Promise<{ ok: boolean; why: string }> }) => async (j: QJ): Promise<{ ok: boolean; why: string }> => {
    if (j.hold) return { ok: false, why: `保留（${j.hold}）` };
    if (j.notBefore && nowMs < Date.parse(j.notBefore)) return { ok: false, why: `${j.notBefore} から` };
    if (j.runner === "tsc-remote") return { ok: true, why: "tsc の1日の上限の手前" };
    const h = new Date(nowMs + 9 * 3_600_000).getUTCHours();
    if (j.nightOnly && h >= 9 && h < 22) return { ok: false, why: "夜だけの依頼（JST 22〜9）" };
    const pc = m.pc();
    if (pc.tsc) return { ok: false, why: "tsc が動いている" };
    if (pc.exams >= 2) return { ok: false, why: `試験が ${pc.exams}本（上限 2）` };
    if (pc.free < 1000) return { ok: false, why: `空きメモリ ${pc.free}MB（1000 未満）` };
    const p = await m.prod();
    return p.ok ? { ok: true, why: `${p.why}・空き ${pc.free}MB` } : p;
  };
  const QUEUE_0428: QJ[] = [
    { label: "rsn2-probe-on-1231", runner: "cmd", nightOnly: true, notBefore: "2026-12-31T13:00:00.000Z" },
    { label: "rt-main-1231", runner: "cmd", nightOnly: true },
    { label: "rt-on-1231", runner: "cmd", nightOnly: true },
    { label: "fit-2026-12-31-auto", runner: "cmd", nightOnly: true },
    { label: "fin-mindset-gap-near-only-1231-r", runner: "brain-exam", nightOnly: true, notBefore: "2026-12-31T13:00:00.000Z" },
    { label: "se1964oa-off", runner: "cmd", notBefore: "2027-01-01T03:05:00.000Z" },
    { label: "se1964oa-on", runner: "cmd", notBefore: "2027-01-01T03:05:00.000Z" },
    { label: "night-oa-2026-12-31", runner: "cmd", nightOnly: true },
    { label: "night-base-2026-12-31", runner: "cmd", nightOnly: true },
  ];
  const seqPc = (frees: number[]) => { const c = { n: 0 }; return { c, pcOf: (): PcVal => { const free = frees[Math.min(c.n, frees.length - 1)]; c.n++; return { free, exams: 0, tsc: false }; } }; };
  const prodOk = async () => ({ ok: true, why: "本番の失敗 直近10分 LLM 0・cron 0" });
  const pick0428 = async (env: Record<string, string>) => { const s = seqPc([962, 1040, 1055, 1070]); const m = onePassMeasure(s.pcOf, prodOk, env); const r = await pickJob(QUEUE_0428, fakeGate(AT0428, m), env); return { ...r, pcCalls: s.c.n }; };
  const now = await pick0428({});
  t("今（既定）: 04:28 の形＝頭が PC 全体の理由で落ちたら rt-main-1231 は越えない（この回りは取らない）", now.picked === null && now.whys.length === 1 && now.whys[0] === `rsn2-probe-on-1231: ${MEM}` && now.pcCalls === 1, now);
  const r1 = await pick0428({ EXAM_GATE_ONE_MEASURE: "off" });
  t("① だけ（測りは依頼ごとの前の形）でも越えない＝理由で後ろを止める", r1.picked === null && r1.skipped.length === 1 && r1.skipped[0].pcWide, r1);
  const r2 = await pick0428({ EXAM_HEAD_BLOCK_BY_REASON: "off" });
  const memWhys = r2.whys.filter((w) => w.includes("空きメモリ"));
  t("② だけ（印の形）でも越えない＝同じ回りは同じ 962MB で全部落ちる（測りは1回）", r2.picked === null && memWhys.length === 7 && memWhys.every((w) => w.endsWith(MEM)) && r2.pcCalls === 1, r2);
  const old = await pick0428({ EXAM_HEAD_BLOCK_BY_REASON: "off", EXAM_GATE_ONE_MEASURE: "off" });
  t("両方 off（前の形）: 04:28 の形がそのまま通る＝測り直した 1040MB で rt-main-1231 が頭を越えて取られる", old.picked?.label === "rt-main-1231" && old.pcCalls === 2, old);
  t("前の形で越えた時の log の1行＝「追い越し:」に頭の名と落ちた理由", old.picked !== null && JSON.stringify(pickLogLines(old.picked, old.skipped)) === JSON.stringify([`追い越し: rt-main-1231 が、前に並ぶ 1本を PC 全体の理由のまま越えた（rsn2-probe-on-1231: ${MEM}）`]));

  // ── 同じ型の別の道（統括役 01/01 06:25）: 空きメモリの線の前で頭が待つ間に、後ろが越える ──
  //   01/01 06:23 の実物（rt-main-1231 の済みの後・係は前のコードのまま）: 頭の rt-on-1231 も後ろの2本も夜だけの印＝互いを止めず、
  //   1回りで 822／821／771MB を別々に測った。空きが線（1000MB）の前後で揺れると、測り直した1回が線を越えた後ろの依頼が頭より先に流れる
  const AT0623 = Z("2026-12-31T21:23:05Z");
  const QUEUE_0623: QJ[] = [
    { label: "rt-on-1231", runner: "cmd", nightOnly: true },
    { label: "fit-2026-12-31-auto", runner: "cmd", nightOnly: true },
    { label: "fin-mindset-gap-near-only-1231-r", runner: "brain-exam", nightOnly: true, notBefore: "2026-12-31T13:00:00.000Z" },
    { label: "se1964oa-off", runner: "cmd", notBefore: "2027-01-01T03:05:00.000Z" },
    { label: "se1964oa-on", runner: "cmd", notBefore: "2027-01-01T03:05:00.000Z" },
    { label: "night-oa-2026-12-31", runner: "cmd", nightOnly: true },
    { label: "night-base-2026-12-31", runner: "cmd", nightOnly: true },
    { label: "jl2191", runner: "cmd", nightOnly: true, notBefore: "2027-01-01T13:00:00.000Z" },
  ];
  const pick0623 = async (frees: number[], env: Record<string, string>) => { const s = seqPc(frees); const m = onePassMeasure(s.pcOf, prodOk, env); const r = await pickJob(QUEUE_0623, fakeGate(AT0623, m), env); return { ...r, pcCalls: s.c.n }; };
  const OLD2 = { EXAM_HEAD_BLOCK_BY_REASON: "off", EXAM_GATE_ONE_MEASURE: "off" };
  const real0623 = await pick0623([822, 821, 771, 760, 750], OLD2);
  t("06:23 の実物（前の形）: 1回りで 822／821／771MB を別々に測った＝係の「待つ」の行の頭の3つと同じ（8本待ち・測り 5回）", real0623.picked === null && real0623.whys.length === 8 && real0623.whys.slice(0, 3).join("／") === "rt-on-1231: 空きメモリ 822MB（1000 未満）／fit-2026-12-31-auto: 空きメモリ 821MB（1000 未満）／fin-mindset-gap-near-only-1231-r: 空きメモリ 771MB（1000 未満）" && real0623.pcCalls === 5, real0623);
  const over0623 = await pick0623([990, 1004], OLD2);
  t("前の形: 線の前で頭が待つ間に、測り直した1回が線を越えると後ろの fit が頭を越えて取られる（「追い越し:」に頭の名と理由）", over0623.picked?.label === "fit-2026-12-31-auto" && over0623.pcCalls === 2 && over0623.picked !== null && JSON.stringify(pickLogLines(over0623.picked, over0623.skipped)) === JSON.stringify(["追い越し: fit-2026-12-31-auto が、前に並ぶ 1本を PC 全体の理由のまま越えた（rt-on-1231: 空きメモリ 990MB（1000 未満））"]), over0623);
  const now0623 = await pick0623([990, 1004], {});
  t("今（既定）: 同じ回りは 990MB の1回だけ・頭が PC 全体の理由で落ちたので後ろは関所も見ない（越えない）", now0623.picked === null && now0623.whys.length === 1 && now0623.whys[0] === "rt-on-1231: 空きメモリ 990MB（1000 未満）" && now0623.pcCalls === 1, now0623);
  const only1 = await pick0623([990, 1004], { EXAM_GATE_ONE_MEASURE: "off" });
  const only2 = await pick0623([990, 1004], { EXAM_HEAD_BLOCK_BY_REASON: "off" });
  t("この道も ① と ② のどちらか1つで止まる（① だけ＝理由で後ろを止める・② だけ＝同じ 990MB で全部落ちる）", only1.picked === null && only1.pcCalls === 1 && only2.picked === null && only2.pcCalls === 1 && only2.whys.filter((w) => w.endsWith("空きメモリ 990MB（1000 未満）")).length === 5, { only1, only2 });

  // 昼: 夜だけの依頼は依頼だけの理由で待つ＝後ろの OpenAI の依頼が流れる（理由は「飛ばした前の依頼」に残す）
  const DAY = Z("2027-01-01T03:30:00Z");
  const qDay: QJ[] = [
    { label: "rt-on-1231", runner: "cmd", nightOnly: true }, { label: "fit-2026-12-31-auto", runner: "cmd", nightOnly: true },
    { label: "a-on", runner: "cmd", nightOnly: true }, { label: "b-on", runner: "cmd", nightOnly: true },
    { label: "se1964oa-off", runner: "cmd", notBefore: "2027-01-01T03:05:00.000Z" },
  ];
  const day = await pickJob(qDay, fakeGate(DAY, onePassMeasure(seqPc([1500]).pcOf, prodOk, {})), {});
  t("昼: 夜だけの依頼を越えて流すのは依頼だけの理由（追い越しでない）", day.picked?.label === "se1964oa-off" && day.skipped.length === 4 && day.skipped.every((s) => !s.pcWide), day);
  const dl = day.picked ? pickLogLines(day.picked, day.skipped) : [];
  t("飛ばした前の依頼は3本まで名と理由・残りは数", dl.length === 1 && dl[0] === "飛ばした前の依頼（依頼だけの理由・4本）: rt-on-1231: 夜だけの依頼（JST 22〜9）／fit-2026-12-31-auto: 夜だけの依頼（JST 22〜9）／a-on: 夜だけの依頼（JST 22〜9）／ほか 1本", dl);
  const qT: QJ[] = [{ label: "rt-on-1231", runner: "cmd", nightOnly: true }, { label: "fit-x", runner: "cmd" }, { label: "tsc-bundle-0101h", runner: "tsc-remote" }];
  const tr = await pickJob(qT, fakeGate(AT0428, onePassMeasure(seqPc([900]).pcOf, prodOk, {})), {});
  t("試験が止まっても tsc は関所を見て流れる・止まった後の試験は関所を見ない・tsc を流す時は行を出さない", tr.picked?.label === "tsc-bundle-0101h" && tr.whys.length === 1 && tr.picked !== null && pickLogLines(tr.picked, tr.skipped).length === 0, tr);
  const sk: QueueSkip[] = [
    { label: "tsc-a", why: "tsc が動いている", exam: false, pcWide: false },
    { label: "x-on", why: "空きメモリ 900MB（1000 未満）", exam: true, pcWide: true },
    { label: "y", why: "夜だけの依頼（JST 22〜9）", exam: true, pcWide: false },
  ];
  const ll = pickLogLines({ label: "z", runner: "cmd" }, sk);
  t("追い越しは全部・飛ばしたは依頼だけの理由・tsc の飛ばしは出さない", ll.length === 2 && ll[0] === "追い越し: z が、前に並ぶ 1本を PC 全体の理由のまま越えた（x-on: 空きメモリ 900MB（1000 未満））" && ll[1] === "飛ばした前の依頼（依頼だけの理由・1本）: y: 夜だけの依頼（JST 22〜9）" && !ll.join("").includes("tsc-a"), ll);

  // ── ② 1回りの測り（12/31 16:09Z の「待つ」は 972／937／923MB を1回りで別々に読んだ） ──
  {
    const vals = [972, 937, 923];
    let pcN = 0, prodN = 0;
    const m = onePassMeasure(() => vals[pcN++] ?? 0, async () => { prodN++; return { ok: true, why: "x" }; }, {});
    const got = [m.pc(), m.pc(), m.pc()];
    await m.prod(); await m.prod(); await m.prod();
    t("1回りの中は同じ値・測りは1回（本番の調子も1回）", JSON.stringify(got) === "[972,972,972]" && pcN === 1 && prodN === 1, { got, pcN, prodN });
    let qN = 0;
    const m2 = onePassMeasure(() => vals[qN++] ?? 0, async () => ({ ok: true, why: "x" }), { EXAM_GATE_ONE_MEASURE: "off" });
    t("off で依頼ごと（前の形＝同じ回りで値が割れる）", JSON.stringify([m2.pc(), m2.pc(), m2.pc()]) === "[972,937,923]");
    let rN = 0;
    const a = onePassMeasure(() => vals[rN++] ?? 0, async () => ({ ok: true, why: "x" }), {});
    const b = onePassMeasure(() => vals[rN++] ?? 0, async () => ({ ok: true, why: "x" }), {});
    t("次の回りは測り直す", a.pc() === 972 && b.pc() === 937 && a.pc() === 972);
  }

  // ── ④ 依頼でない早送りの守り（穴ア） ──
  const runsOf = (m: Record<string, PairPartnerRun[]>) => (l: string) => m[l] ?? [];
  const H29 = sha("ad09680c4"), H30 = sha("cead28b90"), H31 = sha("da09e0a1a"), HX = sha("e8c3452e1");
  const p29 = queuePairPin({ waiting: [{ label: "rt-on-1229", cwd: EN }], cwd: EN2, partnersOf: runsOf({ "rt-on-1229": [{ label: "rt-main-1229", at: "2026-12-29T18:12:53.874Z", runHead: H29 }] }), head: H29, nowMs: Z("2026-12-29T19:46:00Z"), enabled: true });
  t("12/29 の形: 対の後ろが並びで待ち・相手の版＝今の HEAD → 早送りしない（場所の \\ と / は同じ）", p29.pin && p29.label === "rt-on-1229" && p29.line.includes("前の組 rt-main-1229") && p29.line.includes("ad09680c4"), p29);
  const p30 = queuePairPin({ waiting: [{ label: "rt-on-1230", cwd: EN2 }], cwd: EN, partnersOf: runsOf({ "rt-on-1230": [{ label: "rt-main-1230", at: "2026-12-30T19:15:31.800Z", runHead: H30 }] }), head: H30, nowMs: Z("2026-12-30T19:15:50Z"), enabled: true });
  t("12/30 の形も同じ（rt-main-1230 の済みの後・rt-on-1230 の前）", p30.pin && p30.label === "rt-on-1230" && p30.line.includes("cead28b90"), p30);
  const WAIT_0101 = ["rt-on-1231", "fit-2026-12-31-auto", "fin-mindset-gap-near-only-1231-r", "se1964oa-off", "se1964oa-on", "night-oa-2026-12-31", "night-base-2026-12-31", "jl2191"].map((label) => ({ label, cwd: EN }));
  const morning = (o: { head?: string | null; enabled?: boolean; waiting?: ReadonlyArray<{ label: string; cwd?: string; hold?: unknown }>; partners?: Record<string, PairPartnerRun[]> }) => queuePairPin({
    waiting: o.waiting ?? WAIT_0101, cwd: EN, partnersOf: runsOf(o.partners ?? { "rt-on-1231": [{ label: "rt-main-1231", at: "2026-12-31T21:35:00.000Z", runHead: H31 }] }),
    head: o.head === undefined ? H31 : o.head, nowMs: Z("2026-12-31T21:40:00Z"), enabled: o.enabled ?? true,
  });
  const pM = morning({});
  t("今朝の形: rt-main-1231 の後・rt-on-1231 の前の毎朝の1枚（JST 6:30〜）は早送りしない", pM.pin && pM.label === "rt-on-1231" && pM.line.startsWith("対の後ろ rt-on-1231 が並びで待つ（前の組 rt-main-1231 と同じ版 da09e0a1a）＝早送りしない"), pM);
  if (pM.pin) { const sy = syncExamWorktree(EN2, {}, false, true); t("守りが pin の時の早送りは何もしない（git を呼ばない）", sy.ok && sy.line === ""); }
  t("HEAD が既に動いていれば守らない（戻せない・依頼の前の ⚠ が出る）", !morning({ head: HX }).pin && !morning({ head: null }).pin);
  t("別の作業ツリーで待つ対は exam-night の早送りを止めない", !morning({ waiting: [{ label: "rt-on-1231", cwd: "C:/Users/U/tmp/wt-2184" }] }).pin);
  t("保留の依頼は見ない（すぐ流れない）", !morning({ waiting: [{ label: "rt-on-1231", cwd: EN, hold: "統括役" }] }).pin);
  t("止める EXAM_PAIR_PIN=off（enabled=false）→ 守らない・行なし", (() => { const d = morning({ enabled: false }); return !d.pin && d.line === ""; })());
  t("相手がまだ流れていない対（se1964oa）だけなら守らない", !morning({ partners: {} }).pin);
  for (const head of [H31, HX, null]) {
    const parts = [{ label: "rt-main-1231", at: "2026-12-31T21:35:00.000Z", runHead: H31 }];
    const dp = decidePairPin({ partners: parts, head, nowMs: Z("2026-12-31T21:40:00Z"), enabled: true });
    t(`並びの1本の答えは decidePairPin と同じ（HEAD ${head ? head.slice(0, 9) : "null"}）`, dp.pin === morning({ head }).pin);
  }
  t("decidePairPin は pin の時に相手の名を返す", decidePairPin({ partners: [{ label: "rt-main-1231", at: "2026-12-31T21:35:00.000Z", runHead: H31 }], head: H31, nowMs: Z("2026-12-31T21:40:00Z"), enabled: true }).partner === "rt-main-1231");

  // ── ⑤ 見張りの数え: 本番の log の 12/28 からの対 ──
  const all = queueHeadOrderOf(FIXTURE, NOW, 5);
  const k = (xs: ReadonlyArray<QueuePairCase>, p: (c: QueuePairCase) => boolean) => xs.filter(p).length;
  const same = (c: QueuePairCase) => !c.pending && !c.by.length && !c.versionLost;
  t("12/28 からの対 16＝続けて同じ版 13・追い越された 1・版を失っただけ 1・まだ待つ 1", all.cases.length === 16 && k(all.cases, same) === 13 && k(all.cases, (c) => c.by.length > 0) === 1 && k(all.cases, (c) => c.versionLost && !c.by.length) === 1 && k(all.cases, (c) => c.pending) === 1, all.cases.map((c) => `${c.first}>${c.second}:${c.by.length}:${c.versionLost}:${c.pending}`));
  const offOn = all.cases.filter((c) => c.first.split("-").includes("off"));
  t("そのうち off／on の組 12（追い越し 1・続けて同じ版 11）＝統括役の数えと同じ", offOn.length === 12 && k(offOn, same) === 11 && k(offOn, (c) => c.by.length > 0) === 1);
  const rt = all.cases.filter((c) => c.first.startsWith("rt-main-"));
  t("本物の外れの表の組 4（12/29・12/30 は続けて同じ版・12/28 は版を失った・12/31 は流れている最中）", rt.length === 4 && same(rt[1]) && same(rt[2]) && rt[0].versionLost && rt[3].pending, rt.map((c) => c.second));
  const probe = all.cases.find((c) => c.second === "rsn2-probe-on-1231");
  t("probe の組: 前の組の済み（04:27）の後に rt-main-1231 が先に流れ、流す前の早送りで da09e0a1a に（tsc の回は数えない）", !!probe && JSON.stringify(probe.by) === '["rt-main-1231"]' && probe.versionLost && probe.ffBetween.length === 1 && probe.ffBetween[0].path === "依頼の前" && probe.ffBetween[0].label === "rt-main-1231" && probe.ffBetween[0].to === "da09e0a1a" && probe.reason === "unknown" && !probe.gone, probe);
  const c28 = all.cases.find((c) => c.second === "rt-on-1228");
  t("12/28 の rt-on-1228: 追い越されていないが、流す直前の早送り（守りの前）で c2d220905 に＝版を失った", !!c28 && !c28.by.length && c28.ffBetween.length === 1 && c28.ffBetween[0].label === "rt-on-1228" && c28.ffBetween[0].to === "c2d220905", c28);
  const c29 = all.cases.find((c) => c.second === "rt-on-1229");
  t("12/29 の rt-on-1229 は前の組の済みの後に足された＝それより前に流れた cat1943e などは追い越しでない", !!c29 && same(c29) && c29.firstDoneAt === "2026-12-29T18:12:53.874Z" && c29.secondRunAt === "2026-12-29T19:47:33.096Z", c29);
  const w3 = queueHeadOrderOf(FIXTURE, NOW, 3);
  t("直近3日の窓: 前の組が窓の外の対（12/28）は数えない", w3.cases.every((c) => Z(c.firstRunAt) >= NOW - 3 * 86_400_000) && !w3.cases.some((c) => c.second === "rt-on-1228") && w3.cases.some((c) => c.second === "rsn2-probe-on-1231"));
  t("CRLF の行も同じに数える", queueHeadOrderOf(FIXTURE.map((l) => l + "\r"), NOW, 5).cases.length === 16);

  // 早送りの道（今朝の形を前のコードで流した場合・表の関所）と理由の行・空の行
  const L = (s: string) => s.replace(/\$EN/g, EN2);
  const MORNING_OLD = [
    "2026-12-31T13:02:49.459Z 足した: rt-on-1231（係・・1本の試験）",
    "2026-12-31T19:28:06.036Z 流す: rt-main-1231（係・・1本・$EN）",
    "2026-12-31T21:35:00.000Z   済み: rt-main-1231 → 流し終えた（採点は依頼者）",
    "2026-12-31T21:40:00.000Z   毎朝の1枚の前: 作業ツリーを origin/main に合わせた（3個進めて e8c3452e1・memory/ の未コミットの md はそのまま）",
    "2026-12-31T22:05:00.000Z 毎朝の1枚（self-improve --write・1回目）: 済み",
    "2026-12-31T22:05:30.000Z   ⚠ 対の前の組 rt-main-1231 は版 da09e0a1a・今の作業ツリーは e8c3452e1＝同じ版に戻せない（今まで通り合わせる・比べは版の違いを ⚠ で出す）",
    "2026-12-31T22:05:31.000Z 流す: rt-on-1231（係・・1本・$EN）",
  ].map(L);
  const mo = queueHeadOrderOf(MORNING_OLD, Z("2026-12-31T23:00:00Z"), 3).cases;
  t("今朝の形を前のコードで流すと: 追い越しは無いが毎朝の1枚の早送りで版を失う（⚠ も数える）", mo.length === 1 && !mo[0].by.length && mo[0].versionLost && mo[0].warned && mo[0].ffBetween[0]?.path === "毎朝の1枚" && mo[0].ffBetween[0]?.to === "e8c3452e1", mo);
  const MORNING_NEW = MORNING_OLD.filter((l) => !/毎朝の1枚の前: 作業ツリー|⚠ 対の前の組/.test(l)).concat([L("2026-12-31T21:40:00.000Z   毎朝の1枚の前: 対の後ろ rt-on-1231 が並びで待つ（前の組 rt-main-1231 と同じ版 da09e0a1a）＝早送りしない（2つの組を同じ版で比べる・止める EXAM_PAIR_PIN=off）")]).sort();
  const mn = queueHeadOrderOf(MORNING_NEW, Z("2026-12-31T23:00:00Z"), 3).cases;
  t("守りのある今のコードでは続けて同じ版", mn.length === 1 && same(mn[0]), mn);
  const GATE_FF = [
    "2026-12-31T09:00:00.000Z 足した: x-on（作業員W1・X・1本の試験）",
    "2026-12-31T10:00:00.000Z 流す: x-off（作業員W1・・1本・$EN）",
    "2026-12-31T10:30:00.000Z   済み: x-off → 流し終えた（採点は依頼者）",
    "2026-12-31T13:00:05.000Z 本物の外れの表（#1707）: 2026-12-31 の晩の関所を流す（1回目・2組の上限 $7）",
    "2026-12-31T13:00:09.000Z   作業ツリーを origin/main に合わせた（2個進めて 1234567ab・memory/ の未コミットの md はそのまま）",
    "2026-12-31T13:30:00.000Z 流す: x-on（作業員W1・X・1本・$EN）",
  ].map(L);
  const gf = queueHeadOrderOf(GATE_FF, Z("2026-12-31T14:00:00Z"), 3).cases;
  t("本物の外れの表の関所の前の早送りも版を失う道（表の関所）", gf.length === 1 && gf[0].versionLost && gf[0].ffBetween[0]?.path === "表の関所" && gf[0].ffBetween[0]?.cwd === "exam-night", gf);
  const OTHER_WT = GATE_FF.map((l) => l.replace(/流す: (x-o(?:n|ff))（作業員W1・(X?)・1本・[^）]+）/, "流す: $1（作業員W1・$2・1本・C:/Users/U/tmp/wt-2184）"));
  t("別の作業ツリーの対は exam-night の毎朝の1枚・表の関所の早送りで版を失わない", (() => { const c = queueHeadOrderOf(OTHER_WT, Z("2026-12-31T14:00:00Z"), 3).cases; return c.length === 1 && !c[0].versionLost; })());
  const NOTE = [
    "2026-12-31T03:10:05.997Z 足した: p-on（作業員W2・・1本の試験）",
    "2026-12-31T18:51:06.899Z 流す: p-off（作業員W2・・1本・$EN）",
    "2026-12-31T19:27:41.243Z   済み: p-off → 流し終えた（採点は依頼者）",
    "2026-12-31T19:27:50.000Z   追い越し: q-main が、前に並ぶ 1本を PC 全体の理由のまま越えた（p-on: 空きメモリ 962MB（1000 未満））",
    "2026-12-31T19:28:06.036Z 流す: q-main（係・・1本・$EN）",
    "2026-12-31T19:29:00.000Z 流す: tsc-bundle-0101x（統括役・tsc-gh・C:/Users/U/sumora-ai-ui/.claude/worktrees/boss-night-1227・枝 tsc/tsc-bundle-0101x-1）",
    "2026-12-31T19:40:00.000Z 順番待ちは空 → 待ち続ける（60秒ごとに見る）",
  ].map(L);
  const nt = queueHeadOrderOf(NOTE, Z("2026-12-31T20:30:00Z"), 3);
  t("「追い越し:」の行が後ろの組を名指し＝理由は PC 全体・tsc の回は数えない・60秒の係の空の行で消えたとしない", nt.cases.length === 1 && JSON.stringify(nt.cases[0].by) === '["q-main"]' && nt.cases[0].reason === "pc" && !nt.cases[0].gone && nt.overtakeLines.length === 1, nt);
  const NOTE_JOB = NOTE.map((l) => l.replace(/追い越し: q-main が、前に並ぶ 1本を PC 全体の理由のまま越えた（p-on: .*）$/, () => "飛ばした前の依頼（依頼だけの理由・1本）: p-on: 晩の実際の額 $9.10＋この依頼の見込み $1.20 ＞ 晩の上限 $10.00"));
  t("「飛ばした前の依頼」が後ろの組を名指し＝理由は依頼だけ（追い越されたのは数える）", (() => { const c = queueHeadOrderOf(NOTE_JOB, Z("2026-12-31T20:30:00Z"), 3).cases; return c.length === 1 && c[0].reason === "job" && c[0].by.length === 1; })());
  t("120秒の係の空の行が前の組の済みの後に出たら、後ろの組は列から消えた", (() => { const c = queueHeadOrderOf(NOTE.concat([L("2026-12-31T20:10:00.000Z 順番待ちは空 → 待ち続ける（120秒ごとに見る）")]), Z("2026-12-31T20:30:00Z"), 3).cases; return c.length === 1 && c[0].gone; })());
  t("壊れた行・時刻の無い行は読まない", queueHeadOrderOf(["流す: a-off（a・b・C:/x/exam-night）", "x", ""], NOW, 3).cases.length === 0);
  // 06:23 の道を見張りが数えるか（rt-main-1231 の済み・待つ・対の後ろ・rt-on-1231 の流すは本物の行・後ろの fit が先に流れた2行は前のコードの仮の形）
  const RT0623 = FIXTURE.concat([
    "2026-12-31T21:22:09.962Z   済み: rt-main-1231 → 失敗あり（終わりの番号 1）",
    "2026-12-31T21:23:05.992Z 待つ: rt-on-1231: 空きメモリ 822MB（1000 未満）／fit-2026-12-31-auto: 空きメモリ 821MB（1000 未満）／fin-mindset-gap-near-only-1231-r: 空きメモリ 771MB（1000 未満）（8本待ち）",
    "2026-12-31T21:25:00.000Z   追い越し: fit-2026-12-31-auto が、前に並ぶ 1本を PC 全体の理由のまま越えた（rt-on-1231: 空きメモリ 990MB（1000 未満））",
    L("2026-12-31T21:25:00.100Z 流す: fit-2026-12-31-auto（係・・1本・$EN）"),
    "2026-12-31T21:28:08.830Z   対の後ろ: 前の組 rt-main-1231 と同じ版 da09e0a1a のまま流す（早送りしない・2つの組を同じ版で比べる・止める EXAM_PAIR_PIN=off）",
    L("2026-12-31T21:28:08.897Z 流す: rt-on-1231（係・・1本・$EN）"),
  ]);
  const c0623 = queueHeadOrderOf(RT0623, Z("2026-12-31T22:00:00Z"), 3).cases.find((c) => c.second === "rt-on-1231");
  t("見張り: 線の前で待つ頭（rt-on-1231）を後ろの fit が越えたら、追い越された対の後ろ（理由 PC 全体）", !!c0623 && JSON.stringify(c0623.by) === '["fit-2026-12-31-auto"]' && c0623.reason === "pc" && !c0623.versionLost, c0623);
  const real0628 = queueHeadOrderOf(RT0623.filter((l) => !/fit-2026-12-31-auto が、|流す: fit-2026-12-31-auto/.test(l)), Z("2026-12-31T22:00:00Z"), 3).cases.find((c) => c.second === "rt-on-1231");
  t("本物の 06:28（統括役が後ろの2本に保留を付けた後）: rt-on-1231 は rt-main-1231 と同じ版で続けて流れた", !!real0628 && !real0628.by.length && !real0628.versionLost && !real0628.pending && real0628.secondRunAt === "2026-12-31T21:28:08.897Z", real0628);

  // ── 長く待つ（notBefore と積んだ時の遅い方から・時刻の関所が開いていた時間だけ・6時間で赤） ──
  const open = (j: QueueWaitJob, d: Date) => timeGatesOpenAt(j, d, {});
  const QJOBS: QueueWaitJob[] = [
    { label: "fin-mindset-gap-near-only-1231-r", createdAt: "2026-12-31T17:45:55.026Z", tries: 0, nightOnly: true, notBefore: "2026-12-31T13:00:00.000Z", runner: "brain-exam", env: { EXAM_BRAIN_PROVIDER: "openai" } },
    { label: "night-base-2026-12-31", createdAt: "2026-12-31T12:00:36.841Z", tries: 0, priority: 9, nightOnly: true, runner: "cmd" },
    { label: "night-oa-2026-12-31", createdAt: "2026-12-31T12:00:36.841Z", tries: 0, priority: 8, nightOnly: true, runner: "cmd" },
    { label: "jl2191", createdAt: "2026-12-31T19:30:07.392Z", tries: 0, nightOnly: true, notBefore: "2027-01-01T13:00:00.000Z", runner: "cmd" },
    { label: "retried", createdAt: "2026-12-30T00:00:00.000Z", tries: 1, runner: "cmd" },
    { label: "held", createdAt: "2026-12-30T00:00:00.000Z", tries: 0, hold: "統括役", runner: "cmd" },
    { label: "tsc-x", createdAt: "2026-12-30T00:00:00.000Z", tries: 0, runner: "tsc-remote" },
    { label: "ro-x", createdAt: "2026-12-30T00:00:00.000Z", tries: 0, runner: "cmd", readOnly: true },
  ];
  const lw = queueLongWaitsOf(QJOBS, Z("2027-01-01T00:00:00Z"), open);
  t(`夜だけ・notBefore の依頼は開いた時間（02:45〜09:00 JST＝6.2時間）で赤（線 ${QUEUE_WAIT_RED_HOURS}時間）・埋め草・再試行・保留・tsc・読むだけ・まだの notBefore は数えない`, lw.length === 1 && lw[0].label === "fin-mindset-gap-near-only-1231-r" && lw[0].openHours === 6.2 && lw[0].since === "2026-12-31T17:45:55.026Z", lw);
  t("同じ依頼も 08:30 JST（5.7時間）はまだ赤でない", queueLongWaitsOf(QJOBS, Z("2026-12-31T23:30:00Z"), open).length === 0);
  t("昼は夜だけの依頼の待ちを数えない（14:00 JST でも 6.2時間のまま）", queueLongWaitsOf(QJOBS, Z("2027-01-01T05:00:00Z"), open)[0]?.openHours === 6.2);
  const DS: QueueWaitJob[] = [{ label: "ds-night", createdAt: "2026-12-31T03:00:00.000Z", tries: 0, nightOnly: true, runner: "cmd" }];
  t("昼に積んだ夜だけの DeepSeek の依頼は 22時から数える（04:00 JST で 6時間＝赤・03:50 はまだ）", queueLongWaitsOf(DS, Z("2026-12-31T19:00:00Z"), open).length === 1 && queueLongWaitsOf(DS, Z("2026-12-31T18:50:00Z"), open).length === 0);
  t("昼の DeepSeek の依頼（夜だけの印なし）は 8〜22時を数えない", queueLongWaitsOf([{ label: "ds-day", createdAt: "2027-01-01T00:00:00.000Z", tries: 0, runner: "cmd" }], Z("2027-01-01T12:00:00Z"), open).length === 0);
  const OA: QueueWaitJob = { label: "oa-day", createdAt: "2027-01-01T01:00:00.000Z", tries: 0, runner: "cmd", env: { EXAM_BRAIN_PROVIDER: "openai" } };
  t("OpenAI の昼の依頼は混雑の時間（平日 10〜13・15〜19）を数えない（23:00 JST で 13〜15 と 19〜23 の 6時間）", queueLongWaitsOf([OA], Z("2027-01-01T14:00:00Z"), open)[0]?.openHours === 6 && queueLongWaitsOf([OA], Z("2027-01-01T13:50:00Z"), open).length === 0);
  t("--urgent の依頼は混雑の時間も数える", queueLongWaitsOf([{ ...OA, urgent: true }], Z("2027-01-01T08:00:00Z"), open)[0]?.openHours === 7);

  // gate の時刻の関所の字が timeGatesOpenAt と同じ形のまま（変えたら両方直す）・係の配線
  const cond = readFileSync(join(__dirname, "..", "..", "exam-conductor.ts"), "utf8").replace(/\r\n/g, "\n");
  const gateBody = cond.slice(cond.indexOf("async function gate(j?: ExamJob, m?: GatePassMeasure)"), cond.indexOf("// ─── 順番待ち"));
  t("gate の時刻の関所（夜だけ・昼・混雑）の字が timeGatesOpenAt の写しのまま", gateBody.length > 0 && gateBody.includes("if (j?.nightOnly) { const h = new Date(Date.now() + 9 * 3600_000).getUTCHours(); if (h >= 9 && h < 22)") && gateBody.includes("examDayHoldWhy(j, new Date(), process.env)") && gateBody.includes("if (!cheapNow() && !(j as { urgent?: boolean } | null)?.urgent)"));
  t("gate は渡された1回りの測りを使う（渡さなければ前の形）", gateBody.includes("const pc = m ? m.pc() : pcState();") && gateBody.includes("const h = await (m ? m.prod() : prodHealthy());"));
  t("係の取りの輪は pickJob（関所に1回りの測りを渡す）", cond.includes("const passMeasure = onePassMeasure(pcState, prodHealthy, process.env);") && cond.includes("const pk = await pickJob(jobs, (x) => gate(x, passMeasure), process.env);"));
  t("係に前の印の形の取りの輪が残っていない", !cond.includes("let examBlocked = false;") && !/!j\.nightOnly && !j\.hold && !j\.notBefore/.test(cond));
  t("取った後（120秒の係だけ）に前に並んで落ちた依頼を1行", (() => { const a = cond.indexOf("if (!claimJob(picked)) continue;"); const b = cond.indexOf("if (!REMOTE_ONLY) for (const l of pickLogLines(picked, pk.skipped)) log(`  ${l}`);"); return a > 0 && b > a && b - a < 120; })());
  t("毎朝の1枚の前と本物の外れの表の関所の前の早送りは queuePairPinNow の pin を渡す（守りの無い呼び方が残っていない）", (() => {
    const si = cond.indexOf("const qp = queuePairPinNow(); if (qp.line) log(`  毎朝の1枚の前: ${qp.line}`); const sy = syncExamWorktree(process.cwd(), process.env, false, qp.pin);");
    const rm = cond.indexOf("    const qp = queuePairPinNow(); if (qp.line) log(`  ${qp.line}`);"), rs = cond.indexOf("    const sy = syncExamWorktree(process.cwd(), process.env, false, qp.pin);", rm);
    return si > 0 && rm > 0 && rs > rm && rs - rm < 300 && !cond.includes("syncExamWorktree(process.cwd());") && !cond.includes("syncExamWorktree(process.cwd(), process.env, false);");
  })());
  t("queuePairPinNow は並び・係の場所・相手の結果・今の HEAD・EXAM_PAIR_PIN で決める", cond.includes('return queuePairPin({ waiting: readJobs(), cwd: process.cwd(), partnersOf: pairPartnerRunsOf, head: headOfCwd(process.cwd()), nowMs: Date.now(), enabled: String(process.env.EXAM_PAIR_PIN ?? "").trim().toLowerCase() !== "off" });'));
  const syncSrc = readFileSync(join(__dirname, "..", "exam-worktree-sync.ts"), "utf8");
  t("queuePairPin の判定は decidePairPin（同じ判定を2つに書かない）", /export function queuePairPin[\s\S]*?decidePairPin\(\{ partners: i\.partnersOf\(w\.label\)/.test(syncSrc));

  // ── 正本の行・判定・止まりの型 ──
  const f3 = { ...queueHeadOrderOf(FIXTURE, NOW, 3), longWaits: [], days: 3 };
  const v = queueHeadOrderVerdict(f3);
  t("直近3日: probe の組（rt-main-1231 が先に流れ・依頼の前の早送りで da09e0a1a）で赤", v.state === "bad" && v.why.includes("追い越された対の後ろ 1（rsn2-probe-on-1231（前の組 rsn2-probe-off-1231・先に流れた rt-main-1231・理由の行なし・版を失った 依頼の前（rt-main-1231）→da09e0a1a）") && !v.why.includes("版を失った対の後ろ"), v);
  t("読めない時は ？", queueHeadOrderVerdict(null).state === "unknown");
  const okF = { cases: f3.cases.filter((c) => !c.by.length && !c.versionLost), overtakeLines: [] as string[], longWaits: [], days: 3 };
  const vo = queueHeadOrderVerdict(okF);
  t("続けて同じ版と待つだけなら緑（数を出す）", vo.state === "ok" && /直近3日の対 \d+（続けて同じ版 \d+・まだ待つ 1）・長く待つ依頼 0/.test(vo.why), vo);
  t("長く待つ依頼だけでも赤", queueHeadOrderVerdict({ ...okF, longWaits: [{ label: "fin-x", openHours: 6.2, since: "2026-12-31T17:45:55.026Z" }] }).state === "bad");
  const v5 = queueHeadOrderVerdict({ ...queueHeadOrderOf(FIXTURE, NOW, 5), longWaits: [], days: 5 });
  t("版を失っただけ（追い越し無し・rt-on-1228 の形）も赤", v5.state === "bad" && v5.why.includes("版を失った対の後ろ 1（rt-on-1228（前の組 rt-main-1228・依頼の前（rt-on-1228）→c2d220905）"), v5);
  t("「追い越し:」の行だけ（対でない依頼）は赤にしない（理由に数を出す）", (() => { const x = queueHeadOrderVerdict({ ...okF, overtakeLines: ["2026-12-31T19:27:50.000Z   追い越し: z が、前に並ぶ 1本を…"] }); return x.state === "ok" && x.why.includes("「追い越し:」の行 1"); })());
  const row = IMPROVE_FLOW_BOTTLENECKS.find((r) => r.id === "queue_head_order");
  t("正本の行がある（持ち主 統括役・KB 9e0ef8e5・台帳 #2196）", !!row && row.owner === "統括役" && (row.kb ?? []).includes("9e0ef8e5") && row.ledgerItem === 2196);
  t("行の判定は queueHeadOrder を読む（無ければ ？）", !!row && row.judge({ queueHeadOrder: null } as never).state === "unknown" && row.judge({ queueHeadOrder: f3 } as never).state === "bad");
  t("止まりの型の表にある（作った直しが係に届いていない＝not_shipped）", STALL_TYPE_BY_ID.queue_head_order === "not_shipped");

  console.log(`ok ${n}`);
}
main().catch((e) => { console.error(e); process.exit(1); });
