// scripts/audit-equip-coverage.ts — #479 物件の資料で設備の項目が読めているかを項目ごとに数える（作業員A・2026-11-30）
//   元: property_pickups.pdf_text（文字層）・property_sheet_facts の設備欄の写し（text_facts.equip_text・送った資料の画像から写した物）・
//       sent_image_properties.facts.equipment（送った画像1枚ごとの読みの設備の語）。
//   項目ごとに 厳しい読み（有る／無い）・言い換えなら読める（EQUIP_TEXT_LOOSE で上げる物）・推しだけ（竹内さんの決めが要る）・
//   話題の語だけ（読めていない候補）・書いていない を数える。読みは変えない・DB に書かない・LLM なし。
//   例は語の前後6字だけ（本文・人の名前は出さない）。DB の全件読みなので 22時〜翌8時だけ
// 実行: npx tsx --env-file=<.env.local> scripts/audit-equip-coverage.ts [--days=60] [--json=<file>] [--questions=<file>]
import { writeFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { parseListingEquipment, EQUIP_LABELS, type EquipKey } from "../app/lib/listing-equipment";
import { equipCoverageOf, tallyEquipCoverage, type CoverageTally, type EquipCoverage } from "../app/lib/listing-equipment-loose";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
export function nightOk(nowMs = Date.now()): boolean { const h = new Date(nowMs + 9 * 3600e3).getUTCHours(); return h >= 22 || h < 8; }

/** 竹内さんの決めが要る物（推しだけの項目・設置可の項目）の質問の下書き。数が minN 未満は聞かない */
export function equipQuestionsOf(tally: CoverageTally, minN = 3): string[] {
  const qs: string[] = [];
  for (const [k, v] of Object.entries(tally)) {
    const label = EQUIP_LABELS[k as EquipKey] ?? k;
    // 2026-11-30 竹内さんの決め（#479）で答え済み: 推しの書き方は「あり」（fill へ上げた）・独立洗面台は洗面台＋トイレと分かれている時だけ・「設置可」は付いている扱いにしない＝聞かない。
    //   残る推し（グリル付きコンロ＝IH もある）だけ聞く
    if (k === "washbasin") continue;
    if (v.hint_only >= minN) qs.push(`## ${label}（推しだけ ${v.hint_only}件）\n資料に「${(v.examples.hint_only ?? []).slice(0, 3).join("」「")}」の書き方があります。これを「${label}あり」と答えてよいですか（はい／いいえ／物件確認する）`);
    // 設置可の扱いは答え済み（EQUIP_INSTALL_ONLY_SPLIT・EQUIP_SCORE_INSTALL_ONLY）＝聞かない
  }
  return qs;
}

async function main() {
  if (!nightOk()) { console.log("DB の全件読みは 22時〜翌8時だけ"); return; }
  const days = Number(arg("days", "60")) || 60;
  const since = new Date(Date.now() - days * 864e5).toISOString();
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
  const pdfRows: EquipCoverage[] = []; const sheetRows: EquipCoverage[] = [];
  for (let from = 0; ; from += 500) {
    const { data, error } = await sb.from("property_pickups").select("id, pdf_text").gte("created_at", since).not("pdf_text", "is", null).order("id").range(from, from + 499);
    if (error) { console.log("property_pickups を引けない:", error.message); break; }
    for (const r of (data ?? []) as Array<{ pdf_text: string | null }>) {
      if (!r.pdf_text) continue;
      const eq = parseListingEquipment(r.pdf_text);
      if (!eq.hasText) continue;
      pdfRows.push(equipCoverageOf(r.pdf_text, eq.items));
    }
    if (!data || data.length < 500) break;
  }
  for (let from = 0; ; from += 500) {
    const { data, error } = await sb.from("property_sheet_facts").select("id, text_facts").like("unit_key", "eqtext|%").gte("created_at", since).order("id").range(from, from + 499);
    if (error) { console.log("property_sheet_facts を引けない:", error.message); break; }
    for (const r of (data ?? []) as Array<{ text_facts: { equip_text?: string } | null }>) {
      const s = String(r.text_facts?.equip_text ?? "").trim();
      if (s) sheetRows.push(equipCoverageOf(s));
    }
    if (!data || data.length < 500) break;
  }
  // 送った画像の読み（sent_image_properties.facts.equipment＝設備の語の正規形の並び）
  const sipRows: EquipCoverage[] = [];
  for (let from = 0; ; from += 500) {
    const { data, error } = await sb.from("sent_image_properties").select("image_url, facts").gte("created_at", since).not("facts", "is", null).order("created_at").order("image_url") /* 2026-12-01 夜: この表に id の列は無い（image_url・created_at で並べる） */.range(from, from + 499);
    if (error) { console.log("sent_image_properties を引けない:", error.message); break; }
    for (const r of (data ?? []) as Array<{ facts: { equipment?: string[] | null } | null }>) {
      const eqs = Array.isArray(r.facts?.equipment) ? r.facts!.equipment!.filter((x) => typeof x === "string") : [];
      if (eqs.length) sipRows.push(equipCoverageOf(eqs.join("・")));
    }
    if (!data || data.length < 500) break;
  }
  const pdf = tallyEquipCoverage(pdfRows), sheet = tallyEquipCoverage(sheetRows), sip = tallyEquipCoverage(sipRows);
  const line = (name: string, t: CoverageTally, n: number) => {
    console.log(`\n■ ${name}（${n}件）  項目: 有る/無い/言い換え/推し/話題だけ/書いていない（設置可）`);
    for (const [k, v] of Object.entries(t).sort((a, b) => (b[1].loose_fill + b[1].topic_only) - (a[1].loose_fill + a[1].topic_only))) {
      console.log(`- ${EQUIP_LABELS[k as EquipKey] ?? k}: ${v.strict_ok}/${v.strict_ng}/${v.loose_fill}/${v.hint_only}/${v.topic_only}/${v.absent}${v.installOnly ? `（${v.installOnly}）` : ""}${v.topic_only ? `  話題だけの例「${(v.examples.topic_only ?? []).slice(0, 2).join("」「")}」` : ""}`);
    }
  };
  console.log(`#479 設備の項目の読め方・${days}日`);
  line("資料の文字層 property_pickups.pdf_text", pdf, pdfRows.length);
  line("画像から写した設備欄 property_sheet_facts", sheet, sheetRows.length);
  line("送った画像の読みの設備の語 sent_image_properties.facts", sip, sipRows.length);
  const now = new Date().toISOString();
  const json = arg("json"); if (json) { writeFileSync(json, JSON.stringify({ builtAt: now, days, pdf: { n: pdfRows.length, tally: pdf }, sheet: { n: sheetRows.length, tally: sheet }, sentImage: { n: sipRows.length, tally: sip } })); console.log(`書いた: ${json}`); }
  const qf = arg("questions");
  if (qf) {
    const merged = tallyEquipCoverage([...pdfRows, ...sheetRows, ...sipRows]);
    const qs = equipQuestionsOf(merged);
    writeFileSync(qf, `# 竹内さんへの確認の下書き（#479 設備の読み・作業員A・${now.slice(0, 10)}・統括役が出すか決める）\n元: 資料の文字層 ${pdfRows.length}件＋画像の設備欄 ${sheetRows.length}件＋送った画像の読み ${sipRows.length}件（${days}日）\n\n${qs.join("\n\n") || "（聞く物なし）"}\n`);
    console.log(`書いた: ${qf}（${qs.length}問）`);
  }
}
if (require.main === module) void main();
