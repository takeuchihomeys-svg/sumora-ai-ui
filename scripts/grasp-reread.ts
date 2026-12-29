// scripts/grasp-reread.ts — 読みの無い古い番の AIX-META を、今回の層の LLM の欄だけ読み直す道具（台帳 #2081 (d)・作業員W2 12/30・既定 off＝積まない限り何もしない）
//   純関数と理解の書面は scripts/lib/grasp-reread.ts。ここは読み書きと呼び出しだけ。
//
//   選ぶ:   npx tsx --env-file=.env.local scripts/grasp-reread.ts --plan --set=check [--n=60] [--write] [--not-before=<積む日の 12:00 JST>]
//           夜だけ（JST 22〜9時・竹内さん本人の表の行を全部読む）・LLM 0。確かめの番を選び、門（テストの会話・申込の記録・材料の切りと伏せと網）を当てて N 番まで取る。
//           送らない番は数と種類だけ1行。番の表は札・数・時刻・会話の頭8字だけ（本文・名前・会話の全部の id は書かない）
//   回す:   係に積む1行（--plan --write が出す）＝ LLM_TEST_MODE=deepseek-all・LLM_ALT_ROUTES=exam_grasp_reread=openai で --run --set=check --max-usd=1
//           （setupLlmTest・YUMA の印・送り先の守りが OpenAI と言わなければ1回も呼ばない・上限の前で止める・答えのモデルが違えばその場で止める・
//             番ごとに表の行を turn_at と会話の頭8字で読み直し、門を当て直す＝軽い読みだけ。答えの文は残さない＝札と数だけを結果の行に）
//   数える: npx tsx scripts/grasp-reread.ts --score --set=check [--write]（LLM 0・DB 0・札と数だけ）
//   埋める（古い番に当てる）はこの版に無い（統括役 12/30 0時台「全部を埋めるのは、確かめの数（欄ごとの合う割合と結末の効き）を統括役に送り、欄ごとの線を通ってから。」）
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { examCacheRoot } from "./lib/llm-cassette";
import { fetchAllRows } from "./lib/fetch-all-rows";
import { splitTurnRows, TURN_ROW_SELECT } from "./lib/turn-row-kind";
import { plainBudgetStop, plainModelOk, plainRouteCheck, plainUsdOf, frsWriterModelOf, type PlainUsage } from "./lib/plain-reply-control";
import {
  GRASP_REREAD_ACTION, GRASP_REREAD_CHECK_N, GRASP_REREAD_MAX_TOKENS, GRASP_REREAD_SRC, GRASP_REREAD_VERSION, REREAD_CAND_SKIP_JA, REREAD_DIR,
  graspIdOf, isRereadSet, parseRereadAnswer, periodOf, realFieldsOf, rereadCandidatesOf, rereadCapOf, rereadMsgsOf, rereadPlanFileOf, rereadPromptOf, rereadReserveUsd,
  rereadResultsFileOf, rereadScoreLines, rereadScoreOf, rereadSkipLine, rereadSummaryFileOf, rereadSysFingerprint, tableRowOutcomeOf,
  type RereadCandIn, type RereadMsgRow, type RereadPick, type RereadPlan, type RereadPrompt, type RereadResultRow, type RereadSet, type RereadTrain, type TableOutcomeIn,
} from "./lib/grasp-reread";

const argv = process.argv.slice(2);
const arg = (k: string, d = "") => { const a = argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const flag = (k: string) => argv.includes(`--${k}`);
const fwd = (p: string) => p.replace(/\\/g, "/");
const jstHour = (ms: number) => new Date(ms + 9 * 3_600_000).getUTCHours();
const joinCounts = (m: Record<string, number>) => Object.entries(m).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([k, n]) => `${k} ${n}`).join("・");

function client(): SupabaseClient {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("NEXT_PUBLIC_SUPABASE_URL と SUPABASE_SERVICE_ROLE_KEY が要る（--env-file=.env.local）");
  return createClient(url, key, { auth: { persistSession: false } });
}

