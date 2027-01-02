// app/lib/__tests__/two-stage.test.ts — 2026-10-02 竹内さんの決定「2段の場面: 先に約束の返信・後で AIX」（実行: npx tsx app/lib/__tests__/two-stage.test.ts）
import { resolveTwoStage, firstContactReadyPickupTwoStage, TWO_STAGE_WORDING, twoStageOtherQuestions, freshPickupReady, broughtPropertyAsk, broughtPropertyCount, conditionChangedThisTurn, promiseKindsToday } from "../two-stage";
import { resolveStaffPromiseAix } from "../aix-task-link";
import { classifyStaffTextFacts } from "../action-ledger";
let pass = 0, fail = 0;
const t = (name: string, ok: boolean, extra = "") => { if (ok) { pass++; console.log(`  OK  ${name}`); } else { fail++; console.log(`  NG  ${name} ${extra}`); } };
const base = { decisionSource: "llm", pickupReady: false, postApply: false };

t("物件ピックアップ・送れる物件なし → 約束の返信（pickup）", resolveTwoStage({ ...base, finalAix: "property_send" })?.kind === "pickup");
t("物件ピックアップ・売上サポに送れる物件あり → AIX のまま", resolveTwoStage({ ...base, finalAix: "property_send", pickupReady: true }) === null);
t("物件確認した（持ち込み・確認の約束なし）→ 約束の返信（check）", resolveTwoStage({ ...base, finalAix: "property_check_result" })?.kind === "check");
t("確認します → 約束の返信（check）＝AIX【確認します】をブレインの候補から外す", resolveTwoStage({ ...base, finalAix: "acknowledge_check" })?.kind === "check");
t("費用も聞いている確認 → 募集状況と御見積書の約束", /御見積書/.test(resolveTwoStage({ ...base, finalAix: "property_check_result", asksCost: true })?.direction ?? ""));
t("見積書送る（見積書なし）→ 約束の返信（estimate）・物件名つき", /エスリード難波の最大限割引/.test(resolveTwoStage({ ...base, finalAix: "estimate_sheet", estimateTarget: "エスリード難波" })?.direction ?? ""));
for (const src of ["promise:pickup", "promise:check", "promise:estimate", "signal:pending_pickup", "rule:closed_ack_wait", "correction:check_already_declared"]) {
  t(`約束を果たす・待ちの判断（${src}）は AIX のまま`, resolveTwoStage({ ...base, finalAix: "property_send", decisionSource: src, pickupReady: true }) === null && resolveTwoStage({ ...base, finalAix: "property_check_result", decisionSource: src }) === null);
}
// 2026-10-02 ⑫（本番 60日: 送れる物件が無いピックアップの約束の番でスタッフが物件の AIX を押したのは 18%）
for (const src of ["promise:pickup", "signal:pending_pickup"]) t(`送れる物件が無い時のピックアップの約束（${src}）→ 約束の返信`, resolveTwoStage({ ...base, finalAix: "property_send", decisionSource: src })?.kind === "pickup");
// 2026-10-07 3巡目: 約束の直後のお礼・了承だけの番は約束の言い直しにしない（本番 120日 199番の 80% はスタッフが打たずに後で果たす）
for (const src of ["promise:pickup", "signal:pending_pickup"]) t(`約束の直後のお礼だけ（${src}）→ AIX のまま（下書きなし）`, resolveTwoStage({ ...base, finalAix: "property_send", decisionSource: src, ackRightAfterPromise: true }) === null);
t("お礼でもこちらの最後が約束でない（ackRightAfterPromise=false）→ 今まで通り約束の返信", resolveTwoStage({ ...base, finalAix: "property_send", decisionSource: "signal:pending_pickup", ackRightAfterPromise: false })?.kind === "pickup");
t("LLM のピックアップ（約束の外）はお礼の印があっても今まで通り", resolveTwoStage({ ...base, finalAix: "property_send", decisionSource: "llm", ackRightAfterPromise: true })?.kind === "pickup");
// 3巡目（10/07・A2）: LLM の物件確認したでも、募集状況でない質問は聞かれた事への答え（無ければその事の確認の約束）
t("設備の質問に物件確認した → 聞かれた事への答え", resolveTwoStage({ ...base, finalAix: "property_check_result", customerText: "ここって宅配ボックスありますか？" })?.source === "rule:two_stage_promise(check_question)");
t("空きの質問に物件確認した → 今まで通り募集状況の約束", resolveTwoStage({ ...base, finalAix: "property_check_result", customerText: "まだ空いてますか？" })?.source === "rule:two_stage_promise(check)");
t("URL の持ち込み → 今まで通り募集状況の約束", resolveTwoStage({ ...base, finalAix: "property_check_result", customerText: "https://suumo.jp/x ここはどうですか？" })?.source === "rule:two_stage_promise(check)");
// 3巡目（10/07）: 送れる物件は新しさで（古い pending は数えない）
{
  const now = Date.parse("2026-10-07T03:00:00Z");
  t("最後の送付より後・3日以内の候補 → 送れる", freshPickupReady([{ created_at: "2026-10-06T03:00:00Z" }], { lastPropertiesSentAt: "2026-10-05T00:00:00Z", nowMs: now, env: {} }));
  t("最後の送付より前の候補（選ばれなかった残り）→ 送れない", !freshPickupReady([{ created_at: "2026-10-04T03:00:00Z" }], { lastPropertiesSentAt: "2026-10-05T00:00:00Z", nowMs: now, env: {} }));
  t("4日前の候補 → 送れない", !freshPickupReady([{ created_at: "2026-10-03T00:00:00Z" }], { lastPropertiesSentAt: null, nowMs: now, env: {} }));
  t("期限切れ → 送れない", !freshPickupReady([{ created_at: "2026-10-06T23:00:00Z", expired_at: "2026-10-07T00:00:00Z" }], { lastPropertiesSentAt: null, nowMs: now, env: {} }));
  t("PICKUP_READY_FRESH=off は今まで通り（有無だけ）", freshPickupReady([{ created_at: "2026-09-01T00:00:00Z" }], { lastPropertiesSentAt: null, nowMs: now, env: { PICKUP_READY_FRESH: "off" } }));
}
t("見積書の約束（promise:estimate）は今まで通り AIX", resolveTwoStage({ ...base, finalAix: "estimate_sheet", decisionSource: "promise:estimate" }) === null);
{ // 16巡 other_45: 元が確認します（夜職の審査など）→ 募集状況に寄せず聞かれた事の確認の約束
  const v = resolveTwoStage({ ...base, finalAix: "property_check_result", decisionSource: "llm+ack_to_check" });
  t("元が確認します → 聞かれた事を確認する約束（募集状況・管理会社と書かせない）", v?.kind === "check" && /聞かれた事/.test(v.direction) && !/「お部屋の募集状況/.test(v.direction), v?.direction);
  t("元が物件確認した → 募集状況の約束のまま", /募集状況確認させていただきます/.test(resolveTwoStage({ ...base, finalAix: "property_check_result" })?.direction ?? ""));
  t("聞かれた事の確認の約束の結び → confirmation_promised", kinds0("夜職の方でのご入居の可否確認させて頂きます！！確認出来次第ご連絡させて頂きます！！").includes("confirmation_promised"));
}
{ // 最後の確かめ other_45: 夜職のアリバイ会社 → 確認の約束にせずお仕事面のサポート（実送信の形）
  const v = resolveTwoStage({ ...base, finalAix: "property_check_result", decisionSource: "llm+ack_to_check", customerText: "夜職なのですがアリバイ会社使えますか？" });
  t("アリバイの質問 → お仕事面のサポート（管理会社に確認と書かせない）", v?.source === "rule:two_stage_promise(work_support)" && /お仕事面こちらでサポート/.test(v.direction), v?.direction);
  t("勤務先を空欄で → お仕事面のサポート", resolveTwoStage({ ...base, finalAix: "property_check_result", customerText: "勤務先は空欄でよろしいですか？" })?.source === "rule:two_stage_promise(work_support)");
  t("アリバイの質問に保証会社について → お仕事面のサポート", resolveTwoStage({ ...base, finalAix: "guarantor_info", customerText: "夜職なのですがアリバイ会社使えますか？" })?.source === "rule:two_stage_promise(work_support)");
  t("保証会社の質問の保証会社について → AIX のまま", resolveTwoStage({ ...base, finalAix: "guarantor_info", customerText: "保証会社はどこになりますか？" }) === null);
  // 3巡目（A2）: ペットの可否は募集状況ではない＝聞かれた事への答え（資料に無ければペットの可否を確認する約束）
  t("ペットの可否の確認 → 聞かれた事（ペット）への答え・無ければその確認の約束", resolveTwoStage({ ...base, finalAix: "property_check_result", customerText: "ペット2匹飼えますか？" })?.source === "rule:two_stage_promise(check_question)");
}
{ // 2026-10-06 ⑫ ゆいと（10/03 の実物）: ピックアップの約束と別の質問も必須に
  const q = twoStageOtherQuestions("見てきました。\nここは最短11月中旬でしょうか？\n10月後半くらいに入れるところとかありますか？", "pickup");
  t("別の質問（最短11月中旬でしょうか？）を必須の話題に・約束が答えになる問いは外す", q.length === 1 && q[0].includes("最短11月中旬でしょうか"), JSON.stringify(q));
}
t("申込以降は触らない", resolveTwoStage({ ...base, finalAix: "estimate_sheet", postApply: true }) === null);
t("他の AIX（内覧調整・申込へ）は触らない", resolveTwoStage({ ...base, finalAix: "viewing_invite" }) === null && resolveTwoStage({ ...base, finalAix: "application_push" }) === null);
function kinds0(x: string) { return classifyStaffTextFacts(x, null).filter((e) => e.status === "promised").map((e) => e.kind); }
// 約束の文が行動台帳で「約束」と読まれる（送った後に promise:* で AIX が立つ）
const kinds = (s: string) => classifyStaffTextFacts(s.replace("〇〇", "YUMA"), null).filter((e) => e.status === "promised").map((e) => e.kind);
t("ピックアップの約束の言い回し → pickup_declared", kinds(TWO_STAGE_WORDING.pickup).includes("pickup_declared"), JSON.stringify(kinds(TWO_STAGE_WORDING.pickup)));
t("確認の約束の言い回し → confirmation_promised", kinds(TWO_STAGE_WORDING.check).includes("confirmation_promised"), JSON.stringify(kinds(TWO_STAGE_WORDING.check)));
t("見積書の約束の言い回し → estimate_declared", kinds(TWO_STAGE_WORDING.estimate).includes("estimate_declared"), JSON.stringify(kinds(TWO_STAGE_WORDING.estimate)));
// ── 10/07 竹内さんの決定①: 見積の依頼は約束の返信（文はスタッフの実送信の型）→ 後で AIX【見積書送る】 ──
{
  const v = resolveTwoStage({ ...base, finalAix: "estimate_sheet", decisionSource: "signal:focused_estimate_request", estimateTarget: "エスリード難波" });
  t("見積の依頼（こちらが送ったお部屋）→ 約束の返信（estimate）・初期費用の御見積書・物件名つき", v?.kind === "estimate" && /エスリード難波の最大限割引させていただいた初期費用の御見積書を作成しお送り/.test(v?.direction ?? ""), v?.direction);
  t("見積の依頼（LLM の見積書送る）→ 約束の返信", resolveTwoStage({ ...base, finalAix: "estimate_sheet", asksCost: true })?.kind === "estimate");
  t("見積書の後の総額の確認（S6）も約束の返信", resolveTwoStage({ ...base, finalAix: "estimate_sheet", decisionSource: "signal:scene_S6_amount_confirm" })?.kind === "estimate");
  t("約束を果たす番（promise:estimate）は AIX【見積書送る】のまま", resolveTwoStage({ ...base, finalAix: "estimate_sheet", decisionSource: "promise:estimate" }) === null);
  const w = "かしこまりました！！\nエスリード難波の最大限割引させていただいた初期費用の御見積書を作成しお送りさせて頂きます😊！！";
  t("見積の約束の文 → 台帳の estimate_declared（後で見積書送るが立つ）", kinds(w).includes("estimate_declared"), JSON.stringify(kinds(w)));
  const link = resolveStaffPromiseAix({ lastStaffEntry: { kind: "estimate_declared", status: "promised" }, estimatePromisedUnfulfilled: true, pickupPromisedUnfulfilled: false, confirmationPromisedUnfulfilled: false } as never,
    [{ sender: "customer", text: "ここの初期費用いくらですか？" }, { sender: "staff", text: w }] as never, { propertyInPlay: true } as never);
  t("約束を送った後 → AIX【見積書送る】（aix-task-link）", link?.action === "estimate_sheet", JSON.stringify(link));
}
// ── 10/07 竹内さんの決定（けんじじ）: 持ち込みの約束は 募集状況＋最大限割引の初期費用の御見積書 の両方・件数を書く ──
{
  const two = resolveTwoStage({ ...base, finalAix: "property_check_result", customerText: "", brought: { ask: "none", count: 2 } });
  t("持ち込み2件・物件確認した → 両方の約束・「2件の」", two?.source === "rule:two_stage_promise(brought_both)" && /2件の募集状況確認/.test(two?.direction ?? "") && /初期費用の御見積書/.test(two?.direction ?? ""), two?.direction);
  const est = resolveTwoStage({ ...base, finalAix: "estimate_sheet", customerText: "この二つで初期費用出してもらえたら嬉しいです！", brought: { ask: "cost", count: 2 } });
  // 10/21 竹内さん B1（brought_estimate 既定 on）: 費用だけ聞いた持ち込みは見積の約束（BRAIN_ROUTE_FIX_1020=off で旧の両方）
  t("10/21 B1: 持ち込み・費用だけ聞いた → 見積の約束（brought_estimate）", est?.kind === "estimate" && /brought_estimate/.test(est?.source ?? ""), est?.source);
  const prevRf = process.env.BRAIN_ROUTE_FIX_1020; process.env.BRAIN_ROUTE_FIX_1020 = "off";
  const estOld = resolveTwoStage({ ...base, finalAix: "estimate_sheet", customerText: "この二つで初期費用出してもらえたら嬉しいです！", brought: { ask: "cost", count: 2 } });
  if (prevRf === undefined) delete process.env.BRAIN_ROUTE_FIX_1020; else process.env.BRAIN_ROUTE_FIX_1020 = prevRf;
  t("持ち込み・費用だけ聞いた（見積書送る・BRAIN_ROUTE_FIX_1020=off）→ それでも両方（実送信の過半数）・御見積書を先に書いてよい", estOld?.kind === "check" && /募集状況/.test(estOld?.direction ?? "") && /御見積書の事を先に/.test(estOld?.direction ?? ""), estOld?.direction);
  const one = resolveTwoStage({ ...base, finalAix: "property_check_result", customerText: "この物件空いてるか調べてもらえますか？", brought: { ask: "vacancy", count: 1 } });
  t("持ち込み1件・空きだけ聞いた → 両方（「物件の」）", /お送り頂きました物件の募集状況確認させて頂きます/.test(one?.direction ?? "") && /御見積書/.test(one?.direction ?? ""), one?.direction);
  t("確認の約束を既にしている（correction:check_already_declared）は AIX のまま", resolveTwoStage({ ...base, finalAix: "property_check_result", decisionSource: "correction:check_already_declared", brought: { ask: "none", count: 1 } }) === null);
  t("申込以降は触らない", resolveTwoStage({ ...base, finalAix: "property_check_result", postApply: true, brought: { ask: "none", count: 1 } }) === null);
  t("物件ピックアップ（条件の言い直し）は持ち込みがあってもピックアップの約束", resolveTwoStage({ ...base, finalAix: "property_send", brought: { ask: "none", count: 1 } })?.kind === "pickup");
  const prev = process.env.TWO_STAGE_BROUGHT_BOTH; process.env.TWO_STAGE_BROUGHT_BOTH = "off";
  t("TWO_STAGE_BROUGHT_BOTH=off で今まで（募集状況だけ）", !/御見積書/.test(resolveTwoStage({ ...base, finalAix: "property_check_result", brought: { ask: "none", count: 1 } })?.direction ?? ""));
  if (prev === undefined) delete process.env.TWO_STAGE_BROUGHT_BOTH; else process.env.TWO_STAGE_BROUGHT_BOTH = prev;
  const bw = "かしこまりました！！\nお送り頂きました2件の募集状況確認させて頂きます😊！！確認出来次第、最大限割引させていただいた初期費用の御見積書を作成しお送りさせて頂きます！！";
  t("両方の約束の文 → 台帳は見積の約束＋確認の約束", kinds(bw).includes("estimate_declared") && kinds(bw).includes("confirmation_promised"), JSON.stringify(kinds(bw)));
  const link = resolveStaffPromiseAix({ lastStaffEntry: { kind: "estimate_declared", status: "promised" }, estimatePromisedUnfulfilled: true, pickupPromisedUnfulfilled: false, confirmationPromisedUnfulfilled: true } as never,
    [{ sender: "customer", text: "https://suumo.jp/chintai/jnc_1/" }, { sender: "staff", text: bw }] as never, { propertyInPlay: true, customerRequestedCheck: true } as never);
  t("両方の約束の後（お客様の物件確認の依頼）→ AIX【物件確認した】（御見積書同封）", link?.action === "property_check_result", JSON.stringify(link));
  t("お客様の言葉: 費用だけ／空きだけ／両方／なし", broughtPropertyAsk("この二つで初期費用出してもらえたら嬉しいです！") === "cost" && broughtPropertyAsk("この物件空いてるか調べてもらえますか？") === "vacancy"
    && broughtPropertyAsk("ここ空いてますか？初期費用もしりたいです") === "both" && broughtPropertyAsk("https://suumo.jp/chintai/jnc_1/\nby SUUMO") === "none");
  t("件数: URL（同じ物は1件）＋画像", broughtPropertyCount(["https://suumo.jp/a/?x=1", "https://suumo.jp/a/?x=2", "[画像] 物件情報", "ここ"]) === 2);
  t("2段の他の質問: 確認の約束でも費用の問いは約束が答え", twoStageOtherQuestions("ここの初期費用いくらですか？", "check").length === 0);
}
// 2026-10-07 5巡目: 室内写真の依頼（S11）は手元に室内イメージがあれば AIX を直接・無ければ撮影の約束
{
  const s11 = { ...base, finalAix: "property_check_result", decisionSource: "signal:scene_S11_room_photo", customerText: "この部屋の中って写真もらう事とかってできますか？" };
  t("室内写真・手元にある → AIX のまま", resolveTwoStage({ ...s11, roomPhoto: { atHand: true } }) === null);
  const v = resolveTwoStage({ ...s11, roomPhoto: { atHand: false } });
  t("室内写真・手元にない → 撮影の約束", v?.source === "rule:two_stage_promise(room_photo_shoot)" && /撮影出来次第/.test(v?.direction ?? ""));
  t("室内写真の印が無い時（旧）→ 質問の答えの約束", resolveTwoStage(s11)?.source === "rule:two_stage_promise(check_question)");
}
// 2026-10-07 5巡目: 条件が変わった番は売上サポの候補があっても約束の文を先に（brain-core の pickupReady を外す判定）
t("条件の言い直し（area_change）→ 変わった", conditionChangedThisTurn("area_change", "question"));
t("場面が conditions（「塚本駅、加島駅では同じ価格帯の物件ありますか？」）→ 変わった", conditionChangedThisTurn(null, "conditions"));
t("ピックアップの依頼だけ（pickup_request）・場面が質問 → 変わっていない", !conditionChangedThisTurn("pickup_request", "question"));
// 10巡目（10/08）: お礼・了承だけでない番の物件の AIX は、候補があっても・前の約束/合図でも約束の返信（正解の表 6/26〜: 条件の番 竹内さん 約束 126／AIX 5）
t("10巡目: 条件の番・売上サポに候補あり（pickupReady）でも ackOnly=false → 約束の返信", resolveTwoStage({ ...base, finalAix: "property_send", pickupReady: true, ackOnly: false })?.source === "rule:two_stage_promise(pickup_unless_ack)");
for (const src of ["promise:pickup", "signal:pending_pickup"]) t(`10巡目: 別の話の番の ${src} → 約束の返信（AIX を立てない）`, resolveTwoStage({ ...base, finalAix: "property_send", decisionSource: src, pickupReady: true, ackOnly: false })?.kind === "pickup");
t("10巡目: お礼・了承だけの番（ackOnly=true）は今まで通り（候補あり→AIX）", resolveTwoStage({ ...base, finalAix: "property_send", pickupReady: true, ackOnly: true }) === null);
t("10巡目: お礼・了承だけの番・約束の直後 → AIX のまま", resolveTwoStage({ ...base, finalAix: "property_send", decisionSource: "promise:pickup", ackOnly: true, ackRightAfterPromise: true }) === null);
t("10巡目: ackOnly を渡さない呼び出しは今まで通り", resolveTwoStage({ ...base, finalAix: "property_send", pickupReady: true }) === null);
t("10巡目: 物件オススメも同じ", resolveTwoStage({ ...base, finalAix: "property_recommendation", pickupReady: true, ackOnly: false })?.kind === "pickup");
t("10巡目: 確認・見積の約束を果たす promise:check／promise:estimate は触らない", resolveTwoStage({ ...base, finalAix: "property_send", decisionSource: "promise:estimate", pickupReady: true, ackOnly: false }) === null);
t("10巡目: 物件確認した は対象外（今まで通り）", resolveTwoStage({ ...base, finalAix: "property_check_result", decisionSource: "promise:check", ackOnly: false }) === null);
{
  const prev = process.env.TWO_STAGE_PICKUP_UNLESS_ACK; process.env.TWO_STAGE_PICKUP_UNLESS_ACK = "off";
  t("10巡目: TWO_STAGE_PICKUP_UNLESS_ACK=off で旧（候補あり→AIX）", resolveTwoStage({ ...base, finalAix: "property_send", pickupReady: true, ackOnly: false }) === null);
  if (prev === undefined) delete process.env.TWO_STAGE_PICKUP_UNLESS_ACK; else process.env.TWO_STAGE_PICKUP_UNLESS_ACK = prev;
}
// 10/09 (d) 型（q095 q100 q105）: 約束の直後の「よろしく」の番で約束を果たす AIX はそのまま
for (const aix of ["estimate_sheet", "property_check_result"]) for (const src of ["llm", "promise:estimate", "promise:check"]) t(`(d) 約束の直後・${aix}（${src}）→ AIX のまま`, resolveTwoStage({ ...base, finalAix: aix, decisionSource: src, ackRightAfterPromise: true }) === null);
t("(d) 約束の直後でなければ今まで通り", resolveTwoStage({ ...base, finalAix: "estimate_sheet", decisionSource: "promise:estimate", ackRightAfterPromise: false }) === resolveTwoStage({ ...base, finalAix: "estimate_sheet", decisionSource: "promise:estimate" }));
{ const prev = process.env.TWO_STAGE_ACK_FULFIL; process.env.TWO_STAGE_ACK_FULFIL = "off";
  t("(d) TWO_STAGE_ACK_FULFIL=off で旧", JSON.stringify(resolveTwoStage({ ...base, finalAix: "estimate_sheet", decisionSource: "promise:estimate", ackRightAfterPromise: true })) === JSON.stringify(resolveTwoStage({ ...base, finalAix: "estimate_sheet", decisionSource: "promise:estimate" })));
  if (prev === undefined) delete process.env.TWO_STAGE_ACK_FULFIL; else process.env.TWO_STAGE_ACK_FULFIL = prev; }
