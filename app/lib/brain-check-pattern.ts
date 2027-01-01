// app/lib/brain-check-pattern.ts — 「物件確認した」系のピッカーの細目（check_pattern）をブレインが決める（純関数）
//
// 2026-10-15 竹内さんの決定③「物件確認したのピッカーの細目（check_pattern）をブレインに決めさせる」
//   旧: check_pattern はブレインの LLM ではなく決まり（場面の信号 → 場面の証拠 S2/S3 → 未返信の顧客発言の語＝resolveBrainCheckPattern）だけで決まっていた。
//   実測（scripts/audit-rest-1015.ts --part=check・30日・ブレインが物件確認したを選びスタッフも押した 58番）:
//     決まりが値を出した 7番のうちスタッフの選び方と合ったのは 1番（interior_photo）。違った 6番は決まりが条件のピッカー（mgmt_initial_cost 2・mgmt_guarantor 2・
//     mgmt_equipment 1・mgmt_pet 1）を出し、スタッフは募集状況の結果（物件あった 4・物件なかった 1・別の部屋 1）＝お客様が持ち込んだ物件＋条件の質問で、募集状況の確認を先にしていた。
//   新: ブレインの出力に check_pattern を足し、ブレインの値を使う。決まりは網（ブレインが値を出さない・読めない値の時だけ今まで通り）。
//       決まり自体が AIX を決めた番（場面の信号・管理会社の名前・手続きの2択など sceneSignalCheckPattern）は、その決まりの値（安全の線）。
// 戻す: BRAIN_CHECK_PATTERN=off
import { propertyCheckKindFor, availabilityKind, availabilityFirstKind, type PropertyCheckKind } from "./aix-taxonomy";
import { aixNewPickers1020Enabled, NEW_CHECK_PATTERNS_1020, screeningPickerForBrain } from "./aix-new-pickers";
import { screeningBrainEnabled } from "./aix-owner-answers-1021";
import { aixOccupantPickerEnabled } from "./aix-occupant-picker";
import { sentScopeEquipmentAixOn } from "./sent-scope-equipment-question";
import { SENT_EQUIPMENT_CHECK_PATTERN } from "./aix-sent-equipment";
import { aixMoveInAboutOn, keepMoveInAboutOverBrain, keepMoveInMgmtOverBrain, moveInCaseForExit, MOVEIN_ABOUT_CHECK_PATTERN, type MoveInDocSource } from "./aix-movein-about";
import { checkSourceAxisOn, checkSourceSchemaNote, sourceAxisDecision, docFactAixOn, aboutKindFor, DOC_FACT_AIX_MARK } from "./check-source";
export { docFactAixOn };
import { AVAILABILITY_EXPLICIT_RE } from "./aix-scene-evidence";
import { FLOOR_CHECK_PATTERN, holdFloorPickerForBrain } from "./aix-hold-floor-picker";
import { stagedOnGlobal } from "./staged-global";

type Env = Record<string, string | undefined>;
export function brainCheckPatternEnabled(env: Env = typeof process !== "undefined" ? process.env : {}): boolean {
  return (env.BRAIN_CHECK_PATTERN ?? "").trim().toLowerCase() !== "off";
}
/**
 * 2026-12-30 作業員W1（台帳 #2125 案1・統括役 12/30 16:50 の OK・竹内さんの決め cd550b96 の要約＝資料に無い事実は 確認した→管理会社に確認した）:
 *   入口の catalog（aix-catalog・AIX_HOLD_FLOOR_PICKER 既定 on）はブレインに「床の色について（mgmt_floor_color）」を見せているのに、
 *   出口の名簿（BRAIN_CHECK_PATTERN_VALUES）に無く normalizeBrainCheckPattern が null にしていた＝ブレインの正しい値が捨てられ決まりの網に落ちる
 *   （全部の結果の答え 7,692 のうち mgmt_floor_color 6／6 が全部捨てられ道は ×・全部 q682）。段で読む（既定 off＝今まで通り捨てる）。
 *   名簿の定数とプロンプトの欄の文には足さない＝off でも on でもプロンプトは1文字も変わらない（値は入口の catalog が伝えている）。
 *   お部屋止め（mgmt_room_hold）は読まない（決め ffd6a7c2 の要約＝部屋を押さえられるかの問いは返信で手続き・q425 の 8答えは返信が正しい）
 */
