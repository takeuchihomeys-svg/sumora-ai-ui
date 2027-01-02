// scripts/lib/one-only-files.ts — 1本だけ on の組の控え（<exam-cache>/one-only/<label>.json）を読み、判定に使ってよい物だけに絞る（ファイルと git を読むだけ・LLM 0・DB 0）
//
// 2027-01-02 統括役（台帳 #2253・出口の鎖）: 出口の計画（scripts/exit-plan.ts）と朝の判定（scripts/audit-night-results.ts）が同じ控えを同じ決まりで使う。
//   使わない物: 窓（ONE_WINDOW_DAYS）より古い・判定に使わない印（ok=false）・そのスイッチのコードが試した版の後に変わった（直した物はもう一度試す＝前の版の悪化を引きずらない）・変わったかを数えられない。
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ONE_ONLY_DIR, ONE_WINDOW_DAYS, type OneResult } from "./one-only";
import type { OwnCodeChange } from "./switch-own-code";

export function readOneResults(cacheRoot: string, nowMs: number, days: number = ONE_WINDOW_DAYS): OneResult[] {
  const dir = join(cacheRoot, ONE_ONLY_DIR);
  if (!existsSync(dir)) return [];
  const out: OneResult[] = [];
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".json"))) {
    try { const r = JSON.parse(readFileSync(join(dir, f), "utf8")) as OneResult; if (r?.v === 1 && r.switch && Array.isArray(r.problems) && nowMs - Date.parse(r.at) <= days * 86_400_000) out.push(r); } catch { /* 書きかけ */ }
  }
  return out.sort((a, b) => a.at.localeCompare(b.at));
}
export type OneUsable = { use: OneResult[]; dropped: Array<{ label: string; switch: string; why: string }> };
/** 判定に使う控え（純関数・変わったかは呼ぶ側が渡す。同じスイッチ・同じ版は1回だけ聞く） */
export function usableOneResults(rs: readonly OneResult[], changedOf: (sw: string, head: string | null) => OwnCodeChange | null): OneUsable {
  const memo = new Map<string, OwnCodeChange | null>(), use: OneResult[] = [], dropped: OneUsable["dropped"] = [];
  for (const r of rs) {
    if (!r.ok) { dropped.push({ label: r.label, switch: r.switch, why: r.why ?? "判定に使わない" }); continue; }
    const k = `${r.switch}@${r.head ?? ""}`;
    if (!memo.has(k)) memo.set(k, changedOf(r.switch, r.head));
    const c = memo.get(k) ?? null;
    if (!c) { dropped.push({ label: r.label, switch: r.switch, why: `試した版（${r.head ?? "なし"}）の後にコードが変わったか数えられない` }); continue; }
    if (c.changed) { dropped.push({ label: r.label, switch: r.switch, why: `試した版 ${r.head} の後に${c.why}＝もう一度試す` }); continue; }
    use.push(r);
  }
  return { use, dropped };
}
