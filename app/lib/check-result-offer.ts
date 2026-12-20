// app/lib/check-result-offer.ts — 管理会社・代表に確認／交渉した結果を「返信の欄で打たず AIX【物件確認した】で送る」ための画面の誘い（純関数・画面から import してよい）
//
// 2026-12-11 作業員D（竹内さん「交渉の結果とかはAIXから送る部分なぜAIXで送るようになっていないのか 管理会社確認したから」・KB 207387d6・
//   aix_feature_suggestions 86f45e86・統括役の型0＝judge:aix_not_reply）。
//   30日の watch: 結果をスタッフが返信の欄で送った番が多い。結果の番（スタッフが電話で確かめ終えた時）にブレインは走らないので、AIX の候補が出ない。
//   brain-core に行を足さず、画面だけで2つの誘いを出す（どちらも既定 off・段は client-stages の名簿で画面に揃える）:
//   (a) CHECK_RESULT_AIX_OFFER: お客様が確かめの要る事（入居日・ペット・初期費用の交渉…）を聞き、こちらが「確認させて頂きます」と約束した／
//       AI の下書きがその約束の時、「確かめたらこちら: AIX【物件確認した→〈話題〉】」を入力欄の上に出す（結果をまだ送っていない間だけ）。
//   (b) STAFF_RESULT_TYPED_NUDGE: 返信の欄に結果の文（「管理会社に確認させて頂きましたが…」「交渉させて頂きましたところ…」）を打ち始めたら、
//       「AIX【物件確認した→〈話題〉】で送る」ボタンを出す（打った文は消さない・送る前に気づかせるだけ）。
//   話題→ピッカー: 約束の【必ず】の行と同じ対応（action-ledger の checkPatternForConfirmTopic＝promise-calendar.promiseCheckPatternOf と同じ表）を使い、
//   AIX_PICKERS の check_pattern の選び肢（aix-map の地図の元＝BRAIN_AIX_PICKER_MAP が見せる値）にある物だけを渡す。無い時はピッカー無しで開く。
import { confirmObjectFromCustomerTurn, checkPatternForConfirmTopic, isConfirmPartyObject } from "./action-ledger";
import { AIX_PICKERS } from "./aix-pickers";
import { clientStagedOnFor } from "./client-stages";
import { resultTopicPickOf } from "./check-result-topic"; // 2026-12-12 作業員R2（CHECK_RESULT_PICK_FROM_RESULT）
import { aixPickerMove1219On, vacancyTopicCheckPattern } from "./aix-picker-move-1219";

type Env = Record<string, string | undefined>;
// 2026-12-11 作業員D（竹内さんの決め 12/11: YUMA の会話だけで出して画面で確かめる）: 今の会話 id も渡す＝表の yuma が画面で効く（client-stages.clientStagedOnFor）
export const checkResultAixOfferOn = (env?: Env, conversationId?: string | null) => clientStagedOnFor("CHECK_RESULT_AIX_OFFER", conversationId, env);
export const staffResultTypedNudgeOn = (env?: Env, conversationId?: string | null) => clientStagedOnFor("STAFF_RESULT_TYPED_NUDGE", conversationId, env);
// 2026-12-12 作業員R2（型0 の続き・既定 off）: (b) の話題を「結果の文」から先に読む（check-result-topic.ts）。off は今まで通り（お客様の問いの語彙で読む）
export const checkResultPickFromResultOn = (env?: Env, conversationId?: string | null) => clientStagedOnFor("CHECK_RESULT_PICK_FROM_RESULT", conversationId, env);

