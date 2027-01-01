// scripts/lib/reach-gap-run.ts — 連携の切れの輪（#1879）の読む→書く（決まりは scripts/lib/reach-gap-rows.ts・純関数・試験あり）
//   読む物: quality_daily の own:%（scope all・直近 READ_DAYS 日）と work_items（題が「連携の切れ: 」の行・結ぶ先 #1770）。LLM なし・本文なし。
//   書く物（applyReachGapPlan）: 作る（柱3 の子・origin found_gap・stage todo・priority 0・持ち主＝柱3 の持ち主）／名簿の書き直し（next_step に輪の1行を足す・段は触らない）／
//     数つきで閉じる（done・done_at・measured_at・measured_after 0・measured_n＝その晩に持つのある部品の数・next_step に「本番の数: …個→0個」）。
//   呼ぶ所: 晩の仕事「連携の切れを台帳へ」（scripts/reach-gap-ledger.ts --apply・統括の受け持ち表の後）と流れの点検（scripts/check-improve-flow.ts の reach_gaps_linked・読むだけ）。
import { ledgerAreaForWrite } from "../../app/lib/ledger-area-dict"; // #1886 ② 分野は辞書を通す
import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchAllRowsResult } from "./fetch-all-rows";
import { PART_ROWS } from "../../app/lib/part-reach";
import { reachNightsOf, planReachGapLedger, appendReachLine, REACH_LEDGER_PREFIX, type OwnQualityRow, type ReachGapPlan, type ReachLedgerRow, type ReachNight } from "./reach-gap-rows";
import { gapNightsOf, planFoundationGapLedger, reachGapFoundationOn, foundationGapSummaryRow, foundationGapVerdict, FOUNDATION_LEDGER_PREFIX, FOUNDATION_AUTO_HEAD, type FoundationGapPlan, type GapLedgerRow, type GapNight } from "./foundation-gap-rows";
import { foundationGapNightOf } from "../../app/lib/foundation-gap";
import { gateCtxOf, gateAllowsInsert, gateClearReopened, gateTail } from "./redetect-gate-run"; // 2027-01-01 作業員W1（#2235・統括役の選択 ア）: 柱の子を作る前の入口

/** 数えられない（目印が無い）の段は #1770（作業員W1・済みの線＝使うの目印が無い部品 0）と同じ仕事＝開いていれば結ぶだけ */
export const REACH_LINK_TO = { measure: 1770 } as const;
const READ_DAYS = 6;
const KB_IDS = ["1bb0fcab-0a19-4ad6-8eb3-02f9d1414122", "f06c2a00-ffbc-451f-8edf-1437b77b8f92"];

export type ReachGapInputs = { nights: ReachNight[]; ledger: ReachLedgerRow[] };

export async function readReachGapInputs(sb: SupabaseClient, nowMs = Date.now()): Promise<ReachGapInputs | { error: string }> {
  const since = new Date(nowMs + 9 * 3_600_000 - READ_DAYS * 86_400_000).toISOString().slice(0, 10);
  const q = await fetchAllRowsResult<OwnQualityRow>((a, b) => sb.from("quality_daily").select("day, metric, value, n, detail").like("metric", "own:%").eq("scope", "all").gte("day", since).order("day").order("metric").range(a, b), { label: "quality_daily own:*" });
  if (q.error || !q.data) return { error: `quality_daily の own:* を読めなかった（${q.error?.message ?? "?"}）` };
  const l = await sb.from("work_items").select("id, title, stage, next_step").like("title", `${REACH_LEDGER_PREFIX}%`).order("id").range(0, 199);
  if (l.error) return { error: `台帳（連携の切れの行）を読めなかった（${l.error.message}）` };
  const links = await sb.from("work_items").select("id, title, stage, next_step").in("id", Object.values(REACH_LINK_TO));
  if (links.error) return { error: `台帳（結ぶ先 #${Object.values(REACH_LINK_TO).join("・#")}）を読めなかった（${links.error.message}）` };
  const ledger = [...((l.data ?? []) as ReachLedgerRow[]), ...((links.data ?? []) as ReachLedgerRow[])];
  return { nights: reachNightsOf(q.data), ledger };
}

export const partNames = (): Map<string, string> => new Map(PART_ROWS.map((r) => [r.key, r.name] as const));

