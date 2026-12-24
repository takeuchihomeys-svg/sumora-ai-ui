// npx tsx app/lib/__tests__/takeuchi-answers-1224b.test.ts
// 2026-12-24 作業員W1（竹内さんの選択式の答え 2束目の当てはめ・合成の値だけ・本物の会話の値は使わない）:
//   238d40e8 140字以上の通は挨拶の行の後に必ず1行（REPLY_BREAKS_BY_LENGTH）・8ab7558d 2回目以降の何卒は通の終わり方で（NANISOTSU_BY_END_ROLE）・
//   14b7d9af／337c7690 見積の後のお礼の一手と「このお部屋探しの申込の経験」（ESTIMATE_NEXT_BY_STAGE）。どれも既定 off（off は今と同じ答え）
import assert from "node:assert/strict";
import { breaksOfBubble, breaksByLength } from "../reply-breaks";
import { endRoleOfSentence, nanisotsuByEndRole, applyNanisotsuByEndRole, nanisotsuEndRoleOn, NANISOTSU_LINE, NANISOTSU_END_ROLE_NOTE } from "../nanisotsu-end-role";
import { nanisotsuNote } from "../takeuchi-reply-form-r13";
import { buildStanceNote, fillPairPlaceholders, ES_NEXT_APPLY_CELL, NANISOTSU_TEXT } from "../reply-context";
import { appliedThisSearch, vacatingRoom, estimateNextStep, estimateNextByStageOn, applyOfferLiteral } from "../estimate-next-step";
import { STAGED_SWITCHES } from "../switch-stage";

let n = 0;
const t = (name: string, ok: boolean, info?: unknown) => { n++; if (!ok) { console.error("NG:", name, info ?? ""); process.exitCode = 1; } };
const withEnv = <T,>(env: Record<string, string>, f: () => T): T => { const keep: Record<string, string | undefined> = {}; for (const k of Object.keys(env)) { keep[k] = process.env[k]; process.env[k] = env[k]; } try { return f(); } finally { for (const k of Object.keys(env)) { if (keep[k] === undefined) delete process.env[k]; else process.env[k] = keep[k]; } } };
const pad = (s: string, k: number) => s + "家賃・間取り・エリアのご条件に合うお部屋を中心に".repeat(k);

// ── 238d40e8 挨拶の行の後は必ず1行（140字以上） ──────────────────────────────
{
  const body = pad("梅田まで1本で行ける沿線周辺全域から", 4) + "ピックアップさせて頂きます！！";
  const withBlankElsewhere = `YUMAさんお世話になっております！！\nご条件お送り頂きありがとうございます😊！！\n${body}\n\n何卒よろしくお願い致します！！`;
  const r = breaksOfBubble(withBlankElsewhere);
  t("ほかに空行があっても挨拶の直後が詰まっていれば1行あける（238d40e8）", r.text.startsWith("YUMAさんお世話になっております！！\n\nご条件お送り") && !!r.change, r);
  t("ほかの空行はそのまま（書き手に任せる）", r.text.endsWith(`${body}\n\n何卒よろしくお願い致します！！`));
  const already = `YUMAさんお世話になっております！！\n\nご条件お送り頂きありがとうございます😊！！\n${body}`;
  t("挨拶の後がもう空いていれば変えない", breaksOfBubble(already).change === null);
  const noGreet = `かしこまりました！！\n${body}\n何卒よろしくお願い致します！！`;
  t("挨拶の行が無い通は変えない（他の段の間は AI に任せる）", breaksOfBubble(noGreet).change === null);
  const twoLine = `YUMAさんお久しぶりです！！\nお世話になっております！！\n${body}`;
  const r2 = breaksOfBubble(twoLine);
  t("久しぶりの2行の挨拶は2行の後に1行", r2.text.startsWith("YUMAさんお久しぶりです！！\nお世話になっております！！\n\n") && !!r2.change, r2);
  const short = "YUMAさんお世話になっております！！\n\nかしこまりました！！\n確認させて頂きます！！";
  t("140字未満は今まで通り詰める", breaksOfBubble(short).text === "YUMAさんお世話になっております！！\nかしこまりました！！\n確認させて頂きます！！");
  t("2回掛けても同じ（冪等）", breaksByLength(breaksByLength(withBlankElsewhere).text).changes.length === 0);
}

