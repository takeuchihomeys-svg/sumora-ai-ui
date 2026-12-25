// npx tsx app/lib/__tests__/takeuchi-answers-1224.test.ts
// 2026-12-24 作業員W1（竹内さんの選択式の答えの当てはめ・合成の値だけ）:
//   c6b63c7d 一晩空いた続きの番の挨拶（GREETING_OVERNIGHT_CONTINUATION）・ed425c2f 久しぶりのお客様の書き出し（RETURNING_OPENING_WIDE）・
//   ad98546a 段落の空行を長さで（REPLY_BREAKS_BY_LENGTH）。どれも既定 off（off は今と同じ答え）
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { overnightContinuation, aixContinuationSkip, resolveGreeting, overnightGreetingFixup, isReturningAfterLongOpening, enforceOpening, greetingOvernightContinuationOn, returningOpeningWideOn } from "../greeting";
import { breaksByLength, breaksOfBubble, bubbleChars, replyBreaksByLengthOn, BREAK_LONG_CHARS } from "../reply-breaks";
import { splitDraftBubbles } from "../draft-bubbles";
import { resolvedViewingInviteApplies, resolvedViewingInviteOn, resolvedViewingInviteLine, RESOLVED_VIEWING_INVITE_TEXT, buildStanceNote } from "../reply-context";

let n = 0;
const t = (name: string, ok: boolean, info?: unknown) => { n++; if (!ok) { console.error("NG:", name, info ?? ""); process.exitCode = 1; } };
const J = (s: string) => new Date(`${s}+09:00`).toISOString();
const at = (s: string) => Date.parse(`${s}+09:00`);

// ── c6b63c7d 一晩空いた続きの番 ──────────────────────────────────────────
const cont = [
  { sender: "staff", text: "お部屋お送りさせて頂きます！！", createdAt: J("2026-12-23T20:00:00") },
  { sender: "customer", text: "ありがとうございます、こちらの初期費用はどのくらいですか？", createdAt: J("2026-12-23T21:00:00") },
];
t("翌朝9時（12時間空き）＝一晩空いた", overnightContinuation(cont, at("2026-12-24T09:00:00")) === true);
t("0時15分（3時間空き）＝空いていない", overnightContinuation(cont, at("2026-12-24T00:15:00")) === false);
t("同じ日の23時半＝翌日でない", overnightContinuation(cont, at("2026-12-23T23:30:00")) === false);
t("翌朝5時（8時間ちょうど）＝一晩空いた", overnightContinuation(cont, at("2026-12-24T05:00:00")) === true);
t("翌朝4時59分（8時間未満）＝空いていない", overnightContinuation(cont, at("2026-12-24T04:59:00")) === false);
const contMorning = [...cont, { sender: "customer", text: "あとペットは大丈夫ですか？", createdAt: J("2026-12-24T08:00:00") }];
t("夜に続け翌朝また1通（21時→8時の11時間）＝一晩空いた", overnightContinuation(contMorning, at("2026-12-24T09:00:00")) === true);
const contLive = [...cont, { sender: "customer", text: "すみません、もう1つ質問です", createdAt: J("2026-12-23T23:55:00") }];
t("0時前まで続いて0時10分に返す＝空いていない", overnightContinuation(contLive, at("2026-12-24T00:10:00")) === false);
const contSticker = [...cont, { sender: "customer", text: "[スタンプ]", createdAt: J("2026-12-24T03:00:00") }];
t("スタンプだけの発言は空きを割らない", overnightContinuation(contSticker, at("2026-12-24T08:00:00")) === true);
const newDay = [cont[0], { ...cont[1], createdAt: J("2026-12-24T07:00:00") }];
t("お客様の発言が別の日（続きの番でない）＝対象外", overnightContinuation(newDay, at("2026-12-24T09:00:00")) === false);
t("初回（こちらの文が無い）＝対象外", overnightContinuation([cont[1]], at("2026-12-24T09:00:00")) === false);