/** 確認・交渉を終えた（過去・完了）の言い方。30日の実送信の文で当てた形 */
const RESULT_RES: ReadonlyArray<RegExp> = [
  // 「確認させて頂きましたが」「交渉させていただきましたところ」「確認しましたところ」「確認させいただきましたが」（打ち間違い）
  /(?:確認|交渉|問い?合わせ|相談)(?:を)?(?:させ(?:て)?(?:頂|いただ)き|致し|いたし|し)まし?た(?:が|ところ|ら|結果|ので|、|！|!|。)/,
  // 「確認させていただき、1階のお部屋との事です」「交渉させて頂き¥13,000円の割引の許可が」（次第・ご連絡の約束は下で外す）
  /(?:確認|交渉)(?:を)?させ(?:て)?(?:頂|いただ)き(?!ます|たく|たい|次第)[、,¥￥0-9０-９ぁ-んァ-ヶ一-龠]/,
  // 「床色の確認が出来ましたので」「確認が取れました」
  /確認(?:が|の)?(?:取れ|でき|出来)ました/,
];
/** 約束・途中・お客様へのお願い（結果ではない） */
const NOT_RESULT_RE = /次第|させて(?:頂|いただ)きます|(?:致|いた)します|しております|ご確認(?:ください|下さい|頂|いただ|の程)|本人確認|在籍確認|ご連絡させて(?:頂|いただ)きます(?!が)/;
/** 物件ピックアップ（エリア・家賃で探した結果）の文は 物件確認した ではない */
const SEARCH_RESULT_RE = /エリア|周辺全域|ピックアップ|オススメ|おすすめ|募集中のお部屋(?:こちら|を)/;

/** 1文ずつ見て、結果を述べた文があれば true（約束・途中・お願い・探した結果の文は数えない） */
export function looksLikeCheckResultText(text: string | null | undefined): boolean {
  return checkResultSentences(text).length > 0;
}
/** 結果を述べた文だけ（話題はまずこの文から読む＝挨拶や前置きの別の話題を拾わない） */
export function checkResultSentences(text: string | null | undefined): string[] {
  const t = String(text ?? "").normalize("NFKC");
  if (!t.trim()) return [];
  const sentences = t.split(/\n|(?<=[。！!？?])(?![。！!？?])/).map((x) => x.trim()).filter(Boolean);
  return sentences.filter((s) => RESULT_RES.some((re) => re.test(s)) && !NOT_RESULT_RE.test(s) && !SEARCH_RESULT_RE.test(s));
}

/** 確認の約束の文（「確認させて頂きます」「確認出来次第ご連絡」）。結果の文は除く */
const PROMISE_RE = /(?:確認|交渉|お調べ|問い合わせ)(?:を)?(?:させて(?:頂|いただ)き|いたし|致し)ます|(?:確認|交渉)(?:が)?(?:出来|でき|取れ)次第|分かり次第/;
export function looksLikeCheckPromiseText(text: string | null | undefined): boolean {
  const t = String(text ?? "").normalize("NFKC");
  return PROMISE_RE.test(t) && !looksLikeCheckResultText(t);
}

const CHECK_PATTERN_VALUES: ReadonlySet<string> = new Set(
  (AIX_PICKERS.property_check_result?.pickers ?? []).find((p) => p.key === "check_pattern")?.options?.map((o) => o.value) ?? [],
);
/** 募集状況・空室・番手は 物件確認した の中の「管理会社に募集状況を聞いた」へ（checkPatternForConfirmTopic は null を返す話題） */
// 2026-12-19 作業員W1（竹内さんの決め 8ede0717・AIX_PICKER_MOVE_1219 既定 off）: on は 募集状況・空室 で 管理会社に確認した→募集状況 を開かない（ピッカー無し＝物件あった／なかった をスタッフが選ぶ）
const vacancyTopicPattern = (topic: string): string | null => topic === "番手" ? "mgmt_application_status" : (topic === "募集状況" || topic === "空室") ? vacancyTopicCheckPattern(aixPickerMove1219On()) : null;

