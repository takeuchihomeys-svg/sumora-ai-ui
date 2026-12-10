// scripts/rebuild-stored-tiers-1209.ts — 保存済みの condition_tiers（段のある行）を今の決まりで作り直す（作業員C・2026-12-09）
//   統括役の頼み（竹内さんの指示 12/09・物件検索の最優先）: AREA_SECOND_TIER・RENT_SECOND_TIER を all に上げたので、
//   上げる前に保存された段（第一だけ・第二のエリア／家賃なし）を今の決まり（第二エリア・第二の家賃・沿線）で作り直す。
//   作り方は本番と同じ（loadConditionTiers → storedConditionTiersOf）。スイッチは rollout_overrides の all の物を on にして読む。
//   書き込みは条件付き: 読んだ時の condition_tiers.at と同じ行だけ更新する（その間に本番が書き直していたら触らない）。
//   search_mode（ブレインの検索の形）は残す。前後は --out の JSON に残す（名前は入れない・id と段だけ）。
//   重い読み（お客様ごとに発言を読む）＝22時〜翌8時だけ。
// 使い方: npx tsx --env-file=<サーバーの鍵のある .env.local> scripts/rebuild-stored-tiers-1209.ts --out=<json> [--apply] [--on=A,B（確かめだけ）]
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { writeFileSync } from "node:fs";
import { loadConditionTiers } from "../app/lib/condition-tiers-server";
import { storedConditionTiersOf, sameStoredTiers, TIER_COLUMNS } from "../app/lib/condition-tiers-store";
import { keepExtrasOf } from "../app/lib/pref-map";
import { enterSwitchStage } from "../app/lib/switch-stage";
import { useProdStages } from "./lib/prod-stages";

const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, (process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)!) as SupabaseClient;
const arg = (k: string) => (process.argv.find((a) => a.startsWith(`--${k}=`)) ?? "").split("=").slice(1).join("=");
const APPLY = process.argv.includes("--apply");

async function main() {
  const out = arg("out");
  if (!out) throw new Error("--out=<json> が要る");
  // 12/09: rollout_overrides は公開の鍵で読めないので all の物を --on=A,B,… で渡していた（12/10 から段の表をサーバーの鍵で読む・--on= は確かめだけ）
  const env: Record<string, string> = {};
  for (const k of arg("on").split(",").map((s) => s.trim()).filter(Boolean)) env[k] = "on";
  // 2026-12-10 作業員L2（統括役の頼み・#1080 の根）: 段の表を読んで本番と同じ段で読む（--on= は無くてよい）。手で渡した --on= が表の all と食い違えば止める
  Object.assign(process.env, env);
  const stages = await useProdStages({ label: "rebuild-stored-tiers-1209", strict: true });
  enterSwitchStage(stages.ctx!);
  const notAll = Object.keys(env).filter((k) => stages.rows.find((r) => r.switch_name === k)?.stage !== "all");
  if (notAll.length) throw new Error(`--on= で渡した物が段の表の all と食い違う（${notAll.map((k) => `${k}=${stages.rows.find((r) => r.switch_name === k)?.stage ?? "表に無い"}`).join("・")}）＝止めた`);
  const { data: rows, error } = await db.from("property_customers").select(TIER_COLUMNS).not("condition_tiers->tiers", "is", null);
  if (error) throw new Error(error.message);
  const result: unknown[] = [];
  for (const row of (rows ?? []) as Array<Record<string, unknown> & { id: string; condition_tiers: Record<string, unknown> }>) {
    const before = row.condition_tiers;
    const t = await loadConditionTiers(db, row as never, process.env as never);
    const next = storedConditionTiersOf(t, new Date().toISOString());
    const rec: Record<string, unknown> = { id: row.id, before };
    if (!next) { rec.why = "段が作れない（今の保存を残す）"; result.push(rec); continue; }
    if (sameStoredTiers(before, next)) { rec.why = "同じ"; rec.after = before; result.push(rec); continue; }
    const keep = keepExtrasOf(before);
    const after = { ...next, ...keep };
    rec.after = after;
    if (APPLY) {
      const { data: upd, error: e2 } = await db.from("property_customers").update({ condition_tiers: after })
        .eq("id", row.id).filter("condition_tiers->>at", "eq", String(before.at ?? "")).select("id");
      rec.why = e2 ? `失敗: ${e2.message}` : (upd ?? []).length === 1 ? "更新した" : "更新せず（読んだ後に本番が書き直した）";
    } else rec.why = "変わる（--apply で書く）";
    result.push(rec);
  }
  writeFileSync(out, JSON.stringify({ at: new Date().toISOString(), apply: APPLY, switches_on: Object.keys(env).filter((k) => /TIER|AREA|RENT|STATION/.test(k)), rows: result }, null, 2));
  for (const r of result as Array<{ id: string; why: string; before: { tiers?: unknown[] }; after?: { tiers?: unknown[] } }>) {
    const sum = (x?: { tiers?: unknown[] }) => (x?.tiers ?? []).map((t) => { const q = t as { rank: number; rent_max: number | null; changed: string[]; area?: { stations?: string[] } }; return `${q.rank}:${q.rent_max ?? "-"}:${(q.changed ?? []).join("+") || "-"}:駅${q.area?.stations?.length ?? 0}`; }).join(" | ");
    console.log(`${r.id.slice(0, 8)} ${r.why}\n  前 ${sum(r.before)}\n  後 ${sum(r.after)}`);
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
