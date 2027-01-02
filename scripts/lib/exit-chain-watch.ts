// scripts/lib/exit-chain-watch.ts — 出口の数（作ったまま off → 1本ずつ試験 → 朝の判定 → 自動で on）が毎晩動いているかを、流れの点検の1行で見る（純関数＋控えの読み・LLM 0）
//
// 2027-01-02 統括役（台帳 #2253・KB 180ef0ef・竹内さん 01/02「なんで連携できてない土台があるって分かってるんやったら…そのまま放置して俺が聞かれるまで答えへんようになってるんかな」
//   「ちゃんと見つかったんやったら全部反映するまでせえへんとあかへん」）。
//   なぜ: 作ったまま off は 370本あるのに、14日で自動で on は1本だった。作る数・試験の数・直した数は毎朝出ていたが、「出口を通った数」がどこにも無く、止まっている事に誰も気づかなかった。
//   理解の書面: ①形＝鎖（計画 → 積む → 控え → 朝の判定 → 最後の確かめ → on）。どの手が切れても出口が止まる＝手ごとの赤でなく1行に「どの手が切れたか」を出す。
//     ②前提＝入口は計画の控え（exam-cache/exit-plan/<晩>.json）と係の印（auto-<晩>.json）・1本だけの組の控え（one-only/）、出口は quality_daily auto_stage_on:*（自動で on の記録）。例外＝始めた日の前・夜の途中（まだ積む時間）・main の組が無い晩。
//     ③入れ物＝流れの点検の行は状態が3つ（緑・赤・？）だけ＝数は why の字に必ず出す（緑でも見える）。④言い直し:「毎朝、出口を何本通ったかを一番上に出し、1本も通っていなければ、どこで切れたかを言う」。
// 2027-01-02 作業員W2（台帳 #2233・#2253・統括役 01/02 17時の頼み・竹内さん 01/02 17時台の決め KB cb9a0410「試験用のブレインをちゃんと使うっていうのがもう絶対・無くならないように」）:
//   鎖の頭に「試験のブレイン」の手を足す（外れを1番ずつ読んで予想 → 控え exam-brain/pick-<晩>.json → 出口の計画の applyPicks がその並びで積む）。仲間の行 exam_brain_used（下）と、
//   出口の数の行の「切れた手: 試験のブレイン」（must-see の本数を増やさずに、いつも出る exit_chain の行の中で見える）。赤は4つ（examBrainBreak）:
//   ①計画の晩に1本だけの組を積んだのに控えが無い（前の晩の控えで並べた晩も＝その晩の外れを読んでいない） ②控えは on なのに積んだ組が1本も並び（rank）に無い
//   ③外れを1番も読まない晩（控えの無い晩も）が2晩続く ④控えは on なのに積んだ回が控え無しで並べた（計画の控えの runs[].brain.night が空）。
//   止まり（直ると読んだのに計画の行が後の関所 gate で止まる物）は3本から行に名を出す（赤にしない）。
// 2027-01-02 統括役（KB b3532808・竹内さん 01/02 18時台「試験で外したことは…問題集のようにして…根本的原因を改善して反映した後にももう一回試す」「根本的な部分で分からへんところとかあったら俺に聞く」）:
//   鎖の最初と最後に「外れの問題集」の手を足す（外れた番 → 問題 → 直す行 → 反映 → もう一度試す → 直った）。控え exam-brain/cover-<晩>.json（scripts/lib/miss-cover-run.ts）。
//   仲間の行 miss_cover と、出口の数の行の「切れた手: 外れの問題集」。赤は2つ: ①終わった晩の控えが無い ②直す行も竹内さんへの問いも動いていない番が2晩続けて残っている。
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { blockedPicksOf, PICK_DIR, type PickFile } from "./exam-pick";
import { pickOfJson } from "./exam-pick-score";
import { EXIT_PLAN_DIR, type ExitCode } from "./exit-plan";
import type { FlowJudgement, FlowRow } from "./improve-flow-bottlenecks";
import { oneLabelOf } from "./one-only";
import { readOneResults } from "./one-only-files";

