// scripts/lib/backlog-queues.ts — 待ち行列の正本の名簿（放置の地図の土台）と、数え・判定・第2の竹内の確かさで動ける範囲（台帳 #2233 S0・LLM 0・DB 0・純関数）
//
// 2027-01-01 統括役（竹内さん 01/01 19〜20時台・そのまま）:
//   「これちゃんと土台作っていって強化していくように仕組みとしてちゃんとこだわって細部まで」（KB 2fc83c3a）
//   「第2の竹内とも協力してやっていくようにちゃんと仕組みとして土台強化しておいて。」（KB 09fb006e）
//   「もっとちゃんとさ、質を高くすることめがけて土台強化していくように／自律的に質上がるようにちゃんと強化できるのが理想／ちゃんと返信も自律して強化されえるように」（KB 77a90990）
//   20時前「他の部分もちょっと調査して…未着手のまま放置してるところは。ちゃんと本番して反映するまでやるようにお願い」（KB c649d8df）
// 本番の DB の実物（01/01 19時台）:
//   AIX の提案 pending 281（7日で入った 15・閉じた 0）／弱い所の表 open 263・in_progress 51（7日で閉じた 0）／
//   竹内さんの指摘 受けたまま 125・checked 839・閉じた物は全部で 2（closed_at を書くコードが無い）／竹内さんへの問い open 1（7日で答え 81＝回っている）／
//   第2の竹内の考え 46本が全部仮説・採点 0（last_scored_at が全部空）。点検の行は行列ごとにばらばらの形で、どこが溜まるかを一枚で見る所が無かった
// 理解の書面（絶対ルール 8）:
//   ① 形: 行列ごとの鎖（入る→持ち主→進める→閉じる）＋閉じ方の分かれ道3つ（本番に反映して閉じる／理由つきでやめる／束ねて置き換える）＋
//      全部の行列が1枚の地図に合流する（毎朝の繰り返し）
//   ② 前提: 入口＝行を作る道具（自動が多い）。出口＝閉じた・やめた。例外: 竹内さんの頼みは作業員も統括役も閉じない（e5927f92）／
//      消す物（枝・P0）は竹内さんだけ／他人の持ち分（Cursor の枝・拡張）に触らない／最初の週（7日前の数が無い）は流入と流出だけで見る
//   ③ 入れ物: 点検の行1本＝1行列の「0かどうか」では、作る速さと閉じる速さ・やめる道・第2の竹内の役目を表せない→先に名簿（この表）を作り、
//      数は quality_daily の backlog:<行列>（value＝止まった数・n＝開いた数・detail＝7日の数）に毎朝書く（self-improve の夜の回）
//   ④ 言い直し: 見つけたのに放置されている所を全部の行列で同じ物差しにして、閉じる側を第2の竹内の見立てと一緒に回し、
//      質（竹内さんとの一致）への効き目の順に本番まで届ける。一度作って終わりでなく、毎朝数えて弱い所を強め続ける
// 名簿に行列を足す時: registryProblems が、やめる道（実在する道具か、道を作る台帳の行）・持ち主・見張り・第2の竹内の役目・質へのつながりの無い行を止める（試験）

const D = 86_400_000;
const JST = 9 * 3_600_000;
export const BACKLOG_WINDOW_DAYS = 7;
/** 夜の数がこの日数より古い行列は「数えが止まっている」 */
export const BACKLOG_STALE_DAYS = 2;
/** 作る＞閉じるがこの日数続いた行列は赤（1日だけの山は待つ） */
export const BACKLOG_OVERRUN_RED = 2;
export const BACKLOG_METRIC_HEAD = "backlog";
export const BACKLOG_SOURCE = "scripts/self-improve.ts（放置の地図・#2233）";

export type QueueKind = "rows" | "series" | "git";
/** 第2の竹内の見立ての確かさ（takeuchi_predictions の confidence の 高／中／低 に写す） */
export type St2Certainty = "分かる" | "仮説" | "分からない";
export type CloseAction = "keep" | "bundle" | "drop" | "ask";
/** act＝統括役が動く（証拠の id を行に書く）／reversible_only＝戻せる手だけ（順番・束ねるの親付け）／ask_batch＝週1のまとめた選択式（#2227）／owner_confirm＝竹内さんの確認 */
export type CloseAuthority = "act" | "reversible_only" | "ask_batch" | "owner_confirm";
export type St2Source = "kb" | "thoughts_work" | "records" | "oq_track" | "ledger";