type TableRow = Omit<TableOutcomeIn, "conv"> & { conversation_id: string; route_node: string | null; grasp: unknown; turn?: string | null };
type Gate = { ok: true; pr: Extract<RereadPrompt, { ok: true }> } | { ok: false; why: string; kind: string | null };

/** 1番の門（DB は会話1つ分の読み: 申込の記録・切り目より前の通の全部（1000行ずつ・書類の名残を頭から見る）・お客様の名前＝伏せにだけ使い出さない）。本文はこの関数の外へは送る文としてだけ出す */
async function gateOne(sb: SupabaseClient, conv: string, cutIso: string): Promise<Gate> {
  const { isTestConversation } = await import("../app/lib/test-conversations");
  if (isTestConversation(conv)) return { ok: false, why: "test_conv", kind: null };
  const { loadTurnApplicationRecords } = await import("../app/lib/turn-application-gate-server");
  const { turnApplicationReason } = await import("../app/lib/turn-application-gate");
  const rec = await loadTurnApplicationRecords(sb as never, conv);
  if (turnApplicationReason(rec, cutIso)) return { ok: false, why: "applied", kind: null };
  const rows: RereadMsgRow[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await sb.from("messages").select("sender, text, image_url, file_url, created_at").eq("conversation_id", conv)
      .lt("created_at", cutIso).order("created_at", { ascending: true }).range(from, from + 999);
    if (error) return { ok: false, why: "no_row", kind: null };
    rows.push(...((data ?? []) as RereadMsgRow[]));
    if ((data ?? []).length < 1000) break;
  }
  const { data: c } = await sb.from("conversations").select("customer_name").eq("id", conv).maybeSingle(); // 伏せにだけ使う（出さない）
  const name = String((c as { customer_name?: string | null } | null)?.customer_name ?? "").trim() || null;
  const pr = rereadPromptOf({ msgs: rereadMsgsOf(rows), customerName: name });
  return pr.ok ? { ok: true, pr } : { ok: false, why: pr.why, kind: pr.kind };
}

