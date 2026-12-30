// app/lib/owner-questions.ts — 竹内さんへの質問の台帳（owner_questions）の形と並べ方（純関数・DB も LLM も持たない）
//
// 2026-10-22 竹内さんの決定（設計知見 395e0064）: 確認事項は全部まとめて聞く。台帳の行は
//   kind=question（普通の質問・推奨の答えを1つ添える）／gold（この場面の正解はどれ？・試験の問題 id か見張りの番 id）／
//   judge_check（AI の判定 line_watch_turns.verdict と竹内さんの判断の比べ）。
//   答えたら scripts/owner-questions.ts --answer が状態を answered にして設計知見（P1・札 竹内さんの決定）を作る。
// 2026-12-25 作業員W1（#1700・KB 8b4e8c53）: 制約 owner_questions_kind_chk と同じ3つ（正本は app/api/migrate-schema/route.ts の CHECK・試験 conductor-reflection.test が突き合わせる）。
//   週の振り返りが kind='conductor_reflection' で書き、11/09〜12/21 の7回とも制約で落ちていた（問い 16行が届かず・route は ok のまま）。書く側はこの型で kind を縛る
export const OWNER_QUESTION_KINDS = ["question", "gold", "judge_check"] as const;
export type OwnerQuestionKind = (typeof OWNER_QUESTION_KINDS)[number];
export type OwnerQuestionStatus = "open" | "answered" | "obsolete";
export type OwnerQuestion = {
  id: string; kind: OwnerQuestionKind; topic: string; question: string; options: unknown; recommended: string | null; why: string | null;
  source_kind: string | null; source_ref: string | null; status: OwnerQuestionStatus; answer: string | null; answered_at: string | null;
  kb_id: string | null; priority: number; created_at: string; dedupe_key?: string | null;
  ref_exam_qid?: string | null; ref_watch_turn_id?: number | null; ai_verdict?: string | null; owner_verdict?: string | null;
};

/** 話題の並び（先に出す物から）。無い話題は後ろに名前順 */
export const TOPIC_ORDER = ["統括の判断", "用意してもらう物", "ブレインの判断", "やることリスト", "申込歴・2番手", "試験・見張り", "費用", "管理ツール連携", "その他"];

export function optionsOf(q: Pick<OwnerQuestion, "options">): string[] {
  return Array.isArray(q.options) ? (q.options as unknown[]).map((o) => String(o)).filter(Boolean) : [];
}

/** 未回答の普通の質問を話題ごとに（優先度→作った順）並べる */
export function groupOpenQuestions(rows: ReadonlyArray<OwnerQuestion>): Array<{ topic: string; items: OwnerQuestion[] }> {
  const open = rows.filter((r) => r.status === "open" && r.kind === "question");
  const m = new Map<string, OwnerQuestion[]>();
  for (const r of open) m.set(r.topic, [...(m.get(r.topic) ?? []), r]);
  const rank = (t: string) => { const i = TOPIC_ORDER.indexOf(t); return i < 0 ? TOPIC_ORDER.length : i; };
  return [...m.entries()]
    .sort((a, b) => rank(a[0]) - rank(b[0]) || a[0].localeCompare(b[0], "ja"))
    .map(([topic, items]) => ({ topic, items: [...items].sort((a, b) => a.priority - b.priority || a.created_at.localeCompare(b.created_at)) }));
}

/** 竹内さんに見せる文（番号つき・推奨つき）。gold・judge_check は数だけ */
export function renderOpenQuestions(rows: ReadonlyArray<OwnerQuestion>): string {
  const groups = groupOpenQuestions(rows);
  const lines: string[] = [];
  let n = 0;
  for (const g of groups) {
    lines.push(`■ ${g.topic}`);
    for (const q of g.items) {
      n++;
      lines.push(`${n}. ${q.question}`);
      const opts = optionsOf(q);
      if (opts.length) lines.push(`   選択: ${opts.join(" ／ ")}`);
      if (q.recommended) lines.push(`   → オススメ: ${q.recommended}${q.why ? `（${q.why}）` : ""}`);
      lines.push(`   [id ${q.id.slice(0, 8)}]`);
    }
    lines.push("");
  }
  if (!n) lines.push("未回答の質問はありません。");
  const gold = rows.filter((r) => r.status === "open" && r.kind === "gold").length;
  const judge = rows.filter((r) => r.status === "open" && r.kind === "judge_check").length;
  lines.push(`ほかに: 正解を決めてもらう番（gold）${gold}件・AI の判定の比べ（judge_check）${judge}件が用意できています（scripts/owner-questions.ts --gold / --judge で一覧）。`);
  return lines.join("\n");
}

