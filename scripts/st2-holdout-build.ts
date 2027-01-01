// scripts/st2-holdout-build.ts — 第2の竹内の当たりを測る「取っておいた竹内さんの番」を作る（台帳 #1639 ②・LLM 0・DB は読むだけ・書くのは exam-cache のファイルだけ）
//   2027-01-01 作業員W2（統括役 01/01 1時台 ア・1時55分 #2002 ② の形）。決まり（形・前提・入れ物・例外）は scripts/lib/st2-holdout.ts の頭の注。
//   読む物: 試験の spec.json（問題の会話と時刻だけ）・conductor_turn_vectors（下の VEC_COLS だけ＝状況の文・的の文は読まない）・送信の通の時刻・お客様の最後の通と次の通の時刻・
//     窓の中の AIX の押しの種類・buildProblem（試験と同じ作り: 申込の門・申込の書類の手前で切る・伏せる・条件と台帳をその番の時点に巻き戻す）・伏せの確かめの表示名（出さない）。
//     buildProblem は当時のブレインの記録と竹内さんの文も読むが、軽い形には入れない（prodBrain・staffText は捨てる・正解の符号だけ残す）。
//   外す: 伏せた後に個人の値が残る問題（realmiss と同じ problemPiiLeft・名前も見る）。
//   審査の事情の網に当たる問題は、作る所では外さない＝数えるだけ（統括役 01/01 3時台の答え イ・#2097・KB 7149d0c6・置き場の版 @2）。
//     DeepSeek 行きは送る時の関所（scripts/lib/st2-send-gate.ts・共通の口 st2-llm.st2Send）で外す。見込みの数を送り先ごとに出して置き場の gate に書く
//   本線だけ（2027-01-01 統括役 03:0x・scripts/lib/turn-row-kind.ts の分け）: 近さの表の A3 の行（追客・ほかの後・型の読めない行）は、
//     候補にも試験の問題のマスの当てにも使わない。数だけ出す（1行目の後ろと置き場の counts.a3）
//   出す: 数と場面・マスの名前だけ（会話の文・名前・会話 id は出さない）。--write の時だけ <exam-cache>/st2-holdout/holdout.json（伏せた問題・試験には足さない）
//   夜だけ（JST 22時〜6時と 7:30〜9時＝朝の回 06:00〜07:30 と昼の重い読みの決まりを避ける）。空きのメモリ 1,000MB 以上の時に流す（人が確かめる）
// 実行: npx tsx --env-file=.env.local scripts/st2-holdout-build.ts [--dry] [--max=N --out=<file>] [--conc=2] [--spec=scripts/brain-exam/spec.json] [--write]
//   --dry は候補を数えるだけ（近さの表と spec.json だけ読む・問題は作らない）。--max の試しは --out と一緒（本の置き場を上書きしない）
import { createClient } from "@supabase/supabase-js";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fetchAllRows } from "./lib/fetch-all-rows";
import { examCacheRoot } from "./lib/llm-cassette";
import { isTestConversation } from "../app/lib/test-conversations";
import { a3CountsOf, a3NoteOf, a3TotalOf, splitTurnRows, TURN_ROW_SELECT, withoutTurn } from "./lib/turn-row-kind";
import { maskPII } from "../app/lib/pii-mask";
import {
  HOLDOUT_DROP, HOLDOUT_SKIP, ST2_HOLDOUT_DIR, ST2_HOLDOUT_FILE, ST2_HOLDOUT_NEAR_MS, ST2_HOLDOUT_SINCE, ST2_HOLDOUT_VERSION,
  examCellsOf, examIndexOf, firstPartMatchesRoute, goldCodesOf, holdoutGateLine, holdoutGateOf, holdoutCandidatesOf, holdoutCellCounts, holdoutCountLine, holdoutSceneCounts, holdoutWindowOf, inThin16, nearExamOf, slimHoldoutProblem,
  type ExamTurnLite, type HoldoutCand, type HoldoutFile, type HoldoutProblem, type HoldoutVecRow,
} from "./lib/st2-holdout";
import type { St2Problem } from "./lib/st2-move-predict";

