// scripts/audit-next-line-ready.ts — 「次に来やすい通の種類の上位2つ」（判断の後の記録 digest.nl）の備えが当たったかを数える（2026-11-27 作業員A）
//   予想の当て物ではなく備えの当たり: 判断の番の後、48時間の内にお客様の次の通が来た番で、その通の種類（classifyCustomerBurst・#804 と同じ）が digest.nl の2つに入ったか。
//   48時間に来なければ「返事なし」として数える（#804 の表と同じ）。物差し: どの場面でも同じ2つ（NEXT_LINE_BASE）を言った時の当たり＝場面で分けた値打ちがあるか。
//   読むのは brain_decision_logs（digest.nl のある行）と、その会話の番の後のお客様の通だけ（軽い読み）。書かない・LLM なし。
//   実行: npx tsx --env-file=.env.local scripts/audit-next-line-ready.ts [--days=14] [--write]
// 2026-12-26 03時台 作業員W2（台帳 #1761「次の予想が当たったかを毎朝数える」の前の数え方の穴）:
//   ① digest.nl を「・」で割っていた＝名前に「・」を含む種類（お礼・了承・止まる・検討・内覧・申込へ進む）が割れて当たりに数えられなかった
//      → scripts/lib/next-line-labels.ts の nextLineLabelsOf で名前の一覧から読む（物差しの NEXT_LINE_BASE は配列なので元から正しかった）。
//   ② 同じ番の判断の記録が何回もある（回し直し・14日で 437行／360番）＝番ごとに新しい1行だけ数える・テストの会話は外す（数は出力に並べる）。
//   ③ --write の時だけ quality_daily に1行（next_line:ready_<窓>・value＝備えの当たり %・detail に物差しと種類ごと）。毎朝の鎖に入れるかは統括役。
import { createClient } from "@supabase/supabase-js";
import { classifyCustomerBurst, REACTION_JA } from "../app/lib/customer-reaction-predict";
import { NEXT_LINE_BASE } from "../app/lib/after-decision-records";
import { isTestConversation } from "../app/lib/test-conversations";
import { nextLineLabelsOf } from "./lib/next-line-labels";

const DAYS = Number(process.argv.find((a) => a.startsWith("--days="))?.slice(7) ?? "14");
const WRITE = process.argv.includes("--write");
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "", { auth: { persistSession: false } });

async function main() {
  const since = new Date(Date.now() - DAYS * 864e5).toISOString();
  const { data, error } = await sb.from("brain_decision_logs").select("conversation_id, analyzed_msg_ts, created_at, digest").gte("created_at", since).not("digest->>nl", "is", null).order("created_at", { ascending: false }).limit(2000);
  if (error) throw error;
  const all = (data ?? []) as Array<{ conversation_id: string; analyzed_msg_ts: string | null; created_at: string; digest: { nl?: unknown } | null }>;
  // ② 番（会話＋判断した通の時刻）ごとに新しい1行だけ・テストの会話は外す
  const seen = new Set<string>();
  let dup = 0, test = 0;
  const latest = all.filter((r) => {
    if (isTestConversation(r.conversation_id)) { test++; return false; }
    const key = `${r.conversation_id}|${r.analyzed_msg_ts ?? ""}`;
    if (seen.has(key)) { dup++; return false; }
    seen.add(key); return true;
  });
  let n = 0, hit = 0, baseHit = 0, open = 0;
  const byKind: Record<string, { n: number; hit: number }> = {};
  for (const r of latest) {
    const top = nextLineLabelsOf(r.digest?.nl);
    if (!top.length || !r.analyzed_msg_ts) continue;
    const t0 = Date.parse(r.analyzed_msg_ts);
    if (Date.now() - t0 < 48 * 36e5) { open++; continue; } // まだ48時間たっていない＝数えない
    const { data: ms } = await sb.from("messages").select("sender, text, created_at").eq("conversation_id", r.conversation_id).gt("created_at", r.analyzed_msg_ts).lte("created_at", new Date(t0 + 48 * 36e5).toISOString()).order("created_at", { ascending: true }).limit(30);
    const rows = (ms ?? []) as Array<{ sender: string; text: string | null }>;
    const k = rows.findIndex((m) => m.sender === "customer");
    const burst: string[] = []; if (k >= 0) for (let j = k; j < rows.length && rows[j].sender === "customer"; j++) burst.push(String(rows[j].text ?? ""));
    const kind = k >= 0 ? REACTION_JA[classifyCustomerBurst(burst)] : REACTION_JA.silent;
    n++; if (top.includes(kind)) hit++; if (NEXT_LINE_BASE.includes(kind)) baseHit++;
    const o = (byKind[kind] ??= { n: 0, hit: 0 }); o.n++; if (top.includes(kind)) o.hit++;
  }
  const pct = (a: number, b: number) => (b ? `${((100 * a) / b).toFixed(1)}%` : "—");
  const kinds = Object.fromEntries(Object.entries(byKind).map(([k, v]) => [k, `${v.hit}/${v.n}`]));
  console.log(JSON.stringify({ 日: DAYS, 読んだ行: all.length, 同じ番の2回目以降: dup, テストの会話: test, 数えた番: n, 備えが当たった: `${hit}（${pct(hit, n)}）`, 同じ2つの物差し: `${baseHit}（${pct(baseHit, n)}）`, まだ48時間たっていない: open, 次の通の種類ごと: kinds }));
  if (!WRITE) return;
  const r1 = (a: number, b: number) => (b ? Math.round((1000 * a) / b) / 10 : 0);
  const day = new Date(Date.now() + 9 * 36e5).toISOString().slice(0, 10);
  const metric = `next_line:ready_48h_${DAYS}d`;
  const { error: we } = await sb.from("quality_daily").upsert([{ day, metric, scope: "all", value: r1(hit, n), n, source: "scripts/audit-next-line-ready.ts",
    detail: { unit: "%", hit, base_hit: baseHit, base_pct: r1(baseHit, n), open, rows: all.length, dup, test, by_kind: kinds, note: "判断の後の記録 digest.nl の上位2つに、48時間の内のお客様の次の通の種類が入った割合（番ごとに新しい1行・テストの会話は外す）。base_pct＝どの場面でも同じ2つ（NEXT_LINE_BASE）" } }], { onConflict: "day,metric,scope" });
  console.log(we ? `書けない: ${we.message}` : `quality_daily に1行（${day}・${metric}）`);
  if (we) process.exitCode = 1;
}
main().catch((e) => { console.error(e); process.exit(1); });
