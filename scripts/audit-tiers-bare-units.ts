// scripts/audit-tiers-bare-units.ts — CONDITION_TIERS_BARE_UNITS の on で条件の段（フォームの欄の読み）が変わる物を、本番のフォームに当てて並べる（読むだけ・DB を書かない・LLM なし）
// 2026-12-15 作業員W2（統括役・振り分け (a) の「目読みの後に上げる」3本の1つ）
//   このスイッチが効く所は2つ: ①条件の段（condition-tiers.buildConditionTiers のフォームの道・家賃／初期費用／間取りの広さ／築年数／徒歩の単位の無い数）
//   ②検索の見立ての家賃（search-condition-view.rentBasisOf）＝既にある scripts/audit-search-view-bare.ts で見る（12/12 作業員N の当て直しで誤り0）。
//   ここは①: お客様の埋まったフォームの通ごとに、off と on の段の部品（項目・強さ・字・数）を比べ、変わった欄の答えの字と off／on の数を出す。
//   欄の答えの字だけ（名前・会話の id は出さない・会話は頭8字）。DB の全件読みなので 22時〜翌8時だけ（--force で外す）
// 実行: npx tsx --env-file=.env.local scripts/audit-tiers-bare-units.ts [--days=60] [--max=30] [--json=<file>]
import { writeFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { analyzeSumoraForm } from "../app/lib/condition-format";
import { buildConditionTiers, formValuesForTiers, type CondPart } from "../app/lib/condition-tiers";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const nightOk = () => { const h = new Date(Date.now() + 9 * 3600e3).getUTCHours(); return h >= 22 || h < 8; };
const ITEMS = new Set(["rent", "initial_cost", "floor_plan", "floor_area", "building_age", "walk"]);
const FIELD_OF: Record<string, string> = { rent: "rent", initial_cost: "initial_cost", floor_plan: "floor_plan", floor_area: "floor_plan", building_age: "building_age", walk: "walk" };
const show = (p: CondPart) => `${p.item}:${p.strength}「${p.text}」${p.norm ? JSON.stringify(p.norm) : ""}`;
const BASE = { PROPERTY_CONDITION_TIERS: "on" } as Record<string, string>;

(async () => {
  if (!nightOk() && !process.argv.includes("--force")) { console.log("DB の全件読みは 22時〜翌8時だけ（--force で外す）"); return; }
  const days = Number(arg("days", "60")) || 60; const max = Number(arg("max", "30")) || 30;
  const since = new Date(Date.now() - days * 864e5).toISOString();
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { auth: { persistSession: false } });
  const rows: Array<{ conversation_id: string; text: string | null; created_at: string }> = [];
  for (let from = 0; from < 20000; from += 1000) {
    const { data, error } = await sb.from("messages").select("conversation_id, text, created_at").eq("sender", "customer").gte("created_at", since)
      .or("text.ilike.%ご希望家賃%,text.ilike.%ご入居時期%,text.ilike.%ご希望間取り%").order("created_at", { ascending: false }).range(from, from + 999);
    if (error) { console.error(error.message); process.exit(1); }
    rows.push(...((data ?? []) as typeof rows));
    if (!data || data.length < 1000) break;
  }
  let forms = 0, changed = 0;
  const byItem = new Map<string, number>();
  const cases: Array<{ conv: string; at: string; field: string; answer: string; off: string[]; on: string[] }> = [];
  for (const r of rows) {
    if (/^\s*\[(?:画像|動画|ファイル)\]/.test(String(r.text ?? ""))) continue;
    const fv = formValuesForTiers(analyzeSumoraForm(r.text));
    if (!fv) continue;
    forms++;
    const off = buildConditionTiers({ form: fv, env: { ...BASE, CONDITION_TIERS_BARE_UNITS: "off" } });
    const on = buildConditionTiers({ form: fv, env: { ...BASE, CONDITION_TIERS_BARE_UNITS: "on" } });
    let any = false;
    for (const item of ITEMS) {
      const a = (off?.parts ?? []).filter((p) => p.item === item).map(show);
      const b = (on?.parts ?? []).filter((p) => p.item === item).map(show);
      if (a.join("|") === b.join("|")) continue;
      any = true; byItem.set(item, (byItem.get(item) ?? 0) + 1);
      cases.push({ conv: r.conversation_id.slice(0, 8), at: r.created_at.slice(5, 16), field: item, answer: String(fv[FIELD_OF[item]] ?? "").replace(/\s+/g, " ").slice(0, 60), off: a, on: b });
    }
    const ua = (off?.unread ?? []).join("|"), ub = (on?.unread ?? []).join("|");
    if (ua !== ub) { any = true; byItem.set("unread", (byItem.get("unread") ?? 0) + 1); cases.push({ conv: r.conversation_id.slice(0, 8), at: r.created_at.slice(5, 16), field: "unread", answer: "", off: off?.unread ?? [], on: on?.unread ?? [] }); }
    if (any) changed++;
  }
  console.log(`CONDITION_TIERS_BARE_UNITS（${days}日・フォームの通 ${forms}）: 段が変わる通 ${changed}・変わる欄 ${cases.length}（${[...byItem].map(([k, v]) => `${k} ${v}`).join("・")}）`);
  console.log(`\n目で読む（${Math.min(max, cases.length)}件・欄の答え → off の部品 ／ on の部品。誤り＝on の数がお客様の書いた意味と違う）:`);
  for (const c of cases.slice(0, max)) console.log(`--- ${c.conv} ${c.at} ${c.field}「${c.answer}」\n    off ${c.off.join(" ／ ") || "（なし）"}\n    on  ${c.on.join(" ／ ") || "（なし）"}`);
  console.log("\n※ 検索の見立ての家賃（②）は scripts/audit-search-view-bare.ts --days=60 を続けて流す");
  const json = arg("json"); if (json) writeFileSync(json, JSON.stringify({ days, forms, changed, cases }, null, 1));
})().catch((e) => { console.error(e); process.exit(1); });
