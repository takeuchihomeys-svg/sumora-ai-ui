// app/lib/second-message-scene.ts
// AIX【物件オススメ】の直後に送る2通目（AIX テンプレート）の「場面ごとの形」を、実送信の実物で渡す（純関数・DB 依存なし）。
//
// 2026-09-30 竹内（YUMA に届いた2通目「…かなり珍しい好条件です！！／…この208号室ならではの強みです😊！！」を見て）:
//   「言い回しが AI くさいから原因見つけて改善する。実際使っている言い回しが出るように。
//    複数のなかの物件のなかでオススメや、新着物件のなかでオススメ等 状況によって違うのと、退去予定の物件や空室の物件によって訴求方法も変わる。
//    判断する為に状況把握補填できない部分等あれば追加する。資料もちゃんとよみとった方がよいなら、読みとったのを AIX テンプレートにも渡す」
//
// ■ 出所（本番と同じ body をローカルで組んで system / user の全文を読んだ）
//   手本（実送信の2通目）は届いていた。「お送りさせて頂きましたお部屋の中でも特に◯◯が…かなりオススメ出来るお部屋となります！！」が2件。
//   それなのに違う形になったのは、**最後に置いた指示が実送信の形と逆**だったから:
//     ・template-length「スタッフが書いているのは自分の見立て」「1通目に無い切り口（比較・見立て…）を1〜2文」「要点を1つに絞る」
//     ・aix-chain-note「宣言・設備・立地・費用を並べ直さない」「見立てを伝えて終わってよい」「呼びかけ35%・物件名36%・毎回は付けない」
//     ・recommend-cta「1通目の物件の見立てを1つだけ添えて終わる」
//   「見立て」が5回出てくる → モデルは評論の一文（「〜というのは、かなり珍しい好条件です」「〜ならではの強みです」「〜かと思います」）を作る。
//   割合（呼びかけ35%・内覧の誘い6.1%）は AIX 全種類の平均で、物件オススメの直後の2通目とは別物だった。
//
// ■ 実送信（scripts/audit-second-message-phrasing.ts・365日・YUMA と申込以降を除く・477組）
//   1通目が今の形（🌟建物 号室／…かなりオススメ出来るお部屋となります）の312組で、2通目でも「オススメ出来るお部屋」を重ねる 82.7%。
//   ＝2通目は「見立てを一言」ではなく、**テンプレート「1件特にオススメ」（使用257回）の形に理由を入れた1文＋締めの1文**。
//     (a) 複数の中で1件 219組: 中央値140字・2段落・3文。名前呼びかけ85%・かなりオススメ出来るお部屋79%・お気に召されましたら67%・費用を抑える事60%
//     (b) 新着 166組: 141字。「新着で1件◯◯さんにオススメ出来るお部屋が募集に出ました！！」・ご査収60%
//     (c) 1件だけ 58組: 152字。「こちらのお部屋如何でしょうか😊！！」47%
//     (d) 退去予定 88組: 「◯月◯日退去予定のため、◯月◯日以降ご内覧可能となります！！」＋ご査収56%
//   絵文字: 1個62%・2個24%・無し11%。位置は文の最後の「！！」の直前が86%（😊328・😌170）。「。」で終わる文0.3%・「！！」88%。
//   号室だけで呼ぶ（この208号室）0通。「強みです・ならでは・珍しい・好条件です・お値打ち・魅力です・かと思います」0通。
//
// ■ 手本は創作しない（feedback_no_invented_phrases）
//   下の EXAMPLES は全部スタッフが実際に送った2通目の本文そのまま。変えているのはお客様の名前だけ（今回のお客様の名前に置き換える）。
//   物件名・駅・金額はその時の物 → 今回の文に持ち込んでいないかを出口（leakedExampleFacts）で見る。

import { noteWriterMark } from "./writer-mark";
import type { RecommendationScenario } from "./recommendation-frame";
import { aixTakeuchiFormOn } from "./aix-takeuchi-form";
import { readMaterialViewable } from "./recommend-viewable";
import { sortForReview, type ReviewOrderRow } from "./pickup-review-order";
import { secondDeclareSplitOn, declareSplitShapeLines, orderDeclareFirst } from "./second-declare-split";
import { stagedOnGlobal } from "./staged-global";

export type SecondSceneKey = "compare" | "new_listing" | "single";

/** 訴求シナリオ → 2通目の場面。代替・追加・初回は「1件だけ」の形 */
export function secondSceneOf(scenario: RecommendationScenario | null | undefined): SecondSceneKey {
  if (scenario === "compare") return "compare";
  if (scenario === "new_listing") return "new_listing";
  return "single";
}

const N = "{{NAME}}";

type Example = {
  /** 実送信の本文（お客様の名前だけ {{NAME}}） */
  text: string;
  /** 退去予定の通か */
  vacating: boolean;
  /**
   * その時の物件名・駅（今回の文に持ち込んではいけない語）。
   * ⚠ 日付・年・きりの良い金額（今月末・10月1日・2017年・7万円）は入れない: 全件監査で、別の物件の実送信 16/477 が当たった（誤って作り直しになる）
   */
  facts: string[];
};