/** 係が出口の計画を流し始めた晩（この次の朝の9時から判定する・束がずれたらここもずらす） */
export const EXIT_CHAIN_FROM_NIGHT = "2027-01-02";
/** 計画の控えがこの時間より古ければ「流れていない」 */
export const EXIT_CHAIN_STALE_H = 36;
/** 朝の判定が読むまでの猶予（時間）。これより古い使える控えがあるのに読んだ数が0なら赤 */
export const EXIT_CHAIN_READ_H = 20;
/** 自動で on を数える窓（日）と、0本なら赤にし始める日数 */
export const EXIT_CHAIN_ON_DAYS = 7;
/** 試験のブレインが控えを書き始める晩（この次の朝9時から判定する・EXIT_CHAIN_FROM_NIGHT と同じ決まり＝束がずれたらここもずらす） */
export const EXAM_BRAIN_FROM_NIGHT = "2027-01-02";
/** 外れを1番も読まない晩（控えの無い晩も0番）がこの数だけ続いたら赤 */
export const EXAM_BRAIN_EMPTY_NIGHTS = 2;
/** 直ると読んだのに止まっている物がこの数からは、行に名を出す（赤にはしない・数だけ） */
export const EXAM_BRAIN_BLOCKED_SHOW = 3;
/** 読む控えの晩の数 */
const EXAM_BRAIN_KEEP = 7;
/** 外れの問題集の控えを書き始める晩（この次の朝9時から判定する・束がずれたらここもずらす） */
export const MISS_COVER_FROM_NIGHT = "2027-01-02";
const H = 3_600_000, D = 86_400_000;

export type ExitChainPlan = {
  night: string; /** 一番新しい回の時刻 */ atMs: number; /** その晩に流した回 */ runs: number; /** 今夜の main の組がそろっていた回があった */ mainReady: boolean;
  /** その晩に積んだ名（重ねない） */ queued: number; /** 晩の上限で断られた・ほかの訳で断られた（スイッチの数） */ capRefused: number; refused: Array<{ sw: string; why: string }>;
  counts: Partial<Record<ExitCode, number>>; total: number;
  /** 積んだ組の名（oneLabelOf の形・試験のブレインの並びと照らす） */ queuedLabels?: string[];
  /** 後の関所で止まる（code gate）スイッチの名（試験のブレインの止まりを数える） */ gates?: string[];
  /** 積んだ回（一番新しい回）が並べに使った試験のブレインの控えの晩（runs[].brain.night）。null＝控え無しで並べた・無い＝積んでいないか前の形の控え */ brainNight?: string | null;
};
/** 試験のブレインの控え1晩分の数（字は持たない＝外れの訳や作る案の字を流れの点検に載せない） */
export type ExamBrainNight = { night: string; mode: string; misses: number; carried: number; failed: number; /** 並び（点の順のスイッチの名） */ rank: string[]; /** 必ず読む物の字数 */ headChars: number };
export type ExamBrainFacts = {
  /** 控えのある晩（古い順・直近 7晩） */ nights: ExamBrainNight[];
  /** 控えはあるが読めない晩（書きかけ・形が違う） */ broken: string[];
  /** 計画の晩の控えで、直ると読んだのに後の関所で止まっている物（exam-pick.blockedPicksOf・点の順） */ blocked: Array<{ sw: string; score: number }>;
  /** 一番新しい朝の答え合わせ（exam-brain/score-<晩>.json） */ score: { night: string; n: number; hit: number } | null;
};
/** 外れの問題集の控え1晩分の数（番の番号と数だけ） */
export type MissCoverNight = { night: string; /** 竹内さんとの一致の外れの番 */ n: number; /** 今の本番の形で当たる（直った見込み） */ fixed: number; /** 人の手を待たずに今夜も試す番（作ってある・揺れ・まだ流していない） */ trying: number; /** 手が止まっている番の番号 */ idle: number[]; /** 竹内さんに聞く番（まだ聞いていない） */ asks: number; /** 反映した後も外れて開け直した行 */ reopened: number };
export type ExitChainFacts = {
  /** 外れの問題集の控え（古い順・直近3晩・readExitChainFiles が読む・無い時は見ない） */ cover?: MissCoverNight[] | null; /** 外れの問題集を始めた晩（試験だけが渡す） */ coverFrom?: string;
  /** 始めた晩（既定 EXIT_CHAIN_FROM_NIGHT・試験だけが渡す） */ from?: string;
  /** 試験のブレインを始めた晩（既定 EXAM_BRAIN_FROM_NIGHT・試験だけが渡す） */ brainFrom?: string;
  /** 試験のブレインの控え（readExitChainFiles が読む・無い時は試験のブレインを見ない） */ brain?: ExamBrainFacts | null;
  plan: ExitChainPlan | null; /** 7日より前の晩で一番新しい控えの off（無ければ null） */ offWeekAgo: { night: string; off: number } | null;
  /** 係の印（その晩は積まないと決めた訳） */ hold: string | null;
  /** 1本だけの組の控え（判定に使える物だけ）: 36時間の内・EXIT_CHAIN_READ_H より古い物（窓7日） */ ones: { last36h: number; waiting: number };
  /** 朝（晩）の判定の一番新しい行が読んだ控えの数（使わなかった数も）・行が無ければ null */ judge: { day: string; read: number; dropped: number; /** 3つがそろったが、表でなくコードの既定を直す待ち */ codeDefault?: string[] } | null;
  /** 自動で on になった名（記録の日つき・14日） */ autoOn: Array<{ day: string; sw: string }> | null;
};

