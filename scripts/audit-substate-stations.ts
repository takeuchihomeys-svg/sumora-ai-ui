// scripts/audit-substate-stations.ts — 細かい状態の一致（状態の置き場の駅と、その番の駅が合うか）を手元の照らしの json で数える（#804・2026-11-27 作業員A）
//   LLM も DB も使わない。json は audit-route-progress-takeuchi.ts --json の出力（sub1・node・branch・sentBefore）。
//   数えるもの: 今（網のまま）／SUBSTATE_CONTEXT（前提で落とす）／＋出てよい駅を複数（SUBSTATE_MULTI_STATION）の一致。--show で外れと新しく当たった番を出す
//   実行: npx tsx scripts/audit-substate-stations.ts <json> [--show] [--before=YYYY-MM-DD] [--exclude=<足す駅を選んだ json>] [--writer=takeuchi]
import { readFileSync } from "node:fs";
import { SUBSTATES } from "../app/lib/apply-route-substate";
import { SUBSTATE_NEEDS } from "../app/lib/substate-context";
import { substateStationsOf } from "../app/lib/apply-route-substate";

type Row = { conv: string; at: string; writer?: string | null; node: string | null; branch: string | null; act: string | null; sub1: string | null; sentBefore?: Record<string, unknown> };
const path = process.argv.find((a) => a.endsWith(".json") && !a.startsWith("--"))!;
const show = process.argv.includes("--show");
// 2026-11-27 統括役: 足す駅を選んだ60日の外で確かめる（--before=YYYY-MM-DD でその日より前の番だけ・--exclude=<json> でその json にある番を外す）
const before = process.argv.find((a) => a.startsWith("--before="))?.slice(9) ?? null;
const exclFile = process.argv.find((a) => a.startsWith("--exclude="))?.slice(10) ?? null;
const writer = process.argv.find((a) => a.startsWith("--writer="))?.slice(9) ?? null; // --all-writers の json を竹内さん本人の番だけで数える時は --writer=takeuchi
const excl = new Set(exclFile ? (JSON.parse(readFileSync(exclFile, "utf8")) as Row[]).map((r) => `${r.conv}@${r.at}`) : []);
const rows = (JSON.parse(readFileSync(path, "utf8")) as Row[]).filter((r) => r.sub1 && (!before || r.at < before) && (!writer || (r.writer ?? "takeuchi") === writer) && !excl.has(`${r.conv}@${r.at}`));
const atOf = (id: string) => SUBSTATES.find((s) => s.id === id)?.at ?? null;
const ctxOf = (r: Row) => ({ estimateSent: !!r.sentBefore?.estimate_sheet, propertiesSent: !!(r.sentBefore?.property_send || r.sentBefore?.property_recommendation) });
const here = (r: Row, st: readonly string[]) => st.some((s) => s === r.node || s === r.branch);
let base = 0, ctxN = 0, ctxHit = 0, multiHit = 0;
const miss = new Map<string, number>(); const newly: Row[] = [];
for (const r of rows) {
  const at = atOf(r.sub1!); const hitBase = !!at && here(r, [at]);
  if (hitBase) base++;
  const dropped = (SUBSTATE_NEEDS[r.sub1!] ?? []).some((k) => !ctxOf(r)[k]);
  if (dropped) continue;
  ctxN++; if (hitBase) ctxHit++;
  const multi = here(r, substateStationsOf(r.sub1!, { SUBSTATE_MULTI_STATION: "on" }));
  if (multi) multiHit++;
  if (multi && !hitBase) newly.push(r);
  if (!multi) { const k = `${r.sub1}（置き場 ${at}）× 駅 ${r.node}${r.branch ? `/${r.branch}` : ""}`; miss.set(k, (miss.get(k) ?? 0) + 1); }
}
const pct = (a: number, b: number) => (b ? `${((100 * a) / b).toFixed(1)}%` : "—");
console.log(JSON.stringify({ 状態のある番: rows.length, 今の一致: `${base}/${rows.length}（${pct(base, rows.length)}）`, 前提つき: `${ctxHit}/${ctxN}（${pct(ctxHit, ctxN)}）`, 出てよい駅を複数: `${multiHit}/${ctxN}（${pct(multiHit, ctxN)}）`, 新しく当たった番: newly.length }));
if (show) {
  console.log("残る外れ（状態×駅・多い順）:"); for (const [k, n] of [...miss].sort((a, b) => b[1] - a[1])) console.log(`  ${n}  ${k}`);
  console.log("新しく当たった番（竹内さんの一手と並べる）:"); for (const r of newly) console.log(`  ${r.conv} ${r.at.slice(0, 16)} ${r.sub1} @ ${r.node}${r.branch ? `/${r.branch}` : ""} → 一手 ${r.act}`);
}

// 2026-12-07 作業員A（朝の自己改善「芯: 作ったのに回っていない」・統括役の頼み）: 土台の表 route.now の物差し route:substate_mismatch_v2 を
//   どこも書いていなかった（metric-map と foundation-table に名前だけ・この台本は数えるだけで書かない・晩の仕事の名簿にも無い）→ --write で quality_daily に書く。
//   value＝今の網のままの食い違いの割合（%・0 に向かう）・n＝状態のある番（竹内さん本人）。前提つき・複数駅の数は source に残す。DB は書くだけ・LLM なし
if (process.argv.includes("--write")) {
  (async () => {
    const { createClient } = await import("@supabase/supabase-js");
    const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "", { auth: { persistSession: false } });
    const day = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
    const value = rows.length ? Math.round((1000 * (rows.length - base)) / rows.length) / 10 : null;
    const row = { day, metric: "route:substate_mismatch_v2", scope: "takeuchi", value, n: rows.length,
      source: `scripts/audit-substate-stations.ts（作業員A・#619/#804）・今の一致 ${base}/${rows.length}・前提つき ${ctxHit}/${ctxN}・複数駅 ${multiHit}/${ctxN}` };
    const { error } = await sb.from("quality_daily").upsert([row], { onConflict: "day,metric,scope" });
    if (error) throw error;
    console.log(`quality_daily に書いた: route:substate_mismatch_v2 = ${value}%（n=${rows.length}・${day}）`);
  })().catch((e) => { console.error(e); process.exit(1); });
}
