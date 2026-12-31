// scripts/exam-stage-from-problem.ts — 試験の段を問題の status にする道具（EXAM_STAGE_FROM_PROBLEM）の置き場を作る・一覧を出す（LLM なし）
//
// 2026-12-24 W2（統括役の頼み 12/24 08:5x・KB 246945a7）。決め方と注は scripts/lib/exam-stage-from-problem.ts。
// 実行（どれも npx tsx --env-file=.env.local の後ろ）:
//   scripts/exam-stage-from-problem.ts --build        見張りの行（line_watch_turns の id・段・番の時刻だけ）を軽く読み、scripts/brain-exam/problem-conv-status.json に置く
//                                                    （読むのは 問題の見張りの id の行と、問題の status も見張りの id も無い問題の会話の行だけ。会話の文は読まない）
//   scripts/exam-stage-from-problem.ts --list [--table] [--changed] [--watch-first] [--json=<file>]   on にした時の問題ごとの段（DB も LLM も使わない・--watch-first は EXAM_STAGE_FROM_PROBLEM=watch の時）
//     --table: 本物の外れの表（scripts/brain-exam/realmiss-table.json）の問題だけ ／ --changed: proposing から変わる問題だけ並べる
import { readFileSync, writeFileSync } from "node:fs";
import { loadExamProblems } from "./lib/exam-brain-io";
import {
  EXAM_DEFAULT_CONV_STATUS, PROBLEM_CONV_STATUS_FILE, cleanStatus, ledgerStatusOf, loadWatchStatusMap, pickWatchRowForTurn, problemConvStatus, stageChangeTally, watchIdOf,
  type WatchStatus,
} from "./lib/exam-stage-from-problem";

const args = process.argv.slice(2);
const flag = (n: string) => args.includes(`--${n}`);
const arg = (n: string) => args.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3);

/** 本物の外れの表の問題（id → 種類・見張りの id） */
function tableRows(): Map<string, { kind: string; watch: number | null }> {
  const out = new Map<string, { kind: string; watch: number | null }>();
  try {
    const t = JSON.parse(readFileSync("scripts/brain-exam/realmiss-table.json", "utf8")) as { windows?: unknown };
    JSON.stringify(t.windows ?? [], (_k, v) => {
      if (v && typeof v === "object" && typeof (v as { id?: unknown }).id === "string" && /^q\d+$/.test((v as { id: string }).id) && typeof (v as { kind?: unknown }).kind === "string") {
        const w = Number((v as { watch?: unknown }).watch);
        out.set((v as { id: string }).id, { kind: (v as { kind: string }).kind, watch: Number.isInteger(w) && w > 0 ? w : null });
      }
      return v;
    });
  } catch { /* 表が無い時は空 */ }
  return out;
}

