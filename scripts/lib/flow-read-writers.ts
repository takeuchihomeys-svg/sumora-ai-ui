// scripts/lib/flow-read-writers.ts — 流れの点検が読む quality_daily の頭と、その書き手が鎖にいるかの名簿（台帳 #1960・#1957 ⑥ A1・純関数と名簿だけ・import なし）
//
// 2026-12-28 作業員W2（統括役 12/28 1時台「流れの点検が読む quality_daily の頭に、鎖か NIGHT_JOBS の書き手が無ければ赤（わざと外す物は訳つきの名簿に）を
//   構造の試験にする。今は backdata だけの型でも、次の同じ抜けを止めるため」・竹内さん 12/28 0時台「連携の部分もちゃんと出来るように／データベースも細部にこだわって強化」
//   KB 11b7fb41）:
//   12/26 に足した backdata:* は、流れの点検（check-improve-flow の backdataFacts → improve-flow-bottlenecks の backdata_turns）が毎回読むのに、書く手
//   （scripts/audit-backdata-daily.ts --write）がどの鎖にも無かった。12/26 に手で3回書いた行を、12/27・12/28 の朝は「2日以内」の線で緑と読み、黙って抜けた。
//   読む所を足した人が、書く手を鎖に入れたかを確かめる所が無かった＝この型。試験（scripts/lib/__tests__/flow-read-writers.test.ts）が次を止める:
//     ① 流れの点検が読む頭（check-improve-flow.ts と、その import の木（全部の段）のうち quality_daily を読む物の .eq/.like/.ilike/.in("metric", …) と
//        .or("metric.eq.…")）に、名簿の書き手も訳つきの外しも無い（no_writer）
//     ② 名簿の書き手が、言っている鎖に本当にいない（not_in_chain）: 晩＝nightZeroCostSteps() の戻りの台本の名・朝＝nightResultsMorningArgs()・nightResultsMorningSteps() の戻り・
//        係＝exam-conductor.ts 自身かその中の台本の名・毎朝の1枚＝self-improve.ts 自身かその中の台本の名か import・Vercel の cron＝vercel.json の crons の route か、
//        その route が import する app の lib・夜の台本の名簿＝quality-chain-health の NIGHT_JOBS の re が見本の metric に当たる
//     ③ 名前で読む物（.eq("metric", 変数) など）が名前の表（FLOW_READ_IDENTS）にも頭の決まらない読み（FLOW_READ_DYNAMIC）にも無い（unknown_ident）・
//        訳の無い外し（exempt_no_why）・名簿にあるのにもう読まれていない頭（unread_entry＝名簿を正本1つに保つ）
//   書き手の名は quality_daily の source 列の 30日の数え（12/28 1時台・本番の DB を読むだけ）と、台本の中の書く行で確かめた。
//
//   理解の書面 ① 形: 照らし（読む頭の集まり × 書き手の名簿 × 鎖の中身）。順に行う手でも分かれ道でもない＝名簿と試験の1組。
//     ② 前提: 読む所は check-improve-flow.ts とその import の木の全部（12/28 は 910 ファイル・quality_daily を読むのは 6）。晩と朝の鎖は関数の戻りで正確に見る（#1960 で backdata を
//       朝に入れた）・係と毎朝の1枚と cron は台本の名の文字で見る（注の行は除く）。例外: 3時間ごとの見回り（統括役のセッション）だけが書く頭は訳つきの外し。
//     ③ 入れ物: この名簿と試験。本番では何も読まない・書かない（LLM 0・DB 0）。書き手の行が本当に毎日書いたかは quality-chain-health の NIGHT_JOBS と
//       流れの点検の各行（行の古さ）が見る＝ここは「鎖にいるか」の形だけ。
//     ④ 統括役の言葉の言い直し: 「流れの点検が読むのに、誰も毎日書かない物差し」を合流の前（試験）で止める。今は backdata の1つだけだった型でも、次に読む所を
//       足した時に同じ抜けを作らせない。
export type FlowWriterChain = "night" | "morning" | "conductor" | "self_improve" | "cron" | "night_jobs" | "daily_task";
/** 書き手の1行: head＝quality_daily の metric の頭（「:」の前）・writer＝書く台本か route か lib の path・chain＝それが流れる鎖・sample＝night_jobs の時の見本の metric */
export type FlowReadWriter = { head: string; writer: string; chain: FlowWriterChain; sample?: string; note?: string };
/** 流れの点検の読みの入口（ここと、ここが import する lib のうち quality_daily を読む物） */
export const FLOW_READ_ENTRY = "scripts/check-improve-flow.ts";

