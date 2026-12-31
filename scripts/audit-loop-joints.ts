// scripts/audit-loop-joints.ts — 改善の輪の8つのつなぎ目を本番の台帳と数の元で数える（台帳 #1880・柱8・LLM 0・読むだけ／--write の時だけ quality_daily に1行）
//
// 2026-12-27 統括役。数え方の正本は scripts/lib/loop-joints.ts（純関数・試験 scripts/lib/__tests__/loop-joints.test.ts）。
//   読む物（数と id だけ・題・本文・名前は出さない）:
//     work_items（作ってから --days 日・dropped を除く）の 持ち主・段・commits・exam_labels・switch_name・measured_after・measured_at・forecast_verdict・分野・題（分野を推す時だけ）
//     work_log（同じ期間・commit_ref のある行）の 題と commit_ref ＝直す
//     exam_runs（台帳の印の名だけ）の switch_names の数 ＝狙った試験か組の試験か
//     rollout_overrides の 名と段 ＝本番反映
//     app/lib/switch-stage.ts の名簿のコメント「記録だけ」＝試験の要らないスイッチ
//   使い方: npx tsx --env-file=.env.local scripts/audit-loop-joints.ts [--days=30] [--write]
//     --write は quality_daily に loop:joints の1行（scope all・値＝一番漏れている手の通った割合 %・n＝行の数・detail に手ごと・分野ごと）。
//     1日1行の上書き（day・metric・scope で upsert）・夜（JST 22〜8時）だけ書く（昼は書かずに終わりの番号 1）。読みは全部 .range の頁。
import { createClient } from "@supabase/supabase-js";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fetchAllRows } from "./lib/fetch-all-rows";
import { recordOnlyOffFromSource } from "./lib/record-only-switches"; // 流れの点検と同じ名簿の読み（正本1つ・小さな部品＝LLM の印に届かない）
import {
  LOOP_JOINTS_METRIC, STAGE_JA, itemJointsOf, leakiestJoint, loopAreaLine, loopJointsDetail, loopJointsLine, loopTableOf, loopTablesByArea, startedRows, workLogCommitsOf, type LoopItem,
} from "./lib/loop-joints";