/** その晩が終わったか（翌朝9時を過ぎた）・積む時間が終わったか（翌朝7時を過ぎた） */
const nightEndMs = (night: string, hour: number) => Date.parse(`${night}T00:00:00+09:00`) + D + hour * H;
export const offOf = (p: Pick<ExitChainPlan, "counts" | "total">): number => p.total - (p.counts.live ?? 0);

/** 控え（<晩>.json の中身）→ 事実（純関数） */
export function exitChainPlanOf(night: string, j: { runs?: Array<{ at?: string; mainReady?: boolean; queued?: string[]; refused?: Array<{ sw: string; why: string }>; brain?: { night?: string | null } | null }>; rows?: Array<{ code?: string; sw?: string }> } | null): ExitChainPlan | null {
  const runs = j?.runs ?? [], last = runs[runs.length - 1], atMs = Date.parse(String(last?.at ?? ""));
  if (!Number.isFinite(atMs)) return null;
  const counts: Partial<Record<ExitCode, number>> = {}, queued = new Set(runs.flatMap((r) => r.queued ?? [])), ref = new Map(runs.flatMap((r) => r.refused ?? []).map((r) => [r.sw, r.why]));
  for (const r of j?.rows ?? []) counts[r.code as ExitCode] = (counts[r.code as ExitCode] ?? 0) + 1;
  const isCap = (w: string) => /上限/.test(w);
  const qRun = [...runs].reverse().find((r) => (r.queued ?? []).length > 0), qb = qRun?.brain && typeof qRun.brain === "object" ? qRun.brain : null;
  return { night, atMs, runs: runs.length, mainReady: runs.some((r) => !!r.mainReady), queued: queued.size, capRefused: [...ref.values()].filter(isCap).length, refused: [...ref].filter(([, w]) => !isCap(w)).map(([sw, why]) => ({ sw, why })), counts, total: (j?.rows ?? []).length,
    queuedLabels: [...queued], gates: (j?.rows ?? []).filter((r) => r.code === "gate" && typeof r.sw === "string").map((r) => r.sw as string),
    ...(qb ? { brainNight: typeof qb.night === "string" && /^\d{4}-\d{2}-\d{2}$/.test(qb.night) ? qb.night : null } : {}) };
}

/** 試験のブレインの控え（exam-brain/pick-<晩>.json と score-<晩>.json）を読む（ファイルだけ・DB 0）。止まりは計画の晩の控えと計画の行（gate）で数える */
export function readExamBrainFiles(cacheRoot: string, plan: ExitChainPlan | null): ExamBrainFacts {
  const dir = join(cacheRoot, PICK_DIR), ls = (() => { try { return readdirSync(dir); } catch { return [] as string[]; } })();
  const keys = ls.map((f) => f.match(/^pick-(\d{4}-\d{2}-\d{2})\.json$/)?.[1]).filter((x): x is string => !!x).sort().slice(-EXAM_BRAIN_KEEP);
  const nights: ExamBrainNight[] = [], broken: string[] = [];
  let planPick: PickFile | null = null;
  for (const k of keys) {
    let raw: unknown = null;
    try { raw = JSON.parse(readFileSync(join(dir, `pick-${k}.json`), "utf8")); } catch { /* 書きかけ */ }
    const p = pickOfJson(raw);
    if (!p) { broken.push(k); continue; }
    if (plan && k === plan.night) planPick = p;
    nights.push({ night: k, mode: String((raw as { mode?: unknown }).mode ?? "?"), misses: p.misses.length, carried: p.misses.filter((m) => m.carried).length, failed: p.failed.length, rank: p.rank.map((r) => r.sw), headChars: p.head.chars });
  }
  const gate = new Set(plan?.gates ?? []);
  const blocked = planPick ? blockedPicksOf(planPick, (sw) => (gate.has(sw) ? "後の関所で止まる" : null)).map((r) => ({ sw: r.sw, score: r.score })) : [];
  const sk = ls.map((f) => f.match(/^score-(\d{4}-\d{2}-\d{2})\.json$/)?.[1]).filter((x): x is string => !!x).sort().pop();
  const sj = sk ? (() => { try { return JSON.parse(readFileSync(join(dir, `score-${sk}.json`), "utf8")) as { n?: unknown; hit?: unknown }; } catch { return null; } })() : null;
  return { nights, broken, blocked, score: sk && sj ? { night: sk, n: Number(sj.n) || 0, hit: Number(sj.hit) || 0 } : null };
}

