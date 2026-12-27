// app/lib/no-unasked-promise.ts — 答えるだけ・聞き返すだけの番に、頼まれていない次の約束（ピックアップ・見積）を書き手へ渡さない（純関数・既定 off）
//
// 竹内さんの決め（2026-12-13 未明・KB P1 1ce03414）:
//   問い「お客様の質問（家賃相場・設備・保証会社など）に答えるだけの番では、約束を付けないのが基本でしょうか？」→ 竹内さん「付けないのが基本」。
//   答えの後に「ピックアップしてお送りします」等の次の約束を付けない。お客様が探してほしい・確認してほしいと言った時だけ付ける。
//   直す時は出口で消すのでなく入口（書き手に渡す話題・方針）で。関係: 81f0727b（ピックアップと新着は別の約束）・2ba0b56e（出し切りの後の範囲）・
//   fca0a40e（物件・費用の番で「確認させて頂きます」の約束だけで返すのは正しい形＝その問いの答えが手元に無い時の確認は消さない）。
//
// 根拠（作業員W2・W4 12/13・本番 line_watch_turns 30日）: 返信の番で下書きが頼まれていない約束を足した外れの出所は
//   ①ブレインの key_topics／reply_direction に「〜でピックアップする旨」（brain-core のルール⑨「懸念→条件変換した再ピックアップ」が
//     質問だけの番にも当たる・#19940「1階ですか?」→「旭区の都心寄りで新たにピックアップする旨」）
//   ②two-stage の pickup_unless_ack の固定の話題「お客様の発言への答え（物件のご紹介が要る時はピックアップしお送りする約束）」
//   ③generate-reply の条件提示の既定の話題「エリア・家賃条件を受け取り即ピックアップ宣言」
//   → どれも書き手に渡る「必ず含める話題」と方針の文。ここで、お客様が頼んでいない種類の約束の話題を外し、方針の文に1行の但し書きを足す。
//
// 守る線（消さない物）:
//   - お客様が探してほしい（探して・ありますか・紹介・送って・広げ・他に・似た…）と言った番のピックアップの約束
//   - お客様が自分で探している事を言った番（「2LDKを探してまして」「部屋探し中」「探そうと思って」）＝頼まれた側・何も外さない（竹内さんの決め 12/23）
//   - お客様が見積・初期費用を聞いた番の見積の約束
//   - 確認の約束（その問いの答えが資料に無い時の「確認させて頂きます」は答えそのもの＝fca0a40e）は、この部品では外さない
//   - 了承だけの番（別の決まり ack-form／ack-exhausted が持つ）・物件の持ち込み（brought_*）・入居が先（far_move_in）・条件を並べた発言は当てない
//   - 条件を言った番（condition_change_type が非 null・条件提示の場面）は、相場・古さ・理由・審査を聞く問いの時だけ当てる
//     （それ以外の「〜でもいけますか」「〜はないですか」は探す依頼＝実送信はピックアップの約束）
//   - ピックアップの約束が台帳で開いている時・ブレインが「約束済み」と書いた時はピックアップを外さない（言い直しは別の決まり）
//
// スイッチ: REPLY_NO_UNASKED_PROMISE（既定 off・switch-stage の名簿）。
// テスト: npx tsx app/lib/__tests__/no-unasked-promise.test.ts
import { stagedOnGlobal } from "./staged-global";
import type { ContractAsk } from "./turn-contract";

type Env = Record<string, string | undefined>;
export const noUnaskedPromiseOn = (env: Env = typeof process !== "undefined" ? process.env : {}): boolean =>
  stagedOnGlobal("REPLY_NO_UNASKED_PROMISE", env);

export type PromiseKind = "pickup" | "estimate";

const nfkc = (s: string | null | undefined) => String(s ?? "").normalize("NFKC");

/** お客様が探してほしい・物件を送ってほしいと言った（ピックアップの約束を付けてよい） */
const ASK_PICKUP_RE =
  /探(?:して|せ|し(?:ます|てほし|てもら|て(?:頂|いただ)))|紹介(?:して|可能|でき|頂|いただ|お願い)|送って(?:ほし|もら|(?:頂|いただ)|くだ|下さ)|(?:物件|お部屋|部屋|ところ|所)[^\n。]{0,12}(?:あります|ありますか|あったり|ありませんか|ないですか|無いですか|ありません|出ますか|でますか)|(?:他|ほか)(?:に|の|で|なら|には)[^\n。]{0,14}(?:あり|ない|無い|出|物件|お部屋|部屋)|広げ|似た|候補|おすすめ|オススメ|お勧め|ピックアップ|新着|(?:エリア|地域|駅|沿線)[^\n。]{0,8}(?:でも|も)(?:いい|良い|大丈夫|OK)|(?:で|にて)お願い(?:します|したい|致します)|あれば(?:助かり|嬉し|うれし|お願い|ありがた|送って|教えて)|(?:見|探し)たい|(?:[はもてがっ]|とか|物件|部屋|とこ)(?:ない|無い)(?:ん)?(?:です|でしょう)か|ございます(?:でしょう)?か|ありません(?:でしょう)?か|ならどう|でもいけ|増えます|(?:とか)?でも(?:大丈夫|いい|良い|OK|構いません|かまいません)|(?:物件|お部屋|部屋)[^\n。]{0,6}変わ/;
