// app/lib/aix-movein-about.ts — 物件の入居日の問いを AIX【物件確認した→物件について→入居日について】（about_move_in）から答える（純関数・DB/LLM なし）
//
// 2026-12-11 竹内さん（会話の頭8字 58ae93f3・14:27「ここの場合いつ頃入居になりますか？？」・KB【決定】P1）:
//   「これなんでAIXになっていないのか 物件についての入居日についてからおくるようにしたらスムーズになる
//    入居日については退去予定の物件じゃない場合はここから答えたら良いし 空室の場合は資料にかいているが即入居の物件出ない場合
//    クリーニング中の可能性もあるので念のためここのAIXの物件についての入居日についてのピッカーから送るようにする」
//   本番の外れ: 場面の証拠 S2_move_in が check_pattern=mgmt_move_in・timing=after_confirm（管理会社に確認の約束）を出し、
//   2段（rule:two_stage_promise(check_question)）が「管理会社に入居可能日を確認します」の約束の返信にした。
//   ピッカー about_move_in（12/10 作業員L2）はあるのに、ブレインの値の一覧に無く、場面の証拠も出さなかった（30日で about_move_in 0回）。
// 新（スイッチ AIX_MOVEIN_ABOUT_PICKER・段階で読む・既定 off）:
//   退去予定でない物件の入居日の問いは check_pattern=about_move_in・timing=now（約束を挟まず AIX を直接）。
//   退去予定の物件は今まで通り（mgmt_move_in・確認の約束）＝竹内さんの言葉で明言されていないので推測で変えない（統括役に1つ聞いている）。
//   off の時はどの関数も今まで通りの値を返す（プロンプト・印・道が1文字も変わらない）。
import { stagedOn, STAGE_OFF } from "./switch-stage";

type Env = Record<string, string | undefined>;

export const MOVEIN_ABOUT_CHECK_PATTERN = "about_move_in" as const;

export const aixMoveInAboutOn = (env: Env = typeof process !== "undefined" ? process.env : {}): boolean =>
  stagedOn("AIX_MOVEIN_ABOUT_PICKER", env, STAGE_OFF);

/**
 * 場面の証拠 S2_move_in の check_pattern と timing。
 *   on かつ 退去予定でない（unknown・vacant 等）→ about_move_in・now／それ以外（off・退去予定）→ mgmt_move_in・after_confirm（今まで通り）
 */
export function moveInScenePattern(propertyStatus: string | null | undefined, env?: Env): { checkPattern: "about_move_in" | "mgmt_move_in"; timing: "now" | "after_confirm" } {
  if (aixMoveInAboutOn(env) && propertyStatus !== "move_out_scheduled") return { checkPattern: MOVEIN_ABOUT_CHECK_PATTERN, timing: "now" };
  return { checkPattern: "mgmt_move_in", timing: "after_confirm" };
}

/**
 * 2段（two-stage）で、確認の約束（check・check_question）に倒れた番を AIX 直接（物件確認した）にするか。
 *   場面の証拠が about_move_in の番だけ（＝on・退去予定でない・物件を特定した入居日の問い）。
 *   初回・申込以降・お客様の持ち込み（募集状況の確認が先）は外す。
 */
export function moveInAboutDirect(i: { moveInAbout?: boolean; coreSource?: string | null; firstContact?: boolean; postApply?: boolean; broughtCount?: number }, env?: Env): boolean {
  if (!i.moveInAbout || !aixMoveInAboutOn(env)) return false;
  // 確認の約束のうち、聞かれた事の確認（check_question）と物件確認したの確認（check）だけ（内覧・室内写真・持ち込み・お仕事面は別の約束）
  if (!/^rule:two_stage_promise\((?:check|check_question)\)$/.test(i.coreSource ?? "")) return false;
  if (i.firstContact || i.postApply || (i.broughtCount ?? 0) > 0) return false;
  return true;
}

/**
 * ブレインの check_pattern より場面の証拠の about_move_in を使うか。
 *   ブレインが入居日の確認（mgmt_move_in）・値なしの時だけ（ブレインに資料の読みが無くても退去予定と書く外れがあった＝58ae93f3）。
 *   募集状況（availability）等の別の事を言った時はブレインのまま。
 */
export function keepMoveInAboutOverBrain(ruleCheckPattern: string | null | undefined, brainValue: unknown, env?: Env): boolean {
  if (ruleCheckPattern !== MOVEIN_ABOUT_CHECK_PATTERN || !aixMoveInAboutOn(env)) return false;
  const b = typeof brainValue === "string" ? brainValue.trim() : "";
  return !b || b === "null" || b === "mgmt_move_in" || b === MOVEIN_ABOUT_CHECK_PATTERN;
}

/** ブレインへの場面の証拠の1文（check_pattern が about_move_in の時だけ・off は空） */
export function moveInAboutPromptNote(checkPattern: string | null | undefined, env?: Env): string {
  if (checkPattern !== MOVEIN_ABOUT_CHECK_PATTERN || !aixMoveInAboutOn(env)) return "";
  return "／竹内さんの決定（12/11）: 退去予定でない物件の入居日の問いは、確認の約束の返信を挟まず AIX【物件確認した→物件について→入居日について】"
    + "（aix=property_check_result・check_pattern=about_move_in）から答える。資料に空室とあっても即入居でない物件はクリーニング中の事があるので、返信で入居日を言い切らない";
}

/** 試験の印（場面の証拠が about_move_in の番だけ movein_about=1） */
export function moveInAboutMarks(e: { checkPattern?: string | null } | null | undefined): Record<string, number> {
  return e?.checkPattern === MOVEIN_ABOUT_CHECK_PATTERN ? { movein_about: 1 } : {};
}
