// app/lib/two-choice.ts
// 「AIX か返信か」の2択をセットする場面の判定（純関数・DB 依存なし）。
//
// 2026-09-15 竹内（みく事例・承認）: 重要な場面は2択をブレインがセットし、自動の下書きは作らない。
// 2026-09-16 竹内（慶次事例）「この場合は物件ピックアップと返信の2択をセットする。場合によってはここはいきなり
//   物件ピックアップで詰めるのが良いし、または返信して約束して、物件まとめて送った方が良いから、
//   これはスタッフの状況にもよるので、2択でセットする形とする」:
//   慶次 11:40「礼金10万がネックですねぇ／初期費用がどれぐらいか／今から仕事ですので、他にあれば、送っておいてください。／
//   確認して見たい物件があれば、ご連絡致します。」→ 画面は AIX 物件ピックアップの1択だった。
//   実データ（120日・「他にあれば送って」型 9件）: スタッフの次の一手は「返信して約束」5件（「かしこまりました！！
//   新着でオススメできるお部屋お送りさせていただきます」）・AIX で即送付は0件。どちらも正解になりうるので選ばせる。

import { estimatePromiseFirstOn } from "./estimate-promise-first"; // 2026-12-24 作業員W1（#1491・ce45f2ac・ESTIMATE_PROMISE_FIRST 既定 off・純関数の口だけ）

/**
 * 条件のトレードオフ質問（築年数・家賃・設備の妥協の相談）。
 * 成約データ（closed_won 15件）: この後は物件の追加送付が最多（5件）・相場や条件の説明の返信で決まった例もある（2件）
 */
export const TRADEOFF_QUESTION_RE =
  /築年数.{0,15}(古|どう|気になる|問題|大丈夫|基準|影響)|古.{0,10}(どう|問題|大丈夫|気になる)|リノベ|ユニットバス|バスト(?:イレ|レ)一緒|設備.{0,15}(どう|どんな|どれ|変わ|なくな|難し)|[0-9０-９万]+(円)?(台|以下|だと|の部屋).{0,20}(難し|厳し|無理|ないです|ありませ)|家賃.{0,10}(安く|下げ|抑え).{0,15}(設備|広|築|駅)|狭く(なって|てもいい|ても)|間取り.{0,10}妥協|妥協.{0,10}(すると|したら|すれば)|なぜ.{0,5}(高い|安い|この値段)|なんで.{0,5}(高い|安い)|価格.{0,10}(違い|差|同じ|なぜ)|差は何|何が違う|この物件.{0,5}(高い|安い|妥当|なぜ)|相場.{0,15}(どう|いくら|教え|知りたい)|[0-9０-９\.]+万.{0,5}と.{0,5}[0-9０-９\.]+万.{0,10}(違い|差)/;

/** お客様が「他のお部屋も送ってほしい」と依頼した（今すぐ物件を出すか、返信して約束するか） */
export const MORE_PROPERTY_REQUEST_RE =
  /(?:他|ほか|別)(?:に|の)[^\n。！!]{0,12}(?:あれば|ありましたら|ございましたら|物件|お部屋)[^\n。！!]{0,16}(?:送っ|お送り|教え|ご連絡|探し|ピックアップ)|(?:他|ほか)に[^\n。！!]{0,8}(?:物件|お部屋)[^\n。！!]{0,8}探/;
/** 探すのを止める・待ってほしい（依頼ではない）。「他のお部屋探し保留でも大丈夫ですか」を2択にしない */
const PAUSE_SEARCH_RE = /保留|一旦(?:止|ストップ|やめ)|止めて|ストップ|見送/;

/**
 * お客様が物件を受け取って「検討します」と持ち帰った（お礼だけの朱莉事例とは違い、検討の語がある）。
 * 2026-09-16 竹内（あや事例）「この場合物件オススメか返信するの2択にする形とする」:
 *   新着物件の送付（15:16）→ お客様 15:52「物件ありがとうございます🙇‍♀️ 検討してみます。」→ 画面は AIX【物件オススメ】の1択だった。
 *   実データ（120日・物件送付の後の「検討・考えて・悩んで・迷って」13件）: スタッフの次の一手は**13件すべて返信**
 *   （「かしこまりました😊！！ごゆっくりご検討頂けますと幸いです！！新着で〇〇さんにオススメできるお部屋出次第、また随時お送りさせて頂きます！！」）で、
 *   物件の追加送付は0件。ただし1件に絞って推すのも正解になりうるので選ばせる
 */
