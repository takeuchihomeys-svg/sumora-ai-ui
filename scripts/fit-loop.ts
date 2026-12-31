// scripts/fit-loop.ts — 当てはめの輪（台帳 #1721・P0・KB 52a707ff・f5a47e76）の台本
//
// 2026-12-25 作業員W2（統括役 12/25 10時台「② #1721 の当てはめの輪の台本を今日作る（LLM 0 の部分まで）→ ③ 今夜 22時すぎに1回目を回す」）:
//   竹内さん本人の番に、その番より前の流れだけを渡して「流れの読み・行き先・次の一手の上位3つ・なぜ」を当てさせ、部品を1つずつ足した段（P0〜P4）を同じ番で比べる。
//   純な部品は scripts/lib/fit-loop.ts（段・組・流れの文・塊・指示文・答えの読み・数え・表）。この台本は表を読み、DB から番より前の通を読み、OpenAI を呼び、行を書くだけ。
//
//   --plan       … LLM 0・DB 0: 組（当てはめる組／取っておいた組）を決めて exam-cache/fit-loop/set-v1.json に置き（あれば読む）、今夜の番の数・段・費用の見込みを出す
//   --dry        … LLM 0・DB は会話 --convs=1 つ分の軽い読み: 指示文と段ごとの文の大きさ（字・トークンの見込み）と飛ばした番の訳を出す（本文は出さない）
//   --run        … 夜だけ（JST 22時〜翌8時半）・OpenAI の余り（個人情報は伏せる・文は残さない）・テストの入口（scripts/lib/llm-test-harness）を通す・上限 --max-usd（既定 8・10 まで）
//   --summarize  … LLM 0・DB 0: 晩の rows.jsonl から表を作り直す（--night=YYYY-MM-DD・--append-run で runs.jsonl に1行）
//   --trend      … LLM 0・DB 0: 晩ごとの1行（runs.jsonl）を表の地図の版ごとに分けて並べる（版の違う晩を並べて比べない）
//   共通: --steps=P0,P1,P2,P4（既定）--max-turns=120 --per-conv=4 --group=fit|hold --model=<gpt-…> --concurrency=3
//         --dir=<表の置き場>（既定 <exam-cache>/full-record・今夜は固定の写し <exam-cache>/full-record-pin/<版>-<日>＝rag-vector-compare --pin）
//   --gold-b     … (b) 重点の正解を読む（2026-12-25 W2・統括役 12/25 10:32「(b)=竹内さんの送信の読み解き（先に答えた事・後に回した事・省いた事）」・既定 off）:
//                  番ごとに1回、伏せたお客様の直前の発言と竹内さんの送信を読み解く係（使い方の表 judge_fit_focus）に渡し、札だけを <晩>/focus-gold.jsonl に置く。
//                  上限は別の --gold-max-usd（既定 2・3 まで）。--plan と --dry にも出る（--dry は LLM 0）。表に (b) の1行（無ければ測れない）
//   地図の版（2026-12-25 W2・統括役 12時台）: 表の版（scripts/lib/route-map-version）を見出し・行（mapV）・晩の表・晩の1行に書く。同じ晩の続きで版が変われば止める
//   実行（夜）: LLM_TEST_MODE=deepseek-all npx tsx --env-file=.env.local scripts/fit-loop.ts --run
//   出す物: <exam-cache>/fit-loop/<晩>/rows.jsonl（番×段の行・札と数だけ）・summary.json・<exam-cache>/fit-loop/runs.jsonl（晩ごとの1行・流れの点検 fit_loop_nightly が読む）
//   伏せ: お客様の表示名（compose-name-mask）＋maskPII（日付は残す keepDates＝内覧・入居の日が流れの読みに要る・生年月日は申込の書類の切りと出口の網）＋〔URL〕〔電話〕〔〒〕。
//   申込の書類・本人確認書類・収入の書類が番より前に出た番は使わない（test-pii-guard）。送る文に個人の値（携帯・メール・生年月日）が残っていれば送らない
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { execFileSync } from "node:child_process";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { compareRecords, DEFAULT_OPTS, type EvalRec } from "./lib/rag-map-compare";
import type { Milestones } from "./lib/turn-outcomes";
import { aimOfAct } from "./lib/full-record-turns";
import {
  DEFAULT_NIGHT_STEPS, FIT_GRAINS, FIT_GRAIN_NOTE, FIT_LOOP_VERSION, FIT_STEPS, FIT_SYSTEM_VERSION, blocksOfStep, casesBlockOf, dbStreakOf, dictBlockOf, estimateRunUsd, fitNightKeyOf, fitNightOk, readWithRetry,
  fitSetOf, flowTextOf, groupOfConv, mapBlockOf, materialsBlockOf, nowLineOf, parseFitAnswer, parseSteps, pickerValueOf, runLineOf, scoreFit, stationTableLinesOf, summarizeFit, systemPromptOf, turnKeyOf, userMessageOf,
  type FitRow, type FitSetEntry, type FitStep, type FitSummary, type FitTurnIn, type FitUsage, type FlowItem,
} from "./lib/fit-loop";
import { FIT_LOOP_DIR } from "./lib/fit-loop-files";
import { FOCUS_GOLD_ROUTE, FOCUS_GOLD_VERSION, focusLineOf, focusStatsOf, goldInputOf, goldMapOf, goldSystemPromptOf, goldUserOf, parseFocusGold, type GoldRow } from "./lib/fit-focus-gold";
// 2026-12-25 作業員W2（統括役 12/25 12時台「地図に版を付けて、今夜の比べは今の apply-route-map の固定の写しで回して・版が変わったら表を版ごとに分けて出す」）
import { currentMapStepVersion, currentMapVocab, groupByMapVersion, tableMapVersionOf, type TableMapVersion } from "./lib/route-map-version";
import { maskPII } from "../app/lib/pii-mask";
import { customerNameTokens, maskCustomerNames } from "../app/lib/compose-name-mask";
import { maskContactBits } from "../app/lib/conductor-turn-vectors";
import { applicationMaterialReason, piiValueSignal } from "../app/lib/test-pii-guard";
import { altPriceOf, altUsageUsd } from "../app/lib/llm-price";
import type { HistMsg } from "../app/lib/conductor-focus";