/** 2026-12-16 作業員W4（方向の文の30日の当て #19935 51bdf318「都島区はあったりしますか？」）: 地名の後の「あったり・ありますか」も探す依頼（控えめな側＝当てる番が減るだけ） */
const AREA_ASK_RE = /(?:区|市|町|駅|線|沿線|エリア|周辺|辺り|あたり)(?:は|も|に|で|だと|なら)?(?:あったり|あります(?:か|かね)|ありませんか|ないですか|無いですか)/;
/**
 * 2026-12-23 W1（竹内さんの決め 12/23「〇〇を探してまして、おすすめの場所や安い所は…のように、探している事を本人が言った番は、
 *   相場などの答えに探す約束も付ける」・q564 d65c387a 12/04 の実物「2LDKを探してましておすすめの場所や安いところはありますでしょうか？」）:
 *   お客様が自分で探している・探し始めた・探すつもりと言った番は、答えるだけの番でなく探す約束を頼まれた側（何も外さない＝off と同じ）。
 *   今までの網（ASK_PICKUP_RE の「探して」）は「探してまして・探しています」だけを拾い、「部屋探し中・探そうと・お部屋探しをしていて・
 *   探す予定・探し始めた」は拾わずに、ピックアップの約束を外していた（ブレインの材料にも「入れない」の1行が出ていた）。
 *   こちらが探した結果を聞く「探していただいた物件」・打ち消し「探していません」は入れない。名詞の「家探しのご相談」（の＋名詞）も入れない（#18627 の線）。
 *   お部屋でない物を探す「18時に間に合う日を探してみます」（q534）・「駐車場を探しています」も入れない。
 */
const SEARCHING_SAID_RE = /(?<!(?:日|時間|日程|日にち|予定|駐車場|書類|保証人|仕事|職場)[をもの]?)(?:探し(?:て(?:い(?!ただ|ない|ません)|お(?!らず|りません)|ま(?!せん)|る|み|も(?!ら))|中|始め|はじめ)|探した(?:ん|けど|けれど|が|ところ|のですが|のに|結果)|探そう|探す(?:予定|つもり|ところ|ので|んです))|(?:部屋|家|物件|住まい|新居|賃貸|引っ?越し先)探し(?:を|中|して|て|始|はじめ|は|の(?:途中|最中|真っ最中))/;
/** お客様が自分で探している事を言った（探す約束を頼まれた側・竹内さんの決め 12/23） */
export function customerSaidSearching(customerText: string | null | undefined): boolean {
  return SEARCHING_SAID_RE.test(nfkc(customerText));
}
/** 条件を並べた発言（3行以上が条件の行）＝条件提示（最初の問い合わせのフォーム等） */
const CONDITION_LINE_RE = /家賃|[0-9]\s*(?:LDK|DK|K)\b|ワンルーム|築|徒歩|分以内|入居|エリア|[0-9.]+\s*万/i;
/** 2026-12-15 作業員W4: 発言に条件の語があるか（ブレインの前の見分け answer-only-brain-note が condition_change_type の代わりに使う） */
export function hasConditionWords(t: string | null | undefined): boolean { return CONDITION_LINE_RE.test(nfkc(t)); }
/** 条件を言った番でも「答えるだけ」に数える問い（相場・古さ・高さ・理由・審査の可否＝事実や見立てを聞く） */
const FACT_Q_RE = /相場|高い|安い|古(?:い|く)|なんで|どうして|なぜ|理由|違い|審査|保証会社/;
/** お客様が見積・初期費用（の額）を聞いた・頼んだ（見積の約束を付けてよい） */
const ASK_ESTIMATE_RE = /見積|初期費用|(?:いくら|幾ら|おいくら)|費用[^\n。]{0,8}(?:知りたい|教えて|どのくらい|どれくらい)|総額/;
/** 2026-12-16 作業員W4（統括役・竹内さんの決め 56d334a6「値下げを聞かれたら AIX の見積書から送る」と同じ向き・30日の当て #22160 effba46a「この4つもこんな感じの行けるんですか？」）:
 *  物件を指して「〜も行けますか／いけますか」・値下げ・割引を聞くのは、割引の見積の依頼に数える（見積の約束を外さない側＝当てる番が減るだけ） */
const ASK_DISCOUNT_RE = /(?:この|その|あの|こちら|そちら|これら?|それら?)[^\n。？?]{0,14}(?:も|は)[^\n。？?]{0,14}(?:行け|いけ)(?:ます|る)|値下げ|値引き|割引|安くな(?:り|る|ら)/;
/** 問い・聞き返しの形（？・か・ですかね・でしょうか・教えて） */
const QUESTION_RE = /[?？]|(?:です|ます|でしょう|ません|ました|ある|ない|いい|良い)か(?:ね|な)?(?:[。！!〜~\s]|$)|でしょうか|ますかね|ですかね|(?:です|ます|い|た)よね|かな(?:[。！!〜~\s]|$)|教えて|知りたい|どうなり|どのような|どんな|いつ(?:頃|ごろ|から|まで)?[^\n。]{0,10}(?:です|ます|でしょう)/;
/** お客様が物件を持ち込んだ（URL・募集の資料の貼り付け）＝確認と見積の約束は別の決まり（two-stage の brought_*）が持つ */
const BROUGHT_RE = /https?:\/\/|by SUUMO|suumo\.jp|homes\.co\.jp|athome\.co\.jp|chintai\.net|canary/i;
const LISTING_WORDS = ["敷金", "礼金", "管理費", "共益費", "間取", "㎡", "徒歩", "築"];
/** 後でまた連絡・相談してよいか（時期が先） */
const LATER_CONTACT_RE = /時期が[^\n。]{0,6}先|(?:その時|その際|時期が来)[^\n。]{0,12}(?:また|改めて)|(?:また|改めて)[^\n。]{0,6}(?:伺|連絡|ご連絡|相談|ご相談)/;
/** ブレインの話題・方針が「前の約束の言い直し」と書いている（新しい約束ではない＝外さない） */
const RESTATE_RE = /約束済み|約束通り|約束どおり|前の約束|約束中/;