export type DropPath = {
  /** やめる・閉じる道具（リポジトリの中の実在するファイル）。道が無い時は null にして gapItem（道を作る台帳の行）を書く */
  tool: string | null;
  /** 使い方（やめる時に必ず書く物＝理由と置き換え先） */
  how: string;
  gapItem?: number;
};
export type St2Role = {
  /** 第2の竹内が1件ごとに見立てる事 */
  judges: string;
  reads: ReadonlyArray<St2Source>;
  /** 第2の竹内の「分かる」で統括役が動いてよい行動（ここに無い行動は竹内さんにまとめて聞く） */
  actOn: ReadonlyArray<Exclude<CloseAction, "ask">>;
};
export type QualityLink = {
  /** 閉じると動く質の物差し（quality_daily の名の頭など） */
  metric: string;
  /** 閉じる順（効き目の順）の決め方 */
  order: string;
};
export type BacklogQueue = {
  id: string;
  label: string;
  kind: QueueKind;
  /** 表の名・物差しの名・git */
  source: string;
  openStates?: ReadonlyArray<string>;
  /** 本番に反映して閉じた */
  reflectStates?: ReadonlyArray<string>;
  /** 理由つきでやめた */
  dropStates?: ReadonlyArray<string>;
  /** 待ち（竹内さん待ち・詰まった）＝止まりに数えない */
  waitStates?: ReadonlyArray<string>;
  /** 最後に動いてからこの日数を越えた開いた物が「止まった」 */
  stalledDays: number;
  owner: string;
  /** 本番まで持っていく道 */
  reflectPath: string;
  drop: DropPath;
  st2: St2Role;
  quality: QualityLink;
  /** 見張る点検の行（improve-flow-bottlenecks の id・backlog_map は全部の行列を見る） */
  watchers: ReadonlyArray<string>;
  /** この行列を本番まで持っていく台帳の行 */
  ledgerItem: number;
  /** series の時に読む物差し（quality_daily の metric） */
  metric?: string;
};

/** 道を作る台帳の行（01/01 20時に #2233 の子として作った） */
export const BACKLOG_GAP_ITEMS = { pointers: 2237, aix: 2238, weak: 2239, st2Thoughts: 1624 } as const;

/**
 * 正本の名簿。並び＝質への効き目の順（返信と AIX の一致に近い行列が先）。朝の1枚と赤の訳もこの順に出す。
 * 足す・変える時は scripts/lib/__tests__/backlog-queues.test.ts の名簿の点検（registryProblems）を通す
 */
