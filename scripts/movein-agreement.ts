// scripts/movein-agreement.ts — 入居日の問いで、場面の証拠（R1）・ブレインの最初の答え（R2）・出口（R4）が同じ手を指すかを、分かれ道ごとに数える（台帳 #2168）
//
// 2027-01-02 作業員W1（統括役 01/02 の OK＝01/01 10:22 の書面の案・KB 820275ca）。決まりは scripts/lib/movein-agreement.ts（純関数・試験 scripts/lib/__tests__/movein-agreement.test.ts）。
//   ① 試験の結果（既定・LLM 0・DB 0）: <作業ツリー>/scripts/brain-exam/results/*.jsonl の場面 S2_move_in の答案を、印 movein_doc_route の期待の手と並べる
//      npx tsx scripts/movein-agreement.ts [--days=14] [--dirs=<results の場所,…>] [--label=<回の名の一部（正規表現）>] [--json]
//   ② 本番（--prod・DB を読む・LLM 0）: brain_decision_logs の場面 S2_move_in の番を全部の記録で1回読み、外す番を外して竹内さんの番から並べる
//      npx tsx --env-file=.env.local scripts/movein-agreement.ts --prod [--out=<json>]
//      9〜22時は回さない（全部の記録を読む・決まり「営業時間は DB の全件読みをしない」）。書く json は会話の頭8字・判断の頭8字・時刻・手の鍵だけ（本文は出さない）
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { moveInAgreementOf, moveInAgreementLines, rowFromExamResult, examRowKey, handOfSceneEvidence, handOfProdExit, staffHandOf, prodTurnLines, prodExcludeReason, prodOrder, prodDedupe, MOVEIN_EXAM_IDS, type MoveInRow, type ProdTurn } from "./lib/movein-agreement";

const argv = process.argv.slice(2);
const val = (k: string, d = "") => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const has = (k: string) => argv.includes(`--${k}`);
const WT = "C:/Users/竹内 悠馬/sumora-ai-ui/.claude/worktrees";

function examMode(): void {
  const days = Number(val("days", "14"));
  const dirs = val("dirs", `${WT}/exam-night/scripts/brain-exam/results,${WT}/brain-exam-main/scripts/brain-exam/results`).split(",").filter(Boolean);
  const label = val("label") ? new RegExp(val("label")) : null;
  const since = Date.now() - days * 86_400_000;
  const seen = new Set<string>();
  const rows: MoveInRow[] = [];
  let files = 0;
  for (const d of dirs) {
    let fl: string[] = [];
    try { fl = readdirSync(d).filter((f) => f.endsWith(".jsonl") && !f.includes("base-merged")); } catch { continue; }
    for (const f of fl) {
      const p = join(d, f);
      try { if (statSync(p).mtimeMs < since) continue; } catch { continue; }
      let any = false;
      for (const line of readFileSync(p, "utf8").split("\n")) {
        if (!line.includes("S2_move_in")) continue;
        let r: Record<string, unknown>;
        try { r = JSON.parse(line) as Record<string, unknown>; } catch { continue; }
        if (label && !label.test(String(r.label ?? ""))) continue;
        const k = examRowKey(r);
        if (seen.has(k)) continue;
        const row = rowFromExamResult(r);
        if (!row) continue;
        seen.add(k); rows.push(row); any = true;
      }
      if (any) files++;
    }
  }
  const a = moveInAgreementOf(rows);
  if (has("json")) { console.log(JSON.stringify({ days, files, ...a }, null, 1)); return; }
  for (const l of moveInAgreementLines(a, { heading: `[入居日の読み手の一致]（台帳 #2168 ①・LLM 0・DB 0・直近 ${days} 日・結果 ${files} 本・答案 ${a.total}${label ? `・回 /${label.source}/` : ""}）` })) console.log(l);
}

