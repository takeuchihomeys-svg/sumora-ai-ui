// scripts/lib/exit-plan-auto.ts — 出口の計画を係が夜に自分で流す（純関数とファイルの印だけ・LLM なし・DB なし）
//
// 2027-01-02 統括役（台帳 #2253・KB 180ef0ef・竹内さん 01/02「オフをオンにするところのちゃんとやり方」「できる限り自動で自立してできるように」）:
//   今まで: 作ったまま off を試験に載せるのは人（作業員・統括役）の --add だけだった＝計画の台本 scripts/exit-plan.ts があっても、誰も打たない晩は1本も進まない。
//   理解の書面（CLAUDE.md 8）
//   ① 形＝係の輪の中の順に行う手を1つ足す（毎晩の2組を積む → 当てはめの輪を積む → 【出口の計画】 → 晩の費用0の仕事）。手の中は分かれ道:
//      残った依頼の片付け（朝に1回ずつ）／今夜の main の組がまだ＝待つ／main の組が無い晩＝積まない（訳を1回残す）／1本だけの組が列に2本以上＝流れてから次を選ぶ／積む（計画の台本を1回）。
//      合流は「その晩の控え exit-plan/<晩>.json と印 exit-plan/auto-<晩>.json」→ 朝の判定（audit-night-results が控え one-only/ を読む）。
//   ② 前提＝前: 今夜の main の組 rt-main-<MMDD> が終わっている（1本だけの組は main の答えを off の側に使う）・同じ版。後: 依頼 one-…-<MMDD>（夜だけ・優先 5）→ 朝の判定 → 最後の確かめ → 自動で on。
//      例外＝main が流れない晩（関所で止めた・人が外した）・晩の上限で断られた回（45分おいてもう一度＝先の組が終わると取り分が空く）・2つの係（札で1つ）・DeepSeek が流れない 8時からの朝。
//   ③ 入れ物＝係の印は晩ごとに1つ（回の一列）。「まだ」と「無い晩」と「もう十分」は別の訳の字で返す（朝の点検が同じ字を出す）。
//   ④ 言い直し:「毎晩の main の答えがそろったら、人が何もしなくても、効きそうな順に1本ずつ試験に載り続ける。朝に残った分は片付けて、次の晩に選び直す」。
//   止める: EXAM_EXIT_PLAN=off（shadow＝計画の控えだけ作って積まない）・窓 EXAM_EXIT_PLAN_HOUR／EXAM_EXIT_PLAN_LAST_HOUR・その晩だけ <exam-cache>/exit-plan/skip-<晩>
import { closeSync, mkdirSync, openSync, readFileSync, writeFileSync, writeSync } from "node:fs";
import { join } from "node:path";
import { nightKeyOf } from "./exam-night-jobs";
import { EXIT_PLAN_DIR } from "./exit-plan";

type Env = Record<string, string | undefined>;
const H = 3_600_000, MIN = 60_000;

/** 1晩に計画の台本を流す回の上（1回に積むのは EXIT_LIMITS.perCall 本・1晩は perNight 本まで＝台本の側で止まる） */
export const EXIT_AUTO_MAX_RUNS = 12;
/** 列に残る1本だけの組がこの数以下になったら次を選ぶ（前の組の結果を見てから選ぶ・列を空にしない） */
export const EXIT_AUTO_PENDING_MAX = 1;
/** 前の回で積めた時／1本も積めなかった時（上限・積む物が無い）に空ける間（分） */
export const EXIT_AUTO_NEXT_MIN = 5;
export const EXIT_AUTO_RETRY_MIN = 45;
/** DeepSeek の試験が流れない時間の始まりと終わり（JST・係の examDayHoldWhy と同じ 8〜22時） */
export const EXIT_DAY_FROM = 8;
export const EXIT_DAY_TO = 22;
/** 片付けた依頼の名の終わり（withdrawn/ の中で人の取り下げと見分ける） */
export const EXIT_STALE_SUFFIX = ".stale-one";