/**
 * 2026-12-23 W2（統括役の頼み・本物の外れ「探す約束を足す」19番・台帳 #1488・竹内さんの決め 1ce03414／a8a116e1 の入口の読みの抜け）:
 *   本番 DB（line_watch_turns 30日の返信の番 302・下書きが探す約束を書きスタッフは書いていない番 44）で、入口が「頼まれた」「答えるだけでない」と
 *   読んで外さなかった番のうち、実送信が答えだけだった2つの言い方:
 *   ① 送った・持ち込みの「他の物件」の状況を聞く問い（#25122「他の物件は募集してなかったですか？」→ 実送信「確認できたお部屋は7件のみ」・
 *      #26548「他の物件はどのような感じですか？」→ 実送信「コーポ北川・ハイコート福島は即日ご案内可能」）。ASK_PICKUP_RE の「他の…物件」が探す依頼と読んでいた。
 *      → 状況（募集して・空いて・どう・どのような）を聞く句だけ外して読む。同じ句に「ありますか・ないですか・送って・探して・紹介」がある時は外さない（探す依頼のまま）。
 *   入れなかった物: 条件を言った番の方面の見立ての問い（#19878「他なら南の方になりますかね？」・この部品の上の注の実例）は FACT_Q_RE に当たらないが、
 *     本番の番は台帳のピックアップの約束が開いていた（digest pp=true＝openPickupPromise で「頼まれた」側）ので、網を足しても外れは直らない（30日で効く番 0）。
 *     元は台帳が「探させていただきましたが新着での募集ございませんでした…条件を広げていただけましたら追加で」を約束が開いたままと読む事（統括役へ報告）。
 *   スイッチ REPLY_NO_UNASKED_PROMISE_GAPS（既定 off）。off は今と1文字も変わらない。答えるだけの番の見分け（answerOnlyTurn・customerAskedKinds）を使う
 *   書き手の入口（REPLY_NO_UNASKED_PROMISE）とブレインの材料の1行（BRAIN_ANSWER_ONLY_NOTE）の両方で同じ読みになる（入口だけ・出口で本文は消さない）。
 */
export const noUnaskedGapsOn = (env: Env = typeof process !== "undefined" ? process.env : {}): boolean =>
  stagedOnGlobal("REPLY_NO_UNASKED_PROMISE_GAPS", env);
/** ①「他の物件は募集してなかったですか」「他の物件はどのような感じですか」＝送った・持ち込みの物件の状況を聞く句 */
const OTHER_STATUS_Q_RE = /(?:他|ほか)の(?:物件|お部屋|部屋)(?:は|って|も)[^\n。？?]{0,16}?(?:募集(?:して|され|中|に出)|空いて|どう(?:です|でした|なり|な(?:感じ|ん))|どのよう|どんな|いかが|如何)[^\n。？?]{0,16}[?？]?/g;
/** ①の句でも探す依頼の言い方がある時は外さない */
const OTHER_ASK_KEEP_RE = /ありますか|あります(?:かね|でしょう)|ないですか|無いですか|ありませんか|あったり|出て(?:い)?ますか|送って|探し|探す|紹介|見たい|欲しい|ほしい|ピックアップ/;
/** ①の句を外した字（探す依頼の網に当てる用）。gaps が off なら元のまま */
const withoutOtherStatusQ = (t: string, gaps: boolean): string => (gaps ? t.replace(OTHER_STATUS_Q_RE, (m) => (OTHER_ASK_KEEP_RE.test(m) ? m : "□")) : t);

/** 問いの形の文だけ（行・句点で分ける） */
function questionParts(t: string): string[] {
  return t.split(/\n|(?<=[。？?])/).map((x) => x.trim()).filter((x) => x && QUESTION_RE.test(x));
}

/**
 * 2026-12-24 W1（統括役の頼み・REPLY_NO_UNASKED_PROMISE を pct:50 に上げる前に、30日の当ての本当の悪化 #23971 ed7695c5 12/15 の形を直す・
 *   竹内さんの決め 1ce03414「お客様が探してほしいと言った時だけ付ける」の入口の読みの抜け）:
 *   お客様が問いの中で新しい条件を「〇〇の物件／お部屋」の形で言った番（「〇〇県は都市ガスの物件は少ないのでしょうか？」）は、実送信が
 *   答え＋「都市ガスのお部屋をご希望でしたら、そのご条件でもピックアップしてお送りさせて頂きます」＝その条件で探す約束を頼まれた側。
 *   今までの網は「ありますか・探して」の語が無いので答えるだけの番と読み、その探す約束を書き手に渡さなかった（下書きにも実送信にもあった約束を外す側＝悪化）。
 *   → 問いの文に「設備・条件の語＋（の・付き・可…）＋物件／お部屋」がある時はピックアップを頼まれた側に数える（入口の読み・当てる番が減る側だけ・出口で本文は触らない）。
 *   入れない物（答えるだけの番のまま）:
 *     ・指した物件の設備を聞く問い（「この部屋は都市ガスですか」「こちら都市ガスの物件ですか」「〇〇号室は…」＝設備の有無の答え・equipment-question が持つ）
 *     ・家賃・初期費用・相場・広さ・駅・エリアの語（条件の語でも相場・理由の問いは答えるだけ＝#19972「淀川区は家賃相場高いですか？」・
 *       #22498「なんでそんなに初期費用安いんですかね」・#18487「結構古くないですか？」の線＝30日で直る6番は全部このまま）
 *   スイッチは新しく作らない（この読みは REPLY_NO_UNASKED_PROMISE・BRAIN_ANSWER_ONLY_NOTE が on の時だけ呼ばれる answerOnlyTurn の中＝off は今と1文字も変わらない）。
 */
