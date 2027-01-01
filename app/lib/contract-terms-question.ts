// app/lib/contract-terms-question.ts（純関数・DB/ネットに触れない）
// お客様が送った物件の「契約条件」（礼金・敷金・フリーレント・保証会社・保証人・入居時期／退去予定・駐車場・管理会社）を聞いた時に、
// 資料（property_pickups.terms / image_lines / pdf_text・image_details.lines）の該当の所だけ読んで、本文で答えてよいか／AIX【確認した】かを決める。
//
// 2026-10-08 竹内（8巡目）「資料に書いてある事は返信の本文で答えて良い（大丈夫 答えて良い）」
//   礼金・敷金・フリーレント・保証会社・退去予定日・駐車場・保証人不要（緊急連絡先で審査）・管理会社（元付）など。
//   設備（equipment-question.ts）・手続き（procedure-question.ts）と同じ形: 質問の種類を純関数で判定 → 対象の物件 → 資料の該当の所だけ。
//   資料に無い事は今まで通り AIX【物件確認した／確認した】。
//   証拠（scripts/audit-r8-contract-terms.ts）: スタッフの手打ち 60日で礼金212通・退去120・保証会社46・フリーレント30・駐車場21・緊急連絡先15。
import { readMoveInMaterial, moveInDocRouteOf } from "./procedure-question";
import { moveInDocRouteLine, moveInDocRouteHeadAdd, type MoveInCase } from "./movein-doc-route"; // 2026-12-31 作業員W1（#2168・竹内さん 7b576a28・AIX_MOVEIN_DOC_ROUTE 既定 off）: 入居の分かれ道の表（off は1字も変えない）
import { guarantorFromMaterial } from "./guarantor-material";
import { GUARANTOR_TYPE_SHORT, guarantorTypeForText } from "./guarantor-companies";
import type { StaffFreeRentFact } from "./staff-free-rent";
import { readSheetVacancy, sheetVacancyFieldsEnabled, vacateMonthDay } from "./sheet-vacancy";
import { moveInEstimateFromVacate, MOVE_IN_ESTIMATE_HOW } from "./vacate-move-in-estimate";
import { TWO_PERSON_CHECK_REQUEST_RE, TWO_PERSON_SEARCH_RE } from "./scene-patterns";

export type ContractTermTopic =
  | "key_money" | "deposit" | "free_rent" | "guarantor_company" | "guarantor_person" | "move_in" | "parking" | "management_company" | "two_person"
  // 2026-11-11 作業員1（弱い所 564）: ペットの可否・清掃費（CONTRACT_TERMS_PET_CLEANING=on の時だけ拾う）
  | "pet" | "cleaning_fee";

export const CONTRACT_TERM_LABEL: Record<ContractTermTopic, string> = {
  key_money: "礼金", deposit: "敷金", free_rent: "フリーレント", guarantor_company: "保証会社", guarantor_person: "保証人",
  move_in: "入居時期・退去予定", parking: "駐車場", management_company: "管理会社", two_person: "二人入居",
  pet: "ペット", cleaning_fee: "清掃費（クリーニング費用）",
};

/**
 * 2026-11-11 作業員1（弱い所 564「資料・決まりで答えられる質問をブレインが AIX にする」14日 aix_but_text 18番のうち 10番）:
 *   実物 10597「室内清掃費ってつけないんですかね？」→ ブレインは AIX【物件確認した】、竹内さんは資料（特記事項「退去時ハウスクリーニング代として40,000円(税別)、
 *   エアコンクリーニング代として20,000円(税別)」）のとおり返信「室内清掃費用は入居時の負担ではなく退去時に…¥40,000円（税別）と…¥20,000円（税別）が発生いたします！！」。
 *   ペットの可否も資料（「ペット: ペット相談（小型犬、猫可）」「【条件】 ペット相談…」）に書いてある事が多いのに、今までは「不可」だけ答えていた（procedure-question）。
 *   資料に書いてあれば資料の事実で答え、無い・言い切れない（お客様の動物・頭数が資料に無い）時は AIX【確認した】（スタッフしか知らない事は AIX・KB P0 ca55d42b）。
 *   既定 off（入れる CONTRACT_TERMS_PET_CLEANING=on）。on の時は「確認した」系（procedure-question）のペットは brain-core で外す（道を2つにしない）
 */