/** スタッフが実際に送った2通目（本文そのまま）。日付は実送信の日 */
// 2026-10-08 竹内「AIX テンプレートの文の質も竹内が送っている形で。スタッフの方は質があんまり」: 手本は竹内さんの送信（messages.staff_writer='takeuchi'）だけ。
//   旧の手本 15通のうち従業員の送信 6通（比べる型 4・新着 1・1件 1）を、竹内さんの送信に替えた（scripts/audit-r11-aix-takeuchi-form.ts）
export const SECOND_MESSAGE_EXAMPLES: Record<SecondSceneKey, Example[]> = {
  compare: [
    { // 2026-10-05（竹内）
      text: `お送りさせて頂きましたお部屋の中でも
アトリエール堺寺地町 103号室が特にオススメ出来るお部屋となります！！
敷金礼金なしで初期費用を抑える事ができ・2026年1月築の新築で、${N}さんにかなりオススメ出来るお部屋となります😊！！
${N}さんお気に召されましたらご都合よろしいお日にちにお部屋ご案内させて頂きます！！`,
      vacating: false, facts: ["アトリエール堺寺地町"],
    },
    { // 2026-10-04（竹内）
      text: `お送りさせて頂きましたお部屋の中でも特にＭＥＬＤＩＡ千船 201号室が敷金礼金なしで初期費用を抑える事ができ・バス・トイレ別で、${N}さんにかなりオススメ出来るお部屋となります！！

お気に召されましたらご都合よろしいお日にちにお部屋ご案内させて頂きます😊！！`,
      vacating: false, facts: ["ＭＥＬＤＩＡ千船", "千船"],
    },
    { // 2026-10-05（竹内）
      text: `お送りさせて頂きましたお部屋の中でも
スプランディッド天王寺SOUTH 203号室が
特にオススメのお部屋となります！！

駒川中野駅徒歩1分・敷金礼金なしで初期費用をかなり抑える事ができ、${N}さんにかなりオススメ出来るお部屋となります😊！！
${N}さんお気に召されましたらご都合よろしいお日にちにお部屋ご案内させて頂きます！！`,
      vacating: false, facts: ["スプランディッド天王寺SOUTH", "駒川中野"],
    },
    { // 2026-08-29（竹内）
      text: `お送りさせて頂きましたお部屋の中でもヴェルテックス07が敷金礼金なし・2017年築で築年数浅く、${N}さんにかなりオススメ出来るお部屋となります！！

${N}さんお気に召されたお部屋ご都合よろしいお日にちにお部屋ご案内させて頂きます😊！！`,
      vacating: false, facts: ["ヴェルテックス"],
    },
    { // 2026-09-21（竹内・退去予定）
      text: `モンブランⅡはお送りさせて頂きましたお部屋の中でも特にオススメ出来るお部屋となります！！

${N}さんご希望のご条件をしっかり満たせるお部屋となっており、こちらは個人的にも、${N}さんにかなりオススメ出来るお部屋となります😊！！

10月1日以降のご内覧可能となりますので、お気に召されましたらお部屋ご案内させて頂きます！！
お気軽にお申し付けください！`,
      vacating: true, facts: ["モンブラン"],
    },
  ],
  new_listing: [
    { // 2026-10-05（竹内・1通目の🌟カードも「1件新着で…募集に出ました」の後の2通目）
      text: `お世話になっております！！
1件新着で${N}さんにオススメ出来るお部屋募集に出ました！！

2023年3月築、リビング13.2帖でペット飼育可能・インターネット無料の2LDKとなり、${N}さんにかなりオススメ出来るお部屋となります！！
お気に召されましたらご都合よろしいお日にちにお部屋ご案内させて頂きます！！
お手隙の際にご査収ください😌！！`,
      vacating: false, facts: ["リビング13.2帖"],
    },
    { // 2026-10-04（竹内）
      text: `お世話になっております！
1件新着でオススメ出来るお部屋が募集に出ました😊！！
堺筋本町駅徒歩4分・南向き・独立洗面台完備、2020年2月築で築年数浅く、ペット飼育可となり、かなりオススメ出来るお部屋となります！！

お気に召されましたらご都合よろしいお日にちにお部屋ご案内させて頂きます！！`,
      vacating: false, facts: ["堺筋本町"],
    },
    { // 2026-10-06（竹内）
      text: `お世話になっております！！
新着で1件オススメ出来るお部屋が募集に出ました😊！！
ラフォルテ日本橋 305号室
DK5.85帖・洋室9.4帖の1DKで、日本橋駅徒歩5分・独立洗面台・浴室換気乾燥機・追い焚きと水回り設備も充実しており、かなりオススメ出来るお部屋となります！！
お手隙の際にご査収ください😌！！`,
      vacating: false, facts: ["ラフォルテ日本橋"],
    },
    { // 2026-09-12（竹内）
      text: `新着で1件${N}さんにオススメ出来るお部屋が募集に出ました！！
お気に召されましたらお部屋ご案内させて頂きます！！
お気軽にお申し付けください😌✨`,
      vacating: false, facts: [],
    },
    { // 2026-09-08（竹内）
      text: `1件新着で${N}さんにオススメ出来るお部屋募集に出ました😊！！
初期費用面もかなり抑える事ができます！！
お手隙の際にご査収ください😌！！`,
      vacating: false, facts: [],
    },
    { // 2026-09-18（竹内・退去予定）
      text: `今月末退去予定で1件${N}さんにかなりオススメ出来るお部屋が募集に出ました！！
お気に召されましたら退去後お部屋ご案内させて頂きます😌！！
お手隙の際にご査収ください！`,
      vacating: true, facts: [],
    },
  ],
  single: [
    { // 2026-10-05（竹内）
      text: `こちらのお部屋如何でしょうか！！

リノベーション済みの角部屋で南向き・エアコン3基新設と設備も充実しており、${N}さんにかなりオススメ出来るお部屋となります！！

お気に召されましたらご都合よろしいお日にちにお部屋ご案内させて頂きます！！
お手隙の際にご査収ください😊！！`,
      vacating: false, facts: ["エアコン3基"],
    },
    { // 2026-08-17（竹内）
      text: `こちらのお部屋如何でしょうか😊！！
2015年築家賃管理費込61,000円、Wi-Fi無料の為毎月の費用を抑える事が出来ます！！
${N}さんお気に召されましたらご都合よろしいお日にちにご案内させて頂きます！！`,
      vacating: false, facts: ["61,000"],
    },
    { // 2026-09-19（竹内）
      text: `こちらのお部屋如何でしょうか！！
家賃管理費込67,000円、独立洗面、御堂筋線大国町駅徒歩7分、なんば駅徒歩10分の立地となります😊！！
お手隙の際にご査収ください😌！！`,
      vacating: false, facts: ["大国町", "なんば駅"],
    },
    { // 2026-09-08（竹内）
      text: `${N}さんこちらのお部屋如何でしょうか！！
桜川駅まで徒歩7分、初期費用面もかなり抑える事ができます😊！！
お部屋もご内覧可能となります！！
${N}さんお手隙の際にご査収ください！`,
      vacating: false, facts: ["桜川"],
    },
    { // 2026-09-20（竹内・退去予定）
      text: `こちらのお部屋如何でしょうか😌！！
9月末退去予定予定のため10月1日以降ご内覧出来ます！！
お気に召されましたら10月1日以降お部屋ご案内させて頂きます！！
お手隙の際にご査収ください😌！！`,
      vacating: true, facts: [],
    },
  ],
};

