// scripts/lib/exit-chain-watch.ts — 出口の数（作ったまま off → 1本ずつ試験 → 朝の判定 → 自動で on）が毎晩動いているかを、流れの点検の1行で見る（純関数＋控えの読み・LLM 0）
//
// 2027-01-02 統括役（台帳 #2253・KB 180ef0ef・竹内さん 01/02「なんで連携できてない土台があるって分かってるんやったら…そのまま放置して俺が聞かれるまで答えへんようになってるんかな」
//   「ちゃんと見つかったんやったら全部反映するまでせえへんとあかへん」）。
//   なぜ: 作ったまま off は 370本あるのに、14日で自動で on は1本だった。作る数・試験の数・直した数は毎朝出ていたが、「出口を通った数」がどこにも無く、止まっている事に誰も気づかなかった。
//   理解の書面: ①形＝鎖（計画 → 積む → 控え → 朝の判定 → 最後の確かめ → on）。どの手が切れても出口が止まる＝手ごとの赤でなく1行に「どの手が切れたか」を出す。
//     ②前提＝入口は計画の控え（exam-cache/exit-plan/<晩>.json）と係の印（auto-<晩>.json）・1本だけの組の控え（one-only/）、出口は quality_daily auto_stage_on:*（自動で on の記録）。例外＝始めた日の前・夜の途中（まだ積む時間）・main の組が無い晩。
//     ③入れ物＝流れの点検の行は状態が3つ（緑・赤・？）だけ＝数は why の字に必ず出す（緑でも見える）。④言い直し:「毎朝、出口を何本通ったかを一番上に出し、1本も通っていなければ、どこで切れたかを言う」。
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { EXIT_PLAN_DIR, type ExitCode } from "./exit-plan";
import type { FlowJudgement, FlowRow } from "./improve-flow-bottlenecks";
import { readOneResults } from "./one-only-files";

/** 係が出口の計画を流し始めた晩（この次の朝の9時から判定する・束がずれたらここもずらす） */
export const EXIT_CHAIN_FROM_NIGHT = "2027-01-02";
/** 計画の控えがこの時間より古ければ「流れていない」 */
export const EXIT_CHAIN_STALE_H = 36;
/** 朝の判定が読むまでの猶予（時間）。これより古い使える控えがあるのに読んだ数が0なら赤 */
export const EXIT_CHAIN_READ_H = 20;
/** 自動で on を数える窓（日）と、0本なら赤にし始める日数 */
export const EXIT_CHAIN_ON_DAYS = 7;
const H = 3_600_000, D = 86_400_000;

export type ExitChainPlan = {
  night: string; /** 一番新しい回の時刻 */ atMs: number; /** その晩に流した回 */ runs: number; /** 今夜の main の組がそろっていた回があった */ mainReady: boolean;
  /** その晩に積んだ名（重ねない） */ queued: number; /** 晩の上限で断られた・ほかの訳で断られた（スイッチの数） */ capRefused: number; refused: Array<{ sw: string; why: string }>;
  counts: Partial<Record<ExitCode, number>>; total: number;
};
export type ExitChainFacts = {
  /** 始めた晩（既定 EXIT_CHAIN_FROM_NIGHT・試験だけが渡す） */ from?: string;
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
export function exitChainPlanOf(night: string, j: { runs?: Array<{ at?: string; mainReady?: boolean; queued?: string[]; refused?: Array<{ sw: string; why: string }> }>; rows?: Array<{ code?: string }> } | null): ExitChainPlan | null {
  const runs = j?.runs ?? [], last = runs[runs.length - 1], atMs = Date.parse(String(last?.at ?? ""));
  if (!Number.isFinite(atMs)) return null;
  const counts: Partial<Record<ExitCode, number>> = {}, queued = new Set(runs.flatMap((r) => r.queued ?? [])), ref = new Map(runs.flatMap((r) => r.refused ?? []).map((r) => [r.sw, r.why]));
  for (const r of j?.rows ?? []) counts[r.code as ExitCode] = (counts[r.code as ExitCode] ?? 0) + 1;
  const isCap = (w: string) => /上限/.test(w);
  return { night, atMs, runs: runs.length, mainReady: runs.some((r) => !!r.mainReady), queued: queued.size, capRefused: [...ref.values()].filter(isCap).length, refused: [...ref].filter(([, w]) => !isCap(w)).map(([sw, why]) => ({ sw, why })), counts, total: (j?.rows ?? []).length };
}

/** 置き場の控えを読む（ファイルだけ・DB 0）。DB の2つ（自動で on の記録・判定の行）は呼ぶ側が渡す */
export function readExitChainFiles(cacheRoot: string, nowMs: number): Pick<ExitChainFacts, "plan" | "offWeekAgo" | "hold" | "ones"> {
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
  };
}

