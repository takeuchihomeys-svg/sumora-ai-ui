// scripts/lib/fit-loop-auto.ts — 当てはめの輪（台帳 #1721・P0）を係が晩の初めに自分で積む（純関数とファイルの印だけ・LLM なし・DB なし）
//
// 2026-12-30 作業員W2（台帳 #1721 (3)・統括役 12/30 15時台の決め「毎晩の仕事に入れる・係が晩の初めに自分で積む形（realmissAutoHook と同じ形・
//   積む前の関所を通す・既定 on・止める env）」・竹内さんの決め KB 52a707ff「毎晩回して当たりの線を残す」）:
//   今まで: 当てはめの輪は人（作業員）が積んだ晩だけ回った。12/29 の晩は2本とも終わりの番号 1（P0 の抜け・DB の切れ）で、流れの点検 fit_loop_nightly が
//     38時間の赤（線 36時間）になるまで誰も積み直さなかった。
//   理解の書面（統括役 12/30 15時台に OK・お金の順だけ直して）:
//   ①形＝係の晩の初めの手の並び（本物の外れの表を積む → 当てはめの輪を積む → 晩の費用0の仕事）に、順に行う手を1つ足す。手の中は晩ごとに1回の分かれ道
//     （積む／人が積んだ・もうある＝積まない／手で止めた／OpenAI の晩の残りが最低の分に届かない＝held／--add が断った＝failed・20分おいて3回まで）。
//     合流は「その晩の runs.jsonl の1行」（朝の fit_loop_nightly が読む・止めた晩は係の印の訳を一緒に出す）
//   ②前提＝前: 窓の内（既定 JST 22時〜翌2時）・REMOTE_ONLY でない係・DB の鍵がある。後: 列に1本（--night・--cap-usd・EXAM_BRAIN_PROVIDER=openai＝
//       試験の OpenAI の晩の関所に数える・--force なし）→ 係が流す → rows.jsonl・summary.json・runs.jsonl。
//     お金の順（統括役 12/30 15時台の決め）: ①当てはめの輪の最低の分（流れの点検の線 30番×前の晩の1番の額×1.25）→ ②余りの道の取り分（既定 $2・env）→
//       ③輪の上乗せ（上限 EXAM_FIT_LOOP_AUTO_CAP_USD・既定 $3 と 120番まで）。訳: 輪は竹内さんの P0 で、余りの道が受け持つのは網で止まった問題だけ＝
//       お金の足りない晩に P0 の線の方を落とさない。最低の分も払えない晩は積まずに held と訳（held が2晩続いたら統括役が昼の OpenAI の試験を減らす）。
//     例外＝人が積んだ晩（fit-…-<晩> の名）・その晩だけ止める印 skip-<晩>・鍵が無い晩（印を書かずに待つ）・2つの係（札で1つ）・最初の晩（前の晩の1行が無い＝1番 $0.03）
//   ③入れ物＝係の印 <exam-cache>/fit-loop/auto/<晩>.json（1晩1つ・状態・訳・番・上限・回数・お金の数え）。読むのは流れの点検（fit-loop-files.newestFitAutoMark）
//   ④言い直し: 当てはめの輪を、人が積まなくても毎晩1回、係が晩の初めに試験の OpenAI の晩の残りの内で積む（最低の分を先に取る）
//   止める: EXAM_FIT_LOOP_AUTO=off（shadow＝数えて印だけ）・窓 EXAM_FIT_LOOP_AUTO_HOUR／EXAM_FIT_LOOP_AUTO_LAST_HOUR・上限 EXAM_FIT_LOOP_AUTO_CAP_USD・
//     余りの道の取り分 EXAM_FIT_LOOP_AUTO_SPARE_RESERVE_USD・その晩だけ <exam-cache>/fit-loop/auto/skip-<晩>
import { closeSync, mkdirSync, openSync, readFileSync, writeFileSync, writeSync } from "node:fs";
import { join } from "node:path";
import { nightKeyOf } from "./exam-night-jobs";
import { FIT_AUTO_DIR, FIT_LOOP_DIR, FIT_LOOP_MIN_TURNS, type FitAutoMarkLite, type FitAutoStatus } from "./fit-loop-files";
// 輪の部品（scripts/lib/fit-loop.ts は app の部品を読む）は係に読み込まない＝型だけ
import type { FitRunLine } from "./fit-loop";

type Env = Record<string, string | undefined>;
const H = 3_600_000;

/** 台本の既定の段の数（scripts/lib/fit-loop.DEFAULT_NIGHT_STEPS＝P0,P1,P2,P4 と同じ数・試験で止める） */
export const FIT_AUTO_STEPS = 4;