/** 10巡目までの手本（従業員の送信 6通を含む）。AIX_TAKEUCHI_FORM=off で戻す */
export const SECOND_MESSAGE_EXAMPLES_R10: Record<SecondSceneKey, Example[]> = {
  compare: [
    { // 2026-09-28
      text: `お送りさせて頂きましたお部屋の中でも特にLuxe難波西2 1009が芦原橋駅徒歩3分・敷金礼金なしで初期費用をかなり抑える事ができ、${N}さんにかなりオススメ出来るお部屋となります！！\n\n${N}さんお気に召されましたらご都合よろしいお日にちにお部屋ご案内させて頂きます😊！！`,
      vacating: false, facts: ["Luxe難波西", "芦原橋"],
    },
    { // 2026-08-29
      text: `お送りさせて頂きましたお部屋の中でもヴェルテックス07が敷金礼金なし・2017年築で築年数浅く、${N}さんにかなりオススメ出来るお部屋となります！！\n\n${N}さんお気に召されたお部屋ご都合よろしいお日にちにお部屋ご案内させて頂きます😊！！`,
      vacating: false, facts: ["ヴェルテックス"],
    },
    { // 2026-09-29
      text: `お送りさせて頂きましたお部屋の中でも特にエグゼ難波東 906号室が堺筋線「日本橋」駅徒歩8分・家賃管理費込98,000円・2K・角部屋で、${N}さんにかなりオススメ出来るお部屋となります！！\n\n${N}さんお気に召されましたらご都合よろしいお日にちにお部屋ご案内させて頂きます😊！！`,
      vacating: false, facts: ["エグゼ難波東", "日本橋"],
    },
    { // 2026-09-25
      text: `お送りさせて頂きましたお部屋の中でも特にパークハイム永和105が敷金礼金なし・ペット2匹まで可・敷地内駐車場空き1台と、${N}さんにかなりオススメ出来るお部屋となります！！\n\nお手隙の際にご査収ください！！`,
      vacating: false, facts: ["パークハイム永和", "ペット2匹"],
    },
    { // 2026-09-23（退去予定）
      text: `お送りさせていただきましたお部屋の中でもアドバンス大阪セレーネが築浅6年のトイレ独立洗面台が別れた使い勝手良いお部屋となります！！\n\n11月1日退去予定のお部屋となり、少し先となりますが、家賃7万円以内に抑えられるかなりオススメ物件となります！！\n\nお手隙の際にご査収ください😊！！`,
      vacating: true, facts: ["アドバンス大阪セレーネ", "築浅6年"],
    },
  ],
  new_listing: [
    { // 2026-09-12
      text: `新着で1件${N}さんにオススメ出来るお部屋が募集に出ました！！\nお気に召されましたらお部屋ご案内させて頂きます！！\nお気軽にお申し付けください😌✨`,
      vacating: false, facts: [],
    },
    { // 2026-09-08
      text: `1件新着で${N}さんにオススメ出来るお部屋募集に出ました😊！！\n初期費用面もかなり抑える事ができます！！\nお手隙の際にご査収ください😌！！`,
      vacating: false, facts: [],
    },
    { // 2026-09-01
      text: `新着で1件、${N}さんにオススメ出来るお部屋が募集に出ました！\n\nお気に召されましたらご都合よろしいお日にちにご案内させて頂きます！！\nお手隙の際にご査収ください😌！！`,
      vacating: false, facts: [],
    },
    { // 2026-09-25（退去予定）
      text: `新着で1件Veena弁天402が、2025年3月築で築年数も新しく費用を抑える事ができ、${N}さんにかなりオススメ出来るお部屋となります！！\n\n9月30日退去予定のため、10月1日以降ご内覧可能となります！！\n\nお手隙の際にご査収ください😊！！`,
      vacating: true, facts: ["Veena弁天"],
    },
    { // 2026-09-18（退去予定）
      text: `今月末退去予定で1件${N}さんにかなりオススメ出来るお部屋が募集に出ました！！\nお気に召されましたら退去後お部屋ご案内させて頂きます😌！！\nお手隙の際にご査収ください！`,
      vacating: true, facts: [],
    },
  ],
  single: [
    { // 2026-08-17
      text: `こちらのお部屋如何でしょうか😊！！\n2015年築家賃管理費込61,000円、Wi-Fi無料の為毎月の費用を抑える事が出来ます！！\n${N}さんお気に召されましたらご都合よろしいお日にちにご案内させて頂きます！！`,
      vacating: false, facts: ["61,000"],
    },
    { // 2026-09-19
      text: `こちらのお部屋如何でしょうか！！\n家賃管理費込67,000円、独立洗面、御堂筋線大国町駅徒歩7分、なんば駅徒歩10分の立地となります😊！！\nお手隙の際にご査収ください😌！！`,
      vacating: false, facts: ["大国町", "なんば駅"],
    },
    { // 2026-09-08
      text: `${N}さんこちらのお部屋如何でしょうか！！\n桜川駅まで徒歩7分、初期費用面もかなり抑える事ができます😊！！\nお部屋もご内覧可能となります！！\n${N}さんお手隙の際にご査収ください！`,
      vacating: false, facts: ["桜川"],
    },
    { // 2026-09-08（成約した会話・退去予定）
      text: `クレール元町 203が築年数も新しくリビング、洋室共に広々とした${N}さんにかなりオススメ出来るお部屋となります！！\n\nお手隙の際にご査収ください😊！！`,
      vacating: true, facts: ["クレール元町"],
    },
    { // 2026-09-20（退去予定）
      text: `こちらのお部屋如何でしょうか😌！！\n9月末退去予定予定のため10月1日以降ご内覧出来ます！！\nお気に召されましたら10月1日以降お部屋ご案内させて頂きます！！\nお手隙の際にご査収ください😌！！`,
      vacating: true, facts: [],
    },
  ],
};

