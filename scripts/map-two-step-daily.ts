// scripts/map-two-step-daily.ts — #2068 地図の2段の一手（判断書の sg.mt）の後の2段目の AIX の朝の数え（LLM 0・本文なし・数と駅の id と AIX の鍵だけ）
//
// 2026-12-31 作業員W2（台帳 #2068・統括役 12/29 13:38「新しい物差しを別に作らず、地図の2段の一手で分けた行を足す」・12/31 の答え (a)「map:promise:kept_true:two_step・
//   scope takeuchi と all・根は動かさない・線は n が 20 を超えてから値を読む」）。数え方は scripts/lib/map-two-step.ts（純関数・試験 scripts/lib/__tests__/map-two-step.test.ts）。
// 使い方（npx tsx --env-file=.env.local の後ろ）:
//   scripts/map-two-step-daily.ts [--write]
//     既定は数えて <exam-cache>/map-two-step/summary.json と <JST の日>.json に書くだけ（DB には書かない）。
//     --write の時だけ quality_daily に map:promise:kept_true:two_step（scope takeuchi・all の2行）を書く（day・metric・scope で上書き・消さない）。
//     書く前に scope の CHECK（quality_daily_scope_chk と同じ名簿 scripts/lib/quality-daily-scope.ts）と照らし、合わない時は投げる。
//   夜だけ（JST 22〜9時・朝の鎖 exam-night-jobs の nightResultsMorningSteps で回す）。
//   読むのは（本文の欄は読まない）:
//     ① 見張りの番 line_watch_turns（TWO_STEP_FROM の1日前から・判定のある番・判断の id のある番・YUMA を除く＝loadDecisionHandDay と同じ選び方）の
//        お客様の通の時刻・判断の id・書き手・最初の一手の種類・最初の文の時刻・押した AIX（鍵と時刻だけ使う）
//     ② その会話の後の番（判定の有る無しによらず・お客様の通の時刻・押した AIX・判断の id）
//     ③ ①②の判断の id の判断書（created_at・cdv の sg.mt と n だけ・100件ずつ）
import { createClient } from "@supabase/supabase-js";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { examCacheRoot } from "./lib/llm-cassette";
import { fetchAllRows } from "./lib/fetch-all-rows";
import { writeHourOk } from "./lib/auto-forecast";
import { qualityDailyRowProblems } from "./lib/quality-daily-scope";
import { YUMA_CONVERSATION_ID } from "../app/lib/test-conversations";
import { TWO_STEP_FROM, twoStepAggOf, twoStepLineOf, twoStepRowsOf, jstDayOf, type TwoStepAix, type TwoStepTurn } from "./lib/map-two-step";

const WRITE = process.argv.includes("--write");

type WatchRow = { conversation_id: string; customer_turn_at: string; decision_id: string | null; writer: string | null; fm_kind: string | null; t0: string | null; staff_aix: unknown };
/** 2026-12-31 統括役（tsc-bundle-1231a）: ② の後の番の読みは4列だけ取る＝その4列の型（WatchRow のまま受けると writer・fm_kind・t0 が無い型の食い違い・後で使うのも4列だけ） */
type LaterRow = Pick<WatchRow, "conversation_id" | "customer_turn_at" | "decision_id" | "staff_aix">;
type DecisionRow = { id: string; created_at: string; mt: string | null; node: string | null };

/** 押した AIX から鍵と時刻だけ取る（ほかの欄は持たない） */
function aixOf(x: unknown): TwoStepAix[] {
  if (!Array.isArray(x)) return [];
  return x.filter((p): p is Record<string, unknown> => !!p && typeof p === "object")
    .map((p) => ({ aixType: typeof p.aix_type === "string" ? p.aix_type : null, at: typeof p.at === "string" ? p.at : null }));
}
const firstMoveOf = (k: string | null): TwoStepTurn["firstMove"] => (k === "text" ? "reply" : k === "aix" ? "aix" : k === "none" ? "none" : null);