const NEW_COND_WORD =
  "(?:都市ガス|プロパン|LPガス|オール電化|オートロック|宅配(?:ボックス|BOX|ロッカー)|独立洗面|バス・?トイレ(?:別|セパレート)|追い?焚き?|浴室乾燥|" +
  "室内洗濯機|エレベータ|駐車場|駐輪場|バイク置|ペット|楽器|角部屋|最上階|[0-9]+階以上|南向き|(?:インター)?ネット(?:無料|込み)|Wi-?Fi|家具家電|防音|" +
  "ウォークイン|WIC|床暖|食洗機|カウンターキッチン|システムキッチン|[2-3]口コンロ|IH|ロフト|メゾネット|分譲|デザイナーズ|リノベ|新築|築浅|" +
  "二人入居|2人入居|ルームシェア|SOHO|保証人不要|フリーレント)";
const NEW_COND_PROPERTY_RE = new RegExp(
  `${NEW_COND_WORD}[ー]?(?:が|も)?(?:の|な|付き|付|つき|あり|有り|可|可能|対応|OK|込み)?(?:の)?(?:物件|お部屋|部屋|賃貸|マンション|アパート|ところ|とこ)`, "i");
/** 指した物件の問い（この・こちら・号室・送って頂いた…）＝設備の有無を聞く答えるだけの問い */
const POINTED_RE = /この|その(?!他|ほか)|あの|こちら|そちら|あちら|ここ|そこ|号室|今回の|先ほど|先程|さっき|前回|上記|[0-9]+件目|どちら|どっち|両方|送って(?:頂|いただ)いた|紹介(?:して)?(?:頂|いただ)いた|お送り(?:頂|いただ)いた/;
/** 問いの中で新しい条件を物件の形で言った（その条件で探す約束を頼まれた側・#23971 の形） */
export function newConditionPropertyAsk(customerText: string | null | undefined): boolean {
  return questionParts(nfkc(customerText)).some((q) => NEW_COND_PROPERTY_RE.test(q) && !POINTED_RE.test(q));
}

/** お客様の発言が頼んだ約束の種類（gaps: REPLY_NO_UNASKED_PROMISE_GAPS の読み・既定は段で読む） */
export function customerAskedKinds(customerText: string | null | undefined, gaps: boolean = noUnaskedGapsOn()): Set<PromiseKind> {
  const t = nfkc(customerText);
  const out = new Set<PromiseKind>();
  const tAsk = withoutOtherStatusQ(t, gaps);
  if (ASK_PICKUP_RE.test(tAsk) || AREA_ASK_RE.test(tAsk) || newConditionPropertyAsk(t)) out.add("pickup");
  if (ASK_ESTIMATE_RE.test(t) || ASK_DISCOUNT_RE.test(t)) out.add("estimate");
  return out;
}

/** 話題・方針の1文が約束している種類（ピックアップ・新着・探す／見積を作る・送る） */
const TOPIC_PICKUP_RE = /ピックアップ|(?:お|再度|改めて|新たに)?探(?:す|し|させ)|新着|(?:募集に)?出次第|(?:オススメ|おすすめ|お勧め)[^\n。]{0,12}(?:お部屋|物件)[^\n。]{0,16}(?:お送り|送る|ご紹介|紹介)|(?:お部屋|物件)[^\n。]{0,10}(?:お送りする|を送る)(?:約束|旨|宣言)|物件提案|再提案/;
const TOPIC_ESTIMATE_RE = /(?:御|お)?見積(?:書|もり|り)?[^\n。]{0,16}(?:作成|お送り|送る|お出し|ご用意|お作り|約束|宣言)/;
export function promiseKindsOfTopic(topic: string | null | undefined): Set<PromiseKind> {
  // 2026-12-16 作業員W4（統括役・30日の当て #18627「東京の家探しのご相談可否を会社の事実で答え」）: 「お部屋探し・家探し」（名詞）は探す約束に数えない（外す話題が減る側）
  const t = nfkc(topic).replace(/(?:お部屋|部屋|お家|家|住まい|物件)探し/g, "□");
  const out = new Set<PromiseKind>();
  if (TOPIC_PICKUP_RE.test(t)) out.add("pickup");
  if (TOPIC_ESTIMATE_RE.test(t)) out.add("estimate");
  return out;
}

