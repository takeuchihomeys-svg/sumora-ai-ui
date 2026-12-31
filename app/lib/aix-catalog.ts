// app/lib/aix-catalog.ts — AIX の全ボタン×全ピッカーの「正の一覧」（純関数・DB/LLM なし）
//
// なぜ（2026-10-08 竹内「AIXか返信かの判断も、AIXのボタンの種類・ピッカーの種類を分かっていたら簡単に完全にすることできる」
//   ＋「返信か AIX の判断を先に完全にして、それから細かくしていくのが一番効率よくて質も上がる」・10巡目）:
//   返信か AIX かの判断は「お客様の発言に答えるのに、スタッフだけが知る情報が要るか」（P0 ca55d42b）。
//   要るならどのボタン・どのピッカーで送るか。要らないなら返信。そのためにブレインが
//   「どのボタン・ピッカーが、どのスタッフだけが知る情報を送るのか」「似たボタンとの線」を知っている必要がある。
//   旧はボタンの説明が5か所（aix-taxonomy の AIX_STAFF_NOTES・brain-core の AIX_CAPABILITY_MAP・aix-jev の JEV_AIX_OPTIONS・
//   aix-pickers の AIX_PICKERS・page.tsx のメニューの sub）に分かれ、ブレインはピッカーの層をほとんど知らず、説明の古い所があった。
//
// 作り方（手書きで二重に持たない）:
//   ・ボタンの名前・ピッカーの値と文言は AIX_PICKERS（aix-pickers.ts＝画面の実物）・AIX_BUTTON_LABELS（aix-taxonomy.ts）から作る
//   ・内覧挨拶（greeting_viewing）の専用ピッカー（page.tsx の内覧前/内覧後→申込/申込誘導/確認事項/引き続き探す）は aix-pickers.ts の AIX_PICKERS に足した（10/08）
//   ・ここで書くのは「知識」だけ: そのボタン・ピッカーが送るスタッフだけが知る情報（staffOnly）・使う場面（when＝実送信の多数派・竹内さんの番）・似たボタンとの線（lines）
//     when の数字は scripts/audit-r10-path-truth.ts（5/30〜の全部の番・押下の記録は 6/26〜）で数えた物
//
// 使う所: ①正解の表と一致率（scripts/audit-r10-path-truth.ts の catalogKeyOfPress）②ブレイン（brain-core が場面に関係するボタン・ピッカーだけを渡す＝catalogBlockForBrain）
import { stagedOnGlobal } from "./staged-global";
import { boundaryNoteFor } from "./aix-catalog-boundary-notes"; // 2026-12-12 作業員R1（#688・AIX_CATALOG_BOUNDARY_NOTES 既定 off） // 2026-12-10 作業員D（統括役の決め・env だけで読んでいた物を名簿へ・既定 off）
import { AIX_PICKERS, type PickerOption } from "./aix-pickers";
import { AIX_BUTTON_LABELS } from "./aix-taxonomy";
import { aixNewPickers1020Enabled, screeningPickerForBrain, isPropertyInfoCheckPattern, NEW_CHECK_PATTERNS_1020, PROPERTY_INFO_BUTTON } from "./aix-new-pickers";
import type { ReplyScene } from "./reply-scene";
import { isScreeningButtonAction, screeningBrainEnabled, screeningButtonEnabled, SCREENING_BUTTON } from "./aix-owner-answers-1021";
import { AIX_LEARNED } from "./aix-catalog-learned";
import { aixOccupantPickerEnabled, OCCUPANT_CHECK_PATTERN } from "./aix-occupant-picker";
import { holdFloorPickerForBrain, HOLD_CHECK_PATTERN, FLOOR_CHECK_PATTERN } from "./aix-hold-floor-picker";
import { learnedLine, meaningfulWriteContains, type LearnedMeaning } from "./aix-meaning-learn";
import { aixCatalogMapEnabled, catalogMapIntro, mapRowFor, mapHeadLine } from "./aix-catalog-map"; // 2026-11-12 作業員21: BRAIN_AIX_CATALOG_MAP=on の時だけ各ボタンの頭の行を表から作る（既定 off）
import { catalogDecidedOn, CATALOG_DECIDED, RESULT_ROW_KEY, SOURCE_BRANCH_LINE, decisionOrderDecided, DECIDED_WHO_HIDE } from "./aix-catalog-decided"; // 2026-12-27 作業員W1（#1943・AIX_CATALOG_DECIDED 既定 off）: on の時だけ一覧の古い線を竹内さんの今の決めの文で差し替える
import { withAboutSiblings, aboutSiblingLine, aboutButtonInfoTail } from "./aix-catalog-about-siblings"; // 2026-12-31 作業員W1（#2125 案5・AIX_CATALOG_ABOUT_SIBLINGS 既定 off）: on かつ出口が読む時だけ【物件について→設備について】の行と境目の線を出す

export type CatalogEntry = {
  /** 一覧の鍵: "ボタン" か "ボタン/ピッカーの値"（例 property_check_result/unavailable） */
  key: string;
  aixType: string;
  /** 画面のボタン名（AIX_PICKERS.button／AIX_BUTTON_LABELS） */
  button: string;
  /** ピッカー（主のピッカーの1つの値）。無いボタンは null */
  picker: { field: string; value: string; label: string } | null;
  /** このボタン・ピッカーで送る「スタッフだけが知る情報」。空＝スタッフだけが知る情報は無い（定型の資料・フォームを送るだけ） */
  staffOnly: string;
  /** 使う場面（お客様の発言・前のこちらの文） */
  when: string;
  /** 似たボタン・ピッカーとの線（こういう時はこちらではない） */
  lines?: string;
  /** ブレインが選んでよいか（false＝スタッフが自分で押す物・押されない物） */
  brainSelectable: boolean;
  /** 関係する場面（reply-scene）。ブレインに渡す時に場面で絞る。空＝どの場面でも渡す */
  scenes: readonly ReplyScene[];
  /**
   * 2026-12-27 作業員W1（台帳 #1771 ②・竹内さん 12/27「AIXボタンそれぞれのボタンの意味とそれぞれのピッカーの意味ちゃんとデータベースにいれておく」・KB 955ec904）:
   *   下の3つは表 aix_registry（scripts/lib/aix-registry.ts が毎朝この一覧から作る）に写す「意味」。ブレインの一覧（catalogBlockForBrain）・2通目の意味
   *   （aixMeaningForGenerator）・辞書の札（aix-dict-card）は読まない＝ブレインの材料は1文字も変わらない（届けるのは #1771 ⑤ BRAIN_AIX_REGISTRY_FACTS・既定 off）。
   *   竹内さんに確かめる前の下書き（出所はコードの一覧・画面の実物・aix/action の文の作り・竹内さんの決めの id）。確かめた物は AIX_MEANING_CONFIRMED に KB の id を足す
   */
  /** ボタンの目的（なぜこのボタンがあるか・ボタン単位） */
  purpose?: string;
  /** そのピッカーで何が変わるか（送る文・中身の違い・ピッカー単位） */
  effect?: string;
  /** 兄弟のピッカーとの境目（いつこちらを選ぶか・ピッカー単位） */
  sibling?: string;
};

type Know = Omit<CatalogEntry, "key" | "aixType" | "button" | "picker" | "effect" | "sibling">;

/** ボタンの主のピッカー（正解の表の粒度・ブレインに見せる粒度）。他の子のピッカー（物件数・誘導の有無 等）は一覧に出さない */
export const MAIN_PICKER_FIELD: Record<string, string> = {
  property_check_result: "check_pattern",
  property_send: "send_mode",
  property_recommendation: "pickup_type",
  estimate_sheet: "estimate_count",
  viewing_invite: "viewing_mode",
  application_push: "app_sub_mode",
  greeting_viewing: "app_sub_mode",
  acknowledge_check: "ack_preset",
  condition_hearing: "hearing_mode",
  followup_revive: "followup_sub_mode",
  cost_explain: "cost_explain_mode",
};

const ALL: readonly ReplyScene[] = [];
const S = (...s: ReplyScene[]) => s;

