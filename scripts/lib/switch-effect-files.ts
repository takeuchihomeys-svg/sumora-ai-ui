// scripts/lib/switch-effect-files.ts — スイッチごとの効き（#1704）の控えの読み書き（ファイルだけ・LLM なし・DB なし）。決まりは scripts/lib/switch-effect.ts
//
// 2026-12-25 作業員W2（台帳 #1704）:
//   晩の控え: <exam-cache>/switch-effect/<全部 on の label>.json（本物の外れの表の比べ realmiss-table-run が書く・無ければ朝の audit-night-results が結果から作り直す）
//   朝の判定: <exam-cache>/switch-effect-verdict.json（audit-night-results が書く・流れの点検 switch_effect_loop が読む）
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { compareGuardsWhy, nightEffectOf, SWITCH_EFFECT_WINDOW_NIGHTS, unmeasuredOfRows, type EffectNoteLite, type EffectPairLite, type EffectRowLite, type NightEffect, type SwitchEffectFact } from "./switch-effect";

export const SWITCH_EFFECT_DIR = "switch-effect";
export const SWITCH_EFFECT_VERDICT_FILE = "switch-effect-verdict.json";
/** 晩の鍵（JST の日付を12時で切った日＝22時と翌5時は同じ晩・exam-night-jobs.nightKeyOf と同じ） */
export const nightKeyOfMs = (ms: number): string => new Date(ms + 9 * 3_600_000 - 12 * 3_600_000).toISOString().slice(0, 10);
const readJson = <T,>(f: string): T | null => { try { return JSON.parse(readFileSync(f, "utf8")) as T; } catch { return null; } };

/** 組の答え（組の label と回ごとの label-m/-a/-g/-x・realmiss-table-run の readResults と同じ並べ） */
export function groupRowsOf(resultsDir: string, label: string): EffectRowLite[] {
  const out: EffectRowLite[] = [];
  for (const lb of [label, ...(["m", "a", "g", "x"] as const).map((k) => `${label}-${k}`)]) {
    const f = join(resultsDir, `${lb}.jsonl`);
    if (!existsSync(f)) continue;
    for (const l of readFileSync(f, "utf8").split(/\r?\n/)) { if (!l.trim()) continue; try { out.push(JSON.parse(l) as EffectRowLite); } catch { /* 途中の行 */ } }
  }
  return out;
}

/** 全部 on の組の label から晩の控えを作る（控え・比べ・両方の答えを読む）。作れない時は訳 */
export function buildNightFromResults(resultsDir: string, onLabel: string, nowIso: string = new Date().toISOString()): { ne: NightEffect } | { skip: string } {
  const on = readJson<EffectNoteLite & { group?: string }>(join(resultsDir, `${onLabel}.realmiss.json`));
  if (!on) return { skip: "全部 on の組の控えが無い" };
  if (on.group !== "on") return { skip: `全部 on の組でない（${on.group ?? "?"}）` };
  if (on.half) return { skip: `半分ずつの組（${on.half}）` };
  const cmp = readJson<{ main?: string; at?: string; pairs?: EffectPairLite[]; all?: Record<string, unknown> }>(join(resultsDir, `${onLabel}.realmiss-compare.json`));
  if (!cmp?.main || !Array.isArray(cmp.pairs)) return { skip: "比べの控えが無い" };
  const main = readJson<EffectNoteLite>(join(resultsDir, `${cmp.main}.realmiss.json`));
  if (!main) return { skip: `main の組の控えが無い（${cmp.main}）` };
  const t = Date.parse(on.at ?? cmp.at ?? "");
  if (!Number.isFinite(t)) return { skip: "流した時刻が読めない" };
  // 2027-01-02 作業員W1（統括役の決め #2267 決め2）: その晩の候補の一覧（on の控えの candidates）の測れない印を読む。一覧を読めない晩は欄を付けない（分からない）
  const cand = on.candidates ? readJson<{ rows?: Array<{ sw?: string; include?: boolean; measured?: boolean; why?: string }> }>(on.candidates) : null;
  const unmeasured = Array.isArray(cand?.rows) ? unmeasuredOfRows(cand!.rows) : null;
  const ne = nightEffectOf({ night: nightKeyOfMs(t), main: { ...main, label: main.label ?? cmp.main }, on: { ...on, label: on.label ?? onLabel }, pairs: cmp.pairs, mainRows: groupRowsOf(resultsDir, cmp.main), onRows: groupRowsOf(resultsDir, onLabel), at: nowIso, cmpWhy: compareGuardsWhy(cmp.all), unmeasured });
  return { ne };
}
export const nightFileOf = (cacheRoot: string, onLabel: string): string => join(cacheRoot, SWITCH_EFFECT_DIR, `${onLabel}.json`);
export function writeNightEffect(cacheRoot: string, ne: NightEffect): string {
  const f = nightFileOf(cacheRoot, ne.on);
  mkdirSync(join(cacheRoot, SWITCH_EFFECT_DIR), { recursive: true });
  writeFileSync(f, JSON.stringify(ne));
  return f;
}
/** 1行（比べの終わりに出す） */
export function nightEffectLine(ne: NightEffect): string {
  const touched = new Set(ne.problems.flatMap((p) => p.sw));
  const moved = ne.problems.filter((p) => p.move === "良くなった" || p.move === "悪くなった");
  return `${ne.night.slice(5)} の晩（${ne.main} × ${ne.on}）: 候補 ${ne.onSwitches.length}本・印なし ${ne.unmarked.length}・${ne.unmeasured ? `測れない印 ${Object.keys(ne.unmeasured).length}・` : ""}on の側にだけ印が立った ${touched.size}本・比べた ${ne.compared}問・動いた ${moved.length}問（印の立たない動き ${moved.filter((p) => !p.sw.length).length}）${ne.ok ? "" : `・⚠ 寄せない（${ne.why}）`}`;
}

