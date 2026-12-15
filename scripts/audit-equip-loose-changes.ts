// scripts/audit-equip-loose-changes.ts — EQUIP_TEXT_LOOSE の on で答えが変わる項目を、本番の資料に当てて全部並べる（読むだけ・DB を書かない・LLM なし）
// 2026-12-15 作業員W2（統括役・振り分け (a) の「目読みの後に上げる」3本の1つ）
//   本番の道（equipment-answer-server）と同じ順で読む: 文字層は parseListingEquipment → downgradeNegatedItems、画像の設備欄の写しは textItemsFromSheetText。
//   その上で fillLoosePartial（on の時だけ効く）が「記載なし→有る」に上げる項目を、当たった語の前後 12字と一緒に出す（目で「本当に有ると書いてあるか」を読む）。
//   同じ（項目・前後の字）は1行にまとめて回数を付ける。資料の本文全体・物件名は出さない。DB の全件読みなので 22時〜翌8時だけ（--force で外す）
// 実行: npx tsx --env-file=.env.local scripts/audit-equip-loose-changes.ts [--days=30] [--max=30] [--json=<file>]
import { writeFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { parseListingEquipment, downgradeNegatedItems, EQUIP_LABELS, type EquipKey, type EquipFact } from "../app/lib/listing-equipment";
import { fillLoosePartial } from "../app/lib/listing-equipment-loose";
import { textItemsFromSheetText, type SheetEquipText } from "../app/lib/equipment-question";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const nightOk = () => { const h = new Date(Date.now() + 9 * 3600e3).getUTCHours(); return h >= 22 || h < 8; };
const scope = (s: string) => s.normalize("NFKC").replace(/\s+/g, "");
function around(raw: string, word: string, w = 12): string {
  const t = scope(raw); const i = t.indexOf(word);
  return i < 0 ? word : `${t.slice(Math.max(0, i - w), i)}【${word}】${t.slice(i + word.length, i + word.length + w)}`;
}

(async () => {
  if (!nightOk() && !process.argv.includes("--force")) { console.log("DB の全件読みは 22時〜翌8時だけ（--force で外す）"); return; }
  const days = Number(arg("days", "30")) || 30; const max = Number(arg("max", "30")) || 30;
  const since = new Date(Date.now() - days * 864e5).toISOString();
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { auth: { persistSession: false } });
  type Hit = { key: EquipKey; ctx: string; src: "pdf" | "sheet"; ids: string[] };
  const hits = new Map<string, Hit>();
  let docs = 0, docsChanged = 0, items = 0;
  const take = (src: "pdf" | "sheet", id: string, raw: string, base: Partial<Record<EquipKey, EquipFact>> | null) => {
    if (!base) return;
    docs++;
    const lf = fillLoosePartial(base, raw);
    if (!lf.filled.length) return;
    docsChanged++;
    for (const k of lf.filled) {
      items++;
      const ev = String(lf.items?.[k]?.evidence ?? "");
      const ctx = k === "washbasin" ? ev : around(raw, ev.split("＋")[0] || ev);
      const key = `${k}|${ctx}`;
      const h = hits.get(key) ?? { key: k, ctx, src, ids: [] };
      h.ids.push(id); hits.set(key, h);
    }
  };
  for (let from = 0; ; from += 500) {
    const { data, error } = await sb.from("property_pickups").select("id, pdf_text").gte("created_at", since).not("pdf_text", "is", null).order("id").range(from, from + 499);
    if (error) { console.log("property_pickups:", error.message); break; }
    for (const r of (data ?? []) as Array<{ id: number | string; pdf_text: string | null }>) {
      const raw = String(r.pdf_text ?? ""); const eq = parseListingEquipment(raw);
      if (!eq.hasText) continue;
      take("pdf", `#${r.id}`, raw, downgradeNegatedItems(eq.items, raw));
    }
    if (!data || data.length < 500) break;
  }
  for (let from = 0; ; from += 500) {
    const { data, error } = await sb.from("property_sheet_facts").select("id, text_facts").like("unit_key", "eqtext|%").gte("created_at", since).order("id").range(from, from + 499);
    if (error) { console.log("property_sheet_facts:", error.message); break; }
    for (const r of (data ?? []) as Array<{ id: number | string; text_facts: SheetEquipText | null }>) {
      const raw = String(r.text_facts?.equip_text ?? ""); if (!raw.trim()) continue;
      take("sheet", `s${r.id}`, raw, textItemsFromSheetText(r.text_facts));
    }
    if (!data || data.length < 500) break;
  }
  const list = [...hits.values()].sort((a, b) => b.ids.length - a.ids.length);
  const byKey = new Map<string, number>(); for (const h of list) byKey.set(h.key, (byKey.get(h.key) ?? 0) + h.ids.length);
  console.log(`EQUIP_TEXT_LOOSE（${days}日）: 資料 ${docs}件・on で変わる資料 ${docsChanged}件・上がる項目 ${items}（形 ${list.length}）`);
  console.log(`  項目ごと: ${[...byKey].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${EQUIP_LABELS[k as EquipKey] ?? k} ${n}`).join("・")}`);
  console.log(`\n目で読む（多い形から ${Math.min(max, list.length)}件・【】が当たった語・「本当に有ると書いてあるか」を読む）:`);
  for (const h of list.slice(0, max)) console.log(`  ${String(h.ids.length).padStart(3)}回 ${(EQUIP_LABELS[h.key] ?? h.key).padEnd(8)} ${h.src} ${h.ctx}  例 ${h.ids.slice(0, 2).join(",")}`);
  const json = arg("json"); if (json) writeFileSync(json, JSON.stringify({ days, docs, docsChanged, items, list }, null, 1));
})().catch((e) => { console.error(e); process.exit(1); });