export const CONSIDERING_RE = /検討(?:し|さ|中|してみ)|考えて(?:み|おき)|悩(?:んで|みま)|迷(?:って|いま)/;

/**
 * お客様が謝って「よろしくお願いします」と預けた場面（慶次事例・2026-09-17）。
 * 竹内「ここはお客さん受け入れる。全然です！等。それか物件を送る形となるので、AIX物件ピックアップか、返信の2択でセットする形とする」
 *   慶次 17:07 こちら「かしこまりました！！敷金礼金無しの…オススメできるお部屋探させていただきます！！」
 *   → 17:40 お客様「本当にご無理を言いまして申し訳ありません。／よろしくお願い致します。」
 *   こちらは既にピックアップを約束しており、次は「物件を送る」か「受け止めて返信し、まとめて送る」かのどちらか。
 *   実データ（365日・謝罪を含む発言の次のスタッフの一手 292件）: 受け止めて返信 30件・そのまま物件や見積書を送った例も複数あり、
 *   どちらも正解になりうる（内覧・申込の確定アクションの時は従来どおり2択にしない）
 */
//   （謝罪と「よろしくお願いします」は行が分かれることが多いので改行も跨いで見る＝慶次は2行）
const APOLOGY_ENTRUST_RE = /(?:申し訳|ご無理|無理(?:を)?(?:言|申)|すみません|すいません|恐縮|お手数)[\s\S]{0,24}(?:よろしく|宜しく)?お願い|(?:よろしく|宜しく)お願い[\s\S]{0,12}(?:申し訳|すみません|すいません)/;
/** ブレインの決断保留パターンのうち、検討して持ち帰っている物（材料が LLM 側にしか無い時の受け皿） */
const CONSIDERING_HESITANCY = new Set(["thinking", "undecided"]);

export type TwoChoiceVerdict = { two: boolean; reason: string };

/**
 * 2択（AIX か返信か）をセットする場面か。
 *   必ず要るもの: 物件提案中・送付済み物件が1件以上・お客様の発言がある
 *   出す場面: ①条件のトレードオフの相談 ②他のお部屋の依頼（＋費用・条件の質問や懸念が同じ連投にある）③ブレインが2択と判断
 *   出さない場面: 新しい条件の追加（物件探しが正解）・確定アクション（内覧・申込・待ち合わせ）・お客様が断っている
 */
