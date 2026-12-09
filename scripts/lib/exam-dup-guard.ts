// scripts/lib/exam-dup-guard.ts — 同じ依頼を二重に積まない（積む前の関所・純関数）（作業員C・2026-12-09 統括役の頼み）
//
// 起きた事（12/09 03:02Z）: on3d（PREF_MAP_BRAIN）を、生きていた前の予約と立て直した予約の2つが同じ時に積み、p1・p2 が2組できた（手で withdrawn に移した）。
//   見込み $2.70 の試験が二重に流れる所だった（費用も晩の上限の数えも倍）。
// 決まり: 順番待ちか流れている依頼（exam-queue の直下の <時刻>-<ラベル>.json と、流れている .json.claimed）のうち、次のどちらかに当たれば断る。
//   1. ラベルの元が同じ（分けた子の「-p<n>」を外した名前）
//   2. スイッチ＋env（値まで）＋問題の組（分けた子は元ごとに合わせた組）＋作業ツリーが同じ（ラベルだけ変えた積み直し）
//   問題の組が無い依頼（tsc・cmd・RAG で選ぶ物）は 1 だけで見る。わざと二重にする時は --dup-ok。
import { openSync, closeSync, writeSync, statSync, unlinkSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";

export type QueuedJobLite = { label?: string | null; switch?: string | null; env?: Record<string, string> | null; only?: string | null; cwd?: string | null; runner?: string | null };
export type DupHit = { kind: "label" | "same_set"; label: string; files: string[] };

/** 分けた子の「-p<n>」を外したラベルの元 */
export const baseLabelOf = (label: string | null | undefined): string => String(label ?? "").replace(/-p\d+$/, "");

const normEnv = (env: Record<string, string> | null | undefined): string =>
  JSON.stringify(Object.entries(env ?? {}).map(([k, v]) => [k.trim(), String(v).trim().toLowerCase()]).sort(([a], [b]) => a.localeCompare(b)));
const normCwd = (cwd: string | null | undefined): string => String(cwd ?? "").replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
const idsOf = (only: string | null | undefined): string[] => String(only ?? "").split(",").map((x) => x.trim()).filter(Boolean);

/** 新しい依頼が、順番待ち・流れている依頼と二重か。files は exam-queue の直下のファイル名（断る文に出す） */
export function findDuplicateJob(next: QueuedJobLite, queued: ReadonlyArray<{ file: string; job: QueuedJobLite }>): DupHit | null {
  const base = baseLabelOf(next.label);
  const byBase = new Map<string, { files: string[]; ids: Set<string>; first: QueuedJobLite }>();
  for (const q of queued) {
    const b = baseLabelOf(q.job.label);
    if (!b) continue;
    const g = byBase.get(b) ?? { files: [], ids: new Set<string>(), first: q.job };
    g.files.push(q.file);
    for (const id of idsOf(q.job.only)) g.ids.add(id);
    byBase.set(b, g);
  }
  if (base && byBase.has(base)) return { kind: "label", label: base, files: byBase.get(base)!.files };
  const ids = idsOf(next.only);
  if (!ids.length) return null;
  const key = [String(next.switch ?? ""), normEnv(next.env), [...new Set(ids)].sort().join(","), normCwd(next.cwd)].join("|");
  for (const [b, g] of byBase) {
    const k = [String(g.first.switch ?? ""), normEnv(g.first.env), [...g.ids].sort().join(","), normCwd(g.first.cwd)].join("|");
    if (k === key) return { kind: "same_set", label: b, files: g.files };
  }
  return null;
}

/** 断る文 */
export function duplicateJobLine(hit: DupHit): string {
  const why = hit.kind === "label" ? `同じラベルの元「${hit.label}」` : `同じスイッチ・env・問題の組・作業ツリーの依頼「${hit.label}」`;
  return `積まない（二重）: ${why}が順番待ちか流れている（${hit.files.join("・")}）。要らない方を exam-queue/withdrawn に移すか、わざとなら --dup-ok`;
}

/** exam-queue の直下で、順番待ち・流れている依頼のファイル名か（<ISO の時刻>-<ラベル>.json） */
export const isQueuedJobFile = (name: string): boolean => /^\d{4}-\d{2}-\d{2}T[\d-]+Z-.+\.json(\.claimed)?$/.test(name);

// ── 同じ時に2つの --add が同じラベルを積む穴（12/09 の二重は2つの予約が 03:02:11 に同時に計画し、どちらも相手のファイルを見る前に書いた）──
//   --add の初めに、ラベルの元ごとの印（exam-queue/adding/<元>.lock）を「無ければ作る」で取る。取れなければ断る。印は --add の終わり（プロセスの終わり）に消す。
//   落ちた --add の印が残っても、20分より古い印は取り直す（--add は計画と関所で長くて数分）。

export const ADD_LOCK_MAX_AGE_MS = 20 * 60_000;
// 日本語の名は _ に潰れて別のラベルと同じ名になるので、元の名の指紋を付ける
const lockName = (base: string) => `${base.replace(/[^\w.-]+/g, "_").slice(0, 60)}-${createHash("sha1").update(base).digest("hex").slice(0, 10)}.lock`;

/** 取れたら消す関数、取れなければ null（同じラベルの元を今ほかの --add が積んでいる） */
export function acquireAddLock(root: string, base: string, nowMs = Date.now()): (() => void) | null {
  const dir = join(root, "adding");
  mkdirSync(dir, { recursive: true });
  const f = join(dir, lockName(base));
  const take = (): (() => void) | null => {
    try {
      const fd = openSync(f, "wx");
      writeSync(fd, JSON.stringify({ pid: process.pid, at: new Date(nowMs).toISOString(), base }));
      closeSync(fd);
      let done = false;
      return () => { if (done) return; done = true; try { unlinkSync(f); } catch { /* もう無い */ } };
    } catch { return null; }
  };
  const got = take();
  if (got) return got;
  try { if (nowMs - statSync(f).mtimeMs > ADD_LOCK_MAX_AGE_MS) { unlinkSync(f); return take(); } } catch { return take(); }
  return null;
}
