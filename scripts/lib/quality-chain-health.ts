// scripts/lib/quality-chain-health.ts — 質の仕組みが静かに止まっていないかの点検（毎朝の self-improve の一番上・読むだけ・費用0）
//
// 2026-12-10 作業員D（統括役の頼み・竹内さん 12/10 夕「仕組みちゃんとして強化していくようにする」）:
//   ① 昨夜、各台本が quality_daily に行を書いたか（root-cause-diff＝F・brain-dir-loss＝D・AIX のボタン比べ＝D・fc-health）。書いていなければ赤
//   ② 遡りの印が前の晩より進んだか（root_layer:progress・brain_dir_loss:cursor・aix_root:progress）。済み（done）は進まなくてよい
//   ③ 上位の型が台帳「材料に下げる: <鍵>」「AIX の根本: <鍵>」の行になったか・その行の段（案→試験→段上げ→直った）。7日動いていない行は赤
//   ④ 直した型（段が on／done）の件数が段上げの後に減ったか（効き目）。7日たって減っていなければ「効いていない直し」で赤
//   晩の鍵（nightKeyOf と同じ・JST の日付を12時で切る）。朝に読む「昨夜」は nightKeyOf(今−12時間)。
// 2026-12-25 作業員W1（台帳 #1719・統括役 12/25 08:05「作ったまま止まる形」KB b8320f9a）:
//   D の晩の台本は5本とも晩の予定に無く、12/10 から1行も書いていなかった（①の赤は 12/11 から出ていたが、朝の報告が 12/14〜22 に走らず・走った朝も直す人がいなかった）。
//   台本は晩の費用0の仕事に入れた（scripts/lib/exam-night-jobs.ts qualityChainNightSteps）。ここで足した物:
//   ・① に同じ型の残り2本（AIX の文が弱いボタン aix_text_weak・下書きの頭のかしこまり opener）
//   ・読みの切れの直し: root_layer は1晩 58行あり .limit(50) で昨夜の行が落ちうる／brain_dir_loss・aix_root は .limit(3000/4000) でも 1,000行で切れる／
//     印の3つを .limit(12) で取ると、毎晩書く F の印だけで埋まり止まった D の印が「印なし」に見える＝全部 fetchAllRowsResult で頁を読む（③④は value だけ使う＝detail は印の行だけ読む）
//   ・③ の台帳の受け持ち: W 行（W14）の行は往復の型つきの鍵（W14:CR_ANY）も受け持つ（12/24 に W01〜W32 の行がある・同じ直しを2行にしない）。台帳の口も同じ決まり（planLedgerAdds）
//   ・赤の種類（items の kind）と、晩ごとの赤の続き（chainRedStreak）＝流れの点検の2行（晩の数え・台帳）が「3晩続いたら赤」で読む（台帳に1行・同じ題は1行は flow-ledger-sync）
import { fetchAllRowsResult } from "./fetch-all-rows";
export type QRow = { day: string; metric: string; scope: string; value: number | null; n: number | null; detail: Record<string, unknown> | null };
export type LedRow = { id: number; title: string; stage: string; updated_at: string | null; created_at: string | null };
export type LedEvent = { item_id: number; at: string; to_stage: string | null };

export const nightKeyOf = (ms: number) => new Date(ms + 9 * 3_600_000 - 12 * 3_600_000).toISOString().slice(0, 10);
const addDay = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const H_MS = 3_600_000, D_MS = 86_400_000;

