// scripts/lib/shadow-red-sent.ts — 影（記録だけの点検）が赤なのに、そのまま出した数（毎朝の自己改善の1行・記録だけ・LLM なし）
//
// 2026-12-10 作業員L2代目（統括役の頼み・KB 944f1baa の調べ「なぜ今まで見つからなかったか」）:
//   effba46a 12:14 で、AIX の机（aix_desk・shadow）は「見積書の依頼や初期費用の質問はありません」と not_aix にし、
//   最終の点検の門（final-check の gate・shadow）は下書きの2文を unsafe と見ていた。どちらも記録だけで、ブレインは AIX【見積書】・下書きはそのまま出た。
//   赤を出した影の数を誰も数えていなかった＝一番の穴。2つを分けて数える:
//   ① 机: digest.ad.sb = not_aix なのに最終が AIX（suggested_action あり）の番 ／ 机が記録した番
//   ② 門: conversations.ai_draft_check.gate が unsafe あり・applied=false で、下書きが画面に出た会話（会話ごとの最新の下書きだけ＝番ごとの記録は無い）
type Sb = { from: (t: string) => any }; // eslint-disable-line @typescript-eslint/no-explicit-any

export type ShadowRedCounts = { deskRed: number; deskN: number; gateRed: number; gateN: number; deskEx: string[]; gateEx: string[] };

/** 1行（純関数） */
export function shadowRedSentLine(c: ShadowRedCounts, hours: number): string {
  const ex = (a: string[]) => (a.length ? `（例 ${a.slice(0, 3).join("・")}）` : "");
  return `- 影が赤なのにそのまま出した（${hours}時間・記録だけ）: 机 not_aix→最終 AIX ${c.deskRed}/${c.deskN}番${ex(c.deskEx)}`
    + `／最終の点検の門 unsafe→そのまま出た ${c.gateRed}/${c.gateN}会話${ex(c.gateEx)}（門は会話ごとの最新の下書きだけ）`;
}

export async function countShadowRedSent(sb: Sb, o: { nowMs: number; hours?: number }): Promise<ShadowRedCounts> {
  const hours = o.hours ?? 24;
  const since = new Date(o.nowMs - hours * 3600_000).toISOString();
  const out: ShadowRedCounts = { deskRed: 0, deskN: 0, gateRed: 0, gateN: 0, deskEx: [], gateEx: [] };
  const { data: logs } = await sb.from("brain_decision_logs").select("conversation_id, suggested_action, digest").gte("created_at", since).limit(5000);
  for (const l of (logs ?? []) as Array<{ conversation_id: string; suggested_action: string | null; digest: { ad?: { sb?: string } } | null }>) {
    const ad = l.digest?.ad;
    if (!ad) continue;
    out.deskN++;
    if (ad.sb === "not_aix" && l.suggested_action) { out.deskRed++; if (out.deskEx.length < 3) out.deskEx.push(`${l.conversation_id.slice(0, 8)}:${l.suggested_action}`); }
  }
  const { data: convs } = await sb.from("conversations").select("id, ai_draft_check, ai_draft_shown_at").gte("ai_draft_shown_at", since).limit(3000);
  for (const c of (convs ?? []) as Array<{ id: string; ai_draft_check: { gate?: { mode?: string; unsafe?: unknown[]; applied?: boolean } } | null }>) {
    const g = c.ai_draft_check?.gate;
    if (!g) continue;
    out.gateN++;
    if (Array.isArray(g.unsafe) && g.unsafe.length && g.applied === false) { out.gateRed++; if (out.gateEx.length < 3) out.gateEx.push(c.id.slice(0, 8)); }
  }
  return out;
}