async function plan(root: string, set: RereadSet): Promise<void> {
  const h = jstHour(Date.now());
  if (h >= 9 && h < 22) throw new Error(`昼（JST 9〜22時）は選ばない（竹内さん本人の表の行を全部読む・今 ${h}時）`);
  const n = Number(arg("n", String(GRASP_REREAD_CHECK_N)));
  if (!Number.isInteger(n) || n < 1 || n > GRASP_REREAD_CHECK_N) throw new Error(`--n は 1〜${GRASP_REREAD_CHECK_N}（確かめの番の上限・統括役の OK は 60番）`);
  const sb = client();
  const sel = ["conversation_id", "turn_at", "route_node", "outcome", "next_at", "backdata_at", "grasp", TURN_ROW_SELECT].join(", ");
  const all = await fetchAllRows<TableRow>((a, b) => sb.from("conductor_turn_vectors").select(sel).eq("writer", "takeuchi").not("grasp", "is", null).order("turn_at").range(a, b) as never, { label: "conductor_turn_vectors" });
  const { isTestConversation } = await import("../app/lib/test-conversations");
  const rows = splitTurnRows(all, (r) => r.turn).main.filter((r) => !isTestConversation(r.conversation_id));
  const gids = [...new Set(rows.map((r) => graspIdOf(r.grasp)).filter((x): x is string => !!x))];
  const modeOf = new Map<string, string | null>();
  for (let i = 0; i < gids.length; i += 100) {
    const { data, error } = await sb.from("brain_decision_logs").select("id, analysis_mode").in("id", gids.slice(i, i + 100));
    if (error) throw new Error(`brain_decision_logs: ${error.message}`);
    for (const d of (data ?? []) as Array<{ id: string; analysis_mode: string | null }>) modeOf.set(String(d.id), d.analysis_mode ?? null);
  }
  const nowMs = Date.now();
  const keyOf = (r: TableRow) => `${r.conversation_id.slice(0, 8)}|${r.turn_at}`;
  const outcomeBy = new Map(rows.map((r) => [keyOf(r), tableRowOutcomeOf({ conv: r.conversation_id, turn_at: r.turn_at, next_at: r.next_at, backdata_at: r.backdata_at, outcome: r.outcome }, nowMs)] as const));
  const train: RereadTrain[] = rows.map((r) => {
    const f = realFieldsOf((r.grasp as { f?: unknown } | null)?.f), oc = outcomeBy.get(keyOf(r));
    return { conv8: r.conversation_id.slice(0, 8), sig: f.sig, hes: f.hes ?? "迷いなし", a30: oc?.apply30 ?? null, v14: oc?.viewing14 ?? null };
  });
  const candIn: RereadCandIn[] = rows.map((r) => ({ key: keyOf(r), conv: r.conversation_id, at: r.turn_at, grasp: r.grasp, mode: modeOf.get(graspIdOf(r.grasp) ?? "") ?? null, node: r.route_node }));
  const { cands, skipped } = rereadCandidatesOf(candIn);
  const gateSkipped: Record<string, number> = {}, gateKinds: Record<string, number> = {};
  const picks: RereadPick[] = [];
  for (const c of cands) {
    if (picks.length >= n) break;
    const g = await gateOne(sb, c.conv, c.cut);
    if (!g.ok) { gateSkipped[g.why] = (gateSkipped[g.why] ?? 0) + 1; if (g.kind) gateKinds[`${g.why}:${g.kind}`] = (gateKinds[`${g.why}:${g.kind}`] ?? 0) + 1; continue; }
    const oc = outcomeBy.get(c.key);
    const gAt = (c.grasp as { at?: unknown } | null)?.at;
    picks.push({ key: c.key, conv8: c.conv.slice(0, 8), at: c.at, gid8: c.gid.slice(0, 8), cut: c.cut, real: c.real, period: periodOf(typeof gAt === "string" ? gAt : c.cut),
      a30: oc?.apply30 ?? null, v14: oc?.viewing14 ?? null, chars: g.pr.chars, node: c.node ?? null }); // 駅（地図の案・駅ごとの合う割合）
  }
  const model = frsWriterModelOf(process.env);
  const reserveUsd = Math.round(picks.reduce((a, p) => a + rereadReserveUsd(model, p.chars), 0) * 1e4) / 1e4;
  const candSkipped = Object.fromEntries(Object.entries(skipped).filter(([, v]) => v > 0).map(([k, v]) => [REREAD_CAND_SKIP_JA[k as keyof typeof REREAD_CAND_SKIP_JA], v]));
  console.log(`読み直し 選ぶ（#2081 (d)・${GRASP_REREAD_VERSION}・LLM 0）: 組 ${set}・竹内さん本人の番で読みのある行 ${rows.length}（表 ${all.length}）・候補 ${cands.length}${Object.keys(candSkipped).length ? `（候補にしない: ${joinCounts(candSkipped)}）` : ""}`);
  console.log(`  ${rereadSkipLine(gateSkipped, gateKinds)}`);
  const per = picks.reduce((m, p) => { m[p.period] = (m[p.period] ?? 0) + 1; return m; }, {} as Record<string, number>);
  console.log(`  選んだ ${picks.length}/${n}（本物の読みの作り手 Claude ${per.claude ?? 0}・OpenAI ${per.openai ?? 0}・会話 ${new Set(picks.map((p) => p.conv8)).size}）・学ぶ側の行 ${train.length}`);
  console.log(`  費用の見込み（高め・入力は字数×1.5・出力は上限 ${GRASP_REREAD_MAX_TOKENS} いっぱい）: $${reserveUsd.toFixed(4)}・モデル ${model}・上限 $1（越える前に止める）`);
  if (!flag("write")) { console.log("  （数えるだけ・書く時は --write）"); return; }
  if (!picks.length) { console.log("  選んだ番が0＝書かない"); process.exitCode = 3; return; }
  mkdirSync(REREAD_DIR(root), { recursive: true });
  const out: RereadPlan = { v: GRASP_REREAD_VERSION, src: GRASP_REREAD_SRC, set, at: new Date().toISOString(), model, sys: rereadSysFingerprint(), n: picks.length, picks, candSkipped, gateSkipped, gateKinds, reserveUsd, train };
  writeFileSync(rereadPlanFileOf(root, set), JSON.stringify(out, null, 1));
  console.log(`  書いた: ${fwd(rereadPlanFileOf(root, set))}（札・数・時刻・会話の頭8字だけ・本文なし）`);
  const nb = arg("not-before");
  console.log(`  回す（統括役の決めた OpenAI の日に1本・この台本は積まない${nb ? "" : "・--not-before=<その日の 12:00 JST> を足して積む"}）: npx tsx --env-file=.env.local scripts/exam-conductor.ts --add --runner=cmd --day-ok${nb ? ` --not-before=${nb}` : ""} --label=grr-${set} --owner=作業員W2 --cwd="${fwd(process.cwd())}" --cap-usd=1 --notify=main --env=LLM_TEST_MODE=deepseek-all,LLM_ALT_ROUTES=${GRASP_REREAD_ACTION}=openai --cmd="scripts/grasp-reread.ts --run --set=${set} --max-usd=1"`);
  console.log(`  数える（回した後・LLM 0）: npx tsx scripts/grasp-reread.ts --score --set=${set} --write`);
}