/** 外れの問題集の控え（exam-brain/cover-<晩>.json）を新しい3晩読む。壊れた控えは飛ばす（＝その晩は控えなし） */
export function readMissCoverFiles(cacheRoot: string): MissCoverNight[] {
  const dir = join(cacheRoot, PICK_DIR), ks = (() => { try { return readdirSync(dir).map((f) => f.match(/^cover-(\d{4}-\d{2}-\d{2})\.json$/)?.[1]).filter((x): x is string => !!x).sort().slice(-3); } catch { return [] as string[]; } })();
  return ks.flatMap((night) => {
    try {
      const j = JSON.parse(readFileSync(join(dir, `cover-${night}.json`), "utf8")) as { n?: unknown; idle?: unknown[]; asks?: unknown[]; reopened?: unknown[]; byState?: Record<string, number> }, s = j.byState;
      if (!s || !Array.isArray(j.idle)) return [];
      return [{ night, n: Number(j.n) || 0, fixed: s.fixed_main ?? 0, trying: (s.fixed_off ?? 0) + (s.flaky ?? 0) + (s.need_on ?? 0) + (s.not_run ?? 0), idle: j.idle.map(Number).filter(Number.isFinite), asks: (j.asks ?? []).length, reopened: (j.reopened ?? []).length }];
    } catch { return []; }
  });
}

/** 置き場の控えを読む（ファイルだけ・DB 0）。DB の2つ（自動で on の記録・判定の行）は呼ぶ側が渡す */
export function readExitChainFiles(cacheRoot: string, nowMs: number): Pick<ExitChainFacts, "plan" | "offWeekAgo" | "hold" | "ones" | "brain" | "cover"> {
  const dir = join(cacheRoot, EXIT_PLAN_DIR), read = <T,>(f: string): T | null => { try { return JSON.parse(readFileSync(join(dir, f), "utf8")) as T; } catch { return null; } };
  const nights = (() => { try { return readdirSync(dir).map((f) => f.match(/^(\d{4}-\d{2}-\d{2})\.json$/)?.[1]).filter((x): x is string => !!x).sort(); } catch { return [] as string[]; } })();
  const planOf = (n: string | undefined) => (n ? exitChainPlanOf(n, read(`${n}.json`)) : null);
  const plan = planOf(nights[nights.length - 1]);
  const old = plan ? planOf(nights.filter((n) => Date.parse(n) <= Date.parse(plan.night) - 7 * D).pop()) : null;
  const marks = (() => { try { return readdirSync(dir).map((f) => f.match(/^auto-(\d{4}-\d{2}-\d{2})\.json$/)?.[1]).filter((x): x is string => !!x).sort(); } catch { return [] as string[]; } })(), m = marks.pop();
  const ones = readOneResults(cacheRoot, nowMs).filter((r) => r.ok), age = (at: string) => nowMs - Date.parse(at);
  return {
    plan, offWeekAgo: old ? { night: old.night, off: offOf(old) } : null, hold: m && (!plan || m >= plan.night) ? read<{ hold?: string }>(`auto-${m}.json`)?.hold ?? null : null,
    ones: { last36h: ones.filter((r) => age(r.at) <= 36 * H).length, waiting: ones.filter((r) => age(r.at) > EXIT_CHAIN_READ_H * H).length },
    brain: readExamBrainFiles(cacheRoot, plan),
    cover: readMissCoverFiles(cacheRoot),
  };
}