export const BACKLOG_QUEUES: ReadonlyArray<BacklogQueue> = [
  {
    // 2027-01-01 20時台 統括役（竹内さん「試験のところでちゃんとできてないとか、ちゃんと本番まで反映されてないと見つかったら、ちゃんとそれ反映されるように必ずできるように」・KB b034e57b）:
    //   状態の組は night-results の断りの理由（AUTO_ON_CODES・試験で一致を確かめる）＋ no_row（スイッチの台帳の行が無い）。理由ごとの次の手は scripts/lib/exam-not-reflected.ts の REFUSAL_NEXT
    id: "exam_not_reflected", label: "試験で良い・直ったと分かったのに本番に出ていない物（自動の段上げの断り）", kind: "rows",
    source: "quality_daily auto_stage_refusals（detail.names・14日）・rollout_overrides・work_items.switch_name",
    openStates: ["ok", "not_staged", "bundle_only", "no_deepseek", "worse", "guard_worse", "no_ok", "no_effect", "guard_unseen", "no_claude", "claude_bundle_only", "claude_not_ok", "duty", "no_row"],
    reflectStates: ["on"], dropStates: ["dropped"], waitStates: ["pending", "aix"],
    stalledDays: 3, owner: "理由ごと（REFUSAL_NEXT の who）",
    reflectPath: "理由ごとの次の手（REFUSAL_NEXT）→次の朝の同じ判定でそろう→自動の段上げ（audit-night-results --apply）→本番の数（auto-forecast・forecastCheck）",
    drop: { tool: "scripts/work-items.ts", how: "要らないスイッチ→台帳の行を dropped（訳・置き換え先）にしてコードを外す" },
    st2: { judges: "悪化・効き無しで断られた物を直すかやめるか（狙った外れの根と合っているか）", reads: ["kb", "records", "ledger"], actOn: ["keep"] },
    quality: { metric: "watch:match_7d・reply_match_28d", order: "効いた問題の多い順（night-results の effect）＝本番に出せば一番上がる物から" },
    watchers: ["backlog_map", "switch_effect_loop"], ledgerItem: 2236,
  },
  {
    id: "ledger", label: "台帳の行（作業員の列）", kind: "rows", source: "work_items",
    openStates: ["todo", "building", "built_off", "testing", "passed", "on"], reflectStates: ["done"], dropStates: ["dropped"], waitStates: ["waiting_owner", "blocked"],
    stalledDays: 14, owner: "各行の持ち主（一番多いのは統括役）",
    reflectPath: "直す→試験→段上げ→本番の数（measured_after）→ done（closed_without_measure・close_line_gate が数の無い閉じを止める）",
    drop: { tool: "scripts/work-items.ts", how: "--stage=<id> dropped --blocker=\"やめる訳・置き換え先 #id／KB\"（訳の無い dropped は stall-detectors が赤・竹内さんの頼みは waiting_owner にして聞く）" },
    st2: { judges: "残す（柱の順）／束ねる（同じ根の開いた #id）／やめる（上書きした決め・済んだ行）", reads: ["kb", "thoughts_work", "records", "oq_track", "ledger"], actOn: ["keep", "bundle", "drop"] },
    quality: { metric: "reply_match_28d・core:conductor_aix", order: "pillar-rank の点（第2の竹内の仕事の重み＋決めの重さ）＋その行の根が説明する竹内さんとの一致の外れの件数（text_root・fact_root・realmiss）" },
    watchers: ["ledger_flow_balance", "untouched_todo", "abandoned_work_items", "closed_without_measure"], ledgerItem: 2233,
  },
  {
    // core:off_backlog の正本は scripts/lib/term-sources.ts（毎朝の off 残りの数。ここは待ち行列の名簿の札・2027-01-02 #2252）
    id: "off_backlog", label: "作ったまま off のスイッチ", kind: "series", source: "quality_daily core:off_backlog", metric: "core:off_backlog",
    stalledDays: 7, owner: "統括役",
    reflectPath: "効き目の順に1本ずつの試験→悪化0・効きあり・最後の確かめで自動の段上げ（audit-night-results --apply）→本番の数（auto-forecast・forecastCheck）",
    drop: { tool: "scripts/off-backlog.ts", how: "要らない→台帳の行を dropped（訳）にしてコードを外す／わざと止める→段の表（rollout_overrides）に off の行と理由" },
    st2: { judges: "竹内さんの決めの通りか・どの外れの根に効くか（効き目の順）・要らなくなったか", reads: ["kb", "records", "ledger"], actOn: ["keep"] },
    quality: { metric: "watch:match_7d・reply_match_28d", order: "そのスイッチが効く外れの根の件数（realmiss の回す外れ・text_root）の多い順" },
    watchers: ["off_backlog_shrinking", "switch_off_orphan", "record_only_off_long"], ledgerItem: 2233,
  },
  {
    id: "aix_suggestions", label: "AIX の提案（AI提案タブ）", kind: "rows", source: "aix_feature_suggestions",
    openStates: ["pending", "approved"], reflectStates: ["implemented", "merged", "adopted"], dropStates: ["dismissed"],
    stalledDays: 14, owner: "統括役（柱6）",
    reflectPath: "竹内さんが採る→柱6 の行で作る→本番で on→ implemented（implementation_notes に訳）",
    drop: { tool: "app/api/aix-feature-suggestions/route.ts", how: "AI提案タブで却下（dismissed_reason に訳）。採る・却下は竹内さん（AIX の改善は提案タブを通す）" },
    st2: { judges: "竹内さんなら採るか（同じ型の採用・却下の前例）・本番に入った物と重なるか（重なれば implemented の案）", reads: ["kb", "records", "oq_track", "ledger"], actOn: ["keep", "bundle"] },
    quality: { metric: "core:conductor_aix・aix_match", order: "提案の証拠の件数（evidence_count）と、AIX の一致の外れの型（aix_root）に当たる順" },
    watchers: ["backlog_map"], ledgerItem: BACKLOG_GAP_ITEMS.aix,
  },
  {
    id: "brain_weaknesses", label: "弱い所の表（brain_weaknesses）", kind: "rows", source: "brain_weaknesses",
    openStates: ["open", "in_progress"], reflectStates: ["fixed"], dropStates: ["wont_fix"],
    stalledDays: 14, owner: "統括役（#1837 ③）",
    reflectPath: "分野ごとの束の行（弱い所の表: <分野>）で直す→本番の数で減った時だけ fixed",
    drop: { tool: "scripts/brain-weaknesses.ts", how: "--set-status <key> wont_fix --ref=\"訳・置き換え先\"（fixed は本番の数で減った時だけ）" },
    st2: { judges: "今も起きているか（last_seen）・同じ根の束に入ったか・竹内さんの決めで要らなくなったか", reads: ["kb", "records", "ledger"], actOn: ["keep", "bundle", "drop"] },
    quality: { metric: "reply_match_28d・core:conductor_aix", order: "出た回数（occurrences）と直近に出た順" },
    watchers: ["weakness_table_linked"], ledgerItem: BACKLOG_GAP_ITEMS.weak,
  },
  {
    id: "owner_pointers", label: "竹内さんの指摘の帳面（owner_pointers）", kind: "rows", source: "owner_pointers",
    openStates: ["received", "checked", "fixing", "exam_passed", "on", "ready"], reflectStates: ["closed"], dropStates: [],
    stalledDays: 14, owner: "統括役",
    reflectPath: "同じ型を全分野で探す（owner-feedback-check）→つないだ台帳の行で直す→行が閉じたら指摘も閉じる",
    drop: { tool: null, how: "閉じる道が無い（closed_at を書くコードが無い・つないだ台帳の行が done／dropped になっても指摘の状態が進まない）→台帳の行の段から進める係を作る", gapItem: BACKLOG_GAP_ITEMS.pointers },
    st2: { judges: "直ったと言えるか（つないだ台帳の行の本番の数）・同じ型の指摘と束ねられるか", reads: ["kb", "records", "ledger"], actOn: ["keep", "bundle"] },
    quality: { metric: "owner_model:question_hit・reply_match_28d", order: "同じ型の指摘の件数の多い順（竹内さんが何度も言った所が先）" },
    watchers: ["owner_pointers_flow"], ledgerItem: BACKLOG_GAP_ITEMS.pointers,
  },
  {
    id: "st2_thoughts", label: "第2の竹内の考えの採点（takeuchi_thoughts）", kind: "rows", source: "takeuchi_thoughts",
    openStates: ["hypothesis"], reflectStates: ["confirmed"], dropStates: ["retired"],
    stalledDays: 14, owner: "作業員W2（#1624）",
    reflectPath: "試験で渡す・渡さないを比べて採点（thought-exam --score --write）＋竹内さんの答えの当たり外れ→竹内さんか統括役が confirmed",
    drop: { tool: "scripts/thought-exam.ts", how: "外れの多い考えは採点の後に退役の案（retired_by）を統括役へ・confirmed は竹内さんか統括役だけ" },
    st2: { judges: "その考えが竹内さんの答えと当たったか（owner_verdict・takeuchi_predictions の verdict）", reads: ["oq_track", "records"], actOn: ["keep"] },
    quality: { metric: "owner_model:question_hit・exam_pdca_st2_thoughts_scored", order: "試験の問題に多くつながる考えの順（takeuchi_thought_problems の in_exam）" },
    watchers: ["exam_pdca_st2_thoughts_scored"], ledgerItem: BACKLOG_GAP_ITEMS.st2Thoughts,
  },
  {
    id: "decision_floating", label: "台帳の行の無い竹内さんの決め", kind: "series", source: "quality_daily core:decision_floating", metric: "core:decision_floating",
    stalledDays: 3, owner: "統括役（#1881）・柱3 の持ち主",
    reflectPath: "柱3 の束の古い順に柱の子の行を作り kb_ids に決めの id→作って本番へ",
    drop: { tool: "scripts/kb-retire.ts", how: "上書き済み→ kb-retire（--by=<新しい決め> --reason）／作る物の無い決まり→札「決まりだけ」（P0 は竹内さんだけ）" },
    st2: { judges: "作る物がある決めか・新しい決めに上書きされたか", reads: ["kb", "records"], actOn: ["keep", "drop"] },
    quality: { metric: "rules_reach（決めが判断に届く）", order: "決めの段（P0→P1）と新しい順" },
    watchers: ["decision_floating"], ledgerItem: 1881,
  },
  {
    id: "owner_questions", label: "竹内さんへの問い（owner_questions）", kind: "rows", source: "owner_questions",
    openStates: ["open"], reflectStates: ["answered"], dropStates: ["obsolete"],
    stalledDays: 7, owner: "統括役",
    reflectPath: "昼に選択式で出す→答えを設計知見・台帳へ→ owner_verdict（第2の竹内の採点に戻る）",
    drop: { tool: "scripts/owner-questions.ts", how: "--obsolete <id> \"<理由＝答えの出た決めの id>\"" },
    st2: { judges: "聞く前の予想（ai_verdict）・今の決まりで答えが出ているか（要らない問い）", reads: ["kb", "records", "oq_track"], actOn: ["keep", "drop"] },
    quality: { metric: "owner_model:question_hit", order: "答えで閉じる台帳の行の多い順" },
    watchers: ["owner_questions_stock", "owner_answer_moves"], ledgerItem: 2233,
  },
  {
    // work_log の正本は app/api/migrate-schema/route.ts（作業の途中経過の表。ここは待ち行列の名簿の札・2027-01-02 #2252）
    id: "work_log", label: "作業の途中経過（work_log）", kind: "rows", source: "work_log",
    openStates: ["started", "progress"], reflectStates: ["done"], dropStates: ["stopped"], waitStates: ["waiting_owner", "blocked"],
    stalledDays: 3, owner: "作業の人（actor）",
    reflectPath: "区切りごとに1行・台帳の行が閉じたら done（work-log-sweep --apply）",
    drop: { tool: "scripts/work-log.ts", how: "--add \"<作業名>\" --status=stopped --summary=\"止める訳・続きの行 #id\"" },
    st2: { judges: "続ける（台帳の行につなぐ）か閉じるか", reads: ["ledger"], actOn: ["keep", "drop"] },
    quality: { metric: "（質の鎖の手の記録・直接は動かない）", order: "台帳の開いた行につながる作業を先に（続きが見えるように）" },
    watchers: ["work_log_unclosed"], ledgerItem: 2233,
  },
  {
    id: "metric_floating", label: "誰も読まない物差し", kind: "series", source: "quality_daily core:metric_floating", metric: "core:metric_floating",
    stalledDays: 3, owner: "統括役（#1608）",
    reflectPath: "読む所（流れの点検・朝の1枚）か開いた台帳の行につなぐ",
    drop: { tool: "scripts/lib/metric-orphans.ts", how: "朝の1枚に出る→ METRIC_ORPHAN_EXEMPT（訳）／要らない→書くのを止める（退いた族に理由と日付）" },
    st2: { judges: "竹内さんの質の線に効く物差しか", reads: ["kb"], actOn: ["keep"] },
    quality: { metric: "（測る手の届き）", order: "質の線（reply_match・AIX の一致）に近い族から" },
    watchers: ["metric_floating"], ledgerItem: 1608,
  },
  {
    id: "branches", label: "中身が main に無い枝", kind: "git", source: "git（origin/main との git cherry）",
    stalledDays: 14, owner: "統括役",
    reflectPath: "要る物は束に入れて main へ（tsc-remote→changed-tests→push→READY）",
    drop: { tool: "scripts/owner-questions.ts", how: "消すのは竹内さんだけ→まとめて選択式で聞く（残す物は訳を1行・Cursor の枝には触らない）" },
    st2: { judges: "中身が別の sha で main に入ったか・今も要るか", reads: ["ledger"], actOn: ["keep"] },
    quality: { metric: "（直しの届き）", order: "台帳の開いた行の commits に出る枝から" },
    watchers: ["backlog_map", "worker_merge_wait"], ledgerItem: 2233,
  },
];

