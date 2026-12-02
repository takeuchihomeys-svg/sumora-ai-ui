// scripts/lib/night-out.ts — 晩の費用0の仕事の各段の画面の出力を残す（作業員L 2代目・2026-12-02・統括役の頼み・LLM なし・DB なし）
//   D の報告（12/02）: 晩の仕事に入れた手の段の台本12本は結果を画面に出すだけで、係のログには最後の1行しか残らなかった。
//   係（exam-conductor --run）が各段の stdout と stderr を <exam-cache>/night-out/<晩の日>/<段>.txt に保存する。
//   長い物は先頭と末尾を残して真ん中を切る（既定 先頭 400行＋末尾 200行・1行 2000字まで）。7日より古い晩の置き場は消す。
//   名前・判断は純関数（nightOutNameOf・clipNightOut・staleNightOutDirs）、書く・消すは saveNightOut・pruneNightOut（失敗しても晩の仕事は止めない）。
import { mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** 段の名前＝台本の名前（scripts/x.ts → x）。同じ晩に同じ台本が2回ある時は -2・-3 を付ける */
export function nightOutNameOf(args: readonly string[], used: Set<string>): string {
  const base = (String(args[0] ?? "step").split(/[\\/]/).pop() ?? "step").replace(/\.ts$/, "").replace(/[^A-Za-z0-9._-]/g, "_") || "step";
  let n = base, i = 2;
  while (used.has(n)) n = `${base}-${i++}`;
  used.add(n);
  return n;
}
/** 長い出力は先頭と末尾を残す（切った行の数を真ん中に書く）。1行も長すぎる物は切る */
export function clipNightOut(text: string, o: { head?: number; tail?: number; lineMax?: number } = {}): string {
  const head = o.head ?? 400, tail = o.tail ?? 200, lineMax = o.lineMax ?? 2000;
  const lines = String(text ?? "").split(/\r?\n/).map((l) => (l.length > lineMax ? `${l.slice(0, lineMax)}…（${l.length - lineMax}字を切った）` : l));
  if (lines.length <= head + tail) return lines.join("\n");
  return [...lines.slice(0, head), `…（真ん中の ${lines.length - head - tail}行を切った）…`, ...lines.slice(-tail)].join("\n");
}
/** 1段の中身（頭に名前・終わりの番号・秒・引数。お客様の文は台本が出さない決まり＝ここでは足さない） */
export function nightOutBodyOf(r: { name: string; args: readonly string[]; status: number | null; sec: number; stdout: string; stderr: string; at: string }): string {
  const err = String(r.stderr ?? "").trim();
  return [`# ${r.name}`, `# 引数: ${r.args.join(" ")}`, `# 終わりの番号: ${r.status}・${r.sec}秒・${r.at}`, "", clipNightOut(r.stdout), ...(err ? ["", "# stderr", clipNightOut(err, { head: 100, tail: 100 })] : [])].join("\n");
}
/** 消す晩の置き場（名前が YYYY-MM-DD で、今日の晩より keepDays 日以上古い物） */
export function staleNightOutDirs(names: readonly string[], todayKey: string, keepDays = 7): string[] {
  const t = Date.parse(`${todayKey}T00:00:00Z`);
  if (!Number.isFinite(t)) return [];
  return names.filter((n) => /^\d{4}-\d{2}-\d{2}$/.test(n) && (t - Date.parse(`${n}T00:00:00Z`)) / 864e5 >= keepDays);
}
export const nightOutDirOf = (cacheRoot: string, key: string) => join(cacheRoot, "night-out", key);
/** 書く（失敗は飲み込んで道を null で返す） */
export function saveNightOut(dir: string, name: string, body: string): string | null {
  try { mkdirSync(dir, { recursive: true }); const f = join(dir, `${name}.txt`); writeFileSync(f, body); return f; } catch { return null; }
}
/** 7日より古い晩の置き場を消す（消した名前を返す） */
export function pruneNightOut(cacheRoot: string, todayKey: string, keepDays = 7): string[] {
  const root = join(cacheRoot, "night-out");
  let names: string[] = [];
  try { names = readdirSync(root); } catch { return []; }
  const gone = staleNightOutDirs(names, todayKey, keepDays);
  for (const n of gone) { try { rmSync(join(root, n), { recursive: true, force: true }); } catch { /* 次の晩にまた消す */ } }
  return gone;
}