const daysAgo = (day: string, nowMs: number) => Math.round((Date.parse(new Date(nowMs + 9 * H).toISOString().slice(0, 10)) - Date.parse(day)) / D);
const shiftDay = (day: string, k: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + k * D).toISOString().slice(0, 10);
/** 積む時間が終わった晩（翌朝7時を過ぎた）を新しい順に k 晩（from より前は数えない） */
function endedNights(nowMs: number, from: string, k: number): string[] {
  const out: string[] = [], today = new Date(nowMs + 9 * H).toISOString().slice(0, 10);
  for (let i = 0; i < 14 && out.length < k; i++) { const n = shiftDay(today, -i); if (n < from) break; if (nightEndMs(n, 7) <= nowMs) out.push(n); }
  return out;
}
/** 計画の晩に積んだ組のうち、試験のブレインの並び（rank）にあるスイッチの組の数 */
const fromRankOf = (p: ExitChainPlan | null, k: ExamBrainNight | undefined): number => {
  if (!p || !k) return 0;
  const mmdd = p.night.slice(5).replace("-", ""), rank = new Set(k.rank.map((sw) => oneLabelOf(sw, mmdd)));
  return (p.queuedLabels ?? []).filter((l) => rank.has(l)).length;
};
const blockedText = (xs: ReadonlyArray<{ sw: string }>): string => `止まりを外せば効く ${xs.length}本（${xs.slice(0, 4).map((x) => x.sw).join(",")}${xs.length > 4 ? ` ほか${xs.length - 4}` : ""}）`;
/** 試験のブレインの1行（純関数・緑でも赤でも同じ字） */
export function examBrainLine(f: ExitChainFacts): string {
  const b = f.brain;
  if (!b) return "試験のブレインの控えを読めない";
  const last = b.nights[b.nights.length - 1], p = f.plan, k = p ? b.nights.find((x) => x.night === p.night) : undefined;
  return [
    last ? `試験のブレイン ${last.night.slice(5)}: 外れ ${last.misses}番を読んだ（引き継ぎ ${last.carried}・読めない ${last.failed}）・並び ${last.rank.length}本${last.mode !== "on" ? `（${last.mode}＝並べに使わない）` : ""}・必ず読む物 ${last.headChars}字` : "試験のブレイン: 控えがまだ無い",
    ...(p ? [`${p.night.slice(5)} の晩に積んだ ${(p.queuedLabels ?? []).length}本のうち並びから ${fromRankOf(p, k)}本`] : []),
    ...(b.blocked.length >= EXAM_BRAIN_BLOCKED_SHOW ? [blockedText(b.blocked)] : []),
    b.score ? `答え合わせ ${b.score.night.slice(5)}: 比べた ${b.score.n}組・直った ${b.score.hit}組` : "答え合わせ: まだ無い",
    ...(b.broken.length ? [`読めない控え ${b.broken.map((n) => n.slice(5)).join(",")}`] : []),
  ].join("・");
}
/** 試験のブレインの切れ（純関数・前から順に1つ・無ければ null）。始めた晩の次の朝9時までは見ない */
export function examBrainBreak(f: ExitChainFacts, nowMs: number): string | null {
  const b = f.brain, from = f.brainFrom ?? EXAM_BRAIN_FROM_NIGHT;
  if (!b || nowMs < nightEndMs(from, 9)) return null;
  const by = new Map(b.nights.map((x) => [x.night, x] as const)), p = f.plan;
  const fresh = !!p && nowMs - p.atMs <= EXIT_CHAIN_STALE_H * H && p.night >= from;
  // ① 積んだのに控えが無い（計画は控えを読まずに数の順で並べた）
  //   計画が前の晩の控えで並べた晩（scripts/exit-plan.ts は今夜の控えが無ければ3晩以内の一番新しい控えを使う）も赤＝その晩の外れを読んでいない。訳の字だけ分ける
  if (p && fresh && p.queued > 0 && !by.has(p.night)) {
    const old = p.brainNight && p.brainNight !== p.night ? p.brainNight : null;
    return `控え ${PICK_DIR}/pick-${p.night}.json が${b.broken.includes(p.night) ? "読めない（書きかけか形が違う）" : "無い"}（${p.night.slice(5)} の晩に積んだ ${p.queued}本は${old ? ` ${old.slice(5)} の控えの古い予想で並んだ＝その晩の外れを読んでいない` : "試験のブレインの予想なしで並んだ"}）`;
  }
  // ③ 外れを1番も読まない晩が続く（控えの無い晩も0番）
  const ended = endedNights(nowMs, from, EXAM_BRAIN_EMPTY_NIGHTS);
  if (ended.length >= EXAM_BRAIN_EMPTY_NIGHTS && ended.every((n) => !(by.get(n)?.misses))) return `${EXAM_BRAIN_EMPTY_NIGHTS}晩続けて外れを1番も読んでいない（${ended.map((n) => `${n.slice(5)} ${by.has(n) ? "外れ 0番" : b.broken.includes(n) ? "控えが読めない" : "控えなし"}`).join("・")}）`;
  const k = p && fresh ? by.get(p.night) : undefined, labels = p?.queuedLabels ?? [];
  // ④ 控えは on であるのに、積んだ回が控え無しで並べた（計画の控えの runs[].brain.night が空＝計画が控えを読めなかったか、控えが計画より後にできた）
  if (p && k && k.mode === "on" && p.queued > 0 && p.brainNight === null) return `${p.night.slice(5)} の控えはあるのに、出口の計画が並べに使っていない（積んだ ${p.queued}本の回の runs[].brain.night が空＝控えを読めなかったか、控えが計画より後にできた）`;
  // ② 控えは on なのに、積んだ組が1本も並びに無い（shadow は並べに使わない作り＝見ない）
  if (p && k && k.mode === "on" && labels.length && !fromRankOf(p, k)) return `${p.night.slice(5)} の晩に積んだ ${labels.length}本のどれも試験のブレインの並びに無い（並び ${k.rank.length}本${k.rank.length ? `・頭 ${k.rank.slice(0, 3).join(",")}` : "＝予想が空"}）`;
  return null;
}
/** 仲間の行の判定（純関数） */
export function examBrainVerdict(f: ExitChainFacts | null | undefined, nowMs: number): FlowJudgement {
  if (!f) return { state: "unknown", why: "出口の数を読めなかった（試験のブレインの控えも）" };
  if (!f.brain) return { state: "unknown", why: "試験のブレインの控えを読めなかった" };
  const from = f.brainFrom ?? EXAM_BRAIN_FROM_NIGHT, line = examBrainLine(f);
  if (nowMs < nightEndMs(from, 9)) return { state: "unknown", why: `${from.slice(5)} の晩から読む（最初の判定は次の朝9時から）｜${line}` };
  const brk = examBrainBreak(f, nowMs);
  return brk ? { state: "bad", why: `${brk}｜${line}` } : { state: "ok", why: line };
}
const turnsText = (xs: readonly number[]): string => `${xs.slice(0, 5).map((x) => `#${x}`).join("・")}${xs.length > 5 ? ` ほか${xs.length - 5}` : ""}`;
/** 外れの問題集の1行（純関数・緑でも赤でも同じ字） */
export function missCoverLine(c: readonly MissCoverNight[] | null | undefined): string {
  const l = c?.[c.length - 1];
  return l ? `外れの問題集 ${l.night.slice(5)}: 竹内さんとの外れ ${l.n}番（今の形で当たる ${l.fixed}・今夜も試す ${l.trying}・手が止まっている ${l.idle.length}${l.idle.length ? `＝${turnsText(l.idle)}` : ""}・聞く ${l.asks}・反映した後も外れて開け直した ${l.reopened}）` : "外れの問題集: 控えがまだ無い";
}
/** 外れの問題集の切れ（純関数・無ければ null）。始めた晩の次の朝9時までは見ない */
export function missCoverBreak(f: ExitChainFacts, nowMs: number): string | null {
  const c = f.cover, from = f.coverFrom ?? MISS_COVER_FROM_NIGHT;
  if (!c || nowMs < nightEndMs(from, 9)) return null;
  const ended = endedNights(nowMs, from, 2), by = new Map(c.map((x) => [x.night, x] as const));
  if (ended[0] && !by.has(ended[0])) return `${ended[0].slice(5)} の晩の控え ${PICK_DIR}/cover-${ended[0]}.json が無い＝外れた番が直ったかを試した記録が無い`;
  const a = by.get(ended[0]), b = ended[1] ? by.get(ended[1]) : undefined, still = a && b ? a.idle.filter((x) => b.idle.includes(x)) : [];
  return still.length ? `直す行も竹内さんへの問いも動いていない番が2晩続けて残っている（${turnsText(still)}）` : null;
}
/** 仲間の行の判定（純関数） */
export function missCoverVerdict(f: ExitChainFacts | null | undefined, nowMs: number): FlowJudgement {
  if (!f || !f.cover) return { state: "unknown", why: "外れの問題集の控えを読めなかった" };
  const from = f.coverFrom ?? MISS_COVER_FROM_NIGHT, line = missCoverLine(f.cover);
  if (nowMs < nightEndMs(from, 9)) return { state: "unknown", why: `${from.slice(5)} の晩から書く（最初の判定は次の朝9時から）｜${line}` };
  const brk = missCoverBreak(f, nowMs);
  return brk ? { state: "bad", why: `${brk}｜${line}` } : { state: "ok", why: line };
}
/** 出口の数の1行（純関数・緑でも赤でも同じ字を出す） */
export function exitChainLine(f: ExitChainFacts, nowMs: number): string {
  const p = f.plan, on = f.autoOn, n = (d: number) => (on ? new Set(on.filter((x) => daysAgo(x.day, nowMs) < d).map((x) => x.sw)).size : null);
  const names = on ? [...new Set(on.filter((x) => daysAgo(x.day, nowMs) < EXIT_CHAIN_ON_DAYS).map((x) => x.sw))] : [];
  return [
    `自動で on: 今日と昨日 ${n(2) ?? "？"}本・7日 ${n(7) ?? "？"}本・14日 ${n(14) ?? "？"}本${names.length ? `（${names.slice(0, 4).join(",")}${names.length > 4 ? ` ほか${names.length - 4}` : ""}）` : ""}`,
    p ? `作ったまま off ${offOf(p)}本${f.offWeekAgo ? `（7日前 ${f.offWeekAgo.off}）` : ""}` : "計画の控えが無い",
    ...(p ? [`${p.night.slice(5)} の晩に積んだ ${p.queued}本${p.capRefused ? `・上限で断られた ${p.capRefused}` : ""}${p.refused.length ? `・ほかで断られた ${p.refused.length}` : ""}・結果 ${f.ones.last36h}本`, `次の手: 試す ${p.counts.stack ?? 0}・最後の確かめ待ち ${p.counts.wait_final ?? 0}・直す ${(p.counts.fix_worse ?? 0) + (p.counts.reach_fix ?? 0)}・やめる候補 ${p.counts.quit ?? 0}・後の関所で止まる ${p.counts.gate ?? 0}`] : []),
    // 2027-01-02 作業員W2（#2233）: 試験のブレインの控えを読んだ時だけ（must-see の出口の数の行の中で見える・止まりは3本から名を出す）
    ...(f.brain ? [brainChainText(f.brain, p)] : []),
    ...(f.cover?.length ? [missCoverLine(f.cover)] : []),
  ].join("｜");
}
/** 出口の数の行の中の試験のブレインの字（短い版） */
function brainChainText(b: ExamBrainFacts, p: ExitChainPlan | null): string {
  const last = b.nights[b.nights.length - 1], k = p ? b.nights.find((x) => x.night === p.night) : undefined;
  return `${last ? `試験のブレイン ${last.night.slice(5)} 外れ ${last.misses}番${last.mode !== "on" ? `（${last.mode}）` : ""}` : "試験のブレインの控えなし"}${p ? `・並びから積んだ ${fromRankOf(p, k)}/${(p.queuedLabels ?? []).length}本` : ""}${b.blocked.length >= EXAM_BRAIN_BLOCKED_SHOW ? `・${blockedText(b.blocked)}` : ""}`;
}

