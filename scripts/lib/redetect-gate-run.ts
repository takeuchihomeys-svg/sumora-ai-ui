// scripts/lib/redetect-gate-run.ts — 柱の子を直に作る書き手の入口（読む→判定→済んだ行・開いた行に1行・作ってよいかを返す）（#2235・統括役 01/01 21時台の選択 ア）
//
// 2027-01-01 作業員W1（統括役の答え・そのまま）:
//   「柱の子を直に作る6本の書き手は「ア」です（DDL を使わず、6本に redetectGuardOf を通す）」
//   「試験: 6本それぞれの「同じ根の開いた行がある時は足さずに重ねる」。もう1本、「6本の他に柱の子を直に insert する書き手が増えたら落ちる」自己点検」
// 理解の書面（絶対ルール 8）:
//   ① 形＝入口の分かれ道（作る／開いた行に重ねる／済んだ行に止めた1行／済んだ行を開いた扱い）。どれも「行を足す」の手の前で合流して終わる
//   ② 前提: 書き手は6本（check-improve-flow・exam-fix-loop・decision-bridge-run・reach-gap-run・weakness-bridge-run・pillar-intake）。
//      各々の重ね防止は開いた行だけ・題の字のそのままか頭で見ていた（済んだ行の出し直しは見ない）。本番 01/01 の数え: 今までの出し直し 54本のうち約 45本が
//      check-improve-flow の「改善の流れの詰まり:」（点検が緑で自動で済み→また赤で作り直し）。測って閉じる書き手は止めると赤が台帳から消える＝止めずに開いた扱い
//   ③ 入れ物: 判定は純関数 insertGateOf（redetect-guard.ts）。ここは読む（済んだ行と開いた行の id・題・段・スイッチ・日時）と1行を足すだけ。
//      読めない時は作る（晩の点検が落ちないように・訳は ctx.error）
//   ④ 言い直し: 同じ仕事を2行にしない。済んだのにまた出た物は、済んだと言えない時（スイッチが on でない・点検が緑→赤）は開いた扱いで数えに出す
import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchAllRowsResult } from "./fetch-all-rows";
import { insertGateOf, stopNoteOf, reopenNoteOf, mergeNoteOf, clearNoteOf, isReopenedDone, titleKeyOf, REDETECT_MERGE_MARK, type GuardRow, type StageRow, type InsertGateResult } from "./redetect-guard";

/** 柱の子を直に作る書き手（この名簿の外で柱の子を insert する書き手が増えたら試験が落ちる） */
export const DIRECT_CHILD_WRITERS: ReadonlyArray<{ file: string; tool: string; reopenOnDone: boolean }> = [
  { file: "scripts/check-improve-flow.ts", tool: "check-improve-flow", reopenOnDone: true },
  { file: "scripts/exam-fix-loop.ts", tool: "exam-fix-loop", reopenOnDone: false },
  { file: "scripts/lib/decision-bridge-run.ts", tool: "decision-bridge-run", reopenOnDone: true },
  { file: "scripts/lib/reach-gap-run.ts", tool: "reach-gap-run", reopenOnDone: true },
  { file: "scripts/lib/weakness-bridge-run.ts", tool: "weakness-bridge-run", reopenOnDone: false },
  { file: "scripts/pillar-intake.ts", tool: "pillar-intake", reopenOnDone: false },
];