export function brainCpFloorColorReadOn(env?: Env): boolean {
  return stagedOnGlobal("BRAIN_CP_FLOOR_COLOR_READ", env);
}

/** ブレインが出せる値（availability＝物件確認した（募集状況）・他は aix-taxonomy の細目） */
export const BRAIN_CHECK_PATTERN_VALUES = [
  "availability", "interior_photo", "mgmt_move_in", "vacate_date", "mgmt_company", "mgmt_guarantor", "mgmt_pet",
  "mgmt_parking", "nearby_parking", "mgmt_equipment", "mgmt_initial_cost", "mgmt_proxy", "mgmt_two_person", "mgmt_lifeline",
  // 2026-10-20 竹内さんの新しいピッカー（AIX_NEW_PICKERS_1020=on の時だけ・off＝ブレインの値として読まない）
  "mgmt_screening", "mgmt_application_status", "mgmt_contract_terms", "mgmt_rent_negotiation", "mgmt_surroundings", "room_vacancies",
  // 2026-10-23 竹内さんの決定（2d860ddb）入居者の条件について（AIX_OCCUPANT_PICKER=on の時だけ読む）
  "mgmt_occupant",
] as const;
export type BrainCheckPattern = typeof BRAIN_CHECK_PATTERN_VALUES[number];

export function normalizeBrainCheckPattern(v: unknown): BrainCheckPattern | typeof SENT_EQUIPMENT_CHECK_PATTERN | typeof MOVEIN_ABOUT_CHECK_PATTERN | typeof FLOOR_CHECK_PATTERN | null {
  const s = typeof v === "string" ? v.trim() : "";
  if (!s || s === "null") return null;
  if (s === "募集状況" || s === "available" || s === "unavailable" || s === "alternative") return "availability";
  // 2026-10-21 C9: 審査について（ご相談）は AIX_SCREENING_BUTTON=brain の時も読む（既定は今まで通り）
  if ((NEW_CHECK_PATTERNS_1020 as readonly string[]).includes(s) && !aixNewPickers1020Enabled() && !(s === "mgmt_screening" && screeningBrainEnabled())) return null;
  // 2026-10-22 新しいピッカーを既定 on にしても、審査について（ご相談）は明示の on か brain の時だけ（screeningPickerForBrain）
  if (s === "mgmt_screening" && !screeningPickerForBrain()) return null;
  if (s === "mgmt_occupant" && !aixOccupantPickerEnabled()) return null;
  // 2026-12-08 作業員L2（竹内さん KB 379f3ca0）: 物件について→設備について（送った物件の中の設備の問い）は SENT_SCOPE_EQUIPMENT_AIX の時だけ読む
  //   （出力の欄の文＝読み込み時の定数には足さない＝off の時はプロンプトが1文字も変わらない。値は sent-scope-equipment-question の材料の1行が伝える）
  if (s === SENT_EQUIPMENT_CHECK_PATTERN) return sentScopeEquipmentAixOn() ? SENT_EQUIPMENT_CHECK_PATTERN : null;
  // 2026-12-11 竹内さん（58ae93f3）: 物件について→入居日について は AIX_MOVEIN_ABOUT_PICKER の時だけ読む（出力の欄の文には足さない＝off はプロンプトが同じ・値は場面の証拠の1文が伝える）
  if (s === MOVEIN_ABOUT_CHECK_PATTERN) return aixMoveInAboutOn() ? MOVEIN_ABOUT_CHECK_PATTERN : null;
  // 2026-12-30 作業員W1（台帳 #2125 案1）: 床の色について は BRAIN_CP_FLOOR_COLOR_READ の時だけ読む（入口の catalog が見せている時＝AIX_HOLD_FLOOR_PICKER が off でない時だけ）
  if (s === FLOOR_CHECK_PATTERN) return brainCpFloorColorReadOn() && holdFloorPickerForBrain() ? FLOOR_CHECK_PATTERN : null;
  return (BRAIN_CHECK_PATTERN_VALUES as readonly string[]).includes(s) ? (s as BrainCheckPattern) : null;
}

