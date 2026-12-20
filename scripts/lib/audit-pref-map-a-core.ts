// scripts/lib/audit-pref-map-a-core.ts — こだわりの地図の (a)（出口の決定論）3つの監査の決め（純関数・DB/LLM なし・作業員C・2026-12-09・統括役の頼み）
//   scripts/audit-pref-map-a.ts が使う。本番の実物の前後を並べ、「誤って止める・誤って外す」の数と目で読む前後の文を出す。
//   地図: --seed=columns の時は埋め戻しと同じ backfillOf でその場で作る（保存の地図があれば無い項目だけ足す＝埋め戻しの後と同じ形）。
//   memory/pref_map_consumers_plan_1209.md の「(a) の物の確かめ方」
import { readPrefMap, PREF_KEY_JA, type PrefKey, type PrefMap } from "../../app/lib/pref-map";
import { prefMapWriteVerdict, PREF_MAP_ARBITER_AUTO_WRITERS } from "../../app/lib/pref-map-write-arbiter";
import { prefMapJudgeAdjust, PREF_HOLD_CODE_ITEM, PREF_MAP_MUST_DROP } from "../../app/lib/pref-map-use";
import { applyPrefMapToTiers } from "../../app/lib/pref-map-tiers";
import type { ConditionTiers } from "../../app/lib/condition-tiers";
import { backfillOf } from "./pref-map-backfill-core";

export type SeedMode = "stored" | "columns";
export type PcRow = { id: string; status?: string | null; condition_tiers?: unknown; created_at?: string | null } & Record<string, unknown>;

/** 監査に使う地図: stored＝保存の地図だけ／columns＝埋め戻しと同じ作り（保存の地図に無い項目を足す） */
export function mapForAudit(pc: PcRow | null | undefined, mode: SeedMode, at: string): PrefMap | null {
  if (!pc) return null;
  const stored = readPrefMap(pc as { condition_tiers?: unknown });
  if (mode === "stored") return stored;
  const r = backfillOf({ ...pc, status: pc.status ?? null, condition_tiers: pc.condition_tiers ?? null }, at);
  return r.next ?? stored;
}

const norm = (v: unknown) => String(v ?? "").normalize("NFKC").replace(/\s+/g, "");

// ─── ⑩ PREF_MAP_WRITE_ARBITER ────────────────────────────────────────────────
export type HistRow = { id: string; property_customer_id: string; changed_field: string; old_value: string | null; new_value: string | null; source_message_id: string | null; created_at: string };
export type ArbiterOutcome = "書く（変わらない）" | "止めた・後で元に戻った（正しい候補）" | "止めた・値が今も残る（誤り候補）" | "止めた・どちらとも言えない";
export function writerOf(src: string | null | undefined): { writer: string; messageId: string | null } {
  const s = String(src ?? ""); const i = s.indexOf(":");
  return i > 0 ? { writer: s.slice(0, i), messageId: s.slice(i + 1) || null } : { writer: s, messageId: null };
}
export const isAutoWrite = (h: Pick<HistRow, "source_message_id">) => PREF_MAP_ARBITER_AUTO_WRITERS.has(writerOf(h.source_message_id).writer);

/**
 * 1行の再生。止めた時の判定（誤り0 の線を引くための目安・最後は目で読む）:
 *   正しい候補＝3日以内に同じ欄が元の値（old_value）に戻された／誤り候補＝戻されず、今の値が書いた値のまま
 */
export function arbiterReplayRow(a: { h: HistRow; map: PrefMap | null; msg: { text: string | null; created_at: string | null } | null; later: ReadonlyArray<HistRow>; nowValue: unknown }): { action: "write" | "skip"; reason: string; outcome: ArbiterOutcome } {
  const { writer } = writerOf(a.h.source_message_id);
  const v = prefMapWriteVerdict({
    field: a.h.changed_field, writer, current: a.h.old_value, proposed: a.h.new_value,
    messageAt: a.msg?.created_at ?? null, evidenceText: a.msg?.text ?? null,
    customer: a.map ? { condition_tiers: { pref_map: a.map } } : null,
  });
  if (v.action === "write") return { action: "write", reason: v.reason, outcome: "書く（変わらない）" };
  const t0 = Date.parse(a.h.created_at);
  const back = a.later.some((x) => x.property_customer_id === a.h.property_customer_id && x.changed_field === a.h.changed_field && Date.parse(x.created_at) > t0
    && Date.parse(x.created_at) - t0 <= 3 * 86400_000 && norm(x.new_value) === norm(a.h.old_value));
  if (back) return { action: "skip", reason: v.reason, outcome: "止めた・後で元に戻った（正しい候補）" };
  if (norm(a.nowValue) === norm(a.h.new_value)) return { action: "skip", reason: v.reason, outcome: "止めた・値が今も残る（誤り候補）" };
  return { action: "skip", reason: v.reason, outcome: "止めた・どちらとも言えない" };
}

