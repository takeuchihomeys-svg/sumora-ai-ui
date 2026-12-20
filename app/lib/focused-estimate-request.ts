// app/lib/focused-estimate-request.ts
// 気に入ったお部屋が決まっていて、お客様が見積もりを頼んだ → AIX【見積書送る】（estimate_sheet）。
//
// 2026-09-27 竹内（YUMA の返信テスト）: こちらが送ったエステムコート大阪WEST に「いいですね」→「見積もりお願いできますか」。
//   ブレインは AIX【物件確認した】（募集状況を確認して報告）を選んだ。竹内さん「この場面は見積書を正解にする」。
//   （お客様の気に入った物件は、送って頂いたら最大限割引した初期費用の御見積書＝feedback_customer_property_estimate_flow）
//
// 決まり（四者同名: この関数 resolveFocusedEstimateRequest ／ brain-core の decision_source 'signal:focused_estimate_request' ／
//   プロンプトの【主のお部屋への見積もりの依頼】／監査 scripts/audit-focused-estimate-request.ts）:
//   ① 主のお部屋（customer-state の focus）がある・終了していない・**こちらが送ったお部屋**（sentByUs）
//   ② お客様の今回の連投（未返信）が見積もりの依頼（見積もりお願い・見積もり欲しい・初期費用いくら・費用出して 等）
//   ③ 同じ連投に新しい探す条件・別のお部屋の依頼が無い（条件の見直しが主題 → 物件ピックアップ）
//   ④ 同じ連投で空き・募集状況も聞いていない（下の「空きも聞いている時」）
//
// 入れないもの（今まで通り）:
//   - 物件が決まっていない見積もりの依頼（feedback_estimate_needs_property）: ① が無ければ何もしない（AIX なし／「初期費用を抑える」一文は従来の規則）
//   - お客様が持ち込んだお部屋（URL・画像・他社で見つけた）: こちらはまだ空きを知らない → 募集状況の確認＋御見積書（物件確認した＋同封・従来通り）
//   - 空き・募集状況も同じ連投で聞いている時: AIX【見積書送る】は見積書のカバー文だけで募集状況を報告しない。
//     AIX【物件確認した】は御見積書の同封ができる（aix/action の「御見積書同封させて頂きました」）ので、両方に1通で答えられるのは物件確認した。
//     → ブレインの判断に任せる（この決まりでは上書きしない）
//
// 実送信での線（scripts/audit-focused-estimate-request.ts・2026-09-27・直近180日・グループと YUMA を除く）は memory/dept_line_reply.md と設計知見に記録。

import { FORM_LABEL_RE, isConditionFormMessage } from "./line-reply-prompts";
import { stagedOn, STAGE_OFF } from "./switch-stage";

/**
 * 見積もりの依頼。見積の依頼形（CUSTOMER_ESTIMATE_REQUEST_RE と同じ形から「ありがとう」「合わせて」を外した物）＋
 * 初期費用の金額を出してほしい形（「初期費用いくらですか」「費用出してもらえますか」「総額教えてください」）。
 * 共有の CUSTOMER_ESTIMATE_REQUEST_RE は見積書の受領（「見積もり書ありがとうございます」）も拾う（返信側の解禁の用途）ため、
 * ここでは使わない（監査で b87d85db・f2967621 の見積書へのお礼が依頼に数えられた）。
 * 2026-09-27 竹内「初期費用しりたいはAIXの初期費用おくるから見積書おくってる」: ひらがなの「しりたい」も依頼に数える（ad97cd40「こちら初期費用しりたいです！」）
 * 費用の中身の質問（「家賃だけで住めますか」＝cost_breakdown）・値引きの相談・安さへの不審（cost_explain）は含めない
 */