/** 1晩に回す番の上（台本の既定 --max-turns と同じ） */
export const FIT_AUTO_MAX_TURNS = 120;
/** 上乗せまで入れた1晩の上限 $（EXAM_FIT_LOOP_AUTO_CAP_USD） */
export const FIT_AUTO_CAP_USD_DEFAULT = 3;
/** 余りの道の取り分 $（EXAM_FIT_LOOP_AUTO_SPARE_RESERVE_USD・統括役 12/30「既定 $2・env で変える」） */
export const FIT_AUTO_SPARE_RESERVE_USD_DEFAULT = 2;
/** 前の晩の1番の額に掛ける多めの比（統括役 12/30「前の晩の1番の額×1.25」） */
export const FIT_AUTO_MARGIN = 1.25;
/** 前の晩の1行が無い時の1番の額 $（12/28 の晩 120番 $2.69＝1番 $0.0224 の多めの側） */
export const FIT_AUTO_TURN_USD_DEFAULT = 0.03;
/** 台本の --max-usd の下（scripts/fit-loop.ts の Math.max(0.5, …)） */
export const FIT_RUN_MIN_USD = 0.5;
/** 1本の時間の上限（分）。120番×4段で約11分（12/28） */
export const FIT_AUTO_MAX_MIN = 60;
/** --add が断った時に同じ晩で試す回数と間（分）（realmiss-auto と同じ） */
export const FIT_AUTO_MAX_TRIES = 3;
export const FIT_AUTO_RETRY_MIN = 20;

export type FitAutoMode = "on" | "shadow" | "off";
export function fitAutoMode(env: Env): FitAutoMode {
  const v = (env.EXAM_FIT_LOOP_AUTO ?? "").trim().toLowerCase();
  return v === "off" ? "off" : v === "shadow" ? "shadow" : "on";
}
const hourOf = (v: string | undefined, d: number) => { const s = (v ?? "").trim(); const n = Number(s); return s !== "" && Number.isInteger(n) && n >= 0 && n <= 23 ? n : d; };
export function fitAutoWindow(env: Env): { start: number; end: number } {
  return { start: hourOf(env.EXAM_FIT_LOOP_AUTO_HOUR, 22), end: hourOf(env.EXAM_FIT_LOOP_AUTO_LAST_HOUR, 2) };
}
export function inFitAutoWindow(nowMs: number, w: { start: number; end: number }): boolean {
  const h = new Date(nowMs + 9 * H).getUTCHours();
  return w.start <= w.end ? h >= w.start && h < w.end : h >= w.start || h < w.end;
}

export type FitAutoPlan = {
  /** 1番の額（前の晩の1回の額×既定の段の数・無ければ既定）と出どころ */
  turnUsd: number; turnFrom: "last_run" | "default";
  /** 多めの比を掛けた1番の額・最低の分（30番）・余りの道の取り分・上限・試験の OpenAI の晩の残り（null＝上限なし） */
  unitUsd: number; minUsd: number; reserveUsd: number; capUsd: number; leftUsd: number | null;
  /** 積む番と依頼の上限（--cap-usd と台本の --max-usd に同じ額） */
  turns: number; jobCapUsd: number; hold: boolean; why: string;
};
export type FitAutoMark = FitAutoMarkLite & { tries?: number; label?: string; turns?: number; capUsd?: number; plan?: FitAutoPlan | null };

/** 決まった印（同じ晩はもう試さない）。failed は回数と間を見てもう一度 */
const FINAL: ReadonlySet<FitAutoStatus> = new Set<FitAutoStatus>(["stacked", "human", "held", "shadow"]);

/** 積む時か（純関数）: off でない・窓の内・その晩の決まった印が無い・積めなかった回は間を空けて3回まで */
export function fitAutoDue(mark: FitAutoMark | null | undefined, nowMs: number, env: Env): { due: boolean; key: string; why: string } {
  const key = nightKeyOf(nowMs);
  if (fitAutoMode(env) === "off") return { due: false, key, why: "EXAM_FIT_LOOP_AUTO=off" };
  if (!inFitAutoWindow(nowMs, fitAutoWindow(env))) return { due: false, key, why: "窓の外" };
  if (!mark || mark.key !== key) return { due: true, key, why: "この晩はまだ" };
  if (FINAL.has(mark.status)) return { due: false, key, why: `この晩は済み（${mark.status}）` };
  if ((mark.tries ?? 1) >= FIT_AUTO_MAX_TRIES) return { due: false, key, why: `積めなかった回が ${mark.tries} 回＝この晩は試さない` };
  const at = Date.parse(mark.at);
  if (Number.isFinite(at) && nowMs - at < FIT_AUTO_RETRY_MIN * 60_000) return { due: false, key, why: "積めなかった回の間を空ける" };
  return { due: true, key, why: `積めなかった回の後（${mark.tries ?? 1}回目の後）` };
}

