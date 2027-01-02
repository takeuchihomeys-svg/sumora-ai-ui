// scripts/full-record-solve.ts — 全部の記録の物差し 段2〜4（台帳 #1682 ②③④・KB b8746c44）の入口。--plan と --summarize は LLM 0・DB 0（手元の表だけ・本文は読まない）
//   部品と決まり（形・前提・入れ物・取っておいた組・夜の回の決め）は scripts/lib/full-record-solve.ts の頭の注
// 2026-12-26 作業員W2（統括役の決め 12/26 10時台 ①「昼は純関数と --plan・--summarize まで」②「--plan に晩の番の数と費用の見込み」）
// 実行:
//   今夜の番を選ぶ: npx tsx scripts/full-record-solve.ts --plan [--cap=120] [--night=YYYY-MM-DD] [--ref=<版>] [--cost-dir=<brain-exam の results>] [--both [--both-followup]] [--write]
//     （上限は --cap → env FULL_RECORD_SOLVE_CAP → 既定 120。--write で <exam-cache>/full-record-solve/plan-<晩>.json に書く・無ければ見るだけ）
//   数える（朝の1行の元）: npx tsx scripts/full-record-solve.ts --summarize [--write]（--write で <exam-cache>/full-record-solve/summary.json）
//   正解の一手（#1826・統括役 12/26 11時台）: <exam-cache>/full-record/now-button.jsonl があれば今のボタンで読んだ一手（ア・イ・ウ）・--orig-act で元の一手のまま
//   送り先（統括役 12/26 21:5x の B・KB a92080dd）: --provider=deepseek（既定）｜openai を --plan・--summarize・--collect に付ける＝置き場・印・env を送り先ごとに分ける（混ぜない）。
//     比べの回（同じ番を別の送り先で）は full-record-solve-build.ts --provider=openai --copy-from=deepseek --part=pair → --collect --provider=openai --part=pair
//   解く（夜・今のブレインに）: 3つの手（#1835 ①・12/26 夕）＝ scripts/full-record-solve-build.ts --write（問題を作る）→ 係の順番待ち（exam-conductor --add --night --runner=cmd・
//     brain-exam --problems・DeepSeek だけ・統括役の OK の晩から＝統括役の決め 12/26 ②）→ 行にする: npx tsx scripts/full-record-solve.ts --collect [--night=] [--results-dir=] [--write]
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { examCacheRoot } from "./lib/llm-cassette";
import type { SolveResultIn } from "./lib/full-record-solve-night"; // 行にする部品は --collect の中で読む（--plan・--summarize の読み込みを増やさない）
import {
  FULL_RECORD_TURNS_FILE, SOLVES_FILE, SOLVE_CAP_ENV, SOLVE_DIR, SOLVE_MEASURE_PROVIDER, SOLVE_PROVIDER_NOTE, SOLVE_SUMMARY_FILE, SOLVE_ITEMS, SOLVE_ITEM_NOTE,
  solveNightEnvOf, solvePairLineOf, solvePairOf, solveProviderOf, type SolveProvider,
  costPerTurnOf, examCostSamplesOf, planCostOf, readFullRecordSummary, readFullRecordTurns, readNowButtonActs, readSolveRows, routeAgreeMorningLine, withNowButtonActs,
  NOW_BUTTON_TURNS_FILE, type SolveTurnIn,
  solveCapOf, solveCostPickOf, agreeOfRow, rowProviderOf, solveAgreeOf, solveTwoStageOn, solveM8Of, solveM8On, type SolveM8Problem, SOLVE_COST_MIN_ROWS, SOLVE_BOTH_DROP_JA, solveBothTurnsOf, solveEligible, solveKeyOf, solveMorningLine, latestSolvedOf, solveNightGuardOf, solvePlanFileOf, solvePlanOf, solveSummaryOf, upcomingNightKeyOf,
  readSolveTonightRuns, solvePartOf as solvePartNameOf, solveTonightKeysOf,
} from "./lib/full-record-solve";

const argv = process.argv.slice(2);
const arg = (k: string, d = "") => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const flag = (k: string) => argv.includes(`--${k}`);
const root = examCacheRoot();
const pct = (a: number, b: number) => (b ? `${Math.round((1000 * a) / b) / 10}%` : "—");
const num = (x: number) => x.toLocaleString("en-US");
const jst = (iso: string | null) => (iso ? new Date(Date.parse(iso) + 9 * 3_600_000).toISOString().slice(5, 16).replace("T", " ") : "—");
/** 送り先（--provider・既定 DeepSeek・知らない値は止める）。物差しの送り先は SOLVE_MEASURE_PROVIDER（朝の流れの点検が読む1つ） */
const providerOrNull = solveProviderOf(arg("provider"));
const PROVIDER: SolveProvider = providerOrNull ?? "deepseek";
const providerHead = () => `送り先 ${SOLVE_PROVIDER_NOTE[PROVIDER]}${PROVIDER === SOLVE_MEASURE_PROVIDER ? "＝物差し" : "＝比べ"}`;