const ON = { GREETING_OVERNIGHT_CONTINUATION: "on" };
t("スイッチ: 既定 off・=on で on", greetingOvernightContinuationOn({}) === false && greetingOvernightContinuationOn(ON) === true);
const greet = (msgs: typeof cont, now: number) => resolveGreeting({ customerName: "YUMA", isFirstEverReply: false, alreadyGreetedToday: false, recentMessages: msgs, jstHour: new Date(now + 9 * 3_600_000).getUTCHours(), now, isSubstantive: () => true, customerKind: null });
const withEnv = <T,>(env: Record<string, string>, f: () => T): T => { const keep: Record<string, string | undefined> = {}; for (const k of Object.keys(env)) { keep[k] = process.env[k]; process.env[k] = env[k]; } try { return f(); } finally { for (const k of Object.keys(env)) { if (keep[k] === undefined) delete process.env[k]; else process.env[k] = keep[k]; } } };
{
  const off = greet(cont, at("2026-12-24T09:00:00"));
  t("off: 今と同じ（続きの番＝挨拶なし）", off.kind === "none", off.reason);
  const on = withEnv(ON, () => greet(cont, at("2026-12-24T09:00:00")));
  t("on: 翌朝は「YUMAさんお世話になっております！！」を必ず", on.kind === "standard" && on.openingLine === "YUMAさんお世話になっております！！" && on.enforce === true && /一晩空いた/.test(on.reason), on);
  const onMid = withEnv(ON, () => greet(cont, at("2026-12-24T00:15:00")));
  t("on: 0時15分の続きは今まで通り挨拶なし", onMid.kind === "none", onMid.reason);
}
// 返信（resolveGreeting）と AIX の本体・2通目（aixContinuationSkip）は同じ線（送る時刻ごとに並べて食い違い0）
for (const msgs of [cont, contMorning, contLive, newDay]) for (const hm of ["00:10", "00:15", "04:59", "05:00", "08:32", "09:00", "16:36", "23:30"]) {
  const now = at(`2026-12-24T${hm}:00`);
  if (now < Date.parse(msgs[msgs.length - 1].createdAt)) continue;
  for (const env of [{}, ON]) {
    const reply = withEnv(env as Record<string, string>, () => greet(msgs, now));
    const aixSkip = aixContinuationSkip(msgs, env, now);
    t(`同じ線 ${hm} ${JSON.stringify(env)}`, (reply.kind === "none") === aixSkip || (!aixSkip && reply.kind === "standard"), { hm, env, kind: reply.kind, aixSkip });
  }
}
t("AIX: off は今と同じ（続きの番は省く）", aixContinuationSkip(cont, {}, at("2026-12-24T09:00:00")) === true);
t("AIX: on・翌朝は省かない", aixContinuationSkip(cont, ON, at("2026-12-24T09:00:00")) === false);
t("AIX: on・0時15分は省く", aixContinuationSkip(cont, ON, at("2026-12-24T00:15:00")) === true);

// 送る前の時刻で下書きに挨拶を足す（足すだけ・字は消さない）
{
  const draft = "かしこまりました！！\n初期費用は管理会社に確認させて頂きます！！";
  const r = overnightGreetingFixup(draft, cont, at("2026-12-24T09:10:00"), "YUMAさん");
  t("前の晩の下書きに翌朝挨拶を足す", r.added && r.text === "YUMAさんお世話になっております！！\nかしこまりました！！\n初期費用は管理会社に確認させて頂きます！！", r);
  t("足した後も元の字は全部残る", r.text.includes(draft));
  t("0時15分は足さない", !overnightGreetingFixup(draft, cont, at("2026-12-24T00:15:00"), "YUMAさん").added);
  const talked = [...cont, { sender: "staff", text: "YUMAさん本日内覧の件でご連絡させて頂きました！！", createdAt: J("2026-12-24T08:50:00") }, { sender: "customer", text: "ありがとうございます、もう1つ質問です", createdAt: J("2026-12-24T08:55:00") }];
  t("今日こちらが会話文を送った後は足さない", !overnightGreetingFixup(draft, talked, at("2026-12-24T09:10:00"), "YUMAさん").added);
  const ack = [cont[0], { sender: "customer", text: "ありがとうございます！", createdAt: J("2026-12-23T21:00:00") }];
  t("了承・お礼だけの番は足さない（10/09 の省いてよい番）", !overnightGreetingFixup("はい😊！！", ack, at("2026-12-24T09:10:00"), "YUMAさん").added);
  t("頭にお詫びの行がある下書きは触らない", !overnightGreetingFixup("ご連絡遅くなり申し訳御座いません！！\n確認させて頂きます！！", cont, at("2026-12-24T09:10:00"), "YUMAさん").added);
  t("頭に挨拶がある下書きは触らない", !overnightGreetingFixup("YUMAさんお世話になっております！！\nかしこまりました！！", cont, at("2026-12-24T09:10:00"), "YUMAさん").added);
}