async function build() {
  const { createClient } = await import("@supabase/supabase-js");
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "", { auth: { persistSession: false } });
  const { spec, full } = loadExamProblems(".");
  const table = tableRows();
  const byId = new Map<string, number>(); // 問題 → 見張りの id
  const needTurn: Array<{ id: string; conv: string; at: string }> = [];
  for (const s of spec) {
    const p = full.get(s.id) as unknown as { ledger?: Record<string, unknown> } | undefined;
    const wid = watchIdOf(s as never) ?? table.get(s.id)?.watch ?? null;
    if (wid) byId.set(s.id, wid);
    else if (!ledgerStatusOf(p) && typeof s.conv === "string" && s.conv && typeof s.at === "string" && s.at) needTurn.push({ id: s.id, conv: s.conv, at: s.at });
  }
  const items: Record<string, WatchStatus> = {};
  // ① 見張りの id がある問題（id で読む・100件ずつ）
  const ids = [...new Set(byId.values())];
  const rowsById = new Map<number, { id: number; customer_turn_at: string | null; conv_status: string | null }>();
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error } = await sb.from("line_watch_turns").select("id, customer_turn_at, conv_status").in("id", ids.slice(i, i + 100));
    if (error) throw new Error(`line_watch_turns(id): ${error.message}`);
    for (const r of (data ?? []) as Array<{ id: number; customer_turn_at: string | null; conv_status: string | null }>) rowsById.set(Number(r.id), r);
  }
  for (const [qid, wid] of byId) { const r = rowsById.get(wid); if (r) items[qid] = { watchId: wid, status: cleanStatus(r.conv_status), turnAt: r.customer_turn_at, by: "id" }; }
  // ② 問題の status も見張りの id も無い問題（会話ごとに番の行を読み、番の時刻より前で一番新しい行）
  const convs = [...new Set(needTurn.map((x) => x.conv))];
  const rowsByConv = new Map<string, Array<{ id: number; customer_turn_at: string | null; conv_status: string | null }>>();
  for (let i = 0; i < convs.length; i += 20) {
    for (let from = 0; ; from += 1000) {
      const { data, error } = await sb.from("line_watch_turns").select("id, conversation_id, customer_turn_at, conv_status").in("conversation_id", convs.slice(i, i + 20)).order("id").range(from, from + 999);
      if (error) throw new Error(`line_watch_turns(conv): ${error.message}`);
      for (const r of (data ?? []) as Array<{ id: number; conversation_id: string; customer_turn_at: string | null; conv_status: string | null }>) {
        const a = rowsByConv.get(r.conversation_id) ?? []; a.push(r); rowsByConv.set(r.conversation_id, a);
      }
      if (!data || data.length < 1000) break;
    }
  }
  let turnHit = 0;
  for (const x of needTurn) {
    const r = pickWatchRowForTurn(rowsByConv.get(x.conv) ?? [], x.at);
    if (r) { items[x.id] = { watchId: Number(r.id), status: cleanStatus(r.conv_status), turnAt: r.customer_turn_at, by: "turn" }; turnHit++; }
  }
  const sorted = Object.fromEntries(Object.entries(items).sort(([a], [b]) => Number(a.slice(1)) - Number(b.slice(1)) || (a < b ? -1 : 1)));
  writeFileSync(PROBLEM_CONV_STATUS_FILE, `${JSON.stringify({
    note: "試験の段を問題の status にする道具（EXAM_STAGE_FROM_PROBLEM）の見張りの段。id と段だけ。作り直し: npx tsx --env-file=.env.local scripts/exam-stage-from-problem.ts --build",
    builtAt: new Date().toISOString(), items: sorted,
  }, null, 1)}\n`);
  // 問題の status と見張りの段が両方ある問題の一致（見張りの段は番の間の最後の段＝返信の後に進んだ段のことがある）
  let both = 0, same = 0; const diff: string[] = [];
  for (const s of spec) {
    const led = ledgerStatusOf(full.get(s.id) as never); const w = items[s.id];
    if (led && w?.status) { both++; if (led === w.status) same++; else diff.push(`${s.id}:${led}→${w.status}`); }
  }
  console.log(`置いた: ${PROBLEM_CONV_STATUS_FILE}（${Object.keys(sorted).length}問）`);
  console.log(`  見張りの id で読んだ ${byId.size}問（行あり ${[...byId.values()].filter((w) => rowsById.has(w)).length}）・status も id も無い ${needTurn.length}問のうち番の行が見つかった ${turnHit}`);
  console.log(`  問題の status と見張りの段の両方がある ${both}問: 同じ ${same}・違う ${both - same}${diff.length ? `（${diff.slice(0, 20).join(" ")}${diff.length > 20 ? " …" : ""}）` : ""}`);
}

function list() {
  const { spec, full } = loadExamProblems(".");
  const table = tableRows();
  const watch = loadWatchStatusMap(".");
  const only = flag("table") ? new Set(table.keys()) : null;
  const rows = spec.filter((s) => !only || only.has(s.id)).map((s) => {
    const p = (full.get(s.id) ?? { id: s.id }) as unknown as { id: string; ledger?: Record<string, unknown> };
    const r = problemConvStatus({ ...p, id: s.id }, watch, { watchFirst: flag("watch-first") });
    return { id: s.id, kind: table.get(s.id)?.kind ?? "-", problem: ledgerStatusOf(p), watch: watch.get(s.id)?.status ?? null, watchBy: watch.get(s.id)?.by ?? null, ...r };
  });
  const tl = stageChangeTally(rows);
  console.log(`■ EXAM_STAGE_FROM_PROBLEM=${flag("watch-first") ? "watch" : "on"} の時の段（${only ? "本物の外れの表" : "試験の全部の問題"} ${tl.n}問・off は全部 ${EXAM_DEFAULT_CONV_STATUS}）`);
  console.log(`  proposing から変わる ${tl.changed}問・決め方: 問題の status ${tl.bySrc.problem}・見張りの行 ${tl.bySrc.watch}・作れず proposing ${tl.bySrc.default}`);
  console.log(`  段の内訳: ${Object.entries(tl.byStatus).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join("・")}`);
  if (!watch.size) console.log(`  ⚠ ${PROBLEM_CONV_STATUS_FILE} が無い（--build の前）＝見張りの行の段は使えない`);
  const show = flag("changed") ? rows.filter((r) => r.status !== EXAM_DEFAULT_CONV_STATUS || r.src === "default") : rows;
  for (const r of show) console.log(`  ${r.id.padEnd(5)} ${r.kind.padEnd(6)} 問題=${r.problem ?? "-"} 見張り=${r.watch ?? "-"}${r.watchBy === "turn" ? "(番)" : ""} → ${r.status}（${r.src}）`);
  const out = arg("json");
  if (out) writeFileSync(out, JSON.stringify({ tally: tl, rows }, null, 1));
}

const main = flag("build") ? build : flag("list") ? async () => list() : async () => console.log("--build（見張りの行を軽く読む）／--list [--table] [--changed] [--json=]");
main().catch((e) => { console.error(e); process.exit(1); });
