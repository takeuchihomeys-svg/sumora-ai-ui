// app/lib/aix-catalog-decided.ts — ブレインが読む AIX の一覧（aix-catalog.ts の catalogBlockForBrain）を、竹内さんの今の決めに揃える行の表（純関数・DB/LLM なし）
//
// なぜ（2026-12-27 作業員W1・台帳 #1943・柱6・統括役 12/27 18:57 の頼み）:
//   竹内さん 12/16「資料の事実は全部 AIX」（ebf25577）・「設備はいつも AIX」「入居日と同じ考え」（7aef7138）などの決めが出た後も、
//   ブレインが読む一覧の文（BUTTON_KNOW・PICKER_KNOW・LOW_PRESS_NOTES・AIX_DECISION_ORDER）に「資料にあれば返信（8巡目）」などの古い線が残っていた。
//   一覧の行を決めと突き合わせた結果（99 行）: はっきり食い違う・狭い・足りない 33 行、要確認 3 行、そのまま。古い線が新しい決めを上書きする＝根本③。
// 置き方:
//   ・一覧の文は消さない。スイッチ AIX_CATALOG_DECIDED（段階・既定 off）が on の時だけ、この表の文で差し替える。
//     off は catalogBlockForBrain の文が1字も変わらない（試験 aix-catalog-decided.test.ts で前の一覧の md5 と比べる）。
//   ・各行に、その線を決めた竹内さんの決めの KB の id（8字）を付ける（退役した id は試験が止める）。
//   ・触らない物: 要確認の3行（周辺の様子について の「資料の説明文だけで答えられる時は返信」・家賃の交渉について・挨拶の 内覧前）＝推測で埋めない。
//   ・竹内さんの答え待ちだった4つは 12/28 0時台に答えが出たので、答えの KB で表に入れた（12/28 作業員W1）: 物件を送った後の審査の不安 ccc93b96→340593e9・
//     資料に無い保証会社の行き先 a4dacd34→35d1f954・資料の「可・相談・空きあり」の値 e66ee8f2→0a644df5・初期費用について 20f310e3→ac8af1c6。
//   ・12/28 の続き（下の「約束へ寄せる古い行」）: 一覧の外の DB の行（絶対ルール・線引き・確認済みの決まり）とブレインの静的な文も、同じスイッチの下で今の決めに読み替える。
//   ・画面（aix-pickers.ts・aix/action・AixModal）の直しは aix_feature_suggestions に入れる（07/12 の決まり 076837cb）。ここはブレインの一覧の文だけ。
//   ・判断の順番（AIX_DECISION_ORDER）の②は、送った資料の事実を聞かれた番の例外を「その場（②）」に足す（順に決める入れ物なので、後ろの行に書くと②で返信に決まってしまう）。
// 自己点検: oldMaterialReplyLines(一覧) が「資料にあれば返信」の型の行を拾う。on の時は 0 でないと試験が止める（新しい行が古い型で書かれた時も止まる）。
import { stagedOnGlobal } from "./staged-global";
import { moveInDocRouteRuleText } from "./movein-doc-route"; // 2026-12-31 作業員W1（#2168）: 入居の①②の文（表から作る・staged-global だけを読む部品＝画面の束でも輪にならない）
import { docFactAixOn } from "./check-source"; // 2026-12-28 作業員W1（#1943）: 資料の事実を AIX にする読み替えは DOC_FACT_AIX も on の時だけ（画面からも読まれる口・staged-global だけ）

type Env = Record<string, string | undefined>;

export const AIX_CATALOG_DECIDED_SWITCH = "AIX_CATALOG_DECIDED";
/** on＝ブレインの AIX の一覧をこの表の文で差し替える（段階・既定 off・env の =on も効く） */
export function catalogDecidedOn(env: Env = typeof process !== "undefined" ? process.env : {}): boolean {
  return stagedOnGlobal(AIX_CATALOG_DECIDED_SWITCH, env);
}

export type DecidedRow = {
  /** 使う時（一覧の when）を差し替える */
  when?: string;
  /** 線（ピッカーの行の PICKER_KNOW.lines／ピッカーの無いボタンの頭の行の BUTTON_KNOW.lines）を差し替える */
  lines?: string;
  /** 物件確認した の結果のピッカーの行の「:」の後ろ（鍵 RESULT_ROW_KEY だけ） */
  result?: string;
  /** 押されない AIX の注（LOW_PRESS_NOTES）を差し替える */
  low?: string;
  /** on の時ブレインの一覧から外す（竹内さんの決めで「使わない」と決まったピッカー） */
  hide?: true;
  /** この行を決めた竹内さんの決めの KB の id（8字・現行） */
  kb: readonly string[];
};

/** 物件確認した の結果のピッカー（物件あった／別の部屋が募集してた／物件なかった／専任物件だった）の1行の鍵 */
export const RESULT_ROW_KEY = "result:property_check_result";

const LATE_NIGHT = "18時以降で管理会社が営業時間の外の時は「明日確認」の返信→翌日この AIX（1a149e22）";
const NO_MATERIAL_NOW = "資料に無ければ先の確認の約束を挟まずすぐ管理会社に確かめてこの AIX（567b219d・cd550b96）";
const ALT_AFTER = "物件なかった・専任物件だった・申込でも押さえられない・条件が合わない（ペット・設備・二人入居 等）・1番手の申込が入っていた";
const ALT_KB = ["afd42bea", "49e67f6b", "7e8d31e9", "8891263c", "5cb4bd2f"] as const;
/** 条件ヒアリングの3つのピッカー（AIX生成・会話を合わせる・フォームのみ）の使う時（同じ文） */
const CONDITION_WHEN = "条件（エリアと家賃）がまだそろっていない時: 初回でまだ物件を送っていない番（decd2a84）・初回で物件が届いたが条件が無い番の2枚目（2dec460d）・送った物件を見送られた番（受け止めの返信＋この AIX・f86ec2de）";
const CONDITION_KB = ["decd2a84", "2dec460d", "f86ec2de"] as const;

