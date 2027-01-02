// scripts/lib/close-line.ts — 頼みの行と弱い所の行の「線」（【線】）を読み、本番の数が線に届くまで閉じさせない門の正本（純関数・台帳 #2093・柱8）
//
// 2026-12-30 統括役（竹内さん 12/29 23時台「ちゃんと強化するまでとか、土台整えないと土台整えるまでっていうのを仕組み化せえへんとあかへん」・
//   12/30 6時台「すすめてよい」・KB e1b48e32）:
//   閉じる条件は「部品を作った事」でなく「本番の数が線に届いた事」。線は行を作る時に決め、毎朝数え、届くまで閉じさせない。
//
// 理解の書面（決まり8）:
//   ① 形: 閉じる前の分かれ道（線に届いた → 閉じてよい／届かない・数が出ていない → 閉じない）＋毎朝の数え（繰り返し）＋行を作る時の入口の条件
//   ② 前提: 入口＝竹内さんの頼み（owner_request）と弱い所（found_gap）の行を作る時（決めの後 LINE_RULE_SINCE に作った行から）。
//      出口＝on／done にする時。例外＝(i) 決めの前に作った行（数えない） (ii) 文の線（数で読めない）は閉じる時に本番の数の根拠（pillar-intake の closeBasis）で見る
//      (iii) 竹内さんの頼みは線に届いても waiting_owner で竹内さんに見せる（KB e5927f92・ここは数の門だけ） (iv) 柱の頭の行・流れの点検が自動で作る行
//      （「改善の流れの詰まり: 」の行＝点検が緑に戻れば自動で閉じる＝線は点検そのもの）は数えない
//   ③ 入れ物: 列は足さない（DDL なし）。next_step の最初の【線】の1行。数で読める項＝「<物差し>[@<scope>] <比べ> <数>」
//      （物差し＝quality_daily の metric・scope の既定は all・比べ＝≧ ≦ ＝ ＞ ＜ と >= <= = > <）。項は1行にいくつでも（「／」等で区切る）。
//      数で読める項が1つも無い線は「文の線」。線を直す時は最初の【線】の行を書き換える（後ろに2本目を足さない）
//   ④ 竹内さんの言葉の言い直し（私の受け取り）: 弱い所と頼みの行は、効いたと言える数（線）を先に決めて持ち、その数に本番で届くまで閉じない。
//      届かない時は閉じずに、届かない訳（届いていない・順番・組み合わせのぶつかり・土台が足りない・物差しの誤り）を分けて次の手を足す
//
// 使う所: scripts/check-improve-flow.ts（流れの点検の行 close_line_gate）・scripts/work-items.ts（--add と --stage の門）。試験は scripts/lib/__tests__/close-line.test.ts
import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchAllRowsResult } from "./fetch-all-rows";
import { CURRENT_OWNERS } from "../../app/lib/db-tidy";
import { isQdScope, QD_SCOPES, QD_SCOPE_CHECK } from "../../app/lib/quality-daily-scope";

/** 線の決めの始まり（竹内さん 12/29 23時台＝2026-12-29T14:00Z）。これより前に作った行は線の無い行に数えない・これより前の閉じは照らさない */
export const LINE_RULE_SINCE = Date.parse("2026-12-29T14:00:00Z");
export const LINE_MARK = "【線】";
/** 線の物差しの今の数とみなす新しさ（JST の日で、今日から数えてこの日数より古い行は「数が出ていない」） */
export const LINE_FRESH_DAYS = 3;
/** 線を持たせる行の出どころ */
export const LINE_ORIGINS: ReadonlySet<string> = new Set(["owner_request", "found_gap"]);
/** 流れの点検が自動で作る行の題の頭（scripts/lib/flow-ledger-sync.ts の FLOW_LEDGER_PREFIX と同じ字） */
export const FLOW_AUTO_PREFIX = "改善の流れの詰まり: ";
export const PILLAR_HEAD = "【絶対・柱"; // scripts/lib/pillar-intake.ts の isPillarTitle と同じ字（試験で見る）
const CLOSED = new Set(["on", "done"]);
const D = 86_400_000;

export type LineOp = ">=" | "<=" | "=" | ">" | "<";
export type LineTerm = { metric: string; scope: string; op: LineOp; value: number; raw: string };
export type ParsedLine = { has: boolean; text: string | null; terms: LineTerm[] };