export const FOCUSED_ESTIMATE_ASK_RE =
  /(?:御|お)?見積(?:書|り|もり)?(?:を|も|が|は|の|だけ|の方)?[^\n。]{0,8}(?:お願い|欲しい|ほしい|ください|下さい|頂け|いただけ|出して|だして|送って|作って|貰え|もらえ|(?:いただき|頂き|もらい|貰い)たい|可能|できます|出来ます|ですか|見たい|みたい|欲しく|ほしく|依頼)|(?:初期費用|費用|総額)(?![】：:]|の限度|の上限|\s*[⇒→])(?:は|が|って|の|も|とか|面|等)?[^\n。]{0,8}(?:いくら|どのくらい|どれくらい|どれ位|教えて|知りたい|しりたい|出して|だして|出せ|見せて|計算)/;

/**
 * 2026-12-09 作業員L2（台帳 #291 の ab7ea742 の型・統括役の頼み）: 送ったお部屋に「金額を聞く」→ 竹内さんは AIX【見積書送る】なのに、
 *   上の FOCUSED_ESTIMATE_ASK_RE が依頼と読まず決まりが効かなかった番（line_watch_turns 90日・主のお部屋＝こちらが送った物 の4番）:
 *     ab7ea742＝初期費用＋「くら」（いくら の打ち間違い）／615499ba＝初期費用＋お願い（お願いが動詞の並びに無い）／
 *     c024b7b9＝初期費用＋ひらがなの おしえて／fecda03f＝初期費用＋どうなり
 *   その4つの形だけを足す（初期費用・総額に限る。「費用はどうなる」は解約・更新の費用も指すので入れない）。
 *   「初期費用15万くらい」（数の後のくらい）・「初期費用安く」（値下げの相談）は足さない。
 *   既定 off（FOCUSED_ESTIMATE_ASK_WIDE）。主のお部屋の決まり（resolveFocusedEstimateRequest）だけが読む。estimate-ask-signal・property-check-task は今のまま
 */
export const FOCUSED_ESTIMATE_ASK_WIDE_RE =
  /(?:初期費用|総額)(?:は|って|の方|も)?\s*お?くら(?:です|でしょ|になり)|(?:初期費用|総額)(?:を|も|の方|だけ|の計算|の算出|の見積り?)?\s*(?:お願い|おねがい)|(?:初期費用|総額)(?![】：:]|の限度|の上限|\s*[⇒→])(?:は|が|って|の|も|とか)?[^\n。]{0,8}(?:おしえて|どうなり|どうなる|どうなって|どのぐらい|どれぐらい|どんくらい|どんぐらい)/;

export const focusedEstimateAskWideOn = (env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}) =>
  stagedOn("FOCUSED_ESTIMATE_ASK_WIDE", env, STAGE_OFF);

/** 主のお部屋への見積もりの依頼か（wide=true で FOCUSED_ESTIMATE_ASK_WIDE_RE も数える） */
export function isFocusedEstimateAsk(body: string, wide: boolean): boolean {
  return FOCUSED_ESTIMATE_ASK_RE.test(body) || (wide && FOCUSED_ESTIMATE_ASK_WIDE_RE.test(body));
}

/** 空き・募集状況の質問（「まだ空いてますか」「募集中ですか」「申込入ってますか」「上の階は空きないでしょうか」） */
export const VACANCY_ASK_RE =
  /空いて(?:ます|いま|る|おり|ない|な)|空き(?:は|が|あり|状況|です|ます|ない|無い)|空室(?:です|ですか|か|状況|確認)|募集(?:中|状況|して|終了|まだ|出て)|まだ(?:あり|残って|借りられ|住め|大丈夫|募集)|埋まって|申し?込み?(?:入って|が入|はいって|ありますか)|決まって(?:ない|ません|ますか|いませんか)/;

/** 内覧の希望・可否（同じ連投にあれば内覧が主題になり得る → ブレインに任せる。brain-core 信号0.96 の viewingReq と同じ形） */
const VIEWING_ASK_RE = /(内覧|内見|見学)[^。！!？?\n]{0,6}(したい|希望|でき|出来|可能|いつ|日程|調整|お願い)|見に(行|い)きたい|みにいきたい/;

