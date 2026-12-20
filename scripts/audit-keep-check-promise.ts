// 監査（読むだけ）: keep-check-promise（FC_KEEP_CHECK_PROMISE）を過去の本番の下書きに当て、戻す文と戻さない理由を並べる（作業員D・2026-12-10）
//   A) 見張りの控え line_watch_turns（--days 日）: 最終の点検の指摘の証拠の文が下書きに無い番＝出口で消えた文。ブレインの決め（digest の ds・tc）で brainCheck
//   B) conversations.ai_draft_check.tpo_debug.postprocess.exitEdits（会話ごとの最新の番）: final_check_* の出口で消えた文（60字で切れている）
//   目で読む物: 戻す文 と スタッフの実送信（同じ番）。戻した文をスタッフが送っていない・事実と違う番が1つでもあれば on にしない
// 実行: npx tsx --env-file=.env.local scripts/audit-keep-check-promise.ts [--days=30] [--json=<file>]
import { createClient } from "@supabase/supabase-js";
import { writeFileSync } from "fs";
import { keepCheckPromise, isCheckPromiseSentence, brainDecidedCheckPromise } from "../app/lib/keep-check-promise";
import { splitExitSentences } from "../app/lib/exit-edits";

const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const days = Number(arg("days") ?? 30);
const out = arg("json");
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "");

type Row = { src: string; c8: string; ref: string; reason: string; kept: string[]; codes: string[]; staff: string; staffCheck: boolean };
const rows: Row[] = [];
const insertAfterFirst = (draft: string, line: string) => { const L = draft.split("\n"); L.splice(Math.min(1, L.length), 0, line); return L.join("\n"); };
const staffCheckOf = (t: string) => splitExitSentences(t).some(isCheckPromiseSentence);

(async () => {
  const since = new Date(Date.now() - days * 864e5).toISOString();
  // A) 見張りの控え
  const turns: Array<Record<string, unknown>> = [];
  for (let from = 0; ; from += 500) {
    const { data, error } = await sb.from("line_watch_turns").select("id, conversation_id, draft_first, final_check, staff_texts, decision_id")
      .gte("customer_turn_at", since).not("draft_first", "is", null).order("id").range(from, from + 499);
    if (error) throw new Error(error.message);
    turns.push(...(data ?? []));
    if ((data ?? []).length < 500) break;
  }
  const decIds = [...new Set(turns.map((t) => t.decision_id).filter(Boolean))] as string[];
  const dg = new Map<string, Record<string, unknown>>();
  for (let i = 0; i < decIds.length; i += 150) {
    const { data } = await sb.from("brain_decision_logs").select("id, digest").in("id", decIds.slice(i, i + 150));
    for (const d of data ?? []) dg.set(d.id as string, (d.digest ?? {}) as Record<string, unknown>);
  }
  for (const t of turns) {
    const draft = String(t.draft_first ?? "");
    const fc = (t.final_check ?? {}) as { issues?: Array<{ code?: string; severity?: string; evidence?: string }>; pre?: string[]; final_codes?: string[] };
    const gone = (fc.issues ?? []).map((i) => String(i.evidence ?? "")).filter((e) => e.length >= 12 && !draft.replace(/\s+/g, "").includes(e.replace(/\s+/g, "").slice(0, 20)));
    const goneCheck = gone.flatMap((e) => splitExitSentences(e.replace(/[「」]/g, "\n"))).filter(isCheckPromiseSentence);
    if (!goneCheck.length) continue;
    const d = t.decision_id ? dg.get(t.decision_id as string) : undefined;
    const tc = String(d?.tc ?? "").match(/r\d+p(\d+)/);
    const brainCheck = /^rule:two_stage_promise/.test(String(d?.ds ?? "")) || (!!tc && Number(tc[1]) > 0);
    const codes = [...(fc.pre ?? []), ...(fc.final_codes ?? []), ...(fc.issues ?? []).map((i) => `${i.code}:${i.severity}`)];
    const before = insertAfterFirst(draft, goneCheck.join(""));
    const r = keepCheckPromise({ before, after: draft, codes, brainCheck });
    const staff = ((t.staff_texts ?? []) as Array<{ text?: string }>).map((x) => String(x.text ?? "")).join(" / ");
    rows.push({ src: "A", c8: String(t.conversation_id).slice(0, 8), ref: String(t.id), reason: r.reason, kept: r.kept, codes: [...new Set(codes)].slice(0, 10), staff: staff.replace(/\s+/g, " ").slice(0, 160), staffCheck: staffCheckOf(staff) });
  }
  // B) 会話の最新の番の出口の記録
  const { data: convs, error: cErr } = await sb.from("conversations").select("id, ai_draft, ai_draft_check, last_brain_meta, ai_draft_shown_at, updated_at")
    .gte("updated_at", since).not("ai_draft_check", "is", null);
  if (cErr) throw new Error(cErr.message);
  for (const c of convs ?? []) {
    const ee = ((c.ai_draft_check as { tpo_debug?: { postprocess?: { exitEdits?: Array<{ exit: string; gen: number; removed: string[]; why?: string[] }> } } } | null)?.tpo_debug?.postprocess?.exitEdits) ?? [];
    for (const e of ee) {
      if (!e.exit.startsWith("final_check_")) continue;
      const rm = e.removed.filter(isCheckPromiseSentence);
      if (!rm.length) continue;
      const after = String(c.ai_draft ?? "");
      const meta = (c.last_brain_meta ?? null) as { turn_contract?: { asks?: Array<{ route?: string }> } } | null;
      const r = keepCheckPromise({ before: insertAfterFirst(after, rm.join("")), after, codes: e.why ?? [], brainCheck: brainDecidedCheckPromise(meta, meta?.turn_contract ?? null) });
      const { data: st } = await sb.from("messages").select("text").eq("conversation_id", c.id).neq("sender", "customer").gt("created_at", c.ai_draft_shown_at ?? c.updated_at).order("created_at").limit(2);
      const staff = (st ?? []).map((m) => String(m.text ?? "")).join(" / ");
      rows.push({ src: "B", c8: String(c.id).slice(0, 8), ref: `${e.exit}/g${e.gen}`, reason: r.reason, kept: r.kept, codes: (e.why ?? []).slice(0, 10), staff: staff.replace(/\s+/g, " ").slice(0, 160), staffCheck: staffCheckOf(staff) });
    }
  }
  const tally: Record<string, number> = {};
  for (const r of rows) tally[`${r.src}:${r.reason}`] = (tally[`${r.src}:${r.reason}`] ?? 0) + 1;
  console.log(`days=${days} 候補=${rows.length}`, JSON.stringify(tally));
  for (const r of rows.filter((x) => x.reason === "kept")) console.log(`\n[戻す] ${r.src} ${r.c8} ${r.ref} codes=${r.codes.join(",")}\n  戻す: ${r.kept.join(" ／ ").slice(0, 160)}\n  スタッフ(確認の約束=${r.staffCheck ? "あり" : "なし"}): ${r.staff}`);
  for (const r of rows.filter((x) => x.reason !== "kept")) console.log(`[戻さない:${r.reason}] ${r.src} ${r.c8} ${r.ref} codes=${r.codes.slice(0, 5).join(",")} スタッフ確認=${r.staffCheck ? "あり" : "なし"}`);
  if (out) writeFileSync(out, JSON.stringify(rows, null, 1));
})().catch((e) => { console.error(String(e?.message ?? e)); process.exit(1); });
