// scripts/brain-link-map.ts — 連携の地図（ブレイン）を本番の記録で作る（LLM なし・費用0・本番 DB は読むだけ・書かない）
//
// 2026-12-23 作業員W1（台帳 #1473・竹内さん 12/23 16時の頼み KB 7c013cf3・統括役の頼み「連携の地図」）。計算は scripts/lib/brain-link-map.ts（純関数）。
//   行: ① 統括の役（app/lib/conductor-linkage の CONDUCTOR_LINKS）＋重点をブレインに渡す線 ② 竹内さんの P1 の返信の決め（kb-reach-gap の道に本番の段を重ねる）
//       ③ 材料のスイッチ（段の名簿 STAGED_SWITCHES・印の表 SWITCH_TARGET_MARK・SWITCH_REACH） ④ 後ろの決め打ち（勝った決まりごと）
//   列: 本番の段（段の表＋env＋コードの既定）・届き（本番の番で印が出た割合）・使われた（届いた番で使ったの目印 USED_MARKERS／重点と食い違わない）・
//       後の段の決め直し（線ごと＝届いた番で digest.rw がある番と多い決め打ち・決め打ちごと＝W2 の60日の表の形と台帳 OVERRIDE_LEDGER の行）・
//       読む量（印のある番とない番の brain_fresh の入力の差と月の見込み・材料のブロックの字数）
//   試験の問題の届き: --qs（既定 q637,q554,q638）の札のスイッチ名・決めの id8 を線に当て、決めは本番で取り寄せた番も数える
//   状況の表の効き: 1番に引いた行の数・そのトークン・当たり（34問・172行の表 a6418b1e8 と今の表を同じ写しで比べる・DB なし）
//   台帳: 竹内さんの頼みの行（--ids）と done の行の効き（done なのに off・届かず＝改善の流れの点検が読む形 doneNotLive）
// 実行（本番の記録を広く読むのは 22時〜8時だけ）:
//   npx tsx --env-file=.env.local scripts/brain-link-map.ts [--days=7（60まで）] [--json=<file>] [--md=<file>] [--env-names=<file>] [--ids=7,313,…] [--qs=q637,…]
//   昼: --small（1日・番 150 まで）／--eval-only（状況の表の効きだけ・DB なし）
//   出力の既定: <exam-cache>/brain-link-map.json（--days=7＝晩の仕事 exam-night-jobs・毎朝の1枚が line を読む）・--days が 7 以外は brain-link-map-<N>d.json・--small は brain-link-map-small.json
//   改善の流れの点検が読む欄: ownerGaps.notLive（竹内さんの頼み done・on なのに線が off・届かず）・ownerGaps.metricStale（物差しが止まった）・doneNotLive
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import {
  turnOfRow, lineRowOf, overrideCounts, overrideHarm, ledgerChecks, doneButNotLive, ownerRequestGaps, metricRefsOf, childRefsOf, countStatus, mapMorningLine, pullEvalView, pullEvalLine, usdPerMonth, prodStageOf, stageLabel, STATUS_JA,
  envReaderDefaults, overrideLedgerRows, problemLinks, useTotal, codeMarkKeysFromSource, markOfSwitch, stagedReaderDefaultsFromSource,
  type BrainTurn, type DecisionRow, type MapLine, type MarkRef, type LineRow, type LedgerItem, type LedgerCheck, type MetricRow, type PullEval, type StageSrc, type MapSummary, type OverrideCount,
} from "./lib/brain-link-map";
import { winnerRule, aixKey } from "./lib/read-to-use";
import { examCacheRoot } from "./lib/llm-cassette";

const argv = process.argv.slice(2);
const arg = (k: string) => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const flag = (k: string) => argv.includes(`--${k}`);
const SMALL = flag("small"), EVAL_ONLY = flag("eval-only");
const DAYS = SMALL ? 1 : Math.max(1, Math.min(60, Number(arg("days") ?? "7") || 7));
const JSON_OUT = arg("json") ?? join(examCacheRoot(), SMALL ? "brain-link-map-small.json" : DAYS === 7 ? "brain-link-map.json" : `brain-link-map-${DAYS}d.json`);
const MD_OUT = arg("md");
const OWNER_IDS = (arg("ids") ?? "7,313,479,675,790,799,803,880").split(",").map(Number).filter(Boolean);
// 試験の問題の届き（札のスイッチ名・決めの id8 を地図の線に当てる・既定は 12/23 統括役の頼みの3問）
const QS = (arg("qs") ?? "q637,q554,q638").split(",").map((s) => s.trim()).filter(Boolean);
const TOK_PER_CHAR_FALLBACK = 1.0;
const ROOT = process.cwd();

// ─── コードの名前（スイッチ・段で読む名前・既定 on） ─────────────────────
function tsFiles(dir: string, out: string[] = []): string[] {
  let names: string[] = [];
  try { names = readdirSync(dir); } catch { return out; }
  for (const n of names) {
    if (n === "node_modules" || n === "__tests__" || n.startsWith(".")) continue;
    const p = join(dir, n);
    let st: ReturnType<typeof statSync>; try { st = statSync(p); } catch { continue; }
    if (st.isDirectory()) tsFiles(p, out); else if (/\.tsx?$/.test(n)) out.push(p);
  }
  return out;
}
/** 段の表を読む読み手（stagedOn・stagedOnGlobal・stageOnNow・stageOn）で読む名前と、app の env の読み手の形から決めたコードの既定（envReaderDefaults）。
 *  ファイルは1つずつ読んで捨てる（PC のメモリが少ない） */
