// scripts/aix-suggestion-triage.ts — AI 提案タブの pending を整える（重複を寄せる・却下の候補・上位3つ）（作業員D・2026-12-09・竹内さん 12/09「AIX も必要な物が見つかれば記録して、俺に確認する仕組みも作る」）
//   読みは app/lib/aix-suggestion-triage.ts（純関数・試験あり）。話題ごとの手打ち・ブレインの数は晩の find-aix-gaps が書く aix-gaps.json（topics）を読む。
//   既定は書かない（表と朝の報告の置き場 aix-suggest-top3.json だけ）。--apply --out=<前後の JSON> の時だけ、重複の寄せを書く（22時〜翌8時だけ）:
//     代表の evidence_count に件数を足す（前の値のままの時だけ）・寄せた側は status=merged と dismissed_reason「寄せ先 <id>」（pending のままの時だけ・消さない）
//   却下は書かない（候補を出すだけ）。竹内さんの答えは scripts/aix-suggestion-answer.ts。
//   朝の報告に出すかはスイッチ AIX_SUGGEST_TOP3（env の on か rollout_overrides の all・既定 off）→ json の show。
// 使い方: npx tsx --env-file=.env.local scripts/aix-suggestion-triage.ts [--apply --out=<json>] [--list]
import { createClient } from "@supabase/supabase-js";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { examCacheRoot } from "./lib/llm-cassette";
import { planMerges, dismissCandidates, topGapLines, countsLine, titleStem, mergedReasonOf, MERGED_SUGGESTION_STATUS, type SuggestionRow, type TopicCounts, type ManualMerge } from "../app/lib/aix-suggestion-triage";

