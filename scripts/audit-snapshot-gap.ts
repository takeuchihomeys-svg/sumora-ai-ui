// scripts/audit-snapshot-gap.ts — 送った番の控え（ai_reply_examples.reply_context_snapshot）にブレインの方向が無い番の出どころを数える（LLM 0・DB は読むだけ）
//
// 2026-12-10 作業員F（統括役の頼み・差の根本の層の読みで、1日分の約半分の番の控えにブレインの方向が無かった＝根本の②「届いていない」の大きな候補）
//   昼のコード読み: 控えは画面（page.tsx）が checkResult.tpo_debug を save-reply-example へ送った物。画面に checkResult が無い
//   （会話の切り替え・復元・スパークル等で消える）時は、サーバーが会話の ai_draft_check の下書きの hash／お客様の発言の hash が同じ時だけ補う
//   （tpo-debug-fallback.ts・10/14）。どちらも外れると控えは stance_sent_lite だけ（送った文の軽い形）になる。
//   分け: full（caller あり）／lite（stance_sent_lite だけ）／none（控え無し）。lite・none の番ごとに、その前 60分に
//     ブレインの判断（brain_decision_logs）があったか・LLM の呼び出し（llm_usage_logs の route・action）があったかを見て、
//     「ブレインは走ったが控えに書いていないだけ」「下書きを作る LLM が走っていない（前の下書きの使い回し・型の文）」を分ける。
//   直した割合（was_ai_modified）を道ごと・竹内さんの番（messages.staff_writer）ごとに。会話 id は頭8字だけ。文は出さない
// 実行（重い読み＝夜 22時〜8時だけ）: npx tsx --env-file=.env.local scripts/audit-snapshot-gap.ts [--days=30] [--json=<file>]
import { writeFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { isTestConversation } from "../app/lib/test-conversations";

const arg = (k: string, d: string) => (process.argv.find((a) => a.startsWith(`--${k}=`)) ?? "").split("=")[1] || d;
const DAYS = Number(arg("days", "30"));
const JSON_OUT = arg("json", "");

type Ex = { id: string; conversation_id: string; created_at: string; was_ai_modified: boolean | null; entry_source: string | null; caller: string | null; bss: string | null; bdir: string | null; tsrc: string | null; keys: string | null };

async function main() {
  const h = Number(new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Tokyo", hour: "numeric", hour12: false }).format(new Date()));
  const small = process.argv.includes("--small");
  if (h >= 8 && h < 22 && !small) { console.error("重い読みは 22時〜8時だけ（--small で 1日分）"); process.exit(1); }
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "");
  const since = new Date(Date.now() - (small ? 1 : DAYS) * 86_400_000).toISOString();
  const rows: Ex[] = [];
  for (let off = 0; ; off += 500) {
    const { data, error } = await sb.from("ai_reply_examples")
      .select("id, conversation_id, created_at, was_ai_modified, entry_source, caller:reply_context_snapshot->>caller, bss:reply_context_snapshot->>brainStrategySource, bdir:reply_context_snapshot->>brainReplyDirection, tsrc:reply_context_snapshot->>tpo_source, keys:reply_context_snapshot->>stance_sent_lite")
      .gte("created_at", since).not("ai_draft", "is", null).not("sent_reply", "is", null).order("created_at").range(off, off + 499);
    if (error) { console.error(error.message); process.exit(1); }
    rows.push(...((data ?? []) as Ex[]));
    if (!data || data.length < 500) break;
  }
  const ex = rows.filter((r) => r.conversation_id && !isTestConversation(r.conversation_id));
  const kindOf = (r: Ex) => (r.caller ? "full" : r.keys ? "lite" : "none");
  const convs = [...new Set(ex.filter((r) => kindOf(r) !== "full").map((r) => r.conversation_id))];
  const brainAt = new Map<string, string[]>(), llmAt = new Map<string, Array<{ at: string; r: string }>>(), writer = new Map<string, Array<{ at: string; w: string }>>();
  const pad = new Date(Date.parse(since) - 3_600_000).toISOString();
  for (let i = 0; i < convs.length; i += 40) {
    const c = convs.slice(i, i + 40);
    const { data: b } = await sb.from("brain_decision_logs").select("conversation_id, created_at").in("conversation_id", c).gte("created_at", pad).limit(20000);
    for (const x of (b ?? []) as Array<{ conversation_id: string; created_at: string }>) brainAt.set(x.conversation_id, [...(brainAt.get(x.conversation_id) ?? []), x.created_at]);
    const { data: u } = await sb.from("llm_usage_logs").select("conversation_id, created_at, route, action").in("conversation_id", c).gte("created_at", pad).limit(50000);
    for (const x of (u ?? []) as Array<{ conversation_id: string; created_at: string; route: string | null; action: string | null }>) llmAt.set(x.conversation_id, [...(llmAt.get(x.conversation_id) ?? []), { at: x.created_at, r: `${x.route ?? "-"}${x.action ? `:${x.action}` : ""}` }]);
    const { data: m } = await sb.from("messages").select("conversation_id, created_at, staff_writer").in("conversation_id", c).neq("sender", "customer").gte("created_at", since).limit(20000);
    for (const x of (m ?? []) as Array<{ conversation_id: string; created_at: string; staff_writer: string | null }>) writer.set(x.conversation_id, [...(writer.get(x.conversation_id) ?? []), { at: x.created_at, w: String(x.staff_writer ?? "") }]);
  }
  const within = (at: string, t: string, min: number) => { const d = Date.parse(at) - Date.parse(t); return d >= 0 && d <= min * 60_000; };
  const tally = new Map<string, { n: number; mod: number; tk: number; tkMod: number; ex: string[] }>();
  const bump = (k: string, r: Ex, tk: boolean) => { const c = tally.get(k) ?? { n: 0, mod: 0, tk: 0, tkMod: 0, ex: [] }; c.n++; if (r.was_ai_modified) c.mod++; if (tk) { c.tk++; if (r.was_ai_modified) c.tkMod++; } if (c.ex.length < 3) c.ex.push(`${r.conversation_id.slice(0, 8)}/${r.id.slice(0, 8)}`); tally.set(k, c); };
  const routeTally = new Map<string, number>();
  for (const r of ex) {
    const k = kindOf(r);
    const tk = (writer.get(r.conversation_id) ?? []).some((x) => Math.abs(Date.parse(x.at) - Date.parse(r.created_at)) <= 15 * 60_000 && x.w === "takeuchi");
    if (k === "full") { bump(`full｜caller=${r.caller}｜方向${r.bdir ? "あり" : "無し"}｜${r.bss ?? "-"}`, r, tk); continue; }
    const brain = (brainAt.get(r.conversation_id) ?? []).some((t) => within(r.created_at, t, 60));
    const calls = (llmAt.get(r.conversation_id) ?? []).filter((x) => within(r.created_at, x.at, 60)).map((x) => x.r);
    const gen = calls.some((x) => /generate-reply|generate-draft|draft/.test(x));
    for (const c of new Set(calls)) routeTally.set(`${k}｜${c}`, (routeTally.get(`${k}｜${c}`) ?? 0) + 1);
    bump(`${k}｜${r.entry_source ?? "-"}｜ブレイン${brain ? "走った" : "無し"}｜下書きの LLM ${gen ? "走った" : "無し"}`, r, tk);
  }
  console.log(`送った番 ${ex.length}（${DAYS}日・テストの会話を除く）`);
  console.log(`\n■ 控えの形×道（番・直した割合・竹内さんの番の直した割合・例）`);
  for (const [k, c] of [...tally.entries()].sort((a, b) => b[1].n - a[1].n)) console.log(`  ${String(c.n).padStart(4)}  直し ${(100 * c.mod / c.n).toFixed(0)}%  竹内さん ${c.tk ? `${(100 * c.tkMod / c.tk).toFixed(0)}%（${c.tk}）` : "—"}  ${k}  例 ${c.ex.join(" ")}`);
  console.log(`\n■ 控えの無い番の前 60分の LLM の呼び出し（route:action ごとの番の数）`);
  for (const [k, n] of [...routeTally.entries()].sort((a, b) => b[1] - a[1]).slice(0, 25)) console.log(`  ${String(n).padStart(4)}  ${k}`);
  if (JSON_OUT) writeFileSync(JSON_OUT, JSON.stringify({ days: DAYS, n: ex.length, tally: Object.fromEntries(tally), routes: Object.fromEntries(routeTally) }, null, 1));
}
main().catch((e) => { console.error(e); process.exit(1); });
