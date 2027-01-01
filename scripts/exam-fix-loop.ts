// scripts/exam-fix-loop.ts — 試験の輪（台帳 #1786・柱3・作業員W1・2026-12-26）: 試験で見つけた弱い所を 4つ（質・土台・整理・連携）と柱に分け、束ねる先を決め、直した行の済みを確かめる
//   判断は全部 scripts/lib/exam-fix-loop.ts の純関数（LLM 0）。ここは読む・書くだけ。既定は DB 0＝手元のファイルだけ・書くのは計画の json だけ
//   読む物: --cwd（既定 今の作業ツリー）の scripts/brain-exam/results/*.jsonl のうち --days（既定 7）以内の答案と spec.json の正解
//           <exam-cache>/decision-exam-align.json（決めの届き・正解の食い違い）・<exam-cache>/exam-part-reach/latest.json（連携の4つ・晩の鎖の audit-exam-part-reach が書く）
//           <exam-cache>/strategy-table/summary.json・holes.json・kb-links.json（地図の点検＝作戦の表の穴と葉・12/26 #1763・--days より古ければ束にしない）
//   --db: 台帳の開いた行（id・題・段・親・スイッチ）と輪の触った行（次の一手に輪の一言・題の頭が輪の型）を1回ずつ読む。無い時は表の行が開いている前提の案（ledgerRead=false）
//   --prod-delay（--db と一緒）: 本番の段ごとの遅れ（判断の記録 digest.itm の中央値・p90・--days）を連携の確かめに足す（統括役 03:51「新しい行は作らない」＝計画と朝の1行だけ）
//   --write（統括役の OK の後）: quality_daily exam_loop:*（found・placed・bundled・reflected・stalled）
//   --ledger=on（--db と一緒・統括役の OK の後・既定 shadow＝計画に書くだけ）: 束ねる行の次の一手に輪の一言（前の文は消さない・同じ日の同じ型は1回）・新しい柱の子を1行（origin found_gap・親と pillar_order つき）
//   書く物: <exam-cache>/exam-fix-loop/<日>.json と latest.json（型・数・問題と部品の id・台帳の行の番号だけ。答案の文・お客様の言葉・ブレインの訳は持たない）
// 実行: npx tsx scripts/exam-fix-loop.ts [--cwd=<exam-night>] [--days=7] [--db] [--prod-delay] [--write] [--ledger=shadow|on]
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { examCacheRoot } from "./lib/llm-cassette";
import { fetchAllRowsResult, type PageResult } from "./lib/fetch-all-rows";
import { missLayerOf, type MissRow } from "./lib/exam-miss-layer";
import {
  LOOP_KINDS, LOOP_TYPES, KNOWN_CHILD_PARENT, missBundlesOf, decisionBundleOf, goldConflictBundleOf, partBundlesOf, placeBundle, loopNoteOf, appendLoopNote,
  doneChecksOf, loopTypeOfRow, loopMetrics, loopMorningLine, loopFlowCheck, loopQualityRows, itmStatsOf, intakeCaveatOf, intakeReachPhrase,
  mapBundlesOf, loopThoughtsOf, loopThoughtProblems,
  type LoopBundle, type LoopKind, type LoopTypeKey, type MissItem, type PartRowLite, type LedgerRowLite, type LoopPlacement, type RowDoneCheck, type AlignGapLite, type ItmStat, type MapHoleTop,
} from "./lib/exam-fix-loop";
import { workThoughts } from "./lib/second-takeuchi-thoughts";
import { gateCtxOf, gateAllowsInsert, gateTail } from "./lib/redetect-gate-run"; // 2027-01-01 作業員W1（#2235・統括役の選択 ア）: 柱の子を作る前の入口（同じ題の開いた行に重ねる・済んだ行に止めた1行）
import { STRATEGY_LEAVES } from "../app/lib/strategy-table";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const flag = (k: string) => process.argv.includes(`--${k}`);
const cwd = resolve(arg("cwd", process.cwd()));
const days = Number(arg("days", "7")) || 7;
const useDb = flag("db"), prodDelay = flag("prod-delay"), doWrite = flag("write");
const ledgerMode = arg("ledger", "shadow") === "on" ? "on" : "shadow";
if ((prodDelay || ledgerMode === "on") && !useDb) { console.error("--prod-delay と --ledger=on は --db と一緒に"); process.exit(2); }
const nowMs = Date.now();
const day = new Date(nowMs + 9 * 3_600_000).toISOString().slice(0, 10);
const md = day.slice(5).replace("-", "/");
const root = examCacheRoot();
const readJson = <T>(p: string): T | null => { try { return JSON.parse(readFileSync(p, "utf8")) as T; } catch { return null; } };