// ─── ⑤ PREF_MAP_JUDGE ──────────────────────────────────────────────────────
export type PickupRow = { id: string | number; property_customer_id: string | null; verdict: string | null; reason_codes: string[] | null; sent_at: string | null; created_at: string };
export type JudgeOutcome = "変わらない" | "外す候補に上げた・スタッフは送った（誤って外す）" | "外す候補に上げた・送っていない" | "保留の札が全部解けた・スタッフは送った（良くなった）" | "保留の札が全部解けた・送っていない" | "一部の札が解けた（保留のまま）";
/** 保留の行の再生。holdCodes は判定の保留の札（property-brain の HOLD_REASON_CODES に入る物） */
export function judgeReplayRow(p: PickupRow, map: PrefMap | null, isHoldCode: (c: string) => boolean): { outcome: JudgeOutcome; moved: Array<{ code: string; item: PrefKey; to: "drop" | "keep" }>; before: string[]; after: string[] } {
  const holds = (p.reason_codes ?? []).filter(isHoldCode);
  const adj = prefMapJudgeAdjust(holds, [], map);
  const sent = !!p.sent_at;
  const after = [...adj.holds.map((c) => adj.rename[c] ?? c), ...adj.drops];
  if (!adj.moved.length) return { outcome: "変わらない", moved: [], before: holds, after };
  if (adj.drops.includes(PREF_MAP_MUST_DROP)) return { outcome: sent ? "外す候補に上げた・スタッフは送った（誤って外す）" : "外す候補に上げた・送っていない", moved: adj.moved, before: holds, after };
  const left = adj.holds.filter((c) => !adj.rename[c]);
  if (holds.length && !left.length) return { outcome: sent ? "保留の札が全部解けた・スタッフは送った（良くなった）" : "保留の札が全部解けた・送っていない", moved: adj.moved, before: holds, after };
  return { outcome: "一部の札が解けた（保留のまま）", moved: adj.moved, before: holds, after };
}

// ─── ② PREF_MAP_TIERS ──────────────────────────────────────────────────────
export type TiersOutcome = "変わらない" | "第二が変わった" | "第二を作らなくなった" | "第二を新しく作った";
const tierText = (t: ConditionTiers | null, i: number) => t?.tiers[i]?.line ?? "（無し）";
/** 段の前後と、「必須なので第二で替えない」にした項目を、スタッフが30日に送った物件で外していたか（誤ってゆるめなくした候補） */
export function tiersReplay(t: ConditionTiers | null, map: PrefMap | null, sentCodes: ReadonlyArray<ReadonlyArray<string>>): { outcome: TiersOutcome; before2: string; after2: string; notes: string[]; firmItems: PrefKey[]; wrong: PrefKey[] } {
  if (!t || !t.tiers.length) return { outcome: "変わらない", before2: "（段なし）", after2: "（段なし）", notes: [], firmItems: [], wrong: [] };
  const a = applyPrefMapToTiers(t, map);
  const before2 = tierText(t, 1), after2 = tierText(a, 1);
  const notes = [...(a.tiers[0]?.pref ?? []), ...(a.tiers[1]?.pref ?? [])];
  const firmItems = (t.tiers[1]?.changed ?? []).filter((c) => !(a.tiers[1]?.changed ?? []).includes(c)) as PrefKey[];
  const sentItems = new Set<PrefKey>();
  for (const codes of sentCodes) for (const c of codes) { const k = PREF_HOLD_CODE_ITEM[c.replace(/_HELD$/, "")]; if (k) sentItems.add(k); }
  const wrong = firmItems.filter((k) => sentItems.has(k));
  const outcome: TiersOutcome = a === t ? "変わらない" : !t.tiers[1] && a.tiers[1] ? "第二を新しく作った" : t.tiers[1] && !a.tiers[1] ? "第二を作らなくなった" : before2 === after2 && !notes.length ? "変わらない" : "第二が変わった";
  return { outcome, before2, after2, notes, firmItems, wrong };
}
export const itemJa = (k: PrefKey) => PREF_KEY_JA[k] ?? k;

/** 数えの1行 */
export function countLine(name: string, outcomes: ReadonlyArray<string>, wrongKey: RegExp): string {
  const m = new Map<string, number>();
  for (const o of outcomes) m.set(o, (m.get(o) ?? 0) + 1);
  const wrong = outcomes.filter((o) => wrongKey.test(o)).length;
  return `${name}: ${outcomes.length}行・誤り候補 ${wrong}・${[...m].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join("／")}`;
}
