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
import { strongChangesOf, causeOf, type CauseClass, type HistRow } from "./lib/pref-map-sync-cause"; // 2026-12-16 作業員W3（#1391 の (4)）: 必須・NG の増減が列の本当の変わりからか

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
  const strongPcs: Array<{ id: string; hasMap: boolean; mapAt: string | null; items: Array<{ item: string; dir: "up" | "down"; since: string | null; from?: string; to?: string }> }> = [];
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
    const sc = strongChangesOf(s.changes);
    if (sc.length) strongPcs.push({ id: r.id, hasMap: !!s.prev, mapAt: s.prev?.at ?? null, items: sc.map((c) => ({ item: c.item, dir: c.dir, since: (s.prev?.items.find((x) => x.item === c.item)?.at) ?? s.prev?.at ?? null, from: c.from, to: c.to })) });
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
  // (4) 必須・NG の増減が、地図の時刻より後に列が本当に変わった客だけか（property_condition_history を増減のある客の分だけ読む）
  const hist = new Map<string, HistRow[]>();
  const ids = strongPcs.filter((x) => x.hasMap).map((x) => x.id);
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error } = await sb.from("property_condition_history").select("property_customer_id,changed_field,created_at").in("property_customer_id", ids.slice(i, i + 100)).limit(10000);
    if (error) throw error;
    for (const h of (data ?? []) as Array<HistRow & { property_customer_id: string }>) { const a = hist.get(h.property_customer_id) ?? []; a.push(h); hist.set(h.property_customer_id, a); }
  }
  const cause: Record<CauseClass, { up: number; down: number; pcs: Set<string> }> = { new_map: { up: 0, down: 0, pcs: new Set() }, direct: { up: 0, down: 0, pcs: new Set() }, text: { up: 0, down: 0, pcs: new Set() }, none: { up: 0, down: 0, pcs: new Set() } };
  const causeRows: Array<{ id: string; cls: CauseClass; item: string; dir: string; from?: string; to?: string; cols: string[] }> = [];
  for (const pc of strongPcs) for (const it of pc.items) {
    const h = hist.get(pc.id) ?? [];
    const cls = causeOf(it.item, it.since, h, pc.hasMap);
    cause[cls][it.dir === "up" ? "up" : "down"]++; cause[cls].pcs.add(pc.id);
    const t0 = it.since ? Date.parse(it.since) : NaN;
    causeRows.push({ id: pc.id, cls, item: it.item, dir: it.dir, from: it.from, to: it.to, cols: [...new Set(h.filter((x) => !Number.isFinite(t0) || Date.parse(x.created_at) >= t0).map((x) => x.changed_field))] });
  }
  console.log(`  (4) 必須・NG の増減の出所: ${(Object.keys(cause) as CauseClass[]).map((k) => `${k} 増${cause[k].up}・減${cause[k].down}（${cause[k].pcs.size}人）`).join("／")}`);
  console.log("      new_map=地図なしの客に作る・direct=その項目の列が地図の後に変わった・text=自由文の列だけ変わった・none=列の変わり無し（読みの変わり＝目で読む）");
  for (const k of ["none", "text", "direct", "new_map"] as CauseClass[]) for (const c of causeRows.filter((x) => x.cls === k).slice(0, SHOW)) console.log(`  [${k}] ${c.id.slice(0, 8)} ${c.item} ${c.dir === "up" ? "増" : "減"}（${c.from ?? "-"}→${c.to ?? "-"}）・地図の後に変わった列: ${c.cols.join(",") || "なし"}`);
  if (arg("json")) writeFileSync(arg("json"), JSON.stringify({ at, n: rows.length, changed: out.length, why, kinds, strongUp, strongDown, nonColumnsTouched, rows: out, cause: Object.fromEntries((Object.keys(cause) as CauseClass[]).map((k) => [k, { up: cause[k].up, down: cause[k].down, pcs: [...cause[k].pcs] }])), causeRows }, null, 1));
  if (nonColumnsTouched) process.exit(2);
})().catch((e) => { console.error(e); process.exit(1); });
