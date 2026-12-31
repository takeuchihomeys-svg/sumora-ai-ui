// scripts/audit-guard-hidden-source.ts — 判断の出所（決め打ち）を、初回の守りが ds を上書きした番も含めて数える（LLM なし・DB の読みだけ）
//
// 2026-12-24 作業員W2（統括役の頼み・台帳 #1496）: ds だけで数えると初回の守りの下の番が隠れる（rule:conditions_incomplete_hearing 90日 2番→4番）。
//   12/24 以降の行は digest.ds0（守りの前の出所）で、前の行は決まった1つの形だけ推定で数える（scripts/lib/guard-hidden-source.ts）。
// 実行: npx tsx --env-file=.env.local scripts/audit-guard-hidden-source.ts [--days=30] [--source=rule:conditions_incomplete_hearing] [--list]
//   出所で絞って読む（ds がその出所か guard:first_contact の行だけ）。90日を超える範囲は夜に（9〜22時は重い読みをしない）。
import { createClient } from "@supabase/supabase-js";
import { isNoLineTestConversation, isTestConversation } from "../app/lib/test-conversations";
import { countSource, readSource, type GuardDigest } from "./lib/guard-hidden-source";

const arg = (k: string, d = "") => (process.argv.find((a) => a.startsWith(`--${k}=`)) ?? `--${k}=${d}`).split("=").slice(1).join("=");
const days = Number(arg("days", "30")) || 30;
const prefix = arg("source", "rule:conditions_incomplete_hearing");
const list = process.argv.includes("--list");

(async () => {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY が要る（--env-file=.env.local）");
  const sb = createClient(url, key, { auth: { persistSession: false } });
  const since = new Date(Date.now() - days * 86400e3).toISOString();
  type Row = { conversation_id: string; created_at: string; digest: GuardDigest | null };
  const rows: Row[] = [];
  for (const pat of [`${prefix}%`, "guard:first_contact%"]) {
    for (let from = 0; ; from += 500) {
      const { data, error } = (await sb.from("brain_decision_logs").select("conversation_id, created_at, digest")
        .gte("created_at", since).like("digest->>ds", pat).order("created_at").range(from, from + 499)) as unknown as { data: Row[] | null; error: { message: string } | null };
      if (error) throw new Error(error.message);
      rows.push(...(data ?? []));
      if ((data ?? []).length < 500) break;
    }
  }
  const seen = new Set<string>();
  const real = rows.filter((r) => { const k = `${r.conversation_id}|${r.created_at}`; if (seen.has(k)) return false; seen.add(k); return !isTestConversation(r.conversation_id) && !isNoLineTestConversation(r.conversation_id); });
  const c = countSource(real.map((r) => r.digest), prefix);
  const convs = new Set(real.filter((r) => (readSource(r.digest).source ?? "").startsWith(prefix)).map((r) => r.conversation_id));
  console.log(`${days}日・出所 ${prefix}: ${c.total}番・${convs.size}会話（ds そのまま ${c.ds}・守りの下で ds0 ${c.ds0}・守りの下の推定 ${c.guess}）`);
  if (c.guess) console.log("  推定＝ds0 の無い前の行で、ブレインの生の答え property_send が初回の守り（keep_hearing）の下で条件ヒアリングになった番（決め打ちしか当てはまらない形）");
  if (list) for (const r of real) { const s = readSource(r.digest); if ((s.source ?? "").startsWith(prefix)) console.log(`  ${r.created_at.slice(0, 16)} ${r.conversation_id.slice(0, 8)} ${s.how} ds=${String(r.digest?.ds ?? "")} ds0=${String(r.digest?.ds0 ?? "-")} la=${String(r.digest?.la ?? "-")}`); }
})().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
