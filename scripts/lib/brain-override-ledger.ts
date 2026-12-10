// scripts/lib/brain-override-ledger.ts — ブレインの答えを後ろで書き換える所の台帳＋数えの分け方（純関数・DB なし・LLM なし）
//
// 2026-12-10 作業員F（統括役の最優先・竹内さん 12/10 夕「ブレインがちゃんと判断出来る土台があればよいのでは 変なルールとぶつかっておかしくなっているのか？」）:
//   今日の外れ5件（ae321772 最終チェックの書き直し／KAWASAKI aix_follows_contract／はるか 地図の既定の一手／はたけ ピッカーの語の網／held の contradicts_brain）は
//   どれも「ブレインは正しいのに、後ろの決まりが上書きした」型。後ろの書き換えを1つの台帳にし、30日の実送信で「書き換えが正しかった／外れた」を数える。
//   行番号は 12/10 の main（df16cdf74 前後）。ブレインの答え＝返信か AIX か・どの AIX・文の中身（方向・約束・答え）。
//   跡（trace）: ds＝brain_decision_logs.decision_source（勝った決まり）・rw＝digest.rw（la→aix@ds）・dm＝digest.dm（下げた上書き）・
//     exit＝ai_reply_examples.reply_context_snapshot.postprocess.exitEdits[].exit（送った番の控え）・log＝ログだけ（DB で数えられない）
//   safety＝出口に残す安全の決定論（個人情報・名前の取り違え・禁止語・内部の印）。明朝の「材料に下げる」案の対象から外す。

export type Layer = "brain" | "pre_gen" | "exit" | "final_check" | "draft_drop";
export type LedgerRow = {
  id: string; layer: Layer; name: string; where: string; sw: string; change: string;
  trace: "ds" | "rw" | "dm" | "exit" | "log" | "none";
  /** decision_source の勝った決まり（winnerRule の値）に当てる */
  ds?: RegExp;
  /** exitEdits の exit 名 */
  exit?: readonly string[];
  safety?: true;
};