export async function reachGapFacts(sb: SupabaseClient, nowMs = Date.now()): Promise<{ plan: ReachGapPlan; foundation?: FoundationGapPlan | null } | null> {
  const x = await readReachGapInputs(sb, nowMs);
  if ("error" in x) return null;
  const plan = planReachGapLedger(x.nights, x.ledger, { names: partNames(), linkTo: REACH_LINK_TO });
  // 2027-01-01 作業員W1（#2221・問3）: 土台の穴の型は既定 on（REACH_GAP_FOUNDATION=off で今までと同じ facts＝判定も同じ）
  if (!reachGapFoundationOn()) return { plan };
  const g = await readFoundationGapInputs(sb, nowMs);
  return { plan, foundation: "error" in g ? null : planFoundationGapLedger(g.nights, g.ledger, { nowMs }) };
}

// ── 土台の穴の型（2027-01-01 作業員W1・#2221・統括役 問3＝ア・既定 on・REACH_GAP_FOUNDATION=off で呼ばない） ──
const FOUNDATION_KB_IDS = ["99b8b6b5-1477-4df1-86ca-0bf54769b54c", "178b3086-6c7b-4075-bbac-3f4444f15ee7", ...KB_IDS];
export type FoundationGapInputs = { nights: GapNight[]; ledger: GapLedgerRow[] };
/** 読む物: quality_daily の foundation_gap:*（scope all・直近 READ_DAYS 日）と題が「土台の穴: 」の台帳の行 */
export async function readFoundationGapInputs(sb: SupabaseClient, nowMs = Date.now()): Promise<FoundationGapInputs | { error: string }> {
  const since = new Date(nowMs + 9 * 3_600_000 - READ_DAYS * 86_400_000).toISOString().slice(0, 10);
  const q = await fetchAllRowsResult<{ day: string; metric: string; value: unknown; detail: unknown }>((a, b) => sb.from("quality_daily").select("day, metric, value, detail").like("metric", "foundation_gap:%").eq("scope", "all").gte("day", since).order("day").order("metric").range(a, b), { label: "quality_daily foundation_gap:*" });
  if (q.error || !q.data) return { error: `quality_daily の foundation_gap:* を読めなかった（${q.error?.message ?? "?"}）` };
  const l = await sb.from("work_items").select("id, title, stage, next_step, forecast_leaf, requested_at, owner").like("title", `${FOUNDATION_LEDGER_PREFIX}%`).order("id").range(0, 499);
  if (l.error) return { error: `台帳（土台の穴の行）を読めなかった（${l.error.message}）` };
  return { nights: gapNightsOf(q.data), ledger: (l.data ?? []) as GapLedgerRow[] };
}
export type FoundationApplied = { created: Array<{ id: number; key: string; owner: string }>; updated: number[]; closed: number[]; errors: string[]; gate?: string };
/** 計画を台帳に書く（--apply の時・REACH_GAP_FOUNDATION=off では呼ばない）。作る行は層の持ち主の柱の子（柱が読めなければ親なし）・forecast_leaf＝型の鍵 */
export async function applyFoundationGapPlan(sb: SupabaseClient, plan: FoundationGapPlan, inputs: FoundationGapInputs, nowMs = Date.now()): Promise<FoundationApplied> {
  const out: FoundationApplied = { created: [], updated: [], closed: [], errors: [] };
  const iso = new Date(nowMs).toISOString();
  const pillarOf = new Map<string, number | null>();
  for (const pl of [...new Set(plan.create.map((c) => c.pillar))]) {
    const r = await sb.from("work_items").select("id").like("title", `【絶対・${pl}】%`).order("id").range(0, 0);
    if (r.error) out.errors.push(`${pl} の行を読めなかった（${r.error.message}）＝親なしで作る`);
    pillarOf.set(pl, (r.data ?? [])[0] ? Number((r.data as Array<{ id: number }>)[0].id) : null);
  }
  // 2027-01-01 作業員W1（#2235・統括役の選択 ア）: 作る前に入口（同じ題の開いた行に重ねる・数つきで閉じた同じ題がまた出たら作り直さずに開いた扱い）
  const gate = gateCtxOf("reach-gap-run");
  for (const c of plan.create) {
    if (!(await gateAllowsInsert(sb, gate, { title: c.title, origin: "found_gap" }))) continue;
    const { data, error } = await sb.from("work_items").insert({
      parent_id: pillarOf.get(c.pillar) ?? null, title: c.title, area: ledgerAreaForWrite("土台", c.title), origin: "found_gap", requested_at: iso, stage: "todo", priority: 0, owner: c.owner,
      forecast_leaf: c.key, done_definition: c.done.slice(0, 2000), next_step: c.next.slice(0, 3000), kb_ids: FOUNDATION_KB_IDS,
    }).select("id").single();
    if (error || !data) out.errors.push(`作れなかった: ${c.title}（${error?.message ?? "?"}）`);
    else out.created.push({ id: Number((data as { id: number }).id), key: c.key, owner: c.owner });
  }
  const nextOf = new Map(inputs.ledger.map((r) => [r.id, r.next_step ?? null] as const));
  for (const u of plan.update) {
    const { error } = await sb.from("work_items").update({ next_step: appendReachLine(nextOf.get(u.ledgerId), u.line, 3000, FOUNDATION_AUTO_HEAD) }).eq("id", u.ledgerId);
    if (error) out.errors.push(`#${u.ledgerId} の数を書けなかった（${error.message}）`); else out.updated.push(u.ledgerId);
  }
  const held = inputs.nights[0]?.types.filter((t) => t.n > 0).length ?? null;
  for (const c of plan.close) {
    const { error } = await sb.from("work_items").update({
      stage: "done", done_at: iso, measured_at: iso, measured_after: 0, measured_n: held, next_step: appendReachLine(nextOf.get(c.ledgerId), c.line, 3000, FOUNDATION_AUTO_HEAD),
    }).eq("id", c.ledgerId);
    if (error) out.errors.push(`#${c.ledgerId} を閉じられなかった（${error.message}）`); else out.closed.push(c.ledgerId);
  }
  if (!plan.waiting) await gateClearReopened(sb, gate, { prefix: FOUNDATION_LEDGER_PREFIX, redTitles: plan.create.map((c) => c.title) });
  const tail = gateTail(gate);
  return tail ? { ...out, gate: tail } : out;
}