// 2026-10-15 軸の直し: 確認の約束の文はブレインの about で決める（語の網より先）
t("軸: about=viewing_day（駐車場は近くのパーキング？）→ 聞かれた事に答える（募集状況の約束にしない）", resolveTwoStage({ ...base, finalAix: "property_check_result", customerText: "駐車場は近くのパーキングでよろしいですか？", askAbout: "viewing_day" })?.source === "rule:two_stage_promise(check_question)");
t("軸: about=vacancy は「空いて」の語が無くても募集状況の約束", resolveTwoStage({ ...base, finalAix: "property_check_result", customerText: "こちらどうですか？", askAbout: "vacancy" })?.keyTopic === "募集状況を確認する約束");
{ const prev = process.env.TWO_STAGE_AXIS; process.env.TWO_STAGE_AXIS = "off";
  t("軸: TWO_STAGE_AXIS=off は語の網（「どうですか？」は聞かれた事への答え）", resolveTwoStage({ ...base, finalAix: "property_check_result", customerText: "こちらどうですか？", askAbout: "vacancy" })?.source === "rule:two_stage_promise(check_question)");
  if (prev === undefined) delete process.env.TWO_STAGE_AXIS; else process.env.TWO_STAGE_AXIS = prev; }

// 2026-10-15（q155）: 今日の約束のうち、後で果たした物（御見積書を送った・確認の結果を伝えた）は「同じ件の2通目」に数えない
{ const now = Date.parse("2026-10-15T07:00:00+09:00"); const at = (h: number) => new Date(now - h * 3600_000).toISOString();
  t("今日の見積の約束を後で果たした（初期費用：〇〇円の束）→ 数えない", JSON.stringify(promiseKindsToday([{ text: "初期費用確認出来次第、最大限割引させていただいたお見積書お送りさせていただきます！！", createdAt: at(4) }, { text: "【〇〇】初期費用さらに🌟68,000円割引させて頂き 初期費用：274,965円", createdAt: at(3.9) }], now)) === "[]");
  t("今日の見積の約束がまだ果たされていない → 数える", JSON.stringify(promiseKindsToday([{ text: "最大限割引させていただいたお見積書作成しお送りさせて頂きます！！", createdAt: at(2) }], now)) === '["estimate"]');
  t("今日の確認の約束の後に確認の結果を伝えた → 数えない", JSON.stringify(promiseKindsToday([{ text: "募集状況確認させていただきます！！確認出来次第ご連絡させて頂きます！！", createdAt: at(3) }, { text: "管理会社に確認しましたところ、現在募集中です！！", createdAt: at(2) }], now)) === "[]");
  const prev = process.env.TWO_STAGE_SAME_DAY_OPEN_ONLY; process.env.TWO_STAGE_SAME_DAY_OPEN_ONLY = "off";
  t("TWO_STAGE_SAME_DAY_OPEN_ONLY=off は前の形（果たしても数える）", JSON.stringify(promiseKindsToday([{ text: "最大限割引させていただいたお見積書作成しお送りさせて頂きます！！", createdAt: at(4) }, { text: "初期費用：274,965円", createdAt: at(3.9) }], now)) === '["estimate"]');
  if (prev === undefined) delete process.env.TWO_STAGE_SAME_DAY_OPEN_ONLY; else process.env.TWO_STAGE_SAME_DAY_OPEN_ONLY = prev; }
