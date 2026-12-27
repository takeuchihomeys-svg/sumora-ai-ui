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
//   ・触らない物: 要確認の3行（周辺の様子について の「資料の説明文だけで答えられる時は返信」・家賃の交渉について・挨拶の 内覧前）、
//     竹内さんの答え待ちの所（物件を送った後の一般的な審査の不安 ccc93b96・資料に無い保証会社の行き先 a4dacd34・
//     資料の「可・相談・空きあり」の値 e66ee8f2・初期費用について 20f310e3）＝推測で埋めない。
//   ・画面（aix-pickers.ts・aix/action・AixModal）の直しは aix_feature_suggestions に入れる（07/12 の決まり 076837cb）。ここはブレインの一覧の文だけ。
//   ・判断の順番（AIX_DECISION_ORDER）の②は、送った資料の事実を聞かれた番の例外を「その場（②）」に足す（順に決める入れ物なので、後ろの行に書くと②で返信に決まってしまう）。
// 自己点検: oldMaterialReplyLines(一覧) が「資料にあれば返信」の型の行を拾う。on の時は 0 でないと試験が止める（新しい行が古い型で書かれた時も止まる）。
import { stagedOnGlobal } from "./staged-global";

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
  // 使わないピッカー（12/18 S1b・12/24 の入居日の分け方・12/20 の画面の決め）
  "property_check_result/move_in_date": { hide: true, kb: ["2331d3a4", "48c1ba30"] },
  "property_check_result/mgmt_availability": { hide: true, kb: ["e2b9458c", "8ede0717"] },
  "property_check_result/vacate_date": {
    lines: "管理会社に聞いた退去予定日を送る時。送った資料に退去予定日が書いてある時は返信にせず AIX【物件について→退去予定日について】（check_pattern は同じ vacate_date・7aef7138・ebf25577）",
    kb: ["7aef7138", "ebf25577"],
  },
  "property_check_result/mgmt_move_in": {
    lines: "入居日の AIX は2つ: 送った資料に空室など入居日が分かる記載がある時は返信にせず AIX【物件について→入居日について】（check_pattern は mgmt_move_in・48c1ba30・2331d3a4）／"
      + "資料が退去予定・清掃中の時、または即入居の記載が無い時は管理会社に確かめて（交渉して）この 確認した→入居日について（聞かれた番は確認の約束の返信→確かめた後にこの AIX・2331d3a4・3b053f2f）。"
      + "物件確認した→入居日確認した は使わない（2331d3a4）",
    kb: ["48c1ba30", "2331d3a4", "3b053f2f"],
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
    lines: "送った資料に保証会社の名前が書いてある時は返信にせず AIX【物件について→その他物件の事→保証会社】（check_pattern は同じ mgmt_guarantor・5e4800fe・ebf25577・7aef7138）。保証会社の種類（独立系 等）は分類表で確かな時だけ言う（5e4800fe）",
    kb: ["5e4800fe", "ebf25577", "7aef7138"],
  },
  "property_check_result/mgmt_company": {
    lines: "管理会社の名前を聞かれたら、資料で分かる時もいつもこの 確認した→管理会社について（返信にしない・e2b9458c）",
    kb: ["e2b9458c"],
  },
  "property_check_result/mgmt_parking": {
    lines: "送った資料に書いてある駐車場の事は返信にしない（ebf25577・7aef7138）: 駐車場無しの記載は AIX【物件について→その他物件の事→駐車場】（check_pattern は同じ mgmt_parking）／管理会社に空き・料金を確かめた結果はこの 確認した→駐車場について（駐車場の確認の約束の後もこれ・95d3831d）",
    kb: ["ebf25577", "7aef7138", "95d3831d"],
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
    lines: "送った資料に保証会社が書いてある物件の質問は返信ではなく AIX【物件について→その他物件の事→保証会社】（12/16・5e4800fe・ebf25577・7aef7138）。資料に無い時・種類を聞かれたが分類表で確かでない時・複数の物件の一覧だけこの AIX。"
      + "審査の相談で自分の事情（職業・滞納など）を打ち明けた番は AIX【電話をかける】（1a1cc443）・まだ何も送っていない番の一般的な審査の相談はその場で返信（633b5aa4）",
    low: "押された実績（30日）: ブレインが選んだ 10番で押されたのは 0（返信で答えた 6）。保証会社の一般的な事・審査の通りやすさは返信で答える。資料に書いてある保証会社は返信ではなく AIX【物件について→その他物件の事→保証会社】（5e4800fe・ebf25577）。選ぶのは、スタッフが確かめた複数の物件の保証会社の一覧を送る時だけ",
    kb: ["5e4800fe", "ebf25577", "7aef7138", "1a1cc443", "633b5aa4"],
  },
  phone_call: {
    when: "お客様が電話で話したい（電話の依頼）。審査の相談で自分の事情（職業・滞納など）を打ち明けた番（1a1cc443・701e2665）・名義貸しなど審査面で怪しい話の番（72b25e63）も電話で打ち合わせる",
    kb: ["1a1cc443", "701e2665", "72b25e63"],
  },
};