// ── ed425c2f 久しぶりのお客様 ────────────────────────────────────────────
t("ご無沙汰・以前借りた＝久しぶりの印", isReturningAfterLongOpening("ご無沙汰してます！以前お部屋借りさせてもらった者です") && isReturningAfterLongOpening("お久しぶりです、また引越しを考えていて"));
t("紹介・はじめましては当てない", !isReturningAfterLongOpening("はじめまして、お久しぶりに引越しします") && !isReturningAfterLongOpening("友人の紹介で、以前借りた人から聞きました"));
t("印の無いふつうの初回は当てない", !isReturningAfterLongOpening("梅田周辺で1Kを探しています"));
t("スイッチ: 既定 off", returningOpeningWideOn({}) === false && returningOpeningWideOn({ RETURNING_OPENING_WIDE: "on" }) === true);
{
  const first = [{ sender: "customer", text: "ご無沙汰してます！以前お部屋借りさせてもらった者ですが、また引越しを考えています", createdAt: J("2026-12-24T10:00:00") }];
  const g = (env: Record<string, string>) => withEnv(env, () => resolveGreeting({ customerName: "YUMA", isFirstEverReply: true, alreadyGreetedToday: false, recentMessages: first, jstHour: 10, now: at("2026-12-24T10:05:00"), isSubstantive: () => true, customerKind: null }));
  const off = g({});
  t("off: 今と同じ（初回の名乗り）", off.kind === "first", off.openingLine);
  const on = g({ RETURNING_OPENING_WIDE: "on" });
  t("on: 「YUMAさんお久しぶりです！！⏎お世話になっております！！」・初回の名乗りを剥がす", on.kind === "standard" && on.openingLine === "YUMAさんお久しぶりです！！\nお世話になっております！！" && on.stripFirstIntro === true && on.returningLong === true, on);
  const llm = "YUMAさんお久しぶりです！！\nはじめまして！！お部屋探しを担当させて頂きます山田と申します！！\nかしこまりました！！\n改めてご条件お伺いさせて頂きます！！";
  const e = enforceOpening(llm, on);
  t("出口: 決めの2行の挨拶が1回だけ・はじめましてと LLM のお久しぶりは剥がす", e.cleaned.startsWith("YUMAさんお久しぶりです！！\nお世話になっております！！\n") && (e.cleaned.match(/お久しぶり/g) ?? []).length === 1 && !/はじめまして|担当させて/.test(e.cleaned) && e.cleaned.includes("改めてご条件お伺いさせて頂きます！！"), e.cleaned);
  const plain = enforceOpening("YUMAさんお世話になっております！！\nかしこまりました！！", withEnv({}, () => resolveGreeting({ customerName: "YUMA", isFirstEverReply: false, alreadyGreetedToday: false, recentMessages: [{ sender: "staff", text: "お送りさせて頂きます！！", createdAt: J("2026-12-22T10:00:00") }, { sender: "customer", text: "質問です", createdAt: J("2026-12-24T10:00:00") }], jstHour: 10, now: at("2026-12-24T10:05:00"), isSubstantive: () => true, customerKind: null })));
  t("1行の挨拶の出口は今と同じ（名前を重ねない）", plain.cleaned.startsWith("YUMAさんお世話になっております！！\n") && (plain.cleaned.match(/YUMAさん/g) ?? []).length === 1, plain.cleaned);
}