export function contractTermsPetCleaningOn(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean {
  return (env.CONTRACT_TERMS_PET_CLEANING ?? "").trim().toLowerCase() === "on";
}
/** ペットの可否の問い（「ここは犬のみですか？」「猫飼えますか」「ペット可ですか」）。探す条件（ペット可の物件ありますか）は NOT_MATERIAL_RE が外す */
const PET_TOPIC_RE = /(?:ペット|猫|ねこ|ネコ|犬|わんちゃん|ワンちゃん|うさぎ|ウサギ|ハムスター|インコ|フェレット)[^。\n]{0,12}(?:飼|可|OK|大丈夫|いけ|相談|住め|一緒|のみ|だけ|ですか|でしょうか|は\?)/;
/** 清掃費・クリーニング費用の問い（「室内清掃費ってつけないんですかね？」「退去時の費用はかかりますか」） */
const CLEANING_TOPIC_RE = /(?:清掃|クリーニング|エアコン洗浄)(?:費用?|代金?|料)?[^。\n]{0,12}(?:いくら|かかり|かかる|必要|要り|いります|あります|ある\?|つけ|付け|入って|入り|退去|入居時|契約時|ですか|でしょうか|ですかね|は\?)|退去(?:時|の際|する時|するとき)[^。\n]{0,12}(?:費用|お金|金額|いくら|かかり|かかる|請求)/;
/** 見積書の中身の問い（クリーニング代が見積の中に入っているか等）は AIX【初期費用について】の側（cost-breakdown）＝清掃費の網に入れない */
const CLEANING_ESTIMATE_RE = /見積|初期費用|内訳|合計|総額|トータル/;

/**
 * 2026-10-18 竹内さん 10/18「二人入居は資料に記載があり判断できれば即答」（10/16 の確認の約束 proxy_two_person_check は書いていない時だけ）。
 *   資料（売上サポの行の文字層・送った資料の読み取りの行）に「二人入居可／不可」がある時は本文で答える。代理契約は「交渉」のまま（ここでは扱わない）。
 *   戻す TWO_PERSON_MATERIAL_ANSWER=off（質問を拾わない＝10/16 の確認の約束だけ）
 */
export function twoPersonMaterialAnswerEnabled(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean {
  return (env.TWO_PERSON_MATERIAL_ANSWER ?? "").trim().toLowerCase() !== "off";
}
/** 資料の「二人入居可」（可・可能・OK だけ。「相談」は言い切れない＝確認）
 *   2026-10-18 確かめる人: 「二人入居可否：要確認」「二人入居可（要相談）」「二人入居可能か」を可と読んでいた → 可否・か・（要）相談・要確認が続く時は読まない */
const TWO_PERSON_OK_RE = /(?:二|2)人入居(?:可能|可(?!能)|OK)(?![不否か]|\(?(?:要|応)?相談|\(?要確認)/i;
/** 資料の「二人入居不可」「単身者限定」等（「ルームシェア不可」は二人入居の不可ではない＝見ない） */
const TWO_PERSON_NG_RE = /単身(?:者)?(?:限定|専用|のみ)|(?:二|2)人入居(?:不可|NG)|(?:1|一)人(?:入居)?(?:専用|限定)/i;
/** 資料の文字から二人入居の可否（可と不可が両方ある・どちらも無い時は null＝管理会社に確認） */
export function readTwoPersonMaterial(lines: ReadonlyArray<string | null | undefined> | null | undefined, pdfText: string | null | undefined): { verdict: "可" | "不可"; evidence: string } | null {
  const text = [...(lines ?? []).map((l) => String(l ?? "")), String(pdfText ?? "")].join("\n").normalize("NFKC").replace(/[ \t]+/g, "");
  const ng = TWO_PERSON_NG_RE.exec(text);
  const ok = TWO_PERSON_OK_RE.exec(text);
  if (ng && ok) return null;
  if (ng) return { verdict: "不可", evidence: ng[0] };
  if (ok) return { verdict: "可", evidence: ok[0] };
  return null;
}

// ═════════════════════════════════════════════════════════════════════════════
// 1. 質問の検出（1文ずつ・質問の形がある文だけ）
// ═════════════════════════════════════════════════════════════════════════════

// 2026-10-08 実物（scripts/audit-r8-contract-terms.ts・90日）で読んだ事: 語だけで拾うと多くは「この物件の値」の質問ではない
//   ＝交渉（礼金どうにもならない／下げる／フリーレントつけれる）・条件の言い直し（敷金礼金なしの物件は少ない？）・一般の意味（保証会社というのは）・
//   近くの駐車場（会社の事実）・SUUMO の URL の「FR301」。→ 項目ごとに「値を聞く形」が語の近くにある文だけ。交渉・探す・意味は外す。
const TOPIC_RES: Array<[ContractTermTopic, RegExp]> = [
  ["key_money", /礼金[^。\n]{0,10}(?:いくら|何ヶ月|何か月|かかり|かかる|必要|要り|いります|あります|ある\?|ですか|でしょうか|は\?)/],
  ["deposit", /(?:敷金|保証金)[^。\n]{0,10}(?:いくら|何ヶ月|何か月|かかり|かかる|必要|要り|いります|あります|ある\?|ですか|でしょうか|は\?)/],
  ["free_rent", /フリーレント[^。\n]{0,10}(?:あり|有り|ある|付い|つい|付き|つき|ですか|でしょうか|何ヶ月|何か月|適用)/],
  // 10/08 竹内さんの決定A: 保証会社の種類・通りやすさの質問（「保証会社は緩そうなところでしょうか」）も資料の会社名で答える側に入れる（種類は表で確かな時だけ＝routeContractTerm）
  ["guarantor_company", /保証会社[^。\n]{0,8}(?:どこ|どちら|何|なに|どの|名前)|(?:どこ|どちら)[^。\n]{0,6}保証会社|保証料[^。\n]{0,8}(?:いくら|何%|何パーセント|どれ|何円)|保証会社[^。\n]{0,12}(?:緩|ゆる|甘|厳し|きつ|通りやす|通りにく|何系|種類|独立系|信販系|信用系)/],
  ["guarantor_person", /保証人[^。\n]{0,6}(?:不要|なし|無し|いら|必要|要り|要る|いります|なくて|無くて)|緊急連絡先(?:のみ|だけ)/],
  ["move_in", /退去予定日?[^。\n]{0,8}(?:いつ|何日|何月)|(?:いつ|何日|何月)[^。\n]{0,8}(?:から)?[^。\n]{0,6}(?:入居|住め|入れ|空く|空き|退去|引っ?越せ)|入居(?:可能)?(?:日|時期)[^。\n]{0,6}(?:いつ|何日|何月|ですか|でしょうか|分かり|わかり|決まって)|内覧(?:可能|でき)[^。\n]{0,4}(?:日|時期)[^。\n]{0,6}(?:いつ|ですか|でしょうか)/],
  ["parking", /(?:駐車場|駐輪場|バイク置き?場)[^。\n]{0,10}(?:あり|有り|ある|付い|つい|空き|空いて|いくら|料金|何台|ござい|でしょうか|ですか)|(?:車|バイク)[^。\n]{0,6}(?:停め|止め|置け)[^。\n]{0,6}(?:ますか|れますか|る\?|ますでしょうか)/],
  ["management_company", /管理会社[^。\n]{0,8}(?:どこ|どちら|何|なに|どの|名前)|(?:どこ|どちら)[^。\n]{0,6}管理会社|元付[^。\n]{0,6}(?:どこ|どちら)/],
  // 2026-10-18 竹内さん 10/18: 二人入居の可否の問い（探す条件・広さの相談は TWO_PERSON_SEARCH_RE で外す＝detectContractTermTopics）
  ["two_person", TWO_PERSON_CHECK_REQUEST_RE],
  ["pet", PET_TOPIC_RE],
  ["cleaning_fee", CLEANING_TOPIC_RE],
];
/** 交渉（下げる・付けられるか）・探す条件・一般の意味の文は「資料の値の質問」ではない（交渉の結果はスタッフだけが知る＝AIX） */
const NOT_MATERIAL_RE = /物件(?:で|を|は|が)?(?:何か)?(?:あり|探|ない|無い)|(?:マンション|アパート)(?:は|って|で)?(?:あり|ござい)|お部屋(?:で|を)?(?:あり|探)|希望|条件|であれば|なら|がいい|が良い|下げ|下が|安く|交渉|減額|値引|値下|調整|どうにも|どうにか|つけれ|つけられ|付けれ|付けられ|なくせ|無くせ|免除|物件(?:は|って|が)?(?:少な|多)|件数|探して|探し|お部屋(?:は|って)?少な|というのは|とは\?|って何|ってなん|危な|近く|近隣|周辺|変更|早め|遅ら/;
/** お客様が送った画像の書き起こし（「物件名：…」「敷金：…」の項目の行・# 見出し）・条件／申込のフォーム（①【…】⇒…）は質問の文ではない */
/** 聞く形（条件のリスト「駐車場あり」「保証人なし」は質問ではない） */
const QUESTION_FORM_RE = /[？?]|ですか|ますか|でしょうか|ですかね|ますかね|いくら|教えて|知りたい|でしたっけ|分かります|わかります/;
const FORM_OR_OCR_LINE_RE =/[:：⇒]|【|^\s*(?:[①-⑳・\-*#]|\[画像\])/;

/** お客様の文が聞いている契約条件の項目（無ければ空） */
/**
 * 2026-11-29 作業員A（台帳 #882 ②・統括役の決め）: 送った物件を指して審査の通りやすさを聞く問い（「ここの物件が審査厳しいって聞いたんですけど、やっぱり審査難しいんですかね」c40e1625 11-11）。
 *   保証会社の語が無いので guarantor_company の網に当たらず、手続きの網は通りやすさを返信の側から外す＝資料の保証会社の行（ジェイリース【JWF…】）が届かなかった。
 *   スタッフ「ジェイリースという保証会社となり、クレジットカードの滞納歴を審査する保証会社となります」＝資料の会社名と種類で答えた。
 *   物件を指す語（ここ・こちら・この物件 等）と審査の通りやすさの語が同じ文にある時だけ（物件を指さない一般の「審査通りますか」は外す＝保証会社の名前が決まらない）。
 *   opts.screeningGuarantor の時だけ（呼ぶ側が CONTRACT_TERMS_SCREENING_GUARANTOR を段階で読む・既定 off）
 */
export const SCREENING_AT_PROPERTY_RE = /(?:ここ|こちら|こっち|そこ|そちら|この(?:物件|お部屋|部屋|マンション)|その(?:物件|お部屋|部屋|マンション))[^。\n]{0,14}審査[^。\n]{0,12}(?:厳し|きつ|キツ|難し|通りやす|通りにく|通る|通れ|緩|ゆる|甘|大丈夫|落ち)|審査[^。\n]{0,12}(?:厳し|きつ|キツ|難し|通りやす|通りにく|緩|ゆる|甘)[^。\n]{0,10}(?:ここ|こちら|この(?:物件|お部屋|部屋))/;
/**
 * 2026-12-21 W1（q662・af78236a 12/11「〇〇で、駐車場ひとつ借りたいです」）: 送った物件で駐車場を借りたいと頼む文は聞く形（？・ですか）が無く、
 *   駐車場の網（「あり・空き・いくら」）にも当たらない＝資料の「駐車場: 空き1台／3,850円」が「本文で資料のとおりに答える」の行にならず、
 *   ブレインは管理会社への確認の約束（2段:check）にした。スタッフの実送信は資料のとおり「空き1台・月額3,850円で備わっております」。
 *   頼む形（借りたい・使いたい・契約したい・できたら）の文も parking に入れる。探す・希望・条件・近く（NOT_MATERIAL_RE）は今まで通り外す。
 *   opts.parkingRequest の時だけ（呼ぶ側が CONTRACT_TERMS_PARKING_REQUEST を段階で読む・既定 off）
 */
export const PARKING_REQUEST_RE = /(?:駐車場|駐輪場|バイク置き?場)[^。\n？?]{0,8}(?:借り|使い|使わせ|契約し?|利用し|申し?込み?し?)(?:たい|たく|たかっ|出来たら|できたら|させて)/;
export function detectContractTermTopics(text: string | null | undefined, opts: { screeningGuarantor?: boolean; parkingRequest?: boolean } = {}): ContractTermTopic[] {
  const t = String(text ?? "").normalize("NFKC");
  if (!t.trim()) return [];
  const sentences = t.split(/(?<=[。！!？?\n])/)
    .filter((s) => QUESTION_FORM_RE.test(s) && !/https?:\/\//.test(s) && !FORM_OR_OCR_LINE_RE.test(s) && !NOT_MATERIAL_RE.test(s));
  const out: ContractTermTopic[] = [];
  for (const [topic, re] of TOPIC_RES) {
    if (topic === "two_person" && !twoPersonMaterialAnswerEnabled()) continue;
    if ((topic === "pet" || topic === "cleaning_fee") && !contractTermsPetCleaningOn()) continue;
    if (sentences.some((s) => re.test(s) && !(topic === "two_person" && TWO_PERSON_SEARCH_RE.test(s)) && !(topic === "cleaning_fee" && CLEANING_ESTIMATE_RE.test(s)))) out.push(topic);
  }
  if (opts.screeningGuarantor && !out.includes("guarantor_company") && sentences.some((s) => SCREENING_AT_PROPERTY_RE.test(s))) out.push("guarantor_company");
  if (opts.parkingRequest && !out.includes("parking")) {
    // 頼む文は聞く形が無いので、聞く形の篩（QUESTION_FORM_RE）を通さず、URL・書き起こし・探す／希望／条件の文だけ外す
    const reqSentences = t.split(/(?<=[。！!？?\n])/).filter((s) => !/https?:\/\//.test(s) && !FORM_OR_OCR_LINE_RE.test(s) && !NOT_MATERIAL_RE.test(s));
    if (reqSentences.some((s) => PARKING_REQUEST_RE.test(s))) out.push("parking");
  }
  return out;
}

/**
 * 9巡目（10/08・8巡目の残り）: 送った物件を指して契約条件を聞いた番（「ここ駐車場ありますか？？」）か。
 *   YUMA（七道駅前マンション・資料に駐車場なし）でブレイン（DeepSeek）が「駐車場付きの物件を探す」＝物件送付／オススメを選び、
 *   2段（pickup）で「ご条件に合ったお部屋ピックアップ」の約束になった（資料の答えが本文に入らない）。
 *   実送信（scripts/audit-r8-contract-terms.ts --topic=parking・180日 22番）: 物件を指した駐車場の質問に、ピックアップの約束だけで返した番は 0。
 *   ピックアップの約束が入ったのは同じ連投で別の条件（「福島区、淀川区でお願いします。」）を言った 1番だけ → 条件の言い直しが同じ連投にある時は外す。
 *   true の時だけ、ブレインの物件の AIX（物件送付・オススメ・探す）を資料の答えの返信に倒す（brain-core・CONTRACT_TERMS_PICKUP_GUARD=off で戻す）。
 */
const POINTS_AT_PROPERTY_RE = /ここ|こちら|こっち|この|そこ|そちら|その/;
const CONDITION_CHANGE_RE = /[区市町]で|駅(?:で|周辺|近く|まで)|エリア|でお願いします|でお願い致します|探して|他に|ほかに|ほかの|他の|別の|広げ|以内|以下|万(?:円)?まで|条件/;
export function isTermsInquiryOnSentProperty(text: string | null | undefined): boolean {
  const t = String(text ?? "").normalize("NFKC");
  if (!detectContractTermTopics(t).length) return false;
  if (CONDITION_CHANGE_RE.test(t)) return false;
  return POINTS_AT_PROPERTY_RE.test(t);
}

// ═════════════════════════════════════════════════════════════════════════════
// 2. 資料を読む（文字のまま・足さない）
// ═════════════════════════════════════════════════════════════════════════════

/** 資料（売上サポの読み取り terms・資料の行・文字層） */
export type ContractMaterial = {
  /** property_pickups.terms（pickup-terms の結果。無ければ null） */
  terms?: {
    deposit?: number | null; keyMoney?: number | null; freeRent?: { months?: number | null; label?: string | null } | string | number | null;
    evidence?: Record<string, string | null | undefined> | null;
  } | null;
  /** property_pickups.image_lines／image_details.lines（「項目: 値」） */
  lines?: ReadonlyArray<string | null | undefined> | null;
  /** property_pickups.pdf_text（リアプロの文字層） */
  pdfText?: string | null;
  /** この物件についてスタッフが送った文のフリーレント（staff-free-rent.staffFreeRentFor）。フリーレントはこれだけを根拠にする */
  staffFreeRent?: StaffFreeRentFact | null;
  /** 2026-10-14 送った画像の読み取りで単位が決まらなかった欄（facts.deposit_unit / key_money_unit="unclear"）の候補（「2ヶ月」「2万円」） */
  unitUnclear?: { deposit?: string[] | null; key_money?: string[] | null } | null;
};

/** 単位不明の印を材料に渡すか（戻す DEPOSIT_UNIT_UNCLEAR=off） */
export function depositUnitUnclearEnabled(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean {
  return (env.DEPOSIT_UNIT_UNCLEAR ?? "").trim().toLowerCase() !== "off";
}
/** facts（sent_image_properties.facts）から単位不明の欄と候補を読む */
export function unitUnclearOfFacts(facts: unknown): { deposit?: string[]; key_money?: string[] } | null {
  if (!facts || typeof facts !== "object") return null;
  const f = facts as Record<string, unknown>;
  const out: { deposit?: string[]; key_money?: string[] } = {};
  for (const k of ["deposit", "key_money"] as const) {
    if (f[`${k}_unit`] !== "unclear") continue;
    const c = f[`${k}_unit_candidates`];
    const m = f[`${k}_months`];
    out[k] = Array.isArray(c) && c.length ? c.map(String) : typeof m === "number" ? [`${m}ヶ月`, `${m}万円`] : ["単位不明"];
  }
  return out.deposit || out.key_money ? out : null;
}

export type ContractRoute = {
  topic: ContractTermTopic;
  /** material＝資料の文字で本文で答えてよい／confirm＝資料に無い・言い切れない → AIX【確認した】 */
  route: "material" | "confirm";
  /** 資料の文字（そのまま） */
  facts: string[];
  /** なぜその道か（ログ・監査・プロンプト用の短い語） */
  why: string;
  /** 2026-10-14 読み取りで単位が決まらない（候補）。言い切るか確認の約束かはブレインが決める */
  unitUnclear?: string[];
  /** 2026-12-31 作業員W1（#2168・竹内さん 7b576a28）: 入居の分かれ道（movein-doc-route の表の 1〜7）。AIX_MOVEIN_DOC_ROUTE が効く時の入居の行だけ（off は付かない） */
  moveInCase?: MoveInCase;
};

const clean = (s: string) => s.replace(/\s+/g, " ").trim();
const EMPTY_RE = /^(?:[ーｰ\-－—]|不明|記載なし)?$/;
function linesOf(lines: ReadonlyArray<string | null | undefined> | null | undefined, head: RegExp): string[] {
  return (lines ?? []).map((l) => clean(String(l ?? ""))).filter((l) => head.test(l) && !EMPTY_RE.test(l.replace(/^[^:：]+[:：]\s*/, "")));
}
/** 文字層の「敷金 なし」「礼金 1ヶ月」の行（リアプロの表）。見出しの直後の値だけ */
function pdfRow(pdf: string | null | undefined, head: RegExp): string | null {
  const t = String(pdf ?? "");
  if (!t) return null;
  for (const raw of t.split(/\n/)) {
    const l = clean(raw);
    const m = l.match(head);
    if (!m || m.index !== 0) continue;
    const v = clean(l.slice(m[0].length));
    if (v && !EMPTY_RE.test(v)) return l;
  }
  return null;
}
/** 文字層の中の「フリーレント」を含む文（備考・特記事項） */
function pdfMentions(pdf: string | null | undefined, re: RegExp, max = 2): string[] {
  const t = String(pdf ?? "").replace(/\n(?=[^\n【■●◇□※・])/g, "");
  const out: string[] = [];
  for (const raw of t.split(/\n|(?<=。)/)) {
    const l = clean(raw);
    if (re.test(l) && l.length <= 120) out.push(l);
    if (out.length >= max) break;
  }
  return out;
}

const monthsLabel = (n: number) => (n === 0 ? "なし（0円）" : `${n}ヶ月`);

/**
 * 項目ごとの道。言い切れるのは資料に「書いてある値」だけ。
 *   ・礼金・敷金: terms の数値（0＝なし）か、文字層の「礼金 …」の行
 *   ・フリーレント: terms.freeRent か文字層の「フリーレント」の文（無い時は「記載なし」＝確認。資料に無い＝無いとは言わない）
 *   ・保証会社: 資料の「保証会社: …」の行（会社名・初回保証料）
 *   ・保証人: 資料の「連帯保証人: 保証人不要／原則不要」等（不要の時は緊急連絡先で審査）。「必須／相談」は確認
 *   ・入居時期・退去予定: procedure-question.readMoveInMaterial（即入居・日付は資料のまま／退去予定で日付なし・相談・未定は確認）
 *   ・駐車場: 資料の「駐車場: …」（「なし」は言い切る／空き・料金ありも資料のとおりに答える＝空きの最終確認は申込時）
 *   ・管理会社: 資料に書いてある会社名（リアプロの元付＝文字層の上の会社名）
 */
/** 保証会社の種類・通りやすさを聞いた文か（名前だけの質問と分ける） */
export const GUARANTOR_TYPE_ASK_RE = /保証会社[^。\n]{0,12}(?:緩|ゆる|甘|厳し|きつ|通りやす|通りにく|何系|種類|独立系|信販系|信用系)|(?:緩|ゆる|甘|厳し|きつ|何系|独立系|信販系|信用系)[^。\n]{0,10}保証会社/;
export function routeContractTerm(topic: ContractTermTopic, m: ContractMaterial, opts: { questionText?: string | null; /** 2026-11-05 退去予定の逆算の「今」（テストで時計を渡す・無ければ今） */ nowMs?: number; /** 2026-12-31 作業員W1（#2168）: 呼ぶ側が movein-doc-route.moveInDocRouteActive() を渡す（無い・false は今まで通り） */ moveInDocRoute?: boolean } = {}): ContractRoute {
  const terms = m.terms ?? null;
  const ev = terms?.evidence ?? {};
  const lines = m.lines ?? [];
  if (topic === "key_money" || topic === "deposit") {
    const key = topic === "key_money" ? "keyMoney" : "deposit";
    const label = topic === "key_money" ? "礼金" : "敷金";
    const num = terms ? (terms as Record<string, unknown>)[key] : null;
    const row = pdfRow(m.pdfText, topic === "key_money" ? /^礼金\s*/ : /^敷金\s*/);
    const evText = typeof ev[key] === "string" ? String(ev[key]) : null;
    const lineHit = linesOf(lines, topic === "key_money" ? /^礼金\s*[:：]/ : /^敷金\s*[:：]/);
    const facts = [row ?? evText ?? lineHit[0] ?? null].filter((x): x is string => !!x);
    if (typeof num === "number" && Number.isFinite(num)) {
      return { topic, route: "material", facts: facts.length ? facts : [`${label} ${monthsLabel(num)}`], why: `資料に${label}の記載` };
    }
    // 2026-10-14 読み取りの「単位不明」の印（sent_image_properties.facts.<k>_unit="unclear"・reading-gate-server）:
    //   値が画像の読み取りの行だけから来た時（売上サポの数値・文字層の行が無い）は、言い切れる材料にしない。
    //   印と候補を渡し、言い切るか確認の約束にするかはブレインが決める（route は confirm＝allInMaterial にしない・規則で返信に倒さない）。戻す DEPOSIT_UNIT_UNCLEAR=off
    const unclear = depositUnitUnclearEnabled() ? m.unitUnclear?.[topic] : null;
    if (unclear && !row) {
      return { topic, route: "confirm", facts, why: `資料の読み取りで${label}の単位が決まらない（候補 ${unclear.join("／")}）`, unitUnclear: unclear };
    }
    if (facts.length) return { topic, route: "material", facts, why: `資料に${label}の記載` };
    return { topic, route: "confirm", facts: [], why: `資料に${label}の記載なし` };
  }
  if (topic === "free_rent") {
    // 2026-10-08 竹内（最優先）「フリーレントは全部の物件につくわけではない。資料の項目を間違えて読み取る可能性…スタッフが AIX で入れていたらフリーレント」:
    //   資料（terms.freeRent・pdf_text・image_lines）からは読まない。この会話でスタッフが送った文に書いた物件だけ（staff-free-rent.ts）
    const f = m.staffFreeRent ?? null;
    if (f?.kind === "yes") return { topic, route: "material", facts: [`スタッフの送付: ${f.phrase}`], why: "スタッフがフリーレントを送った物件" };
    if (f?.kind === "negotiable") return { topic, route: "material", facts: [`スタッフの送付: ${f.phrase}`], why: "スタッフがフリーレント相談可と送った物件（付くとは言い切らない）" };
    if (f?.kind === "none") return { topic, route: "material", facts: [`スタッフの送付: ${f.phrase}`], why: "スタッフがフリーレントなしと送った物件" };
    return { topic, route: "confirm", facts: [], why: "スタッフがフリーレントを送っていない物件（資料からは読まない・付くとも無いとも言わない）" };
  }
  if (topic === "guarantor_company") {
    // 会社名の読み方は AIX【保証会社について】の先入れと同じ1本（guarantor-material.ts・見出しの直後だけ・読み取り行より文字層）
    const g = guarantorFromMaterial({ pdfText: m.pdfText ?? null, lines: (lines ?? []).map((l) => String(l ?? "")) });
    if (g.status === "named") {
      const c = g.companies[0];
      // 10/08 竹内さんの決定B「独立系と言い切るのは表で確かな時だけ」: 種類は分類表で確か（竹内さん・公式の情報）な時だけ（）で渡す。
      //   種類・通りやすさを聞かれたのに種類が確かでない → 資料の会社名だけでは答えにならない＝AIX【保証会社について】（スタッフが確かめる）
      const sureType = guarantorTypeForText(c.name);
      if (sureType === "unknown" && GUARANTOR_TYPE_ASK_RE.test(String(opts.questionText ?? "").normalize("NFKC"))) {
        return { topic, route: "confirm", facts: [c.name, ...g.evidence.slice(0, 1)], why: "資料に会社名はあるが種類が表で確かでない（種類・通りやすさの質問）" };
      }
      return { topic, route: "material", facts: [`${c.name}${sureType !== "unknown" ? `（${GUARANTOR_TYPE_SHORT[sureType]}）` : ""}`, ...g.evidence.slice(0, 1)], why: "資料に保証会社の記載" };
    }
    if (g.status === "multiple") return { topic, route: "material", facts: [g.companies.map((c) => c.name).join("・"), ...g.evidence.slice(0, 1)], why: "資料に保証会社が複数（審査の順・条件は資料のまま）" };
    return { topic, route: "confirm", facts: g.evidence.slice(0, 1), why: g.status === "unnamed" ? "資料は保証会社の利用だけ（会社名なし）" : "資料に保証会社の記載なし" };
  }
  if (topic === "guarantor_person") {
    const hit = [...linesOf(lines, /^連帯保証人\s*[:：]/), ...linesOf(lines, /^入居条件\s*[:：].*保証人不要/)].slice(0, 2);
    const v = hit.join(" ");
    if (/保証人不要|原則不要|不要/.test(v) && !/必須|必要/.test(v.replace(/保証会社利用必須/g, ""))) {
      return { topic, route: "material", facts: hit, why: "資料に保証人不要の記載（緊急連絡先で審査）" };
    }
    return { topic, route: "confirm", facts: hit, why: hit.length ? "資料は保証人が必須・相談" : "資料に保証人の記載なし" };
  }
  if (topic === "move_in") {
    const mv = readMoveInMaterial(lines.length ? lines : (ev.moveIn ? [`現況/入居時期: ${ev.moveIn}`] : []));
    // 2026-12-31 作業員W1（#2168・竹内さん 7b576a28・AIX_MOVEIN_DOC_ROUTE 既定 off）: 表の道（procedure-question.moveInDocRouteOf と同じ読み）。off は下の今まで通り
    if (opts.moveInDocRoute) { const d = moveInDocRouteOf(mv, opts.nowMs ?? Date.now()); return { topic, route: d.route, facts: d.lines, why: d.why, moveInCase: d.moveInCase }; }
    if (mv.kind === "immediate" || mv.kind === "date") return { topic, route: "material", facts: mv.lines, why: mv.kind === "immediate" ? "資料に即入居の記載" : "資料に入居可能日の記載" };
    // 退去予定の日付（「退去予定: 10/31」「現況: 退去予定(9/30)」）は資料のまま
    // 2026-10-13: 退去予定日は欄で読む（sheet-vacancy）。旧の正規表現は「退去予定 / 2026年11月28日」（/ の後ろは入居時期）も退去予定日と見た。戻す SHEET_VACANCY_FIELDS=off
    const outDate = sheetVacancyFieldsEnabled()
      ? readSheetVacancy(mv.lines.join("\n")).vacate
      : mv.lines.find((l) => /退去予定[^0-9０-９]{0,4}[(（]?\s*(?:\d{4}年)?\d{1,2}\s*[月/]\s*(?:\d{1,2}|[上中下]旬)/.test(l.normalize("NFKC")));
    if (outDate) {
      // 2026-10-15 竹内さんの決定②「退去予定の最短の入居時期の目安は返信で答えてよい・ちゃんと逆算して入れる」: 退去予定日＋退去後の工事の期間の目安を材料に足す（vacate-move-in-estimate・戻す VACATE_MOVE_IN_ESTIMATE=off）
      const est = moveInEstimateFromVacate(sheetVacancyFieldsEnabled() ? vacateMonthDay(outDate) : null, opts.nowMs ?? Date.now());
      return { topic, route: "material", facts: est ? [...mv.lines, est.fact] : mv.lines, why: est ? "資料に退去予定日の記載（最短の入居時期の目安は逆算）" : "資料に退去予定日の記載" };
    }
    return { topic, route: "confirm", facts: mv.lines, why: mv.kind === "leaving" ? "退去予定・居住中で日付が資料に無い" : mv.lines.length ? "資料の入居時期が相談・未定" : "資料に入居時期の記載なし" };
  }
  if (topic === "parking") {
    const hit = linesOf(lines, /^(?:駐車場|バイク置場|駐輪場)\s*[:：]/);
    const row = pdfRow(m.pdfText, /^駐車場\s*/);
    // リアプロの表は「なし 駐車場」（値が見出しの前）の形もある
    const pre = /(?:^|\n)\s*(なし|無し|有り?|空き?有?|[0-9,]+円[^\n]{0,20})\s+駐車場\s*(?:\n|$)/.exec(String(m.pdfText ?? ""));
    // 値が駐車場の形（なし・空き・円・台・あり）の行だけ（読み取りの取り違え「駐車場: エスリード建物管理株式会社」を答えにしない）
    const facts = [...hit, ...(row ? [row] : []), ...(pre ? [`駐車場 ${pre[1]}`] : [])]
      .filter((f) => /なし|無し|無|空|円|台|あり|有|可|不可|区画/.test(f.replace(/^[^:：\s]+[:：\s]\s*/, ""))).slice(0, 2);
    if (facts.length) return { topic, route: "material", facts, why: "資料に駐車場の記載" };
    return { topic, route: "confirm", facts: [], why: "資料に駐車場の記載なし" };
  }
  if (topic === "pet") return routePet(m, opts.questionText ?? "");
  if (topic === "cleaning_fee") return routeCleaningFee(m);
  if (topic === "two_person") {
    const tp = readTwoPersonMaterial(lines, m.pdfText);
    if (tp) return { topic, route: "material", facts: [tp.verdict === "可" ? `二人入居可（資料「${tp.evidence}」）` : `二人入居不可（資料「${tp.evidence}」）`], why: tp.verdict === "可" ? "資料に二人入居可の記載" : "資料に二人入居不可・単身限定の記載" };
    return { topic, route: "confirm", facts: [], why: "資料に二人入居の可否の記載なし（物件ごとに異なる）" };
  }
  // management_company
  const hit = linesOf(lines, /^(?:管理会社|元付|取扱会社|貸主)\s*[:：]/);
  if (hit.length) return { topic, route: "material", facts: hit, why: "資料に管理会社の記載" };
  const moto = motodukeOfPdf(m.pdfText);
  if (moto) return { topic, route: "material", facts: [`元付: ${moto}`], why: "資料に元付（管理会社）の記載" };
  return { topic, route: "confirm", facts: [], why: "資料に管理会社の記載なし" };
}

// ─── ペット・清掃費（2026-11-11 作業員1・弱い所 564）────────────────────────────
// 資料の形（売上サポの直近 300行で読んだ実物）:
//   ペット: 「ペット: 可/小型犬:可/猫:可（ペット相談（小型犬、猫可））」「ペット: ペット相談」「ペット: 不可」「ペット: 新規入居者よりペット飼育不可」
//          「ペット: 小型犬or猫1匹まで飼育可(敷金1ヶ月)・ペット相談」／文字層「【条件】 ペット相談（小型犬、猫可）・外国人契約可能…」
//   清掃費: 「ハウスクリーニング代:33,000円(税込/退去時)」「室内清掃費用：33,000円（契約時）」「クリーニング費用：80,000円」（時期の記載なし）
//          「退去時ハウスクリーニング代として40,000円(税別)、エアコンクリーニング代として20,000円(税別)必要となります。」
//   ⚠ 「室内清掃費用：33,000円（契約時）」のように入居時（契約時）に払う物もある＝時期は資料のとおり。書いてない時は足さない。

export type PetAnimal = "cat" | "dog" | "large_dog" | "other";
/** お客様の文の動物・頭数（無ければ空） */
export function petAskOf(text: string | null | undefined): { animals: PetAnimal[]; count: number | null } {
  const t = String(text ?? "").normalize("NFKC");
  const animals: PetAnimal[] = [];
  if (/猫|ねこ|ネコ/.test(t)) animals.push("cat");
  if (/(?:大型|中型)犬|大きい犬|大きめの犬/.test(t)) animals.push("large_dog");
  else if (/犬|わんちゃん|ワンちゃん|いぬ/.test(t)) animals.push("dog");
  if (/うさぎ|ウサギ|ハムスター|インコ|フェレット|爬虫類|ヘビ|トカゲ/.test(t)) animals.push("other");
  const c = t.match(/([2-9二三四五])\s*(?:匹|頭|羽|ひき)/);
  const n = c ? ({ 二: 2, 三: 3, 四: 4, 五: 5 } as Record<string, number>)[c[1]] ?? Number(c[1]) : null;
  return { animals, count: n };
}
/** 資料のペットの記載（文字のまま・最大3つ） */
export function petEvidenceOf(m: ContractMaterial): string[] {
  const out: string[] = [];
  const body = (x: string) => x.replace(/^[^:：]{1,6}[:：]\s*/, "");
  const add = (s: string) => { const c = clean(s); if (c && !out.some((x) => body(x).includes(body(c)) || body(c).includes(body(x)))) out.push(c.length > 90 ? c.slice(0, 90) + "…" : c); };
  for (const l of linesOf(m.lines ?? [], /^ペット\s*[:：]/)) add(l);
  for (const l of linesOf(m.lines ?? [], /^入居条件\s*[:：]/)) { const seg = l.replace(/^入居条件\s*[:：]\s*/, "").split(/・(?![^（(]*[）)])/).find((x) => /ペット/.test(x)); if (seg) add(`入居条件: ${seg}`); }
  const pdf = String(m.pdfText ?? "");
  for (const raw of pdf.split(/\n/)) {
    const l = clean(raw);
    if (!/^【条件】/.test(l)) continue;
    const seg = l.replace(/^【条件】\s*/, "").split(/・(?![^（(]*[）)])/).find((x) => /ペット/.test(x));
    if (seg) add(`条件: ${seg}`);
  }
  return out.slice(0, 3);
}
const PET_NG_STRIP_RE = /ペット(?:飼育)?(?:・?一時預かり)?(?:不可|禁止|NG)|飼育不可/g;
const PET_OK_RE = /ペット(?:飼育)?(?:可|OK|相談)|飼育可|(?:小型犬|犬|猫)[^、・\n]{0,5}可(?!否)/;
function routePet(m: ContractMaterial, questionText: string): ContractRoute {
  const topic: ContractTermTopic = "pet";
  const ev = petEvidenceOf(m);
  if (!ev.length) return { topic, route: "confirm", facts: [], why: "資料にペットの記載なし" };
  const j = ev.join(" ").normalize("NFKC").replace(/\s+/g, "").replace(/ペット[:：]/g, "ペット");
  const ng = new RegExp(PET_NG_STRIP_RE.source).test(j);
  const okHit = PET_OK_RE.test(j.replace(PET_NG_STRIP_RE, ""));
  if (ng && okHit) return { topic, route: "confirm", facts: ev, why: "資料のペットの記載に可と不可の両方がある（言い切れない）" };
  if (ng) return { topic, route: "material", facts: ev, why: "資料にペット不可の記載" };
  if (!okHit) return { topic, route: "confirm", facts: ev, why: "資料のペットの記載から可否が読めない" };
  // 可・相談の物件: お客様の動物・頭数が資料に書いてある時だけ言い切る（KB fd38ad9a・1bc5683e「猫飼育可能か確認させて頂きます」）
  const ask = petAskOf(questionText);
  if (ask.animals.includes("other")) return { topic, route: "confirm", facts: ev, why: "犬・猫以外の動物は資料に書いてない（管理会社に確認）" };
  if (ask.animals.includes("large_dog")) return { topic, route: "confirm", facts: ev, why: "中型・大型犬は資料で言い切れない（管理会社に確認）" };
  if (ask.animals.includes("cat")) {
    if (/猫[^、・\n]{0,2}不可/.test(j)) return { topic, route: "material", facts: ev, why: "資料に猫不可の記載" };
    if (!/猫[^、・\n]{0,5}可(?!否)|犬猫|犬・猫|犬又は猫|犬or猫|犬もしくは猫|犬、猫/.test(j)) return { topic, route: "confirm", facts: ev, why: "資料に猫の可否の記載なし（管理会社に確認）" };
  }
  if (ask.animals.includes("dog") && !/犬/.test(j)) return { topic, route: "confirm", facts: ev, why: "資料に犬の可否の記載なし（管理会社に確認）" };
  if (ask.count && ask.count > 1) {
    const lim = j.match(/([1-9])匹まで/);
    if (!lim) return { topic, route: "confirm", facts: ev, why: `${ask.count}匹の可否は資料に書いてない（管理会社に確認）` };
    if (Number(lim[1]) < ask.count) return { topic, route: "confirm", facts: ev, why: `資料は${lim[1]}匹まで（${ask.count}匹は管理会社に確認）` };
  }
  return { topic, route: "material", facts: ev, why: "資料にペット可・相談の記載" };
}

/** 資料の清掃費の記載（金額のある所だけ・文字のまま・最大3つ）と時期 */
export function cleaningFeeEvidenceOf(m: ContractMaterial): Array<{ text: string; timing: "退去時" | "契約時" | null }> {
  // 文字層は行で切れているので、記号で始まらない行はつなぐ（金額の途中の改行「40,000円(\n税別)」）。ページの頭の「9527751出力日:…」は外す
  const pdf = String(m.pdfText ?? "").replace(/\n(?=[^\n【■●◇□※・])/g, "").replace(/\d{6,8}出力日:[^\n]*?(?:場合がございます。?|$)/gm, "\n");
  const src = [...(m.lines ?? []).map((l) => String(l ?? "")), pdf].join("\n");
  const out: Array<{ text: string; timing: "退去時" | "契約時" | null }> = [];
  const keyOf = (x: string) => x.replace(/[\s()（）]/g, "").replace(/税込\/?|税別|内税|外税/g, "");
  const timingOf = (x: string): "退去時" | "契約時" | null => (/退去|解約時|退室/.test(x) ? "退去時" : /契約時|入居時|入居の際/.test(x) ? "契約時" : null);
  // 2026-11-11 監査（売上サポ 40行を目で読んだ）: 1つの区切りに複数の項目が入ると、隣の項目の時期（「カギ交換費用：16,500円（契約時）」「■退去時精算手数料」）を
  //   清掃費の時期と読んだ → 項目ごとに切る。区切り: 改行・■●★◆・。・、・「 , 」「 / 」と、仮名・漢字の項目の前の「・」（「・1LDK:33,000円」では切らない）。
  //   時期はその項目の中（清掃の語の直前8字＝閉じ括弧より後・語から後ろ）だけで読み、無ければ直後の区切りが時期だけの時（「…33,000 円 ( 内税 ) / 退去時」）・
  //   「、」でつながる前の清掃費の項目の時期（「退去時ハウスクリーニング代として40,000円(税別)、エアコンクリーニング代として…」）。どれも無ければ時期なし。
  const parts = src.split(/(\n|[■●★◆。、‧※]|\s?,\s|\s\/\s?|\/\s|・(?=[ぁ-んァ-ヶ一-龠][ぁ-んァ-ヶー一-龠]))/);
  let prev: { timing: "退去時" | "契約時" | null } | null = null;
  for (let i = 0; i < parts.length; i += 2) {
    const delimBefore = i > 0 ? parts[i - 1] : "";
    // ⚠ AD（広告料）の行が同じ区切りにつながる形（「清掃費：52,800円（税込）A D 100％」）がある＝AD はお客様向けの材料に出さない（ここで切る）
    const seg = clean(parts[i] ?? "").replace(/\s*(?:A\s?D|広告料)\s*[0-9０-９].*$/, "");
    const at = seg.search(/(?:ハウス|ルーム|室内|エアコン|ペット)?(?:清掃|クリーニング|洗浄)/);
    const isFee = at >= 0 && !/消毒|管理形態/.test(seg)
      && /(?:清掃|クリーニング|洗浄)[^。]{0,24}?\d[\d,]{2,}\s*円|\d[\d,]{2,}\s*円[^。]{0,10}(?:清掃|クリーニング)/.test(seg);
    if (!isFee) { prev = null; continue; }
    // 語の直前は時期・見出し・項目名の頭だけ残す（「退去時」「【退去費用】 」「エアコン分解」。前の項目の残り「期解約違約金無し」は外す）
    const head = (seg.slice(Math.max(0, at - 8), at).replace(/^.*[)）]/, "").match(/(?:退去時?(?:に|の)?|契約時|入居時|【[^】]{1,6}】\s*|[ァ-ヶー]{2,6}[一-龠]{0,2})$/) ?? [""])[0];
    let text = (head + seg.slice(at)).trim();
    let timing = timingOf(text);
    const next = clean(parts[i + 2] ?? "");
    const nt = next.match(/^[(（]?\s*(退去時|契約時|入居時|退去の際)/);
    if (!timing && nt) { timing = timingOf(nt[1]); text = `${text} / ${nt[1]}`; }
    if (!timing && delimBefore === "、" && prev?.timing) timing = prev.timing;
    if (text.length > 80) text = text.slice(0, 80) + "…";
    prev = { timing };
    if (out.some((x) => keyOf(x.text) === keyOf(text))) continue;
    out.push({ text, timing });
    if (out.length >= 3) break;
  }
  return out;
}
function routeCleaningFee(m: ContractMaterial): ContractRoute {
  const topic: ContractTermTopic = "cleaning_fee";
  const ev = cleaningFeeEvidenceOf(m);
  if (!ev.length) return { topic, route: "confirm", facts: [], why: "資料に清掃費（クリーニング費用）の金額の記載なし" };
  const timings = [...new Set(ev.map((e) => e.timing))];
  const why = timings.every((x) => x === "退去時") ? "資料に退去時の清掃費の記載"
    : timings.every((x) => x === "契約時") ? "資料に契約時（入居時）の清掃費の記載"
    : timings.includes(null) ? "資料に清掃費の金額の記載（払う時期の記載が無い所あり＝時期は足さない）" : "資料に清掃費の記載（退去時と契約時の両方）";
  return { topic, route: "material", facts: ev.map((e) => e.text), why };
}

/** 弊社（資料の奇数ページの帯＝蓮産業）。元付として数えない */
const OWN_COMPANY_RE = /蓮産業/;
const COMPANY_SHAPE_RE = /株式会社|有限会社|\(株\)|（株）|合同会社|コーポレーション|Corporation|CO\.,?\s*LTD/i;
/**
 * リアプロの資料の文字層: 各ページの頭は「〜免許(n)第…号 …協会」の次の行が会社名。奇数ページは弊社の帯・偶数ページが元付（feedback_pickup_material_verbatim）。
 *   弊社以外で会社の形の行の最初の1つ（「エスリード賃貸株式会社」「株式会社TAPP」）。支店名（大阪支社 等）はそのまま
 *   （2026-10-08 売上サポの直近40行: 弊社の帯だけ 7行（元付の帯が無い）・元付あり 32行・免許の次が住所の様式 1行＝拾わない）
 */
export function motodukeOfPdf(pdf: string | null | undefined): string | null {
  const ls = String(pdf ?? "").split(/\n/).map((l) => l.trim());
  for (let i = 0; i < ls.length - 1; i++) {
    if (!/免許/.test(ls[i]) || !/協会|免許\s*\(|知事|大臣/.test(ls[i])) continue;
    const next = ls[i + 1];
    if (!next || OWN_COMPANY_RE.test(next) || !COMPANY_SHAPE_RE.test(next) || next.length > 40 || /[:：]|必須|証明書|契約/.test(next)) continue;
    return next.replace(/\s+/g, " ");
  }
  return null;
}

// ═════════════════════════════════════════════════════════════════════════════
// 3. ブレイン・返信生成に渡す1ブロック
// ═════════════════════════════════════════════════════════════════════════════

export type ContractTarget = { name: string; roomNo: string | null };
const targetLabel = (t: ContractTarget) => `${t.name}${t.roomNo ? ` ${t.roomNo}` : ""}`;

/** 聞かれた項目がすべて資料で答えられるか（1つでも確認が要れば false） */
export function contractTermsAllInMaterial(routes: readonly ContractRoute[]): boolean {
  return routes.length > 0 && routes.every((r) => r.route === "material");
}

/** 項目ごとの答え方の注（スタッフの実送信の多数派の形・scripts/audit-r8-contract-terms.ts） */
// 180日の質問の番（scripts/audit-r8-contract-terms.ts --days=180）でスタッフが資料・確認の結果を答えた文の形:
//   駐車場「駐車場、月額9,900円（税込）で空き9台ございます！！」／無い時「こちらの物件は駐車場がございませんので、近隣の月極駐車場をお探し頂く形となります！！」
//   管理会社「お部屋管理会社は株式会社TAPPという会社となります！！」／保証会社「アベニュー西長居201号室の保証会社が全保連となります！！」
//   保証人「最初の審査時は緊急連絡先様での審査が可能です😊！！」／退去予定「レジュールアッシュ難波MINAMIは6月末退去予定のお部屋となります！！」
//   フリーレント「はい！！こちらもフリーレントとなります！！ご入居後1ヶ月分の賃料免除となります！」
const HOW: Record<ContractTermTopic, string> = {
  key_money: "「敷金礼金なしのお部屋となります😊！！」「礼金〇ヶ月のお部屋となります！！」の形（資料の値のまま。手打ち90日で礼金の文 293 のうち値を言う文は「敷金礼金なし／N円」の形が主）",
  deposit: "「敷金礼金なしのお部屋となります😊！！」「敷金〇ヶ月のお部屋となります！！」の形（資料の値のまま）",
  free_rent: "スタッフの送付のとおり（月数・期限・条件を足さない）。内容が無い時の基本の形は「ご入居後1ヶ月分の家賃が無料となります」。相談可と送った物件は「フリーレントご相談可能なお部屋となります」（付くと言い切らない）",
  guarantor_company: "「〇〇号室の保証会社が〇〇となります！！」の形（資料の会社名のまま）。会社名の後ろに（独立系）等がある時だけ種類の1文（独立系「独立系の保証会社となりますので比較的審査通過しやすいお部屋となります😊！！」・信販系「信販系の保証会社となり、クレジット審査となりますので比較的審査厳し目のお部屋となります！！」・信用系「信用系の保証会社となり、金融系の情報ではなく過去の家賃滞納やトラブルが無かったかを見る審査となります！！」）。（）が無ければ種類・通りやすさに触れない（審査が通るとは言い切らない）",
  guarantor_person: "「最初の審査時は緊急連絡先様での審査が可能です😊！！」の形（緊急連絡先＝電話のみ・支払い義務なし）",
  move_in: "「〇〇は〇月〇日退去予定のお部屋となります！！」「即入居可能なお部屋となります！！」の形（資料の文字のまま。早めない・足さない）",
  parking: "有る時「駐車場、月額〇円で空きございます！！」（資料に空き・料金がある時だけその値）／無い時「こちらの物件は駐車場がございませんので、近隣の月極駐車場をお探し頂く形となります！！」。資料に料金だけで空きの記載が無ければ、空きは確認すると添える",
  management_company: "「お部屋管理会社は〇〇という会社となります！！」の形（資料の会社名のまま）",
  pet: "可・相談の時「〇〇はペット飼育可能なお部屋となります😊！！」（「ペット相談」も「ペット飼育可能」と書く＝竹内さん 10/09・資料の条件＝種類・頭数・敷金や賃料の追加はそのまま添える）／不可の時「〇〇はペット飼育不可のお部屋となります。」。お客様の動物・頭数が資料に無い時は本文で可と言い切らず、確認の約束にお客様の条件をそのまま入れる（「猫飼育可能か確認させて頂きます」）",
  cleaning_fee: "資料の項目名・金額・時期のまま（例「室内清掃費用は入居時の負担ではなく退去時に室内クリーニング費用として¥40,000円（税別）とエアコンクリーニング費用¥20,000円（税別）が発生いたします！！」＝竹内さんの実送信）。資料に時期（退去時・契約時）が無い時は時期を足さない。契約時と書いてある物は初期費用の側（退去時と言わない）",
  two_person: "可の時「〇〇は二人入居可能なお部屋となります😊！！」／不可の時「〇〇は1人入居専用のお部屋となり、二人入居が出来ないお部屋となります。」の形（資料に書いてあるとおり即答・確認の約束はしない＝竹内さん 10/18）",
};

export function buildContractTermsNote(target: ContractTarget | null, routes: readonly ContractRoute[]): string {
  if (!target || routes.length === 0) return "";
  const out: string[] = [`【📄 お客様が聞いた契約条件（対象: ${targetLabel(target)}）— 資料に書いてある事は本文で答えてよい／無い事は AIX【確認した】】${moveInDocRouteHeadAdd(routes) ?? ""}`];
  for (const r of routes) {
    // 2026-12-31 作業員W1（#2168・7b576a28）: 分かれ道が付いた入居の行（AIX_MOVEIN_DOC_ROUTE が効く時だけ）は表の道の1行（off は付かない＝下の今まで通り）
    const moveInLine = r.topic === "move_in" ? moveInDocRouteLine({ moveInCase: r.moveInCase, lines: r.facts }, CONTRACT_TERM_LABEL[r.topic]) : null;
    if (moveInLine) { out.push(moveInLine); continue; }
    out.push(r.unitUnclear?.length
      ? `- ${CONTRACT_TERM_LABEL[r.topic]}: ⚠ 資料の読み取りで単位が決まらない（読めた文字「${r.facts.join("／") || "—"}」・候補 ${r.unitUnclear.join("／")}）→ 根拠の確かな値ではない。「${r.unitUnclear[0]}」「${r.unitUnclear[1] ?? r.unitUnclear[0]}」のどちらかで言い切るのは、会話・お客様の資料の別の所で単位が分かる時だけ。分からなければ管理会社に確認してお伝えする約束（AIX【確認した（条件・交渉）】）。どちらにするかはブレインが決める`
      : r.route === "material"
      ? `- ${CONTRACT_TERM_LABEL[r.topic]}: 資料に記載あり（文字のまま）「${r.facts.join("／")}」→ **本文で資料のとおりに答える**。${HOW[r.topic]}${r.topic === "move_in" && r.facts.some((f) => f.startsWith("最短の入居時期の目安（逆算）")) ? `。入居の時期を聞かれた時は: ${MOVE_IN_ESTIMATE_HOW}` : ""}`
      : `- ${CONTRACT_TERM_LABEL[r.topic]}: 資料では答えられない（${r.why}${r.facts.length ? `: ${r.facts.join("／")}` : ""}）→ 本文で断言しない。管理会社に確認して AIX【確認した（条件・交渉）】で答える`);
  }
  out.push("→ 資料の値は書いてある文字のまま使う（月数・金額・日付を足さない・丸めない）。資料に無い項目を「無い」と言わない。");
  // 9巡目（10/08・8巡目の残り）: 礼金の番で最後の Claude が頼まれていない「最大限割引させて頂いた初期費用の御見積書を作成しお送り…」を足した。
  //   実送信（scripts/audit-r8-contract-terms.ts・365日 契約条件の質問 45番の手打ち）で見積書の約束を書いたのは 2通＝どちらもお客様が「含めて見積もり」を頼んだ番。
  //   出所の候補は学習ルール DIFF-POLICY-FULL-2c07f321（金額の質問→見積書の予告）。項目の質問は見積の依頼ではない → 聞かれた項目だけ答える。戻す CONTRACT_TERMS_NO_EXTRA_PROMISE=off
  if ((typeof process === "undefined" || (process.env?.CONTRACT_TERMS_NO_EXTRA_PROMISE ?? "").toLowerCase() !== "off") && routes.some((r) => r.route === "material" && !r.moveInCase)) { // 2026-12-31 作業員W1（#2168）: 分かれ道の付いた入居の行（①＝AIX）は本文で答える行に数えない（off は付かない＝今まで通り）
    out.push("→ 聞かれた項目だけ答える。お客様が初期費用・見積を頼んでいない時は「御見積書を作成しお送り」「募集状況確認させて頂きます」等の約束を足さない（礼金・敷金・保証会社・駐車場の質問は見積の依頼ではない）。");
  }
  return out.join("\n");
}
