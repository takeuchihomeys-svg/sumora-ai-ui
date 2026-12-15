// scripts/audit-no-unasked-direction.ts — REPLY_NO_UNASKED_PROMISE_DIRECTION を本番の実際の番に当てる（読むだけ・LLM なし・DB は書かない）
//
// 2026-12-16 作業員W4（統括役の案1・竹内さんの決め 1ce03414）。
//   line_watch_turns の返信の番（verdict_detail.path=返信）に、ブレインの判断（brain_decision_logs）の reply_direction と next_steps を取り、
//   app/lib/no-unasked-promise.ts の directionForWriter／stepsForWriter を当てて、外す前と後を全部出す（文が壊れていないかを目で読む）。
//   実送信がその種類の約束を書いていた番は [staff_has] で出す（入口で外しても、ブレインの判断としては合っていた番）。
//   方向の文は判断の控え（digest.dir・先頭の約60字で切れている）しか残っていない＝句の外し方は読めるが、後ろが切れた番は文末が見えない。
//   予定ステップは suggested_next_steps（全文）。営業時間（9〜22時）は回さない（全件読み）。
// 実行: npx tsx --env-file=<鍵のある .env.local> scripts/audit-no-unasked-direction.ts [--days=30]
import { supabase as sb } from "../app/lib/supabase-server";
import { directionForWriter, stepsForWriter, applyNoUnaskedPromise, type PromiseKind } from "../app/lib/no-unasked-promise";
import { staffActsOf } from "../app/lib/customer-sim-shadow";

const arg = (k: string, d: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const DAYS = Number(arg("days", "30"));
const P = (s: string) => Date.parse(s);
const STAFF_SEARCH_RE = /探させて|お探し(?:させて|いたし|致し)|ピックアップ(?:させて|いたし|致し)|出次第[^\n。]{0,20}お送り/;
const staffKinds = (t: string) => {
  const a = staffActsOf(t); const k = new Set<PromiseKind>();
  if (a.has("pickup_promise") || STAFF_SEARCH_RE.test(t)) k.add("pickup");
  if (a.has("estimate_promise") || /見積[^\n。]{0,12}お送り/.test(t)) k.add("estimate");
  return k;
};
type Row = { id: number; conversation_id: string; customer_turn_at: string; customer_last_at: string | null; scene_key: string | null; tpo_label: string | null; verdict: string | null; verdict_detail: { path?: string } | null; staff_texts: Array<{ text: string }> | null; decision_id: string | null };

(async () => {
  const h = Number(new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Tokyo", hour: "numeric", hour12: false }).format(new Date()));
  if (h >= 9 && h < 22) { console.log("営業時間（9〜22時）は全件読みをしない"); return; }
  const since = new Date(Date.now() - DAYS * 86400e3).toISOString();
  const rows: Row[] = [];
  for (let off = 0; ; off += 500) {
    const { data, error } = await sb.from("line_watch_turns").select("id, conversation_id, customer_turn_at, customer_last_at, scene_key, tpo_label, verdict, verdict_detail, staff_texts, decision_id").gte("customer_turn_at", since).order("id").range(off, off + 499);
    if (error) throw error;
    rows.push(...((data ?? []) as Row[]));
    if (!data || data.length < 500) break;
  }
  const tgt = rows.filter((r) => r.verdict_detail?.path === "返信" && r.decision_id);
  const meta = new Map<string, Record<string, unknown>>();
  const ids = [...new Set(tgt.map((r) => r.decision_id as string))];
  for (let i = 0; i < ids.length; i += 50) {
    const { data, error } = await sb.from("brain_decision_logs").select("id, digest, suggested_next_steps").in("id", ids.slice(i, i + 50));
    if (error) throw error;
    for (const d of (data ?? []) as Array<{ id: string; digest: Record<string, unknown> | null; suggested_next_steps: unknown }>) { const g = d.digest ?? {}; meta.set(d.id, { reply_direction: g.dir ?? null, next_steps: d.suggested_next_steps ?? [], condition_change_type: g.cond ?? null, far_move_in: /far_move_in/.test(String(g.ds ?? "")), key_topics: [] }); }
  }
  const cnt: Record<string, number> = { turns: tgt.length, no_meta: 0, not_applied: 0, applied: 0, dir_changed: 0, dir_null: 0, steps_changed: 0, staff_has: 0 };
  for (const r of tgt) {
    const m = meta.get(r.decision_id as string);
    const dir = typeof m?.reply_direction === "string" ? m.reply_direction : null;
    const steps = Array.isArray(m?.next_steps) ? (m!.next_steps as unknown[]).filter((x): x is string => typeof x === "string") : [];
    if (!m || (!dir && !steps.length)) { cnt.no_meta++; continue; }
    const { data: ms } = await sb.from("messages").select("created_at, text").eq("conversation_id", r.conversation_id).eq("sender", "customer").gte("created_at", new Date(P(r.customer_turn_at) - 1000).toISOString()).lte("created_at", new Date(P(r.customer_last_at ?? r.customer_turn_at) + 1000).toISOString()).order("created_at");
    const cust = ((ms ?? []) as Array<{ text: string | null }>).map((x) => x.text ?? "").join("\n");
    const input = {
      customerText: cust, conditionChangeType: typeof m.condition_change_type === "string" ? m.condition_change_type : null,
      conditionPresented: /^条件/.test(r.tpo_label ?? "") || r.scene_key === "返信:条件提示", ackOnly: r.scene_key === "返信:短い了承・お礼",
      openPickupPromise: /ピックアップ約束(?:中|未履行|への了承)/.test(r.tpo_label ?? ""), farMoveIn: !!m.far_move_in,
    };
    const kt = Array.isArray(m.key_topics) ? (m.key_topics as unknown[]).filter((x): x is string => typeof x === "string") : [];
    const ap = applyNoUnaskedPromise({ on: true, topics: kt, direction: dir, input });
    if (!ap.applied) { cnt.not_applied++; continue; }
    cnt.applied++;
    const newDir = dir ? directionForWriter({ on: true, direction: dir, restateTexts: kt, input }) : null;
    const newSteps = stepsForWriter(steps, ap.asked, true);
    const dirCh = newDir !== dir, stCh = newSteps.length !== steps.length;
    if (!dirCh && !stCh) continue;
    if (dirCh) cnt.dir_changed++;
    if (dirCh && newDir === null) cnt.dir_null++;
    if (stCh) cnt.steps_changed++;
    const staffT = (r.staff_texts ?? []).map((x) => x.text).join("\n");
    const unasked = (["pickup", "estimate"] as PromiseKind[]).filter((k) => !ap.asked.includes(k));
    const sh = unasked.some((k) => staffKinds(staffT).has(k));
    if (sh) cnt.staff_has++;
    console.log(`[${sh ? "staff_has" : "ok"}] #${r.id} ${r.conversation_id.slice(0, 8)} ${r.customer_turn_at.slice(0, 16)} ${r.scene_key ?? "-"}`);
    console.log(`  客: ${cust.replace(/\n/g, " / ").slice(-140)}`);
    if (dirCh) { console.log(`  方向 前: ${dir}`); console.log(`  方向 後: ${newDir ?? "（無し＝型の方向だけ）"}`); }
    if (stCh) { console.log(`  手順 前: ${steps.join(" / ")}`); console.log(`  手順 後: ${newSteps.join(" / ") || "（無し）"}`); }
    console.log(`  実送信: ${staffT.replace(/\n/g, " ").slice(0, 160)}\n`);
  }
  console.log(`返信の番（${DAYS}日）`, cnt);
})();
