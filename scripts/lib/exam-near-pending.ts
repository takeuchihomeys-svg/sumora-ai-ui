// scripts/lib/exam-near-pending.ts — 「鍵が要る読み」の頼み（db-snapshot/<日>/pending/k-*.json）を1つずつ投げずに読む（fs だけ・LLM なし・DB なし）
//
// 2026-12-24 作業員W2（台帳 #1669・統括役の最優先: 12/23 の晩の rt-main-1223・rt-on-1223 が2本とも「失敗あり（終わりの番号 1）」・比べが空・$6.79 が無駄）:
//   scripts/exam-near-resolve.ts は日ごとに pending を一度だけ並べ（readdirSync）、1つ解くたびに「後ろの読み」（followupUrls）も先に解いて、
//   その頼みのファイルを消していた（unlinkSync）。後ろの読みが同じ一覧の後ろの方にもあると、そこに来た時にはファイルが無く、
//   readFileSync が ENOENT で投げる。その読みは try の外だったので台本ごと落ち、残りの頼みが全部解けないまま試験が流れた（材料が欠ける）。
//   12/23 の晩は解きの7回のうち6回がこれ（頼み 589・922・500・517・439・348・290）。落ちたファイル4つは、同じ回の時刻に控え（db-snapshot/<日>/k-*.json）ができていた。
//   ここで分ける: 並べた後に消えた頼み＝gone（数えるだけ）／控えがもうある頼み＝done（頼みを消すだけ）／読めない頼み（書きかけ・形が違う）＝bad（残して数える）
import { existsSync, readdirSync, readFileSync, unlinkSync } from "node:fs";
import { join } from "node:path";

export type NearPendingReq = { name: string; url: string; method: string; body: string; ls?: number; pid?: string | null; oconv?: string | null; oat?: string | null };
export type PendingRead = { kind: "ok"; req: NearPendingReq } | { kind: "gone" } | { kind: "done" } | { kind: "bad"; why: string };
export type PendingFs = { existsSync: (p: string) => boolean; readFileSync: (p: string, enc: "utf8") => string };
const realFs: PendingFs = { existsSync, readFileSync: (p, enc) => readFileSync(p, enc) };

const codeOf = (e: unknown): string | null => {
  const c = (e as { code?: unknown } | null)?.code;
  return typeof c === "string" ? c : null;
};

/** 頼みのファイルを1つ読む（投げない）。pdir＝頼みの置き場（db-snapshot/<日>/pending）・dayDir＝控えの置き場（db-snapshot/<日>） */
export function readPendingRequest(pdir: string, dayDir: string, f: string, fs: PendingFs = realFs): PendingRead {
  const p = join(pdir, f);
  if (!fs.existsSync(p)) return { kind: "gone" };
  // 同じ名前の控えがもうある＝同じ回の後ろの読みか、他の係が先に解いた（試験は控えを返す）
  if (fs.existsSync(join(dayDir, f))) return { kind: "done" };
  let raw: string;
  try { raw = fs.readFileSync(p, "utf8"); }
  catch (e) { return codeOf(e) === "ENOENT" ? { kind: "gone" } : { kind: "bad", why: String(codeOf(e) ?? (e instanceof Error ? e.message : e)).slice(0, 80) }; }
  let v: unknown;
  try { v = JSON.parse(raw); } catch { return { kind: "bad", why: "JSON が読めない（書きかけかも）" }; }
  const r = v as Partial<NearPendingReq> | null;
  if (!r || typeof r !== "object" || typeof r.name !== "string" || typeof r.url !== "string" || typeof r.method !== "string") return { kind: "bad", why: "頼みの形でない（name・url・method が無い）" };
  return { kind: "ok", req: { ...r, body: typeof r.body === "string" ? r.body : "" } as NearPendingReq };
}

/** 頼みのファイルを消す（もう無ければ何もしない・それ以外の誤りだけ投げる） */
export function removePending(p: string, unlink: (p: string) => void = unlinkSync): void {
  try { unlink(p); } catch (e) { if (codeOf(e) !== "ENOENT") throw e; }
}

/** 頼みの一覧（日ごと・置き場が無い日は空）。積む前の関所が「解く前」と「解いた後」を比べるのに使う */
export function listPending(snapRoot: string, list: (d: string) => string[] = (d) => readdirSync(d), exists: (p: string) => boolean = existsSync): string[] {
  if (!exists(snapRoot)) return [];
  const out: string[] = [];
  for (const day of list(snapRoot).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))) {
    const pdir = join(snapRoot, day, "pending");
    if (!exists(pdir)) continue;
    try { for (const f of list(pdir)) if (f.endsWith(".json")) out.push(`${day}/${f}`); } catch { /* 消えた日 */ }
  }
  return out.sort();
}

/**
 * 解けなかった頼み（純）: 解く前にあって、解いた後もまだある物。解いている間に他の係の試験が足した頼み（解く前に無かった物）は数えない
 *   ＝その依頼の材料が欠ける頼みだけを数える（12/23 の晩: 台本が落ちて 589 のうち大半が残ったまま試験が流れた）
 */
export function stuckPending(before: readonly string[], after: readonly string[]): string[] {
  const b = new Set(before);
  return after.filter((x) => b.has(x));
}
