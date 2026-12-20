// app/lib/aix-scene-evidence.ts
// 2026-09-12 竹内方針「AIX のセットはブレインが判断する」統合設計 段1:
//   決定論の場面検出（S1〜S7）を「判断」から切り離し、「証拠」だけを返す純関数にする。
//   この関数は AIX を決めない。使い道は2つだけ:
//     (a) ブレインへの入力（brain-core の分析モード判定・段2でプロンプトの証拠欄）
//     (b) 本文の安全（aix-reply-set.ts resolveBodySafety: 断言しない・橋渡し文・確認約束の根拠）
//   AIX をセットするか・どの AIX か・check_pattern はブレイン（brain-core analyzeConversation）だけが決める。
// 検出の中身は 2c86c209 の aix-reply-set.ts detectReplyAixScene から変えずに移設した（期待値も同じ）。
// 依存は scene-patterns / line-reply-prompts の定数 / estimate-context の型だけ（brain-core から import しても循環しない）。
import { isConditionFormMessage } from "./line-reply-prompts";
import { CUST_WILL_SEND_SELF_PRED, normalizeCustomerText } from "./reply-context";
import type { EstimateContextVerdict } from "./estimate-context";
import { customerDoubtsCheapness } from "./cost-explain-text";
import { customerAsksCostComposition } from "./cost-breakdown";
import { MOVE_OUT_PATTERN, moveOutEvidenceFromMsgs, staffOffersViewing } from "./move-out-context";
import { customerRequestsPhoneCall } from "./phone-call";
import { isRoomPhotoRequest, stripPhotoWordsForViewing, PROPERTY_NAME_LIKE_RE } from "./room-photo-request";
import { isProcedureReplyText } from "./procedure-question";
import { isOtherAgentViewingApplyQuestion } from "./other-agent-viewing";
import {
  allVacancyWordsAreSlots, SLOT_AVAILABILITY_Q_RE, MOVEIN_Q_RE, SCREENING_Q_RE, GUARANTOR_Q_RE, MGMT_COMPANY_Q_RE, PROXY_CHECK_REQUEST_RE, PROXY_SEARCH_RE, TWO_PERSON_CHECK_REQUEST_RE, TWO_PERSON_SEARCH_RE, VIEWING_INTENT_RE, TIME_SPEC_RE, TIME_REQUEST_RE, VIEWING_DATE_ALT_RE, VIEWING_DAY_COMMIT_RE,
  VIEWING_DATE_PROPOSAL_RE, VIEWING_DATE_NON_VIEWING_RE, OTHER_ROOM_LAYOUT_Q_RE, OTHER_ROOM_SEARCH_RE,
} from "./scene-patterns";
import { customerImageGroup } from "./image-label";
import { aixMgmtLifelineEnabled, isLifelineQuestion } from "./aix-lifeline";
import { aixNewPickers1020Enabled, isApplicationStatusQuestion, isRoomVacanciesQuestion } from "./aix-new-pickers";
import { savedPersonalDocumentLabel } from "./personal-document-guard";
import { ownSituationNotVacancyOn, isOwnSituationRentQuestion } from "./own-situation-question";
import { moveInScenePattern } from "./aix-movein-about";

/**
 * お客様の画像の1通が「物件の持ち込みになりうる画像」か（2026-10-01・画像の見出し image-label）。
 * 見出しが【物件以外：…】・本人確認書類等の書類の時だけ false（物件でない画像を募集状況の確認の依頼に数えない）。
 * 見出しの無い昔の行・【種類不明】・物件・見積の見出しは今まで通り true（取り違えるより今まで通りに倒す）。
 * 実例 ae3ffecb: 勤務先とのやり取りのスクショで S1（画像）→ ブレインが 確認します を出していた
 */
export function isPropertyCandidateImage(text: string | null | undefined, imageType?: string | null): boolean {
  // 種類の名前だけで保存した書類（"[画像] 本人確認書類" ／ "[画像] 収入証明書（給与明細）"）も物件ではない（image_type が無い経路でも読む）
  if (/^\s*\[画像\]\s*本人確認書類\s*$/.test(text ?? "") || savedPersonalDocumentLabel(text)) return false;
  const g = customerImageGroup(text, imageType ?? null);
  return !(g === "non_property" || g === "personal_document");
}

export type PropertyStatusLite = "move_out_scheduled" | "occupied" | "vacant" | "unknown";
// S11: こちらが送った物件の別の部屋・広い部屋・間取りの質問（2026-09-17 竹内・a🤫 事例）
export type SceneId = "S1_vacancy" | "S2_move_in" | "S3_screening" | "S4_viewing" | "S5_time_spec" | "S6_estimate" | "S7_condition_change" | "S8_cost_doubt" | "S9_cost_breakdown" | "S10_phone_request" | "S11_other_room" | "application";

export type SceneEvidenceInput = {
  /** 今回の顧客発言（スタッフ文は含めない。未返信の連投全体） */
  latestCustomerTurn: string;
  /** 直前スタッフ発言より後に顧客が画像を送った */
  hasCustomerImage: boolean;
  /** oldest-first */
  recentMessages?: ReadonlyArray<{ sender: string; text?: string | null; isAix?: boolean | null }>;
  /** 直近の AIX 使用（aix_usage_logs） */
  aixHistory?: ReadonlyArray<{ aix_type?: string | null; check_pattern?: string | null }>;
  /** 行動台帳の送付物件数（ledger.facts.propertiesSentCount） */
  sentPropertyCount?: number;
  propertyStatus?: PropertyStatusLite;
  /** 退去予定の話の後にスタッフが内覧（日時・可否）を案内した（move-out-context moveOutViewingReleased）。true なら退去予定でも内覧の場面 */
  viewingReleased?: boolean;
  /** isMisumoriContextAppropriate() の verdict（見積判定の単一真実源） */
  estimateVerdict?: EstimateContextVerdict | null;
  /** 2026-09-22 竹内（𝓡さん事例）: お客様が送ってきた物件（スクショ）が全部こちらの送った物件（own-property-server の照合・all） */
  ownPropertyReturnedAll?: boolean;
};

