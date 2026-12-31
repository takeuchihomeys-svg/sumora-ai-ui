// scripts/lib/system-check.ts — 自己改善の5つ目の芯「仕組みの点検」（LLM なし・2026-12-07 作業員D・竹内さんの決定 12/07 その2「仕組みそのものを強化する仕組み」P1）
//
//   1 流れ: 台帳の段ごとの件数と、今の段に入ってからの日数（中央値）。待ちの段で一番長い所＝詰まり
//   2 無駄: 判断に使えなかった試験（比べた問題が少ない・途中の失敗・費用の記録が無い）・数え方の誤りの偽の穴・二重の台帳の行
//   3 質: on にした直しで7日後の突き合わせが済んだ物のうち効いた割合・戻した割合
//   4 毎朝: 詰まりの段と一番大きい無駄に1日1件ずつ、題の頭「仕組み:」の台帳の行（持ち主付き・同じ鍵の開いた行があれば足さない）
//   5 週1回（月曜）: 仕組みの直し（題の頭「仕組み:」で済んだ行）の前後で、流れの日数・判断に使えた試験の割合・効いた割合を並べ、良くならなかった直しは戻す候補に
//   数は quality_daily の system:* に毎朝書く（週の比べはこの行を読む）。止める SELF_IMPROVE_SYSTEM_CHECK=off
import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchAllRowsResult } from "./fetch-all-rows";
import { headMergeable } from "./ledger-dedup";