/** 鍵＝一覧の鍵（"ボタン" か "ボタン/ピッカーの値"）か RESULT_ROW_KEY */
export const CATALOG_DECIDED: Readonly<Record<string, DecidedRow>> = {
  [RESULT_ROW_KEY]: {
    result: "スタッフが確認してから選ぶ（ブレインは check_pattern を空にする）。確認の約束の後に結果が出た時だけでなく、営業時間内で手元の候補・資料で数分で済む確かめは約束を挟まずこの結果を送る（9391e150・98fdf67f・e97d7467）。"
      + "伝え済みの結果をもう一度聞かれた番も送り直す（933d2b15）。約束の期限を過ぎて聞かれた番は、結果が出ていればこれ・まだならお詫びと新しい期限の返信（09ba3562）。"
      + "SNS から来た最初の通で物件の詳細を頼まれた番もこれ（b13a287b）。結果がまだ無く時間がかかる時は確認の約束の返信（2段）。"
      + "別の部屋が募集してた でも御見積書を同封する時がある（82027521）。専任物件だった・申込でも押さえられない と伝えた後は代わりの物件へ（afd42bea・49e67f6b）。"
      + "送った資料に書いてある事（礼金・保証会社・設備 等）は返信にせず AIX【物件について】（ebf25577・7aef7138）。管理会社の名前はいつも 確認した→管理会社について（e2b9458c）",
    kb: ["9391e150", "98fdf67f", "e97d7467", "933d2b15", "09ba3562", "b13a287b", "82027521", "afd42bea", "49e67f6b", "ebf25577", "7aef7138", "e2b9458c"],
  },
  // 使わないピッカー（12/18 S1b・12/31 の入居日の分け方 7b576a28＝12/24 の 2331d3a4 を補って退役・12/20 の画面の決め）
  "property_check_result/move_in_date": { hide: true, kb: ["7b576a28", "48c1ba30"] },
  "property_check_result/mgmt_availability": { hide: true, kb: ["e2b9458c", "8ede0717"] },
  "property_check_result/vacate_date": {
    lines: "管理会社に聞いた退去予定日を送る時。送った資料に退去予定日が書いてある時は返信にせず AIX【物件について→退去予定日について】（check_pattern は同じ vacate_date・7aef7138・ebf25577）",
    kb: ["7aef7138", "ebf25577"],
  },
  // 2026-12-31 作業員W1（#2168・統括役の書面2の OK）: 退役した 2331d3a4 の字を 7b576a28 に付け替え。①②の文は入居の分かれ道の表（movein-doc-route）から作る
  //   （(4) 空室だけ の行を替えると この文も一緒に動く）。前の文の「物件について→入居日について（check_pattern は mgmt_move_in）」は画面の値（about_move_in）と違っていたので直した
  "property_check_result/mgmt_move_in": {
    lines: `${moveInDocRouteRuleText()}。資料に即入居可とある部屋でも返信で答えない（48c1ba30）。物件確認した→入居日確認した は使わない（7b576a28）`,
    kb: ["7b576a28", "3b053f2f", "48c1ba30"],
  },
  "property_check_result/mgmt_lifeline": {
    when: `ライフライン（電気・ガス・水道）の指定の有無と連絡先。送った資料に書いてあれば返信にせず AIX【物件について→その他物件の事→ライフライン】（check_pattern は同じ mgmt_lifeline・ebf25577）／${NO_MATERIAL_NOW}。${LATE_NIGHT}`,
    kb: ["ebf25577", "567b219d", "cd550b96", "1a149e22"],
  },
  "property_check_result/mgmt_two_person": {
    when: `二人入居の可否（可能／不可）。送った資料に書いてあれば返信にせず AIX【物件について→その他物件の事→二人入居】（check_pattern は同じ mgmt_two_person・ebf25577）／${NO_MATERIAL_NOW}。${LATE_NIGHT}`,
    kb: ["ebf25577", "567b219d", "cd550b96", "1a149e22"],
  },
  "property_check_result/mgmt_occupant": {
    when: `入居者の条件（お子様のご入居の可否・年齢）を聞かれた: 送った資料に書いてあれば返信にせず AIX【物件について→その他物件の事→入居者の条件】（check_pattern は同じ mgmt_occupant・ebf25577）／${NO_MATERIAL_NOW}。${LATE_NIGHT}`,
    lines: "二人入居の可否は 二人入居について",
    kb: ["ebf25577", "567b219d", "cd550b96", "1a149e22"],
  },
  "property_check_result/mgmt_guarantor": {
    lines: "送った資料に保証会社の名前が書いてある時は返信にせず AIX【物件について→その他物件の事→保証会社】（check_pattern は同じ mgmt_guarantor・35d1f954・ebf25577・7aef7138）／"
      + `資料に名前が無い時は「確認させて頂きます」の返信を挟まず管理会社に確かめて、この 確認した→管理会社に確認した で名前と種類を送る（35d1f954・cd550b96）。${LATE_NIGHT}。`
      + "保証会社の種類（独立系 等）は分類表で確かな時だけ言う（35d1f954）。物件を送った後の審査の不安（「ここ審査通りそうですか」）に答える番は 保証会社について（340593e9）",
    kb: ["35d1f954", "ebf25577", "7aef7138", "cd550b96", "1a149e22", "340593e9"],
  },
  "property_check_result/mgmt_company": {
    lines: "管理会社の名前を聞かれたら、資料で分かる時もいつもこの 確認した→管理会社について（返信にしない・e2b9458c）",
    kb: ["e2b9458c"],
  },
  "property_check_result/mgmt_parking": {
    lines: "送った資料に駐車場の記載があれば値（有・無・空きあり）にかかわらず返信にせず AIX【物件について→その他物件の事→駐車場】（check_pattern は同じ mgmt_parking・0a644df5・ebf25577・7aef7138）／"
      + `${NO_MATERIAL_NOW}（間に「管理会社に確認します」の返信を入れない・0a644df5）。${LATE_NIGHT}。駐車場の確認の約束の後に確かめた結果もこの 確認した→駐車場について（95d3831d）`,
    kb: ["0a644df5", "ebf25577", "7aef7138", "567b219d", "cd550b96", "1a149e22", "95d3831d"],
  },
  "property_check_result/mgmt_pet": {
    when: "ペットの可否・条件（種類・頭数）。送った資料にペットの記載があれば値（不可・可・相談）にかかわらず返信にせず AIX【物件について→その他物件の事→ペット】（check_pattern は同じ mgmt_pet・0a644df5・ebf25577）／"
      + `${NO_MATERIAL_NOW}（間に「管理会社に確認します」の返信を入れない・0a644df5）。${LATE_NIGHT}`,
    kb: ["0a644df5", "ebf25577", "567b219d", "cd550b96", "1a149e22"],
  },
  "property_check_result/mgmt_equipment": {
    lines: "設備は送った資料に書いてあっても返信にせず AIX【物件について→設備について】（check_pattern は mgmt_equipment・7aef7138・2d752774）。この 確認した→設備について は資料に記載が無く管理会社に確かめた時（2d752774）",
    kb: ["7aef7138", "2d752774"],
  },
  "property_check_result/nearby_parking": {
    lines: "画面では【物件について→その他物件の事→近くの月極駐車場】に移った（check_pattern は同じ nearby_parking・e2b9458c・8ede0717）",
    kb: ["e2b9458c", "8ede0717"],
  },
  "property_send/alternative": {
    when: `気に入った・聞いた物件が使えなかった代わり: ${ALT_AFTER} と伝えた後（${ALT_KB.join("・")}）`,
    kb: ALT_KB,
  },
  "property_recommendation/代替ピックアップ": {
    when: `気に入った・聞いた物件が使えなかった（${ALT_AFTER}）と伝えた後に代わりの1件（竹内さん 6%・${ALT_KB.join("・")}）`,
    kb: ALT_KB,
  },
  "property_recommendation/新規ピックアップ": {
    lines: "何件か送った後にその中から1件を推すのは 送った中から（送った直後に限らない・6a5413e5・adc4d260・e40ae512）",
    kb: ["6a5413e5", "adc4d260", "e40ae512"],
  },
  "property_recommendation/新着1件": {
    when: "前に物件を送った後に新しく募集に出た1件を勧める（追客・竹内さん 60%）。前に送った部屋を改めて推すのは 送った中から（6a5413e5）。新着の約束の後は1件ならこれ・複数なら 物件ピックアップした→新着（ef5b7dbe）",
    kb: ["6a5413e5", "ef5b7dbe"],
  },
  "property_recommendation/継続ピックアップ": {
    when: "AIX【物件ピックアップした】で何件か送った後に、その中から1件を推す（送った直後に続けて推すのが多いが、時間が空いて改めて推す時もこれ・竹内さん 23%・「お送りさせて頂きましたお部屋の中でも」・e40ae512・450965aa・6a5413e5・adc4d260）",
    kb: ["450965aa", "6a5413e5", "adc4d260", "e40ae512"],
  },
  "property_recommendation/条件広げピックアップ": {
    when: "条件を広げた束（物件ピックアップした→条件を広げた）を送った後に、その中から1件を推す（直後が多い・竹内さん 6%・6a5413e5・adc4d260）",
    kb: ["6a5413e5", "adc4d260"],
  },
  "viewing_invite/通常": {
    when: "内覧の希望（日時なし・今見られる部屋）に候補日を出す。送った物件を送り返して気になっていると言った番も（34c4e0e6）・漠然とした内覧の希望もこれ（返信で部屋を聞き直さない・db944f1e）・「〇日以降」はその日以降の候補日（e6a9b05e）",
    lines: "物件確認した で空きを送った直後はまず返信で日にちを伺う→乗ってきたらこの AIX（233150cd）。他の方の申込が入っている部屋は案内の前に内覧できるかを確かめる（b474e476）。大阪府の外は内覧の対象外・審査通過後にご案内（尼崎・三ノ宮は内覧できる・a70e61e9）",
    kb: ["34c4e0e6", "db944f1e", "e6a9b05e", "233150cd", "b474e476", "a70e61e9"],
  },
  "viewing_invite/内覧日指定あり": {
    when: "お客様が自分で日にち＋時間帯を指定した（候補日を出す前でも後でも・確認の約束にしない・f44ca5c3）。内覧の日程はスタッフが決めて送る事（確認の約束は要らない・67f54c24）",
    kb: ["f44ca5c3", "67f54c24"],
  },
  meeting_place: {
    lines: "候補日を出す前でも後でも、お客様が自分で日にち＋時間帯を指定した番は 内覧日調整（内覧日指定あり）（f44ca5c3）。候補日への日の答えと審査の相談が1通で来た番は、先にこの AIX で日を確定してから AIX【電話をかける】（030882c3）",
    kb: ["f44ca5c3", "030882c3"],
  },
  "application_push/confirm": {
    when: "お客様が申込を決めた（確定のご連絡と次の手順）。内覧に誘った後に内覧は要らないと言った番も申込の合図（9775539f）",
    lines: "物件を送ってから日が経った・入居時期がずれる時は、申込書類より先に 物件確認した（空き・入居時期・a2b2056b）。フォームと本人確認書類が手元にある再申込は返信で受ける（f30352d9）。"
      + "他社で申込中の乗り換えは返信で「交渉させて頂きます」と約束→結果は AIX（6c931085）。お客様のお礼だけの番は押さない（返信だけ・70d0e66a）",
    kb: ["9775539f", "a2b2056b", "f30352d9", "6c931085", "70d0e66a"],
  },
  "application_push/format": {
    lines: "フォームと本人確認書類が手元にある再申込は送り直さず返信で受ける（f30352d9）。2番手の申込＋並行して探す方向にお客様が承諾した後は申込フォーマットを送り直す（e851e601）",
    kb: ["f30352d9", "e851e601"],
  },
  "followup_revive/search_continue": {
    when: "物件を送った後に止まった時の追客は、このピッカーではなく物件の AIX（物件ピックアップした／物件オススメ・7ea3753e）。追客する は申込など物件の外の事が止まった時（7ea3753e）",
    kb: ["7ea3753e"],
  },
  // 条件ヒアリングの3つのピッカー（AIX生成・会話を合わせる・フォームのみ）は同じ使う時
  "condition_hearing/generate": { when: CONDITION_WHEN, kb: CONDITION_KB },
  "condition_hearing/conv_match": { when: CONDITION_WHEN, kb: CONDITION_KB },
  "condition_hearing/form_only": { when: CONDITION_WHEN, kb: CONDITION_KB },
  guarantor_info: {
    lines: "物件を送った後に、その物件の審査について自分の事情を言わずに聞かれた番（「ここ審査通りそうですか」）はこの AIX（資料に保証会社の名前があっても・340593e9）。"
      + "文には 保証会社の名前と種類（種類は分類表で確かな時だけ）・審査が見る所・否決でも別の保証会社で審査できる事・前向きな言い方・審査通過まで全力でサポートする姿勢 を入れる（340593e9）。名前が資料に無い時は管理会社に確かめてから送る（340593e9）。"
      + "保証会社の名前だけを聞かれた番は出どころで選ぶ: 資料にある→物件について→その他物件の事→保証会社／無い→確かめて 確認した→管理会社に確認した（35d1f954・ebf25577）。"
      + "審査の相談で自分の事情（職業・支払いの遅れなど）を打ち明けた番は AIX【電話をかける】（1a1cc443）・まだ何も送っていない番の一般的な審査の相談はその場で返信（633b5aa4）",
    low: "押された実績（30日）: ブレインが選んだ 10番で押されたのは 0（返信で答えた 6）。まだ何も送っていない番の一般的な審査の相談は返信（633b5aa4）。"
      + "物件を送った後のその物件の審査の不安（自分の事情は言っていない番）はこの AIX（340593e9）。保証会社の名前だけの問いは出どころで 物件について／確認した（35d1f954）",
    kb: ["340593e9", "35d1f954", "ebf25577", "1a1cc443", "633b5aa4"],
  },
  "estimate_sheet/single": {
    when: "お部屋1件の御見積書。他社の見積を見せて値引きを求められた番（「ここより安くなりますか」等）もこれ（続けば代表確認・ac8af1c6）",
    kb: ["ac8af1c6"],
  },
  cost_explain: {
    low: "押された実績（30日）: ブレインが選んだ 5番で押されたのは 1（返信で答えた 3）。仕組みだけの一般の問い（2,980円・仲介手数料0円）は会社の事実＝返信。"
      + "他社の見積と比べて「なぜこちらは安い（他社は高い）のか」だけを聞かれた番（値引きは求めていない）はこの AIX の説明の部分で、安い仕組み（広告料の還元・仲介手数料）とこの物件の具体額を説明する（ac8af1c6・d144af29）。値引きを求められた番は 見積書送る（ac8af1c6）",
    kb: ["ac8af1c6", "d144af29"],
  },
  cost_breakdown: {
    when: "御見積書の後に初期費用の中身（何が含まれるか・家賃だけで入居できるか）を聞かれた（他社の見積と比べて「なぜこちらは安い（他社は高い）のか」だけの問いは 初期費用を説明・値引きを求められたら 見積書送る・ac8af1c6）",
    kb: ["ac8af1c6"],
  },
  phone_call: {
    when: "お客様が電話で話したい（電話の依頼）。審査の相談で自分の事情（職業・支払いの遅れなど）を打ち明けた番（1a1cc443・701e2665）・名義の貸し借りなど審査面で怪しい話の番（72b25e63）も電話で打ち合わせる",
    kb: ["1a1cc443", "701e2665", "72b25e63"],
  },
  // 2026-12-30 作業員W1（台帳 #1943・統括役 12/30 の頼み1・#1771 ④ の竹内さんの答え 852ab37e・3e5abad5）: 表の作り直しの意味の文（PICKER_MEANING・fa29ea90b）で
  //   直した境目と同じ2か所を、ブレインが読む一覧の「使う時」でも揃える（off は1字も変わらない・次の off/on で比べる）。
  //   どちらも1行の中の分かれ道: 条件広げまとめ＝こちらが広げた束だけ（お客様が自分で広げた後は新しいご条件どおりの 初回／新着）・
  //   別の部屋について確認した＝聞かれたお部屋の結果と重ならない時だけ（満室と「他の部屋は？」が重なれば結果のピッカー＝ブレインは check_pattern を空にする）。
  //   問題集（629問）にこの2つの境目の問題はまだ無い＝効きは境目の両側の問題を作ってから測る
  "property_send/widen": {
    when: "希望どおりが無く、こちらが条件を広げて探した束。お客様が自分で条件を広げた（家賃の上限を上げた 等）後の束は、新しいご条件どおりとして 初回まとめ／新着まとめ（条件広げまとめにしない・852ab37e）",
    kb: ["852ab37e"],
  },
  "property_check_result/other_room_check": {
    when: "聞かれたお部屋の結果と重ならずに、同じ建物の別の部屋・別の間取りを聞かれた（ある／ない・空きの有無と同じ扱い・e2b9458c）。聞かれたお部屋が満室で「他の部屋は？」とも聞かれていた時はこちらを使わず、結果のピッカーで送る（同じ建物に空きがあれば 別の部屋が募集してた・無ければ 物件なかった・3e5abad5）",
    kb: ["3e5abad5", "e2b9458c"],
  },
};