export type ExitAutoMode = "on" | "shadow" | "off";
export function exitAutoMode(env: Env): ExitAutoMode {
  const v = (env.EXAM_EXIT_PLAN ?? "").trim().toLowerCase();
  return v === "off" ? "off" : v === "shadow" ? "shadow" : "on";
}
const hourOf = (v: string | undefined, d: number) => { const s = (v ?? "").trim(); const n = Number(s); return s !== "" && Number.isInteger(n) && n >= 0 && n <= 23 ? n : d; };
/** 窓（JST）: 既定 22時〜翌7時（7時より後に積むと 8時までに終わらず残る） */
export function exitAutoWindow(env: Env): { start: number; end: number } {
  return { start: hourOf(env.EXAM_EXIT_PLAN_HOUR, 22), end: hourOf(env.EXAM_EXIT_PLAN_LAST_HOUR, 7) };
}
const jstHour = (nowMs: number) => new Date(nowMs + 9 * H).getUTCHours();
export function inExitAutoWindow(nowMs: number, w: { start: number; end: number }): boolean {
  const h = jstHour(nowMs);
  return w.start <= w.end ? h >= w.start && h < w.end : h >= w.start || h < w.end;
}
export const mmddOfKey = (key: string): string => key.slice(5).replace("-", "");

// ─── 列にある1本だけの組 ──────────────────────────
export type OneInQueue = { file: string; label: string; mmdd: string; claimed: boolean };
/** 列の名前から1本だけの組（one-…-MMDD）だけを取る（純関数）。.claimed＝流れている。.held-*・.skipped-* は列の外（数えない） */
export function onesInQueue(names: readonly string[]): OneInQueue[] {
  return names.flatMap((f) => { const m = f.match(/^\d{4}-\d{2}-\d{2}T[\d-]+Z-(one-[a-z0-9-]+-(\d{4}))\.json(\.claimed)?$/); return m ? [{ file: f, label: m[1], mmdd: m[2], claimed: !!m[3] }] : []; });
}
/** 今生きている1本だけの組の MMDD（純関数）: 朝8時までは前の日からの晩・8時からはその日（その日の晩に向けて手で積んだ物は残す） */
export function exitLiveMmdd(nowMs: number): string {
  const d = new Date(nowMs + 9 * H - (jstHour(nowMs) < EXIT_DAY_FROM ? 24 * H : 0));
  return d.toISOString().slice(5, 10).replace("-", "");
}
/** 片付ける依頼（純関数）: 前の晩の main を使う組が列に残った物。流れている物（.claimed）は触らない */
export function exitStaleOnes(names: readonly string[], nowMs: number): string[] {
  const live = exitLiveMmdd(nowMs);
  return onesInQueue(names).filter((x) => !x.claimed && x.mmdd !== live).map((x) => x.file);
}
/** 今夜の組のうち、列で待つ・流れている数 */
export const exitPendingOnes = (names: readonly string[], mmdd: string): number => onesInQueue(names).filter((x) => x.mmdd === mmdd).length;

// ─── 印（晩ごとに1つ・回の一列） ──────────────────────────
export type ExitAutoRun = { at: string; rc: number | null; queued: number; refused: number; why: string };
export type ExitAutoMark = { key: string; runs: ExitAutoRun[]; /** 積まずに済ませた訳（この晩は main の組が無い・手で止めた） */ hold?: string };
const dirOf = (cacheRoot: string) => join(cacheRoot, EXIT_PLAN_DIR);
export const exitAutoMarkFile = (cacheRoot: string, key: string) => join(dirOf(cacheRoot), `auto-${key}.json`);
export const exitAutoSkipFile = (cacheRoot: string, key: string) => join(dirOf(cacheRoot), `skip-${key}`);
export function readExitAutoMark(cacheRoot: string, key: string): ExitAutoMark | null {
  try { const j = JSON.parse(readFileSync(exitAutoMarkFile(cacheRoot, key), "utf8")) as ExitAutoMark; return j?.key === key && Array.isArray(j.runs) ? j : null; } catch { return null; }
}
export function writeExitAutoMark(cacheRoot: string, mark: ExitAutoMark): void {
  mkdirSync(dirOf(cacheRoot), { recursive: true });
  writeFileSync(exitAutoMarkFile(cacheRoot, mark.key), JSON.stringify(mark, null, 1));
}
/** その回の札（無い時だけ作る・wx）。2つの係の同じ回はどちらか一方。札が無い以外の失敗は true（止めない） */
export function claimExitAuto(lockDir: string, key: string, runNo: number, who: string): boolean {
  try { mkdirSync(lockDir, { recursive: true }); } catch { /* 有る */ }
  try {
    const fd = openSync(join(lockDir, `exit-plan-${key}-${runNo}.lock`), "wx");
    try { writeSync(fd, JSON.stringify({ key, runNo, at: new Date().toISOString(), who })); } finally { closeSync(fd); }
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException)?.code === "EEXIST" ? false : true;
  }
}