/** 流れの点検が読む頭の書き手（正本 1つ・頭の名の順）。書き手の名は quality_daily の source 列（30日）と台本の書く行で確かめた（12/28） */
export const FLOW_READ_WRITERS: ReadonlyArray<FlowReadWriter> = [
  { head: "aix_first_match", writer: "scripts/self-improve.ts", chain: "self_improve" },
  { head: "aix_flip", writer: "scripts/aix-miss-layers.ts", chain: "night", note: "qualityChainNightSteps" },
  { head: "aix_match", writer: "scripts/audit-aix-takeuchi-root.ts", chain: "night", note: "qualityChainNightSteps" },
  { head: "aix_registry", writer: "scripts/aix-registry-build.ts", chain: "morning" },
  { head: "aix_root", writer: "scripts/audit-aix-takeuchi-root.ts", chain: "night", note: "qualityChainNightSteps" },
  { head: "aix_text_weak", writer: "scripts/audit-aix-text-weak.ts", chain: "night", note: "qualityChainNightSteps" },
  { head: "auto_stage_on", writer: "scripts/audit-night-results.ts", chain: "night", note: "nightResultsMorningArgs（晩の初めと朝の回）・段上げの時だけ行がある" },
  { head: "auto_stage_refusals", writer: "scripts/audit-night-results.ts", chain: "night", note: "nightResultsMorningArgs" },
  { head: "backdata", writer: "scripts/audit-backdata-daily.ts", chain: "morning", note: "BACKDATA_DAILY_MORNING_STEP（#1960）" },
  { head: "backlog", writer: "scripts/self-improve.ts", chain: "self_improve", note: "放置の地図 backlog:<行列>（scripts/lib/backlog-map-run.ts を夜の回が import して流す・#2234・2027-01-01 統括役）" },
  { head: "brain", writer: "scripts/audit-ext-speed-daily.ts", chain: "self_improve", note: "brain:material_timeout:*（self-improve が import して流す）" },
  { head: "brain_dir_loss", writer: "scripts/audit-brain-direction-loss.ts", chain: "night", note: "qualityChainNightSteps" },
  { head: "budget", writer: "app/api/cron/ops-anomaly/route.ts", chain: "cron", note: "budget:month_sums（app/lib/llm-budget-route-server.ts の writeBudgetSnapshot）" },
  { head: "condition_link", writer: "scripts/audit-condition-link.ts", chain: "night", note: "condition_link:holes（scripts/lib/condition-link-map.ts・型の帳面 #1601 が読む・12/28 統括役）" },
  { head: "core", writer: "scripts/self-improve.ts", chain: "self_improve", note: "芯の物差し・core:off_backlog・core:decision_floating・core:conductor_aix・core:intake_reach:in_time" },
  { head: "db_reads", writer: "scripts/self-improve.ts", chain: "self_improve", note: "db_reads:night" },
  { head: "env_default", writer: "scripts/audit-env-default-reads.ts", chain: "night" },
  { head: "exam_matmiss", writer: "scripts/exam-conductor.ts", chain: "conductor", note: "係が依頼の終わりに書く（exam_matmiss:leg:*）" },
  { head: "fc_health", writer: "scripts/audit-final-check-health.ts", chain: "night", note: "qualityChainNightSteps" },
  { head: "forecast", writer: "scripts/self-improve.ts", chain: "self_improve", note: "forecast:no_forecast_p01（scripts/lib/metric-map-server.ts の mapDaily・型の帳面 #1601 が読む）" },
  { head: "foundation_gap", writer: "scripts/foundation-gap-ledger.ts", chain: "night", note: "nightZeroCostSteps（土台の穴を台帳へ・foundation_gap:summary。foundation_gap:fact_root／miss_layer は同じ晩の audit-fact-root・audit-miss-layer が書く・#2221・2027-01-01 統括役）" },
  { head: "growth", writer: "scripts/self-improve.ts", chain: "self_improve" },
  { head: "loop", writer: "scripts/audit-loop-joints.ts", chain: "night" },
  { head: "map_axis", writer: "scripts/audit-map-axis.ts", chain: "night" },
  { head: "opener", writer: "scripts/audit-opener-adders.ts", chain: "night", note: "qualityChainNightSteps" },
  { head: "own", writer: "scripts/audit-conductor-ownership.ts", chain: "night", note: "own:*・own:_reach:summary（FOUR_COUNTS_METRIC）" },
  { head: "owner_model", writer: "scripts/self-improve.ts", chain: "self_improve" },
  { head: "reply_match", writer: "app/api/cron/line-watch-eval/route.ts", chain: "cron", note: "app/lib/quality-daily-server.ts" },
  { head: "reply_match_28d", writer: "scripts/self-improve.ts", chain: "self_improve" },
  { head: "root_layer", writer: "scripts/root-cause-diff.ts", chain: "night" },
  { head: "rule_vs_brain", writer: "scripts/audit-rule-vs-brain.ts", chain: "night" },
  { head: "tidy", writer: "scripts/audit-db-tidy.ts", chain: "daily_task", note: "tidy:*（柱9 #1784・毎朝 7:30 の Windows の予定が daily-self-improve.ps1 で流す・型の帳面 #1601 が読む）" },
  { head: "watch", writer: "app/api/cron/rollout-watch/route.ts", chain: "cron", note: "watch:rollout" },
  { head: "watch", writer: "scripts/self-improve.ts", chain: "self_improve", note: "watch:match_7d（芯 ⑤ 地図）" },
  { head: "writer_link", writer: "scripts/self-improve.ts", chain: "self_improve", note: "writer_link:timeline:words:to_brain（scripts/audit-timeline-delivery.ts を self-improve が流す・型の帳面 #1601 が読む）" },
  // 2026-12-28 作業員W1（#1964・統括役 12/28 の OK「一番下に足す・並べ替えない」）: 駅の想定の表の読み（app/lib/station-expect-server.ts・brain-core の先＝流れの点検の import の木）
  { head: "route", writer: "scripts/station-expect-build.ts", chain: "night", note: "route:station_expect（#1964・nightZeroCostSteps・STATION_EXPECT_LINE が on の時だけブレインが読む）" },
  // 2026-12-28 作業員W1（#2004 ④・統括役 12/28 13時台の OK「#1964 と同じ形・どちらも一番下・並べ替えない」）: 地図の木の読み（app/lib/map-tree-server.ts・brain-core の先）
  { head: "route", writer: "scripts/map-tree-build.ts", chain: "night", note: "route:map_tree（#2004・nightZeroCostSteps・MAP_TREE_LINE が on の時だけブレインが読む）" },
  // 2026-12-29 作業員W1（#1677 ③・統括役 12/29 9時台「両方にしてください」＝晩の鎖に1行＋流れの点検にその数を読む1行・一番下に足す・並べ替えない）: 印の置き場の見張りの読み（scripts/lib/switch-mark-place-facts.ts）
  { head: "switch_mark_place_red", writer: "scripts/audit-switch-mark-places.ts", chain: "night", note: "switch_mark_place_red（#1677 ③・nightZeroCostSteps・流れの点検の switch_mark_place の行が読む）" },
  // 2026-12-30 作業員W1（#1889・統括役 12/30 の OK・一番下に足す・並べ替えない）: RAG の効きの数（quality-chain-health の読み口 readChainInputs が rag:% を読む＝NIGHT_JOBS の名簿）
  { head: "rag", writer: "scripts/audit-rag-quality.ts", chain: "night", note: "rag:*（#1889・nightZeroCostSteps の ragQualityNightSteps・止める RAG_QUALITY_NIGHT=off）" },
  // 2026-12-31 統括役（#2045・一番下に足す・並べ替えない）: 返信の外れの最初に切れたつなぎ（quality-chain-health の読み口 readChainInputs が root_chain:all を読む＝NIGHT_JOBS の名簿・
  //   朝の1枚の切れ目の物差し ③ 統括→ブレイン は root_chain:focus:28d を読む）。12/25 に手で1回書いて止まっていた
  { head: "root_chain", writer: "scripts/reply-miss-chain.ts", chain: "night", note: "root_chain:*（#1722 ②・#2045・nightZeroCostSteps の replyMissChainNightSteps・止める REPLY_MISS_CHAIN_NIGHT=off）" },
  // 2026-12-31 統括役（#1965 ①・#2068・作業員W2 の気づき「NIGHT_JOBS は grasp:substate も grasp:hit も見ていない」・一番下に足す・並べ替えない）:
  //   quality-chain-health の読み口 readChainInputs が朝の鎖の GRASP_HIT_MORNING_STEP（grasp:substate・grasp:hit:*）と MAP_TWO_STEP_MORNING_STEP（map:promise:kept_true:two_step）を読む＝NIGHT_JOBS の名簿
  { head: "grasp", writer: "scripts/grasp-hit-daily.ts", chain: "morning", note: "grasp:substate・grasp:hit:*（#2081・#1965 ①・nightResultsMorningSteps の GRASP_HIT_MORNING_STEP・--write --hit）" },
  { head: "map", writer: "scripts/map-two-step-daily.ts", chain: "morning", note: "map:promise:kept_true:two_step（#2068・nightResultsMorningSteps の MAP_TWO_STEP_MORNING_STEP・--write）" },
  // 2027-01-01 作業員W2（#2225・#2184・一番下に足す・並べ替えない）: quality-chain-health の読み口が朝の鎖の2本（NIGHT_JOBS の名簿に足した行）を読む
  { head: "exam_shadow_agree", writer: "scripts/exam-shadow-agree.ts", chain: "morning", note: "exam_shadow_agree（#2184・nightResultsMorningSteps の EXAM_SHADOW_AGREE_MORNING_STEP・--write）" },
  { head: "exam_takeuchi", writer: "scripts/audit-exam-takeuchi.ts", chain: "morning", note: "exam_takeuchi:coverage・fresh_days・record_reach（#2225・nightResultsMorningSteps の EXAM_TAKEUCHI_MORNING_STEP・--write）" },
  // 2027-01-02 作業員W1（#1667・一番下に足す・並べ替えない）: quality-chain-health の読み口が第2の竹内の輪の書いたかの印（st2_loop:scored_new・NIGHT_JOBS の名簿に足した行）を読む
  { head: "st2_loop", writer: "scripts/st2-loop.ts", chain: "night", note: "st2_loop:scored_new・miss_linked・thoughts_changed・thought_used_hit（#1667・nightZeroCostSteps・土台の穴を台帳へのすぐ後・--json --write --all-if-empty）" },
  // 2027-01-02 統括役（#2253・一番下に足す・並べ替えない）: quality-chain-health の読み口が出口の数の書いたかの印（exit_chain:off の scope all・01/02 W2 が表の決まりの内の形に・NIGHT_JOBS の名簿に足した行）を読む
  { head: "exit_chain", writer: "scripts/exit-plan.ts", chain: "morning", note: "exit_chain（#2253・nightResultsMorningSteps の EXIT_PLAN_MORNING_STEP・--write）" },
  // 2027-01-02 作業員W1（#2235・一番下に足す・並べ替えない）: quality-chain-health の読み口が見立て係の影の1行（backlog_st2:shadow・NIGHT_JOBS の名簿に足した行）を読む
  { head: "backlog_st2", writer: "scripts/backlog-st2.ts", chain: "night", note: "backlog_st2:shadow（#2235・nightZeroCostSteps・第2の竹内の輪のすぐ後・--queue=ledger --shadow --write --rows=30・台帳には書かない）" },
  // 2027-01-02 統括役（#2304・一番下に足す・並べ替えない）: quality-chain-health の読み口（kb_sit:reach・NIGHT_JOBS の名簿に足した行）と流れの点検の kbReachFacts（kb_sit:%）が読む
  { head: "kb_sit", writer: "scripts/kb-sit-tag.ts", chain: "night", note: "kb_sit:reach・fit・untagged（#2304・nightZeroCostSteps・見立て係の影のすぐ後・--llm --write・札付けが止まった晩も数は書く）" },
];

