// scripts/audit-pref-map-columns-sync.ts — PREF_MAP_COLUMNS_SYNC を on にした時に、地図がどう変わるかを数える（読むだけ・書かない・作業員W3・2026-12-15）
//
// 全員の property_customers を読む（重い読み＝8時より前か22時より後だけ）。1人ずつ pref-map-columns-sync.prefMapColumnsSync を当てて:
//   ・地図が変わる人数（地図なし→作る／地図あり→付け直す）と、項目の変わり（add・strength・quote・remove）の数
//   ・判定（PREF_MAP_JUDGE・all）と段（PREF_MAP_TIERS・all）の効きが変わる物＝必須・NG が増える／減る項目の数（ここが要確認の芯）
//   ・ブレイン・発言の項目（src≠columns）と要確認の項目が変わった数（0 でなければ止める＝直しの誤り）
// 顧客名は出さない（id の頭8字だけ）。お客様の条件の字は画面に出さない（項目と強さだけ）。
// 使い方: npx tsx --env-file=.env.local scripts/audit-pref-map-columns-sync.ts [--show=10] [--json=<出力先>]
import { createClient } from "@supabase/supabase-js";
import { writeFileSync } from "node:fs";
import { prefMapColumnsSync, SYNC_COLUMNS, type SyncRow } from "../app/lib/pref-map-columns-sync";
import { enterSwitchStage } from "../app/lib/switch-stage";
import { useProdStages } from "./lib/prod-stages";

const argv = process.argv.slice(2);
const arg = (k: string) => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? "";
const SHOW = Number(arg("show") || 10);

(async () => {
  enterSwitchStage((await useProdStages({ label: "audit-pref-map-columns-sync", strict: true })).ctx!);
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "");
  const cols = `id,status,condition_tiers,${SYNC_COLUMNS.join(",")}`;
  const rows: Array<SyncRow & { id: string }> = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await sb.from("property_customers").select(cols).order("id").range(from, from + 999);
    if (error) throw error;
    rows.push(...((data ?? []) as unknown as Array<SyncRow & { id: string }>));
    if (!data || data.length < 1000) break;
  }
  const at = new Date().toISOString();
  const why: Record<string, number> = {}, kinds: Record<string, number> = {};
  let strongUp = 0, strongDown = 0, nonColumnsTouched = 0;
  const examples: string[] = [];
  const out: Array<{ id8: string; why: string; changes: string[] }> = [];
  for (const r of rows) {
    const s = prefMapColumnsSync(r, at);
    why[s.why] = (why[s.why] ?? 0) + 1;
    if (!s.next) continue;
    for (const c of s.changes) kinds[c.kind] = (kinds[c.kind] ?? 0) + 1;
    const strong = (x?: string) => x === "must" || x === "ng";
    for (const c of s.changes) {
      if ((c.kind === "add" || c.kind === "strength") && strong(c.to) && !strong(c.from)) strongUp++;
      if ((c.kind === "remove" || c.kind === "strength") && strong(c.from) && !strong(c.to)) strongDown++;
    }
    // 守りの確かめ: src≠columns・要確認の項目は前と同じか
    for (const x of s.prev?.items ?? []) {
      if (x.src === "columns" && !x.needs_check) continue;
      const y = s.next.items.find((z) => z.item === x.item);
      if (JSON.stringify(y) !== JSON.stringify(x)) nonColumnsTouched++;
    }
    const line = s.changes.map((c) => `${c.item}:${c.kind}${c.from && c.kind !== "quote" ? `(${c.from}→${c.to ?? "-"})` : c.to && c.kind === "add" ? `(${c.to})` : ""}`);
    out.push({ id8: r.id.slice(0, 8), why: s.why, changes: line });
    if (examples.length < SHOW) examples.push(`  ${r.id.slice(0, 8)} ${s.why}: ${line.join("・")}`);
  }
  console.log(`■ こだわりの地図の列からの付け直し（dry-run・書かない）: 読んだ ${rows.length}人・変わる ${out.length}人`);
  console.log(`  人ごと: ${Object.entries(why).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join("・")}`);
  console.log(`  項目の変わり: ${Object.entries(kinds).map(([k, v]) => `${k} ${v}`).join("・") || "なし"}`);
  console.log(`  判定・段の効きが変わる: 必須・NG が増える ${strongUp}項目／減る ${strongDown}項目`);
  console.log(`  ブレイン・発言・要確認の項目が変わった: ${nonColumnsTouched}（0 でなければ止める）`);
  if (examples.length) console.log(examples.join("\n"));
  if (arg("json")) writeFileSync(arg("json"), JSON.stringify({ at, n: rows.length, changed: out.length, why, kinds, strongUp, strongDown, nonColumnsTouched, rows: out }, null, 1));
  if (nonColumnsTouched) process.exit(2);
})().catch((e) => { console.error(e); process.exit(1); });