/** 確かめた結果・物件の事実の分かれ道（on の時だけ一覧の頭の後に1回）。①出所で分かれる→②約束を挟むか→③AIX で送る所で合流 */
export const SOURCE_BRANCH_HEAD = "【確かめた結果・物件の事実の AIX の分かれ道（竹内さんの決め 12/16〜12/27・情報の出どころで選ぶ）】";
export const SOURCE_BRANCH_LINE = [
  SOURCE_BRANCH_HEAD,
  "① 出どころで分かれる: 空きの有無（募集中か・別の部屋の空き）→ AIX【物件確認した】（e2b9458c）／送った物件の資料に書いてある事実 → 返信にせず AIX【物件について】の該当のピッカー（値が「可」「相談」「有」「空きあり」でも・設備は資料にあってもいつも【物件について→設備について】・保証会社の名前も・ebf25577・7aef7138・cd550b96・0a644df5・35d1f954）／"
    + "資料に無く管理会社に聞く事・交渉の結果・管理会社の名前 → AIX【確認した（条件・交渉）→管理会社に確認した】（cd550b96・e2b9458c）。使わないピッカー: 物件確認した→入居日確認した（7b576a28）・確認した→募集状況（e2b9458c・8ede0717）",
  "② 約束を挟むか: 営業時間内で手元の候補・資料で数分で済む確かめは約束を挟まず結果の AIX（9391e150・e97d7467）・空きの確かめは21時の線（98fdf67f）・資料に無い事も「確認させて頂きます」を挟まずすぐ AIX（cd550b96・567b219d）。"
    + "例外: 資料に無く管理会社にしか分からない事で18時以降（管理会社の営業時間の外）は「明日確認」の返信→翌日 AIX（1a149e22）・入居日を管理会社に確かめる時（退去予定・清掃中・資料から入居日が分からない時）は確認の約束の返信→確かめた後に AIX（7b576a28・3b053f2f）",
  "③ 合流: どの道も、聞かれた事の答え（空き・資料の事実・確かめた結果）は AIX で送る所で1つになる",
].join("\n");
export const SOURCE_BRANCH_KB = ["e2b9458c", "ebf25577", "7aef7138", "cd550b96", "7b576a28", "8ede0717", "9391e150", "e97d7467", "98fdf67f", "567b219d", "1a149e22", "3b053f2f", "0a644df5", "35d1f954"] as const;

