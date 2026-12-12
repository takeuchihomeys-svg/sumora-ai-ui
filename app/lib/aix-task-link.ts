import { checkPatternForConfirmTopic, customerAskedConfirmTopic, linkPromisePickerEnabled } from "./action-ledger";

/**
 * 2026-10-21 つなぎ⑤（設計知見 81f0727b「新着とピックアップは別の約束」）: 新着の約束（出し切った後に探し続ける）の続きは AIX【物件オススメ】（新着・1件）を先に、
 *   物件ピックアップした（新着まとめ）を2つ目に。実測（150日・約束の後に最初に送った物件の AIX）は 新着の約束 → 物件オススメ 64・物件ピックアップ 64 の五分＝
 *   2026-10-22 から既定 on（止める LINK_PROMISE_NEW_ARRIVAL_REC=off・LINK_PROMISE_PICKER が on の時だけ）
 */
export function linkPromiseNewArrivalRecEnabled(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean {
  return linkPromisePickerEnabled(env) && (env.LINK_PROMISE_NEW_ARRIVAL_REC ?? "").trim().toLowerCase() !== "off";
}
/**
 * 2026-10-22 竹内さんの答え「新着の約束はブレインが状況で選ぶ（1件ならオススメ・複数ならピックアップ）」:
 *   新着の約束を果たす番で、ブレイン（LLM）自身が物件の AIX（物件ピックアップした／物件オススメ）を選んでいればそれを先に・もう片方を2つ目に。
 *   ブレインが物件の AIX を選んでいない時は null（約束の規則の並び＝物件オススメが先のまま）。切替 LINK_PROMISE_NEW_ARRIVAL_REC の中だけで使う
 */
export function newArrivalPickByBrain(promise: { action: string; alt?: string | null }, llmAix: string | null | undefined): { action: string; alt: string } | null {
  const isProp = (a: string | null | undefined): a is string => a === "property_send" || a === "property_recommendation";
  if (!isProp(promise.action) || !isProp(promise.alt ?? null) || !isProp(llmAix)) return null;
  return { action: llmAix, alt: llmAix === "property_send" ? "property_recommendation" : "property_send" };
}
/** ブレインの材料の1行（新着の約束が残っている時だけ・切替の中だけ） */
export const NEW_ARRIVAL_PROMISE_MATERIAL_LINE = "【新着の約束（材料）】まだ果たしていない約束は「新着が出次第お送り」（ピックアップの約束とは別）。果たす番は、届ける新着が1件なら AIX【物件オススメ】・複数なら AIX【物件ピックアップした】を状況で選ぶ（竹内さんの決定）";
import { OWN_APPLICATION_PROGRESS_RE } from "./aix-new-pickers";
import { pickupAfterCheckResult } from "./aix-catalog-boundary-notes"; // 2026-12-12 作業員R1（#688 根本③・PROMISE_STALE_CHECK_SKIP 既定 off）
import { stagedOnGlobal } from "./staged-global";
/** 結果を返した後の古い確認・見積の約束を、探す約束より先にしないか（段の表で読む・既定 off） */
export function promiseStaleCheckSkipOn(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean {
  return stagedOnGlobal("PROMISE_STALE_CHECK_SKIP", env);
}
// app/lib/aix-task-link.ts
// AIX の送信と「やること（line_tasks）」・物件出しの完了（✅）の対応表（2026-09-12 竹内方針）。
//   「AIX 物件オススメ・物件ピックアップで送ったときに物件出し完了となる。ここちゃんとリンクさせる」
//   旧: AIX を何か1つ送ると、その会話の未完了タスクを種類を問わず全部完了にしていた
//       （名無しの権兵衛さんに「内覧へ！」を送っただけで「✅【物件出し 完了】」が売上番長グループに流れた）。
//   物件出しの完了・一覧の✅・物件出し顧客の送付記録は、すべてこの表だけを見る。依存なし（画面・API どちらからも使える）。

/** 物件を届けた AIX（物件出しの完了になる AIX） */
export const PROPERTY_DELIVERY_AIX: readonly string[] = ["property_send", "property_recommendation"];

export function isPropertyDeliveryAix(aixType: string | null | undefined): boolean {
  return !!aixType && PROPERTY_DELIVERY_AIX.includes(aixType);
}

/**
 * その AIX を送った時に完了にする「やること」の種類。
 *   物件出し（property_send）  ← 物件ピックアップした／物件オススメ
 *   物件確認（property_check） ← 物件確認した（結果の報告。確認します＝管理会社への依頼では完了しない）
 *   見積書対応（estimate_sheet）← 見積書送る
 *   それ以外の AIX（内覧へ！・待ち合わせ・申込へ！ 等）は、どのやることも完了にしない
 */
export function taskTypesCompletedByAix(aixType: string | null | undefined): string[] {
  if (isPropertyDeliveryAix(aixType)) return ["property_send"];
  if (aixType === "property_check_result") return ["property_check"];
  if (aixType === "estimate_sheet") return ["estimate_sheet"];
  return [];
}

/**
 * スタッフの未履行の宣言 → それを履行する AIX（ブレインの AIX 判断基準・2026-09-12 竹内）。
 *   「見積書送る宣言したら AIX 見積書送る をセットする。これも AIX でセットした状態。LINE グループにアナウンスするまでがセット」
 *   会話の最後がスタッフの宣言（まだ履行していない）の時だけ:
 *     見積書の宣言（estimate_declared）            → estimate_sheet（見積書送る）
 *     今ピックアップする宣言（pickup_declared）      → property_send（物件ピックアップした）
 *     募集状況等の確認の宣言（confirmation_promised）→ property_check_result（物件確認した）
 *       ※お客様から物件確認の依頼があった時だけ（opts.customerRequestedCheck。「物件確認したもお客さんから依頼があった場合」）。
 *         2026-09-12 竹内（Sさん事例）: 物件の画像8枚＋「空いているか確認お願いしたいです」→ スタッフ「お送り頂きました物件、募集状況確認させて頂きます😊！！
 *         確認出来次第ご連絡させて頂きます！！」→ 旧: AIX が何もセットされなかった（約束の種類が見積書・ピックアップだけだった）。
 *         初期費用の割引・交渉の確認は物件確認ではないので対象外
 *   「新着が出次第お送り」のような条件付き（次第）の宣言は、いつ届けるか決まっていないので対象外（毎回の締めに AIX が付くのを防ぐ）。
 *   （確認の「確認出来次第ご連絡」は届ける中身＝確認結果が決まっているので対象）
 *   宣言の判定は action-ledger（classifyStaffTextForLedger・buildActionLedger）と同じ結果を使う。
 */
/** 募集状況（空室）を確認する宣言（未来形）。「確認させて頂きました」「募集ございませんでした」等の報告は含めない */
const VACANCY_CHECK_DECL_RE = /(?:募集状況|空室状況|空き状況|空室|空き)[^\n。！!]{0,20}確認(?:させて(?:頂|いただ)きます|いたします|致します|して(?:参|まい)ります)/;

/**
 * 申込の進捗の確認（番手・お部屋止め・お申込完了・審査の進捗）。AIX【物件確認した（募集状況）】ではない。
 * 2026-09-16 竹内（カイナ事例）「何故か物件確認したが間違ってアナウンスされる」:
 *   AIX【申込確定】の本文「無事一番手でお部屋止め完了確認出来次第ご連絡させて頂きます！！」（12:06）が
 *   confirmation_promised（object=番手）として記録され、12:07 のブレインが decision_source=promise:check で
 *   property_check_result をセット → 売上番長グループに「AIX【物件確認した（募集状況）】」と誤アナウンスされた。
 *   実データ（120日）: この型の13件すべて、その後スタッフが送るのは手打ちの報告
 *   （「無事一番手にてお申込み完了しております！！審査の進捗あり次第ご連絡させていただきます」）で、
 *   AIX【物件確認した】は1件も使われていない。約束としては本物（カレンダーには残す）が、押すべき AIX は無い
 */
const APPLY_PROGRESS_CHECK_RE = /番手|お?部屋止め|お?申込(?:み)?(?:が)?完了|審査[^\n]{0,8}(?:進捗|結果|状況|通過)/;

export function resolveStaffPromiseAix(
  facts: {
    lastStaffEntry: { kind: string; status: string; evidence?: string | null; detail?: { object?: string | null; watch?: boolean; pickupKind?: "new_arrival" | "pickup"; objectFrom?: "staff" | "customer" } } | null;
    /** 直前スタッフ発言が AIX の時、その本文に書き足した未履行の約束（2026-09-15 ゆうこ事例: 初期費用について＋「ピックアップさせて頂きます」） */
    lastStaffAixTextPromise?: { kind: string; status: string; evidence?: string | null; detail?: { object?: string | null; watch?: boolean; pickupKind?: "new_arrival" | "pickup"; objectFrom?: "staff" | "customer" } } | null;
    estimatePromisedUnfulfilled: boolean;
    pickupPromisedUnfulfilled: boolean;
    confirmationPromisedUnfulfilled?: boolean;
  },
  messages: ReadonlyArray<{ sender: string; text?: string | null }>,
  opts: {
    customerRequestedCheck?: boolean;
    /** 宣言より前の顧客の連投が「これから自分で物件を送る予告」（CUST_WILL_SEND_SELF_PRED・URL/画像なし）。
     *  2026-09-12 竹内（あや事例）: 物件はまだ届いていないので、見積書・物件確認の宣言があっても AIX はまだ無い（届いてからブレインが判断） */
    customerWillSend?: boolean;
    /** 宣言の後にお客様が了承だけを返した（「お願いします！」「ありがとうございます」）。
     *  2026-09-12 竹内（YUYA 事例）: 確認の宣言 → お客様「お願いします！」→ ブレインが 確認します（acknowledge_check）に戻していた。
     *  実績（150日）: 確認の宣言＋お客様の了承の後に押された AIX 35件中 物件確認した 26件（74%）・確認します 0件 → 宣言の AIX を保つ */
    customerAckAfter?: boolean;
    /** 見積る物件があるか（こちらの送付・お客様の URL/画像/「ここの」/見積の語）。false の時は見積書の宣言でも 見積書送る をセットしない（ゆうこ事例）。未指定は従来どおり */
    propertyInPlay?: boolean;
    /** 条件付きの新着の約束（新着で募集に出次第）の後に、新しい候補（約束・最後の送付より後に作ったピックアップ）が実際にあるか（2026-10-22・81f0727b） */
    newArrivalReady?: boolean;
  } = {},
): { action: "estimate_sheet" | "property_send" | "property_recommendation" | "property_check_result"; kind: "estimate" | "pickup" | "check"; alt?: "property_recommendation" | "property_send"; checkPattern?: string } | null {
  const nonMedia = messages.filter((m) => {
    const t = (m.text ?? "").trim();
    return t && !/^\[(?:画像|動画|スタンプ|ファイル)\]/.test(t);
  });
  const lastAny = nonMedia[nonMedia.length - 1];
  if (!lastAny) return null;
  const last = [...nonMedia].reverse().find((m) => m.sender === "staff");
  if (!last) return null;
  // 直前が AIX（済み）で、その本文に約束を書き足していれば、その約束を直前の宣言として扱う
  const e = facts.lastStaffEntry?.status === "promised" ? facts.lastStaffEntry : (facts.lastStaffAixTextPromise ?? facts.lastStaffEntry);
  if (!e || e.status !== "promised") return null;
  // 2026-10-06 竹内（R 事例）: 確認の約束の後にお客様が同じ要件をお願いしただけ（「見積もりありがとうございます。エアコンの件よろしくお願いします！」）は
  //   お礼・了承と同じ扱い（新しい質問ではない）。旧はお礼だけの判定（isAckOnly）から外れて約束の AIX が立たず、物件ピックアップになっていた
  const lastIdx = messages.lastIndexOf(last);
  const afterText = messages.slice(lastIdx + 1).filter((m) => m.sender === "customer").map((m) => m.text ?? "").join("\n");
  const reRequest = e.kind === "confirmation_promised" && !!afterText.trim() && !/[？?]/.test(afterText)
    && /よろしく|宜しく|お願い|ありがと/.test(afterText) && customerAskedConfirmTopic(messages.slice(lastIdx), 0, e.detail?.object);
  if (lastAny.sender !== "staff" && !opts.customerAckAfter && !reRequest) return null;
  // 物件が届く前の「お送り頂き次第…御見積書」は、届いてからの約束（見積るものがまだ無い）
  if (opts.customerWillSend && (e.kind === "estimate_declared" || e.kind === "confirmation_promised")) return null;
  // 2026-09-12 竹内（find-brain-gaps G4）: 「お送り頂きました物件の募集状況確認させて頂きます😊！！確認出来次第、最大限割引させていただいた初期費用の
  //   お見積書お送りさせて頂きます」のような確認＋見積書の宣言は、台帳では見積書の宣言になるが、スタッフが先に押すのは物件確認した
  //   （150日の実績: 最初に押された AIX 48件中 物件確認した 34件（71%）・見積書送る 11件。確認の後に見積書が続いたのは 34件中 11件）。
  //   見積書は確認の結果（空いていたか）とお客様の反応を見てから（固定連鎖にしない）。お客様から物件確認の依頼があった時だけ
  if (e.kind === "estimate_declared" && facts.estimatePromisedUnfulfilled && opts.customerRequestedCheck
    && VACANCY_CHECK_DECL_RE.test(last.text ?? "")) return { action: "property_check_result", kind: "check" };
  // 2026-09-14 竹内（ゆうこ事例）「見積書は物件が送られた時や物件の画像が送られた時等や見積依頼があった時」:
  //   物件が1件も無い時の見積書の約束（物件0件の最初の返信に入った約束）では 見積書送る をセットしない（見積る物件が無い）
  //   物件の有無は呼び出し側（brain-core）が cost-question-scope で判定して渡す（このファイルは画面からも読むので依存を持たない）
  if (e.kind === "estimate_declared" && facts.estimatePromisedUnfulfilled && opts.propertyInPlay === false) return null;
  if (e.kind === "estimate_declared" && facts.estimatePromisedUnfulfilled) return { action: "estimate_sheet", kind: "estimate" };
  // 2026-09-17 竹内（慶次事例）「物件募集見つかったら送る形なので、物件ピックアップ（複数）と物件オススメ（1件）がセットされる形となる」:
  //   「〇〇さんにオススメできるお部屋（の募集）を随時確認し、出次第お送りします」は「次第」が入るが、
  //   果たす手は決まっている（物件を送る）ので対象にする。どちらで送るかはスタッフが決める＝2つ目に物件オススメを並べる。
  //   実データ（365日・この型8件）: その後スタッフが送るのは物件資料（[画像]）4件・ピックアップ宣言1件で、確認結果の報告は0件
  // 3巡目（10/07・竹内さん「５それで大丈夫」＝約束が複数残る時は確認・見積を先に果たす・AIX の判断のずれ O2/R2）:
  //   こちらの最後の約束がピックアップでも、まだ果たしていない見積書（見積る物件がある）・確認の約束が残っていれば、そちらの AIX を先に。
  //   スタッフは確認・見積を先に果たしていた（ブレインはピックアップ）。戻す: PROMISE_ORDER_CHECK_FIRST=off
  // 2026-12-12 作業員R1（#688 根本③・統括役の決め・PROMISE_STALE_CHECK_SKIP 既定 off）: 確認（＋見積）の約束を 物件確認した の結果の文で返した後に
  //   「ピックアップしてお送り」と約束した番は、古い確認・見積の約束を先にしない（もう果たした・物件なかったなら見積る物件が無い）＝下の探す約束の AIX へ。
  //   30日の本番: dbe2cf9c 11/28・af1911b6 12/08・fff5b6a3 12/09 で promise:estimate／check が立ち、スタッフは 物件ピックアップした。竹内さん 10/20（KB 29807264）。
  //   結果をまだ返していない（3783f340: 確認と探すを同時に約束）は当たらない＝物件確認した が先のまま
  const staleCheckSkip = e.kind === "pickup_declared" && promiseStaleCheckSkipOn()
    && pickupAfterCheckResult(messages.filter((m) => m.sender !== "customer").map((m) => m.text ?? ""));
  if (!staleCheckSkip && e.kind === "pickup_declared" && facts.pickupPromisedUnfulfilled && (typeof process === "undefined" || (process.env?.PROMISE_ORDER_CHECK_FIRST ?? "").toLowerCase() !== "off")) {
    if (facts.estimatePromisedUnfulfilled && opts.propertyInPlay !== false && !opts.customerWillSend) return { action: "estimate_sheet", kind: "estimate" };
    if (facts.confirmationPromisedUnfulfilled && (opts.customerRequestedCheck || opts.customerAckAfter)) return { action: "property_check_result", kind: "check" };
  }
  // 2026-10-22 レビュー（設計知見 81f0727b「新着は出し切った後の継続＝新着が出た時に AIX【物件オススメ】」）:
  //   随時確認の約束（watch・9/17 慶次事例で前から AIX を立てていた）は並びだけ オススメ先に。
  //   「新着で良いお部屋が出次第お送りします」（条件付き）は新着が実際に出た時（newArrivalReady）だけ。締めの直後に AIX を付けない（下の「次第」の線と同じ）
  if (e.kind === "pickup_declared" && facts.pickupPromisedUnfulfilled && linkPromiseNewArrivalRecEnabled()
    && (e.detail?.watch === true || (e.detail?.pickupKind === "new_arrival" && opts.newArrivalReady === true))) {
    return { action: "property_recommendation", kind: "pickup", alt: "property_send" };
  }
  if (e.kind === "pickup_declared" && facts.pickupPromisedUnfulfilled && e.detail?.watch === true) {
    return { action: "property_send", kind: "pickup", alt: "property_recommendation" };
  }
  if (e.kind === "pickup_declared" && facts.pickupPromisedUnfulfilled && !/次第/.test(e.evidence ?? "")) return { action: "property_send", kind: "pickup" };
  // 2026-10-06 ⑫ 竹内（チンシャン事例）「これ確認したら連絡なので、AIXの確認したがセットされた状態にする…AIXの物件確認したではなくて、
  //   確認したの管理会社に確認したの部分からスタッフが確認して送る」: お客様が条件・設備（畳を新品に・ペット・駐車場・入居時期…）を聞き、
  //   こちらが「確認出来次第ご連絡させて頂きます」と約束した → 確認した（条件・交渉）→ 管理会社に確認した→〈要件〉。
  //   要件はスタッフの約束の文か、無ければお客様の直前の質問（action-ledger.fillConfirmObjectFromCustomer）。
  //   旧は「物件確認の依頼（募集状況）」の時だけ約束の AIX を立てていて、お客様のお礼の番は2段の約束の返信（「気になる点等…」）になっていた
  if (e.kind === "confirmation_promised" && facts.confirmationPromisedUnfulfilled) {
    const cp = checkPatternForConfirmTopic(e.detail?.object);
    // 2026-10-06 竹内さん（質問3「セットする」）: スタッフが自分の文に要件を書いた約束（「ペット可否確認させて頂きます」180日で150件）も同じ。
    //   初期費用の確認でも、同じ文が御見積書を約束していれば（見積書送るの流れ）ここでは立てない（見積書の約束は上の estimate の規則）
    const estimateFlow = cp === "mgmt_initial_cost" && /見積/.test(last.text ?? "");
    //   スタッフが自分から言っただけ（お客様の依頼もお礼・了承も無い）の番では立てない（物件確認はお客様の依頼があった時だけ・9/12 の決まり）
    // 2026-10-06 竹内（R 事例）: お客様がその要件を頼んだ（約束の前の質問・約束の後の「エアコンの件よろしくお願いします」）も依頼に数える
    const asked = e.detail?.objectFrom === "customer" || !!opts.customerRequestedCheck || !!opts.customerAckAfter
      || customerAskedConfirmTopic(messages, messages.lastIndexOf(last), e.detail?.object);
    // 2026-10-20 竹内さん（P1 ec545624）: ほかの方の申込状況（何人待ち・1番手の方の審査の状況）の約束は 管理会社に確認した→申込状況について。
    //   ご本人の申込の進捗（完了・受理・お部屋止め・申込み番手）は今まで通り AIX なし
    const queueStatus = cp === "mgmt_application_status" && !OWN_APPLICATION_PROGRESS_RE.test(last.text ?? "");
    if (cp && asked && !estimateFlow && (queueStatus || !APPLY_PROGRESS_CHECK_RE.test(last.text ?? ""))) return { action: "property_check_result", kind: "check", checkPattern: cp };
  }
  if (e.kind === "confirmation_promised" && facts.confirmationPromisedUnfulfilled && opts.customerRequestedCheck
    && !/割引|交渉/.test(e.detail?.object ?? "")
    // 申込の進捗（番手・お部屋止め・お申込完了・審査）の確認は 物件確認した ではない（カイナ事例の誤アナウンス）
    && !APPLY_PROGRESS_CHECK_RE.test(e.detail?.object ?? "")
    && !APPLY_PROGRESS_CHECK_RE.test(last.text ?? "")) return { action: "property_check_result", kind: "check" };
  return null;
}