function headRef(): string {
  try { return execFileSync("git", ["rev-parse", "--short=9", "HEAD"], { stdio: ["ignore", "pipe", "ignore"] }).toString().trim(); } catch { return "unknown"; }
}

/** #1826: 正解の一手を今のボタンの一手に（now-button.jsonl があれば・--orig-act で元の一手のまま）。1行の見出しを返す */
function nowButtonTurns(turns: SolveTurnIn[]): { turns: SolveTurnIn[]; line: string } {
  if (flag("orig-act")) return { turns, line: "  正解の一手: 元の一手（--orig-act・今のボタンで読んだ印を使わない）" };
  const nb = readNowButtonActs(root);
  if (!nb.at) return { turns, line: `  正解の一手: 元の一手（今のボタンの印が無い: ${NOW_BUTTON_TURNS_FILE(root)}・夜の scripts/now-button-label.ts の後から今のボタンで）` };
  const w = withNowButtonActs(turns, nb.by);
  return { turns: w.turns, line: `  正解の一手: 今のボタンで読む（#1826・印 ${num(nb.by.size)}番 ${jst(nb.at)}・読めない ${nb.bad}）→ 一手が変わる番 ${num(w.changed)}（${Object.entries(w.byLabel).map(([k, v]) => `${k} ${v}`).join("・") || "なし"}）・元の一手は actOrig（--orig-act で元のまま）` };
}