/** 判断の順番の②に足す例外と、⑤に足す物（on の時だけ）。②の元の文は P0 ca55d42b の線なので消さず、例外を後ろに足す */
const ORDER_2_PREFIX = "② 要らない（";
const ORDER_2_EXCEPTION = "ただし、送った物件の資料に書いてある事実を聞かれた番は返信にせず AIX【物件について】の該当のピッカー（12/16 竹内さん「資料の事実は全部 AIX」ebf25577・7aef7138）。";
/** ③（約束の返信）の例外（12/28 #1943）: 送った資料に無い条件は営業時間なら約束を挟まず④へ。③は「順に決める入れ物」なので例外もその場（③）に書く（②と同じ理由） */
const ORDER_3_PREFIX = "③ 要るが、";
const ORDER_3_EXCEPTION = "ただし、送った物件の資料に無い条件（ペット・駐車場・二人入居・保証会社 等）を管理会社の営業時間（9〜18時）に聞かれた番は約束の返信を挟まず④へ（スタッフが確かめてから AIX【確認した（条件・交渉）→管理会社に確認した】・竹内さん 12/28 0a644df5・cd550b96・35d1f954）。18時以降は「明日確認」の約束の返信（1a149e22）。";
const ORDER_5_TAIL = "内覧挨拶（当日の確認・内覧後のお礼）。";
const ORDER_5_ADD = "内覧挨拶（当日の確認・内覧後のお礼）・送った物件の資料に書いてある事実を聞かれた時の AIX【物件について】（12/16 ebf25577）。";
export const DECISION_ORDER_KB = ["ebf25577", "7aef7138", "0a644df5", "cd550b96", "35d1f954", "1a149e22"] as const;
export function decisionOrderDecided(base: string): string {
  return base.split("\n").map((l) => (l.startsWith(ORDER_2_PREFIX) ? `${l}${ORDER_2_EXCEPTION}` : l.startsWith(ORDER_3_PREFIX) ? `${l}${ORDER_3_EXCEPTION}` : l.startsWith("⑤ ") ? l.replace(ORDER_5_TAIL, ORDER_5_ADD) : l)).join("\n");
}

/** on の時に「誰に確認したか」から外す選び肢（画面の HIDDEN_KOSHO_WHO と同じ・近くの月極駐車場は 物件について へ移った・e2b9458c・8ede0717） */
export const DECIDED_WHO_HIDE: ReadonlySet<string> = new Set(["nearby_parking"]);

// ─── 自己点検: 「資料にあれば返信」の型の行 ─────────────────────────────────────
/** 資料に書いてある・ある時 … 返信（返信にせず／返信ではなく 等の打ち消しは拾わない） */
export const OLD_MATERIAL_REPLY_RE = /資料[^。｜]{0,40}?(?:あれば|ある時|あるとき|にある|書いてある|分かる時|わかる時|記載がある|がある|答えられる)[^。｜]{0,30}?返信(?!にせず|にしない|ではなく|でなく|で答えず)/;
/** 拾っても古い線と数えない行（②＝P0 の線・on の時は例外が後ろに付く／周辺の様子について＝要確認で触らない） */
export const OLD_LINE_EXEMPT: readonly RegExp[] = [/^② 要らない（/, /（mgmt_surroundings）:/];
export function oldMaterialReplyLines(block: string): string[] {
  return String(block ?? "").split("\n").filter((l) => OLD_MATERIAL_REPLY_RE.test(l) && !OLD_LINE_EXEMPT.some((r) => r.test(l.trim())));
}

/** 表の文（差し替えに使う全部の文）。印の数えと試験に使う */
export function decidedTexts(): string[] {
  const out: string[] = [];
  for (const r of Object.values(CATALOG_DECIDED)) for (const t of [r.when, r.lines, r.result, r.low]) if (t) out.push(t);
  return [...new Set(out)];
}

/**
 * 印（material_marks.aix_catalog_decided）: 一覧に分かれ道の1段が届いた番だけ、届いた表の文の数＋1（分かれ道）。off の時は頭の文が無く印も立たない。
 *   aix-catalog-map.catalogMapMarkInto から呼ぶ（brain-core は今ある1つの呼び出しのまま・if を足さない）
 */
export function catalogDecidedMarkInto(marks: Record<string, number>, catalogText: string): void {
  const t = catalogText ?? "";
  if (!t.includes(SOURCE_BRANCH_HEAD)) return;
  marks.aix_catalog_decided = 1 + decidedTexts().filter((x) => t.includes(x)).length;
}

