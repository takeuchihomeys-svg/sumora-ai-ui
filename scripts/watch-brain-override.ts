// scripts/watch-brain-override.ts — 毎朝の見張り①「上書きの検出」（読むだけ・DB に書かない）
//   前日（JST）の line_watch_turns の番ごとに、ブレインの答え（brain_decision_logs の digest）と実際の下書きを比べ、
//   何が上書きしたか（決め打ちの決まり・✨の欄・T3・最終の点検の直し・書き手）の上位を出す。判定は app/lib/override-watch.ts。
//   使い方: npx tsx --env-file=.env.local scripts/watch-brain-override.ts [--date=2026-12-09] [--json=<出力>] [--list]
//   朝の自己改善の報告には最後の1行（【上書きの検出 …】）をそのまま貼る。
//   2026-12-12 作業員C2: 読み取りの本体は scripts/lib/override-watch-run.ts（毎朝の self-improve の1行と共有・OVERRIDE_WATCH_MORNING）
//   --exclude-matched: 実際の一手と合っている上書き（override-watch の MATCHED_OVERRIDES）を報告から外す（既定は外さない・外した数は別に出す）
import { createClient } from "@supabase/supabase-js";
import { writeFileSync } from "node:fs";
import { summarizeOverrides, overrideReportLine, isMatchedOverride } from "../app/lib/override-watch";
import { collectOverrides } from "./lib/override-watch-run";

const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const jstYesterday = () => new Date(Date.now() + 9 * 3600e3 - 864e5).toISOString().slice(0, 10);
const day = arg("date") ?? jstYesterday();
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "");

(async () => {
  const { turns, all } = await collectOverrides(sb as never, day);
  const excl = process.argv.includes("--exclude-matched");
  const matched = all.filter((o) => isMatchedOverride(o));
  const counted = excl ? all.filter((o) => !isMatchedOverride(o)) : all;
  const s = summarizeOverrides(turns, counted);
  if (excl) console.log(`  （実際の一手と合っている上書き ${matched.length} を外した）`);
  console.log(`上書きの検出 ${day}（JST）: 番 ${s.turns}・食い違い ${s.hitTurns}・段 ${JSON.stringify(s.byStage)}`);
  for (const x of s.top) console.log(`  ${x.n}  ${x.by}  例 ${x.ids.join(",")}`);
  if (process.argv.includes("--list")) for (const o of all) console.log(`  - #${o.id} ${o.c8} [${o.stage}] ${o.by}: ${o.what}`);
  const json = arg("json");
  if (json) writeFileSync(json, JSON.stringify({ day, summary: s, overrides: all }, null, 1));
  console.log(overrideReportLine(day, s));
})().catch((e) => { console.error(String(e?.message ?? e)); process.exit(1); });