function plan(): void {
  const { turns: turnsRaw, bad, at } = readFullRecordTurns(root);
  const nbT = nowButtonTurns(turnsRaw);
  // 2027-01-01 統括役（台帳 #2247・KB 6947f240）: --both＝竹内さんが返信と AIX の両方を送った番だけを選ぶ（返信＋AIX の組の評価・晩を分ける時は --part=both1 等）
  //   2027-01-02 作業員W2（#2247・統括役の答え イ）: 送信の直前がお客様の通でない番（追客・他の人の後の切れ）は外す（solveBothTurnsOf・--both-followup で外さない）
  const bothOnly = flag("both");
  const bt = bothOnly ? solveBothTurnsOf(nbT.turns, { keepFollowup: flag("both-followup") }) : null;
  const turns = bt ? bt.turns : nbT.turns;
  if (bt) console.log(`  返信＋AIX の番だけ（--both）: ${num(turns.length)}番 / 表 ${num(nbT.turns.length)}番（返信＋AIX ${num(bt.both)}）｜${flag("both-followup") ? "追客・他の人の後の切れも入れる（--both-followup）" : `外した ${SOLVE_BOTH_DROP_JA} ${num(bt.dropped.followup + bt.dropped.after_other)}番（追客 ${bt.dropped.followup}・他の人の後 ${bt.dropped.after_other}）`}${bt.noJoined ? `・切れの印が無い番 ${bt.noJoined}（外さない）` : ""}`);
  if (!turns.length) { console.error(`全部の記録の表が無い・空（${FULL_RECORD_TURNS_FILE(root)}）。晩の費用0の仕事 full-record-turns を先に`); process.exitCode = 2; return; }
  const night = arg("night") || upcomingNightKeyOf(Date.now());
  if (!/^\d{4}-\d{2}-\d{2}$/.test(night)) { console.error(`--night は YYYY-MM-DD（${night}）`); process.exitCode = 2; return; }
  // 2026-12-26 作業員W2（統括役 23:00・竹内さんの許し 07d4d82a）: --part＝本の回の続き（plan-<晩>-<part>.json・本の回とほかの回の番を選ばない）
  const ptN = solvePartNameOf(arg("part"));
  if (ptN.why) { console.error(ptN.why); process.exitCode = 2; return; }
  const part = ptN.part;
  const { rows, bad: badRows } = readSolveRows(root, PROVIDER);
  const capR = solveCapOf(process.env, arg("cap") || null);
  const ref = arg("ref") || headRef();
  // 今夜の比べの回（run-<晩>-<part>.json・同じ送り先の置き場）に入れた番は、まだ行が無くても今夜の番として選ばない・今夜の上限から引く（同じ番を2回払わない）
  //   続き（--part）は本の回の表（run-<晩>.json）の番も選ばない・自分の part の表は数えない（選び直しで同じ番）。決まりは solveTonightKeysOf
  const tonightRuns = readSolveTonightRuns(root, night, PROVIDER);
  const partKeys = solveTonightKeysOf(tonightRuns, part);
  const p = solvePlanOf(turns, [...rows, ...partKeys.map((key) => ({ key, night, ref, brain: null }))], { cap: capR.cap, ref, night });
  const costDir = arg("cost-dir") || join(process.cwd(), "scripts", "brain-exam", "results");
  const cost = solveCostPickOf(rows, costPerTurnOf(examCostSamplesOf(costDir, { take: 40 }), { provider: PROVIDER }));
  const est = planCostOf(p.picks.length, cost);
  const nightEnv = solveNightEnvOf(PROVIDER);
  const guard = solveNightGuardOf({ ...process.env, ...nightEnv }, PROVIDER);
  const s = p.stats;
  const w = (k: "new" | "other_ref" | "again") => p.picks.filter((x) => x.why === k).length;
  const hold = p.picks.filter((x) => x.group === "hold").length;
  console.log(`全部の記録の物差し ② 今夜の番（#1682・LLM 0・DB 0）: 晩 ${night}・版 ${ref}・${providerHead()}${part ? `・回の分け ${part}（本の回の続き）` : ""}（置き場 ${SOLVE_DIR(root, PROVIDER)}）`);
  console.log(`  表: ${num(turns.length)}番（turns.jsonl ${jst(at)}・読めない行 ${bad}）→ 作り直せる番 ${num(s.cands)}（${s.convs}会話・取っておいた組 ${num(s.holdCands)}番＝会話の5つに1つ）`);
  console.log(`  解いた行: ${num(rows.length)}（読めない ${badRows}）・今夜すでに ${p.doneTonight}番${partKeys.length ? `（うち${part ? "本の回とほかの回" : "比べの回"}の番の表 ${partKeys.length}）` : ""} → まだ ${num(s.never)}・ほかの版だけ ${num(s.otherRef)}・今の版 ${num(s.sameRef)}`);
  console.log(`  今夜の番: ${p.picks.length}（上限 ${p.cap}・${capR.src === "default" ? `既定（${SOLVE_CAP_ENV} で変える）` : capR.src === "env" ? SOLVE_CAP_ENV : "--cap"}${capR.note ? `・${capR.note}` : ""}）＝まだ ${w("new")}・ほかの版 ${w("other_ref")}・今の版 ${w("again")}｜当てる組 ${p.picks.length - hold}・取っておいた組 ${hold}（効き目の見張りだけ）`);
  console.log(nbT.line);
  console.log(`  一回り: まだの番を全部解くまで ${s.nightsToFirstCover ?? "—"}晩・表の全部で ${s.cycleNights ?? "—"}晩`);
  const scenes = Object.entries(s.byScene).sort((a, b) => b[1].cands - a[1].cands);
  console.log(`  場面（表→今夜）: ${scenes.map(([k, v]) => `${k} ${pct(v.cands, s.cands)}→${pct(v.picks, p.picks.length)}`).join(" ／ ")}`);
  const src = cost.src === "solves" ? `この回の行 ${cost.rows}本${cost.few ? `（${SOLVE_COST_MIN_ROWS}本より少ない・過去の試験の回の実額が無いので使う）` : ""}` : cost.src === "exam" ? `${SOLVE_PROVIDER_NOTE[PROVIDER]} のブレインの段の直近 ${cost.runs}回（${cost.rows}行・${cost.labels.slice(0, 3).join(",")}${cost.labels.length > 3 ? "…" : ""}）` : `過去の実額が無い（${costDir}）`;
  console.log(`  費用の見込み: 1番 ${cost.perTurn == null ? "—" : `$${cost.perTurn}`}（中央）・高め ${cost.p90 == null ? "—" : `$${cost.p90}`}（p90）＝${src}` +
    `${est.usd == null ? "" : ` → 今夜 約 $${est.usd.toFixed(2)}（高め $${(est.hi ?? 0).toFixed(2)}）${est.capUsd == null ? "" : `→ 係の上限の目安 --cap-usd=${est.capUsd.toFixed(1)}`}`}`);
  console.log(`  夜の回: ${SOLVE_PROVIDER_NOTE[PROVIDER]}（${Object.entries(nightEnv).map(([k, v]) => `${k}=${v}`).join("・")}・setupLlmTest を通す・Claude は使わない）・係の順番待ち（exam-conductor --add・札つき）・exam_runs に1行｜今の env の守り: ${guard.ok ? "OK" : `断る（${guard.why.join("／")}）`}`);
  if (flag("write")) {
    const f = solvePlanFileOf(root, night, PROVIDER, part);
    mkdirSync(SOLVE_DIR(root, PROVIDER), { recursive: true });
    writeFileSync(f, JSON.stringify({ ...p, at: new Date().toISOString(), provider: PROVIDER, part, ...(bt ? { bothPick: { turns: bt.turns.length, both: bt.both, dropped: bt.dropped, noJoined: bt.noJoined, keepFollowup: flag("both-followup") } } : {}), partKeys: partKeys.length, capSrc: capR.src, capNote: capR.note, table: { file: FULL_RECORD_TURNS_FILE(root), at, turns: turns.length, bad }, solvesBad: badRows, cost: { ...cost, ...est }, nightEnv, guard }, null, 1));
    console.log(`  書いた: ${f}`);
  } else console.log("  （見るだけ・書く時は --write）");
}