const argv = process.argv.slice(2);
const arg = (k: string, d = "") => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const has = (k: string) => argv.includes(`--${k}`);
/** scripts/lib/llm-cassette.examCacheRoot と同じ決まり（LLM の口を先に読み込まないために写した・rag-map-compare と同じ） */
function cacheRoot(): string {
  const e = String(process.env.EXAM_CACHE_DIR ?? "").trim();
  if (e) return resolve(e);
  try { return join(dirname(execFileSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { stdio: ["ignore", "pipe", "ignore"] }).toString().trim()), ".claude", "exam-cache"); }
  catch { return resolve("scripts/.exam-cache"); }
}
const ROOT = cacheRoot();
const FR = arg("dir") || join(ROOT, "full-record");
const FL = join(ROOT, FIT_LOOP_DIR);
const SET_FILE = join(FL, "set-v1.json");
const ROUTE = "conductor_fit";
const GOLD_B = has("gold-b");
const GOLD_FILE = "focus-gold.jsonl";
const readJsonl = <T,>(f: string): T[] => readFileSync(f, "utf8").split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l) as T);

// ─── 表（全部の記録の番の表・#1726 の比べの行）────────────────────────────────────
type Table = { turns: FitTurnIn[]; recs: Map<string, EvalRec>; snapshotAt: string; byConv: Map<string, FitTurnIn[]>; map: TableMapVersion };
function loadTable(): Table {
  const turns = readJsonl<FitTurnIn>(join(FR, "turns.jsonl")).filter((t) => t.scope === "in");
  const convs = readJsonl<{ conv: string; milestones?: Milestones }>(join(FR, "convs.jsonl"));
  const summary = JSON.parse(readFileSync(join(FR, "summary.json"), "utf8")) as { at?: string; mapVersion?: unknown };
  const snapshotMs = Date.parse(summary.at ?? "");
  if (!Number.isFinite(snapshotMs)) throw new Error("full-record/summary.json の at が読めない");
  const recs = new Map(compareRecords(turns, new Map(convs.map((c) => [c.conv, c.milestones ?? {}])), snapshotMs, DEFAULT_OPTS).map((r) => [turnKeyOf(r), r] as const));
  const byConv = new Map<string, FitTurnIn[]>();
  for (const t of turns) { if (!byConv.has(t.conv)) byConv.set(t.conv, []); byConv.get(t.conv)!.push(t); }
  for (const xs of byConv.values()) xs.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  return { turns, recs, snapshotAt: String(summary.at), byConv, map: tableMapVersionOf(summary, turns, currentMapVocab()) };
}
type SetFile = { v: string; at: string; table: string; fit: FitSetEntry[]; hold: FitSetEntry[] };
/** 組（毎晩同じ番＝置いた物を読む・無ければ作って置く・--reset-set で作り直す） */
function loadSet(tb: Table): SetFile {
  if (existsSync(SET_FILE) && !has("reset-set")) return JSON.parse(readFileSync(SET_FILE, "utf8")) as SetFile;
  const keys = new Set(tb.recs.keys());
  const s: SetFile = {
    v: `${FIT_LOOP_VERSION}:set-v1`, at: new Date().toISOString(), table: tb.snapshotAt,
    fit: fitSetOf(tb.turns, keys, { group: "fit", maxTurns: 600, perConvMax: 4 }),
    hold: fitSetOf(tb.turns, keys, { group: "hold", maxTurns: 300, perConvMax: 4 }),
  };
  mkdirSync(FL, { recursive: true });
  writeFileSync(SET_FILE, JSON.stringify(s, null, 1));
  return s;
}
const turnOf = (tb: Table, e: { conv: string; at: string }) => (tb.byConv.get(e.conv) ?? []).find((t) => t.at === e.at) ?? null;

// ─── DB（会話1つずつ・頁で読む・本文は手元で伏せる）──────────────────────────────────
type Msg = { id: string; sender: string; text: string | null; created_at: string; is_aix_generated: boolean | null; staff_writer: string | null; line_message_id: string | null };
type AixRow = { id: string; aix_type: string | null; created_at: string; sent_at: string | null; line_message_id: string | null; check_pattern: string | null; send_mode: string | null; app_sub_mode: string | null; picker_choices: Record<string, unknown> | null };
const MSG_COLS = "id, sender, text, created_at, is_aix_generated, staff_writer, line_message_id";
const AIX_COLS = "id, aix_type, created_at, sent_at, line_message_id, check_pattern, send_mode, app_sub_mode, picker_choices";
const sbOf = (): SupabaseClient => createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "");
async function pagedByConv<T>(sb: SupabaseClient, table: "messages" | "aix_usage_logs", cols: string, convId: string): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; i < 20_000; i += 1000) {
    const { data, error } = await sb.from(table).select(cols).eq("conversation_id", convId).order("created_at", { ascending: true }).range(i, i + 999);
    if (error) throw new Error(`${table}: ${error.message}`);
    const rows = (data ?? []) as T[];
    out.push(...rows);
    if (rows.length < 1000) break;
  }
  return out;
}
type ConvData = { id: string; name: string | null; msgs: Msg[]; aix: AixRow[] };
/** 頭8字 → 会話（uuid の幅で引く・2つ以上当たれば使わない） */
async function readConv(sb: SupabaseClient, head: string): Promise<ConvData | { skip: string }> {
  if (!/^[0-9a-f]{8}$/.test(head)) return { skip: "id" };
  const { data, error } = await sb.from("conversations").select("id, customer_name").gte("id", `${head}-0000-0000-0000-000000000000`).lte("id", `${head}-ffff-ffff-ffff-ffffffffffff`).limit(2);
  if (error) throw new Error(`conversations: ${error.message}`);
  const rows = (data ?? []) as Array<{ id: string; customer_name: string | null }>;
  if (rows.length !== 1) return { skip: rows.length ? "id_ambiguous" : "id" };
  const [msgs, aix] = await Promise.all([pagedByConv<Msg>(sb, "messages", MSG_COLS, rows[0].id), pagedByConv<AixRow>(sb, "aix_usage_logs", AIX_COLS, rows[0].id)]);
  msgs.sort((a, b) => a.created_at.localeCompare(b.created_at));
  return { id: rows[0].id, name: rows[0].customer_name, msgs, aix };
}