/** 2026-10-08 竹内: AIX の文は竹内さんの送信に寄せる（戻すのは AIX_TAKEUCHI_FORM=off・呼ぶ時に読む） */
export { aixTakeuchiFormOn };
export function secondMessageExamples(): Record<SecondSceneKey, Example[]> {
  return aixTakeuchiFormOn() ? SECOND_MESSAGE_EXAMPLES : SECOND_MESSAGE_EXAMPLES_R10;
}

/** 手本の名前を今回のお客様の名前にする。名前が分からない時は呼びかけごと落とす（伏せ字を残さない） */
export function renderExample(text: string, name: string | null | undefined): string {
  const n = (name ?? "").trim();
  if (n) return text.split(N).join(n);
  return text.replace(/\{\{NAME\}\}さん(?:に(?=(?:かなり)?オススメ)|、)?/g, "");
}

// ─────────────────────────────────────────────────────────────────────────────
// 資料の事実（1通目の物件に当たる property_pickups の行から・資料の字のまま）
// ─────────────────────────────────────────────────────────────────────────────

/** property_pickups の行のうち使う所だけ（ゆるい型。読めない所は無視する） */
export type SecondMaterialRow = {
  property_name?: string | null;
  room_no?: string | null;
  terms?: {
    deposit?: number | null; keyMoney?: number | null; freeRent?: unknown; newBuild?: boolean | null;
    moveIn?: { kind?: string | null; current?: string | null; availableFrom?: string | null } | null;
    evidence?: { moveIn?: string | null; built?: string | null; deposit?: string | null } | null;
  } | null;
  location?: {
    stations?: Array<{ line?: string | null; station?: string | null; walk?: number | null }> | null;
    area?: { why?: string | null; code?: string | null } | null;
  } | null;
  equipment?: {
    match?: Array<{ label?: string | null; result?: string | null }> | null;
    facts?: Record<string, { s?: string | null; ev?: string | null } | null> | null;
  } | null;
};

/**
 * 資料の現況から「退去予定（まだご内覧頂けない）」か。分からなければ null。
 * 2026-10-01: 判定は recommend-viewable.ts の1本（1通目 aix/action と同じ関数）。退去予定日が資料にあって既に過ぎていれば false
 */
export function vacatingFromMaterial(row: SecondMaterialRow | null | undefined): boolean | null {
  return readMaterialViewable(row).notViewable;
}

/** お客様に書いてよい設備（資料に「あり」と出ている物だけ・資料の字のまま）。社内向けの項目（構造の判定・駐車場なし等）は出さない */
const EQUIP_KEYS = ["washbasin", "bath_dryer", "net_free", "autolock", "delivery_box", "gas_stove", "system_kitchen", "washlet", "bath_toilet", "pet", "elevator", "garbage24"] as const;

/**
 * 1通目の物件の資料の事実。推す理由はここに書いてある事だけを使わせる。
 * 行が無い・読める事が1つも無い時は空文字（何も主張しない）。AD・採点・点数は出さない。
 */