async function summarize(): Promise<void> {
  const now = Date.now();
  const { rows, bad } = readSolveRows(root, PROVIDER);
  const nbT = nowButtonTurns(readFullRecordTurns(root).turns);
  const turns = nbT.turns;
  const candKeys = turns.length ? new Set(turns.filter(solveEligible).map(solveKeyOf)) : null;
  const s = solveSummaryOf(rows, { nowIso: new Date(now).toISOString(), candKeys, bad, provider: PROVIDER });
  console.log(`全部の記録の物差し ③ 数え（#1682・LLM 0・DB 0）: ${providerHead()}・行 ${num(s.rows)}（読めない ${bad}${s.otherProvider ? `・札の違う送り先で外した ${s.otherProvider}＝置き場の取り違え` : ""}）・晩 ${s.nights.count}（${s.nights.first ?? "—"}〜${s.nights.last ?? "—"}）`
    + (s.matMiss?.rows ? `・材料が欠けた答えの行 ${num(s.matMiss.rows)}（ほかに欠けていない行の無い ${num(s.matMiss.keys)}番は数えない・#1698）` : ""));
  console.log(routeAgreeMorningLine(readFullRecordSummary(root), now));
  console.log(nbT.line);
  // 2027-01-02 作業員W2（#2247 ④・統括役 01/01 22時台「map-tree-both-hit と同じ数え方で、解き直しの結果も --summarize に1行で」）: 番ごとの一番新しい解けた行で、
  //   竹内さんの組（gold.shape・move）とブレインの組（brain.tm）を 判断→AIX は後→種類→返信の一言の役目 の順に数える。今のボタンの印（ア・イ・ウ・エ・迷う）は now-button.jsonl から
  //   （竹内さんの決め: エ・迷うは外れにせず数える）。数えない訳の名はコードの定義そのまま（SOLVE_BOTH_SKIP_JA）
  const { solveBothLineOf, solveBothOf, solveBothPairLinesOf, solveBothPairOf } = await import("./lib/full-record-solve-both");
  const nbLabels = new Map([...readNowButtonActs(root).by].map(([k, v]) => [k, v.label] as const));
  console.log(solveBothLineOf(solveBothOf([...latestSolvedOf(rows).values()], nbLabels)));
  console.log(solveMorningLine(s, now) ?? `- 全部の記録の一致（今のブレイン・#1682）: まだ解いていない（作り直せる ${candKeys ? num(candKeys.size) : "—"}番・② の夜の回から）`);
  if (s.solved) {
    for (const r of ["aix", "reply"] as const) console.log(`  竹内さんが ${r === "aix" ? "AIX" : "返信"} の番: ${SOLVE_ITEMS.map((it) => `${SOLVE_ITEM_NOTE[it]} ${s.byGoldRoute[r][it].n ? `${s.byGoldRoute[r][it].pct}%（${s.byGoldRoute[r][it].n}）` : "—"}`).join("・")}`);
    const sc = Object.entries(s.byScene).sort((a, b) => b[1].n - a[1].n).slice(0, 9);
    console.log(`  場面ごとの 返信か AIX か: ${sc.map(([k, v]) => `${k} ${v.route.pct ?? "—"}%（${v.n}）`).join(" ／ ")}`);
    console.log(`  版: ${s.refs.map((r) => `${r.ref} ${r.keys}番`).join("・")}｜解いた道: ${s.models.map((m) => `${m.model} ${m.keys}番`).join("・")}（DeepSeek で解いた数は本番の Claude の一致ではない）｜2択 ${s.twoChoice}番｜表に無い鍵 ${s.orphan}｜費用 $${s.usd.total}（1番 ${s.usd.perTurn == null ? "—" : `$${s.usd.perTurn}`}）`);
    console.log(`  学びに渡す名簿（当てる組だけ）: 外れの番 ${s.missKeys.length}・前の版より悪くなった番 ${s.worseKeys.length}`);
    // 2027-01-02 作業員W2（#2247・決まり9）: 本番の見張りの two_stage_fulfilled で合いにした番の数（EXAM_SOLVE_TWO_STAGE=off で今までの数え）
    const Lr = [...latestSolvedOf(rows.filter((r) => rowProviderOf(r) === PROVIDER)).values()];
    const tsN = Lr.filter((r) => agreeOfRow(r).route === true && solveAgreeOf(r.gold, r.brain, { replyKind: r.replyKind, text: r.text, twoStage: false }).route === false).length;
    console.log(`  2段の約束を果たした番（本番の見張りの two_stage_fulfilled・竹内さん 10/07）: ${solveTwoStageOn() ? `合いにした ${tsN}番` : "数えない（EXAM_SOLVE_TWO_STAGE=off）"}`);
    // 2027-01-02 作業員W2（#2247）: 本番の見張りの M8 と同じ条件で数えなかった番（EXAM_SOLVE_M8=off で今までの数え）
    const m8Rows = Lr.filter((r) => r.m8 === true), m8Na = m8Rows.filter((r) => agreeOfRow(r).route === null).length;
    console.log(`  前の約束を果たすだけの押し（本番の見張りの M8・この番に文なし・結果の AIX・約束が会話にある）: 印 ${m8Rows.length}番${solveM8On() ? `・ブレインが返信の道で外れた ${m8Na}番を数えない` : "（EXAM_SOLVE_M8=off＝数える）"}`);
  }
  // 同じ番の送り先の比べ（両方の置き場の行を札で分けて読む・1つの数に混ぜない）
  const pair = solvePairLineOf(solvePairOf(readSolveRows(root, "deepseek").rows, readSolveRows(root, "openai").rows));
  if (pair) console.log(pair);
  // 2027-01-02 作業員W2（#2247・KB 2f246422）: 同じ問題の DeepSeek と OpenAI の並び（種類ごとに 答えの一致・組の当たり）
  for (const l of solveBothPairLinesOf(solveBothPairOf(readSolveRows(root, "deepseek").rows, readSolveRows(root, "openai").rows, nbLabels)) ?? []) console.log(l);
  if (flag("write")) { mkdirSync(SOLVE_DIR(root, PROVIDER), { recursive: true }); writeFileSync(SOLVE_SUMMARY_FILE(root, PROVIDER), JSON.stringify(s, null, 1)); console.log(`  書いた: ${SOLVE_SUMMARY_FILE(root, PROVIDER)}`); }
}

