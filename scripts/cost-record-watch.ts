// scripts/cost-record-watch.ts — 費用の記録の見張り（台帳 #2037 を閉じる手・LLM 0・DB は読むだけ（記録の窓と毎時の控えの1行）・書くのは <exam-cache>/cost-watch/ だけ）
//
// 2026-12-29 作業員W2（統括役 12/29 17時台「案（毎朝の『残高の減り ÷ 記録の額』・0.9〜1.1 の外を赤）は OK です。#2037 の閉じる時の見張りの1行として…作ってください」）:
//   判定の決まりは scripts/lib/cost-record-watch.ts（純関数・試験 scripts/lib/__tests__/cost-record-watch.test.ts）。ここは読む・呼ぶ・置くだけ:
//   ① DeepSeek の残高を1回読む（GET /user/balance・トークンを使わない＝LLM の呼び出しではない・鍵は env の DEEPSEEK_API_KEY・画面にも控えにも出さない）
//      → <exam-cache>/cost-watch/ds-balance.jsonl に1行足す（at・status・usd だけ）
//   ② 前の控えからの窓の DeepSeek の記録の額（llm_usage_logs の model が deepseek の行・記録の時刻で混雑2倍＝app/lib/llm-price.altUsageUsd・反映の遅れの分ずらす）を、
//      残高の減りと比べる（試験の判定も route の行で記録の中＝足さない・lib の頭の注）
//   ③ 試験の回（<exam-cache>/exam-queue/results/<名札>.json が --hours の内に書かれた回）ごとに、道具の数え（out.log）と記録（route＝script:brain-exam-<名札> ほか）を比べる
//   ④ 試験の OpenAI の止める線: 試験（llm-alt-provider の examOpenaiStopWhy）と同じ毎時の控えの1行を本当の今で1回読む（examBudgetNow・quality_daily の1行だけ）
//   ⑤ 関所の数え: <exam-cache>/openai-spare/provider-auto.jsonl の --hours の内の行（下ごしらえ・下見の名札は外す＝LLM を呼ばない回）を、その名札の記録の額と並べる
//   ⑥ <exam-cache>/cost-watch/summary.json（at・line・balance・prevBalance・windows・runs・stopLine・providerAuto・low・ask）を上書きし、1行を出す（朝の頁 self-improve が読む）
//   ⑦ 2027-01-01 作業員W2（台帳 #2199・統括役 01/01 7時台）: 残高の口は scripts/lib/ds-balance-read の1つだけ（係の関所と同じ口・10分に1回まで＝係が10分の内に読んだ答えを使う）。
//      今の読めた残高が線（COST_WATCH_BALANCE_LOW_USD・既定 $10）より下なら朝の1行に🔴、その日に竹内さんへの確認事項へ「DeepSeek の入金」の1行（1日1行まで・
//      前の日の行が開いている間は足さない・型は scripts/lib/red-owner-ask）。DB に書くのはこの1行だけ（--no-ask で書かない）
//   回す所: 係の晩の初めの費用0の仕事（nightZeroCostSteps）と朝の回（nightResultsMorningSteps）＝1日2つの窓（昼と晩）。手で回してもよい（窓が短いと「少ない窓」になるだけ）
// 実行: npx tsx --env-file=.env.local scripts/cost-record-watch.ts [--hours=26] [--no-balance] [--no-ask]
//   --no-balance: 残高を読まない（試験の回の比べだけ・控えに足さない・線も見ない）
//   --no-ask: 線の下でも竹内さんへの確認事項に書かない（朝の1行の🔴は出す）
import { createClient } from "@supabase/supabase-js";
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { examCacheRoot } from "./lib/llm-cassette";
import { fetchAllRows } from "./lib/fetch-all-rows";
import { SPARE_DIR } from "./lib/exam-openai-spare-read";
import { isAuxLegLabel } from "./lib/exam-matmiss-legs";
import { altUsageUsd, claudePriceOf, claudeUsageUsd } from "../app/lib/llm-price";
import { examBudgetNow } from "../app/lib/llm-budget-route-server";
import { openaiStopAtUsdFor } from "../app/lib/budget-over-line";
import {
  balanceReadingOfLine, balanceWindowOf, costWatchLineOf, examLogCostOf, examRoutesOf, prevReadingOf, providerAutoRowOfLine, providerAutoVerdictOf, recordWindowOf, runVerdictOf, stopLineStateOf,
  examRunRoutesOf, RUN_ROUTES_PER_READ,
  balanceLowLineUsd, balanceLowOf, dsTopupAskOf, DS_TOPUP_WATCH,
  COST_WATCH_BALANCE_FILE, COST_WATCH_DIR, COST_WATCH_SUMMARY_FILE, type BalanceLow, type BalanceReading, type BalanceWindow, type ProviderAutoRow, type ProviderAutoVerdict, type RunVerdict, type StopLineState,
} from "./lib/cost-record-watch";
import { readDsBalance } from "./lib/ds-balance-read";
import { writeRedOwnerAsk, type RedOwnerAskDb } from "./lib/red-owner-ask";

