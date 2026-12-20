// app/lib/estimate-context.ts
// 見積書（御見積）の作成宣言が「今の文脈で適切か」を 1 箇所で判定する共通モジュール（2026-09-08 Fable5）。
// route.ts（detectAixTiming / estimateGateNote / sentPropertiesCount）・final-check.ts（E5 / E10）・
// brain-core.ts（信号0.96・1）が同じ verdict を参照し、生成側と検証側の判断ズレを無くす。
//
// 根本原則: 見積もりは「この顧客が今、特定の物件の費用を知りたがっている証拠」が会話文脈に実在する時にだけ
// 使う行動であり、state（first_reply〜applying）や語の出現（⑦初期費用ラベル・初回テンプレの「最大限割引」）では
// 決して判定しない。
//
// 判定の優先順位（上ほど強い）
//   0. ハード禁止: closed_won ／ brain.avoid_topics に「見積」（顧客の明示依頼があれば依頼が勝つ）
//   1. customer_estimate_request : 顧客が見積書そのものを依頼（送付済みでも再依頼なら再解禁）
//   2. staff_promise_echo(既送付) : 見積が送付済み/約束済みで新規依頼が無い → 復唱・受付のみ
//   3. customer_cost_question    : 顧客が費用・初期費用・総額・いくら・スモ割を質問（物件がある時だけ。物件が無い費用の質問は 7. none）
//   4. customer_sent_property    : 顧客が URL・画像・号室付き物件名を送付（暗黙の見積依頼）
//   5. after_property_sent       : スタッフ物件送付済み ∧ 顧客が特定物件に前向き反応（条件変更が主題なら不可）
//   6. staff_promise_echo(直前約束): 直前スタッフが見積約束 → 復唱のみ
//   7. none                      : 条件フォーム受信・条件変更依頼・雑談・短い了承 → ピックアップ宣言/受付文に置換

import { detectContractTermTopics } from "./contract-terms-question";
import { estimateRequestWish, ESTIMATE_REQUEST_WISH_RE } from "./entry-misread-fix"; // 2026-12-10 作業員C（ESTIMATE_REQUEST_ITADAKITAI 既定 off）
import {
  CUSTOMER_COST_QUESTION_RE,
  CUSTOMER_ESTIMATE_REQUEST_RE,
  CUSTOMER_PROPERTY_REF_RE,
  CUSTOMER_PROPERTY_POSITIVE_RE,
  CUSTOMER_CONDITION_CHANGE_RE,
  STAFF_ESTIMATE_PROMISE_RE,
  FORM_LABEL_RE,
  isConditionFormMessage,
} from "./line-reply-prompts";
import type { SuggestedAixMeta } from "./brain-core";
import { customerPointsAtProperty } from "./cost-question-scope";

export type HistoryMessage = { sender: string; text: string; createdAt?: string; isAix?: boolean };

export type EstimateTrigger =
  | "customer_estimate_request"
  | "customer_cost_question"
  | "customer_sent_property"
  | "customer_will_send_property"   // 2026-09-10 Fable5 あみ事例: まだ届いていない「予告」
  | "after_property_sent"
  | "staff_promise_echo"
  | "none";

export type EstimateMode = "declare" | "echo_only" | "forbid";

export type EstimateContextVerdict = {
  /** true = 見積語彙を書いてよい（declare または echo_only） */
  appropriate: boolean;
  /** declare = 新規作成宣言OK / echo_only = 約束の復唱・受付文のみ / forbid = 見積語彙を一切書かない */
  mode: EstimateMode;
  trigger: EstimateTrigger;
  /** forbid 時に見積語彙が出た場合の final-check 重大度（物件未送付・条件フォーム = block、送付済み = warning） */
  severity: "block" | "warning";
  reason: string;
  /** 判定根拠となった顧客発言・スタッフ発言の一致部分（プロンプト・note 用の引用） */
  evidence: string | null;
  sentPropertiesCount: number;
  /** 判定根拠トレース（console.info / final-check note 用） */
  signals: string[];
};