const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split("=").slice(1).join("=");
const apply = process.argv.includes("--apply");
// 決めて寄せる組（題も action_type も違うが中身が同じ）。2026-12-09 統括役の決め: 31862707（電話・内覧・管理会社の結果を1タップで残す・offline_result_record）を代表に
//   b159c172（電話・内覧の結果をお礼の1通の所で1タップ保存・phone_call）を寄せる（action_type が違うので要点の語の決まりでは寄らない）
// 2026-12-09 統括役の決め（2つ目）: 447a9c0f（物件確認結果に募集状況・条件注記欄を追加）を代表に 55715a38（募集状況ピッカー）を寄せ、その中身を代表の説明に足す
const MANUAL_MERGES: ManualMerge[] = [
  { rep8: "31862707", dup8: "b159c172", why: "電話・内覧の結果を1タップで残す同じ中身（統括役の決め 12/09）" },
  { rep8: "447a9c0f", dup8: "55715a38", why: "【物件確認した】に募集状況の書き込み欄を足す同じ案（統括役の決め 12/09）", addToDescription: "（寄せた 55715a38「募集状況ピッカー」の中身）申込順位（例: 3番手でのお申込みが可能）・割引の可否（例: ギガ割が適用できない）・飼育条件も選んで入れられるようにする。" },
];
const jstHour = () => Number(new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Tokyo", hour: "numeric", hour12: false }).format(new Date())) % 24;

(async () => {
  const h = jstHour();
  if (h >= 9 && h < 22) { console.error(`今は JST ${h}時＝営業時間。読みは22時〜翌9時だけ`); process.exit(3); }
  if (apply && (h >= 8 && h < 22)) { console.error("--apply は22時〜翌8時だけ"); process.exit(3); }
  if (apply && !arg("out")) { console.error("--apply には --out=<前後の JSON> が要る"); process.exit(2); }
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
  const rows: SuggestionRow[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await sb.from("aix_feature_suggestions").select("id, suggestion_type, action_type, suggested_title, evidence_count, status, created_at, proposal_category, implementation_notes, example_diffs, description").range(from, from + 999);
    if (error) throw error;
    rows.push(...((data ?? []) as SuggestionRow[]));
    if (!data || data.length < 1000) break;
  }
  let topics: TopicCounts | null = null;
  try { topics = (JSON.parse(readFileSync(join(examCacheRoot(), "aix-gaps.json"), "utf8")) as { topics?: TopicCounts }).topics ?? null; } catch { /* 晩の find-aix-gaps がまだ */ }
  const now = Date.now();
  const settled = new Set(rows.filter((r) => ["adopted", "implemented", "dismissed"].includes(String(r.status))).map((r) => titleStem(r.suggested_title)).filter(Boolean));
  const merges = planMerges(rows, MANUAL_MERGES);
  const mergedIds = new Set(merges.flatMap((m) => m.dups.map((d) => d.id)));
  const dismiss = dismissCandidates(rows, settled, topics, now, mergedIds);
  const top = topGapLines(rows, topics, now, new Set([...mergedIds, ...dismiss.map((d) => d.row.id)]));
  const counts = countsLine(rows, mergedIds.size, dismiss.length);

  console.log(`== ${counts}${topics ? "" : "（aix-gaps.json なし＝手打ちの数は0で並べた）"}`);
  console.log(`\n■ 上位3つ（AIX の欠けだけ）`); for (const t of top) console.log(`  ${t.line}  点 ${t.score}`);
  console.log(`\n■ 寄せる重複 ${merges.length}束・${mergedIds.size}行`);
  for (const m of merges.slice(0, process.argv.includes("--list") ? 999 : 12)) console.log(`  ${m.rep.id.slice(0, 8)} ← ${m.dups.length}行 「${String(m.rep.suggested_title ?? "").slice(0, 40)}」 件数 ${m.rep.evidence_count ?? 0}→${m.evidenceAfter}（${m.by}）`);
  console.log(`\n■ 却下の候補 ${dismiss.length}（書かない・竹内さんか統括役が決める）`);
  const byReason = new Map<string, number>(); for (const d of dismiss) { const k = d.reason.replace(/^\d+日前[・の]?/, ""); byReason.set(k, (byReason.get(k) ?? 0) + 1); }
  for (const [k, n] of byReason) console.log(`  ${n}件: ${k}`);
  if (process.argv.includes("--list")) for (const d of dismiss) console.log(`   ${d.row.id.slice(0, 8)} ${String(d.row.suggested_title ?? "").slice(0, 40)} … ${d.reason}`);

  // 朝の報告の置き場（AIX_SUGGEST_TOP3 が on の時だけ self-improve が出す）
  const { data: ov } = await sb.from("rollout_overrides").select("stage").eq("switch_name", "AIX_SUGGEST_TOP3").maybeSingle();
  const show = (process.env.AIX_SUGGEST_TOP3 ?? "").trim().toLowerCase() === "on" || String((ov as { stage?: string } | null)?.stage ?? "") === "all";
  const jsonOut = join(examCacheRoot(), "aix-suggest-top3.json");
  try { mkdirSync(dirname(jsonOut), { recursive: true }); writeFileSync(jsonOut, JSON.stringify({ at: new Date().toISOString(), show, counts, top, dismiss: dismiss.map((d) => ({ id: d.row.id, title: d.row.suggested_title, reason: d.reason })) }, null, 1)); } catch (e) { console.error("json を書けず:", e instanceof Error ? e.message : e); }

  if (!apply) { console.log("\n（書いていない・--apply --out=<json> で重複の寄せだけ書く）"); return; }
  const out: Array<Record<string, unknown>> = [];
  for (const m of merges) {
    const descChange = m.descriptionAfter !== undefined && m.descriptionAfter !== (m.rep.description ?? "");
    const rec: Record<string, unknown> = { rep: m.rep.id, rep_before: { evidence_count: m.rep.evidence_count, ...(descChange ? { description: m.rep.description } : {}) }, rep_after: { evidence_count: m.evidenceAfter, ...(descChange ? { description: m.descriptionAfter } : {}) }, dups: [] as unknown[] };
    let q = sb.from("aix_feature_suggestions").update({ evidence_count: m.evidenceAfter, ...(descChange ? { description: m.descriptionAfter } : {}), updated_at: new Date().toISOString() }).eq("id", m.rep.id).eq("status", "pending");
    q = m.rep.evidence_count == null ? q.is("evidence_count", null) : q.eq("evidence_count", m.rep.evidence_count);
    const { data: up, error } = await q.select("id");
    rec.rep_written = !error && (up ?? []).length === 1;
    if (!rec.rep_written) { rec.stopped = error?.message ?? "代表の行が変わっていた"; out.push(rec); continue; }
    for (const d of m.dups) {
      const after = { status: MERGED_SUGGESTION_STATUS, dismissed_reason: mergedReasonOf(m.rep.id), updated_at: new Date().toISOString() };
      const { data: u2, error: e2 } = await sb.from("aix_feature_suggestions").update(after).eq("id", d.id).eq("status", "pending").select("id");
      (rec.dups as unknown[]).push({ id: d.id, before: { status: d.status }, after: { status: after.status, dismissed_reason: after.dismissed_reason }, written: !e2 && (u2 ?? []).length === 1 });
    }
    out.push(rec);
  }
  writeFileSync(arg("out")!, JSON.stringify({ at: new Date().toISOString(), merges: out }, null, 1));
  const w = out.reduce((n, r) => n + ((r.dups as Array<{ written: boolean }>)?.filter((d) => d.written).length ?? 0), 0);
  console.log(`\n寄せた: ${w}行（代表 ${out.filter((r) => r.rep_written).length}）・前後: ${arg("out")}`);
})().catch((e) => { console.error(e); process.exit(1); });
