// scripts/kb-digest.ts — 設計知見の分野ごとの「今の決まり」（design_rules_digest）を memory/rules_digest_<分野>.md に写す・画面に出す
// 2026-10-06 竹内「設計知見の更新や成長はツールを完成させるにあたってかなり重要」（⑯）。まとめは毎週 cron（/api/cron/design-knowledge）が DB に作る。
//   作業を始める時は、その分野のまとめを先に読む（CLAUDE.md 設計知見の節）。
// 2026-12-25 作業員W1（台帳 #1701）: ① 書く先のファイルごとに generated_at が一番新しい行だけ使う（英語の分野の 11/13 の空の行が読みの並びで勝ち、
//   cost・estimate・extension・viewing の4ファイルが空の版のままだった・DB の古い行は消さずに無視して画面に出す）
//   ② --write の時（画面に出す時も）、分野のファイルの終わりに「まだ週のまとめに入っていない新しい決まり（P0/P1）」の塊を足す（週1回のまとめの後の決めを届ける）。
//   決めは scripts/lib/kb-digest-plan.ts（DB には書かない・読みは2回だけ）
// 実行: npx tsx --env-file=.env.local scripts/kb-digest.ts [--area=返信] [--write]（--write で memory/ に書く・無ければ画面に出す）
import { createClient } from "@supabase/supabase-js";
import { join } from "node:path";
import {
  AREA_FILE, digestFileContent, digestFileName, keepPriorityBlock, pendingForArea, pickDigestRows, readDigestRows, readPendingRules, writeDigestFilesWith,
  type DigestPick, type PendingRule,
} from "./lib/kb-digest-plan";

// 2026-12-25 #1701: 置き場を scripts/lib/kb-digest-plan.ts に移した（kb-curate.ts ほかは今まで通りここから読める）
export { AREA_FILE, keepPriorityBlock };

const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "");
const arg = (k: string) => (process.argv.find((a) => a.startsWith(`--${k}=`)) ?? "").split("=").slice(1).join("=");

/** 写す行と新しい決まりの読み（DB は読むだけ）。only＝分野の名（--area=返信）か、ファイルの名の頭（--area=reply） */
export async function digestWritePlan(only?: string): Promise<{ picks: DigestPick[]; pending: PendingRule[]; truncated: boolean; nowIso: string }> {
  const picks = pickDigestRows(await readDigestRows(sb, true)).filter((p) => !only || p.area === only || p.file === digestFileName(only));
  const { rows, truncated } = await readPendingRules(sb, picks);
  return { picks, pending: rows, truncated, nowIso: new Date().toISOString() };
}

export async function writeDigestFiles(dir: string, only?: string): Promise<string[]> {
  const plan = await digestWritePlan(only);
  return writeDigestFilesWith(dir, plan.picks, plan.pending, plan.nowIso, { truncated: plan.truncated });
}

async function main() {
  const area = arg("area") || undefined;
  const plan = await digestWritePlan(area);
  for (const p of plan.picks) for (const g of p.ignored) console.log(`使わない古い行: ${g.area}（${g.generatedAt ?? "作った日なし"}）→ ${p.file} は ${p.area}（${p.generatedAt ?? "作った日なし"}）を使う`);
  if (process.argv.includes("--write")) {
    const files = writeDigestFilesWith(join(process.cwd(), "memory"), plan.picks, plan.pending, plan.nowIso, { truncated: plan.truncated });
    for (const [i, f] of files.entries()) {
      const p = plan.picks[i];
      const n = pendingForArea(p.area, p.generatedAt, plan.pending);
      console.log("書きました:", f, n ? `（まだ週のまとめに入っていない P0 ${n.p0.length}・横断 ${n.cross.length}・P1 ${n.p1.length}）` : "（新しい決まりの塊なし＝分野の外）");
    }
    return;
  }
  for (const p of plan.picks) console.log(digestFileContent(p, plan.pending, plan.nowIso, { truncated: plan.truncated }) + "\n");
}
if (process.argv[1] && /kb-digest\.ts$/.test(process.argv[1])) main().catch((e) => { console.error(e); process.exit(1); });
