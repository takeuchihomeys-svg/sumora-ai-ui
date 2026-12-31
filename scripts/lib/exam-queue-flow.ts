// scripts/lib/exam-queue-flow.ts — 係の列の流れ（純関数・2026-12-06 作業員D・統括役の頼み）
//
// 12/05 の晩、列の先頭の Claude の組（LLM_TEST_FINAL_CLAUDE=1）の煙の1問が「最後の Claude の1日の上限（今日 66回／上限 60回）」で止まり、
//   煙の1問の判定が「ブレインの呼び出しが届かない＝晩の試験を止める」になって、後ろの D の地図の11組・A の組も全部流れなかった。
//   上限の数え方は JST の日付で正しかった（22:46 JST の煙の1問・12/05 の昼の Claude の組で 229回）。直す所は3つ:
//   ① 依頼ごとの理由（保留・時刻待ち・夜だけ・昼・最後の Claude の上限）で待つ依頼は、後ろの依頼を止めない（先頭の詰まりを作らない）
//   ② 最後の Claude の組は、今日の回数＋この組の回数が上限を超えるなら、JST の日付が変わるまで後ろに回す（流してから途中で止まらない）
//   ③ 煙の1問が最後の Claude の上限で止まったのは「届かない」ではない＝分からない（晩の試験を止めない）。煙の1問は DeepSeek で流す
//   止める: EXAM_NO_HEAD_BLOCK=off（①）・EXAM_FINAL_CLAUDE_DAY_HOLD=off（②）

type Env = Record<string, string | undefined>;
const off = (env: Env, k: string) => (env[k] ?? "").trim().toLowerCase() === "off";

export function noHeadBlockOn(env: Env = {}): boolean { return !off(env, "EXAM_NO_HEAD_BLOCK"); }
export function finalClaudeDayHoldOn(env: Env = {}): boolean { return !off(env, "EXAM_FINAL_CLAUDE_DAY_HOLD"); }

/** その依頼だけの理由か（後ろの依頼は流してよい）。PC 全体の理由（本数・tsc・メモリ・混雑・本番の調子・漏れの番人・煙の止め）は false */
export function jobSpecificWhy(why: string): boolean {
  const w = String(why ?? "");
  return /^保留（/.test(w)
    || /^\d{4}-\d{2}-\d{2}T[\d:.]+Z? から$/.test(w)
    || /^夜だけの依頼/.test(w)
    || /^最後の Claude の1日の上限/.test(w)
    || /^昼（JST/.test(w)
    || /^晩の実際の額/.test(w); // 2026-12-24 作業員W2（#1625・EXAM_NIGHT_CAP_ACTUAL）: 晩の実際の呼び出し＋この依頼の見込みが上限を越える＝この依頼だけ後ろへ（見込みの小さい依頼は流れる）
}