/** ボタンごとの知識（ピッカーの値ごとに上書きする時は PICKER_KNOW） */
const BUTTON_KNOW: Record<string, Know> = {
  property_check_result: {
    purpose: "確認の約束を果たす: 管理会社・代表・オーナーに確かめた結果（募集状況・入居日・室内写真・条件や交渉の結果）を届け、次の一手（見積・内覧・代わりの物件）につなぐ",
    staffOnly: "管理会社・代表・オーナーに確認して分かった結果（募集中か・募集終了・別の部屋・入居可能日・設備・費用の交渉の結果 等）",
    when: "確認の約束をした後、確認の結果が出た時（お客様の持ち込みの物件・聞かれた条件）",
    lines: "結果がまだ無い時は確認の約束の返信（2段）。資料・会話・会社の事実で答えられる質問（礼金・保証会社・駐車場・管理会社が資料にある）は返信",
    brainSelectable: true,
    scenes: S("property_share", "question", "cost", "viewing", "ack", "other"),
  },
  property_send: {
    purpose: "ご条件に合う物件を束で届けて選んで頂く（探す約束を果たす・内覧や見積へ進む入口）",
    staffOnly: "スタッフが検索して選んだ物件（資料）",
    when: "条件がそろっていて、スタッフが選んだ物件がある時（売上サポに今送れる物件がある）",
    lines: "送れる物件がまだ無い時は「ピックアップしてお送りさせて頂きます」の約束の返信（2段）。1件に絞って推す時は物件オススメ",
    brainSelectable: true,
    scenes: S("conditions", "considering", "ack", "other", "question"),
  },
  property_recommendation: {
    purpose: "1件に絞って推しどころを伝え、内覧・申込へ気持ちを進める（お客様の発言への答えより、スタッフが自分から出す物）",
    staffOnly: "スタッフが選んだ1件（資料の画像）とその推しどころ",
    // 2026-10-08 竹内: ピッカーは画面の6種（初回・新着・送った中から・条件広げ・代替・現状伝えて）が正
    when: "物件ピックアップした で複数送った直後に続けて1件を推す（送った中から）／新着が1件出た（追客・竹内さんの6割）／募集終了の代わり・条件を広げた・現状を伝えてから1件",
    lines: "複数件をまとめて送るのは物件ピックアップした。お客様の発言への答えとして選ぶ事は少ない（こちらから出す）",
    brainSelectable: true,
    scenes: S("conditions", "considering", "ack", "other"),
  },
  estimate_sheet: {
    purpose: "お部屋の初期費用を最大限割引した御見積書で示し、費用の不安をなくして内覧・申込へ進める",
    staffOnly: "管理会社の資料から作った御見積書の金額（最大限割引）",
    when: "御見積書が作れた時（見積の依頼に約束した後・物件確認の後の費用の質問）",
    lines: "見積る物件がまだ無い・作る前は「御見積書を作成しお送りさせて頂きます」の約束の返信（2段）。初期費用の中身の質問は初期費用について、安さを不審に思われたら初期費用を説明",
    brainSelectable: true,
    scenes: S("cost", "property_share", "question", "ack", "considering"),
  },
  viewing_invite: {
    purpose: "内覧の候補日を出して（退去予定のお部屋は内覧開始日を伝えて）内覧の日時を決める",
    staffOnly: "スタッフの空いている日時（内覧の候補日）・退去予定の部屋の内覧開始日",
    when: "内覧の希望（今見られる部屋）・初めての日時の指定・別の日程の問い",
    lines: "退去予定（入居中）の部屋は先に内覧開始日の確認の約束（2段）。日時が決まった後は待ち合わせ",
    brainSelectable: true,
    scenes: S("viewing", "considering", "ack", "question"),
  },
  meeting_place: {
    purpose: "決まった内覧の日時と待ち合わせの場所を確定して伝える",
    staffOnly: "内覧の確定（日時）と待ち合わせの場所・住所（番地まで）",
    when: "内覧の候補日を出した後、お客様が日時を選んだ・了承した",
    lines: "候補日を出す前の日時の指定は内覧日調整（内覧日指定あり）",
    brainSelectable: true,
    scenes: S("viewing", "ack"),
  },
  application_push: {
    purpose: "申込の意思を受けて（まだ決めていない方は後押しして）申込書・必要書類の手続きへ進める",
    staffOnly: "申込の手続き（申込書の様式・必要書類の案内）",
    when: "お客様が申込の意思を示した（「申込します」「ここで大丈夫です」）",
    lines: "見積書の後の前向きな反応だけでは内覧のご案内が先",
    brainSelectable: true,
    scenes: S("apply", "considering", "ack"),
  },
  greeting_viewing: {
    purpose: "内覧の当日にお客様が忘れずに来られるよう確かめる（内覧前）／内覧の後にお礼と次の一手を送る（内覧後）",
    staffOnly: "内覧の日時（内覧前）／内覧に行ったスタッフが分かった事（内覧後）",
    when: "確定した内覧の当日（内覧の前）＝お客様が内覧を忘れない・確実に来てもらうための確認（10/08 竹内さん「忘れないため」）／内覧の後のお礼（内覧後）",
    lines: "内覧当日のお客様の連絡（遅れる・向かう）は返信「かしこまりました！！お気をつけてお越しください😌！！」。今日もう当日の挨拶を送っていれば出さない",
    brainSelectable: true,
    scenes: S("viewing", "ack"),
  },
  condition_hearing: {
    purpose: "お部屋を探すのに要るご条件（エリア・家賃 等）をフォームでそろえて頂く",
    staffOnly: "",
    when: "初回でまだ物件を送っておらず、エリアと家賃の両方がそろっていない",
    lines: "エリアと家賃が分かっていれば物件ピックアップ（2段）",
    brainSelectable: true,
    scenes: S("other", "conditions"),
  },
  acknowledge_check: {
    purpose: "御見積書の後の「更に安くならないか」に、弊社代表に更なる割引を確かめる約束を送る",
    staffOnly: "",
    when: "御見積書を送った後にお客様が「更に安くならないか」と聞いた（初期費用を更に割引できるか）→ 代表確認（初期費用）の約束を AIX で送る（10/08 竹内さん）。結果は 確認した→代表に確認した",
    lines: "御見積書の前の「安くなりますか」は見積書送る。物件の募集状況の確認の約束は返信（2段）",
    brainSelectable: true,
    scenes: S("cost", "question", "considering", "other", "apply"),
  },
  followup_revive: {
    purpose: "お返事が止まったお客様（3日以上・申込の書類が届かない）にもう一度お声がけして話を戻す（物件に関わる追客は物件の側のボタン・7ea3753e）",
    staffOnly: "",
    when: "お客様の返信が止まった（3日以上）・申込の書類が届かない",
    brainSelectable: true,
    scenes: ALL,
  },
  cost_explain: {
    purpose: "安さを不審に思われた時に、安くできる仕組みと貸主からの報酬・還元額を説明して信頼して頂く",
    staffOnly: "貸主からの報酬（AD）と還元額",
    when: "費用の安さを不審に思われた・安い理由を聞かれた",
    brainSelectable: true,
    scenes: S("cost", "question"),
  },
  cost_breakdown: {
    purpose: "送った御見積書の内訳（何が含まれるか・家賃だけで入居できるか）を説明する",
    staffOnly: "送った御見積書の内訳（項目と金額）",
    when: "御見積書の後に初期費用の中身（何が含まれるか・家賃だけで入居できるか）を聞かれた",
    brainSelectable: true,
    scenes: S("cost", "question"),
  },
  guarantor_info: {
    purpose: "物件ごとの保証会社の名前と種類を伝える（資料に無い時・複数の物件の時）",
    staffOnly: "物件ごとの保証会社名・種類（管理会社に確認した物）",
    when: "保証会社そのもの（どこか・種類・通りやすさ）を聞かれた・複数の物件の保証会社を伝える",
    lines: "資料に保証会社が書いてある物件1件の質問は返信（8巡目・10/08 竹内さんの決定）。資料に無い時・種類を聞かれたが分類表で確かでない時・複数の物件の一覧だけ AIX",
    brainSelectable: true,
    scenes: S("question", "apply"),
  },
  phone_call: {
    purpose: "電話で話したいお客様に、電話をかけるボタンを送る",
    staffOnly: "",
    when: "お客様が電話で話したい（電話の依頼）",
    brainSelectable: true,
    scenes: ALL,
  },
  phone_followup: {
    purpose: "電話で話した内容をまとめて送る（スタッフが押す）",
    staffOnly: "電話で話した内容",
    when: "電話の後のまとめ（スタッフが押す）",
    brainSelectable: false,
    scenes: ALL,
  },
  zenryoku_support: {
    purpose: "探したが今はご条件に合うお部屋が無い事を伝え、新着が出次第お送りすると約束する",
    staffOnly: "スタッフが探した結果（条件に合うお部屋が今は無い）",
    when: "条件で探したが送れる物件が無かった時（新着が出次第送る約束）（10/08 竹内さん「進めて良い」）",
    lines: "送れる物件がある時は物件ピックアップした",
    brainSelectable: true,
    scenes: S("conditions", "ack", "considering"),
  },
  property_search: {
    purpose: "（文は送らない）拡張ツールで物件を探す操作",
    staffOnly: "",
    when: "（文は送らない）拡張ツールで探す操作。お客様への最初の一手は約束の返信（2段）",
    brainSelectable: false,
    scenes: ALL,
  },
};

