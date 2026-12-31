// scripts/lib/db-reads-night.ts — 晩ごとの手元の DB の読みの数（db-throttle.cjs の数えの行を晩で合わせる・純関数＋ファイルの読み）
// 2026-12-24 作業員W2（台帳 #1631・統括役 12/24「晩ごとの DB の読みの数を quality_daily に記録し、流れの点検に『夜の DB の読みが1時間○本を超えない』の行を足す」）
//
//   線（統括役の案は 2万本/時。私の案は手元 2万2千本/時。数えた元は edge_logs の 12/20 12時〜12/24 18時 JST の 92時間）:
//     - 5xx が出た1時間は 12/23 23時台だけ（全体 54,296・手元 51,966）。
//     - 5xx が出なかった重い1時間: 22時台 31,458（手元 28,732）・0時台 41,404（手元 37,734）・12/23 11時台 21,107・12/24 6時台 20,897（手元 17,949）。
//     - 本番だけの1時間: 昼の山 約1.5万本・夜 2〜3千本。
//     → 全体の線を、壊れた1時間の約半分で、ふだんの重い時間（2.1万）の少し上の 2万5千本にする。
//       手元の線＝2万5千−夜の本番 約3千＝2万2千本（DB_READS_HOUR_LINE）。区切りの待ちの既定 6／秒（EXAM_DB_RPS）は 1時間 21,600本。
//   晩の窓: 晩の日（12時で切る日）の 22時〜翌 9時（JST）。
//   数えに入るのは db-throttle で包んだ処理だけ（係の子の台本・brain-exam）。作業員が直に流した台本・本番は入らない。
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { DbReadLine } from "./db-throttle.cjs";

export const DB_READS_HOUR_LINE = 22_000;
export const DB_READS_METRIC = "db_reads:night";

/** 終わった（か今の）晩の日＝db-throttle の nightKeyOf(now−12時間)＝JST の24時間前の日付。朝の1枚（6時台）は今朝までの晩・昼と夜は前の晩 */
export function lastNightKeyOf(nowMs: number): string { return new Date(nowMs + 9 * 3_600_000 - 24 * 3_600_000).toISOString().slice(0, 10); }

/** 晩の窓の時（JST "YYYY-MM-DDTHH"）: 晩の日の 22・23時と翌日の 0〜8時 */
export function nightWindowHours(night: string): string[] {
  const d0 = Date.parse(`${night}T00:00:00Z`);
  if (!Number.isFinite(d0)) return [];
  const next = new Date(d0 + 86_400_000).toISOString().slice(0, 10);
  return [`${night}T22`, `${night}T23`, ...Array.from({ length: 9 }, (_, i) => `${next}T${String(i).padStart(2, "0")}`)];
}

export type NightDbReads = {
  night: string;
  /** 晩の窓の中の1時間ごとの数（数えの無い時は入れない） */
  byHour: Record<string, number>;
  maxHour: string | null;
  maxHourN: number;
  /** 晩の窓の中の合計 */
  total: number;
  /** 晩の窓の外（同じ晩の日の昼）も入れた数え全部 */
  allTotal: number;
  writes: number;
  waitedSec: number;
  /** 区切り（仕事の間・回の頭）で待った秒・最長で打ち切った回数 */
  paceWaitedSec: number;
  paceCapped: number;
  dup: number;
  memoHit: number;
  processes: number;
  partial: number;
  topTables: Array<[string, number]>;
  topScripts: Array<[string, number]>;
  line: number;
};

/** 数えの行を晩で合わせる（純）。同じ pid の終わりの行と途中の行があれば終わりの行だけ使う */
export function nightDbReadsOf(lines: ReadonlyArray<DbReadLine>, night: string, line = DB_READS_HOUR_LINE): NightDbReads {
  const win = new Set(nightWindowHours(night));
  const finals = new Set(lines.filter((l) => l.night === night && !l.partial).map((l) => `${l.pid}|${l.start}`));
  const use = lines.filter((l) => l.night === night && (!l.partial || !finals.has(`${l.pid}|${l.start}`)));
  const byHour: Record<string, number> = {}, tables = new Map<string, number>(), scripts = new Map<string, number>();
  let total = 0, allTotal = 0, writes = 0, waited = 0, paceWaited = 0, paceCapped = 0, dup = 0, memoHit = 0, partial = 0;
  for (const l of use) {
    let inWin = 0;
    for (const [h, n] of Object.entries(l.byHour ?? {})) {
      allTotal += n;
      if (win.has(h)) { byHour[h] = (byHour[h] ?? 0) + n; total += n; inWin += n; }
    }
    writes += l.writes ?? 0; waited += l.waitedMs ?? 0; paceWaited += l.paceWaitedMs ?? 0; paceCapped += l.paceCapped ?? 0; dup += l.dup ?? 0; memoHit += l.memoHit ?? 0;
    if (l.partial) partial++;
    for (const [t, n] of Object.entries(l.byTable ?? {})) tables.set(t, (tables.get(t) ?? 0) + n);
    if (inWin) scripts.set(l.script, (scripts.get(l.script) ?? 0) + inWin);
  }
  let maxHour: string | null = null, maxHourN = 0;
  for (const [h, n] of Object.entries(byHour)) if (n > maxHourN) { maxHourN = n; maxHour = h; }
  const top = (m: Map<string, number>, k: number) => [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, k);
  return { night, byHour, maxHour, maxHourN, total, allTotal, writes, waitedSec: Math.round(waited / 1000), paceWaitedSec: Math.round(paceWaited / 1000), paceCapped, dup, memoHit, processes: use.length, partial, topTables: top(tables, 8), topScripts: top(scripts, 5), line };
}