// 2026-10-18 竹内さん 10/16: 古い資料（届いて7日以上）の見積依頼は先に最新の募集状況を確認する旨
{ const v = resolveTwoStage({ ...base, finalAix: "estimate_sheet", estimateTarget: "エスリード難波", estimateMaterialAgeDays: 9 });
  t("資料が9日前 → 一度最新の募集状況を確認させて頂き…御見積書の約束", v?.source === "rule:two_stage_promise(estimate_stale)" && /一度最新の募集状況を確認させて頂き/.test(v?.direction ?? ""));
  t("資料が3日前 → 今まで通りの見積の約束", resolveTwoStage({ ...base, finalAix: "estimate_sheet", estimateTarget: "エスリード難波", estimateMaterialAgeDays: 3 })?.source === "rule:two_stage_promise(estimate)");
  process.env.ESTIMATE_STALE_RECHECK = "off";
  t("ESTIMATE_STALE_RECHECK=off → 今まで通り", resolveTwoStage({ ...base, finalAix: "estimate_sheet", estimateTarget: "エスリード難波", estimateMaterialAgeDays: 9 })?.source === "rule:two_stage_promise(estimate)");
  delete process.env.ESTIMATE_STALE_RECHECK; }
// 2026-10-28 調べの #2（🎀）: お礼・了承だけで問いの無い番は、軸（猫）が聞いた事でも約束の返信にしない（TWO_STAGE_ACK_NO_CHECK=on）
{ const v0 = { ...base, finalAix: "property_check_result", customerText: "かしこまりました！ありがとうございます", askAbout: "pet", ackOnly: true };
  t("off: お礼だけでも今まで通り check の返信", resolveTwoStage(v0)?.kind === "check");
  process.env.TWO_STAGE_ACK_NO_CHECK = "on";
  t("on: お礼だけ・問いなし → AIX のまま（約束しない）", resolveTwoStage(v0) === null);
  t("on: 問いのある番は今まで通り", resolveTwoStage({ ...v0, customerText: "2件とも猫OKですか？", ackOnly: false })?.kind === "check");
  delete process.env.TWO_STAGE_ACK_NO_CHECK; }
