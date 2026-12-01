// scripts/audit-relation-weight.ts — 台帳 #878 ③「重み」の下準備: 関係のメーターの数 × 申込に進んだか（deal_outcomes）（作業員D・2026-12-01・統括役の頼み）
//   読むだけ・LLM なし。数え方は L の app/lib/relation-meters.ts、表は scripts/lib/relation-weight.ts（純関数）。重みは決めない（数の表まで）。
//   会話ごとに 照らしの時点（申込に進んだ＝申込の1分前／進まなかった＝最後のお客様の通）より前の通・AIX・タスクだけで行動台帳を組み直し、メーターを数える。
//   対象: 申込に進んだ会話（deal_outcomes.applied_at がある）と、申込に進まず失注した会話（result=lost・既定は確かさ confirmed だけ＝竹内さんの決定 10/08）。
//         テストの会話・進行中（in_progress）は外す。個人の情報は出さない（会話は id8・通の本文は出さない）。
//   ⚠ DB の読みは夜（JST 22時〜翌9時）だけ。昼は止まる（--dry は DB を読まない空打ち＝形だけ確かめる）。
//   実行: npx tsx --env-file=.env.local scripts/audit-relation-weight.ts [--since=2026-06-01] [--n=300] [--min=10] [--with-estimated] [--json=<file>] [--out=<file.md>]
//         npx tsx scripts/audit-relation-weight.ts --dry
import { writeFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { buildActionLedger, type LedgerAixRow, type LedgerTask } from "../app/lib/action-ledger";
import { trustMeterOf, actionEffectOf, type TrustMeter } from "../app/lib/relation-meters";
import { isTestConversation } from "../app/lib/test-conversations";
import { weightTable, weightTableText, cutOf, isDaytimeJst, type WeightSample } from "./lib/relation-weight";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const flag = (k: string) => process.argv.includes(`--${k}`);

/** 空打ちの見本（作り物の数・DB なし） */
function drySamples(): WeightSample[] {
  const T = (o: Partial<TrustMeter>): TrustMeter => ({ promises: { kept: 0, late: 0, overdue: 0, open: 0 }, watch: { kept: 0, open: 0 }, chases: 0, replyMedianMin: null, replyN: 0, deepTopics: [], ...o });
  const out: WeightSample[] = [];
  for (let i = 0; i < 40; i++) {
    const applied = i % 3 === 0;
    out.push({
      id8: `dry${String(i).padStart(5, "0")}`, applied,
      trust: T({ promises: { kept: 1 + (i % 2), late: applied ? 0 : i % 2, overdue: i % 5 === 1 ? 1 : 0, open: i % 4 === 0 ? 1 : 0 }, chases: i % 6 === 2 ? 1 : 0, replyMedianMin: [20, 90, 500, 2000][i % 4], replyN: 5, deepTopics: applied ? ["費用", "審査"] : i % 2 ? ["費用"] : [] }),
      fx: [{ kind: "properties_sent", ja: "物件を送った", n: 2, moved: applied ? 2 : 0, stopped: applied ? 0 : i % 3, silent: applied ? 0 : 2 - (i % 3), other: 0, replyMedianMin: 60 }],
    });
  }
  return out;
}

(async () => {
  const min = Number(arg("min", "10")) || 10;
  let samples: WeightSample[];
  const skipped: Record<string, number> = {};
  const skip = (k: string) => { skipped[k] = (skipped[k] ?? 0) + 1; };
  if (flag("dry")) samples = drySamples();
  else {
    if (isDaytimeJst(Date.now()) && !flag("allow-day")) { console.error("昼（JST 9〜22時）は DB を読まない。22時以降に流す（形だけは --dry）"); process.exitCode = 2; return; }
    const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "", { auth: { persistSession: false } });
    const since = arg("since", "2026-06-01"), n = Number(arg("n", "300")) || 300, withEst = flag("with-estimated");
    const { data: outs, error } = await sb.from("deal_outcomes").select("conversation_id, episode_no, applied_at, result, result_certainty, started_at").gte("started_at", since).order("started_at", { ascending: false }).limit(3000);
    if (error) throw error;
    // 会話ごとに: どれかの案件で申込に進んだ＝進んだ（一番早い申込の時刻）／全部 lost で申込なし＝進まなかった／それ以外は外す
    const byConv = new Map<string, Array<{ applied_at: string | null; result: string; result_certainty: string | null }>>();
    for (const o of (outs ?? []) as Array<{ conversation_id: string; applied_at: string | null; result: string; result_certainty: string | null }>) { const a = byConv.get(o.conversation_id) ?? []; a.push(o); byConv.set(o.conversation_id, a); }
    const cands: Array<{ id: string; appliedAt: string | null }> = [];
    for (const [id, eps] of byConv) {
      if (isTestConversation(id)) { skip("テストの会話"); continue; }
      const ap = eps.map((e) => e.applied_at).filter((x): x is string => !!x).sort()[0] ?? null;
      if (ap) { cands.push({ id, appliedAt: ap }); continue; }
      if (!eps.every((e) => e.result === "lost")) { skip("進行中・切り替え"); continue; }
      if (!withEst && !eps.every((e) => e.result_certainty === "confirmed")) { skip("失注の確かさが推定（--with-estimated で入る）"); continue; }
      cands.push({ id, appliedAt: null });
    }
    samples = [];
    for (const c of cands.slice(0, n)) {
      const { data: ms } = await sb.from("messages").select("sender, text, created_at, is_aix_generated, line_message_id").eq("conversation_id", c.id).order("created_at", { ascending: true }).limit(600);
      const all = (ms ?? []) as Array<{ sender: string; text: string | null; created_at: string; is_aix_generated: boolean | null; line_message_id: string | null }>;
      const cut = cutOf({ appliedAt: c.appliedAt, lastCustomerAt: [...all].reverse().find((m) => m.sender === "customer")?.created_at ?? null });
      if (cut == null) { skip("照らしの時点が決まらない"); continue; }
      const msgs = all.filter((m) => Date.parse(m.created_at) <= cut);
      if (msgs.filter((m) => m.sender === "customer").length < 2) { skip("お客様の通が2通より少ない"); continue; }
      const cutIso = new Date(cut).toISOString();
      const { data: ax } = await sb.from("aix_usage_logs").select("aix_type, check_pattern, created_at, sent_at, line_message_id, generated_text, property_names, estimate_sent, template_name, prop_statuses").eq("conversation_id", c.id).lte("created_at", cutIso).order("created_at", { ascending: true }).limit(300);
      const { data: tk } = await sb.from("line_tasks").select("task_type, status, created_at, completed_at, result").eq("conversation_id", c.id).lte("created_at", cutIso).limit(200);
      const ledger = buildActionLedger({
        messages: msgs.map((m) => ({ sender: m.sender, text: m.text ?? "", createdAt: m.created_at, isAix: !!m.is_aix_generated, lineMessageId: m.line_message_id })),
        recentAixRows: (ax ?? []) as LedgerAixRow[], lineTasks: ((tk ?? []) as LedgerTask[]).map((t) => ((t as { completed_at?: string | null }).completed_at && Date.parse((t as { completed_at: string }).completed_at) > cut ? { ...t, status: "pending", completed_at: null } : t)) as LedgerTask[], now: cut,
      });
      const mm = msgs.map((m) => ({ sender: m.sender, text: m.text, createdAt: m.created_at }));
      samples.push({ id8: c.id.slice(0, 8), applied: !!c.appliedAt, trust: trustMeterOf({ entries: ledger.entries, msgs: mm, nowMs: cut }), fx: actionEffectOf({ entries: ledger.entries, msgs: mm }) });
    }
  }
  const t = weightTable(samples, min);
  const text = [`# 関係のメーター × 申込に進んだか（#878 ③ の下準備・${flag("dry") ? "空打ち（作り物の数）" : "本番の記録"}・${new Date().toISOString().slice(0, 10)}）`, "", weightTableText(t), "", Object.keys(skipped).length ? `外した: ${Object.entries(skipped).map(([k, v]) => `${k} ${v}`).join("・")}` : "", "", "読み方: 全体との差が大きく、件が多い（少ないの印が無い）組だけを重みの候補にする。進まなかった会話は長く数える（照らしの時点が後）ので、回数より割合・有り無しを主に読む。重みはここでは決めない。"].join("\n");
  console.log(text);
  const out = arg("out"); if (out) writeFileSync(out, text);
  const json = arg("json"); if (json) writeFileSync(json, JSON.stringify({ builtAt: new Date().toISOString(), dry: flag("dry"), skipped, table: t, ids: samples.map((s) => ({ id8: s.id8, applied: s.applied })) }));
})().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; });
