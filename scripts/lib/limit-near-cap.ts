// scripts/lib/limit-near-cap.ts — 名簿（supabase-limit-allow.json）に残る 1,000超の読みの表で、表の行が 1,000 に近い物（純関数・LLM なし）
//
// 2026-12-25 作業員W2（#1601 ④ の見張り・d37da9440 と同じ型）: 指摘の帳面 owner_pointers は 816行・1日 約80行で、名簿に残る .limit(2000/3000/5000) 8か所が
//   12/27〜28 に黙って切れ始めるところだった（d37da9440 で直した）。名簿の関所（scripts/supabase-limit-guard.ts）は「場所の数」を見て「表の行の数」を見ないので、
//   表が伸びて切れ始める前に気づけない。→ 名簿の表ごとに表の行の数（count=estimated: 1,000 より下は正しい数・上は見積り）を読み、
//   近い（既定 700〜999）・超えたばかり（1,000〜1,499）の表を毎晩の危ない所の見張り（scripts/hazard-audit.ts の (b2)）に1行。
//   1,500 以上の表は、場所の条件で狭めて読む物が多く切れ方が場所しだいなので、ここでは出さない（名簿の関所と各台本の持ち主に任せる）。
//   12/25 16時の初回: 帯に 8表（超えた 6: screen_watch_events 1,378・takeuchi_compose_examples 1,357・property_condition_history 1,226・shadow_brain_runs 1,069・
//   property_sheet_facts 1,026・provider_shadow_logs 1,017／近い 2: estimate_records 861・station_map 819）。本番の場所の条件で数えると今は切れていない
//   （影の7日 267・影の1日の最大 109・別の提供元の影の1日の最大 105・条件の履歴の30日 641・画面の見張り 7日 14 と 28日 86・竹内さんの手本の選びは 200 済みで読まない）。
//   → 表の行は上限の見積りなので、毎晩 × にせず「前の晩の控えに無い表が帯に入った晩」だけ × にする（(a) の「新+」と同じ形）。
//   直し方は名簿の関所と同じ: scripts は fetchAllRows／fetchAllRowsResult、app は readRowsUpTo（.order("id").range(a, b)）→ supabase-limit-guard --tighten
import type { AllowList } from "./supabase-limit-scan";

export const NEAR_CAP = { lo: 700, cap: 1000, hi: 1500 } as const;

/** 名簿の 1,000超の鍵（「ファイル|表」）を表ごとに。頁なし（「ファイル|表|頁なし」）と名前の分からない表（「?…」）は除く */
export function allowTablesOf(allow: AllowList | null | undefined): Map<string, { sites: number; files: string[] }> {
  const m = new Map<string, { sites: number; files: string[] }>();
  for (const [k, n] of Object.entries(allow ?? {})) {
    const p = k.split("|");
    if (p.length !== 2 || !p[0] || !p[1] || p[1].startsWith("?") || !(Number(n) > 0)) continue;
    const cur = m.get(p[1]) ?? { sites: 0, files: [] };
    cur.sites += Number(n);
    cur.files.push(p[0]);
    m.set(p[1], cur);
  }
  return m;
}

export type NearCapRow = { table: string; rows: number; sites: number; files: string[]; state: "near" | "over" };
export type NearCapResult = { hits: NearCapRow[]; unread: string[]; tables: number };

/** 表の行の数（読めない表は null）から、近い・超えたばかりの表を行の多い順に */
export function nearCapOf(allow: AllowList | null | undefined, rowsOf: Readonly<Record<string, number | null | undefined>>, o: { lo?: number; cap?: number; hi?: number } = {}): NearCapResult {
  const lo = o.lo ?? NEAR_CAP.lo, cap = o.cap ?? NEAR_CAP.cap, hi = o.hi ?? NEAR_CAP.hi;
  const tabs = allowTablesOf(allow);
  const hits: NearCapRow[] = [];
  const unread: string[] = [];
  for (const [table, v] of tabs) {
    const r = rowsOf[table];
    if (r == null || !Number.isFinite(r)) { unread.push(table); continue; }
    if (r >= lo && r < hi) hits.push({ table, rows: r, sites: v.sites, files: [...v.files].sort(), state: r >= cap ? "over" : "near" });
  }
  hits.sort((a, b) => b.rows - a.rows || a.table.localeCompare(b.table));
  return { hits, unread: unread.sort(), tables: tabs.size };
}

const comma = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
const rowJa = (h: NearCapRow) => `${h.table} ${comma(h.rows)}${h.state === "over" ? "（超えた）" : ""}・${h.sites}か所`;

/**
 * 危ない所の見張りの1行（(b2)）。表の行は場所の読みの上限の見積り（場所の条件で狭める読みは、表が 1,000 を超えても切れていないことがある）なので、
 * 毎晩 × にはしない: 前の控え（prev＝前の晩の帯の表）に無い表が帯に入った晩だけ ×（(a) の「新+」と同じ形）。控えが無い晩（初回）は全部を新しいと数える。
 * 帯に表が無ければ ○・全部の表が読めなければ ?
 */
export function nearCapCheck(r: NearCapResult, prev: readonly string[] | null = null): { ok: boolean | null; line: string; detail: string[] } {
  if (r.tables === 0) return { ok: null, line: "名簿の表の行: 名簿が無い", detail: [] };
  if (r.unread.length === r.tables) return { ok: null, line: `名簿の表の行: 不明（${r.tables}表とも読めない）`, detail: [] };
  const seen = r.tables - r.unread.length;
  const before = new Set(prev ?? []);
  const fresh = r.hits.filter((h) => !before.has(h.table));
  const freshSet = new Set(fresh.map((h) => h.table));
  const ja = (h: NearCapRow) => `${freshSet.has(h.table) ? "新 " : ""}${rowJa(h)}`;
  const head = r.hits.length
    ? `名簿の読みが残る表で行が 1,000 に近い ${r.hits.length}表（新+${fresh.length}・${seen}表を見た）: ${[...fresh, ...r.hits.filter((h) => !freshSet.has(h.table))].slice(0, 5).map(ja).join("／")}${r.hits.length > 5 ? ` ほか ${r.hits.length - 5}表` : ""}`
    : `名簿の読みが残る表で行が 1,000 に近い表 0（${seen}表を見た）`;
  return {
    ok: fresh.length === 0,
    line: head + (r.unread.length ? `・読めない ${r.unread.length}表` : ""),
    detail: [
      ...r.hits.map((h) => `${ja(h)}: ${h.files.slice(0, 4).join("・")}${h.files.length > 4 ? ` ほか ${h.files.length - 4}` : ""} → 場所の条件で 1,000 を超えるかを確かめ、超えるなら fetchAllRows／readRowsUpTo（.order("id").range）に直して supabase-limit-guard --tighten`),
      ...(r.unread.length ? [`読めない表: ${r.unread.slice(0, 10).join("・")}${r.unread.length > 10 ? ` ほか ${r.unread.length - 10}` : ""}`] : []),
    ],
  };
}