/** --answer で作る設計知見の行（category architecture・P1・札 竹内さんの決定） */
export function kbRowForAnswer(q: Pick<OwnerQuestion, "id" | "topic" | "question" | "recommended" | "why" | "source_ref" | "kind">, answer: string, todayIso: string): Record<string, unknown> {
  const t = Date.parse(todayIso);
  const day = Number.isFinite(t) ? new Date(t + 9 * 3_600_000).toISOString().slice(0, 10) : todayIso.slice(0, 10); // 日本の日付（日本の朝9時前は UTC では前の日になるため）
  const shortQ = q.question.replace(/\s+/g, " ").slice(0, 70);
  return {
    title: `【決定】${shortQ} → ${answer.replace(/\s+/g, " ").slice(0, 60)}`,
    category: "architecture",
    insight: `竹内さん ${day} の答え（質問の台帳 owner_questions ${q.id.slice(0, 8)}・話題「${q.topic}」）。問い: ${q.question} 答え: ${answer}`,
    rationale: q.why ? `質問の時の推奨: ${q.recommended ?? "なし"}（${q.why}）` : `質問の時の推奨: ${q.recommended ?? "なし"}`,
    context: q.source_ref ? `出どころ: ${q.source_ref}` : null,
    applied_to: "sumora-ai-ui（ブレイン・設計知見）",
    tags: ["竹内さんの決定", "質問の台帳", q.topic],
    priority: 1,
  };
}

/** 2026-12-31 統括役（流れの点検 decision_floating・始めの表示「竹内さんの決めで台帳の行が無い物」・KB 5b0ed51c）:
 *  --answer は答えの設計知見（P1）を作るが、台帳の kb_ids には結ばなかった。12/30 19時台の答え6本は出どころの台帳の行（#2003・#2092 等）の
 *  next_step に答えの1行が有るのに、kb_ids が空のため「台帳の行が無い決め」に出た（点検は kb_ids の頭8字だけで照らす）。
 *  出どころの字（source_ref）から台帳の行の番号の候補を順に出す: 「台帳 #N」「work_items #N」の印つきが先・次に印の無い #N（語に続く # は外す）。
 *  番の番号（例「realmiss q777 #21697」）も候補に出るので、本当に台帳にあって dropped でない行かは呼ぶ側が DB で確かめ、最初の1行だけに結ぶ */
export function ledgerIdsOfSourceRef(ref: string | null | undefined): number[] {
  const s = String(ref ?? "");
  const out: number[] = [];
  const push = (v: string) => { const n = Number(v); if (Number.isInteger(n) && n > 0 && !out.includes(n)) out.push(n); };
  for (const m of s.matchAll(/(?:台帳|work_items)\s*#\s*(\d{1,6})(?!\d)/g)) push(m[1]);
  for (const m of s.matchAll(/(?:^|[^\w#])#(\d{1,6})(?!\d)/g)) push(m[1]);
  return out;
}

/** 台帳の kb_ids に設計知見の id（頭8字）を足す（もう有れば元のまま・点検と同じく頭8字で照らす・8字に満たない id は足さない） */
export function withKbId(kbIds: ReadonlyArray<string> | null | undefined, kbId: string): string[] {
  const id8 = String(kbId ?? "").trim().slice(0, 8).toLowerCase();
  const cur = (kbIds ?? []).map((k) => String(k));
  if (!/^[0-9a-f]{8}$/.test(id8) || cur.some((k) => k.trim().slice(0, 8).toLowerCase() === id8)) return cur;
  return [...cur, id8];
}

/** 見張りの番の AI の判定（same/partial/different）の日本語 */
export const VERDICT_JA: Record<string, string> = { same: "同じ", partial: "一部同じ", different: "違う" };
