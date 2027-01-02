// scripts/search-miss-exam-candidates.ts — 一番弱い外れに当たった検索の回を、段A（統括Pro の凍結問題・search_pro_misjudge）の候補に書き出す
// （作業員L2・2026-12-09・台帳 #474 の案4・LLM なし・決まりは app/lib/search-miss-daily.ts の runsHittingWeakest／missExamCandidate）
//
// 読む物（軽い）: quality_daily の pro_search_miss_weakest:<site>（最新か --day の日）→ その日の search_audits（1日分）とお客様の地図 →
//                 その日より後の統括Pro の行（learn_supervisor_log・新しい方から 30行）の根拠に同じ外れの行があるか。
// 既定は dry（画面に出すだけ）。--write の時だけ <exam-cache>/search-pro-exam/miss-candidates-<日>.json に書く（DB には書かない・truth.json は人が選んで足す）。
// 使い方: npx tsx --env-file=.env.local scripts/search-miss-exam-candidates.ts [--day=2026-12-08] [--site=all|realpro|itandi] [--write]
import { createClient } from "@supabase/supabase-js";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { weakestFromQdRows, runsHittingWeakest, missExamCandidate } from "../app/lib/search-miss-daily";
import { loadMissDay } from "../app/lib/search-miss-daily-server";
import { withoutThinDay } from "../app/lib/quality-thin-day"; // 2027-01-02 作業員W2（#2255 の次）: 材料の足りない日の行（_thin）は外す
import { examCacheRoot } from "./lib/llm-cassette";

const argv = process.argv.slice(2);
const arg = (k: string) => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? "";
const DAY = /^\d{4}-\d{2}-\d{2}$/.test(arg("day")) ? arg("day") : "";
const SITE = arg("site") || "all";

async function main() {
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "");
  let q = sb.from("quality_daily").select("day, metric, value, n, detail").like("metric", "pro_search_miss_weakest:%").eq("scope", "all");
  q = DAY ? q.eq("day", DAY) : q.order("day", { ascending: false });
  const { data: qd, error } = await q.limit(30);
  if (error) throw new Error(`quality_daily: ${error.message}`);
  const w = weakestFromQdRows(withoutThinDay((qd ?? []) as Array<{ day: string; metric: string; value: number | null; n: number | null; detail: unknown }>).rows, SITE);
  if (!w) { console.log(`一番弱い外れの行が無い（${DAY || "最新"}・${SITE}）。SEARCH_MISS_DAILY の cron が書いた後に回す`); return; }
  console.log(`一番弱い外れ: ${w.day} ${w.site} 型=${w.kind} 項目=${w.item} ${w.n}回／判定${w.judged ?? "?"}回`);
  const { runs, customers } = await loadMissDay(sb, w.day);
  const hits = runsHittingWeakest(runs, customers, w);
  const from = new Date(`${w.day}T00:00:00+09:00`).toISOString();
  const { data: logs, error: le } = await sb.from("learn_supervisor_log").select("id, meeting").gte("created_at", from).neq("verdict", "llm_think").order("id", { ascending: false }).limit(30);
  if (le) throw new Error(`learn_supervisor_log: ${le.message}`);
  const proLogs = ((logs ?? []) as Array<{ id: number; meeting: { evidence?: Array<{ label?: string; value?: string }> } | null }>).map((l) => ({ id: l.id, evidence: l.meeting?.evidence ?? [] }));
  const cand = missExamCandidate(w, hits, proLogs);
  console.log(`当たった回 ${hits.length}（search_audits の id: ${cand.search_audit_ids.join(",") || "—"}）`);
  console.log(`統括Pro の行: ${cand.log_id ?? "なし"}｜${cand.note}`);
  console.log(JSON.stringify(cand));
  if (argv.includes("--write")) {
    const dir = join(examCacheRoot(), "search-pro-exam");
    mkdirSync(dir, { recursive: true });
    const out = join(dir, `miss-candidates-${w.day}.json`);
    writeFileSync(out, JSON.stringify({ at: new Date().toISOString(), weakest: w, candidate: cand }, null, 1));
    console.log(`書いた: ${out}（truth.json には人が選んで足す）`);
  } else {
    console.log("dry（--write で exam-cache に書く）");
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
