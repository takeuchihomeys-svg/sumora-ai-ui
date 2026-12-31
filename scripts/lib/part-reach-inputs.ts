// scripts/lib/part-reach-inputs.ts — 連携の4つ（app/lib/part-reach.ts）に渡す物を、本番の記録から作る（台帳 #1770・#662・純関数・DB/LLM なし）
// 2026-12-26 作業員W1: 毎朝の own:*（scripts/audit-conductor-ownership.ts）と試験の報告（scripts/audit-exam-part-reach.ts）が同じ AIX の名前・固定の1行を使う。
//   AIX の名前 … aix-taxonomy の AIX_BUTTON_LABELS（鍵と画面の名前・括弧の前の短い名前も）
//   固定の1行 … 会社の事実（印 company_fact:<id>・residential_only）は company-facts の文・お振込の一括は CREDIT_CARD_FACT_TRANSFER_FIRST
//               （本番は材料の文を残さないが、この部品の1行は番によらず同じ文＝目印が作れる）
//   本番の番 … 判断の記録（id・会話・時刻・digest）＋見張りの番（decision_id・判定・スタッフの AIX・下書き）＋AIX の記録（同じ会話・2時間の内）
//   本文（下書き）は目印の照らしにだけ使い、出さない・残さない
import { AIX_BUTTON_LABELS } from "../../app/lib/aix-taxonomy";
import { COMPANY_FACTS, CREDIT_CARD_FACT_TRANSFER_FIRST } from "../../app/lib/company-facts";
import { PART_ROWS, REACH_JUDGED, type AixVocab, type ReachTurn } from "../../app/lib/part-reach";
import type { OwnRow } from "../../app/lib/conductor-ownership";

/** AIX の名前（鍵 → 画面の名前と、括弧・！の前の短い名前） */
export function aixVocab(labels: Readonly<Record<string, string>> = AIX_BUTTON_LABELS): AixVocab {
  return Object.entries(labels).map(([key, label]) => {
    const short = label.replace(/[（(].*$/, "").replace(/[！!]+$/, "").trim();
    return { key, labels: [...new Set([label, short].filter((x) => x.length >= 2))] };
  });
}

/** 番によらず同じ文の1行（部品の鍵 → 文）。会社の事実は id で引く（文が無い id は入れない） */
export function staticPartLines(rows: readonly OwnRow[] = PART_ROWS, facts: ReadonlyArray<{ id: string; fact: string }> = COMPANY_FACTS, transferFirst: string = CREDIT_CARD_FACT_TRANSFER_FIRST): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  const factOf = (id: string) => facts.find((f) => f.id === id)?.fact ?? null;
  for (const r of rows) {
    const id = r.mark?.startsWith("company_fact:") ? r.mark.slice("company_fact:".length) : r.key === "residential_only" ? "residential_only" : null;
    const t = id ? factOf(id) : r.key === "payment_transfer_first" ? transferFirst : null;
    if (t && t.trim()) out[r.key] = [t];
  }
  return out;
}

export type ProdDecision = { id: string; conv: string; at: string; digest: Record<string, unknown> };
export type ProdWatch = { decisionId: string; verdict: string | null; staffAix: readonly string[]; draft: string | null };
export type ProdAix = { conv: string; at: string; type: string };
/** 見張りの番のスタッフの AIX（jsonb の並び・要素の aix_type）を鍵の並びに（形が違う物は落とす） */
export function staffAixTypesOf(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return v.map((e) => (e && typeof e === "object" ? String((e as { aix_type?: unknown }).aix_type ?? "").trim() : "")).filter(Boolean);
}
export const REFLECT_WINDOW_MS = 2 * 3_600_000;
/**
 * 本番の番 → ReachTurn（純関数）。送った一手＝判断の後2時間の内の同じ会話の AIX（今の受け持ち表の反映と同じ窓）＋見張りの番のスタッフの AIX。
 *   返信だったか＝見張りの番で判定済み（スタッフが送った）かつスタッフの AIX が無い（見張りの無い番は分からない＝null）。
 *   考えの文＝digest.dir（ブレインの方向の頭60字）・出した文＝見張りの番の下書き
 */
export function prodReachTurns(ds: readonly ProdDecision[], watch: readonly ProdWatch[], aix: readonly ProdAix[], lines: Readonly<Record<string, readonly string[]>> = {}): ReachTurn[] {
  const byConv = new Map<string, ProdAix[]>();
  for (const a of aix) { const xs = byConv.get(a.conv); if (xs) xs.push(a); else byConv.set(a.conv, [a]); }
  const w = new Map(watch.map((x) => [x.decisionId, x]));
  return ds.map((d): ReachTurn => {
    const t = Date.parse(d.at);
    const sentAix = (byConv.get(d.conv) ?? []).filter((a) => { const x = Date.parse(a.at); return x >= t && x - t <= REFLECT_WINDOW_MS; }).map((a) => a.type).filter(Boolean);
    const wt = w.get(d.id);
    const v = wt?.verdict ?? null;
    const judged = v != null && REACH_JUDGED.has(v);
    const dir = typeof d.digest.dir === "string" && d.digest.dir.trim() ? d.digest.dir : null;
    return {
      d: d.digest,
      sent: { aix: [...new Set([...sentAix, ...(wt?.staffAix ?? [])])], reply: wt ? (judged ? (wt.staffAix.length === 0) : null) : null },
      verdict: wt?.verdict ?? null,
      think: dir,
      out: wt?.draft ?? null,
      lines,
    };
  });
}
