// scripts/audit-promise-reminders.ts — 約束の知らせ2つ（app/lib/promise-reminders.ts・どちらも既定 off）を、晩の B1 の約束に当てて「出していたら何件出たか」を数える（台帳 #664 ⑤・作業員L・2026-11-30・読むだけ・LLM なし・DB なし）
//   ①期限の前の知らせ: 毎朝 9時（JST）に、これから24時間の内に期限が来る・果たしていない約束の数（日ごと）。そのうち、後で遅れた・期日超えになった約束（＝知らせが効く的）の数
//   ②週明けの知らせ: 月曜 9時に、土日にした約束でまだ果たしていない物の数
//   on にする前の shadow（統括役の決め 11/30「on の前に shadow で何件出るかを見る」）。
//   実行: npx tsx scripts/audit-promise-reminders.ts --b1=<audit-promise-kept の json> [--days=28] [--json=<出力>]
import { readFileSync, writeFileSync } from "node:fs";
import { dueSoonPromisesOf, weekendPromisesOf, type OpenPromise } from "../app/lib/promise-reminders";
import { join } from "node:path";
import { examCacheRoot } from "./lib/llm-cassette";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const JST = 9 * 3_600_000;

export function reminderShadowOf(rows: ReadonlyArray<OpenPromise & { state?: string }>, endMs: number, days: number) {
  const out = { days: [] as Array<{ day: string; dueSoon: number; dueSoonMissed: number; weekend: number }>, dueSoonTotal: 0, dueSoonMissedTotal: 0, weekendTotal: 0, missedAll: 0 };
  const missed = new Set(rows.filter((r) => r.state === "late" || r.state === "overdue").map((r) => `${r.conv}|${r.at}`));
  out.missedAll = missed.size;
  const coveredMissed = new Set<string>();
  const endJ = new Date(endMs + JST);
  const end9 = Date.UTC(endJ.getUTCFullYear(), endJ.getUTCMonth(), endJ.getUTCDate(), 9) - JST;
  for (let k = days - 1; k >= 0; k--) {
    const t = end9 - k * 86_400_000;
    if (t > endMs) continue;
    const ds = dueSoonPromisesOf(rows, t), wk = weekendPromisesOf(rows, t);
    const dsMiss = ds.filter((p) => missed.has(`${p.conv}|${p.at}`));
    for (const p of dsMiss) coveredMissed.add(`${p.conv}|${p.at}`);
    out.days.push({ day: new Date(t + JST).toISOString().slice(0, 10), dueSoon: ds.length, dueSoonMissed: dsMiss.length, weekend: wk.length });
    out.dueSoonTotal += ds.length; out.weekendTotal += wk.length;
  }
  out.dueSoonMissedTotal = coveredMissed.size;
  return out;
}

if (require.main === module) {
  const f = arg("b1");
  if (!f) { console.error("--b1=<json> が要る"); process.exit(1); }
  const j = JSON.parse(readFileSync(f, "utf8")) as { rows?: Array<OpenPromise & { state?: string }>; at?: string };
  // dueAt の無い古い B1（11/30 より前）は、72時間の決めの約束だけ 約束の時刻＋72時間を期限にする（文に期限の約束は分からない＝外す）
  const rows = (j.rows ?? []).map((r) => (r.dueAt || (r as { deadlineBy?: string }).deadlineBy !== "default72h" ? r : { ...r, dueAt: new Date(Date.parse(r.at) + 72 * 3_600_000).toISOString() })).filter((r) => r.dueAt || r.state);
  const s = reminderShadowOf(rows, Date.parse(String(j.at ?? "")) || Date.now(), Number(arg("days", "28")) || 28);
  const n = s.days.length || 1;
  console.log(`約束の知らせ（shadow・${s.days.length}日）: ①期限の前 1日あたり ${(s.dueSoonTotal / n).toFixed(1)}件（計 ${s.dueSoonTotal}・後で外れた約束のうち前日に知らせが出ていた ${s.dueSoonMissedTotal}/${s.missedAll}）／②週明け 計 ${s.weekendTotal}件`);
  if (arg("json")) writeFileSync(arg("json"), JSON.stringify(s, null, 1));
  // --write-json: 朝の1枚が読む置き場（<exam-cache>/promise-reminders.json・数日の shadow を竹内さんに見せてから on を聞く）
  if (process.argv.includes("--write-json")) writeFileSync(join(examCacheRoot(), "promise-reminders.json"), JSON.stringify({ at: new Date().toISOString(), perDay: +(s.dueSoonTotal / n).toFixed(1), ...s }, null, 1));
}
