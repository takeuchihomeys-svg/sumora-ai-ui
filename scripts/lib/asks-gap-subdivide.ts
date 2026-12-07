// scripts/lib/asks-gap-subdivide.ts — 頼み事の地図の「答え漏れ」「約束の抜け」を1件ずつ細分化する（作業員D・2026-12-01 夜・統括役の頼み・純関数・LLM/DB なし）
//   外れの見方（CLAUDE.md 絶対的な考え方）の3つ＋数え方で分ける。決まった計算の見立て（目で確かめる前提）:
//     数え方       … 答え・結果は届いている（後の AIX・画像・電話・お客様が先に進んだ／取り消した）＝地図の照らしが拾えていない
//     会話が止まった … 問い・約束の後にお客様の通が無い（失注・保留）＝漏れとは数えない（参考）
//     AIX の番を返信 … スタッフだけが知る結果（空き・費用の金額・審査・設備の確認）を、こちらが文だけで返した／約束だけで結果を送っていない
//     材料が届いていない … 確認の約束をしたが、その後のこちらの通に結果の材料が無い（管理会社の答え待ち・スタッフの手元にある事実が渡っていない）
//     読み違い      … 上のどれでもない（問いが別の話に流された・答えの言葉が問いに合っていない）
import { aixFitsAsk, type AskLeaf } from "./asks-map";
import type { AskTopic } from "../../app/lib/unanswered-asks";

export type GapCause = "数え方" | "会話が止まった" | "AIX の番を返信" | "材料が届いていない" | "読み違い";
export const DOMAIN_OF: Record<GapCause, string> = { 数え方: "D（地図の照らし）", 会話が止まった: "—（数えない）", "AIX の番を返信": "A（ブレイン・AIX）", 材料が届いていない: "L（仕組み）", 読み違い: "A（ブレイン）" };
/** スタッフだけが知る結果になりやすい種類（空き・募集・手続き・審査・物件の中身の確認） */
const STAFF_ONLY: ReadonlySet<AskTopic> = new Set<AskTopic>(["availability", "procedure", "property", "cost"]);
export type After = { ours: Array<{ at: string; text: string; isAix: boolean }>; aix: Array<{ at: string; aix_type: string }>; custAfter: number; customerMovedOn: boolean };
/** 1件の葉の元（純関数） */
export function causeOf(leaf: AskLeaf, a: After): GapCause {
  const first2 = a.ours.slice(0, 2);
  // 2026-12-02 未明: 後の AIX は、問いの種類に合う物だけ（表は asks-map の TOPIC_AIX・aixFitsAsk）
  if (a.aix.some((x) => aixFitsAsk(leaf.topic, leaf.sub, x.aix_type)) || first2.some((m) => !m.isAix && /\[画像\]|\[動画\]|\[通話/.test(m.text))) return "数え方"; // AIX の画像（物件の送付）は問いの答えではない（12/02 cd0503c7）
  if (a.custAfter === 0) return "会話が止まった";
  if (a.customerMovedOn) return "数え方";
  if (leaf.state === "lapsed") return STAFF_ONLY.has(leaf.topic) ? "AIX の番を返信" : "材料が届いていない";
  // 答え漏れ（stale）: スタッフだけが知る種類を文だけで返した＝AIX の番
  if (STAFF_ONLY.has(leaf.topic) && first2.every((m) => !m.isAix)) return "AIX の番を返信";
  return "読み違い";
}
/** 竹内さん（こちら）の実際の応じ方の短い印 */
export function responseOf(a: After): string {
  const f = a.ours[0];
  const first = !f ? "返していない" : f.isAix ? "AIX" : /\[画像\]|\[動画\]/.test(f.text) ? "画像" : /\[通話/.test(f.text) ? "電話" : "返信";
  const later = [...new Set(a.aix.map((x) => x.aix_type))].slice(0, 3);
  return `${first}${later.length ? `→後で AIX ${later.join("・")}` : ""}`;
}
export type GapItem = { conv: string; topic: AskTopic; state: string; cause: GapCause; response: string; why?: string };
/** 数え方に分けた訳（目で確かめる用）: 後の AIX／画像・電話／お客様が先に進んだ */
export function countingWhyOf(a: After, leaf?: AskLeaf): string | null {
  if (leaf ? a.aix.some((x) => aixFitsAsk(leaf.topic, leaf.sub, x.aix_type)) : a.aix.length) return "後の AIX";
  if (a.ours.slice(0, 2).some((m) => !m.isAix && /\[画像\]|\[動画\]|\[通話/.test(m.text))) return "画像・電話";
  if (a.custAfter > 0 && a.customerMovedOn) return "お客様が先に進んだ";
  return null;
}
export type GapPattern = { type: string; cause: GapCause; topic: AskTopic; n: number; convs: string[]; owner: string; response: string };
/** 同じ形（種類×状態×元）が min 件以上の物（純関数） */
export function patternsOf(items: readonly GapItem[], min = 3): GapPattern[] {
  const by = new Map<string, GapItem[]>();
  for (const x of items) { const k = `${x.topic}|${x.state}|${x.cause}`; by.set(k, [...(by.get(k) ?? []), x]); }
  return [...by].filter(([, xs]) => xs.length >= min).map(([k, xs]) => {
    const [topic, state, cause] = k.split("|") as [AskTopic, string, GapCause];
    const rc = new Map<string, number>(); for (const x of xs) rc.set(x.response, (rc.get(x.response) ?? 0) + 1);
    return { type: `${topic}の${state === "lapsed" ? "約束の抜け" : "答え漏れ"}`, cause, topic, n: xs.length, convs: [...new Set(xs.map((x) => x.conv))].slice(0, 5), owner: DOMAIN_OF[cause], response: [...rc].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([r, n]) => `${r} ${n}`).join("・") };
  }).sort((a, b) => b.n - a.n);
}

/** gap-intake に入れる穴（純関数・12/01 夜 統括役の決め）: 元が material・aix_turn_as_reply・misread の物だけ。counting（数え方）は D が自分の地図で直す分＝入れない */
export function asksGapsForIntake<T extends { cause: string }>(gaps: readonly T[]): T[] {
  return gaps.filter((g) => g.cause === "material" || g.cause === "aix_turn_as_reply" || g.cause === "misread");
}