/** 今夜の main の組が流れない訳（純関数）: 毎晩の2組の係の印が「積まない」で決まっている時だけ。まだ・積んだ・人が積んだは null（待つ） */
export function exitMainHoldOf(mark: { status?: string; why?: string; tries?: number } | null | undefined, maxTries: number): string | null {
  if (!mark?.status) return null;
  if (mark.status === "held" || mark.status === "shadow") return `毎晩の2組を積まなかった（${String(mark.why ?? mark.status).slice(0, 120)}）`;
  if (mark.status === "failed" && (mark.tries ?? 1) >= maxTries) return `毎晩の2組を積めなかった（${String(mark.why ?? "").slice(0, 120)}）`;
  return null;
}

export type ExitAutoFacts = { /** 終わった今夜の main の組の名（まだ＝null） */ mainLabel: string | null; /** 今夜の main の組が流れない訳（exitMainHoldOf） */ mainHold: string | null; /** 今夜の1本だけの組で列にある数 */ pending: number; /** 手で止めた印がある */ skip: boolean };
/**
 * 計画の台本を流す時か（純関数）。hold＝この晩はもう積まないと決まった訳（印と係の記録に1回だけ残す）。
 *   順: 止めるスイッチ → 窓 → 手で止めた → main の組 → 回の上 → 列の残り → 前の回からの間
 */
export function exitAutoDue(mark: ExitAutoMark | null | undefined, f: ExitAutoFacts, nowMs: number, env: Env): { due: boolean; key: string; runNo: number; why: string; hold?: string } {
  const key = nightKeyOf(nowMs), runs = mark?.key === key ? mark.runs : [], runNo = runs.length + 1;
  const no = (why: string, hold?: string) => ({ due: false, key, runNo, why, ...(hold ? { hold } : {}) });
  if (exitAutoMode(env) === "off") return no("EXAM_EXIT_PLAN=off");
  if (!inExitAutoWindow(nowMs, exitAutoWindow(env))) return no("窓の外");
  if (f.skip) return no("手で止めた", "手で止めた（skip の印）");
  if (!f.mainLabel) return f.mainHold ? no(f.mainHold, `今夜は main の組が無い: ${f.mainHold}＝1本だけの組は積めない`) : no("今夜の main の組がまだ終わっていない");
  if (runs.length >= EXIT_AUTO_MAX_RUNS) return no(`この晩はもう ${runs.length}回`);
  if (f.pending > EXIT_AUTO_PENDING_MAX) return no(`1本だけの組が列に ${f.pending}本＝流れてから次を選ぶ`);
  const last = runs[runs.length - 1], at = last ? Date.parse(last.at) : NaN, gap = last && last.queued > 0 ? EXIT_AUTO_NEXT_MIN : EXIT_AUTO_RETRY_MIN;
  if (last && Number.isFinite(at) && nowMs - at < gap * MIN) return no(`前の回から ${gap}分 空ける`);
  return { due: true, key, runNo, why: last ? `${runNo}回目（前の回で積んだ ${last.queued}本）` : "この晩の1回目" };
}

/** 計画の台本の引数（純関数）: shadow は控えだけ */
export const exitAutoArgv = (mode: ExitAutoMode): string[] => (mode === "shadow" ? ["scripts/exit-plan.ts"] : ["scripts/exit-plan.ts", "--queue"]);
/** 台本の出力から、積んだ数・断られた数・計画の1行（純関数） */
export function exitAutoResultOf(stdout: string): { queued: number; refused: number; line: string; note: string } {
  const ls = stdout.split(/\r?\n/).map((l) => l.trim());
  const hold = ls.find((l) => l.startsWith("積まない:")), ref = ls.filter((l) => l.startsWith("・ 断られた ") || l.startsWith("・ 断られた"));
  return { queued: ls.filter((l) => l.startsWith("◎ 積んだ ")).length, refused: ref.length, line: ls.find((l) => l.startsWith("出口の計画:")) ?? "", note: hold ?? ref[ref.length - 1] ?? "" };
}