export type GateCtx = {
  tool: string; reopenOnDone: boolean; dry: boolean;
  rows: GuardRow[] | null; overrides: Map<string, StageRow[]>;
  /** 同じ回で書き手が閉じる行（重ねる先にしない・閉じる行に重ねると赤が消える）。check-improve-flow は閉じる計画の行を入れる */
  skip: Set<number>;
  error?: string;
  counts: { create: number; merge: number; stop: number; reopen: number; clear: number };
  /** 止めた・重ねた行（id と先）＝書き手の1行の尾に出す */
  log: Array<{ kind: Exclude<InsertGateResult["kind"], "create">; to: number; title?: string }>;
};
export function gateCtxOf(tool: string, opts: { reopenOnDone?: boolean; dry?: boolean } = {}): GateCtx {
  const w = DIRECT_CHILD_WRITERS.find((x) => x.tool === tool);
  return { tool, reopenOnDone: opts.reopenOnDone ?? w?.reopenOnDone ?? false, dry: !!opts.dry, rows: null, overrides: new Map(), skip: new Set(), counts: { create: 0, merge: 0, stop: 0, reopen: 0, clear: 0 }, log: [] };
}
const stampOf = (ms = Date.now()) => new Date(ms + 9 * 3_600_000).toISOString().slice(5, 16).replace("T", " ").replace("-", "/");

async function loadRows(sb: SupabaseClient, ctx: GateCtx): Promise<GuardRow[] | null> {
  if (ctx.rows) return ctx.rows;
  if (ctx.error) return null;
  const r = await fetchAllRowsResult<GuardRow & { origin?: string | null }>((a, b) => sb.from("work_items").select("id,title,stage,origin,switch_name,switch_default,done_at,updated_at").neq("stage", "dropped").order("id").range(a, b) as never, { label: `${ctx.tool} 入口の重ね`, enabled: true });
  if (r.error || !r.data) { ctx.error = `台帳を読めない（${r.error?.message ?? "?"}）＝入口の重ねを見ずに作る`; return null; }
  ctx.rows = r.data;
  return ctx.rows;
}
async function overridesOf(sb: SupabaseClient, ctx: GateCtx, name: string): Promise<StageRow[] | null> {
  if (ctx.overrides.has(name)) return ctx.overrides.get(name)!;
  const { data, error } = await sb.from("rollout_overrides").select("switch_name,stage").eq("switch_name", name);
  if (error) { ctx.error = `段の表を読めない（${error.message}）`; return null; }
  ctx.overrides.set(name, (data ?? []) as StageRow[]);
  return ctx.overrides.get(name)!;
}
async function appendLine(sb: SupabaseClient, id: number, line: string, onlyIf?: (next: string) => boolean): Promise<boolean> {
  const { data, error } = await sb.from("work_items").select("next_step").eq("id", id).range(0, 0);
  if (error) return false;
  const prev = ((data ?? [])[0] as { next_step?: string | null } | undefined)?.next_step ?? "";
  if (onlyIf && !onlyIf(prev)) return false;
  const { error: ue } = await sb.from("work_items").update({ next_step: prev ? `${prev}\n${line}` : line, updated_at: new Date().toISOString() } as never).eq("id", id);
  return !ue;
}

/**
 * 作る前に通す。true＝作ってよい。false＝作らない（開いた行に重ねた・済んだ行に止めた1行・済んだ行を開いた扱い）。
 * 同じ日に同じ行へ同じ印を重ねて足さない（開いた行への重ねは、その行の最後の行が同じ書き手の重ねの印なら足さない・開いた扱いは開いた扱いの間は足さない）
 */