const OP_OF: Record<string, LineOp> = { "≧": ">=", "≥": ">=", ">=": ">=", "＞＝": ">=", "≦": "<=", "≤": "<=", "<=": "<=", "＜＝": "<=", "＝": "=", "=": "=", "＞": ">", ">": ">", "＜": "<", "<": "<" };
// 物差しの名前は頭が英小文字か _ で、「:」の区切り（backdata:flow:breaks:build_miss・own:_reach:summary）か「_」（reply_match_28d・aix_first_match）を持つ。
// 「:」も「_」も無い英字（on・v2 等）は物差しに数えない（文の中の英字を拾わない）。scope は @ の後（空白と比べの字の前まで）
const TERM_RE = /(?<![A-Za-z0-9_:])([a-z_][a-z0-9_]*(?::[A-Za-z0-9_.\-]+)*)(?:@([^\s　≧≥≦≤＝=<>＞＜]+))?\s*(＞＝|＜＝|>=|<=|≧|≥|≦|≤|＝|=|＞|>|＜|<)\s*(-?\d[\d,]*(?:\.\d+)?)\s*(?:%|％)?/g;

/** 線の文: 行の頭（前の空白は除く）にある最初の【線】の行。行の頭に無ければ最初の【線】から（「【線】は今のまま」のように文の中で線を指すだけの字より、行の頭の線を先に取る）。無ければ null */
export function lineTextOf(nextStep: string | null | undefined): string | null {
  const s = nextStep ?? "";
  if (!s.includes(LINE_MARK)) return null;
  const head = s.split("\n").find((l) => l.trimStart().startsWith(LINE_MARK));
  if (head != null) return head.trimStart().slice(LINE_MARK.length).trim();
  const i = s.indexOf(LINE_MARK);
  const end = s.indexOf("\n", i);
  return s.slice(i + LINE_MARK.length, end < 0 ? undefined : end).trim();
}

/** 線を読む: 【線】の有無・線の文・数で読める項 */
export function parseLine(nextStep: string | null | undefined): ParsedLine {
  const text = lineTextOf(nextStep);
  if (text == null) return { has: false, text: null, terms: [] };
  const terms: LineTerm[] = [];
  for (const m of text.matchAll(TERM_RE)) {
    if (!/[:_]/.test(m[1])) continue;
    const value = Number(m[4].replace(/,/g, ""));
    if (!Number.isFinite(value)) continue;
    terms.push({ metric: m[1], scope: m[2] ?? "all", op: OP_OF[m[3]], value, raw: m[0].trim() });
  }
  return { has: true, text, terms };
}

/**
 * 2027-01-02 作業員W1（#2282・#2217 の子）: 線の項の scope が quality_daily の決まり（QD_SCOPES）の外＝その項の数は1日も来ない（純関数）。
 *   01/01 に #2217・#2221 の線へ「…@exam ≧ 90」を書いたが、scope exam は quality_daily_scope_chk の外で、書く台本も断られていた。線を書く時に気づける形にする
 */
export function lineScopeOutsideOf(p: Pick<ParsedLine, "terms">): LineTerm[] { return p.terms.filter((t) => !isQdScope(t.scope)); }
export function lineScopeOutsideText(xs: readonly LineTerm[]): string | null {
  return xs.length ? `⚠ 線の項の scope が quality_daily の決まりの外（${QD_SCOPE_CHECK} は ${QD_SCOPES.join("・")} だけ＝この項の数は来ない）: ${xs.map((x) => x.raw).join("／")}` : null;
}

/** 1つの項が今の数で届いているか（数が無ければ null） */
export function termMet(t: Pick<LineTerm, "op" | "value">, v: number | null | undefined): boolean | null {
  if (v == null || !Number.isFinite(v)) return null;
  switch (t.op) {
    case ">=": return v >= t.value;
    case "<=": return v <= t.value;
    case "=": return Math.abs(v - t.value) < 1e-9;
    case ">": return v > t.value;
    case "<": return v < t.value;
  }
}

export type LineLatest = ReadonlyMap<string, { day: string; value: number | null }>;
export const lineKeyOf = (metric: string, scope: string) => `${metric}|${scope}`;
const jstDay = (ms: number) => new Date(ms + 9 * 3_600_000).toISOString().slice(0, 10);

export type LineState = "none" | "text_only" | "met" | "unmet" | "no_data";
export type LineVerdict = { state: LineState; unmet: LineTerm[]; noData: LineTerm[]; values: Array<{ term: LineTerm; day: string | null; value: number | null }> };

/** 線の今: 項が1つでも届いていなければ unmet・届いていない項が無く数の無い項があれば no_data・全部届けば met */
export function lineVerdictOf(p: ParsedLine, latest: LineLatest, nowMs: number, freshDays = LINE_FRESH_DAYS): LineVerdict {
  if (!p.has) return { state: "none", unmet: [], noData: [], values: [] };
  if (!p.terms.length) return { state: "text_only", unmet: [], noData: [], values: [] };
  const oldest = jstDay(nowMs - freshDays * D);
  const unmet: LineTerm[] = [], noData: LineTerm[] = [];
  const values: LineVerdict["values"] = [];
  for (const t of p.terms) {
    const cur = latest.get(lineKeyOf(t.metric, t.scope));
    const fresh = cur && cur.day >= oldest ? cur : null;
    values.push({ term: t, day: cur?.day ?? null, value: cur?.value ?? null });
    const ok = termMet(t, fresh?.value ?? null);
    if (ok === null) noData.push(t); else if (!ok) unmet.push(t);
  }
  return { state: unmet.length ? "unmet" : noData.length ? "no_data" : "met", unmet, noData, values };
}