const argv = process.argv.slice(2);
const arg = (k: string) => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const has = (k: string) => argv.includes(`--${k}`);
/** 近さの表から読む欄（状況の文 situation・situation_v2 と的の文 focus は読まない） */
const VEC_COLS = "source_key, conversation_id, scene, turn_at, writer, actual, route_node, route_substate";
/** 続けて読めない回がこの数になったら止める（DB の止まり） */
const STOP_AFTER_ERRORS = 5;
const iso = (s: string) => new Date(Date.parse(s)).toISOString(); // messages の時刻はミリ秒まで（01/01 に DB で確かめた: 直近20日の 2,687通でミリ秒より細かい物 0）

/** 流してよい時刻か（JST 22時〜6時・7:30〜9時） */
function nightOk(now: Date): { ok: boolean; hm: string } {
  const j = new Date(now.getTime() + 9 * 3600_000);
  const h = j.getUTCHours(), m = j.getUTCMinutes();
  return { ok: h >= 22 || h < 6 || (h === 7 && m >= 30) || h === 8, hm: `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}` };
}
const tally = (xs: ReadonlyArray<string>): Record<string, number> => { const m: Record<string, number> = {}; for (const x of xs) m[x] = (m[x] ?? 0) + 1; return m; };
const line = (m: Record<string, number>) => Object.entries(m).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join("・") || "なし";
async function pool<T, R>(items: ReadonlyArray<T>, n: number, fn: (x: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { for (;;) { const i = next++; if (i >= items.length) return; out[i] = await fn(items[i], i); } }));
  return out;
}

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("NEXT_PUBLIC_SUPABASE_URL と SUPABASE_SERVICE_ROLE_KEY が要る（--env-file=.env.local）");
  const nt = nightOk(new Date());
  if (!nt.ok) { console.error(`夜だけ（JST 22時〜6時・7:30〜9時）・今 ${nt.hm}`); process.exitCode = 2; return; }
  const dry = has("dry"), write = has("write");
  const max = Math.max(0, Number(arg("max") ?? 0) || 0);
  const conc = Math.max(1, Math.min(3, Number(arg("conc") ?? 2) || 2));
  const outArg = arg("out");
  if (max && write && !outArg) throw new Error("--max の試しは --out=<file> と一緒に（本の置き場を上書きしない）");
  const specPath = arg("spec") ?? join("scripts", "brain-exam", "spec.json");
  if (!existsSync(specPath)) throw new Error(`試験の spec.json が無い: ${specPath}`);
  const exam: ExamTurnLite[] = (JSON.parse(readFileSync(specPath, "utf8")) as Array<{ id?: unknown; conv?: unknown; at?: unknown }>)
    .map((s) => ({ id: String(s.id ?? ""), conv: String(s.conv ?? ""), at: String(s.at ?? "") })).filter((s) => !!s.id && !!s.conv && !!s.at);

  const sb = createClient(url, key, { auth: { persistSession: false } });
  // 2027-01-01 W2（統括役 01/01 03:0x「ほかの読み手と同じ形にしてください。TURN_ROW_SELECT を select に足し、splitTurnRows(rows, (r) => r.turn) の main だけを使います（A3 は数だけ出力に出す）」）:
  //   A3 の行（追客・ほかの後＝本線の外）が混ざると取っておく番の選びが変わる＝本線の行だけを使う（試験の問題のマスの当ても本線の行で）
  const read = await fetchAllRows<HoldoutVecRow & { turn?: unknown }>((a, b) => sb.from("conductor_turn_vectors").select(`${VEC_COLS}, ${TURN_ROW_SELECT}`).eq("writer", "takeuchi").order("source_key").range(a, b) as never, { label: "conductor_turn_vectors" });
  const vecSplit = splitTurnRows(read, (r) => r.turn);
  const a3 = a3CountsOf(vecSplit);
  const rows: HoldoutVecRow[] = vecSplit.main.map(withoutTurn);
  const { cands, dropped } = holdoutCandidatesOf(rows, exam, { isTest: isTestConversation });
  const strictN = cands.filter((c) => c.strict).length;
  console.log(`取っておく番（#1639 ②・${ST2_HOLDOUT_VERSION}・LLM 0）: 試験の問題 ${exam.length}（会話 ${examIndexOf(exam).size}）・近さの表の竹内さんの行 ${rows.length}${a3NoteOf(a3)}`);
  console.log(`  候補 ${cands.length}（会話ごと別 ${strictN}・試験の会話の中 ${cands.length - strictN}・薄い16マス ${cands.filter((c) => inThin16(c.cell)).length}）・外した ${line(dropped)}`);
  const byScene = tally(cands.map((c) => `${c.vecScene}${c.strict ? "（会話ごと別）" : ""}`));
  console.log(`  候補の場面（近さの表の場面）: ${line(byScene)}`);
  if (dry) return;

  // 送信の通の時刻（候補と、試験の問題のマスの当て＝examCellsOf に使う）
  const sendIds = [...new Set(rows.map((r) => String(r.source_key ?? "")).filter((k) => k.startsWith("msg:") && k.length > 4).map((k) => k.slice(4)))];
  const sends = new Map<string, { conv: string; at: string }>();
  for (let i = 0; i < sendIds.length; i += 100) {
    const { data, error } = await sb.from("messages").select("id, conversation_id, created_at").in("id", sendIds.slice(i, i + 100));
    if (error) throw new Error(`messages: ${error.message}`);
    for (const m of (data ?? []) as Array<{ id: string; conversation_id: string; created_at: string }>) sends.set(m.id, { conv: m.conversation_id, at: m.created_at });
  }
  const examCells = examCellsOf(exam, rows.map((r) => ({ ...r, sendAt: sends.get(String(r.source_key ?? "").slice(4))?.at ?? null })));

  const { buildProblem } = await import("./brain-exam-add"); // 台本の入口（require.main）は走らない＝問題を作る部品だけ
  const { problemPiiLeft } = await import("./lib/realmiss-table");
  // 審査の事情は作る所では外さない（@2・下の「送る時の関所で外れる見込み」で数えるだけ）
  const idx = examIndexOf(exam);
  let errors = 0;

  async function buildOne(c: HoldoutCand): Promise<HoldoutProblem | string> {
    const s = sends.get(c.sendId);
    if (!s) return HOLDOUT_SKIP.noSend;
    if (s.conv !== c.conv) return HOLDOUT_SKIP.convMismatch;
    const sendIso = iso(s.at);
    const cu = await sb.from("messages").select("created_at").eq("conversation_id", c.conv).eq("sender", "customer").lt("created_at", sendIso).order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (cu.error) throw new Error(cu.error.message);
    const custRaw = (cu.data as { created_at: string } | null)?.created_at ?? null;
    if (!custRaw) return HOLDOUT_SKIP.noCustomer;
    const custIso = iso(custRaw);
    if (nearExamOf(idx, c.conv, Date.parse(custIso), ST2_HOLDOUT_NEAR_MS)) return HOLDOUT_DROP.nearExam;
    const bw = await sb.from("messages").select("id").eq("conversation_id", c.conv).neq("sender", "customer").gt("created_at", custIso).lt("created_at", sendIso).limit(1);
    if (bw.error) throw new Error(bw.error.message);
    if ((bw.data ?? []).length) return HOLDOUT_SKIP.staffBetween;
    const nx = await sb.from("messages").select("created_at").eq("conversation_id", c.conv).eq("sender", "customer").gt("created_at", sendIso).order("created_at", { ascending: true }).limit(1).maybeSingle();
    if (nx.error) throw new Error(nx.error.message);
    const win = holdoutWindowOf(custIso, sendIso, (nx.data as { created_at: string } | null)?.created_at ?? null);
    if (!win) return HOLDOUT_SKIP.noCustomer;
    const al = await sb.from("aix_usage_logs").select("aix_type").eq("conversation_id", c.conv).gte("created_at", win.from).lte("created_at", win.to).order("created_at").limit(20);
    if (al.error) throw new Error(al.error.message);
    const b = await buildProblem({ id: `h-${c.sendId}`, type: "st2-holdout", source: "st2-holdout", conv: c.conv, at: custIso, accept: [], why: "取っておいた竹内さんの番（#1639 ②・試験に足さない）" } as never, { goldAt: sendIso }); // 2027-01-02 W2（#2254）: 正解＝竹内さんの送信（間のこちらの通は上で外している＝ずれの関所は同じ定義で見るだけ・既定 off）
    if (typeof b === "string") return b.startsWith("申込の門") ? "申込の門" : b.slice(0, 24);
    // 審査の事情はここでは外さない（統括役 01/01 3時台 イ）＝DeepSeek 行きは送る時の関所で外す
    const cv = await sb.from("conversations").select("customer_name").eq("id", c.conv).maybeSingle(); // 伏せの確かめだけ（出さない）
    const raw = String((cv.data as { customer_name?: string | null } | null)?.customer_name ?? "");
    if (problemPiiLeft(b as never, [raw, ...raw.split(/[\s　]+/)])) return HOLDOUT_SKIP.pii;
    const staffText = String((b as { staffText?: unknown }).staffText ?? "");
    if (!firstPartMatchesRoute(c.route, staffText)) return staffText.trim() ? HOLDOUT_SKIP.firstPart : HOLDOUT_SKIP.noGold;
    const gold = goldCodesOf(c, staffText, ((al.data ?? []) as Array<{ aix_type: string | null }>).map((r) => r.aix_type));
    if (!gold.codes.length) return HOLDOUT_SKIP.noGold;
    return slimHoldoutProblem(b as St2Problem, c, gold, sendIso);
  }

  const todo = max ? cands.slice(0, max) : cands;
  const t0 = Date.now();
  let done = 0;
  const results = await pool(todo, conc, async (c) => {
    if (errors >= STOP_AFTER_ERRORS) return "止めた（読みの誤りが続いた）";
    try {
      const r = await buildOne(c);
      errors = 0;
      return r;
    } catch {
      errors++;
      return "読みの誤り";
    } finally {
      if (++done % 200 === 0) console.log(`  …${done}/${todo.length}（${Math.round((Date.now() - t0) / 1000)}秒）`);
    }
  });
  if (errors >= STOP_AFTER_ERRORS) { console.error(`読みの誤りが ${STOP_AFTER_ERRORS} 回続いた → 止めた（書かない）`); process.exitCode = 1; return; }
  const built = results.filter((r): r is HoldoutProblem => typeof r !== "string");
  const skipped = tally(results.filter((r): r is string => typeof r === "string"));
  const thin = built.filter((p) => p.holdout.thin16);
  // 2027-01-01 W2（統括役 01/01 3時台 イ「作る所では数えるだけにして、DeepSeek 行きは送る時の関所で外してください」）:
  //   送る時と同じ関所・同じ伏せ（台本 st2-move-predict の mask と同じ）で、外れる見込みを送り先ごとに数える（作る所では外さない）
  const gateMask = (s: string) => maskPII(s, [], { keepDates: true });
  const gate = holdoutGateOf(built, gateMask);
  console.log(`  作れた ${built.length}/${todo.length}（会話ごと別 ${built.filter((p) => p.holdout.strict).length}・薄い16マス ${thin.length}・返信の番に AIX も混ざった ${built.filter((p) => p.holdout.burstAix).length}・${Math.round((Date.now() - t0) / 1000)}秒）・作れなかった ${line(skipped)}`);
  console.log(`  ${holdoutGateLine(gate)}`);
  console.log("  場面ごと（試験の sub の頭）:");
  for (const c of holdoutSceneCounts(built)) console.log(`  ${holdoutCountLine(c)}`);
  console.log("  薄い16マス（#2002 ②）:");
  for (const c of holdoutCellCounts(thin)) console.log(`  ${holdoutCountLine(c)}`);
  const ec = Object.values(examCells);
  console.log(`  試験の問題で近さの表の行に当たった ${ec.length}（マスあり ${ec.filter((x) => !!x.cell).length}・薄い16マス ${ec.filter((x) => inThin16(x.cell)).length}）`);
  if (!write) { console.log("  （数えるだけ・書く時は --write）"); return; }
  if (!built.length) { console.log("  作れた問題が0＝書かない"); return; }
  const out = outArg ?? join(examCacheRoot(), ST2_HOLDOUT_DIR, ST2_HOLDOUT_FILE);
  mkdirSync(dirname(out), { recursive: true });
  const file: HoldoutFile = {
    version: ST2_HOLDOUT_VERSION, builtAt: new Date().toISOString(), since: ST2_HOLDOUT_SINCE, nearMs: ST2_HOLDOUT_NEAR_MS,
    counts: { vecRows: rows.length, cands: cands.length, built: built.length, strict: built.filter((p) => p.holdout.strict).length, thin16: thin.length, ...(a3TotalOf(a3) ? { a3 } : {}) },
    dropped, skipped, gate, examCells, problems: built,
  };
  writeFileSync(out, JSON.stringify(file));
  console.log(`  書いた: ${outArg ? out : `<exam-cache>/${ST2_HOLDOUT_DIR}/${ST2_HOLDOUT_FILE}`}（伏せた問題 ${built.length}・試験には足さない）`);
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; });