// ───────── 数え（行の形の行列） ─────────

export type QueueItem = {
  createdMs: number;
  /** 閉じた時刻（本番に反映・やめた）。開いている時は null */
  closedMs: number | null;
  closedAs: "reflect" | "drop" | null;
  /** 最後に動いた時刻（無ければ作った時刻で見る） */
  lastMoveMs: number | null;
  /** 待ち（竹内さん待ち・詰まった）＝止まりに数えない */
  waiting?: boolean;
};
export type QueueSnapshot = {
  id: string;
  kind: QueueKind;
  /** 今開いている数（series は物差しの値） */
  open: number;
  /** 止まった数（series は open と同じ） */
  stalled: number;
  /** 昨日までの7日（rows・git だけ。series は null） */
  created: number | null;
  reflected: number | null;
  dropped: number | null;
  /** 昨日から遡って「作った > 閉じた」が続いた日数（rows だけ） */
  overRun: number | null;
  oldestStalledDays: number | null;
  /** 表にあるのに名簿のどの状態の組にも無い状態と件数（表の状態が増えた＝名簿を直す・判定は赤） */
  unknownStates?: Record<string, number>;
};

const jstDay = (ms: number) => new Date(ms + JST).toISOString().slice(0, 10);
const msOf = (s: string | null | undefined) => { const v = s ? Date.parse(s) : NaN; return Number.isFinite(v) ? v : null; };