/** 点検する夜の台本（metric の頭）。from＝書くはずの最初の晩（晩の鍵・無ければ前の晩も全部見る）＝足した日より前の晩を「書いていない」と数えない */
// 2027-01-02 作業員W1（台帳 #2252）: NIGHT_JOBS＝毎朝の流れの点検（chainHealth の①）が見る晩の台本の名簿: 台本ごとに quality_daily の metric の頭（re）・持ち主・書くはずの最初の晩（from）を持ち、昨夜（晩の鍵の日か次の日）の行が1本も無い台本を赤（job）にする
export const NIGHT_JOBS: ReadonlyArray<{ name: string; owner: string; re: RegExp; from?: string }> = [
  { name: "root-cause-diff", owner: "F", re: /^root_layer:/ },
  { name: "brain-dir-loss", owner: "D", re: /^brain_dir_loss:/ },
  { name: "AIX のボタン比べ", owner: "D", re: /^aix_match:all$/ },
  { name: "fc-health", owner: "D", re: /^fc_health:/ },
  // 2026-12-25 作業員W1（#1719・同じ型の数え）: 同じ 12/10 の D の晩の台本の残り2本（どちらも 12/10 から止まっていた・aix_text_weak は朝の aix-root-block が読む）
  { name: "AIX の文が弱いボタン", owner: "D", re: /^aix_text_weak:/ },
  { name: "下書きの頭のかしこまり", owner: "D", re: /^opener:/ },
  // 2026-12-25 作業員W1（#1729 A）: 行き過ぎの見張り（scripts/aix-miss-layers.ts --write・朝は aix-root-block が読む・記録だけ）
  { name: "AIX の順番の行き過ぎ", owner: "W1", re: /^aix_flip:/ },
  // 2026-12-27 作業員W1（#1762・統括役 12/27 4時台の OK の条件④「止まったら気づけるよう、見張りの名簿にも入れる」）: 地図を軸の点検の1枚の表
  //   （scripts/audit-map-axis.ts --write・晩の鎖 exam-night-jobs の nightZeroCostSteps）。12/27 の晩から書く＝それより前の晩は数えない（足した朝に7晩の赤が続いて見えない）
  { name: "地図を軸の点検の1枚の表", owner: "W1", re: /^map_axis:holes$/, from: "2026-12-27" },
  // 2026-12-27 統括役（#1880・柱8）: 改善の輪のつなぎ目の表（scripts/audit-loop-joints.ts --write・晩の鎖の地図の表のすぐ後）。12/27 の晩から書く＝それより前の晩は数えない
  { name: "改善の輪のつなぎ目の表", owner: "統括役", re: /^loop:joints$/, from: "2026-12-27" },
  // 2026-12-27 作業員W1（#598・統括役 12/27 7時台「quality-chain-health の名簿と読みにも足す。足さないと毎朝赤になります」）: 同じ env を逆の既定で読む所の数え
  //   （scripts/audit-env-default-reads.ts --overrides --write・晩の鎖の輪のつなぎ目の表のすぐ後）。12/27 の晩から書く＝それより前の晩は数えない
  { name: "同じ env を逆の既定で読む所の数え", owner: "W1", re: /^env_default:mismatch$/, from: "2026-12-27" },
  // 2026-12-27 作業員W1（#1771・柱6）: AIX をデータベースで管理する表（scripts/aix-registry-build.ts --write・朝の鎖 exam-night-jobs の nightResultsMorningSteps）。
  //   朝（4〜9時）に書く＝day は朝の日付（晩の鍵の翌日＝okDays に入る）。12/27 の晩から数える（12/27 05:48 に1回書いた行がある・それより前の晩は数えない）
  { name: "AIX をデータベースで管理する表", owner: "W1", re: /^aix_registry:red$/, from: "2026-12-27" },
  // 2026-12-28 作業員W2（#1960・#1957 ⑥ A1・統括役 12/28 1時台の OK）: バックデータの毎朝の点検（scripts/audit-backdata-daily.ts --write・朝の鎖 exam-night-jobs の
  //   BACKDATA_DAILY_MORNING_STEP）。朝に書く＝day は朝の日付（晩の鍵の翌日＝okDays に入る）。12/28 の晩から数える（合流の次の朝 12/29 が最初・12/28 は手の1回）。
  //   backdata:rows は毎回必ず書く1行（表が空でも 0 で書く）＝書いたかの印に使う
  { name: "バックデータの毎朝の点検", owner: "W2", re: /^backdata:rows$/, from: "2026-12-28" },
  // 2026-12-28 作業員W2（#2002 (a)・統括役 12/28 13時台の OK「晩の json と quality_daily route:map_followup の1行」）: 地図の木の追客の枝（scripts/map-followup-build.ts --write・
  //   晩の鎖 exam-night-jobs の nightZeroCostSteps・W1 の map-tree-build の前）。12/28 の晩の束で入る＝最初に書く晩は 12/28 か 12/29 なので 12/29 の晩から数える（入った晩の次の朝に赤を出さない）
  { name: "地図の木の追客の枝", owner: "W2", re: /^route:map_followup$/, from: "2026-12-29" },
  // 2026-12-29 作業員W1（#1677 ③・統括役 12/29 9時台「両方にしてください」）: 印の置き場の見張り（scripts/audit-switch-mark-places.ts --write・晩の鎖 exam-night-jobs の
  //   nightZeroCostSteps・流れの点検の switch_mark_place の行が読む）。入る晩は統括役の合わせ（係の起動し直し）の後＝早くて 12/29 の晩なので 12/30 の晩から数える
  { name: "印の置き場の見張り", owner: "W1", re: /^switch_mark_place_red$/, from: "2026-12-30" },
  // 2026-12-29 作業員W1（#1964 ②・統括役 12/29 12時台「on の前の2つ…② 流れの点検の晩の名簿（NIGHT_JOBS）」）: 駅の想定の表（scripts/station-expect-build.ts --write・
  //   晩の鎖 exam-night-jobs の nightZeroCostSteps・毎晩1行・STATION_EXPECT_LINE が on の時だけブレインが読む）。12/28 の晩から書いている（DB の 12/28 の行）＝12/28 の晩から数える
  { name: "駅の想定の表", owner: "W1", re: /^route:station_expect$/, from: "2026-12-28" },
  // 2026-12-30 作業員W1（#1889・統括役 12/30「NIGHT_JOBS に足す案は OK・同じ枝で W1 が足す」）: RAG の効きの数（scripts/audit-rag-quality.ts --write・晩の鎖の終わり＝
  //   nightZeroCostSteps の ragQualityNightSteps・毎晩3行 rag:*・scope takeuchi・空きメモリの関所で飛ばした晩は書かない＝ここで赤）。12/30 の晩が初回＝12/30 の晩から数える
  { name: "RAG の効きの数", owner: "W1", re: /^rag:/, from: "2026-12-30" },
  // 2026-12-31 統括役（#2045・#1722 ②）: 返信の外れの最初に切れたつなぎ（scripts/reply-miss-chain.ts --write・晩の鎖 exam-night-jobs の replyMissChainNightSteps・
  //   毎晩20行 root_chain:*・scope takeuchi・朝の切れ目の物差し ③ 統括→ブレイン が root_chain:focus:28d を読む）。書いたかの印は root_chain:all（scope takeuchi・毎回必ず1行）。
  //   12/25 に手で1回書いて止まっていた＝入るのは 12/31 昼の束（係の起動し直し）の後＝12/31 の晩から数える
  { name: "返信の外れの最初に切れたつなぎ", owner: "統括役", re: /^root_chain:all$/, from: "2026-12-31" },
  // 2026-12-31 統括役（#1965 ①・#2081・作業員W2 の気づき 12/31 07時台「NIGHT_JOBS は grasp:substate も grasp:hit も見ていない」）: AIX-META の朝の数え
  //   （scripts/grasp-hit-daily.ts --write --hit・朝の鎖 exam-night-jobs の GRASP_HIT_MORNING_STEP）。朝に書く＝day は朝の日付（晩の鍵の翌日＝okDays に入る）。
  //   grasp:substate は --write の回に毎回必ず書く（scope all・employee・takeuchi）＝書いたかの印。DB の最初の行は 12/31 の朝（晩の鍵 12/30）＝12/30 の晩から数える。
  //   grasp:hit:<欄>（scope takeuchi）は --hit が入る 12/31 昼の束の後＝12/31 の晩から数える（当たりの数えが落ちた朝は grasp:substate だけ書く＝ここで grasp:hit だけ赤）
  { name: "AIX-META の朝の数え（細かい状態の入る率）", owner: "W2", re: /^grasp:substate$/, from: "2026-12-30" },
  { name: "把握の欄ごとの当たり", owner: "W2", re: /^grasp:hit:/, from: "2026-12-31" },
  // 2026-12-31 統括役（#2068・同じ気づきの型＝朝の鎖の2段目の段 MAP_TWO_STEP_MORNING_STEP も名簿に無かった）: 地図の2段の一手の後の2段目の AIX（scripts/map-two-step-daily.ts --write・
  //   朝の鎖の MAP_TWO_STEP_MORNING_STEP・毎回2行 scope takeuchi と all）。入るのは 12/31 昼の束の後＝12/31 の晩から数える
  { name: "地図の2段の一手の後の2段目の AIX", owner: "W2", re: /^map:promise:kept_true:two_step$/, from: "2026-12-31" },
  // 2027-01-01 作業員W2（#2225・#2184・同じ気づきの型＝朝の鎖の段が名簿に無い・試験 exam-night-jobs.test の「朝の段の書く物差しは名簿に」が次を止める）:
  //   試験の判定と本番の影の向きが合う率（scripts/exam-shadow-agree.ts --write・朝の鎖の EXAM_SHADOW_AGREE_MORNING_STEP・毎回 scope all の1行）。01/01 16:20 の束で入った＝
  //   最初の朝は 01/02（晩の鍵 01/01）＝01/01 の晩から数える。
  //   竹内さんの番を試験の正解に分けたか（scripts/audit-exam-takeuchi.ts --write・朝の鎖の EXAM_TAKEUCHI_MORNING_STEP・書いたかの印は exam_takeuchi:coverage の all）。
  //   入るのは 01/02 の昼の束の後＝最初の朝は 01/03（晩の鍵 01/02）＝01/02 の晩から数える（束がずれたら from もずらす）
  { name: "試験の判定と本番の影の向きが合う率", owner: "W2", re: /^exam_shadow_agree$/, from: "2027-01-01" },
  { name: "竹内さんの番を試験の正解に分けたか", owner: "W2", re: /^exam_takeuchi:coverage$/, from: "2027-01-02" },
  // 2027-01-02 作業員W1（台帳 #1667 ①②・#1882 ④・#2227・統括役 01/02 14時台「晩（か朝）に自分で回る所まで」）: 第2の竹内の輪（scripts/st2-loop.ts --json --write --all-if-empty・
  //   晩の鎖 exam-night-jobs の nightZeroCostSteps・土台の穴を台帳へのすぐ後・毎晩4行 st2_loop:*（ア〜エ）・scope takeuchi・エが 0 の晩も書く）。書いたかの印は st2_loop:scored_new。
  //   day は晩の日（台本の主の日＝晩の鍵と同じ・0時の前に回っても外れない）。入るのは 01/02 の束の後＝01/02 の晩から数える（束がずれたら from もずらす）
  { name: "第2の竹内の輪（採点→外れ→考え）", owner: "W1", re: /^st2_loop:scored_new$/, from: "2027-01-02" },
  // 2027-01-02 統括役（台帳 #2253・KB 180ef0ef）: 出口の数（scripts/exit-plan.ts --write・朝の鎖の EXIT_PLAN_MORNING_STEP・毎回 scope off ほか十数行）。朝に書く＝day は朝の日付（晩の鍵の翌日）。
  //   入るのは 01/02 の束の後＝最初の朝は 01/03（晩の鍵 01/02）＝01/02 の晩から数える（束がずれたら from もずらす）
  //   2027-01-02 作業員W2（#2233）: 表の決まり quality_daily_scope_chk（scope は4つの字だけ）に合わせ、書く形を exit_chain:<中身>・scope all に直した（案イ）＝印は exit_chain:off
  { name: "出口の数（作ったまま off の次の手）", owner: "統括役", re: /^exit_chain:off$/, from: "2027-01-02" },
  // 2027-01-02 作業員W1（#2217・#2221・統括役 01/02 15時台の選択 ア「落ちた晩に朝赤にならないのは『止まったのに気づかない』と同じ型なので、次の sha に」）:
  //   外れの層→事実の根→土台の穴の3段（晩の鎖 exam-night-jobs の nightZeroCostSteps・隣り合わせ）。01/01 の晩は外れの層が1回の upsert で断られて0行でも、朝は赤にならなかった。
  //   書いたかの印は3本とも foundation_gap:*（scope all・day＝晩の鍵 foundationGapNightOf）: miss_layer:* と fact_root:* の day は「今-1日」＝0時の前に回った晩は
  //   晩の鍵の前の日になり、okDays（晩の鍵とその次の日）から外れて偽の赤になる（01/01 の晩は 00:12・12/31 の晩の同じ所の root_chain は 23:55）。
  //   foundation_gap:miss_layer と foundation_gap:fact_root は各台本の本番の行と同じ1回の upsert で書く＝本番の行が落ちた晩はこの印も無い。
  //   外れの層の印は 01/02 の晩から（01/01 の晩は書けなかった・直しは #2282）・事実の根と土台の穴は 01/01 の晩に書いた＝01/01 の晩から数える
  { name: "外れの層の表（本番の番の切れ目）", owner: "W1", re: /^foundation_gap:miss_layer$/, from: "2027-01-02" },
  { name: "事実の違いの根の表", owner: "W1", re: /^foundation_gap:fact_root$/, from: "2027-01-01" },
  { name: "土台の穴を台帳へ", owner: "W1", re: /^foundation_gap:summary$/, from: "2027-01-01" },
  // 2027-01-02 作業員W1（台帳 #2235・統括役 01/02「影（一覧だけ）で毎朝動く所まで」）: 第2の竹内の見立て係の影（scripts/backlog-st2.ts --shadow --write・
  //   晩の鎖 exam-night-jobs の nightZeroCostSteps・第2の竹内の輪のすぐ後・毎晩1行 backlog_st2:shadow・scope all・day は晩の鍵＝正午より前は前の日）。
  //   入るのは 01/02 の晩の束の後＝01/02 の晩から数える（今夜の束に入らない時は from を 01-03 に）
  { name: "第2の竹内の見立て係の影", owner: "W1", re: /^backlog_st2:shadow$/, from: "2027-01-02" },
  // 2027-01-02 統括役（台帳 #2304）: 夜の札付け（scripts/kb-sit-tag.ts・晩の鎖の見立て係の影のすぐ後・毎晩3行 kb_sit:reach／fit／untagged・scope all・day は晩の鍵）。
  //   札付けの LLM が止まった晩も数は書く＝この行が無いのは台本ごと落ちた晩（今夜の束に入らない時は from を 01-03 に）
  { name: "決めの札（決めが番に届く数）", owner: "統括役", re: /^kb_sit:reach$/, from: "2027-01-02" },
];
export const LEDGER_HEADS = ["材料に下げる: ", "AIX の根本: "] as const;
const ACTIVE = new Set(["todo", "building", "built_off", "testing", "passed", "blocked"]);
// built_off の正本は scripts/work-items.ts（台帳の段。ここは「材料に下げる」等の行の段を「試験待ち」と言う言い方で、字は変えない・2027-01-02 #2252）
const STAGE_JA: Record<string, string> = { todo: "案", building: "作っている", built_off: "試験待ち", testing: "試験中", passed: "試験済み", on: "段上げ済み", done: "直った", blocked: "止まっている", waiting_owner: "竹内さん待ち", dropped: "やめた" };