/** 線の今を1行の文に（門の断り・点検の文） */
export function lineVerdictText(v: LineVerdict): string {
  if (v.state === "none") return "【線】が無い";
  if (v.state === "text_only") return "文の線（数で読める項が無い＝閉じる時は本番の数の根拠で見る）";
  const one = (x: LineVerdict["values"][number]) => `${x.term.raw}（今 ${x.value == null ? "—" : x.value}${x.day ? `・${x.day}` : "・行なし"}${isQdScope(x.term.scope) ? "" : "・scope が決まりの外＝数が来ない"}）`;
  const mark = v.state === "met" ? "届いた" : v.state === "unmet" ? "届いていない" : "数が出ていない";
  return `線に${mark}: ${v.values.map(one).join("／")}`;
}

export type CloseLineRowIn = {
  id: number; title: string | null; owner: string | null; origin: string | null; stage: string; created_at: string;
  next_step?: string | null; done_at?: string | null; progress_at?: string | null; updated_at?: string | null;
};
export type CloseLineRow = { id: number; title: string; owner: string | null; origin: string | null; terms?: string[] };
export type CloseLineFacts = {
  /** 決めの後に作った頼み・弱い所の行（柱の頭・流れの点検の自動の行・dropped は除く） */
  made: number;
  /** そのうち【線】の無い行（線を必ず持たせる行＝竹内さんの頼みは段によらず・弱い所は今いる人が持って始めた行） */
  missing: CloseLineRow[];
  /** 【線】の無い弱い所の行のうち、まだ始めていない（todo）か人が持っていない物の数＝赤にしない（始める時＝todo から動かす時に線を書く）。
   *  見張りの台本が作り自動の入口（pillar-intake-run）が統括役に渡した行もここ（12/30 07時 #2102・#2103 check-linkage の行）＝持ち主だけでは人が作った行と分けられないため */
  deferredMissing: number;
  /** 【線】のある行のうち、数で読める項がある行／文の線だけの行 */
  readable: number;
  textOnly: number;
  /** 7日のうち（かつ決めの後）に on／done にした線のある行の数と、そのうち線に届いていない・数が出ていない行 */
  closed: number;
  unmet: CloseLineRow[];
  noData: CloseLineRow[];
  /** 開いている行で数で読める線を持つ物: 届いた（閉じてよい）／まだ */
  openMet: CloseLineRow[];
  openUnmet: number;
};

/** 線を持たせる行か（出どころ・柱の頭・流れの点検の自動の行・dropped） */
export function lineTarget(r: Pick<CloseLineRowIn, "origin" | "title" | "stage">): boolean {
  if (!LINE_ORIGINS.has(String(r.origin ?? ""))) return false;
  const t = String(r.title ?? "");
  if (t.startsWith(PILLAR_HEAD) || t.startsWith(FLOW_AUTO_PREFIX)) return false;
  return r.stage !== "dropped";
}
const PEOPLE: ReadonlySet<string> = new Set(CURRENT_OWNERS);
/** 線を必ず持たせる行か: 竹内さんの頼みは誰が持っても段によらず・弱い所は今いる人（app/lib/db-tidy の CURRENT_OWNERS）が持って始めた時（todo でない） */
export function lineRequired(r: Pick<CloseLineRowIn, "origin" | "title" | "stage" | "owner">): boolean {
  return lineTarget(r) && (r.origin === "owner_request" || (PEOPLE.has(String(r.owner ?? "")) && r.stage !== "todo"));
}

const closedAt = (r: CloseLineRowIn) => Date.parse(r.done_at ?? r.progress_at ?? r.updated_at ?? "");
const rowOf = (r: CloseLineRowIn, terms?: LineTerm[]): CloseLineRow => ({ id: r.id, title: r.title ?? "", owner: r.owner, origin: r.origin, ...(terms?.length ? { terms: terms.map((t) => t.raw) } : {}) });

