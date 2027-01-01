// scripts/lib/exam-cost-gate.ts — 試験の費用の門（回す前の見込み・上限・安い時間・前を作る側の費用の足し込み）。純関数だけ（LLM も DB も使わない）
//
// 2026-11-05 作業員8（竹内さん「試験さらに効率よく、質も高く、費用抑えれるような形」→ 統括役の5つの了承の 1・5）:
//   測った事（11/04〜05・DeepSeek の単価で）:
//     - 前（main）を作る子が 11/04 $35.3・11/05 昼まで $15.8＝依頼の側（11/04 $3.5）の約10倍。作業員の報告の費用に入っていなかった
//       （brain-exam.ts の終わりは「費用は上の『前』の実行の終わりに出ている」と書くだけ）
//     - 子の 4,543回のうち 1,587回が平日の倍の時間（JST 10-13・15-19）
//     - 子は 1問 4回が 250問回（費用の 77%）。そのうち 4回とも同じ答えが少なくとも 139
//   この門は、①回す前に「前も含めた」見込みを出す ②上限を超える依頼は分ける／夜に回す／止める ③報告に前を作る側の費用を足す、を1か所で決める。
//   KB: a62a4164（使い回し）・4c91ffd9（試験のブレインが何を何回）・e9d2303e（pass^k・回帰）・d57f27eb（3組・全問は最後に1回）
import { isDeepseekPeakAt } from "../../app/lib/llm-price";
import { EXAM_DEEPSEEK_DAILY_CAP_USD, examOpenaiNightCapUsd } from "./exam-budget-canon";

// ─── 2026-11-19 作業員H（統括役の頼み・試験の無駄は最優先）: 前だけ流れて今が流れない形を、始める前に止める ───
//   11/19 夜の M1118n-* の4本（$6.29）: --select=rag の選びが入口（setupLlmTest）の前で止まり、全部の問題（290問）に切り替わった
//   → 前（main）を作る子に残りの上限を丸ごと渡したので、前が上限まで使い、今の側は 0問（比べた 0/0）。
//   ①前と今を1回ずつ回すだけでも残りの上限を超えるなら回さない（費用0・理由を返す）
//   ②前を作る子の上限から、今の側の分（1問1回の見込み・残りの半分まで）を取っておく
/** 係が「回さなかった（費用0）」と読む印（brain-exam が出し、exam-conductor が拾う） */
export const EXAM_REFUSAL_TAG = "⛔ 試験を回さない（費用0）:";
export function examRefusalLine(why: string): string { return `${EXAM_REFUSAL_TAG} ${why.replace(/\s+/g, " ").trim()}`; }
/** 出力から「回さない」の理由を読む（無ければ null） */
export function examRefusalOf(text: string): string | null {
  const i = text.lastIndexOf(EXAM_REFUSAL_TAG);
  if (i < 0) return null;
  const line = text.slice(i + EXAM_REFUSAL_TAG.length).split(/\r?\n/)[0].trim();
  return line || "理由なし";
}
/**
 * 2026-11-21 作業員H（統括役の頼み・竹内さんの決め「1晩の上限は全員で $10」）: 積む時に、その晩に積んだ依頼の上限（cap・無ければ見込み）の合計を見て、
 *   新しい依頼で超えるなら積まない。晩は「直近の JST 12時から」（夜の 22〜9時の試験は同じ晩に入る）。止める EXAM_NIGHT_CAP_USD=off（既定 10）
 *   2026-12-28 統括役（#1953）: 既定は正本（exam-budget-canon の EXAM_DEEPSEEK_DAILY_CAP_USD・竹内さんの決め d2c52b34「deepsheekも１日１０ドルまで」）。
 *     OpenAI の依頼はここに入れず、OpenAI の晩の上限（examOpenaiNightCapUsd・openaiNightJobOf）で別に数える
 */
export function nightCapUsd(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): number | null {
  const v = (env.EXAM_NIGHT_CAP_USD ?? "").trim().toLowerCase();
  if (v === "off" || v === "0") return null;
  const n = Number(v || String(EXAM_DEEPSEEK_DAILY_CAP_USD));
  return Number.isFinite(n) && n > 0 ? n : EXAM_DEEPSEEK_DAILY_CAP_USD;
}
export { examOpenaiNightCapUsd };
/** 晩の始まり（直近の JST 12:00・ms） */
export function nightStartMs(nowMs: number): number {
  const jst = nowMs + 9 * 3600_000;
  const d = new Date(jst);
  const noon = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 12) - 9 * 3600_000;
  return nowMs >= noon ? noon : noon - 86_400_000;
}
/**
 * 2026-12-26 統括役（台帳 #1829・W1 12/26 の発見）: 依頼の晩は「作った時刻」でなく「流す晩」で決める（純関数）。
 *   旧: 晩は 12時で切るので、昼の12時より前に積んだ今夜の依頼（--night・--not-before＝22時から）は前の晩に数えられ、
 *   今夜の上限の合計（nightBudgetGate）に入らなかった（12/26 10:42 に積んだ fair-1226 の3本 $7.91 が今夜の合計に見えない）。
 *   新: --not-before はその時刻から（作った時刻より前なら作った時刻）・--night（夜だけ）は JST 9〜22時に当たる時刻をその日の 22時へ寄せる（0〜9時は今の晩のまま）。
 *   止める EXAM_NIGHT_AT=off（作った時刻で数える今まで通り）
 */
export function nightAtMs(j: { createdAt: string; notBefore?: string | null; nightOnly?: boolean | null }, env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): number {
  const c = Date.parse(j.createdAt);
  if (!Number.isFinite(c) || (env.EXAM_NIGHT_AT ?? "").trim().toLowerCase() === "off") return c;
  const nb = j.notBefore ? Date.parse(j.notBefore) : NaN;
  let t = Number.isFinite(nb) ? Math.max(c, nb) : c;
  if (j.nightOnly) {
    const d = new Date(t + 9 * 3600_000), h = d.getUTCHours();
    if (h >= 9 && h < 22) t = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 22) - 9 * 3600_000;
  }
  return t;
}
export type NightJob = { label: string; createdAt: string; usd: number;
  /** 2026-12-26 統括役（#1829）: 流す晩の時刻（nightAtMs・ISO）。無ければ createdAt で数える（今まで通り） */
  nightAt?: string;
  /** 2026-11-30 作業員A（EXAM_GATE_ACTUAL_RATIO）: 依頼の状態・見込み・終わった依頼の実際の額（比を作る元・無ければ今まで通り） */
  state?: "done" | "running" | "queued"; planUsd?: number | null; actualUsd?: number | null;
  /** 2026-12-24 W2: runner=cmd の依頼（見込みは cmdJobPlanUsd・実際の比は掛けない＝比は brain-exam の見込みの当たり方） */
  kind?: "cmd" };