/** ピッカーの値ごとの知識（ボタンの知識を上書き） */
const PICKER_KNOW: Record<string, Partial<Know>> = {
  "property_check_result/available": { staffOnly: "管理会社に確認した募集中の結果（＋最大限割引の御見積書を同封）", when: "確認の約束の後・募集中だった" },
  "property_check_result/unavailable": { staffOnly: "管理会社に確認した募集終了の結果", when: "確認の約束の後・募集が終わっていた（見積書を作ろうとして終わっていた時も）" },
  "property_check_result/alternative": { staffOnly: "聞かれた部屋は満室・同じ建物の別の部屋が募集中という結果" },
  "property_check_result/exclusive": { staffOnly: "専任物件で弊社から紹介できないという結果" },
  "property_check_result/move_in_date": { staffOnly: "退去日から計算した入居可能日（資料の画像）", lines: "資料に入居時期・退去予定日が書いてある時は返信（8巡目）。管理会社に入居日を聞いた結果は 確認した→入居日について（mgmt_move_in）＝入居日のピッカーは2つ" },
  "property_check_result/interior_photo": { staffOnly: "手元の室内写真・室内イメージ URL", when: "室内の写真を頼まれ、頼まれた物件の室内イメージが手元にある", lines: "手元に無い（持ち込み・建築中）は「室内のお写真撮影出来次第お送り」の約束の返信（2段）" },
  "property_check_result/other_room_check": { staffOnly: "同じ建物の別の部屋・別の間取りの有無" },
  "property_check_result/mgmt_availability": { staffOnly: "管理会社に聞いた募集状況（募集している／終了）", lines: "物件確認した（募集状況）の 物件あった／なかった と同じ中身。確認した（条件・交渉）側から送る時" },
  "property_check_result/vacate_date": { staffOnly: "管理会社に聞いた退去予定日", lines: "資料に退去予定日がある時は返信（8巡目）" },
  "property_check_result/mgmt_move_in": { staffOnly: "管理会社に聞いた入居可能日・希望日で入れるか", lines: "入居日のピッカーは2つ: 物件確認した→入居日確認した（退去日から計算・資料）／確認した→入居日について（管理会社の回答）" },
  "property_check_result/mgmt_initial_cost": { staffOnly: "管理会社・代表・オーナーとの初期費用の交渉の結果（礼金・消臭代を外せるか 等）", lines: "費用を知りたいだけの依頼は見積書送る" },
  "property_check_result/mgmt_proxy": { staffOnly: "代理契約の可否（管理会社の回答）" },
  "property_check_result/mgmt_two_person": { staffOnly: "二人入居の可否（管理会社の回答・2026-10-18）" },
  // 2026-10-23 竹内さんの決定（2d860ddb）入居者の条件について（ブレインが選べるのは AIX_OCCUPANT_PICKER=on の時だけ）
  "property_check_result/mgmt_occupant": { scenes: S("question", "property_share", "considering"), staffOnly: "管理会社に確認したお子様のご入居の可否・年齢などの条件", when: "「子ども不可ですか」「小学生でも入居できますか」に管理会社に確認すると約束した後", lines: "資料に「子供可・不可」が書いてある時は返信。二人入居の可否は 二人入居について" },
  "property_check_result/mgmt_lifeline": { staffOnly: "ライフラインの指定・連絡先（管理会社の回答）" },
  // 2026-10-20 竹内さんの新しいピッカー（ブレインが約束の続きに選ぶ・P1 408cf7bb「各ピッカーの役割を分かっていれば…」）
  "property_check_result/mgmt_screening": { scenes: S("apply", "question", "considering"), staffOnly: "管理会社・保証会社に確認した審査の見込みと必要書類", when: "事情（名義・保証人なし・職業・国籍）の審査の相談に確認を約束した後", lines: "保証会社の名前・種類・中身の無い不安は guarantor_info" },
  "property_check_result/mgmt_application_status": { scenes: S("apply", "question", "considering"), staffOnly: "管理会社に確認したほかの方の申込の有無・何番手・1番手の審査の状況", lines: "募集中かは 物件確認した（募集状況）" },
  "property_check_result/mgmt_contract_terms": { scenes: S("question", "cost"), staffOnly: "管理会社に確認した短期解約の違約金・クリーニング代・フリーレント（物件ごと）", lines: "一般的な目安は返信で答えてよい" },
  "property_check_result/mgmt_rent_negotiation": { scenes: S("cost", "question"), staffOnly: "家賃の値下げを交渉した結果", lines: "礼金・初期費用の交渉は mgmt_initial_cost。こちらから交渉を言い出さない" },
  "property_check_result/mgmt_surroundings": { scenes: S("question", "viewing"), staffOnly: "現地で見た・管理会社に聞いた日当たり・音・周辺の様子", lines: "資料の説明文だけで答えられる時は返信" },
  "property_check_result/room_vacancies": { scenes: S("question", "property_share"), staffOnly: "募集一覧で見た建物の募集中の号室・間取り・家賃", when: "建物の何部屋・どの号室が空いているかを聞かれた", lines: "1室の空きは 物件確認した（募集状況）・別の部屋の間取りは 室内写真を確認した" },
  "property_check_result/mgmt_guarantor": { staffOnly: "管理会社に聞いた保証会社・保証人・審査の条件", lines: "資料に保証会社が書いてある時は返信（8巡目）" },
  "property_check_result/mgmt_company": { staffOnly: "資料・管理会社で確かめた管理会社の名前・連絡先", lines: "資料の弊社帯の次の元付が分かる時は返信（8巡目）" },
  "property_check_result/mgmt_parking": { staffOnly: "管理会社に聞いた駐車場の有無・料金・空き", lines: "資料に駐車場の空き・料金がある時は返信（8巡目）" },
  "property_check_result/mgmt_pet": { staffOnly: "管理会社に聞いたペットの可否・条件" },
  "property_check_result/mgmt_equipment": { staffOnly: "管理会社に聞いた設備の有無", lines: "資料に書いてある設備は返信" },
  "property_check_result/nearby_parking": { staffOnly: "近隣の月極駐車場（名前・距離・料金・空き）" },
  "property_check_result/owner_other": { staffOnly: "オーナーに確認した内容と結果" },
  // 物件オススメの6種（2026-10-08 竹内「その形にする」・使う場面は竹内さんの実送信 248回 scripts/audit-r11-rec-picker-scenes.ts）
  "property_recommendation/新規ピックアップ": { when: "まだ物件を送っていない（初回の）お客様に1件だけ勧める（竹内さん 4%）", lines: "束を送った直後に続けて推すのは 送った中から" },
  "property_recommendation/新着1件": { when: "前に物件を送った後に新しく募集に出た1件を勧める（追客・束から1時間超・竹内さん 60%）", lines: "2件以上まとめて送るのは 物件ピックアップした→新着" },
  "property_recommendation/継続ピックアップ": { when: "AIX【物件ピックアップした】で複数件送った直後（1時間以内）に、続けてその中から1件を推す（竹内さん 23%・「お送りさせて頂きましたお部屋の中でも」）", lines: "1件しか送っていない時は使わない（「中でも」が成り立たない）" },
  "property_recommendation/条件広げピックアップ": { when: "条件を広げた束（物件ピックアップした→条件を広げた）を送った直後に、その中から1件を推す（竹内さん 6%）" },
  "property_recommendation/代替ピックアップ": { when: "気に入った・聞いた物件が募集終了・紹介不可だった（物件確認した→物件なかった）後に代わりの1件（竹内さん 6%）", lines: "募集終了の結果をまだ伝えていない時は 物件確認した→物件なかった が先" },
  "property_recommendation/現状伝えて1件": { when: "ご条件どおりの空室が無い・ご希望エリアに無い現状を1文で伝えてから、退去予定・周辺の1件を勧める（まれ）" },
  "property_send/normal": { when: "まだ物件を送っていないお客様に初めて送る（初回まとめ）" },
  "property_send/new_arrival": { when: "前に送った後の新着（追客・他の物件も見たい）" },
  "property_send/widen": { when: "希望どおりが無く条件を広げて探した・お客様が条件を広げた" },
  "property_send/alternative": { when: "気に入った物件が募集終了・紹介不可の代わり（物件確認した→物件なかった の後）" },
  "estimate_sheet/single": { when: "お部屋1件の御見積書" },
  "estimate_sheet/multi": { when: "2〜3件の御見積書を一度に" },
  "viewing_invite/通常": { when: "内覧の希望（日時なし・今見られる部屋）に候補日を出す" },
  "viewing_invite/退去予定物件": { staffOnly: "管理会社に確認した退去予定の部屋の内覧開始日", when: "退去予定の部屋の内覧（確認の約束の後）" },
  "viewing_invite/内覧日指定あり": { when: "お客様が初めて日時を指定した（候補日を出す前）" },
  "viewing_invite/日程変更": { when: "決まった内覧の日時を変える" },
  "application_push/push": { when: "まだ決めていないお客様の申込の後押し（退去予定の先押さえ・部屋を抑えて内覧）" },
  "application_push/confirm": { when: "お客様が申込を決めた（確定のご連絡と次の手順）" },
  "application_push/format": { when: "申込を決めた後に申込書（記入フォーマット）を送る" },
  "application_push/docs_request": { when: "不足している書類の依頼" },
  "greeting_viewing/before": { staffOnly: "内覧の日時", when: "内覧の前（当日の朝・前日）の挨拶" },
  "acknowledge_check/daihyo_initial_cost": { when: "御見積書の後に「更に安くならないか」と聞かれた → 代表に初期費用の更なる割引を確認・交渉する約束（お客様あて）" },
  "acknowledge_check/kanri_boshu": { when: "（押下なし）管理会社に募集状況を確認する" },
  "followup_revive/apply_supplement": { when: "申込の書類・情報が届かないまま止まった" },
  "followup_revive/search_continue": { when: "物件を送った後に返信が3日以上止まった（お部屋探しを続けているか）" },
};