/** ブレインの出力の1項目（aix が property_check_result の時だけ値を入れる） */
export function brainCheckPatternSchemaField(env?: Env): string {
  if (!brainCheckPatternEnabled(env)) return "";
  return `"check_pattern": "aix が property_check_result の時だけ、押すボタンの細目を1つ（他の aix の時は null）。availability＝AIX【物件確認した（募集状況）】（物件そのものの空き・募集状況を確かめて結果で報告。お客様が持ち込んだ物件・まだ募集状況を確かめていない物件への質問は、条件を聞かれていても先にこれ＝スタッフは30日の同じ場面で6/6番が募集状況を先に確かめた）／interior_photo＝室内の写真・動画・別の部屋・間取り／確認した（条件・交渉）の細目: mgmt_move_in（入居可能日）・vacate_date（退去予定日）・mgmt_company（管理会社の名前・連絡先）・mgmt_guarantor（保証会社・保証人）・mgmt_pet（ペット）・mgmt_parking（${aixNewPickers1020Enabled(env) ? "駐車場・バイク置き場" : "駐車場"}）・nearby_parking（近隣の月極）・mgmt_equipment（設備）・mgmt_initial_cost（初期費用・礼金等の交渉）・mgmt_proxy（代理契約）・mgmt_two_person（二人入居）${aixOccupantPickerEnabled(env) ? "・mgmt_occupant（入居者の条件＝お子様のご入居・年齢の条件）" : ""}・mgmt_lifeline（ライフラインの指定・連絡先）${!aixNewPickers1020Enabled(env) && screeningBrainEnabled(env) ? "・mgmt_screening（審査の相談＝名義・保証人なし・職業・国籍・審査が通るか・AIX【審査について】）" : ""}${aixNewPickers1020Enabled(env) ? "・mgmt_screening（審査の相談＝名義・保証人なし・職業・国籍・審査が通るか）・mgmt_application_status（ほかの方の申込の有無・何番手・何人待ち）・mgmt_contract_terms（短期解約の違約金・クリーニング代・フリーレント）・mgmt_rent_negotiation（家賃の値下げの交渉の結果）・mgmt_surroundings（日当たり・音・騒音・周辺の様子を確かめた結果）／物件について の細目: room_vacancies（建物の募集中の号室・何部屋空いているか）" : ""}。募集状況がもう分かっている物件（こちらが送って募集中と伝えた・物件確認した済み）への条件の質問だけ条件の細目${checkSourceSchemaNote(env)}", `;
}

/**
 * ブレインの値で細目を決める（決まりは網）。
 *   ruleKind: 今までの決まりの答え（resolveBrainCheckPattern）／ruleDecided: 決まりが AIX そのものを決めた番（sceneSignalCheckPattern あり）
 */