/**
 * 2026-11-30 作業員A（輪の表 費用の④つなぎ・統括役の決め: EXAM_GATE_ACTUAL_RATIO・既定 off・段階で読む・試験の係の側だけ）:
 *   晩の上限の関所は、まだ流れていない依頼を見込みで数える（11/21: 実際 約 $2 の晩を見込みで $19.80 と数えた）。竹内さんの上限は実際の額。
 *   前の nights 晩に終わった依頼の 実際÷見込み の比（minJobs 本以上・0.2〜1.5 に丸める）を、まだ流れていない依頼と新しい依頼の見込みに掛ける。
 *   比が作れない時は null（今まで通り）
 */
export const ACTUAL_RATIO_MIN = 0.2, ACTUAL_RATIO_MAX = 1.5;
export function actualRatioOf(jobs: ReadonlyArray<NightJob>, nowMs: number, o: { nights?: number; minJobs?: number } = {}): { ratio: number | null; n: number; planUsd: number; actualUsd: number } {
  const nights = o.nights ?? 3, minJobs = o.minJobs ?? 3;
  const from = nightStartMs(nowMs) - nights * 86_400_000, to = nightStartMs(nowMs);
  const xs = jobs.filter((j) => j.state === "done" && (j.planUsd ?? 0) > 0 && j.actualUsd != null && Number.isFinite(j.actualUsd) && Date.parse(j.createdAt) >= from && Date.parse(j.createdAt) < to);
  const plan = xs.reduce((s, j) => s + (j.planUsd as number), 0), act = xs.reduce((s, j) => s + Math.max(0, j.actualUsd as number), 0);
  if (xs.length < minJobs || plan <= 0) return { ratio: null, n: xs.length, planUsd: plan, actualUsd: act };
  const r = Math.min(ACTUAL_RATIO_MAX, Math.max(ACTUAL_RATIO_MIN, act / plan));
  return { ratio: Math.round(r * 100) / 100, n: xs.length, planUsd: Math.round(plan * 100) / 100, actualUsd: Math.round(act * 100) / 100 };
}
/** 比を掛けた晩の関所（純関数）: 終わった依頼はそのまま（実際の額）・まだの依頼と新しい依頼は 見込み×比 */
export function nightBudgetGateRatio(jobs: ReadonlyArray<NightJob>, newUsd: number, nowMs: number, cap: number | null, ratio: number): { go: boolean; usedUsd: number; why: string } {
  const scaled = jobs.map((j) => (j.state && j.state !== "done" && j.kind !== "cmd" ? { ...j, usd: Math.max(0, Number(j.usd) || 0) * ratio } : j));
  const g = nightBudgetGate(scaled, newUsd * ratio, nowMs, cap);
  return { ...g, why: `${g.why}（見込み×実際の比 ${ratio}）` };
}
export function nightBudgetGate(jobs: ReadonlyArray<NightJob>, newUsd: number, nowMs: number, cap: number | null): { go: boolean; usedUsd: number; why: string } {
  if (cap == null) return { go: true, usedUsd: 0, why: "晩の上限なし" };
  const start = nightStartMs(nowMs);
  const seen = new Set<string>();
  let used = 0;
  for (const j of jobs) {
    // 2026-12-26 統括役（#1829）: 流す晩（nightAt）で数える・次の晩以降に流す依頼は今夜に入れない
    const t = Date.parse(j.nightAt ?? j.createdAt);
    if (!Number.isFinite(t) || t < start || t >= start + 86_400_000 || seen.has(j.label)) continue;
    seen.add(j.label);
    used += Math.max(0, Number(j.usd) || 0);
  }
  const after = used + Math.max(0, newUsd);
  if (after > cap) return { go: false, usedUsd: used, why: `この晩（${new Date(start + 9 * 3600_000).toISOString().slice(5, 10)} 12時から）に積んだ依頼の上限の合計 $${used.toFixed(2)}＋この依頼 $${newUsd.toFixed(2)} ＞ 晩の上限 $${cap.toFixed(2)}（全員で）` };
  return { go: true, usedUsd: used, why: `晩の合計 $${after.toFixed(2)} ≤ $${cap.toFixed(2)}` };
}

/**
 * 2026-12-24 作業員W2（台帳 #1625・統括役 12/24「1晩 $10 の上限は、1回ごとでなく、その日の実際の呼び出しの合計で見る」）:
 *   積む時の関所（nightBudgetGate）は、この晩に「積んだ」依頼（作った時刻が晩の始めより後）の見込み・結果の額で数える＝晩より前に積んだ追いつきの依頼・
 *   前を作る子の呼び出し・係の外の試験は入らない。12/20 の晩は llm_usage_logs の試験の実際の呼び出しが $14.8（exam_runs の額は $12.53）で上限 $10 を越えた。
 *   流す前に「晩の始め（JST 12時）からの実際の呼び出しの額（route が script: の行）＋この依頼の見込み」で見る（純関数・実際の額を読めない時は止めない）
 */
export function nightActualGate(o: { actualUsd: number | null; newUsd: number; cap: number | null; nowMs: number }): { go: boolean; why: string } {
  if (o.cap == null) return { go: true, why: "晩の上限なし" };
  if (o.actualUsd == null || !Number.isFinite(o.actualUsd)) return { go: true, why: "晩の実際の額を読めない（止めない）" };
  const add = Math.max(0, Number(o.newUsd) || 0), after = o.actualUsd + add;
  const from = new Date(nightStartMs(o.nowMs) + 9 * 3600_000).toISOString().slice(5, 10);
  // 理由は「晩の実際の額」で始める＝この依頼だけの理由（exam-queue-flow.jobSpecificWhy）: 見込みの小さい後ろの依頼は流れる（最後の Claude の1日の上限と同じ扱い）
  if (after > o.cap) return { go: false, why: `晩の実際の額（${from} 12時から）: 試験の実際の呼び出し $${o.actualUsd.toFixed(2)}＋この依頼の見込み $${add.toFixed(2)} ＞ 晩の上限 $${o.cap.toFixed(2)}（llm_usage_logs の route が script: の行）` };
  return { go: true, why: `晩の実際 $${o.actualUsd.toFixed(2)}＋見込み $${add.toFixed(2)} ≤ $${o.cap.toFixed(2)}` };
}