function readJsonl<T>(file: string, ok: (x: T) => boolean): T[] {
  if (!existsSync(file)) return [];
  const out: T[] = [];
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    if (!line.trim()) continue;
    try { const x = JSON.parse(line) as T; if (x && ok(x)) out.push(x); } catch { /* 崩れた行は数えない */ }
  }
  return out;
}
const readPlan = (root: string, set: RereadSet): RereadPlan | null => {
  const f = rereadPlanFileOf(root, set);
  if (!existsSync(f)) return null;
  const p = JSON.parse(readFileSync(f, "utf8")) as RereadPlan;
  return p && p.v === GRASP_REREAD_VERSION && p.set === set && typeof p.sys === "string" && Array.isArray(p.picks) && Array.isArray(p.train) ? p : null;
};
const readResults = (root: string, set: RereadSet) => readJsonl<RereadResultRow>(rereadResultsFileOf(root, set), (r) => typeof r.key === "string" && r.set === set && r.v === GRASP_REREAD_VERSION);

async function run(root: string, set: RereadSet): Promise<void> {
  const { setupLlmTest } = await import("./lib/llm-test-harness");
  const h = await setupLlmTest("grasp-reread");
  let spent = 0, calls = 0, errs = 0, stopped: string | null = null;
  const skip: Record<string, number> = {}, kinds: Record<string, number> = {};
  try {
    const { YUMA_CONVERSATION_ID } = await import("../app/lib/test-conversations");
    const { sumoraLlmMarks } = await import("../app/lib/llm-usage-recorder");
    h.assertYuma(YUMA_CONVERSATION_ID, "読み直し（#2081 (d)）");
    const route = plainRouteCheck(process.env, GRASP_REREAD_ACTION);
    if (!route.ok || !route.model) { console.log(`⛔ 送り先の守り: 1回も呼ばない（${route.why.join("／")}）`); process.exitCode = 3; return; }
    const model = route.model;
    const pl = readPlan(root, set);
    if (!pl) { console.log(`⛔ 番の表が無いか版・組が違う（${fwd(rereadPlanFileOf(root, set))}）＝先に夜に --plan --write`); process.exitCode = 2; return; }
    if (pl.model !== model) { console.log(`⛔ 番の表のモデル（${pl.model}）と送り先のモデル（${model}）が違う＝選び直す`); process.exitCode = 2; return; }
    if (pl.sys !== rereadSysFingerprint()) { console.log(`⛔ 番の表を作った時と読み直しの指示の字が違う（指紋 ${pl.sys} → ${rereadSysFingerprint()}・brain-core の写しか気持ちの項目の段が変わった）＝選び直す`); process.exitCode = 2; return; }
    const cap = rereadCapOf(arg("max-usd"), process.env.EXAM_MAX_USD);
    const done = new Set(readResults(root, set).filter((r) => !r.err).map((r) => r.key));
    mkdirSync(REREAD_DIR(root), { recursive: true });
    const resultsFile = rereadResultsFileOf(root, set);
    const sb = client();
    console.log(`読み直し 回す（#2081 (d)・${GRASP_REREAD_VERSION}）: 組 ${set}・番 ${pl.picks.length}（済み ${done.size}）・送り先 OpenAI ${model}（名札 ${GRASP_REREAD_ACTION}）・上限 $${cap}・印 ${GRASP_REREAD_SRC}`);
    const put = (p: RereadPick, o: Partial<RereadResultRow>) => {
      const row: RereadResultRow = { v: GRASP_REREAD_VERSION, src: GRASP_REREAD_SRC, set, key: p.key, conv8: p.conv8, at: p.at, period: p.period, runAt: new Date().toISOString(), model: null,
        real: p.real, reread: null, skip: null, skipKind: null, err: null, usd: 0, chars: 0, ...o };
      appendFileSync(resultsFile, `${JSON.stringify(row)}\n`);
    };
    let streak = 0;
    for (const p of pl.picks) {
      if (done.has(p.key)) continue;
      // 表の行を読み直す（番の時刻と会話の頭8字・判断の id の頭8字で1行に決める＝会話の全部の id は番の表に書かない）
      const { data: hit, error } = await sb.from("conductor_turn_vectors").select("conversation_id, grasp").eq("writer", "takeuchi").eq("turn_at", p.at).like("conversation_id", `${p.conv8}%`).limit(5);
      const row = error ? null : ((hit ?? []) as Array<{ conversation_id: string; grasp: unknown }>).find((r) => (graspIdOf(r.grasp) ?? "").startsWith(p.gid8)) ?? null;
      if (!row) { skip.no_row = (skip.no_row ?? 0) + 1; put(p, { skip: "no_row" }); continue; }
      const g = await gateOne(sb, row.conversation_id, p.cut);
      if (!g.ok) { skip[g.why] = (skip[g.why] ?? 0) + 1; if (g.kind) kinds[`${g.why}:${g.kind}`] = (kinds[`${g.why}:${g.kind}`] ?? 0) + 1; put(p, { skip: g.why, skipKind: g.kind }); continue; }
      const reserve = rereadReserveUsd(model, g.pr.chars);
      if (plainBudgetStop(spent, reserve, cap)) { stopped = `上限 $${cap} の前で止めた（使った $${spent.toFixed(4)}・次の1回の高め $${reserve.toFixed(4)}）`; break; }
      calls++;
      let text: string | null = null, err: string | null = null, gotModel: string | null = null, usd = 0;
      try {
        const res = await fetch("https://api.anthropic.com/v1/messages", {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-api-key": process.env.ANTHROPIC_API_KEY ?? "", "anthropic-version": "2023-06-01", ...sumoraLlmMarks(GRASP_REREAD_ACTION, YUMA_CONVERSATION_ID) },
          body: JSON.stringify({ model: "claude-haiku-4-5", max_tokens: GRASP_REREAD_MAX_TOKENS, system: g.pr.system, messages: [{ role: "user", content: g.pr.user }] }),
        });
        const d = (await res.json().catch(() => null)) as { model?: unknown; content?: Array<{ type?: string; text?: string }>; usage?: PlainUsage; stop_reason?: string } | null;
        gotModel = typeof d?.model === "string" ? d.model : null;
        if (gotModel && /^gpt-/.test(gotModel)) usd = plainUsdOf(gotModel, d?.usage);
        if (!res.ok) err = `status ${res.status}`;
        else if (!plainModelOk(gotModel, model)) err = `答えのモデルが守りと違う（${gotModel ?? "不明"}）`;
        else {
          text = (d?.content ?? []).filter((b) => b?.type === "text").map((b) => String(b.text ?? "")).join("").trim() || null;
          if (!text) err = d?.stop_reason === "max_tokens" ? "答えが上限で切れて空" : "答えが空";
        }
      } catch (e) { err = `呼べない（${e instanceof Error ? e.message.split("\n")[0].slice(0, 60) : "?"}）`; }
      spent += usd;
      const parsed = text ? parseRereadAnswer(text, { sg: p.real.sg, atMs: Date.parse(p.cut) }) : null;
      if (parsed && !parsed.ok) err = parsed.why;
      put(p, { model: gotModel, reread: parsed && parsed.ok ? parsed.f : null, err, usd: Math.round(usd * 1e6) / 1e6, chars: g.pr.chars }); // 答えの文は残さない（札だけ）
      if (err) errs++;
      if (gotModel && !plainModelOk(gotModel, model)) { stopped = `答えのモデルが守りと違う（${gotModel}）＝回を止めた`; break; }
      streak = err ? streak + 1 : 0;
      if (streak >= 3) { stopped = "3回続けて誤り＝回を止めた"; break; }
    }
    console.log(`  ${rereadSkipLine(skip, kinds)}`);
    console.log(`  呼んだ ${calls}回（誤り ${errs}）・値段の表で $${spent.toFixed(4)}${stopped ? `・${stopped}` : ""}`);
    if (stopped) process.exitCode = 4;
    for (const l of rereadScoreLines(rereadScoreOf(pl, readResults(root, set)))) console.log(`  ${l}`);
  } finally {
    await h.finish();
  }
}