export type AnswerOnlyInput = {
  /** この番のお客様の発言（連投をつないだ物・最後のこちらの送信の後） */
  customerText: string | null | undefined;
  /** ブレインの condition_change_type（非 null＝条件を言った番＝当てない） */
  conditionChangeType?: string | null;
  /** 条件提示の場面（generate-reply の isConditionPresented） */
  conditionPresented?: boolean;
  /** 了承・お礼だけの番（別の決まりが持つ＝当てない） */
  ackOnly?: boolean;
  /** 申込以降（対象外） */
  postApply?: boolean;
  /** 台帳でピックアップの約束がまだ開いている（言い直しは ack-form／pending の決まりが持つ＝ピックアップは外さない） */
  openPickupPromise?: boolean;
  /** 2026-12-15 作業員W4（竹内さんの決め a8a116e1）: 開いているピックアップの約束の種類。new_arrival（「引き続き新着で…お送り」の続く約束）は言い直さない＝答えるだけの番で外す */
  openPickupKind?: "new_arrival" | "pickup" | null;
  /** 入居の時期が先（ブレインの far_move_in・連絡日の約束は別の決まり fact_move_in_later_110days）＝当てない */
  farMoveIn?: boolean;
  /** 2026-12-23 W2: REPLY_NO_UNASKED_PROMISE_GAPS の読み（無ければ段で読む・試験と監査は渡す） */
  gaps?: boolean;
};
export type AnswerOnlyVerdict = { answerOnly: boolean; asked: Set<PromiseKind>; why: string };

/** 答えるだけ・聞き返すだけの番か（お客様が問いを書き、条件の言い直し・了承だけでない番） */
export function answerOnlyTurn(i: AnswerOnlyInput): AnswerOnlyVerdict {
  const t = nfkc(i.customerText).trim();
  const asked = customerAskedKinds(t, i.gaps ?? noUnaskedGapsOn());
  if (!t) return { answerOnly: false, asked, why: "no_text" };
  if (i.postApply) return { answerOnly: false, asked, why: "post_apply" };
  if (i.ackOnly) return { answerOnly: false, asked, why: "ack_only" };
  if (i.farMoveIn) return { answerOnly: false, asked, why: "far_move_in" };
  // 2026-12-23 W1（竹内さんの決め 12/23）: 探している事を本人が言った番は頼まれた側（ブレインの材料の1行・書き手の但し書き・方向の文の句の外しを全部当てない）
  if (customerSaidSearching(t)) { asked.add("pickup"); return { answerOnly: false, asked, why: "searching_said" }; }
  if (BROUGHT_RE.test(t) || LISTING_WORDS.filter((w) => t.includes(w)).length >= 3) return { answerOnly: false, asked, why: "brought" };
  // 「時期が先なのでその時また伺ってよいか」＝後の連絡の約束が答えそのもの（82c4d3e8 11/23 の実送信「時期が近づきましたら改めてオススメをお送り」）
  if (LATER_CONTACT_RE.test(t)) return { answerOnly: false, asked, why: "later_contact" };
  // 条件を言った番（ブレインの condition_change_type・条件提示の場面）は、問いの形で探す依頼の語が無い時だけ答えるだけの番に数える。
  //   30日の実際: 「他なら南の方になりますかね？」「淀川区は家賃相場高いですか？」「結構古くないですか？」をブレインが area_change／layout_change と読み、
  //   下書きが「〜から新たにピックアップしてお送り」を足した（実送信は答えだけ・51bdf318 12/04・ceaae459 11/26）
  if (t.split(/\n/).filter((l) => CONDITION_LINE_RE.test(l)).length >= 3) return { answerOnly: false, asked, why: "condition_list" };
  const condSaid = !!i.conditionPresented || (!!(i.conditionChangeType ?? "").trim() && i.conditionChangeType !== "none");
  if (!QUESTION_RE.test(t)) return { answerOnly: false, asked, why: condSaid ? (i.conditionPresented ? "condition_presented" : `condition_change:${i.conditionChangeType}`) : "not_question" };
  if (condSaid && asked.has("pickup")) return { answerOnly: false, asked, why: "condition_with_ask" };
  //   ただし条件を言った番の問いの多くは探す依頼の言い方（「ペットの条件を外したら増えますか」「古めでもいけますかね」＝実送信はピックアップの約束）。
  //   相場・古さ・理由・審査を聞く問いだけ答えるだけの番に数える（30日の当てで悪化 12→0 にした線）
  if (condSaid && !questionParts(t).some((q) => FACT_Q_RE.test(q))) return { answerOnly: false, asked, why: "condition_not_fact_q" };
  // 2026-12-15 作業員W4（竹内さんの決め a8a116e1「答えるだけの番には『引き続き新着で募集に出ましたらお送り』の一言も付けない」）:
  //   開いている約束が新着の続き（new_arrival）の時は言い直しの対象にしない（新しい物件を探す約束が開いている時だけ残す）
  if (i.openPickupPromise && i.openPickupKind !== "new_arrival") asked.add("pickup");
  return { answerOnly: true, asked, why: "question" };
}

/** 話題・方向の文に「約束済み」等の言い直しの語があれば、開いた約束の言い直しとして読む（applyNoUnaskedPromise と型のセルの入口が同じ見分けを使う） */
export function answerOnlyVerdictWithRestate(input: AnswerOnlyInput, restateTexts: ReadonlyArray<string | null | undefined>): AnswerOnlyVerdict {
  const restate = restateTexts.some((x) => RESTATE_RE.test(nfkc(x)));
  return answerOnlyTurn({ ...input, openPickupPromise: !!input.openPickupPromise || restate });
}

/** 話題の一覧から、お客様が頼んでいない種類の約束の話題を外す（答えるだけの番の時だけ）。外した物も返す */
export function dropUnaskedPromiseTopics(topics: ReadonlyArray<string>, v: AnswerOnlyVerdict): { kept: string[]; dropped: string[] } {
  if (!v.answerOnly) return { kept: [...topics], dropped: [] };
  const kept: string[] = [], dropped: string[] = [];
  for (const tp of topics) {
    const kinds = [...promiseKindsOfTopic(tp)];
    const unasked = kinds.length > 0 && kinds.every((k) => !v.asked.has(k));
    (unasked ? dropped : kept).push(tp);
  }
  return { kept, dropped };
}

