// scripts/lib/exam-apply-route-at.ts — 試験の AIX の文の問題に、その番の時点の地図の駅（apply_route）と、竹内さんの誘い（AIX の文の中＋直後の手打ち）を持たせる（読むだけ・LLM なし）
// 2026-12-09 作業員L2（台帳 #796・87e7dba6・統括役の頼み）: AIX_BRAIN_AIM_NUDGE は meta.apply_route.node を読むが、試験の写しに apply_route が無かった
//   （digest.ar は 11/23 から・--full-meta は12月の番だけ）＝スイッチ on でも全部 no_aim で何も添えず、試験が使えなかった。
//   駅: digest.ar（"node|branch|substate|版"）があればそれ。無ければ番の5分前で切った customer-state → locateApplyRoute（scripts/audit-aix-aim-nudge.ts と同じ当て方）。
//   竹内さんの誘い: 送った AIX の文の中、無ければ送った後30分以内のこちらの手打ちの通（お客様のお礼だけの通は挟まってよい）＝ audit-aix-aim-nudge-hand の正解と同じ門。
//   試験の側だけ（本番は変えない）。本文は返さない（種類だけ）。
import type { SupabaseClient } from "@supabase/supabase-js";
import { loadCustomerStateInput } from "../../app/lib/customer-state-server";
import { resolveCustomerState } from "../../app/lib/customer-state";
import { locateApplyRoute } from "../../app/lib/apply-route-map";
import { inviteKindOfText, HAND_INVITE_WINDOW_MS, type AimNudgeKind } from "../../app/lib/aix-aim-nudge";
import { isAckOnlyTurn } from "../../app/lib/ack-topic-scope";

/** digest.ar（"node|branch|substate|版"）→ apply_route（読めなければ null・純関数） */
export function applyRouteFromAr(ar: unknown): { node: string; branch: string | null; src: "digest" } | null {
  if (typeof ar !== "string" || !ar.trim()) return null;
  const [node, branch] = ar.split("|");
  if (!node || !node.trim()) return null;
  return { node: node.trim(), branch: branch && branch.trim() && branch.trim() !== "-" ? branch.trim() : null, src: "digest" };
}

/** その番の時点の地図の駅（digest.ar が無い時は customer-state で作り直す） */
export async function applyRouteAt(sb: SupabaseClient, conv: string, atMs: number, digestAr?: unknown): Promise<{ node: string; branch: string | null; src: "digest" | "rebuilt" } | null> {
  const fromAr = applyRouteFromAr(digestAr);
  if (fromAr) return fromAr;
  const cut = atMs - 5 * 60e3;
  const base = await loadCustomerStateInput(conv);
  if (!base) return null;
  const { data: st } = await sb.from("aix_usage_logs").select("conversation_status, sent_at").eq("conversation_id", conv).lte("sent_at", new Date(atMs + 3 * 60e3).toISOString()).order("sent_at", { ascending: false }).limit(1);
  const status = (st?.[0] as { conversation_status?: string | null } | undefined)?.conversation_status ?? base.status;
  const le = (s: string | null | undefined) => !s || Date.parse(s) <= cut;
  const turnMsgs = base.messages.filter((m) => le(m.createdAt));
  let i = turnMsgs.length - 1; const turn: string[] = [];
  while (i >= 0 && turnMsgs[i].sender === "customer") { turn.unshift(String(turnMsgs[i].text ?? "")); i--; }
  const s = resolveCustomerState({ ...base, now: cut, messages: turnMsgs, aixRows: base.aixRows.filter((x) => le(x.sent_at ?? x.created_at)),
    recordedFacts: base.recordedFacts.filter((f) => le(f.sent_at)), sentProperties: base.sentProperties.filter((p) => le(p.sent_at)), viewingHistory: base.viewingHistory.filter((v) => le(v.created_at)),
    lineTasks: (base.lineTasks ?? []).filter((x) => le(x.created_at)), brainPhase: null, brainPhaseUpdatedAt: null, brainSituation: null,
    status, isPostApply: status === "applying" ? base.isPostApply : false, statusManualBackAt: null });
  const loc = locateApplyRoute({ stage: s.stage, searching: s.searching, ledger: { propertiesSentCount: s.properties.filter((p) => p.sentByUs).length, pickupPromisedUnfulfilled: false, estimateSent: false, conditionAsked: false }, customerTurnText: turn.join("\n").slice(-600), nowMs: cut });
  return loc.node ? { node: loc.node, branch: loc.branch ?? null, src: "rebuilt" } : null;
}

/** 竹内さんの誘い（送った AIX の文の中 → 無ければ直後30分の手打ち・お礼だけの通は挟まってよい） */
export async function takeuchiInviteAt(sb: SupabaseClient, conv: string, atMs: number, sentText: string): Promise<{ kind: AimNudgeKind | null; hand: boolean }> {
  const own = inviteKindOfText(sentText);
  if (own) return { kind: own, hand: false };
  const { data } = await sb.from("messages").select("sender, text, created_at, is_aix_generated").eq("conversation_id", conv)
    .gt("created_at", new Date(atMs).toISOString()).lte("created_at", new Date(atMs + HAND_INVITE_WINDOW_MS).toISOString()).order("created_at").limit(200);
  for (const m of (data ?? []) as Array<{ sender: string; text: string | null; is_aix_generated: boolean | null }>) {
    if (m.sender === "customer") { if (isAckOnlyTurn(m.text)) continue; break; }
    if (m.is_aix_generated) continue;
    const k = inviteKindOfText(m.text, { strictLine: true });
    if (k) return { kind: k, hand: true };
  }
  return { kind: null, hand: false };
}