export const OVERRIDE_LEDGER: readonly LedgerRow[] = [
  // ── ブレイン（brain-core.ts・LLM の後・保存の前）──────────────────────────
  { id: "B01", layer: "brain", name: "tcLeadAix", where: "brain-core.ts:5618", sw: "BRAIN_TC_AIX_ALIGN(on)", change: "AIX X→turn_contract の先頭の AIX", trace: "rw" },
  { id: "B02", layer: "brain", name: "correction:property_condition / condition_form", where: "brain-core.ts:5640-5665", sw: "always", change: "property_search/estimate_sheet→property_send", trace: "ds", ds: /(?:^|:)(property_condition|condition_form)$/ },
  { id: "B03", layer: "brain", name: "correction:image_only", where: "brain-core.ts:5681", sw: "BRAIN_DEMOTE_IMAGE_ONLY(下げる)", change: "ack/null→estimate_sheet", trace: "ds", ds: /(?:^|:)image_only/ },
  { id: "B04", layer: "brain", name: "resolveScreeningFailedSwitch", where: "brain-core.ts:5702", sw: "always", change: "確認系→property_send 等", trace: "ds", ds: /screening_failed/ },
  { id: "B05", layer: "brain", name: "signal:*（語の信号・場面 S2〜S11）", where: "brain-core.ts:5733-6129", sw: "signal_decided(上書き)・BRAIN_DEMOTE_SIGNAL(下げる)", change: "null/X→信号の AIX", trace: "ds", ds: /^signal:|(?:^|:)(scene_S|pending_pickup|date_wish)/ },
  { id: "B06", layer: "brain", name: "correction:cost_question_*", where: "brain-core.ts:5767", sw: "always", change: "estimate_sheet→check_result/null", trace: "ds", ds: /(?:^|:)cost_question/ },
  { id: "B07", layer: "brain", name: "guard:viewing", where: "brain-core.ts:5788", sw: "always", change: "viewing_invite→null/property_send/application_push", trace: "ds", ds: /^guard:viewing$/ },
  { id: "B08", layer: "brain", name: "promise:*（未履行の約束の AIX）", where: "brain-core.ts:5896-6099", sw: "BRAIN_DEMOTE_STAFF_PROMISE(下げる)・ROUTE_FIX", change: "X→約束の AIX（viewing_check・meeting・交渉）", trace: "ds", ds: /^promise:|(?:^|:)(staff_promise|viewing_check|NEGOTIATION_PROMISE|check_already_declared|new_arrival)/i },
  { id: "B09", layer: "brain", name: "ack_after_promise", where: "brain-core.ts:5910,6866", sw: "ACK_AFTER_PROMISE_REPLY(off)", change: "AIX→返信", trace: "ds", ds: /(?:^|:)ack_after_promise/ },
  { id: "B10", layer: "brain", name: "correctCustomerPropertyInquiryAix（持ち込み）", where: "brain-core.ts:5981", sw: "always（一部 ROUTE_FIX brought_*）", change: "ack→check_result/estimate", trace: "ds", ds: /(?:^|:)(brought|customer_property|inquiry)/ },
  { id: "B11", layer: "brain", name: "rule:*（AIX を消す決まり: customer_will_send・asks_more_listings・rent_included・phone_button・call_just_finished・confirm_topic_in_material・contract_terms・waiting_customer_info・far_move_in・payment_timing）", where: "brain-core.ts:5989-6325", sw: "always（contract_terms は CONTRACT_TERMS_*）", change: "AIX→null（返信）", trace: "ds", ds: /(?:^|:)(customer_will_send|customer_asks_more_listings|rent_included_reply|phone_button_already_sent|call_just_finished|confirm_topic_in_material|contract_terms_in_material|waiting_customer_info|far_move_in_contact|payment_timing_wait)/ },
  { id: "B12", layer: "brain", name: "viewing_flow / VIEWING_DAY_GREETING", where: "brain-core.ts:6013-6367", sw: "VIEWING_FLOW_GATE(on)・VIEWING_DAY_GREETING(on)", change: "viewing↔meeting_place・null↔greeting_viewing", trace: "ds", ds: /(?:^|:)(viewing_flow|date_time|meeting_too_early|viewing_day|greeting_viewing)/ },
  { id: "B13", layer: "brain", name: "correction:scene_S2 / mgmt_company", where: "brain-core.ts:6135", sw: "always", change: "ack→check_result", trace: "ds", ds: /(?:^|:)(mgmt_company)/ },
  { id: "B14", layer: "brain", name: "procedure_question", where: "brain-core.ts:6165", sw: "BRAIN_DEMOTE_PROCEDURE_MOVE_IN(上書き)", change: "AIX→null/check_result・next_steps 削除", trace: "ds", ds: /(?:^|:)(procedure|move_in_unknown)/ },
  { id: "B15", layer: "brain", name: "focused_estimate / estimate_no_property / FURTHER_DISCOUNT / ack_to_check", where: "brain-core.ts:6252-6472", sw: "ROUTE_FIX focused_estimate(on)・BRAIN_ACK_TO_CHECK(on)", change: "null/check↔estimate_sheet・ack→check_result", trace: "ds", ds: /(?:^|:)(focused_estimate|estimate_no_property|FURTHER_DISCOUNT|further_discount|ack_to_check)/i },
  { id: "B16", layer: "brain", name: "closed_ack_wait / viewing_day_ack（下げる族）", where: "brain-core.ts:6287,6338", sw: "BRAIN_DEMOTE_*(下げる)", change: "→property_send・greeting_viewing", trace: "dm", ds: /(?:^|:)(closed_ack_wait|viewing_day_ack)/ },
  { id: "B17", layer: "brain", name: "turn-route-guards（語の網 ×4: not_pickup・estimate_to_reply・guarantor_as_condition・viewing_to_reply）", where: "brain-core.ts:6406-6441,7457", sw: "TURN_ROUTE_GUARDS(on)＋BRAIN_DEMOTE_TURN_GUARDS(上書き)", change: "AIX→null（保証会社だけ→property_send）", trace: "ds", ds: /(?:^|:)(not_pickup_turn|not_pickup|estimate_to_reply|guarantor_as_condition|viewing_to_reply|online_viewing_ack)/ },
  { id: "B18", layer: "brain", name: "conditions_incomplete_hearing", where: "brain-core.ts:6448", sw: "always", change: "property_send→condition_hearing", trace: "ds", ds: /(?:^|:)conditions_incomplete/ },
  { id: "B19", layer: "brain", name: "contract_promise_pickup / contract_aix / check_after_result / tc_promise_two_stage", where: "brain-core.ts:6496-6542", sw: "BRAIN_PROMISE_PICKUP(on)・ROUTE_FIX contract_aix・BRAIN_TC_PROMISE_TWO_STAGE", change: "null→本質の AIX（2段）", trace: "ds", ds: /(?:^|:)(contract_promise_pickup|contract_aix|check_after_result|tc_promise)/ },
  { id: "B20", layer: "brain", name: "alignAixToContract（aix_follows_contract）", where: "brain-core.ts:6639", sw: "BRAIN_AIX_FOLLOWS_CONTRACT(on)", change: "物件 AIX→返信／別の AIX・方向・話題も書き換え", trace: "ds", ds: /(?:^|:)aix_follows_contract/ },
  { id: "B21", layer: "brain", name: "resolveTwoStageOrDirect（2段の約束化・下げ）", where: "brain-core.ts:6706-6864", sw: "TWO_STAGE_*・BRAIN_DEMOTE_TWO_STAGE(下げる)", change: "AIX→約束の返信（2段）／2段を取り消す", trace: "ds", ds: /(?:^|:)(two_stage|contract_no_promise|dplan_core|check_question|answerable_direct|combined_check_first)/ },
  { id: "B22", layer: "brain", name: "guard:first_contact", where: "brain-core.ts:6925", sw: "FIRST_CONTACT_*(on)", change: "AIX→null・null→condition_hearing", trace: "ds", ds: /(?:^|:)(first_contact|ready_pickup|hearing_from_reply|keep_hearing)/ },
  { id: "B23", layer: "brain", name: "search_exhausted / exhausted_condition_reply / search_split", where: "brain-core.ts:7482-7567", sw: "EXHAUSTED_*・BRAIN_DEMOTE_SEARCH_EXHAUSTED", change: "物件 AIX↔返信・→zenryoku_support", trace: "ds", ds: /(?:^|:)(search_exhausted|exhausted_condition|search_split|search_)/ },
  { id: "B24", layer: "brain", name: "two_choice_narrow", where: "brain-core.ts:7621", sw: "TWO_CHOICE_NARROW(on)", change: "2段・返信→estimate_sheet", trace: "ds", ds: /(?:^|:)two_choice_narrow/ },
  { id: "B25", layer: "brain", name: "replyDirection の差し替え・avoid/key_topics の足し引き・reply_mode の強制・enforcement の降格", where: "brain-core.ts:6898,7007,7073,7117,7387", sw: "always", change: "方向→決まった文・話題の増減・reply⇄aix の列", trace: "none" },
  { id: "B26", layer: "brain", name: "check_pattern（規則のピッカーが勝つ）", where: "brain-core.ts:7362", sw: "BRAIN_CHECK_PATTERN(on)", change: "ブレインのピッカー→規則のピッカー", trace: "log" },
  { id: "B27", layer: "brain", name: "reconcileTurnContractWithAix / exhaustContract", where: "turn-contract.ts:709,729", sw: "TURN_CONTRACT_BRAIN(on)", change: "ask の route aix→promise・promise→aix", trace: "log" },
  { id: "B28", layer: "brain", name: "cached の番（LLM を呼ばない）", where: "brain-core.ts:8915", sw: "always", change: "action 空・auto_reply", trace: "ds", ds: /(?:^|:)cached/ },
  // ── 生成の前（generate-reply・ブレインの方向・話題・AIX）──────────────────
  { id: "P01", layer: "pre_gen", name: "effectiveAction の鮮度落とし", where: "generate-reply/route.ts:4237", sw: "always", change: "古い・cached の action→null", trace: "log" },
  { id: "P02", layer: "pre_gen", name: "effectiveReplyDirection の TPO 優先（14 の型が先）", where: "generate-reply/route.ts:5149-5210", sw: "always", change: "ブレインの方向→固定の型の文", trace: "none" },
  { id: "P03", layer: "pre_gen", name: "effectiveKeyTopics / avoid topics / ackFormDropTopic", where: "generate-reply/route.ts:5212-5900", sw: "always・BRAIN_WINS_CELL", change: "話題の削除・追加", trace: "none" },
  { id: "P04", layer: "pre_gen", name: "型 vs ブレインの方向（typeWonOverBrain）", where: "generate-reply/route.ts:5850", sw: "tcBrain", change: "方向の行が場面の型・ブレインは中身行へ", trace: "log" },
  { id: "P05", layer: "pre_gen", name: "resolveReplyAixDecision（初回・古い→AIX なし）", where: "aix-reply-set.ts:364", sw: "always", change: "AIX→なし・ack→check_result", trace: "none" },
  // ── 本文の出口（generate-reply の決定論）────────────────────────────────
  { id: "X01", layer: "exit", name: "enforceOpening（挨拶）", where: "generate-reply/route.ts:6992", sw: "always", change: "冒頭の文の差し替え・除去", trace: "exit", exit: ["enforceOpening"] },
  { id: "X02", layer: "exit", name: "validateAndClean（名前・〇〇さん・enforceAixGates・表の直し）", where: "generate-reply/route.ts:6837・validate-reply.ts:1096-1388", sw: "always・REDECLARE_GATE_BRAIN(on)", change: "約束の再宣言・断言・金額の文を削除／置換", trace: "exit", exit: ["validateAndClean"] },
  { id: "X03", layer: "exit", name: "stripVagueDeferral / stripPointlessGuidance / stripVagueQuantifier / fixAbsenceWording / tidy", where: "generate-reply/route.ts:6841-6882", sw: "always", change: "文・節・語の削除", trace: "exit", exit: ["stripVagueDeferral", "stripPointlessGuidance", "stripVagueQuantifier", "fixAbsenceWording", "tidy"] },
  { id: "X04", layer: "exit", name: "ensurePortalNotice / ensureApologyOpener / stripRepeatedFullSupport", where: "generate-reply/route.ts:6845-6878", sw: "always（TURN_CONTRACT_POSTPROCESS で一部免除）", change: "決まった文の追加・置換・削除", trace: "exit", exit: ["ensurePortalNotice", "ensureApologyOpener", "stripRepeatedFullSupport"] },
  { id: "X05", layer: "exit", name: "guardPropertyNames", where: "generate-reply/route.ts:6867", sw: "always", change: "物件名を削除", trace: "exit", exit: ["guardPropertyNames"] },
  { id: "X06", layer: "exit", name: "applyLedgerAutoFix（台帳）", where: "generate-reply/route.ts:6888", sw: "ACTION_LEDGER_MODE≠shadow", change: "「再度」「お送りした」を未来形へ", trace: "exit", exit: ["applyLedgerAutoFix", "ledger"] },
  { id: "X07", layer: "exit", name: "wording_1002 の束（二度言い・確認の二重・竹内さんの書き方 等）", where: "generate-reply/route.ts:7690-7724", sw: "部品ごと（DRAFT_SELF_REPEAT_DROP 等）", change: "文の削除・語の置換・文の追加", trace: "exit", exit: ["wording_1002"] },
  { id: "X08", layer: "exit", name: "作り直し（alt-stream-cut・flash recheck・compose rewrite）", where: "generate-reply/route.ts:7097-7128", sw: "ALT_STREAM_CUT・flash・COMPOSE_REWRITE(off)", change: "全文の作り直し", trace: "log" },
  { id: "X09", layer: "exit", name: "insertInitialCostSave / ensureWaitingCommitment", where: "generate-reply/route.ts:7644,7656", sw: "TURN_CONTRACT_POSTPROCESS で免除", change: "約束の文を追加", trace: "log" },
  { id: "X10", layer: "exit", name: "enforceCustomerName / enforceCallName（名前の取り違え）", where: "generate-reply/route.ts:7452,8023", sw: "always", change: "名前の置換・除去", trace: "exit", exit: ["enforceCustomerName"], safety: true },
  { id: "X11", layer: "exit", name: "システムの印・絵文字・「」外し", where: "generate-reply/route.ts:7086,7623-7637", sw: "always", change: "内部の印・重ねの絵文字の削除", trace: "exit", exit: ["dedupeRepeatedEmoji"], safety: true },
  // ── 最終チェック（final-check.ts）──────────────────────────────────────
  { id: "F01", layer: "final_check", name: "書き直し（revision・warning／block の道）", where: "final-check.ts:3978,4077", sw: "always（FINAL_CHECK_BRAIN_ALIGN で選ぶ）", change: "指摘の文の削除・置換（ESTIMATE_NO_TRIGGER・ESTIMATE_REPEAT_PROMISE・RULE_VIOLATION 等）", trace: "exit", exit: ["final_check_revision"] },
  { id: "F02", layer: "final_check", name: "作り直し（regen）", where: "generate-reply/route.ts:7414", sw: "always（センシティブは除く）", change: "全文作り直し（約束・答えの消失を含む）", trace: "exit", exit: ["final_check_regen"] },
  { id: "F03", layer: "final_check", name: "keep_check_promise（逆向き・消えた確認の約束を戻す）", where: "keep-check-promise.ts:103", sw: "FC_KEEP_CHECK_PROMISE(off)", change: "消えた約束の文を戻す", trace: "exit", exit: ["keep_check_promise"] },
  { id: "F04", layer: "final_check", name: "contradicts_brain で止めた指摘（held・brain_overruled）", where: "final-check.ts:3856・final-check-brain-align.ts:140", sw: "FINAL_CHECK_BRAIN_ALIGN(on)", change: "（書き換えない側＝ブレインを守る）", trace: "log" },
  // ── 下書きを出さない・返信を AIX に替える ───────────────────────────────
  { id: "D01", layer: "draft_drop", name: "AIX 誘導中（[AIX誘導中]）", where: "generate-reply/route.ts:8194", sw: "自動の道のみ・TURN_CONTRACT_KEEP_DRAFT(on)", change: "返信→AIX（本文を捨てる）", trace: "none" },
  { id: "D02", layer: "draft_drop", name: "DUPLICATE_OF_SENT・draft echo・isNotACustomerReply・superseded", where: "generate-reply/route.ts:7817-8226", sw: "DRAFT_ECHO_GUARD(on) ほか", change: "下書きなし", trace: "log" },
  { id: "D03", layer: "draft_drop", name: "DRAFT_BLOCK_BY_TASK / SKIP_CLOSED_DRAFT", where: "generate-draft-bg-async/route.ts:891-980", sw: "DRAFT_BLOCK_BY_TASK(off)・SKIP_CLOSED_DRAFT(on)", change: "ブレインが返信でも下書きを止める", trace: "log" },
];