const daysAgo = (day: string, nowMs: number) => Math.round((Date.parse(new Date(nowMs + 9 * H).toISOString().slice(0, 10)) - Date.parse(day)) / D);
/** 出口の数の1行（純関数・緑でも赤でも同じ字を出す） */
export function exitChainLine(f: ExitChainFacts, nowMs: number): string {
  const p = f.plan, on = f.autoOn, n = (d: number) => (on ? new Set(on.filter((x) => daysAgo(x.day, nowMs) < d).map((x) => x.sw)).size : null);
  const names = on ? [...new Set(on.filter((x) => daysAgo(x.day, nowMs) < EXIT_CHAIN_ON_DAYS).map((x) => x.sw))] : [];
  return [
    `自動で on: 今日と昨日 ${n(2) ?? "？"}本・7日 ${n(7) ?? "？"}本・14日 ${n(14) ?? "？"}本${names.length ? `（${names.slice(0, 4).join(",")}${names.length > 4 ? ` ほか${names.length - 4}` : ""}）` : ""}`,
    p ? `作ったまま off ${offOf(p)}本${f.offWeekAgo ? `（7日前 ${f.offWeekAgo.off}）` : ""}` : "計画の控えが無い",
    ...(p ? [`${p.night.slice(5)} の晩に積んだ ${p.queued}本${p.capRefused ? `・上限で断られた ${p.capRefused}` : ""}${p.refused.length ? `・ほかで断られた ${p.refused.length}` : ""}・結果 ${f.ones.last36h}本`, `次の手: 試す ${p.counts.stack ?? 0}・最後の確かめ待ち ${p.counts.wait_final ?? 0}・直す ${(p.counts.fix_worse ?? 0) + (p.counts.reach_fix ?? 0)}・やめる候補 ${p.counts.quit ?? 0}・後の関所で止まる ${p.counts.gate ?? 0}`] : []),
  ].join("｜");
}

/** 判定（純関数）: 切れた手を前から順に1つ言う */
export function exitChainVerdict(f: ExitChainFacts | null | undefined, nowMs: number): FlowJudgement {
  if (!f) return { state: "unknown", why: "出口の数を読めなかった" };
  const from = f.from ?? EXIT_CHAIN_FROM_NIGHT, line = exitChainLine(f, nowMs), bad = (w: string): FlowJudgement => ({ state: "bad", why: `${w}｜${line}` });
  if (nowMs < nightEndMs(from, 9)) return { state: "unknown", why: `${from.slice(5)} の晩から流す（最初の判定は次の朝9時から）｜${line}` };
  const p = f.plan;
  if (!p || nowMs - p.atMs > EXIT_CHAIN_STALE_H * H) return bad(f.hold ? `切れた手: 計画（${f.hold}）` : `切れた手: 計画が流れていない（一番新しい控え ${p ? p.night : "なし"}・線 ${EXIT_CHAIN_STALE_H}時間）`);
  const over = nowMs >= nightEndMs(p.night, 7), can = (p.counts.stack ?? 0) + p.queued;
  if (over && can > 0 && !p.queued) return bad(!p.mainReady ? `切れた手: 積む（今夜の main の組の答えがそろわなかった${f.hold ? `・${f.hold}` : ""}）` : p.capRefused ? "切れた手: 積む（晩の上限に1本も入らなかった）" : `切れた手: 積む（試せる物があるのに1本も積めていない${p.refused[0] ? `・${p.refused[0].sw}: ${p.refused[0].why.slice(0, 80)}` : ""}）`);
  if (f.ones.waiting > 0 && f.judge && f.judge.read + f.judge.dropped === 0) return bad(`切れた手: 朝の判定（使える控え ${f.ones.waiting}本を ${f.judge.day} の判定が1本も読んでいない）`);
  if (f.judge?.codeDefault?.length) return bad(`切れた手: on にする（試験の3つがそろった ${f.judge.codeDefault.join(",")} がコードの既定で on 待ち＝app/lib/switch-stage.ts の段を all に直して出す）`);
  if (f.autoOn && nowMs >= nightEndMs(from, 9) + EXIT_CHAIN_ON_DAYS * D && !f.autoOn.some((x) => daysAgo(x.day, nowMs) < EXIT_CHAIN_ON_DAYS) && can + (p.counts.wait_final ?? 0) > 0) return bad(`切れた手: on にする（${EXIT_CHAIN_ON_DAYS}日で自動で on が0本）`);
  return { state: f.autoOn && f.judge ? "ok" : "unknown", why: f.autoOn && f.judge ? line : `判定の行か自動で on の記録を読めない｜${line}` };
}

export const EXIT_CHAIN_ID = "exit_chain";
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
  }];
}