export async function gateAllowsInsert(sb: SupabaseClient, ctx: GateCtx, next: { title: string | null | undefined; origin?: string | null }): Promise<boolean> {
  const all = await loadRows(sb, ctx);
  if (!all) { ctx.counts.create++; return true; }
  const rows = ctx.skip.size ? all.filter((r) => !ctx.skip.has(r.id)) : all;
  let g = insertGateOf(next, rows, [], { reopenOnDone: ctx.reopenOnDone });
  if ((g.kind === "stop" || g.kind === "reopen") && (g.done.switch_name ?? "").trim()) {
    const ov = await overridesOf(sb, ctx, g.done.switch_name!.trim());
    if (!ov) { ctx.counts.create++; return true; }
    g = insertGateOf(next, rows, ov, { reopenOnDone: ctx.reopenOnDone });
  }
  if (g.kind === "create") { ctx.counts.create++; return true; }
  const ts = stampOf();
  ctx.log.push({ kind: g.kind, to: g.kind === "merge" ? g.open.id : g.done.id });
  ctx.counts[g.kind]++;
  if (ctx.dry) return false;
  if (g.kind === "merge") {
    const mark = `${REDETECT_MERGE_MARK}（${ctx.tool}`;
    await appendLine(sb, g.open.id, mergeNoteOf(ts, ctx.tool), (prev) => !(prev.split("\n").pop() ?? "").includes(mark));
  } else if (g.kind === "reopen") {
    await appendLine(sb, g.done.id, reopenNoteOf(ts, ctx.tool, g.switchName), (prev) => !isReopenedDone({ stage: "done", next_step: prev }));
  } else {
    await appendLine(sb, g.done.id, stopNoteOf(ts, ctx.tool));
  }
  return false;
}

/**
 * 測って閉じる書き手の回の終わり: 題の頭が prefix の済んだ行のうち、今の回で赤（redTitles）でない物が「開いた扱い」なら外す（1行足す）。
 *   開いた扱いの済んだ行は書き手の読み（開いた行だけ）に出ない＝まだ赤なら毎回また作ろうとして入口を通る（redTitles に入る）。入らなくなった＝緑に戻った
 *   読むのは題の頭が合う済んだ行の next_step だけ（100本ずつ）。読めない時は何もしない（外さない方がまし＝数えに残るだけ）
 */
export async function gateClearReopened(sb: SupabaseClient, ctx: GateCtx, o: { prefix: string; redTitles: ReadonlyArray<string | null | undefined> }): Promise<number[]> {
  if (ctx.dry || !o.prefix) return [];
  const rows = await loadRows(sb, ctx);
  if (!rows) return [];
  const red = new Set(o.redTitles.map((t) => titleKeyOf(t)));
  const done = rows.filter((r) => r.stage === "done" && (r.title ?? "").startsWith(o.prefix) && !red.has(titleKeyOf(r.title)));
  const out: number[] = [];
  for (let i = 0; i < done.length; i += 100) {
    const { data, error } = await sb.from("work_items").select("id,next_step").in("id", done.slice(i, i + 100).map((r) => r.id));
    if (error) return out;
    for (const r of (data ?? []) as Array<{ id: number; next_step: string | null }>) {
      if (!isReopenedDone({ stage: "done", next_step: r.next_step })) continue;
      if (await appendLine(sb, r.id, clearNoteOf(stampOf(), ctx.tool))) { out.push(r.id); ctx.counts.clear++; }
    }
  }
  return out;
}