/** 決定論の場面の証拠（判断ではない） */
export type AixSceneEvidence = {
  scene: SceneId;
  /** その場面でスタッフが押すことの多い AIX（候補。決定ではない） */
  candidateAction: string;
  checkPattern: string | null;
  timing: "now" | "after_confirm";
  /** 見積の連結（S1/S2 で見積 declare が同時に成立） */
  chained: string | null;
  reasonCode: string;
  /** 物件を特定した根拠（S1〜S3）。context = 顧客の文に物件の語は無いが、直前のスタッフ発言が1つの物件の見積書・確認結果（S2 だけ） */
  propertySpecifiedBy: "image" | "url" | "room_no" | "which_room" | "property_word" | "demonstrative" | "context" | null;
  /** S6: 見積は既に約束/送付済みで支払い意思だけが来た */
  echoPayment?: boolean;
  matchedText: string;
};

// ─── 募集状況の質問（旧 route.ts detectAvailabilityCheckContext。route.ts の availabilityCheckNote もこの関数を使う）───
export const AVAILABILITY_URL_RE = /https?:\/\/|suumo|homes\.co\.jp|athome|itandi|rea-?pro|リアプロ|レインズ|ietty|chintai/i;
export const AVAILABILITY_PROPERTY_RE = /マンション|ハイツ|コーポ|レジデンス|ハイム|メゾン|アパート|グランド|シャトー|[0-9０-９]{2,4}\s*号室|(?:この|こちらの|その|さっきの|先ほどの)(?:物件|お?部屋)|物件資料|物件/;
/** 空き・募集状況そのものを聞く語（「この物件…ですか」の形だけでは当たらない）。check_pattern の分かれ目（resolveBrainCheckPattern）も同じ語で見る */
export const AVAILABILITY_EXPLICIT_RE =/空(?:き|いて|いている|室)|募集(?:中|状況|して|出て|され)|まだ(?:あり|空|募集|残|大丈夫)|埋ま(?:って|り)|申込(?:み)?(?:入って|は入|ありま)/;
const AVAILABILITY_QUESTION_RE = /ありますか|あります？|ますか|ですか|でしょうか|いかが|どう(?:です|でしょう)|教えて|知りたい|[?？]/;
const AVAILABILITY_EXCLUDE_RE = /見積|初期費用|スモ割|総額|内覧|内見|見学/;

export function detectAvailabilityCheckContext(customerMessage: string): boolean {
  const msg = (customerMessage || "").trim();
  if (!msg) return false;
  if (AVAILABILITY_EXCLUDE_RE.test(msg)) return false;
  // 2026-09-12 竹内方針A-3（82e2d5cf）: 「明日ってまだ空いてますか」は内覧枠の質問（scene-patterns の時間枠判定と共有）
  if (allVacancyWordsAreSlots(msg) && !/空(?:き|室)|募集|埋ま|申込/.test(msg)) return false;
  if (AVAILABILITY_EXPLICIT_RE.test(msg)) return true;
  if (AVAILABILITY_URL_RE.test(msg)) return true;
  return AVAILABILITY_PROPERTY_RE.test(msg) && AVAILABILITY_QUESTION_RE.test(msg);
}

// 旧 detectAixTiming の定数（P0 物件指名語・支払い意思・条件変更）
export const AIX_NOMINATION_RE = /空(?:室|き|いて)|取り扱い|募集|ありますか|この(?:物件|お?家|部屋)/;
export const AIX_PAYMENT_INTENT_RE = /払えま|払える|支払えま|即日[^\n]{0,10}(?:払|入金|振り?込)|用意でき|振り?込め|一括で払/;
export const AIX_CONDITION_CHANGE_RE =/(?:もう少し|もっと|さらに)[^\n]{0,12}(?:広|安|大き|新し|駅近|きれい|綺麗|抑え)|(?:上がって|高くて|上げて)も(?:構い|大丈夫|OK|いい)|でも(?:大丈夫|構い|いいです|良いです)|のみで(?:調べ|探し|お願い)|仕切れる|条件[^\n]{0,8}(?:変更|追加|緩和|広げ)/;
/** 物件の特定（号室・「どの部屋」・送付物件への指示語） */
const ROOM_NO_RE = /[0-9０-９]{3,4}\s*号室?/;
const WHICH_ROOM_RE = /どの(?:お?部屋|物件|号室)/;
const DEMONSTRATIVE_RE = /こちら|この|その|そちら|ここ|そこ|さっき|先ほど|先程|送って(?:もらった|頂いた|いただいた|くださった)|お送り(?:頂いた|いただいた)|[①-⑩]|[0-9０-９]+(?:件目|つ目|番目)/;

/** 物件を特定した根拠（null = 特定できない） */
export function propertySpecifiedBy(msg: string, o: { hasCustomerImage: boolean; sentPropertyCount?: number }): AixSceneEvidence["propertySpecifiedBy"] {
  if (o.hasCustomerImage) return "image";
  if (AVAILABILITY_URL_RE.test(msg)) return "url";
  if (ROOM_NO_RE.test(msg)) return "room_no";
  if (WHICH_ROOM_RE.test(msg)) return "which_room";
  if (AVAILABILITY_PROPERTY_RE.test(msg)) return "property_word";
  if ((o.sentPropertyCount ?? 0) > 0 && DEMONSTRATIVE_RE.test(msg)) return "demonstrative";
  return null;
}

/**
 * 直前のスタッフ発言（末尾の顧客の連投の直前のまとまり）が1つの物件についての見積書・確認結果・物件の紹介か。
 * 2026-09-14 竹内（あい事例）: ル・クレール今福502 の御見積書を送った直後の「いちばん早くて10月末入居ですか？」は、
 *   文に物件の語が無くてもその物件の入居日の質問。旧: 物件の特定が無く S2 に当たらず、ブレインは AIX なし（本文で答える）に倒れた。
 * 物件が2件以上（URL・【】見出しが2つ以上）の送付は1つに決まらないので含めない。
 * moveInTold = そのまとまりで入居時期を既に伝えている（即入居・〇月〇旬ご入居 等）＝確認せず本文で答えられる
 *   （実データ: 即入居と伝えた物件の入居日の質問にはスタッフは本文で「お申込から最短2週間程」と答えた）
 */