/** 係が積む依頼の名（人の名 fit-<晩>-oa 等と同じ形の終わりを auto にする） */
export const fitAutoLabelOf = (key: string): string => `fit-${key}-auto`;
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/**
 * その晩の当てはめの輪の依頼の名（純関数）: 列・済み・結果・取り下げの置き場の名前のうち、名が fit- で始まり晩の鍵（2026-12-30）か MMDD（1230・語として）を持つ物。
 *   列は「<積んだ時刻>-fit-2026-12-30-oa.json」（.claimed・.skipped-* 等が付く）・結果は「fit-2026-12-30-oa.json」「….out.log」。frs-oa-2026-12-29 のような別の台本の名は数えない
 */
export function fitNightLabels(names: readonly string[], key: string): string[] {
  const mmdd = key.slice(5).replace("-", "");
  const tok = "[a-z0-9]+";
  const re = new RegExp(`(?:^|-)(fit-(?:${tok}-)*(?:${esc(key)}|${esc(mmdd)})(?:-${tok})*)\\.(?:json|out\\.log)`);
  return [...new Set(names.map((n) => n.match(re)?.[1]).filter((x): x is string => !!x))].sort();
}

const autoDir = (cacheRoot: string) => join(cacheRoot, FIT_LOOP_DIR, FIT_AUTO_DIR);
export const fitAutoMarkFile = (cacheRoot: string, key: string) => join(autoDir(cacheRoot), `${key}.json`);
export const fitAutoSkipFile = (cacheRoot: string, key: string) => join(autoDir(cacheRoot), `skip-${key}`);
export function readFitAutoMark(cacheRoot: string, key: string): FitAutoMark | null {
  try { const j = JSON.parse(readFileSync(fitAutoMarkFile(cacheRoot, key), "utf8")) as FitAutoMark; return j?.key === key ? j : null; } catch { return null; }
}
export function writeFitAutoMark(cacheRoot: string, mark: FitAutoMark): void {
  mkdirSync(autoDir(cacheRoot), { recursive: true });
  writeFileSync(fitAutoMarkFile(cacheRoot, mark.key), JSON.stringify(mark, null, 1));
}
/** その晩の札（無い時だけ作る・wx）。回ごとに別の札＝同じ係の2回目は取れる・2つの係の同じ回はどちらか一方。札が無い以外の失敗は true（止めない） */
export function claimFitAuto(lockDir: string, key: string, tryNo: number, who: string): boolean {
  try { mkdirSync(lockDir, { recursive: true }); } catch { /* 有る */ }
  try {
    const fd = openSync(join(lockDir, `fit-auto-${key}-${tryNo}.lock`), "wx");
    try { writeSync(fd, JSON.stringify({ key, tryNo, at: new Date().toISOString(), who })); } finally { closeSync(fd); }
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException)?.code === "EEXIST" ? false : true;
  }
}

const num = (x: unknown): number => (typeof x === "number" && Number.isFinite(x) ? x : typeof x === "string" && x.trim() && Number.isFinite(Number(x)) ? Number(x) : NaN);
/** 前の晩の1行の額を使う回の数の下（10番×4段）。これより少ない晩（すぐ止まった晩）は会話の頭の高い回（キャッシュなし）ばかり＝1番が高く出る */
export const FIT_TURN_MIN_CALLS = 40;
/**
 * 1番の額（純関数）: 前の晩の1行（runs.jsonl の一番新しい行）の 1回の額×既定の段の数。段の数が違う晩（P0,P1 だけ等）でも既定の4段の1番に直す。
 *   読めない・回が 40 より少ない・0ドルの行・行が無い時は既定 $0.03
 */
export function fitTurnUsdOf(last: Pick<FitRunLine, "usd" | "calls"> | null | undefined): { usd: number; from: "last_run" | "default" } {
  const usd = num(last?.usd), calls = num(last?.calls);
  if (!(usd > 0) || !(calls >= FIT_TURN_MIN_CALLS)) return { usd: FIT_AUTO_TURN_USD_DEFAULT, from: "default" };
  return { usd: (usd / calls) * FIT_AUTO_STEPS, from: "last_run" };
}
const envUsd = (env: Env, k: string, d: number, allowZero: boolean): number => {
  const s = (env[k] ?? "").trim(); const n = Number(s);
  return s !== "" && Number.isFinite(n) && (allowZero ? n >= 0 : n > 0) ? n : d;
};
const r2 = (x: number) => Math.round(x * 100) / 100;
const $ = (x: number) => `$${r2(x).toFixed(2)}`;
/** 1番の額は1セントより細かい（12/28 の晩 $0.022）＝3桁で出す */
const $3 = (x: number) => `$${(Math.round(x * 1000) / 1000).toFixed(3)}`;
/**
 * 今夜の番と上限（純関数・統括役 12/30 15時台のお金の順）: ①最低の分＝30番×1番の額×1.25 → ②余りの道の取り分 → ③上乗せ（上限と120番まで）。
 *   残りが最低の分に届かない・上限が最低の分より小さい＝積まない（hold と訳）。依頼の上限は 番×1番の額 の切り下げ（台本の下 $0.5 より下げない）
 */