/**
 * ピッカーの意味（何が変わるか・兄弟との境目＝いつこちらを選ぶか）。2026-12-27 作業員W1（台帳 #1771 ②・竹内さんに確かめる前の下書き・LLM なし）。
 *   まず竹内さんの押した数の多い5つのボタン（物件確認した（募集状況）・物件ピックアップした・見積書送る・物件オススメ・内覧日調整）の主のピッカーだけ。
 *   出所: 画面の実物（aix-pickers の when・textType）・aix/action の send_mode ごとの文の作り（新着＝内覧のご案内なし／代替・初回＝あり 等）・
 *   PICKER_KNOW の when と線・竹内さんの決めの id（文の中の8字）。ブレインの一覧は読まない（CatalogEntry の effect／sibling の注）。
 *   無いピッカーは表で赤 no_sibling（兄弟との境目が無い）として数える。
 *   12/27 夕（③）: 竹内さんへの問い（owner_questions 9fb916c5・f8910976・3c83305f・16118403・02758123）に出した文に合わせ、
 *   決め済みの分かれ目を入れた（afd42bea・82027521・e40ae512・e2dfed6d・adc4d260・6bdfb441・ef5b7dbe・f44ca5c3・f9df2089・6e51c279）。
 *   ブレインの一覧（PICKER_KNOW・BUTTON_MAP）の古い線（内覧日指定あり の「初めて」・継続ピックアップ の「1時間」）は #1943 で直す（ここでは触らない）。
 */
const PICKER_MEANING: Readonly<Record<string, { effect: string; sibling: string }>> = {
  // 物件確認した（募集状況）: 結果のピッカー（スタッフが確かめてから選ぶ）
  "property_check_result/available": {
    effect: "聞かれたお部屋が募集中という結果を送る。最大限割引の御見積書を同封し、入居日・設備の質問もこの報告に添える（固定の文が中心）",
    sibling: "聞かれたお部屋そのものが募集中＝こちら。聞かれたお部屋は満室で同じ建物の別の部屋が空いている＝別の部屋が募集してた／募集が終わっていた＝物件なかった／専任で紹介できない＝専任物件だった",
  },
  "property_check_result/alternative": {
    effect: "聞かれたお部屋は満室と伝え、同じ建物で募集中の別の部屋を送る（同じ間取り／違う間取りは子のピッカー・残り1部屋のボタン・募集終了の部屋と代わりの部屋は自動で読み取る 33ceda3b・857788d6）。御見積書を同封する時もある（82027521）",
    sibling: "聞かれたお部屋が満室で同じ建物に別の空きがある＝こちら（お客様が「他の部屋はありますか」とも聞いていた時もこちら・3e5abad5）。聞かれたお部屋が空いている＝物件あった／建物に空きが無い＝物件なかった／聞かれたお部屋の結果と重ならずに別の部屋・別の間取りの有無だけを聞かれた＝別の部屋について確認した",
  },
  "property_check_result/unavailable": {
    effect: "募集終了・満室という結果を送る（見積書を作ろうとして終わっていた時も）。続きは引き続き探す・代わりの物件（物件ピックアップした→代替物件送り／物件オススメ→代替）",
    sibling: "聞かれたお部屋も同じ建物の別の部屋も空いていない＝こちら（「他の部屋は？」とも聞かれていて建物に空きが無い時もこちら・3e5abad5）。同じ建物に別の空きがある＝別の部屋が募集してた／空いているが専任で紹介できない＝専任物件だった",
  },
  "property_check_result/exclusive": {
    effect: "専任物件のため弊社からご紹介できないという結果を送る。続きは代わりの物件（afd42bea）",
    sibling: "お部屋は空いているが専任で紹介できない＝こちら。募集が終わっていた＝物件なかった",
  },
  "property_check_result/move_in_date": {
    effect: "募集状況の結果ではなく、退去日から計算した入居可能日を物件資料の画像で送る",
    sibling: "資料の退去日から入居可能日を計算して送る＝こちら。管理会社に入居日を聞いた答え＝確認した→入居日について／資料に入居時期・退去予定日が書いてある＝返信",
  },
  "property_check_result/interior_photo": {
    effect: "手元の室内写真・室内イメージの URL を物件名と一緒に固定の文で送る（AI は使わない）",
    sibling: "頼まれた物件の室内の写真が手元にある＝こちら。手元に無い（持ち込み・建築中）＝「撮影出来次第お送り」の約束の返信／別の部屋・間取りの有無＝別の部屋について確認した",
  },
  "property_check_result/other_room_check": {
    effect: "同じ建物の別の部屋・別の間取りがあるか（ある／ない）の結果を送る",
    sibling: "聞かれたお部屋の結果と重ならずに、お客様が同じ建物の別の部屋・間取りの有無を聞いた＝こちら（空きの有無と同じ扱い・e2b9458c）。聞かれたお部屋が満室で「他の部屋は？」とも聞かれていた＝別の部屋が募集してた（空きがあれば・この重なりではこちらを使わない 3e5abad5）／その重なりで建物に空きが無い＝物件なかった（3e5abad5）／建物の募集中の号室の一覧＝物件について（募集号室）",
  },
  // 物件ピックアップした: 束の送り方（aix/action の send_mode ごとの文の作り）
  "property_send/normal": {
    effect: "ご条件からピックアップした束を初めて送る文（「ご条件からピックアップさせて頂きました」の形＋内覧のご案内の1文）",
    sibling: "まだ物件を送っていないお客様＝こちら（お客様が自分で条件を広げた後も新しいご条件どおりとしてこちら・852ab37e）。前に送った後に新しく出た物件＝新着まとめ／希望どおりが少なくこちらが条件を広げて探した＝条件広げまとめ／気にされた物件が満室・紹介不可の代わり＝代替物件送り",
  },
  "property_send/new_arrival": {
    effect: "前に送った後に新しく募集に出た物件を知らせる文（「新着で〜お部屋が○件募集にでました」・エリアと間取りを必ず入れる・内覧のご案内は入れない・申込の1行は選んだ時だけ）",
    sibling: "前に送った後の新着を2件以上まとめて＝こちら（初めて送る時は初回まとめ・お客様が自分で条件を広げた後の新着もこちら 852ab37e）。新着が1件で推す時＝物件オススメ→新着1件（1件ならオススメ・複数ならピックアップ ef5b7dbe・新着は1件が目安 4d91e2c8）",
  },
  "property_send/widen": {
    effect: "条件を広げて探した束を送る文（広げた条件ごとに具体的な数値・エリア名で1文ずつ説明・内覧のご案内は入れない）",
    sibling: "希望どおりが少なく、こちらが条件を広げて探した＝こちら（広げた条件を1文ずつ説明）。お客様が自分で条件を広げた（家賃の上限を上げた等）後の束＝初回まとめ／新着まとめ（新しいご条件どおりとして・条件広げまとめにしない 852ab37e）／広げずにご条件どおり＝初回まとめ／新着まとめ",
  },
  "property_send/alternative": {
    effect: "気にされた物件が空いていなかった代わりの束を送る文（「先ほどの物件は空室がない状況でしたが…代替のお部屋」＋内覧のご案内）",
    sibling: "物件確認した→物件なかった（満室・紹介不可）の後の代わり＝こちら。満室をまだ伝えていない＝物件確認した→物件なかった が先／代わりを1件に絞って推す＝物件オススメ→代替",
  },
  // 見積書送る: 御見積書の数
  "estimate_sheet/single": {
    effect: "お部屋1件の御見積書（最大限割引）と送り状を送る",
    sibling: "見積るお部屋が1件＝こちら。2〜3件を一度に＝複数件",
  },
  "estimate_sheet/multi": {
    effect: "2〜3件の御見積書を一度に送る（2通目の文は2件分について書く・12adf1bd）",
    sibling: "見積るお部屋が2件以上＝こちら。1件＝1件",
  },
  // 物件オススメ（1件特にオススメ）: 何の1件を推すか（画面の6種が正・450965aa）
  "property_recommendation/新規ピックアップ": {
    effect: "まだ物件を送っていないお客様に、最初から1件だけに絞って推す文",
    sibling: "初回で1件だけ推す＝こちら（まれ・竹内さん 4%）。初回に何件か送る＝物件ピックアップした→初回まとめ／束を送った後にその中から推す＝送った中から",
  },
  "property_recommendation/新着1件": {
    effect: "前に物件を送った後に新しく募集に出た1件を推す文（追客・2通目は「新着で〜かなりオススメ出来るお部屋が募集に出ました」で始める 6bdfb441）",
    sibling: "送った後に新しく募集に出た1件＝こちら（竹内さん 60%）。新着が2件以上＝物件ピックアップした→新着まとめ（ef5b7dbe）／前に送った部屋を改めて推す＝送った中から",
  },
  "property_recommendation/継続ピックアップ": {
    effect: "物件ピックアップした で何件か送った後に、その中から1件を推す文（何件か送った時は「お送りさせて頂きましたお部屋の中でも」の形・1件だけの時は比べる形にしない e40ae512）",
    sibling: "何件か送った後にその中から1件＝こちら（時間が空いても・前に送った部屋を改めて推す時も e2dfed6d・6a5413e5・adc4d260・450965aa・竹内さん 23%）。1件しか送っていない時は比べる形（中でも）にしない（e40ae512）／条件を広げた束の後＝条件広げ／新しく出た1件＝新着1件",
  },
  "property_recommendation/条件広げピックアップ": {
    effect: "条件を広げた束（物件ピックアップした→条件広げまとめ）の中から1件を推す文",
    sibling: "条件を広げた束を送った後にその中から1件＝こちら（竹内さん 6%）。ご条件どおりの束の後＝送った中から",
  },
  "property_recommendation/代替ピックアップ": {
    effect: "気にされた物件が募集終了・紹介不可だった代わりの1件を推す文",
    sibling: "物件確認した→物件なかった の後の代わりを1件＝こちら（竹内さん 6%）。代わりを何件か束で＝物件ピックアップした→代替物件送り／満室をまだ伝えていない＝物件確認した→物件なかった が先",
  },
  "property_recommendation/現状伝えて1件": {
    effect: "ご条件どおりの空室が無い・ご希望エリアに無い現状を先に1文で伝えてから、退去予定・周辺の1件を推す文（現状の種類は子のピッカー）",
    sibling: "ご条件どおりが今は無い現状を伝えてから1件＝こちら（まれ）。合うお部屋が全く無い＝全力サポート／条件を広げた束＝物件ピックアップした→条件広げまとめ",
  },
  // 内覧日調整（内覧へ！）: 日時の決め方（内覧日指定あり・退去予定物件は画面の固定の文／通常は aix/action）
  "viewing_invite/通常": {
    effect: "スタッフの空いている日時から内覧の候補日を出す文（カレンダーを付けられる・会話に合わせる時は AI が書く）",
    sibling: "今見られるお部屋の内覧の希望で日時がまだ＝こちら。お客様が日にち・時間帯を言った（候補日を出した後でも）＝内覧日指定あり（f44ca5c3）／退去予定のお部屋＝退去予定物件／決まった日時・時間を変える＝日程変更（f9df2089）／日と時刻が決まった後＝待ち合わせ",
  },
  "viewing_invite/退去予定物件": {
    effect: "退去予定のお部屋の内覧開始日（管理会社に確認した物）を伝える固定の文",
    sibling: "退去予定（入居中）のお部屋で内覧開始日が分かった＝こちら。開始日がまだ分からない＝先に確認の約束の返信（c91fa3f9）／今見られるお部屋＝通常",
  },
  "viewing_invite/内覧日指定あり": {
    effect: "お客様が言った日にち・時間帯に応える固定の文（候補日を出した後でも・確認の約束にしない f44ca5c3）",
    sibling: "お客様が日にち・時間帯を言った＝こちら（候補日を出した後でも f44ca5c3）。日時の指定がまだ＝通常／一度決まった日時・時間を変える＝日程変更（f9df2089）／日と時刻が決まった後＝待ち合わせ／他の方の申込が入っている部屋＝先に内覧できるかを確かめる約束の返信（6e51c279）",
  },
  "viewing_invite/日程変更": {
    effect: "決まった内覧の日時・時間を変える文（返信だけで済ませない f9df2089）",
    sibling: "一度決まった内覧の日時・時間を変える＝こちら（f9df2089）。まだ決まっていない内覧の日にち・時間帯の指定＝内覧日指定あり／候補日を出した後の「別の日程は？」＝内覧日調整（31dda200）",
  },
};

