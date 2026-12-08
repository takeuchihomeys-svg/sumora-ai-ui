// app/lib/aix-suggestion-triage.ts — AI 提案タブ（aix_feature_suggestions）の pending を、竹内さんが答えられる形に整える（純関数・作業員D・2026-12-09）
//
// 竹内さん 12/09「AIX も必要な物が見つかれば記録して、俺に確認する仕組みも作る」。12/09 時点で pending 339件＝確かめられない量。
//   中身は AIX の欠け（new_picker 等）が約11件だけで、残りは analyze-diffs のズレ（alignment_fix 158・題は59種類＝重複が多い）・
//   ナレッジの磨き（knowledge_brushup 113）・コードの直し（improvement 42）・7月の knowledge_aix_align 14。
// やる事（統括役の OK 12/09）:
//   ① 重複を寄せる: 同じ種類・同じ AIX・同じ題の頭は1つの代表（一番新しい行）に寄せ、代表の evidence_count に足す。
//      寄せた側は status=merged・dismissed_reason に「寄せ先 <id>」（implementation_notes は画面が JSON で読むので触らない・消さない）。
//      読む側: 画面の一覧（/api/aix-feature-suggestions GET）は pending/approved/adopted だけ＝merged は一覧から外れるだけ。
//      重複を防ぐ所（save-reply-example・corpus2skill・eval-customer-reaction）は pending の代表に当たる＝今まで通り足さない。
//   ② 却下の候補（自動では却下しない・理由付きの一覧だけ）。
//   ③ 点＝件数 ×（1＋直近30日のその話題のスタッフの手打ちの番）× 新しさ（半減30日）。上位3つは AIX の欠けの種類だけから。
//   ④ 毎朝の報告の1行ずつ（はい／いいえで答えられる形・実例の会話 id8 と件数）。答えは scripts/aix-suggestion-answer.ts で status に書く。
import { gapTopicOf } from "./aix-gap-topics";

export type SuggestionRow = {
  id: string; suggestion_type: string | null; action_type: string | null; suggested_title: string | null;
  evidence_count: number | null; status: string | null; created_at: string; proposal_category: string | null;
  implementation_notes: string | null; example_diffs: unknown; description?: string | null;
};
export const MERGED_SUGGESTION_STATUS = "merged";
/** AIX の欠けの種類（竹内さんに上位3つで聞く物） */
export const GAP_KINDS = new Set(["new_picker", "new_button", "new_feature", "new_sub_mode", "new_aix"]);
export type SuggestionGroup = "gap" | "knowledge" | "alignment" | "other";

export function groupOf(r: Pick<SuggestionRow, "suggestion_type" | "proposal_category">): SuggestionGroup {
  const t = r.suggestion_type ?? "";
  if (GAP_KINDS.has(t) || r.proposal_category === "aix_gap") return "gap";
  if (t === "knowledge_brushup" || t === "knowledge_aix_align" || t === "knowledge_quality") return "knowledge";
  if (t === "alignment_fix" || t === "mismatch_fix") return "alignment";
  return "other";
}

/** 題の頭（重複を寄せる鍵）: NFKC・空白なし・末尾の括弧書き（（…）・(…)）を外す・40字 */
export function titleStem(title: string | null | undefined): string {
  return String(title ?? "").normalize("NFKC").replace(/\s+/g, "").replace(/[（(][^（()）]*[)）]$/, "").slice(0, 40);
}
export const dupKeyOf = (r: SuggestionRow) => `${r.suggestion_type ?? ""}|${r.action_type ?? ""}|${titleStem(r.suggested_title)}`;

/** 題の要点の語（NFKC・漢字／カタカナ／英字の2字以上の続き） */
export function keyWordsOf(title: string | null | undefined): Set<string> {
  return new Set(String(title ?? "").normalize("NFKC").match(/[一-龠々]{2,}|[ァ-ヶー]{2,}|[A-Za-z]{2,}/g) ?? []);
}
/** 要点の語が重なるか（共有2語以上・短い方の6割以上） */
export function keyWordsOverlap(a: string | null | undefined, b: string | null | undefined): boolean {
  const x = keyWordsOf(a), y = keyWordsOf(b);
  if (!x.size || !y.size) return false;
  let n = 0; for (const w of x) if (y.has(w)) n++;
  return n >= 2 && n / Math.min(x.size, y.size) >= 0.6;
}

export type MergePlan = { rep: SuggestionRow; dups: SuggestionRow[]; evidenceAfter: number; by: "same_title" | "key_words" | "manual"; descriptionAfter?: string };
/** 統括役・竹内さんが決めた寄せ（題も action_type も違うが中身が同じ物）。rep に dup を寄せる（id の頭8字）。
 *  addToDescription: 寄せた側の中身を代表の説明の末尾に足す1行（2026-12-09 統括役の決め: 55715a38 の申込順位・割引可否・飼育条件を 447a9c0f へ） */