/** 画面の aixInitCheckPattern（page.tsx の useState の型）が受け取れる値。ここに無い値は渡さない（ピッカー無しで開く） */
// 2026-12-12 作業員R2: "unavailable"（物件なかった）を足した（AixModal の checkPattern は元から受け取れる・画面の useState の型にも足した）
export const PAGE_INIT_CHECK_PATTERNS: ReadonlySet<string> = new Set([
  "available", "unavailable", "interior_photo", "vacate_date", "mgmt_move_in", "mgmt_initial_cost", "mgmt_proxy", "mgmt_two_person", "mgmt_occupant", "mgmt_room_hold", "mgmt_floor_color",
  "mgmt_lifeline", "mgmt_guarantor", "mgmt_company", "mgmt_parking", "mgmt_pet", "mgmt_equipment", "mgmt_availability", "nearby_parking", "owner_other", "mgmt_screening",
  "mgmt_application_status", "mgmt_contract_terms", "mgmt_rent_negotiation", "mgmt_surroundings", "room_vacancies", "sent_equipment",
]);
/** 結果の文にだけ出る話題（約束の【必ず】の表に無い・AIX_NEW_PICKERS_1020 が off でも読む）。30日の手打ちの結果で話題が読めなかった形 */
const RESULT_TOPIC_EXTRA: ReadonlyArray<{ re: RegExp; topic: string; cp: string }> = [
  { re: /床(?:色|の色|材)|カラーバリエーション/, topic: "床の色", cp: "mgmt_floor_color" },
  { re: /家賃(?:の)?(?:減額|値下げ|交渉)/, topic: "家賃の交渉", cp: "mgmt_rent_negotiation" },
  { re: /礼金(?:の)?減額|割引/, topic: "初期費用", cp: "mgmt_initial_cost" },
];

export type CheckResultPick = { topic: string; checkPattern: string | null };
/** 話題（入居時期・ペット・家賃の交渉…）→ AIX【物件確認した】のピッカー（AIX_PICKERS に無い値・画面が受け取れない値は null）。話題が読めなければ null */
export function checkResultPickOf(texts: ReadonlyArray<string | null | undefined>): CheckResultPick | null {
  for (const raw of texts) {
    const t = String(raw ?? "").trim();
    if (!t) continue;
    const extra = RESULT_TOPIC_EXTRA.find((x) => x.re.test(t));
    // confirmObjectFromCustomerTurn は質問の形を要るので、スタッフの文には末尾に「？」を足して同じ語彙で読む（約束の【必ず】の行と同じ表）
    const o = confirmObjectFromCustomerTurn(/[？?]/.test(t) ? t : `${t}？`);
    const main = o && !isConfirmPartyObject(o.object) ? { topic: o.object, cp: checkPatternForConfirmTopic(o.object) ?? vacancyTopicPattern(o.object) } : null;
    // 要件の表で読めない・募集状況だけの時は、結果の文の話題（床の色・家賃の交渉）を先に
    const pick = extra && (!main?.cp || main.cp === "mgmt_availability") ? { topic: extra.topic, cp: extra.cp } : main;
    if (!pick) continue;
    const ok = !!pick.cp && CHECK_PATTERN_VALUES.has(pick.cp) && PAGE_INIT_CHECK_PATTERNS.has(pick.cp);
    return { topic: pick.topic, checkPattern: ok ? pick.cp : null };
  }
  return null;
}

export type OfferMsg = { sender: string; text?: string | null; rawCreatedAt?: string | null };
export type CheckResultOffer = { kind: "offer" | "nudge"; topic: string | null; checkPattern: string | null; reason: "promise_sent" | "promise_draft" | "typed_result" };

/** 最後のお客様の連投（古い順の msgs）と、その後のスタッフの通 */
function lastCustomerBlock(msgs: ReadonlyArray<OfferMsg>): { customer: string[]; staffAfter: string[]; at: string | null } {
  let i = msgs.length - 1;
  const staffAfter: string[] = [];
  while (i >= 0 && msgs[i].sender !== "customer") { staffAfter.unshift(String(msgs[i].text ?? "")); i--; }
  const customer: string[] = [];
  let at: string | null = null;
  for (; i >= 0 && msgs[i].sender === "customer"; i--) { customer.unshift(String(msgs[i].text ?? "")); at = msgs[i].rawCreatedAt ?? at; }
  return { customer, staffAfter, at };
}

/** 約束から結果までを待つ長さ（これより古い約束には出さない） */
export const OFFER_MAX_AGE_MS = 3 * 86_400_000;

/**
 * (a) 確認の約束が開いている間の誘い。
 *   条件: 最後のお客様の連投に確かめの話題がある ＋ その後にこちらが確認の約束を送った（promise_sent）か、入力欄の AI の下書きが確認の約束（promise_draft）
 *        ＋ その後に結果の文をまだ送っていない ＋ お客様の連投から3日以内。
 */