/** decision_source の勝った決まり（頭の印つき: "no_aix:rule:two_stage_promise(brought_both)" → "rule:two_stage_promise"・"no_aix:llm+estimate_to_reply" → "estimate_to_reply"） */
export function winnerSeg(ds: string | null | undefined): string {
  const s = String(ds ?? "").trim().replace(/^no_aix:/, "");
  if (!s || s === "llm") return "llm";
  const parts = s.split("+");
  return (parts[parts.length - 1] || s).replace(/\(.*$/, "") || "llm";
}
/** decision_source → 台帳の行。当たらなければ null（台帳に無い＝足す候補） */
export function ledgerOfDs(ds: string | null | undefined): LedgerRow | null {
  const seg = winnerSeg(ds);
  if (seg === "llm") return null;
  return OVERRIDE_LEDGER.find((r) => r.ds?.test(seg)) ?? null;
}
/** exitEdits の exit 名 → 台帳の行 */
export function ledgerOfExit(exit: string): LedgerRow | null {
  return OVERRIDE_LEDGER.find((r) => r.exit?.includes(exit)) ?? null;
}

// ─── 送った文と比べる（実送信で判定）──────────────────────────────
const normJa = (s: string) => String(s ?? "").normalize("NFKC").replace(/[\s！!？?。、,.・😊😌🙇‍♂️✨🌟]/gu, "");
function bigrams(s: string): Set<string> {
  const t = normJa(s); const out = new Set<string>();
  for (let i = 0; i < t.length - 1; i++) out.add(t.slice(i, i + 2));
  return out;
}
/** 文 a の2字の組がどれだけ b に入っているか（0〜1） */
export function containment(a: string, b: string): number {
  const A = bigrams(a); if (!A.size) return 0;
  const B = bigrams(b); let hit = 0;
  for (const x of A) if (B.has(x)) hit++;
  return hit / A.size;
}
/** 下書きと送った文がつながっているか（スタッフが下書きを元に送った番だけ判定する） */
export function draftBased(draft: string, sent: string): boolean {
  return containment(sent, draft) >= 0.35;
}
/** 消した文がスタッフの送った文に残っていたか（残っていた＝書き換えは外れ） */
export const KEPT_LINE = 0.7;
export const DROPPED_LINE = 0.3;
/** 1つの書き換えの判定（消した文・足した文）: right＝スタッフも同じ向き・wrong＝スタッフは逆・unsure＝中間 */
export function judgeEdit(removed: readonly string[], added: readonly string[], sent: string): { right: number; wrong: number; unsure: number } {
  const o = { right: 0, wrong: 0, unsure: 0 };
  for (const r of removed) {
    if (normJa(r).length < 6) continue;
    const c = containment(r, sent);
    if (c >= KEPT_LINE) o.wrong++; else if (c <= DROPPED_LINE) o.right++; else o.unsure++;
  }
  for (const a of added) {
    if (normJa(a).length < 6) continue;
    const c = containment(a, sent);
    if (c >= KEPT_LINE) o.right++; else if (c <= DROPPED_LINE) o.wrong++; else o.unsure++;
  }
  return o;
}