/** わざと外す頭（訳が要る）。読む所はあるが、書き手が鎖のファイルの外にいる物 */
export const FLOW_READ_EXEMPT: ReadonlyArray<{ head: string; why: string }> = [
  { head: "pillar_rank", why: "書き手は3時間ごとの見回り（統括役のセッションが流す check-improve-flow --ledger／--intake・scripts/lib/pillar-rank-hits-run.ts）＝鎖のファイルの外。止まれば流れの点検 pillar_rank_hits が写しの新しさ（26時間）で赤" },
];

/** 名前で読む物の頭（ファイル → 名前 → 頭）。値は試験が元の定数から確かめる（取り出せる物だけ）。ローカルの変数は元の名を注に書く */
export const FLOW_READ_IDENTS: Readonly<Record<string, Readonly<Record<string, ReadonlyArray<string>>>>> = {
  "scripts/check-improve-flow.ts": {
    // ownerTurnNFacts の OWNER_TURN_MEASURES（scripts/lib/stall-detectors）と brainClockFacts の brainClockMetrics()（app/lib/brain-clocks）
    metrics: ["aix_first_match", "brain", "core", "growth", "owner_model", "reply_match"],
    // forecastHealthFacts の WATCH_FORECAST_METRIC・CONDUCTOR_AIX_METRIC（scripts/lib/forecast-watch-turns）
    metric: ["core", "watch"],
    FOUR_COUNTS_METRIC: ["own"],
    // 2027-01-01 統括役（#2243）: kbReachFacts の KB_REACH_METRIC（app/lib/kb-reach-gap＝core:kb_reach_gap・書き手は朝の self-improve --write）
    KB_REACH_METRIC: ["core"],
    // 2026-12-28 統括役（#1601）: 型の帳面の読み（patternRows）の patternBookMetrics()（scripts/lib/pattern-book の分野の物差し）
    patternBookMetrics: ["backdata", "brain", "condition_link", "core", "forecast", "growth", "own", "reply_match_28d", "tidy", "writer_link"],
  },
  "scripts/lib/exam-matmiss-legs.ts": { metric: ["exam_matmiss"], MATMISS_LEG_METRICS: ["exam_matmiss"] },
  "scripts/lib/pillar-rank-hits-run.ts": { RANK_FRONT_METRIC: ["pillar_rank"], RANK_HITS_METRIC: ["pillar_rank"] },
  // onKeys.map((k) => `brain_dir_loss:by:${k}`)・PROGRESS_METRICS（root_layer:progress・brain_dir_loss:cursor・aix_root:progress）
  "scripts/lib/quality-chain-health.ts": { onKeys: ["brain_dir_loss"], PROGRESS_METRICS: ["aix_root", "brain_dir_loss", "root_layer"] },
  // 費用の線の控え（budget:month_sums）を読む所。流れの点検の import の木の深い所（LLM の呼び出しの線の部品）にある
  "app/lib/llm-budget-route-server.ts": { BUDGET_SNAPSHOT_METRIC: ["budget"] },
  // 2026-12-28 作業員W1（#1964・統括役 12/28 の OK）: 駅の想定の表の読み（STATION_EXPECT_METRIC は app/lib/station-expect の定数・route:station_expect）
  "app/lib/station-expect-server.ts": { STATION_EXPECT_METRIC: ["route"] },
  // 2026-12-28 作業員W1（#2004 ④・統括役 12/28 13時台の OK）: 地図の木の読み（MAP_TREE_METRIC は app/lib/map-tree-key の定数・route:map_tree）
  "app/lib/map-tree-server.ts": { MAP_TREE_METRIC: ["route"] },
};

