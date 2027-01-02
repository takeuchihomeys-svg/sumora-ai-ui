// 2026-11-25 作業員A: 試験の係が晩の初めに1回流す費用0の仕事（scripts/lib/exam-night-jobs.ts）
// 実行: npx tsx scripts/lib/__tests__/exam-night-jobs.test.ts
import { nightKeyOf, nightZeroCostDue, nightZeroCostSteps, examRagNightSteps, nightResultsMorningDue, nightResultsMorningArgs, ALL_TESTS_NIGHT_BUDGET_MIN, qualityChainNightSteps, nightResultsMorningSteps, EXAM_PART_REACH_STEP, EXAM_FIX_LOOP_STEP, STATION_LEARN_MORNING_STEP, BACKDATA_FILL_MORNING_STEP, AIX_REGISTRY_MORNING_STEP, BACKDATA_DAILY_MORNING_STEP, COST_RECORD_WATCH_STEP, GRASP_HIT_MORNING_STEP, MAP_TWO_STEP_MORNING_STEP, EXAM_SHADOW_AGREE_MORNING_STEP, EXAM_TAKEUCHI_MORNING_STEP, EXIT_PLAN_MORNING_STEP, nightSubdivideDirOf, RAG_QUALITY_NIGHT_STEP, ragQualityNightSteps, REPLY_MISS_CHAIN_STEP_HEAD, REPLY_MISS_CHAIN_FLOOR_DAY, REPLY_MISS_CHAIN_MAX_WINDOWS, nightReplyMissChainDirOf, replyMissChainWindowEnds, replyMissChainNightSteps } from "../exam-night-jobs";
import { LEDGER_TOP_CHECK, NIGHT_JOBS, QUALITY_CHAIN_LEDGER_MAX, QUALITY_CHAIN_LEDGER_OWNER } from "../quality-chain-health";
import { nightOkJst } from "../exam-takeuchi-coverage";
import { llmReachOf, codeLinesOf, LLM_CALL_SIGN, LLM_REACH_SAFE } from "../llm-reach";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";

let passed = 0, failed = 0;
const t = (name: string, c: boolean, d?: unknown) => { if (c) passed++; else { failed++; console.log("  NG  " + name + (d !== undefined ? "  " + JSON.stringify(d) : "")); } };
const jst = (s: string) => Date.parse(`${s}+09:00`);
t("22時と翌2時は同じ晩の鍵", nightKeyOf(jst("2026-11-25T22:10:00")) === nightKeyOf(jst("2026-11-26T02:00:00")));
t("昼は流さない", !nightZeroCostDue(null, jst("2026-11-25T15:00:00")).due);
t("晩の初めに流す", nightZeroCostDue(null, jst("2026-11-25T22:05:00")).due);
t("同じ晩は1回だけ", !nightZeroCostDue(nightKeyOf(jst("2026-11-25T22:05:00")), jst("2026-11-26T01:00:00")).due);
t("次の晩はまた流す", nightZeroCostDue(nightKeyOf(jst("2026-11-25T22:05:00")), jst("2026-11-26T22:30:00")).due);
t("=off で止まる", !nightZeroCostDue(null, jst("2026-11-25T23:00:00"), { EXAM_NIGHT_ZERO_COST: "off" }).due);
// 2026-11-28 統括役（合わせ）: 作業員L の晩の仕事（カルテ・試験の費用・任せられる度・約束の一生 等）も同じ並びに入るので、A の並びの確かめは L の分を除いて見る
const L_STEPS = ["audit-exam-miss-layer", "audit-subdivide-leaves", "count-company-fact-proactive", "audit-completeness", "owner-question-intake", "switch-life", "audit-customer-karte", "audit-exam-cost-daily", "audit-split-reply-aix", "audit-delegation-index", "audit-night-cost", "audit-promise-kinds", "audit-promise-kept", "list-done-at-backfill", "audit-promise-lifecycle", "audit-auto-reply-map", "audit-viewing-sync", "audit-domain-close", "check-conductor", "audit-conductor-duty", "audit-conductor-intake-reach", "find-brain-gaps", "audit-exam-writer-match", "audit-writer-field-takeuchi", "audit-relation-meters", "audit-loop-table", "audit-brain-openai-forecast", "audit-deploy-watch", "gap-intake", "audit-ledger-on-prod", "audit-promise-reminders", "dump-decision-odp", "build-provider-scene-table", "audit-room-rule", "audit-ledger-stale", "audit-limit-over-1000", "exam-lessons-shadow", "build-problem-prod-marks", "build-exam-foundation", "audit-situation-grasp", "build-switch-links", "find-decision-turns", "build-tool-route-map"]; // audit-auto-reply-map（作業員A・#880）・audit-viewing-sync（#883）は任せられる度の後に続く物なので L の並びと一緒に除く
// 2026-12-02 作業員L 2代目: 時間の地図・地図の型の表（どちらも LLM 0・DB 0・集め口の前）
L_STEPS.push("audit-time-map", "audit-map-types", "audit-not-on-subdivide", "audit-condition-link", "audit-reply-match-daily");
// 2026-12-08 作業員L 2代目: 条件の地図の物差し（C の aix の段の json → 欄×段の一致）
L_STEPS.push("audit-condition-aix-stage", "audit-condition-map");
const _ARM = nightZeroCostSteps("x.json").findIndex((s) => s.args[0].includes("audit-auto-reply-map")), _DLG = nightZeroCostSteps("x.json").findIndex((s) => s.args[0].includes("audit-delegation-index"));
t("自動返信の地図は任せられる度のすぐ後", _ARM === _DLG + 1);

// 2026-11-30 作業員A（#657）: 試験の問題の今どこの読み違い（手元の写しだけ）は並びの確かめの外で、駅ごとの物差しのすぐ後にあるかだけを見る
const _ERM = nightZeroCostSteps("x.json").findIndex((s) => s.args[0].includes("audit-exam-route-misread")), _RSD = nightZeroCostSteps("x.json").findIndex((s) => s.args[0].includes("audit-route-station-daily"));
// 2026-12-08 作業員L 2代目（束 12/08）: 作業員A 285636f8e の「駅の中の状態の食い違い」（同じ照らしの json）は駅ごとの物差しと今どこの読み違いの間に入る
const _SUB = nightZeroCostSteps("x.json").findIndex((s) => s.args[0].includes("audit-substate-stations"));
t("試験の問題の今どこの読み違いは駅ごとの物差しのすぐ後・json は係の置き場", (_ERM === _RSD + 1 || (_SUB === _RSD + 1 && _ERM === _RSD + 2)) && nightZeroCostSteps("x.json")[_ERM].args.includes("--json=x.json.exam-route-misread.json"));
const A_SIDE_STEPS = ["audit-exam-route-misread", "audit-substate-stations", /* 2026-12-02 作業員A（L2 の地図の型の表） */ "audit-reply-assembly", "audit-aix-linkage", "audit-situation-grasp", /* 2026-12-01 作業員D（#878）*/ "relation-subdivide", "audit-relation-weight", "audit-relation-link", /* 2026-12-01 作業員D（費用④）*/ "cost-link-plan", "audit-decision-exam-align", "audit-fix-pattern-spread", "audit-storage-watch", "audit-asks-map", "audit-mechanism-candidates", "audit-asks-gap-subdivide", "audit-owner-questions-metrics", "linkage-watch", /* 12/02 D が L から引き取った輪の表の手の段 */ "audit-estimate-", "audit-viewing-", "audit-pickup-", "audit-learn-", "auto-send-line", "audit-domain-close-metrics", /* 2026-12-02 作業員D（物件出しの条件の読み取り）*/ "audit-condition-read"];
t("現状把握の物差しは毎晩書く（係の答案の新しい3本・L の手1つ）", nightZeroCostSteps("x.json").filter((s) => s.args[0].includes("audit-situation-grasp")).length === 1 && nightZeroCostSteps("x.json").some((s) => s.args[0].includes("audit-situation-grasp") && s.args.includes("--write") && s.args.includes("--latest=3")));
// 2026-12-01 作業員C: 本番の外れ→試験の問題の候補（exam-problem-candidates）は並びの確かめの外（費用0・読むだけ・どこに置いても他の仕事の json を読まない）
const C_SIDE_STEPS = ["exam-problem-candidates", "audit-property-map", /* 2026-12-08 作業員L2（費用0・読むだけ＋提案タブの pending・他の仕事の json を読まない） */ "find-aix-gaps", /* 2026-12-23 作業員W1（#1473・連携の地図・読むだけ・他の仕事の json を読まない） */ "brain-link-map"];
// 2026-12-09 作業員D: AIX の提案の振り分け（DB の提案タブだけ）・判断に使えなかった試験の訳・試験の質の物差し（係のファイルだけ）は並びの確かめの外（他の仕事の json を読まない・どこに置いても同じ）
const D_SIDE_STEPS = ["aix-suggestion-triage", "audit-exam-unusable", "audit-exam-quality"];
// 2026-12-10 作業員F: 差の根本の層（直近→遡りの順・LLM 0・他の仕事の json を読まない）は並びの確かめの外
const F_SIDE_STEPS = ["root-cause-diff"];
// 2026-12-24 作業員W2（#1623・試験の考え方の正本の原則2・3・4 の数の元）: 問題の目録とつなぎ・近さの選びの記録・退役の見張り（決めと正解の点検のすぐ前）
const W2_SIDE_STEPS = ["scripts/exam-rag.ts", "scripts/exam-problem-rag.ts", "scripts/exam-problem-decisions.ts", /* 2026-12-24 作業員W2（#1644・古い決め打ちとブレインの毎晩の表・読むだけ＋quality_daily と台帳の候補・他の仕事の json を読まない） */ "scripts/audit-rule-vs-brain.ts",
  /* 2026-12-26 作業員W2（#1835・#1887 で1本に: 問題集の考えの欄と spec の欄の写し・並びと LLM 0 は scripts/lib/__tests__/exam-problem-thoughts.test.ts・problem-field-reach.test.ts） */ "scripts/exam-problem-fields.ts",
  /* 2026-12-28 作業員W2（#2002 (a)・地図の木の追客の枝・60日の照らしのすぐ後・W1 の地図の木の前・下の自分の試験で見る） */ "scripts/map-followup-build.ts",
  /* 2026-12-31 作業員W2（#2076・訴求の段×竹内さんの一手の食い違い・書き手の札のすぐ後・下の自分の試験で見る） */ "scripts/appeal-move-gap.ts",
  /* 2026-12-29 作業員W2（#2037・費用の記録の見張り・全部の試験の晩の回しのすぐ前と朝の回の5本目・下の自分の試験で見る） */ "scripts/cost-record-watch.ts"];