/** 別のお部屋・新しい条件の依頼（条件の見直しが主題 → 見積書ではなく物件ピックアップ。brain-core 信号0.96 の otherPropertyReq と同じ形＋条件の語） */
const OTHER_PROPERTY_OR_CONDITION_RE =
  /(安|抑え)[^。！!？?\n]{0,10}(物件|お?部屋)|(物件|お?部屋)[^。！!？?\n]{0,8}(ない(です|でしょう)?か|あります|ありません)|(別|他|違う|ほか)の?(お?部屋|物件)|[0-9０-９.]+\s*万(円)?(以下|以内|まで|台)|徒歩\s*[0-9０-９]+\s*分(以内|まで)|(条件|エリア)[^。\n]{0,6}(変え|変更|広げ)|探して(欲しい|ほしい|ください|下さい|もらえ|頂け|いただけ)/;

export type FocusRoomLite = { name: string; sentByUs: boolean; ended: boolean };

export type FocusedEstimateReason =
  | "focused_estimate_request" // 見積書送るにする
  | "not_estimate_ask" | "no_focus" | "focus_not_ours" | "focus_ended" | "condition_change" | "also_vacancy" | "also_viewing";

export type FocusedEstimate = { hit: boolean; reason: FocusedEstimateReason; focusName: string | null; alsoVacancy: boolean };

/**
 * @param turnText お客様の今回の連投（最後のこちらの発言より後・未返信・古い→新しいを改行でつないだ文字。brain-aix-feedback.unrepliedCustomerTurn の text）
 * @param focus    customer-state の主のお部屋（無ければ null）
 * @param opts.wide 依頼の形を広げる（既定は段の表の FOCUSED_ESTIMATE_ASK_WIDE・既定 off）
 */
export function resolveFocusedEstimateRequest(turnText: string | null | undefined, focus: FocusRoomLite | null, opts: { wide?: boolean } = {}): FocusedEstimate {
  const raw = (turnText ?? "").trim();
  const body = raw.replace(FORM_LABEL_RE, " ");
  const alsoVacancy = VACANCY_ASK_RE.test(body);
  const out = (hit: boolean, reason: FocusedEstimateReason): FocusedEstimate => ({ hit, reason, focusName: focus?.name ?? null, alsoVacancy });
  // 条件フォーム（【初期費用の限度額】⇒…）は見積もりの依頼ではない
  if (!raw || isConditionFormMessage(raw) || !isFocusedEstimateAsk(body, opts.wide ?? focusedEstimateAskWideOn())) return out(false, "not_estimate_ask");
  if (!focus) return out(false, "no_focus");
  if (focus.ended) return out(false, "focus_ended");
  if (!focus.sentByUs) return out(false, "focus_not_ours");
  if (OTHER_PROPERTY_OR_CONDITION_RE.test(body)) return out(false, "condition_change");
  if (alsoVacancy) return out(false, "also_vacancy");
  if (VIEWING_ASK_RE.test(body)) return out(false, "also_viewing");
  return out(true, "focused_estimate_request");
}

/**
 * 2026-12-09 作業員L2（統括役の頼み・9faff2ec 10/05 の番）: 竹内さんが新しいお部屋のカードを1件だけ送り、手打ちで誘った2分後に
 *   お客様が「初期費用いくらですか？」→ 竹内さんは 20分後に AIX【見積書送る】。決まり（resolveFocusedEstimateRequest）は
 *   customer-state の主のお部屋が無い（送った部屋 31件・進んだ部屋なし＝主なし）ので no_focus で効かなかった。
 *   主のお部屋が無い時だけ、次の3つがそろえば「一番新しく送った1部屋」を見積もりの相手にする:
 *     ① 一番新しい送付の束（前の送付から 3分以内を1つに束ねる・customer-state.bundleFocusEvents と同じ幅）が1部屋だけ
 *     ② その送付から今の連投（最後のこちらの発言より後）までの間に、お客様の発言が無い（＝送った1部屋への直後の問い）
 *     ③ 今の連投の始まりが送付から 24時間以内
 *   主のお部屋がある時は今のまま（この関数は主を変えない）。既定 off（FOCUSED_ESTIMATE_LAST_SEND）
 */