// ─── 台帳の口（audit-brain-direction-loss・audit-aix-takeuchi-root の --ledger と ③ が同じ決まりで読む）──────────
/** ③ が見る上位の型の数（直近の晩・5件以上） */
export const LEDGER_TOP_CHECK = 5;
/** 台帳の口の1晩の上限（--ledger-max の既定）。止まっていた間の分を一度に足しすぎない。③ の上位5より小さいと、上限で次の晩に回した型が ③ で赤になる＝同じ数にする */
export const QUALITY_CHAIN_LEDGER_MAX = LEDGER_TOP_CHECK;
/** 台帳の口の持ち主の既定（--ledger-owner）。12/10 は作業員D（もういない＝誰も拾わない）→ 割り振る統括役 */
export const QUALITY_CHAIN_LEDGER_OWNER = "統括役";
/** --ledger-max の値（0 以上の整数・読めなければ既定） */
export function ledgerMaxArg(raw: string | null | undefined): number {
  const s = String(raw ?? "").trim();
  if (!/^\d+$/.test(s)) return QUALITY_CHAIN_LEDGER_MAX;
  return Number(s);
}
/** 台帳の行がその型を受け持つか: 同じ鍵の行、または往復の型つきの方向の鍵（W14:CR_ANY）なら W 行（W14）の行 */
export function ledgerKeyCovered(have: ReadonlySet<string>, key: string): boolean {
  if (have.has(key)) return true;
  const m = /^(W\d{2}):./.exec(key);
  return !!m && have.has(m[1]);
}
/** 台帳に足す案（純関数）: 受け持つ行がある型は足さない・残りを件数の多い順に上限まで（足した鍵はその後の受け持ちに入る）・上限の外は次の晩へ */
export function planLedgerAdds<T extends { key: string; n: number }>(cands: ReadonlyArray<T>, have: ReadonlySet<string>, max: number, covers: (have: ReadonlySet<string>, key: string) => boolean = ledgerKeyCovered): { add: T[]; covered: T[]; deferred: T[] } {
  const h = new Set(have);
  const lim = Math.max(0, Math.floor(Number.isFinite(max) ? max : 0));
  const add: T[] = [], covered: T[] = [], deferred: T[] = [];
  for (const c of [...cands].sort((a, b) => b.n - a.n)) {
    if (covers(h, c.key)) covered.push(c);
    else if (add.length < lim) { add.push(c); h.add(c.key); }
    else deferred.push(c);
  }
  return { add, covered, deferred };
}