/** 頭が DB の行から決まる読み（固定の頭でない・訳が要る）。file と名前（.or(名前(…)) などの名前） */
export const FLOW_READ_DYNAMIC: ReadonlyArray<{ file: string; ident: string; why: string }> = [
  { file: "scripts/check-improve-flow.ts", ident: "famFilter", why: "物差しの族の止まり（metricFamilies）: その日に読めた全部の族のうち止まった族だけを .or(famFilter(族)) で遡って読む＝頭は DB の行から決まる。止まった族は流れの点検が自分で赤にする（familyStalls・書き手の場所は writerRunnersOf）" },
  { file: "scripts/lib/close-line.ts", ident: "metrics", why: "2026-12-30 統括役（#2093）線の門: 台帳の行の【線】に書かれた物差しの名前だけを .in(\"metric\", metrics) で14日読む＝頭は台帳の行から決まる。書き手は線に書かれた物差しそれぞれの書き手。行が無い・3日より古い物は「数が出ていない」＝閉じない側に倒れる（close_line_gate が赤にする）" },
];

/** 注の行を除く（行の頭が // ・ /* ・ * の行だけ。行の中の // は文字の中にもあり得るので残す） */
export function dropCommentLines(src: string): string {
  return src.replace(/\r\n/g, "\n").split("\n").filter((l) => !/^\s*(\/\/|\/\*|\*)/.test(l)).join("\n");
}