export type ManualMerge = { rep8: string; dup8: string; why: string; addToDescription?: string };
/** 代表の説明に1行足す（同じ行が既にあれば足さない） */
export function descriptionWith(desc: string | null | undefined, add: string): string {
  const cur = String(desc ?? "");
  if (cur.includes(add)) return cur;
  return cur.trim() ? `${cur}\n${add}` : add;
}
const evOf = (r: SuggestionRow) => Math.max(1, Number(r.evidence_count ?? 1) || 1);
/**
 * ① 重複の寄せ方（pending だけ・2行以上の束だけ）
 *   (a) 同じ種類・同じ AIX・同じ題の頭 → 代表は一番新しい行
 *   (b) 2026-12-09 統括役の決め: AIX の欠けの種類は、同じ種類・同じ action_type で要点の語が重なる物も寄せる（ズレ・磨き・その他は (a) だけ）
 *   (c) manual: 決めて寄せる組（代表は決めた行）
 */
export function planMerges(rows: ReadonlyArray<SuggestionRow>, manual: ReadonlyArray<ManualMerge> = []): MergePlan[] {
  const pend = rows.filter((r) => r.status === "pending" && titleStem(r.suggested_title));
  const byKey = new Map<string, SuggestionRow[]>();
  for (const r of pend) { const k = dupKeyOf(r); byKey.set(k, [...(byKey.get(k) ?? []), r]); }
  const groups: Array<{ rows: SuggestionRow[]; by: MergePlan["by"] }> = [...byKey.values()].map((g) => ({ rows: g, by: "same_title" as const }));
  // (b) 束どうしを要点の語でつなぐ（AIX の欠け・その他だけ）
  for (let i = 0; i < groups.length; i++) {
    const gi = groups[i]; if (!gi.rows.length) continue;
    // その他（improvement）は外した: 12/09 の dry-run で、題が長く「物件確認・物件名・記録」が共通するだけの別の直し
    //   （bb5bee29「物件なかったで物件名を必須」と f5de4144「物件名を記録へ入れる配線」等）を寄せてしまった＝誤りの寄せ。欠けの種類だけで本物の重複（447a9c0f の3行）は取れる
    const a = gi.rows[0]; if (groupOf(a) !== "gap") continue;
    for (let j = i + 1; j < groups.length; j++) {
      const gj = groups[j]; if (!gj.rows.length) continue;
      const b = gj.rows[0];
      if (b.suggestion_type !== a.suggestion_type || (b.action_type ?? "") !== (a.action_type ?? "") || !keyWordsOverlap(a.suggested_title, b.suggested_title)) continue;
      gi.rows.push(...gj.rows); gi.by = "key_words"; gj.rows = [];
    }
  }
  const out: MergePlan[] = [];
  const used = new Set<string>();
  // (c) 決めた組を先に（代表は決めた行）
  for (const m of manual) {
    const rep = pend.find((r) => r.id.startsWith(m.rep8)), dup = pend.find((r) => r.id.startsWith(m.dup8));
    if (!rep || !dup || rep.id === dup.id) continue;
    used.add(rep.id); used.add(dup.id);
    out.push({ rep, dups: [dup], evidenceAfter: evOf(rep) + evOf(dup), by: "manual", ...(m.addToDescription ? { descriptionAfter: descriptionWith(rep.description, m.addToDescription) } : {}) });
  }
  for (const g of groups) {
    const rs = g.rows.filter((r) => !used.has(r.id));
    if (rs.length < 2) continue;
    const sorted = [...rs].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
    out.push({ rep: sorted[0], dups: sorted.slice(1), evidenceAfter: sorted.reduce((n, r) => n + evOf(r), 0), by: g.by });
  }
  return out.sort((a, b) => b.dups.length - a.dups.length);
}
export const mergedReasonOf = (repId: string) => `寄せ先 ${repId}（同じ中身の重複・作業員D 12/09 の整理）`;

const DAY = 86_400_000;
export const ageDays = (r: Pick<SuggestionRow, "created_at">, now: number) => Math.max(0, (now - Date.parse(r.created_at)) / DAY);

/** 話題の鍵（find-aix-gaps の implementation_notes.topic・無ければ題の語から） */
export function topicOfSuggestion(r: SuggestionRow): string | null {
  try { const n = JSON.parse(String(r.implementation_notes ?? "")) as { topic?: unknown }; if (typeof n?.topic === "string" && n.topic) return n.topic; } catch { /* JSON でない */ }
  return gapTopicOf(`${r.suggested_title ?? ""} ${r.description ?? ""}`)?.key ?? null;
}

export type TopicCounts = Record<string, { manual: number; brain?: number; strong?: boolean; examples?: string[] }>;
export type DismissCandidate = { row: SuggestionRow; reason: string };