// ── ad98546a 段落の空行を長さで ──────────────────────────────────────────
t("スイッチ: 既定 off", replyBreaksByLengthOn({}) === false && replyBreaksByLengthOn({ REPLY_BREAKS_BY_LENGTH: "on" }) === true);
const nonWs = (s: string) => s.replace(/[\s　⁣]/g, "");
{
  const short = "かしこまりました！！\n\n確認させて頂きます！！\n\n何卒よろしくお願い致します😊！！";
  const r = breaksOfBubble(short);
  t("140字未満は空行を詰める", r.text === "かしこまりました！！\n確認させて頂きます！！\n何卒よろしくお願い致します😊！！" && !!r.change, r);
  t("詰めても字は同じ", nonWs(r.text) === nonWs(short));
  const intro = "はじめまして😊！！\nYUMAさんのお部屋探しを担当させて頂きます山田と申します！！\n\nご条件お伺いさせて頂きます！！";
  t("初回の名乗りの通は短くても詰めない", breaksOfBubble(intro).text === intro);
  const longBody = "かしこまりました！！\n" + "ご希望のエリアで駅から徒歩10分以内のお部屋を中心に、初期費用も最大限割引させて頂いた形でお探しさせて頂きます！！".repeat(2) + "\n新着のお部屋も随時確認させて頂きます！！\n何卒よろしくお願い致します😊！！";
  const long = `YUMAさんお世話になっております！！\n${longBody}`;
  t("合成の長い通は140字以上", bubbleChars(long) >= BREAK_LONG_CHARS);
  const lr = breaksOfBubble(long);
  t("140字以上で空行が無ければ挨拶の行の後に1行あける", lr.text === `YUMAさんお世話になっております！！\n\n${longBody}` && !!lr.change, lr);
  t("空行を足しても字は同じ", nonWs(lr.text) === nonWs(long));
  t("同じ関数を2回掛けても同じ答え", breaksOfBubble(lr.text).text === lr.text && breaksOfBubble(r.text).text === r.text);
  const longBlank = `YUMAさんお世話になっております！！\n${longBody.replace("\n新着", "\n\n新着")}`;
  // 2026-12-24 竹内さんの答え 238d40e8（挨拶の行の後は必ず）で線が変わった: ほかに空行があっても挨拶の直後が詰まっていれば1行あける・ほかの空行はそのまま
  t("140字以上で空行がある通も挨拶の直後は1行あける（238d40e8）・ほかの空行はそのまま", breaksOfBubble(longBlank).text === longBlank.replace("お世話になっております！！\n", "お世話になっております！！\n\n"), breaksOfBubble(longBlank));
  const longNoGreet = longBody;
  t("140字以上でも挨拶の行が無い通は触らない（段の細部は問いへ）", bubbleChars(longNoGreet) < BREAK_LONG_CHARS || breaksOfBubble(longNoGreet).text === longNoGreet);
  const two = "かしこまりました！！\n募集状況確認させて頂きます！！\n\nあわせまして梅田周辺全域からもお部屋ピックアップさせて頂きます！！\n\n何卒よろしくお願い致します😊！！";
  const sp = splitDraftBubbles(two);
  t("画面で2通に分かれる合成の下書き", !!sp, sp);
  const tr = breaksByLength(two);
  t("2通に分かれる時は1通ずつ詰める（分かれ目の空白は元のまま）", tr.text === "かしこまりました！！\n募集状況確認させて頂きます！！\n\nあわせまして梅田周辺全域からもお部屋ピックアップさせて頂きます！！\n何卒よろしくお願い致します😊！！" && tr.changes.length === 1, tr);
  t("2通に分かれた後も画面の分け方は同じ", JSON.stringify(splitDraftBubbles(tr.text)?.map((x) => x.split("\n")[0])) === JSON.stringify(sp?.map((x) => x.split("\n")[0])));
  t("空の下書きはそのまま", breaksByLength("").text === "" && breaksByLength("   ").changes.length === 0);
}