const argv = process.argv.slice(2);
const arg = (k: string, d = "") => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const flag = (k: string) => argv.includes(`--${k}`);
const jstDay = (ms: number) => new Date(ms + 9 * 3_600_000).toISOString().slice(0, 10);
const nightOk = (ms: number) => { const h = new Date(ms + 9 * 3_600_000).getUTCHours(); return h >= 22 || h < 8; };
type Page<T> = (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>;
const readAll = <T,>(mk: Page<T>, max = 20_000): Promise<T[]> => fetchAllRows<T>(mk, { max, label: "audit-loop-joints" });

(async () => {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  if (!url || !key) throw new Error("NEXT_PUBLIC_SUPABASE_URL と SUPABASE_SERVICE_ROLE_KEY が要る（--env-file=.env.local）");
  const sb = createClient(url, key);
  const nowMs = Date.now();
  if (flag("write") && !nightOk(nowMs)) { console.error("書かない: --write は夜（JST 22〜8時）だけ。表だけなら --write を外す"); process.exit(1); }
  const days = Math.max(1, Number(arg("days", "30")) || 30);
  const since = new Date(nowMs - days * 86_400_000).toISOString();
  const cast = <T,>(q: unknown) => q as PromiseLike<{ data: T[] | null; error: { message: string } | null }>;

  const items = await readAll<LoopItem>((f, t) => cast(sb.from("work_items")
    .select("id, title, area, stage, owner, created_at, commits, exam_labels, switch_name, measured_after, measured_at, forecast_verdict")
    .gte("created_at", since).neq("stage", "dropped").order("id").range(f, t)));
  const logs = await readAll<{ task: string | null; commit_ref: string | null }>((f, t) => cast(sb.from("work_log")
    .select("task, commit_ref").gte("created_at", since).not("commit_ref", "is", null).order("id").range(f, t)));
  const labels = [...new Set(items.flatMap((i) => (i.exam_labels ?? []).map((s) => String(s ?? "").trim()).filter(Boolean)))];
  const runSwitchCount = new Map<string, number>();
  for (let i = 0; i < labels.length; i += 100) {
    const part = labels.slice(i, i + 100);
    const rows = await readAll<{ label: string; switch_names: string[] | null }>((f, t) => cast(sb.from("exam_runs").select("label, switch_names").in("label", part).order("id").range(f, t)));
    for (const r of rows) { const n = (r.switch_names ?? []).length; if (n > 0) runSwitchCount.set(r.label, Math.max(n, runSwitchCount.get(r.label) ?? 0)); }
  }
  const ro = await readAll<{ switch_name: string; stage: string | null }>((f, t) => cast(sb.from("rollout_overrides").select("switch_name, stage").order("switch_name").range(f, t)));
  const rolloutOn = new Set(ro.filter((r) => String(r.stage ?? "off").trim() !== "off").map((r) => r.switch_name));
  let recordOnlySwitches = new Set<string>();
  try { recordOnlySwitches = new Set(recordOnlyOffFromSource(readFileSync(join(process.cwd(), "app/lib/switch-stage.ts"), "utf8"), new Set()).map((r) => r.name)); }
  catch { console.warn("記録だけのスイッチの名簿を読めなかった（app/lib/switch-stage.ts）＝記録だけのスイッチも試験の要る物として数える"); }

  const src = { workLogCommits: workLogCommitsOf(logs), runSwitchCount, rolloutOn, recordOnlySwitches };
  const rows = items.map((it) => itemJointsOf(it, src, nowMs));
  const all = loopTableOf(rows);
  const started = loopTableOf(startedRows(rows));
  const byArea = loopTablesByArea(rows);
  console.log(`# 改善の輪のつなぎ目（${jstDay(nowMs)}・${days}日・台帳 ${items.length}行・作業の記録の commit ${logs.length}行・試験の印 ${labels.length}（組の大きさが分かった ${runSwitchCount.size}）・段の表 off 以外 ${rolloutOn.size}・記録だけのスイッチ ${recordOnlySwitches.size}）`);
  console.log(loopJointsLine(all, days, started));
  console.log("");
  console.log("## 分野ごと（行の多い順・着いた/前の手に着いた）");
  for (const [k, v] of byArea) console.log(loopAreaLine(k, v));
  const lk = leakiestJoint(all);
  if (lk) {
    const keys = ["found", "owner", "dig", "fix", "exam", "prod", "measure", "judge"] as const;
    const prevKey = keys[keys.indexOf(lk.key) - 1];
    const stuck = rows.filter((r) => r.reach[prevKey] && !r.reach[lk.key] && r.ageDays > 3 && r.stage !== "todo").sort((a, b) => b.ageDays - a.ageDays).slice(0, 10);
    console.log("");
    console.log(`## 「${lk.ja}」の手前で止まっている、着手した古い行（上から10・id だけ）: ${stuck.map((r) => `#${r.id}（${STAGE_JA[r.stage] ?? r.stage}・${Math.floor(r.ageDays)}日）`).join("・") || "なし"}`);
  }
  const sk = leakiestJoint(started);
  if (sk) {
    const keys = ["found", "owner", "dig", "fix", "exam", "prod", "measure", "judge"] as const;
    const prevKey = keys[keys.indexOf(sk.key) - 1];
    const stuck = startedRows(rows).filter((r) => r.reach[prevKey] && !r.reach[sk.key] && r.ageDays > 3).sort((a, b) => b.ageDays - a.ageDays).slice(0, 10);
    console.log(`## 着手した行だけの一番「${sk.ja}」の手前で止まっている古い行（上から10・id だけ）: ${stuck.map((r) => `#${r.id}（${STAGE_JA[r.stage] ?? r.stage}・${Math.floor(r.ageDays)}日）`).join("・") || "なし"}`);
  }
  if (flag("write")) {
    const rate = lk && lk.prev ? Math.round((lk.reached / lk.prev) * 1000) / 10 : null;
    const row = { day: jstDay(nowMs), metric: LOOP_JOINTS_METRIC, scope: "all", value: rate, n: all.n, source: "scripts/audit-loop-joints.ts", detail: loopJointsDetail(all, byArea, days, started) };
    const { error } = await sb.from("quality_daily").upsert([row], { onConflict: "day,metric,scope" });
    if (error) throw new Error(`quality_daily ${LOOP_JOINTS_METRIC}: ${error.message}`);
    console.log(`\n書いた: quality_daily ${LOOP_JOINTS_METRIC}（${row.day}・値 ${rate ?? "-"}・n ${all.n}）`);
  }
})().catch((e) => { console.error("失敗:", e instanceof Error ? e.message : e); process.exit(1); });