// ─── 列の頭の追い越し（2027-01-01 作業員W2・台帳 #2196＝#2117 の子・統括役 01/01 5時台の決め）─────────────
//   01/01 04:28 の実物: 並びの頭（効く順 3）の rsn2-probe-on-1231（夜だけ・notBefore 付き）の関所が PC 全体の理由で1回落ちた。取りの輪は
//   「夜だけ・hold・notBefore の印がある依頼は後ろを止めない」（11/03 の形）だったので、同じ回りで次の rt-main-1231（効く順 4）の関所を測り直した
//   値で通し、rt-main が頭を越えて流れた（流す前の早送りで exam-night が da09e0a1a に進み、probe の組は版を失った・落ちた理由は捨てられていた）。
//   ① 後ろを止めるかは依頼の印でなく落ちた理由で決める（blocksQueueWhy）。PC 全体の理由（tsc・本数・空きメモリ・本番の調子・漏れの番人・煙の止め・知らない理由）は
//      後ろも止める。依頼ごとの理由（jobSpecificWhy＝保留・時刻待ち・夜だけ・昼・最後の Claude の上限・晩の実際の額）と混雑の時間（--urgent の依頼は通る）は止めない。
//      PC の線（EXAM_MIN_FREE_MB・本数の上限 maxExamsNow）は係の env と時刻で決まり、依頼の重さでは変わらない（gate の中に依頼ごとの線は無い）＝PC 全体の側。
//   ② PC の測り（pcState・prodHealthy）は1回りに1回（onePassMeasure）。同じ回りの依頼は同じ値で決める（12/31 16:09Z の「待つ」は 972／937／923MB を1回りで別々に読んだ）。
//   ③ 試験の依頼を流す時、前に並んで落ちた試験の依頼の名と理由を捨てずに1行（pickLogLines・「追い越し:」は PC 全体の理由のまま越えた時＝直した後は出ない）。
//   同じ型の別の道（統括役 01/01 06:25）: 01/01 06:23 は頭の rt-on-1231 も後ろの2本も夜だけの印で互いを止めず、1回りで 822／821／771MB を別々に測った＝
//      空きメモリの線（1000MB）の前後で揺れると、測り直した1回が線を越えた後ろの依頼が頭より先に流れる。① と ② のどちらか1つでも止まる（試験 queue-head-order）。
//   止める: EXAM_HEAD_BLOCK_BY_REASON=off（① を前の印の形に戻す）・EXAM_GATE_ONE_MEASURE=off（② を依頼ごとの測りに戻す）
export function headBlockByReasonOn(env: Env = {}): boolean { return !off(env, "EXAM_HEAD_BLOCK_BY_REASON"); }
export function gateOneMeasureOn(env: Env = {}): boolean { return !off(env, "EXAM_GATE_ONE_MEASURE"); }

/** 落ちた理由が後ろの試験の依頼も止める物か（PC 全体の理由＝true）。依頼ごとの理由と混雑の時間は false・知らない理由は止める側 */
export function blocksQueueWhy(why: string): boolean {
  const w = String(why ?? "");
  if (jobSpecificWhy(w)) return false;
  // 混雑の時間は --urgent の依頼なら通る＝依頼ごとの時刻の関所（jobSpecificWhy は前の形のまま＝EXAM_HEAD_BLOCK_BY_REASON=off の時の印の形が使う）
  if (/^DeepSeek の混雑の時間/.test(w)) return false;
  return true;
}

export type QueuePickJob = { label: string; runner?: string; nightOnly?: boolean; hold?: unknown; notBefore?: string };
const isTscRunner = (j: { runner?: string }) => j.runner === "tsc" || j.runner === "tsc-remote";

/** この依頼が落ちた時、後ろの試験の依頼を止めるか（tsc は止めない）。EXAM_HEAD_BLOCK_BY_REASON=off で前の印の形（夜だけ・hold・notBefore の依頼は止めない） */
export function headBlocks(j: QueuePickJob, why: string, env: Env = {}): boolean {
  if (isTscRunner(j)) return false;
  if (headBlockByReasonOn(env)) return blocksQueueWhy(why);
  return !j.nightOnly && !j.hold && !j.notBefore && !(noHeadBlockOn(env) && jobSpecificWhy(why));
}

/** 関所で落ちた依頼（exam＝tsc でない・pcWide＝PC 全体の理由で落ちた試験の依頼） */
export type QueueSkip = { label: string; why: string; exam: boolean; pcWide: boolean };

/** 並びの頭から関所を見て、通った最初の依頼を取る（係の取りの輪の正本・関所は呼ぶ側が渡す）。止まった後の試験の依頼は関所を見ない（tsc は見る） */
export async function pickJob<J extends QueuePickJob>(jobs: ReadonlyArray<J>, gateOf: (j: J) => Promise<{ ok: boolean; why: string }>, env: Env = {}): Promise<{ picked: J | null; whys: string[]; skipped: QueueSkip[] }> {
  const whys: string[] = [];
  const skipped: QueueSkip[] = [];
  let blocked = false;
  for (const j of jobs) {
    const exam = !isTscRunner(j);
    if (exam && blocked) continue;
    const g = await gateOf(j);
    if (g.ok) return { picked: j, whys, skipped };
    whys.push(`${j.label}: ${g.why}`);
    skipped.push({ label: j.label, why: g.why, exam, pcWide: exam && blocksQueueWhy(g.why) });
    if (headBlocks(j, g.why, env)) blocked = true;
  }
  return { picked: null, whys, skipped };
}