/** 確かめた結果・物件の事実の分かれ道（on の時だけ一覧の頭の後に1回）。①出所で分かれる→②約束を挟むか→③AIX で送る所で合流 */
export const SOURCE_BRANCH_HEAD = "【確かめた結果・物件の事実の AIX の分かれ道（竹内さんの決め 12/16〜12/27・情報の出所で選ぶ）】";
export const SOURCE_BRANCH_LINE = [
  SOURCE_BRANCH_HEAD,
  "① 出所で分かれる: 空きの有無（募集中か・別の部屋の空き）→ AIX【物件確認した】（e2b9458c）／送った物件の資料に書いてある事実 → 返信にせず AIX【物件について】の該当のピッカー（設備は資料にあってもいつも【物件について→設備について】・ebf25577・7aef7138・cd550b96）／"
    + "資料に無く管理会社に聞く事・交渉の結果・管理会社の名前 → AIX【確認した（条件・交渉）→管理会社に確認した】（cd550b96・e2b9458c）。使わないピッカー: 物件確認した→入居日確認した（2331d3a4）・確認した→募集状況（e2b9458c・8ede0717）",
  "② 約束を挟むか: 営業時間内で手元の候補・資料で数分で済む確かめは約束を挟まず結果の AIX（9391e150・e97d7467）・空きの確かめは21時の線（98fdf67f）・資料に無い事も「確認させて頂きます」を挟まずすぐ AIX（cd550b96・567b219d）。"
    + "例外: 資料に無く管理会社にしか分からない事で18時以降（管理会社の営業時間の外）は「明日確認」の返信→翌日 AIX（1a149e22）・入居日を管理会社に確かめる時（退去予定・清掃中・即入居の記載なし）は確認の約束の返信→確かめた後に AIX（2331d3a4・3b053f2f）",
  "③ 合流: どの道も、聞かれた事の答え（空き・資料の事実・確かめた結果）は AIX で送る所で1つになる",
].join("\n");
export const SOURCE_BRANCH_KB = ["e2b9458c", "ebf25577", "7aef7138", "cd550b96", "2331d3a4", "8ede0717", "9391e150", "e97d7467", "98fdf67f", "567b219d", "1a149e22", "3b053f2f"] as const;

/** 判断の順番の②に足す例外と、⑤に足す物（on の時だけ）。②の元の文は P0 ca55d42b の線なので消さず、例外を後ろに足す */
const ORDER_2_PREFIX = "② 要らない（";
const ORDER_2_EXCEPTION = "ただし、送った物件の資料に書いてある事実を聞かれた番は返信にせず AIX【物件について】の該当のピッカー（12/16 竹内さん「資料の事実は全部 AIX」ebf25577・7aef7138）。";
const ORDER_5_TAIL = "内覧挨拶（当日の確認・内覧後のお礼）。";
const ORDER_5_ADD = "内覧挨拶（当日の確認・内覧後のお礼）・送った物件の資料に書いてある事実を聞かれた時の AIX【物件について】（12/16 ebf25577）。";
export const DECISION_ORDER_KB = ["ebf25577", "7aef7138"] as const;
export function decisionOrderDecided(base: string): string {
  return base.split("\n").map((l) => (l.startsWith(ORDER_2_PREFIX) ? `${l}${ORDER_2_EXCEPTION}` : l.startsWith("⑤ ") ? l.replace(ORDER_5_TAIL, ORDER_5_ADD) : l)).join("\n");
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