/**
 * 竹内さんが意味を確かめたボタン・ピッカー（鍵 → 記録した設計知見の id・日）。#1771 ③ の問いの答えを ④ で設計知見に1本ずつ入れたら、ここに足す
 *   （表は毎朝コードから作り直す＝確かめた意味はコードと設計知見に残る・朝の作り直しで消えない）。答えに合わせて上の文も直す
 *   2026-12-30 統括役（#1771 ④・竹内さん 12/30 昼「AIX のピッカーやボタンのところ、それぞれのデータベースをちゃんと整理して」KB 05036e16）:
 *   12/27〜28 の問い5本の答えを入れた（答えから2日、この表は空のままだった＝決めたのに届いていない）。
 *   確かめたのは竹内さんに見せた要約の粒（目的・ピッカーの分かれ目・隣との境目）だけ。2通目の言い回しなど細かい文は確かめていない（各 KB の本文の注）。
 *   答えで直した文: 物件ピックアップした の3つ（お客様が自分で広げた後は新しいご条件どおり＝初回／新着・852ab37e）、
 *   物件確認した の3つ（満室と「他の部屋は？」が重なった時は 別の部屋が募集してた／物件なかった・別の部屋について確認した は使わない・3e5abad5）。
 *   ブレインが読む一覧の文（PICKER_KNOW の when・BUTTON_MAP）の同じ2か所はここでは直さない（変えるとブレインの材料が変わる＝試験が要る）。
 *   直す所は AIX_CATALOG_DECIDED の表（#1943・作業員W1）に入れて off/on で比べる。
 *   物件確認した の頭の行（鍵 property_check_result）は 確認した（条件・交渉）と同じ1行なので付けない（問い 9fb916c5 は 物件確認した（募集状況）だけ）。
 */
export const AIX_MEANING_CONFIRMED: Readonly<Record<string, { kb: string; on: string }>> = {
  // 内覧日調整（内覧へ！）: 問い 02758123「この通り」
  viewing_invite: { kb: "cea3926b", on: "2026-12-27" },
  "viewing_invite/通常": { kb: "cea3926b", on: "2026-12-27" },
  "viewing_invite/内覧日指定あり": { kb: "cea3926b", on: "2026-12-27" },
  "viewing_invite/退去予定物件": { kb: "cea3926b", on: "2026-12-27" },
  "viewing_invite/日程変更": { kb: "cea3926b", on: "2026-12-27" },
  // 見積書送る: 問い 3c83305f「この通り」
  estimate_sheet: { kb: "34f3ef9a", on: "2026-12-27" },
  "estimate_sheet/single": { kb: "34f3ef9a", on: "2026-12-27" },
  "estimate_sheet/multi": { kb: "34f3ef9a", on: "2026-12-27" },
  // 物件オススメ（1件特にオススメ）: 問い 16118403「この通り」
  property_recommendation: { kb: "8cfec93c", on: "2026-12-27" },
  "property_recommendation/継続ピックアップ": { kb: "8cfec93c", on: "2026-12-27" },
  "property_recommendation/新着1件": { kb: "8cfec93c", on: "2026-12-27" },
  "property_recommendation/新規ピックアップ": { kb: "8cfec93c", on: "2026-12-27" },
  "property_recommendation/条件広げピックアップ": { kb: "8cfec93c", on: "2026-12-27" },
  "property_recommendation/代替ピックアップ": { kb: "8cfec93c", on: "2026-12-27" },
  "property_recommendation/現状伝えて1件": { kb: "8cfec93c", on: "2026-12-27" },
  // 物件ピックアップした: 問い f8910976「イ 新しいご条件どおり」
  property_send: { kb: "852ab37e", on: "2026-12-27" },
  "property_send/normal": { kb: "852ab37e", on: "2026-12-27" },
  "property_send/new_arrival": { kb: "852ab37e", on: "2026-12-27" },
  "property_send/widen": { kb: "852ab37e", on: "2026-12-27" },
  "property_send/alternative": { kb: "852ab37e", on: "2026-12-27" },
  // 物件確認した（募集状況）: 問い 9fb916c5（12/28 0時台・満室と別の部屋の重なりの分かれ目）
  "property_check_result/available": { kb: "3e5abad5", on: "2026-12-28" },
  "property_check_result/alternative": { kb: "3e5abad5", on: "2026-12-28" },
  "property_check_result/unavailable": { kb: "3e5abad5", on: "2026-12-28" },
  "property_check_result/exclusive": { kb: "3e5abad5", on: "2026-12-28" },
  "property_check_result/move_in_date": { kb: "3e5abad5", on: "2026-12-28" },
  "property_check_result/interior_photo": { kb: "3e5abad5", on: "2026-12-28" },
  "property_check_result/other_room_check": { kb: "3e5abad5", on: "2026-12-28" },
};

/** ボタンの意味（目的・送る情報・使う時・線）。一覧に無いボタンは null（表のボタンだけの行が読む） */
export function buttonMeaningOf(aixType: string): { purpose: string; staffOnly: string; when: string; lines: string } | null {
  const k = BUTTON_KNOW[aixType];
  return k ? { purpose: k.purpose ?? "", staffOnly: k.staffOnly, when: k.when, lines: k.lines ?? "" } : null;
}

function optionsOf(aixType: string): PickerOption[] {
  const field = MAIN_PICKER_FIELD[aixType];
  const spec = AIX_PICKERS[aixType];
  return spec?.pickers.find((p) => p.key === field)?.options ?? [];
}

function buttonLabel(aixType: string): string {
  if (aixType === "property_check_result") return "物件確認した（募集状況）／確認した（条件・交渉）";
  return AIX_PICKERS[aixType]?.button ?? AIX_BUTTON_LABELS[aixType] ?? aixType;
}

/** 物件確認した の値が「確認した（条件・交渉）」側か（画面は別のボタン） */
export function isConditionCheckPattern(v: string | null | undefined): boolean {
  return !!v && (/^mgmt_|^owner_|^daihyo_/.test(v) || v === "vacate_date" || v === "nearby_parking");
}