// ─── 番の材料（伏せた流れ・段の塊・正解）──────────────────────────────────────────
type Built = {
  at: string; user: Partial<Record<FitStep, string>>; sizes: Record<string, number>; truthPicker: string | null; flowShown: number; flowOmitted: number;
  /** (b) 正解の読みに渡す文（--gold-b の時だけ・飛ばす時は訳）。予測の文とは別＝竹内さんの送信は予測に渡らない */
  gold: { user: string; cust: number; sends: number } | { skip: string } | null;
};
type Prepared = { items: FlowItem[]; hist: HistMsg[]; firstDocIdx: number | null; aixOf: (m: Msg) => AixRow | undefined };
function prepareConv(cd: ConvData): Prepared {
  const tokens = customerNameTokens([cd.name]);
  const mask = (t: string) => maskContactBits(maskPII(maskCustomerNames(t, tokens), [cd.name], { keepDates: true }));
  const byLine = new Map(cd.aix.filter((a) => a.line_message_id).map((a) => [a.line_message_id as string, a] as const));
  const memo = new Map<string, AixRow | undefined>();
  // AIX の通の記録: line_message_id で取れなければ、同じ会話の通の15分前〜2分後の一番近い記録（conductor-turn-vectors-server と同じ）
  const aixOf = (m: Msg): AixRow | undefined => {
    if (!m.is_aix_generated) return undefined;
    if (memo.has(m.id)) return memo.get(m.id);
    let a = m.line_message_id ? byLine.get(m.line_message_id) : undefined;
    if (!a) {
      const t = Date.parse(m.created_at);
      a = cd.aix.filter((x) => { const d = Date.parse(x.created_at) - t; return d >= -15 * 60_000 && d <= 2 * 60_000; }).sort((x, y) => Math.abs(Date.parse(x.created_at) - t) - Math.abs(Date.parse(y.created_at) - t))[0];
    }
    memo.set(m.id, a);
    return a;
  };
  let firstDocIdx: number | null = null;
  const items: FlowItem[] = [];
  const hist: HistMsg[] = [];
  cd.msgs.forEach((m, i) => {
    if (firstDocIdx === null && applicationMaterialReason(m.text ?? "")) firstDocIdx = i;
    const masked = mask(String(m.text ?? ""));
    const a = aixOf(m);
    const who: FlowItem["who"] = m.sender === "customer" ? "customer" : m.staff_writer === "takeuchi" ? "takeuchi" : m.staff_writer ? "staff" : "ours";
    items.push({ at: m.created_at, who, text: masked, aix: m.is_aix_generated ? { type: a?.aix_type ?? null, picker: a?.aix_type ? pickerValueOf(a.aix_type, a as unknown as Record<string, unknown>) : null, key: a?.id ?? `m:${m.id}` } : null });
    hist.push({ sender: m.sender, text: masked, created_at: m.created_at, aixType: m.is_aix_generated ? a?.aix_type ?? "aix_unknown" : null });
  });
  return { items, hist, firstDocIdx, aixOf };
}
function buildTurn(tb: Table, cd: ConvData, pp: Prepared, t: FitTurnIn, rec: EvalRec, steps: FitStep[]): Built | { skip: string } {
  const atMs = Date.parse(t.at);
  let idx = cd.msgs.findIndex((m) => m.sender !== "customer" && Date.parse(m.created_at) === atMs);
  if (idx < 0) idx = cd.msgs.findIndex((m) => m.sender !== "customer" && Math.abs(Date.parse(m.created_at) - atMs) <= 2000);
  if (idx < 0) return { skip: "pos" };
  if (pp.firstDocIdx !== null && pp.firstDocIdx < idx) return { skip: "docs" };
  const endIdx = cd.msgs.findIndex((m, i) => i > idx && m.sender === "customer");
  const endAt = endIdx >= 0 ? Date.parse(cd.msgs[endIdx].created_at) : Infinity;
  // 正解のピッカー: 番の窓（最初の通の1秒前〜次のお客様の通）の最初の AIX の記録が一手の種類と同じ時だけ（full-record-turns の aixHere と同じ窓）
  let truthPicker: string | null = null;
  if (t.act?.startsWith("aix:")) {
    const first = cd.aix.filter((a) => { const x = Date.parse(a.sent_at ?? a.created_at); return x >= atMs - 1000 && x < endAt; }).sort((a, b) => Date.parse(a.sent_at ?? a.created_at) - Date.parse(b.sent_at ?? b.created_at))[0];
    if (first && `aix:${first.aix_type}` === t.act) truthPicker = pickerValueOf(String(first.aix_type), first as unknown as Record<string, unknown>);
  }
  const items = pp.items.slice(0, idx), hist = pp.hist.slice(0, idx);
  const flow = flowTextOf(items);
  const now = nowLineOf(items, atMs);
  const prevActs = (tb.byConv.get(t.conv) ?? []).filter((u) => Date.parse(u.at) < atMs && u.act).map((u) => String(u.act));
  const blocks: Partial<Record<FitStep, string>> = {};
  if (steps.includes("P1")) blocks.P1 = mapBlockOf(t);
  if (steps.includes("P2")) blocks.P2 = casesBlockOf(rec.cases, rec.pred.A1);
  if (steps.includes("P3")) blocks.P3 = dictBlockOf();
  if (steps.includes("P4")) blocks.P4 = materialsBlockOf(items, hist, atMs, prevActs);
  const user: Partial<Record<FitStep, string>> = {};
  for (const s of steps) user[s] = userMessageOf({ flow: flow.text, now, blocks }, s, steps);
  const longest = user[steps[steps.length - 1]] ?? "";
  if (piiValueSignal(longest)) return { skip: "pii" };
  const sizes: Record<string, number> = { flow: flow.chars, now: now.length };
  for (const s of steps) if (blocks[s]) sizes[s] = blocks[s]!.length;
  // 2026-12-25 W2（#1721 (b)・--gold-b の時だけ）: 竹内さんの送信の読み解きに渡す文（お客様の直前の発言＋この番の竹内さんの送信・伏せた文）。
  //   申込の書類が送信の中にある番・伏せた後も個人の値が残る番は読まない
  let gold: Built["gold"] = null;
  if (GOLD_B) {
    const end = endIdx >= 0 ? endIdx : cd.msgs.length;
    if (pp.firstDocIdx !== null && pp.firstDocIdx < end) gold = { skip: "docs" };
    else {
      const gi = goldInputOf(pp.items, idx, endIdx);
      const gu = goldUserOf(gi);
      gold = piiValueSignal(gu) ? { skip: "pii" } : { user: gu, cust: gi.customer.length, sends: gi.sends.length };
    }
  }
  return { at: t.at, user, sizes, truthPicker, flowShown: flow.shown, flowOmitted: flow.omitted, gold };
}

