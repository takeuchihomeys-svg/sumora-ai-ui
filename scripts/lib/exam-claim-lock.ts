// scripts/lib/exam-claim-lock.ts — 係の依頼の取り合いを排他にする・済みへ移す時に元が無くても落ちない
//
// 2026-12-09 作業員L2代目（統括役の頼み・出口の決定論・既定 on）:
//   リモートのレーン1とレーン2が同じ依頼 d-turn-age-size-1209 を 09:16:51.787Z と .788Z に同時に取った（conductor.log の「流す:」が2行）。
//   先に終わったレーン2が .claimed を done へ移し、レーン1は finish の renameSync で ENOENT になって係ごと落ちた。
//   rename だけの取り方は、取った後に同じ名前の .json が書き直される経路（夜の基準の追い 等）や Windows の同時 rename で二重に通りうる。
//   ① 取る時: 依頼ごと（id と試し回数 tries）の鍵ファイルを O_EXCL（openSync "wx"）で作れた方だけが取る（作れなければ飛ばす）。
//      tries を鍵に入れる＝順番待ちに戻した依頼（tries+1）は新しい鍵で取り直せる。6時間より古い鍵は残りとみて取り直せる（係が落ちた時の残り）。
//   ② 済みへ移す時: 元のファイルが無い（ENOENT）なら落ちずに false を返す（呼ぶ側は記録だけ）。
//   止める: EXAM_CLAIM_LOCK=off（①だけ止まる・②は常に）
import { closeSync, existsSync, mkdirSync, openSync, readdirSync, renameSync, statSync, unlinkSync, utimesSync, writeSync } from "node:fs";
import { join } from "node:path";

export const claimLockOn = (env: Record<string, string | undefined> = process.env): boolean => String(env.EXAM_CLAIM_LOCK ?? "").trim().toLowerCase() !== "off";
export const CLAIM_LOCK_DIR = "claim-locks";
export const CLAIM_LOCK_STALE_MS = 6 * 3600_000;

/** 鍵の名前（純関数）: 依頼の id と試し回数。ファイル名に使えない字は _ に */
export function claimLockName(j: { id?: string; label?: string; tries?: number }): string {
  const base = String(j.id || j.label || "job").replace(/[^A-Za-z0-9._-]/g, "_").slice(0, 120);
  return `${base}.t${Number.isFinite(Number(j.tries)) ? Number(j.tries) : 0}.lock`;
}

/**
 * 鍵を取る（O_EXCL）。取れた＝true。既にある鍵が staleMs より古ければ消して1回だけ取り直す。
 * 書けない（フォルダが作れない等）時は true（今まで通り rename だけで取る＝守りが係を止めない）
 */
export function acquireClaimLock(root: string, j: { id?: string; label?: string; tries?: number }, who: string, o: { nowMs?: number; staleMs?: number } = {}): boolean {
  const dir = join(root, CLAIM_LOCK_DIR);
  try { mkdirSync(dir, { recursive: true }); } catch { return true; }
  const f = join(dir, claimLockName(j));
  for (let i = 0; i < 2; i++) {
    try {
      const fd = openSync(f, "wx");
      try { writeSync(fd, JSON.stringify({ who, pid: process.pid, at: new Date(o.nowMs ?? Date.now()).toISOString() })); } finally { closeSync(fd); }
      return true;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") return true;
      if (i > 0) return false;
      try {
        const age = (o.nowMs ?? Date.now()) - statSync(f).mtimeMs;
        if (age <= (o.staleMs ?? CLAIM_LOCK_STALE_MS)) return false;
        unlinkSync(f);
      } catch { return false; }
    }
  }
  return false;
}
/** 取った鍵を外す（rename に失敗して取れなかった時だけ使う） */
export function releaseClaimLock(root: string, j: { id?: string; label?: string; tries?: number }): void {
  try { unlinkSync(join(root, CLAIM_LOCK_DIR, claimLockName(j))); } catch { /* 無ければよい */ }
}
/** 古い鍵の片付け（既定 7日より古い物）。消した数 */
export function sweepClaimLocks(root: string, o: { nowMs?: number; maxAgeMs?: number } = {}): number {
  const dir = join(root, CLAIM_LOCK_DIR);
  if (!existsSync(dir)) return 0;
  let n = 0;
  for (const f of readdirSync(dir)) {
    if (!f.endsWith(".lock")) continue;
    try { if ((o.nowMs ?? Date.now()) - statSync(join(dir, f)).mtimeMs > (o.maxAgeMs ?? 7 * 86_400_000)) { unlinkSync(join(dir, f)); n++; } } catch { /* */ }
  }
  return n;
}

/**
 * 依頼のファイルを .claimed に付け替え、ファイルの時刻を「取った時」にする（付け替えは時刻を変えない＝積んだ時のまま）。
 * 2026-12-27 統括役（#1888）: 固まりの見張り（staleClaimsOf）は .claimed の時刻を取った時として読む。21時に積んで朝 08:08 に取った night-oa-2026-12-26 は
 *   「取った印から 672分」と読まれた（08:12 に本線の係を起動し直した直後の見回りで、結果なしで済みに移された）。レーン1が取った読むだけの依頼（cmd の readOnly）も、
 *   長く列で待った物は流している最中に本線の見回りに拾われうる。時刻を付けられなくても付け替えは今まで通り（落とさない）。返り値は新しい名前
 */
export function renameClaimed(file: string, nowMs: number = Date.now()): string {
  const to = file + ".claimed";
  renameSync(file, to);
  try { const t = new Date(nowMs); utimesSync(to, t, t); } catch { /* 時刻が付けられなくても取ったまま */ }
  return to;
}

/** 済みへ移す。元が無い（別のレーンが先に移した）時は落ちずに false。他の失敗は今まで通り投げる */
export function moveToDoneSafe(from: string, to: string): boolean {
  try { renameSync(from, to); return true; } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw e;
  }
}