export type EstimateContextInput = {
  /** 顧客の最新メッセージ本文（未加工。内部で FORM_LABEL_RE を剥がす） */
  customerMessage: string;
  /** countSentProperties(recentMessages) の値（ブレイン由来ではなく履歴の決定論算出） */
  sentPropertiesCount: number;
  /** 直前スタッフ返信より後の顧客メッセージ（未返信バースト・oldest-first・最新を含んでよい） */
  recentCustomerMessages: string[];
  /** 直前スタッフ返信本文（復唱判定用） */
  lastStaffMessage?: string | null;
  /** brainMeta.action（"estimate_sheet" 等）。fresh でない場合は無視される */
  brainAction?: string | null;
  /** brainMeta 本体（customer_questions / customer_intent / current_property / condition_change_type / avoid_topics / enforcement_level） */
  brainMeta?: NonNullable<SuggestedAixMeta> | null;
  /** route.ts の brainFreshForMessage（analyzed_msg_ts >= 最新顧客 msg）。false なら brain 由来シグナルを使わない */
  brainFresh?: boolean;
  /** resolveState().guideKey（closed_won 判定にのみ使用。state で解禁判定はしない） */
  phaseKey?: string | null;
  /** 直前スタッフ返信以降に顧客が画像を送っているか（条件フォーム画像は除外される） */
  hasCustomerImage?: boolean;
  /** aix_usage_logs の estimate_sheet 送付済み or 直前スタッフ約束（route.ts estimatePromised） */
  estimatePromised?: boolean;
  /** 見積書を実際に送った（行動台帳 facts.estimateSent＝AIX 見積書送る・本文の送付）。約束だけの時は false */
  estimateActuallySent?: boolean;
  /** 顧客が「気になる物件を（後日）送る」と予告した（reply-context classifyWillSendObject === "property" ∧ (B)依頼形でない）。
   *  物件はまだ届いていないが、業務フロー上「届き次第 募集状況確認＋最大限割引の御見積書」を返すのが正解（成約 n=9 の④）。
   *  予告形（〜お送りさせて頂きます）のみ解禁され、見積本体のカバー文・金額は従来どおり AIX 専用。 */
  customerWillSendProperty?: boolean;
  customerWillSendEvidence?: string | null;
  /** 2026-09-22 竹内（𝓡さん事例）: お客様が送ってきた物件（スクショ）が全部こちらの送った物件（own-property-server の照合・all）。
   *  新しい物件の送付（4.）ではなく、送付済み物件への反応（5.）として見る */
  ownPropertyReturnedAll?: boolean;
  /** 2026-09-22 竹内（𝓡さん事例）「引き続き新着物件が優先」: お客様が言葉で他のお部屋も見たいと言った（reply-context customerAsksMoreListings）。
   *  実送信 6/6 が引き続きのご紹介・見積書 0/6 → 前向きな反応（5.）でも見積書を宣言しない（費用の質問・見積の依頼は従来どおり） */
  customerAsksMoreListings?: boolean;
};

// ─── 送付済み物件数（route.ts 3箇所のインライン式・check-reply を統合）──────────────
// 一次証拠: 🌟物件紹介テンプレ／【画像】／URL／送付完了形／ご査収／「〇〇 402号室」形の物件名
// 除外: 見積書画像・待ち合わせ地図・申込フォーマット・必要書類（物件ではない送付物）
const STAFF_PROPERTY_SENT_RE = /🌟|【画像】|\[画像\]|https?:\/\/|お送りさせて頂きました|お送りいたしました|お送りしました|送らせて頂きました|ご査収|[0-9０-９]{2,4}号室/;
const STAFF_NON_PROPERTY_SEND_RE = /(?:御|お)?見積(?:書|り|もり)|待ち合わせ|集合場所|地図|申込書|申込み?時フォーマット|フォーマット|必要書類|身分証/;

/**
 * @deprecated 2026-09-09 Fable5 行動台帳（G31）: 🌟 regex 頼みで estimate_sheet 本文の「🌟割引」「[画像]」を物件送付と誤カウントする。
 *   一次証拠（aix_usage_logs.aix_type > line_tasks > 本文）を統合した action-ledger.ts buildActionLedger().facts.propertiesSentCount を使うこと。
 *   ACTION_LEDGER_MODE=enforce で generate-reply から外れ、差分ログ [ledger-diff] の確認後に削除する（Phase 2）
 */
export function countSentProperties(history: HistoryMessage[]): number {
  return history.filter((m) => {
    if (m.sender !== "staff") return false;
    const t = m.text ?? "";
    return STAFF_PROPERTY_SENT_RE.test(t) && !STAFF_NON_PROPERTY_SEND_RE.test(t);
  }).length;
}

