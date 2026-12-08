// app/lib/scope-add-repair.ts — ブレインが「足す」と言った番に、P4／フォームが入れ替えで書いた値を「足した値」に直す計画（作業員E (b)②・2026-12-09・純関数）
//
// 統括役の決め（12/09）: line-webhook-text.ts の外（ブレインの後・condition-scope-server の側）で直す。新しいスイッチ SCOPE_ADD_REPAIR（既定 off）。
//   ブレインが permanent・condition_change_items に op=add と言った番だけ、この発言の後に P4／フォームが書いた間取り・エリアが
//   前の値を失っていたら（入れ替え）、前の値に書いた値を足した値へ直す。直した事は条件の履歴に source「scope:add（brain）」で残す。
//   実物 c5622599「なるほど、広めのワンルームや1kとかならどうですか？」: P4 が「1DK希望（1Kでも8畳あれば可）」→「ワンルーム・1K」と入れ替えた
//   （スタッフは「広めのワンルーム・1Kも含めて」で足していた）。
// 直さない: 間に人や別の書き手が書いた（今の値が履歴の最後の値と違う）・前の値が空・失った物が無い（足しただけ）・ブレインが add と言っていない項目
import type { HistoryRowLite } from "./condition-change-scope";
import { addFloorPlanKeep } from "./condition-merge";
import { narrowsOrRemoves } from "./pref-map-write-arbiter";
import type { CondScopeItem } from "./cond-scope-brain";

export const SCOPE_ADD_SOURCE = "scope:add（brain）";
const FIELD_ITEM: Record<string, CondScopeItem["item"]> = { floor_plan: "floor_plan", desired_area: "area" };
const WRITER_RE = /^(?:p4|format)(?::|$)/i;

/** エリアに足す（前の語を全部残し、無い語だけ後ろに足す） */
export function addAreaKeep(prev: string | null | undefined, add: string | null | undefined): string {
  const split = (v: unknown) => String(v ?? "").split(/[・、,，/／]+/).map((s) => s.trim()).filter(Boolean);
  const a = split(prev), b = split(add);
  const out = [...a];
  for (const x of b) if (!out.includes(x)) out.push(x);
  return out.join("・");
}

export type AddRepairPlan = { updates: Record<string, string>; notes: string[] };

export function planScopeAddRepair(
  rows: ReadonlyArray<HistoryRowLite & { source_message_id?: string | null }>,
  current: Record<string, unknown> | null | undefined,
  sinceIso: string,
  items: ReadonlyArray<CondScopeItem> | null | undefined,
  opts: { slackMs?: number } = {},
): AddRepairPlan {
  const out: AddRepairPlan = { updates: {}, notes: [] };
  const since = Date.parse(sinceIso) - (opts.slackMs ?? 10_000);
  if (!Number.isFinite(since) || !items?.length) return out;
  for (const [field, item] of Object.entries(FIELD_ITEM)) {
    if (!items.some((i) => i.item === item && i.op === "add")) continue;
    const list = rows.filter((r) => r.changed_field === field && Date.parse(r.created_at) >= since).sort((a, b) => a.created_at.localeCompare(b.created_at));
    if (!list.length) continue;
    if (!list.every((r) => WRITER_RE.test(String(r.source_message_id ?? "")))) { out.notes.push(`${field}: P4／フォーム以外も書いた`); continue; }
    const first = list[0], last = list[list.length - 1];
    if (String(current?.[field] ?? "") !== String(last.new_value ?? "")) { out.notes.push(`${field}: 履歴の後に変わっている`); continue; }
    const prev = String(first.old_value ?? "").trim();
    const next = String(last.new_value ?? "").trim();
    if (!prev || !next) continue;
    const nr = narrowsOrRemoves(field, prev, next);
    const lost = nr?.lost ?? [];
    if (!lost.length) continue; // 足しただけ（失った物が無い）
    const repaired = field === "floor_plan" ? addFloorPlanKeep(prev, next) : addAreaKeep(prev, next);
    if (repaired === next) continue;
    out.updates[field] = repaired;
    out.notes.push(`${field}: 入れ替え（消えた ${lost.slice(0, 4).join("・")}）→ 足した値`);
  }
  return out;
}