/** 表ごとの読みをそろえた1行（状態・作った・閉じた・動いた時刻）。表の列の違いは読み手（backlog-map-run.ts）がここへ写す */
export type GenericRow = { state: string; created_at: string | null; closed_at?: string | null; moved_at?: string | null };

/** 名簿の状態の組で、そろえた行を数えの1件にする。作った時刻の無い行は数えない。知らない状態は開いた物として数え、件数を返す */
export function itemsOf(q: Pick<BacklogQueue, "openStates" | "reflectStates" | "dropStates" | "waitStates">, rows: ReadonlyArray<GenericRow>): { items: QueueItem[]; unknownStates: Record<string, number> } {
  const reflect = new Set(q.reflectStates ?? []), drop = new Set(q.dropStates ?? []), wait = new Set(q.waitStates ?? []), open = new Set(q.openStates ?? []);
  const items: QueueItem[] = [];
  const unknownStates: Record<string, number> = {};
  for (const r of rows) {
    const c = msOf(r.created_at);
    if (c == null) continue;
    const st = String(r.state ?? "");
    const closedAs = reflect.has(st) ? "reflect" : drop.has(st) ? "drop" : null;
    if (!closedAs && !wait.has(st) && !open.has(st)) unknownStates[st || "（空）"] = (unknownStates[st || "（空）"] ?? 0) + 1;
    items.push({ createdMs: c, closedMs: closedAs ? (msOf(r.closed_at) ?? msOf(r.moved_at) ?? c) : null, closedAs, lastMoveMs: msOf(r.moved_at), waiting: wait.has(st) });
  }
  return { items, unknownStates };
}

