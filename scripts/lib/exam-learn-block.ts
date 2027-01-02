// scripts/lib/exam-learn-block.ts — 試験の結果に「外れから学ぶ」を必ず出す（台帳 #2283 の子・KB 599027c6・純関数・LLM 0・DB 0）
//
// 2027-01-02 作業員W1（統括役の頼み2・竹内さん 01/02 10時台「これちゃんとさ、外れから学んで改善していくっていう、根本的に見つけて改善するっていうところさ、
//   これ絶対事項として、もう絶対やらなあかへんから、試験とかでもさ、絶対やらなあかんこと絶対読むようにせえへんと、忘れてまうから、ちゃんとそういったところをちゃんとやってね。」）:
//   試験の結果を読む人（統括役・作業員）が✕を見た時に、根本の原因の手を必ず読むようにする。brain-exam の要約の「## 問題ごと」の後に1塊。
//   中身: ✕の問題の id（頭8字だけ・個人の情報は出さない）・この回の✕を外れの層で分けた数（答案に残っている物だけで決まった計算＝scripts/lib/miss-layer-exam と同じ印）・
//   次の手の5行。✕が0の回は1行だけ。表の行と木（駅・木の層）は読まない（DB 0）＝その層は晩の audit-miss-layer --exam-table の試験の組（miss_layer:exam:*）で。
//   係（exam-conductor）の知らせの行も、失敗ありの時は同じ KB の手を1語足す（examLearnNotifyTail）。
import { missLayerTally, missBreakJaOf, MISS_LAYER_JA, MISS_LAYER_ORDER, type MissLayerMark } from "../../app/lib/miss-layer";
import { examMissLayerOf, type ExamMissRow, type ExamSpecLite } from "./miss-layer-exam";

export const EXAM_LEARN_KB = "599027c6";
export const EXAM_LEARN_HEAD = `## 外れから学ぶ（絶対・KB ${EXAM_LEARN_KB}）`;
/** ✕の id を並べる上限（多い回は先頭だけ・ほか N） */
export const EXAM_LEARN_IDS_MAX = 20;
/** 次の手（この順で・飛ばさない）。①〜⑤は KB 599027c6 の手 */
export const EXAM_LEARN_STEPS: readonly string[] = [
  "① 層を数える: 上の層と、晩の audit-miss-layer の試験の組（quality_daily miss_layer:exam:*・木と駅は表の行を読む晩だけ）",
  "② 多い型を台帳の行と持ち主に: work-items.ts --add --title=\"外れの層: <層>・<切れ目>…\"（行の無い型を残さない）",
  "③ 直す: 根本の3つ（決めたのに届いていない／材料が届いていない／古い決まりが判断を上書き）のどれかを先に当てる",
  "④ 本物の外れの番で off/on: 同じ問題で比べ、悪くなった 0 を確かめる",
  "⑤ on の関所 #2253 → 段上げ → 本番の一致（reply_match_28d）で数える",
];

export type LearnProblem = { id: string; pass: boolean; rows: readonly ExamMissRow[] };
export type LearnSpec = ExamSpecLite;
export type LearnMarks = { fails: string[]; marks: MissLayerMark[]; unread: number };

const id8 = (id: string) => String(id ?? "").slice(0, 8);

/** ✕の問題ごとに外れの層を付ける（純関数）。答案は最後の不合格の回（無ければ最後の回）。付けられない（誤り・答案なし・合否なし）は unread */
export function examLearnMarksOf(ps: readonly LearnProblem[], specOf: (id: string) => ExamSpecLite | null): LearnMarks {
  const fails: string[] = [], marks: MissLayerMark[] = [];
  let unread = 0;
  for (const p of ps) {
    if (p.pass) continue;
    fails.push(p.id);
    const r = [...p.rows].reverse().find((x) => x.score?.pass === false) ?? p.rows[p.rows.length - 1];
    const m = r ? examMissLayerOf(r, specOf(p.id)) : null;
    if (m && !m.ok) marks.push(m); else unread++;
  }
  return { fails, marks, unread };
}

/** 塊の行（純関数）。✕0は1行。値は問題の id の頭8字と層・切れ目の名前と数だけ（答案の文・お客様の言葉は入れない） */
export function examLearnLines(x: LearnMarks): string[] {
  if (!x.fails.length) return [`${EXAM_LEARN_HEAD}: ✕ 0（この回に学ぶ外れは無し）`];
  const ids = x.fails.slice(0, EXAM_LEARN_IDS_MAX).map(id8).join(" ");
  const more = x.fails.length > EXAM_LEARN_IDS_MAX ? ` ほか${x.fails.length - EXAM_LEARN_IDS_MAX}` : "";
  const L = [EXAM_LEARN_HEAD, `  ✕ ${x.fails.length}問: ${ids}${more}`];
  if (!x.marks.length) {
    L.push(`  層: この回の答案では読めない（${x.unread}問）＝層は audit-miss-layer の試験の組で`);
  } else {
    const t = missLayerTally(x.marks);
    const by = MISS_LAYER_ORDER.filter((l) => (t.byLayer[l] ?? 0) > 0).map((l) => `${MISS_LAYER_JA[l]} ${t.byLayer[l]}`).join("・");
    const top = t.breaks[0];
    L.push(`  層（この回の✕・決まった計算・LLM 0）: ${by}${x.unread ? `・読めない ${x.unread}` : ""}${top ? `／一番多い切れ目 ${MISS_LAYER_JA[top.layer]}・${missBreakJaOf(top.brk)} ${top.n}問` : ""}`);
    L.push(`    （木・駅の表の行はこの要約では読まない＝その層は晩の audit-miss-layer --exam-table の試験の組で）`);
  }
  L.push("  次の手（この順で・飛ばさない）:", ...EXAM_LEARN_STEPS.map((s) => `    ${s}`));
  return L;
}

/** 係の知らせの行の終わり（純関数）: 失敗ありの時だけ KB の手を1語 */
export function examLearnNotifyTail(status: string): string {
  return /失敗あり/.test(String(status ?? "")) ? `・✕の根は KB ${EXAM_LEARN_KB} の手で` : "";
}