export function resolveTwoChoice(o: {
  customerText: string | null | undefined;
  checkpointStage: string | null | undefined;
  sentPropertyCount: number;
  finalAix: string | null | undefined;
  conditionChangeType: string | null | undefined;
  customerIntent: string | null | undefined;
  /** ブレインの決断保留パターン（thinking・undecided は検討して持ち帰った） */
  hesitancyPattern?: string | null;
  llmTwoChoice?: boolean;
  /**
   * 2026-09-23 竹内: ブレインが「室内の写真の依頼 → AIX【物件確認した→室内写真を確認した】」と**決めた**（decision_source=signal:scene_S11_room_photo）。
   *   手元に写真・室内イメージURL があるか（ピッカーから送る）／無くて撮影・理由を返信するか はスタッフしか知らないので2択。
   *   実データ（365日・検出28通）: URL／画像 13・撮影 2・理由付き 2＝どちらも正解になりうる。
   *   写真の依頼は内覧の段階にも来る（2/17 会話）ので、この理由だけ proposing|viewing を許す。申込以降は出さない
   */
  roomPhotoRequest?: boolean;
  /**
   * 2026-09-30 竹内（みこと事例）: 手続きの質問（審査・入居までの期間と流れ）で、対象のお部屋の入居時期が資料で分からない。
   *   ブレインが「AIX【確認した→入居可能日】」を**決めた**時（decision_source=rule:procedure_question_move_in_unknown）。
   *   返信で期間と流れを説明する（入居日は断言しない）か、管理会社に確認して AIX で入居可能日まで答えるかはスタッフが選ぶ。
   *   内覧の調整中にも来る質問なので段階は問わない（申込以降はブレイン側で外している）
   */
  procedureMoveInUnknown?: boolean;
}): TwoChoiceVerdict {
  const no = (reason: string): TwoChoiceVerdict => ({ two: false, reason });
  const t = (o.customerText ?? "").trim();
  if (!t) return no("no_customer_text");
  if (o.procedureMoveInUnknown) return { two: true, reason: "procedure_move_in_unknown" };
  if (o.roomPhotoRequest) {
    if (o.checkpointStage !== "proposing" && o.checkpointStage !== "viewing") return no("not_proposing");
    if (o.sentPropertyCount <= 0) return no("no_sent_property");
    // 確定アクション・お客様が断っている時は従来どおり先に効く（ブレインが写真の AIX を決めた時は finalAix は物件確認したなので decided_action には当たらない）
    if (o.finalAix === "viewing_invite" || o.finalAix === "application_push" || o.finalAix === "meeting_place") return no("decided_action");
    if (o.customerIntent === "negative") return no("customer_negative");
    return { two: true, reason: "room_photo_request" };
  }
  if (o.checkpointStage !== "proposing") return no("not_proposing");
  if (o.sentPropertyCount <= 0) return no("no_sent_property");
  if (o.finalAix === "viewing_invite" || o.finalAix === "application_push" || o.finalAix === "meeting_place") return no("decided_action");
  if (o.customerIntent === "negative") return no("customer_negative");
  if (PAUSE_SEARCH_RE.test(t)) return no("pause_search");
  // お客様が「他のお部屋も送ってほしい」と**はっきり頼んだ**時は、条件の変更（礼金がネック 等）が一緒にあっても2択にする。
  //   慶次 11:40「礼金10万がネックですねぇ／初期費用がどれぐらいか／他にあれば、送っておいてください」はブレインが
  //   condition_change_type を立てており、旧の除外（新しい条件の追加は物件探しが正解）で2択が消えていた。
  //   今すぐ物件を出すか、返信して約束してからまとめて送るかはスタッフの状況次第（竹内さんの指摘）
  if (MORE_PROPERTY_REQUEST_RE.test(t)) return { two: true, reason: "more_property_request" };
  // 物件を受け取って「検討します」と持ち帰った場面（あや事例）。返信して見守るか、1件に絞って推すかはスタッフが決める。
  //   お礼だけ（「ありがとうございます！」）は closed-ack（返信せず連絡待ち）の担当なのでここには来ない＝検討の語があることを条件にする
  if (CONSIDERING_RE.test(t) || CONSIDERING_HESITANCY.has((o.hesitancyPattern ?? "").trim())) return { two: true, reason: "considering" };
  // 謝って預けた場面（慶次事例）: 物件を送るか、受け止めて返信してからまとめて送るか。
  //   条件の変更（礼金がネック 等）が一緒にあっても2択にする＝「他のお部屋の依頼」と同じ扱い（次の一手が2通りある）
  if (APOLOGY_ENTRUST_RE.test(t)) return { two: true, reason: "apology_entrust" };
  if (o.conditionChangeType) return no("condition_change");
  if (TRADEOFF_QUESTION_RE.test(t)) return { two: true, reason: "tradeoff_question" };
  if (o.llmTwoChoice) return { two: true, reason: "llm" };
  return no("no_signal");
}