export type BaseNowGate ={ go: true; reserveNowUsd: number; why: string } | { go: false; why: string };
/**
 * 前（main）を作る前の確かめ。capUsd＝この回の上限（無ければ確かめない）、spentUsd＝もう使った額、
 * baseRuns＝前を作る問題×回、nowProblems＝今の側の問題の数（今は少なくとも1問1回）。
 */
export function baseNowGate(o: { capUsd: number | null; spentUsd: number; baseRuns: number; nowProblems: number; unitUsd?: number }): BaseNowGate {
  if (o.capUsd == null || !Number.isFinite(o.capUsd)) return { go: true, reserveNowUsd: 0, why: "上限なし" };
  const unit = o.unitUsd ?? 0.03;
  const left = Math.max(0, o.capUsd - Math.max(0, o.spentUsd));
  const base = Math.max(0, o.baseRuns) * unit, now = Math.max(0, o.nowProblems) * unit;
  if (o.nowProblems <= 0) return { go: false, why: "今の側の問題が0（前だけ作っても比べられない）" };
  if (base + now > left) {
    return { go: false, why: `前を作る ${o.baseRuns}回（約 $${base.toFixed(2)}）＋今の ${o.nowProblems}問×1回（約 $${now.toFixed(2)}）＞ 残りの上限 $${left.toFixed(2)}＝前だけ流れて今が流れない形になる（問題を絞る・--only で名指し・分ける・--cap-usd を上げる）` };
  }
  const reserveNowUsd = Math.min(now, left / 2);
  return { go: true, reserveNowUsd, why: `前 約 $${base.toFixed(2)}＋今 約 $${now.toFixed(2)} ≤ 残り $${left.toFixed(2)}・前の子の上限から今の分 $${reserveNowUsd.toFixed(2)} を取っておく` };
}

/** 1問の見込みの材料 */
export type CostItem = {
  id: string;
  /** この依頼で回す回数 */
  reps: number;
  /** 前の観測の1回あたりの費用（無ければ unitUsd） */
  usdPerRep?: number | null;
  /** 前（main）の答えが無く、子が作る必要があるか */
  needsBase?: boolean;
  /** 前を作る時の回数（無ければ reps） */
  baseReps?: number;
  /** 録音・取り置きで呼ばずに済む見込みの割合（0〜1・無ければ 0） */
  replayRate?: number | null;
};
export type CostEstimate = {
  calls: { request: number; base: number };
  usd: { request: number; base: number; total: number };
  /** 今が倍の時間なら、夜（倍でない時間）に回した時の額 */
  usdOffPeak: number;
  peakNow: boolean;
};

const clamp01 = (x: number | null | undefined) => (Number.isFinite(x as number) ? Math.min(1, Math.max(0, Number(x))) : 0);

/** 回す前の見込み（回数×1回の費用×録音の外れの率・前を作る側も足す）。peak は DeepSeek の倍の時間 */
export function estimateExamCost(items: CostItem[], opts: { unitUsd?: number; at?: string | number | Date } = {}): CostEstimate {
  const unit = opts.unitUsd ?? 0.03;
  const peakNow = isDeepseekPeakAt(opts.at ?? Date.now());
  const mult = peakNow ? 2 : 1;
  let rq = 0, bs = 0, cr = 0, cb = 0;
  const seen = new Set<string>();
  for (const it of items) {
    if (seen.has(it.id)) continue; // 同じ id は1つ（点検表 13: 同じ問題を2回足して回数が倍）
    seen.add(it.id);
    const per = (it.usdPerRep ?? unit) * (1 - clamp01(it.replayRate));
    const reps = Math.max(0, Math.floor(it.reps));
    cr += reps; rq += per * reps;
    if (it.needsBase) { const br = Math.max(0, Math.floor(it.baseReps ?? it.reps)); cb += br; bs += per * br; }
  }
  const base = rq + bs;
  return { calls: { request: cr, base: cb }, usd: { request: rq * mult, base: bs * mult, total: base * mult }, usdOffPeak: base, peakNow };
}

export type GateVerdict =
  | { go: true; why: string }
  | { go: false; action: "night" | "split" | "stop"; why: string; parts?: string[][] };

/**
 * 上限の門。cap＝この依頼の上限（$）。
 *   - 見込みが上限の内 → 回す
 *   - 倍の時間で、夜なら上限の内 → 夜へ（急ぎの印 urgent なら回す）
 *   - 夜でも超える → 上限に収まる塊に分ける（回帰の必須 mustIds は最初の塊に入れる）。1問でも超えるなら止める
 */
export function costGate(items: CostItem[], est: CostEstimate, opts: { capUsd: number; urgent?: boolean; mustIds?: string[]; unitUsd?: number }): GateVerdict {
  const cap = opts.capUsd;
  if (est.usd.total <= cap) return { go: true, why: `見込み $${est.usd.total.toFixed(2)} ≤ 上限 $${cap.toFixed(2)}` };
  if (est.peakNow && est.usdOffPeak <= cap) {
    if (opts.urgent) return { go: true, why: `倍の時間だが急ぎ（夜なら $${est.usdOffPeak.toFixed(2)}・今 $${est.usd.total.toFixed(2)}）` };
    return { go: false, action: "night", why: `今は倍の時間（$${est.usd.total.toFixed(2)}）・夜なら $${est.usdOffPeak.toFixed(2)} ≤ 上限` };
  }
  const unit = opts.unitUsd ?? 0.03;
  const costOf = (it: CostItem) => { const per = (it.usdPerRep ?? unit) * (1 - clamp01(it.replayRate)); return per * (Math.max(0, it.reps) + (it.needsBase ? Math.max(0, it.baseReps ?? it.reps) : 0)); };
  const must = new Set(opts.mustIds ?? []);
  const ordered = [...items.filter((x) => must.has(x.id)), ...items.filter((x) => !must.has(x.id))];
  const parts: string[][] = []; let cur: string[] = [], sum = 0;
  for (const it of ordered) {
    const c = costOf(it);
    if (c > cap) return { go: false, action: "stop", why: `${it.id} だけで $${c.toFixed(2)} ＞ 上限 $${cap.toFixed(2)}（回数か段を見直す）` };
    if (sum + c > cap && cur.length) { parts.push(cur); cur = []; sum = 0; }
    cur.push(it.id); sum += c;
  }
  if (cur.length) parts.push(cur);
  return { go: false, action: "split", why: `見込み $${est.usdOffPeak.toFixed(2)}（夜）＞ 上限 $${cap.toFixed(2)} → ${parts.length}つに分ける`, parts };
}