/** 土台の穴の輪を1回（計画を出す・apply の時に台帳と quality_daily foundation_gap:summary に書く・REACH_GAP_FOUNDATION=off の時は書かない）。
 *  入口は scripts/foundation-gap-ledger.ts（晩の鎖）と scripts/reach-gap-ledger.ts --foundation-preview（見るだけ） */
export async function runFoundationGapLedger(sb: SupabaseClient, o: { apply: boolean; nowMs?: number; env?: Record<string, string | undefined>; log?: (s: string) => void }): Promise<{ plan: FoundationGapPlan | null; wrote: boolean; errors: string[] }> {
  const log = o.log ?? ((x: string) => console.log(x));
  const nowMs = o.nowMs ?? Date.now();
  const on = reachGapFoundationOn(o.env ?? process.env);
  const fIn = await readFoundationGapInputs(sb, nowMs);
  if ("error" in fIn) return { plan: null, wrote: false, errors: [`土台の穴の輪: ${fIn.error}`] };
  const p = planFoundationGapLedger(fIn.nights, fIn.ledger, { nowMs });
  log(`## 土台の穴の輪（#2221${on ? "" : "・REACH_GAP_FOUNDATION=off＝見るだけ"}）: 晩 ${p.nights.join("・") || "なし"}${p.waiting ? "（2晩目待ち＝書かない）" : ""}・新しい晩の型 ${p.latest.length}・2晩続いた ${p.persistent.length}・台帳の行 ${p.owned.length}`);
  for (const t of p.latest.slice(0, 12)) log(`  型: ${t.ja}（${t.key}）${t.n}番`);
  for (const c of p.create) log(`  作る: ${c.title}（${c.key}・${c.n}番・持ち主 ${c.owner}・${c.pillar} の子）`);
  for (const u of p.update) log(`  数の書き足し: #${u.ledgerId}（${u.key}・${u.before ?? "?"}→${u.n}番）`);
  for (const c of p.close) log(`  数つきで閉じる: #${c.ledgerId}（${c.key}・${c.before ?? "?"}→0番）`);
  log(`  点検の見え方: ${foundationGapVerdict(p).why}`);
  if (!o.apply || !on) { log(`（土台の穴は書いていない${on ? "・--apply で書く" : "・REACH_GAP_FOUNDATION=off を外して --apply で書く"}）`); return { plan: p, wrote: false, errors: [] }; }
  const fr = await applyFoundationGapPlan(sb, p, fIn, nowMs);
  log(`土台の穴: 作った ${fr.created.map((c) => `#${c.id}（${c.key}・${c.owner}）`).join("・") || "0"}｜数 ${fr.updated.map((x) => `#${x}`).join("・") || "0"}｜閉じた ${fr.closed.map((x) => `#${x}`).join("・") || "0"}${fr.gate ?? ""}${fr.errors.length ? `｜落ち ${fr.errors.length}: ${fr.errors.join("／")}` : ""}`);
  // 朝の1行（型の数・台帳の行がある型・動いている行・止まった行）。書いた後の行を読み直して数える
  const again = await readFoundationGapInputs(sb, nowMs);
  const after = "error" in again ? p : planFoundationGapLedger(again.nights, again.ledger, { nowMs });
  const { error } = await sb.from("quality_daily").upsert(foundationGapSummaryRow(after, { day: foundationGapNightOf(nowMs), source: "scripts/foundation-gap-ledger.ts" }), { onConflict: "day,metric,scope" });
  const errors = [...fr.errors, ...(error ? [`quality_daily foundation_gap:summary: ${error.message}`] : [])];
  return { plan: after, wrote: true, errors };
}

export type ReachApplied = { created: Array<{ id: number; stage: string; parts: number }>; updated: number[]; closed: number[]; errors: string[]; gate?: string };

/** 計画を台帳に書く（--apply の時だけ呼ぶ）。読めない・書けない所は errors に入れて続ける（1つの落ちで他を止めない） */
export async function applyReachGapPlan(sb: SupabaseClient, plan: ReachGapPlan, inputs: ReachGapInputs, nowMs = Date.now()): Promise<ReachApplied> {
  const out: ReachApplied = { created: [], updated: [], closed: [], errors: [] };
  const iso = new Date(nowMs).toISOString();
  let parent: number | null = null, owner = "統括役";
  if (plan.create.length) {
    const p3 = await sb.from("work_items").select("id, owner").like("title", "【絶対・柱3】%").order("id").range(0, 0);
    if (p3.error) out.errors.push(`柱3 の行を読めなかった（${p3.error.message}）＝親なし・持ち主 統括役で作る`);
    const row = (p3.data ?? [])[0] as { id: number; owner: string | null } | undefined;
    if (row) { parent = Number(row.id); owner = row.owner || owner; }
  }
  // 2027-01-01 作業員W1（#2235・統括役の選択 ア）: 作る前に入口（段ごとの題は毎回同じ＝数つきで閉じた行と同じ題がまた出たら作り直さずに開いた扱い）
  const gate = gateCtxOf("reach-gap-run");
  for (const c of plan.create) {
    if (!(await gateAllowsInsert(sb, gate, { title: c.title, origin: "found_gap" }))) continue;
    const { data, error } = await sb.from("work_items").insert({
      parent_id: parent, title: c.title, area: ledgerAreaForWrite("土台", c.title), origin: "found_gap", requested_at: iso, stage: "todo", priority: 0, owner,
      done_definition: c.done.slice(0, 2000), next_step: c.next.slice(0, 3000), kb_ids: KB_IDS,
    }).select("id").single();
    if (error || !data) out.errors.push(`作れなかった: ${c.title}（${error?.message ?? "?"}）`);
    else out.created.push({ id: Number((data as { id: number }).id), stage: c.stage, parts: c.parts.length });
  }
  const nextOf = new Map(inputs.ledger.map((r) => [r.id, r.next_step ?? null] as const));
  for (const u of plan.update) {
    const { error } = await sb.from("work_items").update({ next_step: appendReachLine(nextOf.get(u.ledgerId), u.line) }).eq("id", u.ledgerId);
    if (error) out.errors.push(`#${u.ledgerId} の名簿を書けなかった（${error.message}）`); else out.updated.push(u.ledgerId);
  }
  const held = inputs.nights[0]?.parts.filter((p) => p.hold > 0).length ?? null;
  for (const c of plan.close) {
    const { error } = await sb.from("work_items").update({
      stage: "done", done_at: iso, measured_at: iso, measured_after: 0, measured_n: held, next_step: appendReachLine(nextOf.get(c.ledgerId), c.line),
    }).eq("id", c.ledgerId);
    if (error) out.errors.push(`#${c.ledgerId} を閉じられなかった（${error.message}）`); else out.closed.push(c.ledgerId);
  }
  if (!plan.waiting) await gateClearReopened(sb, gate, { prefix: REACH_LEDGER_PREFIX, redTitles: plan.create.map((c) => c.title) });
  const tail = gateTail(gate);
  return tail ? { ...out, gate: tail } : out;
}