/**
 * 2026-12-26 作業員W2（#1835 ①「文の一致・一手の一致を竹内さんの全部の番で毎朝」・#1682 ②）: 夜の回の3つ目の手「行にする」（LLM 0）。
 *   番の表 run-<晩>.json・問題の置き場（竹内さんの文＝伏せた物）・brain-exam の結果 <label>.jsonl と費用 <label>.cost.json → solves.jsonl の行（札と数だけ・本文は行に入れない）。
 *   晩は --night（無ければ一番新しい番の表）。同じ番・同じ晩の行がある時は書かない（2回流しても増えない）・結果の無い問題は書かない（次の晩に選び直す）
 *   文の判定は見張りと同じ読み（matchDraft）＝見張りと同じ段の表（rollout_overrides）を1回読む事がある（ほかの DB は読まない）。
 *   2027-01-02（#2247 ②）: 竹内さんの組は表の写し shapes-<晩>.json（scripts/full-record-solve-shapes.ts）から＝ここは DB を読まない（--no-shape で使わない）
 *   2026-12-27 作業員W2（#1698・統括役 12/27 08:1x の承認「欠けた行に印を付け、一致・解けなかった・比べ・送り先のどれにも数えない。--plan では解いていない扱い。書き済みの34行は、控えを取ってから印だけ付け直す」）:
 *   brain-exam の <label>.matmiss.json（鍵が要る読みの欠け）で行に matMiss（欠けた回）。--write の時は、もう書いた同じ回の行の印も揃える（控え solves.jsonl.bak-<時刻>・ほかの行は文のまま）
 *   2026-12-27 作業員W2（#1835・統括役 12/27 08:5x の決め「歯止めで止めた番の印: 止まった段に頼る物差しだけ数えから外す」）: 止めた呼び出しの名札で行に blocked（問題ごとの名札）。
 *   読む物は brain-exam の <label>.blocked.json（今の版）→ 無ければ係の口 exam-queue/results/<label>.out.log（古い版で流れた回・レーンで結ぶ）。どちらも無い＝印を付けない。
 *   欠けた読みの名（matmiss.json の byProblemName）があれば行に matMissNames（書き方の例だけの欠けを朝に別に数える）
 */