/** 試験の依頼を流す時の log の行。前に並んで PC 全体の理由で落ちた依頼＝「追い越し:」（全部）・依頼だけの理由で飛ばした依頼＝「飛ばした前の依頼」（3本まで）。tsc を流す時は出さない */
export function pickLogLines(picked: QueuePickJob, skipped: ReadonlyArray<QueueSkip>): string[] {
  if (isTscRunner(picked)) return [];
  const ex = skipped.filter((s) => s.exam && s.label !== picked.label);
  const one = (s: QueueSkip) => `${s.label}: ${s.why}`;
  const pc = ex.filter((s) => s.pcWide);
  const job = ex.filter((s) => !s.pcWide);
  const out: string[] = [];
  if (pc.length) out.push(`追い越し: ${picked.label} が、前に並ぶ ${pc.length}本を PC 全体の理由のまま越えた（${pc.map(one).join("／")}）`);
  if (job.length) out.push(`飛ばした前の依頼（依頼だけの理由・${job.length}本）: ${job.slice(0, 3).map(one).join("／")}${job.length > 3 ? `／ほか ${job.length - 3}本` : ""}`);
  return out;
}

/** PC の測り（pcState・prodHealthy）を1回りに1回にする（同じ回りの依頼は同じ値）。EXAM_GATE_ONE_MEASURE=off で依頼ごとに測る（前の形） */
export function onePassMeasure<P, H>(pcOf: () => P, prodOf: () => Promise<H>, env: Env = {}): { pc: () => P; prod: () => Promise<H> } {
  if (!gateOneMeasureOn(env)) return { pc: pcOf, prod: prodOf };
  let pc: { v: P } | null = null;
  let prod: Promise<H> | null = null;
  return {
    pc: () => { if (pc === null) { const v = pcOf(); pc = { v }; return v; } return pc.v; },
    prod: () => { if (prod === null) { const p = prodOf(); prod = p; return p; } return prod; },
  };
}

/** JST の次の日の 0時（ISO） */
export function nextJstDayIso(nowMs: number): string {
  const j = nowMs + 9 * 3_600_000;
  return new Date(j - (j % 86_400_000) + 86_400_000 - 9 * 3_600_000).toISOString();
}

/** 最後の Claude の組を後ろに回す理由（純関数・回せない時 null）。used＝今日（JST）すでに出した回数・planned＝この組の見込みの回数 */
export function finalClaudeDayHoldWhy(o: { used: number | null; planned: number; max: number | null; nowMs: number }): string | null {
  if (o.max == null || o.used == null) return null; // 上限なし・数えられない時は止めない（今と同じ）
  if (o.used + Math.max(0, o.planned) <= o.max) return null;
  const until = new Date(Date.parse(nextJstDayIso(o.nowMs)) + 9 * 3_600_000).toISOString().slice(5, 16).replace("T", " ");
  return `最後の Claude の1日の上限（今日 ${o.used}回＋この組 ${o.planned}回 ＞ 上限 ${o.max}回）＝JST の日付が変わる ${until} まで後ろに回す`;
}

/** 煙の1問の出力が、最後の Claude の1日の上限で止まった物か（届かないのではない＝分からない） */
export const FINAL_CLAUDE_CAP_RE = /最後の Claude（LLM_TEST_FINAL_CLAUDE=1）は今日 \d+回で上限 \d+回に達した/;
export function smokeStoppedByClaudeCap(out: string): boolean { return FINAL_CLAUDE_CAP_RE.test(String(out ?? "")); }

/** 煙の1問の env: 最後の Claude の印を外して DeepSeek で流す（届くかを見るだけ・Claude の1日の上限を使わない） */
export function smokeEnvOf(env: Record<string, string>): Record<string, string> {
  const out = { ...env };
  delete out.LLM_TEST_FINAL_CLAUDE;
  return out;
}