/** 判定（純関数）: 切れた手を前から順に1つ言う */
export function exitChainVerdict(f: ExitChainFacts | null | undefined, nowMs: number): FlowJudgement {
  if (!f) return { state: "unknown", why: "出口の数を読めなかった" };
  const from = f.from ?? EXIT_CHAIN_FROM_NIGHT, line = exitChainLine(f, nowMs), bad = (w: string): FlowJudgement => ({ state: "bad", why: `${w}｜${line}` });
  if (nowMs < nightEndMs(from, 9)) return { state: "unknown", why: `${from.slice(5)} の晩から流す（最初の判定は次の朝9時から）｜${line}` };
  const p = f.plan;
  if (!p || nowMs - p.atMs > EXIT_CHAIN_STALE_H * H) return bad(f.hold ? `切れた手: 計画（${f.hold}）` : `切れた手: 計画が流れていない（一番新しい控え ${p ? p.night : "なし"}・線 ${EXIT_CHAIN_STALE_H}時間）`);
  // 2027-01-02 作業員W2（#2233・KB cb9a0410）: 計画の前の手＝試験のブレインの予想（控えを読んだ時だけ見る）
  const brain = f.brain ? examBrainBreak(f, nowMs) : null;
  if (brain) return bad(`切れた手: 試験のブレイン（${brain}）`);
  const cover = missCoverBreak(f, nowMs);
  if (cover) return bad(`切れた手: 外れの問題集（${cover}）`);
  const over = nowMs >= nightEndMs(p.night, 7), can = (p.counts.stack ?? 0) + p.queued;
  if (over && can > 0 && !p.queued) return bad(!p.mainReady ? `切れた手: 積む（今夜の main の組の答えがそろわなかった${f.hold ? `・${f.hold}` : ""}）` : p.capRefused ? "切れた手: 積む（晩の上限に1本も入らなかった）" : `切れた手: 積む（試せる物があるのに1本も積めていない${p.refused[0] ? `・${p.refused[0].sw}: ${p.refused[0].why.slice(0, 80)}` : ""}）`);
  if (f.ones.waiting > 0 && f.judge && f.judge.read + f.judge.dropped === 0) return bad(`切れた手: 朝の判定（使える控え ${f.ones.waiting}本を ${f.judge.day} の判定が1本も読んでいない）`);
  if (f.judge?.codeDefault?.length) return bad(`切れた手: on にする（試験の3つがそろった ${f.judge.codeDefault.join(",")} がコードの既定で on 待ち＝app/lib/switch-stage.ts の段を all に直して出す）`);
  if (f.autoOn && nowMs >= nightEndMs(from, 9) + EXIT_CHAIN_ON_DAYS * D && !f.autoOn.some((x) => daysAgo(x.day, nowMs) < EXIT_CHAIN_ON_DAYS) && can + (p.counts.wait_final ?? 0) > 0) return bad(`切れた手: on にする（${EXIT_CHAIN_ON_DAYS}日で自動で on が0本）`);
  return { state: f.autoOn && f.judge ? "ok" : "unknown", why: f.autoOn && f.judge ? line : `判定の行か自動で on の記録を読めない｜${line}` };
}