// ═════════════════════════════════════════════════════════════════════════════
// 2026-12-28 作業員W1（台帳 #1943・統括役 12/28 03時台「試験は (イ) で進めてください」）: ブレインのプロンプトの「約束へ寄せる古い行」を同じスイッチで揃える
//   なぜ: 本番の数え直し（10/07〜12/25・YUMA を除く・2段の約束で終わった番 124・LLM 0）で、ブレインが自分で約束を選んだ番が 102
//     （ルールがブレインの AIX を書き換えた番は 11・最後は 11/12＝KEEP_AIX の後は 0）。その番のプロンプト（試験 cat1943 の q177 の on 側）には、
//     今の決め（0a644df5・cd550b96・35d1f954・ebf25577）と食い違う古い行が毎回入っていた（設計知見 d0665035）:
//     A. DB の行（system[1]）: 絶対ルール FEEDBACK-04789491…-2・線引き BOUNDARY-67622d42…-2-aix／b235ab62…-1-aix・-1-gr／ddee955f…-1-aix・-1-gr・確認済みの決まり e3e50887
//     B. コードの静的な文（system[0]）: 本質の決め方（★基本・route の定義・★A1 の一覧）・【AIX必須場面のテキスト回答禁止】の頭・②' 保証会社・④ 審査・
//        【「物件確認した」と「確認した」は別の AIX】・■ 橋渡し返信の型（一覧の判断の順番③は上の decisionOrderDecided）
//   置き方:
//     ・DB の行は消さない・書き換えない（本番の行の退役・書き直しは竹内さんの決め＝統括役が試験の結果を添えて聞く）。スイッチが on の時だけ、ブレインに渡す直前の文を表の通りに読み替える。
//     ・off は入力をそのまま返す（同じ配列・同じ文字列＝プロンプトとキャッシュの頭が1字も変わらない・試験で止める）。
//     ・書き換えは「探す文がちょうど1回ある時だけ」当てる（DB の文が変わって探す文が無い時は当てず、鍵ごとに1回だけ警告）。行ごとに鍵と、元の竹内さんの決めの KB の id を持つ。
//     ・資料の事実を AIX にする書き換え（「資料にあれば返信」→ AIX【物件について】）は DOC_FACT_AIX も on の時だけ（コードの資料の答えの道＝DOC_FACT_AIX と揃える・統括役 12/28）。
//     ・約束を挟まない書き換え（資料に無い条件は営業時間なら確かめてから AIX【確認した】）はこのスイッチだけ。入居日（退去予定・清掃中・資料から入居日が分からない時）は確認の約束が今の決め（7b576a28・3b053f2f・12/31 に 2331d3a4 から付け替え）なので含めない。
//     ・brain-core は loadBrainSystemInputs の返り値の3か所と buildBrainSystemBlocks の静的な文の2か所で、下の関数を呼ぶだけ（if・try を足さない・analyzeConversationCore の外）。
type Needs = "decided" | "decided+docfact";
export type TextFix = {
  /** 当てる所: ai_prompt_rules の rule_key（全部）／"static"（ブレインの静的な文） */
  key: string;
  /** 探す文（ちょうど1回ある時だけ当てる） */
  find: string;
  /** 置き換える文（無い時は find の後ろに add を足す） */
  replace?: string;
  add?: string;
  needs: Needs;
  /** この書き換えの元の竹内さんの決め（食い違う決め）の KB の id（8字・現行） */
  kb: readonly string[];
};

/** 資料の事実を AIX にする書き換えも当てるか（このスイッチと DOC_FACT_AIX が両方 on） */
export function decidedDocFactOn(env: Env = typeof process !== "undefined" ? process.env : {}): boolean {
  return catalogDecidedOn(env) && docFactAixOn(env);
}
function needsMet(n: Needs, env: Env): boolean {
  return n === "decided" ? catalogDecidedOn(env) : decidedDocFactOn(env);
}
/** 管理会社の営業時間（JST 9〜18時・aix-check-direct の MGMT_FACT_CHECK_DIRECT と同じ線・18時以降は 1a149e22 の明日確認） */
export function mgmtOpenAt(nowMs: number = Date.now()): boolean {
  const h = new Date(nowMs + 9 * 3600e3).getUTCHours();
  return h >= 9 && h < 18;
}

const NOW_LINE = "管理会社の営業時間（9〜18時）は確認の約束を挟まず、スタッフが管理会社に確かめてから AIX【確認した（条件・交渉）→管理会社に確認した】で答える";
const NIGHT_LINE = "18時以降は「本日管理会社営業時間外の為明日確認させて頂きます」の約束→翌日 AIX（1a149e22）";

/** DB の行の鍵（ai_prompt_rules.rule_key・12/28 の本番の is_active の行） */
export const RULE_KEY = {
  feedbackMaterial: "FEEDBACK-04789491-1064-4b20-87f2-dede592618c3-2",
  boundaryCheckResult: "BOUNDARY-67622d42-5753-48c3-b424-c27322905a1f-2-aix",
  boundaryMoveInReply: "BOUNDARY-b235ab62-a449-462a-8f29-d6c794a79aed-1-gr",
  boundaryMoveInAix: "BOUNDARY-b235ab62-a449-462a-8f29-d6c794a79aed-1-aix",
  boundaryGuarantorAix: "BOUNDARY-ddee955f-4503-4538-a492-73fe1d19360a-1-aix",
  boundaryGuarantorReply: "BOUNDARY-ddee955f-4503-4538-a492-73fe1d19360a-1-gr",
} as const;