/** 赤の種類: 晩の台本が書いていない（job）・遡りが止まった（back）・台帳の行が動かない／上位の型に行が無い（ledger）・段上げした直しが効いていない（effect） */
export type ChainRedKind = "job" | "back" | "ledger" | "effect";
export type Health = { line: string; reds: string[]; items: Array<{ kind: ChainRedKind; text: string }> };

/** 純関数: 行・台帳・出来事 → 1行と赤 */
export function chainHealth(rows: ReadonlyArray<QRow>, led: ReadonlyArray<LedRow>, ev: ReadonlyArray<LedEvent>, nowMs: number): Health {
  const night = nightKeyOf(nowMs - 12 * 3_600_000);
  const okDays = new Set([night, addDay(night, 1)]);
  const items: Health["items"] = [];
  const red = (kind: ChainRedKind, text: string) => items.push({ kind, text });
  const parts: string[] = [];
  // ① 書いたか
  const wrote = NIGHT_JOBS.filter((j) => !j.from || night >= j.from).map((j) => ({ j, n: rows.filter((r) => okDays.has(r.day) && j.re.test(r.metric)).length }));
  for (const w of wrote) if (!w.n) red("job", `🔴 ${w.j.name}（${w.j.owner}）が昨夜（${night}）quality_daily に書いていない`);
  parts.push(`昨夜の書き ${wrote.filter((w) => w.n).length}/${wrote.length}`);
  // ② 遡り
  // 2026-12-11 作業員C（12/11 朝の 🔴「遡り D 返信…前の晩（2026-12-10）から進んでいない」は数え違い）: 読みの b（brain_dir_loss:%）・a（root_layer:%）と
  //   f（印3つ）が同じ行を2回取り、[a, a] を比べて「進んでいない」と出ていた。日ごとに1行へ重ねを消してから新しい2つを取る
  const latestTwo = (metric: string) => [...new Map(rows.filter((r) => r.metric === metric && r.scope === "all").map((r) => [r.day, r] as const)).values()].sort((a, b) => b.day.localeCompare(a.day)).slice(0, 2);
  const back: string[] = [];
  for (const [metric, name] of [["root_layer:progress", "F"], ["brain_dir_loss:cursor", "D 返信"], ["aix_root:progress", "D AIX"]] as const) {
    const [a, b] = latestTwo(metric);
    if (!a) { back.push(`${name} 印なし`); continue; }
    if (a.detail?.done) { back.push(`${name} 済み`); continue; }
    const oldest = (r: QRow) => (typeof r.detail?.oldest === "string" ? Date.parse(r.detail.oldest as string) : NaN);
    const moved = b ? (metric === "root_layer:progress" ? (a.value ?? 0) > (b.value ?? 0) : oldest(a) < oldest(b)) : true;
    if (!okDays.has(a.day)) { red("back", `🔴 遡り ${name}（${metric}）が昨夜書かれていない（最後 ${a.day}）`); back.push(`${name} 止まり`); }
    else if (!moved) { red("back", `🔴 遡り ${name}（${metric}）が前の晩（${b!.day}）から進んでいない`); back.push(`${name} 進まず`); }
    else back.push(`${name} ${String(a.detail?.oldest ?? "").slice(0, 10) || `${a.value}日前`}まで`);
  }
  parts.push(`遡り ${back.join("・")}`);
  // ③ 台帳の行と段
  const mine = led.filter((l) => LEDGER_HEADS.some((h) => l.title.startsWith(h)));
  const lastMove = (l: LedRow) => Math.max(Date.parse(l.updated_at ?? l.created_at ?? "") || 0, ...ev.filter((e) => e.item_id === l.id).map((e) => Date.parse(e.at) || 0));
  const stale = mine.filter((l) => ACTIVE.has(l.stage) && nowMs - lastMove(l) > 7 * 86_400_000);
  for (const l of stale.slice(0, 5)) red("ledger", `🔴 台帳 #${l.id}「${l.title.slice(0, 50)}」が${STAGE_JA[l.stage] ?? l.stage}のまま7日動いていない`);
  const byStage = new Map<string, number>(); for (const l of mine) byStage.set(STAGE_JA[l.stage] ?? l.stage, (byStage.get(STAGE_JA[l.stage] ?? l.stage) ?? 0) + 1);
  parts.push(`台帳 ${mine.length}行（${[...byStage].map(([k, n]) => `${k} ${n}`).join("・") || "—"}）`);
  // 上位の型（直近の晩・5件以上）が台帳の行になっていない
  const keyOf = (t: string) => { const h = LEDGER_HEADS.find((x) => t.startsWith(x)); return h ? t.slice(h.length).split("（")[0].trim() : null; };
  const ledKeys = new Set(mine.map((l) => keyOf(l.title)).filter(Boolean) as string[]);
  const lastDay = (re: RegExp, scope: string) => rows.filter((r) => re.test(r.metric) && r.scope === scope).map((r) => r.day).sort().reverse()[0];
  const dDay = lastDay(/^brain_dir_loss:by:/, "all"), aDay = lastDay(/^aix_root:[a-z_]+:.+/, "takeuchi");
  const tops = [
    ...rows.filter((r) => r.day === dDay && r.scope === "all" && r.metric.startsWith("brain_dir_loss:by:")).map((r) => ({ key: r.metric.slice(18), n: r.value ?? 0 })),
    ...rows.filter((r) => r.day === aDay && r.scope === "takeuchi" && /^aix_root:(material|override|old_data|screen):/.test(r.metric)).map((r) => ({ key: r.metric.replace(/^aix_root:[a-z_]+:/, ""), n: r.value ?? 0 })),
  ].filter((x) => x.n >= 5 && !/^(?:brain|none)(?::|$)/.test(x.key)).sort((a, b) => b.n - a.n).slice(0, LEDGER_TOP_CHECK);
  const unled = tops.filter((x) => !ledgerKeyCovered(ledKeys, x.key));
  for (const x of unled) red("ledger", `🔴 上位の型 ${x.key}（${x.n}件）が台帳の行になっていない（--ledger が回っていない？）`);
  // ④ 効き目: 段が on／done の行の型の件数が段上げの前より減ったか（7日たってから見る）
  const noEffect: string[] = [];
  for (const l of mine.filter((x) => x.stage === "on" || x.stage === "done")) {
    const key = keyOf(l.title); if (!key) continue;
    const onAt = ev.filter((e) => e.item_id === l.id && (e.to_stage === "on" || e.to_stage === "done")).map((e) => Date.parse(e.at)).sort((a, b) => a - b)[0];
    if (!onAt || nowMs - onAt < 7 * 86_400_000) continue;
    const onNight = nightKeyOf(onAt);
    // 2026-12-25 作業員W1（#1719）: W 行（W14）の台帳は往復の型つきの鍵（W14:CR_ANY ほか）の数の和で見る。数えは鍵ごとの行しか書かない＝12/24 に足した W01〜W32 の行は
    //   段上げしても効き目の数が無く「効き目 赤なし」に見えた（静かに素通り）。同じ行（日・metric・scope）は1つに数える
    const base = /^W\d{2}$/.test(key);
    const isSeries = (r: QRow) => (r.scope === "all" && (r.metric === `brain_dir_loss:by:${key}` || (base && r.metric.startsWith(`brain_dir_loss:by:${key}:`)))) || (r.scope === "takeuchi" && r.metric.endsWith(`:${key}`) && r.metric.startsWith("aix_root:"));
    const one = new Map<string, QRow>();
    for (const r of rows) if (isSeries(r)) one.set(`${r.day}|${r.metric}|${r.scope}`, r);
    const byDay = new Map<string, number>();
    for (const r of one.values()) byDay.set(r.day, (byDay.get(r.day) ?? 0) + (r.value ?? 0));
    const days = [...byDay.keys()].sort().reverse();
    const bDay = days.find((d) => d <= onNight), aDay = days.find((d) => d > onNight);
    if (bDay && aDay && (byDay.get(aDay) ?? 0) >= (byDay.get(bDay) ?? 0)) noEffect.push(`${key} ${byDay.get(bDay)}→${byDay.get(aDay)}`);
  }
  for (const x of noEffect) red("effect", `🔴 効いていない直し: ${x}（段上げから7日以上・30日の件数が減っていない）`);
  parts.push(`効き目 ${noEffect.length ? `効いていない ${noEffect.length}` : "赤なし"}`);
  const reds = items.map((x) => x.text);
  return { line: `- 質の仕組みが回ったか（${night} の晩）: ${reds.length ? `🔴 ${reds.length}` : "✓"}・${parts.join("・")}`, reds, items };
}