// ── 8ab7558d 何卒は通の終わり方で ──────────────────────────────────────────
{
  t("スイッチ: 既定 off・=on で on", nanisotsuEndRoleOn({}) === false && nanisotsuEndRoleOn({ NANISOTSU_BY_END_ROLE: "on" }) === true);
  t("段の表に既定 off で載っている", STAGED_SWITCHES.some((s) => s.name === "NANISOTSU_BY_END_ROLE" && s.defaultStage.kind === "off") && STAGED_SWITCHES.some((s) => s.name === "ESTIMATE_NEXT_BY_STAGE" && s.defaultStage.kind === "off"));
  t("役目: 内覧へのお誘い", endRoleOfSentence("ご都合よろしいお日にちにお部屋ご案内させて頂きます😊！！") === "viewing_invite");
  t("役目: 申込へのお誘い", endRoleOfSentence("お気に召されましたらお申込しお部屋抑えさせて頂きます😊！！") === "apply_invite");
  t("役目: 確認の約束", endRoleOfSentence("管理会社に確認させて頂きます！！") === "check_promise" && endRoleOfSentence("確認出来次第ご連絡させて頂きます！！") === "check_promise");
  t("役目: 新着で続ける", endRoleOfSentence("新着でYUMAさんにオススメ出来るお部屋が募集に出次第お送りさせて頂きます！！") === "keep");
  t("役目: 探す約束", endRoleOfSentence("ご条件でしっかりピックアップしてお送りさせて頂きます！！") === "search_promise");
  t("役目: サポートの姿勢", endRoleOfSentence("ご満足頂けるお部屋が見つかるまで全力でサポートさせて頂きます😌！！") === "support");
  t("役目: 問いかけ・扉・答えは決めに無い", endRoleOfSentence("ご入居は何月頃をお考えでしょうか？") === "other" && endRoleOfSentence("気になる点出てきましたらいつでもお気軽にご連絡ください😌！！") === "other" && endRoleOfSentence("こちらのお部屋はペット可となります！！") === "other");

  const longSearch = pad("かしこまりました！！\n梅田まで1本で行ける沿線周辺全域から9万以内・1LDK", 5) + "ピックアップしお送りさせて頂きます！！";
  const shortSearch = "かしこまりました！！\nご条件でピックアップしお送りさせて頂きます！！";
  const cases: Array<[string, string, string]> = [
    ["誘いで終える通の何卒は外す", "かしこまりました！！\nご都合よろしいお日にちにお部屋ご案内させて頂きます😊！！\n何卒よろしくお願い致します！！", "かしこまりました！！\nご都合よろしいお日にちにお部屋ご案内させて頂きます😊！！"],
    ["確認の約束で終える通の何卒は外す", "かしこまりました！！\n管理会社に確認させて頂きます！！\n何卒よろしくお願い致します！！", "かしこまりました！！\n管理会社に確認させて頂きます！！"],
    ["了承だけの短い返事には付ける", "かしこまりました！！", `かしこまりました！！\n${NANISOTSU_LINE}`],
    ["新着で続ける通には付ける", "かしこまりました！！\n新着でオススメ出来るお部屋が募集に出次第お送りさせて頂きます！！", `かしこまりました！！\n新着でオススメ出来るお部屋が募集に出次第お送りさせて頂きます！！\n${NANISOTSU_LINE}`],
    ["探す約束の長い通（140字以上）には付ける", longSearch, `${longSearch}\n${NANISOTSU_LINE}`],
    ["探す約束の短い通（140字未満）の何卒は外す", `${shortSearch}\n何卒よろしくお願い致します！！`, shortSearch],
  ];
  for (const [name, src, want] of cases) {
    const r = applyNanisotsuByEndRole(src, { isFirstContact: false });
    t(name, r.text === want, { got: r.text, why: r.verdict?.why });
    t(`${name}（2回掛けても同じ）`, applyNanisotsuByEndRole(r.text, { isFirstContact: false }).change === null);
  }
  t("長さは何卒の行を除いて数える（足す・外すで線をまたがない）", nanisotsuByEndRole(`${longSearch}\n${NANISOTSU_LINE}`).chars === nanisotsuByEndRole(longSearch).chars);
  const keepShort = "かしこまりました！！\nご条件でピックアップしお送りさせて頂きます！！\n何卒よろしくお願い致します！！";
  t("初回は触らない", applyNanisotsuByEndRole(keepShort, { isFirstContact: true }).change === null);
  t("お手数の何卒（依頼で終える）は触らない", applyNanisotsuByEndRole("身分証の画像お送り頂けますと幸いです！！\nお手数おかけしますが何卒よろしくお願い致します！！", { isFirstContact: false }).change === null);
  t("文の中の何卒は触らない（外さない・重ねない）", applyNanisotsuByEndRole("かしこまりました！！\n新着でお送りさせて頂きますので何卒よろしくお願い致します！！", { isFirstContact: false }).change === null);
  t("決めに無い終わり方（扉）は触らない", applyNanisotsuByEndRole("はい😊！！\n気になる点出てきましたらいつでもお気軽にご連絡ください！！\n何卒よろしくお願い致します！！", { isFirstContact: false }).change === null);
  t("2通に分かれる下書きは後ろの通の長さで決める", (() => { const two = `かしこまりました！！\nこちらの3部屋の見積をお送りさせて頂きます！！\n\n物件ピックアップしました！！\n${shortSearch.split("\n")[1]}`; const v = nanisotsuByEndRole(two); return v.role === "search_promise" && v.chars < 140; })());

  t("入口の注記: off・初回は今まで通り", !nanisotsuNote({ scene: null, isFirstContact: false, ackOnly: false }, {}).includes("8ab7558d") && !nanisotsuNote({ scene: null, isFirstContact: true, ackOnly: false }, { NANISOTSU_BY_END_ROLE: "on" }).includes("8ab7558d"));
  t("入口の注記: on・2回目以降は通の終わり方の決め（全力でサポートの後は付けないの古い線を出さない）", (() => { const x = nanisotsuNote({ scene: null, isFirstContact: false, ackOnly: false }, { NANISOTSU_BY_END_ROLE: "on" }); return x === NANISOTSU_END_ROLE_NOTE && !/初回以外 27%/.test(x) && /140字以上/.test(x); })());

  const pair = { staff: { kind: "pickup_declared" }, customer: { kind: "condition_change", secondary: [] }, ledger: { facts: {} }, lastStaffText: "", ruleId: null, rule: null } as unknown as Parameters<typeof buildStanceNote>[0];
  const hedge = { allowance: "allow_tendency", summary: "テスト", customerSelfHedge: { yes: false, evidence: "" } } as unknown as Parameters<typeof buildStanceNote>[1];
  const withN = { closer: "none", nanisotsu: true, text: NANISOTSU_TEXT, reason: "直前で全力サポート済み→約束宣言＋何卒のみ" } as Parameters<typeof buildStanceNote>[2];
  const opts = { customerName: "YUMA", customerText: "家賃9万までで探してほしいです" };
  const off = withEnv({}, () => buildStanceNote(pair, hedge, withN, opts));
  const on = withEnv({ NANISOTSU_BY_END_ROLE: "on" }, () => buildStanceNote(pair, hedge, withN, { ...opts, isFirstContact: false }));
  const onFirst = withEnv({ NANISOTSU_BY_END_ROLE: "on" }, () => buildStanceNote(pair, hedge, withN, { ...opts, isFirstContact: true }));
  t("姿勢の🔚: off は今まで通り何卒を最終行に指定", off.includes(`「${NANISOTSU_TEXT}」`));
  t("姿勢の🔚: on・2回目以降は何卒を外して🙏の決めに任せる", !on.includes(`「${NANISOTSU_TEXT}」`) && /何卒は🙏の決め/.test(on), on);
  t("姿勢の🔚: on でも初回は今まで通り", onFirst === off);
}