/** 全ボタン×主のピッカーの一覧（コードから作る） */
export function buildAixCatalog(): CatalogEntry[] {
  const out: CatalogEntry[] = [];
  const types = [...new Set([...Object.keys(AIX_PICKERS), ...Object.keys(AIX_BUTTON_LABELS), "greeting_viewing", "zenryoku_support"])];
  for (const t of types) {
    const know = BUTTON_KNOW[t];
    if (!know) continue;
    const opts = optionsOf(t).filter((o, i, a) => a.findIndex((x) => x.label === o.label) === i); // 誘導の 申込/apply のような別名は1つに
    const field = MAIN_PICKER_FIELD[t];
    const base = { aixType: t, button: buttonLabel(t) };
    if (!opts.length) { out.push({ key: t, ...base, picker: null, ...know }); continue; }
    for (const o of opts) {
      const k = `${t}/${o.value}`;
      const over = PICKER_KNOW[k] ?? {};
      const btn = t === "property_check_result" ? (isPropertyInfoCheckPattern(o.value) ? PROPERTY_INFO_BUTTON : isConditionCheckPattern(o.value) ? "確認した（条件・交渉）" : "物件確認した（募集状況）") : base.button;
      out.push({ key: k, aixType: t, button: btn, picker: { field: field ?? "", value: o.value, label: o.label }, ...know, when: over.when ?? (o.when || know.when), ...over, ...(PICKER_MEANING[k] ?? {}) });
    }
  }
  return out;
}
export const AIX_CATALOG: readonly CatalogEntry[] = buildAixCatalog();

// ─── 押した AIX → 一覧の鍵（正解の表） ─────────────────────────────────────────────

export type PressRecord = {
  aix_type: string | null;
  check_pattern?: string | null;
  send_mode?: string | null;
  app_sub_mode?: string | null;
  picker_choices?: unknown;
  /** 送った文（aix_usage_logs.generated_text か AIX の通の本文）。ピッカーの記録が無い古い押下の推定に使う */
  text?: string | null;
};
export type PressKey = { key: string; source: "recorded" | "inferred" | "button_only" };

const REC_LEGACY: Record<string, string> = { new_arrival: "新着1件", widen: "条件広げピックアップ", normal: "新規ピックアップ", alternative: "代替ピックアップ" };

/**
 * 押した AIX をボタン×主のピッカーの鍵にする。記録（check_pattern・send_mode・app_sub_mode・picker_choices）を先に、
 * 無ければ送った文から推定する（推定は source=inferred で分ける）。
 */
export function catalogKeyOfPress(p: PressRecord): PressKey {
  const t = String(p.aix_type ?? "");
  const pc = (p.picker_choices && typeof p.picker_choices === "object" ? p.picker_choices : {}) as Record<string, unknown>;
  const s = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
  const txt = String(p.text ?? "").normalize("NFKC");
  const rec = (v: string | null): PressKey | null => (v ? { key: `${t}/${v}`, source: "recorded" } : null);
  const inf = (v: string): PressKey => ({ key: `${t}/${v}`, source: "inferred" });
  switch (t) {
    case "property_check_result": {
      const r = rec(s(p.check_pattern) ?? s(pc.check_pattern));
      if (r) return r;
      if (!txt) return { key: t, source: "button_only" };
      if (/室内(?:の)?(?:写真|画像|イメージ)|室内写真/.test(txt)) return inf("interior_photo");
      if (/募集(?:が)?終了|満室|申込(?:が|み)?入|埋まって|ご紹介(?:が)?(?:出来|でき)(?:ない|ません)|専任/.test(txt)) return inf(/専任/.test(txt) ? "exclusive" : "unavailable");
      if (/別の(?:お)?部屋|他の(?:お)?部屋[^\n]{0,10}募集/.test(txt)) return inf("alternative");
      if (/入居(?:可能)?日|ご入居可能|退去予定/.test(txt) && !/募集中/.test(txt)) return inf("move_in_date");
      if (/募集中|募集して|ご紹介可能|空いて/.test(txt)) return inf("available");
      return { key: t, source: "button_only" };
    }
    case "property_send":
      return rec(s(p.send_mode) ?? s(pc.send_mode)) ?? (/新た(?:に|な)|新着/.test(txt) ? inf("new_arrival") : txt ? inf("normal") : { key: t, source: "button_only" });
    case "property_recommendation": {
      const v = s(pc.pickup_type) ?? s(p.send_mode);
      if (v) return { key: `${t}/${REC_LEGACY[v] ?? v}`, source: "recorded" };
      if (!txt) return { key: t, source: "button_only" };
      if (/新た(?:に|な)|新着|募集に出/.test(txt)) return inf("新着1件");
      if (/中でも|お送りさせて(?:頂|いただ)きました(?:お部屋|物件)の中/.test(txt)) return inf("継続ピックアップ");
      return inf("新規ピックアップ");
    }
    case "estimate_sheet":
      return rec(s(pc.estimate_count)) ?? (txt ? inf((txt.match(/【[^】]+】/g) ?? []).length >= 2 ? "multi" : "single") : { key: t, source: "button_only" });
    case "viewing_invite": {
      const r = rec(s(pc.viewing_mode));
      if (r) return r;
      if (!txt) return { key: t, source: "button_only" };
      if (/退去予定/.test(txt)) return inf("退去予定物件");
      if (/変更/.test(txt)) return inf("日程変更");
      return inf("通常");
    }
    case "application_push":
      return rec(s(p.app_sub_mode) ?? s(pc.app_sub_mode)) ?? (/記入欄】|・\s*氏名/.test(txt) ? inf("format") : txt ? inf("push") : { key: t, source: "button_only" });
    case "greeting_viewing":
      return rec(s(p.app_sub_mode)) ?? { key: t, source: "button_only" };
    case "acknowledge_check":
      return rec(s(pc.ack_preset)) ?? (/代表/.test(txt) ? inf("daihyo_initial_cost") : { key: t, source: "button_only" });
    case "condition_hearing":
      return rec(s(pc.hearing_mode)) ?? { key: t, source: "button_only" };
    case "followup_revive":
      return rec(s(pc.followup_sub_mode)) ?? { key: t, source: "button_only" };
    default:
      return { key: t, source: "button_only" };
  }
}

/** 鍵のボタンの部分 */
export const buttonOfKey = (k: string) => k.split("/")[0];
/** 物件確認した の鍵の「話題」（結果のあった／なかったはスタッフが確認してから選ぶので、ブレインと比べる時は寄せる） */
export function topicKey(k: string): string {
  const [b, v] = k.split("/");
  if (b !== "property_check_result") return b === "acknowledge_check" ? "acknowledge_check" : k;
  if (!v || /^(?:available|unavailable|alternative|exclusive|mgmt_availability)$/.test(v)) return "property_check_result/募集状況";
  if (v === "interior_photo" || v === "other_room_check" || v === "room_vacancies") return `property_check_result/${v}`;
  if (v === "move_in_date" || v === "mgmt_move_in" || v === "vacate_date") return "property_check_result/入居日";
  return `property_check_result/条件:${v}`;
}

// ─── ブレインに渡す一覧（場面に関係するボタン・ピッカーだけ） ──────────────────────────

/** 判断の順番（竹内さん 10/08・P0 ca55d42b） */
export const AIX_DECISION_ORDER = [
  "【返信か AIX かの決め方（この順番で決める）】",
  "① お客様の今の発言に答えるのに「スタッフだけが知る情報」（管理会社・代表・オーナーに確認した結果・スタッフが選んだ物件・御見積書の金額・スタッフの空いている日時・内覧の確定と住所・交渉の結果・撮影した写真）が要るか。",
  "② 要らない（会話・物件の資料・会社の事実・送った記録で答えられる／お礼・了承だけ）→ 返信。",
  "③ 要るが、その情報がまだ手元に無い（これから確認・探す・作る）→ 約束の返信（2段: 確認させて頂きます／ピックアップしお送りさせて頂きます／御見積書を作成しお送りさせて頂きます）。AIX は結果が出てから。",
  "④ 要り、その情報を送る時 → 下の一覧のどのボタン・どのピッカーで送るかを決める（ピッカーまで決まらないボタンは選ばない）。",
  "⑤ スタッフだけが知る情報が無くても AIX で送る物（10/08 竹内さん）: 条件ヒアリングのフォーム・申込フォーマット・内覧挨拶（当日の確認・内覧後のお礼）。",
].join("\n");

/** 物件確認した の「結果」のピッカー（スタッフが確認してから選ぶ＝ブレインは選ばない・まとめて1行で見せる） */
const RESULT_PICKERS = new Set(["available", "unavailable", "alternative", "exclusive"]);

/**
 * 2026-10-14 押されない AIX（ブレインが選んでもスタッフが押さない）の材料（竹内さん 10/13「AIX か返信か分別できる必要がある」）。
 *   数え（30日 839番・scripts/audit-split-reply-aix.ts）: ブレインが選んだ番でスタッフが同じ AIX を押した／返信で済ませた
 *     guarantor_info 0/10・返信 6 ／ cost_explain 1/5・返信 3 ／ greeting_viewing 1/5（内覧の挨拶は時刻でスタッフが出す）
 *   候補からは消さない（押す番はある）＝出す条件を材料で絞る。戻す: BRAIN_AIX_LOW_PRESS_NOTE=off
 */
