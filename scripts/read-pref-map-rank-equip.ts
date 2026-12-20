// scripts/read-pref-map-rank-equip.ts — こだわりの地図の ⑤'（PREF_MAP_RANK・🌟）と ⑦（PREF_MAP_EQUIP・設備の希望の強さ）を本番の行で off と on に並べて読む
//
// 2026-12-10 作業員L2代目（統括役の頼み・作業員C の束C から）: この2本は brain-exam の道（brain-core・generate-reply）に乗らない
//   （RANK は merge-pdfs の🌟の pickup-rank.loadRankConditions だけ・EQUIP は売上サポの判定・設備の付け直しだけ）＝晩の束の試験では差が出ない。
//   昼の読みで確かめる台本。どちらも本番の関数をそのまま使う（地図の1行＝prefMapRankLine・設備＝buildBatchEquipment に地図を渡すか渡さないか）。
//
//   ① RANK（DB だけ）: 直近の売上サポの回（batch）ごとに、🌟の条件の文の off（今の本番）と on（地図の1行を足す）を並べる。
//      地図の1行はお客様の字を含むので maskPII を通してから出す（本番の withPrefMapRankLine と同じ）。
//   ② RANK の DeepSeek（--rank-llm の時だけ）: 同じ回の要約で rankWithDeepSeek を off と on で1回ずつ呼び、🌟の番号が変わるかを見る。
//      渡す条件の文は off も on も maskPII を通す（個人情報は渡さない）。物件の要約は物件の資料の字（個人情報なし）。
//   ③ EQUIP（決定論・費用0）: 同じ回の資料で設備の照合を地図なし／ありで作り、希望の強さ（strong/soft）と強い NG（strongNg）・判定の札の違いを出す。
//
//   DB に書かない。LLM は --rank-llm の時だけ（DeepSeek・回ごとに2回）。テストの入口（setupLlmTest）を通す。
//   実行: LLM_TEST_MODE=deepseek-all npx tsx --env-file=.env.local scripts/read-pref-map-rank-equip.ts [--days=14] [--n=8] [--rank-llm]
//   出す物: 顧客は id8 だけ（名前・電話は出さない）
import { createClient } from "@supabase/supabase-js";
import { setupLlmTest } from "./lib/llm-test-harness";
import { readPrefMap, type PrefMap } from "../app/lib/pref-map";
import { prefMapRankLine } from "../app/lib/pref-map-use";
import { maskPII } from "../app/lib/pii-mask";
import { buildBatchEquipment } from "../app/lib/pickup-equipment";
import type { CustomerConditionsLike } from "../app/lib/listing-equipment";

const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split("=").slice(1).join("=") ?? null;
const DAYS = Number(arg("days") ?? 14);
const N = Number(arg("n") ?? 8);
const RANK_LLM = process.argv.includes("--rank-llm");

type Pick = { id: number; batch_id: string; property_customer_id: string | null; created_at: string; summary_text: string | null; pdf_text: string | null; reason_codes: string[] | null; rank: number | null };

