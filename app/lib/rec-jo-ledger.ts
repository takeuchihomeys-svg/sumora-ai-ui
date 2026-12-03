// app/lib/rec-jo-ledger.ts — AIX【物件オススメ】の1通目の帖数は「資料に字で有る時だけ」（出口・純関数・2026-12-03 作業員A）
//
// 竹内さん決め（12/03 夕・案A）: 物件オススメの1通目の帖数は、資料（台帳＝資料の書き起こし）に字のまま有る時だけ書いてよい。
//   画像の読み・計算・推測で出た帖数（資料の字に無い数）は外す。
//   ・台帳が無い時・書き起こしが空の時は外さない（決めつけない）
//   ・2通目・物件出しは今の決まり（KB bbab5041 ③・12/03「帖数は書かない」）のまま＝ここでは触らない
// スイッチ AIX_REC_JO_FROM_LEDGER_ONLY（既定 off）:
//   =shadow … 外すはずの帖数と前後の文をログだけ（文は変えない）
//   on（段: _STAGE=yuma|pct:N|all・=on）… 外す
// 外し方: 数と「帖・畳・J」だけ外し、部屋の言葉（リビング・洋室 等）は残す（「リビング9帖・洋室8帖」→「リビング・洋室」）。
//   「約」「（9帖）」の括弧ごと・「9帖の洋室」の「の」も外す。外した後の「・・」「、、」等を整える。
// ■ 監査で止めた（12/03・scripts/audit-rec-jo-ledger.ts・直近60日の下書き 40件）: 外す 47・残す 15・台帳なしで外さない 5。
//   外す 47 のうち実送信が見つかった 45 の中 40 は竹内さん・スタッフがそのまま送った数（間取り図に字で有る帖）＝誤削除の候補 40。
//   元: 今の台帳の書き起こし（約700字）は間取り図の部屋の帖（「DK 6.3帖」等）を写していない（間取タイプ・専有面積だけ）。
//   → 台帳が間取り図の部屋の帖を字のまま写すまで on にしない（shadow のログだけ）。外し方の文の形（「リビング・洋室」）は目で読んで崩れ少（「洋室・洋室の2K」「洋室との2LDK」は不自然）
import { stagedOn, STAGE_OFF } from "./switch-stage";

type Env = Record<string, string | undefined>;
export const REC_JO_SWITCH = "AIX_REC_JO_FROM_LEDGER_ONLY";
export type RecJoMode = "off" | "shadow" | "on";
export function recJoMode(env: Env = typeof process !== "undefined" ? process.env : {}): RecJoMode {
  if (String(env[REC_JO_SWITCH] ?? "").trim().toLowerCase() === "shadow") return "shadow";
  // 2026-12-03 作業員L 2代目（merge-1203g）: 名前を直書き（stage-coverage は stagedOn("名前") の直書きだけを段階の読みと数える・動きは同じ）
  return stagedOn("AIX_REC_JO_FROM_LEDGER_ONLY", env, STAGE_OFF) ? "on" : "off";
}

const nk = (s: string) => String(s ?? "").normalize("NFKC");
const num = (s: string) => Number(nk(s));

/** 文の中の帖数の主張（数・帖/畳/J） */
export type JoClaim = { text: string; value: number; index: number };
const CLAIM_RE = /(?<![\d０-９.．])([\d０-９]{1,2}(?:[.．][\d０-９]{1,2})?)\s*(?:帖|畳|Ｊ|J(?![a-zA-Z]))/g;
export function joClaimsInText(text: string): JoClaim[] {
  const out: JoClaim[] = [];
  for (const m of String(text ?? "").matchAll(CLAIM_RE)) {
    const v = num(m[1]);
    if (v > 0 && v < 60) out.push({ text: m[0], value: v, index: m.index ?? 0 });
  }
  return out;
}

