// scripts/lib/exam-judge-screening-net.ts — 試験の判定の出口（brain-exam.ts の deepseekJson＝DeepSeek への直の fetch）の審査の事情の網（純関数・LLM なし・DB なし）
//
// 2026-12-27 作業員W2（台帳 #1931・統括役 12/27 13:50）:
//   「brain-exam.ts の deepseekJson は DeepSeek への直の fetch です。llm-alt-provider の網（本文に審査の事情があれば別クラウドに出さない）を通りません」
//   「deepseekJson の頭で user の文を stripScreeningStaticTexts → screeningSensitiveSignal に当てる。当たれば fetch せず null を返す。
//    judgeCost に数え（例: screeningSkip）、1行出す。出すのは種類だけで、語や本文は出さない。止める名前を1つ付ける（例: EXAM_JUDGE_SCREENING_NET・既定 on・off で今まで通り）」
//   竹内さんの決め（11/25・11/27「審査の事情に当たる番は OpenAI・DeepSeek には出さない」・memory/test_protocol_brain.md）を、判定の口にも当てる。
//   ・見るのは user の文だけ（system は採点の決まりの文＝網にかけない・llm-alt-provider の網と同じ）
//   ・決まりの文（stripScreeningStaticTexts が除く物＝コードの定数の文）だけでは止めない。網の語（RULES）は緩めない（app/lib/screening-sensitive.ts のまま）
//   ・当たった時の null は、今までの「判定の失敗」と同じ扱い（その問題の依頼・言ってはいけない事の判定が付かない）。数は judgeCost.screeningSkip と種類ごと
//   ・較正の組（scripts/judge-calibration.ts・brain-exam --judge-calib）は、判定の前に 場面・答案の文・正解の文 を別々に当て、当たった組を外して数を出す（calibNetHitsOf）。
//     判定の口の網はその後ろの最後の守り（並びをまたいで当たる等・外した数に「判定の口」として出す）
//   ・判定の答案（planOf）にだけ出る、こちらのコードの札も除く（JUDGE_CODE_LABELS・下の訳）。足し分の表（SCREENING_STATIC_TEXTS_EXTRA）は判定の網では
//     いつも当てる（脚の env の =off で判定の物差しが脚ごとに変わらないように＝off と on の脚を同じ網で採点する）
// テスト: npx tsx scripts/lib/__tests__/exam-judge-screening-net.test.ts
import { screeningSensitiveSignal, type ScreeningSensitiveCategory } from "../../app/lib/screening-sensitive";
import { stripScreeningStaticTexts } from "../../app/lib/screening-static-texts";
import { stripScreeningStaticExtra } from "../../app/lib/screening-static-texts-extra";
import { CUSTOMER_MEMO_HEAD } from "../../app/lib/customer-memo";

type Env = Record<string, string | undefined>;

/**
 * 判定の答案（planOf の統括の指示書 conductor_brief）にだけ出る、こちらのコードの札（お客様の値・会話の文を含まない）。
 *   2026-12-27 作業員W2: 網をそのまま当てると、12/01〜12/27 の段の判定の答案 1,258行のうち 1,188行（94%）が「出所」（＝出どころ）で
 *   前科の語に当たり、ほぼ全部の判定が止まる所だった（exam-night の results で数えた・語は数えるだけで写していない）。当たった札は2つの出どころだけ:
 *   ・extra.materials[].g／k（2,042回）: お客様のメモの見出し（app/lib/customer-memo.ts CUSTOMER_MEMO_HEAD の【】を外した形）
 *   ・doubts[].why（287回）: app/lib/conductor-doubt.ts briefDoubts の札3つ（確かめる約束にした問いに出所あり（会話）・問いN件とも答えの出所あり・出所の無い答え N件）
 *   形は一字どおり（見出しは定数から作る・札は数と出所の名前の所だけ空ける）＝お客様の文（「出所しました」等）は消えない。網の語（RULES）は緩めない
 */