export function queueSnapshot(id: string, kind: QueueKind, items: ReadonlyArray<QueueItem>, nowMs: number, stalledDays: number, days = BACKLOG_WINDOW_DAYS): QueueSnapshot {
  const today = jstDay(nowMs);
  const dayList: string[] = [];
  for (let i = days; i >= 1; i--) dayList.push(jstDay(nowMs - i * D));
  const per = new Map(dayList.map((d) => [d, { created: 0, closed: 0 }]));
  let open = 0, stalled = 0, reflected = 0, dropped = 0, oldest: number | null = null;
  for (const it of items) {
    const cd = jstDay(it.createdMs);
    if (cd !== today && per.has(cd)) per.get(cd)!.created++;
    if (it.closedAs && it.closedMs != null) {
      const zd = jstDay(it.closedMs);
      if (zd !== today && per.has(zd)) { per.get(zd)!.closed++; if (it.closedAs === "reflect") reflected++; else dropped++; }
      continue;
    }
    open++;
    if (it.waiting) continue;
    const age = (nowMs - (it.lastMoveMs ?? it.createdMs)) / D;
    if (age > stalledDays) { stalled++; oldest = Math.max(oldest ?? 0, Math.floor(age)); }
  }
  const perDay = dayList.map((d) => per.get(d)!);
  let overRun = 0;
  for (let i = perDay.length - 1; i >= 0; i--) { if (perDay[i].created > perDay[i].closed) overRun++; else break; }
  return { id, kind, open, stalled, created: perDay.reduce((s, x) => s + x.created, 0), reflected, dropped, overRun, oldestStalledDays: oldest };
}

/** series の行列（夜の物差しの最新の値をそのまま止まった数にする） */
export function seriesSnapshot(id: string, value: number): QueueSnapshot {
  return { id, kind: "series", open: value, stalled: value, created: null, reflected: null, dropped: null, overRun: null, oldestStalledDays: null };
}

/** quality_daily に書く行（value＝止まった数・n＝開いた数・detail＝数の全部） */
export function backlogQualityRows(snaps: ReadonlyArray<QueueSnapshot>, day: string): Array<{ day: string; metric: string; scope: string; value: number; n: number; detail: QueueSnapshot }> {
  return snaps.map((s) => ({ day, metric: `${BACKLOG_METRIC_HEAD}:${s.id}`, scope: "all", value: s.stalled, n: s.open, detail: s }));
}

// ───────── 判定（流れの点検 backlog_map） ─────────

export type BacklogDay = { day: string; snap: QueueSnapshot };
export type BacklogBad = { id: string; label: string; why: string; ledgerItem: number };
export type BacklogVerdict = { state: "ok" | "bad" | "unknown"; why: string; bad: BacklogBad[] };

/**
 * latest＝行列ごとの一番新しい日の数、weekAgo＝その7日前（±1日）の数（無ければ最初の週＝流入と流出だけで見る）。
 * 赤: ①やめる道が無い ②数えが止まっている・無い ③作る＞閉じるが BACKLOG_OVERRUN_RED 日続き7日で閉じた＜入った ④止まりが7日前から減っていない（0 を除く）
 */