/** ② 却下の候補（自動では却下しない）。settled＝採用・実装・却下済みの題の頭 */
export function dismissCandidates(rows: ReadonlyArray<SuggestionRow>, settledStems: ReadonlySet<string>, topics: TopicCounts | null, now: number, mergedIds: ReadonlySet<string> = new Set()): DismissCandidate[] {
  const out: DismissCandidate[] = [];
  const newestAlign = new Map<string, number>();
  for (const r of rows) if (r.status === "pending" && groupOf(r) === "alignment") newestAlign.set(r.action_type ?? "", Math.max(newestAlign.get(r.action_type ?? "") ?? 0, Date.parse(r.created_at)));
  for (const r of rows) {
    if (r.status !== "pending" || mergedIds.has(r.id)) continue;
    const age = ageDays(r, now), g = groupOf(r);
    if (settledStems.has(titleStem(r.suggested_title))) { out.push({ row: r, reason: "同じ題が採用・実装・却下済み" }); continue; }
    if (r.suggestion_type === "knowledge_aix_align" && age > 60) { out.push({ row: r, reason: `${Math.round(age)}日前の知識AIX誘導（今の AIX の能力マップ・ブレインの判断で置き換わった）` }); continue; }
    if (g === "gap" && age > 60) {
      const t = topicOfSuggestion(r), m = t && topics ? topics[t]?.manual ?? 0 : null;
      if (m === 0) out.push({ row: r, reason: `${Math.round(age)}日前・直近30日にこの話題の手打ちの番が0（今の AIX で足りている）` });
      continue;
    }
    if (g === "alignment" && age > 60 && (newestAlign.get(r.action_type ?? "") ?? 0) - Date.parse(r.created_at) > 30 * DAY) {
      out.push({ row: r, reason: `${Math.round(age)}日前のズレ・同じ場面の新しいズレの提案がある（古い文の差）` });
    }
  }
  return out;
}

/** ③ 点＝件数 ×（1＋手打ちの番）× 新しさ（半減30日）。ブレインも言った話題（strong）は2倍 */
export function scoreOf(r: SuggestionRow, topics: TopicCounts | null, now: number): number {
  const ev = Math.max(1, Number(r.evidence_count ?? 1) || 1);
  const t = topicOfSuggestion(r), tc = t && topics ? topics[t] : undefined;
  const manual = tc?.manual ?? 0;
  return ev * (1 + manual) * Math.pow(0.5, ageDays(r, now) / 30) * (tc?.strong ? 2 : 1);
}

function examplesOf(r: SuggestionRow, topics: TopicCounts | null): string[] {
  const ex = Array.isArray(r.example_diffs) ? (r.example_diffs as Array<{ c8?: unknown; conversation_id?: unknown }>) : [];
  const ids = ex.map((e) => (typeof e?.c8 === "string" ? e.c8 : typeof e?.conversation_id === "string" ? e.conversation_id.slice(0, 8) : "")).filter(Boolean);
  const t = topicOfSuggestion(r);
  return [...new Set([...ids, ...((t && topics?.[t]?.examples) ?? [])])].slice(0, 3);
}

export type TopLine = { id8: string; score: number; line: string };
/** ④ 上位3つ（AIX の欠けの種類だけ・却下の候補と寄せた側は外す）＝はい／いいえで答えられる1行ずつ */
export function topGapLines(rows: ReadonlyArray<SuggestionRow>, topics: TopicCounts | null, now: number, exclude: ReadonlySet<string>, n = 3): TopLine[] {
  return rows.filter((r) => r.status === "pending" && groupOf(r) === "gap" && !exclude.has(r.id))
    .map((r) => ({ r, s: scoreOf(r, topics, now) }))
    .sort((a, b) => b.s - a.s).slice(0, n)
    .map(({ r, s }, i) => {
      const t = topicOfSuggestion(r), tc = t && topics ? topics[t] : undefined;
      const ex = examplesOf(r, topics);
      const title = String(r.suggested_title ?? "").replace(/（合う AIX が無い場面）$/, "").slice(0, 50);
      const facts = [`件数 ${Math.max(1, Number(r.evidence_count ?? 1) || 1)}`, ...(tc ? [`手打ち ${tc.manual}番`] : []), ...(tc?.brain ? [`ブレイン ${tc.brain}番${tc.strong ? "★" : ""}`] : []), ...(ex.length ? [`例 ${ex.join("・")}`] : [])];
      return { id8: r.id.slice(0, 8), score: Math.round(s * 10) / 10, line: `${"①②③④⑤"[i] ?? `${i + 1}.`} ${title} を作りますか？ はい／いいえ（${r.id.slice(0, 8)}・${facts.join("・")}）` };
    });
}

/** 件数の1行（ナレッジの磨き・ズレは上位3つに入れず数だけ） */
export function countsLine(rows: ReadonlyArray<SuggestionRow>, mergeN: number, dismissN: number): string {
  const p = rows.filter((r) => r.status === "pending");
  const c = (g: SuggestionGroup) => p.filter((r) => groupOf(r) === g).length;
  return `AI 提案タブ pending ${p.length}（AIX の欠け ${c("gap")}・ナレッジの磨き ${c("knowledge")}・ズレ ${c("alignment")}・その他 ${c("other")}）・寄せる重複 ${mergeN}・却下の候補 ${dismissN}`;
}