// ───────── 自己点検の部品（純関数・字を読むだけ）: 柱の子を直に insert する所を探す ─────────
function skipQuote(src: string, i: number): number {
  const q = src[i];
  i++;
  while (i < src.length && src[i] !== q && src[i] !== "\n") { if (src[i] === "\\") i++; i++; }
  return i + 1;
}
function skipTemplate(src: string, i: number): number {
  i++;
  while (i < src.length && src[i] !== "`") {
    if (src[i] === "\\") { i += 2; continue; }
    if (src[i] === "$" && src[i + 1] === "{") { i = scanExpr(src, i + 2, false) + 1; continue; }
    i++;
  }
  return i + 1;
}
/** i から式の終わりまで読む。stopAtEnd=false: 対になっていない閉じ括弧の位置。true: 深さ 0 の「;」か改行の位置（文字列・テンプレート・注釈は飛ばす） */
function scanExpr(src: string, i: number, stopAtEnd: boolean): number {
  let depth = 0;
  while (i < src.length) {
    const c = src[i];
    if (c === "\"" || c === "'") { i = skipQuote(src, i); continue; }
    if (c === "`") { i = skipTemplate(src, i); continue; }
    if (c === "/" && src[i + 1] === "/") { const n = src.indexOf("\n", i); if (n < 0) return src.length; if (stopAtEnd && depth === 0) return n; i = n; continue; }
    if (c === "/" && src[i + 1] === "*") { const n = src.indexOf("*/", i + 2); i = n < 0 ? src.length : n + 2; continue; }
    if (c === "(" || c === "{" || c === "[") depth++;
    else if (c === ")" || c === "}" || c === "]") { if (depth === 0) return i; depth--; }
    else if (stopAtEnd && depth === 0 && (c === ";" || c === "\n")) return i;
    i++;
  }
  return i;
}
/** 字の中身と注釈を消した式（payload の鍵だけを見る・字の中の「parent_id」を数えない） */
function codeOnly(s: string): string {
  let out = "";
  for (let i = 0; i < s.length;) {
    const c = s[i];
    if (c === "\"" || c === "'") { i = skipQuote(s, i); out += "\"\""; continue; }
    if (c === "`") { i = skipTemplate(s, i); out += "``"; continue; }
    if (c === "/" && s[i + 1] === "/") { const n = s.indexOf("\n", i); i = n < 0 ? s.length : n; continue; }
    if (c === "/" && s[i + 1] === "*") { const n = s.indexOf("*/", i + 2); i = n < 0 ? s.length : n + 2; continue; }
    out += c; i++;
  }
  return out;
}
/** 入口を通した行の形: 「if (!(await gateAllowsInsert(…))) continue;」か「{ … continue; }」「return」（偽なら作らない） */
const GATED_LINE_RE = /if\s*\(!\(await gateAllowsInsert\(.*\)\)\)\s*(?:\{.*\b(?:continue|return)\b.*\}|continue\b|return\b)/;
/**
 * 源の字から「work_items に parent_id 付きで insert する所」を探す（柱の子を直に作る所）。payload が識別子なら、その前の const/let の式を見る。
 * gated＝その insert の前 12行に入口の行（GATED_LINE_RE）がある。試験 redetect-gate-run.test が scripts/ と app/ の全部に当てる
 */
export function directChildInsertSites(src: string): Array<{ line: number; gated: boolean }> {
  const out: Array<{ line: number; gated: boolean }> = [];
  const re = /from\(\s*["'`]work_items["'`]\s*\)\s*\.insert\(/g;
  for (let m = re.exec(src); m; m = re.exec(src)) {
    const start = m.index + m[0].length;
    const arg = src.slice(start, scanExpr(src, start, false));
    let payload = arg;
    const id = /^\s*([A-Za-z_$][\w$]*)\s*$/.exec(arg)?.[1];
    if (id) {
      const decl = [...src.slice(0, m.index).matchAll(new RegExp(`(?:const|let|var)\\s+${id}\\b[^=\\n]*=`, "g"))].pop();
      payload = decl ? src.slice(decl.index! + decl[0].length, scanExpr(src, decl.index! + decl[0].length, true)) : "";
    }
    if (!/\bparent_id\b/.test(codeOnly(payload))) continue;
    const before = src.slice(0, m.index).split("\n");
    out.push({ line: before.length, gated: before.slice(-12).some((l) => GATED_LINE_RE.test(l)) });
  }
  return out;
}

/** 書き手の1行の尾（止めた・重ねた数） */
export function gateTail(ctx: GateCtx): string {
  const c = ctx.counts;
  if (!c.merge && !c.stop && !c.reopen && !c.clear && !ctx.error) return "";
  return `・入口（#2235）: 重ねた ${c.merge}・止めた ${c.stop}・開いた扱い ${c.reopen}${c.clear ? `・開いた扱いを外した ${c.clear}` : ""}${ctx.log.length ? `（→#${ctx.log.slice(0, 6).map((x) => x.to).join("・#")}）` : ""}${ctx.error ? `・${ctx.error}` : ""}`;
}
