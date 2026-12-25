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

export const MATERIAL_GATE_MIN = 20;
export const MATERIAL_GATE_RATIO = 0.5;
export type MaterialGateIn = {
  env?: Record<string, string | undefined>;
  /** 試験の依頼か（exam-near-hook の isExamJob） */ exam: boolean;
  /** --force で積んだ依頼 */ force?: boolean;
  /** 解く前の頼み（listPending） */ before: readonly string[];
  /** 解いた後の頼み */ after: readonly string[];
  /** 解かなかった訳（decideNearResolve の why・解いた時は null） */ resolverWhy?: string | null;
  /** もう一度解いた後か */ retried?: boolean;
};
export type MaterialGate = { hold: boolean; retry: boolean; stuck: number; line: string };
/**
 * 積む前の関所（材料・純）: 流す前に頼みを解いた後、解けない頼みが多い時は もう一度だけ解く → まだ多ければ $0 で止める。
 *   多い＝解けない頼みが EXAM_MATERIAL_GATE_MIN（既定 20）以上かつ解く前の半分（EXAM_MATERIAL_GATE_RATIO）以上（12/23 の晩: 台本が落ちて 589 の大半が残った形）。
 *   頼みが数個だけ残る（読めない頼み・1つの読みの失敗）は止めない（その問題だけ材料が欠ける＝比べの側が「材料が欠けた」に分けて数えない・realmiss-compare）。
 *   鍵のある env が無くて解けない時（no_env・env_missing）は もう一度解いても同じ＝そのまま止める。
 *   EXAM_MATERIAL_GATE=off で止めない／shadow＝数えて書くだけ。--force で積んだ依頼は止めない（行は書く）
 */
export function decideMaterialGate(i: MaterialGateIn): MaterialGate {
  const env = i.env ?? {};
  const sw = (env.EXAM_MATERIAL_GATE ?? "").trim().toLowerCase();
  const stuck = stuckPending(i.before, i.after).length;
  const B = i.before.length;
  if (sw === "off" || !i.exam || B === 0) return { hold: false, retry: false, stuck, line: "" };
  const min = Math.max(1, Math.floor(Number(env.EXAM_MATERIAL_GATE_MIN ?? "")) || MATERIAL_GATE_MIN);
  const rr = Number(env.EXAM_MATERIAL_GATE_RATIO ?? "");
  const ratio = rr > 0 && rr <= 1 ? rr : MATERIAL_GATE_RATIO;
  const cantRun = i.resolverWhy === "no_env" || i.resolverWhy === "env_missing";
  const many = stuck >= min && stuck / B >= ratio;
  const head = `材料の関所: 鍵が要る読みの頼み 解く前 ${B} → 解いた後 ${i.after.length}（解けない ${stuck}${cantRun ? `・解けない訳 ${i.resolverWhy}＝鍵のある env が無い` : ""}${i.retried ? "・もう一度解いた後" : ""}）`;
  if (!many) return { hold: false, retry: false, stuck, line: `${head}＝流す` };
  if (!i.retried && !cantRun) return { hold: false, retry: true, stuck, line: `${head}＝もう一度だけ解く` };
  if (sw === "shadow") return { hold: false, retry: false, stuck, line: `${head}＝本当なら止める（EXAM_MATERIAL_GATE=shadow・流す）` };
  if (i.force) return { hold: false, retry: false, stuck, line: `${head}＝止める所だが --force の依頼なので流す` };
  return { hold: true, retry: false, stuck, line: `${head}＝流さない（$0・材料が欠けたまま流すと main と全部 on で材料が違い、良し悪しを取り違える）` };
}