// ① 束を集める
const spec = readJson<Array<{ id: string; accept?: string[] }>>(join(cwd, "scripts/brain-exam/spec.json")) ?? [];
const acceptOf = new Map(spec.map((p) => [p.id, p.accept ?? []]));
const R = join(cwd, "scripts/brain-exam/results");
const since = nowMs - days * 86_400_000;
const items: MissItem[] = [];
let files = 0, answerRows = 0;
for (const f of existsSync(R) ? readdirSync(R).filter((x) => x.endsWith(".jsonl")) : []) {
  try { if (statSync(join(R, f)).mtimeMs < since) continue; } catch { continue; }
  files++;
  for (const l of readFileSync(join(R, f), "utf8").split(/\r?\n/)) {
    if (!l.trim()) continue;
    let r: MissRow; try { r = JSON.parse(l) as MissRow; } catch { continue; }
    if (!r.id || !acceptOf.has(r.id) || !r.brain) continue;
    answerRows++;
    const accept = acceptOf.get(r.id) ?? [];
    const v = missLayerOf(r, accept);
    // v.why はブレインの書いた材料の不足の文を含む＝持たない（層・土台・場面だけ）
    if (v) items.push({ id: r.id, layer: v.layer, got: r.path?.code ?? null, accept, held: null, foundation: v.foundation, scene: v.scene });
  }
}
const miss = missBundlesOf(items);
type AlignFile = { at?: string; gaps?: AlignGapLite[]; field?: { conflicts?: number | unknown[] | null; retired?: number | unknown[] | null } | null };
const align = readJson<AlignFile>(join(root, "decision-exam-align.json"));
type PartFile = { at?: string; night?: string | null; rows?: PartRowLite[]; coverage?: { untyped?: string[] } | null };
const partFile = readJson<PartFile>(join(root, "exam-part-reach", "latest.json"));
const partRows = partFile?.rows ?? [];
// 2026-12-26 作業員W1（台帳 #1763 (c)・考え em:map_axis_check）: 地図の点検（作戦の表の読み出しの穴・葉）。晩の鎖は strategy-table-readout がこの台本より前に書く。
//   --days より古い読み出しは使わない（その窓で見つけた物でない）＝束を作らず、読んだ物の行に「古い」と出す
type StSummaryFile = { generatedAt?: string; leaves?: { unused?: string[] } | null };
type KbLinksFile = { generatedAt?: string; ruleless?: string[] | null };
const stDir = join(root, "strategy-table");
const stSummary = readJson<StSummaryFile>(join(stDir, "summary.json"));
const stHoles = readJson<{ holes?: Record<string, number>; top?: MapHoleTop[] }>(join(stDir, "holes.json"));
const kbLinks = readJson<KbLinksFile>(join(stDir, "kb-links.json"));
const freshAt = (iso: string | undefined): boolean => !!iso && Number.isFinite(Date.parse(iso)) && Date.parse(iso) >= since;
const stFresh = freshAt(stSummary?.generatedAt), kbFresh = freshAt(kbLinks?.generatedAt);
const mapBundles = mapBundlesOf({
  holes: stFresh ? stHoles?.holes ?? null : null, top: stFresh ? stHoles?.top ?? null : null, unused: stFresh ? stSummary?.leaves?.unused ?? null : null,
  ruleless: kbFresh ? kbLinks?.ruleless ?? null : null, joins: STRATEGY_LEAVES.filter((l) => l.kind === "join").map((l) => l.id),
});
const bundles: LoopBundle[] = [
  ...miss.bundles,
  ...[decisionBundleOf(align?.gaps ?? []), goldConflictBundleOf(align?.field)].filter((b): b is LoopBundle => !!b),
  ...partBundlesOf(partRows, partFile?.coverage?.untyped ?? null),
  ...mapBundles,
];
// 束の考えの自己点検（考えの id は第2の竹内の仕事の進め方 workThoughts にある物だけ）
const thoughtProblems = loopThoughtProblems(workThoughts().map((t) => t.id));
const unplaced = [...miss.unplaced];
const todayN: Partial<Record<LoopTypeKey, number>> = {};
for (const b of bundles) todayN[b.type] = (todayN[b.type] ?? 0) + b.n;