// 2026-11-05 作業員1（8959・q212）: ピックアップの約束の直後のお礼・スタンプは、LLM の物件の AIX も汎用の分岐で2段にしない（TWO_STAGE_STAMP_ACK=on の時だけ）
{ const v = { ...base, finalAix: "property_send", ackOnly: true, customerText: "[スタンプ]" };
  t("off: 約束の直後のスタンプでも今まで通り2段（pickup）", resolveTwoStage({ ...v, openPickupPromise: true })?.kind === "pickup");
  process.env.TWO_STAGE_STAMP_ACK = "on";
  t("on: 開いているピックアップの約束＋お礼だけ → AIX のまま", resolveTwoStage({ ...v, openPickupPromise: true }) === null);
  t("on: 約束の直後（ackRightAfterPromise）→ AIX のまま", resolveTwoStage({ ...v, ackRightAfterPromise: true }) === null);
  t("on: 約束が無いお礼だけは今まで通り2段", resolveTwoStage(v)?.kind === "pickup");
  t("on: お礼でない番は今まで通り2段", resolveTwoStage({ ...v, ackOnly: false, openPickupPromise: true, customerText: "もっと広い部屋ありますか" })?.kind === "pickup");
  delete process.env.TWO_STAGE_STAMP_ACK; }
// 2027-01-02 作業員W2（#2253 の5歩目・on にする前の関所 ①）: 2段の分かれ道に来た番の試験の印。スイッチを除いた条件で off でも on でも同じ番に立ち、答えは変えない
{ const v = { ...base, finalAix: "property_send", ackOnly: true, customerText: "[スタンプ]", openPickupPromise: true };
  const mOff: Record<string, number> = {}; const offV = resolveTwoStage({ ...v, marks: mOff });
  t("印 stamp_ack: off でも分かれ道に来た番に立つ", mOff.two_stage_stamp_ack === 1, JSON.stringify(mOff));
  t("印 stamp_ack: 入れ物を渡しても off の答えは同じ", JSON.stringify(offV) === JSON.stringify(resolveTwoStage(v)));
  process.env.TWO_STAGE_STAMP_ACK = "on";
  const mOn: Record<string, number> = {}; t("印 stamp_ack: on も同じ番に立ち AIX のまま", resolveTwoStage({ ...v, marks: mOn }) === null && mOn.two_stage_stamp_ack === 1);
  delete process.env.TWO_STAGE_STAMP_ACK;
  const mNo: Record<string, number> = {}; resolveTwoStage({ ...v, openPickupPromise: false, marks: mNo });
  t("印 stamp_ack: 約束が無いお礼だけには立たない", mNo.two_stage_stamp_ack === undefined, JSON.stringify(mNo)); }
{ const v0 = { ...base, finalAix: "property_check_result", customerText: "かしこまりました！ありがとうございます", askAbout: "pet", ackOnly: true };
  const mOff: Record<string, number> = {}; const offV = resolveTwoStage({ ...v0, marks: mOff });
  t("印 ack_no_check: off でも問いの無いお礼だけの番に立ち答えは同じ", mOff.two_stage_ack_no_check === 1 && JSON.stringify(offV) === JSON.stringify(resolveTwoStage(v0)), JSON.stringify(mOff));
  const mQ: Record<string, number> = {}; resolveTwoStage({ ...v0, customerText: "2件とも猫OKですか？", ackOnly: false, marks: mQ });
  t("印 ack_no_check: 問いのある番には立たない", mQ.two_stage_ack_no_check === undefined, JSON.stringify(mQ));
  process.env.TWO_STAGE_ACK_NO_CHECK = "on";
  const mOn: Record<string, number> = {}; t("印 ack_no_check: on も同じ番に立ち AIX のまま", resolveTwoStage({ ...v0, marks: mOn }) === null && mOn.two_stage_ack_no_check === 1);
  delete process.env.TWO_STAGE_ACK_NO_CHECK; }