async function main() {
  const nowMs = Date.now();
  if (!writeHourOk(nowMs)) { console.log("夜だけ（JST 22〜9時・朝の鎖で回す）"); process.exit(1); }
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  if (!url || !key) throw new Error("NEXT_PUBLIC_SUPABASE_URL と SUPABASE_SERVICE_ROLE_KEY が要る（--env-file=.env.local）");
  const sb = createClient(url, key, { auth: { persistSession: false } });
  const day = jstDayOf(new Date(nowMs).toISOString());
  const yesterday = jstDayOf(new Date(nowMs - 86_400_000).toISOString());
  const since = new Date(Date.parse(TWO_STEP_FROM) - 86_400_000).toISOString();

  // ① 数える候補の番（判定のある番・判断の id のある番）
  const cand = (await fetchAllRows<WatchRow>((a, b) =>
    sb.from("line_watch_turns").select("conversation_id, customer_turn_at, decision_id, writer:verdict_detail->>staff_writer, fm_kind:verdict_detail->first_move->>kind, t0:staff_texts->0->>at, staff_aix")
      .gte("customer_turn_at", since).not("verdict", "is", null).neq("verdict", "na").not("decision_id", "is", null)
      .order("customer_turn_at", { ascending: true }).range(a, b), { label: "line_watch_turns（候補）" }))
    .filter((r) => r.conversation_id !== YUMA_CONVERSATION_ID && !!r.decision_id);
  // ② 候補の会話の後の番（判定の有る無しによらず）
  const convs = [...new Set(cand.map((r) => r.conversation_id))];
  const laterRows: LaterRow[] = [];
  for (let i = 0; i < convs.length; i += 50) {
    const part = await fetchAllRows<LaterRow>((a, b) =>
      sb.from("line_watch_turns").select("conversation_id, customer_turn_at, decision_id, staff_aix")
        .in("conversation_id", convs.slice(i, i + 50)).gte("customer_turn_at", since)
        .order("customer_turn_at", { ascending: true }).range(a, b), { label: "line_watch_turns（後の番）" });
    laterRows.push(...part);
  }
  // ③ 判断書（created_at・sg.mt・駅だけ）
  const ids = [...new Set([...cand, ...laterRows].map((r) => r.decision_id).filter((x): x is string => !!x))];
  const dec = new Map<string, DecisionRow>();
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error } = await sb.from("brain_decision_logs").select("id, created_at, mt:digest->cdv->sg->>mt, node:digest->cdv->>n").in("id", ids.slice(i, i + 100)).limit(100);
    if (error) throw new Error(`brain_decision_logs: ${error.message}`);
    for (const d of (data ?? []) as DecisionRow[]) dec.set(String(d.id), d);
  }
  const laterBy = new Map<string, LaterRow[]>();
  for (const r of laterRows) laterBy.set(r.conversation_id, [...(laterBy.get(r.conversation_id) ?? []), r]);
  const turns: TwoStepTurn[] = cand.map((r) => {
    const d = dec.get(String(r.decision_id)) ?? null;
    const at = Date.parse(r.customer_turn_at);
    return {
      turnAt: r.customer_turn_at, decisionAt: d?.created_at ?? null, writer: r.writer ?? null, firstMove: firstMoveOf(r.fm_kind ?? null),
      replyAt: r.t0 ?? null, aix: aixOf(r.staff_aix), mt: d?.mt ?? null, node: d?.node ?? null,
      later: (laterBy.get(r.conversation_id) ?? []).filter((x) => Date.parse(x.customer_turn_at) > at)
        .map((x) => ({ turnAt: x.customer_turn_at, aix: aixOf(x.staff_aix), node: x.decision_id ? dec.get(String(x.decision_id))?.node ?? null : null })),
    };
  });
  const all = twoStepAggOf(turns, nowMs, "all"), tk = twoStepAggOf(turns, nowMs, "takeuchi");
  const yAgg = twoStepAggOf(turns.filter((t) => jstDayOf(t.turnAt) === yesterday), nowMs, "all");
  const line = twoStepLineOf(all, tk, { day: yesterday, agg: yAgg });
  console.log(line);

  const dir = join(examCacheRoot(), "map-two-step");
  mkdirSync(dir, { recursive: true });
  const out = { at: new Date(nowMs).toISOString(), day, yesterday, from: TWO_STEP_FROM, candidates: cand.length, later_rows: laterRows.length, decisions: dec.size, line, all, takeuchi: tk, yesterday_all: yAgg };
  writeFileSync(join(dir, `${day}.json`), JSON.stringify(out, null, 1));
  writeFileSync(join(dir, "summary.json"), JSON.stringify(out, null, 1));
  console.log(`書いた: ${join(dir, "summary.json")}`);

  if (!WRITE) { console.log("quality_daily には書いていない（--write で map:promise:kept_true:two_step を書く）"); return; }
  const q = twoStepRowsOf(turns, nowMs, day, yesterday);
  // 書く前の照らし（DB の CHECK quality_daily_scope_chk と同じ名簿・同じ鍵の2行）
  const bad = qualityDailyRowProblems(q);
  if (bad.badScope.length || bad.dupKeys.length) throw new Error(`quality_daily の行が CHECK に合わない: ${JSON.stringify(bad)}`);
  const { error } = await sb.from("quality_daily").upsert(q, { onConflict: "day,metric,scope" });
  if (error) throw new Error(`quality_daily: ${error.message}`);
  console.log(`quality_daily に書いた: ${q.length}行（${day}・map:promise:kept_true:two_step の takeuchi と all）`);
}

main().catch((e) => { console.error(e instanceof Error ? e.message : String(e)); process.exit(1); });