export function stripFormLabels(text: string): string {
  return (text ?? "").replace(FORM_LABEL_RE, " ");
}

function firstMatch(re: RegExp, text: string): string | null {
  const m = text.match(re);
  return m ? m[0].slice(0, 40) : null;
}

const COST_WORD_RE = /初期費用|費用|総額|いくら|見積|敷金|礼金|金額|価格|スモ割|イエヤス割/;

export function isMisumoriContextAppropriate(input: EstimateContextInput): EstimateContextVerdict {
  const signals: string[] = [];
  const raw = input.customerMessage ?? "";
  const isForm = isConditionFormMessage(raw);
  const msg = stripFormLabels(raw);
  // 未返信バースト（直近2件＋最新）。過去の別件費用質問を拾わないため 2 件に限定
  const burst = [...(input.recentCustomerMessages ?? []).slice(-2), raw].map(stripFormLabels).join("\n");
  const lastStaff = input.lastStaffMessage ?? "";
  const sent = input.sentPropertiesCount ?? 0;
  const fresh = input.brainFresh ?? false;
  const bm = fresh ? (input.brainMeta ?? null) : null;
  const brainAction = fresh ? (input.brainAction ?? bm?.action ?? null) : null;
  const base = { sentPropertiesCount: sent, signals };

  // ── 決定論シグナル ──
  // 2026-12-10 作業員C（aya ae321772・ESTIMATE_REQUEST_ITADAKITAI 既定 off）: 「見積もりいただきたいです」も依頼（旧の網は「いただけ」だけ→9月の別物件の見積で echo_only に落ちた）
  const asksEstimate = CUSTOMER_ESTIMATE_REQUEST_RE.test(burst) || estimateRequestWish(burst);
  // 9巡目（10/08・8巡目の残り）: 契約条件の1項目だけの質問（「礼金はかかりますか？」「敷金いくらですか」）は費用の質問＝見積の依頼ではない。
  //   YUMA の礼金の番で [estimate-ctx] customer_cost_question declare → 頼まれていない「最大限割引…御見積書を作成しお送り」が付いた（DeepSeek・最後の Claude とも）。
  //   実送信（scripts/audit-r8-contract-terms.ts・365日 契約条件の質問 45番の手打ち）で見積書の約束は 2通＝お客様が「含めて見積もり」を頼んだ番だけ。
  //   初期費用・見積・総額・合計・内訳の語が同じ連投にある時は今まで通り費用の質問。戻す ESTIMATE_TERMS_ONLY_R9=off
  const termsOnly = (typeof process === "undefined" || (process.env?.ESTIMATE_TERMS_ONLY_R9 ?? "").toLowerCase() !== "off")
    && detectContractTermTopics(burst).length > 0 && !/初期費用|見積|総額|合計|トータル|全部で|内訳|スモ割|イエヤス割/.test(burst);
  if (termsOnly) signals.push("contract_terms_only");
  const asksCost = CUSTOMER_COST_QUESTION_RE.test(burst) && !termsOnly;
  // 条件フォーム画像は「物件送付」ではない。フォームでない時のみ画像・URL・号室を物件参照とみなす
  //   2026-09-22 𝓡さん事例: こちらが送った物件のスクショの送り返しは「新しい物件の送付」ではない
  //   （実送信・送り返し9回: 見積書の約束は2回＝お客様が「2部屋」等と言った時だけ。物件の送付を理由にした一律の見積宣言は誤り）
  const hasPropertyRef = !isForm && !input.ownPropertyReturnedAll && (CUSTOMER_PROPERTY_REF_RE.test(msg) || !!input.hasCustomerImage);
  if (input.ownPropertyReturnedAll) signals.push("own_property_returned");
  // 2026-09-14 竹内（Hina 事例）: 画像だけのターン（お客様が何も書いていない）では brain の condition_change_type を使わない。
  //   brain は画像の読み取り文（SNS 広告の「6万円ペット可 1ldk」）を読むので条件変更と取りうるが、お客様の言葉に根拠が無い。
  //   その誤りで「物件のスクショが届いた → 見積書」（4.）が forbid に落ちた（YUMA 再現）。reply-context の classifyCustomerResponse と同じ規則
  const hasOwnWords = msg.replace(/\[(?:画像|動画|スタンプ)\]/g, "").trim().length > 0;
  const isConditionChange =
    CUSTOMER_CONDITION_CHANGE_RE.test(msg) || (!!bm && bm.condition_change_type != null && hasOwnWords);
  // 2026-10-08 11巡目（竹内「場面の読み取りを、ブレインの判断に寄せる」）: 語の前向き（「内覧」「これが」「候補」等）は、ブレインが今の番を見て判断した時は使わない
  //   （ブレインの前向き＝current_property×intent・ブレインの見積が受け持つ）。40日（scripts/audit-word-vs-brain.ts ②）: 語の前向きだけで見積の約束を許した 44番中
  //   スタッフが見積に触れたのは 2（どちらもブレインも見積あり）・ブレインもスタッフも見積なし 41（「住之江内覧可能でしょうか？」「608で申し込みしたいです」等）。
  //   ブレインが判断していない時（夜の見送り・失敗）は今まで通り語で。戻す ESTIMATE_POSITIVE_BRAIN=off
  const positiveByBrain = !!bm && (typeof process === "undefined" || (process.env?.ESTIMATE_POSITIVE_BRAIN ?? "").toLowerCase() !== "off");
  const rePositive = !positiveByBrain && CUSTOMER_PROPERTY_POSITIVE_RE.test(msg);
  const staffPromisedNow = STAFF_ESTIMATE_PROMISE_RE.test(lastStaff);
  const estimatePromised = !!input.estimatePromised || staffPromisedNow;

  // ── ブレイン補強シグナル（fresh 時のみ） ──
  const brainCostQuestion = !termsOnly &&
    !!bm &&
    (bm.customer_questions ?? []).some((q) => COST_WORD_RE.test(q)) &&
    (bm.customer_intent === "question" || bm.customer_intent === "consultation" || bm.customer_intent == null);
  const brainSaysEstimate = brainAction === "estimate_sheet" && bm?.enforcement_level !== "optional";
  const brainAvoidsEstimate = !!bm && (bm.avoid_topics ?? []).some((t) => /見積/.test(t));
  const brainPositive =
    !!bm && !!bm.current_property &&
    (bm.customer_intent === "positive" || bm.customer_intent === "decision" || bm.customer_intent === "desire");

  if (isForm) signals.push("msg:condition_form");
  if (asksEstimate) signals.push("re:estimate_request");
  if (asksCost) signals.push("re:cost_question");
  if (hasPropertyRef) signals.push("re:property_ref");
  if (isConditionChange) signals.push(`msg:condition_change${bm?.condition_change_type ? `=${bm.condition_change_type}` : ""}`);
  if (rePositive) signals.push("re:property_positive");
  if (staffPromisedNow) signals.push("staff:promise");
  if (input.estimatePromised) signals.push("aix:estimate_sent_or_promised");
  if (brainCostQuestion) signals.push("brain:customer_questions~cost");
  if (brainSaysEstimate) signals.push("brain:action=estimate_sheet");
  if (brainAvoidsEstimate) signals.push("brain:avoid_topics~見積");
  if (brainPositive) signals.push("brain:current_property×intent");
  signals.push(`sent=${sent}`);

  // 0. ハード禁止
  if (input.phaseKey === "closed_won") {
    return { ...base, appropriate: false, mode: "forbid", trigger: "none", severity: "block", reason: "成約後は見積提案しない", evidence: null };
  }
  if (brainAvoidsEstimate && !asksEstimate && !asksCost) {
    return { ...base, appropriate: false, mode: "forbid", trigger: "none", severity: sent === 0 ? "block" : "warning", reason: "brain avoid_topics に見積（顧客の明示依頼なし）", evidence: null };
  }

  // 1. 顧客の見積依頼（送付済みでも新規依頼は再解禁）
  if (asksEstimate) {
    return { ...base, appropriate: true, mode: "declare", trigger: "customer_estimate_request", severity: "warning", reason: "お客様が見積書を明示的に依頼", evidence: firstMatch(CUSTOMER_ESTIMATE_REQUEST_RE, burst) ?? firstMatch(ESTIMATE_REQUEST_WISH_RE, burst) };
  }

  //   物件・依頼の有無は連投全体で見る（URL が前の通・「ここの初期費用」・「お見積もり確認したい」＝cost-question-scope と同じ判定）
  const hasPropertyContext = hasPropertyRef || sent > 0 || !!input.hasCustomerImage || (!isForm && customerPointsAtProperty(burst));
  // 2026-09-14 竹内（ゆうこ事例）: 物件が1件も無いまま見積書を約束した（まだ送っていない・約束の文にも物件が無い）→ 約束の復唱もしない
  //   （見積る物件が無い。旧: 約束済み＝echo_only で「御見積書を作成しお送りさせて頂きますので詳細はそちらで」を繰り返した）
  const promiseWithoutProperty = estimatePromised && input.estimateActuallySent === false && !hasPropertyContext
    && !/号室|【[^】\n]{2,40}】|お送り(?:頂|いただ)きました(?:物件|お部屋)|こちらの(?:物件|お部屋)/.test(lastStaff);
  if (promiseWithoutProperty) signals.push("estimate_promise_no_property");

  // 2. 見積送付済み／約束済みで新規依頼なし → 復唱・受付のみ（二重宣言防止）。
  //    ただし「新しい物件 ＋ 費用質問」は別物件の新規依頼として 3./4. に流す
  if (estimatePromised && !promiseWithoutProperty && !(hasPropertyRef && asksCost)) {
    return { ...base, appropriate: true, mode: "echo_only", trigger: "staff_promise_echo", severity: "warning", reason: "見積書は既に約束／送付済み（復唱・短い受付文のみ・再宣言不可）", evidence: firstMatch(STAFF_ESTIMATE_PROMISE_RE, lastStaff) };
  }

  // 3. 費用質問（物件がある時だけ）
  //   2026-09-14 竹内（ゆうこ事例）「見積書は物件が送られた時や物件の画像が送られた時等や見積依頼があった時」:
  //   物件が1件も無い（こちらの送付0・お客様の URL/画像/号室なし）費用の質問（「これは分割払いで初期費用ですか？」）は見積書を約束しない。
  //   実データ（120日）: 物件が無い時の費用の質問 15件でスタッフが見積書を約束したのは3件（物件を指す「ここ」・見積の依頼・スクショを送って頂けたら）だけ。
  //   残りは質問に答え「初期費用も最大限割引させて頂き…費用を出来る限り抑えさせて頂きます」（initial-cost-tight・返信の必須要素）
  if ((asksCost || (brainCostQuestion && !isForm)) && !hasPropertyContext) signals.push("cost_question_no_property");
  if (asksCost && hasPropertyContext) {
    return { ...base, appropriate: true, mode: "declare", trigger: "customer_cost_question", severity: "warning", reason: hasPropertyRef ? "特定物件（URL/画像）＋費用質問" : "お客様が費用・初期費用・総額を質問（送付済みの物件あり）", evidence: firstMatch(CUSTOMER_COST_QUESTION_RE, burst) };
  }
  if (brainCostQuestion && !isForm && hasPropertyContext) {
    return { ...base, appropriate: true, mode: "declare", trigger: "customer_cost_question", severity: "warning", reason: "brain.customer_questions が費用質問と判定", evidence: (bm!.customer_questions ?? []).find((q) => COST_WORD_RE.test(q)) ?? null };
  }

  // 4. 顧客の特定物件送付（暗黙の見積依頼。成約データ: hearing/first_reply の早期正例は全てこれ）
  //   2026-09-22 𝓡さん事例: 「この物件良さそうですが、もう少し見てみたい」の「この物件」は送付済みの物件（新しい物件の送付ではない）。
  //   他のお部屋も見たい時は URL・画像が届いた時だけ物件の送付とみなす
  const seeMoreWithoutNewProperty = !!input.customerAsksMoreListings && !input.hasCustomerImage && !/https?:\/\//.test(msg);
  if (hasPropertyRef && !isConditionChange && !seeMoreWithoutNewProperty) {
    return { ...base, appropriate: true, mode: "declare", trigger: "customer_sent_property", severity: "warning", reason: "お客様が特定物件（URL・画像・号室）を送付", evidence: firstMatch(CUSTOMER_PROPERTY_REF_RE, msg) ?? "【画像】" };
  }

  // 4.5 顧客の物件持込「予告」（まだ届いていない）→ 予告形の見積宣言のみ解禁
  //     step 2（echo_only）より後に置くことで、既に約束済みの時の二重宣言防止と両立する
  if (input.customerWillSendProperty) {
    signals.push("re:will_send_property");
    return { ...base, appropriate: true, mode: "declare", trigger: "customer_will_send_property", severity: "warning",
      reason: "お客様が「気になる物件を送る」と予告（届き次第 募集状況確認＋最大限割引の御見積書を送る業務フローの予告。物件は未受領）",
      evidence: input.customerWillSendEvidence ?? null };
  }

  // 5. スタッフ物件送付後の前向き反応（条件変更が主題・条件フォームは除外）
  if (input.customerAsksMoreListings) signals.push("re:asks_more_listings");
  if (sent > 0 && !isConditionChange && !isForm && !input.customerAsksMoreListings) {
    if (rePositive || brainPositive || brainSaysEstimate) {
      return { ...base, appropriate: true, mode: "declare", trigger: "after_property_sent", severity: "warning", reason: rePositive || brainPositive ? "送付済み物件にお客様が前向き反応" : "brain action=estimate_sheet（送付済み物件あり）", evidence: firstMatch(CUSTOMER_PROPERTY_POSITIVE_RE, msg) ?? bm?.current_property ?? null };
    }
  }
  if (brainSaysEstimate && sent === 0) signals.push("brain:estimate_sheet rejected (未送付・質問なし)");

  // 6. 直前スタッフ約束の復唱のみ（2. で estimatePromised=false のまま到達したケース）
  if (staffPromisedNow && !promiseWithoutProperty) {
    return { ...base, appropriate: true, mode: "echo_only", trigger: "staff_promise_echo", severity: "warning", reason: "直前スタッフが見積約束済み（復唱のみ・再宣言不可）", evidence: firstMatch(STAFF_ESTIMATE_PROMISE_RE, lastStaff) };
  }

  // 7. 該当なし
  const reason = signals.includes("cost_question_no_property")
    ? "物件がまだ無い費用の質問（見積書は物件が届いてから）→ 質問に答え、初期費用を抑える宣言"
    : signals.includes("estimate_promise_no_property")
    ? "物件がまだ無いまま見積書を約束済み（まだ送っていない・見積る物件が無い）→ 見積書の約束を繰り返さず、質問・懸念に答える"
    : isForm
    ? "条件フォーム受信（費用質問なし）→ ピックアップ宣言"
    : isConditionChange
      ? "条件変更依頼が主題（費用質問なし）→ 新条件復唱＋ピックアップ宣言"
      : sent === 0
        ? "物件未送付・費用質問なし → ピックアップ宣言"
        : input.customerAsksMoreListings
          ? "他のお部屋も見たい（実送信 6/6 が引き続きのご紹介・見積書 0/6）→ 引き続きの新着物件のご紹介"
          : "送付済みだが前向き反応・費用質問なし → 短い受付文";
  return { ...base, appropriate: false, mode: "forbid", trigger: "none", severity: isForm || sent === 0 ? "block" : "warning", reason, evidence: null };
}