async function collect(): Promise<void> {
  const { parseSolveShapesFile, solveBothPairLinesOf, solveBothPairOf, solveGoldShapeLineOf, solveGoldShapeOf, solveShapesFileOf } = await import("./lib/full-record-solve-both"); // #2247 ②
  const { parseSolveRun, remarkSolveLines, solveBlockedOf, solveBlockedOfLog, solveBlockedTagsOf, solveLabelPartOf, solveMatMissOf, solveRowsOf, solveRunFileOf, solveRunNameOf, solvePartOf } = await import("./lib/full-record-solve-night");
  const pt = solvePartOf(arg("part"));
  if (pt.why) { console.error(pt.why); process.exitCode = 2; return; }
  const dir = SOLVE_DIR(root, PROVIDER);
  const night = arg("night") || (existsSync(dir) ? readdirSync(dir).map((f) => solveRunNameOf(f)).filter((x): x is { night: string; part: string | null } => !!x && x.part === pt.part).map((x) => x.night).sort().pop() : undefined) || "";
  if (!night) { console.error(`番の表（run-<晩>${pt.part ? `-${pt.part}` : ""}.json）が無い（${dir}）。先に scripts/full-record-solve-build.ts --write${PROVIDER === "openai" ? " --provider=openai" : ""}`); process.exitCode = 2; return; }
  const rf = solveRunFileOf(root, night, PROVIDER, pt.part);
  if (!existsSync(rf)) { console.error(`番の表が無い（${rf}）`); process.exitCode = 2; return; }
  const pr = parseSolveRun(JSON.parse(readFileSync(rf, "utf8")));
  if (!pr.run) { console.error(`番の表: ${pr.why}（${rf}）`); process.exitCode = 2; return; }
  const run = pr.run;
  if (rowProviderOfRun(run) !== PROVIDER) { console.error(`番の表の送り先（${rowProviderOfRun(run)}）と --provider（${PROVIDER}）が違う（混ぜない）`); process.exitCode = 2; return; }
  if (!existsSync(run.problemsFile)) { console.error(`問題の置き場が無い（${run.problemsFile}）`); process.exitCode = 2; return; }
  const probs = JSON.parse(readFileSync(run.problemsFile, "utf8")) as Array<{ id: string } & SolveM8Problem>;
  const staff = new Map(probs.map((p) => [p.id, p.staffText ?? null] as const));
  // 2027-01-02 作業員W2（#2247・統括役 01/02 11時台）: 本番の見張りの M8 と同じ条件の番（問題の置き場の staffText・context・customer と正解の AIX の種類から・本文は行に入れない）
  const goldKindOf = new Map(run.items.map((x) => [x.id, x.gold.route === "aix" ? x.gold.kind : null] as const));
  const probOf = new Map(probs.map((p) => [p.id, p] as const));
  const m8Of = (id: string) => solveM8Of(probOf.get(id) ?? null, goldKindOf.get(id) ?? null);
  // 2027-01-02 作業員W2（#2247 ②・統括役 01/01 22時台「正解に竹内さんの組（conductor_turn_vectors writer=takeuchi の actual.shape・番の鍵で結ぶ）」）:
  //   表の写し shapes-<晩>[-<part>].json（scripts/full-record-solve-shapes.ts が問題の会話だけ読み、お客様の束の最初の通で結んで書く）があれば番の鍵で引く＝ここは DB を読まない。
  //   写しが無い・読めない・--no-shape の時は結ばない（正解に組の欄を持たない＝今までの形）
  //   写す比べの回（copiedFrom・例 DeepSeek の both1 は OpenAI の both1 の番と問題をそのまま写す）で自分の写しが無い時は、写す元の番の表の隣の写しを使う（番の鍵が同じ・写しの印は写す元の印で確かめる）
  const ownShf = solveShapesFileOf(rf);
  const cfp = run.copiedFrom ? solveLabelPartOf(run.copiedFrom.label) : null;
  const srcShf = !existsSync(ownShf) && cfp && cfp.provider === run.copiedFrom!.provider ? solveShapesFileOf(solveRunFileOf(root, cfp.night, cfp.provider, cfp.part)) : null;
  const shf = srcShf && existsSync(srcShf) ? srcShf : ownShf;
  const shLabel = shf === srcShf ? run.copiedFrom!.label : run.label;
  if (shf === srcShf) console.log(`  竹内さんの組: 自分の写しが無いので写す元（${run.copiedFrom!.label}）の写しを使う（${shf}）`);
  const gsr = flag("no-shape") ? { shapes: null, line: "  竹内さんの組: 結ばない（--no-shape）" } : !existsSync(shf)
    ? { shapes: null, line: `  竹内さんの組: 表の写しが無い（${shf}）＝正解に組の欄を持たない（先に scripts/full-record-solve-shapes.ts --night=${night}${run.part ? ` --part=${run.part}` : ""}${PROVIDER === "openai" ? " --provider=openai" : ""}）` }
    : (() => { try { const p = parseSolveShapesFile(JSON.parse(readFileSync(shf, "utf8")), shLabel); return p.shapes ? { shapes: p.shapes, line: "" } : { shapes: null, line: `  竹内さんの組: 表の写しを使わない（${p.why}）` }; } catch { return { shapes: null, line: "  竹内さんの組: 表の写しが読めない" }; } })();
  const resDir = arg("results-dir") || join(process.cwd(), "scripts", "brain-exam", "results");
  const resFile = join(resDir, `${run.label}.jsonl`);
  if (!existsSync(resFile)) { console.error(`結果が無い（${resFile}）＝まだ解いていない（係の順番待ち・統括役の OK の晩から）`); process.exitCode = 2; return; }
  const results: SolveResultIn[] = []; let badRes = 0;
  for (const line of readFileSync(resFile, "utf8").split(/\r?\n/)) { if (!line.trim()) continue; try { const r = JSON.parse(line) as SolveResultIn; if (typeof r?.id === "string") results.push(r); else badRes++; } catch { badRes++; } }
  let byTag: Record<string, { realUsd?: number }> = {};
  try { byTag = (JSON.parse(readFileSync(join(resDir, `${run.label}.cost.json`), "utf8")) as { byTag?: Record<string, { realUsd?: number }> }).byTag ?? {}; } catch { /* 費用の無い回は usd を空に */ }
  // 材料の欠けの記録（#1698）: 無い・読めない＝記録なし（印を付けない＝今までの形）
  let mmRaw: unknown = null;
  try { const mf = join(resDir, `${run.label}.matmiss.json`); if (existsSync(mf)) mmRaw = JSON.parse(readFileSync(mf, "utf8")); } catch { mmRaw = null; }
  const mm = solveMatMissOf(mmRaw);
  // 止めた呼び出しの名札（#1835）: <label>.blocked.json → 無ければ係の口のログ（古い版の brain-exam で流れた回）→ どちらも無い＝記録なし
  let blk = solveBlockedOf(null);
  try { const bf = join(resDir, `${run.label}.blocked.json`); if (existsSync(bf)) blk = solveBlockedOf(JSON.parse(readFileSync(bf, "utf8"))); } catch { blk = solveBlockedOf(null); }
  if (!blk.has) { try { const lf = arg("blocked-log") || join(root, "exam-queue", "results", `${run.label}.out.log`); if (existsSync(lf)) blk = solveBlockedOfLog(readFileSync(lf, "utf8")); } catch { blk = solveBlockedOf(null); } }
  const blockedOf = blk.has ? (id: string) => solveBlockedTagsOf(blk, id) : null;
  const { rows: existing } = readSolveRows(root, PROVIDER);
  const out = solveRowsOf(run, results, { staffTextOf: (id) => staff.get(id) ?? null, usdOf: (id) => (Number.isFinite(Number(byTag[id]?.realUsd)) ? Math.round(Number(byTag[id]!.realUsd) * 10_000) / 10_000 : null), existing, nowIso: new Date().toISOString(), matMissOf: mm.has ? mm.of : null, goldShapeOf: gsr.shapes ? (it) => solveGoldShapeOf(it, gsr.shapes!) : null, matMissNamesOf: mm.named ? mm.names : null, blockedOf, m8Of });
  const models = [...new Set(out.rows.map((r) => r.model ?? "不明"))].join("・") || "—";
  const tmN = out.rows.filter((r) => r.brain && r.brain.tm !== undefined);
  const usd = Math.round(out.rows.reduce((a, r) => a + (Number(r.usd) || 0), 0) * 10_000) / 10_000;
  console.log(`全部の記録の物差し 夜の回 ③ 行にする（#1835 ①・#1682 ②・LLM 0）: 晩 ${night}・印 ${run.label}・版 ${run.ref}・${providerHead()}${run.part ? `・回の分け ${run.part}` : ""}`);
  console.log(`  番の表 ${run.items.length}・結果の行 ${results.length}（読めない ${badRes}）→ 書く行 ${out.rows.length}（解けなかった ${out.rows.filter((r) => !r.brain).length}）｜書かない ${Object.entries(out.skip).map(([k, v]) => `${k} ${v}`).join("・") || "なし"}`);
  console.log(`  文（竹内さんが返信した番 ${run.items.filter((x) => x.draft).length}）: ${Object.entries(out.text).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join("・") || "—"}｜解いた道 ${models}（試験の送り先で解いた数は本番の Claude の一致ではない）｜費用 $${usd}`);
  console.log(gsr.shapes ? solveGoldShapeLineOf(run.items, gsr.shapes) : gsr.line);
  console.log(`  ブレインの組（#2247・答案の trace.two_message_plan_digest）: ${tmN.length ? `記録した行 ${tmN.length}/${out.rows.filter((r) => r.brain).length}・組あり ${tmN.filter((r) => r.brain!.tm).length}・組なし ${tmN.filter((r) => !r.brain!.tm).length}` : "この回の答案は組を記録していない（trace に two_message_plan_digest が1行も無い＝古い brain-exam か CONDUCTOR_COMBINE=off の回）"}`);
  console.log(!mm.has
    ? `  材料の欠けの記録なし（${run.label}.matmiss.json が無い・読めない）＝印を付けない`
    : mm.problems
      ? `  材料の欠け（鍵が要る読み・#1698・${run.label}.matmiss.json）: 欠けた問題 ${mm.problems}/${run.items.length}（${mm.skip}回${mm.composeOnly ? `・うち書き方の例だけ ${mm.composeOnly}問` : ""}）＝行に印（matMiss）・一致・解けなかった・比べに数えない（--plan は次の晩に選び直す）`
      : `  材料の欠け（鍵が要る読み・#1698・${run.label}.matmiss.json）: 欠けた問題 0/${run.items.length}＝全部の問題で材料が揃った（印 matMiss 0）`);
  // 2027-01-02 作業員W2（#2247・統括役 01/01 23時台「OpenAI と DeepSeek の同じ問題の並びも数えられる形に」）: この回の番を、もう片方の送り先の置き場の行と並べる
  //   （--copy-part の写しの回・写しの元の回のどちらを後に集めても出る・この回の行は書く前の物・竹内さんの組はどちらかで結んでいれば両方に使う）
  const otherP: SolveProvider = PROVIDER === "openai" ? "deepseek" : "openai";
  const runKeys = new Set(run.items.map((x) => x.key));
  const otherRows = readSolveRows(root, otherP).rows.filter((r) => runKeys.has(r.key));
  const nbL = new Map([...readNowButtonActs(root).by].map(([k, v]) => [k, v.label] as const));
  const pairL = otherRows.length ? solveBothPairLinesOf(PROVIDER === "deepseek" ? solveBothPairOf(out.rows, otherRows, nbL) : solveBothPairOf(otherRows, out.rows, nbL)) : null;
  console.log(pairL ? pairL.map((l) => l.replace(/^- /, "  ")).join("\n") : `  同じ問題の ${SOLVE_PROVIDER_NOTE[otherP]} の行: ${otherRows.length ? "両方が解けた番が無い" : "まだ無い"}（並べない）`);
  const blProblems = Object.keys(blk.byProblem).length;
  console.log(!blk.has
    ? `  止めた呼び出しの記録なし（${run.label}.blocked.json も係の口のログも無い・終わりまで流れていない）＝印を付けない`
    : `  止めた呼び出し（#1835・${blk.src === "json" ? `${run.label}.blocked.json` : `係の口のログ ${run.label}.out.log（レーンで結んだ）`}）: ${blk.total}回・問題 ${blProblems}/${run.items.length}${blk.unassigned ? `・⚠ 問題に当てられなかった ${blk.unassigned}回` : ""}＝行に名札（blocked）・止まった段に頼る物差しだけ数えない`);
  // もう書いた同じ回の行の印を揃える（#1698・統括役 08:1x「書き済みの34行は、控えを取ってから印だけ付け直す」・#1835 の名札も同じ）。新しい行は上で印が付いている
  const sf = SOLVES_FILE(root, PROVIDER);
  if (existsSync(sf)) {
    const rm = remarkSolveLines(readFileSync(sf, "utf8"), run, { ...(mm.has ? { matMiss: mm.of } : {}), ...(mm.named ? { matMissNames: mm.names } : {}), ...(blockedOf ? { blocked: blockedOf } : {}), m8: m8Of });
    if (!rm.changed) { if (rm.seen) console.log(`  書いた行の印はもう揃っている（${rm.seen}行）`); }
    else if (!flag("write")) console.log(`  書いた行の印の付け直し: ${rm.changed}/${rm.seen}行（見るだけ・書く時は --write）`);
    else {
      const bak = `${sf}.bak-${new Date().toISOString().replace(/[:.]/g, "-")}`;
      copyFileSync(sf, bak);
      writeFileSync(`${sf}.tmp`, rm.text);
      renameSync(`${sf}.tmp`, sf);
      console.log(`  書いた行の印を付け直した: ${rm.changed}/${rm.seen}行（控え ${bak}）`);
    }
  }
  if (flag("write") && out.rows.length) {
    mkdirSync(SOLVE_DIR(root, PROVIDER), { recursive: true });
    appendFileSync(SOLVES_FILE(root, PROVIDER), out.rows.map((r) => JSON.stringify(r)).join("\n") + "\n");
    console.log(`  書いた: ${SOLVES_FILE(root, PROVIDER)} に ${out.rows.length}行 → 続き: --summarize --write${PROVIDER === "openai" ? " --provider=openai" : ""}（朝の1行の元）`);
  } else console.log(flag("write") ? "  書く行が0" : "  （見るだけ・書く時は --write）");
}