// ─── 出す物 ───────────────────────────────────────────────────────────────────
const fmt = (x: number | null | undefined) => (x === null || x === undefined ? "—" : String(x));
function printSummary(s: FitSummary, L: string[]) {
  L.push(`\n## 当てはめの輪 ${s.night}（${s.v}・${s.sys}・${s.model ?? "?"}・${s.calls}回・$${s.usd}・入力 ${s.usage.in}（うちキャッシュ ${s.usage.cached}）・出力 ${s.usage.out}（考える分 ${s.usage.reasoning})・地図の版 ${s.mapV ?? "—"}）`);
  if (s.mapV?.startsWith("mixed:")) L.push("  ⚠ この晩の行に地図の版が2つ以上ある＝表が途中で変わった（数は版ごとに見る・--trend）");
  for (const g of ["fit", "hold"] as const) {
    const G = s.groups[g];
    if (!G) continue;
    L.push(`### ${g === "fit" ? "当てはめる組" : "取っておいた組"}（${G.turns}番・${G.convs}会話）`);
    for (const st of s.steps) {
      const x = G.byStep[st];
      if (!x) continue;
      const name = FIT_STEPS.find((f) => f.id === st)?.name ?? st;
      L.push(`  ${st} ${name}（${x.n}行・読めない ${x.parseFail}・$${x.usd}）: ${FIT_GRAINS.map((gr) => `${FIT_GRAIN_NOTE[gr]} ${x.hit[gr].at.map(fmt).join("/")}%（n${x.hit[gr].n}）`).join("｜")}`);
      L.push(`     行き先の Brier（技量＝A0 いつも同じ割合比・A1 地図の事例比）: ${Object.entries(x.brier).map(([l, b]) => `${l} n${b!.n} ${b!.model}（A0比 ${fmt(b!.skillA0)}%・A1比 ${fmt(b!.skillA1)}%）`).join("｜") || "—"}`);
      L.push(`     外れの型（1つ目）: ${x.miss.slice(0, 6).map((m) => `${m.type} ${m.n}（${fmt(m.pct)}%）`).join("・") || "—"}｜駅の読み（P0 の流れだけで地図の駅と同じ）${fmt(x.station0.agree)}%（n${x.station0.n}）`);
      L.push(`     (d) AIX の番の意味ごと（ボタン1つ目・当たった時のピッカー）: ${x.byButton.slice(0, 8).map((b) => `${b.meaning} n${b.n} ${fmt(b.button1)}%・${fmt(b.pickerGivenButton)}%（n${b.pickerN}）`).join("｜") || "—"}`);
    }
  }
  for (const l of stationTableLinesOf(s.stationTable)) L.push(l); // 2026-12-30 作業員W2（#2107）: 駅×竹内さんの一手の表（P0→P1）
  L.push(`  ② 試験のやり方の点検（場面ごと: 段で当たりが変わった番＝部品の効きが見える／どの段も上位3つに入らない番＝足りない物がある）: ${s.informative.map((x) => `${x.scene} ${x.turns}番（変わった ${x.differ}・全部外れ ${x.allMiss}）`).join("｜") || "—"}`);
  L.push(`  ${focusLineOf(s.focusB, s.steps)}`);
  for (const st of s.steps) { const fb = s.focusB?.[st]; if (fb?.pairs.length) L.push(`     ${st} の (b) の外れの組（竹内さんの一番先 → 予測）: ${fb.pairs.map((p) => `${p.gold}→${p.pred} ${p.n}`).join("・")}`); }
  L.push("  (e) なぜ は答えに出させているが、正解（第2の竹内の考えの id・W1）が入るまで数えない（統括役 12/25）");
}