/** 朝の1枚の1行（純） */
export function nightDbReadsLine(r: NightDbReads | null, night: string): string {
  if (!r || !r.processes) return `- 夜の DB の読み（手元の係の子・${night} の晩）: 数えの行が無い（係の子が db-throttle で包まれていない・EXAM_DB_THROTTLE=off・係の版が古い）`;
  const h = r.maxHour ? `${r.maxHour.slice(11, 13)}時` : "—";
  const over = r.maxHourN > r.line;
  return `- 夜の DB の読み（手元の係の子・${night} の晩 22〜9時）: ${over ? "🔴 " : ""}一番多い1時間 ${r.maxHourN.toLocaleString("en-US")}本（${h}・線 ${r.line.toLocaleString("en-US")}本）・合計 ${r.total.toLocaleString("en-US")}本・書き ${r.writes.toLocaleString("en-US")}・区切りで待った ${r.paceWaitedSec}秒${r.paceCapped ? `（最長で打ち切り ${r.paceCapped}回）` : ""}${r.waitedSec ? `・1本ごとに待った ${r.waitedSec}秒` : ""}・30秒以内の同じ読み ${r.dup.toLocaleString("en-US")}本${r.memoHit ? `（控えから返した ${r.memoHit}）` : ""}・処理 ${r.processes}${r.partial ? `（途中の数 ${r.partial}）` : ""}・多い表 ${r.topTables.slice(0, 4).map(([t, n]) => `${t} ${n}`).join("・") || "—"}`;
}

/** quality_daily の1行（純）: value＝一番多い1時間の数・n＝晩の窓の合計 */
export function nightDbReadsRow(r: NightDbReads, day: string) {
  return {
    day, metric: DB_READS_METRIC, scope: "all", value: r.maxHourN, n: r.total,
    detail: { night: r.night, line: r.line, maxHour: r.maxHour, byHour: r.byHour, allTotal: r.allTotal, writes: r.writes, waitedSec: r.waitedSec, paceWaitedSec: r.paceWaitedSec, paceCapped: r.paceCapped, dup: r.dup, memoHit: r.memoHit, processes: r.processes, partial: r.partial, topTables: r.topTables, topScripts: r.topScripts, source: "db-throttle（手元の係の子）" },
  };
}

/** 置き場から晩の数えの行を読む（<dir>/<晩>.jsonl と <dir>/live/*.json の途中の数）。読めない行は飛ばす */
export function readDbReadLines(dir: string, night: string): DbReadLine[] {
  const out: DbReadLine[] = [];
  const f = join(dir, `${night}.jsonl`);
  if (existsSync(f)) for (const s of readFileSync(f, "utf8").split(/\r?\n/)) { if (!s.trim()) continue; try { out.push(JSON.parse(s) as DbReadLine); } catch { /* 書きかけの行 */ } }
  const ld = join(dir, "live");
  if (existsSync(ld)) for (const x of readdirSync(ld)) { if (!x.endsWith(".json")) continue; try { const l = JSON.parse(readFileSync(join(ld, x), "utf8")) as DbReadLine; if (l.night === night) out.push({ ...l, partial: true }); } catch { /* */ } }
  return out;
}

/** 流れの点検の判定（純）: 一番多い1時間が線を越えたら赤。数えが無ければ ？ */
export function nightDbReadsVerdict(r: { night: string; maxHourN: number; maxHour: string | null; total: number; line: number; processes?: number } | null | undefined, todayNight: string): { state: "ok" | "bad" | "unknown"; why: string } {
  if (!r) return { state: "unknown", why: "夜の DB の読みの数（quality_daily の db_reads:night）がまだ無い（係を新しい版で起動し直した後の晩から）" };
  const age = (Date.parse(`${todayNight}T00:00:00Z`) - Date.parse(`${r.night}T00:00:00Z`)) / 86_400_000;
  if (!Number.isFinite(age) || age > 2) return { state: "unknown", why: `夜の DB の読みの数が古い（最後は ${r.night} の晩）` };
  const h = r.maxHour ? `${r.maxHour.slice(5, 10)} ${r.maxHour.slice(11, 13)}時` : "—";
  if (r.maxHourN > r.line) return { state: "bad", why: `${r.night} の晩に1時間 ${r.maxHourN.toLocaleString("en-US")}本（${h} JST）＞ 線 ${r.line.toLocaleString("en-US")}本（合計 ${r.total.toLocaleString("en-US")}本）` };
  return { state: "ok", why: `${r.night} の晩の一番多い1時間 ${r.maxHourN.toLocaleString("en-US")}本（${h}）≦ 線 ${r.line.toLocaleString("en-US")}本` };
}
