// scripts/audit-aix-text-weak.ts — 毎晩、AIX の文が弱いボタン・ピッカー・部分の順位（竹内さんがどれだけ直したか・夜だけ・読む＋quality_daily・LLM なし）
// 2026-12-10 作業員D（統括役・竹内さん 12/10 19:15「文生成が弱いボタンがある」）。数え方は scripts/lib/aix-text-weak.ts。
//   書く物（quality_daily・晩の鍵・scope takeuchi／all）:
//     aix_text_weak:btn:<種類/ピッカー>（value＝直した量の合計×100・n＝番・detail {edited, mean_edit, examples}）
//     aix_text_weak:aix:<種類/ピッカー>:<部分>（F の root-cause-diff の鍵と同じ形）
//   朝は scripts/lib/aix-root-block.ts が上位5を出す
// 実行（22時以降）: npx tsx --env-file=.env.local scripts/audit-aix-text-weak.ts [--days=30] [--write] [--list] [--self-test]
// 2026-12-25 作業員W1（台帳 #1719・同じ型の数え）: 12/10 から晩の予定に無く止まっていた（朝の aix-root-block の行は「まだ夜の数えが無い」）＝晩の費用0の仕事に入れた。
//   書き手の読み（messages）は .limit(20000) でも1回 1,000行で切れ、竹内さんの番が少なく数えられていた＝頁を読む。読みが落ちた晩は書かない
import { createClient } from "@supabase/supabase-js";
import { isTestConversation } from "../app/lib/test-conversations";
import { buttonOf, dice, editedParts, turnOf, weakGroups, type AixTextRow, type AixTextTurn } from "./lib/aix-text-weak";
import { fetchAllRowsResult } from "./lib/fetch-all-rows";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const flag = (k: string) => process.argv.includes(`--${k}`);
const SOURCE = "scripts/audit-aix-text-weak.ts";

function selfTest() {
  let bad = 0; const ok = (c: boolean, m: string) => { if (!c) { bad++; console.log(`✗ ${m}`); } };
  ok(buttonOf("property_check_result_alternative") === "property_check_result/alternative", "ピッカー");
  ok(buttonOf("property_send_widen") === "property_send/widen", "物件送付のピッカー");
  ok(buttonOf("viewing_invite") === "viewing_invite", "ボタンだけ");
  ok(buttonOf(null) === "unknown", "空");
  ok(dice("同じ文です", "同じ文です") === 1 && dice("あいう", "かきく") === 0, "近さ");
  const d = "こんにちは！！\n\n物件を確認しました。\n\nご査収ください！！";
  ok(JSON.stringify(editedParts(d, d)) === "[]", "直していない");
  ok(editedParts(d, "こんにちは！！\n\n別の部屋が募集中です。4階部分です。\n\nご査収ください！！").join() === "本文", "本文だけ直した");
  ok(editedParts(d, "x", null, true).join() === "全体の書き直し", "書き直し");
  ok(editedParts("a", "b", { intro: "ご紹介です", closing: "よろしくお願いします" }).length === 2, "部品が両方消えた");
  ok(editedParts("a", "ご紹介です。よろしくお願いします", { intro: "ご紹介です", closing: "よろしくお願いします" }).length === 0, "部品が残る");
  const row = (id: string, a: string, sim: number): AixTextRow => ({ id: `${id}000000`, conversation_id: `c${id}0000000`, created_at: "2026-12-09T05:00:00Z", aix_action: a, ai_draft: d, sent_reply: d.replace("確認しました", "確かめたところ別のお部屋が出ていました"), ai_similarity: sim, is_full_rewrite: false, ai_components: null });
  const ts: AixTextTurn[] = [turnOf(row("1", "property_check_result_alternative", 0.5), true), turnOf(row("2", "property_check_result_alternative", 0.6), true), turnOf(row("3", "estimate_sheet", 0.99), true), turnOf(row("4", "viewing_invite", 0), false)];
  const g = weakGroups(ts, "takeuchi");
  ok(g.buttons[0]?.button === "property_check_result/alternative" && g.buttons[0].n === 2 && Math.abs(g.buttons[0].editSum - 0.9) < 1e-9, "竹内さんの番で並ぶ");
  ok(g.parts[0]?.key === "aix:property_check_result/alternative:本文", "部分の鍵");
  ok(weakGroups(ts, "all").buttons[0]?.button === "viewing_invite", "全員だと別");
  ok(g.buttons.find((b) => b.button === "estimate_sheet")?.edited === 0, "ほぼ直していない番は直した数に入れない");
  console.log(bad ? `✗ ${bad}件` : "✓ 全部");
  if (bad) process.exit(1);
}