/** 晩の控えの無い全部 on の組（表の結果の置き場の rt-on-*.realmiss-compare.json）から作る（朝の audit-night-results の最初・費用0） */
export function buildMissingNights(resultsDir: string, cacheRoot: string): { built: string[]; skipped: Array<{ label: string; why: string }> } {
  const built: string[] = [], skipped: Array<{ label: string; why: string }> = [];
  let names: string[] = [];
  try { names = readdirSync(resultsDir).filter((f) => /^rt-on-.+\.realmiss-compare\.json$/.test(f)); } catch { return { built, skipped }; }
  for (const f of names) {
    const label = f.replace(/\.realmiss-compare\.json$/, "");
    if (existsSync(nightFileOf(cacheRoot, label))) continue;
    const r = buildNightFromResults(resultsDir, label);
    if ("skip" in r) { skipped.push({ label, why: r.skip }); continue; }
    writeNightEffect(cacheRoot, r.ne); built.push(label);
  }
  return { built, skipped };
}
/** 窓の中の晩の控え（新しい晩から window 晩） */
export function readNightEffects(cacheRoot: string, nowMs: number, window = SWITCH_EFFECT_WINDOW_NIGHTS): NightEffect[] {
  const dir = join(cacheRoot, SWITCH_EFFECT_DIR);
  let names: string[] = [];
  try { names = readdirSync(dir).filter((f) => f.endsWith(".json")); } catch { return []; }
  const cutoff = nightKeyOfMs(nowMs - window * 86_400_000);
  return names.map((f) => readJson<NightEffect>(join(dir, f))).filter((x): x is NightEffect => !!x && x.v === 1 && typeof x.night === "string" && x.night > cutoff);
}
export function writeVerdictFile(cacheRoot: string, body: SwitchEffectFact & Record<string, unknown>): string {
  const f = join(cacheRoot, SWITCH_EFFECT_VERDICT_FILE);
  mkdirSync(cacheRoot, { recursive: true });
  writeFileSync(f, JSON.stringify(body, null, 1));
  return f;
}
/** 流れの点検の事実（朝の判定の控えの頭）。控えが無ければ null */
export function switchEffectFacts(cacheRoot: string): SwitchEffectFact | null {
  const j = readJson<SwitchEffectFact>(join(cacheRoot, SWITCH_EFFECT_VERDICT_FILE));
  if (!j || typeof j.at !== "string") return null;
  return { at: j.at, nights: Number(j.nights) || 0, latestNight: j.latestNight ?? null, onN: Number(j.onN) || 0, checked: Number(j.checked) || 0, counts: j.counts, line: String(j.line ?? "") };
}
