// 質の仕組みの点検（scripts/lib/quality-chain-health.ts）の遡りの印の比べ（2026-12-11 作業員C）
// 実行: npx tsx scripts/lib/__tests__/quality-chain-health.test.ts（自己完結・LLM も DB も使わない。全 PASS で exit 0）
import { chainHealth, type QRow } from "../quality-chain-health";

let fail = 0, pass = 0;
const ok = (name: string, cond: boolean) => { if (cond) pass++; else { fail++; console.log(`FAIL ${name}`); } };

const now = Date.parse("2026-12-10T23:30:00Z"); // 12/11 08:30 JST → 昨夜＝2026-12-10
const cur = (day: string, oldest: string): QRow => ({ day, metric: "brain_dir_loss:cursor", scope: "all", value: 22, n: 1, detail: { oldest, done: false } });
const prog = (day: string, value: number): QRow => ({ day, metric: "root_layer:progress", scope: "all", value, n: 1, detail: { oldest: "2026-09-11T14:01:23Z", done: false } });

// ① 同じ行が2つ（2つの読みが同じ行を取った）→ 初回の1行なので進んだ扱い・赤なし
{
  const one = cur("2026-12-10", "2026-11-10T13:08:19Z");
  const p = prog("2026-12-10", 90);
  const h = chainHealth([one, { ...one }, p, { ...p }], [], [], now);
  ok("同じ行2つ: cursor の進まずの赤が出ない", !h.reds.some((r) => r.includes("brain_dir_loss:cursor")));
  ok("同じ行2つ: root_layer:progress の進まずの赤が出ない", !h.reds.some((r) => r.includes("root_layer:progress")));
}
// ② 別の日で oldest が同じ → 進まずの赤が出る
{
  const h = chainHealth([cur("2026-12-10", "2026-11-10T13:08:19Z"), cur("2026-12-09", "2026-11-10T13:08:19Z")], [], [], now);
  ok("別の日で oldest が同じ: 進まずの赤", h.reds.some((r) => r.includes("brain_dir_loss:cursor") && r.includes("進んでいない") && r.includes("2026-12-09")));
}

console.log(`quality-chain-health: ${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
