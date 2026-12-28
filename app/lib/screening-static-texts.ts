// app/lib/screening-static-texts.ts — 審査の事情の網（screeningSensitiveSignal）にかけない決まりの文（静的な文＝お客様の値を含まない）
// 2026-11-26 作業員L（統括役の急ぎ・今夜の DeepSeek の試験6本が全部「比べられない」）:
//   llm-alt-provider は messages の本文を網にかける（system は値だけの網）。ブレインの答えの形の説明（欄の決まりの文）は messages に入るので、
//   その中の語（「出所」＝出どころ・「夜職」等の例の言葉）で brain_full が止まっていた。決まりの文は system と同じ扱いにして、網にかける前に消す。
//   ここに足すのは、コードの中の定数の文（お客様の値・会話の文を含まない物）だけ。網そのもの（RULES）は緩めない。
import { NOW_VS_LATER_FIELD } from "./brain-now-later";
import { ASK_PARTS_FIELD } from "./ask-parts";
import { TURN_READ_BRAIN_FIELD } from "./turn-read";
import { CUSTOMER_MEMO_HEAD } from "./customer-memo";
import { ASKS_FACTS_HEAD } from "./compose-asks-facts";
import { stripScreeningStaticExtra } from "./screening-static-texts-extra";
import { screeningSensitiveSignal } from "./screening-sensitive";

// 2026-11-27 作業員L（今夜の煙の1問 q472・統括役の急ぎ）: お客様のメモの見出し・書き手の使う事実の見出し（どちらも「出所つき」）を足した
export const SCREENING_STATIC_TEXTS: readonly string[] = [NOW_VS_LATER_FIELD, ASK_PARTS_FIELD, TURN_READ_BRAIN_FIELD, CUSTOMER_MEMO_HEAD, ASKS_FACTS_HEAD].filter((s) => typeof s === "string" && s.length >= 20);

/** 網にかける前に、決まりの文をそのまま取り除く（一字でも違えば残る＝お客様の文は消えない） */
export function stripScreeningStaticTexts(text: string): string {
  let t = String(text ?? "");
  for (const s of SCREENING_STATIC_TEXTS) if (t.includes(s)) t = t.split(s).join(" ");
  // 2026-12-10 作業員C: 足し分（SCREENING_STATIC_TEXTS_EXTRA・既定 off・試験で on）
  return stripScreeningStaticExtra(t);
}

/** 2026-12-28 作業員W1（台帳 #1972・統括役 12/28「作る側で網に当たるお手本は選ばない」）: 作る所（学んだ表のお手本 等）で「この材料が呼び出しで網に当たるか」を見る口。
 *  こちらの決まった文（今の表＋足し分。足し分は試験で効く形＝on で外す）を外した後の網＝お客様の事情・他の会話の事情だけが残って当たる。答えは変えない（読むだけ） */
export function screeningSignalOfMaterial(text: string): ReturnType<typeof screeningSensitiveSignal> {
  let t = String(text ?? "");
  for (const s of SCREENING_STATIC_TEXTS) if (t.includes(s)) t = t.split(s).join(" ");
  return screeningSensitiveSignal(stripScreeningStaticExtra(t, true));
}