/** DB の行（絶対ルール・線引き）の読み替え。行ごとに鍵と食い違う決めの KB の id */
export const RULE_FIXES: readonly TextFix[] = [
  // 絶対ルール（is_permanent・07/24）: 前半「資料にある事はそのまま返信」は ebf25577・0a644df5 と、後半「資料に無い物件固有の事は確認の約束」は 0a644df5・cd550b96・35d1f954 と食い違う
  { key: RULE_KEY.feedbackMaterial, needs: "decided+docfact", kb: ["ebf25577", "0a644df5"],
    find: "送った物件の資料に書いてある事はそのまま返信で答える",
    replace: "送った物件の資料に書いてある事は返信にせず AIX【物件について】の該当のピッカーで資料のとおりに送る（竹内さん 12/16 ebf25577・12/28 0a644df5）" },
  { key: RULE_KEY.feedbackMaterial, needs: "decided", kb: ["0a644df5", "cd550b96", "35d1f954", "1a149e22"],
    find: "の確認の約束にする（確認した結果は AIX で送る）。",
    add: `ただしペット・駐車場・二人入居・保証会社など資料に無い条件は、${NOW_LINE}（竹内さん 12/28 0a644df5・cd550b96・35d1f954）。${NIGHT_LINE}。` },
  // 線引き（物件確認した・08/05）: 駐車場・ペット・設備・入居日・契約条件。資料にあれば返信（ebf25577・0a644df5）・資料に無ければ約束（0a644df5・cd550b96）
  { key: RULE_KEY.boundaryCheckResult, needs: "decided+docfact", kb: ["ebf25577", "0a644df5"],
    find: "物件の資料に書いてあれば返信で資料の文字のまま答えてよい。",
    replace: "物件の資料に書いてあれば返信にせず AIX【物件について】の該当のピッカーで資料の文字のまま送る（値が「可」「相談」「有」「空きあり」でも・竹内さん 12/16 ebf25577・12/28 0a644df5）。" },
  { key: RULE_KEY.boundaryCheckResult, needs: "decided", kb: ["0a644df5", "cd550b96", "1a149e22", "7b576a28", "3b053f2f"],
    find: "資料に無い事は確認の約束をし、結果は AIX【確認した（条件・交渉）】で送る（物件確認した＝空き・募集状況とは別）。",
    replace: `資料に無い事は、駐車場・ペット・設備・契約条件なら${NOW_LINE}（竹内さん 12/28 0a644df5・cd550b96）。${NIGHT_LINE}。入居日（退去予定・清掃中・資料から入居日が分からない時）は確認の約束をし、結果は AIX【確認した（条件・交渉）】で送る（物件確認した＝空き・募集状況とは別・7b576a28・3b053f2f）。` },
  // 線引き（入居時期・返信・08/05）: 資料の入居可能時期をそのまま伝える（ebf25577・48c1ba30）。資料に無い時の確認の約束は入居日の今の決め（7b576a28・12/31 に 2331d3a4 から付け替え）と同じなので残す
  { key: RULE_KEY.boundaryMoveInReply, needs: "decided+docfact", kb: ["ebf25577", "48c1ba30"],
    find: "- 送った資料に書いてある入居可能時期をそのまま伝える",
    replace: "- （送った資料に書いてある入居可能時期は返信にせず AIX【物件について→入居日について】で送る＝竹内さん 12/16 ebf25577・48c1ba30）" },
  // 線引き（入居時期・条件ヒアリング・08/05）: 入居できる日・退去予定日は資料にあれば返信（ebf25577・7aef7138・48c1ba30）。資料に無い時の約束は残す（7b576a28・12/31 に 2331d3a4 から付け替え）
  { key: RULE_KEY.boundaryMoveInAix, needs: "decided+docfact", kb: ["ebf25577", "7aef7138", "48c1ba30"],
    find: "入居できる日・退去予定日は、資料に書いてあれば返信で資料のまま答える（退去予定なら「〇月〇日退去予定のため、〇月〇日以降にご内覧可能です！！」）。",
    replace: "入居できる日・退去予定日は、資料に書いてあれば返信にせず AIX【物件について→入居日について／退去予定日について】で資料のまま送る（竹内さん 12/16 ebf25577・7aef7138・48c1ba30）。" },
  // 線引き（保証会社・物件確認した・08/05）: 資料にあれば返信（35d1f954・ebf25577）・資料に無い時の行き先と種類・審査の通りやすさ（35d1f954・340593e9）
  { key: RULE_KEY.boundaryGuarantorAix, needs: "decided+docfact", kb: ["35d1f954", "ebf25577"],
    find: "資料に書いてあれば返信で資料のまま答える。",
    replace: "資料に会社名が書いてあれば返信にせず AIX【物件について→その他物件の事→保証会社】で資料のまま送る（竹内さん 12/28 35d1f954・12/16 ebf25577）。" },
  { key: RULE_KEY.boundaryGuarantorAix, needs: "decided", kb: ["35d1f954", "1a149e22", "340593e9"],
    find: "資料に無く管理会社に確認した物は AIX【確認した（条件・交渉）】の「保証会社について（審査面）」、保証会社の種類・審査の通りやすさは AIX【保証会社について】。",
    replace: `資料に無い時は「保証会社確認させて頂きます」の約束を挟まず、スタッフが管理会社に確かめてから AIX【確認した（条件・交渉）→管理会社に確認した】で会社名と種類を送る（種類は分類表で確かな時だけ・竹内さん 12/28 35d1f954）。${NIGHT_LINE}。物件を送った後の「ここ審査通りそうですか」（自分の事情は言っていない番）は AIX【保証会社について】（340593e9）。` },
  // 線引き（保証会社・返信・08/05）
  { key: RULE_KEY.boundaryGuarantorReply, needs: "decided+docfact", kb: ["35d1f954", "ebf25577"],
    find: "送った物件の資料に書いてある事は返信の本文で答える。",
    replace: "送った物件の資料に会社名が書いてある時は返信にせず AIX【物件について→その他物件の事→保証会社】で送る（竹内さん 12/28 35d1f954・12/16 ebf25577）。" },
  { key: RULE_KEY.boundaryGuarantorReply, needs: "decided", kb: ["35d1f954", "1a149e22"],
    find: "資料に無い時はスタッフが管理会社に確認し、AIX「確認した（条件・交渉）」で報告する",
    replace: `資料に無い時は確認の約束を挟まず、スタッフが管理会社に確認し、AIX「確認した（条件・交渉）→管理会社に確認した」で報告する（竹内さん 12/28 35d1f954・${NIGHT_LINE}）` },
];