// ─── 晩ごとの赤の続き（流れの点検が読む）──────────────────────────────────────
/** 朝の点検の基準の時刻＝JST 7:00（朝の self-improve の頃）の nowMs 以前で一番新しい物。晩の鎖（22:05〜）の途中に読んでも、まだ終わっていない晩を「書いていない」と取らない */
export function chainRefMs(nowMs: number): number {
  const jst = nowMs + 9 * H_MS;
  let ref = Math.floor(jst / D_MS) * D_MS + 7 * H_MS;
  if (ref > jst) ref -= D_MS;
  return ref - 9 * H_MS;
}
/** 赤が何晩続いたら流れの点検の赤にするか（統括役 12/25 08:05「3日続いたら台帳に1行」） */
export const CHAIN_RED_NIGHTS = 3;
export type ChainNight = { night: string; items: Health["items"] };
/** 晩ごとの赤（純関数）: 基準の朝から1日ずつ戻り、その朝に見えていた行（day ≦ 晩＋1）だけで chainHealth を当てる（新しい晩が先頭） */
export function chainNights(rows: ReadonlyArray<QRow>, led: ReadonlyArray<LedRow>, ev: ReadonlyArray<LedEvent>, nowMs: number, maxNights = 7): ChainNight[] {
  const ref = chainRefMs(nowMs);
  const out: ChainNight[] = [];
  for (let i = 0; i < Math.max(1, maxNights); i++) {
    const at = ref - i * D_MS;
    const night = nightKeyOf(at - 12 * H_MS);
    const lim = addDay(night, 1);
    out.push({ night, items: chainHealth(rows.filter((r) => r.day <= lim), led, ev, at).items });
  }
  return out;
}
/** 種類（kinds）の赤が新しい晩から何晩続いたか（読んだ晩を全部続けば nights.length） */
export function redStreakOf(nights: ReadonlyArray<ChainNight>, kinds: ReadonlyArray<ChainRedKind>): number {
  const i = nights.findIndex((n) => !n.items.some((x) => kinds.includes(x.kind)));
  return i < 0 ? nights.length : i;
}
/** 流れの点検の事実（2行で読む: 晩の数え＝job・back／台帳＝ledger・effect） */
export type QualityChainFact = { nights: ChainNight[]; maxNights: number };
export const CHAIN_FLOW_KINDS: Readonly<Record<"jobs" | "ledger", ReadonlyArray<ChainRedKind>>> = { jobs: ["job", "back"], ledger: ["ledger", "effect"] };
/** 流れの点検の判定（純関数）。読めない＝？・続いた晩が CHAIN_RED_NIGHTS 以上＝赤・それより短い赤は緑のまま何晩目かを出す */
export function qualityChainVerdict(f: QualityChainFact | null | undefined, which: "jobs" | "ledger"): { state: "ok" | "bad" | "unknown"; why: string } {
  if (f === undefined) return { state: "unknown", why: "読んでいない" };
  if (f === null || !f.nights.length) return { state: "unknown", why: "quality_daily か台帳を読めなかった（質の仕組みの点検の読み）" };
  const kinds = CHAIN_FLOW_KINDS[which];
  const streak = redStreakOf(f.nights, kinds);
  const head = f.nights[0];
  const texts = head.items.filter((x) => kinds.includes(x.kind)).map((x) => x.text.replace(/^🔴\s*/, ""));
  const top = `${texts.slice(0, 3).join("／")}${texts.length > 3 ? ` ほか${texts.length - 3}` : ""}`;
  const len = streak >= f.nights.length && f.nights.length >= f.maxNights ? `${f.maxNights}晩以上` : `${streak}晩`;
  if (streak >= CHAIN_RED_NIGHTS) return { state: "bad", why: `${head.night} の晩まで ${len}続いた赤 ${texts.length}: ${top}` };
  if (streak > 0) return { state: "ok", why: `${head.night} の晩は赤 ${texts.length}（${streak}晩目・${CHAIN_RED_NIGHTS}晩続いたら赤）: ${top}` };
  return { state: "ok", why: `${head.night} の晩は赤なし` };
}