// 2026-11-05 作業員7（弱い所 349・q333）: 審査の問い（S3）でブレインが返信と決めた番は check_question で書き換えない（TWO_STAGE_SCREENING_NO_REWRITE=on の時だけ）
{ const v = { ...base, finalAix: "property_check_result", customerText: "ここって私、審査的には通りそうですかね?！", screeningBrainReply: true };
  t("off: 今まで通り check_question の2段", resolveTwoStage(v)?.source === "rule:two_stage_promise(check_question)");
  process.env.TWO_STAGE_SCREENING_NO_REWRITE = "on";
  t("on: 審査の問い＋ブレインの返信 → 書き換えない（null）", resolveTwoStage(v) === null);
  t("on: 印が無い番は今まで通り", resolveTwoStage({ ...v, screeningBrainReply: false })?.source === "rule:two_stage_promise(check_question)");
  t("on: 空き・募集の問いは今まで通り（check）", resolveTwoStage({ ...v, customerText: "ここまだ空いてますか？" })?.kind === "check");
  delete process.env.TWO_STAGE_SCREENING_NO_REWRITE; }
// 2026-11-06 作業員7（弱い所 351・q055）: 送った物件への「気になります」だけでブレインが返信と決めた番は check_question で書き換えない（TWO_STAGE_SENT_REACTION_NO_REWRITE=on の時だけ）
{ const v = { ...base, finalAix: "property_check_result", customerText: "ありがとうございます！\nアーバネックス気になります！", askAbout: "reaction_to_sent", sentReactionBrainReply: true };
  process.env.TWO_STAGE_SENT_REACTION_NO_REWRITE = "off";
  const off = resolveTwoStage(v);
  t("off: 送った物件への反応は今まで通り check_question の2段", off?.source === "rule:two_stage_promise(check_question)");
  process.env.TWO_STAGE_SENT_REACTION_NO_REWRITE = "on";
  t("on: 送った物件への反応＋ブレインの返信 → 書き換えない（null）", resolveTwoStage(v) === null);
  t("on: 印が無い番は今まで通り", resolveTwoStage({ ...v, sentReactionBrainReply: false })?.source === "rule:two_stage_promise(check_question)");
  t("on: 空き・募集の問いは今まで通り（check）", resolveTwoStage({ ...v, askAbout: "vacancy", customerText: "ここまだ空いてますか？" })?.kind === "check");
  delete process.env.TWO_STAGE_SENT_REACTION_NO_REWRITE; }
