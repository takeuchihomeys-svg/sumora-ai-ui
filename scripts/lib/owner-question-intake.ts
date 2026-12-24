// scripts/lib/owner-question-intake.ts — 輪の中で「竹内さんの決めが要る」と出た物を owner_questions に貯める形にする（作業員L・2026-11-30・純関数・LLM なし・DB なし）
//   竹内さん 11/30「弱い部分などもみつかったら俺に質問するように貯めればよい」・11/15 の決め「貯めて一気に答える」と同じ・統括役の頼み。
//   元: A の晩の置き場の json（gap-subdivide 等の plan.needsOwner・morning-a-digest と同じ読み plansOf）・gap-unplaced の案の needsOwner・場面の決まりの空き（決め待ち）。
//   形: 推奨つき・番号と ○× か「推奨でよい」で答えられる・同じ問いは重ねない（dedupe_key）・会話は頭8字だけ・個人の情報は入れない。
//   答えが入った行 → 設計知見に入れる下書き（kb-insert の JSON）まで（入れるのは統括役）。
import { createHash } from "node:crypto";

export type OwnerQuestionRow = {
  kind: "question"; topic: string; question: string; options: string[]; recommended: string | null; why: string | null;
  source_kind: string; source_ref: string; priority: number; dedupe_key: string; status: "open";
};
export const ANSWER_OPTIONS = ["○（推奨でよい）", "×（推奨と違う・ひとこと）"] as const;
const hash = (s: string) => createHash("sha1").update(s).digest("hex").slice(0, 16);
/** 個人の情報を落とす（電話・メール・URL・長い数字・会話の id は頭8字に）。本文は元から持たないが念のため */
export function scrubPii(s: string): string {
  return s
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, "（メール）")
    .replace(/https?:\/\/\S+/g, "（URL）")
    .replace(/0\d{1,4}-?\d{1,4}-?\d{3,4}/g, "（電話）")
    .replace(/\b([0-9a-f]{8})-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, "$1")
    .replace(/\s+/g, " ").trim().slice(0, 400);
}
type Group = { value: string; n: number; top: string; share: number };
export type PlanLike = { needsOwner?: boolean; needsData?: boolean; question?: string | null; decidedGroups?: Group[]; axis?: { axis: string; base: number; split: number; groups?: Group[] } | null };
/** gap-subdivide 等の plan（needsOwner）→ 1問。推奨は分けた軸の一番多い組の一手（無ければ「今の決まりのまま」） */
export function questionOfPlan(name: string, p: PlanLike, topic = "輪の細分化"): OwnerQuestionRow | null {
  if (!p.needsOwner || p.needsData) return null;
  const g = [...(p.axis?.groups ?? [])].sort((a, b) => b.n - a.n)[0];
  const rec = g ? `「${g.value}」の時は ${g.top}（${Math.round(g.share * 100)}%・${g.n}番）` : "今の決まりのまま（分けても7割に届かない）";
  const q = scrubPii(p.question ?? `${name}: 分けても竹内さんの一手が7割で決まらない。どう決めますか`);
  return { kind: "question", topic, question: q, options: [...ANSWER_OPTIONS], recommended: rec, why: scrubPii(`${name}・7割で決まらない（軸 ${p.axis?.axis ?? "なし"}）`), source_kind: "gap_subdivide", source_ref: scrubPii(name).slice(0, 120), priority: 2, dedupe_key: `loop:plan:${hash(`${name}|${q}`)}`, status: "open" };
}
export type UnplacedLike = { name: string; n: number; top: string; share: number; needsOwner: boolean; why: string; part: string; convs?: string[] };
/** gap-unplaced の案 → 1問（作るかどうか）。needsOwner の物は何をするかが決まっていない＝推奨は「今は作らず番を集める」 */
export function questionOfUnplaced(p: UnplacedLike): OwnerQuestionRow {
  const q = scrubPii(`${p.name}（${p.n}番）を新しい部品 ${p.part} として作りますか`);
  const rec = p.needsOwner ? "今は作らず番を集める（一手が7割で決まらない）" : `作る（一手は ${p.top}・${Math.round(p.share * 100)}%）`;
  return { kind: "question", topic: "新しい土台・地図", question: q, options: [...ANSWER_OPTIONS], recommended: rec, why: scrubPii(p.why), source_kind: "gap_unplaced", source_ref: `${p.part}${p.convs?.length ? `・会話 ${p.convs.map((c) => c.slice(0, 8)).join(",")}` : ""}`.slice(0, 160), priority: 2, dedupe_key: `loop:unplaced:${p.part}`, status: "open" };
}
/** 場面の決まりの空き（竹内さんの決め待ち）→ 1問 */
export function questionOfSceneRule(o: { foundation: string; scene: string; field: string; recommended?: string | null }): OwnerQuestionRow {
  const q = `土台 ${o.foundation} の場面「${o.scene}」の「${o.field}」の決まりが空いています。どう決めますか`;
  return { kind: "question", topic: "場面の決まり", question: q, options: [...ANSWER_OPTIONS], recommended: o.recommended ?? null, why: "土台×場面の表で決まりが0の欄", source_kind: "scene_rule_gap", source_ref: `${o.foundation}:${o.scene}:${o.field}`, priority: 2, dedupe_key: `loop:scene:${o.foundation}:${o.scene}:${o.field}`, status: "open" };
}
/** 重ねない: 同じ dedupe_key（今回の中と、もう表にある物）は1つだけ */
export function dedupeQuestions(rows: readonly OwnerQuestionRow[], existing: ReadonlySet<string>): OwnerQuestionRow[] {
  const seen = new Set(existing); const out: OwnerQuestionRow[] = [];
  for (const r of rows) { if (seen.has(r.dedupe_key)) continue; seen.add(r.dedupe_key); out.push(r); }
  return out;
}
/** 答えが入った行 → kb-insert の JSON の下書き（入れるのは統括役）。「推奨でよい」は推奨を決めとして書く */
export function kbDraftOfAnswer(q: { id: string; topic: string; question: string; recommended: string | null; answer: string; answered_at: string | null; source_kind: string | null; source_ref: string | null }): Record<string, unknown> {
  const ok = /^(○|推奨|はい|yes|ok)/i.test(q.answer.trim());
  const decided = ok && q.recommended ? q.recommended : q.answer.trim();
  const day = (q.answered_at ?? "").slice(0, 10);
  return {
    title: `竹内さんの決め（${q.topic}）: ${q.question.slice(0, 40)}`,
    category: "ai_design",
    insight: `竹内さんの決め（${day}）: ${q.question} → ${decided}`,
    rationale: `輪の中で竹内さんの決めが要ると出た問い（${q.source_kind ?? "-"}・${q.source_ref ?? "-"}）に竹内さんが答えた（owner_questions ${q.id.slice(0, 8)}）`,
    context: `${day} owner_questions の答え（貯めて一気に答える・11/15 と 11/30 の決め）`,
    applied_to: q.source_ref ?? "",
    tags: ["owner_questions", q.topic],
    priority: 1,
  };
}

