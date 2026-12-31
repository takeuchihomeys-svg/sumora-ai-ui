// scripts/lib/shadow-red-sent.ts — 影（記録だけの点検）が赤なのに、そのまま出した数（毎朝の自己改善の1行・記録だけ・LLM なし）
//
// 2026-12-10 作業員L2代目（統括役の頼み・KB 944f1baa→34c4e0e6 の調べ「なぜ今まで見つからなかったか」）:
//   effba46a 12:14 で、AIX の机（aix_desk・shadow）は「見積書の依頼や初期費用の質問はありません」と not_aix にし、
//   ブレインは AIX【見積書】のまま出た。赤を出した影の数を誰も数えていなかった＝一番の穴。
//   ① 机: digest.ad.sb = not_aix なのに最終が AIX（reply_mode=aix）の番 ／ 机が記録した番
//
// 2026-12-10 作業員F（統括役の決め④「門の 16/16 は線と当て方の見直しを先に」）: 前の②は ai_draft_check.gate の unsafe を数えていた。
//   gate（app/lib/final-check-gate.ts）は「最終チェックの LLM の段を省いてよいか」の費用の関所で、unsafe は
//   「決まり文句でない文＝全部チェックにかける理由」。危ないの印ではない（shadow でも最終チェックは全部走っている・applied=false は「省かなかった」）。
//   だから全部の会話で赤になっていた（16/16）。最終チェックそのものの赤に直す:
//   ② 最終チェックの赤: ai_draft_check.ok=false（block が残ったまま下書きが画面に出た）
//   ③ 直しを見つけたのに当てなかった: ai_draft_check.revision_held がある（直しの候補を held＝下書きは直さずに出た）。種類ごとに数える
//   gate は費用の数（省けた番）だけを別に出す（赤には数えない）。
type Sb = { from: (t: string) => any }; // eslint-disable-line @typescript-eslint/no-explicit-any

export type ShadowRedCounts = {
  deskRed: number; deskN: number; deskEx: string[];
  /** 最終チェックの ok=false のまま出た会話 ／ 最終チェックの記録がある会話（会話ごとの最新の下書きだけ） */
  fcRed: number; fcN: number; fcEx: string[];
  /** 直しを見つけたのに当てなかった会話・種類ごとの数 */
  heldConv: number; heldKinds: Record<string, number>;
  /** gate が「省いてよい（skip）」と言った会話（費用の数・赤ではない） */
  gateSkip: number; gateN: number;
};

type DraftCheck = { ok?: boolean; revision_held?: unknown; gate?: { run?: string } } | null;

/** 会話1つ分の最終チェックの記録を数えに足す（純関数） */
export function addDraftCheck(out: ShadowRedCounts, id: string, c: DraftCheck): void {
  if (!c || typeof c !== "object") return;
  if (typeof c.ok === "boolean") {
    out.fcN++;
    if (c.ok === false) { out.fcRed++; if (out.fcEx.length < 3) out.fcEx.push(id.slice(0, 8)); }
  }
  const held = Array.isArray(c.revision_held) ? (c.revision_held as unknown[]).filter((x): x is string => typeof x === "string") : [];
  if (held.length) {
    out.heldConv++;
    for (const h of held) { const k = h.split(":")[0] || h; out.heldKinds[k] = (out.heldKinds[k] ?? 0) + 1; }
  }
  if (c.gate && typeof c.gate === "object") { out.gateN++; if (c.gate.run === "skip") out.gateSkip++; }
}

/** 1行（純関数） */
export function shadowRedSentLine(c: ShadowRedCounts, hours: number): string {
  const ex = (a: string[]) => (a.length ? `（例 ${a.slice(0, 3).join("・")}）` : "");
  const held = Object.entries(c.heldKinds).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, v]) => `${k} ${v}`).join("・");
  return `- 影が赤なのにそのまま出した（${hours}時間・記録だけ）: 机 not_aix→最終 AIX ${c.deskRed}/${c.deskN}番${ex(c.deskEx)}`
    + `／最終チェックの block が残ったまま出た ${c.fcRed}/${c.fcN}会話${ex(c.fcEx)}`
    + `／直しを見つけたのに当てなかった ${c.heldConv}/${c.fcN}会話${held ? `（${held}）` : ""}`
    + `（会話ごとの最新の下書きだけ・費用の関所 gate が省いてよいと見た ${c.gateSkip}/${c.gateN}）`;
}

export async function countShadowRedSent(sb: Sb, o: { nowMs: number; hours?: number }): Promise<ShadowRedCounts> {
  const hours = o.hours ?? 24;
  const since = new Date(o.nowMs - hours * 3600_000).toISOString();
  const out: ShadowRedCounts = { deskRed: 0, deskN: 0, deskEx: [], fcRed: 0, fcN: 0, fcEx: [], heldConv: 0, heldKinds: {}, gateSkip: 0, gateN: 0 };
  for (let from = 0; ; from += 1000) {
    const { data: logs } = await sb.from("brain_decision_logs").select("conversation_id, suggested_action, suggested_reply_mode, ad:digest->ad").gte("created_at", since).not("digest->ad", "is", null).range(from, from + 999);
    for (const l of (logs ?? []) as Array<{ conversation_id: string; suggested_action: string | null; suggested_reply_mode: string | null; ad: { sb?: string } | null }>) {
      if (!l.ad) continue;
      out.deskN++;
      // 最終の AIX は reply_mode=aix の番だけ（初回の auto_reply＋action は返信）
      if (l.ad.sb === "not_aix" && l.suggested_action && l.suggested_reply_mode === "aix") { out.deskRed++; if (out.deskEx.length < 3) out.deskEx.push(`${l.conversation_id.slice(0, 8)}:${l.suggested_action}`); }
    }
    if (!logs || logs.length < 1000) break;
  }
  const { data: convs } = await sb.from("conversations").select("id, ai_draft_check").gte("ai_draft_shown_at", since).limit(3000);
  for (const c of (convs ?? []) as Array<{ id: string; ai_draft_check: DraftCheck }>) addDraftCheck(out, c.id, c.ai_draft_check);
  return out;
}