/** ブレインの静的な文（system[0]・STATIC_BRAIN_SYSTEM）の読み替え。どれも1回だけある文を探す */
export const STATIC_FIXES: readonly TextFix[] = [
  // 本質の決め方の ★A1（turn-contract.ts answerableDirectRule）: 約束を挟まない一覧にペット・駐車場・二人入居・保証会社を足す（ESTIMATE_PROMISE_FIRST の on／off のどちらの文にもある所）
  { key: "static", needs: "decided", kb: ["0a644df5", "cd550b96", "35d1f954"],
    find: "設備・入居条件・内覧できるか）", replace: "設備・入居条件・ペット・駐車場・二人入居・保証会社・内覧できるか）" },
  { key: "static", needs: "decided", kb: ["0a644df5", "cd550b96", "35d1f954", "1a149e22"],
    find: "（竹内さん 10/21・実送信もすぐ AIX が多数）。",
    add: "送った資料に無いペット・駐車場・二人入居・保証会社も「管理会社に確認します」の返信を挟まない（竹内さん 12/28 0a644df5・cd550b96・35d1f954）。ただし18時以降（管理会社の営業時間の外）は「本日管理会社営業時間外の為明日確認させて頂きます」の promise→翌日 AIX（1a149e22）。" },
  // 本質の決め方の route の定義（turn-contract.ts BRAIN_TURN_CONTRACT_RULES）
  { key: "static", needs: "decided", kb: ["0a644df5", "cd550b96"],
    find: "まだ結果が無く、これから確認・作成・探す・交渉する → \"promise\"。",
    add: "（ただし送った資料に無い条件（ペット・駐車場・二人入居・保証会社 等）を管理会社の営業時間（9〜18時）に聞かれた番は promise にせず、スタッフが確かめてから送る \"aix\"＝property_check_result（下の★・0a644df5・cd550b96））" },
  { key: "static", needs: "decided+docfact", kb: ["ebf25577", "0a644df5"],
    find: "会話・送った物件の資料・会社の事実・一般的な事（虫・換気・二人で住める広さ・内覧の所要時間・手続きの流れ）で答えられる → \"reply\"（確認の約束にしない）。",
    add: "ただし送った物件の資料に書いてある事実（ペット・駐車場・設備・保証会社・入居日 等）は返信にせず AIX【物件について】の \"aix\"（竹内さん 12/16 ebf25577・12/28 0a644df5）。" },
  // ★基本（P0 の線なので消さず、例外を後ろに足す＝decisionOrderDecided の②と同じ形）
  { key: "static", needs: "decided+docfact", kb: ["ebf25577"],
    find: "逆に資料・会社の事実・一般的な事で答えられる事は確認にせず返信で答える。",
    add: "（ただし送った物件の資料に書いてある事実は返信にせず AIX【物件について】の該当のピッカー＝竹内さん 12/16 ebf25577）" },
  // 【AIX必須場面のテキスト回答禁止】の頭（brain-core）
  { key: "static", needs: "decided", kb: ["0a644df5", "cd550b96"],
    find: "橋渡し文言（受付宣言）のみで返信を完結させ、aix フィールドには対応ボタンを提案すること。",
    add: "（ただし送った資料に無い条件（ペット・駐車場・二人入居・保証会社 等）を管理会社の営業時間（9〜18時）に聞かれた番は橋渡しの返信も挟まず、AIX【確認した（条件・交渉）→管理会社に確認した】だけ＝竹内さん 12/28 0a644df5・cd550b96）" },
  // ②' 保証会社そのもの（brain-core）: 資料にあれば返信（35d1f954・ebf25577）／資料に無い時の受付の返信（35d1f954）
  { key: "static", needs: "decided+docfact", kb: ["35d1f954", "ebf25577"],
    find: "その物件の資料に保証会社名があれば aix: null（返信で資料の会社名を答える・種類は【📄 お客様が聞いた契約条件】の（独立系）等がある時だけ言う）。",
    replace: "その物件の資料に保証会社名があれば返信にせず aix: property_check_result（AIX【物件について→その他物件の事→保証会社】で資料の会社名・種類は分類表で確かな時だけ言う＝竹内さん 12/28 35d1f954・12/16 ebf25577）。" },
  { key: "static", needs: "decided", kb: ["35d1f954", "1a149e22"],
    find: "資料に無い・種類を聞かれたが表で確かでない・複数の物件の一覧 → aix: guarantor_info（AIX【保証会社について】。本文は「保証会社確認させて頂きます」の受付だけ・会社名や通りやすさを書かない）。",
    replace: "資料に無い → 「保証会社確認させて頂きます」の受付を挟まず aix: property_check_result（スタッフが管理会社に確かめてから AIX【確認した（条件・交渉）→管理会社に確認した】で会社名と種類・18時以降は明日確認の約束＝竹内さん 12/28 35d1f954・1a149e22）。種類を聞かれたが表で確かでない・複数の物件の一覧 → aix: guarantor_info（AIX【保証会社について】・会社名や通りやすさを本文に書かない）。" },
  // ④ 審査（brain-core）: 物件を送った後の「ここ審査通りそうですか」（340593e9）
  { key: "static", needs: "decided", kb: ["340593e9"],
    find: "④ 審査進捗・審査通過可能性（「通りますか」「夜職だと厳しいですか」）→ 橋渡しのみ（ただし下の④''の一般の答えは返信で言ってよい）。",
    add: "物件を送った後のその物件の「ここ審査通りそうですか」（自分の事情は言っていない番）は橋渡しにせず aix: guarantor_info（AIX【保証会社について】で保証会社の名前と種類・審査が見る所・別の保証会社でも審査できる事・前向きな言い方・審査通過までサポートする姿勢＝竹内さん 12/28 340593e9）。" },
  // 【「物件確認した」と「確認した」は別の AIX】（brain-core・09/30）: 資料に記載ありの項目は本文で答える（ebf25577・0a644df5）
  { key: "static", needs: "decided+docfact", kb: ["ebf25577", "0a644df5"],
    find: "「資料に記載あり」の項目は本文で資料のとおりに答える（aix は null）",
    replace: "「資料に記載あり」の項目は本文で答えず AIX【物件について】の該当のピッカー（aix は property_check_result・竹内さん 12/16 ebf25577・12/28 0a644df5）" },
  // ■ 橋渡し返信の型（brain-core）
  { key: "static", needs: "decided", kb: ["0a644df5", "cd550b96"],
    find: "■ 橋渡し返信の型（AIX押下までのつなぎ・必ずこの構成にする）",
    add: "（送った資料に無い条件（ペット・駐車場・二人入居・保証会社 等）を管理会社の営業時間（9〜18時）に聞かれた番はこの橋渡しを使わない＝AIX【確認した（条件・交渉）→管理会社に確認した】だけ・竹内さん 12/28 0a644df5・cd550b96）" },
  // 文を書く AIX の★（turn-contract.ts）: 「確認の約束は（空き・設備・入居日）だけ」の設備は、資料に無い時も約束を挟まない（cd550b96・★A1 と同じ）
  { key: "static", needs: "decided", kb: ["0a644df5", "cd550b96"],
    find: "確認の約束は、管理会社に確かめないと答えが出ない事（空き・設備・入居日）だけ。",
    add: "（ただし送った資料に無い設備・ペット・駐車場・二人入居・保証会社は、管理会社の営業時間（9〜18時）なら約束を挟まずスタッフが確かめてから AIX【確認した（条件・交渉）→管理会社に確認した】＝竹内さん 12/28 0a644df5・cd550b96）" },
  // AIX の一覧（AIX_CAPABILITY_MAP）の guarantor_info の行（12/28 作業員W1 が自己点検 OLD_MATERIAL_REPLY_RE で見つけた・統括役への 03:06 の一覧の後に足した）:
  //   「資料に名前が無い時だけ選ぶ・本文は受付だけ」は 35d1f954（資料に無い→確かめて 確認した）・340593e9（送った後の審査の不安）と、「資料に書いてあれば返信」は 35d1f954・ebf25577 と食い違う
  { key: "static", needs: "decided", kb: ["340593e9", "35d1f954"],
    find: "お客様が保証会社そのもの（どこか・緩いか・種類）を尋ねた時、**その物件の資料に保証会社名が無い時だけ**選ぶ",
    replace: "物件を送った後にその物件の審査を自分の事情なしで聞かれた時（「ここ審査通りそうですか」＝竹内さん 12/28 340593e9）と、保証会社の種類を聞かれたが分類表で確かでない時・複数の物件の一覧の時に選ぶ（資料に名前が無い物件の保証会社の名前の問いは AIX【確認した（条件・交渉）→管理会社に確認した】＝35d1f954）" },
  { key: "static", needs: "decided+docfact", kb: ["35d1f954", "ebf25577"],
    find: "（10/08 竹内さん: 資料に書いてあれば返信で答える＝【📄 お客様が聞いた契約条件】に記載ありと出ている時は aix: null）",
    replace: "（資料に会社名が書いてある時は返信にせず AIX【物件について→その他物件の事→保証会社】＝竹内さん 12/28 35d1f954・12/16 ebf25577）" },
  { key: "static", needs: "decided", kb: ["340593e9", "35d1f954", "1a149e22"],
    find: "AIX の番の本文は「保証会社確認させて頂きます」の受付だけで、会社名・通りやすさを本文に書かない",
    add: "（物件を送った後の審査の不安＝340593e9 と、資料に無い保証会社の名前の問い＝35d1f954 は受付の返信も挟まず AIX だけ・18時以降の名前の問いは明日確認の約束＝1a149e22）" },
];

/** 確認済みの決まり（ai_reply_knowledge の principle）の直後に足す1行。元の行は消さない（RAG の重複よけ ragAlreadyInjected が元の文で効くまま） */
export const PRINCIPLE_AFTER: ReadonlyArray<{ id8: string; needs: Needs; kb: readonly string[]; content: string }> = [
  // e3e50887（08/03「AIX専用フロー（絶対厳守）」）の①「確認依頼→通常返信は確認する旨のみ」は、資料に無い条件では 0a644df5・cd550b96・567b219d・35d1f954 と食い違う。
  //   全部が古いわけではない（持ち込みの物件の空き・見積は約束→AIX＝cf241dbd・退去予定の入居日は約束＝3b053f2f）＝外さずに①の今の決めを直後に書く（統括役 12/28）
  { id8: "e3e50887", needs: "decided", kb: ["0a644df5", "cd550b96", "567b219d", "35d1f954", "1a149e22", "cf241dbd", "3b053f2f"],
    content: "【AIX専用フロー（絶対厳守）の①の今の決め（竹内さん 12/02〜12/28）】送った物件の資料に無い条件（ペット・駐車場・二人入居・入居者の条件・ライフライン・設備・保証会社 等）を聞かれた番は、"
      + "管理会社の営業時間（9〜18時）は「確認する旨」の返信を挟まず、スタッフが管理会社に確かめてから AIX【確認した（条件・交渉）→管理会社に確認した】で答える（0a644df5・cd550b96・567b219d・35d1f954）。"
      + "18時以降は「本日管理会社営業時間外の為明日確認させて頂きます」の返信→翌日 AIX（1a149e22）。"
      + "空き・見積・入居日などそのほかの確認は①のまま（持ち込みの物件の空き・見積は確認の約束→AIX＝cf241dbd・退去予定の物件の入居日は確認の約束＝3b053f2f）。" },
];

