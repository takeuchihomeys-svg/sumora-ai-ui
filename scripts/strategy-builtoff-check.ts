// scripts/strategy-builtoff-check.ts — 地図まわりの「作ったまま off」が作戦の表に割り当ててあるかの見張り（台帳 #1681 段1・2026-12-25 作業員W1・読むだけ・LLM 0・費用0）
//
// 条件（app/lib/strategy-table.ts の STRATEGY_BUILT_OFF の頭と同じ builtOffMatches・統括役 12/25）:
//   work_items の stage=built_off で、switch_name に ROUTE／area に 地図／title に 地図・駅・次の一手・逆算・分かれ道 のどれか
// 赤（exit 1）: 条件に当たるのに、葉への割り当て（STRATEGY_BUILT_OFF）も外す訳（STRATEGY_BUILT_OFF_EXCLUDED）も無い行
//   直し方: 表の STRATEGY_BUILT_OFF に { id, sw, leaves, role } を1行（地図でない物は STRATEGY_BUILT_OFF_EXCLUDED に { id, sw, why }）
// 知らせ（赤にしない）: 割り当て済みで built_off でなくなった行（on にした・退役した＝表の割り当てを外すか、段の印を見直す）・台帳に無い id
// 実行: npx tsx --env-file=.env.local scripts/strategy-builtoff-check.ts [--json]
import { createClient } from "@supabase/supabase-js";
import { fetchAllRows } from "./lib/fetch-all-rows";
import { builtOffMatches, builtOffUnassigned, STRATEGY_BUILT_OFF, STRATEGY_BUILT_OFF_EXCLUDED, type BuiltOffRow } from "../app/lib/strategy-table";

const asJson = process.argv.includes("--json");

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) { console.error("環境変数（NEXT_PUBLIC_SUPABASE_URL・SUPABASE_SERVICE_ROLE_KEY）が無い（--env-file=.env.local で）"); process.exit(2); }
  const sb = createClient(url, key, { auth: { persistSession: false } });
  const t0 = Date.now();
  const rows = await fetchAllRows<BuiltOffRow>(
    (from, to) => sb.from("work_items").select("id,stage,switch_name,area,title").eq("stage", "built_off").order("id").range(from, to),
    { label: "work_items built_off" },
  );
  const knownIds = [...STRATEGY_BUILT_OFF.map((x) => x.id), ...STRATEGY_BUILT_OFF_EXCLUDED.map((x) => x.id)];
  const { data: knownRows, error } = await sb.from("work_items").select("id,stage").in("id", knownIds);
  if (error) throw new Error(`work_items 割り当て済み: ${error.message}`);
  const sec = Math.round((Date.now() - t0) / 100) / 10;

  const hit = rows.filter(builtOffMatches);
  const assigned = new Set(STRATEGY_BUILT_OFF.map((x) => x.id));
  const excluded = new Set(STRATEGY_BUILT_OFF_EXCLUDED.map((x) => x.id));
  const un = builtOffUnassigned(rows);
  const kr = (knownRows ?? []) as Array<{ id: number; stage: string | null }>;
  const stale = kr.filter((r) => r.stage !== "built_off").map((r) => ({ id: Number(r.id), stage: r.stage }));
  const missing = knownIds.filter((id) => !kr.some((r) => Number(r.id) === id));
  const out = {
    ok: un.length === 0,
    hit: hit.length,
    assigned: hit.filter((r) => assigned.has(Number(r.id))).length,
    excluded: hit.filter((r) => excluded.has(Number(r.id))).length,
    unassigned: un.map((r) => ({ id: Number(r.id), sw: r.switch_name })),
    stale, missing, reads: 2, seconds: sec,
  };
  if (asJson) { console.log(JSON.stringify(out)); }
  else {
    console.log(`作ったまま off（地図まわり・stage=built_off かつ ROUTE／地図／駅・次の一手・逆算・分かれ道）: 当たる ${out.hit}行・葉に割り当て ${out.assigned}・地図でない物 ${out.excluded}・割り当て無し ${un.length}（読み 2回・${sec}秒）`);
    if (un.length) {
      console.log(`赤: 割り当ての無い行 ${un.map((r) => `#${r.id}(${r.switch_name ?? "-"})`).join("・")}`);
      console.log("  直し方: app/lib/strategy-table.ts の STRATEGY_BUILT_OFF に { id, sw, leaves, role } を1行（地図でない物は STRATEGY_BUILT_OFF_EXCLUDED に { id, sw, why }）");
    }
    if (stale.length) console.log(`知らせ: 割り当て済みで built_off でなくなった行 ${stale.map((r) => `#${r.id}→${r.stage}`).join("・")}（表の割り当てを外すか段の印を見直す）`);
    if (missing.length) console.log(`知らせ: 台帳に無い id ${missing.map((x) => `#${x}`).join("・")}`);
    if (!un.length) console.log("緑: 条件に当たる行は全部、葉に割り当てたか外す訳がある");
  }
  if (un.length) process.exit(1);
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(2); });
