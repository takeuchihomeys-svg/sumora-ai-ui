// scripts/build-tool-route-map.ts — 道具（スイッチ）の道筋の地図を作る（読むだけ・LLM なし・費用0・作業員L・2026-11-29）
//   計算は scripts/lib/tool-route-map.ts。元は今ある表（新しく作らない）:
//     <exam-cache>/switch-life.json（スイッチの一生・台帳・コードの既定・本番の段・段階の名簿）・<exam-cache>/exam-foundation.json（効く問題・守り・基準・前の試験）・
//     つながりの表（scripts/build-switch-links）・quality_daily の on_after（on の後の本番の動き・台帳の id ごと）
//   出力: <exam-cache>/tool-route-map.json。--write で quality_daily（toolmap:station:<駅>:n・toolmap:move_days:<駅>）。--morning で朝の1行
// 実行: npx tsx --env-file=.env.local scripts/build-tool-route-map.ts [--life=<switch-life.json>] [--write] [--morning] [--json=<file>]
import { createClient } from "@supabase/supabase-js";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { examCacheRoot } from "./lib/llm-cassette";
import { toolPlaceOf, toolMapMorningLine, toolMapQualityRows, ledgerStageOf, ledgerStageMismatch, type ToolPart } from "./lib/tool-route-map";
import { buildSwitchLinks } from "./build-switch-links";
import { SWITCH_REACH } from "./lib/exam-switch-reach";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const readJson = <T>(f: string): T | null => { try { return JSON.parse(readFileSync(f, "utf8")) as T; } catch { return null; } };
/** 2026-11-29 統括役の決め（built_off の仕分け 1）: 記録・数えだけの部品（試験の駅を通らない） */
export const RECORD_ONLY = new Set(["MATERIAL_ON_HAND", "LINK_WATCH_CHECK_FIRST", "LINK_WATCH_REACTION_STRICT", "LINK_HUB", "LINE_WATCH_GEN_NOTE", "EXAM_CLOUD", "EXAM_SEQ_SCORE", "AUTO_STAR_BULK_CHUNK", "AUTO_GATE_REQUIRE_FC_STATE", "COMPOSE_PLAN_REUSE", "MATERIAL_PRIORITY", "ESTIMATE_RECORD_COST_ITEMS", "BRAIN_MATERIAL_CLASH"]);

/** 2026-11-29 統括役の決め（「印が無い」の仕分け 3）: 台帳の行が無い古い・配線の無い部品の退役（理由付き・コードは消さない） */
export const RETIRED_NO_LEDGER: Record<string, string> = {
  ROUTE_NEXT_STONE_LINE: "未配線のまま（逆算の1行に束ねた）",
  HUMAN_LEARN_DAYTIME_REBUILD: "拡張の学びの旧の動きに戻す口",
  LEARN_AFTER_WAIT_LANE: "拡張の学びの旧の動きに戻す口",
  DRAFT_BLOCK_BY_TASK: "旧の動きに戻す口（やることで下書きを止めない決め）",
};
/** 地図の拾いから外す名前（スイッチではない・rollout.ts の使い方の説明の例） */
export const NOT_A_SWITCH = new Set(["BRAIN_X"]);
type LifeRow = { sw: string; code: string | null; prod: string | null; staged: string | null; notExam: string | null; cron: boolean; mark: string | null; where: string[]; kbIds?: string[]; ledger: { id: number; stage: string; owner: string; requested_at?: string | null; updated_at?: string | null } | null };
type FRow = { sw: string; effN: number; guardN: number; noBase: string[]; last: { cls: ToolPart["lastExam"] } | null };

