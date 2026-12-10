// app/lib/deposit-key-fill.ts — 候補の敷金・礼金の空きを埋める決定論の読み（DB・ネットに触れない）
//   2026-12-10 作業員F（統括役の頼み 案1・案2・竹内さんの決め「敷金礼金0なら点数を高くする」が効かない本当の原因）
//   90日の候補で敷礼が空: 拡張 リアプロ 100%（41,668）・itandi 37.6%・🌟の時点の候補 31.6%
//   案1 リアプロ: 拡張は行のセル（cells）と見出し（head）を送っていて、見出し「敷金礼金」の列に「なし なし」「0 1ヶ月」「なし 50,000円」が載っている。
//       candidate-facts.parseFactsFromText は「敷」「礼」のラベルの付いた文しか読まないので、ラベルの無いセルが読めず 100% 空だった。
//       → 見出しの位置でセルを取り、空白で2つに分けて 敷金・礼金 に入れる（[備考有] は外す）。
//       関西の「保証金償却・敷引」の列に 0 でない金額がある時は、敷金を 0 にしない（敷金の代わりの保証金がある＝初期費用は0ではない）
//   案2 円だけの敷礼: itandi（礼金 569・敷金 98）・画像の読み（礼金 96）で、円だけが入り月数が空。0円は 0・それ以外は家賃で割り 0.5 月で丸める（0.5〜12 の時だけ）
//   どちらも空いている項目だけを埋める（拡張が読めた値は触らない）。スイッチ DEPOSIT_KEY_FILL（既定 off）
import { stagedOnGlobal } from "./staged-global";

type Env = Record<string, string | undefined>;
export const DEPOSIT_KEY_FILL = "DEPOSIT_KEY_FILL";
export const depositKeyFillOn = (env?: Env) => stagedOnGlobal("DEPOSIT_KEY_FILL", env); // 名前は文字列で直書き（stage-coverage の点検が読める形・12/10 作業員F）

const half = (s: string) => s.normalize("NFKC");
export type DkValue = { months: number | null; yen: number | null };

/** セルの1つの値: 「なし」「----」「0」「0円」「0ヶ月」→ 0 ／「1ヶ月」「1.5ヶ月」→ 月数 ／「50,000円」→ 円 ／読めない（「円」だけ・数字だけの 0 以外）→ null */
export function cellDkValue(v: string | null | undefined): DkValue | null {
  const s = half(String(v ?? "")).replace(/\[備考有\]/g, "").trim();
  if (!s) return null;
  if (/^(?:なし|無し|無|-+|ー+|0|0円|0ヶ月|0か月|0カ月)$/.test(s)) return { months: 0, yen: null };
  const m = s.match(/^(\d+(?:\.\d+)?)\s*[ヶかカケヵ]\s*月$/);
  if (m) return { months: parseFloat(m[1]), yen: null };
  const y = s.replace(/,/g, "").match(/^(\d+)\s*円$/);
  if (y) { const n = parseInt(y[1], 10); return n === 0 ? { months: 0, yen: null } : { months: null, yen: n }; }
  const w = s.match(/^(\d+(?:\.\d+)?)\s*万\s*円?$/);
  if (w) return { months: null, yen: Math.round(parseFloat(w[1]) * 10000) };
  return null;
}

function headList(head: unknown): string[] {
  if (Array.isArray(head)) return head.map((x) => String(x ?? ""));
  if (typeof head === "string") { try { const a = JSON.parse(head); return Array.isArray(a) ? a.map((x) => String(x ?? "")) : []; } catch { return []; } }
  return [];
}
/** 「なし なし」→ ["なし","なし"]（2つに分けられなければ null） */
function twoValues(cell: string): [string, string] | null {
  const parts = half(cell).replace(/\[備考有\]/g, " ").trim().split(/\s+/).filter(Boolean);
  return parts.length === 2 ? [parts[0], parts[1]] : null;
}
/** 保証金の列に 0 でない金額があるか（「なし ----」「---- ----」「なし 円」は無い扱い） */
function hasHoshoAmount(cell: string | null | undefined): boolean {
  const s = half(String(cell ?? "")).replace(/,/g, "");
  return /[1-9]\d*\s*(?:円|万|[ヶかカケヵ]\s*月|%)/.test(s);
}

/** 案1: リアプロの行のセルと見出しから敷金・礼金（見出し「敷金礼金」が無い・2つに分けられない時は null） */
export function depositKeyFromCells(head: unknown, cells: unknown): { deposit: DkValue | null; key: DkValue | null; hosho: boolean } | null {
  const h = headList(head);
  const c = Array.isArray(cells) ? cells.map((x) => String(x ?? "")) : [];
  const i = h.findIndex((x) => x.replace(/\s/g, "") === "敷金礼金");
  if (i < 0 || !c[i]) return null;
  const two = twoValues(c[i]);
  if (!two) return null;
  const j = h.findIndex((x) => /^保証金/.test(x.replace(/\s/g, "")));
  const hosho = j >= 0 && hasHoshoAmount(c[j]);
  let deposit = cellDkValue(two[0]);
  if (hosho && deposit?.months === 0) deposit = null; // 保証金がある＝敷金の代わりがある。0 にしない
  return { deposit, key: cellDkValue(two[1]), hosho };
}

/** 案2: 円だけの敷礼を月数に（0円は 0・家賃があれば 0.5 月で丸め・0.5〜12 の外は入れない） */
export function monthsFromYen(yen: number | null | undefined, rent: number | null | undefined): number | null {
  if (typeof yen !== "number" || !Number.isFinite(yen) || yen < 0) return null;
  if (yen === 0) return 0;
  if (typeof rent !== "number" || !Number.isFinite(rent) || rent < 15000) return null;
  const m = Math.round((yen / rent) * 2) / 2;
  return m >= 0.5 && m <= 12 ? m : null;
}

type Cand = Record<string, unknown> & { src?: Record<string, string> };
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** 候補1件の敷金・礼金の空きを埋める（空いている項目だけ・埋めた項目名を返す）。off は何もしない */
export function fillDepositKey(c: Cand, env?: Env): string[] {
  if (!depositKeyFillOn(env)) return [];
  const filled: string[] = [];
  const src = (c.src ??= {});
  const put = (k: "deposit" | "key_money", v: DkValue | null, tag: string) => {
    if (!v) return;
    if (v.months != null && !isNum(c[`${k}_months`])) { c[`${k}_months`] = v.months; src[`${k}_months`] = tag; filled.push(`${k}_months`); }
    if (v.yen != null && !isNum(c[`${k}_yen`])) { c[`${k}_yen`] = v.yen; src[`${k}_yen`] = tag; filled.push(`${k}_yen`); }
  };
  if (!isNum(c.deposit_months) || !isNum(c.key_money_months)) {
    const r = depositKeyFromCells(c.head, c.cells);
    if (r) { put("deposit", r.deposit, "cells_head"); put("key_money", r.key, "cells_head"); }
  }
  const rent = isNum(c.rent) ? c.rent : null;
  for (const k of ["deposit", "key_money"] as const) {
    if (isNum(c[`${k}_months`])) continue;
    const m = monthsFromYen(c[`${k}_yen`] as number | null | undefined, rent);
    if (m != null) { c[`${k}_months`] = m; src[`${k}_months`] = "yen_rent"; filled.push(`${k}_months`); }
  }
  return filled;
}