// 2027-01-02 統括役（#2307・AIX_SET_ACK_TURN）: 約束の返信は済み・お客様はお礼だけ＝どの2段も言い直しになるので当てない
{ const v = { ...base, finalAix: "property_send", customerText: "ありがとうございます！よろしくお願いします", askAbout: "search_condition" };
  const before = resolveTwoStage(v);
  t("約束の返信が済みの番: 印があれば2段にしない（null）・無ければ今まで通り", resolveTwoStage({ ...v, aixSetKeep: true }) === null && JSON.stringify(resolveTwoStage({ ...v, aixSetKeep: false })) === JSON.stringify(before), JSON.stringify(before)); }
// 2026-11-10 q118: 初回の守りが条件ヒアリングをピックアップに変えた番（spec q118 の文）
{ const q118 = "お久しぶりです。12月中旬までに引っ越したいのですが、期間短いですが可能でしょうか？難波周辺で家賃7万円まで、バストイレ別希望です";
  t("初回の条件そろい: 既定 off は作らない", firstContactReadyPickupTwoStage(q118, {}) === null);
  const v = firstContactReadyPickupTwoStage(q118, { FIRST_CONTACT_READY_TWO_STAGE: "on" });
  t("初回の条件そろい: on はピックアップの約束の2段", v?.kind === "pickup", JSON.stringify(v)); }
console.log(`\n合計: ${pass}/${pass + fail}`); if (fail) process.exit(1);
