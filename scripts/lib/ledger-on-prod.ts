// scripts/lib/ledger-on-prod.ts — 台帳で on（on・done）の行を、本番の実際（本番の env・段階の名簿と表・コードの既定）と照らす（作業員L・2026-11-30・純関数・LLM/DB なし）
//   統括役 11/30: #407 SEND_COMBO_TABLE は台帳 on なのに本番は off だった。食い違いは「数え方の誤り（counting）」の穴として gap-intake に流す。
//   材料はスイッチの一生の表（switch-life.json の行: code＝コードの既定・prod＝本番の env・staged＝段階の名簿と rollout_overrides・ledger＝台帳の行）。
//   本番の実際の決め方: 本番の env の値 → 段階の段 → コードの既定 → 台帳の switch_default の順に、最初にある物。
import { gapKeyOf, type Gap } from "./gap-types";

export type LifeLedgerRow = { sw: string; code: string | null; prod: string | null; staged: string | null; ledger: { id: number; stage: string; owner?: string | null; switch_default?: string | null } | null };
//   shadow・log・dry は「動いている（記録だけ）」＝off と別に数える（記録だけの部品は shadow が on の形）
export type OnProd = "on" | "shadow" | "off" | "unknown";
const OFFISH = new Set(["off", "0", "false", "none", "なし", ""]);
const SHADOWISH = new Set(["shadow", "log", "dry"]);
const kindOf = (v: string): OnProd => (OFFISH.has(v) ? "off" : SHADOWISH.has(v) ? "shadow" : "on");

/** 本番で実際に動いているか（純関数）。weak＝コードの既定が読めず台帳の既定で決めた（確かさが低い＝持ち主が確かめる） */
export function prodOnOf(r: Pick<LifeLedgerRow, "code" | "prod" | "staged" | "ledger">): { on: OnProd; by: string; weak?: boolean } {
  const p = (r.prod ?? "").trim().toLowerCase();
  if (p) return { on: kindOf(p), by: `本番の env=${p}` };
  const s = (r.staged ?? "").trim().toLowerCase();
  if (s) return { on: s === "all" || /^pct:/.test(s) ? "on" : s === "yuma" ? "off" : kindOf(s), by: `段階=${s}` };
  const c = (r.code ?? "").trim().toLowerCase();
  if (c && c !== "?" && c !== "staged") return { on: kindOf(c), by: `コードの既定=${c}` };
  const d = (r.ledger?.switch_default ?? "").trim().toLowerCase();
  if (d) return { on: kindOf(d), by: `台帳の既定=${d}（コードの既定が読めない）`, weak: true };
  return { on: "unknown", by: "読めない" };
}

export type OnProdMismatch = { id: number; sw: string; owner: string; ledgerStage: string; prod: OnProd; by: string; weak?: boolean };
/** 台帳で on・done なのに本番は off／読めない行（純関数） */
export function ledgerOnProdMismatches(rows: readonly LifeLedgerRow[]): { checked: number; off: OnProdMismatch[]; shadow: OnProdMismatch[]; unknown: OnProdMismatch[] } {
  const off: OnProdMismatch[] = [], shadow: OnProdMismatch[] = [], unknown: OnProdMismatch[] = [];
  let checked = 0;
  for (const r of rows) {
    const st = r.ledger?.stage;
    if (!r.ledger || (st !== "on" && st !== "done")) continue;
    checked++;
    const v = prodOnOf(r);
    const row = { id: r.ledger.id, sw: r.sw, owner: String(r.ledger.owner ?? "-"), ledgerStage: st, prod: v.on, by: v.by, ...(v.weak ? { weak: true } : {}) };
    if (v.on === "off") off.push(row); else if (v.on === "shadow") shadow.push(row); else if (v.on === "unknown") unknown.push(row);
  }
  const byId = (a: OnProdMismatch, b: OnProdMismatch) => a.id - b.id;
  return { checked, off: off.sort(byId), shadow: shadow.sort(byId), unknown: unknown.sort(byId) };
}

/** 穴の形に（gap-intake へ・数え方の誤り） */
export function ledgerOnProdGaps(m: ReturnType<typeof ledgerOnProdMismatches>, day: string): Gap[] {
  return m.off.map((x) => {
    const g = { source: "found_gap" as const, foundation: null, scene: null, station: null, cause: "counting" as const, what: `台帳 on・本番 off: ${x.sw}`, count: 1, convs: [], examIds: [], firstSeen: day, lastSeen: day, ledgerId: x.id, fixSwitch: x.sw };
    return { ...g, key: gapKeyOf(g) };
  });
}
export function ledgerOnProdMorningLine(m: ReturnType<typeof ledgerOnProdMismatches>): string {
  const head = `- 台帳の on と本番の照らし（台帳 on・done ${m.checked}行）`;
  if (!m.off.length && !m.unknown.length && !m.shadow.length) return `${head}: 食い違いなし`;
  const weak = m.off.filter((x) => x.weak).length;
  return `${head}: 本番 off ${m.off.length}${m.off.length ? `（${m.off.slice(0, 5).map((x) => `#${x.id} ${x.sw}`).join("・")}${m.off.length > 5 ? " ほか" : ""}${weak ? `・うち台帳の既定で決めた ${weak}` : ""}）` : ""}・記録だけで動いている ${m.shadow.length}・読めない ${m.unknown.length}`;
}