/** metric の文字から頭（純関数）: "backdata:%" → backdata・"aix\\_flip:%" → aix_flip・"reply_match" → reply_match・"foo*"（.or の like）→ foo・"%"・空 → null */
export function metricHeadOf(lit: string): string | null {
  const s = lit.replace(/\\/g, "");
  const h = (s.includes(":") ? s.slice(0, s.indexOf(":")) : s).replace(/[%*]+$/, "");
  return /^[A-Za-z0-9_]+$/.test(h) ? h : null;
}

/** 引数の終わり（純関数）: 括弧・角括弧・文字の中を数えて、深さ0の「,」か「)」の位置 */
function argEnd(src: string, from: number): number {
  let depth = 0;
  for (let i = from; i < src.length; i++) {
    const c = src[i];
    if (c === '"' || c === "'" || c === "`") { i = quoteEnd(src, i); continue; }
    if (c === "(" || c === "[" || c === "{") depth++;
    else if (c === ")" || c === "]" || c === "}") { if (depth === 0) return i; depth--; }
    else if (c === "," && depth === 0) return i;
  }
  return src.length;
}
/** 文字の終わり（純関数）: 開きの引用符の位置 → 閉じの引用符の位置（\ の後は飛ばす） */
function quoteEnd(src: string, at: number): number {
  const q = src[at];
  for (let i = at + 1; i < src.length; i++) {
    if (src[i] === "\\") { i++; continue; }
    if (src[i] === q) return i;
  }
  return src.length - 1;
}
/** 1つの引数の中の頭と名前（純関数）: 文字 → 頭・テンプレート → ${ の前の頭・[ … ] → 中の文字と ...名前・名前 → 名前（先頭の1語） */
function readArg(arg: string, heads: Set<string>, idents: Set<string>): void {
  const a = arg.trim();
  if (!a) return;
  const c = a[0];
  if (c === '"' || c === "'") { const h = metricHeadOf(a.slice(1, quoteEnd(a, 0))); if (h) heads.add(h); return; }
  if (c === "`") {
    const body = a.slice(1, quoteEnd(a, 0));
    const pre = body.includes("${") ? body.slice(0, body.indexOf("${")) : body;
    const h = pre ? metricHeadOf(pre) : null;
    if (h) heads.add(h); else idents.add("(template)");
    return;
  }
  if (c === "[") {
    const inner = a.slice(1, a.lastIndexOf("]") > 0 ? a.lastIndexOf("]") : a.length);
    let i = 0;
    while (i < inner.length) {
      const e = argEnd(inner, i);
      const part = inner.slice(i, e).trim();
      if (part.startsWith("...")) { const m = /^[A-Za-z_$][\w$]*/.exec(part.slice(3).trim()); if (m) idents.add(m[0]); }
      else if (part) readArg(part, heads, idents);
      i = e + 1;
    }
    return;
  }
  const m = /^[A-Za-z_$][\w$]*/.exec(a);
  if (m) idents.add(m[0]);
}