export function fitAutoPlanOf(i: { leftUsd: number | null; turnUsd: number; turnFrom: FitAutoPlan["turnFrom"]; env: Env }): FitAutoPlan {
  const unitUsd = Math.max(1e-6, i.turnUsd) * FIT_AUTO_MARGIN;
  const minUsd = FIT_LOOP_MIN_TURNS * unitUsd;
  const reserveUsd = envUsd(i.env, "EXAM_FIT_LOOP_AUTO_SPARE_RESERVE_USD", FIT_AUTO_SPARE_RESERVE_USD_DEFAULT, true);
  const capUsd = envUsd(i.env, "EXAM_FIT_LOOP_AUTO_CAP_USD", FIT_AUTO_CAP_USD_DEFAULT, false);
  const left = i.leftUsd == null ? Infinity : Math.max(0, i.leftUsd);
  const head = { turnUsd: i.turnUsd, turnFrom: i.turnFrom, unitUsd, minUsd, reserveUsd, capUsd, leftUsd: i.leftUsd };
  const unitTxt = `1番 ${$3(unitUsd)}＝${i.turnFrom === "last_run" ? "前の晩の1番" : "前の晩の1行なし・既定"} ${$3(i.turnUsd)}×${FIT_AUTO_MARGIN}`;
  const hold = (why: string): FitAutoPlan => ({ ...head, turns: 0, jobCapUsd: 0, hold: true, why });
  if (capUsd < minUsd) return hold(`上限 ${$(capUsd)}（EXAM_FIT_LOOP_AUTO_CAP_USD）が当てはめの輪の最低の分 ${$(minUsd)}（${FIT_LOOP_MIN_TURNS}番・${unitTxt}）より小さい`);
  if (left < minUsd) return hold(`試験の OpenAI の晩の残り ${$(left)} が当てはめの輪の最低の分 ${$(minUsd)}（${FIT_LOOP_MIN_TURNS}番・${unitTxt}）に届かない`);
  const extraUsd = Math.max(0, left - minUsd - reserveUsd);
  const budget = Math.min(capUsd, minUsd + extraUsd, FIT_AUTO_MAX_TURNS * unitUsd);
  const turns = Math.min(FIT_AUTO_MAX_TURNS, Math.max(FIT_LOOP_MIN_TURNS, Math.floor(budget / unitUsd + 1e-9)));
  const jobCapUsd = Math.max(FIT_RUN_MIN_USD, Math.floor(turns * unitUsd * 100) / 100);
  if (jobCapUsd > left) return hold(`依頼の上限 ${$(jobCapUsd)}（台本の下 ${$(FIT_RUN_MIN_USD)}）が試験の OpenAI の晩の残り ${$(left)} を越える`);
  const leftTxt = i.leftUsd == null ? "上限なし" : $(left);
  return { ...head, turns, jobCapUsd, hold: false, why: `${turns}番・上限 ${$(jobCapUsd)}（試験の OpenAI の晩の残り ${leftTxt} → 最低の分 ${$(minUsd)}（${FIT_LOOP_MIN_TURNS}番）→ 余りの道の取り分 ${$(reserveUsd)} → 上乗せ ${$(Math.max(0, turns * unitUsd - minUsd))}・${unitTxt}・上は ${$(capUsd)} と ${FIT_AUTO_MAX_TURNS}番）` };
}

/**
 * 係が積む exam-conductor --add の引数（純関数・人の積みと同じ関所を通す）: 夜だけ・OpenAI の依頼（EXAM_BRAIN_PROVIDER=openai＝試験の OpenAI の晩に数える）・
 *   段は台本の既定（P0 を必ず含む・--steps を書かない）・台本の --max-usd と依頼の --cap-usd は同じ額。--force と --read-only は付けない
 */
export function fitAutoAddArgv(i: { label: string; cwd: string; capUsd: number; turns: number }): string[] {
  const cap = r2(i.capUsd).toFixed(2);
  return [
    "scripts/exam-conductor.ts", "--add", "--night", "--runner=cmd", `--label=${i.label}`, "--owner=係", "--notify=main", `--cwd=${i.cwd}`,
    `--cap-usd=${cap}`, `--max-min=${FIT_AUTO_MAX_MIN}`, "--env=LLM_TEST_MODE=deepseek-all,EXAM_BRAIN_PROVIDER=openai",
    `--cmd=scripts/fit-loop.ts --run --max-turns=${Math.round(i.turns)} --max-usd=${cap}`,
  ];
}