/**
 * 揺れの記録で回数を決める（KB e9d2303e・a62a4164②）。
 *   history＝この問題の前の合否（新しい順でなくてよい）。回帰の必須（直った問題）は最低2回、揺れる問題は k 回、安定は1回。
 *   前を作る側（base）も同じ考えで回数を決める＝子の「1問4回」（費用の 77%）を、安定な問題で1回にする。
 */
export function repsFor(history: boolean[], opts: { k?: number; minObs?: number; regression?: boolean } = {}): number {
  const k = Math.max(1, opts.k ?? 3), minObs = Math.max(1, opts.minObs ?? 3);
  if (history.length < minObs) return opts.regression ? Math.max(2, k) : k; // 分からない＝揺れる扱い
  const allSame = history.every((x) => x === history[0]);
  if (allSame) return opts.regression ? 2 : 1;
  return k;
}

/** pass^k（毎回通る）と pass@k（1回でも通る）。自動送信の候補は pass^k で見る（KB e9d2303e④） */
export function passK(results: boolean[]): { n: number; passAll: boolean; passAny: boolean; rate: number } {
  const n = results.length, p = results.filter(Boolean).length;
  return { n, passAll: n > 0 && p === n, passAny: p > 0, rate: n ? p / n : 0 };
}

/**
 * 段を最小にする（統括役 11/05・了承）: 判断だけを見る依頼は brain（下書き・最終チェック・aix_desk を回さない）。
 *   11/04〜05 の前の子の費用は brain_full＋brain_fresh が約 80%・下書きの段（final_check 5種・名札なし・aix_desk）が約 15%。
 *   group＝依頼の組（d57f27eb の3組）。文の組（返信の文・AIX の文）だけ draft。diffStage＝exam-scope の --stage=diff の答え（無ければ draft＝安全側）
 */
export function decideStage(input: { group?: "brain" | "reply" | "aix" | null; diffStage?: "brain" | "draft" | "none" | null }): "brain" | "draft" {
  if (input.group === "reply" || input.group === "aix") return "draft";
  if (input.group === "brain") return "brain";
  if (input.diffStage === "brain" || input.diffStage === "none") return "brain";
  return "draft";
}

/** 試験の中で省いてよい名札（答えを変えない・記録だけ）。入口の統括が組み合わせを決め始めたら conductor_intake は外す（intakeDecides=true） */
export function skippableActions(opts: { intakeDecides?: boolean } = {}): string[] {
  return [...(opts.intakeDecides ? [] : ["conductor_intake"]), "brain_fresh_claude"];
}

/**
 * 最後の Claude の確かめが要るか（統括役 11/05 了承の (a)(b)(c)・test_protocol_brain「場面ごとに1〜2回」）。
 *   (a) ブレインの指示・材料の文を変える直しで既定 on にする → 触る場面ごとに1問×1回
 *   (b) 記録だけ・文の組だけ → 要らない
 *   (c) DeepSeek で確かな悪化が出た問題・本番の Claude と試験の DeepSeek の割れが大きい場面（splitRate＜0.7）の問題 → 1回
 */
export function claudeCheckPlan(input: {
  kind: "brain-text" | "record-only" | "text-only";
  defaultOn: boolean;
  scenes: Array<{ scene: string; problems: string[]; splitAgree?: number | null }>;
  worseSure?: string[];
  maxCalls?: number;
}): { ids: string[]; why: string } {
  const ids = new Set<string>();
  const why: string[] = [];
  if (input.kind === "brain-text" && input.defaultOn) { for (const s of input.scenes) if (s.problems[0]) ids.add(s.problems[0]); why.push(`(a) 場面ごとに1問 ${ids.size}`); }
  for (const id of input.worseSure ?? []) ids.add(id);
  if (input.worseSure?.length) why.push(`(c) 確かな悪化 ${input.worseSure.length}`);
  const low = input.scenes.filter((s) => s.splitAgree != null && s.splitAgree < 0.7);
  for (const s of low) if (s.problems[0]) ids.add(s.problems[0]);
  if (low.length) why.push(`(c) 割れの大きい場面 ${low.map((s) => s.scene).join("・")}`);
  const cap = input.maxCalls ?? 20; // brain-exam の --allow-many-claude の線（20回）と同じ
  const out = [...ids].slice(0, cap);
  if (!out.length) return { ids: [], why: input.kind === "brain-text" ? "既定 off のまま＝要らない" : "(b) 記録だけ・文の組だけ＝要らない" };
  return { ids: out, why: why.join("・") + (ids.size > cap ? `（上限 ${cap} で切った）` : "") };
}

/**
 * 依頼の費用の報告に、前（main）を作った子の費用を足す（統括役 11/05「作業員の報告の費用に、前を作る側の分も入るように」）。
 *   childRoutes＝llm_usage_logs の route ごとの $（script:brain-exam-main-<commit7>-<cfg>-<run>）。baseRuns＝この依頼が起こした子の runLabel（main-…-r…）。
 *   子の runLabel が分からない時は、同じ commit・構成の子のうち依頼の時間の内に始まった物を足す（推定の印を付ける）。
 */
export function attributeBaseCost(req: { label: string; usd: number; commit7: string; cfg: string; startMs: number; endMs: number; baseRuns?: string[] },
  childRoutes: Array<{ route: string; usd: number; firstMs: number }>): { usd: number; baseUsd: number; total: number; runs: string[]; estimated: boolean } {
  const re = /^script:brain-exam-(main-([0-9a-f]{7})-([0-9a-f]{10})-([rp]\w+))$/;
  const rows = childRoutes.map((r) => ({ ...r, m: re.exec(r.route) })).filter((r) => r.m);
  let picked: typeof rows; let estimated = false;
  if (req.baseRuns?.length) picked = rows.filter((r) => req.baseRuns!.includes(r.m![1]));
  else { estimated = true; picked = rows.filter((r) => r.m![2] === req.commit7 && r.m![3] === req.cfg && r.firstMs >= req.startMs && r.firstMs <= req.endMs); }
  const baseUsd = picked.reduce((s, r) => s + r.usd, 0);
  return { usd: req.usd, baseUsd, total: req.usd + baseUsd, runs: picked.map((r) => r.m![1]), estimated };
}