export const EXIT_CHAIN_ID = "exit_chain";
export const EXAM_BRAIN_ID = "exam_brain_used";
export const MISS_COVER_ID = "miss_cover";
export function exitChainFlowRows(): FlowRow[] {
  return [{
    id: EXIT_CHAIN_ID,
    label: "出口の数: 作ったまま off が毎晩試験に載り、通った物が自動で on になっている（計画→積む→判定→最後の確かめ→on のどの手も切れていない）",
    must: `計画の控えが ${EXIT_CHAIN_STALE_H}時間の内・試せる物がある晩は1本以上積む・使える控えを次の判定が読む・${EXIT_CHAIN_ON_DAYS}日に1本以上が自動で on`,
    owner: "統括役",
    next: "why の「切れた手」から直す。計画: 係の記録の「出口の計画（#2253）」の行・今夜の main の組（realmiss_nightly）。積む: 断られた訳（exam-cache/exit-plan/<晩>.json の refused・晩の上限なら作業員の組を減らすか上限を相談）。朝の判定: audit-night-results の「1本だけ on の組」の節。on にする: quality_daily auto_stage_refusals の訳",
    kb: ["180ef0ef", "ea6e70ef"],
    ledgerItem: 2253,
    judge: (f) => exitChainVerdict(f.exitChain, f.nowMs),
  }, {
    // 2027-01-02 作業員W2（台帳 #2233・統括役 01/02 17時の頼み「見張りの1行: 試験のブレインが使われた」・KB cb9a0410・56470b45）。must-see には足さない（本数 16 のまま）＝
    //   同じ切れは上の出口の数の行に「切れた手: 試験のブレイン」と出る（must-see はいつもその行を出す）。この行は、ほかの手が先に切れた朝も試験のブレインの数を出す
    id: EXAM_BRAIN_ID,
    label: "試験のブレインが使われた: 毎晩、竹内さんとの一致の外れを1番ずつ読んで「どの off を on にすれば直るか」を予想し、出口の計画がその並びで1本だけの組を積む",
    must: `1本だけの組を積んだ晩は控え ${PICK_DIR}/pick-<晩>.json がある・控えが on の晩は積んだ組の1本以上が予想の並び（rank）から出る・外れを1番も読まない晩が ${EXAM_BRAIN_EMPTY_NIGHTS}晩続かない`,
    owner: "統括役",
    next: `why の訳から直す。控えが無い: 係の記録の晩の費用0の仕事「試験のブレインの読み（#2233）」の段（night-out の exam-pick）・DeepSeek の晩の上限・EXAM_PICK が off でないか。並びに無い: 控えの rank と計画の控え（exit-plan/<晩>.json の rows の code＝並びの頭が後の関所 gate で止まっていないか）。外れ 0番: 控えの failed の訳と外れの元（外れの層の控え exam-cache/miss-layer）。止まり ${EXAM_BRAIN_BLOCKED_SHOW}本から: 止まる訳を外す順に使う`,
    kb: ["cb9a0410", "56470b45", "180ef0ef"],
    ledgerItem: 2233,
    judge: (f) => examBrainVerdict(f.exitChain, f.nowMs),
  }, {
    // 2027-01-02 統括役（KB b3532808・竹内さん 01/02 18時台）: must-see の本数は増やさず、同じ切れは出口の数の行に「切れた手: 外れの問題集」と出る
    id: MISS_COVER_ID,
    label: "外れの問題集: 竹内さんとの一致で外れた番が1番ずつ問題になり、直して本番に入った後にもう一度解けるまで、毎晩の試験から消えない（根が分からない番は竹内さんに聞く）",
    must: `終わった晩の控え ${PICK_DIR}/cover-<晩>.json がある・直す行も竹内さんへの問いも動いていない番が2晩続けて残らない`,
    owner: "統括役",
    next: "控えが無い: 係の記録の晩の費用0の仕事の exam-pick の段（scripts/exam-pick.ts --write の最後に必ず回る）。手が止まっている番: 控えの rows で番ごとの訳を見る → 直す行（台帳・鍵 turn:<番>）を進める・作り直す、正解が揺れる番と根の分からない番は owner_questions（ref_watch_turn_id に番）で竹内さんに聞く。問題が無い番: scripts/realmiss-add-watch.ts --link（もうある問題に結ぶ）か --watch=<番>（作る）",
    kb: ["b3532808", "c13ed800"],
    ledgerItem: 2233,
    judge: (f) => missCoverVerdict(f.exitChain, f.nowMs),
  }];
}