const missWarned = new Set<string>();
function warnMissOnce(key: string, find: string): void {
  const k = `${key}|${find}`;
  if (missWarned.has(k)) return;
  missWarned.add(k);
  try { console.warn(JSON.stringify({ tag: "aix-catalog-decided:fix-miss", key: key.slice(0, 24), find: find.slice(0, 24) })); } catch { /* 記録だけ */ }
}
/** 1つの文に、鍵の合う書き換えを順に当てる（探す文がちょうど1回の時だけ）。当てた数と当たらなかった探す文も返す（試験・自己点検用） */
export function applyTextFixes(text: string, key: string, fixes: readonly TextFix[], env: Env = typeof process !== "undefined" ? process.env : {}): { text: string; applied: number; missed: string[] } {
  let t = text;
  let applied = 0;
  const missed: string[] = [];
  for (const f of fixes) {
    if (f.key !== key || !needsMet(f.needs, env)) continue;
    if (t.split(f.find).length !== 2) { missed.push(f.find); continue; }
    t = t.replace(f.find, () => f.replace ?? `${f.find}${f.add ?? ""}`);
    applied++;
  }
  return { text: t, applied, missed };
}

/** 絶対ルール・線引きの行（rule_key を持つ）を読み替える。off・当たらない行は同じ物を返す（off は同じ配列） */
export function decidedRuleRows<T extends { rule_key?: string | null; rule_text: string }>(rows: T[], env: Env = typeof process !== "undefined" ? process.env : {}): T[] {
  if (!catalogDecidedOn(env)) return rows;
  return rows.map((r) => {
    const key = String(r.rule_key ?? "");
    if (!key || !RULE_FIXES.some((f) => f.key === key)) return r;
    const x = applyTextFixes(r.rule_text, key, RULE_FIXES, env);
    for (const m of x.missed) warnMissOnce(key, m);
    return x.applied ? { ...r, rule_text: x.text } : r;
  });
}

/** 確認済みの決まり（principle）の並びに、表の行の直後の1行を足す。off は同じ配列 */
export function decidedPrinciples<T extends { id?: string | null; content: string }>(rows: T[], env: Env = typeof process !== "undefined" ? process.env : {}): T[] {
  if (!catalogDecidedOn(env)) return rows;
  return rows.flatMap((r) => {
    const add = PRINCIPLE_AFTER.find((p) => String(r.id ?? "").startsWith(p.id8) && needsMet(p.needs, env));
    return add ? [r, { ...r, content: add.content }] : [r];
  });
}

/** ブレインの静的な文を読み替える。off は同じ文字列 */
export function decidedStaticSystem(text: string, env: Env = typeof process !== "undefined" ? process.env : {}): string {
  if (!catalogDecidedOn(env)) return text;
  const x = applyTextFixes(text, "static", STATIC_FIXES, env);
  for (const m of x.missed) warnMissOnce("static", m);
  return x.text;
}

// ─── 「確認した」系の質問の材料の文（procedure-question.ts の routeConfirmTopic・buildConfirmTopicNote から呼ぶ・ペットと駐車場だけ） ───
//   0a644df5（竹内さん 12/28）: 送った資料にペット・駐車場の記載があり読めている時は、値（「可」「相談」「有」「空きあり」も）にかかわらず AIX【物件について】
//   （09/30 の「言い切れるのは ペット＝不可・駐車場＝無 だけ」の線はやめる）・資料に無い時は確かめてから AIX【確認した】・間に「管理会社に確認します」を入れない。
//   値が答えになっていない記載（要確認・確認中・未定・調整中・問合せ・不明・記載なし）は「資料に記載が無い」と同じに読む（作業員W1 の読み・「相談」は 0a644df5 が名指しした答えなので入れない）。
/** 資料の値が答えになっていない（要確認・未定・問い合わせ 等） */
export const NO_ANSWER_VALUE_RE = /未定|確認|調整中|問い?合わ?せ|不明|記載なし/;
export const DECIDED_TOPIC_MATERIAL_WHY = "資料に記載あり（値にかかわらず AIX【物件について】・0a644df5）";
/** routeConfirmTopic のペット・駐車場で、資料の値を答えにしてよいか（このスイッチと DOC_FACT_AIX が両方 on の時だけ true） */
export function decidedTopicMaterial(value: string, env: Env = typeof process !== "undefined" ? process.env : {}): boolean {
  return decidedDocFactOn(env) && !NO_ANSWER_VALUE_RE.test(String(value ?? ""));
}
type TopicRoute = { topic: string; route: "material" | "confirm"; lines: string[]; why: string };
const DECIDED_TOPICS: ReadonlySet<string> = new Set(["pet", "parking"]);
/** 見出しの後ろに足す一言（ペット・駐車場の行がある時だけ）。off・当たらない時は null＝今の見出しのまま */
export function decidedConfirmTopicHeadAdd(routes: readonly TopicRoute[], env: Env = typeof process !== "undefined" ? process.env : {}): string | null {
  if (!catalogDecidedOn(env) || !routes.some((r) => DECIDED_TOPICS.has(r.topic))) return null;
  return "（ペット・駐車場は下の行の道が先＝竹内さん 12/28 0a644df5）";
}
/** ペット・駐車場の1行（このスイッチが on の時だけ）。off・入居・資料の答えで DOC_FACT_AIX が off の時は null＝今の行のまま */
export function decidedConfirmTopicLine(r: TopicRoute, label: string, nowMs: number = Date.now(), env: Env = typeof process !== "undefined" ? process.env : {}): string | null {
  if (!DECIDED_TOPICS.has(r.topic) || !catalogDecidedOn(env)) return null;
  const quoted = r.lines.join("／");
  if (r.route === "material") {
    return decidedDocFactOn(env)
      ? `- ${label}: 資料に記載あり（文字のまま）「${quoted}」→ 本文で答えず AIX【物件について→その他物件の事→${label}】で資料のとおりに送る（route=aix・aix=property_check_result・値が「可」「相談」「有」「空きあり」でも・竹内さん 12/28 0a644df5・12/16 ebf25577）`
      : null;
  }
  const why = `${r.why}${r.lines.length ? `: ${quoted}` : ""}`;
  return mgmtOpenAt(nowMs)
    ? `- ${label}: 資料では答えられない（${why}）→ 「管理会社に確認します」の返信を挟まず、この番は AIX【確認した（条件・交渉）→管理会社に確認した】（route=aix・aix=property_check_result）。スタッフが管理会社に確かめてから押して答える（竹内さん 12/28 0a644df5・12/27 cd550b96）`
    : `- ${label}: 資料では答えられない（${why}）→ 今は管理会社の営業時間（9〜18時）の外＝返信で確認の約束（18時以降は「本日管理会社営業時間外の為明日確認させて頂きます」・route=promise）→ 営業時間にスタッフが確かめて AIX【確認した（条件・交渉）→管理会社に確認した】（竹内さん 12/20 1a149e22）`;
}

// ─── 自己点検: 書き換えた後に残る「約束へ寄せる」型（試験と台本が使う） ───
/** 資料に無い条件（ペット・駐車場・保証会社）を確認の約束にする型（入居日の約束は今の決めなので拾わない） */
export const OLD_NO_MATERIAL_PROMISE_RE = /(?:ペット|駐車場|保証会社)[^。]{0,60}資料に無い(?:事|物|時)[^。]{0,12}(?:確認の約束|約束をし)|資料に無い(?:事|物)は確認の約束をし、結果は AIX【確認した（条件・交渉）】で送る/;
/** 書き換えに使う全部の KB の id（試験が現行か・退役していないかを見る） */
export function systemFixKbIds(): string[] {
  return [...new Set([...RULE_FIXES, ...STATIC_FIXES].flatMap((f) => [...f.kb]).concat(PRINCIPLE_AFTER.flatMap((p) => [...p.kb])))];
}