export type FocusPropLite = { key: string; name: string; sentByUs: boolean; status: string; events: ReadonlyArray<{ kind: string; at: string }> };
export type FocusMsgLite = { sender: string; created_at: string | null };
export const LAST_SEND_BUNDLE_GAP_MS = 3 * 60_000;
export const LAST_SEND_MAX_AGE_MS = 24 * 3_600_000;

export const focusedEstimateLastSendOn = (env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}) =>
  stagedOn("FOCUSED_ESTIMATE_LAST_SEND", env, STAGE_OFF);

/** 主のお部屋が無い時の「一番新しく送った1部屋」（決まらなければ null） */
export function lastSingleSentRoom<P extends FocusPropLite>(properties: ReadonlyArray<P>, messages: ReadonlyArray<FocusMsgLite>): P | null {
  const sends: Array<{ t: number; p: P }> = [];
  for (const p of properties) {
    if (!p.sentByUs || p.status === "ended") continue;
    for (const e of p.events) { if (e.kind !== "sent") continue; const t = Date.parse(e.at); if (Number.isFinite(t)) sends.push({ t, p }); }
  }
  // 終わったお部屋も束の数には入れる（同じ束で送った別の部屋が終わっていても1部屋とは言えない）
  const allSendTimes: Array<{ t: number; key: string }> = [];
  for (const p of properties) for (const e of p.events) { if (e.kind !== "sent") continue; const t = Date.parse(e.at); if (Number.isFinite(t)) allSendTimes.push({ t, key: p.key }); }
  if (!sends.length || !allSendTimes.length) return null;
  allSendTimes.sort((a, b) => b.t - a.t);
  const lastAt = allSendTimes[0].t;
  const keys = new Set<string>([allSendTimes[0].key]);
  let edge = lastAt;
  for (const s of allSendTimes.slice(1)) { if (edge - s.t > LAST_SEND_BUNDLE_GAP_MS) break; keys.add(s.key); edge = s.t; }
  if (keys.size !== 1) return null;
  const room = sends.find((s) => s.p.key === allSendTimes[0].key)?.p ?? null;
  if (!room) return null;
  const msgs = messages.map((m) => ({ sender: m.sender, t: Date.parse(m.created_at ?? "") })).filter((m) => Number.isFinite(m.t)).sort((a, b) => a.t - b.t);
  let lastStaff = -Infinity;
  for (const m of msgs) if (m.sender !== "customer" && m.t > lastStaff) lastStaff = m.t;
  const turn = msgs.filter((m) => m.sender === "customer" && m.t > lastStaff);
  if (!turn.length) return null;
  const turnStart = turn[0].t;
  if (turnStart < lastAt || turnStart - lastAt > LAST_SEND_MAX_AGE_MS) return null;
  // ② 送付から今の連投までの間（送付の後・最後のこちらの発言まで）にお客様の発言があれば、送った1部屋への直後の問いとは言えない
  if (msgs.some((m) => m.sender === "customer" && m.t > lastAt && m.t <= lastStaff)) return null;
  return room;
}

/** 見積もりの依頼の相手のお部屋: 主のお部屋（focusKey）→ 無ければ（スイッチ on の時だけ）一番新しく送った1部屋 */
export function focusRoomForEstimateAsk<P extends FocusPropLite>(
  state: { focusKey: string | null; properties: ReadonlyArray<P> } | null | undefined,
  messages: ReadonlyArray<FocusMsgLite>,
  opts: { lastSend?: boolean } = {},
): P | null {
  if (!state) return null;
  if (state.focusKey) return state.properties.find((p) => p.key === state.focusKey) ?? null;
  return (opts.lastSend ?? focusedEstimateLastSendOn()) ? lastSingleSentRoom(state.properties, messages) : null;
}
