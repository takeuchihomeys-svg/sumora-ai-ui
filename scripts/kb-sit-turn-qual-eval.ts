// scripts/kb-sit-turn-qual-eval.ts — 番の側の条件（BRAIN_KB_SIT_TURN_QUAL・app/lib/kb-sit-turn-qual.ts）を入れた時、状況の表の上位3がどう変わるか（LLM なし・DB なし）
//
// 2026-12-24 作業員W2（統括役 案2）: 「今の表と全部の問題で、どの決め（条件を持つ決めのうち何本）がどの問題で上位3に入るかを LLM なしで当て直して表に。当てすぎも数える」
// 使い方:
//   決めの題・札の写し（軽い読み・本文は読まない・9〜22時も可の大きさ＝状況の表の id だけ）:
//     npx tsx --env-file=.env.local scripts/kb-sit-turn-qual-eval.ts --read --rows-out=<file>
//   当て直し（DB なし）: npx tsx scripts/kb-sit-turn-qual-eval.ts --rows=<file> [--table] [--stage=exam|problem|ledger] [--context] [--show] [--json=<file>]
//     --stage=exam（既定）: 試験と同じ段 proposing（brain-exam は段を proposing に固定・EXAM_STAGE_FROM_PROBLEM off）
//     --stage=problem: 問題のその番の段（scripts/lib/exam-stage-from-problem の problemConvStatus）／--stage=ledger: 台帳の段（kb-situation.factsOfProblem）
//     --context: BRAIN_KB_SIT_CONTEXT も on の形で当てる（今夜の束は off）
// 見るもの（3つの当て方の上位3・P0 は除く）:
//   off＝今（番の側の条件なし）／on＝番の側の条件＋決めの側の直し（refineForTurnQual）／素＝番の側の条件だけ（決めの側の直しなし＝当てすぎの見積り）
// 入った決めの向きの照らし（私の判定・道の符号だけ）: 決めの一手（reply／promise／aix の種類）を問題の正解（accept）・禁じ手（mustNot）の符号と比べる
//   合う＝符号が同じ／向きは合う＝返信の側どうし・AIX の側どうし（種類か形が違う）／違う＝返信と AIX が逆／禁じ手＝決めの一手が mustNot にある
// ⚠ 近似: 古い資料（old_material）は本番では物件ごとの台帳の「資料が古い」の印（stale-material）。ここでは台帳の送付・確認の時刻と今の番の問いから近い計算で作る。
//   送れる候補（出し切りの入力 pickupReady）は台帳の property_pickups の未送付から。
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { loadExamProblems } from "./lib/exam-brain-io";
import { factsOfProblem } from "./kb-situation";
import { turnSituationOf, refineKbSituation, type KbSituation, type TurnFacts, type Qualifier } from "../app/lib/brain-kb-situation";
import { pickPulledRows } from "../app/lib/brain-priority-server";
import { turnQualifiersOf, resultsReadyKinds, TURN_QUALIFIERS, type TurnQualInput, type TurnQualMsg } from "../app/lib/kb-sit-turn-qual";
import { topicOf } from "../app/lib/property-thread";
import { problemConvStatus, loadWatchStatusMap } from "./lib/exam-stage-from-problem";
import type { RagRow } from "../app/lib/design-knowledge-rag";

const argv = process.argv.slice(2);
const arg = (k: string) => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const flag = (k: string) => argv.includes(`--${k}`);
const SIT_FILE = "app/lib/kb-situations.json";
type Row = { id: string; title: string; tags: string[] | null; priority: number | null; is_current: boolean; created_at: string };
const id8 = (s: string) => s.slice(0, 8);

async function readRows(out: string) {
  const { createClient } = await import("@supabase/supabase-js");
  const ids = (JSON.parse(readFileSync(SIT_FILE, "utf8")).items as Array<{ id: string }>).map((s) => s.id);
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
  const rows: Row[] = [];
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error } = await sb.from("system_design_thinking").select("id, title, tags, priority, is_current, created_at").in("id", ids.slice(i, i + 100));
    if (error) throw new Error(error.message);
    rows.push(...((data ?? []) as Row[]));
  }
  writeFileSync(out, JSON.stringify(rows));
  console.log(`状況の表 ${ids.length}行の id で読んだ ${rows.length}行 → ${out}`);
}