export function resolveCheckKindWithBrain(i: { finalAix: string | null; brainValue: unknown; ruleKind: PropertyCheckKind | null; ruleDecided: boolean; env?: Env; decisionSource?: string | null; customerText?: string | null; /** 2026-12-31 作業員W1（#2168・AIX_MOVEIN_DOC_ROUTE 既定 off）: brain-core の confirmTopic・contractTerms（入居の資料の分かれ道） */ moveInDocs?: readonly MoveInDocSource[] | null }): { kind: PropertyCheckKind | null; source: "brain" | "rule" | "axis" | "axis_undecided" } {
  const r = resolveCheckKindWithBrainCore(i);
  // 2026-12-16 竹内さん（ebf25577「資料の事実は全部 AIX」・DOC_FACT_AIX 既定 off）: 資料に答えがある番を AIX にした時は 物件について の細目
  if (i.finalAix === "property_check_result" && String(i.decisionSource ?? "").includes(DOC_FACT_AIX_MARK) && docFactAixOn(i.env)) {
    return { kind: aboutKindFor(r.kind?.check_pattern ?? i.ruleKind?.check_pattern ?? null, r.kind?.topic ?? i.ruleKind?.topic ?? null), source: "axis" };
  }
  // 2026-12-16 竹内さんの決め（出所で選ぶ・CHECK_SOURCE_AXIS 既定 off・check-source.ts）: off は今まで通り
  if (i.finalAix !== "property_check_result" || !checkSourceAxisOn(i.env) || i.ruleDecided) return r;
  const bv = normalizeBrainCheckPattern(i.brainValue);
  const d = sourceAxisDecision({
    brainSaysAvailability: bv === "availability",
    brainEmpty: !bv,
    ruleIsCondition: i.ruleKind?.ui_button === "確認した（条件・交渉）",
    ruleEmpty: !i.ruleKind,
    customerAsksAvailability: AVAILABILITY_EXPLICIT_RE.test(String(i.customerText ?? "")),
    decisionSource: i.decisionSource,
  });
  if (d === "condition_over_availability") return { kind: i.ruleKind, source: "axis" };
  if (d === "availability_from_check" && !r.kind) return { kind: availabilityKind(), source: "axis" };
  if (d === "undecided" && !r.kind) return { kind: null, source: "axis_undecided" };
  return r;
}

function resolveCheckKindWithBrainCore(i: { finalAix: string | null; brainValue: unknown; ruleKind: PropertyCheckKind | null; ruleDecided: boolean; env?: Env; moveInDocs?: readonly MoveInDocSource[] | null }): { kind: PropertyCheckKind | null; source: "brain" | "rule" } {
  if (i.finalAix !== "property_check_result" || !brainCheckPatternEnabled(i.env) || i.ruleDecided) return { kind: i.ruleKind, source: "rule" };
  // 2026-12-31 作業員W1（#2168・竹内さん 7b576a28 ②・AIX_MOVEIN_DOC_ROUTE 既定 off）: 資料で ②（退去予定・清掃中・入居日が分からない）に決まった入居日の番は 確認した→入居日について
  //   （off・資料の読みが無い番は null＝下の今までの線）
  const moveInCase = moveInCaseForExit(i.moveInDocs, i.env);
  if (keepMoveInMgmtOverBrain(i.ruleKind?.check_pattern, i.brainValue, i.env, moveInCase)) return { kind: propertyCheckKindFor("mgmt_move_in"), source: "rule" };
  // 2026-12-11 竹内さん（58ae93f3・AIX_MOVEIN_ABOUT_PICKER 既定 off）: 場面の証拠が about_move_in（退去予定でない物件の入居日）で、ブレインが入居日の確認（mgmt_move_in）・値なしの時は証拠の値
  if (keepMoveInAboutOverBrain(i.ruleKind?.check_pattern, i.brainValue, i.env, moveInCase)) return { kind: i.ruleKind, source: "rule" };
  const v = normalizeBrainCheckPattern(i.brainValue);
  if (!v) return { kind: i.ruleKind, source: "rule" };
  if (v === "availability") {
    // 条件の話題を添えた「物件確認した（募集状況）」（話題は決まりが読めた時だけ）
    const topic = i.ruleKind && i.ruleKind.ui_button === "確認した（条件・交渉）" ? i.ruleKind.topic : null;
    return { kind: topic ? availabilityFirstKind(topic) : (i.ruleKind && i.ruleKind.ui_button !== "確認した（条件・交渉）" && !i.ruleKind.check_pattern ? i.ruleKind : availabilityKind()), source: "brain" };
  }
  const k = propertyCheckKindFor(v);
  return k ? { kind: k, source: "brain" } : { kind: i.ruleKind, source: "rule" };
}