/** 台帳（書き起こし・行）に字で有る帖の数。「洋6・LDK10.3」の様に帖の字が無い間取りの内訳も数える */
export function ledgerJoValues(ledger: { transcript?: unknown; lines?: unknown } | null | undefined): number[] {
  if (!ledger) return [];
  const lines = Array.isArray(ledger.lines) ? ledger.lines.map((l) => String(l ?? "")) : [];
  const t = nk([String(ledger.transcript ?? ""), ...lines].join("\n"));
  const out = new Set<number>();
  for (const m of t.matchAll(/(?<![\d.])(\d{1,2}(?:\.\d{1,2})?)\s*(?:帖|畳|J(?![a-zA-Z])|jo\b)/g)) out.add(Number(m[1]));
  for (const m of t.matchAll(/(?:洋室?|和室?|LDK|DK|LD|K|リビング|ダイニング|キッチン|寝室|居室)\s*[:：]?\s*(\d{1,2}(?:\.\d{1,2})?)(?![\d.]*\s*(?:㎡|m|円|分|階|年|万|号|F|丁目|番))/g)) out.add(Number(m[1]));
  return [...out].filter((n) => n > 0 && n < 60);
}

/** 台帳があるか（書き起こしか行に字がある） */
export function hasLedgerText(ledger: { transcript?: unknown; lines?: unknown } | null | undefined): boolean {
  if (!ledger) return false;
  const lines = Array.isArray(ledger.lines) ? ledger.lines : [];
  return String(ledger.transcript ?? "").trim().length > 0 || lines.some((l) => String(l ?? "").trim().length > 0);
}

/** 1つの主張を文から外す（部屋の言葉は残す） */
function removeClaimAt(text: string, c: JoClaim): string {
  let s = c.index, e = c.index + c.text.length;
  // 前の「約」「およそ」
  const pre = text.slice(Math.max(0, s - 3), s);
  const pm = pre.match(/(?:約|およそ|約\s)$/);
  if (pm) s -= pm[0].length;
  // 括弧ごと（「洋室（8帖）」「(約9帖)」）
  const before = text.slice(0, s), after = text.slice(e);
  const ob = before.match(/[（(]\s*$/), cb = after.match(/^\s*[）)]/);
  if (ob && cb) { s -= ob[0].length; e += cb[0].length; }
  else {
    // 「9帖の洋室」「8帖ある」の後ろの「の」（部屋の言葉が続く時だけ）
    const nm = text.slice(e).match(/^の(?=(?:洋室|和室|リビング|LDK|DK|お部屋|居室|寝室|ダイニング|キッチン))/);
    if (nm) e += nm[0].length;
  }
  return text.slice(0, s) + text.slice(e);
}

/** 外した後の区切りを整える */
function tidy(text: string): string {
  return text
    .replace(/・{2,}/g, "・")
    .replace(/、{2,}/g, "、")
    .replace(/([（(])\s*[・、]/g, "$1")
    .replace(/[・、]\s*([）)])/g, "$1")
    .replace(/[（(]\s*[）)]/g, "")
    .replace(/(^|\n)([ \t　]*)[・、]/g, "$1$2")
    .replace(/[・、](\s*)(\n|$)/g, "$1$2")
    .replace(/[ \t　]{2,}/g, " ");
}

export type RecJoResult = {
  mode: RecJoMode;
  /** 台帳が無い・字が無い＝外さない */
  skipped: "no_ledger" | null;
  claims: number;
  kept: string[];
  removed: string[];
  /** 外した後の文（shadow でも作る・送る文に使うのは on の時だけ） */
  after: string;
  /** 実際に返す文（on の時だけ after） */
  text: string;
};

/** 1通目の帖数を台帳の字と照らす。台帳に字のまま無い数は外す（on）か、外すはずとして返す（shadow） */
export function recJoFromLedgerOnly(text: string, ledger: { transcript?: unknown; lines?: unknown } | null | undefined, mode: RecJoMode): RecJoResult {
  const src = String(text ?? "");
  const claims = joClaimsInText(src);
  const base: RecJoResult = { mode, skipped: null, claims: claims.length, kept: [], removed: [], after: src, text: src };
  if (mode === "off" || claims.length === 0) return base;
  if (!hasLedgerText(ledger)) return { ...base, skipped: "no_ledger" };
  const vals = ledgerJoValues(ledger);
  const bad = claims.filter((c) => !vals.some((v) => Math.abs(v - c.value) < 0.05));
  const kept = claims.filter((c) => !bad.includes(c)).map((c) => c.text);
  let after = src;
  for (const c of [...bad].sort((a, b) => b.index - a.index)) after = removeClaimAt(after, c);
  after = bad.length ? tidy(after) : src;
  return { ...base, kept, removed: bad.map((c) => c.text), after, text: mode === "on" ? after : src };
}