// ─────────────────────────────────────────────────────────────────────────────
// 2026-10-28 作業員5（統括の振り分けの監査 scripts/audit-conductor-states.ts）: 「約束で返すか、その場で AIX で果たすか」の2択。
//   竹内さんの番 602 のうち、ブレインと竹内さんが同じ種類（確認・見積・ピックアップ）を選び、片方が約束の返信・片方がその場の AIX だった番が 95（16%）。
//   内訳: ブレインがピックアップ→竹内さんは約束 35・逆 16・ブレインが確認の約束→竹内さんはその場で物件確認した 13・見積の約束→その場で見積書 13 ほか。
//   どちらにするかはスタッフが確認・見積を済ませているか（スタッフだけが知る事）で決まる＝feedback_two_choice_aix（重要な場面は2択をブレインがセット）の形。
//   ところが2択が出ていた番は 602 中 2。→ 同じ種類の「約束の返信／その場の AIX」を2択で出す（押すだけで済む）。
// 出す場面: 確認・見積は、お客様が物件を送ってきた・費用を聞いた・確認や見積の約束が開いている番／ピックアップは送るか約束かの番（初回は出さない＝ブレインが当てている 64%）。
// 既定 on（10/28 試験 w5-tc-off→on 91問: 2択が出た15問で ○→✕ 0・✕→○ 1（q035）。戻す: TWO_CHOICE_PROMISE_OR_NOW=off）
export function twoChoicePromiseOrNowOn(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean {
  return (env.TWO_CHOICE_PROMISE_OR_NOW ?? "on").trim().toLowerCase() !== "off";
}
export type PromiseOrNowKind = "check" | "estimate" | "pickup";
export type PromiseOrNow = {
  two: true; reason: string; kind: PromiseOrNowKind; aix: string; checkPattern: string | null; label: string;
  /** 2026-10-28 その場の側（ブレインが AIX を選んだ番）: 右の「返信する」を押した時に約束の下書きを作る指定（画面が generate-reply の replyHint に渡す） */
  side: "promise" | "now"; replyHint: string | null;
} | null;
const NOW_AIX: Record<PromiseOrNowKind, string> = { check: "property_check_result", estimate: "estimate_sheet", pickup: "property_send" };
const PON_LABEL: Record<PromiseOrNowKind, string> = { check: "確認の約束", estimate: "見積の約束", pickup: "探す約束" };
const PROPERTY_SENT_RE = /https?:\/\/|^\s*\[画像\]|【物件の画面|by SUUMO|LIFULL|アットホーム/m;
const COST_ASK_RE = /初期費用|費用|いくら|見積|割引|安く|スモ割/;
/**
 * 2026-11-06 弱い所 358（作業員7・統括役の決め）: お客様が物件を送ってきた番で空きの問いが無い時は、確認の2択の AIX の側を見積書にする。
 *   竹内さん: 持ち込みの物件は募集状況＋御見積書の両方（10/07）・q343（8/26 SUUMO の URL＋「ここみてもらってもいいですか」→見積書の AIX→「8月末退去予定で募集中・御見積書同封」）。
 *   空きの問い（q325「空きありますか」・q334「上記2件の空き」）は今まで通り物件確認した。既定 on（11/06・止める BROUGHT_TWO_CHOICE_ESTIMATE=off）
 */
export function broughtTwoChoiceEstimateOn(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean {
  return (env.BROUGHT_TWO_CHOICE_ESTIMATE ?? "").trim().toLowerCase() !== "off"; // 11/06 統括役の決め: bte-on 悪化0で既定 on（止める BROUGHT_TWO_CHOICE_ESTIMATE=off）
}
const VACANCY_ASK_RE = /空い|空き|空室|募集|まだ(?:あり|残)|埋ま/;

// 2026-10-28 その場の側（TWO_CHOICE_NOW_SIDE・既定 on・戻す: off。試験 w5-tcnow-on 91問で出た 31番を同じ答案で採点し直し ○→✕ 0・✕→○ 5・右の約束が言ってはいけない道 0）: ブレインが AIX（物件確認した・見積書送る・物件ピックアップ／オススメ）を選んだ番に、
//   右に同じ種類の約束の返信を並べる（竹内さんはピックアップを約束で返した 35・見積を約束 13 ほか＝95 のうち 47）。
//   右を押すと画面が generate-reply に replyHint（スタッフの指定＝指定生成モード: 受け止め→宣言→完結）を渡し、約束の下書きを作る。
//   文の形は竹内さんの実送信の約束の形（two-stage.ts TWO_STAGE_WORDING と同じ文）。作業員2の1通の計画とは別の道（返信ボタンの指定だけ）
export function twoChoiceNowSideOn(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean {
  return (env.TWO_CHOICE_NOW_SIDE ?? "on").trim().toLowerCase() !== "off";
}
const PROMISE_FORM: Record<PromiseOrNowKind, { what: string; form: string }> = {
  check: { what: "お部屋の募集状況を確認する", form: "お部屋の募集状況確認させていただきます！！確認出来次第ご連絡させて頂きます！！" },
  estimate: { what: "最大限割引した初期費用の御見積書を作成してお送りする", form: "最大限割引させていただいた初期費用の御見積書を作成しお送りさせて頂きます！！" },
  pickup: { what: "ご希望のご条件に合ったお部屋をピックアップしてお送りする", form: "ご希望のご条件に合ったお部屋ピックアップしお送りさせて頂きます！！" },
};
/** 右の「返信する（〇〇の約束）」を押した時の指定（今は AIX で送らず約束の返信にする） */
export function promiseReplyHint(kind: PromiseOrNowKind): string {
  const p = PROMISE_FORM[kind];
  return `スタッフが2択で「返信（約束）」を選んだ。今回は AIX で送らず、${p.what}と約束する返信にする（形: 「${p.form}」）。同じ発言の他のご質問・ご希望には、会話・資料で答えられる物にだけ一言で応える。確認していない事・金額・物件名は書かない。`;
}

export function resolvePromiseOrNow(o: {
  /** ブレインの最終の AIX（その場）。無ければ null */
  finalAix: string | null | undefined;
  /** 2段の約束の種類（check・estimate・pickup・photo…）。無ければ null */
  twoStageKind: string | null | undefined;
  /** ブレインの決定の出どころ（promise:check 等＝開いている約束を果たす番） */
  decisionSource: string | null | undefined;
  customerText: string | null | undefined;
  firstContact: boolean;
  postApply: boolean;
  /** 既に別の理由で2択（その2択を優先） */
  alreadyTwo: boolean;
  /** その場の側も出すか（TWO_CHOICE_NOW_SIDE） */
  nowSide?: boolean;
}): PromiseOrNow {
  if (o.alreadyTwo || o.postApply || o.firstContact) return null;
  const a = String(o.finalAix ?? "");
  const nowKind: PromiseOrNowKind | null = a === "property_check_result" ? "check" : a === "estimate_sheet" ? "estimate" : a === "property_send" || a === "property_recommendation" ? "pickup" : null;
  const ts = String(o.twoStageKind ?? "");
  // 2026-10-29 直し: ピックアップの約束の番は2択にしない。試験の「約束の返信を先に」の問題（q008〜q011・q034〜q036・q070・q081 ほか）は
  //   竹内さんの決定で「今は物件の AIX を送らない（言ってはいけない道 AIX:物件）」＝左に物件ピックアップを出すと押せば間違いのボタンになる。
  //   10/28 の採点は2択の言ってはいけない道を見ていなかった（hard: []）ため悪化が隠れていた（fb-on で 13 番中 11 番が当たっていた）
  const promiseKind: PromiseOrNowKind | null = !a && (ts === "check" || ts === "estimate") ? ts : null;
  // 今は約束の側（ブレインが約束の返信を選んだ番）だけ: 右の「返信」は約束の下書き・左に同じ種類の AIX を足す（取り違え 95 のうち 48）。
  //   その場の側（ブレインが AIX を選んだ番・ピックアップ→竹内さんは約束 35 ほか）は、右の返信を押した時に約束の下書きを作る道が今は無い＝入れない（次の作業）
  //   2026-10-28: その場の側は nowSide（TWO_CHOICE_NOW_SIDE）の時だけ
  if (nowKind && !o.nowSide) return null;
  const kind = nowKind ?? promiseKind;
  if (!kind) return null;
  const t = String(o.customerText ?? "");
  const ds = String(o.decisionSource ?? "");
  const openPromise = /^promise:(?:check|estimate)/.test(ds);
  // その場の側: 開いている約束を果たす番（ds=promise:*）は約束の言い直しにしない（もう約束してある）
  if (nowKind && /^promise:/.test(ds)) return null;
  if (nowKind && (kind === "check" || kind === "estimate") && !(PROPERTY_SENT_RE.test(t) || COST_ASK_RE.test(t))) return null;
  if ((kind === "check" || kind === "estimate") && !(PROPERTY_SENT_RE.test(t) || COST_ASK_RE.test(t) || openPromise)) return null;
  // 物件確認した の結果のピッカー（募集中など）が決まっている番は、ブレインの check_pattern をそのまま。約束の側から出す時は「募集中」を初期値に
  const broughtEstimate = !nowKind && kind === "check" && broughtTwoChoiceEstimateOn() && PROPERTY_SENT_RE.test(t) && !VACANCY_ASK_RE.test(t);
  return { two: true, reason: `promise_or_now:${kind}:${nowKind ? "now" : "promise"}${broughtEstimate ? ":brought_estimate" : ""}`, kind, aix: nowKind ? a : broughtEstimate ? "estimate_sheet" : NOW_AIX[kind], checkPattern: kind === "check" && !nowKind && !broughtEstimate ? "available" : null, label: PON_LABEL[kind],
    side: nowKind ? "now" : "promise", replyHint: nowKind ? promiseReplyHint(kind) : null };
}

// ───────────────────────────────────────────────────────────────────────────
// 2026-11-05 竹内さんの決定（KB P1 56b662a4「2択は絞る＋先の側」）・作業員1: AIX か返信かの2択は、スタッフしか知らない事で決まる番だけに絞る。
//   決め切る場面: 検討します・お礼 → 返信／条件の言い直し・探し直し → 約束の返信（2段 pickup）／見積の後の費用の質問 → AIX 見積書。
//   残す番（持ち込みの確認＝電話で先に確かめたかは画面の外・室内写真・入居時期が資料に無い 等）には「先に選んだ側」を付ける（持ち込み → 約束の返信）。
//   線（竹内さんの番 32 の解き直し・11/05）: 持ち込み 6番＝約束 4／確認の AIX 1／見積 1・検討/お礼 3番＝返信 3・条件 3番＝約束 2／不明 1・見積の後 1番＝見積書。
//   既定 on（11/05・戻す TWO_CHOICE_NARROW=off）。KB e5c85426（2択は両側の強さを揃える）: 片側に倒す時は場面で分ける＝言葉の網でなくこの番の型で決める。
export function twoChoiceNarrowOn(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean {
  // 2026-11-05 既定 on（統括役の判断・竹内さんの番32: 厳しい 17→22・先の側 26/32・2択 15→7・ゆるい 28→27 の1番は直しの道を通らない LLM の揺れ 9758）。戻す TWO_CHOICE_NARROW=off
  return (env.TWO_CHOICE_NARROW ?? "").trim().toLowerCase() !== "off";
}
/** resolveTwoChoice の理由のうち、絞った後も2択に残す物（スタッフしか知らない事で決まる番）。ackOnly＝今の番がお礼・了承だけ */
/**
 * 2026-11-06 作業員1（弱い所 341・q105）: 室内写真の依頼の2択（AIX【物件確認した→室内写真】か返信）は 9/23 の決め。
 *   10/07 の竹内さんの決め（KB dbc345b1）で「頼まれた物件の室内イメージが手元にあれば AIX を直接・無ければ撮影の約束（2段）」に変わった。
 *   竹内さんの実送信（120日・写真の依頼で手元にある番）: 3/3 が AIX の室内イメージを直接（9faff2ec・ad97cd40・fb8ab8d5）。返信の側は出していない。
 *   既定 on（試験 DeepSeek: q105 0/3→3/3・q017（手元に無い・2段:photo）は変わらず。q017#3 の外れは S11 の前に viewing_invite を選んだブレインの揺れでこの線は通らない）。戻す TWO_CHOICE_PHOTO_AT_HAND_DIRECT=off
 */
export function twoChoicePhotoAtHandDirectOn(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean {
  return (env.TWO_CHOICE_PHOTO_AT_HAND_DIRECT ?? "").trim().toLowerCase() !== "off";
}
export function narrowKeepsTwoChoice(reason: string | null | undefined, ackOnly: boolean): boolean {
  const r = String(reason ?? "");
  if (r === "considering" || r === "apology_entrust" || r === "more_property_request") return false; // 検討・お礼→返信／探し直し→約束の返信
  if (r === "llm" && ackOnly) return false; // お礼だけの番に LLM が立てた2択 → 返信
  return true;
}
export type NarrowPromiseOrNow = { keep: true; preferred: "reply" | "aix" } | { keep: false; decide: "keep_final" | "aix_estimate" };
/**
 * 2026-11-12 作業員7（KB 1a78e4e3 ④「決めた判断を後の役が決め直さない」・既定 off・TWO_CHOICE_NARROW_ESTIMATE_SOLE=on）:
 *   見積の約束の2択を AIX 見積書で決め切る（aix_estimate）のは、ブレインの依頼に見積以外の約束（空き・探す・設備の確認）が無い番だけ。
 *   試験の答案（11/08〜）: two_choice_narrow(estimate) が道を変えた 54回のうち、本質を壊した 23・直した 15。
 *   壊した q077（連投の2つの依頼＝見積の約束＋空きの確認3つ・正解 2段:check/2段:pickup）を AIX 見積書にしていた。直した q183・q184・q133・q134 は見積だけの約束か AIX の依頼で、この線では止まらない
 */
// 2026-11-13 作業員A: 11/13 束の試験で悪化0・既定 on（止める TWO_CHOICE_NARROW_ESTIMATE_SOLE=off）
export function narrowEstimateSoleOn(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean {
  return (env.TWO_CHOICE_NARROW_ESTIMATE_SOLE ?? "on").trim().toLowerCase() !== "off";
}
/** ブレインの依頼に見積以外の約束があるか（あれば見積書で決め切らない） */
export function hasNonCostPromise(asks: ReadonlyArray<{ route?: unknown; about?: unknown }> | null | undefined): boolean {
  return (asks ?? []).some((a) => a?.route === "promise" && !!a.about && a.about !== "property_cost");
}
/** 約束か、その場の AIX かの2択（resolvePromiseOrNow）を絞る。確認（持ち込み）だけ残し、先に選んだ側は約束の返信 */
/**
 * 2026-11-13 作業員16（統括役の決め・2段の外れ T1「持ち込みの確認が2択になる」17回: q013 ×8・q202 ×8・q369 ×1）:
 *   持ち込みの物件の空きを聞いた番で、ブレインの本質が 2段:check（約束の側）の時は、2択（AIX【物件確認した】か【見積書送る】｜2段:check）に残さず 2段:check で決め切る。
 *   正は竹内さんの決定 KB 0f475703（11/11「同じ日の2通目でも、募集状況の確認は約束の返信に寄せる」・竹内さん本人の約100日 約束 18／直接の AIX 5）。
 *   KB 56b662a4（11/05「2択は絞る＋先の側・持ち込みの確認は残す」）は退役させず、持ち込みの未確認の番だけ 0f475703 を上にする。
 *   優先度の表の T4_property_shared.brought_unchecked（約束が先・promise_then_aix_later）と同じ線。その場の側（ブレインが AIX を選んだ番）は今のまま2択。
 *   既定 off（TWO_CHOICE_NARROW_CHECK_PROMISE=on の時だけ）
 */
export function twoChoiceNarrowCheckPromiseOn(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean {
  return (env.TWO_CHOICE_NARROW_CHECK_PROMISE ?? "").trim().toLowerCase() === "on";
}
/**
 * 2026-12-12 作業員R2（台帳 #598・AIX の番の一致・既定 off・BROUGHT_ESTIMATE_KEEP_PROMISE=on）:
 *   持ち込みの物件で費用だけ聞かれた番（2段 brought_estimate＝「募集状況確認と御見積書」の約束）を、上の見積の決め切り（aix_estimate）で AIX【見積書送る】にしない。
 *   募集状況が分かっていない持ち込みは約束が先（竹内さんの決め KB 0f475703・9de893ed「費用を聞かれたら先に募集状況の確認は持ち込みだけ」・結果は AIX【物件確認した】見積書同封 a685c629）。
 *   30日の本番（全スタッフ）: two_choice_narrow(estimate) が brought_estimate を見積書にした 10番で、スタッフが見積書を送ったのは 0。
 *   約束の文を手打ち 5（下書きの約束と同じ文）・物件確認した 4・送信なし 2。見積の決め切りは、こちらが送った物件・見積の後の費用の質問では今まで通り
 */
export function broughtEstimateKeepPromiseOn(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean {
  const g = (globalThis as { __switchStagedOn?: (n: string, e: Record<string, string | undefined>, d: { kind: "off" }) => boolean }).__switchStagedOn;
  return g ? g("BROUGHT_ESTIMATE_KEEP_PROMISE", env, { kind: "off" }) : (env.BROUGHT_ESTIMATE_KEEP_PROMISE ?? "").trim().toLowerCase() === "on";
}
/** 決定の出どころが持ち込みの見積の2段の約束か（brain-core の decisionSource） */
export function isBroughtEstimatePromiseSource(decisionSource: string | null | undefined): boolean {
  return /(?:^|\+)rule:two_stage_promise\(brought_estimate\)(?:\+|$)/.test(String(decisionSource ?? ""));
}
export function narrowPromiseOrNow(p: NonNullable<PromiseOrNow>, ackOnly = false, o: { checkPromise?: boolean; decisionSource?: string | null; broughtEstimateKeep?: boolean; estimatePromiseFirst?: boolean; estimatePromiseOpen?: boolean } = {}): NarrowPromiseOrNow {
  if (p.kind === "check" && p.side === "promise" && (o.checkPromise ?? twoChoiceNarrowCheckPromiseOn())) return { keep: false, decide: "keep_final" };
  if (p.kind === "estimate" && p.side === "promise" && isBroughtEstimatePromiseSource(o.decisionSource) && (o.broughtEstimateKeep ?? broughtEstimateKeepPromiseOn())) return { keep: false, decide: "keep_final" };
  // 2026-12-24 作業員W1（#1491・ce45f2ac・ESTIMATE_PROMISE_FIRST 既定 off）: 見積の約束の側（ブレインが約束を選んだ番）を AIX 見積書で決め切らず約束のまま。持ち込みの見積は上の線の持ち物なので触らない
  //   2026-12-27 作業員W1（#1491・q497）: 見積の約束がもう開いている番（estimatePromiseOpen）は果たす番＝下の今まで通り（aix_estimate）。止めるのは約束がまだの番だけ
  if (p.kind === "estimate" && p.side === "promise" && !isBroughtEstimatePromiseSource(o.decisionSource) && !o.estimatePromiseOpen && (o.estimatePromiseFirst ?? estimatePromiseFirstOn())) return { keep: false, decide: "keep_final" };
  if (p.kind === "check") return { keep: true, preferred: "reply" };
  if (p.kind === "estimate") return p.side === "promise" ? { keep: false, decide: "aix_estimate" } : { keep: false, decide: "keep_final" };
  // pickup のその場の側: お礼・了承の番は AIX のまま（KB 2d0f33cf）。お礼でない番（条件の言い直し・探し直し）は決定では約束の返信だが、
  //   同じ日の2通目は直接（TWO_STAGE_SAME_DAY_DIRECT・10/08 竹内さん）等の別の決まりで AIX になった番もある＝ここでは書き換えず、2択に残して先の側を約束の返信にする
  if (!ackOnly) return { keep: true, preferred: "reply" };
  return { keep: false, decide: "keep_final" }; // pickup: その場の側はお礼の番だけ残る（お礼でない番は2段の約束のまま＝brain-core の 4-3 の上書きを止める）
}

// ───────────────────────────────────────────────────────────────────────────
// 2026-11-05 竹内さんの決定（KB P1「言い直しは約束（推奨）」・同じ日でも）・作業員1: 条件の言い直し・探し直しの番は、約束の返信（2段 pickup）を先にして決め切る。
//   棚卸し（scratchpad/brain-override-inventory-1105.md）の順番の上で、2段の約束を後の出し切りの左右の形（search_split）・全力サポートの書き換えが AIX に戻さない（KB 0dbfbc97）。
//   実物: 番 9767（「一時家探しをやめていた…以前ご依頼した条件でもう一度探していただけますか」）＝2段 pickup → 出し切り（送付だけの印 weak）で物件の AIX に戻されていた・竹内さんは約束の返信。
//   既定 on（11/05・戻す RESAY_PROMISE_FIRST=off）。
export function resayPromiseFirstOn(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean {
  // 2026-11-05 既定 on（言い直し6番 2/2・9767 0→4/4）。戻す RESAY_PROMISE_FIRST=off
  return (env.RESAY_PROMISE_FIRST ?? "").trim().toLowerCase() !== "off";
}
export const SEARCH_RESTART_RE = /(?:もう一度|もう1度|再度|改めて|また)[^\n。！!？?]{0,10}(?:探|さが)|探し(?:直|なお)|(?:家|部屋|お部屋)探し[^\n。！!？?]{0,8}(?:再開|始め)/;
/** 条件の言い直し（ブレインの condition_change_type）か、探し直し・他のお部屋の依頼の番 */
export function isResayTurn(customerText: string | null | undefined, conditionChangeType: string | null | undefined): boolean {
  const t = String(customerText ?? "");
  return !!String(conditionChangeType ?? "").trim() || SEARCH_RESTART_RE.test(t) || MORE_PROPERTY_REQUEST_RE.test(t);
}
