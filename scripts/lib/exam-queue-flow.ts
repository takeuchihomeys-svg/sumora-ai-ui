// scripts/lib/exam-queue-flow.ts — 係の列の流れ（純関数・2026-12-06 作業員D・統括役の頼み）
//
// 12/05 の晩、列の先頭の Claude の組（LLM_TEST_FINAL_CLAUDE=1）の煙の1問が「最後の Claude の1日の上限（今日 66回／上限 60回）」で止まり、
//   煙の1問の判定が「ブレインの呼び出しが届かない＝晩の試験を止める」になって、後ろの D の地図の11組・A の組も全部流れなかった。
//   上限の数え方は JST の日付で正しかった（22:46 JST の煙の1問・12/05 の昼の Claude の組で 229回）。直す所は3つ:
//   ① 依頼ごとの理由（保留・時刻待ち・夜だけ・昼・最後の Claude の上限）で待つ依頼は、後ろの依頼を止めない（先頭の詰まりを作らない）
//   ② 最後の Claude の組は、今日の回数＋この組の回数が上限を超えるなら、JST の日付が変わるまで後ろに回す（流してから途中で止まらない）
//   ③ 煙の1問が最後の Claude の上限で止まったのは「届かない」ではない＝分からない（晩の試験を止めない）。煙の1問は DeepSeek で流す
//   止める: EXAM_NO_HEAD_BLOCK=off（①）・EXAM_FINAL_CLAUDE_DAY_HOLD=off（②）
import { BALANCE_LAG_MIN } from "./cost-record-watch";
import { splitCmdArgs } from "./exam-plan";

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
  // 2027-01-01 作業員W2（#2199）: DeepSeek の残高切れは DeepSeek を使う依頼だけを止める（取りの輪の dsBlocked・OpenAI だけの依頼は流す）＝後ろの全部は止めない
  if (dsOutWhy(w)) return false;
  return true;
}

export type QueuePickJob = { label: string; runner?: string; nightOnly?: boolean; hold?: unknown; notBefore?: string; readOnly?: boolean; env?: Record<string, string> | null; cmds?: ReadonlyArray<string> | null };
const isTscRunner = (j: { runner?: string }) => j.runner === "tsc" || j.runner === "tsc-remote";

/** この依頼が落ちた時、後ろの試験の依頼を止めるか（tsc は止めない）。EXAM_HEAD_BLOCK_BY_REASON=off で前の印の形（夜だけ・hold・notBefore の依頼は止めない） */
export function headBlocks(j: QueuePickJob, why: string, env: Env = {}): boolean {
  if (isTscRunner(j)) return false;
  if (headBlockByReasonOn(env)) return blocksQueueWhy(why);
  return !j.nightOnly && !j.hold && !j.notBefore && !(noHeadBlockOn(env) && jobSpecificWhy(why));
}

/** 関所で落ちた依頼（exam＝tsc でない・pcWide＝PC 全体の理由で落ちた試験の依頼・dsOut＝DeepSeek の残高切れで待つ DeepSeek を使う依頼〔#2199〕） */
export type QueueSkip = { label: string; why: string; exam: boolean; pcWide: boolean; dsOut?: boolean };

/** 並びの頭から関所を見て、通った最初の依頼を取る（係の取りの輪の正本・関所は呼ぶ側が渡す）。止まった後の試験の依頼は関所を見ない（tsc は見る） */
export async function pickJob<J extends QueuePickJob>(jobs: ReadonlyArray<J>, gateOf: (j: J) => Promise<{ ok: boolean; why: string }>, env: Env = {}): Promise<{ picked: J | null; whys: string[]; skipped: QueueSkip[] }> {
  const whys: string[] = [];
  const skipped: QueueSkip[] = [];
  let blocked = false;
  let dsBlocked = false; // 2027-01-01 作業員W2（#2199）: 残高切れで落ちた依頼の後ろの DeepSeek を使う依頼は関所を見ずに止める（OpenAI だけの依頼・tsc は関所を見る）
  for (const j of jobs) {
    const exam = !isTscRunner(j);
    if (exam && blocked) continue;
    if (exam && dsBlocked && usesDeepSeekJob(j)) { skipped.push({ label: j.label, why: DS_BEHIND_WHY, exam, pcWide: false, dsOut: true }); continue; }
    const g = await gateOf(j);
    if (g.ok) return { picked: j, whys, skipped };
    whys.push(`${j.label}: ${g.why}`);
    const ds = exam && dsOutWhy(g.why);
    skipped.push(ds ? { label: j.label, why: g.why, exam, pcWide: false, dsOut: true } : { label: j.label, why: g.why, exam, pcWide: exam && blocksQueueWhy(g.why) });
    if (ds) dsBlocked = true;
    else if (headBlocks(j, g.why, env)) blocked = true;
  }
  return { picked: null, whys, skipped };
}

