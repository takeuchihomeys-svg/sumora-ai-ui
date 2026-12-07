// app/lib/example-name-mask.ts — AIX のプロンプトに見せる手本（ai_reply_examples の過去の実送信・お客様の発言）から、他のお客様の名前・連絡先を伏せる（入口）
//
// 2026-12-03 作業員A（D の見つけ・統括役「おかしな文を1通見つけた時の手順で追う」）:
//   YUMA の場面1を Claude で回した AIX【物件ピックアップした】の JSON の挨拶に、別のお客様の名前が入った（送っていない）。
//   出所: /api/aix/action の「スモラの実際の物件送付メッセージ例」は、星の付いた手本の新しい順 5件を、どのお客様の番にもそのまま載せている
//   （会話を選ばない・名前を伏せていない）。12/03 朝の時点で その5件すべてに実のお客様の名前（「〇〇さん」）があり、1件は場面の元の会話（cr001）の物だった。
//   10/08 に伏せたのは当時の手本だけで、その後に星を付けた手本は伏せていない。同じ形（他人の手本を伏せずに載せる）が内覧・申込の手本にもある。
// 直し: 手本の本文とお客様の発言を、載せる前に pii-mask.maskPII で伏せる（名前の敬称・電話・メール・郵便番号・申込の値。日付は手本の形なので残す）。
//   入口（見せる物）なので厳しくてよい。スイッチ AIX_EXAMPLE_NAME_MASK（既定 off・個人の情報の守りなので試験なしで on にしてよい案を統括役へ）。
import { maskPII } from "./pii-mask";
import { stagedOn, STAGE_OFF } from "./switch-stage";

type Env = Record<string, string | undefined>;
export const aixExampleNameMaskOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOn("AIX_EXAMPLE_NAME_MASK", env, STAGE_OFF);

/** 手本の1件を伏せる（off の時はそのまま） */
export function maskExampleForPrompt(text: string | null | undefined, env?: Env): string {
  const t = String(text ?? "");
  if (!t || !aixExampleNameMaskOn(env)) return t;
  return maskPII(t, [], { keepDates: true });
}