function score(root: string, set: RereadSet): void {
  const pl = readPlan(root, set);
  if (!pl) { console.log(`番の表が無いか版・組が違う（${fwd(rereadPlanFileOf(root, set))}）`); process.exitCode = 2; return; }
  const rows = readResults(root, set);
  if (!rows.length) { console.log(`読み直しの行が無い（${fwd(rereadResultsFileOf(root, set))}）`); process.exitCode = 2; return; }
  const s = rereadScoreOf(pl, rows);
  console.log(`読み直し 数える（#2081 (d)・${GRASP_REREAD_VERSION}・LLM 0・DB 0）: 組 ${set}`);
  for (const l of rereadScoreLines(s)) console.log(`  ${l}`);
  if (flag("write")) {
    writeFileSync(rereadSummaryFileOf(root, set), JSON.stringify({ v: GRASP_REREAD_VERSION, src: GRASP_REREAD_SRC, set, at: new Date().toISOString(), score: s }, null, 1));
    console.log(`  書いた: ${fwd(rereadSummaryFileOf(root, set))}`);
  }
}

async function main(): Promise<void> {
  const set = arg("set");
  if (flag("fill")) { console.log("⛔ 埋める（古い番に当てる）はこの版に無い（統括役 12/30「全部を埋めるのは、確かめの数…を統括役に送り、欄ごとの線を通ってから。」）"); process.exitCode = 3; return; }
  if (!isRereadSet(set)) throw new Error(`--set=check だけ（${set || "空"}）`);
  const root = examCacheRoot();
  if (flag("plan")) return plan(root, set);
  if (flag("run")) return run(root, set);
  if (flag("score")) return score(root, set);
  console.log("--plan [--n=60] [--write]｜--run [--max-usd=1]｜--score [--write] のどれか（--set=check）");
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; });
