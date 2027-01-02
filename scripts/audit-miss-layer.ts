// scripts/audit-miss-layer.ts — 外れた判断の番ごとの層と連携の切れ目を、本番と試験の両方で数える（台帳 #2217・LLM 0・DB は読むだけ・--write の時だけ quality_daily へ・夜だけ）
//
// 2027-01-01 作業員W1（竹内さん 01/01 10時台・KB a159a2e9・c13ed800・統括役 01/01 の答え＝ア）: 部品は app/lib/miss-layer（層・比べ・行）・scripts/lib/miss-layer-prod（本番の番）・
//   scripts/lib/miss-layer-exam（試験の答案）・scripts/lib/miss-layer-read（読む所）。
//   本番: reply_match_28d と同じ番（scripts/audit-reply-match-tree と同じ窓と絞り）。60行ほどの軽い読み＝昼も回せる（統括役 01/01「9〜22時は本番の 57番の軽い読みだけ」）。
//   試験: 手元の答案のファイル（本物の外れの表の main の組の一番新しい晩・無ければ --exam-days 日の内）＝昼も数えてよい。
//     試験の問題の表の行と木（駅・木の層）を読むのは --exam-table の時だけ・夜だけ（9〜22時は断る）。
//   書く物: --json（既定 <exam-cache>/miss-layer/<主の日>.json・番の id は見張りの番の数の id と問題の id だけ・会話の id も本文も入れない）・
//     --write（quality_daily の miss_layer:*・夜だけ）。朝の1枚の行は標準出力。
// 実行: npx tsx --env-file=.env.local scripts/audit-miss-layer.ts [--days=28] [--day=YYYY-MM-DD] [--exam-cwd=<exam-night>] [--exam-night=MMDD] [--exam-days=3] [--exam-table] [--json[=<出力>]] [--write]
import { createClient } from "@supabase/supabase-js";
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { replyCompletionFrom, COMPLETION_WINDOW_DAYS } from "./lib/owner-model-metrics";
import { examCacheRoot } from "./lib/llm-cassette";
import { fetchAllRowsResult } from "./lib/fetch-all-rows";
import {
  missLayerTally, missLayerLinesOf, missLayerQdRows, missLayerOwnedQdRows, missLayerOwnedBy, ownedDaysOf, checkMissLayerMark, MISS_LAYER_TITLE_HEAD, MISS_LAYER_OWNER_ITEM_IDS,
  type LedgerItem, type MissLayerMark, type MissLayerQdRow, type MissLayerTally,
} from "../app/lib/miss-layer";
import { foundationGapLinesOf, foundationGapNightOf, foundationGapQdRow, missLayerGapTypesOf } from "../app/lib/foundation-gap";
import { readProdMissLayers, readMissLayerTable, readMissLayerTree } from "./lib/miss-layer-read";
import { examMissFilesOf, examMissLayerOf, type ExamMissRow, type ExamSpecLite } from "./lib/miss-layer-exam";
import { qdWriteOk, upsertQdGroups } from "./lib/quality-daily-write";
import { qdScopeIntoMetric } from "../app/lib/quality-daily-scope";

const arg = (k: string) => process.argv.find((a) => a === `--${k}` || a.startsWith(`--${k}=`));
const val = (k: string) => { const a = arg(k); return a && a.includes("=") ? a.slice(a.indexOf("=") + 1) : undefined; };
const D = 86_400_000;
const jstDay = (ms: number) => new Date(ms + 9 * 3_600_000).toISOString().slice(0, 10);
const jstHour = (ms: number) => new Date(ms + 9 * 3_600_000).getUTCHours();
const SOURCE = "scripts/audit-miss-layer.ts";

function noteCount(marks: readonly MissLayerMark[]): Record<string, [number, number]> {
  const out: Record<string, [number, number]> = {};
  for (const m of marks) for (const n of m.notes) { const x = out[n] ?? [0, 0]; if (m.ok) x[1]++; else x[0]++; out[n] = x; }
  return out;
}
const noteLine = (c: Record<string, [number, number]>) => Object.entries(c).sort((a, b) => b[1][0] + b[1][1] - a[1][0] - a[1][1]).map(([k, [m, h]]) => `${k} 外れ${m}・一致${h}`).join("／") || "なし";

