// scripts/build-switch-links.ts — スイッチのつながりの表を作る（LLM なし・DB なし・費用0・作業員L・2026-11-29）
//   計算は scripts/lib/switch-links.ts。状態はコードの既定（app/lib/linkage-switch-defaults.ts）。
//   出力: <exam-cache>/switch-links.json（edges・holes）。試験の土台（build-exam-foundation --auto-queue）が SWITCH_LINK_COMBO=on の時に読む。
// 実行: npx tsx scripts/build-switch-links.ts [--json=<file>] [--morning]
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { LINKAGE_MAP } from "../app/lib/linkage-map";
import { LINKAGE_SWITCH_DEFAULTS } from "../app/lib/linkage-switch-defaults";
import { examCacheRoot } from "./lib/llm-cassette";
import { switchEdgesOf, linkHolesOf, linkHolesMorningLine } from "./lib/switch-links";

export const SWITCH_LINKS_FILE = () => join(examCacheRoot(), "switch-links.json");
export function buildSwitchLinks() {
  const valueOf = (n: string) => (LINKAGE_SWITCH_DEFAULTS as Record<string, string>)[n] ?? "?";
  const edges = switchEdgesOf(LINKAGE_MAP);
  const holes = linkHolesOf(edges, valueOf);
  const values = Object.fromEntries([...new Set(edges.flatMap((e) => [...e.producers, ...e.readers]))].sort().map((n) => [n, valueOf(n)]));
  return { at: new Date().toISOString(), edges, holes, values };
}

if (process.argv[1]?.endsWith("build-switch-links.ts")) {
  const r = buildSwitchLinks();
  const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? "";
  writeFileSync(arg("json") || SWITCH_LINKS_FILE(), JSON.stringify(r, null, 1));
  if (process.argv.includes("--morning")) { console.log(linkHolesMorningLine(r.holes)); process.exit(0); }
  console.log(`スイッチのつながり: 辺 ${r.edges.length}・穴 ${r.holes.length}`);
  for (const h of r.holes) console.log(`  ${h.kind === "unused" ? "①作っても使われない" : "②読んでも届かない"} ${h.row}（${h.key}）: on ${h.on.join("・")} ／ off ${h.off.join("・")}`);
}