/** 物件オススメの2通目の材料に「ご希望に合わない点（資料で確かめた物）」を足すか（既定 off・RECOMMEND_SECOND_WISH_NG=on） */
export function recommendSecondWishNgEnabled(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean {
  // 2026-12-16 W4: 竹内さんの答え（12/16「２はぞれで」・AIX_SECOND_WISH_GAP_FIRST）が on なら、資料で合わないと確かめた点も1行目で先に書く材料を渡す（11/?? に作った off の部品をつなぐ）
  return (env.RECOMMEND_SECOND_WISH_NG ?? "").trim().toLowerCase() === "on" || stagedOnGlobal("AIX_SECOND_WISH_GAP_FIRST", env);
}

export function buildSecondMaterialNote(row: SecondMaterialRow | null | undefined): string {
  if (!row) return "";
  const L: string[] = [];
  const t = row.terms ?? null;
  const ev = t?.evidence ?? null;
  const vac = vacatingFromMaterial(row);
  // 現況: お客様への言い方だけを渡す（資料の「居住中」の字・入居可能時期の年は渡さない＝退去予定の一文は recommend-viewable が実送信の形で1つ作る）
  if (vac === true) L.push("・現況: 退去予定のお部屋（まだご内覧頂けない）");
  else if (vac === false) L.push("・現況: 空室（ご内覧頂けるお部屋）");
  else if (ev?.moveIn) L.push(`・現況（資料）: ${ev.moveIn} → 内覧できるかは資料から分からない`);
  const st = (row.location?.stations ?? []).filter((s) => s?.station && typeof s.walk === "number").slice(0, 2);
  if (st.length) L.push(`・駅: ${st.map((s) => `${s.line ? `${s.line} ` : ""}${s.station}駅 徒歩${s.walk}分`).join("／")}`);
  if (ev?.built) L.push(`・築年（資料）: ${ev.built.replace(/^築年数/, "")}${t?.newBuild ? "（新築）" : ""}`);
  if (typeof t?.deposit === "number" && typeof t?.keyMoney === "number") {
    L.push(t.deposit === 0 && t.keyMoney === 0
      ? "・敷金・礼金: どちらもなし → 「敷金礼金なしで初期費用を抑える事ができ」と書ける"
      : `・敷金・礼金: ${t.deposit === 0 ? "敷金なし" : "敷金あり"}・${t.keyMoney === 0 ? "礼金なし" : "礼金あり"} → 「敷金礼金なし」「初期費用を抑える事ができ」は書かない`);
  }
  const fit = (row.equipment?.match ?? []).filter((m) => m?.result === "ok" && m.label).map((m) => String(m.label));
  const why = row.location?.area?.why;
  if (why && /MATCH/.test(String(row.location?.area?.code ?? ""))) fit.push(why);
  if (fit.length) L.push(`・お客様のご希望に合う点（資料で確かめた物）: ${[...new Set(fit)].join("／")}`);
  const unlisted = (row.equipment?.match ?? []).filter((m) => m?.result === "unlisted" && m.label).map((m) => String(m.label));
  if (unlisted.length) L.push(`・ご希望のうち資料に記載が無い物（合うと書かない）: ${unlisted.join("／")}`);
  // 2026-10-28 作業員3（物件オススメ 90日・竹内さん 298通）: 竹内さんが下書きに無いのに足すのは、ご希望に合わない事を正直に先に書く一言
  //   （「ペット飼育可能なお部屋では御座いませんが、ダントツで室内綺麗…」）。資料で合わないと確かめた物（equipment.match の ng）は今まで書く役に渡していなかった。
  //   エリアのずれ（recommend-second-wish-gap）と同じ向き。決めるのは書く役。入れる RECOMMEND_SECOND_WISH_NG=on（既定 off）
  const ng = (row.equipment?.match ?? []).filter((m) => m?.result === "ng" && m.label).map((m) => String(m.label));
  if (ng.length && recommendSecondWishNgEnabled()) noteWriterMark("second_wish_ng"); // 2026-12-01 作業員A（書き手の印・記録だけ）
  if (ng.length && recommendSecondWishNgEnabled()) L.push(`・ご希望に合わない点（資料で確かめた物）: ${[...new Set(ng)].join("／")} → 勧める時は1行目で先に正直に書く（竹内さんの形「〇〇なお部屋では御座いませんが、」の後に良い所）。合うとは書かない`);
  const facts = row.equipment?.facts ?? {};
  const eq = EQUIP_KEYS.map((k) => (facts[k]?.s === "ok" ? facts[k]?.ev : null)).filter((x): x is string => !!x);
  if (eq.length) L.push(`・資料にある設備: ${[...new Set(eq)].join("・")}`);
  if (L.length === 0) return "";
  return ["【1通目の物件の資料の事実（資料の字のまま。理由に使うのはここと1通目に書いてある事だけ）】", ...L].join("\n");
}

// ─────────────────────────────────────────────────────────────────────────────
// 物件ピックアップ（複数）の直後の2通目: どの物件を推すか
// ─────────────────────────────────────────────────────────────────────────────

/** 売上サポの行（送った印つき）。並び（sortForReview）と資料の事実・採点に使う所だけ */
export type PickupPushRow = SecondMaterialRow & ReviewOrderRow & {
  sent_at?: string | null;
  verdict?: string | null;
  reason_codes?: string[] | null;
};

/**
 * 2026-10-01 竹内さん了承「実送信の形に合わせる」(b): AIX【物件ピックアップ】で複数の資料を送った直後の2通目は、
 *   物件オススメの2通目と同じ形（「お送りさせて頂きましたお部屋の中でも特に◯◯ 号室が〜、◯◯さんにかなりオススメ出来るお部屋となります！！」＋締め）。
 * 推す物件 = 送った画像の1枚目（売上サポの並び＝👑一番オススメが先頭・次に点の順 sortForReview と同じ並び）。
 *   実送信（scripts/audit-pickup-second-push.ts・365日）: ピックアップの後に1件を推した29組で、推したのは 1枚目 16（55%）・最後 3・それ以外 10。
 *   AD・家賃の最大／最安で決めている形は読めなかった（AD が2件以上読める組 0）→ 並びの先頭を推す。締めは recommend-cta（その行の採点）で決める。
 * 行が2件未満（1件だけ送った・売上サポを通らずに送った）の時は null（今まで通り）。送った回は一番新しい送った時刻から10分以内の行。
 */
export function pickPickupSecondTarget<T extends PickupPushRow>(rows: ReadonlyArray<T>, o: { firstSentId?: number | null } = {}): T | null {
  const sent = rows.filter((r) => r.sent_at && !Number.isNaN(Date.parse(r.sent_at)));
  if (sent.length < 2) return null;
  const last = Math.max(...sent.map((r) => Date.parse(r.sent_at!)));
  const batch = sent.filter((r) => last - Date.parse(r.sent_at!) <= 10 * 60_000);
  if (batch.length < 2) return null;
  // 2026-10-01 竹内「送った資料の1枚目が一番オススメの物件にする形 1枚目の👑」: 送った画像の1枚目（AixModal が AIX の記録 picker_choices.first_pickup_id に残す）が
  //   この回にあればそれ（売上サポは 👑 が先頭の並びで送る・sent-image-order.ts）。記録が無い（古い送信・画像を差し替えた）時は画面の並びの先頭（今まで通り）
  if (o.firstSentId != null) {
    const hit = batch.find((r) => r.id === o.firstSentId);
    if (hit) return hit;
  }
  return sortForReview(batch)[0] ?? null;
}

// ─────────────────────────────────────────────────────────────────────────────
// 入口: 場面ごとの形
// ─────────────────────────────────────────────────────────────────────────────

export type SecondSceneInput = {
  scene: SecondSceneKey;
  /**
   * 2026-10-23 竹内さんの2通目の形（b5043827・6bdfb441・recommend-second-appeal.ts・RECOMMEND_SECOND_APPEAL）: 理由を具体的に2〜4つ・
   *   家賃は1通目に合計がある時だけ管理費込の合計・締めは誘導＋ご査収。無い時（undefined）は旧の形
   */
  appeal?: { rentTotal: number | null } | null;
  /** 退去予定（まだご内覧頂けない）。資料の現況 → ブレインの判断の順で呼び出し側が決める */
  vacating: boolean;
  /** お客様の名前（分からなければ空） */
  name: string;
  /** 1通目の見出しの物件（「建物名 208号室」）。読めなければ null */
  propertyLabel: string | null;
  /** これまでに送った物件の件数（分かれば） */
  sentCount?: number | null;
  /** 退去予定を伝える一文（recommend-viewable が資料から作った実送信の形）。無ければ null */
  vacatingLine?: string | null;
  /** 1通目が既に退去予定を伝えている（2通目では繰り返さない） */
  firstMentionsVacating?: boolean;
  /**
   * 今日まだこちらから会話文を送っていない（🌟カード・【】見積・画像の資料は数えない）＝2通目の1行目に挨拶を書く。
   * 2026-10-08 竹内さんの実送信（物件オススメの2通目・前の会話文なし 131通）: 「お世話になっております」から 95通（73%）／前の会話文あり 47通では 8通（17%）
   * undefined は旧の扱い（挨拶の行を書かない）
   */
  greet?: boolean;
  /** 2026-12-16 W4: 物件ピックアップの束の直後（pickupPush）。宣言だけの形（AIX_SECOND_DECLARE_SPLIT）は物件オススメの2通目だけ＝ここが true なら掛けない */
  pickupPush?: boolean;
};

const SCENE_LABEL: Record<SecondSceneKey, string> = {
  compare: "複数のお部屋をお送りした中で、この1件を特にオススメする",
  new_listing: "新着で募集に出た1件をオススメする",
  single: "1件だけをお送りしてオススメする（ほかのお部屋と比べない）",
};

/**
 * 物件オススメの直後の2通目の形（プロンプトの最後に置く）。
 * 指示の言葉に「見立て・魅力・強み・特別感」等を入れない（指示の語がそのまま本文に出る）。「〜を添えろ」型の強制もしない。
 */
export function buildSecondSceneNote(i: SecondSceneInput): string {
  const nm = i.name.trim();
  const san = nm ? `${nm}さん` : "";
  const label = i.propertyLabel ?? "（1通目の見出しの建物名と号室）";
  const pool = secondMessageExamples()[i.scene];
  // 退去予定の時は退去予定の実物を先に、空室の時は空室の実物だけ
  // 退去予定の一文を2通目に書く時だけ退去予定の実物を先に見せる。1通目が既に伝えている時は見せない（見せると同じ一文を重ねる）
  const writeVacating = i.vacating && !i.firstMentionsVacating;
  // 2026-12-16 W4（AIX_SECOND_DECLARE_SPLIT・既定 off・second-declare-split.ts）: 比べる形の時は1文目が宣言だけの実物を先に（竹内さんの76%の形）
  const declareSplit = i.scene === "compare" && !i.pickupPush && secondDeclareSplitOn();
  if (declareSplit) noteWriterMark("second_declare_split");
  const ordered = declareSplit ? orderDeclareFirst(pool) : pool;
  const picked = (writeVacating ? [...ordered.filter((e) => e.vacating), ...ordered.filter((e) => !e.vacating)] : ordered.filter((e) => !e.vacating)).slice(0, 4);
  const L: string[] = [];
  L.push("【この2通目の形（物件オススメの直後。ここより前の指示と食い違う所はこちらが正）】");
  L.push(`場面: ${SCENE_LABEL[i.scene]}${typeof i.sentCount === "number" && i.sentCount > 0 ? `（これまでにお送りした物件 ${i.sentCount}件）` : ""}／${i.vacating ? "退去予定のお部屋（まだご内覧頂けない）" : "空室のお部屋（ご内覧頂ける）"}`);
  L.push("スタッフはこの場面の2通目を決まった形で送っている。下の実物と同じ形・同じ言い回しで書く（言い回しを自分で作らない）。");
  L.push("");
  L.push("■ 形");
  if (declareSplit) {
    for (const l of declareSplitShapeLines({ label, san, appeal: !!i.appeal })) L.push(l);
  } else if (i.scene === "compare") {
    L.push(`・1段落目は1文: 「お送りさせて頂きましたお部屋の中でも特に${label}が」＋理由＋「、${san ? `${san}に` : ""}かなりオススメ出来るお部屋となります！！」`);
  } else if (i.scene === "new_listing" && aixTakeuchiFormOn()) {
    // 2026-10-08 竹内さんの実送信（10/04〜10/06・1通目の🌟カードが「1件新着で…募集に出ました」の時も）: 2通目でも新着の一文を書き、次の行に理由
    L.push(`・${i.greet ? "挨拶の次の行" : "1行目"}は「1件新着で${san ? `${san}に` : ""}オススメ出来るお部屋が募集に出ました！！」（1通目に同じ一文があっても書く＝竹内さんの形）`);
    L.push(`・次の行に理由＋「、${san ? `${san}に` : ""}かなりオススメ出来るお部屋となります！！」（物件名は書かなくてよい。書くなら建物名から）`);
    L.push("・「お送りさせて頂きましたお部屋の中でも」とは書かない（新着の1件で、比べる相手が無い）");
  } else if (i.scene === "new_listing") {
    L.push(`・書き出しは「新着で1件${san ? `${san}に` : ""}オススメ出来るお部屋が募集に出ました！！」。物件名を入れる時は「新着で1件${label}が」＋理由＋「、${san ? `${san}に` : ""}かなりオススメ出来るお部屋となります！！」`);
    L.push("・「お送りさせて頂きましたお部屋の中でも」とは書かない（新着の1件で、比べる相手が無い）");
  } else {
    L.push(`・書き出しは「こちらのお部屋如何でしょうか😊！！」、または「${label}が」＋理由＋「、${san ? `${san}に` : ""}かなりオススメ出来るお部屋となります！！」`);
    L.push("・「お送りさせて頂きましたお部屋の中でも」「新着で」とは書かない（1件だけをお送りした場面）");
  }
  // ⚠ ここに言い回しの例（「費用を抑える事ができ」等）を書かない: YUMA のテストで、礼金のある物件にその語がそのまま出た（指示の語は本文に出る）
  if (declareSplit) {
    // 理由の数・置き場所は上の形の行で渡した（「1文の中に入れる」の旧の行は宣言だけの形と食い違うので出さない）
  } else if (i.appeal) {
    // 竹内さんの実送信（10/22 YUMA リンクハウス南堀江）: 「敷金礼金なしで初期費用を抑える事ができ・2021年3月築で築年数浅く、リビング8帖、洋室4帖の使いやすい間取りで家賃管理費込123,000円と…」
    const yen = i.appeal.rentTotal ? `${i.appeal.rentTotal.toLocaleString("ja-JP")}円` : null;
    L.push(`・理由は、お客様のご条件に合う所を具体的に2〜4つ（上の【資料の事実】と1通目にある事実だけ）: 築年・間取りの広さ（帖数は1通目の字のまま「リビング◯帖、洋室◯帖の使いやすい間取り」）・駅徒歩・設備${yen ? `・家賃は管理費込の合計「家賃管理費込${yen}」` : ""}。「・」か「、」でつないで「かなりオススメ出来るお部屋となります！！」の文に入れる（長ければ2文に分けてよい）。`);
  } else {
    L.push("・理由は、上の【資料の事実】と1通目にある事実を1〜2つ。「・」か「で、」でつないで同じ1文の中に入れる（下の実物の入れ方）。");
  }
  // 2026-10-01 竹内「上の『浅く・』を直す」（YUMA の2通目「築年数浅く・バス・トイレ別・独立洗面台付きで」）: スタッフは「浅く、」（152通）・「浅く・」は AI の下書きだけ
  L.push("　「浅く」「広く」のような「〜く」の後は「、」でつなぐ（「〜築で築年数浅く、」の形）。「築年数浅く・」とは書かない。");
  if (declareSplit) L.push("　1通目に無い設備・数字・感想は足さない。");
  else if (!i.appeal) L.push("　理由を別の文に切り出さない。事実をつないで「かなりオススメ出来るお部屋となります！！」で結び、その後に設備や感想の文を足さない。");
  else L.push("　1通目に無い設備・数字・感想は足さない。");
  L.push("　敷金礼金・初期費用の事は、【資料の事実】に「敷金・礼金: どちらもなし」とある時だけ書く。");
  L.push(`・物件は建物名から書く（${label}）。号室だけで呼ばない（実送信477組で0通）。2回目からは「こちらのお部屋」。`);
  if (i.vacating && i.firstMentionsVacating) {
    L.push("・退去予定のお部屋: 退去予定の事は1通目で伝えてある。2通目では退去予定・入居可能時期の一文を書かない（繰り返さない）。内覧の誘導も書かない。");
  } else if (i.vacating && i.vacatingLine) {
    L.push(`・退去予定のお部屋: 退去予定を伝える一文はこのまま書く「${i.vacatingLine}」（言い回し・日付を変えない。年や「居住中」は書かない）。オススメの文の次に、1行だけの段落として置く。同じ行に締めの文を続けない。`);
  } else if (i.vacating) {
    L.push("・退去予定のお部屋: 退去予定日が1通目にある時だけ「（退去予定日）退去予定のため、（その翌日）以降ご内覧可能となります！！」の形で書く。日付が無ければ「退去予定のお部屋となります！！」とだけ書く（日付・理由の言葉を作らない）。1行だけの段落として置き、同じ行に締めの文を続けない。");
  }
  L.push(i.appeal
    ? "・最後は締め（下の【この2通目の締め】の指示のとおり・誘導の1文の次の行に「お手隙の際にご査収ください😌！！」）。締めの後に「気になる点があれば〜」等の一文を足さない。"
    : "・最後は締めの1文だけ（下の【この2通目の締め】の指示のとおり）。締めの後に「気になる点があれば〜」等の一文を足さない。");
  L.push("・文の終わりは「！！」。「。」で終わる文にしない（実送信で0.3%）。");
  L.push("・絵文字は1個入れる（多くて2個）。置く所は文の最後の「！！」の直前だけ（😊。「ご査収ください」の文は😌か😊）。文の途中には置かない。締めの文が無い時はオススメの文の最後に😊。");
  if (aixTakeuchiFormOn() && i.greet === true) {
    L.push("・挨拶: 今日はまだこちらから会話文を送っていない（今送った🌟の資料は数えない）→ 1行目は「お世話になっております！！」の1行（竹内さんの実送信 73%）。「お待たせ致しました」は書かない。");
    L.push(`・呼びかけ: ${san ? `「${san}」を文の中に入れる。「${san}」だけの行は書かない` : "名前は書かない"}。長さは${i.appeal ? "130〜220字・4〜7行" : "100〜180字・4〜6行"}。`);
  } else {
    L.push(`・呼びかけ: ${san ? `「${san}」を文の中に入れる（実送信85%）。挨拶の行・「${san}」だけの行は書かない` : "名前は書かない"}。長さは${i.appeal ? "120〜200字・3段落まで" : "100〜150字・2段落まで"}。`);
  }
  L.push("");
  L.push(`■ この場面でスタッフが実際に送った2通目（本文そのまま。物件名・駅・金額・日付はその時の物なので今回の文に持ち込まない）`);
  // 挨拶を書かない時は、手本の挨拶の行を外して見せる（指示と手本が食い違わないように・本文はそのまま）
  const shown = (t: string) => (aixTakeuchiFormOn() && i.greet !== true ? t.replace(/^お世話になっております！*\n+/, "") : t);
  picked.forEach((e, k) => { L.push(`--- 実物${k + 1} ---`); L.push(shown(renderExample(e.text, nm))); });
  return L.join("\n");
}

const COST_CLAIM_RE = /敷金礼金(?:なし|無し|ゼロ|0円|０円)|敷礼(?:なし|0|ゼロ)|初期費用[^\n。！!]{0,12}抑え|費用を(?:かなり)?抑える事/;

/**
 * 出口の検査: 資料では敷金か礼金があるのに、2通目が「敷金礼金なし」「初期費用を抑える事ができ」と書いた（書いていればその語）。
 * 手本の言い回し（「築年数も新しく費用を抑える事ができ」）がそのまま写る事故の線（YUMA 9/30: 礼金1ヶ月の物件に出た）。
 * 資料の敷金・礼金が読めない時・1通目が同じ事を書いている時は何も言わない（判定できない）。
 */
export function unfoundedCostClaim(text: string | null | undefined, row: SecondMaterialRow | null | undefined, firstMessage: string | null | undefined): string | null {
  const d = row?.terms?.deposit, k = row?.terms?.keyMoney;
  if (typeof d !== "number" || typeof k !== "number") return null;
  if (d === 0 && k === 0) return null;
  const m = String(text ?? "").match(COST_CLAIM_RE);
  if (!m) return null;
  if (COST_CLAIM_RE.test(String(firstMessage ?? ""))) return null;
  return m[0];
}

/**
 * 出口の検査: 手本の物件名・駅・金額が今回の文に入り込んでいないか（入っていればその語）。
 * allowed（1通目・資料の事実）にある語は、今回の物件の事実なので数えない。
 */
export function leakedExampleFacts(text: string | null | undefined, allowed: string | null | undefined): string[] {
  const t = String(text ?? "");
  const ok = String(allowed ?? "");
  const out: string[] = [];
  for (const list of [...Object.values(SECOND_MESSAGE_EXAMPLES), ...Object.values(SECOND_MESSAGE_EXAMPLES_R10)]) {
    for (const e of list) for (const f of e.facts) {
      if (f.length >= 3 && t.includes(f) && !ok.includes(f) && !out.includes(f)) out.push(f);
    }
  }
  return out;
}