export const LOW_PRESS_NOTES: Record<string, string> = {
  guarantor_info: "押された実績（30日）: ブレインが選んだ 10番で押されたのは 0（返信で答えた 6）。保証会社の一般的な事・審査の通りやすさ・資料に書いてある保証会社は返信で答える。選ぶのは、スタッフが確かめた複数の物件の保証会社の一覧を送る時だけ",
  cost_explain: "押された実績（30日）: ブレインが選んだ 5番で押されたのは 1（返信で答えた 3）。2,980円・仲介手数料0円の仕組みは会社の事実＝返信で答える。選ぶのは、お客様が安さを強く疑い、物件ごとの還元の説明（スタッフだけが知る AD）を送る時だけ",
  greeting_viewing: "押された実績（30日）: ブレインが選んだ 5番で押されたのは 1。内覧の挨拶は当日の朝（内覧前）・内覧が終わった後（内覧後）にスタッフが時刻で出す物＝お客様の発言（お礼・了承・遅れる・着いた）への答えとしては選ばない（その番は返信）",
};
export function lowPressNote(aixType: string, env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): string {
  if ((env.BRAIN_AIX_LOW_PRESS_NOTE ?? "").trim().toLowerCase() === "off") return "";
  return LOW_PRESS_NOTES[aixType] ?? "";
}

/**
 * 2026-10-14（ブレインの入口の洗い出し #2）: 決定論の場面（reply-scene）でボタンまで絞ると、場面 other で申込へ・内覧調整・見積書送る・待ち合わせ場所が消えた
 *   （60日・押下ありの 458番中、押された AIX が一覧に無い番 80＝17.5%・other では 54中24。「ここの家で決めたいです」「1303号室でお願いします」「ここ見てみたいです」）。
 *   ボタンは全場面で全部出し、場面で絞るのはピッカーの細目だけ（場面外のボタンはピッカーの行を省いて1行）。戻す: BRAIN_CATALOG_ALL_BUTTONS=off
 */
