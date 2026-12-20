// app/lib/sent-scope-equipment-question.ts（純関数・DB/ネットに触れない）
// 2026-12-08 作業員L2（竹内さん 12/08 20:30・KB 379f3ca0）: 「送った物件の中の設備の有無」を聞かれた番を拾う（判断の入口の決定論）。
//   実物（会話の頭8字 3bc32fb5・18:40）「ピックアップされてるとこから温水洗浄便座付きの部屋ありますか？」に、ブレインが
//   condition_change_type=equip_add（条件に設備を足す）と読み、書き手が「温水洗浄便座付きのご条件で…新たにピックアップ」と書いた。
//   送った範囲の語（ピックアップされてる・送ってもらった・この中 等）＋設備の語＋問いの形＋送った物件の記録が1件以上、の4つが揃う時だけ当てる。
//   これは入口（判断）の網＝厳しめで良い（出口ではない）。使うのはスイッチ SENT_SCOPE_EQUIPMENT_AIX（既定 off）の時だけ。
import { equipmentFromQuestion, SENT_EQUIPMENT_CHECK_PATTERN } from "./aix-sent-equipment";
import { stagedOn, STAGE_OFF } from "./switch-stage";
import { SENT_SCOPE_RE } from "./brain-cond-object-guard"; // 送った範囲の語は1か所（brain-cond-object-guard が元）

/** 問いの形 */
const QUESTION_RE = /[？?]|ありますか|あります？|ございますか|ある(?:お?部屋|物件|とこ|ところ)は|どれ|どの(?:お?部屋|物件)|付いて(?:い|る)/;
/** 条件を変えて探し直して、の言い方（送った範囲の問いではない）は外す */
const NEW_SEARCH_RE = /(?:新しく|新たに|改めて|他にも|ほかにも|別で|追加で)(?:探|ピックアップ|送って)|で(?:探して|ピックアップして)(?:ほしい|欲しい|下さい|ください)|条件(?:に|を)(?:追加|足)/;

export type SentScopeEquipmentQuestion = { equipment: string; scope: string };

export function sentScopeEquipmentQuestion(text: string | null | undefined, opts: { sentCount: number }): SentScopeEquipmentQuestion | null {
  const t = String(text ?? "").normalize("NFKC");
  if (!t.trim() || opts.sentCount < 1) return null;
  const scope = SENT_SCOPE_RE.exec(t);
  if (!scope) return null;
  if (!QUESTION_RE.test(t)) return null;
  if (NEW_SEARCH_RE.test(t)) return null;
  const equipment = equipmentFromQuestion(t);
  if (!equipment) return null;
  return { equipment, scope: scope[0] };
}

// ═════════════════════════════════════════════════════════════════════════════
// ブレインへの材料（スイッチ SENT_SCOPE_EQUIPMENT_AIX・段階で読む・既定 off）
//   実物の外れ（3bc32fb5）の原因: ①材料が届いていない — 既存の設備の質問の読み（equipment-question.detectEquipmentQuestion）は
//   「ピックアップ」の語で質問から外す（探す条件の文と読む）＝送った物件の資料の答えが届かなかった
//   ②場面の読み違い — 「送った物件の中の」が落ち、条件に設備を足す（equip_add）と読んだ ③合う AIX が無かった（12/08 に「設備について」を作った）。
//   brain-core の大きな関数には分かれ道を足さない（TS2563 の余白）。分かれ道は全部ここ・brain-core は式の中で呼ぶだけ。
//   off の時は空（プロンプトも印も1文字も変わらない）。決めるのはブレイン（材料の1行を渡すだけ）。
// ═════════════════════════════════════════════════════════════════════════════

type Env = Record<string, string | undefined>;
export const sentScopeEquipmentAixOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOn("SENT_SCOPE_EQUIPMENT_AIX", env, STAGE_OFF);

/** 材料の1行（customerStateBlockText の後ろ＝毎回変わる所）と試験の印。off・当たらない時は空 */
export function sentScopeEquipmentMaterial(text: string | null | undefined, sentCount: number, env?: Env): { line: string; marks: Record<string, number> } {
  if (!sentScopeEquipmentAixOn(env)) return { line: "", marks: {} };
  const hit = sentScopeEquipmentQuestion(text, { sentCount });
  if (!hit) return { line: "", marks: {} };
  const line = `\n\n【送った物件の中の設備の問い（決定論の読み）】お客様の今の発言は、こちらが既にお送りした物件（${sentCount}件）の中に「${hit.equipment}」付きのお部屋があるかを聞く問い（「${hit.scope}」＝送った範囲を指している）。条件に設備を足して探し直す頼みではない。`
    + `竹内さんの決定（12/08）: この番は返信で「新たに探す」「改めてピックアップ」と書かない（condition_change_type は null・条件の変更として扱わない）。`
    // 2026-12-15 作業員W2（竹内さんの答え 12/15・KB 2d752774「設備の質問はAIXから答える」「AIX 物件についてで答える」）: 試験 w2-sse-on3/on5 で on の7回中4回が
    //   『送付済み7件の資料から確認して返信で答える』になった。材料の印には設備の答えの材料（equipment-question は「ピックアップ」の語で外れる）も 0b9f1931 の印も無く、
    //   上書きしたのは他の材料ではなく「資料で分かる＝AI が知り得る＝返信」の読み（P0 ca55d42b の返信の役目）。資料で分かる部屋も返信で答えないことをこの1行に書く（材料を止めない）
    + `スタッフが送った物件の資料で確かめ、AIX【物件について】→「設備について」で答える（aix=property_check_result・check_pattern=${SENT_EQUIPMENT_CHECK_PATTERN}・suggested_reply_mode は AIX の側）。`
    + `資料で設備が分かる部屋があっても返信では答えない（竹内さんの決定 12/15「設備の質問はAIXから答える」・資料に記載のある部屋は AIX【物件について】の文に入れる＝スタッフが部屋を選んで送る番）。返信の reply_direction に設備の答えや「確認して答える」を書かない。`
    + `1つも無かった時の「その設備で探し直してお送りします」の約束は、その AIX の文の中に入る（返信で先に約束しない）。資料に記載が無い物件は、その後に AIX【物件確認した】→「管理会社に確認した：設備」で確かめる。`;
  return { line, marks: { sent_scope_equipment: 1 } };
}