// ── 問題 → 番の側の条件の入力 ─────────────────────────────────────────────
type P = Record<string, any>;
const rowOf = (r: any) => r?.row ?? r;
export function turnQualInputOfProblem(p: P): TurnQualInput {
  const atMs = Date.parse(String(p.at ?? ""));
  const iso = (agoMin: unknown) => (Number.isFinite(atMs) && typeof agoMin === "number" ? new Date(atMs - agoMin * 60_000).toISOString() : null);
  const ctx = (p.context ?? []) as Array<{ s: string; t: string; aix?: boolean; ago?: number }>;
  const messages: TurnQualMsg[] = [
    ...ctx.map((m) => ({ sender: m.s === "customer" ? "customer" : "staff", text: m.t ?? "", createdAt: iso(m.ago), isAix: !!m.aix })),
    { sender: "customer", text: String(p.customer ?? ""), createdAt: Number.isFinite(atMs) ? new Date(atMs).toISOString() : null },
  ];
  const L = p.ledger ?? {};
  const before = (s: unknown) => typeof s === "string" && (!Number.isFinite(atMs) || Date.parse(s) <= atMs);
  const aixRows = ((L.aix_usage_logs ?? []) as unknown[]).map(rowOf).filter((r: any) => before(r.sent_at)).map((r: any) => ({ aix_type: r.aix_type ?? null, sent_at: r.sent_at ?? null, check_pattern: r.check_pattern ?? null }));
  const pend = ((L.property_pickups ?? []) as unknown[]).map(rowOf).filter((r: any) => r.status === "pending" && !r.expired_at && before(r.created_at) && (!Number.isFinite(atMs) || atMs - Date.parse(r.created_at) <= 7 * 864e5));
  return { messages, aixRows, pickupReady: pend.length ? true : null, propertyThreadNote: staleNoteApprox(p, aixRows), status: null, turnText: String(p.customer ?? "") };
}
/** 古い資料の近い計算: こちらが物件を送っていて、今の番が空き・内覧・費用・値下げ・申込の問いで、送付・確認・内覧の一番新しい時から7日以上 */
export function staleNoteApprox(p: P, aixRows: ReadonlyArray<{ aix_type: string | null; sent_at: string | null }>): string {
  const atMs = Date.parse(String(p.at ?? ""));
  if (!Number.isFinite(atMs)) return "";
  const text = String(p.customer ?? "");
  const tp = topicOf(text);
  if (!["vacancy", "viewing", "cost", "discount"].includes(tp) && !/申込|申し込/.test(text)) return "";
  const L = p.ledger ?? {};
  const sp = ((L.sent_properties ?? []) as unknown[]).map(rowOf);
  if (!sp.length) return "";
  const times = [
    ...sp.flatMap((r: any) => [r.sent_at, r.recruitment_checked_at]),
    ...aixRows.filter((r) => ["property_send", "property_recommendation", "property_check_result"].includes(String(r.aix_type))).map((r) => r.sent_at),
    ...((L.viewings ?? []) as unknown[]).map(rowOf).map((r: any) => r.created_at),
  ].map((s) => Date.parse(String(s ?? ""))).filter((x) => Number.isFinite(x) && x <= atMs);
  if (!times.length) return "";
  const days = (atMs - Math.max(...times)) / 864e5;
  return days >= 7 ? `  ・資料が古い:（近似）${Math.floor(days)}日前` : "";
}

// ── 決めの一手と問題の正解の照らし（私の判定・符号だけ） ──────────────────────
const AIX_NAME: ReadonlyArray<readonly [RegExp, string]> = [
  [/物件確認|確認した|物件について|property_check_result|mgmt_|about_/, "property_check_result"],
  [/ピックアップ|オススメ|全力|property_send|property_recommendation|zenryoku/, "物件"],
  [/内覧誘導|内覧へ|viewing_invite/, "viewing_invite"], [/見積|estimate/, "estimate_sheet"], [/待ち合わせ|meeting_place/, "meeting_place"],
  [/申込|application/, "application_push"], [/条件ヒアリング|condition_hearing/, "condition_hearing"], [/電話|phone/, "phone_call"],
];
const BUSSHIN = new Set(["物件", "property_send", "property_recommendation", "zenryoku_support", "左右", "property_search"]);
const fam = (t: string) => (BUSSHIN.has(t) ? "物件" : t);
const TWO_KIND: Record<string, string> = { pickup: "物件", check: "property_check_result", estimate: "estimate_sheet", photo: "property_check_result" };
export function moveOfDecision(s: KbSituation): string | null {
  if (s.action === "style") return null;
  const ax = AIX_NAME.find(([re]) => re.test(String(s.aix ?? "")))?.[1] ?? null;
  if (s.action === "reply") return "返信";
  if (s.action === "promise") return ax ? `2段:${ax}` : "2段";
  return ax ? `AIX:${ax}` : "AIX";
}
const normCode = (c: string): string => {
  if (c === "返信" || c === "なし") return c;
  const m2 = c.match(/^2段(?::(\w+))?/); if (m2) return m2[1] ? `2段:${TWO_KIND[m2[1]] ?? m2[1]}` : "2段";
  const ma = c.match(/^AIX:([^/]+)/); if (ma) return `AIX:${fam(ma[1])}`;
  return c;
};
const side = (c: string) => (c === "返信" || c.startsWith("2段") ? "返信" : c.startsWith("AIX") ? "AIX" : c);
const codeHit = (move: string, code: string) => move === code || (move === "AIX" && code.startsWith("AIX")) || (move === "2段" && code.startsWith("2段")) || (code === "2段" && move.startsWith("2段"));
export function verdictOf(move: string | null, accept: unknown, mustNot: unknown): "合う" | "向きは合う" | "違う" | "禁じ手" | "?" {
  if (!move) return "?";
  const mv = normCode(move);
  const acc = ([] as unknown[]).concat(accept ?? []).filter((x): x is string => typeof x === "string").map(normCode);
  const ng = ([] as unknown[]).concat(mustNot ?? []).filter((x): x is string => typeof x === "string").map(normCode);
  if (ng.some((c) => codeHit(mv, c))) return "禁じ手";
  if (acc.some((c) => codeHit(mv, c))) return "合う";
  if (acc.some((c) => side(c) === side(mv))) return "向きは合う";
  return acc.length ? "違う" : "?";
}