/** 番の表の送り先（無い＝今までの番の表＝DeepSeek） */
function rowProviderOfRun(r: { provider?: string | null }): SolveProvider { return r.provider === "openai" ? "openai" : "deepseek"; }
if (providerOrNull === null) { console.error(`--provider は deepseek か openai（${arg("provider")}）`); process.exitCode = 2; }
else if (flag("plan")) plan();
else if (flag("summarize")) summarize().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; });
else if (flag("collect")) collect().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; });
else if (flag("run")) { console.error("解く回は3つの手に分けた（#1835 ①）: ① scripts/full-record-solve-build.ts --write（問題を作る・DB・LLM 0）→ ② 係の順番待ちで brain-exam --problems（夜だけ・DeepSeek だけ・統括役の OK の晩から）→ ③ --collect --write（行にする・LLM 0）"); process.exitCode = 2; }
else { console.log("使い方: --plan [--cap=] [--night=] [--ref=] [--cost-dir=] [--part=<続きの名>] [--both [--both-followup]] [--write] ／ --summarize [--write] ／ --collect [--night=] [--part=] [--results-dir=] [--blocked-log=<係の口のログ>] [--no-shape] [--write]（どれも [--provider=deepseek|openai]・既定 DeepSeek・LLM 0・--plan と --summarize は DB 0・--orig-act で正解を元の一手のまま）"); process.exitCode = 2; }
