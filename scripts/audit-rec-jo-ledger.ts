// scripts/audit-rec-jo-ledger.ts — 物件オススメの1通目の帖数「資料に字で有る時だけ」（app/lib/rec-jo-ledger.ts・AIX_REC_JO_FROM_LEDGER_ONLY）を過去の下書き・実送信に当てる
//   読むだけ・LLM なし・台帳の読み直しなし（生成ログに残った台帳 property_details.ledger だけ＝台帳が無い行は外さない）。
//   対象: aix_generate_log の property_recommendation（🌟で始まる・帖の数がある）× 同じ会話で直後に送った 🌟 の実送信（スタッフ）
//   数える物: 外す帖数・残す帖数・台帳なしで外さない・誤削除の候補（外す数が実送信にそのまま残った＝スタッフが資料で見て書いた事がある）
//   --show=<file> で前後の文（下書き・外した後・実送信）を手元のファイルに書く（目で読む用・倉庫には置かない＝scratchpad に）。画面には数と会話の頭8字だけ
//   営業時間（9〜22時）は --limit を小さく。実行: npx tsx --env-file=.env.local scripts/audit-rec-jo-ledger.ts [--days=60] [--limit=40] [--show=<file>]
import { createClient } from "@supabase/supabase-js";
import { writeFileSync, readFileSync, existsSync } from "node:fs";
import { recJoFromLedgerOnly, joClaimsInText, ledgerJoValues } from "../app/lib/rec-jo-ledger";

const arg = (k: string, d: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const days = Number(arg("days", "60"));
const limit = Number(arg("limit", "40"));
const show = arg("show", "");
const until = arg("until", "");
// --ledgers=<json>: url→台帳（scripts/measure-ledger-room-jo.ts --out で読み直した物）。ある画像は生成ログの台帳の代わりにこれを使う
const ledgersPath = arg("ledgers", "");
const reread: Record<string, { transcript?: string; lines?: string[]; truncated?: boolean }> = ledgersPath && existsSync(ledgersPath) ? JSON.parse(readFileSync(ledgersPath, "utf8")) : {};

type Row = { created_at: string; conversation_id: string; generated_text: string | null; ledger: { url?: string; transcript?: string; lines?: string[]; truncated?: boolean } | null };
(async () => {
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "");
  const since = new Date(Date.now() - days * 86400_000).toISOString();
  const { data, error } = await sb.from("aix_generate_log")
    .select("created_at, conversation_id, generated_text, ledger:property_details->ledger")
    .eq("action_type", "property_recommendation").gte("created_at", since).lte("created_at", until || new Date().toISOString())
    .order("created_at", { ascending: false }).limit(Math.max(limit * 4, 100));
  if (error) { console.error("読めない:", error.message); process.exit(1); }
  const rows = ((data ?? []) as Row[]).filter((r) => r.conversation_id && (r.generated_text ?? "").trim().startsWith("🌟") && joClaimsInText(r.generated_text ?? "").length > 0);
  const n = { rows: 0, claims: 0, kept: 0, removed: 0, noLedger: 0, noLedgerClaims: 0, rowsChanged: 0, truncatedRemoved: 0, sentFound: 0, removedKeptBySent: 0, removedDroppedBySent: 0, keptKeptBySent: 0 };
  const cand: string[] = [];
  const out: string[] = [];
  let rereadUsed = 0;
  for (const r0 of rows.slice(0, limit)) {
    n.rows++;
    const rr = r0.ledger?.url ? reread[r0.ledger.url] : undefined;
    if (rr) rereadUsed++;
    const r = rr ? { ...r0, ledger: rr } : r0;
    const text = r.generated_text ?? "";
    // 本番と同じ資料＝台帳＋売上サポの行の資料の文字（物件名が文にある行だけ）
    const t0 = Date.parse(r.created_at);
    const { data: pk } = await sb.from("property_pickups").select("property_name, pdf_text").eq("conversation_id", r.conversation_id)
      .gte("created_at", new Date(t0 - 3 * 86400_000).toISOString()).lte("created_at", new Date(t0).toISOString()).limit(50);
    const pdf = ((pk ?? []) as Array<{ property_name: string | null; pdf_text: string | null }>).filter((p) => p.property_name && text.includes(p.property_name.slice(0, 4))).map((p) => p.pdf_text ?? "").join("\n");
    const doc = r.ledger || pdf ? { transcript: [r.ledger?.transcript ?? "", pdf].join("\n"), lines: r.ledger?.lines ?? [] } : null;
    const res = recJoFromLedgerOnly(text, doc, "shadow");
    n.claims += res.claims;
    if (res.skipped === "no_ledger") { n.noLedger++; n.noLedgerClaims += res.claims; continue; }
    n.kept += res.kept.length; n.removed += res.removed.length;
    if (!res.removed.length) continue;
    n.rowsChanged++;
    if (r.ledger?.truncated) n.truncatedRemoved++;
    const t = Date.parse(r.created_at);
    const { data: sent } = await sb.from("messages").select("text").eq("conversation_id", r.conversation_id).eq("sender", "staff")
      .gte("created_at", new Date(t - 5 * 60_000).toISOString()).lte("created_at", new Date(t + 60 * 60_000).toISOString()).order("created_at").limit(30);
    const sentText = ((sent ?? []) as Array<{ text: string | null }>).map((m) => m.text ?? "").find((x) => x.trim().startsWith("🌟")) ?? "";
    if (sentText) n.sentFound++;
    const sentVals = joClaimsInText(sentText).map((c) => c.value);
    for (const c of joClaimsInText(text)) {
      const isRemoved = res.removed.includes(c.text);
      const inSent = sentVals.some((v) => Math.abs(v - c.value) < 0.05);
      if (!sentText) continue;
      if (isRemoved && inSent) { n.removedKeptBySent++; cand.push(`${r.created_at.slice(0, 10)} ${r.conversation_id.slice(0, 8)} 「${c.text}」 台帳の帖=${ledgerJoValues(doc).join("・") || "なし"}${r.ledger?.truncated ? "（書き起こしが切れている）" : ""}`); }
      else if (isRemoved) n.removedDroppedBySent++;
      else if (inSent) n.keptKeptBySent++;
    }
    out.push(`=== ${r.created_at.slice(0, 16)} ${r.conversation_id.slice(0, 8)} 外す:${res.removed.join(" ")} 残す:${res.kept.join(" ") || "-"} 台帳の帖:${ledgerJoValues(doc).join("・") || "なし"}${r.ledger?.truncated ? " 切れ" : ""}\n--- 下書き\n${text}\n--- 外した後\n${res.after}\n--- 実送信\n${sentText || "（見つからない）"}\n`);
  }
  console.log(JSON.stringify({ days, limit, until: until || null, candidates: rows.length, rereadUsed, ...n }, null, 1));
  console.log("\n誤削除の候補（外す数が実送信にもそのまま有る・会話の頭8字と数だけ）:");
  for (const c of cand) console.log("  " + c);
  if (show) { writeFileSync(show, out.join("\n")); console.log(`\n前後の文: ${show}（${out.length}件）`); }
})();