/** 書き手への但し書き（方針の文の後ろに1行）。答えるだけの番で、外す種類がある時だけ */
export function noUnaskedPromiseNote(v: AnswerOnlyVerdict): string | null {
  if (!v.answerOnly) return null;
  const notAsked: string[] = [];
  if (!v.asked.has("pickup")) notAsked.push("お部屋をピックアップ・新着でお送りする");
  if (!v.asked.has("estimate")) notAsked.push("御見積書を作成しお送りする");
  if (!notAsked.length) return null;
  // 2026-12-24 W1（#23971 の形）: ピックアップを頼まれた番（問いの中の新しい条件・探す依頼）では「新着の一言も付けない」を言わない（頼まれた探す約束まで書き手が消す元になる）
  const newArrival = v.asked.has("pickup") ? "" : "「引き続き新着で募集に出ましたらお送りさせて頂きます」のような続きの一言も付けない＝a8a116e1。";
  return `（この番はお客様の問いに答えるだけ・聞き返すだけの番。答えの後に、頼まれていない次の約束（${notAsked.join("・")}）を付けない＝竹内さんの決め 1ce03414。${newArrival}問いの答えが資料に無い時の「確認させて頂きます」は答えなので書いてよい）`;
}

/** generate-reply の入口で1回呼ぶ形（on の時だけ・off は元のまま） */
export function applyNoUnaskedPromise(o: {
  on: boolean;
  topics: ReadonlyArray<string>;
  direction: string | null;
  input: AnswerOnlyInput;
}): { topics: string[]; direction: string | null; dropped: string[]; applied: boolean; why: string; asked: PromiseKind[] } {
  if (!o.on) return { topics: [...o.topics], direction: o.direction, dropped: [], applied: false, why: "off", asked: [] };
  const v = answerOnlyVerdictWithRestate(o.input, [...o.topics, o.direction]);
  const asked = [...v.asked];
  if (!v.answerOnly) return { topics: [...o.topics], direction: o.direction, dropped: [], applied: false, why: v.why, asked };
  const { kept, dropped } = dropUnaskedPromiseTopics(o.topics, v);
  // 話題・方針に約束が無くても書き手が手本から足す（30日の外れの約 1/3）＝答えるだけの番では、頼まれていない種類がある限り但し書きを付ける
  const note = noUnaskedPromiseNote(v);
  if (!note && !dropped.length) return { topics: kept, direction: o.direction, dropped, applied: false, why: "all_asked", asked };
  const direction = note ? `${o.direction ?? ""}${o.direction ? "\n" : ""}${note}` : o.direction;
  return { topics: kept, direction, dropped, applied: true, why: "applied", asked };
}

/** 本質（turn_contract）の約束の依頼のうち、頼まれていない種類（ピックアップ・見積）だけの物を答えの道に戻す（確認の約束はそのまま） */
export function demoteUnaskedPromiseAsks<T extends Pick<ContractAsk, "route" | "answer">>(asks: ReadonlyArray<T>, v: AnswerOnlyVerdict): { asks: T[]; demoted: number } {
  if (!v.answerOnly) return { asks: [...asks], demoted: 0 };
  let demoted = 0;
  const out = asks.map((a) => {
    if (a.route !== "promise") return a;
    const kinds = [...promiseKindsOfTopic(a.answer)];
    if (!kinds.length || kinds.some((k) => v.asked.has(k))) return a;
    demoted++;
    return { ...a, route: "reply" as const, answer: null };
  });
  return { asks: out, demoted };
}

/**
 * generate-reply の入口で1回（on の時だけ）: 必ず含める話題を絞り、本質の約束の依頼を答えに戻し（turnContract を書き換える）、書き手への但し書きを返す。
 *   off・答えるだけでない番は話題をそのまま返し、何も書き換えない。
 */
export function noUnaskedPromiseForWriter(o: {
  on: boolean;
  topics: ReadonlyArray<string>;
  turnContract: { asks: ContractAsk[] } | null;
  input: AnswerOnlyInput;
  conversationId?: string | null;
}): { topics: string[]; note: string | null; /** applied の番だけ: お客様が頼んだ約束の種類（予定ステップの絞りに使う）。当たらない番は null */ asked: PromiseKind[] | null } {
  if (!o.on) return { topics: [...o.topics], note: null, asked: null };
  const tcText = (o.turnContract?.asks ?? []).filter((a) => a.route === "promise").map((a) => a.answer ?? "");
  const r = applyNoUnaskedPromise({ on: true, topics: o.topics, direction: tcText.join(" / ") || null, input: o.input });
  if (!r.applied) return { topics: r.topics, note: null, asked: null };
  let demoted = 0;
  if (o.turnContract) {
    const v: AnswerOnlyVerdict = { answerOnly: true, asked: new Set(r.asked), why: "question" };
    const d = demoteUnaskedPromiseAsks(o.turnContract.asks, v);
    o.turnContract.asks = d.asks;
    demoted = d.demoted;
  }
  const note = noUnaskedPromiseNote({ answerOnly: true, asked: new Set(r.asked), why: "question" });
  console.info("[no-unasked-promise]", JSON.stringify({ conversationId: o.conversationId ?? null, dropped: r.dropped, demoted, asked: r.asked }));
  return { topics: r.topics, note, asked: r.asked };
}