export function backlogMapVerdict(queues: ReadonlyArray<BacklogQueue>, latest: ReadonlyMap<string, BacklogDay>, weekAgo: ReadonlyMap<string, QueueSnapshot>, nowMs: number): BacklogVerdict {
  if (!latest.size) return { state: "unknown", why: "放置の地図の数（quality_daily backlog:*）がまだ無い（朝の self-improve の夜の回が書く）", bad: [] };
  const bad: BacklogBad[] = [];
  const okParts: string[] = [];
  for (const q of queues) {
    const whys: string[] = [];
    if (!q.drop.tool) whys.push(`やめる・閉じる道が無い（#${q.drop.gapItem ?? "?"} で作る）`);
    const l = latest.get(q.id);
    if (!l) whys.push("数が無い");
    else {
      const age = (nowMs - Date.parse(`${l.day}T00:00:00+09:00`)) / D;
      if (age > BACKLOG_STALE_DAYS) whys.push(`数えが ${l.day} から止まっている`);
      const s = l.snap, w = weekAgo.get(q.id);
      const unk = Object.entries(s.unknownStates ?? {});
      if (unk.length) whys.push(`名簿に無い状態 ${unk.map(([k, n]) => `${k} ${n}`).join("・")}（scripts/lib/backlog-queues.ts の状態の組に足す）`);
      if (s.created != null && s.reflected != null && s.dropped != null && s.overRun != null) {
        const closed = s.reflected + s.dropped;
        if (s.created > closed && s.overRun >= BACKLOG_OVERRUN_RED) whys.push(`7日で入った ${s.created}・閉じた ${closed}（反映 ${s.reflected}・やめた ${s.dropped}）・作る＞閉じるが ${s.overRun}日`);
      }
      if (w && s.stalled > 0 && s.stalled >= w.stalled) whys.push(`止まり ${w.stalled}→${s.stalled}（7日で減っていない${s.oldestStalledDays != null ? `・一番古い ${s.oldestStalledDays}日` : ""}）`);
      if (!whys.length) okParts.push(`${q.label} 止まり ${s.stalled}${w ? `（7日前 ${w.stalled}）` : ""}`);
    }
    if (whys.length) bad.push({ id: q.id, label: q.label, why: whys.join("・"), ledgerItem: q.ledgerItem });
  }
  if (!bad.length) return { state: "ok", why: `どの行列も閉じる速さが追いつき止まりが減っている（${okParts.slice(0, 4).join("・")}）`, bad };
  return { state: "bad", why: `放置が溜まる行列 ${bad.length}/${queues.length}（効き目の順: ${bad.slice(0, 5).map((b) => `${b.label}＝${b.why}→#${b.ledgerItem}`).join("／")}）`, bad };
}

/** quality_daily の backlog:* の行（新しい日から）を、行列ごとの一番新しい日の数と、その 6〜8日前で一番7日に近い日の数に分ける（純関数）。detail の形が崩れた行は数えない */
export function backlogDaysOf(rows: ReadonlyArray<{ day: string; metric: string; detail: unknown }>): { latest: Map<string, BacklogDay>; weekAgo: Map<string, QueueSnapshot> } {
  const byId = new Map<string, BacklogDay[]>();
  const head = `${BACKLOG_METRIC_HEAD}:`;
  for (const r of rows) {
    if (!r.metric.startsWith(head)) continue;
    const d = r.detail as Partial<QueueSnapshot> | null;
    if (!d || typeof d !== "object" || typeof d.open !== "number" || typeof d.stalled !== "number") continue;
    const id = r.metric.slice(head.length);
    const snap: QueueSnapshot = { id, kind: (d.kind as QueueKind) ?? "rows", open: d.open, stalled: d.stalled, created: d.created ?? null, reflected: d.reflected ?? null, dropped: d.dropped ?? null, overRun: d.overRun ?? null, oldestStalledDays: d.oldestStalledDays ?? null, ...(d.unknownStates ? { unknownStates: d.unknownStates } : {}) };
    const xs = byId.get(id) ?? [];
    xs.push({ day: r.day, snap });
    byId.set(id, xs);
  }
  const latest = new Map<string, BacklogDay>(), weekAgo = new Map<string, QueueSnapshot>();
  for (const [id, xs] of byId) {
    xs.sort((a, b) => b.day.localeCompare(a.day));
    latest.set(id, xs[0]);
    const base = Date.parse(`${xs[0].day}T00:00:00Z`);
    const near = xs.map((x) => ({ x, gap: Math.round((base - Date.parse(`${x.day}T00:00:00Z`)) / D) })).filter((y) => y.gap >= 6 && y.gap <= 8).sort((a, b) => Math.abs(a.gap - 7) - Math.abs(b.gap - 7))[0];
    if (near) weekAgo.set(id, near.x.snap);
  }
  return { latest, weekAgo };
}

/** 朝の1枚の行（効き目の順＝名簿の順） */
export function backlogMapLines(queues: ReadonlyArray<BacklogQueue>, snaps: ReadonlyArray<QueueSnapshot>): string[] {
  const by = new Map(snaps.map((s) => [s.id, s]));
  const out = ["### 放置の地図（#2233・効き目の順・止まり／開いた・7日で入った→反映＋やめた）"];
  for (const q of queues) {
    const s = by.get(q.id);
    if (!s) { out.push(`- ${q.label}: 読めない（数えない）`); continue; }
    const flow = s.created != null ? `・7日 入った ${s.created}→反映 ${s.reflected}＋やめた ${s.dropped}${s.overRun ? `（作る＞閉じる ${s.overRun}日）` : ""}` : "";
    out.push(`- ${q.label}: 止まり ${s.stalled}／開いた ${s.open}${flow}${q.drop.tool ? "" : `・🔴 やめる道なし→#${q.drop.gapItem ?? "?"}`}`);
  }
  return out;
}

// ───────── 第2の竹内と動ける範囲 ─────────

export type St2Evidence = {
  /** 決定論で確かめた証拠（上書きした決めの退役のつながり・同じ switch_name の重なり・同じ kb の行）＝竹内さんの決めが直接当たる */
  direct?: boolean;
  /** 当たった竹内さんの決め（段） */
  decisionPriority?: number | null;
  /** 同じ話題の問いの当たり外れ（owner_verdict・takeuchi_predictions の verdict） */
  track?: { hit: number; miss: number } | null;
  /** 当たった働き方の考え（takeuchi_thoughts） */
  thoughts?: ReadonlyArray<{ status: string; hit_n?: number | null; miss_n?: number | null }>;
};
/** 前例の当たりがこの数以上で、当たりの割合が ST2_SURE_RATE 以上なら「分かる」 */
export const ST2_SURE_MIN_N = 8;
export const ST2_SURE_RATE = 0.8;

export function st2CertaintyOf(e: St2Evidence): St2Certainty {
  if (e.direct && e.decisionPriority != null && e.decisionPriority <= 1) return "分かる";
  const t = e.track;
  if (t && t.hit + t.miss >= ST2_SURE_MIN_N && t.hit / (t.hit + t.miss) >= ST2_SURE_RATE) return "分かる";
  const sureThought = (e.thoughts ?? []).some((x) => { const h = x.hit_n ?? 0, m = x.miss_n ?? 0; return x.status === "confirmed" && h + m >= ST2_SURE_MIN_N && h / (h + m) >= ST2_SURE_RATE; });
  if (sureThought) return "分かる";
  if (e.direct || e.decisionPriority != null || (t && t.hit + t.miss > 0) || (e.thoughts ?? []).length) return "仮説";
  return "分からない";
}

export function st2ConfidenceOf(c: St2Certainty): "高" | "中" | "低" {
  return c === "分かる" ? "高" : c === "仮説" ? "中" : "低";
}

/**
 * 統括役が動ける範囲（KB 09fb006e）。竹内さんの頼み・消す物はいつも竹内さんの確認。
 * 分からない・聞く→週1のまとめた選択式／仮説→戻せる手（残す・束ねる）だけ・やめるは選択式／分かる→名簿の actOn の中だけ統括役が動く
 */
export function closeAuthority(q: Pick<BacklogQueue, "st2">, o: { action: CloseAction; certainty: St2Certainty; ownerRequest: boolean; deletes?: boolean }): CloseAuthority {
  if (o.ownerRequest || o.deletes) return "owner_confirm";
  if (o.action === "ask" || o.certainty === "分からない") return "ask_batch";
  if (!q.st2.actOn.includes(o.action)) return "ask_batch";
  if (o.certainty === "仮説") return o.action === "drop" ? "ask_batch" : "reversible_only";
  return "act";
}

/** 任せた（act）物の抜き取り: every 件に1件を週1の選択式に混ぜて、第2の竹内の見立てが竹内さんと合っていたかを確かめる（決定論・id の並びで選ぶ） */
export function auditSampleOf(actedIds: ReadonlyArray<number>, every = 5): number[] {
  const xs = [...actedIds].sort((a, b) => a - b);
  if (!xs.length) return [];
  const out = xs.filter((_, i) => i % every === 0);
  return out.length ? out : [xs[0]];
}

// ───────── 名簿の点検（足す時に止める） ─────────

export function registryProblems(queues: ReadonlyArray<BacklogQueue>, ctx: { exists: (path: string) => boolean; watcherIds: ReadonlySet<string> }): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const q of queues) {
    const at = `行列 ${q.id}`;
    if (!/^[a-z][a-z0-9_]*$/.test(q.id)) out.push(`${at}: id は英小文字と _ だけ（quality_daily の名に入る）`);
    if (seen.has(q.id)) out.push(`${at}: id が重なる`);
    seen.add(q.id);
    if (!q.label.trim() || !q.owner.trim() || !q.reflectPath.trim()) out.push(`${at}: 名・持ち主・本番までの道のどれかが空`);
    if (!Number.isInteger(q.ledgerItem) || q.ledgerItem <= 0) out.push(`${at}: 本番まで持っていく台帳の行が無い`);
    if (q.drop.tool) { if (!ctx.exists(q.drop.tool)) out.push(`${at}: やめる道具 ${q.drop.tool} がリポジトリに無い`); }
    else if (!q.drop.gapItem || q.drop.gapItem <= 0) out.push(`${at}: やめる道が無いのに、道を作る台帳の行（gapItem）も無い`);
    if (!q.drop.how.trim()) out.push(`${at}: やめる時に書く物（how）が空`);
    if (!q.watchers.length) out.push(`${at}: 見張る点検の行が無い`);
    for (const w of q.watchers) if (w !== "backlog_map" && !ctx.watcherIds.has(w)) out.push(`${at}: 見張り ${w} が流れの点検の行に無い`);
    if (!q.st2.judges.trim() || !q.st2.reads.length) out.push(`${at}: 第2の竹内の役目（見立てる事・引く材料）が空`);
    if (!q.quality.metric.trim() || !q.quality.order.trim()) out.push(`${at}: 質へのつながり（物差し・効き目の順）が空`);
    if (q.kind === "rows") {
      if (!q.openStates?.length || !q.reflectStates?.length) out.push(`${at}: 行の形なのに開いた・閉じた状態が無い`);
      const all = [...(q.openStates ?? []), ...(q.reflectStates ?? []), ...(q.dropStates ?? []), ...(q.waitStates ?? [])];
      if (new Set(all).size !== all.length) out.push(`${at}: 状態が2つの組に重なる`);
    }
    if (q.kind === "series" && !q.metric) out.push(`${at}: 物差しの形なのに読む物差しの名が無い`);
  }
  return out;
}