// ─── 生成側プロンプト注入ノート ──────────────────────────────────────────────
// 旧 estimateGateNote（約900字の禁止列挙・常時注入・staticBlock）を verdict 依存のポジティブ定義に置換。
// 毎リクエスト変わるため dynamicBlock に置く（cache 対象外）。
export function buildEstimateGateNote(v: EstimateContextVerdict | null): string {
  const common =
    "\n\n【💰 見積書の文脈判定（決定論・事実）】\n" +
    "見積書本体（金額内訳・「〜の御見積書となります」「ご査収ください」「同封させて頂きました」等の添付済みカバー文）は AIX【見積書送る】専用。AI返信では絶対に生成しない。家賃・敷金・礼金・仲介手数料の実額もスタッフが履歴で既に伝えた数字の引用以外は断言・推測禁止。分割払い・カード払いの提案はお客様が支払い方法を質問した時のみ。";
  if (!v) {
    return common + "\n→ 判定不能: 見積・御見積・お見積の語を書かず、ピックアップ宣言または受付文で返す。";
  }
  const facts =
    `\n・送付済み物件数: ${v.sentPropertiesCount}件` +
    `\n・お客様の費用質問: ${v.trigger === "customer_cost_question" ? `あり『${v.evidence ?? ""}』` : v.signals.includes("cost_question_no_property") ? "あり（物件はまだ無い＝見積書ではなく質問への回答と初期費用を抑える宣言）" : "なし"}` +
    `\n・お客様の見積依頼: ${v.trigger === "customer_estimate_request" ? `あり『${v.evidence ?? ""}』` : "なし"}` +
    `\n・お客様の特定物件提示（URL/画像/号室）: ${v.trigger === "customer_sent_property" ? `あり『${v.evidence ?? ""}』` : "なし"}` +
    `\n・お客様の物件持込予告（まだ届いていない）: ${v.trigger === "customer_will_send_property" ? `あり『${v.evidence ?? ""}』` : "なし"}` +
    `\n・物件送付後の前向き反応: ${v.trigger === "after_property_sent" ? `あり『${v.evidence ?? ""}』` : "なし"}` +
    `\n・スタッフの見積約束: ${v.trigger === "staff_promise_echo" ? `済み『${v.evidence ?? ""}』` : "未"}`;
  if (v.mode === "declare") {
    return (
      common + facts +
      `\n→ 判定: 【許可】${v.reason}。作成宣言「かしこまりました！！最大限割引させて頂いた御見積書を作成しお送りさせて頂きます！！」を1回だけ書く（2回以上・過去形「お送りしました」・物件名入りカバー文・金額は禁止）。` +
      // 2026-09-23 S2 の実測（こちらの🌟物件カード直後の費用の質問・生成3回）: 3/3 が「初期費用確認させて頂きます／確認出来次第ご連絡」だけで
      //   御見積書に触れなかった。実送信の同場面は 御見積書の宣言 71%（過半数）・「最大限割引」50%・「確認します」だけで終える形 29%。
      //   宣言は必須にしてよい（過半数）。「確認します」は禁止ではなく、御見積書の宣言と両立させる
      (v.trigger === "customer_cost_question" && v.sentPropertiesCount > 0
        ? "こちらが送った物件の費用を聞かれた実送信は **御見積書の宣言 71%・「最大限割引」50%**。「初期費用確認させて頂きます／確認出来次第ご連絡」だけで終える形は 29% しかない → 確認の一文を書く時も「最大限割引させて頂いた御見積書お送りさせて頂きます」の宣言を必ず添える。"
        : "") +
      (v.trigger === "customer_sent_property" ? "物件送付への返信のため「お部屋の募集状況確認させて頂きます」を先に置き、見積作成宣言を続ける（順序固定）。" : "") +
      (v.trigger === "customer_will_send_property"
        ? "お客様はまだ物件を送っていない（予告）。「お送り頂きました物件の募集状況確認させて頂き、最大限割引しました初期費用の御見積書とあわせてご連絡させて頂きます！！」の未来形1文のみ。物件名・金額・「ご査収ください」等の添付前提カバー文は書かない。"
        : "") +
      "\n【見積書作成宣言を使ってよい文脈はこの4つのみ】①物件がある時のお客様の費用・初期費用・総額・いくらの質問 ②お客様が見積を依頼 ③お客様が特定物件（URL・画像・号室）を送付 ④スタッフ送付物件にお客様が前向き反応"
    );
  }
  if (v.mode === "echo_only") {
    return (
      common + facts +
      `\n→ 判定: 【復唱のみ】${v.reason}。「お見積書はお送りさせて頂きますね」等の約束復唱、または「はい😊！！確認しご連絡させて頂きます😊！！」の短い受付文のみ。新規の作成宣言（作成して／作成し／作成いたし）・所要時間の再提示・割引の再約束は禁止（ESTIMATE_REPEAT_PROMISE）。`
    );
  }
  return (
    common + facts +
    `\n→ 判定: 【不許可】${v.reason}。「見積書／御見積／お見積／見積もり／最大限割引した御見積書」の語を一切書かない（TIMING_VOCAB_MISMATCH で ${v.severity}）。` +
    "「初期費用も最大限割引させて頂き〇〇さんのお引越しにかかる費用を出来る限り抑えさせて頂きます」の訴求宣言だけは可。" +
    "\n代わりに: 条件受領→「〇〇周辺全域から〇〇さんご希望の〔条件〕のお部屋を全てピックアップしてお送りさせて頂きます」／短い了承→直前約束の復唱／質問→回答。お客様の今回のメッセージにだけ応答し、過去の費用話題を蒸し返さない。"
  );
}