// ─── 読み（朝の self-improve と流れの点検が同じ物を読む）──────────────────────────
type Sb = { from: (t: string) => any }; // eslint-disable-line @typescript-eslint/no-explicit-any
/** 印の3つ（detail を読む）。ほかの行は value だけ使う＝detail は読まない */
const PROGRESS_METRICS = ["root_layer:progress", "brain_dir_loss:cursor", "aix_root:progress"] as const;
const likeEsc = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);
const titleKeyOf = (t: string) => { const h = LEDGER_HEADS.find((x) => t.startsWith(x)); return h ? t.slice(h.length).split("（")[0].trim() || null : null; };
/** 読み（軽い）: ①②は直近3日（＋back）・③の型は直近7日（＋back）・④は段が on／done の行の鍵だけ40日（＋back）・印の3つ・台帳の該当行とその出来事。
 *  back＝昔の晩も当てる日数（流れの点検は 7）。読めない所は errors に出す（読めずに「書いていない」と取り違えない） */
export async function readChainInputs(sb: Sb, nowMs = Date.now(), back = 0): Promise<{ rows: QRow[]; led: LedRow[]; ev: LedEvent[]; errors: string[] }> {
  const dayAgo = (d: number) => new Date(nowMs - d * D_MS).toISOString().slice(0, 10);
  const since = dayAgo(40 + back), week = dayAgo(7 + back), recent = dayAgo(3 + back);
  const errors: string[] = [];
  const ledQ = (h: string) => sb.from("work_items").select("id,title,stage,updated_at,created_at").like("title", `${h}%`).limit(500);
  const [g1, g2] = await Promise.all([ledQ(LEDGER_HEADS[0]), ledQ(LEDGER_HEADS[1])]);
  for (const g of [g1, g2]) if (g.error) errors.push(String(g.error.message).slice(0, 80));
  const led = [...((g1.data ?? []) as LedRow[]), ...((g2.data ?? []) as LedRow[])];
  const onKeys = [...new Set(led.filter((l) => l.stage === "on" || l.stage === "done").map((l) => titleKeyOf(l.title)).filter((k): k is string => !!k))];
  const lite = (label: string, f: (q: any) => any, from: string) => fetchAllRowsResult<QRow>((a, b) => f(sb.from("quality_daily").select("day,metric,scope,value,n")).gte("day", from).order("day").order("metric").order("scope").range(a, b), { label: `quality-chain ${label}`, enabled: true }); // eslint-disable-line @typescript-eslint/no-explicit-any
  const reads = await Promise.all([
    lite("root_layer", (q) => q.like("metric", "root\\_layer:%"), recent),
    lite("brain_dir_loss", (q) => q.like("metric", "brain\\_dir\\_loss:%"), week),
    lite("aix_root", (q) => q.like("metric", "aix\\_root:%").eq("scope", "takeuchi"), week),
    lite("aix_match", (q) => q.eq("metric", "aix_match:all"), recent),
    lite("fc_health", (q) => q.like("metric", "fc\\_health:%"), recent),
    lite("aix_text_weak", (q) => q.like("metric", "aix\\_text\\_weak:%"), recent),
    lite("opener", (q) => q.like("metric", "opener:%"), recent),
    lite("aix_flip", (q) => q.like("metric", "aix\\_flip:%"), recent),
    lite("map_axis", (q) => q.eq("metric", "map_axis:holes"), recent),
    // 2026-12-27 統括役（#1880）: 名簿に足した輪のつなぎ目の表も読む（読みを忘れると毎朝「書いていない」の赤に見える）
    lite("loop_joints", (q) => q.eq("metric", "loop:joints"), recent),
    // 2026-12-27 作業員W1（#598）: 名簿に足した逆の既定の数えも読む（読みを忘れると毎朝「書いていない」の赤に見える）
    lite("env_default", (q) => q.eq("metric", "env_default:mismatch"), recent),
    // 2026-12-27 作業員W1（#1771）: 名簿に足した AIX の表も読む（読みを忘れると毎朝「書いていない」の赤に見える）
    lite("aix_registry", (q) => q.eq("metric", "aix_registry:red"), recent),
    // 2026-12-28 作業員W2（#1960）: 名簿に足したバックデータの毎朝の点検も読む（読みを忘れると毎朝「書いていない」の赤に見える）
    lite("backdata", (q) => q.eq("metric", "backdata:rows"), recent),
    // 2026-12-29 作業員W1（#1964 ② の途中で見つけた・統括役 12/29 12時台の OK）: 名簿に足して読みを忘れていた2本＝地図の木の追客の枝（W2 #2002・12/29 の晩から）と
    //   印の置き場の見張り（W1 #1677 ③・12/30 の晩から）。読まないと 12/30 の朝から毎朝「書いていない」の偽の赤。名簿の全部の行が読みに入るかは
    //   試験 quality-chain-health.test の ⑨（名簿の行ごとの見本を1つずつ読む・読みを1本ずつ外すと落ちる）が止める
    lite("map_followup", (q) => q.eq("metric", "route:map_followup"), recent),
    lite("switch_mark_place", (q) => q.eq("metric", "switch_mark_place_red"), recent),
    // 2026-12-29 作業員W1（#1964 ②）: 名簿に足した駅の想定の表も読む（⑨ の試験が見本で止める）
    lite("station_expect", (q) => q.eq("metric", "route:station_expect"), recent),
    // 2026-12-30 作業員W1（#1889）: 名簿に足した RAG の効きの数も読む（scope takeuchi の3行・⑨ の試験が見本で止める）
    lite("rag", (q) => q.like("metric", "rag:%").eq("scope", "takeuchi"), recent),
    // 2026-12-31 統括役（#2045）: 名簿に足した返信の外れの最初に切れたつなぎも読む（書いたかの印 root_chain:all・scope takeuchi の1行だけ・⑨ の試験が見本で止める）
    lite("root_chain", (q) => q.eq("metric", "root_chain:all").eq("scope", "takeuchi"), recent),
    // 2026-12-31 統括役（#1965 ①・#2068）: 名簿に足した朝の鎖の GRASP_HIT_MORNING_STEP（grasp:substate・grasp:hit:*）と MAP_TWO_STEP_MORNING_STEP（map:promise:kept_true:two_step）も読む（⑨ の試験が見本で止める・12/31 の #1961 で3本目に fill が入り番がずれたので何本目でなく段の名で書く）
    lite("grasp_substate", (q) => q.eq("metric", "grasp:substate"), recent),
    lite("grasp_hit", (q) => q.like("metric", "grasp:hit:%").eq("scope", "takeuchi"), recent),
    lite("map_two_step", (q) => q.eq("metric", "map:promise:kept_true:two_step"), recent),
    // 2027-01-01 作業員W2（#2225・#2184）: 名簿に足した朝の鎖の2本も読む（影の向きの合う率の1行・竹内さんの番の分けの all の1行だけ＝場面ごとの行は読まない・⑨ の試験が見本で止める）
    lite("exam_shadow_agree", (q) => q.eq("metric", "exam_shadow_agree").eq("scope", "all"), recent),
    lite("exam_takeuchi", (q) => q.eq("metric", "exam_takeuchi:coverage").eq("scope", "all"), recent),
    // 2027-01-02 作業員W1（#1667）: 名簿に足した第2の竹内の輪も読む（書いたかの印 st2_loop:scored_new・scope takeuchi の1行だけ・⑨ の試験が見本で止める）
    lite("st2_loop", (q) => q.eq("metric", "st2_loop:scored_new").eq("scope", "takeuchi"), recent),
    // 2027-01-02 統括役（#2253）: 名簿に足した出口の数も読む（書いたかの印 exit_chain:off・scope all の1行だけ・⑨ の試験が見本で止める）
    //   2027-01-02 作業員W2（#2233）: 前の印（metric exit_chain・scope off）は表の決まりの外で書けない形だった＝書く側 scripts/exit-plan.ts と同じ名前に
    lite("exit_chain", (q) => q.eq("metric", "exit_chain:off").eq("scope", "all"), recent),
    // 2027-01-02 作業員W1（#2217・#2221）: 名簿に足した3段の印（foundation_gap:* の scope all の1行ずつ・day は晩の鍵・⑨ の試験が見本で止める）
    lite("foundation_gap miss_layer", (q) => q.eq("metric", "foundation_gap:miss_layer").eq("scope", "all"), recent),
    lite("foundation_gap fact_root", (q) => q.eq("metric", "foundation_gap:fact_root").eq("scope", "all"), recent),
    lite("foundation_gap summary", (q) => q.eq("metric", "foundation_gap:summary").eq("scope", "all"), recent),
    // 2027-01-02 作業員W1（#2235）: 名簿に足した見立て係の影も読む（backlog_st2:shadow の scope all の1行だけ・⑨ の試験が見本で止める）
    lite("backlog_st2 shadow", (q) => q.eq("metric", "backlog_st2:shadow").eq("scope", "all"), recent),
    // 2027-01-02 統括役（#2304）: 名簿に足した決めの札も読む（kb_sit:reach の scope all の1行だけ・⑨ の試験が見本で止める）
    lite("kb_sit reach", (q) => q.eq("metric", "kb_sit:reach").eq("scope", "all"), recent),
    ...(onKeys.length ? [lite("effect brain_dir_loss", (q) => q.in("metric", onKeys.map((k) => `brain_dir_loss:by:${k}`)).eq("scope", "all"), since)] : []),
    // W 行（W14）は往復の型つきの鍵（W14:CR_ANY ほか）の行も（④ が和で見る）
    ...onKeys.filter((k) => /^W\d{2}$/.test(k)).map((k) => lite(`effect brain_dir_loss ${k}:*`, (q) => q.like("metric", `brain\\_dir\\_loss:by:${k}:%`).eq("scope", "all"), since)),
    ...onKeys.map((k) => lite(`effect aix_root ${k}`, (q) => q.like("metric", `aix\\_root:%:${likeEsc(k)}`).eq("scope", "takeuchi"), since)),
  ]);
  const prog = await fetchAllRowsResult<QRow>((a, b) => sb.from("quality_daily").select("day,metric,scope,value,n,detail").in("metric", [...PROGRESS_METRICS]).gte("day", since).order("day").order("metric").order("scope").range(a, b), { label: "quality-chain progress", enabled: true });
  for (const r of [...reads, prog]) if (r.error) errors.push(r.error.message.slice(0, 80));
  // 同じ行（日・metric・scope）は1つ。印の行は detail のある読みの物だけ使う（value だけの読みの同じ行と重ねない）
  const progress = new Set<string>(PROGRESS_METRICS);
  const byKey = new Map<string, QRow>();
  for (const x of reads.flatMap((r) => (r.data ?? []) as QRow[])) if (!progress.has(x.metric)) byKey.set(`${x.day}|${x.metric}|${x.scope}`, { ...x, detail: null });
  for (const x of (prog.data ?? []) as QRow[]) byKey.set(`${x.day}|${x.metric}|${x.scope}`, x);
  const ids = led.map((l) => l.id);
  const ev: LedEvent[] = [];
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await fetchAllRowsResult<LedEvent>((a, b) => sb.from("work_item_events").select("item_id,at,to_stage").in("item_id", ids.slice(i, i + 200)).order("id").range(a, b), { label: "quality-chain work_item_events", enabled: true }); // 2026-12-24 作業員W1: .limit(2000)→.range
    if (error) errors.push(error.message.slice(0, 80));
    ev.push(...((data ?? []) as LedEvent[]));
  }
  return { rows: [...byKey.values()], led, ev, errors };
}

/** self-improve から呼ぶ（朝の1行と赤）。読めない所があれば赤の先頭に出す（読めずに「書いていない」と取り違えない） */
export async function qualityChainHealth(sb: Sb, nowMs = Date.now()): Promise<Health> {
  const r = await readChainInputs(sb, nowMs, 0);
  const h = chainHealth(r.rows, r.led, r.ev, nowMs);
  if (!r.errors.length) return h;
  const t = `🔴 質の仕組みの点検の読みが落ちた（${r.errors.slice(0, 2).join("／")}）＝下の赤は読めなかった分を含む`;
  return { ...h, reds: [t, ...h.reds], items: [{ kind: "job", text: t }, ...h.items] };
}

/** 流れの点検から呼ぶ（7晩を1回の読みで当てる・読めない所があれば null＝？） */
export async function qualityChainFacts(sb: Sb, nowMs = Date.now(), maxNights = 7): Promise<QualityChainFact | null> {
  const r = await readChainInputs(sb, nowMs, maxNights);
  if (r.errors.length) return null;
  return { nights: chainNights(r.rows, r.led, r.ev, nowMs, maxNights), maxNights };
}