export function checkResultOfferOf(msgs: ReadonlyArray<OfferMsg>, draft: { text: string; isAi: boolean } | null, nowMs: number = Date.now()): CheckResultOffer | null {
  const b = lastCustomerBlock(msgs);
  if (!b.customer.length) return null;
  if (b.at && nowMs - Date.parse(b.at) > OFFER_MAX_AGE_MS) return null;
  if (b.staffAfter.some((t) => looksLikeCheckResultText(t))) return null;
  const promiseSent = b.staffAfter.some((t) => looksLikeCheckPromiseText(t));
  const promiseDraft = !!draft?.isAi && looksLikeCheckPromiseText(draft.text);
  if (!promiseSent && !promiseDraft) return null;
  // 「募集状況を確認し、最大限割引させて頂いた初期費用の御見積書をお送り」の約束は AIX【見積書送る】の道（物件確認した→初期費用の交渉ではない・KB の決まり）
  if ([...b.staffAfter, promiseDraft ? draft!.text : ""].some((t) => /見積書/.test(t))) return null;
  const pick = checkResultPickOf([b.customer.join("\n"), ...b.staffAfter.slice().reverse()]);
  if (!pick) return null;
  return { kind: "offer", topic: pick.topic, checkPattern: pick.checkPattern, reason: promiseSent ? "promise_sent" : "promise_draft" };
}

/** (b) 返信の欄に打った文が結果の時の誘い（話題は結果の文→打った文の全体→お客様の連投の順で読む・読めなくても出す＝ピッカー無しで開く） */
export function staffResultTypedNudgeOf(msgs: ReadonlyArray<OfferMsg>, typed: string, isAi: boolean, opts?: { fromResult?: boolean }): CheckResultOffer | null {
  if (isAi || !looksLikeCheckResultText(typed)) return null;
  // 2026-12-12 作業員R2（CHECK_RESULT_PICK_FROM_RESULT・既定 off）: 結果の文→打った文の全体の順に、結果の話題で読む（読めない時だけ今まで通り）
  //   結果の文に項目の語が無い（「どちらもご契約時に必須のもの」）時は、お客様の連投を同じ結果の表で読む（「鍵交換と消毒はぬけないですか」＝初期費用の交渉）
  const b = lastCustomerBlock(msgs);
  const fromResult = opts?.fromResult ? (resultPickOfTyped(typed) ?? resultPickOfTyped(b.customer.join("\n"))) : null;
  if (fromResult) return { kind: "nudge", topic: fromResult.topic, checkPattern: fromResult.checkPattern, reason: "typed_result" };
  const pick = checkResultPickOf([checkResultSentences(typed).join("\n"), typed, b.customer.join("\n")]);
  return { kind: "nudge", topic: pick?.topic ?? null, checkPattern: pick?.checkPattern ?? null, reason: "typed_result" };
}

/** 打った結果の文から話題とピッカーを読む（画面が受け取れない値・AIX_PICKERS に無い値は null＝ピッカー無しで開く）。話題が読めなければ null */
export function resultPickOfTyped(typed: string): CheckResultPick | null {
  const p = resultTopicPickOf(checkResultSentences(typed).join("\n")) ?? resultTopicPickOf(typed);
  // 読めた話題が「募集状況」だけでピッカーが決まらない時は話題なしと同じ（呼び出し側の次の読みへ）
  if (p && !p.checkPattern) return null;
  if (!p) return null;
  const ok = !!p.checkPattern && CHECK_PATTERN_VALUES.has(p.checkPattern) && PAGE_INIT_CHECK_PATTERNS.has(p.checkPattern);
  return { topic: p.topic, checkPattern: ok ? p.checkPattern : null };
}

/** 画面の文言の話題（ピッカーの名前） */
export function checkResultOfferLabel(o: CheckResultOffer): string {
  const opt = (AIX_PICKERS.property_check_result?.pickers ?? []).find((p) => p.key === "check_pattern")?.options?.find((x) => x.value === o.checkPattern);
  return opt ? `物件確認した→${opt.label}` : "物件確認した";
}