const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const HOURS = Math.max(1, Math.min(72, Number(arg("hours") ?? 26) || 26));
const NO_BALANCE = process.argv.includes("--no-balance");
const NO_ASK = process.argv.includes("--no-ask");
const DIR = join(examCacheRoot(), COST_WATCH_DIR);
const RESULTS = join(examCacheRoot(), "exam-queue", "results");
type UsageRow = { created_at: string; model: string | null; input_uncached: number | null; cache_read: number | null; cache_write: number | null; cache_write_5m: number | null; cache_write_1h: number | null; output_tokens: number | null; request_id: string | null };
const USAGE_COLS = "created_at, model, input_uncached, cache_read, cache_write, cache_write_5m, cache_write_1h, output_tokens, request_id";
const usdOf = (r: UsageRow) => (claudePriceOf(r.model) ? claudeUsageUsd(r) : altUsageUsd(r));


/** --hours の内に書かれた試験の回（results/<名札>.json と <名札>.out.log の組・名札に点の無い物だけ） */
function recentRuns(sinceMs: number): Array<{ label: string; at: string | null; log: string }> {
  if (!existsSync(RESULTS)) return [];
  const out: Array<{ label: string; at: string | null; log: string }> = [];
  for (const f of readdirSync(RESULTS)) {
    const m = /^([^.]+)\.json$/.exec(f);
    if (!m) continue;
    const p = join(RESULTS, f);
    let st; try { st = statSync(p); } catch { continue; }
    if (!st.isFile() || st.mtimeMs < sinceMs) continue;
    const logP = join(RESULTS, `${m[1]}.out.log`);
    if (!existsSync(logP)) continue;
    let at: string | null = null;
    try { const j = JSON.parse(readFileSync(p, "utf8")) as { at?: unknown }; at = typeof j.at === "string" ? j.at : null; } catch { at = null; }
    out.push({ label: m[1], at, log: readFileSync(logP, "utf8") });
  }
  return out.sort((a, b) => String(a.at).localeCompare(String(b.at)));
}

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", skey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  if (!url || !skey) {
    console.log("Supabase の env が無い（--env-file=.env.local）");
    process.exitCode = 1;
    return;
  }
  const sb = createClient(url, skey);
  const nowMs = Date.now();
  mkdirSync(DIR, { recursive: true });
  const balP = join(DIR, COST_WATCH_BALANCE_FILE), sumP = join(DIR, COST_WATCH_SUMMARY_FILE);
  const readings: BalanceReading[] = existsSync(balP) ? readFileSync(balP, "utf8").split(/\r?\n/).map(balanceReadingOfLine).filter((x): x is BalanceReading => !!x) : [];

  let old: { windows?: BalanceWindow[]; stopLine?: { nullRun?: unknown } | null } = {};
  try { old = JSON.parse(readFileSync(sumP, "utf8")) as typeof old; } catch { old = {}; }

  // ③ 試験の回（--hours の内に結果が書かれた回）
  const sinceMs = nowMs - HOURS * 3_600_000;
  const runs = recentRuns(sinceMs);
  const verdicts: RunVerdict[] = [];
  for (const r of runs) {
    const cost = examLogCostOf(r.log);
    let recordUsd = 0;
    let kids: { routes: number; recordUsd: number } | null = null;
    if (cost.sessions > 0) {
      const end = r.at && Number.isFinite(Date.parse(r.at)) ? Date.parse(r.at) : nowMs;
      // 2027-01-01 作業員W2（#2202）: 名札の route に out.log の組の route（前を作る子・台本の子）を足す＝道具の数えと同じ物どうしで比べる。多い時は分けて読む
      const own = examRoutesOf(r.label), routes = examRunRoutesOf(r.label, r.log);
      const rows: Array<UsageRow & { route: string | null }> = [];
      for (let i = 0; i < routes.length; i += RUN_ROUTES_PER_READ) {
        const part = routes.slice(i, i + RUN_ROUTES_PER_READ);
        const got = await fetchAllRows<UsageRow & { route: string | null }>((a, b) => sb.from("llm_usage_logs").select(`${USAGE_COLS}, route`).in("route", part)
          .gte("created_at", new Date(end - 48 * 3_600_000).toISOString()).lte("created_at", new Date(end + 3_600_000).toISOString()).order("created_at").range(a, b), { label: `記録 ${r.label}` });
        rows.push(...got);
      }
      recordUsd = rows.reduce((s, x) => s + usdOf(x), 0);
      kids = { routes: routes.length - own.length, recordUsd: rows.filter((x) => !own.includes(String(x.route ?? ""))).reduce((s, x) => s + usdOf(x), 0) };
    }
    verdicts.push(runVerdictOf(r.label, r.at, cost, recordUsd, kids));
  }

  // ④ 試験の OpenAI の止める線（試験と同じ控えの1行・待ちは長め＝読みの遅れを「決まらない」に数えない）。読めない時も試験と同じく決まらない
  const prevNullRun = Number(old.stopLine?.nullRun ?? 0) || 0;
  let stopLine: StopLineState;
  try {
    const eb = await examBudgetNow(sb, nowMs, 15_000);
    stopLine = stopLineStateOf(eb, eb ? openaiStopAtUsdFor("exam", { allowanceUsd: eb.allowanceUsd, stopShare: eb.stopShare }, process.env) : null, prevNullRun);
  } catch { stopLine = stopLineStateOf(null, null, prevNullRun); }

  // ⑤ 関所の数え（回の頭の1行と、その名札の記録の額。結果のある回は③の記録を使う）
  const paP = join(SPARE_DIR(), "provider-auto.jsonl");
  const paRows: ProviderAutoRow[] = existsSync(paP)
    ? readFileSync(paP, "utf8").split(/\r?\n/).map(providerAutoRowOfLine).filter((x): x is ProviderAutoRow => !!x && Date.parse(x.at) >= sinceMs && !isAuxLegLabel(x.label)) : [];
  const recOf = new Map<string, number>(verdicts.filter((v) => v.state !== "no_tool").map((v) => [v.label, v.recordUsd]));
  const providerAuto: ProviderAutoVerdict[] = [];
  for (const r of paRows) {
    let rec = recOf.get(r.label);
    if (rec === undefined) {
      const t0 = Date.parse(r.at);
      const rows = await fetchAllRows<UsageRow>((a, b) => sb.from("llm_usage_logs").select(USAGE_COLS).in("route", examRoutesOf(r.label))
        .gte("created_at", new Date(t0 - 600_000).toISOString()).lte("created_at", new Date(t0 + 24 * 3_600_000).toISOString()).order("created_at").range(a, b), { label: `関所の記録 ${r.label}` });
      rec = rows.reduce((s, x) => s + usdOf(x), 0);
      recOf.set(r.label, rec);
    }
    providerAuto.push(providerAutoVerdictOf(r, rec));
  }

  // ①② 残高の窓
  let balance: BalanceWindow | null = null;
  let nowReadable: BalanceReading | null = null;
  if (!NO_BALANCE) {
    // 2027-01-01 作業員W2（#2199）: 残高の口は lib の1つだけ（10分に1回まで・係が10分の内に読んだ答えはそれを使う）。控えには自分の回の答えを1つ足す（同じ時刻は足さない）
    const rd = await readDsBalance({ dir: DIR, env: process.env });
    const now = rd.attempt;
    nowReadable = rd.readable;
    if (!readings.some((r) => r.at === now.at)) appendFileSync(balP, JSON.stringify(now) + "\n");
    const prev = prevReadingOf(readings, now.at);
    let recordUsd = 0;
    if (prev && now.usd != null) {
      const w = recordWindowOf(prev.at, now.at);
      const rows = await fetchAllRows<UsageRow>((a, b) => sb.from("llm_usage_logs").select(USAGE_COLS).ilike("model", "deepseek%")
        .gte("created_at", w.from).lt("created_at", w.to).order("created_at").range(a, b), { label: "DeepSeek の記録の窓" });
      recordUsd = rows.reduce((s, x) => s + altUsageUsd(x), 0);
    }
    balance = balanceWindowOf(prev, now, recordUsd);
  }

  const oldWindows = Array.isArray(old.windows) ? old.windows : [];
  const prevBalance = [...oldWindows].reverse().find((w) => w.state === "ok" || w.state === "red") ?? null;
  const windows = balance ? [...oldWindows, balance].slice(-14) : oldWindows.slice(-14);
  // ⑦ 残高の線（#2199）: 今の読めた残高が線より下＝🔴・その日に竹内さんへの確認事項へ1行（1日1行まで・前の日の行が開いている間は足さない）
  let low: BalanceLow | undefined;
  let ask: string | null = null;
  if (!NO_BALANCE) {
    low = balanceLowOf(nowReadable, balanceLowLineUsd(process.env), readings);
    const row = NO_ASK ? null : dsTopupAskOf(low, nowMs);
    if (row) {
      const w = await writeRedOwnerAsk(sb as unknown as RedOwnerAskDb, row, DS_TOPUP_WATCH);
      ask = `${w.state === "add" ? "足した" : w.state === "today_exists" ? "今日の分はある" : w.state === "open_before" ? "前の日の行が開いている" : "書けない"}（${w.why}）`;
    }
  }
  const at = new Date(nowMs).toISOString();
  const line = costWatchLineOf({ at, balance, prevBalance, runs: verdicts, stopLine, providerAuto, low, ask });
  writeFileSync(sumP, JSON.stringify({ at, line, balance, prevBalance, windows, runs: verdicts, stopLine, providerAuto, low: low ?? null, ask }, null, 1));
  console.log(line);
  for (const v of verdicts.filter((x) => x.state !== "no_tool")) console.log(`  ${v.label}: 道具 $${v.toolUsd}・記録 $${v.recordUsd}${v.kidRoutes ? `（うち子の route ${v.kidRoutes}本 $${v.kidRecordUsd}）` : ""}・比 ${v.ratio ?? "-"}${v.capUsd != null ? `・上限 $${v.capUsd}${v.earlyStop ? "（早く止まった）" : ""}` : ""}${v.noCapCheck ? "・上限を見ない" : ""}`);
  for (const v of providerAuto) console.log(`  関所 ${v.label}: ${v.action}${v.mode === "shadow" ? "（数えるだけ）" : ""}${v.manual ? "・名指し" : ""}・数えた $${v.countUsd}${v.oldForm ? "（前の形＝見込み）" : ""}・回の上限 ${v.capUsd == null ? "なし" : `$${v.capUsd}`}・今夜の残り $${v.leftUsd}・記録 ${v.recordUsd == null ? "-" : `$${v.recordUsd}`}${v.heldInBudget ? "・残りの内なのに止めた" : ""}`);
  console.log(`置き場: ${sumP}`);
}

// 終わりは process.exitCode（晩の鎖の台本は通信の口が閉じてから自然に終わる・exam-night-jobs.test の「終わり方の見分け」）
main().catch((e) => { console.log("止まった:", e instanceof Error ? e.message : String(e)); process.exitCode = 1; });