export const WAIT_STAGES = ["todo", "building", "built_off", "testing", "blocked", "waiting_owner"] as const;
export type FlowRow = { stage: string; n: number; medDays: number };
const median = (xs: number[]) => { if (!xs.length) return 0; const s = [...xs].sort((a, b) => a - b); const m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const r1 = (x: number) => Math.round(x * 10) / 10;

/** 1 流れ（純関数）: 段ごとの件数と日数の中央値・詰まり（待ちの段で n≥5 のうち日数の中央値が一番長い・同じなら件数の多い方） */
export function flowOf(items: ReadonlyArray<{ stage: string; enteredAtMs: number }>, nowMs: number): { rows: FlowRow[]; bottleneck: FlowRow | null } {
  const by = new Map<string, number[]>();
  for (const it of items) { if (it.stage === "done" || it.stage === "dropped") continue; const a = by.get(it.stage) ?? []; a.push(Math.max(0, (nowMs - it.enteredAtMs) / 86_400_000)); by.set(it.stage, a); }
  const rows = [...by].map(([stage, ds]) => ({ stage, n: ds.length, medDays: r1(median(ds)) })).sort((a, b) => b.medDays - a.medDays || b.n - a.n);
  const bottleneck = rows.filter((r) => (WAIT_STAGES as readonly string[]).includes(r.stage) && r.n >= 5).sort((a, b) => b.medDays - a.medDays || b.n - a.n)[0] ?? null;
  return { rows, bottleneck };
}

export type ExamWasteKind = "few" | "failed" | "no_cost" | "usable";
/** 2 無駄（純関数）: 試験の1本を 使えた／比べた問題が少ない／途中の失敗／費用の記録が無い に分ける（tsc の行は数えない） */
export function examWasteKindOf(r: { label: string; cost_usd: number | string | null; summary: string | null }): ExamWasteKind | null {
  const s = String(r.summary ?? "");
  if (/^tsc |tsc 0|tsc 型エラー/.test(s) || /-tsc\d*$/.test(r.label)) return null;
  if (/比べた問題が少ない/.test(s)) return "few";
  if (/失敗あり|落ちた|止めた|時間切れ/.test(s)) return "failed";
  if (r.cost_usd == null || r.cost_usd === "") return "no_cost";
  return "usable";
}
export const WASTE_JA: Record<Exclude<ExamWasteKind, "usable">, string> = { few: "比べた問題が少ない", failed: "途中の失敗", no_cost: "費用の記録が無い" };

/** 3 質（純関数）: 突き合わせが済んだ on の直しのうち効いた（幅の中・上）割合と、on から戻した割合 */
export function qualityOf(o: { verdicts: ReadonlyArray<string | null>; onCount: number; rolledBack: number }) {
  const done = o.verdicts.filter((v) => v === "in" || v === "above" || v === "below");
  const ok = done.filter((v) => v !== "below").length;
  return { checked: done.length, effectivePct: done.length ? r1((ok / done.length) * 100) : null, rolledBackPct: o.onCount ? r1((o.rolledBack / o.onCount) * 100) : null };
}

/** 4 台帳の行の候補（純関数）: 鍵＝「仕組み:」から「（」の前まで。同じ鍵の開いた行があれば足さない */
export const ledgerKeyOf = (title: string) => title.split("（")[0].trim();
/**
 * 二重の台帳の行（開いた行の余りの数）: 鍵は ledgerKeyOf（「（」の前・空白と大小は寄せる）。
 * 2026-12-24 作業員W1（統括役の頼み）: 前は題の全文が同じ物だけを数えていた＝「仕組み: 無駄 比べた問題が少ない（昨夜 5本）」#1020 と
 *   「（昨夜 7本）」#1356 のような、（）の中の数だけ違う二重を 0 と出していた。
 *   ただし頭が12字より短い時（「記録に残らない（分母が無い）: 連携の地図 writer.situation」と「… check.final」のように（）の後ろで
 *   中身が分かれる行）は題の全文で比べる＝足す時の重ね防止 ledger-dedup の HEAD_MIN_CHARS（統括役 12/10）と同じ線。
 *   12/24 の本番: 頭だけで寄せると5組・余り10（うち4組は別の行）／この線で1組・余り1（#1020・#1356）。
 */
export function ledgerDupExtraOf(titles: ReadonlyArray<string>): number {
  const c = new Map<string, number>();
  for (const t of titles) {
    const head = ledgerKeyOf(String(t ?? "")).replace(/\s+/g, " ");
    const k = (headMergeable(head) ? head : String(t ?? "")).replace(/\s/g, "").toLowerCase();
    if (k) c.set(k, (c.get(k) ?? 0) + 1);
  }
  return [...c.values()].filter((n) => n > 1).reduce((a, n) => a + n - 1, 0);
}
export function ledgerCandidatesOf(o: { bottleneck: FlowRow | null; waste: ReadonlyArray<{ kind: Exclude<ExamWasteKind, "usable">; labels: string[] }>; openTitles: ReadonlyArray<string> }): Array<{ title: string; owner: string; next_step: string }> {
  const open = new Set(o.openTitles.filter((t) => t.startsWith("仕組み:")).map(ledgerKeyOf));
  const out: Array<{ title: string; owner: string; next_step: string }> = [];
  if (o.bottleneck) out.push({ title: `仕組み: 詰まり ${o.bottleneck.stage} の段（中央値 ${o.bottleneck.medDays}日・${o.bottleneck.n}件）`, owner: "統括役",
    next_step: `${o.bottleneck.stage} に長く止まっている行の理由を分ける（試験待ち・竹内さん待ち・持ち主なし）→ 一番多い理由を減らす仕組みの直し` });
  // 無駄は1日1件: 費用の記録が無い（記録の穴＝ほかの数を全部狂わせる）を先に・あとは本数の多い順。開いた行のある物は飛ばして次
  const ws = [...o.waste].filter((w) => w.labels.length).sort((a, b) => (a.kind === "no_cost" ? -1 : 0) - (b.kind === "no_cost" ? -1 : 0) || b.labels.length - a.labels.length)
    .map((w) => w.kind === "no_cost"
      ? { title: "仕組み: 無駄 試験の費用が記録されない経路の特定（exam-conductor）", owner: "作業員D", next_step: `費用の記録が無い試験（${w.labels.slice(0, 4).join("・")}）の流れ方を分け、cost_usd を書かない経路を直す` }
      : { title: `仕組み: 無駄 ${WASTE_JA[w.kind]}（昨夜 ${w.labels.length}本）`, owner: "統括役", next_step: `${w.labels.slice(0, 4).join("・")} の元を分け、積む前の関所で止められる物を足す` });
  const w1 = ws.find((c) => !open.has(ledgerKeyOf(c.title)));
  return [...out.filter((c) => !open.has(ledgerKeyOf(c.title))), ...(w1 ? [w1] : [])];
}

/** 5 週の比べ（純関数）: 前の7日と今の7日の平均（低い方が良い数は better=low） */
export function weekCompareOf(rows: ReadonlyArray<{ day: string; metric: string; value: number | null }>, todayDay: string, metric: string): { before: number | null; after: number | null } {
  const t = Date.parse(`${todayDay}T00:00:00Z`);
  const avg = (from: number, to: number) => { const xs = rows.filter((r) => r.metric === metric && r.value != null && Date.parse(`${r.day}T00:00:00Z`) >= from && Date.parse(`${r.day}T00:00:00Z`) < to).map((r) => Number(r.value)); return xs.length ? r1(xs.reduce((a, b) => a + b, 0) / xs.length) : null; };
  return { before: avg(t - 14 * 86_400_000, t - 7 * 86_400_000), after: avg(t - 7 * 86_400_000, t) };
}

// ─── DB（毎朝の self-improve から・軽い読み）────────────────────────────────────────────────
export async function systemCheck(sb: SupabaseClient, o: { now?: number; write?: boolean; day: string; reach?: { reachPct: number | null; closed: number; reached: number; noMark?: number } | null }): Promise<{ lines: string[]; fix: string[] }> {
  const now = o.now ?? Date.now();
  const lines: string[] = ["### 芯: 仕組みの点検（流れ・無駄・質・2026-12-07）"], fix: string[] = [];
  // 1 流れ
  // 2026-12-24 作業員W1（KB 4dfe36db・統括役の頼み「見張りが読む所を先に」）: .limit(N>1000) は1回 1,000行で静かに切れる＝.range で全部読む（12/24 は台帳 1,404行のうち 1,000行だけ＝流れ・二重の行・質の on の数が切れた台帳で出ていた）
  const { data: wi } = await fetchAllRowsResult<Record<string, unknown>>((a, b) => sb.from("work_items").select("id,stage,title,created_at,forecast_verdict,done_at,forecast_metric,forecast_before,forecast_gap_cause").order("id").range(a, b), { label: "system-check work_items", enabled: true });
  const items = (wi ?? []) as Array<{ id: number; stage: string; title: string; created_at: string; forecast_verdict: string | null; done_at: string | null; forecast_metric: string | null; forecast_before: number | null }>;
  const open = items.filter((x) => x.stage !== "done" && x.stage !== "dropped");
  const ent = new Map<number, number>();
  for (let i = 0; i < open.length; i += 200) {
    const ids = open.slice(i, i + 200).map((x) => x.id);
    const { data: ev } = await fetchAllRowsResult<{ item_id: number; to_stage: string; at: string }>((a, b) => sb.from("work_item_events").select("item_id,to_stage,at").in("item_id", ids).not("to_stage", "is", null).order("id").range(a, b), { label: "system-check work_item_events", enabled: true }); // 2026-12-24 作業員W1: .limit(10000)→.range
    for (const e of (ev ?? []) as Array<{ item_id: number; to_stage: string; at: string }>) {
      const it = open.find((x) => x.id === e.item_id);
      if (it && e.to_stage === it.stage) ent.set(e.item_id, Math.max(ent.get(e.item_id) ?? 0, Date.parse(e.at)));
    }
  }
  const flow = flowOf(open.map((x) => ({ stage: x.stage, enteredAtMs: ent.get(x.id) ?? Date.parse(x.created_at) })), now);
  lines.push(`- 流れ（今の段に入ってからの日数の中央値）: ${flow.rows.map((r) => `${r.stage} ${r.n}件 ${r.medDays}日`).join("・")}`,
    `- 詰まり: ${flow.bottleneck ? `${flow.bottleneck.stage}（${flow.bottleneck.n}件・${flow.bottleneck.medDays}日）` : "なし"}`);
  // 2 無駄（前の24時間の試験・tsc は数えない）
  // 昨夜の窓: 前の日の JST 20時から今まで（昼に積んだ試験は前の晩に数え済み）
  const nightFrom = Date.parse(`${new Date(now + 9 * 3600e3 - 86_400_000).toISOString().slice(0, 10)}T20:00:00+09:00`);
  const { data: er } = await sb.from("exam_runs").select("label,cost_usd,summary").gte("created_at", new Date(nightFrom).toISOString()).limit(500);
  const kinds = ((er ?? []) as Array<{ label: string; cost_usd: number | string | null; summary: string | null }>).map((r) => ({ label: r.label, k: examWasteKindOf(r) })).filter((x) => x.k);
  const waste = (["few", "failed", "no_cost"] as const).map((kind) => ({ kind, labels: kinds.filter((x) => x.k === kind).map((x) => x.label) }));
  const usable = kinds.filter((x) => x.k === "usable").length;
  const dupKeys = ledgerDupExtraOf(open.map((x) => x.title));
  const counting = items.filter((x) => (x as { forecast_gap_cause?: string }).forecast_gap_cause === "counting").length;
  lines.push(`- 無駄: 昨夜（前の日 20時から）の試験 ${kinds.length}本のうち判断に使えた ${usable}（${waste.map((w) => `${WASTE_JA[w.kind]} ${w.labels.length}`).join("・")}）・二重の台帳の行 ${dupKeys}${counting ? `・数え方の外れ ${counting}` : ""}`);
  // 3 質
  const onItems = items.filter((x) => x.stage === "on");
  const since30 = new Date(now - 30 * 86_400_000).toISOString();
  const { data: rb } = await fetchAllRowsResult<{ item_id: number }>((a, b) => sb.from("work_item_events").select("item_id").eq("from_stage", "on").in("to_stage", ["built_off", "dropped", "testing", "blocked"]).gte("at", since30).order("id").range(a, b), { label: "system-check rollback", enabled: true }); // 2026-12-24 作業員W1: .limit(1000)→.range
  const q = qualityOf({ verdicts: onItems.map((x) => x.forecast_verdict), onCount: onItems.length, rolledBack: new Set(((rb ?? []) as Array<{ item_id: number }>).map((x) => x.item_id)).size });
  lines.push(`- 質: on ${onItems.length}件のうち7日後の突き合わせ済み ${q.checked}・効いた ${q.effectivePct ?? "—"}%・30日で戻した ${q.rolledBackPct ?? "—"}%`);
  if (o.reach) lines.push(`- ブレインへの届き: 届いた割合 ${o.reach.reachPct ?? "—"}%（数えられる直し ${o.reach.closed}件中 ${o.reach.reached}）・印が無くて数えられない材料の直し ${o.reach.noMark ?? "—"}件（減っていくのを毎朝見る）`);
  // 4 台帳の行（1日1件ずつ）
  const cands = ledgerCandidatesOf({ bottleneck: flow.bottleneck, waste, openTitles: open.map((x) => x.title) });
  for (const c of cands) {
    if (!o.write) { lines.push(`- 仕組みの行の候補: ${c.title}（${c.owner}）`); continue; }
    const { data: ins, error } = await sb.from("work_items").insert({ title: c.title, stage: "todo", owner: c.owner, origin: "found_gap", next_step: c.next_step, requested_at: new Date(now).toISOString() }).select("id").single();
    if (error) { lines.push(`- 仕組みの行を足せない: ${error.message}`); continue; }
    await sb.from("work_item_events").insert({ item_id: (ins as { id: number }).id, from_stage: null, to_stage: "todo", actor: "self-improve", note: "仕組みの点検（毎朝・1日1件）" });
    lines.push(`- 仕組みの行を足した: #${(ins as { id: number }).id} ${c.title}（${c.owner}）`);
  }
  // quality_daily（週の比べの元）
  const qd = [
    ...flow.rows.map((r) => ({ day: o.day, metric: `system:flow_med_days:${r.stage}`, scope: "all", value: r.medDays, n: r.n })),
    { day: o.day, metric: "system:exam_usable_pct", scope: "all", value: kinds.length ? r1((usable / kinds.length) * 100) : null, n: kinds.length },
    { day: o.day, metric: "system:on_effective_pct", scope: "all", value: q.effectivePct, n: q.checked },
    ...(o.reach ? [{ day: o.day, metric: "system:on_reach_pct", scope: "all", value: o.reach.reachPct, n: o.reach.closed },
      { day: o.day, metric: "system:on_nomark_material", scope: "all", value: o.reach.noMark ?? null, n: o.reach.noMark ?? null }] : []),
  ];
  if (o.write) { const { error } = await sb.from("quality_daily").upsert(qd, { onConflict: "day,metric,scope" }); if (error) lines.push(`- 仕組みの数を書けない: ${error.message}`); }
  // 5 週1回（月曜 JST）: 前後の比べと、良くならなかった仕組みの直し
  if (new Date(now + 9 * 3600e3).getUTCDay() === 1) {
    const { data: hist } = await sb.from("quality_daily").select("day,metric,value").like("metric", "system:%").gte("day", new Date(now - 15 * 86_400_000).toISOString().slice(0, 10)).limit(2000);
    const h = (hist ?? []) as Array<{ day: string; metric: string; value: number | null }>;
    const bm = flow.bottleneck ? `system:flow_med_days:${flow.bottleneck.stage}` : null;
    const show = (m: string, ja: string) => { const c = weekCompareOf(h, o.day, m); return `${ja} ${c.before ?? "—"} → ${c.after ?? "—"}`; };
    lines.push(`- 週の比べ（前の7日 → 今の7日）: ${[bm ? show(bm, `流れの日数（${flow.bottleneck!.stage}）`) : null, show("system:exam_usable_pct", "判断に使えた試験%"), show("system:on_effective_pct", "効いた%"), show("system:on_reach_pct", "ブレインに届いた%"), show("system:on_nomark_material", "印が無い材料の直し")].filter(Boolean).join("・")}`);
    for (const x of items.filter((y) => y.title.startsWith("仕組み:") && y.stage === "done" && y.done_at && now - Date.parse(y.done_at) >= 7 * 86_400_000 && now - Date.parse(y.done_at) < 14 * 86_400_000)) {
      const m = /詰まり (\S+) の段/.exec(x.title)?.[1];
      const metric = m ? `system:flow_med_days:${m}` : /試験/.test(x.title) ? "system:exam_usable_pct" : null;
      if (!metric) continue;
      const c = weekCompareOf(h, o.day, metric);
      const worse = c.before != null && c.after != null && (metric.includes("flow_med_days") ? c.after >= c.before : c.after <= c.before);
      if (worse) fix.push(`戻す候補（仕組みの直し・統括役へ）: #${x.id} ${x.title.slice(0, 40)}｜${metric} ${c.before} → ${c.after}（良くならなかった）`);
    }
  }
  return { lines, fix };
}