// ── 当て直し ─────────────────────────────────────────────────────────────
function tableIds(): Map<string, string> {
  const j = JSON.parse(readFileSync("scripts/brain-exam/realmiss-table.json", "utf8"));
  const out = new Map<string, string>();
  for (const w of Object.values(j.windows ?? {}) as Array<{ rows: Array<{ id: string; kind: string }> }>) for (const r of w.rows) out.set(r.id, r.kind);
  return out;
}
async function evaluate() {
  const rowsFile = arg("rows");
  if (!rowsFile || !existsSync(rowsFile)) { console.log("--rows=<file> が要る（--read --rows-out=<file> で作る）"); process.exit(1); }
  const rows = JSON.parse(readFileSync(rowsFile, "utf8")) as Row[];
  const sits = new Map((JSON.parse(readFileSync(SIT_FILE, "utf8")).items as KbSituation[]).map((s) => [s.id, s]));
  const rag = rows as unknown as RagRow[];
  const titleOf = new Map(rows.map((r) => [r.id, r.title]));
  const QS = new Set<Qualifier>(TURN_QUALIFIERS);
  // 条件を持つ決め＝本番の当て方と同じく題で足した後（refineKbSituation）
  const carriers = new Set(rows.filter((r) => r.is_current && sits.has(r.id) && (refineKbSituation(sits.get(r.id)!, r.title).qualifiers ?? []).some((q) => QS.has(q))).map((r) => r.id));
  const { full } = loadExamProblems(".");
  const table = tableIds();
  const watch = arg("stage") === "problem" ? loadWatchStatusMap(".") : null;
  const stage = arg("stage") ?? "exam";
  const ids = [...full.keys()].filter((id) => !flag("table") || table.has(id)).sort();
  const now = "2026-12-24T00:00:00Z";
  const ctxOf = (f: TurnFacts) => (flag("context") ? { on: true, lastStaff: f.lastStaff ?? null } : null);
  const top = (f: TurnFacts, tq: boolean) => pickPulledRows(rag, null, f.text, now, { situation: turnSituationOf(f), sits, context: ctxOf(f), turnQual: tq ? { on: true } : null }).filter((r) => r.priority !== 0).map((r) => r.id);
  const qCount = new Map<string, number>();
  const enter = new Map<string, Array<{ q: string; kind: string; v: string; naiveOnly?: boolean }>>();
  const leave = new Map<string, string[]>();
  let changed = 0, naiveChanged = 0, withQ = 0;
  const per: Array<Record<string, unknown>> = [];
  for (const id of ids) {
    const p = full.get(id) as P;
    const f0 = factsOfProblem(p);
    const status = stage === "exam" ? "proposing" : stage === "problem" ? problemConvStatus(p as never, watch).status : f0.status ?? null;
    const f: TurnFacts = { ...f0, status, firstContact: status === "first_reply" || f0.firstContact };
    const tqIn = { ...turnQualInputOfProblem(p), status };
    const tq = turnQualifiersOf(tqIn);
    if (tq.length) withQ++;
    for (const q of tq) qCount.set(q, (qCount.get(q) ?? 0) + 1);
    const off = top(f, false);
    const kinds = tq.includes("results_ready") ? resultsReadyKinds(tqIn) : [];
    const fOn: TurnFacts = { ...f, turnQualifiers: tq, ...(kinds.length ? { turnResultKinds: kinds } : {}) };
    const on = tq.length ? top(fOn, true) : off;
    const naive = tq.length ? top(fOn, false) : off;
    const kind = table.get(id) ?? "-";
    if (on.join() !== off.join()) changed++;
    if (naive.join() !== off.join()) naiveChanged++;
    for (const d of on.filter((x) => !off.includes(x))) (enter.get(d) ?? enter.set(d, []).get(d)!).push({ q: id, kind, v: verdictOf(moveOfDecision(sits.get(d)!), p.accept, p.mustNot) });
    for (const d of naive.filter((x) => !off.includes(x) && !on.includes(x))) (enter.get(d) ?? enter.set(d, []).get(d)!).push({ q: id, kind, v: verdictOf(moveOfDecision(sits.get(d)!), p.accept, p.mustNot), naiveOnly: true });
    for (const d of off.filter((x) => !on.includes(x))) (leave.get(d) ?? leave.set(d, []).get(d)!).push(id);
    if (tq.length || on.join() !== off.join()) per.push({ id, kind, tq, off: off.map(id8), on: on.map(id8), naive: naive.map(id8) });
    if (flag("show") && on.join() !== off.join()) console.log(`  ${id} ${kind} [${tq.join("+")}] off=${off.map(id8).join(",") || "-"} → on=${on.map(id8).join(",") || "-"}${naive.join() !== on.join() ? `（素=${naive.map(id8).join(",")}）` : ""}`);
  }
  const onEnter = [...enter.entries()].map(([d, xs]) => [d, xs.filter((x) => !x.naiveOnly)] as const).filter(([, xs]) => xs.length);
  const naiveOnly = [...enter.entries()].map(([d, xs]) => [d, xs.filter((x) => x.naiveOnly)] as const).filter(([, xs]) => xs.length);
  const vc = (xs: ReadonlyArray<{ v: string }>) => ["合う", "向きは合う", "違う", "禁じ手", "?"].map((k) => [k, xs.filter((x) => x.v === k).length] as const).filter(([, n]) => n).map(([k, n]) => `${k}${n}`).join("・");
  console.log(`■ 番の側の条件（BRAIN_KB_SIT_TURN_QUAL）の当て直し: ${flag("table") ? "本物の外れの表" : "全部の問題"} ${ids.length}問・段=${stage}${flag("context") ? "・CONTEXT on" : ""}（LLM なし・DB なし）`);
  console.log(`  番に条件が付いた ${withQ}問: ${[...qCount.entries()].map(([q, n]) => `${q} ${n}`).join("・") || "なし"}`);
  console.log(`  上位3が変わる: on ${changed}問／素（決めの側の直しなし）${naiveChanged}問`);
  const carriersIn = new Set([...onEnter.map(([d]) => d)].filter((d) => carriers.has(d)));
  console.log(`  条件を持つ決め ${carriers.size}本のうち、on で上位3に入るのは ${carriersIn.size}本（条件を持たない決めの入りは ${onEnter.length - carriersIn.size}本＝押し出しの組み替え）`);
  console.log(`  入った決めの向き（私の判定・符号だけ）: on ${vc(onEnter.flatMap(([, xs]) => xs))}／守りの問題に入った ${onEnter.flatMap(([, xs]) => xs).filter((x) => x.kind === "guard").length}番`);
  for (const [d, xs] of onEnter.sort((a, b) => b[1].length - a[1].length)) console.log(`   + ${id8(d)} ${xs.length}問（${vc(xs)}）[${(sits.get(d)!.qualifiers ?? []).join("+")}] ${xs.map((x) => `${x.q}${x.kind === "-" ? "" : `(${x.kind})`}:${x.v}`).join(" ")}  ${String(titleOf.get(d) ?? "").slice(0, 50)}`);
  if (naiveOnly.length) {
    console.log(`  決めの側の直しで止めた当てすぎ（素だけで入る）: ${naiveOnly.reduce((a, [, xs]) => a + xs.length, 0)}番（${vc(naiveOnly.flatMap(([, xs]) => xs))}）`);
    for (const [d, xs] of naiveOnly) console.log(`   × ${id8(d)} ${xs.length}問 ${xs.map((x) => `${x.q}:${x.v}`).join(" ")}  ${String(titleOf.get(d) ?? "").slice(0, 50)}`);
  }
  if (leave.size) console.log(`  押し出された決め: ${[...leave.entries()].map(([d, qs]) => `${id8(d)}×${qs.length}`).join(" ")}`);
  if (arg("json")) writeFileSync(arg("json")!, JSON.stringify({ at: new Date().toISOString(), stage, table: flag("table"), n: ids.length, withQ, qCount: Object.fromEntries(qCount), changed, naiveChanged, enter: Object.fromEntries([...enter.entries()].map(([d, xs]) => [id8(d), xs])), leave: Object.fromEntries([...leave.entries()].map(([d, qs]) => [id8(d), qs])), per }, null, 1));
}

const main = flag("read") ? () => readRows(arg("rows-out") ?? "scripts/.out/kb-sit-rows.json") : evaluate;
if (/kb-sit-turn-qual-eval\.ts$/.test(process.argv[1] ?? "")) main().catch((e) => { console.error(String(e).slice(0, 300)); process.exit(1); });