// ─── 2026-12-16 作業員W4（統括役の案1・竹内さんの決め 1ce03414「入口で直す」）: ブレインの方向の文と予定ステップ ───
//   w4-nup-ans-on1 の q629（「結構古くないですか？」）: 但し書きは書き手に届いた（applied）が、往復の型 PS_QUESTION で必ず含める内容が型の物に
//   置き換わり、ブレインの key_topics「新しめの物件を探す約束」は外す対象に無かった。ブレインの reply_direction（buildPairDirection の「brain方向性（参考）」）と
//   next_steps（「予定ステップ」の行）の「探す約束」は無加工で書き手に渡り、書き手は「新しめのお部屋もあわせてお探しさせて頂きます」と書いた。
//   → 答えるだけの番（applied と同じ見分け）だけ、方向の文は頼まれていない種類の約束の句（読点・句点で区切る）を、予定ステップはその種類のステップを外す。
//   スイッチ REPLY_NO_UNASKED_PROMISE_DIRECTION（既定 off・REPLY_NO_UNASKED_PROMISE も on の時だけ効く）。ブレインの保存した判断は変えない（書き手に渡す時だけ）。
export const noUnaskedDirectionOn = (env: Env = typeof process !== "undefined" ? process.env : {}): boolean =>
  stagedOnGlobal("REPLY_NO_UNASKED_PROMISE_DIRECTION", env);

/** 句に分ける（区切りの字は前の句に付けたまま＝つなぎ直すと元の文に戻る） */
const clausesOf = (t: string): string[] => t.split(/(?<=[、。，,；;\n])/).filter((x) => x.length > 0);
/** 句・ステップの約束の種類。「お部屋探し・家探し」（名詞）は探す約束に数えない（30日の当て #18627「東京の家探しのご相談可否を会社の事実で答え」＝答えの句を外していた）。
 *  「再検索・検索して」は探す約束に数える（予定ステップ「築浅・新築中心で再検索」#18487） */
const stripKindsOf = (c: string): PromiseKind[] => {
  const t = nfkc(c);
  const k = promiseKindsOfTopic(t);
  if (/再検索|検索(?:し|する|を)/.test(t)) k.add("pickup");
  return [...k];
};

/** 文から、頼まれていない種類の約束の句を外す。全部が約束の句なら null（書き手は型の方向だけで書く）。外す句が無ければ元のまま */
//   prefixOnly（予定ステップ）: 最初の約束の句より前だけを残す（ステップは1つの手順＝後ろの句は約束の続き・#21866 で後ろの句の切れ端が残った）。
//   約束の句の直前の条件の句（「不安が続く場合、」「見つかり次第、」）も一緒に外す（残すと宙に浮く）。
const COND_CLAUSE_RE = /(?:場合|なら|たら|れば|次第|際|時)[はもに]?[、，,]\s*$/u;
export function stripUnaskedPromiseClauses(text: string | null | undefined, asked: ReadonlySet<PromiseKind>, prefixOnly = false): { text: string | null; dropped: string[] } {
  const src = String(text ?? "");
  if (!src.trim()) return { text: text ?? null, dropped: [] };
  const cs = clausesOf(src);
  const drop = cs.map((c) => { const kinds = stripKindsOf(c); return kinds.length > 0 && kinds.every((k) => !asked.has(k)); });
  if (prefixOnly) { const i = drop.indexOf(true); if (i >= 0) for (let j = i; j < cs.length; j++) drop[j] = true; }
  for (let i = 1; i < cs.length; i++) if (drop[i] && !drop[i - 1] && COND_CLAUSE_RE.test(cs[i - 1])) drop[i - 1] = true;
  const kept = cs.filter((_, i) => !drop[i]), dropped = cs.filter((_, i) => drop[i]);
  if (!dropped.length) return { text: text ?? null, dropped };
  const out = kept.join("").replace(/[、，,；;\s]+$/u, "").replace(/(?<=[ぁ-んァ-ヶ一-龠ー])と$/u, "").trim(); // 句の後ろの「〜流れと」の「と」は落とす（#21828）
  return { text: out ? out : null, dropped };
}

/** 予定ステップから、頼まれていない種類の約束のステップを外す（asked が null＝当たらない番は元のまま） */
export function stepsForWriter(steps: ReadonlyArray<string> | null | undefined, asked: ReadonlyArray<PromiseKind> | null, on: boolean = noUnaskedDirectionOn()): string[] {
  const s = [...(steps ?? [])];
  if (!on || !asked) return s;
  const a = new Set(asked);
  // ステップの中も句で外す（「淀川区の相場に答え、…で再検索する」#19972＝答えの句は残す）。全部が約束の句のステップだけ落とす
  return s.map((x) => stripUnaskedPromiseClauses(x, a, true).text).filter((x): x is string => !!x && !/^\s*Step\s*\d+[^:：]*[:：]\s*$/i.test(x));
}

/**
 * ブレインの方向の文を書き手に渡す前に（generate-reply の brainDirForGen・方向の文が使われる所は全部ここを通る）。
 *   答えるだけの番の見分けは applyNoUnaskedPromise と同じ（言い直し＝約束済み等がブレインの話題・方向にあれば外さない）。off・当たらない番は元のまま
 */
