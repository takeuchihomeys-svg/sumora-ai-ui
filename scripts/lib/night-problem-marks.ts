// scripts/lib/night-problem-marks.ts — 揺れる問題の見分け（ファイルだけ・LLM 0・DB 0）
//
// 2027-01-02 統括役（台帳 #2253・出口の鎖）: 朝の判定（audit-night-results.ts）の中にあった見分けをここへ出した。出口の計画（scripts/exit-plan.ts＝試す問題を選ぶ側）と
//   朝の判定（決める側）が同じ目で見る＝「選んで流したのに、判定では揺れる問題なので数えない」を作らない。中身は今までと同じ:
//   ① 比べる元が当てにならない問題（scripts/brain-exam/base-distrust.json）② 今夜の試験の土台の印（exam-foundation.json の flags・20時間より古い表は使わない・NIGHT_RESULTS_FOUNDATION_FLAGS=off で止まる）
//   ③ 係の揺れの記録で、同じコードで答えが割れた問題（exam-flake・30日）
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { flakeVerdict, readObs } from "./exam-flake";
import { foundationFlakyIds } from "./night-results";

export type NightFlaky = { isFlaky: (id: string) => boolean; distrust: Set<string>; foundation: { ids: Set<string>; fresh: boolean; at: string | null } };

export function nightFlakyOf(o: { root?: string; cacheRoot: string; env?: Record<string, string | undefined>; nowMs?: number }): NightFlaky {
  const env = o.env ?? process.env, root = o.root ?? ".";
  const distrust = ((): Set<string> => { try { return new Set(Object.keys((JSON.parse(readFileSync(join(root, "scripts", "brain-exam", "base-distrust.json"), "utf8")) as { problems?: Record<string, unknown> }).problems ?? {})); } catch { return new Set<string>(); } })();
  const none = { ids: new Set<string>(), fresh: false, at: null as string | null };
  const foundation = ((): NightFlaky["foundation"] => {
    if (String(env.NIGHT_RESULTS_FOUNDATION_FLAGS ?? "on").trim().toLowerCase() === "off") return none;
    try { return foundationFlakyIds(JSON.parse(readFileSync(join(o.cacheRoot, "exam-foundation.json"), "utf8")), o.nowMs ?? Date.now()); } catch { return none; }
  })();
  const memo = new Map<string, boolean>();
  const isFlaky = (id: string): boolean => {
    if (distrust.has(id) || foundation.ids.has(id)) return true;
    const m = memo.get(id); if (m !== undefined) return m;
    const obs = readObs(id), last = [...obs].sort((a, b) => Date.parse(b.at) - Date.parse(a.at))[0];
    const v = last ? flakeVerdict(obs, { problemHash: last.problemHash, model: last.model }).verdict === "flaky" : false;
    memo.set(id, v); return v;
  };
  return { isFlaky, distrust, foundation };
}