async function main() {
  const L: string[] = [];
  const { steps, bad } = parseSteps(arg("steps", DEFAULT_NIGHT_STEPS.join(",")));
  if (bad.length) { console.error(`知らない段・まだ作っていない段: ${bad.join(",")}（使える段: ${FIT_STEPS.filter((s) => s.ready).map((s) => s.id).join(",")}）`); process.exitCode = 1; return; }
  if (!steps.includes("P0")) { console.error("P0（流れだけ）は必ず入れる（部品の効きは P0 との差で見る）"); process.exitCode = 1; return; }
  const maxTurns = Math.max(1, Math.min(600, Number(arg("max-turns", "120")) || 120));
  const group = (arg("group", "fit") === "hold" ? "hold" : "fit") as "fit" | "hold";

  if (has("summarize")) {
    const night = arg("night") || fitNightKeyOf(Date.now());
    const f = join(FL, night, "rows.jsonl");
    if (!existsSync(f)) { console.error(`行が無い: ${f}`); process.exitCode = 1; return; }
    const fr = readJsonl<FitRow>(f);
    const s = summarizeFit(fr, { night, at: new Date().toISOString() });
    const gf = join(FL, night, GOLD_FILE);
    if (existsSync(gf)) s.focusB = focusStatsOf(fr, goldMapOf(readJsonl<GoldRow>(gf)));
    writeFileSync(join(FL, night, "summary.json"), JSON.stringify(s, null, 1));
    if (has("append-run")) appendFileSync(join(FL, "runs.jsonl"), JSON.stringify(runLineOf(s)) + "\n");
    printSummary(s, L);
    console.log(L.join("\n"));
    return;
  }
  // 2026-12-25 W2（統括役「版が変わったら表を版ごとに分けて出す」）: 晩ごとの1行を地図の版ごとに分けて並べる（LLM 0・DB 0・版の違う晩の数を並べて比べない）
  if (has("trend")) {
    const f = join(FL, "runs.jsonl");
    if (!existsSync(f)) { console.error(`晩の1行が無い: ${f}`); process.exitCode = 1; return; }
    const lines = readFileSync(f, "utf8").split(/\r?\n/).filter(Boolean).flatMap((l) => { try { return [JSON.parse(l) as ReturnType<typeof runLineOf>]; } catch { return []; } });
    for (const g of groupByMapVersion(lines)) {
      L.push(`■ 地図の版 ${g.mapV}（${g.items.length}晩）`);
      for (const x of g.items) L.push(`  ${x.night ?? "?"} ${x.turns ?? 0}番・${x.calls ?? 0}回 $${x.usd ?? 0}・${x.model ?? "?"}・返信の型の1つ目／3つ目まで: ${Object.entries(x.head ?? {}).map(([st, h]) => `${st} ${fmt(h?.kind1)}/${fmt(h?.kind3)}%`).join("・") || "—"}・駅×一手の表（#2107）${x.st === undefined ? " 欄なし" : x.st === null ? " 表なし（P0 か P1 なし）" : ` 下げた駅 ${x.st.down.length}・効いた駅 ${x.st.up.length}・升で下げた ${x.st.downCells.length}`}`);
    }
    console.log(L.join("\n") || "（晩の1行が読めない）");
    return;
  }

  const tb = loadTable();
  const set = loadSet(tb);
  const tonight = (group === "fit" ? set.fit : set.hold).slice(0, maxTurns);
  L.push(`# 当てはめの輪（#1721・${FIT_LOOP_VERSION}・${FIT_SYSTEM_VERSION}）表 ${tb.snapshotAt}（${FR}・地図の版 ${tb.map.v}＝${tb.map.note}）・組 ${SET_FILE}（${set.at}・当てはめる組 ${set.fit.length}番／取っておいた組 ${set.hold.length}番）`);
  L.push(`今夜の組: ${group === "fit" ? "当てはめる組" : "取っておいた組"} ${tonight.length}番・${new Set(tonight.map((e) => e.conv)).size}会話・段 ${steps.join(",")}（${steps.map((s) => `${s}=${blocksOfStep(s, steps).length ? `流れ＋${blocksOfStep(s, steps).join("＋")}` : "流れだけ"}`).join("・")}）`);
  const cnt = (f: (t: FitTurnIn) => string) => { const m = new Map<string, number>(); for (const e of tonight) { const t = turnOf(tb, e); if (t) m.set(f(t), (m.get(f(t)) ?? 0) + 1); } return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([k, v]) => `${k} ${v}`).join("・"); };
  L.push(`  竹内さんの一手: ${cnt((t) => String(t.act))}`);
  L.push(`  駅: ${cnt((t) => String(t.stationName ?? t.station))}｜場面: ${cnt((t) => String(t.scene))}｜意味: ${cnt((t) => aimOfAct(String(t.act))[0] ?? "?")}`);
  L.push(`  組の分け: 会話の hash で5つに1つを取っておく（覚え込みの見張り・直した後だけ測る）・今夜の番の会話に取っておいた組の会話 ${tonight.filter((e) => groupOfConv(e.conv) !== group).length}（0 のはず）`);

  const sysText = systemPromptOf();
  if (has("plan")) {
    const model = arg("model") || "gpt-6.2-sol";
    const price = altPriceOf(model);
    if (!price) { console.error(`単価の分からないモデル: ${model}`); process.exitCode = 1; return; }
    const flowChars = Number(arg("flow-chars", "4500")) || 4500;
    const blockChars = steps.slice(1).map((s) => (s === "P1" ? 230 : s === "P2" ? 260 : s === "P3" ? dictBlockOf().length : s === "P4" ? 380 : 0));
    for (const outTok of [600, 1200]) {
      const e = estimateRunUsd({ turns: tonight.length, steps: steps.length, sysChars: sysText.length, flowChars, blockChars, outTok, price });
      L.push(`  費用の見込み（${model}・出力 ${outTok}トークン/回の時・流れ ${flowChars}字・指示文 ${sysText.length}字）: ${tonight.length}番×${steps.length}段＝${tonight.length * steps.length}回 $${e.usd}（1番 $${e.perTurn}・1回の入力 約${e.inTokPerCall}トークン）`);
    }
    if (GOLD_B) {
      const gsys = goldSystemPromptOf().length, gChars = Number(arg("gold-chars", "1500")) || 1500;
      for (const outTok of [500, 1000]) {
        const e = estimateRunUsd({ turns: tonight.length, steps: 1, sysChars: gsys, flowChars: gChars, blockChars: [], outTok, price });
        L.push(`  (b) 正解の読み（--gold-b・${FOCUS_GOLD_ROUTE}・出力 ${outTok}トークン/回の時・文 ${gChars}字・指示文 ${gsys}字）: ${tonight.length}番×1回 $${e.usd}（上限は別の --gold-max-usd 既定 2・3 まで）`);
      }
    }
    L.push("  ※ 流れの字数は --dry で1会話を測ってから --flow-chars= で直す。上限は --max-usd（既定 8・10 まで）で止まる");
    console.log(L.join("\n"));
    return;
  }

  // ── DB を読む口（--dry は軽い読み・--run は夜だけ）──
  if (has("dry")) {
    const sb = sbOf();
    const convs = [...new Set(tonight.map((e) => e.conv))].slice(0, Math.max(1, Math.min(3, Number(arg("convs", "1")) || 1)));
    L.push(`\n## --dry（LLM 0・DB は会話 ${convs.length}つ分の軽い読み・本文は出さない）指示文 ${sysText.length}字（約${Math.round(sysText.length / 1.1)}トークン）`);
    for (const c of convs) {
      const cd = await readConv(sb, c);
      if ("skip" in cd) { L.push(`  会話${convs.indexOf(c) + 1}: 飛ばした（${cd.skip}）`); continue; }
      const pp = prepareConv(cd);
      L.push(`  会話${convs.indexOf(c) + 1}: 通 ${cd.msgs.length}・AIX の記録 ${cd.aix.length}・申込の書類 ${pp.firstDocIdx === null ? "なし" : `${pp.firstDocIdx}通目から`}`);
      for (const e of tonight.filter((x) => x.conv === c)) {
        const t = turnOf(tb, e), rec = tb.recs.get(turnKeyOf(e));
        if (!t || !rec) { L.push("    番: 表に無い"); continue; }
        const b = buildTurn(tb, cd, pp, t, rec, steps);
        if ("skip" in b) { L.push(`    番 ${e.n}: 飛ばした（${b.skip}）`); continue; }
        // 伏せの確かめ（数だけ・本文は出さない）: 表示名の語が残っていないか・伏せ字の数・段の文が前の段の文の続きか（キャッシュの頭）
        const last = b.user[steps[steps.length - 1]] ?? "";
        const leak = customerNameTokens([cd.name]).filter((tok) => tok.length >= 2 && last.includes(tok)).length;
        const marks = (last.match(/〔URL〕|〔物件のURL〕|〔電話〕|〔〒〕|\[電話番号非表示\]|\[メールアドレス非表示\]|\[回答済み・非表示\]/g) ?? []).length;
        const prefixOk = steps.every((s, i) => i === 0 || (b.user[s] ?? "").startsWith(b.user[steps[i - 1]] ?? "\u0000"));
        L.push(`    番 ${e.n}（${t.act}・正解のピッカー ${b.truthPicker ?? "—"}）: 流れ ${b.sizes.flow}字（${b.flowShown}行・略 ${b.flowOmitted}）・${steps.slice(1).map((s) => `${s} ${b.sizes[s] ?? 0}字`).join("・")}・段の文 ${steps.map((s) => `${s} ${b.user[s]?.length ?? 0}字`).join("・")}・表示名の残り ${leak}・伏せ字 ${marks}・段の続き ${prefixOk ? "はい" : "いいえ"}`);
        L.push(`      行の頭（本文の字数だけ）: ${(b.user.P0 ?? "").split("\n").filter((x) => x.startsWith("[")).slice(-4).map((x) => { const m = /^(\[[^\]]+\])\s?(.*)$/.exec(x); return m ? `${m[1]}（${[...m[2]].length}字）` : "?"; }).join(" ")}`);
        if (b.gold) {
          const g = "skip" in b.gold ? null : b.gold;
          const gLeak = g ? customerNameTokens([cd.name]).filter((tok) => tok.length >= 2 && g.user.includes(tok)).length : 0;
          const gMarks = g ? (g.user.match(/〔URL〕|〔物件のURL〕|〔電話〕|〔〒〕|\[電話番号非表示\]|\[メールアドレス非表示\]|\[回答済み・非表示\]/g) ?? []).length : 0;
          L.push(`      (b) 正解の読みに渡す文: ${g ? `${g.user.length}字・お客様の通 ${g.cust}・竹内さんの通 ${g.sends}・表示名の残り ${gLeak}・伏せ字 ${gMarks}` : `飛ばす（${"skip" in b.gold ? b.gold.skip : "?"}）`}`);
        }
      }
    }
    console.log(L.join("\n"));
    return;
  }

  if (!has("run")) { console.log(L.join("\n") + "\n（--plan・--dry・--run・--summarize のどれかを付ける）"); return; }
  if (!fitNightOk(Date.now())) { console.error("⛔ LLM は夜だけ（JST 22時〜翌8時半）。--plan か --dry を使う"); process.exitCode = 1; return; }
  const maxUsd = Math.min(10, Math.max(0.5, Number(arg("max-usd", "8")) || 8));
  const concurrency = Math.max(1, Math.min(4, Number(arg("concurrency", "3")) || 3));
  // テストの入口（LLM を呼ぶ物はこの後に読む・memory/test_protocol_brain.md）
  const { setupLlmTest } = await import("./lib/llm-test-harness");
  const h = await setupLlmTest("fit-loop");
  try {
    const { readProviderTarget } = await import("../app/lib/llm-alt-provider");
    const { profileFor, openaiRequestOf } = await import("../app/lib/provider-profile");
    const { recordAltUsage } = await import("../app/lib/llm-usage-recorder");
    const target = readProviderTarget(process.env, "openai");
    if (!target) throw new Error("OpenAI の鍵（OPENAI_API_KEY）が無い");
    const model = arg("model") || target.model;
    const price = altPriceOf(model);
    if (!price) throw new Error(`単価の分からないモデル: ${model}`);
    const prof = profileFor("openai", ROUTE);
    if (!prof) throw new Error(`使い方の表に無い名札: ${ROUTE}`);
    const req = openaiRequestOf(prof, { routeName: ROUTE, maxTokens: 2000 });
    // (b) 正解の読み（--gold-b の時だけ）: 使い方の表の judge_ の名札・指示文も上限も予測と別
    const profG = GOLD_B ? profileFor("openai", FOCUS_GOLD_ROUTE) : null;
    if (GOLD_B && !profG) throw new Error(`使い方の表に無い名札: ${FOCUS_GOLD_ROUTE}`);
    const reqG = profG ? openaiRequestOf(profG, { routeName: FOCUS_GOLD_ROUTE, maxTokens: 1500 }) : null;
    const goldSys = GOLD_B ? goldSystemPromptOf() : "";
    const goldMaxUsd = Math.min(3, Math.max(0.2, Number(arg("gold-max-usd", "2")) || 2));
    const apiKey = target.apiKey.charCodeAt(0) === 0xfeff ? target.apiKey.slice(1) : target.apiKey;
    const night = fitNightKeyOf(Date.now());
    const outDir = join(FL, night);
    mkdirSync(outDir, { recursive: true });
    const rowsFile = join(outDir, "rows.jsonl");
    const before = existsSync(rowsFile) ? readJsonl<FitRow>(rowsFile) : [];
    // 2026-12-25 W2: 同じ晩の続きで表の地図の版が変わっていたら止める（続けると1晩の数に2つの版が混ざる・前の写しを --dir で渡すか次の晩に）
    const otherV = [...new Set(before.map((r) => r.mapV ?? null))].filter((v) => v !== tb.map.v);
    if (otherV.length) throw new Error(`今夜の行は地図の版 ${otherV.map((v) => v ?? "（欄なし）").join("・")} で始めた・今の表は ${tb.map.v}＝続けると混ざる（--dir=<前の固定の写し> で続けるか、次の晩に）`);
    const done = new Set(before.map((r) => `${turnKeyOf(r)}|${r.step}|${r.model}`));
    const goldFile = join(outDir, GOLD_FILE);
    const goldDone = new Set(GOLD_B && existsSync(goldFile) ? readJsonl<GoldRow>(goldFile).filter((r) => r.ok).map((r) => turnKeyOf(r)) : []);
    let goldUsd = 0, goldCalls = 0, goldStop: string | null = null;
    let usd = 0, calls = 0, stopWhy: string | null = null;
    const skips = new Map<string, number>();
    const skip = (k: string, n = 1) => skips.set(k, (skips.get(k) ?? 0) + n);
    const sb = sbOf();
    type CallOpt = { sys: string; rq: typeof req; route: string };
    const PRED: CallOpt = { sys: sysText, rq: req, route: ROUTE };
    const callOnce = async (user: string, o: CallOpt = PRED): Promise<{ text: string; usage: FitUsage; status: number; ms: number; err: string | null }> => {
      const rq = o.rq;
      const body: Record<string, unknown> = {
        model, messages: [{ role: "system", content: o.sys }, { role: "user", content: user }],
        [rq.maxField]: rq.maxTokens ?? 4096,
        ...(rq.sendTemperature ? { temperature: 0 } : {}),
        ...(rq.reasoningEffort ? { reasoning_effort: rq.reasoningEffort } : {}),
        ...(rq.promptCacheKey ? { prompt_cache_key: rq.promptCacheKey } : {}),
        ...(rq.promptCacheRetention ? { prompt_cache_retention: rq.promptCacheRetention } : {}),
        ...(rq.verbosity ? { verbosity: rq.verbosity } : {}),
        ...(rq.jsonObject ? { response_format: { type: "json_object" } } : {}),
      };
      const t0 = Date.now();
      let status = 0, err: string | null = null, text = "";
      let usage: FitUsage = { in: 0, cached: 0, out: 0, reasoning: 0 };
      try {
        const res = await fetch(target.endpoint, { method: "POST", headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(rq.totalMs ?? 150_000) });
        status = res.status;
        if (!res.ok) err = `http_${res.status}`;
        else {
          const j = (await res.json()) as { choices?: Array<{ message?: { content?: string } }>; usage?: { prompt_tokens?: number; completion_tokens?: number; prompt_tokens_details?: { cached_tokens?: number }; completion_tokens_details?: { reasoning_tokens?: number } } };
          text = String(j.choices?.[0]?.message?.content ?? "");
          const u = j.usage ?? {};
          usage = { in: u.prompt_tokens ?? 0, cached: u.prompt_tokens_details?.cached_tokens ?? 0, out: u.completion_tokens ?? 0, reasoning: u.completion_tokens_details?.reasoning_tokens ?? 0 };
          if (!text) err = "empty";
        }
      } catch (e) { err = e instanceof Error ? e.name : "error"; }
      const ms = Date.now() - t0;
      recordAltUsage({ model, action: o.route, conversationId: null, usage: { input_tokens: Math.max(0, usage.in - usage.cached), output_tokens: usage.out, cache_read_input_tokens: usage.cached }, status, errorType: err, durationMs: ms, sysHead: o.sys.slice(0, 200), sysKeyFull: null, maxTokens: typeof rq.maxTokens === "number" ? rq.maxTokens : null });
      return { text, usage, status, ms, err };
    };
    const call = async (user: string, o: CallOpt = PRED) => {
      let r = await callOnce(user, o);
      if (r.err && (r.status === 0 || r.status === 429 || r.status >= 500)) { await new Promise((ok) => setTimeout(ok, 5000)); r = await callOnce(user, o); }
      return r;
    };
    const perCallGuess = estimateRunUsd({ turns: 1, steps: 1, sysChars: sysText.length, flowChars: 5000, blockChars: [], outTok: 1500, price }).perTurn;
    const perGoldGuess = GOLD_B ? estimateRunUsd({ turns: 1, steps: 1, sysChars: goldSys.length, flowChars: 2500, blockChars: [], outTok: 1200, price }).perTurn : 0;
    const byConv = new Map<string, FitSetEntry[]>();
    for (const e of tonight) { if (!byConv.has(e.conv)) byConv.set(e.conv, []); byConv.get(e.conv)!.push(e); }
    const queue = [...byConv.keys()];
    // 2026-12-30 作業員W2（#1721 (3)・統括役 12/30 15時台の OK）: 12/29 の晩 -r1 は 120行の所で DB への道が切れ（conversations: TypeError: fetch failed）、
    //   readConv が投げて作業の輪ごと落ちた（残りの会話を飛ばさず・晩の表と晩の1行を書かずに終わりの番号 1）。
    //   会話の読みが投げたら5秒おいて1回だけ読み直す → だめならその会話の番を db で飛ばして次へ・3会話続けて読めなければ止める（stopWhy）。
    //   ほかの投げ（伏せ・組み立て・書き込み）もその会話の残りの番を error で飛ばして次へ。飛ばしても止めても、晩の表と晩の1行は下で必ず書く
    const dbStreak = dbStreakOf();
    const worker = async () => {
      while (queue.length && !stopWhy) {
        const c = queue.shift()!;
        const es = byConv.get(c)!;
        const got = await readWithRetry(() => readConv(sb, c));
        if (!got.ok) {
          skip("db", es.length);
          console.log(`  ⚠ 会話の読みが2回とも落ちた（${got.err.slice(0, 80)}）・この会話の ${es.length}番を飛ばす（続けて ${dbStreak.count() + 1}会話）`);
          const st = dbStreak.fail();
          if (st && !stopWhy) stopWhy = st;
          continue;
        }
        dbStreak.ok();
        const cd = got.value;
        if ("skip" in cd) { skip(cd.skip, es.length); continue; }
        let at = 0;
        try {
        const pp = prepareConv(cd);
        for (const e of es) {
          at++;
          if (stopWhy) break;
          const t = turnOf(tb, e), rec = tb.recs.get(turnKeyOf(e));
          if (!t || !rec) { skip("table"); continue; }
          const b = buildTurn(tb, cd, pp, t, rec, steps);
          if ("skip" in b) { skip(b.skip); continue; }
          for (const s of steps) {
            if (done.has(`${turnKeyOf(e)}|${s}|${model}`)) continue;
            if (!fitNightOk(Date.now())) { stopWhy = "夜の窓の終わり（JST 8時半）"; break; }
            if (usd + perCallGuess > maxUsd) { stopWhy = `上限 $${maxUsd} の手前`; break; }
            const r = await call(b.user[s]!);
            const cost = altUsageUsd({ model, input_uncached: Math.max(0, r.usage.in - r.usage.cached), cache_read: r.usage.cached, output_tokens: r.usage.out });
            usd += cost; calls++;
            const ans = r.err ? null : parseFitAnswer(r.text);
            const truth = { act: String(t.act), picker: b.truthPicker, aim: t.aim ?? aimOfAct(String(t.act)), scene: t.scene ?? null, station: t.station ?? null };
            const score = ans ? scoreFit(ans, { ...truth, near: rec.near, y: rec.y, base: { A0: rec.pred.A0, A1: rec.pred.A1 } }) : null;
            const row: FitRow = {
              v: FIT_LOOP_VERSION, sys: FIT_SYSTEM_VERSION, night, group, conv: e.conv, n: e.n, at: e.at, step: s, blocks: blocksOfStep(s, steps), model,
              ok: !!ans, err: r.err ?? (ans ? null : "parse"), ms: r.ms, usage: r.usage, usd: Math.round(cost * 1e6) / 1e6, ans, truth, score, mapV: tb.map.v, mapS: currentMapStepVersion(),
            };
            appendFileSync(rowsFile, JSON.stringify(row) + "\n");
          }
          // (b) 正解の読み（番ごとに1回・予測の後・予測とは別の呼び出し＝竹内さんの送信は予測に渡らない・札だけを残す）
          if (GOLD_B && b.gold && reqG && !stopWhy && !goldStop && !goldDone.has(turnKeyOf(e))) {
            const g = b.gold;
            if ("skip" in g) skip(`gold_${g.skip}`);
            else if (!fitNightOk(Date.now())) goldStop = "夜の窓の終わり（JST 8時半）";
            else if (goldUsd + perGoldGuess > goldMaxUsd) goldStop = `(b) の上限 $${goldMaxUsd} の手前`;
            else {
              const r = await call(g.user, { sys: goldSys, rq: reqG, route: FOCUS_GOLD_ROUTE });
              const cost = altUsageUsd({ model, input_uncached: Math.max(0, r.usage.in - r.usage.cached), cache_read: r.usage.cached, output_tokens: r.usage.out });
              goldUsd += cost; goldCalls++;
              const gold = r.err ? null : parseFocusGold(r.text);
              const grow: GoldRow = {
                v: FOCUS_GOLD_VERSION, night, conv: e.conv, n: e.n, at: e.at, model, ok: !!gold, err: r.err ?? (gold ? null : "parse"), ms: r.ms, usage: r.usage,
                usd: Math.round(cost * 1e6) / 1e6, gold, sizes: { cust: g.cust, sends: g.sends, chars: g.user.length },
              };
              appendFileSync(goldFile, JSON.stringify(grow) + "\n");
              if (gold) goldDone.add(turnKeyOf(e));
            }
          }
        }
        } catch (err) {
          // その会話の今の番と残りの番を error で飛ばして次の会話へ（作業の輪ごと落とさない）
          const n = Math.max(0, es.length - Math.max(0, at - 1));
          skip("error", n);
          console.log(`  ⚠ 会話の途中で投げた（${String(err instanceof Error ? err.message : err).slice(0, 80)}）・残りの ${n}番を飛ばす`);
        }
        console.log(`  … ${calls}回 $${usd.toFixed(3)}（残りの会話 ${queue.length}）`);
      }
    };
    await Promise.all(Array.from({ length: concurrency }, () => worker()));
    // 飛ばしても止めても、書いた行で晩の表と晩の1行を必ず書く（行が1つも無い晩は 0番の1行＝流れの点検が「数えた番が少ない」と止めた訳で赤にする）
    const rows = existsSync(rowsFile) ? readJsonl<FitRow>(rowsFile).filter((r) => r.model === model) : [];
    const s = summarizeFit(rows, { night, at: new Date().toISOString() });
    if (existsSync(goldFile)) s.focusB = focusStatsOf(rows, goldMapOf(readJsonl<GoldRow>(goldFile)));
    writeFileSync(join(outDir, "summary.json"), JSON.stringify(s, null, 1));
    appendFileSync(join(FL, "runs.jsonl"), JSON.stringify(runLineOf(s, { stop: stopWhy, skip: Object.fromEntries(skips) })) + "\n");
    L.push(`\n今夜: ${calls}回 $${usd.toFixed(3)}${stopWhy ? `・止めた（${stopWhy}）` : ""}${GOLD_B ? `・(b) 正解の読み ${goldCalls}回 $${goldUsd.toFixed(3)}${goldStop ? `（止めた: ${goldStop}）` : ""}` : ""}・飛ばした番 ${[...skips.entries()].map(([k, v]) => `${k} ${v}`).join("・") || "0"}（pos＝番の通が見つからない・docs＝申込の書類の後・pii＝伏せた後も個人の値・id＝会話が引けない・db＝会話の読みが DB で2回とも落ちた・error＝会話の途中で投げた・gold_＊＝(b) の読みだけ飛ばした）`);
    printSummary(s, L);
    L.push(`\n行: ${rowsFile}${GOLD_B ? `\n(b) 正解: ${goldFile}` : ""}\n表: ${join(outDir, "summary.json")}`);
    console.log(L.join("\n"));
  } finally {
    await h.finish();
  }
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; });