const MEMO_LABEL = CUSTOMER_MEMO_HEAD.replace(/^【/, "").replace(/】$/, "");
export const JUDGE_CODE_LABELS: readonly RegExp[] = [
  new RegExp(MEMO_LABEL.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g"),
  /確かめる約束にした問いに出所あり（[^（）\n"]{0,10}）/g,
  /問い\d+件とも答えの出所あり/g,
  /出所の無い答え \d+件/g,
];
/** 判定の網に当てる前に、決まりの文（今の表・足し分の表）と判定の答案の札を除く */
export function stripJudgeStaticTexts(text: string): string {
  let t = stripScreeningStaticExtra(stripScreeningStaticTexts(String(text ?? "")), true);
  for (const re of JUDGE_CODE_LABELS) t = t.replace(re, " ");
  return t;
}

/** 止める名前（既定 on・off で今まで通り＝網なしで送る） */
export const JUDGE_SCREENING_NET_SWITCH = "EXAM_JUDGE_SCREENING_NET";
export function judgeScreeningNetOn(env: Env = typeof process !== "undefined" ? process.env : {}): boolean {
  return (env.EXAM_JUDGE_SCREENING_NET ?? "").trim().toLowerCase() !== "off";
}

/** 文が審査の事情に当たれば種類（語と本文は返さない）。決まりの文を除いてから見る。網が off なら null */
export function judgeScreeningKind(text: string | null | undefined, env: Env = typeof process !== "undefined" ? process.env : {}): ScreeningSensitiveCategory | null {
  if (!judgeScreeningNetOn(env)) return null;
  const hit = screeningSensitiveSignal(stripJudgeStaticTexts(String(text ?? "")));
  return hit ? hit.category : null;
}

/** 判定の費用の数え（brain-exam.ts の judgeCost）に足す欄 */
export type JudgeScreeningCount = { screeningSkip: number; screeningKinds: Record<string, number> };

/**
 * deepseekJson の頭で呼ぶ: user の文が当たれば数えて true（呼ぶ側は fetch も判定の控えの読みもせず null を返す）。当たらなければ何も数えず false
 */
export function judgeScreeningSkip(user: string, cost: JudgeScreeningCount, env: Env = typeof process !== "undefined" ? process.env : {}): boolean {
  const kind = judgeScreeningKind(user, env);
  if (!kind) return false;
  cost.screeningSkip++;
  cost.screeningKinds[kind] = (cost.screeningKinds[kind] ?? 0) + 1;
  return true;
}

/** 報告の1行に足す断片（回数と種類だけ・語と本文は出さない）。当たりが無ければ空 */
export function judgeScreeningNote(cost: JudgeScreeningCount): string {
  if (!cost.screeningSkip) return "";
  const kinds = Object.entries(cost.screeningKinds).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([k, n]) => `${k} ${n}`).join("・");
  return `・審査の事情の網で判定を送らなかった ${cost.screeningSkip}回（${kinds}・${JUDGE_SCREENING_NET_SWITCH}）`;
}

/** 正解の文（依頼の問いと要点・言ってはいけない事）を1つの文に（判定の user の文に入る物と同じ中身） */
export function criteriaTextOf(p: { asks?: ReadonlyArray<{ q?: string | null; point?: string | null }> | null; ng?: ReadonlyArray<string | null> | null }): string {
  const a = (p.asks ?? []).map((x) => `${String(x?.q ?? "")}\n${String(x?.point ?? "")}`);
  const g = (p.ng ?? []).map((x) => String(x ?? ""));
  return [...a, ...g].join("\n");
}

export type CalibNetPart = "scene" | "text" | "criteria";
export const CALIB_NET_PART_JA: Record<CalibNetPart, string> = { scene: "場面", text: "答案の文", criteria: "正解の文" };
/**
 * 較正の組の1件を、判定に渡す3つの部分ごとに網に当てる（当たった部分を全部返す・語は返さない）。空＝送ってよい。
 *   場面＝試験の判定が見る場面の文（examContextText・maskProblemScreening の後）・答案の文＝較正の文・正解の文＝criteriaTextOf
 */
export function calibNetHitsOf(parts: { scene: string; text: string; criteria: string }, env: Env = typeof process !== "undefined" ? process.env : {}): Array<{ part: CalibNetPart; kind: ScreeningSensitiveCategory }> {
  const out: Array<{ part: CalibNetPart; kind: ScreeningSensitiveCategory }> = [];
  for (const part of ["scene", "text", "criteria"] as const) {
    const kind = judgeScreeningKind(parts[part], env);
    if (kind) out.push({ part, kind });
  }
  return out;
}