// ── 14b7d9af／337c7690 見積の後のお礼の一手 ──────────────────────────────────
{
  t("スイッチ: 既定 off・=on で on", estimateNextByStageOn({}) === false && estimateNextByStageOn({ ESTIMATE_NEXT_BY_STAGE: "on" }) === true);
  t("申込の記録が無い＝経験なし", appliedThisSearch([], []).applied === false);
  t("今の案件で申込あり＝経験あり", appliedThisSearch([{ episode_no: 1, applied_at: "2026-12-01T00:00:00Z", result: "in_progress" }]).applied === true);
  t("審査落ちで区切った前の案件の申込も含む（このお部屋探しの中）", appliedThisSearch([
    { episode_no: 2, applied_at: null, result: "in_progress" },
    { episode_no: 1, applied_at: "2026-11-01T00:00:00Z", result: "lost", ended_at: "2026-11-10T00:00:00Z" },
  ]).applied === true);
  t("前回の契約者（成約した案件の申込）は含めない", appliedThisSearch([
    { episode_no: 2, applied_at: null, result: "in_progress" },
    { episode_no: 1, applied_at: "2026-05-01T00:00:00Z", result: "won", ended_at: "2026-05-20T00:00:00Z", won_at: "2026-05-20T00:00:00Z" },
  ], ["2026-05-02T00:00:00Z"]).applied === false);
  t("成約の後の今のお部屋探しの申込の記録（AIX【申込へ】等）は含む", appliedThisSearch([
    { episode_no: 1, applied_at: "2026-05-01T00:00:00Z", result: "won", ended_at: "2026-05-20T00:00:00Z", won_at: "2026-05-20T00:00:00Z" },
  ], ["2026-12-20T00:00:00Z"]).applied === true);
  t("成約の後の案件の申込（2番手で落ちた 等）は含む", appliedThisSearch([
    { episode_no: 3, applied_at: null, result: "in_progress" },
    { episode_no: 2, applied_at: "2026-12-01T00:00:00Z", result: "lost" },
    { episode_no: 1, applied_at: "2026-05-01T00:00:00Z", result: "won", won_at: "2026-05-20T00:00:00Z" },
  ]).applied === true);
  t("退去予定: 確認の結果が全部退去予定", vacatingRoom({ reportStatuses: ["vacating"], staffTexts: [] }).vacating === true && vacatingRoom({ reportStatuses: ["move_out_planned", "available"], staffTexts: [] }).vacating === false);
  t("退去予定: こちらの文に退去予定", vacatingRoom({ reportStatuses: [], staffTexts: ["こちらのお部屋は1月末退去予定のお部屋となります！！"] }).vacating === true);
  t("退去予定: 言葉が無ければ退去予定でない", vacatingRoom({ reportStatuses: [], staffTexts: ["こちらのお部屋は即入居可となります！！"] }).vacating === false);
  t("一手: 内覧まだ→内覧へ", estimateNextStep({ viewingDone: false, applied: false, vacating: false }).step === "viewing");
  t("一手: 内覧済み・申込まだ→申込へ", estimateNextStep({ viewingDone: true, applied: false, vacating: false }).step === "apply");
  t("一手: 申込の経験あり→申込へ", estimateNextStep({ viewingDone: false, applied: true, vacating: false }).step === "apply");
  t("一手: 退去予定でまだ見られない→内覧まだでも申込へ", estimateNextStep({ viewingDone: false, applied: false, vacating: true }).step === "apply");
  t("申込へのお誘い: 実送信の言い方・名前は呼びかけだけ", applyOfferLiteral("YUMA") === "YUMAさんお気に召されましたらお申込しお部屋抑えさせて頂きます😊！！" && applyOfferLiteral("") === "お気に召されましたらお申込しお部屋抑えさせて頂きます😊！！");
  const pair = { customerName: "YUMA", namedProperty: { matchedSent: false, count: 1, asWritten: null }, ledger: { facts: {}, summary: "" }, customer: { positive: null, object: null }, substance: { concerns: [] }, redo: "", ruleId: "ES_NEXT_APPLY" } as unknown as Parameters<typeof fillPairPlaceholders>[1];
  const ex = fillPairPlaceholders(ES_NEXT_APPLY_CELL.example, pair);
  t("セル ES_NEXT_APPLY: {applyOffer} が実送信の1文になる・内覧の打診を書かない", ex.includes("お申込しお部屋抑えさせて頂きます") && !/ご都合よろしいお日にち/.test(ex) && ES_NEXT_APPLY_CELL.mustInclude[0].detect.test(ex), ex);
  t("セル ES_NEXT_APPLY: 何卒なし（誘いで終える＝8ab7558d と同じ向き）", ES_NEXT_APPLY_CELL.nanisotsu === false && applyNanisotsuByEndRole(ex, { isFirstContact: false }).change === null);
}

assert.ok(n > 0);
console.log(process.exitCode ? `NG あり（${n}件中）` : `ok ${n}`);