/**
 * 2026-11-21 作業員H（統括役の頼み）: 晩の上限の数えを「済んだ依頼は実際の費用・まだ流れていない依頼は見込み」にする。
 *   旧は上限（cap）の合計で数え、11/21 夜は実際 約 $2 の依頼が $19.80 と数えられて3組を積めなかった（--force で越えた）。
 *   done＝済み（結果の usd があればそれ）・running/queued＝見込み（planUsd → cap → 問題×回×単価）。結果の usd は "$0.321" の形でも数でもよい
 */
export function budgetUsdOf(j: { state: "done" | "running" | "queued"; resultUsd?: string | number | null; planUsd?: number | null; capUsd?: number | null; problems: number; repeat?: number | null; unitUsd?: number }): number {
  const unit = j.unitUsd ?? 0.03;
  const est = j.planUsd ?? j.capUsd ?? Math.max(1, j.problems) * Math.max(1, j.repeat ?? 1) * unit;
  if (j.state !== "done") return Math.max(0, Number(est) || 0);
  const r = typeof j.resultUsd === "number" ? j.resultUsd : Number(String(j.resultUsd ?? "").replace(/[^0-9.]/g, ""));
  return Number.isFinite(r) && String(j.resultUsd ?? "").trim() !== "" ? Math.max(0, r) : Math.max(0, Number(est) || 0);
}
/** 分けた依頼の1本の見込み（全体の見込みを問題の数で割る） */
export function partPlanUsd(totalPlanUsd: number | null | undefined, partProblems: number, totalProblems: number): number | undefined {
  if (totalPlanUsd == null || !Number.isFinite(totalPlanUsd) || totalProblems <= 0) return undefined;
  return Number((totalPlanUsd * partProblems / totalProblems).toFixed(4));
}

// ─── 2026-12-24 W2（統括役の頼み・KB 9e0ef8e5 改善の流れの詰まり）: 晩の上限の関所が runner=cmd の依頼を数えていなかった ───
//   12/23 の晩の実物: 係の列の cmd（rt-main-1223・rt-on-1223 は上限 $5 ずつ・夜の基準）は数えに入らず、数えたのは brain-exam の2本（見込み $1.02）だけ。
//     関所は cmd を積む時に呼ばれもしない（exam-conductor の brain-exam の枝の中だけ）。12/01〜24 の cmd の依頼 92本のうち --read-only でなく上限も無い物が29本
//     （実際 $4.34・$2.67 の組あり＝EXAM_MAX_USD が渡らず止まらない）。
//   ① 数える: cmd の依頼も晩の上限に入れる（nightJobOf）。済み＝結果の実際の額・まだ＝1本ずつ「見込みと上限の小さい方」の合計（cmdJobPlanUsd）
//      1本の見込み（cmdLineEstimateUsd）: brain-exam の行は 問題（--only）×回（--repeat・無ければ1）×単価×（--baseline=main で --baseline-only でない時は前と今の2）・
//      他の台本は行の --cap-usd。見込みが出ない行は依頼の上限（係は EXAM_MAX_USD を1本ずつ渡す＝1本の上限）・それも無い行は1本 $2（CMD_LINE_DEFAULT_USD）
//      OpenAI の目（env EXAM_BRAIN_PROVIDER=openai）は数えない（統括役の決め 12/10「OpenAI の額は試験の $5〜10 とは別に数える」・exam-night-openai-eye）・--read-only は $0
//      夜の基準（night-base-<日>・上限 $12）は上限でなく 見込み×NIGHT_BASE_PLAN_RATIO（使い回しで7晩の実際は見込みの 0.34 以下）
//   ② 積む時: LLM を呼ぶ cmd（--read-only でない）に --cap-usd が無ければ積まない（cmdCapMissing・--force で越える＝1本 $2 で数える）。
//      既定の見込みを付けて積む方にしなかった訳: 見込みは数えるだけで実際の費用を止めない（上限が無いと EXAM_MAX_USD が渡らず、12/10 の $4.34 のように走り切る）。
//      上限を書けば「数える額」と「止める額」が同じ1つになる
//   止める: EXAM_NIGHT_CAP_CMD=off（cmd を数えない・積む時に断らない＝12/23 までの形）
export const CMD_LINE_DEFAULT_USD = 2;
/** 夜の基準（係が 21時に積む night-base-<日>・exam-base-pin.nightBaseJobDue）は同じ main の答えを使い回すので、見込みをこの倍で数える。
 *  12/15〜12/21 の7晩の 実際÷見込み（問題×4回×$0.03）は 0.0075〜0.34（12/16 の36問 $1.46／見込み $4.32 が一番高い）。
 *  倍を掛けないと、基準1本（40問なら見込み $4.8）で晩の半分が埋まり、積む依頼が --force に流れる（11/21 の cap の合計で数えた晩と同じ形）。
 *  冷えた晩（main が変わった直後）に越えても、流れの点検の exam_night_cost_cap が実費で赤にする */