function codeScan(): { staged: Map<string, "all" | "off" | "?">; readerDefaults: Map<string, "on" | "off">; codeMarks: Set<string> } {
  const sd = new Map<string, Set<"all" | "off" | "?">>(), codeMarks = new Set<string>();
  const seen = new Map<string, Set<"on" | "off">>();
  const appRoot = join(ROOT, "app");
  for (const f of [...tsFiles(appRoot), ...tsFiles(join(ROOT, "scripts"))]) {
    let src = ""; try { src = readFileSync(f, "utf8"); } catch { continue; }
    // 既定の段は app の読み手だけで決める（台本の読みは本番の既定ではない）・名前は両方から
    for (const r of stagedReaderDefaultsFromSource(src)) { const set = sd.get(r.name) ?? sd.set(r.name, new Set()).get(r.name)!; if (f.startsWith(appRoot)) set.add(r.def); }
    if (!f.startsWith(appRoot)) continue;
    for (const [k, v] of envReaderDefaults(src)) (seen.get(k) ?? seen.set(k, new Set()).get(k)!).add(v);
    for (const k of codeMarkKeysFromSource(src)) codeMarks.add(k);
  }
  const staged = new Map<string, "all" | "off" | "?">();
  for (const [k, vs] of sd) staged.set(k, vs.size === 0 ? "off" : vs.size === 1 ? [...vs][0] : "?");
  const readerDefaults = new Map<string, "on" | "off">();
  for (const [k, vs] of seen) if (vs.size === 1) readerDefaults.set(k, [...vs][0]);
  return { staged, readerDefaults, codeMarks };
}

// ─── 状況の表の効き（DB なし） ─────────────────────────────────────
async function evalSituationTables(kbRows: Array<Record<string, unknown>>): Promise<PullEval[]> {
  const { PRIO_34, factsOfProblem } = await import("./kb-situation");
  const { loadExamProblems } = await import("./lib/exam-brain-io");
  const { pickPulledRows } = await import("../app/lib/brain-priority-server");
  const { renderPulledBlock } = await import("../app/lib/brain-priority");
  const { resolveReplyScene } = await import("../app/lib/reply-scene");
  const { turnSituationOf } = await import("../app/lib/brain-kb-situation");
  type Sit = import("../app/lib/brain-kb-situation").KbSituation;
  const labelsFile = "scripts/brain-exam/kb-situation-labels.json";
  const labels = (existsSync(labelsFile) ? JSON.parse(readFileSync(labelsFile, "utf8")).labels : {}) as Record<string, { relevant: string[] }>;
  const { full } = loadExamProblems(".");
  const rag = kbRows.map((r) => ({ ...r, is_current: true })) as never[];
  const ids = new Set(kbRows.map((r) => String(r.id)));
  const tables: Array<{ label: string; items: Sit[]; context?: boolean }> = [];
  try {
    const old = JSON.parse(execFileSync("git", ["show", "a6418b1e8:app/lib/kb-situations.json"], { cwd: ROOT, maxBuffer: 64 << 20, env: { ...process.env, MSYS_NO_PATHCONV: "1" } }).toString()).items as Sit[];
    tables.push({ label: "12/01 の表（172行・a6418b1e8）", items: old });
  } catch (e) { console.error(`古い表を読めない: ${String(e).slice(0, 80)}`); }
  const cur = JSON.parse(readFileSync(join(ROOT, "app", "lib", "kb-situations.json"), "utf8")).items as Sit[];
  tables.push({ label: `今の表（${cur.length}行）`, items: cur });
  tables.push({ label: `今の表＋当て方の直し（BRAIN_KB_SIT_CONTEXT）`, items: cur, context: true });
  const out: PullEval[] = [];
  for (const tb of tables) {
    const sits = new Map(tb.items.filter((s) => ids.has(s.id)).map((s) => [s.id, s]));
    const e: PullEval = { label: tb.label, tableRows: tb.items.length, usedRows: sits.size, problems: 0, pulled: 0, hits: 0, relevant: 0, blockChars: 0, p1Chars: 0 };
    for (const id of PRIO_34) {
      const p = full.get(id) as Record<string, unknown> | undefined;
      if (!p) continue;
      const f = factsOfProblem(p as never);
      const scene = resolveReplyScene({ customerText: f.text }).scene;
      const rows = pickPulledRows(rag, scene, f.text, "2026-10-23T00:00:00Z", { situation: turnSituationOf(f), sits, context: tb.context ? { on: true, lastStaff: f.lastStaff ?? null } : null });
      const p1 = rows.filter((r) => r.priority !== 0);
      const rel = new Set((labels[id]?.relevant ?? []).map((pre) => kbRows.find((r) => String(r.id).startsWith(pre))?.id as string | undefined).filter(Boolean) as string[]);
      e.problems++; e.pulled += p1.length; e.hits += p1.filter((r) => rel.has(r.id)).length; e.relevant += rel.size;
      const all = renderPulledBlock(scene, rows as never, null).length, p0 = renderPulledBlock(scene, rows.filter((r) => r.priority === 0) as never, null).length;
      e.blockChars += all; e.p1Chars += Math.max(0, all - p0);
    }
    out.push(e);
  }
  return out;
}

// ─── 本番の読み ───────────────────────────────────────────────
type WatchRow = { id: number; conversation_id: string; customer_turn_at: string; decision_id: string | null; staff_first_at: string | null; staff_aix: Array<{ at: string; aix_type: string | null }> | null; staff_texts: Array<{ at: string }> | null; final_check: { revision_count?: number; regen_count?: number } | null; blocks: { chars?: Record<string, number>; userTotal?: number | null } | null };
async function readAll<T>(q: (from: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>, cap = 20_000): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; from < cap; from += 1000) {
    const { data, error } = await q(from);
    if (error) throw new Error(error.message);
    const rows = (data ?? []) as T[];
    out.push(...rows);
    if (rows.length < 1000) break;
  }
  return out;
}