// ── cf7f0c86 物件の送付の後の質問だけの番・迷いが解けた時だけ内覧へ ──────────────
{
  type P = Parameters<typeof resolvedViewingInviteApplies>[0];
  type C = Parameters<typeof resolvedViewingInviteApplies>[1];
  const pairOf = (staff: string, customer: string, facts: Record<string, unknown> = {}) => ({ staff: { kind: staff }, customer: { kind: customer, secondary: [] }, ledger: { facts }, lastStaffText: "", ruleId: null, rule: null } as unknown as P);
  const none = { closer: "none", nanisotsu: false, text: "", reason: "質問回答で終える" } as C;
  t("スイッチ: 既定 off", resolvedViewingInviteOn({}) === false && resolvedViewingInviteOn({ VIEWING_INVITE_AFTER_RESOLVED: "on" }) === true);
  t("物件の送付の後の質問だけ＝当てる", resolvedViewingInviteApplies(pairOf("property_send", "question"), none));
  // 2026-12-24 作業員W1（竹内さんの決め c24c84f8・台帳 #1626）: 確認の結果「空いていました」の後の質問だけの番も同じく誘う
  t("確認の結果（募集中）の後の質問だけ＝当てる（c24c84f8）", resolvedViewingInviteApplies(pairOf("check_result", "question", { confirmationReportDetail: "募集中1件" }), none)
    && resolvedViewingInviteApplies(pairOf("check_result", "question", { confirmationReportDetail: "募集中1件・募集終了1件" }), none));
  t("確認の結果（物件ごとの結果なし・check_pattern available）の後も当てる", resolvedViewingInviteApplies(pairOf("check_result", "question", { confirmationReportPattern: "available" }), none));
  t("確認の結果が募集中でない・結果の記録が無い報告の後は当てない（空いていたと読めない）",
    !resolvedViewingInviteApplies(pairOf("check_result", "question", { confirmationReportDetail: "募集終了1件" }), none)
    && !resolvedViewingInviteApplies(pairOf("check_result", "question", { confirmationReportDetail: "申込あり1件・退去予定1件" }), none)
    && !resolvedViewingInviteApplies(pairOf("check_result", "question", { confirmationReportPattern: "unavailable" }), none)
    && !resolvedViewingInviteApplies(pairOf("check_result", "question"), none));
  t("確認の結果（募集中）の後でも、内覧が決まった・質問でない・締めの指定がある番は当てない",
    !resolvedViewingInviteApplies(pairOf("check_result", "question", { confirmationReportDetail: "募集中1件", viewingFlow: { stage: "confirmed", confirmed: true } }), none)
    && !resolvedViewingInviteApplies(pairOf("check_result", "positive", { confirmationReportDetail: "募集中1件" }), none)
    && !resolvedViewingInviteApplies(pairOf("check_result", "question", { confirmationReportDetail: "募集中1件" }), { ...none, closer: "open_door" } as C));
  t("ほかのこちらの番（見積・候補日）の後は当てない", !resolvedViewingInviteApplies(pairOf("estimate_send", "question", { confirmationReportDetail: "募集中1件" }), none) && !resolvedViewingInviteApplies(pairOf("viewing_invite", "question"), none));
  t("質問でない番（前向き・検討）は当てない（6bb6195c・fd949dd7 のまま）", !resolvedViewingInviteApplies(pairOf("property_send", "positive"), none) && !resolvedViewingInviteApplies(pairOf("property_send", "thinking"), none));
  t("締めの指定がある番は当てない", !resolvedViewingInviteApplies(pairOf("property_send", "question"), { ...none, closer: "open_door" } as C));
  t("内覧が決まった・済んだ・候補日のやり取り中は誘い直さない",
    !resolvedViewingInviteApplies(pairOf("property_send", "question", { viewingFlow: { stage: "confirmed", confirmed: true } }), none)
    && !resolvedViewingInviteApplies(pairOf("property_send", "question", { viewingFlow: { stage: "date_agreed", confirmed: false } }), none)
    && !resolvedViewingInviteApplies(pairOf("property_send", "question", { viewingFlow: { stage: "proposing", confirmed: false } }), none)
    && !resolvedViewingInviteApplies(pairOf("property_send", "question", { viewingDone: { appointment: {}, thankedAt: "x" } }), none));
  t("内覧の希望だけ（wished）は当てる（誘ってよい側）", resolvedViewingInviteApplies(pairOf("property_send", "question", { viewingFlow: { stage: "wished", confirmed: false } }), none));
  const line = resolvedViewingInviteLine();
  t("締めの行: 竹内さんの1行そのまま・条件つき・付けない時・日時は書かない", line.includes(RESOLVED_VIEWING_INVITE_TEXT) && /問題が無いと分かった時/.test(line) && /付けない/.test(line) && /日時・候補日は書かない/.test(line) && line.includes("cf7f0c86"));
  t("竹内さんの1行は final-check の条件節（よろしければ）に入る＝押し付けの点検に当たらない", /よろしければ/.test(RESOLVED_VIEWING_INVITE_TEXT) && !/でしょうか|ますか/.test(RESOLVED_VIEWING_INVITE_TEXT));
  const hedge = { allowance: "allow_tendency", summary: "テスト", customerSelfHedge: { yes: false, evidence: "" } } as unknown as Parameters<typeof buildStanceNote>[1];
  const opts = { customerName: "YUMA", customerText: "こちらのお部屋は1月中旬の入居に間に合いますか？" };
  const offNote = withEnv({}, () => buildStanceNote(pairOf("property_send", "question"), hedge, none, opts));
  const onNote = withEnv({ VIEWING_INVITE_AFTER_RESOLVED: "on" }, () => buildStanceNote(pairOf("property_send", "question"), hedge, none, opts));
  t("off: 締めの行は今と同じ（追加の締め文なし）", /🔚 締め: 追加の締め文なし/.test(offNote) && !offNote.includes(RESOLVED_VIEWING_INVITE_TEXT));
  t("on: 締めの行が条件つきの内覧の1行に差し替わる（1行だけ）", onNote.includes(RESOLVED_VIEWING_INVITE_TEXT) && !/🔚 締め: 追加の締め文なし/.test(onNote) && (onNote.match(/🔚/g) ?? []).length === 1);
  const otherOn = withEnv({ VIEWING_INVITE_AFTER_RESOLVED: "on" }, () => buildStanceNote(pairOf("check_result", "question", { confirmationReportDetail: "募集終了1件" }), hedge, none, opts));
  t("on でも当てない番（確認の結果が募集終了）は今と同じ", otherOn === withEnv({}, () => buildStanceNote(pairOf("check_result", "question", { confirmationReportDetail: "募集終了1件" }), hedge, none, opts)));
  const crOn = withEnv({ VIEWING_INVITE_AFTER_RESOLVED: "on" }, () => buildStanceNote(pairOf("check_result", "question", { confirmationReportDetail: "募集中1件" }), hedge, none, opts));
  t("on: 確認の結果（募集中）の後の質問も締めの行が条件つきの内覧の1行（1行だけ・c24c84f8）", crOn.includes(RESOLVED_VIEWING_INVITE_TEXT) && (crOn.match(/🔚/g) ?? []).length === 1 && crOn.includes("c24c84f8"));
}

// ── 名簿と触らない所 ──────────────────────────────────────────────────────
const stage = readFileSync(join(__dirname, "..", "switch-stage.ts"), "utf8");
for (const nm of ["GREETING_OVERNIGHT_CONTINUATION", "RETURNING_OPENING_WIDE", "REPLY_BREAKS_BY_LENGTH", "VIEWING_INVITE_AFTER_RESOLVED"]) {
  t(`段階の名簿に既定 off で載っている ${nm}`, new RegExp(`\\{ name: "${nm}", defaultStage: \\{ kind: "off" \\} \\}`).test(stage));
  t(`brain-core は触らない ${nm}`, !readFileSync(join(__dirname, "..", "brain-core.ts"), "utf8").includes(nm));
  t(`line-webhook-text は触らない ${nm}`, !readFileSync(join(__dirname, "..", "line-webhook-text.ts"), "utf8").includes(nm));
}
console.log(process.exitCode ? `takeuchi-answers-1224: NG（${n}本中）` : `takeuchi-answers-1224: ok（${n}本）`);