async function main() {
  if (flag("self-test")) return selfTest();
  const h = Number(new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Tokyo", hour: "numeric", hour12: false }).format(new Date())) % 24;
  if (h >= 8 && h < 22 && !flag("force")) { console.log(`昼（JST ${h}時）は数えない（夜 22〜8時・--force で外す）`); return; }
  const days = Math.max(1, Number(arg("days", "30")) || 30);
  const nowMs = Date.now();
  const from = new Date(nowMs - days * 86_400_000).toISOString();
  const day = new Date(nowMs + 9 * 3600_000 - 12 * 3600_000).toISOString().slice(0, 10); // 晩の鍵（F と同じ）
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "");

  const rows: AixTextRow[] = [];
  for (let off = 0; ; off += 1000) {
    const { data, error } = await sb.from("ai_reply_examples").select("id, conversation_id, created_at, aix_action, ai_draft, sent_reply, ai_similarity, is_full_rewrite, ai_components")
      .like("entry_source", "aix%").gte("created_at", from).not("ai_draft", "is", null).not("sent_reply", "is", null).order("created_at").range(off, off + 999);
    if (error) { console.log(`読めない: ${error.message}`); return; }
    rows.push(...((data ?? []) as AixTextRow[]).filter((r) => r.conversation_id && !isTestConversation(r.conversation_id)));
    if ((data ?? []).length < 1000) break;
  }
  // 書き手（F と同じ: messages.staff_writer の一番近い送信）
  const convs = [...new Set(rows.map((r) => r.conversation_id))];
  const writerOf = new Map<string, Array<{ at: number; w: string }>>();
  for (let i = 0; i < convs.length; i += 100) {
    const { data, error } = await fetchAllRowsResult<{ conversation_id: string; created_at: string; staff_writer: string | null }>((a, b) => sb.from("messages").select("id, conversation_id, created_at, staff_writer").in("conversation_id", convs.slice(i, i + 100)).neq("sender", "customer").gte("created_at", from).order("id").range(a, b), { label: "aix-text-weak の書き手", enabled: true });
    if (error) { console.log(`書き手を読めない: ${error.message}＝書かない`); process.exitCode = 1; return; }
    for (const m of data ?? []) {
      const a = writerOf.get(m.conversation_id) ?? []; a.push({ at: Date.parse(m.created_at), w: String(m.staff_writer ?? "") }); writerOf.set(m.conversation_id, a);
    }
  }
  const nearest = (conv: string, at: string) => { const t = Date.parse(at); let best: { d: number; w: string } | null = null; for (const x of writerOf.get(conv) ?? []) { const d = Math.abs(x.at - t); if (!best || d < best.d) best = { d, w: x.w }; } return best && best.d < 3 * 3600_000 ? best.w : ""; };
  const turns = rows.map((r) => turnOf(r, nearest(r.conversation_id, r.created_at) === "takeuchi"));
  const nT = turns.filter((t) => t.takeuchi).length;
  console.log(`AIX の文 ${turns.length}番（竹内さん ${nT}）・直近${days}日・晩 ${day}`);
  const q: Array<Record<string, unknown>> = [];
  for (const w of ["takeuchi", "all"] as const) {
    const g = weakGroups(turns, w);
    console.log(`\n[${w}] ボタン・ピッカー（直した量の合計の順）`);
    for (const b of g.buttons.slice(0, 15)) console.log(`  ${b.button.padEnd(42)} 量 ${b.editSum.toFixed(2)}・${b.n}番・直した ${b.edited}・平均 ${b.meanEdit}${flag("list") ? `・例 ${b.examples.join(" / ")}` : ""}`);
    console.log(`[${w}] 部分`);
    for (const p of g.parts.slice(0, 15)) console.log(`  ${p.key.padEnd(52)} 量 ${p.editSum.toFixed(2)}・${p.n}番${flag("list") ? `・例 ${p.examples.join(" / ")}` : ""}`);
    for (const b of g.buttons.slice(0, 40)) q.push({ metric: `aix_text_weak:btn:${b.button}`.slice(0, 120), scope: w, value: Math.round(b.editSum * 100), n: b.n, detail: { edited: b.edited, mean_edit: b.meanEdit, examples: b.examples, days } });
    for (const p of g.parts.slice(0, 40)) q.push({ metric: `aix_text_weak:${p.key}`.slice(0, 120), scope: w, value: Math.round(p.editSum * 100), n: p.n, detail: { button: p.button, part: p.part, examples: p.examples, days } });
  }
  if (flag("write")) {
    const { error } = await sb.from("quality_daily").upsert(q.map((r) => ({ day, source: SOURCE, ...r })), { onConflict: "day,metric,scope" });
    console.log(error ? `quality_daily: ${error.message}` : `quality_daily に ${q.length}行（${day}）`);
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