async function prodMode(): Promise<void> {
  const h = new Date(Date.now() + 9 * 3600_000).getUTCHours();
  if (h >= 9 && h < 22 && !has("day-ok")) { console.log("9〜22時は回さない（全部の記録を読む）。夜に回す（どうしても要る時は --day-ok）"); process.exitCode = 1; return; }
  const { createClient } = await import("@supabase/supabase-js");
  const { isTestConversation } = await import("../app/lib/test-conversations");
  const { loadTurnApplicationRecords } = await import("../app/lib/turn-application-gate-server");
  const { turnApplicationReason } = await import("../app/lib/turn-application-gate");
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", (process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) ?? "");
  // 判断の記録は 2026-09 から 7,000行ほど（全部で1回）。場面の証拠は文字の列（JSON）なので字で絞る
  const { fetchAllRowsResult } = await import("./lib/fetch-all-rows");
  const { data, error } = await fetchAllRowsResult((a, b) => sb.from("brain_decision_logs")
    .select("id, conversation_id, created_at, scene_evidence, suggested_reply_mode, suggested_action, suggested_check_pattern, decision_source, actual_aix_type, actual_check_pattern")
    .like("scene_evidence", "%S2_move_in%").order("created_at", { ascending: true }).order("id", { ascending: true }).range(a, b), { max: 20_000, label: "brain_decision_logs" });
  if (error) throw new Error(`brain_decision_logs: ${error.message}`);
  type L = { id: string; conversation_id: string; created_at: string; scene_evidence: string | null; suggested_reply_mode: string | null; suggested_action: string | null; suggested_check_pattern: string | null; decision_source: string | null; actual_aix_type: string | null; actual_check_pattern: string | null };
  const logs = (data ?? []) as L[];
  const spec = JSON.parse(readFileSync(join(__dirname, "brain-exam", "spec.json"), "utf8")) as Array<{ id: string; conv?: string; at?: string }>;
  const near = (conv: string, at: string, p: { conv?: string; at?: string }) => !!p.conv && !!p.at && p.conv === conv && Math.abs(Date.parse(p.at) - Date.parse(at)) <= 2 * 3600_000;
  const gateCache = new Map<string, Awaited<ReturnType<typeof loadTurnApplicationRecords>>>();
  const turns: ProdTurn[] = [];
  for (const r of logs) {
    let se: unknown = null;
    try { se = r.scene_evidence ? JSON.parse(r.scene_evidence) : null; } catch { se = null; }
    if (!se || (se as { scene?: string }).scene !== "S2_move_in") continue;
    // 番＝その判断の前の最後のお客様の通（exam-problem-candidates と同じ）・書き手＝その番の後 48時間の内、次のお客様の通までのこちらの通
    //   （入居日は管理会社に確かめてから翌日に返す番が多い＝2時間では書き手が見えない番が 6/9 あった・2027-01-02 の実測）
    const { data: lc } = await sb.from("messages").select("created_at").eq("conversation_id", r.conversation_id).eq("sender", "customer").lte("created_at", r.created_at).order("created_at", { ascending: false }).limit(1);
    const turnAt = (lc?.[0] as { created_at?: string } | undefined)?.created_at ?? r.created_at;
    const { data: nx } = await sb.from("messages").select("sender, staff_writer, created_at").eq("conversation_id", r.conversation_id).gt("created_at", turnAt).lt("created_at", new Date(Date.parse(turnAt) + 48 * 3600_000).toISOString()).order("created_at", { ascending: true }).limit(80);
    const seq = (nx ?? []) as Array<{ sender: string; staff_writer: string | null }>;
    let e = 0; while (e < seq.length && seq[e].sender !== "customer") e++;
    const writers = [...new Set(seq.slice(0, e).map((m) => m.staff_writer).filter((x): x is string => !!x))];
    const { count: ours } = await sb.from("messages").select("id", { count: "exact", head: true }).eq("conversation_id", r.conversation_id).neq("sender", "customer").lt("created_at", turnAt);
    if (!gateCache.has(r.conversation_id)) gateCache.set(r.conversation_id, await loadTurnApplicationRecords(sb as never, r.conversation_id));
    const exam = spec.find((p) => MOVEIN_EXAM_IDS.includes(p.id) && near(r.conversation_id, turnAt, p));
    const other = spec.find((p) => !MOVEIN_EXAM_IDS.includes(p.id) && near(r.conversation_id, turnAt, p));
    turns.push({
      decision8: r.id.slice(0, 8), conv8: r.conversation_id.slice(0, 8), turnAt,
      writers, first: (ours ?? 0) === 0, test: isTestConversation(r.conversation_id),
      gate: turnApplicationReason(gateCache.get(r.conversation_id), turnAt), examId: exam?.id ?? null, specId: other?.id ?? null,
      r1: handOfSceneEvidence(se), exit: handOfProdExit(r), staff: staffHandOf(r.actual_aix_type, r.actual_check_pattern),
      decisionAt: r.created_at, // 2027-01-02 W1: 番から離れすぎた判断を外す（PROD_TURN_GAP_MAX_MIN）
    });
  }
  for (const l of prodTurnLines(turns)) console.log(l);
  const out = val("out");
  if (out) {
    const uniq = prodDedupe(turns);
    const kept = prodOrder(uniq.filter((t) => !prodExcludeReason(t)));
    writeFileSync(out, JSON.stringify({ builtAt: new Date().toISOString(), decisions: turns.length, all: uniq.length, kept: kept.length,
      excluded: uniq.filter((t) => prodExcludeReason(t)).map((t) => ({ decision8: t.decision8, conv8: t.conv8, day: t.turnAt.slice(0, 10), why: prodExcludeReason(t) })),
      turns: kept, how: "昼に会話を読んで正解（今の決めの表 MOVEIN_CASE_ROUTE の道・資料は写しの資料から）を決めてから brain-exam-add で足す（申込の書類の手前で切る門はそこでもう一度通る）" }, null, 1));
    console.log(`書いた: ${out}`);
  }
}

(has("prod") ? prodMode() : Promise.resolve(examMode())).catch((e) => { console.error(e); process.exitCode = 1; });
