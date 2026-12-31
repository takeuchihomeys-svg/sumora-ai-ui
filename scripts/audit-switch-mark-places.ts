// scripts/audit-switch-mark-places.ts — 印の置き場の表（app/lib/switch-mark-places.ts）のスイッチの印を JST の日ごとに数え、段が pct/all なのに
//   印が2日続けて0なら赤（台帳 #1677 ③・夜・読むだけ・LLM 0）
//
// 2026-12-25 作業員W1（統括役 12/25 19時台の答え 7「印の置き場の表を1つ。名前 → 表と列（か llm_usage_logs の名札）→ 数え方。PROVIDER_SHADOW から。
//   段が pct/all で印が2日続けて0なら赤。表に無いスイッチは赤にせず『印の置き場が無い』と数える」）。
//   段は本番と同じ決め方（app/lib/rollout.ts の stageOf: rollout_overrides → env <NAME>_STAGE → env <NAME> → 名簿 STAGED_SWITCHES の既定）。
//   env は本番の写し exam-queue/prod-env.json から、見るスイッチの鍵（<NAME>_STAGE・<NAME>）だけを抜いて使う（値は出さない・出すのは段の形 off/yuma/pct:N/all だけ）。
//   数える日: JST の終わった日（今日は数えない）を --days 日（既定 3）。行の数は count（head）で読む＝行を持ってこない（お客様の文も読まない）。
//   段が on なのに表に無いスイッチ（名簿 STAGED_SWITCHES と rollout_overrides の名）は赤にせず「印の置き場が無い」と数え、
//   材料の印あり（audit-switch-marks の coveredSwitches）／材料でない（MARK_EXEMPT）／どちらも無い に分ける。
//   --write で quality_daily に1行（metric switch_mark_place_red・scope all・value＝赤の数・n＝表のスイッチの数・detail に置き場ごとの日の数と無い数）。
//   読む所（流れの点検・朝の1枚）は統括役の物＝ここは数と行を作るだけ。夜（22〜8時 JST）だけ（--force-day で昼も）
// 実行: npx tsx --env-file=.env.local scripts/audit-switch-mark-places.ts [--days=3] [--json=<file>] [--write] [--force-day]
// テスト: app/lib/__tests__/switch-mark-places.test.ts（表と判定・この台本の形）
import { createClient } from "@supabase/supabase-js";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { SWITCH_MARK_PLACES, SWITCH_MARK_PREMISES, markPlaceVerdict, markPlacesLine, splitNoPlace, stageCountsOn, MARK_ZERO_DAYS, type MarkDay, type MarkPlace } from "../app/lib/switch-mark-places";
import { stageOf, stageText, type RolloutOverride } from "../app/lib/rollout";
import { STAGED_SWITCHES } from "../app/lib/switch-stage";
import { coveredSwitches, MARK_EXEMPT } from "./audit-switch-marks";
import { fetchAllRowsResult } from "./lib/fetch-all-rows";
import { nightKeyOf } from "./lib/quality-chain-health";

const PROD_ENV = "C:/Users/竹内 悠馬/sumora-ai-ui/.claude/exam-cache/exam-queue/prod-env.json";
const has = (k: string) => process.argv.includes(`--${k}`);
const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? "";
const DAY_MS = 86_400_000, JST_MS = 9 * 3_600_000;
/** JST の日（YYYY-MM-DD）の始まりの UTC の ISO */
export const jstDayStartIso = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) - JST_MS).toISOString();
/** 今日（JST）より前の終わった日を古い順に n 日 */
export function doneJstDays(nowMs: number, n: number): string[] {
  const today = new Date(nowMs + JST_MS).toISOString().slice(0, 10);
  return Array.from({ length: n }, (_, i) => new Date(Date.parse(`${today}T00:00:00Z`) - (n - i) * DAY_MS).toISOString().slice(0, 10));
}
/** 見るスイッチの鍵だけの env（値は段の決めにだけ使う・出さない） */
export function switchEnvOf(env: Readonly<Record<string, string>>, names: ReadonlyArray<string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const n of names) for (const k of [`${n}_STAGE`, n]) if (typeof env[k] === "string") out[k] = env[k];
  return out;
}

