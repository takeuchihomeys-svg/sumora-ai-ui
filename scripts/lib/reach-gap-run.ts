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

export async function reachGapFacts(sb: SupabaseClient, nowMs = Date.now()): Promise<{ plan: ReachGapPlan } | null> {
  const x = await readReachGapInputs(sb, nowMs);
  if ("error" in x) return null;
  return { plan: planReachGapLedger(x.nights, x.ledger, { names: partNames(), linkTo: REACH_LINK_TO }) };
}

export type ReachApplied = { created: Array<{ id: number; stage: string; parts: number }>; updated: number[]; closed: number[]; errors: string[] };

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
  for (const c of plan.create) {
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
  return out;
}