export function directionForWriter(o: { on: boolean; direction: string | null; restateTexts?: ReadonlyArray<string>; input: AnswerOnlyInput; conversationId?: string | null }): string | null {
  if (!o.on || !o.direction) return o.direction;
  const r = applyNoUnaskedPromise({ on: true, topics: [...(o.restateTexts ?? [])], direction: o.direction, input: o.input });
  if (!r.applied) return o.direction;
  const s = stripUnaskedPromiseClauses(o.direction, new Set(r.asked));
  if (s.dropped.length) console.info("[no-unasked-promise:direction]", JSON.stringify({ conversationId: o.conversationId ?? null, dropped: s.dropped, kept: s.text }));
  return s.text;
}

// ─── 2026-12-24 作業員W2（統括役の頼み・型A の入口・竹内さんの決め 1ce03414）: 条件の型の往復のセル ───
//   本物の外れ q797（#19972・ANY_CONDITION_CHANGE）: お客様は家賃の相場を聞いただけ（探す依頼の語は無い）。ブレインが condition_change と読み、
//   往復の型のセルが「②新条件を復唱した{redo}ピックアップ宣言1文」（方向の文）・必須要素「…ピックアップ宣言」・手本の文・締め commit_until_found を書き手に渡した。
//   REPLY_NO_UNASKED_PROMISE（答えるだけの但し書き）は届いていたが、セルは override_wait でブレインの方向より先に立ち、
//   必須は 往復文脈の方向（buildPairDirection）・必ず含める内容（effectiveKeyTopics）・作り直しの【必須要素】・最終の点検（PAIR_ELEMENT_MISSING・cellElementGaps）の4か所に残る
//   ＝書けと書くなが並んだ。下書きは答えの後に「改めてピックアップしてお送り」「見つかるまで全力でサポート」を足した（実送信は答えだけ）。
// 直し方: 答えるだけの番（answerOnlyTurn と同じ見分け・ピックアップは頼まれていない）で、条件の型のセル（customer=condition_change）が
//   ピックアップ宣言の必須を持つ時だけ、セルを1回差し替える（repeat-brain-align の ackFormCell と同じ型）: ピックアップ宣言の必須を外し、方向の文を「問いに答える」に、
//   手本を出さず、締めを none に。resolveMustInclude を通らない所（PAIR_ELEMENT_MISSING・cellElementGaps・isCellRequiredSentence）も同じセルを見る＝四者同名。
//   費用を抑える宣言・条件の復唱などピックアップでない必須と mustNot はそのまま。セルの id・tpoLabel は変えない（記録・試験の札のまま）。
// 30日（line_watch_turns・条件の型のセルの番 85）: 差し替わるのは 3番（#18487・#18889 PS_CONDITION_CHANGE／#19972 ANY_CONDITION_CHANGE）で、
//   3つとも下書きが頼まれていないピックアップの約束を足しスタッフは書いていない番。スタッフが約束を書いた条件の型の番 32 は1つも差し替わらない（悪化0）。
//   約束がどちらにも無い 39番も差し替わらない。REPLY_NO_UNASKED_PROMISE_GAPS の off／on で同じ。
// スイッチ: REPLY_NO_UNASKED_MUST_INCLUDE（既定 off・switch-stage の名簿）。REPLY_NO_UNASKED_PROMISE も on の時だけ効く（同じ見分けの続き）。
// 印: 書き手 writer mark no_unasked_must_include・ログ [no-unasked-must-include]
export const noUnaskedMustIncludeOn = (env: Env = typeof process !== "undefined" ? process.env : {}): boolean =>
  stagedOnGlobal("REPLY_NO_UNASKED_MUST_INCLUDE", env);

/** 必須要素の名がピックアップ（探す・新着でお送り）の宣言か（見積の宣言を兼ねる物は外さない） */
export function isPickupDeclElement(label: string | null | undefined): boolean {
  const k = promiseKindsOfTopic(label);
  return k.has("pickup") && !k.has("estimate");
}

export const ANSWER_ONLY_CONDITION_DIRECTION =
  "お客様は条件の語を含む問いを書いた（探す依頼の語は無い）＝問いに答える番（竹内さんの決め 1ce03414）。①お客様の問いの語のままの受け止め1文 ②問いへの答え（資料・会社の事実・相場の文で答える。手元に無い事だけ「確認させて頂きます」の確認の約束） ③短い締め。ピックアップ・新着でお送りする約束、見つかるまでの伴走の締めは書かない";

type ConditionCellLike = {
  customer: string; direction: string; mustInclude: ReadonlyArray<{ label: string }>; example: string;
  exampleBySent?: unknown; exampleRequires?: RegExp; exampleFallback?: string; closer?: string;
};
/** 答えるだけの番の条件の型のセル（当たらない番・条件の型でないセルはそのまま返す）。dropped は外した必須の名 */
export function answerOnlyConditionCell<T extends ConditionCellLike>(rule: T | null, v: AnswerOnlyVerdict): { rule: T | null; dropped: string[] } {
  if (!rule || rule.customer !== "condition_change" || !v.answerOnly || v.asked.has("pickup")) return { rule, dropped: [] };
  const dropped = rule.mustInclude.filter((m) => isPickupDeclElement(m.label)).map((m) => m.label);
  if (!dropped.length) return { rule, dropped: [] };
  const cell = {
    ...rule, direction: ANSWER_ONLY_CONDITION_DIRECTION, mustInclude: rule.mustInclude.filter((m) => !isPickupDeclElement(m.label)),
    example: "", exampleBySent: undefined, exampleRequires: undefined, exampleFallback: undefined, closer: "none",
  } as T;
  return { rule: cell, dropped };
}
