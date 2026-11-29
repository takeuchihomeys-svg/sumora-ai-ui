// scripts/lib/decision-turns.ts — 竹内さんの決定 No.15/17/19/20 の場面に当たる竹内さん本人の番を拾う（純関数・LLM なし・作業員L・2026-11-29）
// 統括役の決め（built_off の仕分け 2A）: 束ねた組の「悪化0」は決定の1行が材料に入った問題が1問も無かった（印 d1103_* が0）。
//   → 9/1 以降の竹内さん本人の番から、その場面の問題の候補を出す（試験の写しは scripts/brain-exam-add.ts・正解は竹内さんの実際の一手）。
//   判定は本番と同じ網（app/lib/decisions-1103.ts の closedThanksLine・layoutAskLine・farOtherFirstLine・guarantorWordingLine）。
import { closedThanksLine, layoutAskLine, farOtherFirstLine, guarantorWordingLine } from "../../app/lib/decisions-1103";

export type DtMsg = { sender: string; text: string | null; created_at: string; staff_writer?: string | null; is_aix_generated?: boolean | null };
export type DtAix = { aix_type: string | null; sent_at: string | null; created_at: string };
export type DecisionKey = "n15" | "n17" | "n19" | "n20";
export type DecisionTurn = { conv: string; at: string; decision: DecisionKey; act: string; actAt: string | null };

/** 1つの会話の番を見る（お客様の通の後に最初に来たこちらの通が竹内さん本人の物だけ）。appliedMs より後の番は入れない（申込以降は対象外） */
export function decisionTurnsOf(conv: string, msgs: ReadonlyArray<DtMsg>, aix: ReadonlyArray<DtAix>, o: { sinceMs: number; appliedMs?: number; windowMs?: number } = { sinceMs: 0 }): DecisionTurn[] {
  const win = o.windowMs ?? 2 * 3_600_000;
  const ms = msgs.slice().sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));
  const out: DecisionTurn[] = [];
  for (let i = 0; i < ms.length; i++) {
    const m = ms[i];
    if (m.sender !== "customer") continue;
    const next = ms[i + 1];
    if (next && next.sender === "customer") continue; // お客様の最後の通だけ
    const t = Date.parse(m.created_at);
    if (!(t >= o.sinceMs) || (o.appliedMs != null && t >= o.appliedMs)) continue;
    const prevStaff = ms.slice(0, i).reverse().find((x) => x.sender !== "customer" && !!(x.text ?? "").trim());
    // 番の文（同じ並びのお客様の通をつなぐ）
    let j = i; while (j - 1 >= 0 && ms[j - 1].sender === "customer") j--;
    const turn = ms.slice(j, i + 1).map((x) => x.text ?? "").join("\n");
    const hits: DecisionKey[] = [];
    if (closedThanksLine(turn, prevStaff?.text ?? null)) hits.push("n15");
    if (layoutAskLine(turn)) hits.push("n17");
    if (farOtherFirstLine(turn)) hits.push("n19");
    if (guarantorWordingLine(turn)) hits.push("n20");
    if (!hits.length) continue;
    // 竹内さんの一手（窓の内）: こちらの最初の通（竹内さん本人）か AIX の送信。どちらも無ければ「返信なし」
    const reply = next && next.sender !== "customer" && Date.parse(next.created_at) - t <= win ? next : null;
    if (reply && reply.staff_writer && reply.staff_writer !== "takeuchi") continue; // 竹内さん本人の番だけ
    const ax = aix.map((a) => ({ type: a.aix_type, at: a.sent_at ?? a.created_at })).filter((a) => { const x = Date.parse(a.at); return x >= t && x - t <= win; }).sort((a, b) => Date.parse(a.at) - Date.parse(b.at))[0];
    const act = ax && (!reply || Date.parse(ax.at) <= Date.parse(reply.created_at) + 60_000) ? `AIX:${ax.type ?? "?"}` : reply ? (reply.is_aix_generated ? "AIX:?" : "reply") : "none";
    if (act === "none" && !reply) { /* 返信しなかった番も正解の候補（No.15 は返信しない番） */ }
    for (const d of hits) out.push({ conv, at: m.created_at, decision: d, act, actAt: reply?.created_at ?? ax?.at ?? null });
  }
  return out;
}
