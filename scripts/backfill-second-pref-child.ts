// scripts/backfill-second-pref-child.ts — 今いるお客様に、第二希望・第三希望の子の行を本番と同じ作り手・同じ段で作る（台帳 #1899）
// 2026-12-29 統括役（竹内さんの答え 12/28 14時台: 問い 1f69abb0「拡張の直しが出て確かめた後に独立した第二希望の行を入れ、11人の行を作ってよい」・
//   dbdf3942「第三希望まで言った人には○○（第三希望）の行も作る」・462751ff「幅の言葉だけの人にも作る」）:
//   作り手は本番のまま（condition-tiers-store.saveConditionTiersAfterWrite → second-pref-child-server.routeSecondPrefAfterWrite）。
//   段は rollout_overrides（useProdStages strict）。表の SECOND_PREF_CHILD が all でない時は --apply を止める＝本番が作らない物を台本だけで作らない。
//   既定（--list）は書かない: 対象の id8・状態・今ある子の行の札と数。--apply: 1人ずつ作り手を呼び、子の行を読み直して前後を出す。
//   対象は --ids=<id8,…>（必須・20人まで・親の行だけ・状態 new_inquiry／hot／property_search）。画面には id8・状態・札・数だけ（名前・本文は出さない）。
//   同じ親と札の行は一意の索引 uq_property_customers_pref_child が止める（二重に作らない）。2回目の --apply は合わせるだけ。
// 使い方: npx tsx --env-file=.env.local scripts/backfill-second-pref-child.ts --ids=<id8,…> [--apply]
import { createClient } from "@supabase/supabase-js";
import { enterSwitchStage } from "../app/lib/switch-stage";
import { useProdStages } from "./lib/prod-stages";
import { fetchAllRowsResult } from "./lib/fetch-all-rows";

export const BACKFILL_STATUSES = ["new_inquiry", "hot", "property_search"] as const;
export const BACKFILL_MAX = 20;

/** --ids の字を id8（16進の8字・小文字）の並びに。重なりと形の違う物は外す */
export function parseIds(raw: string): string[] {
  const out: string[] = [];
  for (const s of raw.split(",")) {
    const v = s.trim().toLowerCase();
    if (/^[0-9a-f]{8}$/.test(v) && !out.includes(v)) out.push(v);
  }
  return out;
}

/** 書く前の守り（null＝書いてよい） */
export function guardOf(o: { ids: string[]; childStage: string | null }): string | null {
  if (!o.ids.length) return "--ids が無い（対象の id8 を必ず渡す）";
  if (o.ids.length > BACKFILL_MAX) return `${BACKFILL_MAX}人まで（${o.ids.length}人）`;
  if (o.childStage !== "all") return `SECOND_PREF_CHILD が表で all ではない（${o.childStage ?? "行なし"}）＝本番が作らない物は作らない`;
  return null;
}

/** id8 → 親の行の id（ちょうど1つの時だけ） */
export function resolveIds(ids: string[], rows: ReadonlyArray<{ id: string }>): { found: Map<string, string>; missing: string[]; ambiguous: string[] } {
  const found = new Map<string, string>(), missing: string[] = [], ambiguous: string[] = [];
  for (const p of ids) {
    const hit = rows.filter((r) => r.id.toLowerCase().startsWith(p));
    if (hit.length === 1) found.set(p, hit[0].id);
    else (hit.length ? ambiguous : missing).push(p);
  }
  return { found, missing, ambiguous };
}

const kidsLine = (kids: ReadonlyArray<{ profile_label: string | null }>): string =>
  kids.length ? kids.map((k) => k.profile_label ?? "札なし").join("・") : "子の行なし";

async function main() {
  const APPLY = process.argv.includes("--apply");
  const ids = parseIds(process.argv.find((a) => a.startsWith("--ids="))?.slice(6) ?? "");
  const stages = await useProdStages({ label: "backfill-second-pref-child", strict: true });
  enterSwitchStage(stages.ctx!);
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
  const { data: ov } = await sb.from("rollout_overrides").select("stage").eq("switch_name", "SECOND_PREF_CHILD").maybeSingle();
  const why = guardOf({ ids, childStage: (ov as { stage?: string } | null)?.stage ?? null });
  if (why && (APPLY || !ids.length)) { console.error(`止めた: ${why}`); process.exitCode = 1; return; }
  if (why) console.log(`⚠ ${why}（--list だけ・--apply は止める）`);
  // 1000行で黙って切れないように頁で読む（supabase-limit-guard・12/29）
  const { data: rows, error } = await fetchAllRowsResult<{ id: string; status: string | null }>((from, to) => sb.from("property_customers").select("id, status").is("parent_customer_id", null).in("status", [...BACKFILL_STATUSES]).order("id").range(from, to), { max: 50_000, label: "backfill-second-pref-child 親の行" });
  if (error) { console.error(`止めた: 親の行が読めない（${error.message}）`); process.exitCode = 1; return; }
  const r = resolveIds(ids, (rows ?? []) as Array<{ id: string }>);
  if (r.missing.length) console.log(`見つからない（状態が対象の外か id8 の誤り）: ${r.missing.join(",")}`);
  if (r.ambiguous.length) console.log(`id8 が2人以上に当たる（飛ばす）: ${r.ambiguous.join(",")}`);
  const statusOf = new Map(((rows ?? []) as Array<{ id: string; status: string | null }>).map((x) => [x.id, x.status]));
  const { saveConditionTiersAfterWrite } = await import("../app/lib/condition-tiers-store");
  let made = 0, same = 0, failed = 0;
  for (const [id8, id] of r.found) {
    const kidsOf = async () => ((await sb.from("property_customers").select("id, profile_label").eq("parent_customer_id", id).limit(20)).data ?? []) as Array<{ id: string; profile_label: string | null }>;
    const before = await kidsOf();
    if (!APPLY) { console.log(`  ${id8} ${statusOf.get(id) ?? "-"} 今: ${kidsLine(before)}`); continue; }
    try {
      const res = await saveConditionTiersAfterWrite(sb as never, id);
      const after = await kidsOf();
      if (after.length > before.length) made++; else same++;
      console.log(`  ${id8} ${statusOf.get(id) ?? "-"} 前: ${kidsLine(before)} → 後: ${kidsLine(after)}（${res.why}）`);
    } catch (e) {
      failed++;
      console.log(`  ${id8} 落ちた: ${String((e as Error)?.message ?? e).slice(0, 160)}`);
    }
  }
  console.log(APPLY ? `書いた: 子の行が増えた ${made}人・変わらない ${same}人・落ちた ${failed}人（対象 ${r.found.size}人）` : `書いていない（--list）: 対象 ${r.found.size}人`);
}

if (process.argv[1] && /backfill-second-pref-child\.ts$/.test(process.argv[1].replace(/\\/g, "/"))) main().catch((e) => { console.error(`止めた: ${String((e as Error)?.message ?? e)}`); process.exitCode = 1; });