/** 試験の依頼を流す時の log の行。前に並んで PC 全体の理由で落ちた依頼＝「追い越し:」（全部）・依頼だけの理由で飛ばした依頼＝「飛ばした前の依頼」（3本まで）・
 *  DeepSeek の残高切れで待つ依頼＝「残高切れで待つ前の依頼」（DS_LINE_MAX 本まで名と理由・#2199）。tsc を流す時は出さない */
export function pickLogLines(picked: QueuePickJob, skipped: ReadonlyArray<QueueSkip>): string[] {
  if (isTscRunner(picked)) return [];
  const ex = skipped.filter((s) => s.exam && s.label !== picked.label);
  const one = (s: QueueSkip) => `${s.label}: ${s.why}`;
  const pc = ex.filter((s) => s.pcWide);
  const job = ex.filter((s) => !s.pcWide && !s.dsOut);
  const ds = ex.filter((s) => s.dsOut);
  const out: string[] = [];
  if (pc.length) out.push(`追い越し: ${picked.label} が、前に並ぶ ${pc.length}本を PC 全体の理由のまま越えた（${pc.map(one).join("／")}）`);
  if (job.length) out.push(`飛ばした前の依頼（依頼だけの理由・${job.length}本）: ${job.slice(0, 3).map(one).join("／")}${job.length > 3 ? `／ほか ${job.length - 3}本` : ""}`);
  // 2027-01-01 作業員W2（#2199）: 残高切れで待つ DeepSeek を使う依頼（追い越しでない＝統括役「OpenAI だけの依頼は流す」）。見張り queueHeadOrderOf が名で対の後ろを探すので名は DS_LINE_MAX 本まで全部
  if (ds.length) out.push(`残高切れで待つ前の依頼（DeepSeek を使う・${ds.length}本・OpenAI だけの依頼は流す）: ${ds.slice(0, DS_LINE_MAX).map(one).join("／")}${ds.length > DS_LINE_MAX ? `／ほか ${ds.length - DS_LINE_MAX}本` : ""}`);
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

// ─── DeepSeek の残高切れ（2027-01-01 作業員W2・台帳 #2199・統括役 01/01 7時台の決め）─────────────
//   01/01 の実物（本番の DB の llm_usage_logs・model deepseek）: 残高が 06:21 JST に尽き、21:21:54Z が最後の 200。21:21:55Z からの試験の呼び出しは
//   全部 status 0・alt_failed（402 の番号は残らない・rt-main-1231 の後ろと rt-on-1231 の分で 374行）。係は 21:28:08Z に rt-on-1231 を流し、
//   22:00:03Z まで32分すべて失敗した（null 27/29）。本番の 402 の行（http_402）は流した後の 21:28:35Z が最初。費用の見張りの控えは 21:43:08Z に $0。
//   統括役:「402（残高切れ）は PC 全体の理由の1つにする（DeepSeek を使う依頼は止め、OpenAI だけの依頼は流す）」「#2199 の印の出所は「ウ」」と条件
//   「DeepSeek を使う依頼は「残高 < max($1, その依頼の capUsd)」なら流さない（途中で切れる回を始めない）・止まった時の「待つ:」の行に残高と線」
//   「一番新しい印で決める（402 の行＝切れ・200 の行＝開く・残高の読み）・残高の口は10分に1回まで」「llm-alt-provider の status の意味は変えない」。
//   ① 印: 残高の口の読めた答え（ds-balance-read・10分に1回まで）と、llm_usage_logs の DeepSeek の 200／402 の一番新しい1行（status 0 の失敗は印にしない）。
//      402 の行が読みより新しい＝切れ。200 の行が読みより新しく、読みが $0 以下（または読みが無い）＝開く（入金の後・額は次の読みで分かる）。ほかは読みの額で決める。
//   ② 線: max($1, その依頼の capUsd)。読みの額から、読みに入っていないかもしれない DeepSeek の依頼の上限（読みの時刻から反映の遅れ BALANCE_LAG_MIN 分だけ前より後に
//      終わった回・読みの後に始めた回）を引いて比べる（10分の古さと反映の遅れの間に2本続けて流して途中で切れない）。
//   ③ 取りの輪: 残高切れで落ちた依頼の後ろの DeepSeek を使う依頼は関所を見ずに止める（pickJob の dsBlocked）。OpenAI だけの依頼・tsc・読むだけは関所を見て流す。
//      流した時の log は「残高切れで待つ前の依頼」（「追い越し:」と別＝見張り queueHeadOrderOf は理由 ds で数え、対の版が同じなら赤にしない）。
//   止める: EXAM_DS_BALANCE_GATE=off（関所の印も取りの輪の止めも前の形）
export const DS_OUT_WHY_HEAD = "DeepSeek の残高切れ";
/** 線の下限（統括役 01/01「max($1, その依頼の capUsd)」） */
export const DS_BALANCE_FLOOR_USD = 1;
/** 残高切れで落ちた依頼の後ろで関所を見ずに止めた DeepSeek の依頼の理由（取りの輪の skipped だけ・「待つ:」の行には出さない） */
export const DS_BEHIND_WHY = "前の依頼と同じ（DeepSeek の残高切れ・関所を見ない）";
/** 「残高切れで待つ前の依頼」の行に名を出す数 */
export const DS_LINE_MAX = 12;
export function dsBalanceGateOn(env: Env = {}): boolean { return !off(env, "EXAM_DS_BALANCE_GATE"); }
export function dsOutWhy(why: string): boolean { return String(why ?? "").startsWith(DS_OUT_WHY_HEAD); }

/**
 * DeepSeek を少しでも呼ぶ依頼か（統括役 01/01「probe は LLM_TEST_MODE=deepseek-all で、少しでも DeepSeek を呼びます」「st2-gold-luna-0101（OpenAI）は今夜積んでよい」）。
 *   統括役 01/01 7時台の足し:「ブレインを OpenAI にした依頼も、DeepSeek を使う依頼として数えてください」「EXAM_BRAIN_PROVIDER だけで決めないでください。
 *   LLM_TEST_MODE=deepseek-all（既定も含む）なら DeepSeek を使う依頼です。DeepSeek を1回も呼ばない形が台本の作りで確かな時だけ外してください」。
 *   W1 の読み（01/01 07:36・f60-off-1231＝deepseek-all でブレインだけ OpenAI）: 判定 exam_judge 17回・conductor_intake 9回・aix_desk_command 7回・aix_desk_consult 4回が
 *   DeepSeek に行き、402 で null（依頼と「言ってはいけない事」の判定が付かない＝off／on の比べが読めない）。
 *   係は LLM_TEST_FINAL_CLAUDE=1 でない依頼にいつも LLM_TEST_MODE=deepseek-all を付ける（runTsx）＝env の印では外さない（ブレインの送り先・書き手の送り先・最後の Claude でも外さない）。
 *   tsc・読むだけ＝呼ばない。brain-exam（runner の無い依頼も＝係の既定）＝呼ぶ。cmd＝cmds が全部 DS_FREE_CMDS の形の時だけ呼ばない（st2 の Luna）・ほか（cmds が無いも）＝呼ぶ
 */
export function usesDeepSeekJob(j: { runner?: string; readOnly?: boolean; env?: Record<string, string> | null; cmds?: ReadonlyArray<string> | null }): boolean {
  if (j.runner === "tsc" || j.runner === "tsc-remote") return false;
  if (j.runner === "cmd" && j.readOnly) return false;
  if (j.runner !== "cmd") return true;
  const cs = j.cmds ?? [];
  return !(cs.length > 0 && cs.every((c) => dsFreeCmdWhy(c) != null));
}

/** st2-send-gate の st2ProviderOf が openai と読むモデルの名前の形（係の関所は app の読み込みを持たない＝同じ形を写す・試験 ds-balance-gate が一致を見る） */
const ST2_OPENAI_MODEL_RE = /^gpt-[a-z0-9][a-z0-9.-]*$/;
/**
 * DeepSeek を1回も呼ばない形が台本の作りで確かな cmd（統括役 01/01 7時台）。依頼の cmds が全部この形の時だけ「DeepSeek を使わない依頼」（1つでも外れれば使う）。
 *   足す時は訳と、台本の字の点検（試験 ds-balance-gate の ⑨＝LLM を呼ぶ所がその1か所だけ・送り先が引数で決まる）を必ず足す
 */
export const DS_FREE_CMDS: ReadonlyArray<{ script: string; argsOk: (args: ReadonlyArray<string>) => boolean; why: string }> = [
  {
    script: "scripts/st2-move-predict.ts",
    // 台本の arg("model") は初めの --model= を読む＝1つだけの時に限る（2つ・無い〔既定 deepseek-flash〕は使う側）
    argsOk: (a) => { const m = a.filter((x) => x.startsWith("--model=")); return m.length === 1 && ST2_OPENAI_MODEL_RE.test(m[0].slice("--model=".length).trim().toLowerCase()); },
    why: "第2の竹内の台本（#1639）: LLM を呼ぶのは st2Send の1か所だけで、送り先はモデルの名前で決まる（st2ProviderOf）＝--model=gpt-* は OpenAI の道だけ（判定も前を作る子も無い・0円の物差しは LLM を呼ばない）",
  },
];
/** cmd の1行が DeepSeek を1回も呼ばない形なら訳（違えば null）。割り方は係と同じ splitCmdArgs */
export function dsFreeCmdWhy(cmd: string): string | null {
  const a = splitCmdArgs(String(cmd ?? ""));
  const script = (a[0] ?? "").replace(/\\/g, "/").replace(/^\.\//, "");
  const hit = DS_FREE_CMDS.find((x) => x.script === script);
  return hit && hit.argsOk(a.slice(1)) ? hit.why : null;
}

/** 残高の口の読めた答え（ds-balance-read の readable・usd null は読めていない） */
export type DsReading = { at: string; usd: number | null };
/** llm_usage_logs の DeepSeek の1行（created_at と status だけ） */
export type DsRow = { at: string; status: number };
/** 印に使う1行＝200 か 402 の一番新しい行（status 0 の失敗〔alt_failed・no_response〕は印にしない＝統括役「status の意味は変えない」・係の DB の読みも同じ絞り） */
export function dsLastRowOf(rows: ReadonlyArray<DsRow>): DsRow | null {
  let best: DsRow | null = null;
  for (const r of rows) {
    if (r.status !== 200 && r.status !== 402) continue;
    const t = Date.parse(r.at);
    if (!Number.isFinite(t)) continue;
    if (!best || t > Date.parse(best.at)) best = r;
  }
  return best;
}

/** 印の答え。out＝切れ（402 の行が一番新しい）・amount＝読みの額で決める・open＝開く（入金の後の 200・額は分からない）・none＝印が無い（止めない） */
export type DsState = { kind: "out" | "amount" | "open" | "none"; usd: number | null; by: "row402" | "row200" | "reading" | "none"; reading: DsReading | null; row: DsRow | null };
/** 一番新しい印で決める（統括役 01/01）。同じ時刻は読みを使う */
export function dsStateOf(reading: DsReading | null, row: DsRow | null): DsState {
  const r = reading && typeof reading.usd === "number" && Number.isFinite(reading.usd) && Number.isFinite(Date.parse(reading.at)) ? reading : null;
  const w = row && (row.status === 200 || row.status === 402) && Number.isFinite(Date.parse(row.at)) ? row : null;
  if (w && (!r || Date.parse(w.at) > Date.parse(r.at))) {
    if (w.status === 402) return { kind: "out", usd: r ? r.usd : null, by: "row402", reading: r, row: w };
    if (!r || (r.usd ?? 0) <= 0) return { kind: "open", usd: null, by: "row200", reading: r, row: w };
  }
  if (r) return { kind: "amount", usd: r.usd, by: "reading", reading: r, row: w };
  return { kind: "none", usd: null, by: "none", reading: null, row: w };
}

/** 係が流した DeepSeek を使う依頼の1回（上限の和を読みの額から引く・係の中だけで持つ） */
export type DsRun = { label: string; startMs: number; endMs: number | null; capUsd: number | null };
/** 読みに入っていないかもしれない DeepSeek の依頼の上限の和（読みの時刻から lagMs だけ前より後に終わった回・まだ流れている回。上限の無い回は $1 で数える） */
export function dsReservedUsd(runs: ReadonlyArray<DsRun>, readingAtMs: number, lagMs: number): number {
  let s = 0;
  for (const x of runs) {
    if (x.endMs != null && x.endMs <= readingAtMs - lagMs) continue;
    s += typeof x.capUsd === "number" && Number.isFinite(x.capUsd) && x.capUsd > 0 ? x.capUsd : DS_BALANCE_FLOOR_USD;
  }
  return Math.round(s * 100) / 100;
}
/** その依頼の線＝max($1, capUsd) */
export function dsLineUsd(capUsd: number | null | undefined): number {
  return Math.max(DS_BALANCE_FLOOR_USD, typeof capUsd === "number" && Number.isFinite(capUsd) && capUsd > 0 ? capUsd : 0);
}
const usd2 = (x: number) => `$${(Math.round(x * 100) / 100).toFixed(2)}`;
const jstHm = (iso: string | null | undefined) => (iso && Number.isFinite(Date.parse(iso)) ? new Date(Date.parse(iso) + 9 * 3_600_000).toISOString().slice(5, 16).replace("-", "/").replace("T", " ") : "?");
/** 印の1行（係の log・知らせ） */
export function dsStateLine(s: DsState): string {
  if (s.kind === "out") return `402 の行 ${jstHm(s.row?.at)}${s.reading ? `・残高の口 ${jstHm(s.reading.at)} ${usd2(s.reading.usd ?? 0)}` : ""}`;
  if (s.kind === "open") return `200 の行 ${jstHm(s.row?.at)}（読みの後・入金の後と読む・額は次の読みで分かる）`;
  if (s.kind === "amount" && s.reading) return `残高 ${usd2(s.usd ?? 0)}（${jstHm(s.reading.at)} の読み）`;
  return "印なし（残高の口も DeepSeek の 200／402 の行も無い＝止めない）";
}

/**
 * 係の関所: DeepSeek を使う依頼を残高切れで止める理由（純・止めない時 null）。頭は DS_OUT_WHY_HEAD（取りの輪の dsBlocked が見る）・残高と線を出す（統括役「待つ:」の行に残高と線）
 */
export function dsBalanceHoldWhy(j: { capUsd?: number | null; runner?: string; readOnly?: boolean; env?: Record<string, string> | null }, s: DsState, o: { runs?: ReadonlyArray<DsRun>; lagMs?: number; env?: Env } = {}): string | null {
  if (!dsBalanceGateOn(o.env ?? {}) || !usesDeepSeekJob(j)) return null;
  const line = dsLineUsd(j.capUsd);
  const lineTxt = `線 ${usd2(line)}＝max($1, この依頼の上限 ${typeof j.capUsd === "number" && j.capUsd > 0 ? usd2(j.capUsd) : "なし"})`;
  const tail = "＝DeepSeek を使う依頼は入金の後の初めの読みで流す・OpenAI だけの依頼は流す（止める EXAM_DS_BALANCE_GATE=off）";
  if (s.kind === "out") return `${DS_OUT_WHY_HEAD}（${dsStateLine(s)}・${s.reading ? "" : "残高の口は読めていない・"}${lineTxt}）${tail}`;
  if (s.kind !== "amount" || !s.reading || s.usd == null) return null;
  const reserved = dsReservedUsd(o.runs ?? [], Date.parse(s.reading.at), o.lagMs ?? BALANCE_LAG_MIN * 60_000);
  const eff = Math.round((s.usd - reserved) * 100) / 100;
  if (eff >= line) return null;
  return `${DS_OUT_WHY_HEAD}（残高 ${usd2(s.usd)}${reserved > 0 ? `−読みに入っていない DeepSeek の依頼の上限 ${usd2(reserved)}＝${eff < 0 ? "$0 未満" : usd2(eff)}` : ""}・${jstHm(s.reading.at)} の読み ＜ ${lineTxt}）${tail}`;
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
