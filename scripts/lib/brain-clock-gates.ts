// scripts/lib/brain-clock-gates.ts — ブレインの道の時計の物差しのうち「スイッチが本番で効いている時だけ行が出る物」（app/lib/brain-clocks.ts の meter.gate）の、
//   本番の段の読み（流れの点検 check-improve-flow の brainClockFacts が BrainClockFacts.gateLive に入れる）
//
// 2026-12-29 作業員W1（台帳 #1964 ①・統括役 12/29 12時台「on の前の2つを済ませる: 時計の行 mat_station_expect にメーターの名前を入れ…」）:
//   駅の想定の表の読みの物差し brain:material_timeout:station_expect は、STATION_EXPECT_LINE が on の番だけ digest.sxt が出て、その日だけ行が書かれる
//   （scripts/lib/ext-speed-daily.ts）。off の間に物差しを付けると、毎朝「物差しが止まった・無い」の赤になる（12/28 に meter を null にした訳）。
//   そこで、段の表（rollout_overrides）と名簿（app/lib/switch-stage.ts の STAGED_SWITCHES の既定）で、gate のスイッチがお客様の番に効いているかを読む。
//   ・段の順は scripts/lib/brain-link-map.prodStageOf と同じ（段の表 → 名簿の既定）。Vercel の env は読まない（値を出さない・段は段の表で変える決まり）
//   ・名簿は import せずに文字で読む（流れの点検の switchStageSource と同じ・switch-stage を読み込むと入れ物の口が置かれるため）
//   ・効いている＝all か pct の一部（brain-link-map.isLive）。yuma・off は効いていない。名簿に無い・既定が読めない名は入れない（＝段が分からない）
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Stage } from "../../app/lib/rollout";
import { isLive, parseStageText, prodStageOf, type StageSrc } from "./brain-link-map";

/** 名簿の文字（app/lib/switch-stage.ts）から1つのスイッチの既定の段（`{ name: "N", defaultStage: { kind: "off" } }` の形・pct は `kind: "pct", pct: 10`）。無い・読めなければ null */
export function stagedDefaultFromSource(src: string, name: string): Stage | null {
  if (!/^[A-Z][A-Z0-9_]*$/.test(name)) return null;
  const re = new RegExp(`\\{\\s*name:\\s*"${name}",\\s*defaultStage:\\s*\\{\\s*kind:\\s*"([a-z]+)"(?:\\s*,\\s*pct:\\s*(\\d{1,3}))?\\s*\\}`);
  const m = re.exec(src);
  if (!m) return null;
  return parseStageText(m[1] === "pct" ? (m[2] != null ? `pct:${m[2]}` : null) : m[1]);
}

/** 純関数: gate の名・段の表の行・名簿の文字 → gate ごとにお客様の番に効いているか（true／false）。名簿に既定の無い名は入れない（段が分からない） */
export function gateLiveOf(gates: ReadonlyArray<string>, table: ReadonlyArray<{ switch_name: string; stage: string }>, src: string): Record<string, boolean> {
  const staged = new Map<string, Stage>();
  for (const g of gates) { const d = stagedDefaultFromSource(src, g); if (d) staged.set(g, d); }
  const stageSrc: StageSrc = { table: new Map(table.filter((r) => typeof r?.switch_name === "string").map((r) => [r.switch_name, String(r.stage)])), env: null, recordedPrefixes: [], staged, defaults: new Map() };
  const out: Record<string, boolean> = {};
  for (const g of gates) {
    if (!staged.has(g)) continue;
    const s = prodStageOf(g, stageSrc);
    if (s.kind === "unknown") continue;
    out[g] = isLive(s);
  }
  return out;
}

/** 読み（段の表の gate の行だけ・1回）。gate が無い・名簿の文字が無い・読めなければ null（＝段が分からない＝行のある物差しだけ今まで通り数える） */
export async function brainClockGateLive(sb: SupabaseClient, gates: ReadonlyArray<string>, src: string | null): Promise<Record<string, boolean> | null> {
  if (!gates.length || !src) return null;
  const { data, error } = await sb.from("rollout_overrides").select("switch_name, stage").in("switch_name", [...gates]).range(0, 999);
  if (error) return null;
  return gateLiveOf(gates, (data ?? []) as Array<{ switch_name: string; stage: string }>, src);
}