/** 台帳の全部の行と物差しの今の数から、線の門の事実を作る（純） */
export function closeLineFacts(rows: ReadonlyArray<CloseLineRowIn>, latest: LineLatest, nowMs: number, o: { days?: number; sinceMs?: number; freshDays?: number } = {}): CloseLineFacts {
  const since = o.sinceMs ?? LINE_RULE_SINCE;
  const from = Math.max(nowMs - (o.days ?? 7) * D, since);
  const out: CloseLineFacts = { made: 0, missing: [], deferredMissing: 0, readable: 0, textOnly: 0, closed: 0, unmet: [], noData: [], openMet: [], openUnmet: 0 };
  for (const r of rows) {
    if (!lineTarget(r)) continue;
    const p = parseLine(r.next_step);
    const made = Date.parse(r.created_at) >= since;
    if (made) {
      out.made++;
      if (!p.has) { if (lineRequired(r)) out.missing.push(rowOf(r)); else out.deferredMissing++; }
      else if (p.terms.length) out.readable++;
      else out.textOnly++;
    }
    if (!p.terms.length) continue;
    const v = lineVerdictOf(p, latest, nowMs, o.freshDays);
    if (CLOSED.has(r.stage)) {
      const t = closedAt(r);
      if (!Number.isFinite(t) || t < from) continue;
      out.closed++;
      if (v.state === "unmet") out.unmet.push(rowOf(r, v.unmet));
      else if (v.state === "no_data") out.noData.push(rowOf(r, v.noData));
    } else if (v.state === "met") out.openMet.push(rowOf(r));
    else out.openUnmet++;
  }
  for (const xs of [out.missing, out.unmet, out.noData, out.openMet]) xs.sort((a, b) => b.id - a.id);
  return out;
}

/** 線の項の物差しの今の数を quality_daily から読む（14日・頁で全部・物差しの名前が無ければ空） */
export async function fetchLineLatest(sb: SupabaseClient, terms: ReadonlyArray<Pick<LineTerm, "metric">>, nowMs: number): Promise<{ latest: Map<string, { day: string; value: number | null }>; error: string | null }> {
  const metrics = [...new Set(terms.map((t) => t.metric))].sort();
  const latest = new Map<string, { day: string; value: number | null }>();
  if (!metrics.length) return { latest, error: null };
  type Q = { day: string; metric: string; scope: string | null; value: number | string | null };
  const { data, error } = await fetchAllRowsResult<Q>((a, b) => sb.from("quality_daily").select("day,metric,scope,value").in("metric", metrics).gte("day", jstDay(nowMs - 14 * D)).order("day", { ascending: false }).order("metric").order("scope").range(a, b), { label: "quality_daily（線の物差し）" });
  if (error || !data) return { latest, error: error?.message ?? "読めない" };
  for (const q of data) {
    const k = lineKeyOf(q.metric, q.scope ?? "all");
    if (latest.has(k)) continue; // 新しい日から読んでいる＝最初の1行が今の数
    const n = q.value == null || q.value === "" ? null : Number(q.value);
    latest.set(k, { day: String(q.day), value: n != null && Number.isFinite(n) ? n : null });
  }
  return { latest, error: null };
}

/** 流れの点検の行 close_line_gate の判定（純）: 決めの後に作った行の線なし・7日に閉じた行で線に届いていない・数が出ていない のどれかが1本でもあれば赤 */
export function closeLineVerdict(c: CloseLineFacts | null | undefined): { state: "ok" | "bad" | "unknown"; why: string } {
  if (!c) return { state: "unknown", why: "台帳か物差しを読めなかった" };
  const ids = (xs: CloseLineRow[], k = 4) => xs.slice(0, k).map((r) => `#${r.id}${r.terms?.length ? `〔${r.terms.join("・")}〕` : ` ${r.title.replace(/^【[^】]*】/, "").slice(0, 16)}`}`).join("・") + (xs.length > k ? ` ほか${xs.length - k}本` : "");
  const info = `数で読める線 ${c.readable}本・文の線 ${c.textOnly}本（決めの後に作った ${c.made}本の内）${c.deferredMissing ? `・まだ始めていない弱い所の行の線なし ${c.deferredMissing}本は赤にしない（始める時に線を書く）` : ""}・線に届いて開いている ${c.openMet.length}本${c.openMet.length ? `（${ids(c.openMet, 3)}＝閉じてよい・頼みは waiting_owner で見せる）` : ""}・まだ届いていない開いた行 ${c.openUnmet}本`;
  const bad = [
    c.missing.length ? `線なし ${c.missing.length}本（${ids(c.missing)}）` : "",
    c.unmet.length ? `線に届かずに閉じた ${c.unmet.length}本（${ids(c.unmet)}）` : "",
    c.noData.length ? `数が出ないまま閉じた ${c.noData.length}本（${ids(c.noData)}）` : "",
  ].filter(Boolean);
  if (!bad.length) return { state: "ok", why: `決めの後に作った頼みと人が持つ弱い所の行はどれも線を持ち、7日に閉じた線のある ${c.closed}本はどれも線に届いた（${info}）` };
  return { state: "bad", why: `${bad.join("・")}＝持ち主が線を足す／段を戻して届かない訳を1行（${info}）` };
}