async function main() {
  const h = Number(new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Tokyo", hour: "numeric", hour12: false }).format(new Date()));
  if (!EVAL_ONLY && !SMALL && h >= 8 && h < 22) { console.error("本番の記録を広く読むのは 22時〜8時だけ（昼は --small か --eval-only）"); process.exit(1); }
  const kbFile = arg("kb");
  const sb: SupabaseClient | null = EVAL_ONLY ? null : createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "", { auth: { persistSession: false } });

  // 竹内さんの P1 の返信の決め（夜は DB の現行・昼や試しは写し --kb）
  const { isReplyP1Decision } = await import("../app/lib/brain-priority-server");
  let kbRows: Array<Record<string, unknown>> = [];
  if (kbFile || !sb) kbRows = (JSON.parse(readFileSync(kbFile ?? "scripts/.out/kb-p1.json", "utf8")) as Array<Record<string, unknown>>).filter((r) => isReplyP1Decision({ ...r, is_current: true } as never));
  else { const { loadReplyP1Decisions } = await import("./lib/kb-reach-gap-load"); kbRows = (await loadReplyP1Decisions(sb)) as never; }
  const tables = await evalSituationTables(kbRows);
  if (EVAL_ONLY) {
    for (const e of tables) console.log(pullEvalLine(e, TOK_PER_CHAR_FALLBACK));
    return;
  }
  if (!sb) return;

  // ── 段 ──
  const { STAGED_SWITCHES } = await import("../app/lib/switch-stage");
  const { LINKAGE_SWITCH_DEFAULTS } = await import("../app/lib/linkage-switch-defaults");
  const { SWITCH_PREFIXES } = await import("../app/lib/switch-fingerprint");
  const { parseSwitchText } = await import("../app/lib/linkage-watch-server");
  const { loadCodeNames } = await import("./lib/kb-reach-gap-load");
  const { loadCodeOnSet } = await import("./lib/ledger-lag-load");
  const names = await loadCodeNames(ROOT);
  const codeOn = await loadCodeOnSet(ROOT);
  const { staged: stagedNames, readerDefaults, codeMarks } = codeScan();
  // 段で読む名前: 名簿の外は呼び出しに書いた既定の段（{ kind: "all" }・STAGE_ALL＝all・読む所で違う＝決められない）・名簿の既定が正
  const staged = new Map<string, import("../app/lib/rollout").Stage>();
  const stagedUnknown = new Set<string>();
  for (const [n, d] of stagedNames) { staged.set(n, { kind: d === "all" ? "all" : "off" }); if (d === "?") stagedUnknown.add(n); }
  for (const r of STAGED_SWITCHES) { staged.set(r.name, r.defaultStage); stagedUnknown.delete(r.name); }
  // コードの既定: process.env.X の名前は off を仮に置き → env の読み手の形（`env.X ?? "on"`・`on(env.X)` 等・12/23 の昼に BRAIN_PRIORITY_KB_P1・ROUTE_TO_BRIEF が読めなかった）
  //   → 既定 on の形（ledger-lag の codeDefaultOnNamesFromSource）→ 連携の既定の表、の順に上書き
  const defaults = new Map<string, string>();
  for (const n of names.switches) defaults.set(n, "off");
  for (const [k, v] of readerDefaults) defaults.set(k, v);
  for (const n of codeOn) defaults.set(n, "on");
  for (const [k, v] of Object.entries(LINKAGE_SWITCH_DEFAULTS as Record<string, string>)) if (v !== "?" && v !== "なし") defaults.set(k, v);
  const { data: ro, error: roErr } = await sb.from("rollout_overrides").select("switch_name, stage");
  if (roErr) throw new Error(`rollout_overrides: ${roErr.message}`);
  const { data: bsv } = await sb.from("brain_switch_versions").select("switches, last_seen_at").order("last_seen_at", { ascending: false }).limit(1);
  const envVals = bsv?.[0] ? new Map(Object.entries(parseSwitchText((bsv[0] as { switches: string }).switches))) : null;
  const envNamesFile = arg("env-names");
  const envNames = envNamesFile && existsSync(envNamesFile) ? new Set(readFileSync(envNamesFile, "utf8").split(/\r?\n/).map((s) => s.trim().split(/\s+/)[0]).filter((s) => /^[A-Z][A-Z0-9_]+$/.test(s))) : null;
  const src: StageSrc = { table: new Map(((ro ?? []) as Array<{ switch_name: string; stage: string }>).map((r) => [r.switch_name, r.stage])), env: envVals, envNames, recordedPrefixes: SWITCH_PREFIXES, staged, defaults, stagedUnknown };
  const known = new Set<string>([...names.switches, ...staged.keys(), ...defaults.keys()]);

  // ── 番（見張りの番 → 判断の記録 → brain_fresh の入力） ──
  const { isTestConversation } = await import("../app/lib/test-conversations");
  const since = new Date(Date.now() - DAYS * 86_400_000).toISOString();
  const watch = (await readAll<WatchRow>((from) => sb.from("line_watch_turns")
    .select("id, conversation_id, customer_turn_at, decision_id, staff_first_at, staff_aix, staff_texts, final_check, blocks:materials->brain->blocks")
    .gte("customer_turn_at", since).order("customer_turn_at", { ascending: true }).range(from, from + 999), SMALL ? 1000 : 20_000)).filter((w) => !isTestConversation(w.conversation_id)).slice(0, SMALL ? 150 : undefined);
  const decIds = [...new Set(watch.map((w) => w.decision_id).filter(Boolean) as string[])];
  const decs = new Map<string, DecisionRow>();
  for (let i = 0; i < decIds.length; i += 200) {
    const { data, error } = await sb.from("brain_decision_logs").select("id, conversation_id, created_at, suggested_action, suggested_reply_mode, decision_source, actual_aix_type, actual_at, digest").in("id", decIds.slice(i, i + 200));
    if (error) throw new Error(`brain_decision_logs: ${error.message}`);
    for (const d of (data ?? []) as DecisionRow[]) decs.set(d.id, d);
  }
  const convs = [...new Set(watch.map((w) => w.conversation_id))];
  const usage = new Map<string, Array<{ at: number; tok: number; unc: number }>>();
  // 1回の読みは 1,000行で黙って切れる（PostgREST の上限）→ 会話50ずつ・range で全部読む
  for (let i = 0; i < convs.length; i += 50) {
    const part = convs.slice(i, i + 50);
    const data = await readAll<{ conversation_id: string; created_at: string; input_uncached: number | null; cache_read: number | null; cache_write: number | null; model: string }>((from) => sb.from("llm_usage_logs").select("conversation_id, created_at, input_uncached, cache_read, cache_write, model, action")
      .in("conversation_id", part).in("action", ["brain_fresh", "brain_full"]).eq("env", "production").gte("created_at", new Date(Date.parse(since) - 86_400_000).toISOString()).order("created_at").range(from, from + 999), 20_000);
    for (const u of data) {
      if (!/claude/.test(u.model ?? "")) continue;
      (usage.get(u.conversation_id) ?? usage.set(u.conversation_id, []).get(u.conversation_id)!).push({ at: Date.parse(u.created_at), tok: (u.input_uncached ?? 0) + (u.cache_read ?? 0) + (u.cache_write ?? 0), unc: u.input_uncached ?? 0 });
    }
  }
  const turns: BrainTurn[] = [];
  const blockChars: Record<string, number[]> = {};
  const ratio: Array<{ unc: number; chars: number }> = [];
  let fcRevised = 0, fcRegen = 0, fcSeen = 0;
  for (const w of watch) {
    const d = w.decision_id ? decs.get(w.decision_id) : undefined;
    if (!d) continue;
    const at = Date.parse(d.created_at);
    const u = (usage.get(w.conversation_id) ?? []).filter((x) => x.at <= at + 30_000 && x.at >= at - 10 * 60_000).sort((a, b) => b.at - a.at)[0];
    const t = turnOfRow(d, u ? u.tok : null);
    // スタッフの実際の一手（見張りの最初の送信: AIX が先なら AIX の種類・文が先なら返信・まだなら undefined）
    const aix0 = (w.staff_aix ?? []).slice().sort((a, b) => a.at.localeCompare(b.at))[0];
    const txt0 = (w.staff_texts ?? []).slice().sort((a, b) => a.at.localeCompare(b.at))[0];
    const actual = !w.staff_first_at ? undefined : aix0 && (!txt0 || aix0.at <= txt0.at) ? (aix0.aix_type ?? null) : null;
    turns.push({ ...t, actual });
    const ch = w.blocks?.chars;
    if (ch) for (const [k, v] of Object.entries(ch)) (blockChars[k] ??= []).push(v);
    if (u && w.blocks?.userTotal) ratio.push({ unc: u.unc, chars: w.blocks.userTotal });
    if (w.final_check) { fcSeen++; if ((w.final_check.revision_count ?? 0) > 0) fcRevised++; if ((w.final_check.regen_count ?? 0) > 0) fcRegen++; }
  }
  const tokPerChar = ratio.length >= 10 ? ratio.reduce((a, r) => a + r.unc, 0) / Math.max(1, ratio.reduce((a, r) => a + r.chars, 0)) : TOK_PER_CHAR_FALLBACK;
  const turnsPerWeek = (turns.length / DAYS) * 7;
  const { claudePriceOf } = await import("../app/lib/llm-price");
  const inUsd = claudePriceOf("claude-sonnet-5-5")?.in ?? 2;

  // ── 線 ──
  const lines: MapLine[] = [];
  const { CONDUCTOR_LINKS } = await import("../app/lib/conductor-linkage");
  const { switchNamesInText } = await import("./lib/brain-link-map");
  for (const l of CONDUCTOR_LINKS) {
    const marks: MarkRef[] = l.writes.filter((w) => w.startsWith("digest.")).map((w) => ({ src: "key" as const, key: w.slice(7) }));
    lines.push({ id: `conductor:${l.id}`, kind: "conductor", name: `統括の役 ${l.name.slice(0, 24)}`, switches: switchNamesInText(l.switch, known), marks, note: l.switch ?? undefined });
  }
  // 重点をブレインに渡す線（11/07 作業員5）: 既定の場面 FOCUS_TO_BRAIN_DEFAULT_SCENES が空・WIDE の印だけある（元の道は印なし）
  const { FOCUS_TO_BRAIN_DEFAULT_SCENES, focusConflict, FOCUS_KINDS } = await import("../app/lib/conductor-focus");
  const isFocus = (v: string) => (FOCUS_KINDS as readonly string[]).includes(v);
  // 使われた（重点を渡した番）: ブレインの最初の答え（la）が重点と食い違わない番＝使った
  const focusUsed = (t: BrainTurn): boolean | null => (t.fc && isFocus(t.fc) ? (focusConflict as (f: never, first: { aix: string | null }) => string | null)(t.fc as never, { aix: t.la }) == null : null);
  lines.push({ id: "conductor:focus_to_brain", kind: "conductor", name: "統括の重点をブレインに渡す", switches: ["CONDUCTOR_FOCUS_TO_BRAIN"], marks: [{ src: "mark", key: "focus_brain_wide" }], used: focusUsed, note: `既定の場面 ${FOCUS_TO_BRAIN_DEFAULT_SCENES.length ? FOCUS_TO_BRAIN_DEFAULT_SCENES.join("・") : "なし"}・元の道は印なし（WIDE の印 focus_brain_wide だけ）` });
  lines.push({ id: "conductor:focus_to_brain_wide", kind: "conductor", name: "統括の重点をブレインに渡す（広げた場面）", switches: ["CONDUCTOR_FOCUS_TO_BRAIN_WIDE"], marks: [{ src: "mark", key: "focus_brain_wide" }], used: focusUsed });
  // 材料のスイッチ（使われた＝統括の受け持ち表と同じ目印 material-priority.USED_MARKERS・印のキーか受け持ち表のキーで引く）
  const { SWITCH_TARGET_MARK } = await import("./lib/exam-snapshot-need");
  const { SWITCH_REACH } = await import("./lib/exam-switch-reach");
  const { USED_MARKERS } = await import("../app/lib/material-priority");
  const { OWN_ROWS } = await import("../app/lib/conductor-ownership");
  const usedOfMark = (mark: string): ((t: BrainTurn) => boolean | null) | undefined => {
    const row = OWN_ROWS.find((r) => r.mark === mark);
    const um = USED_MARKERS[mark] ?? USED_MARKERS[row?.key ?? ""] ?? row?.used; // 2026-12-25 作業員W2（(c)）: 受け持ち表の行の目印（conductor_todos 等）も同じ物を読む
    return um ? (t) => um(t.digest ?? {}) : undefined;
  };
  const markOf = (sw: string): string | null => markOfSwitch(sw, (x) => SWITCH_TARGET_MARK[x] ?? SWITCH_REACH[x]?.mark ?? null, codeMarks);
  const matNames = new Set<string>([...STAGED_SWITCHES.map((r) => r.name), ...Object.keys(SWITCH_TARGET_MARK), ...Object.keys(SWITCH_REACH).filter((k) => SWITCH_REACH[k]?.mark)]);
  for (const sw of [...matNames].sort()) {
    const m = markOf(sw);
    lines.push({ id: `sw:${sw}`, kind: "material", name: sw, switches: [sw], marks: m ? [{ src: "mark", key: m }] : [], used: m ? usedOfMark(m) : undefined });
  }
  // 竹内さんの P1 の返信の決め
  const { codeMarksOf, reachKindOf } = await import("../app/lib/kb-reach-gap");
  const { loadSituationIds } = await import("./lib/kb-reach-gap-load");
  const sitIds = loadSituationIds(ROOT);
  const decLines: MapLine[] = [];
  const sitStage0 = prodStageOf("BRAIN_PRIORITY_KB_SITUATION", src);
  const sitStageText = sitStage0.kind === "pct" ? `pct:${sitStage0.pct}` : sitStage0.kind;
  for (const r of kbRows as Array<{ id: string; title: string; created_at: string; insight?: string; rationale?: string; context?: string; applied_to?: string }>) {
    const kind = reachKindOf(r, sitIds, names);
    const id8 = r.id.slice(0, 8);
    const title = String(r.title ?? "").replace(/^【[^】]*】/, "").replace(/\s+/g, " ").trim().slice(0, 40);
    if (kind === "none") { decLines.push({ id: `kb:${id8}`, kind: "decision", name: `${id8} ${title}`, switches: [], marks: [], noPath: true, note: "コードの印も状況の表も無い" }); continue; }
    if (kind === "situation") { decLines.push({ id: `kb:${id8}`, kind: "decision", name: `${id8} ${title}`, switches: ["BRAIN_PRIORITY_KB_SITUATION"], marks: [{ src: "kb", key: id8 }], note: "状況の表だけ" }); continue; }
    // コードの道: 名前の出るスイッチが生きていればコードで動く（届きの印は、スイッチの材料の印がある時だけ）。
    //   取り寄せた決めの id8（pr.pulled.kb）はコードの道の届きではない（状況の表・語で引く道の届き）ので印にしない
    const cm = codeMarksOf(r, names);
    const sws = cm.filter((m) => /^[A-Z][A-Z0-9_]+$/.test(m) && known.has(m));
    const mk = sws.map(markOf).filter(Boolean).map((k) => ({ src: "mark" as const, key: k! }));
    const inSit = sitIds.has(r.id);
    decLines.push({ id: `kb:${id8}`, kind: "decision", name: `${id8} ${title}`, switches: sws, marks: mk, assume: `コードで動く（${cm.slice(0, 3).join("・")}）・届きの印なし`, note: `コードの印 ${cm.slice(0, 3).join("・")}${inSit ? `・状況の表にもある（BRAIN_PRIORITY_KB_SITUATION=${sitStageText}）` : ""}` });
  }
  const rows: LineRow[] = [...lines, ...decLines].map((l) => lineRowOf(l, src, turns));
  const decRows = rows.filter((r) => r.kind === "decision");
  const sitStage = prodStageOf("BRAIN_PRIORITY_KB_SITUATION", src);

  // ── 後ろの決め打ち ──
  const overrides: OverrideCount[] = overrideCounts(turns, { winnerRule, aixKey, focusConflict: focusConflict as never, isFocus });
  const { ledgerOfDs, OVERRIDE_LEDGER } = await import("./lib/brain-override-ledger");
  // 台帳の行ごと（本番の段・道を決めた番・書き換えた番・スタッフがどちら側か）と、台帳に無い決め打ち（足す候補）
  const ovLedger = overrideLedgerRows(OVERRIDE_LEDGER.map((r) => ({ id: r.id, layer: r.layer, name: r.name, sw: r.sw, trace: r.trace, safety: r.safety, measurable: !!r.ds })), overrides, ledgerOfDs, src, known);

  // ── 台帳 ──
  // 昼の --small は頼みの行（--ids と origin=owner_request の done・on）とその子だけ（台帳の全部は夜）
  const SEL = "id, title, stage, switch_name, next_step, origin, forecast_metric";
  let items: LedgerItem[];
  if (SMALL) {
    const { data: a, error: ea } = await sb.from("work_items").select(SEL).in("id", OWNER_IDS);
    const { data: o, error: eo } = await sb.from("work_items").select(SEL).eq("origin", "owner_request").in("stage", ["done", "on"]);
    if (ea || eo) throw new Error(`work_items: ${(ea ?? eo)!.message}`);
    const base = [...new Map([...((a ?? []) as LedgerItem[]), ...((o ?? []) as LedgerItem[])].map((x) => [x.id, x])).values()];
    const kids = [...new Set(base.flatMap((x) => childRefsOf(x.next_step)))].filter((x) => !base.some((b) => b.id === x)).slice(0, 500);
    const { data: b } = kids.length ? await sb.from("work_items").select(SEL).in("id", kids) : { data: [] };
    items = [...base, ...((b ?? []) as LedgerItem[])];
  } else items = await readAll<LedgerItem>((from) => sb.from("work_items").select(SEL).order("id").range(from, from + 999), 10_000);
  const itemById = new Map(items.map((x) => [x.id, x]));
  const ownerSet = items.filter((x) => OWNER_IDS.includes(x.id) || (x.origin === "owner_request" && (x.stage === "done" || x.stage === "on")));
  const doneSet = items.filter((x) => x.stage === "done");
  // 物差し（quality_daily・2.3万行）: 夜は全部・昼は頼みの行の名前の頭だけ
  const refs = new Set<string>();
  for (const it of [...ownerSet, ...doneSet]) {
    if (it.forecast_metric) refs.add(it.forecast_metric.trim());
    for (const r of metricRefsOf(`${it.title}\n${it.next_step ?? ""}`)) refs.add(r);
    for (const c of childRefsOf(it.next_step)) { const ch = itemById.get(c); if (ch?.forecast_metric) refs.add(ch.forecast_metric.trim()); }
  }
  const metricRows: MetricRow[] = [];
  if (!SMALL) metricRows.push(...await readAll<MetricRow>((from) => sb.from("quality_daily").select("metric, day, value, n, scope").order("day", { ascending: false }).order("metric").order("scope").range(from, from + 999), 100_000));
  else for (const ref of refs) {
    const { data, error } = await sb.from("quality_daily").select("metric, day, value, n, scope").like("metric", `${ref}%`).order("day", { ascending: false }).limit(500);
    if (error) throw new Error(`quality_daily: ${error.message}`);
    metricRows.push(...((data ?? []) as MetricRow[]));
  }
  const mt = { rows: metricRows, todayJst: new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10) };
  const ownerChecks = ledgerChecks(ownerSet, items, rows, known, mt);
  const owner8 = ownerChecks.filter((c) => OWNER_IDS.includes(c.id));
  const ownerGaps = ownerRequestGaps(ownerChecks);
  const doneChecks = ledgerChecks(doneSet, items, rows, known, mt);
  const doneNotLive = doneButNotLive(doneChecks);

  // ── 決めの外れ（本物の外れの番で届かなかった決め）の重み ──
  const missFile = join(examCacheRoot(), "decision-not-reached-1202-1219.json");
  const missOf = new Map<string, number>();
  if (existsSync(missFile)) {
    try {
      // 2026-12-23 の一覧（本物の外れ70番のうち決めが届かなかった15番・W1 の読み w1.key＝関係する決めの id8）
      const j = JSON.parse(readFileSync(missFile, "utf8")) as { rows?: Array<{ w1?: { key?: string[] | string } }> };
      for (const r of j.rows ?? []) for (const k of ([] as string[]).concat(r.w1?.key ?? [])) missOf.set(String(k).slice(0, 8), (missOf.get(String(k).slice(0, 8)) ?? 0) + 1);
    } catch { /* 形が違えば重みなし */ }
  }

  // ── 要約 ──
  const scoreOf = (r: LineRow): number => (r.kind === "decision" ? (missOf.get(r.id.slice(3)) ?? 0) * 10 : 0) + (doneNotLive.some((c) => c.switches.some((s) => r.switches.includes(s.name))) ? 5 : 0) + (r.kind === "conductor" ? 3 : 0);
  const cut = rows.filter((r) => r.status === "off" || r.status === "not_reached" || r.status === "no_path");
  const top = cut.map((r) => ({ id: r.id, kind: r.kind, name: r.name, status: r.status, why: r.why, score: scoreOf(r) })).filter((x) => x.score > 0).sort((a, b) => b.score - a.score).slice(0, 12);
  const byKind: MapSummary["byKind"] = {};
  for (const k of ["conductor", "decision", "material"]) byKind[k] = countStatus(rows.filter((r) => r.kind === k));
  const summary: MapSummary = {
    at: new Date().toISOString(), days: DAYS, turns: turns.length, counts: countStatus(rows), byKind, top, overrides,
    decisions: { n: decRows.length, live: decRows.filter((r) => r.status === "live" || r.status === "partial").length, code: decRows.filter((r) => r.status === "code").length, codeOff: decRows.filter((r) => r.note?.startsWith("コードの印") && r.status === "off").length, situation: decRows.filter((r) => r.note === "状況の表だけ").length, none: decRows.filter((r) => r.status === "no_path").length, situationStage: sitStage.kind === "pct" ? `pct:${sitStage.pct}` : sitStage.kind, p1Stage: (() => { const p = prodStageOf("BRAIN_PRIORITY_KB_P1", src); return p.kind === "pct" ? `pct:${p.pct}` : p.kind; })() },
    owner: { checked: ownerChecks.filter((c) => c.origin === "owner_request" && (c.stage === "done" || c.stage === "on")).length, notLive: ownerGaps.notLive.length, metricStale: ownerGaps.metricStale.length },
    ledger: { n: ovLedger.rows.length, active: ovLedger.rows.filter((r) => r.active === true).length, measurable: ovLedger.rows.filter((r) => r.measurable).length, changedRows: ovLedger.rows.filter((r) => r.changed > 0).length, unlisted: ovLedger.unlisted.length },
    materialUse: useTotal(rows.filter((r) => r.kind === "material")),
  };
  const line = mapMorningLine(summary);
  // 試験の問題の届き（--qs・札のスイッチ名と決めの id8）
  const specProblems = (() => { try { return JSON.parse(readFileSync(join(ROOT, "scripts", "brain-exam", "spec.json"), "utf8")) as Array<{ id: string; type?: string; tags?: string[] }>; } catch { return []; } })();
  const problems = QS.map((q) => specProblems.find((p) => p.id === q) ?? { id: q, type: "問題が spec.json に無い", tags: [] as string[] }).map((p) => problemLinks(p, rows, src, known, turns));
  const usdOfDiff = (d: number | null | undefined) => (d == null ? null : Math.round(usdPerMonth(d, turnsPerWeek, inUsd) * 100) / 100);
  const blocks = Object.entries(blockChars).map(([k, xs]) => ({ block: k, turns: xs.length, chars: Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) })).sort((a, b) => b.chars - a.chars)
    .map((b) => ({ ...b, tok: Math.round(b.chars * tokPerChar), usdMonth: Math.round(usdPerMonth(b.chars * tokPerChar, turnsPerWeek, inUsd) * 100) / 100 }));
  const tablesView = tables.map((e) => ({ ...pullEvalView(e, tokPerChar), line: pullEvalLine(e, tokPerChar), usdMonth: Math.round(usdPerMonth((e.p1Chars / Math.max(1, e.problems)) * tokPerChar, turnsPerWeek, inUsd) * 100) / 100 }));
  const ovView = overrides.map((o) => ({ ...o, harm: overrideHarm(o), ledger: ledgerOfDs(o.dsSample ?? o.rule)?.id ?? null }));
  const viewCheck = (c: LedgerCheck) => ({ id: c.id, stage: c.stage, origin: c.origin, title: c.title.slice(0, 60), verdict: c.verdict, metricVerdict: c.metricVerdict, why: c.why, switches: c.switches, metrics: c.metrics });
  const out = {
    at: summary.at, days: DAYS, small: SMALL, turns: turns.length, watchTurns: watch.length, turnsPerWeek: Math.round(turnsPerWeek), tokPerChar: Math.round(tokPerChar * 100) / 100, tokPerCharFrom: ratio.length >= 10 ? `measured:${ratio.length}` : "fallback", inUsdPerM: inUsd,
    line, summary: { counts: summary.counts, byKind, decisions: summary.decisions, top, ledger: summary.ledger, materialUse: summary.materialUse },
    situationTable: tablesView, blocks, finalCheck: { seen: fcSeen, revised: fcRevised, regen: fcRegen },
    overrides: ovView,
    overrideLedger: ovLedger.rows, overrideUnlisted: ovLedger.unlisted.map((o) => ({ ...o, harm: overrideHarm(o) })),
    problems,
    owner8: owner8.map(viewCheck),
    ownerGaps: { checked: summary.owner?.checked ?? 0, stages: ["done", "on"], notLive: ownerGaps.notLive.map(viewCheck), metricStale: ownerGaps.metricStale.map(viewCheck) },
    doneScope: SMALL ? "頼みの行とその子だけ（昼の小さい読み）" : "台帳の done の全部", doneNotLive: doneNotLive.map(viewCheck),
    // 線ごとの5つの欄: 本番の段（stages）・届き（reach）・使われた（use）・後の段の決め直し（redo）・読む量（read＝印のある番とない番の入力の差・usdMonth＝その差の月の見込み）
    rows: rows.map((r) => ({ id: r.id, kind: r.kind, name: r.name, status: r.status, why: r.why, switches: r.switches, stages: r.stages.map(stageLabel), reach: r.reach, use: r.use, redo: r.redo, read: r.read, usdMonth: usdOfDiff(r.read?.diff), note: r.note })),
  };
  mkdirSync(dirname(JSON_OUT), { recursive: true });
  writeFileSync(JSON_OUT, JSON.stringify(out, null, 1));
  console.log(line);
  console.log(`\n書いた: ${JSON_OUT}（番 ${turns.length}（見張りの番 ${watch.length} のうち判断の記録と結べた番）・線 ${rows.length}・トークン/字 ${out.tokPerChar}（${out.tokPerCharFrom}））`);
  console.log("\n## 状況の表の効き（1番に引いた行の数・トークン・当たり）");
  for (const t of tablesView) console.log(`- ${t.line}・月の見込み $${t.usdMonth}`);
  console.log("\n## 後ろの決め打ち（変えた番の多い順・W2 の60日の表と同じ形）");
  console.log("| 決まり | ①決めた番 | ②ブレインを変えた | ②統括と逆 | ③スタッフ=決まり | ③=ブレイン | ③=統括 | どちらでもない | まだ | 害の見込み | 台帳 |\n|---|---|---|---|---|---|---|---|---|---|---|");
  for (const o of ovView.filter((x) => x.changed > 0).slice(0, 15)) console.log(`| ${o.rule} | ${o.decided} | ${o.changed} | ${o.againstConductor} | ${o.withRule} | ${o.withBrain} | ${o.withConductor} | ${o.other} | ${o.open} | ${o.harm} | ${o.ledger ?? "-"} |`);
  console.log(`最終チェック: 見た番 ${fcSeen}・書き直し ${fcRevised}・作り直し ${fcRegen}（文の正誤は audit-read-to-use の⑦）`);
  console.log(`\n## 後ろの決め打ちの台帳（${ovLedger.rows.length}本・本番の段／道を決めた番／ブレインを書き換えた番／スタッフがどちら側か／読む量は決定論で0）`);
  console.log("| 行 | 決め打ち | 本番で効く | 決めた番 | 書き換え | 統括と逆 | ③=決まり | ③=ブレイン | ③=統括 | まだ | 害の見込み |\n|---|---|---|---|---|---|---|---|---|---|---|");
  for (const r of ovLedger.rows.filter((x) => x.fired > 0).sort((a, b) => b.changed - a.changed || b.fired - a.fired)) console.log(`| ${r.id} | ${r.name.slice(0, 30)} | ${r.active == null ? "読めない" : r.active ? "効く" : "効かない"} | ${r.fired} | ${r.changed} | ${r.againstConductor} | ${r.withRule} | ${r.withBrain} | ${r.withConductor} | ${r.open} | ${r.harm} |`);
  console.log(`この期間に道を決めなかった行 ${ovLedger.rows.filter((x) => x.fired === 0).length}本（うち判断の記録で数えられない跡 ${ovLedger.rows.filter((x) => !x.measurable).length}本: exit・log・dm・rw だけ）`);
  if (ovLedger.unlisted.length) console.log(`⚠ 台帳に無い決め打ち ${ovLedger.unlisted.length}本（足す候補）: ${ovLedger.unlisted.slice(0, 8).map((o) => `${o.rule}（決めた ${o.decided}・書き換え ${o.changed}）`).join("・")}`);
  console.log(`\n## 試験の問題の届き（--qs ${QS.join(",")}）`);
  for (const p of problems) {
    console.log(`- ${p.id}（${p.type ?? "-"}）: ${p.verdict === "no_ref" ? "札に決めもスイッチも無い" : STATUS_JA[p.verdict as keyof typeof STATUS_JA] ?? "地図の線に無い"}`);
    for (const r of p.refs) console.log(`  - ${r.kind === "kb" ? "決め" : "スイッチ"} ${r.ref}: ${r.status === "no_line" ? "地図の線に無い" : STATUS_JA[r.status]}（${r.stage ?? "-"}）・${r.why}${r.pulled ? `・本番で取り寄せた番 ${r.pulled.hit}/${r.pulled.n}` : ""}`);
  }
  console.log("\n## 読む量の内訳（ブレインの素の入力のブロック・1番の平均）");
  for (const b of blocks.slice(0, 12)) console.log(`- ${b.block}: ${b.chars}字・約 ${b.tok} トークン・月 $${b.usdMonth}（${b.turns}番）`);
  const vj = (c: LedgerCheck) => (c.verdict === "no_switch" ? "スイッチなし" : STATUS_JA[c.verdict]);
  console.log(`\n## 竹内さんの頼みの行の効き（--ids ${OWNER_IDS.join(",")}）`);
  for (const c of owner8) console.log(`- #${c.id}（${c.stage}）${vj(c)}・物差し ${c.metricVerdict}: ${c.why}`);
  console.log(`\n## 竹内さんの頼み（done・on ${summary.owner?.checked ?? 0}行）で線が off・届かず: ${ownerGaps.notLive.length}行・物差しが止まった: ${ownerGaps.metricStale.length}行`);
  for (const c of ownerGaps.notLive.slice(0, 15)) console.log(`- [線] #${c.id}（${c.stage}）${c.title.slice(0, 36)}: ${c.why}`);
  for (const c of ownerGaps.metricStale.slice(0, 15)) console.log(`- [物差し] #${c.id}（${c.stage}）${c.title.slice(0, 36)}: ${c.why}`);
  console.log(`\n## done なのに off・届かず（${SMALL ? "頼みの行とその子だけ" : "done の全部"}）: ${doneNotLive.length}行`);
  for (const c of doneNotLive.slice(0, 15)) console.log(`- #${c.id} ${c.title.slice(0, 40)}: ${c.why}`);
  console.log("\n## つながっていない線の上位（決めの外れの数・頼みの行・統括の順）");
  for (const x of top) console.log(`- [${STATUS_JA[x.status]}] ${x.name}: ${x.why}（点 ${x.score}）`);
  console.log("\n## 届いた線の5つの欄（届きの多い順・20本まで）");
  console.log("| 種類 | 線 | 本番の段 | 届き | 使った | 後の段の書き換え | 読む量の差（トークン・月） |\n|---|---|---|---|---|---|---|");
  for (const r of rows.filter((x) => (x.reach?.hit ?? 0) > 0).sort((a, b) => (b.reach?.hit ?? 0) - (a.reach?.hit ?? 0)).slice(0, 20)) {
    console.log(`| ${r.kind} | ${r.name.slice(0, 32)} | ${r.stages.map(stageLabel).join("・").slice(0, 60) || "スイッチなし"} | ${r.reach!.hit}/${r.reach!.n} | ${r.use ? `${r.use.ok}/${r.use.of}` : "目印なし"} | ${r.redo ? `${r.redo.rw}/${r.redo.n}${r.redo.top ? `（${r.redo.top}）` : ""}` : "-"} | ${r.read?.diff ?? "-"}・$${usdOfDiff(r.read?.diff) ?? "-"} |`);
  }
  const offLive = rows.filter((r) => r.kind === "material" && r.stages.some((s) => s.tableIgnored));
  if (offLive.length) console.log(`\n⚠ 段の表に行があるのに段で読まないスイッチ ${offLive.length}本: ${offLive.slice(0, 8).map((r) => r.name).join("・")}`);
  if (MD_OUT) writeFileSync(MD_OUT, [`# 連携の地図（ブレイン・${DAYS}日）`, "", line, "", "## 線", "", "| 種類 | 線 | 状態 | なぜ |", "|---|---|---|---|", ...rows.filter((r) => r.status !== "live").map((r) => `| ${r.kind} | ${r.name} | ${STATUS_JA[r.status]} | ${r.why} |`)].join("\n"));
}

main().catch((e) => { console.error(e instanceof Error ? e.message : String(e)); process.exit(1); });