async function main() {
  if (RANK_LLM) await setupLlmTest("read-pref-map-rank-equip");
  // 本番の判定と同じ線で読む: 地図の読み・条件の文は env の段に関係なく直接作る（スイッチの段の読みを挟まない）
  process.env.PREF_MAP_RANK = "off";
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "");
  const since = new Date(Date.now() - DAYS * 864e5).toISOString();
  const { data, error } = await sb.from("property_pickups").select("id, batch_id, property_customer_id, created_at, summary_text, pdf_text, reason_codes, rank")
    .gte("created_at", since).not("property_customer_id", "is", null).order("created_at", { ascending: false }).limit(1500);
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as Pick[];
  // 顧客ごとに一番新しい行（そこから 30分以内を1回分とみる）
  const latest = new Map<string, string>();
  for (const r of rows) if (r.property_customer_id && !latest.has(r.property_customer_id)) latest.set(r.property_customer_id, r.batch_id);
  const ids = [...latest.keys()];
  const { data: pcs } = await sb.from("property_customers").select("id, condition_tiers, preferences, ng_points, other_requests, additional_conditions, structure_types, floor_min").in("id", ids.slice(0, 300));
  const pcById = new Map(((pcs ?? []) as Array<Record<string, unknown> & { id: string }>).map((p) => [p.id, p]));
  const { loadRankConditions, buildRankPrompt, rankWithDeepSeek } = await import("../app/lib/pickup-rank");
  const { applyEquipmentMatch } = await import("../app/lib/property-brain");

  let seen = 0, withLine = 0, rankChanged = 0, rankSame = 0, rankFail = 0, eqWantDiff = 0, eqStrongNgDiff = 0, eqCodeDiff = 0, eqRows = 0;
  for (const [pcId, batch] of latest) {
    if (seen >= N) break;
    const pc = pcById.get(pcId);
    const map: PrefMap | null = readPrefMap((pc ?? null) as { condition_tiers?: unknown } | null);
    if (!pc || !map || !map.items.length) continue;
    // batch_id は1件ごとに別（12/10 本番で確かめ）＝同じ顧客の一番新しい行から 30分以内の行を1回分とみる
    const t0 = Date.parse(rows.find((r) => r.batch_id === batch)!.created_at);
    const inBatch = rows.filter((r) => r.property_customer_id === pcId && t0 - Date.parse(r.created_at) <= 30 * 60e3).sort((a, b) => a.id - b.id).slice(0, 10);
    if (inBatch.length < 2) continue;
    seen++;
    const id8 = pcId.slice(0, 8);
    console.log(`\n■ 顧客 ${id8}・回（${inBatch[0].created_at.slice(0, 16)}・${inBatch.length}件・地図の項目 ${map.items.length}）`);

    // ① RANK: 条件の文 off／on
    const base = await loadRankConditions(pcId, null);
    const line = prefMapRankLine(map);
    const lineMasked = line ? maskPII(line) : "";
    if (lineMasked) withLine++;
    const offCond = base ? maskPII(base) : null;
    const onCond = lineMasked ? (offCond ? `${offCond}\n${lineMasked}` : lineMasked) : offCond;
    console.log(`  🌟 条件の文 off: ${offCond ? `${Array.from(offCond).length}字` : "（無し）"}／on で足す1行: ${lineMasked || "（地図の1行が空＝変わらない）"}`);

    // ② RANK の DeepSeek（off と on で1回ずつ）
    if (RANK_LLM && lineMasked) {
      const summaries = inBatch.map((r, i) => `【${i + 1}】${String(r.summary_text ?? "").trim() || "(要約なし)"}`);
      const [a, b] = [await rankWithDeepSeek(buildRankPrompt(summaries, offCond)), await rankWithDeepSeek(buildRankPrompt(summaries, onCond))];
      if (!a || !b) { rankFail++; console.log(`  🌟 DeepSeek: 読めず（off ${JSON.stringify(a)}・on ${JSON.stringify(b)}）`); }
      else {
        const same = JSON.stringify(a.slice(0, 3)) === JSON.stringify(b.slice(0, 3));
        if (same) rankSame++; else rankChanged++;
        console.log(`  🌟 DeepSeek: off ${JSON.stringify(a)} → on ${JSON.stringify(b)}${same ? "（上位3つ同じ）" : "（変わった）"}`);
      }
    }

    // ③ EQUIP: 地図なし／あり
    const eqRowsIn = inBatch.map((r) => ({ key: r.id, pdfText: r.pdf_text, label: `#${r.id}` }));
    const off = buildBatchEquipment(eqRowsIn, pc as CustomerConditionsLike, null);
    const on = buildBatchEquipment(eqRowsIn, pc as CustomerConditionsLike, map);
    const wantStr = (w: { key: string; mode: string; strong: boolean; soft: boolean }) => `${w.key}:${w.mode}${w.strong ? "!" : ""}${w.soft ? "~" : ""}`;
    const wOff = off.wants.wants.map(wantStr).join(" "), wOn = on.wants.wants.map(wantStr).join(" ");
    if (wOff !== wOn) eqWantDiff++;
    console.log(`  設備の希望（!=強い ~=ゆるい）: off [${wOff || "なし"}]${wOff === wOn ? "（on も同じ）" : ` → on [${wOn}]`}`);
    for (let i = 0; i < off.rows.length; i++) {
      const ro = off.rows[i], rn = on.rows[i]; eqRows++;
      const src = inBatch.find((r) => r.id === Number(ro.key));
      const jo = applyEquipmentMatch({ reasonCodes: src?.reason_codes ?? [] }, ro.match, null);
      const jn = applyEquipmentMatch({ reasonCodes: src?.reason_codes ?? [] }, rn.match, null);
      const co = `${jo.verdict} ${JSON.stringify(jo.reasonCodes.filter((c) => c.startsWith("EQUIP_")))}`, cn = `${jn.verdict} ${JSON.stringify(jn.reasonCodes.filter((c) => c.startsWith("EQUIP_")))}`;
      if (ro.match.strongNg !== rn.match.strongNg) eqStrongNgDiff++;
      if (co !== cn) eqCodeDiff++;
      if (ro.match.strongNg !== rn.match.strongNg || co !== cn) console.log(`    #${ro.key}: 強いNG ${ro.match.strongNg}→${rn.match.strongNg}・札 ${co} → ${cn}`);
    }
  }
  console.log(`\n=== まとめ（直近 ${DAYS}日・顧客 ${seen}人）`);
  console.log(`RANK: 地図の1行が足された ${withLine}/${seen}${RANK_LLM ? `・🌟 上位3つが変わった ${rankChanged}・同じ ${rankSame}・読めず ${rankFail}（DeepSeek ${2 * (rankChanged + rankSame + rankFail)}回）` : "（--rank-llm で🌟の DeepSeek も比べる）"}`);
  console.log(`EQUIP: 希望の強さが変わった顧客 ${eqWantDiff}/${seen}・行 ${eqRows} のうち 強いNG が変わった ${eqStrongNgDiff}・判定の札が変わった ${eqCodeDiff}`);
}
main().catch((e) => { console.error(e); process.exit(1); });