// 2026-12-25 作業員W1: 並びの確かめの外（決まった位置は下の自分の試験で見る）。書き手の札（#1649・12/24 夜に足した時にここへ入れ忘れ、下の「順」の試験が 12/24 夜から落ちていた）と、
//   全部の記録の表 → 作戦の表の読み出し（#1682／#1681・地図の監査の前）
//   全部の試験の晩の回し（#1709 ②・晩の一番後）
//   試験の連携の4つ（#1786・試験の外れの層のすぐ後・下の自分の試験で見る）
//   試験の輪（#1786・決めと試験の正解・届きのすぐ後・下の自分の試験で見る）
//   2026-12-26: 設計知見と考えを作戦の表の葉に結ぶ（#1763・作戦の表の読み出しの後・試験の輪の前）・近い番の意見の届き（#1832・段の組ごと）＝下の自分の試験で見る
const W1_SIDE_STEPS = [/* 2026-12-30 作業員W1（#1889・RAG の効きの数・費用の記録の見張りのすぐ前・下の自分の試験で見る） */ "scripts/audit-rag-quality.ts", "scripts/exam-writer-labels.ts", "scripts/full-record-turns.ts", "scripts/strategy-table-readout.ts", "scripts/all-tests-night.ts", "scripts/audit-exam-part-reach.ts", "scripts/exam-fix-loop.ts", "scripts/strategy-kb-link.ts", "scripts/audit-near-opinion-daily.ts", "scripts/audit-map-axis.ts", /* 2026-12-27 作業員W1（#598・輪のつなぎ目の表のすぐ後・下の自分の試験で見る） */ "scripts/audit-env-default-reads.ts", /* 2026-12-28 作業員W1（#1964・葉に結ぶのすぐ後・下の自分の試験で見る） */ "scripts/station-expect-build.ts", /* 2026-12-28 作業員W1（#2004・駅の想定の表のすぐ後・下の自分の試験で見る） */ "scripts/map-tree-build.ts", /* 2026-12-28 作業員W1（#2003・地図の木のすぐ後・下の自分の試験で見る） */ "scripts/map-tree-routes-cover.ts", /* 2026-12-29 作業員W1（#1677 ③・逆の既定の数えのすぐ後・下の自分の試験で見る） */ "scripts/audit-switch-mark-places.ts", /* 2026-12-29 作業員W1（#1833・質の仕組みの数えのすぐ後・下の自分の試験で見る） */ "scripts/phrase-source-count.ts", /* 2027-01-01 作業員W1（#2221・返信の外れの連鎖のすぐ後・下の自分の試験で見る） */ "scripts/audit-miss-layer.ts", "scripts/audit-fact-root.ts", "scripts/foundation-gap-ledger.ts", /* 2027-01-02 作業員W1（#1667・土台の穴を台帳へのすぐ後・下の自分の試験で見る） */ "scripts/st2-loop.ts", /* 2027-01-02 作業員W1（#2235・第2の竹内の輪のすぐ後・下の自分の試験で見る） */ "scripts/backlog-st2.ts"];
// 2026-12-25 作業員W1（台帳 #1719）: 作業員D の質の仕組みの晩の数え5本（古い決め打ちとブレインのすぐ後・決まった位置と LLM 0 は下の自分の試験で見る）
//   ＋同じ日 W1（#1729 A）: 行き過ぎの見張り1本（scripts/aix-miss-layers.ts --write・quality_daily aix_flip:*）＝6本
// 2026-12-27 統括役（#1879）: 連携の切れを台帳へ（統括の受け持ち表のすぐ後・位置と LLM 0 は下の自分の試験で見る）は並びの確かめの外
//   同じ日 統括役（#1880）: 改善の輪のつなぎ目の表（地図の表のすぐ後・位置と LLM 0 は下の自分の試験で見る）
//   2026-12-28 統括役（#2005 (4)）: 細分化の点検3つ（照らしの json の後・穴の集め口と問いの口の前・位置と LLM 0 は下の自分の試験で見る）
const BOSS_SIDE_STEPS = [/* 2026-12-31 統括役（#1922・影の取り込みは見るだけ・回の記録だけ書く・他の仕事の json を読まない＝どこに置いても同じ） */ "scripts/shadow-exam-intake.ts", "scripts/reach-gap-ledger.ts", "scripts/audit-loop-joints.ts", "scripts/audit-closing-when.ts", "scripts/audit-branch-wide.ts", "scripts/audit-aix-pair-boundary.ts", "scripts/compound-road-daily.ts", "scripts/reply-miss-chain.ts", /* 2027-01-02 統括役（#2304・決めの札・見立て係の影のすぐ後・下の自分の試験で見る） */ "scripts/kb-sit-tag.ts", /* 2027-01-02 作業員W2（#2233・試験のブレインの読み＝統括役の台本・外れの層のすぐ後・下の自分の試験で見る） */ "scripts/exam-pick.ts"]; // 2026-12-29 統括役: 道の地図と複利の線（位置と LLM 0 は下の自分の試験で見る）・2026-12-31 統括役（#2045）: 返信の外れの最初に切れたつなぎの数え（同じく下の自分の試験で見る）
// 2026-12-31 統括役（#2045）: 返信の外れの最初に切れたつなぎの3段（差の層の読み直し・AIX の外れの軸・数え）は、既にある段（差の根本の層の直近と遡り・質の仕組みの6本）と
//   同じ台本を別の旗で読むだけ＝それらの数え・並び・止め方の試験からは名の頭で外す（外さないと root-cause-diff が9本・aix-miss-layers が2本に見える）。位置と LLM 0 は下の自分の試験で見る
const RMC = (s: { name: string }) => s.name.startsWith(REPLY_MISS_CHAIN_STEP_HEAD);
const QC_SIDE_STEPS = ["scripts/audit-brain-direction-loss.ts", "scripts/audit-aix-takeuchi-root.ts", "scripts/audit-final-check-health.ts", "scripts/audit-aix-text-weak.ts", "scripts/audit-opener-adders.ts", "scripts/aix-miss-layers.ts"];
const _RC = nightZeroCostSteps("x.json").map((s, i) => [s, i] as const).filter(([s]) => s.args[0].includes("root-cause-diff") && !RMC(s));
t("差の根本の層: 直近の次に遡り・どちらも LLM 0 で書く", _RC.length === 2 && _RC[1][1] === _RC[0][1] + 1 && !_RC[0][0].args.includes("--backfill") && _RC[1][0].args.includes("--backfill") && _RC.every(([s]) => s.args.includes("--write") && s.args.includes("--llm-budget=0")));
// 2026-12-15 作業員W1（#747）: shadow の当たりのスタッフ全体（--writer=all・他の仕事の json を読まない・上の竹内さん本人の行のすぐ後）は並びの確かめの外
const W1_SIDE = (s: { args: string[] }) => s.args.includes("--writer=all");
t("shadow の当たりのスタッフ全体は竹内さん本人の行のすぐ後", (() => { const xs = nightZeroCostSteps("x.json"); const i = xs.findIndex(W1_SIDE); return i > 0 && xs[i - 1].args[0].includes("audit-material-priority-hit") && !xs[i - 1].args.includes("--writer=all"); })());
const st = nightZeroCostSteps("x.json").filter((s) => !W1_SIDE(s)).filter((s) => !L_STEPS.some((n) => s.args[0].includes(n)) && !A_SIDE_STEPS.some((n) => s.args[0].includes(n)) && !C_SIDE_STEPS.some((n) => s.args[0].includes(n)) && !D_SIDE_STEPS.some((n) => s.args[0].includes(n)) && !F_SIDE_STEPS.some((n) => s.args[0].includes(n)) && !W2_SIDE_STEPS.some((n) => s.args[0] === n) && !W1_SIDE_STEPS.some((n) => s.args[0] === n) && !QC_SIDE_STEPS.some((n) => s.args[0] === n) && !BOSS_SIDE_STEPS.some((n) => s.args[0] === n));
t("D の外の3つは毎晩ある", D_SIDE_STEPS.every((n) => nightZeroCostSteps("x.json").some((s) => s.args[0].includes(n))));
t("順: 60日の照らし → 駅ごとの物差し → 先読みの当たり → 次の石 → 連携の升 → 連鎖 → 受け持ち表 → AIX の外れ → 覚えた表 → 割れの型の表 → on の後 → shadow の当たり → 辞書 → 週の組 → 影の自動返信 → 地図の木 → 試験を寄せる場面 → 条件の取り合い → 木の数え直し → 訴求の場面 → 地図の外の off の行", st.length === 27 && st[26].args[0].includes("audit-night-results") && st[26].args.includes("--apply") && st[25].args[0].includes("audit-exam-scene-coverage") && st[25].args.includes("--from=x.json") && st[23].args[0].includes("audit-closing-takeuchi") && st[24].args[0].includes("audit-closing-by-scene") && st[24].args.includes("--closing=x-closing.json") && st[24].args.includes("--from=x.json") && st[22].args[0].includes("audit-feeling-by-scene") && st[22].args.includes("--write") && st[21].args[0].includes("audit-off-reasons") && st[21].args.includes("--offparts") && st[21].args.includes("--gen=x-offparts.json") && !st[21].args.includes("--write") && st[20].args[0].includes("audit-appeal-by-scene") && st[20].args.includes("--from=x.json") && st[20].args.includes("--write") && st[18].args[0].includes("audit-condition-write-arbiter") && st[18].args.includes("--write") && st[15].args[0].includes("audit-shadow-auto") && st[16].args.includes("--tree-out=x-tree.json") && st[17].args[0].includes("audit-exam-focus-scenes") && st[19].args.includes("--tree=x-tree.json") && st[0].args[0].includes("route-progress") && st[1].args.includes("--from=x.json") && st[2].args[0].includes("backplan-hit") && st[2].args.includes("--from=x.json") && st[3].args[0].includes("backplan-miss") && st[4].args[0].includes("next-stone") && st[4].args.includes("--from=x.json") && st[5].args[0].includes("linkage-gap-recount") && st[6].args[0].includes("chain-patterns") && st[7].args[0].includes("conductor-ownership") && st[8].args[0].includes("aix-miss") && st[9].args[0].includes("learned-reach") && st[10].args[0].includes("build-claude-split") && st[11].args[0].includes("audit-on-after") && st[12].args[0].includes("audit-material-priority-hit") && st[13].args[0].includes("build-exam-dictionary") && st[14].args[0].includes("plan-week-combo"));
{ // 2026-12-25 作業員W1（統括役 12/25 03:43・#1682／#1681）: 全部の記録の表 → 作戦の表の読み出し → 地図の監査 の順で晩の一番初め・書き手の札は毎晩1本
  const xs = nightZeroCostSteps("x.json", { env: {} }); const i = (f: string) => xs.findIndex((x) => x.args[0] === f); const n = (f: string) => xs.filter((x) => x.args[0] === f).length;
  t("#1681: 全部の記録の表 → 作戦の表の読み出し → 地図の監査（60日の照らし）の順・晩の一番初め", i("scripts/full-record-turns.ts") === 0 && i("scripts/strategy-table-readout.ts") === 1 && i("scripts/audit-route-progress-takeuchi.ts") === 2);
  t("#1681: 2本とも毎晩1本ずつ・時間の上限あり（表は係の待ちで延びるので 20分以上・読み出しは手元の表だけで短い）", n("scripts/full-record-turns.ts") === 1 && n("scripts/strategy-table-readout.ts") === 1 && xs[0].timeoutMin >= 20 && xs[1].timeoutMin > 0 && xs[1].timeoutMin <= 5);
  t("#1681: 読み出しは置き場の既定（exam-cache の表）を読み書きする・書かない旗（--no-write）を付けない", !xs[1].args.includes("--no-write") && !xs[1].args.some((a) => a.startsWith("--in=") || a.startsWith("--out=")));
  t("#1649: 書き手の札は毎晩1本・--write", n("scripts/exam-writer-labels.ts") === 1 && xs[i("scripts/exam-writer-labels.ts")].args.includes("--write"));
  // 2026-12-25 作業員W1（#1709 ②・統括役 12/25 05:05）: 全部の試験の晩の回しは一番後に1本・時間の上限は回しの上限＋余り・ALL_TESTS_NIGHT=off でその1本だけ止まる
  const last = xs[xs.length - 1];
  t("#1709: 全部の試験の晩の回しは晩の一番後に1本（ほかの段の出力を遅らせない）", n("scripts/all-tests-night.ts") === 1 && last.args[0] === "scripts/all-tests-night.ts");
  // 最後の1本は上限の直前に始まりうる・2回回すと 120秒×2・その後にまとめを書く 60秒 → 段の上限は回しの上限＋5分以上（--timeout を付けない＝1本 120秒の既定）
  const lastTestSec = 120, runsPerTest = 2, writeSec = 60;
  t("#1709: 回しの上限（--budget-min）より段の時間の上限が長い（最後の1本が2回回っても途中で切られず要約まで書く）", last.args.includes(`--budget-min=${ALL_TESTS_NIGHT_BUDGET_MIN}`) && !last.args.some((a) => a.startsWith("--timeout=")) && last.timeoutMin * 60 >= ALL_TESTS_NIGHT_BUDGET_MIN * 60 + lastTestSec * runsPerTest + writeSec && ALL_TESTS_NIGHT_BUDGET_MIN > 0 && ALL_TESTS_NIGHT_BUDGET_MIN <= 60);
  { const off = nightZeroCostSteps("x.json", { env: { ALL_TESTS_NIGHT: "off" } });
    t("#1709: ALL_TESTS_NIGHT=off で全部の試験の1本だけ止まる", !off.some((x) => x.args[0] === "scripts/all-tests-night.ts") && off.length === xs.length - 1); }
  // 自己点検: 並びの確かめの外の名前が、本当に晩の仕事にある（名前を間違えて外すと、何でも通る）
  t("自己点検: W1 の外の台本は全部、晩の仕事に1本ずつある", W1_SIDE_STEPS.every((f) => n(f) === 1));
}
{ // 2026-12-24 作業員W2（#1623）
  const sat = Date.parse("2026-12-26T22:05:00+09:00"), sun = Date.parse("2026-12-27T22:05:00+09:00");
  const xs = nightZeroCostSteps("x.json", { nowMs: sat, env: {} }); const i = (f: string) => xs.findIndex((x) => x.args[0] === f);
  t("#1623: 目録とつなぎ・近さの選び・退役の見張りの3本が毎晩ある", i("scripts/exam-rag.ts") >= 0 && i("scripts/exam-problem-rag.ts") >= 0 && i("scripts/exam-problem-decisions.ts") >= 0);
  t("#1623: 退役の見張りは決めと正解の点検のすぐ前・台帳に書く", i("scripts/exam-problem-decisions.ts") === i("scripts/audit-decision-exam-align.ts") - 1 && xs[i("scripts/exam-problem-decisions.ts")].args.includes("--retired-watch") && xs[i("scripts/exam-problem-decisions.ts")].args.includes("--write-ledger"));
  t("#1623: 目録の作り直しは退役の見張りより前（同じ晩のつなぎで数える）", i("scripts/exam-rag.ts") < i("scripts/exam-problem-decisions.ts") && xs[i("scripts/exam-rag.ts")].args.includes("--index"));
  t("#1623・01/02: つなぎは毎晩全部付け直し（--relink）、表に書けなければ落ちと数える（--need-db）", [sat, sun].every((m) => { const a = examRagNightSteps({ nowMs: m, env: {} })[0].args; return a.includes("--relink") && a.includes("--need-db"); }) && xs[i("scripts/exam-rag.ts")].args.includes("--relink"));
  t("#1623: EXAM_NIGHT_RAG_INDEX=off で埋め込みの2本だけ止まる（退役の見張りは残る）", (() => { const off = nightZeroCostSteps("x.json", { nowMs: sat, env: { EXAM_NIGHT_RAG_INDEX: "off" } }); return !off.some((x) => x.args[0] === "scripts/exam-rag.ts" || x.args[0] === "scripts/exam-problem-rag.ts") && off.some((x) => x.args[0] === "scripts/exam-problem-decisions.ts"); })());
  t("#1623: 近さの選びの記録は空きの memory を待つ（--wait-min）", xs[i("scripts/exam-problem-rag.ts")].args.some((a) => a.startsWith("--wait-min=")));
  t("#1997: 内覧の記録の shadow も空きの memory を待つ（--wait-min・12/27 の晩 825MB で落ちた）・待つ分は枠より短い", (() => { const v = xs[i("scripts/audit-viewing-sync.ts")]; const w = Number(v?.args.find((a) => a.startsWith("--wait-min="))?.slice(11)); return !!v && w > 0 && w < (v.timeoutMin ?? 0); })());
}
{ // 2026-12-24 作業員W2（#1644）
  const xs = nightZeroCostSteps("x.json", { env: {} }); const i = xs.findIndex((x) => x.args[0] === "scripts/audit-rule-vs-brain.ts");
  t("#1644: 古い決め打ちとブレインの表は毎晩1本・30日・--write・差の根本の層の遡りのすぐ後", i > 0 && xs.filter((x) => x.args[0] === "scripts/audit-rule-vs-brain.ts").length === 1 && xs[i].args.includes("--days=30") && xs[i].args.includes("--write") && xs[i - 1].args[0].includes("root-cause-diff") && xs[i - 1].args.includes("--backfill"));
}
{ // 2026-12-24 作業員W2（#1599 ②）: 前の晩の結果の読みを朝にも
  const at = (s: string) => jst(s);
  const key = nightKeyOf(at("2026-12-25T07:30:00"));
  t("#1599: 朝の回の鍵は終わった晩（12/24 の晩）", key === "2026-12-24" && nightKeyOf(at("2026-12-24T22:05:00")) === key);
  t("#1599: 4時より前・9時から後は流さない", !nightResultsMorningDue(null, at("2026-12-25T03:50:00"), { queueEmpty: true, selfImproveDue: true }).due && !nightResultsMorningDue(null, at("2026-12-25T09:00:00"), { queueEmpty: true, selfImproveDue: true }).due);
  t("#1599: 列が空になれば4時台でも流す・列が残る間は7時台か self-improve の直前まで待つ", nightResultsMorningDue(null, at("2026-12-25T04:30:00"), { queueEmpty: true, selfImproveDue: false }).due && !nightResultsMorningDue(null, at("2026-12-25T05:00:00"), { queueEmpty: false, selfImproveDue: false }).due && nightResultsMorningDue(null, at("2026-12-25T07:05:00"), { queueEmpty: false, selfImproveDue: false }).due && nightResultsMorningDue(null, at("2026-12-25T06:40:00"), { queueEmpty: false, selfImproveDue: true }).due);
  t("#1599: 同じ晩は1回・列が残る間に流した回は、列が空になったらもう1回", !nightResultsMorningDue({ key, complete: true }, at("2026-12-25T08:00:00"), { queueEmpty: true, selfImproveDue: true }).due && !nightResultsMorningDue({ key, complete: false }, at("2026-12-25T07:50:00"), { queueEmpty: false, selfImproveDue: true }).due && nightResultsMorningDue({ key, complete: false }, at("2026-12-25T07:50:00"), { queueEmpty: true, selfImproveDue: false }).due);
  // 2027-01-02 統括役（#2253）: 夜だけの依頼が列に残る朝も、8時を過ぎたらその晩の結果はそろった＝もう1回だけ（8時より前に流した回の後に終わった組を、次の晩まで待たせない）
  { const q = { queueEmpty: false, selfImproveDue: false }, early = nightResultsMorningDue(null, at("2026-12-25T07:05:00"), q), late = nightResultsMorningDue({ key, complete: early.complete }, at("2026-12-25T08:01:00"), q);
    t("#2253: 列が残る朝は 7時台の回を「そろっていない」と書き、8時を過ぎたらもう1回・その回は「そろった」＝3回目は流さない", early.due && !early.complete && late.due && late.complete && !nightResultsMorningDue({ key, complete: late.complete }, at("2026-12-25T08:30:00"), q).due);
    t("#2253: 8時を過ぎても 9時からは流さない・前の晩の印ではなくその晩の印で見る", !nightResultsMorningDue({ key, complete: false }, at("2026-12-25T09:00:00"), q).due && nightResultsMorningDue({ key: "2026-12-23", complete: true }, at("2026-12-25T08:01:00"), q).due); }
  t("#1599: =off で止まる", !nightResultsMorningDue(null, at("2026-12-25T07:30:00"), { queueEmpty: true, selfImproveDue: true }, { EXAM_NIGHT_RESULTS_MORNING: "off" }).due);
  const a = nightResultsMorningArgs("m/route-progress-60d-2026-12-24-night-results-morning.json");
  const nightStep = nightZeroCostSteps("x.json").find((s) => s.args[0] === "scripts/audit-night-results.ts")!;
  t("#1599: 朝の回は晩の初めと同じ読みと --apply・md への足しと学びの入口は晩の初めだけ・表は別の名", a[0] === nightStep.args[0] && a.includes("--hours=24") && a.includes("--apply") && nightStep.args.includes("--apply") && !a.includes("--write-candidates") && !a.some((x) => x.startsWith("--lessons-out")) && a.includes("--json=m/route-progress-60d-2026-12-24-night-results-morning.json"));
  const src = readFileSync(join(__dirname, "..", "..", "exam-conductor.ts"), "utf8");
  const iMorning = src.indexOf("nightResultsMorningDue(readJson"), iSelf = src.indexOf('"scripts/self-improve.ts", "--write"');
  t("#1599: 係は朝の回を self-improve の前に流し、晩の出力を別の名で残す", iMorning > 0 && iSelf > iMorning && src.includes('"audit-night-results-morning"') && src.includes("night-results-morning-last.json"));
}
{ // 2026-12-25 作業員W1（台帳 #1719・統括役 12/25 08:05「LLM なしを確かめて、晩の費用0の仕事に入れる（上限の秒・止める env・遡りの cursor の続き）」）
  // 2026-12-31 統括役（#2045）: 返信の外れの最初に切れたつなぎの3段（同じ台本を別の旗で読むだけ・上の RMC の注）はこの組の数え・並び・止め方から外す
  const xs = nightZeroCostSteps("x.json", { env: {} }).filter((x) => !RMC(x)); const i = (f: string) => xs.findIndex((x) => x.args[0] === f); const n = (f: string) => xs.filter((x) => x.args[0] === f).length;
  const at = i("scripts/audit-rule-vs-brain.ts");
  t("#1719: 6本は毎晩1本ずつ・古い決め打ちとブレインのすぐ後に決まった順", at > 0 && QC_SIDE_STEPS.every((f) => n(f) === 1) && QC_SIDE_STEPS.every((f, k) => i(f) === at + 1 + k), QC_SIDE_STEPS.map(i));
  t("#1719: 6本は差の根本の層（直近と遡り）より後＝同じ晩の層を書いた後に数える", QC_SIDE_STEPS.every((f) => i(f) > xs.map((x) => x.args[0]).lastIndexOf("scripts/root-cause-diff.ts")));
  t("#1719: 全部の試験の晩の回しはまだ一番後", xs[xs.length - 1].args[0] === "scripts/all-tests-night.ts");
  const led = ["scripts/audit-brain-direction-loss.ts", "scripts/audit-aix-takeuchi-root.ts"].map((f) => xs[i(f)]);
  t("#1719: 台帳の口の2本は 30日・--write・遡り（--backfill＝cursor の続き）・--ledger と上限・持ち主つき", led.every((s) => ["--days=30", "--write", "--backfill", "--ledger", `--ledger-max=${QUALITY_CHAIN_LEDGER_MAX}`, `--ledger-owner=${QUALITY_CHAIN_LEDGER_OWNER}`].every((a) => s.args.includes(a))), led.map((s) => s.args));
  t("#1719: 台帳の上限は朝の点検の③が見る上位（LEDGER_TOP_CHECK）以上・止まっていた間を一度に足さない数（10 以下）", QUALITY_CHAIN_LEDGER_MAX >= LEDGER_TOP_CHECK && QUALITY_CHAIN_LEDGER_MAX <= 10);
  t("#1719: 台帳の持ち主は統括役（作業員D はもういない）", QUALITY_CHAIN_LEDGER_OWNER === "統括役");
  const rest = ["scripts/audit-final-check-health.ts", "scripts/audit-aix-text-weak.ts", "scripts/audit-opener-adders.ts", "scripts/aix-miss-layers.ts"].map((f) => xs[i(f)]);
  t("#1719: 残りの4本は --write・台帳の口は無い", rest.every((s) => s.args.includes("--write") && !s.args.some((a) => a.startsWith("--ledger"))));
  t("#1719: 時間の上限は1本 30分以下・6本で 90分以下（晩の鎖を遅らせすぎない）", QC_SIDE_STEPS.every((f) => xs[i(f)].timeoutMin > 0 && xs[i(f)].timeoutMin <= 30) && QC_SIDE_STEPS.reduce((a, f) => a + xs[i(f)].timeoutMin, 0) <= 90);
  const off = nightZeroCostSteps("x.json", { env: { QUALITY_CHAIN_NIGHT: "off" } }).filter((x) => !RMC(x));
  const keep = xs.filter((x) => !QC_SIDE_STEPS.includes(x.args[0]));
  t("#1719: QUALITY_CHAIN_NIGHT=off で6本だけ止まる（ほかの並びは同じ）", off.length === xs.length - QC_SIDE_STEPS.length && !off.some((x) => QC_SIDE_STEPS.includes(x.args[0])) && keep.every((x, k) => off[k].args.join(" ") === x.args.join(" ")));
  t("#1719: 止める env は大文字・空白でも効く／off 以外は止めない", qualityChainNightSteps({ QUALITY_CHAIN_NIGHT: " OFF " }).length === 0 && qualityChainNightSteps({ QUALITY_CHAIN_NIGHT: "on" }).length === QC_SIDE_STEPS.length && qualityChainNightSteps({}).length === QC_SIDE_STEPS.length);
  // LLM 0: 入口から import をたどって LLM の呼び出しの印に届かない（晩の費用0の仕事に入れてよい物だけ・scripts/lib/llm-reach.ts）
  const ROOT = join(__dirname, "..", "..", "..");
  const read = (p: string) => { try { return readFileSync(join(ROOT, p), "utf8"); } catch { return null; } };
  const has = (p: string) => existsSync(join(ROOT, p));
  const reach = QC_SIDE_STEPS.map((f) => ({ f, r: llmReachOf(f, read, has) }));
  t("#1719: 6本とも台本がある", QC_SIDE_STEPS.every(has));
  t("#1719: 6本とも import をたどって LLM の呼び出しの印 0（晩の費用0）", reach.every((x) => x.r.files > 0 && x.r.hits.length === 0), reach.filter((x) => x.r.hits.length).map((x) => `${x.f}: ${x.r.hits.slice(0, 3).join(",")}`));
  t("自己点検: 同じたどり方で、LLM の口を持つ台本（root-cause-diff）には印が出る（たどりが目隠しになっていない）", llmReachOf("scripts/root-cause-diff.ts", read, has).hits.length > 0);
  t("自己点検: 外の名簿は6本ちょうど・関数の並びと同じ（名前を間違えて外すと何でも通る）", QC_SIDE_STEPS.length === 6 && JSON.stringify(QC_SIDE_STEPS) === JSON.stringify(qualityChainNightSteps({}).map((s) => s.args[0])));
}
{ // 2026-12-26 作業員W1（台帳 #1786・統括役 12/26「試験の鎖から audit-exam-part-reach を呼ぶ件: 置き場は exam-night-jobs・手元のファイルだけ・LLM 0・DB 0」）
  const xs = nightZeroCostSteps("x.json", { env: {} }); const i = (f: string) => xs.findIndex((x) => x.args[0] === f);
  const E = "scripts/audit-exam-part-reach.ts", at = i(E), st = xs[at];
  t("#1786: 試験の連携の4つは毎晩1本・試験の外れの層のすぐ後", at > 0 && xs.filter((x) => x.args[0] === E).length === 1 && xs[at - 1].args[0] === "scripts/audit-exam-miss-layer.ts", at);
  t("#1786: 実際の外れの新しい対（--realmiss=latest）・数だけを auto に書く・ラベルの決め打ちなし・上限 5分以下", !!st && st.args.includes("--realmiss=latest") && st.args.includes("--write=auto") && !st.args.some((a) => /^--(on|off)=/.test(a)) && st.timeoutMin > 0 && st.timeoutMin <= 5, st?.args);
  const ROOT = join(__dirname, "..", "..", "..");
  const read = (p: string) => { try { return readFileSync(join(ROOT, p), "utf8"); } catch { return null; } };
  const has = (p: string) => existsSync(join(ROOT, p));
  const reached: string[] = [];
  const readRec = (p: string) => { const x = read(p); if (x != null) reached.push(p); return x; };
  // カセットは読むだけ（readEntry＝録音のファイルを開くだけ・DEFAULT_CASSETTE_DIR と examCacheRoot＝置き場の道筋）。録る・呼ぶ口はたどらない
  const safe = { ...LLM_REACH_SAFE, "scripts/lib/llm-cassette.ts": ["examCacheRoot", "DEFAULT_CASSETTE_DIR", "readEntry"] };
  const r = llmReachOf(E, readRec, has, safe);
  t("#1786: LLM 0（入口から import をたどって LLM の呼び出しの印に届かない）", has(E) && r.files > 3 && r.hits.length === 0, r.hits);
  const cas = read("scripts/lib/llm-cassette.ts") ?? "";
  const body = cas.slice(cas.indexOf("export function readEntry"), cas.indexOf("function writeEntry"));
  t("#1786 自己点検: 読むだけにした readEntry はファイルを開くだけ（fetch も LLM の印も無い・名前を変えたら止まる）", body.length > 40 && /readFileSync/.test(body) && !/fetch\s*\(/.test(body) && !LLM_CALL_SIGN.test(body));
  const DB_SIGN = /createClient\s*\(|\/rest\/v1\b|SUPABASE_SERVICE_ROLE_KEY|from\s+["']@supabase\/supabase-js["']/;
  const dbHits = reached.filter((p) => codeLinesOf(read(p) ?? "").some((l) => DB_SIGN.test(l)));
  // 届くだけで呼ばない DB の口（理由つき）。部品の表（app/lib/part-reach.ts）が switch-stage を import する＝段の読み（rollout_overrides）が届くが、数えは純関数で呼ばない
  //   （12/26 作業員W1: 鍵を偽にして fetch を止める門で流し、fetch 0 回・[rollout] の印 0 を確かめた）。新しい DB の口が届いたらここで止まる
  const DB_REACH_OK: Readonly<Record<string, string>> = { "app/lib/rollout.ts": "switch-stage の段の読み（数えでは呼ばない）" };
  t("#1786: DB 0（たどれるファイルの DB の口は理由つきの1つだけ・入口と数えの部品には無い）", reached.length === r.files && dbHits.every((p) => p in DB_REACH_OK) && ![E, "scripts/lib/exam-part-reach.ts", "app/lib/part-reach.ts", "scripts/lib/part-reach-inputs.ts"].some((p) => dbHits.includes(p)), dbHits);
  t("#1786 自己点検: DB の印は DB を読む台本には出る（目隠しになっていない）", codeLinesOf(read("scripts/audit-rule-vs-brain.ts") ?? "").some((l) => DB_SIGN.test(l)) || codeLinesOf(read("scripts/lib/supabase-admin.ts") ?? "").some((l) => DB_SIGN.test(l)));
}
{ // 2026-12-26 作業員W1（台帳 #1786・統括役 12/26 の OK ①「輪の台本を同じ鎖の decision-exam-align の後に（--db --prod-delay の軽い読み）」・③「--write と --ledger=on はまだ off」・「朝の鎖に同じ1行を足すのも OK」）
  const xs = nightZeroCostSteps("x.json", { env: {} }); const i = (f: string) => xs.findIndex((x) => x.args[0] === f);
  const L = "scripts/exam-fix-loop.ts", at = i(L), st = xs[at];
  t("#1786: 試験の輪は毎晩1本・決めと試験の正解・届き（decision-exam-align）のすぐ後・連携の4つより後", at > 0 && xs.filter((x) => x.args[0] === L).length === 1 && xs[at - 1].args[0] === "scripts/audit-decision-exam-align.ts" && i("scripts/audit-exam-part-reach.ts") >= 0 && i("scripts/audit-exam-part-reach.ts") < at, at);
  t("#1786: 試験の輪は --db --prod-delay の軽い読みだけ・--write と --ledger=on は統括役が2晩の計画を読んで OK を出すまで付けない", !!st && st.args.includes("--db") && st.args.includes("--prod-delay") && !st.args.includes("--write") && !st.args.some((a) => /^--ledger=/.test(a)) && st.timeoutMin > 0 && st.timeoutMin <= 5, st?.args);
  t("#1786: 鎖の1行は正本（EXAM_FIX_LOOP_STEP）と同じ", JSON.stringify(st) === JSON.stringify(EXAM_FIX_LOOP_STEP));
  const ROOT = join(__dirname, "..", "..", "..");
  const read = (p: string) => { try { return readFileSync(join(ROOT, p), "utf8"); } catch { return null; } };
  const has = (p: string) => existsSync(join(ROOT, p));
  const safe = { ...LLM_REACH_SAFE, "scripts/lib/llm-cassette.ts": ["examCacheRoot", "DEFAULT_CASSETTE_DIR", "readEntry"] };
  const r = llmReachOf(L, read, has, safe);
  t("#1786: 試験の輪も LLM 0（入口から import をたどって LLM の呼び出しの印に届かない）", has(L) && r.files > 3 && r.hits.length === 0, r.hits);
  // 朝の鎖（exam-conductor の朝の回・前の晩の結果の読みの後）: 連携の4つの1行（晩の初めと同じ物・引数がずれない）→ 駅の学びの確かな物だけ当てる1行
  //   2026-12-26 W2: 2本目を足した（統括役 12/26 #1445「毎朝の鎖に1行入れる」・KB b7a0c71e）。連携の4つの1行の決まり（DB の読み書きなし）は今のまま、駅の学びの1行は確かな物だけ書く（下で絞る）
  const ms = nightResultsMorningSteps();
  t("#1786: 朝の回の1本目は連携の4つの1行・晩の初めの1行と同じ（正本 EXAM_PART_REACH_STEP）", ms.length === 11 && JSON.stringify(ms[0]) === JSON.stringify(xs[i("scripts/audit-exam-part-reach.ts")]) && JSON.stringify(ms[0]) === JSON.stringify(EXAM_PART_REACH_STEP));
  t("#1786: 連携の4つの1行に DB の読み書きを入れない（数だけの --write=auto の1本）", !ms[0].args.includes("--db") && !ms[0].args.includes("--write"));
  t("朝の回の台本はどれも LLM 0（入口から import をたどって LLM の呼び出しの印に届かない）", ms.every((s) => has(s.args[0]) && llmReachOf(s.args[0], read, has, safe).hits.length === 0), ms.map((s) => [s.args[0], llmReachOf(s.args[0], read, has, safe).hits]));
  const sl = ms[1];
  t("#1445: 朝の回の2本目は駅の学びの確かな物だけ当てる1行（正本 STATION_LEARN_MORNING_STEP・晩の初めには入れない）", JSON.stringify(sl) === JSON.stringify(STATION_LEARN_MORNING_STEP) && i("scripts/station-miss-learn.ts") < 0);
  t("#1445: 駅の学びは --apply-sure だけ（戻す・上限を上げる・閉じだけ・案の書き出しの引数を付けない・3分）", sl.args[0] === "scripts/station-miss-learn.ts" && sl.args.slice(1).join(" ") === "--apply-sure" && sl.timeoutMin > 0 && sl.timeoutMin <= 5, sl.args);
  // 2026-12-31 作業員W2（台帳 #1961・統括役 12/31「案A（3本目の AIX の表の前）で OK」「試験には『fill は表を読む段（AIX の表・バックデータの点検・grasp）より前』を順の形で入れてください（番号の決め打ちだけにしない）」）:
  //   3本目＝バックデータを埋める1行（fill-turn-backdata --apply・env は 12/30 06:49 の手の --apply と同じ BACKDATA_SUBSTATE_KEEP=on・決まりは台本のまま）
  const fl = ms[2], flAt = ms.findIndex((s) => s.args[0] === "scripts/fill-turn-backdata.ts");
  t("#1961: 朝の回の3本目はバックデータを埋める1行（正本 BACKDATA_FILL_MORNING_STEP・朝の回に1本・晩の初めには入れない）", JSON.stringify(fl) === JSON.stringify(BACKDATA_FILL_MORNING_STEP) && flAt === 2 && ms.filter((s) => s.args[0] === "scripts/fill-turn-backdata.ts").length === 1 && i("scripts/fill-turn-backdata.ts") < 0, flAt);
  {
    // 順の形: 表（conductor_turn_vectors）を読む段は全部 fill の後。名前で3つ（AIX の表・バックデータの点検・grasp）と、入口の台本の字（注記を除く）で表を読む段の全部
    const at = (f: string) => ms.findIndex((s) => s.args[0] === f);
    const named = ["scripts/aix-registry-build.ts", "scripts/audit-backdata-daily.ts", "scripts/grasp-hit-daily.ts"];
    t("#1961: fill は表を読む段（AIX の表・バックデータの点検・grasp）より前（順の形・番号の決め打ちでない）", flAt >= 0 && named.every((f) => at(f) > flAt), named.map((f) => [f, at(f)]));
    const readsTable = (f: string) => /\.from\("conductor_turn_vectors"\)/.test(codeLinesOf(read(f) ?? "").join("\n"));
    const readers = ms.map((s, k) => ({ f: s.args[0], k })).filter((x) => x.f !== "scripts/fill-turn-backdata.ts" && readsTable(x.f));
    t("#1961: 入口の台本の字で表を読む段は全部 fill の後（見つけた読む段に名前の3つが入る＝見つけ方が空回りしていない）", readers.length >= named.length && named.every((f) => readers.some((x) => x.f === f)) && readers.every((x) => x.k > flAt), readers);
    t("#1961: 見つけ方の自己点検（fill の台本も表を読む・表を読まない連携の4つの台本は読む段に入らない）", readsTable("scripts/fill-turn-backdata.ts") && !readsTable("scripts/audit-exam-part-reach.ts"));
  }
  t("#1961: 引数は --apply だけ（--limit・--refill・--force-day・--a3・--pin を付けない＝決まりは台本のまま）・上限 10分以下", !!fl && fl.args[0] === "scripts/fill-turn-backdata.ts" && fl.args.slice(1).join(" ") === "--apply" && fl.timeoutMin > 0 && fl.timeoutMin <= 10, fl?.args);
  t("#1961: env は BACKDATA_SUBSTATE_KEEP=on の1つだけ（12/30 06:49 の手の --apply と同じ）", !!fl?.env && JSON.stringify(fl.env) === JSON.stringify({ BACKDATA_SUBSTATE_KEEP: "on" }), fl?.env);
  t("#1961: env を持つ段は fill だけ・env の名に鍵・秘密の名（KEY・SECRET・TOKEN）を入れない", ms.filter((s) => s.env).length === 1 && ms.every((s) => Object.keys(s.env ?? {}).every((k) => !/KEY|SECRET|TOKEN/.test(k))), ms.filter((s) => s.env).map((s) => s.args[0]));
  {
    // 決まりは台本のまま（同じ版は飛ばす・結末の決まっていない番は20時間で埋め直す・上限 1500・夜だけ）・止める所は終わりの番号 1（黙って通さない）
    const fts = (read("scripts/fill-turn-backdata.ts") ?? "").replace(/\r\n/g, "\n");
    t("#1961: 台本の夜だけの門（JST 22〜9時・昼は --force-day の時だけ＝段には付けない）", /if \(!\(h >= 22 \|\| h < 9\) && !FORCE_DAY\) throw new Error/.test(fts));
    t("#1961: 台本の上限の既定は 1500（最大 5000）", /const LIMIT = Math\.min\(5000, Math\.max\(1, Number\(arg\("limit", "1500"\)\) \|\| 1500\)\);/.test(fts));
    t("#1961: 同じ版は飛ばし、結末の決まっていない番（won・lost 以外・90日の内）は20時間で埋め直す",
      /r\.backdata_src === src && !REFILL && r\.outcome_stage !== "won" && r\.outcome_stage !== "lost" && nowMs - Date\.parse\(r\.turn_at\) <= 90 \* 86_400_000 && nowMs - \(Date\.parse\(r\.backdata_at \?\? ""\) \|\| 0\) >= 20 \* 3_600_000/.test(fts) && /REFILL \|\| r\.backdata_src !== src \|\| stale\(r\)/.test(fts));
    t("#1961: 止める所（列の守り・llm の札の守り）は投げる＝終わりの番号 1・書けない行がある時も 1（main の書く所の後）",
      /if \(colStop\) throw new Error\(colStop\);/.test(fts) && /if \(keepStop\) throw new Error\(keepStop\);/.test(fts) && /main\(\)\.catch\(\(e\) => \{ console\.error\([^\n]*\); process\.exitCode = 1; \}\);/.test(fts) && /if \(ng\) process\.exitCode = 1;\n\}\nmain\(\)\.catch\(/.test(fts));
  }
  // 2026-12-27 作業員W1（台帳 #1771・統括役 12/27「鎖の段は枝に用意しておいて OK（合流は竹内さんの答えの後）」）: 3本目（#1961 から4本目＝fill の後）＝AIX をデータベースで管理する表を作り直す1行
  const ar = ms[3];
  t("#1771: 朝の回の4本目（#1961 から fill の後）は AIX の表の1行（正本 AIX_REGISTRY_MORNING_STEP・晩の初めには入れない）", JSON.stringify(ar) === JSON.stringify(AIX_REGISTRY_MORNING_STEP) && i("scripts/aix-registry-build.ts") < 0);
  t("#1771: AIX の表は --write だけ・上限 5分以下", ar.args[0] === "scripts/aix-registry-build.ts" && ar.args.slice(1).join(" ") === "--write" && ar.timeoutMin > 0 && ar.timeoutMin <= 5, ar.args);
  // 2026-12-28 作業員W2（台帳 #1960・#1957 ⑥ A1・統括役 12/28 1時台「A1: OK」）: 4本目＝バックデータの毎朝の点検（quality_daily backdata:*）。
  //   12/26 に手で書いた行だけで、どの鎖にも無かった（12/27・12/28 の朝は古い数で緑）。晩の初めに入れない＝同じ日に2回書かない
  const bd = ms[4];
  t("#1960: 朝の回の5本目はバックデータの毎朝の点検（正本 BACKDATA_DAILY_MORNING_STEP・晩の初めには入れない）", JSON.stringify(bd) === JSON.stringify(BACKDATA_DAILY_MORNING_STEP) && i("scripts/audit-backdata-daily.ts") < 0);
  t("#1960: バックデータの点検は --write だけ（表の置き場は既定の倉庫の exam-cache）・上限 5分以下", bd.args[0] === "scripts/audit-backdata-daily.ts" && bd.args.slice(1).join(" ") === "--write" && bd.timeoutMin > 0 && bd.timeoutMin <= 5, bd.args);
  const bdSrc = (read("scripts/audit-backdata-daily.ts") ?? "").replace(/\r\n/g, "\n");
  t("#1960: 台本は --write の時だけ書く・1日1行の上書き（day・metric・scope）・消さない", /const WRITE = process\.argv\.includes\("--write"\)/.test(bdSrc) && /if \(!WRITE\)/.test(bdSrc) && /onConflict: "day,metric,scope"/.test(bdSrc) && !/\.delete\(/.test(bdSrc));
  const arSrc = (read("scripts/aix-registry-build.ts") ?? "").replace(/\r\n/g, "\n"), arLib = (read("scripts/lib/aix-registry.ts") ?? "").replace(/\r\n/g, "\n");
  t("#1771: 台本の中の門（JST 9〜22時は書かずに終わりの番号 1）・1日1行の上書き（day・metric・scope）・古い行は is_current=false（消さない）", /if \(!aixRegistryWindowOk\(nowMs\)\) \{[^\n]*process\.exit\(1\)/.test(arSrc) && /quality_daily: "day,metric,scope"/.test(arLib) && /update\(\{ is_current: false \}\)/.test(arLib) && !/\.delete\(/.test(arLib) && !/\.delete\(/.test(arSrc));
  // 2026-12-29 作業員W2（台帳 #2037・統括役 12/29 17時台「毎朝の『残高の減り ÷ 記録の額』…#2037 の閉じる時の見張りの1行として」）: 6本目＝費用の記録の見張り（12/31 の #1961 で3本目に fill が入り 5→6本目）。
  //   晩の初め（全部の試験の晩の回しのすぐ前）と朝の回の2回＝昼の窓と晩の窓を閉じる。同じ正本の1行（引数がずれない）。LLM 0 は上の「朝の回の台本はどれも LLM 0」が見る
  const cw = ms[5], cwAt = i("scripts/cost-record-watch.ts");
  t("#2037: 朝の回の6本目は費用の記録の見張り（正本 COST_RECORD_WATCH_STEP）", JSON.stringify(cw) === JSON.stringify(COST_RECORD_WATCH_STEP));
  t("#2037: 晩の初めにも同じ1行が1本・全部の試験の晩の回しのすぐ前（一番後はそちらのまま）", cwAt > 0 && xs.filter((x) => x.args[0] === "scripts/cost-record-watch.ts").length === 1 && JSON.stringify(xs[cwAt]) === JSON.stringify(COST_RECORD_WATCH_STEP) && xs[cwAt + 1]?.args[0] === "scripts/all-tests-night.ts" && cwAt === xs.length - 2, cwAt);
  t("#2037: 引数は台本の名だけ（--no-balance・--hours を付けない＝残高を毎回読む・窓は前の控えから）・上限 5分以下", !!cw && cw.args.length === 1 && cw.args[0] === "scripts/cost-record-watch.ts" && cw.timeoutMin > 0 && cw.timeoutMin <= 5, cw?.args);
  { const off = nightZeroCostSteps("x.json", { env: { ALL_TESTS_NIGHT: "off" } }); t("#2037: ALL_TESTS_NIGHT=off の晩は見張りが一番後（全部の試験を止めても見張りは抜けない）", off[off.length - 1].args[0] === "scripts/cost-record-watch.ts"); }
  // 2026-12-29 作業員W2（台帳 #2002 の土台・#2081 (a)・統括役 12/29 22時台「判断書 digest.ar の substate が入る率を、駅ごとに朝の数え（#2081 の (a)）に足してください」）:
  //   7本目＝AIX-META の朝の数え（12/31 の #1961 で3本目に fill が入り 6→7本目）。晩の初めには入れない（判断の窓は朝に閉じる）。
  //   quality_daily grasp:substate は統括役 12/29 23時台の OK（枝に --write を足す・DDL 無し・scope の CHECK と照らす試験）＝ --write 付き
  const gh = ms[6];
  t("#2081 (a): 朝の回の7本目は AIX-META の朝の数え（正本 GRASP_HIT_MORNING_STEP・晩の初めには入れない）", JSON.stringify(gh) === JSON.stringify(GRASP_HIT_MORNING_STEP) && i("scripts/grasp-hit-daily.ts") < 0);
  // 2026-12-31 作業員W2（台帳 #1965 ①・統括役 12/31 06時台「朝の鎖の --hit は頼みます」）: --hit を足した＝把握の欄ごとの当たり grasp:hit:<欄> も毎朝書く（書くのは --write と --hit の両方の時だけ）
  t("#2081 (a)・#1965: 引数は --write と --hit だけ（窓の日数を変えない）・上限 5分以下", !!gh && gh.args[0] === "scripts/grasp-hit-daily.ts" && gh.args.slice(1).join(" ") === "--write --hit" && gh.timeoutMin > 0 && gh.timeoutMin <= 5, gh?.args);
  const ghSrc = (read("scripts/grasp-hit-daily.ts") ?? "").replace(/\r\n/g, "\n");
  t("#2081 (a): 台本の中の門（JST 9〜22時は終わりの番号 1）・--write の時だけ書く・1日1行の上書き（day・metric・scope）・消さない",
    /if \(!writeHourOk\(nowMs\)\) \{[^\n]*process\.exit\(1\)/.test(ghSrc) && /const WRITE = process\.argv\.includes\("--write"\)/.test(ghSrc) && /if \(!WRITE\)/.test(ghSrc) && /onConflict: "day,metric,scope"/.test(ghSrc) && !/\.delete\(/.test(ghSrc));
  {
    // 書く前に scope の CHECK（quality_daily_scope_chk と同じ名簿）と照らす＝照らしが upsert より前にあり、合わない時は投げる
    const chk = ghSrc.indexOf("qualityDailyRowProblems(q)"), up = ghSrc.indexOf('sb.from("quality_daily").upsert(q');
    t("#2081 (a): quality_daily に書く前に scope の CHECK と照らす（照らし→upsert の順・合わない時は投げる）", chk > 0 && up > chk && /if \(bad\.badScope\.length \|\| bad\.dupKeys\.length\) throw/.test(ghSrc), [chk, up]);
  }
  // 2026-12-31 作業員W2（台帳 #2068・統括役 12/31 の答え (a)「map:promise:kept_true:two_step・scope takeuchi と all・線は n が 20 を超えてから値を読む」）:
  //   8本目＝地図の2段の一手の後の2段目の AIX の朝の数え（#1961 で 7→8本目）。晩の初めには入れない（同じ日に2回書かない）。書き方の門は 7本目と同じ形
  const t2 = ms[7];
  t("#2068: 朝の回の8本目は地図の2段の一手の後の2段目の数え（正本 MAP_TWO_STEP_MORNING_STEP・晩の初めには入れない）", JSON.stringify(t2) === JSON.stringify(MAP_TWO_STEP_MORNING_STEP) && i("scripts/map-two-step-daily.ts") < 0);
  t("#2068: 引数は --write だけ・上限 5分以下", !!t2 && t2.args[0] === "scripts/map-two-step-daily.ts" && t2.args.slice(1).join(" ") === "--write" && t2.timeoutMin > 0 && t2.timeoutMin <= 5, t2?.args);
  const t2Src = (read("scripts/map-two-step-daily.ts") ?? "").replace(/\r\n/g, "\n");
  t("#2068: 台本の中の門（JST 9〜22時は終わりの番号 1）・--write の時だけ書く・1日1行の上書き（day・metric・scope）・消さない",
    /if \(!writeHourOk\(nowMs\)\) \{[^\n]*process\.exit\(1\)/.test(t2Src) && /const WRITE = process\.argv\.includes\("--write"\)/.test(t2Src) && /if \(!WRITE\)/.test(t2Src) && /onConflict: "day,metric,scope"/.test(t2Src) && !/\.delete\(/.test(t2Src));
  {
    const chk = t2Src.indexOf("qualityDailyRowProblems(q)"), up = t2Src.indexOf('sb.from("quality_daily").upsert(q'), wr = t2Src.indexOf("if (!WRITE)");
    t("#2068: quality_daily に書く前に scope の CHECK と照らす（--write の門→照らし→upsert の順・合わない時は投げる）", wr > 0 && chk > wr && up > chk && /if \(bad\.badScope\.length \|\| bad\.dupKeys\.length\) throw/.test(t2Src), [wr, chk, up]);
  }
  // 2027-01-01 作業員W2（台帳 #2184・統括役 01/01 0時台「③ 毎朝 quality_daily に1行…どこで毎朝回すかは今の朝の鎖を読んで決める」）:
  //   9本目＝試験の判定と本番の影の向きが合う率（その朝の晩の結果の表と全部 on の組の判定の控えを読む＝前の晩の結果の読みの朝の回の後）。晩の初めには入れない（同じ日に2回書かない）。
  //   台本の門と書き方（夜だけ・--write の時だけ・照らし→upsert・消さない・読む列）は scripts/lib/__tests__/exam-shadow-agree.test.ts が止める
  const sa = ms[8];
  t("#2184: 朝の回の9本目は試験の判定と本番の影の向きが合う率（正本 EXAM_SHADOW_AGREE_MORNING_STEP・晩の初めには入れない）", JSON.stringify(sa) === JSON.stringify(EXAM_SHADOW_AGREE_MORNING_STEP) && ms.length === 11 && i("scripts/exam-shadow-agree.ts") < 0 && ms.filter((s) => s.args[0] === "scripts/exam-shadow-agree.ts").length === 1);
  t("#2184: 引数は --write だけ（窓の日数・控えの置き場を変えない）・上限 5分以下・env を持たない", !!sa && sa.args[0] === "scripts/exam-shadow-agree.ts" && sa.args.slice(1).join(" ") === "--write" && sa.timeoutMin > 0 && sa.timeoutMin <= 5 && !("env" in sa), sa?.args);
  t("#2184: 晩の結果の読み（朝の回の引数）は段の前に流れる＝段は前の晩の結果の読みの台本の名でない", ms.every((s) => s.args[0] !== "scripts/audit-night-results.ts") && nightResultsMorningArgs("x.json")[0] === "scripts/audit-night-results.ts");
  // 2027-01-01 作業員W2（台帳 #2225・KB 4ef50198「本番に反映までやり切る」）: 10本目（一番後）＝竹内さんの番を試験の正解に分けたかの数え（audit-exam-takeuchi --write）。
  //   【線】の物差し exam_takeuchi:coverage が手の1回だけで、どの鎖にも無かった（本番で1行も書かれない）。台本の門と書き方は scripts/lib/__tests__/exam-takeuchi-coverage.test.ts が止める
  const tk = ms[9];
  t("#2225: 朝の回の10本目は竹内さんの番を試験の正解に分けたかの数え（正本 EXAM_TAKEUCHI_MORNING_STEP・晩の初めには入れない・1本だけ）", JSON.stringify(tk) === JSON.stringify(EXAM_TAKEUCHI_MORNING_STEP) && i("scripts/audit-exam-takeuchi.ts") < 0 && ms.filter((s) => s.args[0] === "scripts/audit-exam-takeuchi.ts").length === 1);
  // 2027-01-02 統括役（台帳 #2253・KB 180ef0ef）: 11本目（一番後）＝出口の数（exit-plan --write）。積まない（--queue を付けない＝積むのは係の夜の手配だけ）
  { const ex = ms[10];
    t("#2253: 朝の回の11本目は出口の数（正本 EXIT_PLAN_MORNING_STEP・晩の初めには入れない・1本だけ）・引数は --write だけ（--queue を付けない）・上限 5分以下", JSON.stringify(ex) === JSON.stringify(EXIT_PLAN_MORNING_STEP) && i("scripts/exit-plan.ts") < 0 && ms.filter((s) => s.args[0] === "scripts/exit-plan.ts").length === 1 && ex.args.slice(1).join(" ") === "--write" && ex.timeoutMin > 0 && ex.timeoutMin <= 5 && !("env" in ex), ex?.args); }
  t("#2225: 引数は --write だけ（--out で作業ツリーを汚さない）・上限 5分以下・env を持たない", !!tk && tk.args[0] === "scripts/audit-exam-takeuchi.ts" && tk.args.slice(1).join(" ") === "--write" && tk.timeoutMin > 0 && tk.timeoutMin <= 5 && !("env" in tk), tk?.args);
  {
    // 窓の形: 朝の回が流れうる時刻（nightResultsMorningDue が due になる全部の時刻）は、台本の門 nightOkJst の内＝8時台の朝に「夜だけ」で書かずに終わらない（01/01 の門は翌8時まで＝8時台が抜けていた）
    const hours = Array.from({ length: 48 }, (_, k) => Date.parse("2027-01-01T15:00:00Z") + k * 30 * 60_000); // JST 01/02 0:00 から30分ごと24時間
    const dueAt = hours.filter((ms0) => nightResultsMorningDue(null, ms0, { queueEmpty: true, selfImproveDue: false }, {}).due);
    t("#2225: 朝の回が流れうる時刻は全部、数えの台本の門（nightOkJst）の内", dueAt.length >= 8 && dueAt.every((ms0) => nightOkJst(ms0)), dueAt.filter((ms0) => !nightOkJst(ms0)).map((ms0) => new Date(ms0 + 9 * 3600_000).toISOString().slice(11, 16)));
    t("#2225 自己点検: 門は営業時間（JST 9〜22時）には開かない", hours.filter((ms0) => { const h = new Date(ms0 + 9 * 3600_000).getUTCHours(); return h >= 9 && h < 22; }).every((ms0) => !nightOkJst(ms0)));
  }
  {
    // 2027-01-01 作業員W2（#2225・#2184 の同じ型）: 朝の段が quality_daily に書く物差しは、止まったら気づく名簿（quality-chain-health の NIGHT_JOBS）にもある。
    //   12/31 の grasp・two_step と 01/01 の exam_shadow_agree は、朝の鎖に足した後に名簿へ足し忘れた（止まっても誰も赤にしない）。朝の段を足したら、ここで書く物差しか書かない訳を決める
    const MORNING_QD: Readonly<Record<string, { sample: string } | { why: string }>> = {
      "scripts/audit-exam-part-reach.ts": { why: "書くのは exam-part-reach/latest.json だけ（quality_daily に書かない）" },
      "scripts/station-miss-learn.ts": { why: "書くのは station_map の確かな物と station-learn/summary.json（流れの点検 station_learn_closing が要約の新しさを見る）" },
      "scripts/fill-turn-backdata.ts": { why: "表の列を埋めるだけ（埋めた後の数は次の段の backdata:rows が書く）" },
      "scripts/aix-registry-build.ts": { sample: "aix_registry:red" },
      "scripts/audit-backdata-daily.ts": { sample: "backdata:rows" },
      "scripts/cost-record-watch.ts": { why: "書くのは cost-watch/summary.json と控え（quality_daily は読むだけ）" },
      "scripts/grasp-hit-daily.ts": { sample: "grasp:substate" },
      "scripts/map-two-step-daily.ts": { sample: "map:promise:kept_true:two_step" },
      "scripts/exam-shadow-agree.ts": { sample: "exam_shadow_agree" },
      "scripts/audit-exam-takeuchi.ts": { sample: "exam_takeuchi:coverage" },
      "scripts/exit-plan.ts": { sample: "exit_chain:off" }, // 2027-01-02 W2（#2233）: 表の決まりの内の形（exit_chain:<中身>・scope all）
    };
    const undeclared = ms.map((s) => s.args[0]).filter((f) => !(f in MORNING_QD));
    t("#2225: 朝の段は全部、書く物差しか書かない訳を持つ（段を足したらここで決める）", undeclared.length === 0 && Object.keys(MORNING_QD).every((f) => ms.some((s) => s.args[0] === f)), undeclared);
    const unwatched = Object.entries(MORNING_QD).filter(([, v]) => "sample" in v && NIGHT_JOBS.filter((j) => j.re.test(v.sample)).length !== 1).map(([f]) => f);
    t("#2225: 朝の段の書く物差しは NIGHT_JOBS のちょうど1行に当たる（止まったら次の朝に赤）", unwatched.length === 0, unwatched);
    const QD_WRITE = /from\("quality_daily"\)\s*\.(upsert|insert)\(/;
    const writesButWhy = Object.entries(MORNING_QD).filter(([f, v]) => "why" in v && codeLinesOf(read(f) ?? "").some((l) => QD_WRITE.test(l))).map(([f]) => f);
    t("#2225: 書かない訳の段の台本に quality_daily の書き込みが無い（訳が嘘になっていない）", writesButWhy.length === 0, writesButWhy);
    t("#2225 自己点検: 書き込みの印は書く台本には出る（目隠しになっていない）", ["scripts/audit-exam-takeuchi.ts", "scripts/exam-shadow-agree.ts", "scripts/audit-backdata-daily.ts"].every((f) => codeLinesOf(read(f) ?? "").some((l) => QD_WRITE.test(l))));
  }
  const cond = (read("scripts/exam-conductor.ts") ?? "").replace(/\r\n/g, "\n");
  const a = cond.indexOf("const nrArgs = nightResultsMorningArgs("), b = cond.indexOf("for (const st of nightResultsMorningSteps())"), c = cond.indexOf('if (si.due && jobEnvGate("毎朝の1枚（self-improve --write）"');
  // 2026-12-31 作業員W2（#1961）: 段が env を持つ時だけ子の env に足す（段の env が勝つ順・持たない段は env を渡さない＝係の env のまま）
  t("#1961: 係は段の env を子の env に足す（{ ...process.env, ...st.env }・持たない段は今まで通り）", b > 0 && c > b && cond.slice(b, c).includes("...(st.env ? { env: { ...process.env, ...st.env } } : {})"), [b, c]);
  t("#1786: exam-conductor の朝の回が、前の晩の結果の読みの後・毎朝の1枚の前に朝の鎖を流す（出力は night-out の -morning）", a > 0 && b > a && c > b && cond.slice(b, c).includes("-morning`"), [a, b, c]);
}
{ // 2026-12-26 作業員W1（統括役の OK「strategy-kb-link を晩の鎖に入れる → OK。DB は軽い読みだけ・LLM 0 の時に限ります」・#1832「同じ物差しで毎朝出す」）
  const xs = nightZeroCostSteps("x.json", { env: {} }); const i = (f: string) => xs.findIndex((x) => x.args[0] === f); const n = (f: string) => xs.filter((x) => x.args[0] === f).length;
  const K = "scripts/strategy-kb-link.ts", N = "scripts/audit-near-opinion-daily.ts", M = "scripts/audit-map-axis.ts";
  t("#1763: 設計知見と考えを葉に結ぶのは毎晩1本・作戦の表の読み出しの後・試験の輪（kb-links.json を読む）の前", n(K) === 1 && i(K) > i("scripts/strategy-table-readout.ts") && i(K) < i("scripts/exam-fix-loop.ts"));
  t("#1832: 近い番の意見の届きは毎晩1本・--write（前の日と今日を日ごとに）・--hours も --day も付けない", n(N) === 1 && xs[i(N)].args.includes("--write") && !xs[i(N)].args.some((a) => a.startsWith("--hours") || a.startsWith("--day")));
  // 2026-12-27 作業員W1（#1762・統括役の OK と条件）: 地図を軸の点検の表は毎晩1本・--write と --out=auto（作業ツリーを汚さない）・全部の記録の表と駅ごとの物差しの後
  t("#1762: 地図を軸の点検の表は毎晩1本・--write・--out=auto・全部の記録の表と駅ごとの物差しの後", n(M) === 1 && xs[i(M)].args.includes("--write") && xs[i(M)].args.includes("--out=auto") && i(M) > i("scripts/full-record-turns.ts") && i(M) > i("scripts/audit-route-station-daily.ts") && xs[i(M)].timeoutMin > 0 && xs[i(M)].timeoutMin <= 10);
  const ROOT = join(__dirname, "..", "..", "..");
  const read = (p: string) => { try { return readFileSync(join(ROOT, p), "utf8"); } catch { return null; } };
  const has = (p: string) => existsSync(join(ROOT, p));
  const safe = { ...LLM_REACH_SAFE, "scripts/lib/llm-cassette.ts": ["examCacheRoot", "DEFAULT_CASSETTE_DIR", "readEntry"] };
  for (const f of [K, N, M]) { const r = llmReachOf(f, read, has, safe); t(`${f}: LLM 0（入口から import をたどって LLM の呼び出しの印に届かない）`, has(f) && r.files > 1 && r.hits.length === 0, r.hits); }
}
{ // 2026-12-28 作業員W1（台帳 #1964）: 駅の想定の表＝毎晩1本・--write・全部の記録の表（同じ晩の表で作る）の後・葉に結ぶのすぐ後・上限 5分以下・LLM 0
  const xs = nightZeroCostSteps("x.json", { env: {} }); const S = "scripts/station-expect-build.ts"; const at = xs.findIndex((x) => x.args[0] === S);
  t("#1964: 駅の想定の表は毎晩1本・--write・全部の記録の表の後・設計知見を葉に結ぶのすぐ後・上限 5分以下", at > 0 && xs.filter((x) => x.args[0] === S).length === 1 && xs[at].args.includes("--write") && !xs[at].args.includes("--snapshot") && at > xs.findIndex((x) => x.args[0] === "scripts/full-record-turns.ts") && xs[at - 1].args[0] === "scripts/strategy-kb-link.ts" && xs[at].timeoutMin > 0 && xs[at].timeoutMin <= 5, at);
  t("#1964: 入れても晩の初めの3本の順（全部の記録の表 → 作戦の表の読み出し → 60日の照らし）は同じ", xs[0].args[0] === "scripts/full-record-turns.ts" && xs[1].args[0] === "scripts/strategy-table-readout.ts" && xs[2].args[0] === "scripts/audit-route-progress-takeuchi.ts");
  const ROOT = join(__dirname, "..", "..", "..");
  const read = (p: string) => { try { return readFileSync(join(ROOT, p), "utf8"); } catch { return null; } };
  const has = (p: string) => existsSync(join(ROOT, p));
  const r = llmReachOf(S, read, has, LLM_REACH_SAFE);
  t(`${S}: LLM 0（入口から import をたどって LLM の呼び出しの印に届かない）`, has(S) && r.files > 1 && r.hits.length === 0, r.hits);
}
{ // 2026-12-28 作業員W1（台帳 #2004）: 地図の木＝毎晩1本・--write（DB の写し --rows を渡さない）・全部の記録の表の後・駅の想定の表のすぐ後・上限 5分以下・LLM 0
  const xs = nightZeroCostSteps("x.json", { env: {} }); const S = "scripts/map-tree-build.ts"; const at = xs.findIndex((x) => x.args[0] === S);
  t("#2004: 地図の木は毎晩1本・--write・写しを渡さない・全部の記録の表の後・駅の想定の表のすぐ後・上限 5分以下", at > 0 && xs.filter((x) => x.args[0] === S).length === 1 && xs[at].args.includes("--write") && !xs[at].args.some((a) => a.startsWith("--rows=") || a.startsWith("--out=")) && at > xs.findIndex((x) => x.args[0] === "scripts/full-record-turns.ts") && xs[at - 1].args[0] === "scripts/station-expect-build.ts" && xs[at].timeoutMin > 0 && xs[at].timeoutMin <= 5, at);
  const ROOT = join(__dirname, "..", "..", "..");
  const read = (p: string) => { try { return readFileSync(join(ROOT, p), "utf8"); } catch { return null; } };
  const has = (p: string) => existsSync(join(ROOT, p));
  const r = llmReachOf(S, read, has, LLM_REACH_SAFE);
  t(`${S}: LLM 0（入口から import をたどって LLM の呼び出しの印に届かない）`, has(S) && r.files > 1 && r.hits.length === 0, r.hits);
}
{ // 2026-12-28 作業員W1（台帳 #2003）: 逆算の道の物差し＝毎晩1本・--write（DB の写し --rows も --json も渡さない）・地図の木のすぐ後（同じ晩の表の行で数える）・上限 5分以下・LLM 0
  const xs = nightZeroCostSteps("x.json", { env: {} }); const S = "scripts/map-tree-routes-cover.ts"; const at = xs.findIndex((x) => x.args[0] === S);
  t("#2003: 逆算の道の物差しは毎晩1本・--write・写しを渡さない・地図の木のすぐ後・上限 5分以下", at > 0 && xs.filter((x) => x.args[0] === S).length === 1 && xs[at].args.includes("--write") && !xs[at].args.some((a) => a.startsWith("--rows=") || a.startsWith("--json=")) && xs[at - 1].args[0] === "scripts/map-tree-build.ts" && xs[at].timeoutMin <= 5, xs[at]);
  t("#2003: 入れても 駅の想定の表 → 地図の木 の並びは同じ", xs[xs.findIndex((x) => x.args[0] === "scripts/map-tree-build.ts") - 1].args[0] === "scripts/station-expect-build.ts");
  const ROOT = join(__dirname, "..", "..", "..");
  const read = (p: string) => { try { return readFileSync(join(ROOT, p), "utf8"); } catch { return null; } };
  const has = (p: string) => existsSync(join(ROOT, p));
  const r = llmReachOf(S, read, has, LLM_REACH_SAFE);
  t(`${S}: LLM 0（入口から import をたどって LLM の呼び出しの印に届かない）`, has(S) && r.files > 1 && r.hits.length === 0, r.hits);
}
{ // 2026-12-28 作業員W2（台帳 #2002 (a)）: 地図の木の追客の枝＝毎晩1本・--write（--out・--dir を渡さない）・全部の記録の表の後・W1 の地図の木（同じ晩に followup.json を読む）の前・
  //   設計知見を葉に結ぶ → 駅の想定の表 → 地図の木 の並びを崩さない（60日の照らしのすぐ後）・上限 5分以下・LLM 0
  const xs = nightZeroCostSteps("x.json", { env: {} }); const S = "scripts/map-followup-build.ts"; const at = xs.findIndex((x) => x.args[0] === S);
  const i = (f: string) => xs.findIndex((x) => x.args[0] === f);
  t("#2002 (a): 追客の枝は毎晩1本・--write・--out も --dir も無し・全部の記録の表の後・W1 の地図の木の前・60日の照らしのすぐ後・上限 5分以下", at > 0 && xs.filter((x) => x.args[0] === S).length === 1 && xs[at].args.includes("--write") && !xs[at].args.some((a) => a.startsWith("--out=") || a.startsWith("--dir=")) && at > i("scripts/full-record-turns.ts") && at < i("scripts/map-tree-build.ts") && xs[at - 1].args[0] === "scripts/audit-route-progress-takeuchi.ts" && xs[at].timeoutMin > 0 && xs[at].timeoutMin <= 5, at);
  t("#2002 (a): 入れても 葉に結ぶ → 駅の想定の表 → 地図の木 のすぐ後ろの並びは同じ", xs[i("scripts/station-expect-build.ts") - 1].args[0] === "scripts/strategy-kb-link.ts" && xs[i("scripts/map-tree-build.ts") - 1].args[0] === "scripts/station-expect-build.ts");
  const ROOT = join(__dirname, "..", "..", "..");
  const read = (p: string) => { try { return readFileSync(join(ROOT, p), "utf8"); } catch { return null; } };
  const has = (p: string) => existsSync(join(ROOT, p));
  const r = llmReachOf(S, read, has, LLM_REACH_SAFE);
  t(`${S}: LLM 0（入口から import をたどって LLM の呼び出しの印に届かない）`, has(S) && r.files > 1 && r.hits.length === 0, r.hits);
}
{ // 2026-12-27 統括役（台帳 #1879）: 連携の切れを台帳へ＝毎晩1本・統括の受け持ち表（4つの数を書く）のすぐ後・--apply・LLM 0
  const xs = nightZeroCostSteps("x.json", { env: {} }); const R = "scripts/reach-gap-ledger.ts"; const at = xs.findIndex((x) => x.args[0] === R);
  t("#1879: 連携の切れを台帳へは毎晩1本・統括の受け持ち表のすぐ後（同じ晩の4つの数を読む）・--apply・上限 5分以下", at > 0 && xs.filter((x) => x.args[0] === R).length === 1 && xs[at - 1].args[0] === "scripts/audit-conductor-ownership.ts" && xs[at].args.includes("--apply") && xs[at].timeoutMin > 0 && xs[at].timeoutMin <= 5, at);
  const ROOT = join(__dirname, "..", "..", "..");
  const read = (p: string) => { try { return readFileSync(join(ROOT, p), "utf8"); } catch { return null; } };
  const has = (p: string) => existsSync(join(ROOT, p));
  const r = llmReachOf(R, read, has);
  t("#1879: 連携の切れを台帳へは import をたどって LLM の呼び出しの印 0（晩の費用0）", has(R) && r.files > 1 && r.hits.length === 0, r.hits);
  // 2026-12-28 統括役（#2005 (4)）: 細分化の点検3つを足して5本（数を決めて持つ＝名簿に足しただけで何でも外れる形にしない）
  // 2026-12-31 統括役（#2045）: 返信の外れの最初に切れたつなぎの数えを足して7本
  // 2026-12-31 統括役（#1922）: 影で割れた番→試験の問題の取り込み（見るだけ）を足して8本
  // 2027-01-02 統括役（#2304）: 決めの札を足して9本
  // 2027-01-02 作業員W2（#2233）: 試験のブレインの読み（統括役の台本）を足して10本
  t("#1879・#1880・#2005・12/29 道の地図・12/31 返信の外れの数え・12/31 影の取り込み・01/02 決めの札・01/02 試験のブレインの読み: 外の名簿は10本ちょうど・どれも晩の仕事に1本ずつある（名前を間違えて外すと何でも通る）", BOSS_SIDE_STEPS.length === 10 && BOSS_SIDE_STEPS.every((n) => xs.filter((x) => x.args[0] === n).length === 1));
}
{ // 2026-12-27 統括役（台帳 #1880・柱8）: 改善の輪のつなぎ目の表＝毎晩1本・地図の表（同じ晩の台帳の数）のすぐ後・--write だけ・上限 5分以下・LLM 0
  const xs = nightZeroCostSteps("x.json", { env: {} }); const L = "scripts/audit-loop-joints.ts"; const at = xs.findIndex((x) => x.args[0] === L);
  t("#1880: 輪のつなぎ目の表は毎晩1本・地図の表のすぐ後・--write だけ（--days の既定 30）・上限 5分以下", at > 0 && xs.filter((x) => x.args[0] === L).length === 1 && xs[at - 1].args[0] === "scripts/audit-map-axis.ts" && xs[at].args.slice(1).join(" ") === "--write" && xs[at].timeoutMin > 0 && xs[at].timeoutMin <= 5, at);
  const ROOT = join(__dirname, "..", "..", "..");
  const read = (p: string) => { try { return readFileSync(join(ROOT, p), "utf8"); } catch { return null; } };
  const has = (p: string) => existsSync(join(ROOT, p));
  const r = llmReachOf(L, read, has);
  t("#1880: 輪のつなぎ目の表は import をたどって LLM の呼び出しの印 0（晩の費用0）", has(L) && r.files > 1 && r.hits.length === 0, r.hits);
  const src = (read(L) ?? "").replace(/\r\n/g, "\n");
  t("#1880: 台本の中の門（--write は JST 22〜8時の外は書かない）と1日1行の上書き（day・metric・scope）", /nightOk/.test(src) && /process\.exit\(1\)/.test(src) && /onConflict: "day,metric,scope"/.test(src));
}
{ // 2026-12-27 作業員W1（台帳 #598・統括役 12/27 7時台）: 同じ env を逆の既定で読む所の数え＝毎晩1本・輪のつなぎ目の表のすぐ後・--overrides --write・上限 5分以下・LLM 0
  const xs = nightZeroCostSteps("x.json", { env: {} }); const E = "scripts/audit-env-default-reads.ts"; const at = xs.findIndex((x) => x.args[0] === E);
  t("#598: 逆の既定の数えは毎晩1本・輪のつなぎ目の表のすぐ後・--overrides --write・上限 5分以下", at > 0 && xs.filter((x) => x.args[0] === E).length === 1 && xs[at - 1].args[0] === "scripts/audit-loop-joints.ts" && xs[at].args.slice(1).join(" ") === "--overrides --write" && xs[at].timeoutMin > 0 && xs[at].timeoutMin <= 5);
  const ROOT = join(__dirname, "..", "..", "..");
  const read = (p: string) => { try { return readFileSync(join(ROOT, p), "utf8"); } catch { return null; } };
  const has = (p: string) => existsSync(join(ROOT, p));
  const safe = { ...LLM_REACH_SAFE, "scripts/lib/llm-cassette.ts": ["examCacheRoot", "DEFAULT_CASSETTE_DIR", "readEntry"] };
  const r = llmReachOf(E, read, has, safe);
  t("#598: 逆の既定の数えは import をたどって LLM の呼び出しの印 0（晩の費用0）", has(E) && r.files > 1 && r.hits.length === 0, r.hits);
  const src = (read(E) ?? "").replace(/\r\n/g, "\n");
  t("#598: 台本の中の門（--write は JST 22〜8時の外は書かない）と1日1行の上書き（day・metric・scope）", /nightOk/.test(src) && /process\.exit\(1\)/.test(src) && /onConflict: "day,metric,scope"/.test(src));
}
{ // 2026-12-29 作業員W1（台帳 #1677 ③・統括役 12/29 9時台「両方にしてください」＝晩の鎖に1行＋流れの点検にその数を読む1行）: 印の置き場の見張り＝毎晩1本・
  //   逆の既定の数え（#598）のすぐ後・--write・上限 5分以下・LLM 0。読む側（流れの点検の switch_mark_place の行）は improve-flow-bottlenecks.test.ts で見る
  const xs = nightZeroCostSteps("x.json", { env: {} }); const E = "scripts/audit-switch-mark-places.ts"; const at = xs.findIndex((x) => x.args[0] === E);
  t("#1677 ③: 印の置き場の見張りは毎晩1本・逆の既定の数え（#598）のすぐ後・--write だけ・上限 5分以下", at > 0 && xs.filter((x) => x.args[0] === E).length === 1 && xs[at - 1].args[0] === "scripts/audit-env-default-reads.ts" && xs[at].args.slice(1).join(" ") === "--write" && xs[at].timeoutMin > 0 && xs[at].timeoutMin <= 5);
  const ROOT = join(__dirname, "..", "..", "..");
  const read = (p: string) => { try { return readFileSync(join(ROOT, p), "utf8"); } catch { return null; } };
  const has = (p: string) => existsSync(join(ROOT, p));
  const safe = { ...LLM_REACH_SAFE, "scripts/lib/llm-cassette.ts": ["examCacheRoot", "DEFAULT_CASSETTE_DIR", "readEntry"] };
  const r = llmReachOf(E, read, has, safe);
  t("#1677 ③: 印の置き場の見張りは import をたどって LLM の呼び出しの印 0（晩の費用0）", has(E) && r.files > 1 && r.hits.length === 0, r.hits);
  const src = (read(E) ?? "").replace(/\r\n/g, "\n");
  t("#1677 ③: 台本の中の門（JST 8〜22時は止める）と1日1行の上書き（day・metric・scope）と赤の名（redNames）", /if \(jstH >= 8 && jstH < 22 && !has\("force-day"\)\)/.test(src) && /onConflict: "day,metric,scope"/.test(src) && /metric: "switch_mark_place_red"/.test(src) && /redNames: verdicts\.filter\(\(v\) => v\.red\)\.map\(\(v\) => v\.name\)/.test(src));
  t("#1677 ③: 終わりは process.exitCode（書いた後に process.exit で終わらない・0xC0000409 の型）", /main\(\)\.catch\(\(e\) => \{[^}]*process\.exitCode = 1; \}\);\s*$/.test(src) && !/\.then\(\s*\(\)\s*=>\s*process\.exit/.test(src));
}
{ // 2026-12-29 作業員W1（台帳 #1833・統括役 12/29 10時台「phrase-source-count は晩の鎖に入れてください（LLM 0・費用0なら決めは「入れる」）」）: 句の出所の数え＝毎晩1本・
  //   質の仕組みの数え（qualityChainNightSteps の6本）のすぐ後・--write だけ（7/11〜の竹内さんの番・scope takeuchi）・上限 10分以下・LLM 0
  const xs = nightZeroCostSteps("x.json", { env: {} }); const E = "scripts/phrase-source-count.ts"; const at = xs.findIndex((x) => x.args[0] === E);
  const qcLast = xs.map((x) => (RMC(x) ? "" : x.args[0])).lastIndexOf(QC_SIDE_STEPS[QC_SIDE_STEPS.length - 1]); // 2026-12-31 統括役（#2045）: 返信の外れの数えの軸の段（同じ台本を --json だけで読む）は外す
  t("#1833: 句の出所の数えは毎晩1本・質の仕組みの数えの6本のすぐ後・--write だけ・上限 10分以下", at > 0 && xs.filter((x) => x.args[0] === E).length === 1 && qcLast > 0 && at === qcLast + 1 && xs[at].args.slice(1).join(" ") === "--write" && xs[at].timeoutMin > 0 && xs[at].timeoutMin <= 10);
  t("#1833: QUALITY_CHAIN_NIGHT=off（質の仕組みの6本を止めた晩）でも句の出所の数えは流れる・全部の試験の晩の回しはまだ一番後", nightZeroCostSteps("x.json", { env: { QUALITY_CHAIN_NIGHT: "off" } }).some((x) => x.args[0] === E) && xs[xs.length - 1].args[0] === "scripts/all-tests-night.ts");
  const ROOT = join(__dirname, "..", "..", "..");
  const read = (p: string) => { try { return readFileSync(join(ROOT, p), "utf8"); } catch { return null; } };
  const has = (p: string) => existsSync(join(ROOT, p));
  const safe = { ...LLM_REACH_SAFE, "scripts/lib/llm-cassette.ts": ["examCacheRoot", "DEFAULT_CASSETTE_DIR", "readEntry"] };
  const r = llmReachOf(E, read, has, safe);
  t("#1833: 句の出所の数えは import をたどって LLM の呼び出しの印 0（晩の費用0）", has(E) && r.files > 1 && r.hits.length === 0, r.hits);
  const src = (read(E) ?? "").replace(/\r\n/g, "\n");
  t("#1833: 台本の中の門（--write は JST 22〜8時の外は書かない・昼は14日までの下見）と1日1行の上書き（day・metric・scope）", /if \(WRITE && !nightWindow\(now\)\)/.test(src) && /function nightWindow\(ms: number\): boolean \{ const h = jstHour\(ms\); return h >= 22 \|\| h < 8; \}/.test(src) && /onConflict: "day,metric,scope"/.test(src));
  t("#1833: 終わりは process.exitCode（書いた後に process.exit で終わらない・0xC0000409 の型）", /main\(\)\.catch\(\(e\) => \{[^}]*process\.exitCode = 1; \}\);\s*$/.test(src) && !/\.then\(\s*\(\)\s*=>\s*process\.exit/.test(src));
}
{ // 2026-12-29 統括役（13時の見回り・流れの点検の赤「compound・road は 12-25 に1〜2日だけ書かれて止まり、書き手がどこからも流れない」）:
  //   本番までの道の地図と複利の線の6つ（作業員W1 12/25・#1641・#1666）を毎晩1本。句の出所の数えのすぐ後・--write だけ（--ledger は入れない）・上限 5分以下・LLM 0
  const xs = nightZeroCostSteps("x.json", { env: {} }); const E = "scripts/compound-road-daily.ts"; const at = xs.findIndex((x) => x.args[0] === E);
  t("道の地図と複利の線: 毎晩1本・句の出所の数えのすぐ後・--write だけ（--ledger なし）・上限 5分以下", at > 0 && xs.filter((x) => x.args[0] === E).length === 1 && xs[at - 1].args[0] === "scripts/phrase-source-count.ts" && xs[at].args.slice(1).join(" ") === "--write" && xs[at].timeoutMin > 0 && xs[at].timeoutMin <= 5, xs[at]);
  t("道の地図と複利の線: QUALITY_CHAIN_NIGHT=off の晩も流れる・全部の試験の晩の回しはまだ一番後", nightZeroCostSteps("x.json", { env: { QUALITY_CHAIN_NIGHT: "off" } }).some((x) => x.args[0] === E) && xs[xs.length - 1].args[0] === "scripts/all-tests-night.ts");
  const ROOT = join(__dirname, "..", "..", "..");
  const read = (p: string) => { try { return readFileSync(join(ROOT, p), "utf8"); } catch { return null; } };
  const has = (p: string) => existsSync(join(ROOT, p));
  const r = llmReachOf(E, read, has, { ...LLM_REACH_SAFE, "scripts/lib/llm-cassette.ts": ["examCacheRoot", "DEFAULT_CASSETTE_DIR", "readEntry"] });
  t("道の地図と複利の線: import をたどって LLM の呼び出しの印 0（晩の費用0）", has(E) && r.files > 1 && r.hits.length === 0, r.hits);
}
{ // 2026-12-31 統括役（台帳 #2045・流れの点検の赤「root_chain 12-25 は1〜2日だけ書かれて止まり書き手がどこからも流れない」・#1722 ②・12/29 13:05 の決め「入れてよい（記録だけ）」）:
  //   返信の外れの最初に切れたつなぎ（scripts/reply-miss-chain.ts --write）を毎晩。材料2つ（差の層の写しを30日ずつ今の物差しで読み直した置き場・AIX の外れの軸の json）を
  //   同じ晩に作って渡す。並び＝道の地図と複利の線のすぐ後に ①窓の読み直し（古い窓ほど後）→ ②軸 → ③数え。置き場は晩ごと。全部 LLM 0
  const C0 = "C:/c/exam-cache", J = `${C0}/conductor-marks/route-progress-60d-2026-12-31.json`, now = jst("2026-12-31T22:05:00");
  const xs = nightZeroCostSteps(J, { nowMs: now, env: {} }), own = xs.filter(RMC), at = xs.findIndex(RMC);
  const d = nightReplyMissChainDirOf(J, now), rc = join(d, "rc"), miss = join(d, "aix-miss.jsonl");
  const ends = replyMissChainWindowEnds(now), floorMs = Date.parse(`${REPLY_MISS_CHAIN_FLOOR_DAY}T00:00:00+09:00`), DAY = 86_400_000;
  t("#2045: 置き場は照らしの json の2つ上の reply-miss-chain/<晩の日>（晩の日は json の名から・無ければ今の晩の鍵）",
    d === join(C0, "reply-miss-chain", "2026-12-31") && nightReplyMissChainDirOf(`${C0}/conductor-marks/x.json`, jst("2027-01-01T01:30:00")) === join(C0, "reply-miss-chain", "2026-12-31")
      && nightReplyMissChainDirOf(J, jst("2027-01-02T23:00:00")) === join(C0, "reply-miss-chain", "2026-12-31"), d); // json の名の晩が今より前でも json の晩（同じ晩の照らしと揃える）
  t("#2045: 12/31 22:05 の晩は7窓・30日ずつ前へ・一番古い窓が床の日（2026-07-01 JST）まで届く・窓の終わりの日の名は全部違う",
    ends.length === 7 && ends[0] === new Date(now).toISOString() && ends.every((e, k) => k === 0 || Date.parse(ends[k - 1]) - Date.parse(e) === 30 * DAY)
      && Date.parse(ends[6]) > floorMs && Date.parse(ends[6]) - 30 * DAY <= floorMs && new Set(ends.map((e) => e.slice(0, 10))).size === ends.length, ends);
  t("#2045: 段は 窓7本＋軸1本＋数え1本＝9本・名は全部違う・道の地図と複利の線のすぐ後に続けて並ぶ",
    own.length === 9 && new Set(own.map((s) => s.name)).size === 9 && at > 0 && xs[at - 1].args[0] === "scripts/compound-road-daily.ts" && own.every((s, k) => xs[at + k] === s), own.map((s) => s.name));
  const win = own.slice(0, 7), ax = own[7], ch = own[8];
  t("#2045: ①窓は差の層の台本を --to と --cache だけで読む（--write・--backfill なし＝本番の数と写しを触らない・LLM の上限 0・例 0）・新しい窓から古い窓へ",
    win.every((s, k) => s.args.join(" ") === ["scripts/root-cause-diff.ts", `--to=${ends[k]}`, "--days=30", `--cache=${rc}`, "--llm-budget=0", "--examples=0"].join(" "))
      && !win.some((s) => s.args.includes("--write") || s.args.includes("--backfill")) && !rc.replace(/\\/g, "/").endsWith("exam-cache/root-cause"), win.map((s) => s.args));
  t("#2045: ②軸は書かない（--write なし＝aix_flip は質の仕組みの段だけが書く）・置き場の json へ", ax.args.join(" ") === `scripts/aix-miss-layers.ts --json=${miss}`, ax.args);
  t("#2045: ③数えは窓の置き場と軸の json をそのまま受け取って書く（--write・物差しと日数の旗は付けない＝今の物差し・全部の記録の時だけ台本が書く）",
    ch.args.join(" ") === `scripts/reply-miss-chain.ts --rc=${rc} --miss=${miss} --write`, ch.args);
  t("#2045: 時間の上限は1本 10分以下（窓は 6〜10秒・軸 14秒・数え 1分以内の実測）・全部の試験の晩の回しはまだ一番後",
    own.every((s) => s.timeoutMin > 0 && s.timeoutMin <= 10) && xs[xs.length - 1].args[0] === "scripts/all-tests-night.ts");
  const off = nightZeroCostSteps(J, { nowMs: now, env: { REPLY_MISS_CHAIN_NIGHT: " Off " } });
  t("#2045: REPLY_MISS_CHAIN_NIGHT=off（大文字・空白も）で9本だけ止まる（ほかの並びと旗は同じ）",
    !off.some(RMC) && off.length === xs.length - 9 && xs.filter((x) => !RMC(x)).every((x, k) => off[k].name === x.name && off[k].args.join(" ") === x.args.join(" ")));
  t("#2045: 質の仕組みの止め（QUALITY_CHAIN_NIGHT=off）では止まらない（別の段）", nightZeroCostSteps(J, { nowMs: now, env: { QUALITY_CHAIN_NIGHT: "off" } }).filter(RMC).length === 9);
  t("#2045: 悪い入力: 今が床の日より前・今が数でない・床の日が読めない時は段を作らない（空の置き場や1日も無い窓を作らない）",
    replyMissChainNightSteps(J, jst("2026-06-30T23:00:00")).length === 0 && replyMissChainNightSteps(J, NaN).length === 0 && replyMissChainWindowEnds(now, "2026-13-40").length === 0);
  t("#2045: 窓は多くて24（2年先でも晩の鎖を延ばしすぎない）・床の日のちょうど後の今は1窓",
    replyMissChainWindowEnds(jst("2029-01-01T22:05:00")).length === REPLY_MISS_CHAIN_MAX_WINDOWS && REPLY_MISS_CHAIN_MAX_WINDOWS === 24 && replyMissChainWindowEnds(jst("2026-07-01T00:00:01")).length === 1 && replyMissChainWindowEnds(jst("2026-07-01T00:00:00")).length === 0);
  // 鎖: 書いた行の source の道が晩の一覧の台本の名と同じ（流れの点検の族の止まりが書き手を「晩」と読む）・写しの名が読み手の取る名と同じ・読み直しの門と書き手の門
  const ROOT = join(__dirname, "..", "..", "..");
  const read = (p: string) => { try { return readFileSync(join(ROOT, p), "utf8"); } catch { return null; } };
  const has = (p: string) => existsSync(join(ROOT, p));
  const chainSrc = read("scripts/reply-miss-chain.ts") ?? "", rcdSrc = read("scripts/root-cause-diff.ts") ?? "", axSrc = read("scripts/aix-miss-layers.ts") ?? "";
  t("#2045 鎖: 数えの台本が書く source は晩の一覧の道（scripts/reply-miss-chain.ts）で始まる＝流れの点検の書き手の流れ先が「晩」になる",
    /source: "scripts\/reply-miss-chain\.ts/.test(chainSrc) && nightZeroCostSteps("x.json").map((s) => s.args[0]).includes("scripts/reply-miss-chain.ts"));
  t("#2045 鎖: 窓の写しの名（recent-<窓の終わりの日>.json）を数えの台本の読みが取る（名の形が合う）",
    rcdSrc.includes('`${BACKFILL ? "past" : "recent"}-${TO_ARG ? to.slice(0, 10) : day}.json`') && chainSrc.includes("/^(recent|past)-\\d{4}-\\d{2}-\\d{2}\\.json$/"));
  t("#2045 鎖: 差の層の台本は --to を読むだけに限る（--write・--backfill・本番の写しの置き場と一緒なら止める）・LLM は上限が 0 より大きい時だけ",
    /if \(TO_ARG && \(WRITE \|\| BACKFILL \|\| CACHE === CACHE_DEFAULT/.test(rcdSrc) && /const harness = LLM_BUDGET > 0 \?/.test(rcdSrc));
  t("#2045 鎖: 軸の台本は --write の無い時は quality_daily に書かない（書くのは --write の中だけ）", /const WRITE = process\.argv\.includes\("--write"\)/.test(axSrc) && /if \(JSON_OUT\) \{/.test(axSrc));
  for (const E of ["scripts/reply-miss-chain.ts", "scripts/aix-miss-layers.ts"]) {
    const r = llmReachOf(E, read, has, LLM_REACH_SAFE);
    t(`#2045: ${E} は import をたどって LLM の呼び出しの印 0（晩の費用0）`, has(E) && r.files > 1 && r.hits.length === 0, r.hits);
  }
}
{ // 2026-12-28 統括役（台帳 #2005 (4)・竹内さん 12/28「足りていない部分は徹底的に確認」）: 細分化の点検3つを毎晩。12/01 に作業員A が手で流した後は誰も流さず、
  //   問いの口と穴の集め口が <exam-cache>/night-a-1201 の数を27晩読み続けていた
  const J = "C:/c/exam-cache/conductor-marks/route-progress-60d-2026-12-28.json";
  const xs = nightZeroCostSteps(J, { env: {} }); const i = (f: string) => xs.findIndex((x) => x.args[0] === f); const n = (f: string) => xs.filter((x) => x.args[0] === f).length;
  const S = ["scripts/audit-closing-when.ts", "scripts/audit-branch-wide.ts", "scripts/audit-aix-pair-boundary.ts"];
  t("#2005: 細分化の点検3つは毎晩1本ずつ・照らし（json を書く）の後・穴の集め口と問いの口（置き場を読む）の前", S.every((f) => n(f) === 1 && i(f) > i("scripts/audit-route-progress-takeuchi.ts") && i(f) < i("scripts/gap-intake.ts") && i(f) < i("scripts/owner-question-intake.ts")), S.map(i));
  const dir = nightSubdivideDirOf(J, 0).replace(/\\/g, "/");
  t("#2005: 置き場は今の読み手と同じ形 <exam-cache>/night-a-<晩の日>（晩の日は照らしの json の名から・時計を見ない）", dir === "C:/c/exam-cache/night-a-2026-12-28", dir);
  t("#2005: json の名に晩の日が無い時は nowMs の晩", nightSubdivideDirOf("x.json", Date.parse("2026-12-29T02:00:00+09:00")).replace(/\\/g, "/") === "night-a-2026-12-28");
  t("#2005: 3つとも同じ晩の照らしの json を読み・端末で竹内さん本人の番だけ（12/02 の決め）・置き場に json と問いの下書きを書く・上限 5分以下", S.every((f) => { const a = xs[i(f)].args; const from = a.find((x) => x.startsWith("--from=") || x.startsWith("--fromWide=")); return from?.endsWith(J) && a.includes("--device-only") && a.some((x) => x.replace(/\\/g, "/") === `--json=${dir}/${f.replace(/^scripts\//, "").replace(/\.ts$/, "")}.json`) && a.some((x) => x.startsWith("--questions=")) && xs[i(f)].timeoutMin > 0 && xs[i(f)].timeoutMin <= 5; }));
  t("#2005: 置き場の名は 12/01 の置き場より後に並ぶ（読み手は名の並びの一番後を読む）", ["night-a-1201", dir.split("/").pop()!].sort().pop() === "night-a-2026-12-28");
  const ROOT = join(__dirname, "..", "..", "..");
  const read = (p: string) => { try { return readFileSync(join(ROOT, p), "utf8"); } catch { return null; } };
  const has = (p: string) => existsSync(join(ROOT, p));
  for (const f of S) { const r = llmReachOf(f, read, has); t(`#2005: ${f} は import をたどって LLM の呼び出しの印 0（晩の費用0）`, has(f) && r.files > 1 && r.hits.length === 0, r.hits); }
  for (const f of S) { const src = (read(f) ?? "").replace(/\r\n/g, "\n"); t(`#2005: ${f} は置き場を作ってから書く（初めて書く晩に落ちない）・--device-only を読む`, /mkdirSync\(dirname\(json\), \{ recursive: true \}\)/.test(src) && /mkdirSync\(dirname\(qf\), \{ recursive: true \}\)/.test(src) && /--device-only/.test(src)); }
  for (const f of ["scripts/audit-closing-when.ts", "scripts/audit-aix-pair-boundary.ts"]) { const src = (read(f) ?? "").replace(/\r\n/g, "\n"); t(`#2005: ${f} は照らしの番が0の晩は書かない（空の置き場で前の晩の数を消さない）`, /照らしの番が0＝書かない/.test(src) && /process\.exit\(0\)/.test(src)); }
}
// 2026-12-29 統括役（晩の鎖の落ち「終わりの番号 3221226505」＝0xC0000409・11/26〜12/28 に5回・どれも quality_daily を書いた後）:
//   晩の鎖の台本は、書いた後に process.exit(0) で終わらない（Windows の Node で通信の口を閉じる途中に落ちる・13330ed0b の型）。
//   process.exitCode = 0 にして口が閉じてから自然に終わる。途中の「書く物が無い」の早い終わりは見ない（通信の前が多い・落ちた5回に無い）
{
  const ROOT3 = join(__dirname, "..", "..", "..");
  const hardExitAtEnd = (src: string): boolean => {
    const s = src.replace(/\r\n/g, "\n");
    if (/\.then\(\s*\(\)\s*=>\s*process\.exit\(0\)/.test(s)) return true;
    const code = s.split("\n").map((l) => l.replace(/^\s*\/\/.*$/, "").trim()).filter(Boolean);
    return code[code.length - 1] === "process.exit(0);";
  };
  t("終わり方の見分け: main().then(() => process.exit(0)) は止める", hardExitAtEnd("main().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });\n"));
  t("終わり方の見分け: then の2つ目の引数の形も止める", hardExitAtEnd("main().then(() => process.exit(0), (e) => { process.exit(1); });\n"));
  t("終わり方の見分け: ファイルの最後の process.exit(0); は止める", hardExitAtEnd("await run();\nprocess.exit(0);\n"));
  t("終わり方の見分け: process.exitCode は通す", !hardExitAtEnd("await run();\nprocess.exitCode = 0; // コメント\n"));
  t("終わり方の見分け: 途中の早い終わりは通す", !hardExitAtEnd("if (!rows.length) { console.log(\"0\"); process.exit(0); }\nawait write();\nprocess.exitCode = 0;\n"));
  const jobsSrc = readFileSync(join(ROOT3, "scripts/lib/exam-night-jobs.ts"), "utf8");
  const files = [...new Set([...jobsSrc.matchAll(/"(scripts\/[^"]+\.ts)"/g)].map((m) => m[1]))].filter((f) => existsSync(join(ROOT3, f)));
  const bad = files.filter((f) => hardExitAtEnd(readFileSync(join(ROOT3, f), "utf8")));
  t(`晩の鎖の台本 ${files.length}本は書いた後に process.exit(0) で終わらない（process.exitCode にする）`, files.length > 50 && bad.length === 0, bad);
}

{ // 2026-12-30 作業員W1（台帳 #1889・統括役 12/30 の決め「置き場は鎖の終わり（費用の記録の見張りと全部の試験の前）」・費用の記録・RAG_QUALITY_NIGHT=off・空きメモリの線 500MB 待ち10分）
  const ROOT4 = join(__dirname, "..", "..", "..");
  const read = (p: string) => { try { return readFileSync(join(ROOT4, p), "utf8"); } catch { return null; } };
  const has = (p: string) => existsSync(join(ROOT4, p));
  const E = "scripts/audit-rag-quality.ts";
  const xs = nightZeroCostSteps("x.json", { env: {} });
  const at = xs.findIndex((x) => x.args[0] === E), cw = xs.findIndex((x) => x.args[0] === "scripts/cost-record-watch.ts");
  t("#1889: RAG の効きの数は毎晩1本・費用の記録の見張りのすぐ前（全部の試験の晩の回しはまだ一番後）", xs.filter((x) => x.args[0] === E).length === 1 && at >= 0 && at === cw - 1 && xs[xs.length - 1].args[0] === "scripts/all-tests-night.ts", { at, cw, n: xs.length });
  t("#1889: 鎖の終わりの3本＝RAG の効きの数 → 費用の記録の見張り → 全部の試験（ほかの段の出力を遅らせない）", at === xs.length - 3);
  t("#1889: 正本 RAG_QUALITY_NIGHT_STEP と同じ1行", at >= 0 && JSON.stringify(xs[at]) === JSON.stringify(RAG_QUALITY_NIGHT_STEP));
  const a = RAG_QUALITY_NIGHT_STEP.args;
  const cap = Number(a.find((x) => x.startsWith("--cap-usd="))?.slice(10));
  t("#1889: --write・費用の上限（0 より大きく 0.1 以下）・空きメモリの待ち（--wait-min=10）・線は台本の既定（--min-free を渡さない＝500MB）", a.includes("--write") && cap > 0 && cap <= 0.1 && a.includes("--wait-min=10") && !a.some((x) => x.startsWith("--min-free=")), a);
  t("#1889: 手の確かめの旗（--limit・--force・--state-filter=）を付けない（全部の番・本番の段で数える）", !a.some((x) => x.startsWith("--limit") || x === "--force" || x.startsWith("--state-filter=")), a);
  t("#1889: 段の名に「費用あり」と上限・時間の上限は手の1回（47分）＋待ち10分より長い", /費用あり/.test(RAG_QUALITY_NIGHT_STEP.name) && RAG_QUALITY_NIGHT_STEP.name.includes("$0.1") && RAG_QUALITY_NIGHT_STEP.timeoutMin > 47 + 10);
  { const off = nightZeroCostSteps("x.json", { env: { RAG_QUALITY_NIGHT: "off" } }); t("#1889: RAG_QUALITY_NIGHT=off でその1本だけ止まる（費用の記録の見張りと全部の試験は残る）", !off.some((x) => x.args[0] === E) && off.length === xs.length - 1 && off.some((x) => x.args[0] === "scripts/cost-record-watch.ts") && off[off.length - 1].args[0] === "scripts/all-tests-night.ts"); }
  t("#1889: ragQualityNightSteps は既定で1本・=off（大文字・空白も）で空・ほかの値は1本", ragQualityNightSteps({}).length === 1 && ragQualityNightSteps({ RAG_QUALITY_NIGHT: " OFF " }).length === 0 && ragQualityNightSteps({ RAG_QUALITY_NIGHT: "on" }).length === 1);
  { const off = nightZeroCostSteps("x.json", { env: { EXAM_NIGHT_RAG_INDEX: "off" } }); t("#1889: 埋め込みの2本を止める EXAM_NIGHT_RAG_INDEX=off では止まらない（別のスイッチ）", off.some((x) => x.args[0] === E)); }
  const r = llmReachOf(E, read, has);
  t("#1889: 費用あり＝import をたどると埋め込みの口（OpenAI）に届く（費用0の段の名にしない）", has(E) && r.hits.length > 0, r.hits.slice(0, 3));
  const src = read(E) ?? "";
  t("#1889: 台本は空きメモリの関所（requireFreeMemMb）と費用の記録（recordAltUsageChecked）を通す", /await requireFreeMemMb\(MIN_FREE_MB, \{ waitMin: WAIT_MIN/.test(src) && src.includes("recordAltUsageChecked(ragEmbedUsageOf("));
}
{ // 2026-12-31 作業員W2（台帳 #2076）: 訴求の段×竹内さんの一手の食い違い＝毎晩1本・旗なし（--dry を付けない＝summary.json を書く・道は台本の既定＝係の作業ツリーの問題集と spec）・
  //   問題集の欄の写し（作戦の欄）→ 書き手の札 のすぐ後（晩の初めの1行）・上限 5分以下（手元で 420問 3秒）・LLM 0
  const xs = nightZeroCostSteps("x.json", { env: {} }); const S = "scripts/appeal-move-gap.ts"; const at = xs.findIndex((x) => x.args[0] === S);
  const i = (f: string) => xs.findIndex((x) => x.args[0] === f);
  t("#2076: 毎晩1本・旗なし（--dry・--problems=・--spec= を付けない）・上限 5分以下", at > 0 && xs.filter((x) => x.args[0] === S).length === 1 && xs[at].args.length === 1 && xs[at].timeoutMin > 0 && xs[at].timeoutMin <= 5, { at, args: xs[at]?.args });
  t("#2076: 問題集の欄の写し → 書き手の札 → 訴求の段×一手 の並び（作戦の欄を写した後の晩に数える）", i("scripts/exam-problem-fields.ts") === at - 2 && i("scripts/exam-writer-labels.ts") === at - 1, { at, fields: i("scripts/exam-problem-fields.ts"), labels: i("scripts/exam-writer-labels.ts") });
  t("#2076: 費用0の段の名（費用ありの字を持たない・#2076 と LLM 0 の字を持つ）", !/費用あり/.test(xs[at]?.name ?? "") && /#2076/.test(xs[at]?.name ?? "") && /LLM 0/.test(xs[at]?.name ?? ""));
  const ROOT = join(__dirname, "..", "..", "..");
  const read = (p: string) => { try { return readFileSync(join(ROOT, p), "utf8"); } catch { return null; } };
  const has = (p: string) => existsSync(join(ROOT, p));
  const r = llmReachOf(S, read, has, LLM_REACH_SAFE);
  t(`${S}: LLM 0（入口から import をたどって LLM の呼び出しの印に届かない）`, has(S) && r.files > 1 && r.hits.length === 0, r.hits);
}

{ // 2027-01-01 作業員W1（台帳 #2221）: 事実の違いの根＝毎晩1本・返信の外れの連鎖と外れの層（#2217）のすぐ後・30日・--json と --write・LLM 0。試験の下書きの比べは同じ組に根を付けて書く
  const xs = nightZeroCostSteps("x.json", { env: {} }); const S = "scripts/audit-fact-root.ts"; const at = xs.findIndex((x) => x.args[0] === S);
  const lastRmc = xs.map((x) => RMC(x)).lastIndexOf(true);
  const ML = "scripts/audit-miss-layer.ts"; const atMl = xs.findIndex((x) => x.args[0] === ML);
  // 2027-01-02 作業員W2（#2233・統括役 01/02 17時「外れの層と連携の切れ目のすぐ後に1段」）: 外れの層と事実の根の間には試験のブレインの読みの1段だけを許す（それ以外が入れば落ちる）
  const gapMl = xs[atMl + 1]?.args[0] === "scripts/exam-pick.ts" ? 2 : 1;
  t("#2221: 毎晩1本・30日・--json と --write・上限 10分以下・返信の外れの連鎖→外れの層（→試験のブレインの読み）のすぐ後", at > 0 && xs.filter((x) => x.args[0] === S).length === 1 && xs[at].args.slice(1).join(" ") === "--days=30 --json --write" && xs[at].timeoutMin > 0 && xs[at].timeoutMin <= 10 && atMl === lastRmc + 1 && at === atMl + gapMl, { at, atMl, gapMl, lastRmc, args: xs[at]?.args });
  t("#2217（統括役 答え 4＝ア）: 外れの層は毎晩1本・--json と --write と --exam-table（01/02 #2282）・上限 10分以下・#2217 と LLM 0 の字", atMl > 0 && xs.filter((x) => x.args[0] === ML).length === 1 && xs[atMl].args.slice(1).join(" ") === "--json --write --exam-table" && xs[atMl].timeoutMin > 0 && xs[atMl].timeoutMin <= 10 && /#2217/.test(xs[atMl].name) && /LLM 0/.test(xs[atMl].name) && !/費用あり/.test(xs[atMl].name), xs[atMl]);
  t("#2217: 質の仕組みの止め（REPLY_MISS_CHAIN_NIGHT=off）でも外れの層の段は残る", nightZeroCostSteps("x.json", { env: { REPLY_MISS_CHAIN_NIGHT: "off" } }).filter((x) => x.args[0] === ML).length === 1);
  t("#2221: 費用0の段の名（費用ありの字を持たない・#2221 と LLM 0 の字を持つ）", !/費用あり/.test(xs[at]?.name ?? "") && /#2221/.test(xs[at]?.name ?? "") && /LLM 0/.test(xs[at]?.name ?? ""));
  const w = xs.find((x) => x.args[0] === "scripts/audit-exam-writer-match.ts");
  t("#2221: 試験の下書きの比べは同じ組に根を付けて書く（--fact-roots・--write）", !!w && w.args.includes("--fact-roots") && w.args.includes("--write") && w.args.includes("--recent-hours=24"), w?.args);
  t("#2221: 質の仕組みの止め（REPLY_MISS_CHAIN_NIGHT=off）でも事実の根の段は残る", nightZeroCostSteps("x.json", { env: { REPLY_MISS_CHAIN_NIGHT: "off" } }).filter((x) => x.args[0] === S).length === 1);
  const ROOT = join(__dirname, "..", "..", "..");
  const read = (p: string) => { try { return readFileSync(join(ROOT, p), "utf8"); } catch { return null; } };
  const has = (p: string) => existsSync(join(ROOT, p));
  for (const f of [S, ML, "scripts/audit-exam-writer-match.ts"]) { const r = llmReachOf(f, read, has, LLM_REACH_SAFE); t(`${f}: LLM 0（入口から import をたどって LLM の呼び出しの印に届かない）`, has(f) && r.files > 1 && r.hits.length === 0, r.hits); }
}
{ // 2027-01-01 作業員W1（台帳 #2221・問3）: 土台の穴を台帳へ＝毎晩1本・事実の根のすぐ後（同じ晩の型を読む）・--apply（書くのは既定 on・REACH_GAP_FOUNDATION=off で書かない・台本の中）・LLM 0
  const xs = nightZeroCostSteps("x.json", { env: {} }); const G = "scripts/foundation-gap-ledger.ts"; const at = xs.findIndex((x) => x.args[0] === G);
  t("#2221 問3: 土台の穴を台帳へは毎晩1本・事実の根のすぐ後・--apply・上限 5分以下", at > 0 && xs.filter((x) => x.args[0] === G).length === 1 && xs[at - 1].args[0] === "scripts/audit-fact-root.ts" && xs[at].args.slice(1).join(" ") === "--apply" && xs[at].timeoutMin > 0 && xs[at].timeoutMin <= 5, at);
  t("#2221 問3: 費用0の段の名（費用ありの字を持たない・#2221 と LLM 0 の字を持つ）", !/費用あり/.test(xs[at]?.name ?? "") && /#2221/.test(xs[at]?.name ?? "") && /LLM 0/.test(xs[at]?.name ?? ""), xs[at]?.name);
  t("#2221 問3: #1879 の連携の切れを台帳へは1本のまま（土台の穴は別の入口）", xs.filter((x) => x.args[0] === "scripts/reach-gap-ledger.ts").length === 1);
  const ROOT = join(__dirname, "..", "..", "..");
  const read = (p: string) => { try { return readFileSync(join(ROOT, p), "utf8"); } catch { return null; } };
  const has = (p: string) => existsSync(join(ROOT, p));
  const r = llmReachOf(G, read, has);
  t("#2221 問3: 土台の穴を台帳へは import をたどって LLM の呼び出しの印 0（晩の費用0）", has(G) && r.files > 1 && r.hits.length === 0, r.hits);
}

{ // 2027-01-02 作業員W1（台帳 #1667 ①②・#1882 ④・#2227）: 第2の竹内の輪＝毎晩1本・土台の穴を台帳へのすぐ後（外れの層→事実の根→土台の穴の隣り合わせは崩さない）・
  //   --json --write --all-if-empty・上限 10分以下・LLM 0（quality_daily st2_loop:* の4行・予想の行 takeuchi_predictions send／watch.brain）
  const xs = nightZeroCostSteps("x.json", { env: {} }); const S = "scripts/st2-loop.ts"; const at = xs.findIndex((x) => x.args[0] === S);
  t("#1667: 第2の竹内の輪は毎晩1本・土台の穴を台帳へのすぐ後・--json --write --all-if-empty・上限 10分以下", at > 0 && xs.filter((x) => x.args[0] === S).length === 1 && xs[at - 1].args[0] === "scripts/foundation-gap-ledger.ts" && xs[at].args.slice(1).join(" ") === "--json --write --all-if-empty" && xs[at].timeoutMin > 0 && xs[at].timeoutMin <= 10, { at, args: xs[at]?.args });
  t("#1667: 費用0の段の名（費用ありの字を持たない・#1667 と LLM 0 の字を持つ）", !/費用あり/.test(xs[at]?.name ?? "") && /#1667/.test(xs[at]?.name ?? "") && /LLM 0/.test(xs[at]?.name ?? ""), xs[at]?.name);
  t("#1667: 質の仕組みの止め（REPLY_MISS_CHAIN_NIGHT=off）でも輪の段は残る", nightZeroCostSteps("x.json", { env: { REPLY_MISS_CHAIN_NIGHT: "off" } }).filter((x) => x.args[0] === S).length === 1);
  const ROOT = join(__dirname, "..", "..", "..");
  const read = (p: string) => { try { return readFileSync(join(ROOT, p), "utf8"); } catch { return null; } };
  const has = (p: string) => existsSync(join(ROOT, p));
  const r = llmReachOf(S, read, has, LLM_REACH_SAFE);
  t("#1667: 第2の竹内の輪は import をたどって LLM の呼び出しの印 0（晩の費用0）", has(S) && r.files > 1 && r.hits.length === 0, r.hits);
}

{ // 2027-01-02 統括役（台帳 #2304）: 決めの札＝毎晩1本・見立て係の影のすぐ後・--llm --write と費用と時間の上限・名に「費用あり」（LLM を呼ぶ段だと分かる）・上限の時間は台本の中の上限より長い
  const xs = nightZeroCostSteps("x.json", { env: {} }); const S = "scripts/kb-sit-tag.ts"; const at = xs.findIndex((x) => x.args[0] === S), a = xs[at]?.args ?? [];
  t("#2304: 決めの札は毎晩1本・見立て係の影のすぐ後・--llm --write・$0.5 まで", at > 0 && xs.filter((x) => x.args[0] === S).length === 1 && xs[at - 1].args[0] === "scripts/backlog-st2.ts" && a.includes("--llm") && a.includes("--write") && a.includes("--max-usd=0.5"), { at, a });
  const budget = Number(a.find((x) => x.startsWith("--budget-min="))?.split("=")[1]);
  t("#2304: 札付けの時間の上限（台本の中）は段の上限の半分まで＝数を書く時間が残る", budget > 0 && budget * 2 <= xs[at]?.timeoutMin, { budget, limit: xs[at]?.timeoutMin });
  t("#2304: 名に費用ありと上限が出る", /費用あり/.test(xs[at]?.name ?? "") && /\$0\.5/.test(xs[at]?.name ?? "") && /#2304/.test(xs[at]?.name ?? ""), xs[at]?.name);
}
{ // 2027-01-02 作業員W2（台帳 #2233・統括役 01/02 17時の頼み）: 試験のブレインの読み＝毎晩1本・外れの層のすぐ後（事実の根の前）・--llm --write・$0.6 と 8分・段の上限 12分・
  //   鎖の中（並べる道に出さない＝試験の1本目より先に済む＝出口の計画が読める）・質の仕組みの止めでも残る・名に費用ありと上限
  const xs = nightZeroCostSteps("x.json", { env: {} }); const S = "scripts/exam-pick.ts"; const at = xs.findIndex((x) => x.args[0] === S), a = xs[at]?.args ?? [];
  t("#2233: 試験のブレインの読みは毎晩1本・外れの層のすぐ後・事実の根のすぐ前", at > 0 && xs.filter((x) => x.args[0] === S).length === 1 && xs[at - 1].args[0] === "scripts/audit-miss-layer.ts" && xs[at + 1]?.args[0] === "scripts/audit-fact-root.ts", { at, before: xs[at - 1]?.args[0], after: xs[at + 1]?.args[0] });
  t("#2233: 引数は統括役の決めどおり（--llm --write --max-usd=0.6 --budget-min=8）・段の上限 12分", a.slice(1).join(" ") === "--llm --write --max-usd=0.6 --budget-min=8" && xs[at]?.timeoutMin === 12, { a, limit: xs[at]?.timeoutMin });
  const budget = Number(a.find((x) => x.startsWith("--budget-min="))?.split("=")[1]);
  t("#2233: 台本の中の時間の上限は段の上限より短い（控えを書く時間が残る）", budget > 0 && budget < (xs[at]?.timeoutMin ?? 0), { budget, limit: xs[at]?.timeoutMin });
  t("#2233: 名に費用ありと上限と台帳が出る（LLM を呼ぶ段だと分かる）", /費用あり/.test(xs[at]?.name ?? "") && /\$0\.6/.test(xs[at]?.name ?? "") && /#2233/.test(xs[at]?.name ?? ""), xs[at]?.name);
  t("#2233: 質の仕組みの止め（REPLY_MISS_CHAIN_NIGHT=off）でも試験のブレインの読みは残る", nightZeroCostSteps("x.json", { env: { REPLY_MISS_CHAIN_NIGHT: "off" } }).filter((x) => x.args[0] === S).length === 1);
}
{ // 2027-01-02 作業員W1（台帳 #2235）: 第2の竹内の見立て係の影＝毎晩1本・第2の竹内の輪のすぐ後（輪がその晩に書いた本番の番の外れを効き目に読む）・
  //   --queue=ledger --shadow --write --rows=30・上限 10分以下・LLM 0（quality_daily backlog_st2:shadow の1行・台帳には書かない）
  const xs = nightZeroCostSteps("x.json", { env: {} }); const S = "scripts/backlog-st2.ts"; const at = xs.findIndex((x) => x.args[0] === S);
  t("#2235: 見立て係の影は毎晩1本・第2の竹内の輪のすぐ後・--queue=ledger --shadow --write --rows=30・上限 10分以下", at > 0 && xs.filter((x) => x.args[0] === S).length === 1 && xs[at - 1].args[0] === "scripts/st2-loop.ts" && xs[at].args.slice(1).join(" ") === "--queue=ledger --shadow --write --rows=30" && xs[at].timeoutMin > 0 && xs[at].timeoutMin <= 10, { at, args: xs[at]?.args });
  t("#2235: 費用0の段の名（費用ありの字を持たない・#2235 と LLM 0 の字を持つ）", !/費用あり/.test(xs[at]?.name ?? "") && /#2235/.test(xs[at]?.name ?? "") && /LLM 0/.test(xs[at]?.name ?? ""), xs[at]?.name);
  t("#2235: 質の仕組みの止め（REPLY_MISS_CHAIN_NIGHT=off）でも影の段は残る", nightZeroCostSteps("x.json", { env: { REPLY_MISS_CHAIN_NIGHT: "off" } }).filter((x) => x.args[0] === S).length === 1);
  const ROOT = join(__dirname, "..", "..", "..");
  const read = (p: string) => { try { return readFileSync(join(ROOT, p), "utf8"); } catch { return null; } };
  const has = (p: string) => existsSync(join(ROOT, p));
  const r = llmReachOf(S, read, has, LLM_REACH_SAFE);
  t("#2235: 見立て係の影は import をたどって LLM の呼び出しの印 0（晩の費用0）", has(S) && r.files > 1 && r.hits.length === 0, r.hits);
}

console.log(`exam-night-jobs: ${passed} OK / ${failed} NG`);
if (failed) process.exit(1);