async function main() {
  const jstH = (new Date().getUTCHours() + 9) % 24;
  if (jstH >= 8 && jstH < 22 && !has("force-day")) { console.log("止めた: 印の数え（llm_usage_logs の日ごとの count）は夜（22〜8時 JST）だけ（--force-day で昼も）"); process.exit(2); }
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "");
  const nDays = Math.max(MARK_ZERO_DAYS, Number(arg("days") || 3));
  const days = doneJstDays(Date.now(), nDays);
  // 段（本番と同じ決め方）
  const { data: ovData, error: ovErr } = await fetchAllRowsResult<RolloutOverride>((f, t) => sb.from("rollout_overrides").select("switch_name, stage").order("switch_name").range(f, t), { label: "rollout_overrides" });
  if (ovErr) throw new Error(`rollout_overrides: ${ovErr.message}`);
  const overrides = (ovData ?? []) as RolloutOverride[];
  const names = [...new Set([...STAGED_SWITCHES.map((s) => s.name), ...overrides.map((o) => o.switch_name), ...Object.keys(SWITCH_MARK_PLACES)])].sort();
  const prodEnvAll: Record<string, string> = existsSync(PROD_ENV) ? (JSON.parse(readFileSync(PROD_ENV, "utf8")).env ?? {}) : {};
  const env = switchEnvOf(prodEnvAll, names);
  const stageOfName = (n: string) => stageText(stageOf(n, env, overrides, STAGED_SWITCHES.find((s) => s.name === n)?.defaultStage ?? { kind: "off" }));
  console.log(`読んだ: rollout_overrides ${overrides.length}行・本番の env の写し ${existsSync(PROD_ENV) ? "あり" : "無し（段は表と既定だけ）"}・見るスイッチ ${names.length}・日 ${days[0]}〜${days[days.length - 1]}（JST・終わった日）`);
  // 置き場ごとの日の数（count・head）
  const countDay = async (p: MarkPlace, day: string): Promise<number> => {
    const from = jstDayStartIso(day), to = new Date(Date.parse(from) + DAY_MS).toISOString();
    let q = sb.from(p.table).select(p.dayColumn, { count: "exact", head: true }).gte(p.dayColumn, from).lt(p.dayColumn, to);
    // 2026-12-31 統括役（#1677 ③ の続き）: in（前提の置き場の影の道4つ）。配列でない in は形の誤り＝止める
    for (const w of p.where) {
      if (w.op === "in") { if (!Array.isArray(w.v)) throw new Error(`${p.id}: in の値が配列でない`); q = q.in(w.col, [...(w.v as ReadonlyArray<string>)]); continue; }
      if (Array.isArray(w.v)) throw new Error(`${p.id}: ${w.op} の値が配列`);
      const v = w.v as string | number;
      q = w.op === "eq" ? q.eq(w.col, v) : w.op === "like" ? q.like(w.col, String(v)) : q.gt(w.col, v);
    }
    const { count, error } = await q;
    if (error) throw new Error(`${p.table}（${p.id}・${day}）: ${error.message}`);
    return count ?? 0;
  };
  const verdicts = [];
  const detail: Record<string, { stage: string; places: Record<string, MarkDay[]>; premise?: { id: string; min: number; days: MarkDay[] } }> = {};
  for (const [name, places] of Object.entries(SWITCH_MARK_PLACES)) {
    const per: Array<{ id: string; days: MarkDay[] }> = [];
    for (const p of places) {
      const ds: MarkDay[] = [];
      for (const d of days) ds.push({ day: d, n: await countDay(p, d) }); // 1本ずつ（並べない）
      per.push({ id: p.id, days: ds });
    }
    // 2026-12-31 統括役（#1677 ③ の続き）: 前提の置き場（前提が下限より少ない日は印が0でも休み＝赤にしない）
    const pr = SWITCH_MARK_PREMISES[name];
    let premise: { id: string; min: number; days: MarkDay[] } | null = null;
    if (pr) {
      const ds: MarkDay[] = [];
      for (const d of days) ds.push({ day: d, n: await countDay(pr.place, d) });
      premise = { id: pr.place.id, min: pr.min, days: ds };
    }
    const v = markPlaceVerdict(name, stageOfName(name), per, premise);
    verdicts.push(v);
    detail[name] = { stage: v.stage, places: Object.fromEntries(per.map((p) => [p.id, p.days])), ...(premise ? { premise } : {}) };
    console.log(`  ${v.line}`);
  }
  const onNames = names.filter((n) => stageCountsOn(stageOfName(n)));
  const np = splitNoPlace(onNames, { material: coveredSwitches(), exempt: new Set(Object.keys(MARK_EXEMPT)) });
  const L = markPlacesLine(verdicts, np);
  console.log(`段が on（pct/all）のスイッチ ${onNames.length}`);
  console.log(`朝の1行（${L.key}・${L.red ? "赤" : "緑"}）: ${L.line}`);
  const out = { at: new Date().toISOString(), days, verdicts: verdicts.map((v) => ({ name: v.name, stage: v.stage, on: v.on, red: v.red, zero: v.zero, short: v.short, rest: v.rest, premiseN: v.premiseN })), detail, onCount: onNames.length, noPlace: { material: np.material.length, exempt: np.exempt, none: np.none }, line: L.line };
  const json = arg("json");
  if (json) { writeFileSync(json, JSON.stringify(out, null, 1)); console.log(`書いた: ${json}`); }
  if (has("write")) {
    const day = nightKeyOf(Date.now());
    const row = { day, metric: "switch_mark_place_red", scope: "all", value: L.red, n: verdicts.length, source: "scripts/audit-switch-mark-places.ts（#1677 ③）",
      // 2026-12-29 作業員W1（#1677 ③）: redNames＝赤のスイッチの名（流れの点検の switch_mark_place の行が赤の訳に出す・読むのは scripts/lib/switch-mark-place-facts.ts）
      // 2026-12-31 統括役（#1677 ③ の続き）: restNames＝前提が下限より少なく休みにしたスイッチの名（流れの点検の緑の文に出す）
      detail: { v: 1, days, detail, onCount: onNames.length, redNames: verdicts.filter((v) => v.red).map((v) => v.name), restNames: verdicts.filter((v) => v.rest).map((v) => v.name), noPlace: { material: np.material.length, exempt: np.exempt.slice(0, 50), none: np.none.slice(0, 50), exemptN: np.exempt.length, noneN: np.none.length } } };
    const { error } = await sb.from("quality_daily").upsert(row, { onConflict: "day,metric,scope" });
    if (error) throw new Error(`quality_daily: ${error.message}`);
    console.log(`quality_daily に1行（${day}・switch_mark_place_red・scope all・赤 ${L.red}）`);
  }
}
// 2026-12-29 作業員W1（#1677 ③・晩の鎖に入る・統括役 12/29「これからの台本の終わりは process.exitCode に」＝書いた後の 0xC0000409 を避ける）: 止まった時も exitCode で返す
if (process.argv[1]?.endsWith("audit-switch-mark-places.ts")) main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; });