/** .or(…) の1つの引数（純関数）: 文字・テンプレートの中の metric.eq.X・metric.like.X・metric.ilike.X・metric.in.(X,Y) の頭（metric の無い .or は数えない）・
 *  テンプレートの ${ の頭 → "(template)"・名前や呼び出し → 名前（先頭の1語） */
function readOrArg(arg: string, heads: Set<string>, idents: Set<string>): void {
  const a = arg.trim();
  if (!a) return;
  const c = a[0];
  if (c === '"' || c === "'" || c === "`") {
    const body = a.slice(1, quoteEnd(a, 0));
    const re = /metric\.(?:eq|like|ilike|in)\.(\(([^)]*)\)|[^,)]*)/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(body))) {
      const vals = m[2] !== undefined ? m[2].split(",") : [m[1]];
      for (const v of vals) {
        const x = v.trim().replace(/^"|"$/g, "");
        if (x.startsWith("${")) { idents.add("(template)"); continue; }
        const h = metricHeadOf(x.includes("${") ? x.slice(0, x.indexOf("${")) : x);
        if (h) heads.add(h); else if (x.includes("${")) idents.add("(template)");
      }
    }
    return;
  }
  const m = /^[A-Za-z_$][\w$]*/.exec(a);
  if (m) idents.add(m[0]);
}