(async () => {
  const root = examCacheRoot();
  const life = readJson<{ rows: LifeRow[] }>(arg("life") || join(root, "switch-life.json"));
  if (!life) { console.error("switch-life.json が無い（scripts/switch-life.ts --json を先に）"); process.exit(1); }
  const fnd = new Map((readJson<{ rows: FRow[] }>(join(root, "exam-foundation.json"))?.rows ?? []).map((r) => [r.sw, r]));
  const links = buildSwitchLinks();
  const linkOff = new Map<string, string[]>();
  for (const h of links.holes) for (const s of h.on) linkOff.set(s, [...new Set([...(linkOff.get(s) ?? []), ...h.off])]);
  // on の後の本番の動き（on_after・台帳の id ごと・30日）
  const onAfter = new Map<number, "ok" | "worse" | "few">();
  if (process.env.NEXT_PUBLIC_SUPABASE_URL) {
    const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "", { auth: { persistSession: false } });
    const { data } = await sb.from("quality_daily").select("metric, detail, day").like("metric", "on_after:reply_match:d7:%").gte("day", new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10)).order("day").limit(500);
    for (const r of (data ?? []) as Array<{ detail: { items?: number[]; verdict?: string } | null }>) {
      const v = String(r.detail?.verdict ?? ""); const k = /worse|悪化/.test(v) ? "worse" : /ok|no_change|better|悪化なし/.test(v) ? "ok" : "few";
      for (const id of r.detail?.items ?? []) if (onAfter.get(id) !== "worse") onAfter.set(id, k);
    }
  }
  const nowMs = Date.now();
  const parts: ToolPart[] = life.rows.filter((r) => (r.ledger || r.where.length) && !NOT_A_SWITCH.has(r.sw)).map((r) => {
    const f = fnd.get(r.sw);
    const staged = r.staged != null;
    const prod: ToolPart["prod"] = r.staged === "all" || (r.prod ?? "").toLowerCase() === "on" ? "all" : r.staged && /pct/.test(r.staged) ? "pct" : "off";
    return {
      sw: r.sw, ledgerId: r.ledger?.id ?? null, ledgerStage: r.ledger?.stage ?? (RETIRED_NO_LEDGER[r.sw] ? "dropped" : null), owner: r.ledger?.owner ?? null, updatedAt: r.ledger?.updated_at ?? r.ledger?.requested_at ?? null,
      inCode: r.where.length > 0, recordOnly: RECORD_ONLY.has(r.sw) || !!r.cron || !!(SWITCH_REACH as Record<string, { notExam?: string }>)[r.sw]?.notExam,
      codeDefault: r.code, mark: r.mark, linkOff: linkOff.get(r.sw) ?? [],
      effN: f?.effN ?? 0, guardN: f?.guardN ?? 0, noBaseN: f?.noBase?.length ?? 0, lastExam: f?.last?.cls ?? null,
      staged, prod, onAfter: r.ledger ? onAfter.get(r.ledger.id) ?? null : null, kbIds: r.kbIds ?? [],
    };
  });
  const places = parts.map((p) => toolPlaceOf(p, nowMs));
  const mismatch = places.filter((p) => p.ledgerId != null && parts.find((x) => x.sw === p.sw)?.ledgerStage && ledgerStageMismatch(p, parts.find((x) => x.sw === p.sw)!.ledgerStage!)).map((p) => ({ sw: p.sw, ledgerId: p.ledgerId, ledger: parts.find((x) => x.sw === p.sw)!.ledgerStage, map: ledgerStageOf(p), at: `${p.station}.${p.state}` }));
  writeFileSync(arg("json") || join(root, "tool-route-map.json"), JSON.stringify({ at: new Date().toISOString(), places, mismatch }, null, 1));
  if (process.argv.includes("--morning")) { console.log(toolMapMorningLine(places)); return; }
  console.log(toolMapMorningLine(places));
  console.log(`台帳の段との食い違い ${mismatch.length}（地図の駅から出した段と台帳の段が違う）`);
  if (process.argv.includes("--write") && process.env.NEXT_PUBLIC_SUPABASE_URL) {
    const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "", { auth: { persistSession: false } });
    const day = new Date(nowMs + 9 * 3600e3).toISOString().slice(0, 10);
    const { error } = await sb.from("quality_daily").upsert(toolMapQualityRows(places, day, "scripts/build-tool-route-map.ts（作業員L）"), { onConflict: "day,metric,scope" });
    if (error) throw error;
    console.log(`quality_daily に書いた（${day}）`);
  }
})();
