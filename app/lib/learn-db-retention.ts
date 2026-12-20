/**
 * 拡張の学びの DB の古い行の片付け（決まりと計算だけ・DB を読まない純関数）
 *
 * ★ 2026-12-20 竹内さん「これしたらなにがおきるのか　ちゃんと条件はよみとれるのか　大丈夫なら６０日等にする」
 *   （拡張が重い・昔のデータが溜まる構造になっていないか、の調べ .claude/exam-cache/ext-heavy-1220.md の C・E(2)3）
 *
 * 何を消すか（60日より前だけ・既定は数えるだけ＝dry-run・実際に消すのは LEARN_DB_RETENTION_MODE=apply の時だけ）:
 *   ① human_motion_learn（動きの記録）: 自動モード（aix・ai）で、写真を読んでいない（shot_learn が空）行だけ。
 *      残す: 通常（normal）・スタッフ（staff）・mode が空の旧形式・読んだ写真（shot_learn あり）＝
 *      KEEP_OUTSIDE_CAP_OR（learn-rows-keep.ts）と、写真の保存期間の決定（KB d00c762b 11/20
 *      「読んだ写真と通常・スタッフ・旧形式は残す」）と同じ線。
 *   ② learn_supervisor_log（統括のログ）: お店（scope）ごと・日（JST）ごとに代表の1行（llm_think 以外の最新・無ければ最新）を残し、
 *      それ以外を消す（＝日ごとに畳む。別の表は作らない＝DDL なし）。試験 search-pro-exam の正解の行（KEEP_SUPERVISOR_LOG_IDS）は必ず残す。
 *   ③ human_learn_profile（学びの束）: **触らない**。束の作り直しは前の束を 80〜200 行さかのぼって学んだ物を継ぐ
 *      （learn-bundle-preserve INHERIT_LOOKBACK_DEFAULT=80・MAX=200／learn-shots-carry CARRY_LOOKBACK=30。11/17〜18 に
 *      solid 96→0 の消え方をした穴の守り）。行数はもう書く所で 100行（scope ごと）・200行・all は 20行に抑えてあり増え続けない。
 *
 * 読んでいる所の確かめ（12/20 W1・main 170e05ff2）:
 *   - 束を作る読み（/api/human-learn-profile・cron human-learn-brain・shot-learn-server）は 30日（historyMs）より前を読まない。
 *   - 統括のログを読む所は、どれも直近（2日〜30日の窓）か新しい順の最新 N 行（≦200）。古い行を名指しで読むのは
 *     search-pro-exam の正解の行だけ（凍結済み・作り直しの --force の時だけ DB を読む）。
 *   - お客様の条件の読み取り・返信・ブレインは、この3つの表を読まない。拡張が読むのは最新の束1行だけ。
 */

export const LEARN_DB_RETENTION_DAYS = 60;
/** 消してよい動きの記録のモード（自動）。通常・スタッフ・旧形式（空）は残す */
export const MOTION_DELETE_MODES = ["aix", "ai"] as const;
/**
 * search-pro-exam の正解の行（scripts/search-pro-exam/truth.json の log_id）。
 * 試験（learn-db-retention.test.ts）が truth.json と食い違っていないかを見る。
 */
export const KEEP_SUPERVISOR_LOG_IDS: readonly number[] = [3839, 4070, 4072, 4108, 4110, 4152, 4156, 4246, 4255, 4257];

const DAY_MS = 86_400_000;

/** この日時より前の行が片付けの対象 */
export function retentionCutoffIso(nowMs: number, days = LEARN_DB_RETENTION_DAYS): string {
  return new Date(nowMs - Math.max(1, days) * DAY_MS).toISOString();
}

/** JST の時（0〜23） */
export function jstHour(nowMs: number): number {
  return new Date(nowMs + 9 * 3_600_000).getUTCHours();
}

/** 実際に消してよい時間（JST 22時〜翌8時・営業時間に DB を重くしない） */
export function isRetentionApplyHour(nowMs: number): boolean {
  const h = jstHour(nowMs);
  return h >= 22 || h < 8;
}

/** env の値から消すかを決める（"apply" の時だけ消す・それ以外は数えるだけ） */
export function retentionModeFromEnv(v: string | undefined | null): "apply" | "dry" {
  return String(v ?? "").trim().toLowerCase() === "apply" ? "apply" : "dry";
}

/** 動きの記録の1行が片付けの対象か（DB の絞り込みと同じ線・試験用） */
export function isMotionRowDeletable(row: { created_at: string; mode?: string | null; shot_learn?: unknown }, cutoffIso: string): boolean {
  if (!(String(row.created_at) < cutoffIso)) return false;
  if (!MOTION_DELETE_MODES.includes(String(row.mode ?? "") as (typeof MOTION_DELETE_MODES)[number])) return false;
  return row.shot_learn == null;
}

export type SupervisorLogLite = { id: number; scope: string | null; created_at: string; verdict?: string | null };

/** JST の日（YYYY-MM-DD） */
export function jstDay(iso: string): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return "";
  return new Date(t + 9 * 3_600_000).toISOString().slice(0, 10);
}

/**
 * 統括のログを日ごとに畳む: cutoff より前の行のうち、(scope, JST の日) ごとに代表の1行を残し、残りの id を返す。
 *   代表 = llm_think 以外の最新（created_at が一番新しい・同じなら id が大きい）。llm_think しか無い日は最新の1行。
 *   keepIds（試験の正解の行など）は必ず残す（代表とは別に残す）。
 */
export function pickSupervisorLogDeletions(rows: readonly SupervisorLogLite[], cutoffIso: string, keepIds: Iterable<number> = KEEP_SUPERVISOR_LOG_IDS): { deleteIds: number[]; keptRepresentatives: number; keptPinned: number } {
  const keep = new Set<number>(keepIds);
  const groups = new Map<string, SupervisorLogLite[]>();
  for (const r of rows) {
    if (!(String(r.created_at) < cutoffIso)) continue;
    const k = `${r.scope ?? ""}|${jstDay(r.created_at)}`;
    const g = groups.get(k);
    if (g) g.push(r); else groups.set(k, [r]);
  }
  const newer = (a: SupervisorLogLite, b: SupervisorLogLite) => (a.created_at === b.created_at ? a.id > b.id : a.created_at > b.created_at);
  const deleteIds: number[] = [];
  let reps = 0, pinned = 0;
  for (const g of groups.values()) {
    let rep: SupervisorLogLite | null = null;
    for (const r of g) if (r.verdict !== "llm_think" && (!rep || newer(r, rep))) rep = r;
    if (!rep) for (const r of g) if (!rep || newer(r, rep)) rep = r;
    if (rep) reps++;
    for (const r of g) {
      if (rep && r.id === rep.id) continue;
      if (keep.has(r.id)) { pinned++; continue; }
      deleteIds.push(r.id);
    }
  }
  deleteIds.sort((a, b) => a - b);
  return { deleteIds, keptRepresentatives: reps, keptPinned: pinned };
}

/** 消す時の1回の大きさに分ける */
export function chunk<T>(xs: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  const n = Math.max(1, size);
  for (let i = 0; i < xs.length; i += n) out.push(xs.slice(i, i + n));
  return out;
}