async function main() {
  const sb = useDb ? createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "", { auth: { persistSession: false } }) : null;
  // ② 置き場
  let ledgerRead = false;
  let open: LedgerRowLite[] = Object.entries(KNOWN_CHILD_PARENT).map(([id, parent]) => ({ id: Number(id), title: "", stage: "todo", parent_id: parent }));
  let loopRows: LedgerRowLite[] = [];
  if (sb) {
    const o = await fetchAllRowsResult<LedgerRowLite>((a, b) => sb.from("work_items").select("id,title,stage,parent_id,switch_name").not("stage", "in", "(done,dropped)").order("id").range(a, b), { label: "exam-fix-loop open" });
    const t = await fetchAllRowsResult<LedgerRowLite>((a, b) => sb.from("work_items").select("id,title,stage,parent_id,switch_name,next_step").or("next_step.like.\"*試験の輪 #1786*\",title.like.\"試験の輪:*\"").order("id").range(a, b), { label: "exam-fix-loop touched" });
    if (o.error || t.error) console.log(`台帳を読めない（${o.error?.message ?? t.error?.message}）＝表の行が開いている前提の案`);
    else { open = o.data ?? []; loopRows = (t.data ?? []).filter((r) => loopTypeOfRow(r) != null); ledgerRead = true; }
  }
  const placed: Array<{ bundle: LoopBundle; place: LoopPlacement }> = bundles.map((bundle) => ({ bundle, place: placeBundle(bundle, open) }));
  // ③ 済みの関所（輪の触った on・done の行）
  const done: RowDoneCheck[] = doneChecksOf(loopRows, partRows, todayN);
  // 03:51 の選択: 本番の段ごとの遅れ
  let delay: { stat: ItmStat; caveat: ReturnType<typeof intakeCaveatOf> } | null = null;
  if (sb && prodDelay) {
    // 2026-12-26 作業員W1（#1830）: ci（入口の答えが記録に入ったか）も同じ行で読む＝「材料に間に合った」と「記録には届く」を並べる
    const d = await fetchAllRowsResult<{ itm: string | null; ci: string | null }>((a, b) => sb.from("brain_decision_logs").select("itm:digest->>itm, ci:digest->>ci").gte("created_at", new Date(since).toISOString()).not("digest->>itm", "is", null).order("created_at").range(a, b) as unknown as PromiseLike<PageResult<{ itm: string | null; ci: string | null }>>, { label: "exam-fix-loop itm" });
    if (d.error) console.log(`本番の段ごとの遅れを読めない（${d.error.message}）`);
    else { const rows = d.data ?? []; const stat = itmStatsOf(rows.map((x) => x.itm), rows.map((x) => typeof x.ci === "string" && x.ci !== "")); delay = { stat, caveat: intakeCaveatOf(partRows, stat) }; }
  }
  // ④ 朝の数
  const m = loopMetrics(placed.map((p) => p.place), unplaced, done);
  const byKind: Partial<Record<LoopKind, number>> = {};
  for (const p of placed) if (!p.place.problem) byKind[p.place.kind] = (byKind[p.place.kind] ?? 0) + 1;
  const morning = loopMorningLine(m, byKind);
  const flow = loopFlowCheck(m);
  console.log(morning);
  const stAt = stSummary?.generatedAt ? new Date(Date.parse(stSummary.generatedAt) + 9 * 3_600_000).toISOString().slice(5, 16).replace("T", " ") : null;
  console.log(`- 読んだ物: 答案 ${answerRows}行（${files}本・${days}日）・外れ ${items.length}回／決めの届き ${align ? `${(align.gaps ?? []).length}件（${align.at?.slice(0, 16) ?? "-"}）` : "無い"}／連携の4つ ${partFile ? `部品 ${partRows.length}（晩 ${partFile.night ?? "-"}）` : "無い（晩の鎖の audit-exam-part-reach の前）"}／地図の点検 ${stSummary ? `作戦の表 ${stAt ?? "-"}${stFresh ? "" : "（古い＝束にしない）"}・決まりの葉 ${kbLinks ? (kbFresh ? "あり" : "古い") : "無い"}` : "無い（晩の鎖の strategy-table-readout の前）"}／台帳 ${ledgerRead ? `開いた行 ${open.length}・輪の触った行 ${loopRows.length}` : "読んでいない（表の行が開いている前提）"}`);
  for (const k of LOOP_KINDS) {
    const xs = placed.filter((p) => p.place.kind === k);
    if (!xs.length) continue;
    console.log(`- ${k}: ${xs.map(({ bundle: b, place: p }) => `${b.type} ${b.n}${b.source === "exam_miss" ? "回" : "件"}→${p.action === "bundle" ? `#${p.rowId ?? "-"}` : p.action === "new_child" ? `柱${p.pillar}の新しい子` : "聞く候補"}${p.problem ? `（${p.problem}）` : ""}`).join("・")}`);
  }
  // 2026-12-26 作業員W1（#1763 (c)）: 束ごとの直す時の考え（第2の竹内の仕事の進め方）。考えの表と食い違えば出す（自己点検）
  console.log(`- 束の考え（#1763）: ${[...new Set(placed.flatMap(({ bundle: b }) => loopThoughtsOf(b.type)))].join("・") || "束なし"}${thoughtProblems.length ? `／⚠ 考えの点検 ${thoughtProblems.length}（${thoughtProblems.slice(0, 3).join("・")}）` : ""}`);
  if (unplaced.length) console.log(`- 4つに入らない: ${unplaced.map((u) => `${u.n}回（${u.ids.join(",")}）`).join("・")}`);
  for (const d of done) console.log(`- 済みの関所 #${d.rowId}（${d.stage}・${d.type}）: ${d.why}`);
  if (delay) console.log(`- ${delay.caveat?.line ?? `本番の段ごとの遅れ（${delay.stat.n}番）: 入口の答えは${intakeReachPhrase(delay.stat)}（入口へ渡す部品の注意なし）`}`);
  console.log(`- 流れの点検の案（${flow.key}）: ${flow.ok ? "緑" : "赤"}・${flow.line}`);
  const plan = {
    at: new Date(nowMs).toISOString(), day, days, ledgerRead, ledgerMode,
    sources: {
      results: { files, rows: answerRows, missed: items.length }, align: align ? { at: align.at ?? null, gaps: (align.gaps ?? []).length } : null, partReach: partFile ? { at: partFile.at ?? null, night: partFile.night ?? null, parts: partRows.length } : null,
      map: stSummary || kbLinks ? { strategyTableAt: stSummary?.generatedAt ?? null, strategyTableFresh: stFresh, kbLinksAt: kbLinks?.generatedAt ?? null, kbLinksFresh: kbFresh, bundles: mapBundles.length } : null,
    },
    bundles: placed.map(({ bundle: b, place: p }) => ({ type: b.type, kind: LOOP_TYPES[b.type].kind, pillar: LOOP_TYPES[b.type].pillar, source: b.source, n: b.n, ids: b.ids, cells: b.cells, thoughts: loopThoughtsOf(b.type), action: p.action, rowId: p.rowId, parentId: p.parentId, title: p.title, problem: p.problem ?? null, why: p.why })),
    thoughtProblems,
    unplaced, done, metrics: m, byKind, morning, flow,
    ...(delay ? { prodDelay: { stat: delay.stat, intakeKeys: delay.caveat?.keys ?? [], line: delay.caveat?.line ?? null } } : {}),
  };
  const dir = join(root, "exam-fix-loop");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${day}.json`), JSON.stringify(plan, null, 1));
  writeFileSync(join(dir, "latest.json"), JSON.stringify(plan, null, 1));
  // 晩の鎖は最後の1行を係のログに残す＝朝の1行と点検をここに（--write・--ledger=on の行はこの後に出る）
  console.log(`書いた: exam-fix-loop/${day}.json（台帳 ${ledgerRead ? "読んだ" : "読まない回"}・流れの点検 ${flow.ok ? "緑" : "赤"}）｜${morning.replace(/^-\s*/, "")}`);
  if (!sb) return;
  if (doWrite) {
    const { error } = await sb.from("quality_daily").upsert(loopQualityRows(m, byKind, day, "scripts/exam-fix-loop.ts（作業員W1・#1786）"), { onConflict: "day,metric,scope" });
    console.log(error ? `quality_daily に書けない（${error.message}）` : `quality_daily exam_loop:*（${day}）を書いた`);
  }
  if (ledgerMode !== "on" || !ledgerRead) return;
  const gate = gateCtxOf("exam-fix-loop");
  for (const { bundle: b, place: p } of placed) {
    if (p.problem || p.action === "ask") continue;
    const note = loopNoteOf(b, md);
    if (p.action === "bundle" && p.rowId != null) {
      const { data, error } = await sb.from("work_items").select("next_step").eq("id", p.rowId).single();
      if (error) { console.log(`  #${p.rowId} を読めない（${error.message}）`); continue; }
      const next = appendLoopNote((data as { next_step: string | null }).next_step, note);
      if (next == null) continue;
      const { error: ue } = await sb.from("work_items").update({ next_step: next, updated_at: new Date().toISOString() }).eq("id", p.rowId);
      console.log(ue ? `  #${p.rowId} に足せない（${ue.message}）` : `  #${p.rowId} に輪の一言（${b.type}）`);
    } else if (p.action === "new_child" && p.parentId != null && p.title) {
      if (!(await gateAllowsInsert(sb, gate, { title: p.title, origin: "found_gap" }))) { const g = gate.log[gate.log.length - 1]; console.log(`  柱${p.pillar}の子は作らない（入口 #2235: ${g?.kind ?? "?"} → #${g?.to ?? "?"}・${b.type}）`); continue; }
      const { data: sib } = await sb.from("work_items").select("pillar_order").eq("parent_id", p.parentId).order("pillar_order", { ascending: false, nullsFirst: false }).limit(1);
      const order = Number((sib as Array<{ pillar_order: number | null }> | null)?.[0]?.pillar_order ?? 0) + 1;
      const row = { title: p.title, area: "試験の輪", origin: "found_gap", stage: "todo", owner: null, priority: 2, parent_id: p.parentId, pillar_order: order, requested_at: new Date().toISOString(),
        next_step: note, done_definition: "同じ型の外れが減り、直しのスイッチの部品が連携の4つで反映まで出たら済み（scripts/exam-fix-loop.ts の済みの関所）", quality_target: "試験の外れの型を柱の仕事にして閉じる（#1786）" };
      const { data, error } = await sb.from("work_items").insert(row).select("id").single();
      if (error) { console.log(`  柱${p.pillar}の子を足せない（${error.message}）`); continue; }
      await sb.from("work_item_events").insert({ item_id: (data as { id: number }).id, from_stage: null, to_stage: "todo", actor: "exam-fix-loop", note: `#1786 試験の輪（${b.type}）` });
      console.log(`  柱${p.pillar}の子 #${(data as { id: number }).id}（${b.type}）`);
    }
  }
  const tail = gateTail(gate);
  if (tail) console.log(`  台帳の入口${tail.replace(/^・入口/, "")}`);
}
main().then(() => { process.exitCode = 0; }, (e) => { console.error(e instanceof Error ? e.message : String(e)); process.exitCode = 1; }); // process.exit は使わない（Windows の 0xC0000409 の落ち・13330ed0b と同じ・晩の鎖で書いた後に落ちた 5回）