/** 2026-11-30 作業員L（統括役の頼み）: 場面の決まりの空き（quality_daily の found:<土台>:<場面>:scene_rules が 0 の欄）→ 問い。
 *  数で形を決める台本がある土台（sceneRulePlanOf の cmd あり）はまだ聞かない（先に数える）。台本が無い土台＝形を決めるのが竹内さんの番だけ問いにする */
export function sceneRuleQuestionsOf(leaves: ReadonlyArray<{ metric: string; value: number | null }>, countable: ReadonlySet<string>): { questions: OwnerQuestionRow[]; counting: number } {
  const qs: OwnerQuestionRow[] = []; let counting = 0;
  for (const l of leaves) {
    const m = l.metric.match(/^found:([^:]+):([^:]+):scene_rules$/);
    if (!m || Number(l.value ?? 1) !== 0) continue;
    if (countable.has(m[1])) { counting++; continue; }
    qs.push(questionOfSceneRule({ foundation: m[1], scene: m[2], field: "場面の決まり" }));
  }
  return { questions: qs, counting };
}

/** 2026-12-25 作業員W1（#1700 の続き・統括役 12/25 04:50「同じ型の数（scripts/owner-question-intake.ts）は、#1709 の後に小さく直せるなら直してください」）:
 *  貯め口の終わりの1行と終わりの番号。書けなかった・読めなかったを「書いた」「新しい」と言わない
 *  （#1700: 週の振り返りの問いが owner_questions の制約で入らず、回の記録は ok のまま7週＝書けなかった事が見えなかった型）。
 *  前は「・書いた」を書く前に出し、書けなくても console.warn だけで終わりの番号 0・表の読みの失敗は「表にもうある 0」に見えた。純関数 */
export function intakeOutcomeOf(o: { write: boolean; fresh: number; writeError: string | null; readErrors: ReadonlyArray<string> }): { line: string; failed: boolean } {
  const read = o.readErrors.length ? `・⚠ 読めない ${o.readErrors.length}（${o.readErrors.slice(0, 2).join("・").slice(0, 160)}）` : "";
  if (!o.write) return { line: `記録だけ（表に書かない）${read}`, failed: o.readErrors.length > 0 };
  if (o.writeError) return { line: `⚠ 書けなかった ${o.fresh}（${o.writeError.slice(0, 160)}）${read}`, failed: true };
  return { line: `書いた ${o.fresh}${read}`, failed: o.readErrors.length > 0 };
}