export const NIGHT_BASE_PLAN_RATIO = 0.35;
export const nightCapCmdOn = (env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}) => (env.EXAM_NIGHT_CAP_CMD ?? "").trim().toLowerCase() !== "off";
/** exam-plan.splitCmdArgs と同じ割り方（exam-plan がこの門を読むので写した＝引用符の塊は1つ） */
const splitCmdLine = (line: string) => (line.match(/(?:[^\s"]*"[^"]*")+[^\s"]*|\S+/g) ?? []).map((x) => x.replace(/"/g, ""));
/** cmd の1本（"scripts/x.ts --a=1"）の見込み（$）。出せない時は null */
export function cmdLineEstimateUsd(line: string, o: { unitUsd: number; draftUnitUsd: number }): number | null {
  const a = splitCmdLine(line);
  const get = (k: string) => a.find((x) => x.startsWith(`--${k}=`))?.slice(k.length + 3) ?? "";
  if (a[0] === "scripts/brain-exam.ts") {
    const n = get("only").split(",").filter(Boolean).length;
    if (!n) return null; // 全問・RAG の選び＝問題の数が分からない
    const rep = Math.max(1, Number(get("repeat") || "1") || 1);
    const sides = get("baseline").startsWith("main") && !a.includes("--baseline-only") ? 2 : 1;
    return n * rep * sides * (get("stage") === "draft" ? o.draftUnitUsd : o.unitUsd);
  }
  const c = Number(get("cap-usd"));
  return Number.isFinite(c) && c > 0 ? c : null;
}
export type CmdJobLite = { cmds?: string[] | null; capUsd?: number | null; readOnly?: boolean | null; env?: Record<string, string> | null; label?: string | null };
export type CmdPlanHow = "read_only" | "openai" | "plan" | "cap" | "default";
/** まだ流れていない cmd の依頼の見込み（$）と、どう数えたか（1本でも既定なら default・上限で数えた行があれば cap） */
export function cmdJobPlanUsd(j: CmdJobLite, o: { unitUsd: number; draftUnitUsd: number; defaultLineUsd?: number }): { usd: number; how: CmdPlanHow } {
  if (j.readOnly) return { usd: 0, how: "read_only" };
  if (String(j.env?.EXAM_BRAIN_PROVIDER ?? "").trim().toLowerCase() === "openai") return { usd: 0, how: "openai" };
  const cap = typeof j.capUsd === "number" && Number.isFinite(j.capUsd) && j.capUsd > 0 ? j.capUsd : null;
  const def = o.defaultLineUsd ?? CMD_LINE_DEFAULT_USD;
  const lines = (j.cmds ?? []).filter(Boolean);
  const ratio = /^night-base-/.test(String(j.label ?? "")) ? NIGHT_BASE_PLAN_RATIO : 1;
  let usd = 0; let how: CmdPlanHow = "plan";
  for (const c of lines.length ? lines : [""]) {
    const est0 = c ? cmdLineEstimateUsd(c, o) : null;
    const est = est0 == null ? null : est0 * ratio;
    if (est != null) usd += cap != null ? Math.min(est, cap) : est;
    else if (cap != null) { usd += cap; if (how === "plan") how = "cap"; }
    else { usd += def; how = "default"; }
  }
  return { usd: Number(usd.toFixed(4)), how };
}
/** 積む時の断り: LLM を呼ぶ cmd（--read-only でない）に上限が無い時の理由（無ければ null） */
export function cmdCapMissing(j: CmdJobLite): string | null {
  if (j.readOnly) return null;
  if (typeof j.capUsd === "number" && Number.isFinite(j.capUsd) && j.capUsd > 0) return null;
  return "cmd の依頼に --cap-usd が無い（1本ずつ EXAM_MAX_USD として渡り、晩の上限にも数える額）。LLM を呼ばない台本なら --read-only を付ける";
}
export type QueueJobLite = CmdJobLite & { label: string; createdAt: string; runner?: string | null; only?: string | null; repeat?: number | null; planUsd?: number | null;
  /** 2026-12-26 統括役（#1829）: 流す晩を決める（--night・--not-before） */ nightOnly?: boolean | null; notBefore?: string | null;
  /** 2026-12-26 統括役（W1 の指摘）: 段（brain・draft）＝係がすべて OpenAI かを見る（brainExamAllOpenai） */ stage?: string | null };
/** 2026-12-26 統括役（#1829）: 流す晩の時刻を ISO で（作った時刻が読めない時は付けない＝今まで通り createdAt で数える） */
function nightAtIsoOf(j: QueueJobLite): { nightAt?: string } {
  const t = nightAtMs(j);
  return Number.isFinite(t) ? { nightAt: new Date(t).toISOString() } : {};
}
/**
 * 2026-12-26 統括役（W1 の指摘「OpenAI の brain-exam の依頼が $10 に数えられる」・統括役の決め 12/10「OpenAI の額は試験の $5〜10 とは別に数える」・竹内さんの決め 07d4d82a「OpenAI は毎晩 $20 まで」）:
 *   brain-exam の依頼で使う係がすべて OpenAI の物（ブレインが openai で、段が brain か書き手も openai）は晩の上限に数えない（cmd の OpenAI の目と同じ）。
 *   書き手が DeepSeek の draft の依頼は今まで通り全部を見込みで数える（書き手の分だけに分けない＝多めに数える側）。OpenAI の額は余りの関所（exam-openai-spare）と1回ごとの歯止めが見る
 */
export function brainExamAllOpenai(j: { env?: Record<string, string> | null; stage?: string | null }): boolean {
  const is = (k: string) => String(j.env?.[k] ?? "").trim().toLowerCase() === "openai";
  return is("EXAM_BRAIN_PROVIDER") && (String(j.stage ?? "brain").trim().toLowerCase() !== "draft" || is("EXAM_WRITER_PROVIDER"));
}
/** 列のファイル1つを晩の上限の数えの1行に（純関数）。brain-exam は今まで通り（budgetUsdOf）・cmd は cmdOn の時だけ・tsc 等は null */
export function nightJobOf(j: QueueJobLite, state: "done" | "running" | "queued", resultUsd: string | number | null | undefined, o: { unitUsd: number; draftUnitUsd: number; cmdOn: boolean; defaultLineUsd?: number; realSplit?: boolean }): NightJob | null {
  const runner = j.runner || "brain-exam";
  const act = state === "done" ? (typeof resultUsd === "number" ? resultUsd : Number(String(resultUsd ?? "").replace(/[^0-9.]/g, ""))) : NaN;
  const hasAct = state === "done" && String(resultUsd ?? "").trim() !== "" && Number.isFinite(act);
  if (runner === "brain-exam") {
    // 係がすべて OpenAI＝済んでも数えない（別に数える）・実際の比（actualRatioOf）にも入れない
    if (brainExamAllOpenai(j)) return { label: j.label, createdAt: j.createdAt, ...nightAtIsoOf(j), usd: 0, state, planUsd: null, actualUsd: null };
    const n = String(j.only ?? "").split(",").filter(Boolean).length || 8;
    const usd = budgetUsdOf({ state, resultUsd: resultUsd ?? null, planUsd: j.planUsd ?? null, capUsd: j.capUsd ?? null, problems: n, repeat: j.repeat, unitUsd: o.unitUsd });
    return { label: j.label, createdAt: j.createdAt, ...nightAtIsoOf(j), usd, state, planUsd: j.planUsd ?? null, actualUsd: hasAct ? act : null };
  }
  if (runner !== "cmd" || !o.cmdOn) return null;
  const p = cmdJobPlanUsd(j, o);
  // 2026-12-31 作業員W2（台帳 #2037）: OpenAI の目でも、済んで結果に OpenAI の分の欄（usdOpenai）がある物（realSplit＝係が resultUsd に usd−OpenAI を渡す）は
  //   実の払い（判定の DeepSeek 等）を数える＝OpenAI の晩（openaiNightJobOf）が OpenAI の分だけを数えるのと合わせて、どちらの上限にも入らない額を作らない。
  //   欄の無い前の結果・まだの依頼は今まで通り 0（usd が OpenAI か DeepSeek か分からない・OpenAI の晩が usd の全部を多めの側で数える）
  const oaReal = p.how === "openai" && o.realSplit === true && hasAct;
  const usd = p.how === "read_only" ? 0 : p.how === "openai" ? (oaReal ? Math.max(0, act) : 0) : hasAct ? Math.max(0, act) : p.usd; // OpenAI の目は済んでも数えない（別に数える）・#2037 の分けがある時は実の払いだけ
  return { label: j.label, createdAt: j.createdAt, ...nightAtIsoOf(j), usd, state, planUsd: null, actualUsd: null, kind: "cmd" };
}

// ─── 2026-12-28 統括役（台帳 #1953・竹内さんの決め d2c52b34「試験のopenai１日１０ドルまで」・正本 exam-budget-canon）: OpenAI を OpenAI の晩の上限で数える ───
//   今まで: OpenAI の依頼（brain-exam の名指し・cmd の EXAM_BRAIN_PROVIDER=openai）は晩の上限（DeepSeek と Claude・$10）に $0 で数え、
//     OpenAI は余りの関所（exam-openai-spare・名指しの回は EXAM_PROVIDER_AUTO=on の時だけ止める）と月の試験の線（$450）だけが見ていた
//     ＝1晩の OpenAI に上限が無く、12/27 は試験の OpenAI が $68。見込みも DeepSeek の単価だった（cat1943-on 見込み $1.50・実際 $4.83）。
//   理解の書面: ①形＝順に行う手の1つ（積む時の関所に「OpenAI の晩の合計」を1つ足す）。分かれ道ではない（OpenAI を使わない依頼は今まで通り）。
//     ②前提＝前: 依頼が OpenAI を使うか（isOpenaiNightJob）が決まる。後: 積む／積まない。
//       数える額＝済み: 結果の OpenAI の額（usdOpenai・無ければ usd＝判定の DeepSeek も入る多めの側）・まだ: 依頼の上限（--cap-usd＝流す時に EXAM_MAX_USD として渡り、
//       録音の層が OpenAI の単価で数えた額が届いたら次の問題の前で止まる＝数える額と止める額が1つ・見込みの単価に頼らない）。上限の無い古い依頼は1行 $2（多めの側）。
//       OpenAI を使わない依頼も、済んだ物の OpenAI の分（余りの道＝審査の事情の網の呼び出し）は数える。例外＝上限なし（EXAM_OPENAI_NIGHT_CAP_USD=off）・--force。
//     ③入れ物＝晩の上限の関所（nightBudgetGate）をそのまま使い、数える一覧だけ OpenAI の物にする（晩の切り方・流す晩 nightAt は同じ）。
//     ④言い直し: 試験に使う OpenAI は1晩 $10 まで。依頼の上限の合計で積む前に止める。
/** 依頼が OpenAI を使う物か（brain-exam のブレインか書き手が openai・cmd の EXAM_BRAIN_PROVIDER=openai で --read-only でない） */
export function isOpenaiNightJob(j: QueueJobLite): boolean {
  const is = (k: string) => String(j.env?.[k] ?? "").trim().toLowerCase() === "openai";
  const runner = j.runner || "brain-exam";
  if (runner === "brain-exam") return is("EXAM_BRAIN_PROVIDER") || is("EXAM_WRITER_PROVIDER");
  if (runner === "cmd") return !j.readOnly && is("EXAM_BRAIN_PROVIDER");
  return false;
}
/**
 * 2026-12-31 作業員W2（台帳 #2037・統括役 12/31 08:44）: 係の out.log（台本の出力・前の回の分も足す）から費用の2つを読む（純関数・exam-conductor.summarize から移した・読みは1字も同じ）。
 *   usd＝llm-test-harness の終わりの行「DeepSeek・Jev 等 N回 $X」の合計（OpenAI も入る・Claude は入らない）・usdOpenai＝そのうち「うち OpenAI N回 $Y」の合計
 *   （OpenAI を1回でも呼ぶと harness が必ず出す）。どちらも 0 は null。brain-exam の係も cmd の係も同じ読み＝cmd の結果にも usdOpenai を書く（前は usd だけ）
 */
export function examOutUsdOf(out: string): { usd: string | null; usdOpenai: string | null } {
  const usd = [...out.matchAll(/DeepSeek・Jev 等 \d+回 \$([0-9.]+)/g)].map((m) => Number(m[1])).reduce((a, x) => a + x, 0);
  const oa = [...out.matchAll(/うち OpenAI \d+回 \$([0-9.]+)/g)].map((m) => Number(m[1])).reduce((a, x) => a + x, 0);
  return { usd: usd ? `$${usd.toFixed(3)}` : null, usdOpenai: oa ? `$${oa.toFixed(3)}` : null };
}
/** 2026-12-31 作業員W2（台帳 #2037）: 済んだ結果の json に OpenAI の分の欄（usdOpenai＝null か額）があるか。cmd の係は 12/31 から書く・欄の無い前の結果は false（分けが分からない） */
export function resultHasOpenaiSplit(res: { usdOpenai?: unknown } | null | undefined): boolean {
  return res != null && res.usdOpenai !== undefined;
}
const usdNum = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : Number(String(v ?? "").replace(/[^0-9.]/g, ""));
  return String(v ?? "").trim() !== "" && Number.isFinite(n) ? Math.max(0, n) : null;
};
/**
 * 2027-01-01 作業員W1（台帳 #2192・統括役 01/01 03:4x「「費用の行が無い・読めない」と「0 と読めた」を分けてください。0 と読めた時だけ 0 で数え、
 *   読めない時は今のまま上限で数えます（安全側）」）: examOutUsdOf は「どちらも 0 は null」（結果の json の欄・前の形と1字も同じ）なので、
 *   費用の行が「0回 $0.0000」と出た依頼と、行が出なかった依頼が、結果の json では同じ null になる。OpenAI の晩（openaiNightJobOf）は null を上限で数えるため、
 *   12/31 の晩は 0 と読めた shd1231 の4本（上限の計 $3.00）も上限で数え、晩の合計が $9.343（正しくは $6.343）になって se1964oa（上限 $2）を積めなかった。
 *   ここでは out.log の文字だけから「費用の行が読めたか」と計を出す（純関数・正規表現は examOutUsdOf と同じ・丸めない）。
 *   read＝「DeepSeek・Jev 等 N回 $X」の行が1つ以上あり、その行と「うち OpenAI N回 $Y」の行の額が全部数として読める（$1.2.3 等の崩れは読めない）
 */
export function examOutCostReadOf(out: string | null | undefined): { read: boolean; usd: number; usdOpenai: number } {
  const text = String(out ?? "");
  const ds = [...text.matchAll(/DeepSeek・Jev 等 \d+回 \$([0-9.]+)/g)].map((m) => Number(m[1]));
  const oa = [...text.matchAll(/うち OpenAI \d+回 \$([0-9.]+)/g)].map((m) => Number(m[1]));
  const read = ds.length > 0 && ds.every(Number.isFinite) && oa.every(Number.isFinite);
  const sum = (xs: number[]) => xs.reduce((a, x) => a + x, 0);
  return { read, usd: read ? sum(ds) : 0, usdOpenai: read ? sum(oa) : 0 };
}
/** 2027-01-01 作業員W1（#2192）: 済んだ結果の終わりの番号が全部 0 か（cmd の係は codes・brain-exam の係は code）。どちらも無い・0 でない番号がある時は false
 *  （途中で落ちた脚は費用の行を出さずに終わる恐れ＝「0 と読めた」にしない） */
export function doneCodesAllZero(res: { codes?: unknown; code?: unknown } | null | undefined): boolean {
  if (!res) return false;
  const codes = Array.isArray(res.codes) ? res.codes : null;
  const hasCode = res.code !== undefined && res.code !== null;
  if (!codes && !hasCode) return false;
  if (codes && (!codes.length || !codes.every((c) => c === 0))) return false;
  return !hasCode || res.code === 0;
}
type DoneRes = { usd?: unknown; usdOpenai?: unknown; codes?: unknown; code?: unknown };
/**
 * 2027-01-01 作業員W1（#2192）: 済んだ依頼を「0 と読めた」で数えるか（純関数・係の out.log は readOut を呼んだ時だけ読む）。全部そろった時だけ true:
 *   ① 結果の json の額が両方読めない（usd も usdOpenai も null・空・崩れ＝今は見込み・上限で数えている物だけ）
 *   ② 終わりの番号が全部 0（doneCodesAllZero）
 *   ③ 流す晩が前の晩の始まり以降（晩の関所が数えるのは今の晩と後の晩だけ・済みで額が読めない依頼は列に 351本・out.log 計 29MB〈12/31〉なので古い物は読まない）
 *   ④ out.log の費用の行が読めて計が 0（うち OpenAI も 0）
 *   どれかが欠けたら false＝今まで通り（読めない時は上限・見込み＝安全側）
 */
export function doneZeroReadFor(res: DoneRes | null | undefined, nightAt: number, nowMs: number, readOut: () => string | null): boolean {
  if (!res || usdNum(res.usdOpenai) != null || usdNum(res.usd) != null || !doneCodesAllZero(res)) return false;
  if (!(Number.isFinite(nightAt) && nightAt >= nightStartMs(nowMs) - 86_400_000)) return false;
  const r = examOutCostReadOf(readOut());
  return r.read && r.usd === 0 && r.usdOpenai === 0;
}
/**
 * 2027-01-01 作業員W1（#2192・統括役 01/01 03:5x「nightJobOf も同じ形で、同じ純関数で直せるなら同じ sha で」）: 晩の上限（DeepSeek と Claude の $10・nightJobOf）の1行に
 *   「0 と読めた」を当てる（純関数）。nightJobOf は済んで額が読めない依頼を見込み・上限で数える（brain-exam は budgetUsdOf の見込み・cmd は cmdJobPlanUsd）＝同じ形。
 *   0 と読めた時（doneZeroReadFor）だけ usd 0。actualUsd は触らない（額が読めない済みは null のまま＝見込みと実際の比〈actualRatioOf〉に入らないのは今まで通り）
 */
export function zeroReadNightJob(nj: NightJob | null, zeroRead: boolean): NightJob | null {
  return nj && zeroRead && nj.state === "done" && nj.actualUsd == null ? { ...nj, usd: 0 } : nj;
}
/** 列のファイル1つを OpenAI の晩の上限の数えの1行に（純関数）。数えない物は null。
 *  2027-01-01 作業員W1（#2192）: zeroRead（呼ぶ側が doneZeroReadFor で決める）が true の済みは、結果の json の額が両方読めない時だけ 0 で数える。
 *  false・渡さない呼び方は今まで通り（読めない時は上限） */
export function openaiNightJobOf(j: QueueJobLite, state: "done" | "running" | "queued", res: { usd?: string | number | null; usdOpenai?: string | number | null } | null, zeroRead?: boolean): NightJob | null {
  const head = { label: j.label, createdAt: j.createdAt, ...nightAtIsoOf(j) };
  if (!isOpenaiNightJob(j)) {
    const oa = state === "done" ? usdNum(res?.usdOpenai) : null; // 余りの道の分（済んだ物だけ・まだの物は余りの関所が回数で見る）
    return oa != null && oa > 0 ? { ...head, usd: oa, state, planUsd: null, actualUsd: oa } : null;
  }
  const cap = typeof j.capUsd === "number" && Number.isFinite(j.capUsd) && j.capUsd > 0 ? j.capUsd : null;
  const readAct = state === "done" ? (usdNum(res?.usdOpenai) ?? usdNum(res?.usd)) : null;
  const act = readAct ?? (state === "done" && zeroRead === true ? 0 : null);
  const usd = act ?? cap ?? CMD_LINE_DEFAULT_USD * Math.max(1, (j.cmds ?? []).filter(Boolean).length);
  return { ...head, usd, state, planUsd: null, actualUsd: act };
}
/** 積む時の断り: OpenAI を使う依頼に上限が無い時の理由（無ければ null） */
export function openaiCapMissing(j: QueueJobLite): string | null {
  if (!isOpenaiNightJob(j)) return null;
  if (typeof j.capUsd === "number" && Number.isFinite(j.capUsd) && j.capUsd > 0) return null;
  return "OpenAI を使う依頼に --cap-usd が無い（流す時に EXAM_MAX_USD として渡り、試験の OpenAI の晩の上限〈d2c52b34〉に数える額）";
}
/** まだ流れていない（列の .json の）OpenAI の依頼の上限の合計（その晩の分・余りの関所が取っておく額）。流れている依頼は今夜の実際の額に入るので数えない */
export function openaiQueuedTonightUsd(jobs: ReadonlyArray<NightJob>, nowMs: number): number {
  const start = nightStartMs(nowMs); const seen = new Set<string>(); let usd = 0;
  for (const j of jobs) {
    const t = Date.parse(j.nightAt ?? j.createdAt);
    if (j.state !== "queued" || !Number.isFinite(t) || t < start || t >= start + 86_400_000 || seen.has(j.label)) continue;
    seen.add(j.label); usd += Math.max(0, Number(j.usd) || 0);
  }
  return usd;
}
