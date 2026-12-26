// scripts/lib/thought-score.ts — 第2の竹内の考えを試験の off/on の効き目で採点し、「確か」の物を決める（純関数・DB/LLM なし・まだどこにもつないでいない）
//
// 2026-12-26 作業員W1（台帳 #1832 ②・統括役「考えの試験で採点し、確かな物だけを渡す案を作る」・KB 150fa259「効き目は…試験の off/on と本番の影の比べで測る」）:
//   ① 形: 分かれ道（渡った考え1つずつ: その考えの行がある問題か → on の合否 ／ 行の無い問題か → off と on の合否）。
//   ② 前提: 問題の正解は、考えが根拠に持つのと同じ竹内さんの決めから作っている（scripts/lib/thought-problem-seeds.ts planExamThoughtRows）
//      ＝「考えが正解と合うか」で数えると作りから当たる（循環）。だから考えを渡した on の合否で数え、渡さない off と比べて当てすぎを見る。
//      on は「考えが渡った」問題×回だけ（渡らなかった回は数えない）。off と on は同じ問題×回（rep）で組む（無ければその問題の off の1つ目）。
//   ③ 入れ物: takeuchi_thoughts の今ある列（DDL なし）: hit_n＝当たり（行のある問題で on が合格）・miss_n＝外れ（行のある問題で on が不合格）・
//      outside_n＝当てすぎ（行の無い問題で off は合格・on は不合格）・last_scored_at。害の無い「行の無い問題に渡った」回は数だけ返す（列に書かない）。
//      確か＝当たり＋外れ 5 以上・当たり 70% 以上・当てすぎ 0（ai_reply_knowledge の仮説の線「5回以上・正解率70%以上」と同じ）。
//      status の confirmed（confirmed_by）は竹内さん／統括役だけが付ける＝ここでは書かない（統括役の決め 12/26「「確か」は数から毎回決める。status の confirmed は竹内さんか統括役だけが付ける」）
//   2026-12-26 統括役の決め: 近さで考えを選ぶ道（thought-rank・429bfbc76）は使わない＝外した（当てはめの下見: 結んだ考えが z の上位2つに来たのは 8/57）。
//      渡し方は「確かな物の短い一覧を毎回渡す・採点は1本ずつ」
//   ④ 言い直し: 「考えを渡した時に、その考えの問題で竹内さんと同じになったか、関係の無い問題で悪くしていないかを数え、5回以上で7割当たり・悪くした事0の考えだけ確かとする」。
// テスト: scripts/lib/__tests__/thought-score.test.ts

export type ExamRunRow = { problemId: string; rep?: number | null; pass: boolean; thoughts?: ReadonlyArray<string> | null };
export type ThoughtScore = { id: string; shown: number; hit: number; miss: number; harm: number; neutral: number; gain: number; noOff: number };

export const THOUGHT_SURE_MIN_N = 5;
export const THOUGHT_SURE_MIN_RATE = 0.7;

const keyOf = (r: Pick<ExamRunRow, "problemId" | "rep">) => `${r.problemId}#${r.rep ?? 1}`;

/**
 * on（考えを渡した回）と off（渡さない回）と、考え⇔問題の行（problemId → 考えの id）から考えごとに数える。
 *   hit/miss: 行のある問題に渡った回の on の合否／harm: 行の無い問題で off 合格・on 不合格／neutral: 行の無い問題でそれ以外／
 *   gain: 当たりのうち off が不合格だった回（考えで直った回）／noOff: 行の無い問題で off が無い回（当てすぎを決められない＝harm にも neutral にもしない）
 */
export function scoreThoughts(on: ReadonlyArray<ExamRunRow>, off: ReadonlyArray<ExamRunRow>, links: ReadonlyMap<string, ReadonlySet<string>>): ThoughtScore[] {
  const offBy = new Map<string, boolean>(), offFirst = new Map<string, boolean>();
  for (const r of off) {
    if (!r?.problemId) continue;
    if (!offBy.has(keyOf(r))) offBy.set(keyOf(r), !!r.pass);
    if (!offFirst.has(r.problemId)) offFirst.set(r.problemId, !!r.pass);
  }
  const s = new Map<string, ThoughtScore>();
  const get = (id: string) => { let x = s.get(id); if (!x) { x = { id, shown: 0, hit: 0, miss: 0, harm: 0, neutral: 0, gain: 0, noOff: 0 }; s.set(id, x); } return x; };
  const seen = new Set<string>();
  for (const r of on) {
    if (!r?.problemId) continue;
    const k = keyOf(r);
    if (seen.has(k)) continue; // 同じ問題×回を二重に数えない
    seen.add(k);
    const ids = [...new Set((r.thoughts ?? []).map((x) => String(x ?? "").trim()).filter(Boolean))];
    if (!ids.length) continue;
    const offPass = offBy.has(k) ? offBy.get(k)! : offFirst.get(r.problemId);
    const linked = links.get(r.problemId);
    for (const id of ids) {
      const x = get(id);
      x.shown++;
      if (linked?.has(id)) {
        if (r.pass) { x.hit++; if (offPass === false) x.gain++; } else x.miss++;
      } else if (offPass === undefined) x.noOff++;
      else if (offPass && !r.pass) x.harm++;
      else x.neutral++;
    }
  }
  return [...s.values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** 確か＝当たり＋外れが 5 以上・当たりが 70% 以上・当てすぎ 0 */
export function thoughtSure(x: Pick<ThoughtScore, "hit" | "miss" | "harm">, minN = THOUGHT_SURE_MIN_N, minRate = THOUGHT_SURE_MIN_RATE): boolean {
  const n = x.hit + x.miss;
  return n >= minN && x.hit / n >= minRate && x.harm === 0;
}

/** 表 takeuchi_thoughts の今ある列へ書く値（hit_n・miss_n・outside_n＝当てすぎ）。数えていない考えは返さない */
export function thoughtScoreColumns(scores: ReadonlyArray<ThoughtScore>): Array<{ id: string; hit_n: number; miss_n: number; outside_n: number; sure: boolean }> {
  return scores.filter((x) => x.shown > 0).map((x) => ({ id: x.id, hit_n: x.hit, miss_n: x.miss, outside_n: x.harm, sure: thoughtSure(x) }));
}