export function catalogAllButtonsEnabled(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean {
  return (env.BRAIN_CATALOG_ALL_BUTTONS ?? "").trim().toLowerCase() !== "off";
}
// ─── 2026-10-22 DB から学んだ意味（竹内基準）・場面の読みが弱い時は全部のピッカー ─────────────────────────
//   竹内さん「データベース見たらボタン毎の意味やピッカー毎の意味が分かるから、その意味を理解すればもっと判断の質上がる」。
//   意味は scripts/learn-aix-meanings.ts が 竹内さんの送信（staff_writer='takeuchi'）と定義・決定だけから作る（app/lib/aix-catalog-learned.ts）。
//   従業員の押下は正解にしない（押し間違いが多い）。お手本が足りないピッカーは「定義で判断」と出す。
//   切替（どれも既定 off＝今まで通り）: AIX_CATALOG_LEARNED=on … ブレインの一覧のピッカーの行に学んだ1行を添える
//                                       AIX_CATALOG_UNCERTAIN_FULL=on … 場面の読みが弱い番（evidence が none 等）は全部のボタンのピッカーの細目を出す
export function aixCatalogLearnedEnabled(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean {
  return stagedOnGlobal("AIX_CATALOG_LEARNED", env);
}
export function catalogUncertainFullEnabled(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean {
  // 2026-10-22 試験 aixunc-on（60問）: 道 44→47・合格 34→38・本当の悪化 0 → 既定 on（止める AIX_CATALOG_UNCERTAIN_FULL=off）
  return (env.AIX_CATALOG_UNCERTAIN_FULL ?? "").trim().toLowerCase() !== "off";
}
/** 場面の読み（resolveReplyScene の evidence）が弱い＝当てにならない番 */
export const WEAK_SCENE_EVIDENCE: ReadonlySet<string> = new Set(["none", "empty", "ack_with_appraisal", "phone", "conditions_kw", "viewing_time", "cost_r7", "viewing_r7", "considering_r7"]);
export function isSceneUncertain(scene: ReplyScene | null | undefined, evidence: string | null | undefined): boolean {
  return !scene || scene === "other" || WEAK_SCENE_EVIDENCE.has(String(evidence ?? ""));
}
/** 学んだ意味（ピッカーの鍵 → 無ければボタンの鍵） */
export function learnedMeaningFor(aixType: string, pickerValue?: string | null): LearnedMeaning | null {
  return (pickerValue ? AIX_LEARNED[`${aixType}/${pickerValue}`] : undefined) ?? AIX_LEARNED[aixType] ?? null;
}
/**
 * AIX の2通目・テンプレートの生成に渡す「このピッカーの意味」の塊（まだどこにもつないでいない・使う側で切替を持つ）。
 *   目的・竹内さんの文の中身と型・次の一手・竹内さんのお手本（伏せた文）。お手本が足りない時は定義だけ。
 */
export function aixMeaningForGenerator(aixType: string, pickerValue?: string | null, o: { maxExemplars?: number } = {}): string {
  const m = learnedMeaningFor(aixType, pickerValue);
  const e = AIX_CATALOG.find((x) => x.key === (pickerValue ? `${aixType}/${pickerValue}` : aixType)) ?? AIX_CATALOG.find((x) => x.aixType === aixType);
  if (!m && !e) return "";
  const L: string[] = [`【このボタン・ピッカーの意味（竹内基準）】${e ? `${e.button}${e.picker ? `→${e.picker.label}` : ""}` : aixType}`];
  if (m?.purpose) L.push(`目的: ${m.purpose}`); else if (e) L.push(`目的: ${e.staffOnly || "定型の文"}／${e.when}`);
  const wc = m ? meaningfulWriteContains(m) : [];
  if (wc.length) L.push(`竹内さんの文に入る物: ${wc.join("・")}`);
  if (m?.structure) L.push(`竹内さんの文の型: 受け ${m.structure.uke}%・金額 ${m.structure.amount}%・約束 ${m.structure.promise}%・訴求 ${m.structure.appeal}%・締め ${m.structure.close}%`);
  if (m?.nextStep.length) L.push(`この後に多い事: ${m.nextStep.join("・")}`);
  const ex = (m?.exemplars ?? []).slice(0, o.maxExemplars ?? 2);
  if (ex.length) L.push("竹内さんのお手本（伏せた文・言い回しの参考。事実は今の材料から）:", ...ex.map((x) => `「${x}」`));
  else if (m?.needsOwnerGold) L.push("竹内さんのお手本が少ない（定義どおりに書く）");
  return L.join("\n");
}

export function catalogBlockForBrain(scene: ReplyScene | null | undefined, o: { includeAll?: boolean; env?: Record<string, string | undefined>; sceneUncertain?: boolean; learned?: boolean } = {}): string {
  const fullForUncertain = !!o.sceneUncertain && catalogUncertainFullEnabled(o.env ?? (typeof process !== "undefined" ? process.env : {}));
  const learnedOn = o.learned ?? aixCatalogLearnedEnabled(o.env ?? (typeof process !== "undefined" ? process.env : {}));
  const inScene = (e: CatalogEntry) => o.includeAll || fullForUncertain || !scene || !e.scenes.length || e.scenes.includes(scene);
  const allButtons = catalogAllButtonsEnabled(o.env);
  // 2026-10-20 新しいピッカー: AIX_NEW_PICKERS_1020=on でない時はブレインに見せない
  const envNow = o.env ?? (typeof process !== "undefined" ? process.env : {});
  const newOff = !aixNewPickers1020Enabled(envNow);
  // 2026-10-21 竹内さん C9: 【審査について】の中に 保証会社について（guarantor_info）・審査について（ご相談）（mgmt_screening）を並べる（値は今まで通り・名前だけ）。
  //   mgmt_screening をブレインが選べるのは AIX_NEW_PICKERS_1020=on か AIX_SCREENING_BUTTON=brain の時だけ（既定は今まで通り見せない）
  const scrOn = screeningButtonEnabled(envNow);
  const scrBrain = screeningBrainEnabled(envNow);
  // 2026-12-27 作業員W1（台帳 #1943・統括役 12/27 18:57）: on の時だけ竹内さんの今の決め（12/16 ebf25577「資料の事実は全部 AIX」ほか）の文で差し替える表。off＝null＝一覧は1字も変わらない
  const D = catalogDecidedOn(envNow) ? CATALOG_DECIDED : null;
  // 2026-12-31 作業員W1（#2125 案5）: withAboutSiblings は off・出口が読まない時は受け取った配列をそのまま返す（on かつ SENT_SCOPE_EQUIPMENT_AIX の時だけ 募集号室について の直後に 設備について（sent_equipment）を足す）
  const rows = withAboutSiblings(AIX_CATALOG
    .filter((e) => e.brainSelectable && (allButtons || inScene(e)) && !(newOff && e.picker && (NEW_CHECK_PATTERNS_1020 as readonly string[]).includes(e.picker.value) && !(scrBrain && e.picker.value === "mgmt_screening"))
      // 2026-10-22 新しいピッカーを既定 on にしても、審査について（ご相談）は明示の on か brain の時だけ
      && !(e.picker?.value === "mgmt_screening" && !screeningPickerForBrain(envNow))
      // 2026-10-23 入居者の条件について は AIX_OCCUPANT_PICKER=on の時だけ
      && !(e.picker?.value === OCCUPANT_CHECK_PATTERN && !aixOccupantPickerEnabled(envNow))
      // 2026-10-28 お部屋止めについて・床の色について は AIX_HOLD_FLOOR_PICKER=on の時だけ（画面のピッカーは押した時だけ動く）
      && !((e.picker?.value === HOLD_CHECK_PATTERN || e.picker?.value === FLOOR_CHECK_PATTERN) && !holdFloorPickerForBrain(envNow))
      // 2026-12-27 作業員W1（#1943）: 竹内さんの決めで使わないピッカー（入居日確認した 2331d3a4・確認した→募集状況 e2b9458c）は on の時だけ外す
      && !(D && D[e.key]?.hide))
    .map((e) => (scrOn && isScreeningButtonAction(e.aixType, e.picker?.value ?? null) ? { ...e, button: e.aixType === "guarantor_info" ? `${SCREENING_BUTTON}→保証会社について` : SCREENING_BUTTON } : e)), envNow);
  const byBtn = new Map<string, CatalogEntry[]>();
  for (const e of rows) { const k = `${e.aixType}|${e.button}`; if (!byBtn.has(k)) byBtn.set(k, []); byBtn.get(k)!.push(e); }
  const lines: string[] = [D ? decisionOrderDecided(AIX_DECISION_ORDER) : AIX_DECISION_ORDER, `【AIX のボタン×ピッカー（${scene && !fullForUncertain ? `場面「${scene}」に関係する物` : fullForUncertain ? "場面の読みが弱いので全部" : "全部"}）＝aix の値はボタンのキー・check_pattern はピッカーの値】`];
  const mapOn = aixCatalogMapEnabled(envNow);
  if (mapOn) lines.push(catalogMapIntro());
  if (learnedOn) lines.push("（各行の「竹内さんの文の中身」「次」は竹内さんの送信から学んだ意味。従業員の押下は基準にしない。お手本が少ない物は定義で判断）");
  if (D) lines.push(SOURCE_BRANCH_LINE); // 2026-12-27 作業員W1（#1943）: 確かめた結果・物件の事実の分かれ道（出所→約束を挟むか→合流）
  const outside: string[] = [];
  for (const [k, es0] of byBtn) {
    const [t, btn] = k.split("|");
    const bk = BUTTON_KNOW[t];
    // 場面の外のボタンは1行にまとめる（ボタン名と送る情報の頭だけ・ピッカーの細目は省く）
    // 2026-10-20 物件について（募集号室）は場面の外の1行に出さない（質問・物件の共有の場面だけ＝場面ごとの長さの上限）
    if (allButtons && !es0.some(inScene) && btn === PROPERTY_INFO_BUTTON) continue;
    if (allButtons && !es0.some(inScene)) { outside.push(`${t}【${btn}】${bk?.staffOnly ? `＝${Array.from(bk.staffOnly).slice(0, 24).join("")}` : ""}`); continue; }
    const es = allButtons ? es0.filter(inScene) : es0;
    // 2026-10-20 新しいボタン「物件について」は送る情報が別（募集一覧で見た号室・間取り・家賃）
    //   2026-12-31 作業員W1（#2125 案5）: 組に 設備について（sent_equipment）が出る時だけ送る情報に資料の設備を足す（off・出ない時は空＝1字も変わらない）
    const btnInfo = btn === PROPERTY_INFO_BUTTON ? `募集一覧で見た建物の募集中の号室・間取り・家賃（AI なしで一覧）${aboutButtonInfoTail(es.map((e) => e.key), envNow)}` : bk?.staffOnly;
    const mr = mapOn && btn !== PROPERTY_INFO_BUTTON ? mapRowFor(t, btn) : null;
    const mh = mr ? mapHeadLine(mr) : null;
    const dB = D?.[t]; // 2026-12-27 作業員W1（#1943）: ピッカーの無いボタン（待ち合わせ・保証会社について・電話をかける）の線・使う時・押されない注
    if (mh) lines.push(`- ${t}【${btn}】 送る情報: ${mh.info}｜${mh.line}${!es[0].picker ? `｜使う時: ${dB?.when ?? es[0].when}` : ""}`);
    else
    lines.push(`- ${t}【${btn}】 送る情報: ${btnInfo || "（定型の文・フォーム。スタッフだけが知る情報なし）"}${(dB?.lines ?? bk?.lines) && !es[0].picker ? `｜線: ${dB?.lines ?? bk?.lines}` : ""}${!es[0].picker ? `｜使う時: ${dB?.when ?? es[0].when}` : ""}`);
    const low0 = lowPressNote(t);
    const dLow = dB?.low;
    const low = low0 && dLow ? dLow : low0;
    if (low) lines.push(`    ・${low}`);
    // 2026-12-12 作業員R1（#688・AIX_CATALOG_BOUNDARY_NOTES 既定 off）: 隣の AIX との境目の1行（物件確認した は結果のピッカーの行の下）
    const bnote = t === "property_check_result" ? "" : boundaryNoteFor(t, envNow);
    if (bnote) lines.push(`    ・境目: ${bnote}`);
    if (!es[0].picker) { const ll = learnedOn ? learnedLine(AIX_LEARNED[t]) : ""; if (ll) lines.push(`    ・${ll}`); continue; }
    if (t === "property_check_result" && btn.startsWith("物件確認した")) {
      const res = es.filter((e) => RESULT_PICKERS.has(e.picker!.value)).map((e) => e.picker!.label);
      if (res.length) lines.push(`    ・結果のピッカー（${res.join("／")}）: ${D?.[RESULT_ROW_KEY]?.result ?? `確認の約束の後、スタッフが確認してから選ぶ（ブレインは check_pattern を空にする）。${bk?.lines ?? ""}`}`);
      const rnote = res.length ? boundaryNoteFor(t, envNow) : "";
      if (rnote) lines.push(`    ・境目: ${rnote}`);
    }
    if (t === "property_check_result" && btn.startsWith("確認した")) {
      // 誰に確認したか（画面の check_who の実物から作る・ブレインが代表／オーナーを知らなかった穴）
      //   2026-12-27 作業員W1（#1943）: on の時は 近隣の月極駐車場 を外す（画面の HIDDEN_KOSHO_WHO と同じ・物件について へ移った e2b9458c・8ede0717）
      const who = (AIX_PICKERS.property_check_result.pickers.find((p) => p.key === "check_who")?.options ?? []).filter((o) => !(D && DECIDED_WHO_HIDE.has(o.value)));
      if (who.length) lines.push(`    ・誰に確認したか: ${who.map((o) => `${o.label}（${o.when}）`).join("／")}`);
    }
    for (const e of es) {
      if (t === "property_check_result" && RESULT_PICKERS.has(e.picker!.value)) continue;
      const dP = D?.[e.key]; // 2026-12-27 作業員W1（#1943）: on の時だけピッカーの線・使う時を竹内さんの今の決めの文に
      // 2026-12-31 作業員W1（#2125 案5）: 設備の兄弟の2行（sent_equipment・mgmt_equipment）は on かつ出口が読む時だけ境目の線（決めの表 D より先・off は null＝今の線）
      const own = aboutSiblingLine(e.key, envNow) ?? dP?.lines ?? PICKER_KNOW[e.key]?.lines;
      // 2026-10-20: 切替 off の時は 駐車場について の説明を今まで通りに（バイク置き場の言葉をブレインに出さない）
      const when = dP?.when ?? (newOff && e.picker!.value === "mgmt_parking" ? e.when.replace("駐車場・バイク置き場の有無・料金・空き（中で駐車場／バイク置き場を選ぶ）", "駐車場の有無・料金・空き") : e.when);
      const ll = learnedOn ? learnedLine(AIX_LEARNED[e.key]) : "";
      lines.push(`    ・${e.picker!.label}（${e.picker!.value}）: ${when}${own ? `｜${own}` : ""}${ll ? `｜${ll}` : ""}`);
    }
  }
  if (outside.length) lines.push(`- 今の場面の外のボタン（場面の読みが外れていることもある＝会話の事実で選んでよい・ピッカーは画面でスタッフが選ぶ）: ${outside.join(" ／ ")}`);
  return lines.join("\n");
}

/**
 * 2026-10-23 D案 3周目: 今の場面のボタン（細目まで全文で核に渡す物）。catalogBlockForBrain の inScene と同じ決め方（場面の読みが弱い時の「全部」は使わない）。
 *   場面が無い時は全部のボタン（＝縮めない）
 */
export function catalogSceneButtons(scene: ReplyScene | null | undefined): string[] {
  const out: string[] = [];
  for (const e of AIX_CATALOG) {
    if (!e.brainSelectable) continue;
    if (scene && e.scenes.length && !e.scenes.includes(scene)) continue;
    if (!out.includes(e.aixType)) out.push(e.aixType);
  }
  return out;
}