/** 読みの印（純関数）: src（注の行は除く）の .eq/.like/.ilike/.in("metric", …) と .or(…) から、文字の頭と名前で読む物 */
export function metricReadsOf(src: string): { heads: string[]; idents: string[] } {
  const s = dropCommentLines(src);
  const heads = new Set<string>(), idents = new Set<string>();
  const re = /\.(?:eq|like|ilike|in)\(\s*["']metric["']\s*,/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) {
    const from = m.index + m[0].length;
    readArg(s.slice(from, argEnd(s, from)), heads, idents);
  }
  const reOr = /\.or\(/g;
  while ((m = reOr.exec(s))) {
    const from = m.index + m[0].length;
    readOrArg(s.slice(from, argEnd(s, from)), heads, idents);
  }
  return { heads: [...heads].sort(), idents: [...idents].sort() };
}

/** 鎖の中身（試験が本物のファイルと関数から作る・純関数に渡す） */
export type ChainSources = {
  night: ReadonlyArray<string>; // 晩の費用0の仕事 nightZeroCostSteps(…, { env: {} }) の台本の名（args[0]・既定の env＝止めの env が無い時に流れる物）
  morning: ReadonlyArray<string>; // 朝の回 nightResultsMorningArgs(…)[0] と nightResultsMorningSteps() の台本の名
  conductor: string; // scripts/exam-conductor.ts の中身
  selfImprove: string; // scripts/self-improve.ts の中身
  cronRoutes: ReadonlyArray<{ route: string; src: string }>; // vercel.json の crons の route（app/api/cron/<名>/route.ts）とその中身
  nightJobRes: ReadonlyArray<RegExp>; // quality-chain-health の NIGHT_JOBS の re
  dailyTask?: string; // 2026-12-28 統括役（#1601）: 毎朝 7:30 の Windows の予定（\sumora\self-improve）が流す scripts/ops/daily-self-improve.ps1 の中身
};

/** 書き手がその鎖にいるか（純関数）。晩と朝は関数の戻りの台本の名で正確に（注の行・定義しただけの定数・文字の組み立ては戻りに出た物だけ数える）。
 *  係・毎朝の1枚・cron は中身の文字（注の行は除く） */
export function writerInChain(w: FlowReadWriter, c: ChainSources): boolean {
  const q = `"${w.writer}"`;
  switch (w.chain) {
    case "night": return c.night.includes(w.writer);
    case "morning": return c.morning.includes(w.writer);
    case "conductor": return w.writer === "scripts/exam-conductor.ts" || dropCommentLines(c.conductor).includes(q);
    case "self_improve": {
      if (w.writer === "scripts/self-improve.ts") return true;
      const si = dropCommentLines(c.selfImprove);
      const rel = w.writer.startsWith("scripts/") && !w.writer.slice(8).includes("/") ? `"./${w.writer.slice(8).replace(/\.ts$/, "")}"` : null;
      return si.includes(q) || (!!rel && si.includes(rel));
    }
    case "cron": {
      if (c.cronRoutes.some((r) => r.route === w.writer)) return true;
      const mod = w.writer.replace(/\.tsx?$/, "");
      return mod.startsWith("app/lib/") && c.cronRoutes.some((r) => dropCommentLines(r.src).includes(`"@/${mod}"`));
    }
    case "night_jobs": return !!w.sample && (w.sample === w.head || w.sample.startsWith(`${w.head}:`)) && c.nightJobRes.some((re) => re.test(w.sample as string));
    // 2026-12-28 統括役（#1601・tidy:* の書き手）: 毎朝の予定の ps1 は台本の行の語で見る（# の注の行は除く・語が同じ時だけ＝似た名の台本はいない）
    case "daily_task": return (c.dailyTask ?? "").replace(/\r\n/g, "\n").split("\n").filter((l) => !/^\s*#/.test(l)).some((l) => l.split(/\s+/).includes(w.writer));
    default: return false;
  }
}

export type FlowRead = { file: string; heads: ReadonlyArray<string>; idents: ReadonlyArray<string> };
export type FlowReadGapKind = "no_writer" | "not_in_chain" | "exempt_no_why" | "unknown_ident" | "unread_entry";
export type FlowReadGap = { head: string; kind: FlowReadGapKind; why: string };

/** 流れの点検が読む頭の書き手の穴（純関数）。空＝読む頭はどれも、鎖にいる書き手か訳つきの外しがある */
export function flowReadWriterGaps(i: {
  reads: ReadonlyArray<FlowRead>;
  chains: ChainSources;
  writers?: ReadonlyArray<FlowReadWriter>;
  exempt?: ReadonlyArray<{ head: string; why: string }>;
  idents?: Readonly<Record<string, Readonly<Record<string, ReadonlyArray<string>>>>>;
  dynamic?: ReadonlyArray<{ file: string; ident: string; why: string }>;
}): FlowReadGap[] {
  const writers = i.writers ?? FLOW_READ_WRITERS, exempt = i.exempt ?? FLOW_READ_EXEMPT, identMap = i.idents ?? FLOW_READ_IDENTS, dynamic = i.dynamic ?? FLOW_READ_DYNAMIC;
  const gaps: FlowReadGap[] = [];
  const heads = new Set<string>();
  const dynSeen = new Set<string>();
  for (const r of i.reads) {
    for (const h of r.heads) heads.add(h);
    for (const id of r.idents) {
      const dyn = dynamic.find((d) => d.file === r.file && d.ident === id);
      if (dyn) { dynSeen.add(`${r.file}#${id}`); continue; }
      const hs = identMap[r.file]?.[id];
      if (!hs || !hs.length) gaps.push({ head: `${r.file}#${id}`, kind: "unknown_ident", why: `${r.file} が名前 ${id} で quality_daily を読む。その頭を名前の表（FLOW_READ_IDENTS）か、頭が DB の行から決まるなら訳つきで FLOW_READ_DYNAMIC に足す` });
      else for (const h of hs) heads.add(h);
    }
  }
  for (const d of dynamic) {
    if (!d.why.trim()) gaps.push({ head: `${d.file}#${d.ident}`, kind: "exempt_no_why", why: `${d.file} の ${d.ident} を頭の決まらない読みとして外す訳が空` });
    if (!dynSeen.has(`${d.file}#${d.ident}`)) gaps.push({ head: `${d.file}#${d.ident}`, kind: "unread_entry", why: `${d.file} はもう ${d.ident} で読んでいない＝FLOW_READ_DYNAMIC から外す（正本を1つに保つ）` });
  }
  for (const e of exempt) if (!e.why.trim()) gaps.push({ head: e.head, kind: "exempt_no_why", why: `${e.head}:* を外す訳が空` });
  const exemptHeads = new Set(exempt.map((e) => e.head));
  for (const h of [...heads].sort()) {
    if (exemptHeads.has(h)) continue;
    const ws = writers.filter((w) => w.head === h);
    if (!ws.length) { gaps.push({ head: h, kind: "no_writer", why: `流れの点検が ${h}:* を読むのに、書き手の名簿（FLOW_READ_WRITERS）にも訳つきの外しにも無い＝誰が毎日書くか分からない` }); continue; }
    for (const w of ws) if (!writerInChain(w, i.chains)) gaps.push({ head: h, kind: "not_in_chain", why: `${h}:* の書き手 ${w.writer} が ${w.chain} の鎖にいない＝流れの点検は読むのに誰も毎日書かない` });
  }
  const seen = new Set<string>();
  for (const x of [...writers.map((w) => w.head), ...exempt.map((e) => e.head)]) {
    if (heads.has(x) || seen.has(x)) continue;
    seen.add(x);
    gaps.push({ head: x, kind: "unread_entry", why: `${x}:* は名簿にあるのに、流れの点検はもう読んでいない＝名簿から外す（正本を1つに保つ）` });
  }
  return gaps;
}