const FOCUS_ESTIMATE_RE = /初期費用さらに|円割引させて頂き|(?:御|お)見積書|確認(?:しました|させて頂きました|させていただきました)ところ|募集中|ご紹介可能/;
const MOVE_IN_TOLD_RE = /即(?:日)?(?:ご)?入居|入居可能日[^\n]{0,6}[0-9０-９]|[0-9０-９]{1,2}月(?:[上中下]旬|末|[0-9０-９]{1,2}日)[^\n。]{0,10}(?:ご)?入居(?:可能|出来|でき|頂け|いただけ)/;
export function lastStaffTurnFocus(recentMessages: SceneEvidenceInput["recentMessages"]): { focus: boolean; moveInTold: boolean } {
  const msgs = [...(recentMessages ?? [])];
  while (msgs.length && msgs[msgs.length - 1].sender === "customer") msgs.pop();
  const block: string[] = [];
  for (let i = msgs.length - 1; i >= 0 && msgs[i].sender !== "customer"; i--) block.unshift(msgs[i].text ?? "");
  const text = block.join("\n");
  if (!text.trim()) return { focus: false, moveInTold: false };
  const urls = (text.match(/https?:\/\//g) ?? []).length;
  const heads = new Set((text.match(/【[^】\n]{2,40}】/g) ?? []).filter((h) => !/ご希望|ご条件|お部屋探し/.test(h)));
  const focus = urls <= 1 && heads.size <= 1 && (FOCUS_ESTIMATE_RE.test(text) || heads.size === 1);
  return { focus, moveInTold: focus && MOVE_IN_TOLD_RE.test(text) };
}

/** 入居日の語がある文そのものが質問の形か（「最短で8末入居 8/15入金みたいなのが理想です」は希望で質問ではない） */
function moveInAsked(msg: string): boolean {
  return msg.split(/(?<=[。！!？?\n])/).some((s) => MOVEIN_Q_RE.test(s) && /[？?]|ですか|ますか|でしょうか|いつ|何日|何月/.test(s));
}

/** 物件が特定できるか（S1/S2/S3 の前提） */
export function isPropertySpecified(msg: string, o: { hasCustomerImage: boolean; sentPropertyCount?: number }): boolean {
  return propertySpecifiedBy(msg, o) !== null;
}

export function hasViewingInviteBefore(o: Pick<SceneEvidenceInput, "aixHistory" | "recentMessages">): boolean {
  if ((o.aixHistory ?? []).some((a) => a.aix_type === "viewing_invite")) return true;
  const staff = (o.recentMessages ?? []).filter((m) => m.sender === "staff").slice(-5);
  // 2026-09-15 隼斗事例: 手打ちの「本日ご内覧如何でしょうか 17:30〜18:30お部屋ご案内出来ます」も内覧の案内（staffOffersViewing と共有）
  return staff.some((m) => /ご都合よろしいお日にち|ご内覧可能な日程|内覧日程|ご案内可能(?:な|です)|ご案内させて頂けます/.test(m.text ?? "") || staffOffersViewing(m.text));
}

/** 見積書を送った後か（aix_usage_logs の見積書送る、または直近スタッフ文の御見積書） */
export function hasEstimateBefore(o: Pick<SceneEvidenceInput, "aixHistory" | "recentMessages">): boolean {
  if ((o.aixHistory ?? []).some((a) => a.aix_type === "estimate_sheet")) return true;
  const staff = (o.recentMessages ?? []).filter((m) => m.sender === "staff").slice(-12);
  return staff.some((m) => /初期費用さらに|円割引させて頂き|(?:御|お)見積書(?:と|を)?(?:なります|同封|お送りさせて(?:頂|いただ)きました)|ご査収/.test(m.text ?? ""));
}

// 2026-09-12 竹内（あや事例）「見積書を送って、見積書を見てもらった方が分かりやすい為、見積書を送ってお客さんに確認してもらう」:
//   見積書を送った後にお客様が総額・追加分を確かめた（「日割り家賃無しで284,500円になる感じですか？」「猫がいるのでプラス67000になりますか？」
//   「追加でかかってくる費用はありますでしょうか」）→ 追加分を反映した御見積書を送り直して確認して頂く（AIX 見積書送る）。本文で総額を計算・断言しない。
//   初期費用の語が無い金額の質問（「家賃8万円くらいに抑えたいのでその場合は1Kになりますよね？」＝家賃の条件）は含めない
const COST_CONTEXT_RE = /初期費用|総額|合計|トータル|全部で|見積|日割|敷金|礼金|火災保険|保証料|鍵交換|クリーニング|追加|プラス|別途|上乗せ|高くなる/;
const AMOUNT_CONFIRM_RE = /(?:[0-9０-９][0-9０-９,，]*円|[0-9０-９]+(?:\.[0-9]+)?万)[^\n]{0,20}(?:になる|になります|で合って|であって|でよろしい|で大丈夫|感じ|くらい|ぐらい|程度)[^\n]{0,10}(?:ですか|でしょうか|か[？?]|[？?])|(?:高くなる|追加|プラス|別途|上乗せ)[^\n]{0,20}(?:なりますか|ありますか|ありますでしょうか|なりますでしょうか|ない(?:の)?ですか|ないでしょうか|ですか|でしょうか)/;
export function customerConfirmsEstimateTotal(customerTurn: string): boolean {
  const t = (customerTurn || "").normalize("NFKC");
  if (!t.trim() || /^\s*\[画像\]/.test(t)) return false;
  if (!COST_CONTEXT_RE.test(t)) return false;
  return AMOUNT_CONFIRM_RE.test(t);
}

/** 決定論の場面の証拠（生成前・生成後・ブレインで同じ）。AIX は決めない */
export function detectAixSceneEvidence(o: SceneEvidenceInput): AixSceneEvidence | null {
  const msg = (o.latestCustomerTurn || "").trim();
  if (!msg && !o.hasCustomerImage) return null;
  // 2026-09-12 竹内（じゅにあ事例）: 「何件か気になる物件送ってもいいですか？」＝お客様が自分で送る予告。
  //   物件はまだ届いていないので、募集状況の確認も見積も AIX もまだ無い（届いてから）。返信は受け口＋「お送り頂き次第募集状況確認…」。
  //   旧: 「物件」＋「〜ですか」で S1 空室確認に当たり、ブレインの証拠・物件確認タスク・「確認した」誘導が出ていた。
  //   判定は返信側と同じ CUST_WILL_SEND_SELF_PRED（reply-context）。URL・画像が一緒に届いていれば通常どおり判定する
  if (!o.hasCustomerImage && !AVAILABILITY_URL_RE.test(msg) && CUST_WILL_SEND_SELF_PRED(msg).yes) return null;
  const v = o.estimateVerdict ?? null;
  const estimateDeclare = !!v && v.mode === "declare";
  // 条件フォームのみ（trigger=none）は金額・指名判定を行わない
  if (isConditionFormMessage(msg) && !estimateDeclare) return null;

  const specBy = propertySpecifiedBy(msg, { hasCustomerImage: o.hasCustomerImage, sentPropertyCount: o.sentPropertyCount });
  const specified = specBy !== null;
  const slotQuestion = SLOT_AVAILABILITY_Q_RE.test(msg);
  const ev = (e: Omit<AixSceneEvidence, "matchedText" | "propertySpecifiedBy"> & { propertySpecifiedBy?: AixSceneEvidence["propertySpecifiedBy"] }): AixSceneEvidence =>
    ({ propertySpecifiedBy: null, ...e, matchedText: msg.slice(0, 120) });

  // S10 電話で話したい → 電話をかける（2026-09-15 竹内・H 事例「ご相談があるのですがお電話では無理でしょうか？」）
  //   お客様がはっきり電話を頼んでいるので他の場面より先に見る（「物件の事で聞きたい事がありますのでお手隙の際電話いけますか？」も電話）。
  //   実データ（200日・お客様の「電話」を含む発言271件）: 検出30件でスタッフは「お手隙の際にお電話おかけください」等。
  //   電話番号・管理会社から電話があった報告・他所への電話・「電話は大丈夫です」は外す（phone-call customerRequestsPhoneCall）
  if (customerRequestsPhoneCall(msg)) {
    return ev({ scene: "S10_phone_request", candidateAction: "phone_call", checkPattern: null, timing: "now", chained: null, reasonCode: "phone_request" });
  }

  // 2026-09-17 竹内（a🤫 事例）「この場合 AIX の物件確認したの室内写真を確認したのところから送る形となる」:
  //   S11 こちらが送った物件（建物）について、別の部屋・もっと広い部屋・間取りを聞かれた場面。
  //   9/17 18:17「この物件のいちばん広い部屋ありますか？」→ 18:42 実送信 [間取り図]＋「1番広いお部屋（65.02）の間取りとなります！！／
  //   こちらのタイプのお部屋は305号室・205号室となります！！」＝管理会社に空室を確認する場面ではなく、手元の資料から送る場面。
  //   旧: 「この物件」＋「ありますか」で S1 に当たり、AIX【確認します】（宛先が管理会社の空室確認依頼）が出ていた。
  //   「もっと広い部屋で探してほしい」は物件探しなので除く。こちらが物件を送っている会話だけ（新しい物件の URL・画像が同時に来た時は S1）
  //   内覧希望（「メロディハイムの別の部屋も拝見したいです」）は S4 内覧のまま＝資料ではなく実際に見たい話なので除く
  // 2026-09-23 竹内「室内の写真が欲しいといわれたら AIX の物件確認したの室内写真確認したのピッカーから送る形。ちゃんとここはブレインで判断できるように」:
  //   S11 の語彙を「室内の写真・動画・室内イメージURL の依頼」まで広げる（room-photo-request.isRoomPhotoRequest・四者同名）。
  //   実データ（365日・広い候補149通を全部読んだ・検出28通）: スタッフの返しの多数派は室内イメージURL／画像を送る（AIX ピッカー＋手書きで同じ形）、
  //   次が撮影して後日送る、建築中等の理由付き。根拠なしの「ご用意出来ていない」断定は 0通。ブレインの interior_photo の提案は 0回だった。
  //   「内見の動画欲しい」は内覧希望ではなく写真の依頼（内見・内覧＋動画・写真 の語を外してから内覧希望を見る）。
  //   新しい物件の URL・画像が一緒に来た時は従来どおり S1（募集状況の確認が先）。入居日の質問が一緒なら S2 を優先（管理会社への確認が要る）。
  //   こちらが物件を送っている会話、またはお客様が物件を特定している時だけ（持込物件「〇〇の部屋の写真ありますか」は specified で通る）
  // 2026-10-20 竹内さん（P1 398b9781・ゆいとさん「ここ何部屋空いてますか？」）: 建物の募集中の号室・部屋数の問い →
  //   AIX【物件について→募集号室について】（募集一覧・物件ページで見た号室・間取り・家賃を返す＝候補の網・判断はブレイン）。
  //   こちらが物件を送っている会話か、お客様が物件を指した時だけ（新しい物件の URL・画像が一緒の時は下の S1＝募集状況の確認が先）。切替 AIX_NEW_PICKERS_1020=on の時だけ
  if (aixNewPickers1020Enabled() && isRoomVacanciesQuestion(msg) && !o.hasCustomerImage && !AVAILABILITY_URL_RE.test(msg)
    && ((o.sentPropertyCount ?? 0) > 0 || specified)) {
    return ev({ scene: "S11_other_room", candidateAction: "property_check_result", checkPattern: "room_vacancies", timing: "now", chained: null, reasonCode: "room_vacancies_question", propertySpecifiedBy: specBy ?? "context" });
  }
  if (isRoomPhotoRequest(msg) && !o.hasCustomerImage && !AVAILABILITY_URL_RE.test(msg)
    && !VIEWING_INTENT_RE.test(stripPhotoWordsForViewing(msg)) && !(MOVEIN_Q_RE.test(msg) && moveInAsked(msg))
    && ((o.sentPropertyCount ?? 0) > 0 || specified || PROPERTY_NAME_LIKE_RE.test(msg))) {
    return ev({ scene: "S11_other_room", candidateAction: "property_check_result", checkPattern: "interior_photo", timing: "now", chained: null, reasonCode: "room_photo_request", propertySpecifiedBy: specBy ?? (PROPERTY_NAME_LIKE_RE.test(msg) ? "property_word" : "context") });
  }
  if (OTHER_ROOM_LAYOUT_Q_RE.test(msg) && !OTHER_ROOM_SEARCH_RE.test(msg) && !VIEWING_INTENT_RE.test(msg)
    && !AVAILABILITY_URL_RE.test(msg) && !o.hasCustomerImage
    && ((o.sentPropertyCount ?? 0) > 0 || specified)) {
    return ev({ scene: "S11_other_room", candidateAction: "property_check_result", checkPattern: "interior_photo", timing: "now", chained: null, reasonCode: "other_room_layout_question", propertySpecifiedBy: specBy ?? "context" });
  }

  // S1 空室確認: 旧 P0（画像/URL＋指名語、URLのみ・画像のみ）＋ 文字だけの空室質問で物件が特定できる場合
  const hasPropertyUrl = AVAILABILITY_URL_RE.test(msg);
  // 2026-09-22 竹内（𝓡さん事例）: こちらが送った物件のスクショの送り返しは物件の指名（空室確認）ではない。
  //   実送信（送り返し9回）で募集状況確認は0回。空室を言葉で聞かれた時だけ下の availability_question（お客様の言葉だけで見る）
  const ownReturned = !!o.ownPropertyReturnedAll;
  if (!ownReturned && (o.hasCustomerImage || hasPropertyUrl)) {
    const urlOnly = hasPropertyUrl && msg.replace(/https?:\/\/\S+/g, "").trim().length <= 10;
    const imageOnly = o.hasCustomerImage && msg.length <= 10;
    if ((AIX_NOMINATION_RE.test(msg) && !slotQuestion) || urlOnly || imageOnly) {
      return ev({ scene: "S1_vacancy", candidateAction: "property_check_result", checkPattern: null, timing: "after_confirm", chained: estimateDeclare ? "estimate_sheet" : null, reasonCode: "property_nomination", propertySpecifiedBy: specBy });
    }
  }
  // S9 初期費用の中身の質問 → 初期費用について（2026-09-15 竹内・ゆうこ事例）
  //   「家賃だけ払ったら住めるんですか？」「例えばこの場合家賃と管理費を先振り込んだら住めるってことですか？」は
  //   「入居できますか」で S2 入居日・「この物件…ですか」で S1 空室に当たりうるので、それらより先に見る（URL・画像の S1 の後）。
  //   前提は見積る物件があること（送付物件・見積書の後・物件の特定）。物件が1件も無い一般的な質問は本文（初期費用を抑える一文）。
  //   安さへの不安（S8）・見積書の後の総額の確認（S6'）は、そちらの場面を優先する
  //   実データ（240日・誤検出を除いた後）: スタッフは御見積書の項目（鍵交換は含む・火災保険は別途・日割家賃は入居日次第）で答えていた
  // 2026-09-30 みこと事例: 手続きの質問（審査の期間・入居までの流れ・必要書類）だけの連投か（下の S9・S3・S1 の誤当たりを外す）。
  //   「審査はどのくらいかかりますか」の「かかりますか」が費用の中身（S9）に、「この物件の審査…ですか」が募集状況（S1）に当たるため。
  //   費用の語・空きの語が同じ連投にある時は従来どおりその場面を見る
  const procedureOnly = isProcedureReplyText(msg);
  const procedureNoCost = procedureOnly && !/費用|家賃|敷金|礼金|保険|料金|お金|金額|円/.test(msg);
  if (!procedureNoCost && customerAsksCostComposition(msg) && !customerDoubtsCheapness(msg)
    && (hasEstimateBefore(o) || (o.sentPropertyCount ?? 0) > 0 || specified)
    && !(hasEstimateBefore(o) && customerConfirmsEstimateTotal(msg))) {
    return ev({ scene: "S9_cost_breakdown", candidateAction: "cost_breakdown", checkPattern: null, timing: "now", chained: null, reasonCode: "cost_breakdown_question", propertySpecifiedBy: specBy });
  }
  // S2 入居日（物件あり）/ S3 審査（物件あり）: 「この物件の〜ですか？」は募集状況の質問形にも当たるので、文字だけの S1 より先に見る
  //   check_pattern は退去予定の物件でも mgmt_move_in（入居可能日）。2026-09-14 竹内（あい事例）:
  //   AIX の vacate_date は「退去予定日＋内覧解禁日」の案内、mgmt_move_in は「〇月退去予定の為 最短で〇〇にご入居出来る予定」＝入居日の答え。
  //   実データ（120日）: 入居日の質問の後に押された確認したは mgmt_move_in 4件（退去予定の物件2件を含む）・vacate_date 0件
  //   物件の語が無くても直前のスタッフ発言が1つの物件の見積書・確認結果ならその物件の質問（lastStaffTurnFocus。入居時期を伝え済みなら本文で答える）
  //   context は退去予定の物件の時だけ（入居日が退去日とクリーニング次第で、管理会社に確認しないと分からない）。
  //   実データ（120日）: 即入居・クリーニング中の物件の入居日の質問はスタッフが本文で答えた（context で拾える4件すべて本文／確認します）
  // 2026-10-18 竹内さん 10/18「ライフラインを聞かれた時の返信は『別途ご案内させて頂きます』の約束→答えは AIX【確認した（条件・交渉）→ライフラインについて】」。
  //   入居日の質問（「水道の開栓は入居日と同時に…」）より先に見る。物件の特定は要らない（申込・契約の後の手続きの話）。戻す AIX_MGMT_LIFELINE=off
  if (aixMgmtLifelineEnabled() && isLifelineQuestion(msg)) {
    return ev({ scene: "S3_screening", candidateAction: "property_check_result", checkPattern: "mgmt_lifeline", timing: "after_confirm", chained: null, reasonCode: "lifeline_question", propertySpecifiedBy: specBy ?? "context" });
  }
  if (MOVEIN_Q_RE.test(msg)) {
    const focus = specified || o.propertyStatus !== "move_out_scheduled" || !moveInAsked(msg) ? null : lastStaffTurnFocus(o.recentMessages);
    const by = specBy ?? (focus?.focus && !focus.moveInTold ? "context" : null);
    // 2026-12-11 竹内さん（58ae93f3・AIX_MOVEIN_ABOUT_PICKER 既定 off）: 退去予定でない物件は about_move_in・now（AIX【物件について→入居日について】を直接）。off・退去予定は今まで通り
    const mp = moveInScenePattern(o.propertyStatus);
    if (by) return ev({ scene: "S2_move_in", candidateAction: "property_check_result", checkPattern: mp.checkPattern, timing: mp.timing, chained: estimateDeclare ? "estimate_sheet" : null, reasonCode: "move_in_question", propertySpecifiedBy: by });
  }
  // 2026-09-16 竹内（カイナ事例）「管理会社に確認したに代理契約についてのピッカーを作る。この場合 確認した（条件・交渉）から返信する形とする」:
  //   お客様が代理契約（ご本人以外が契約者になる契約）の可否を聞いた・確認を依頼した → 管理会社に確認して AIX【確認した（条件・交渉）→代理契約】で報告する。
  //   保証会社・審査より先に見る（「親御様連帯保証人につけますと…代理契約可能です」は代理契約が主題）。
  //   「代理契約できる物件ありますでしょうか？」は物件を探す依頼なので除く（物件ピックアップの場面）。
  //   物件が特定できなくても、こちらが送った物件があればその物件の代理契約の質問（実データ: カイナ・タクミ・yasuki とも直前の送付物件について）
  if (PROXY_CHECK_REQUEST_RE.test(msg) && !PROXY_SEARCH_RE.test(msg) && (specified || (o.sentPropertyCount ?? 0) > 0)) {
    return ev({ scene: "S3_screening", candidateAction: "property_check_result", checkPattern: "mgmt_proxy", timing: "after_confirm", chained: null, reasonCode: "proxy_contract_question", propertySpecifiedBy: specBy ?? "context" });
  }
  // 2026-10-18 竹内さん 10/16「二人入居を聞かれたら、まず物件ごとに違うので管理会社に確認と約束→答えは AIX【管理会社に確認した】の新しいピッカーから返信」（代理契約と同じ形）。
  //   戻す AIX_MGMT_TWO_PERSON=off
  if ((process.env.AIX_MGMT_TWO_PERSON ?? "").trim().toLowerCase() !== "off" && TWO_PERSON_CHECK_REQUEST_RE.test(msg) && !TWO_PERSON_SEARCH_RE.test(msg) && !isConditionFormMessage(msg) && (specified || (o.sentPropertyCount ?? 0) > 0)) {
    return ev({ scene: "S3_screening", candidateAction: "property_check_result", checkPattern: "mgmt_two_person", timing: "after_confirm", chained: null, reasonCode: "two_person_question", propertySpecifiedBy: specBy ?? "context" });
  }
  // 2026-10-20 竹内さん（P1 ec545624・「13階は何人待ちですか？」）「管理会社に確認したところに申込状況についてのピッカーを作り、そこから返信する」:
  //   ほかの方の申込の有無・何番手・何人待ちの問い → 確認の約束の後に AIX【管理会社に確認した→申込状況について】（候補の網・判断はブレイン）。
  //   こちらが物件を送っている会話か、お客様が物件を指した時だけ。切替 AIX_NEW_PICKERS_1020=on の時だけ
  if (aixNewPickers1020Enabled() && isApplicationStatusQuestion(msg) && !o.hasCustomerImage && !AVAILABILITY_URL_RE.test(msg)
    && ((o.sentPropertyCount ?? 0) > 0 || specified)) {
    return ev({ scene: "S3_screening", candidateAction: "property_check_result", checkPattern: "mgmt_application_status", timing: "after_confirm", chained: null, reasonCode: "application_status_question", propertySpecifiedBy: specBy ?? "context" });
  }
  // 2026-09-30 竹内（みこと 15:14「それと審査の件ですがこの物件の管理会社はどこですか？？」）
  //   「管理会社の名前は『確認した』から送るようにする。物件確認したじゃなくて。物件確認したと確認したがごっちゃになっている」:
  //   管理会社そのもの（名前・どこ・連絡先）の質問 → AIX【確認した（条件・交渉）→管理会社について】（check_pattern=mgmt_company）。
  //   旧: 「この物件」＋「ですか」の形だけで下の S1 募集状況（availability_question）に当たり、AIX【物件確認した（募集状況）】になっていた。
  //   物件を指していなくても、こちらが送った物件があればその物件の管理会社の質問（07-23 d3245ba7「こちらの管理会社ってどこになりますか？」）。
  //   同じ連投で物件を持ち込んだ（URL・画像）時は上の S1（募集状況の確認が先）。空き・募集状況も同じ連投で聞いた時は下の S1 のまま
  //   （物件確認したの報告に答えを添えられる）。保証会社そのものの質問が一緒の時は下の AIX【保証会社について】を先に見る。
  //   実送信（365日・当たり7通）: スタッフは全部本文で社名を答えた（AIX を押した回 0）＝ピッカーが無かった。資料の名前を返信で言い切らず、
  //   スタッフが資料・管理会社で確かめた名前を AIX から送る形にする（scripts/audit-check-button-split.ts）
  if (MGMT_COMPANY_Q_RE.test(msg) && !o.hasCustomerImage && !AVAILABILITY_URL_RE.test(msg) && !AVAILABILITY_EXPLICIT_RE.test(msg)
    && !(SCREENING_Q_RE.test(msg) && GUARANTOR_Q_RE.test(msg)) && (specified || (o.sentPropertyCount ?? 0) > 0)) {
    return ev({ scene: "S3_screening", candidateAction: "property_check_result", checkPattern: "mgmt_company", timing: "after_confirm", chained: null, reasonCode: "mgmt_company_question", propertySpecifiedBy: specBy ?? "context" });
  }
  // 2026-09-15 竹内（YUYA 事例）: お客様が保証会社そのもの（どこか・緩いか・種類）を尋ねた時は AIX【保証会社について】（物件ごとの会社名・種類を一覧で）。
  //   実データ（240日）: 保証会社・審査の質問の後に 物件確認した→保証会社 が押されたのは1件だけで、「保証会社は緩そうなところでしょうか？」（物件を指す語なし・
  //   送付済み物件5件）への実送信は保証会社の一覧（YUYA 17:27/17:31）だった。物件を指していなくても、こちらが送った物件があればその物件の保証会社の質問。
  //   審査の通りやすさだけの質問（「審査厳しいですか」）は従来どおり 物件確認した→保証会社
  // 2026-09-30 竹内（みこと「審査通るまでどのくらいの期間見といたらいいですか？」）「この場合は AIX の確認したではない…返信すれば大丈夫」:
  //   審査の期間・入居までの期間と流れ・必要書類（手続きの質問）は管理会社に確認する話ではない → S3（審査・保証会社の確認）にしない。
  //   「審査通るまで」「保証会社の審査はどのくらい」は SCREENING_Q_RE の「審査通」「保証会社の審査」に当たるので、ここで外す。
  //   通りやすさ・保証会社そのもの（どこ・種類）が同じ連投にある時は従来どおり（procedure-question isProcedureReplyText が false）。
  //   実送信（365日・当たり22通）: スタッフは全部本文で答え、物件確認した／確認します／保証会社について を押した回は 0（scripts/audit-procedure-question.ts）
  if (!procedureOnly && SCREENING_Q_RE.test(msg) && GUARANTOR_Q_RE.test(msg) && (specified || (o.sentPropertyCount ?? 0) > 0)) {
    return ev({ scene: "S3_screening", candidateAction: "guarantor_info", checkPattern: null, timing: "after_confirm", chained: null, reasonCode: "guarantor_question", propertySpecifiedBy: specBy ?? "context" });
  }
  if (!procedureOnly && SCREENING_Q_RE.test(msg) && specified) {
    return ev({ scene: "S3_screening", candidateAction: "property_check_result", checkPattern: "mgmt_guarantor", timing: "after_confirm", chained: null, reasonCode: "screening_question", propertySpecifiedBy: specBy });
  }
  // 2026-11-05 作業員7（弱い所 343・q332）: お客様自身の事情（無職・夜職 等）で借りられるかの問いは空室の問いにしない（判断はブレインに返す・既定 off OWN_SITUATION_NOT_VACANCY=on）
  //   竹内さんの実送信は AIX【電話】（審査の打ち合わせ）1通。本番90日の監査は own-situation-question.ts の頭
  if (!slotQuestion && specified && !(procedureOnly && !AVAILABILITY_EXPLICIT_RE.test(msg) && !AVAILABILITY_URL_RE.test(msg))
    && !(ownSituationNotVacancyOn() && !AVAILABILITY_URL_RE.test(msg) && isOwnSituationRentQuestion(msg))
    && detectAvailabilityCheckContext(ownReturned ? normalizeCustomerText(msg) : msg)) {
    return ev({ scene: "S1_vacancy", candidateAction: "property_check_result", checkPattern: null, timing: "after_confirm", chained: estimateDeclare ? "estimate_sheet" : null, reasonCode: "availability_question", propertySpecifiedBy: specBy });
  }

  // S8 費用の安さへの不安・疑問 → 初期費用を説明（2026-09-12 竹内・あや事例）
  //   あや「仲介手数料無しで大丈夫でしょうか？…初期費用31万…安いのには何か理由があるのでしょうか？」は「初期費用」を含むため
  //   見積の判定（S6・estimateVerdict=declare）に当たり、ブレインが 見積書送る を選んでいた。見積の判定より先に見る。
  //   実データ（200日）: 検出3件（あや・𝓡・みこと）全てでスタッフは仕組み（仲介手数料0円・広告料の還元）を説明した。値引きの相談は含めない
  if (customerDoubtsCheapness(msg)) {
    return ev({ scene: "S8_cost_doubt", candidateAction: "cost_explain", checkPattern: null, timing: "now", chained: null, reasonCode: "cost_doubt" });
  }
  // S6' 見積書の後の総額・追加分の確認 → 追加分を反映した御見積書を送り直す（customerConfirmsEstimateTotal の根拠参照）
  if (hasEstimateBefore(o) && customerConfirmsEstimateTotal(msg)) {
    return ev({ scene: "S6_estimate", candidateAction: "estimate_sheet", checkPattern: null, timing: "now", chained: null, reasonCode: "estimate_amount_confirm" });
  }

  // S4' 内覧の別日程の問い合わせ（内覧日調整を送った後の「それ以外だと何日になりますか？」「土日は可能ですか」）→ 内覧日調整
  //   2026-09-12 竹内・愛乃事例。条件変更（S7「〜でも大丈夫」）より先に見る。具体的な日時の指定＋依頼（S5・待ち合わせ）は除く
  if (hasViewingInviteBefore(o) && VIEWING_DATE_ALT_RE.test(msg) && !(TIME_SPEC_RE.test(msg) && TIME_REQUEST_RE.test(msg)) && !VIEWING_DAY_COMMIT_RE.test(msg)) {
    return ev({ scene: "S4_viewing", candidateAction: "viewing_invite", checkPattern: null, timing: "now", chained: null, reasonCode: "viewing_date_alternative" });
  }
  // S4'' 内覧の案内の後、お客様が日にちだけを提案・問い合わせ（「本日は厳しいので18日はどうでしょうか？」2026-09-15 隼斗事例）
  //   → 内覧へ（内覧日指定あり: その日の空き時間を返す）。時刻まで指定した依頼（S5 待ち合わせ）・入居や契約の日にちは除く
  if (hasViewingInviteBefore(o) && VIEWING_DATE_PROPOSAL_RE.test(msg) && !VIEWING_DATE_NON_VIEWING_RE.test(msg) && !TIME_SPEC_RE.test(msg) && !VIEWING_DAY_COMMIT_RE.test(msg)) {
    return ev({ scene: "S4_viewing", candidateAction: "viewing_invite", checkPattern: null, timing: "now", chained: null, reasonCode: "viewing_date_proposal" });
  }

  // S6 見積（verdict が declare の時のみ。語出現では出さない）
  if (estimateDeclare) {
    return ev({ scene: "S6_estimate", candidateAction: "estimate_sheet", checkPattern: null, timing: "now", chained: null, reasonCode: `estimate_${v?.trigger ?? "declare"}`, echoPayment: false });
  }
  if (v?.mode === "echo_only" && AIX_PAYMENT_INTENT_RE.test(msg)) {
    return ev({ scene: "S6_estimate", candidateAction: "estimate_sheet", checkPattern: null, timing: "now", chained: null, reasonCode: "estimate_echo_payment", echoPayment: true });
  }

  // S7 条件変更
  //   2026-09-30: 「パスポートでも大丈夫でしょうか？」（07-29 b771af1f・本人確認書類の質問）は条件の変更ではない（条件の語が無い手続きの質問は外す）
  if (AIX_CONDITION_CHANGE_RE.test(msg) && !(procedureOnly && !/家賃|万|エリア|駅|間取り|築|広さ|㎡|階|区|徒歩|ペット|駐車/.test(msg))) {
    return ev({ scene: "S7_condition_change", candidateAction: "property_send", checkPattern: null, timing: "now", chained: null, reasonCode: "condition_change" });
  }

  // S5 日時の指定（viewing_invite を送った後の「9/9の15時からお願いします」）
  //   2026-10-02 ⑫ 20巡（meeting_date_34）: 電話のボタンの後の「14:30-15:00くらいに掛けても大丈夫でしょうか？」は電話の時刻で内覧の時刻ではない
  //   （スタッフの実送信は「大丈夫です😊！！お手隙のタイミングでお電話おかけください！！」の手打ち）→ 電話・通話・掛ける の語がある時は待ち合わせにしない
  if (TIME_SPEC_RE.test(msg) && TIME_REQUEST_RE.test(msg) && hasViewingInviteBefore(o) && !/電話|通話|掛け(?:て|ても|ます|れ)|かけ(?:ても|て(?:も)?(?:大丈夫|よろし|いい))/.test(msg)) {
    return ev({ scene: "S5_time_spec", candidateAction: "meeting_place", checkPattern: null, timing: "now", chained: null, reasonCode: "time_spec_after_viewing_invite" });
  }

  // S4 内覧希望（退去予定/入居中は現地内覧不可のため対象外。ただし退去予定の話の後にスタッフが内覧を案内していれば内覧の場面＝2026-09-15 隼斗事例）
  // 2026-10-18 弱い所B（q166）: 他社で内覧する物件を弊社で申込めるかの質問は内覧の希望ではない（会社の事実 other_company_viewing で答える番）＝内覧の材料にしない。戻す OTHER_AGENT_VIEWING=off
  if ((VIEWING_INTENT_RE.test(msg) || slotQuestion) && !isOtherAgentViewingApplyQuestion(msg) && ((o.propertyStatus !== "move_out_scheduled" && o.propertyStatus !== "occupied") || o.viewingReleased)) {
    return ev({ scene: "S4_viewing", candidateAction: "viewing_invite", checkPattern: null, timing: "now", chained: null, reasonCode: slotQuestion ? "viewing_slot_question" : "viewing_intent" });
  }
  return null;
}

/** 確認が要る質問の場面（本文で「確認いたします」を認める根拠） */
export function isConfirmationScene(e: AixSceneEvidence | null | undefined): boolean {
  return !!e && (e.scene === "S1_vacancy" || e.scene === "S2_move_in" || e.scene === "S3_screening");
}

/**
 * お客様から物件確認（募集状況・入居日・審査）の依頼があったか。
 * 2026-09-12 竹内「物件確認したもお客さんから物件確認の依頼があった場合となる」:
 *   物件確認タスク（→ AIX「物件確認した」）の自動作成はこの判定が true の時だけ。
 *   旧: こちらが物件ピックアップ/物件オススメを送った直後に「次の工程」として自動作成 → 60日で 396件中 371件がこれ（依頼なし）。
 * 見るのは「スタッフが今応えようとしている顧客の発言」＝末尾のスタッフ発言を除いた、最後の顧客発言のまとまりだけ（古い依頼で再作成しない）。
 * 判定は本文の安全と同じ detectAixSceneEvidence / isConfirmationScene（S1 空室・S2 入居日・S3 審査）を使う（四者同名）。
 */
export function customerRequestedPropertyCheck(o: {
  /** oldest-first */
  recentMessages: ReadonlyArray<{ sender: string; text?: string | null }>;
  /** 送付物件数（省略時は URL を含むスタッフ発言数で近似。「こちら」「2件目」等の指示語を物件の特定として認めるため） */
  sentPropertyCount?: number;
}): boolean {
  const msgs = [...o.recentMessages];
  while (msgs.length && msgs[msgs.length - 1].sender !== "customer") msgs.pop();
  const turn: string[] = [];
  let hasCustomerImage = false;
  for (let i = msgs.length - 1; i >= 0 && msgs[i].sender === "customer"; i--) {
    const t = (msgs[i].text ?? "").trim();
    // 2026-10-01: 物件以外の見出しの画像（ペット・手続きの画面・本人確認書類 等）は持ち込みに数えない
    if (/^\[画像\]/.test(t)) { if (isPropertyCandidateImage(t)) hasCustomerImage = true; }
    else if (t) turn.unshift(t);
  }
  if (!turn.length && !hasCustomerImage) return false;
  const text = turn.join("\n");
  const sentPropertyCount = o.sentPropertyCount
    ?? o.recentMessages.filter((m) => m.sender === "staff" && /https?:\/\//.test(m.text ?? "")).length;
  // ① 募集状況・入居日・審査の質問（本文の安全と同じ判定）
  const propertyStatus = MOVE_OUT_PATTERN.test(moveOutEvidenceFromMsgs(msgs)) ? "move_out_scheduled" as const : "unknown" as const;
  if (isConfirmationScene(detectAixSceneEvidence({ latestCustomerTurn: text, hasCustomerImage, sentPropertyCount, recentMessages: msgs, propertyStatus }))) return true;
  if (isConditionFormMessage(text)) return false;
  // お客様が自分で送る予告（まだ物件は届いていない）は依頼ではない（届いた時に判定する）
  if (!hasCustomerImage && !AVAILABILITY_URL_RE.test(text) && CUST_WILL_SEND_SELF_PRED(text).yes) return false;
  const specBy = propertySpecifiedBy(text, { hasCustomerImage, sentPropertyCount });
  // ② お客様が物件そのもの（画像・URL・号室）を送ってきた → 募集状況の確認と御見積書が業務の流れ（竹内 2026-09-10）
  if (specBy === "image" || specBy === "url" || specBy === "room_no") return true;
  // ③ 物件を指して（この物件・こちら・2件目 等）初期費用・見積・内覧・確認を頼んだ
  const pointsAtProperty = specBy === "which_room" || specBy === "demonstrative" || SPECIFIC_PROPERTY_RE.test(text);
  return pointsAtProperty && PROPERTY_REQUEST_RE.test(text);
}
/** 特定の物件を指す語（「物件」「マンション」単独の探索依頼は含めない） */
const SPECIFIC_PROPERTY_RE = /(?:この|こちらの|その|さっきの|先ほどの)(?:物件|お?部屋)|物件資料/;
/** 物件についての依頼語 */
const PROPERTY_REQUEST_RE = /確認(?:して|お願い|頂け|いただけ|でき|出来)|知りたい|教えて|いくら|初期費用|見積|内覧|内見|見学|住所|気にな/;