async function main() {
  const now = Date.now();
  const mainLag = String(process.env.SELF_IMPROVE_MAIN_LAG ?? "").trim() === "2" ? 2 : 1;
  const mainDay = val("day") ?? jstDay(now - mainLag * D);
  const days = Math.max(1, Math.min(90, Math.floor(Number(val("days") ?? COMPLETION_WINDOW_DAYS)) || COMPLETION_WINDOW_DAYS));
  const fromDay = replyCompletionFrom(mainDay, days);
  const fromIso = new Date(Date.parse(`${fromDay}T00:00:00+09:00`)).toISOString();
  const toIso = new Date(Date.parse(`${mainDay}T00:00:00+09:00`) + D).toISOString();
  const h = jstHour(now), daytime = h >= 9 && h < 22;
  const wantWrite = !!arg("write"), wantExamTable = !!arg("exam-table");
  if (daytime && (wantWrite || wantExamTable)) { console.error(`9〜22時は ${wantWrite ? "--write" : "--exam-table"} をしない（今 ${h}時・統括役 01/01「全部の記録の読みと書き込みは夜だけ」）`); process.exitCode = 2; return; }
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "", { auth: { persistSession: false } });

  // ── 本番 ──
  const tree = await readMissLayerTree(sb);
  const prod = await readProdMissLayers(sb, { fromIso, toIso, tree });
  const prodMarks = prod.marks.map((x) => x.mark);
  const tp = missLayerTally(prodMarks);

  // ── 試験（手元の答案）──
  const examCwd = resolve(val("exam-cwd") ?? process.cwd());
  const specPath = join(examCwd, "scripts/brain-exam/spec.json"), resDir = join(examCwd, "scripts/brain-exam/results");
  let te: MissLayerTally | null = null, examInfo: Record<string, unknown> = { cwd: "（読めない）" };
  const examRows: Array<{ id: string; rep: number | null; mark: MissLayerMark }> = [];
  try {
    const spec = JSON.parse(readFileSync(specPath, "utf8")) as ExamSpecLite[];
    const byId = new Map(spec.map((p) => [String(p.id), p]));
    const files = readdirSync(resDir).filter((f) => f.endsWith(".jsonl")).map((name) => { try { return { name, mtimeMs: statSync(join(resDir, name)).mtimeMs }; } catch { return null; } }).filter((x): x is { name: string; mtimeMs: number } => !!x);
    const pick = examMissFilesOf(files, { night: val("exam-night") ?? null, days: Number(val("exam-days") ?? 3) || 3, nowMs: now });
    const rows: ExamMissRow[] = [];
    for (const f of pick.names) for (const l of readFileSync(join(resDir, f), "utf8").split(/\r?\n/)) {
      if (!l.trim()) continue;
      try { const r = JSON.parse(l) as ExamMissRow; if (r.id && byId.has(r.id)) rows.push(r); } catch { /* 壊れた行は数えない */ }
    }
    let table: Awaited<ReturnType<typeof readMissLayerTable>> | null = null;
    if (wantExamTable && rows.length) {
      const sp = rows.map((r) => byId.get(r.id)).filter((p): p is ExamSpecLite => !!p && !!p.conv && !!p.at);
      const ts = sp.map((p) => Date.parse(String(p.at))).filter(Number.isFinite);
      if (ts.length) table = await readMissLayerTable(sb, sp.map((p) => String(p.conv)), new Date(Math.min(...ts) - D).toISOString(), new Date(Math.max(...ts) + D).toISOString());
    }
    for (const r of rows) {
      const m = examMissLayerOf(r, byId.get(r.id) ?? null, { table: table?.byConv ?? null, tree: table ? tree.tree : null });
      if (m) examRows.push({ id: r.id, rep: r.rep == null ? null : Number(r.rep), mark: m });
    }
    te = missLayerTally(examRows.map((x) => x.mark));
    examInfo = { night: pick.night, files: pick.names.length, rows: rows.length, counted: examRows.length, table: table ? { rows: table.rows, split: table.split } : null };
  } catch (e) {
    examInfo = { error: e instanceof Error ? e.message.slice(0, 120) : String(e).slice(0, 120) };
  }

  // ── 台帳の行・続いた朝 ──
  // 値の「:」は PostgREST の or の区切りの字なので、値を "" で囲む
  // 2027-01-02 W1: 持ち主は葉か決め打ちの表の id で決める（題では決めない）＝表の行も id で引く
  const { data: items, error: itemsErr } = await fetchAllRowsResult<LedgerItem>((f, t) => sb.from("work_items").select("id, stage, owner, title, forecast_leaf")
    .or(`title.like."${MISS_LAYER_TITLE_HEAD}%",forecast_leaf.like."miss_layer/%",id.in.(${MISS_LAYER_OWNER_ITEM_IDS.join(",") || "0"})`).order("id").range(f, t) as never, { max: 2_000, label: "work_items（外れの層の行）" });
  if (itemsErr) { console.error(`work_items: ${itemsErr.message}`); process.exitCode = 1; }
  const led = items ?? [];
  const ownP = missLayerOwnedBy(tp.breaks[0] ?? null, led);
  const ownE = te ? missLayerOwnedBy(te.breaks[0] ?? null, led) : null;
  const ownedAll = (!tp.breaks.length || !!ownP) && (!te || !te.breaks.length || !!ownE) && (tp.breaks.length > 0 || (te?.breaks.length ?? 0) > 0);
  const { data: hist, error: histErr } = await fetchAllRowsResult<{ day: string; value: number | null }>((f, t) => sb.from("quality_daily").select("day, value").eq("metric", "miss_layer:top_owned").eq("scope", "all")
    .gte("day", jstDay(Date.parse(`${mainDay}T00:00:00Z`) - 21 * D)).lt("day", mainDay).order("day").range(f, t) as never, { max: 100, label: "quality_daily（外れの層の続いた朝）" });
  if (histErr) { console.error(`quality_daily: ${histErr.message}`); process.exitCode = 1; }
  const ownedDays = ownedDaysOf(mainDay, ownedAll, (hist ?? []).map((x) => ({ day: String(x.day).slice(0, 10), value: x.value == null ? null : Number(x.value) })));

  const gapTypes = missLayerGapTypesOf(prod.marks);
  // ── 朝の1枚 ──
  const broken = [...prodMarks, ...examRows.map((x) => x.mark)].map((m) => checkMissLayerMark(m)).filter((b) => b.length);
  console.log(`外れの層（${fromDay}〜${mainDay}・LLM 0）: 本番 ${prod.read.watch}番（判断の記録 ${prod.read.decisions}・押した AIX ${prod.read.presses}・表の行 ${prod.read.tableRows}・木の節 ${prod.read.treeNodes}${prod.treeDay ? `（${prod.treeDay}）` : ""}・試しの会話を外した ${prod.read.test}）`);
  for (const l of missLayerLinesOf(tp, { label: "本番（竹内さんの番・reply_match_28d と同じ番）", owned: ownP })) console.log(l);
  console.log(`    注（外れ・一致）: ${noteLine(noteCount(prodMarks))}`);
  if (te) {
    for (const l of missLayerLinesOf(te, { label: `試験（${examInfo.night ? `本物の外れの表 main の組 ${String(examInfo.night)}` : "答案の全部"}・${String(examInfo.files)}ファイル）`, owned: ownE })) console.log(l);
    console.log(`    注（外れ・一致）: ${noteLine(noteCount(examRows.map((x) => x.mark)))}`);
  } else console.log(`- 試験: 答案を読めない（${JSON.stringify(examInfo)}）`);
  for (const l of foundationGapLinesOf(gapTypes, { label: "本番の土台の穴（木・駅・部品 × 持つ／届く）" })) console.log(l);
  console.log(`- 一番多い所に台帳の行と持ち主: ${ownedAll ? "ある" : "無い"}（続いた朝 ${ownedDays}）・壊れた印 ${broken.length}${broken.length ? `（${[...new Set(broken.flat())].slice(0, 3).join("・")}）` : ""}`);
  if (broken.length) process.exitCode = 1;

  // ── 書く ──
  const j = arg("json");
  if (j) {
    const out = j.includes("=") ? resolve(j.slice(j.indexOf("=") + 1)) : join(examCacheRoot(), "miss-layer", `${mainDay}.json`);
    mkdirSync(dirname(out), { recursive: true });
    const slim = (m: MissLayerMark) => ({ ok: m.ok, layer: m.layer, sub: m.sub, brk: m.brk, flags: m.flags.map((f) => `${f.layer}:${f.sub}`), unseen: m.unseen, notes: m.notes });
    writeFileSync(out, JSON.stringify({
      v: "miss-layer@1", built_at: new Date(now).toISOString(), main_day: mainDay, from_day: fromDay,
      prod: { read: prod.read, tableSplit: prod.tableSplit, treeDay: prod.treeDay, tally: tp, owned: ownP ? { id: ownP.id, owner: ownP.owner } : null, rows: prod.marks.map((x) => ({ id: x.id, ...slim(x.mark) })) },
      exam: { ...examInfo, tally: te, owned: ownE ? { id: ownE.id, owner: ownE.owner } : null, rows: examRows.map((x) => ({ id: x.id, rep: x.rep, ...slim(x.mark) })) },
      owned: { all: ownedAll, days: ownedDays }, broken: broken.length,
    }));
    console.log(`json: ${out}`);
  }
  if (wantWrite) {
    // 2027-01-02 作業員W1（#2282・統括役の頼み）: 01/01 の晩は1回の upsert で試験の行（scope exam＝quality_daily_scope_chk の外）に断られ、
    //   本番の行も丸ごと0行だった。→ 本番の組と試験の組を別に書く（片方が断られても片方は残る）。決まりの外の行は送らずに断りの文（終わりの番号 1）。
    //   試験の行の形は案イ（統括役 01/02 の決め・DDL なし）: qdScopeIntoMetric で miss_layer:exam:<名>@all（例 miss_layer:exam:coverage）。#2217 の線も同じ名前
    const prodRows: MissLayerQdRow[] = [
      ...missLayerQdRows(tp, { day: mainDay, scope: "takeuchi", source: SOURCE, owned: ownP, extra: { read: prod.read, from: fromDay } }),
      ...missLayerOwnedQdRows({ day: mainDay, owned: ownedAll, days: ownedDays, source: SOURCE, detail: { takeuchi: ownP?.id ?? null, exam: ownE?.id ?? null } }),
      // 2027-01-01 作業員W1（#2221・問3）: 土台の穴の型（木・駅・部品 × 持つ／届く・本番の外れの番・会話 id8）＝晩の仕事 foundation-gap-ledger.ts が台帳へ写す（既定 on・止める時は REACH_GAP_FOUNDATION=off）
      foundationGapQdRow({ day: foundationGapNightOf(now), source: "miss_layer", types: gapTypes, script: SOURCE, extra: { mainDay } }),
    ];
    const examQd: MissLayerQdRow[] = te ? qdScopeIntoMetric(missLayerQdRows(te, { day: mainDay, scope: "exam", source: SOURCE, owned: ownE, extra: { night: examInfo.night ?? null, files: examInfo.files ?? null } })) : [];
    const res = await upsertQdGroups(sb, [{ label: `本番・${mainDay}`, rows: prodRows }, { label: `試験・${mainDay}`, rows: examQd }]);
    if (!qdWriteOk(res)) process.exitCode = 1;
  }
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; });
