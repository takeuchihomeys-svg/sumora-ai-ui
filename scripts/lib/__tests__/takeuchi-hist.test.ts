// 2026-12-23 作業員W1（台帳 #1434・KB e7be4f09）: 竹内さんの番の行・傾向の地図・表の候補の部品（scripts/lib/takeuchi-hist.ts）の試験（作り物の番・DB なし）
// 実行: npx tsx scripts/lib/__tests__/takeuchi-hist.test.ts
import assert from "node:assert/strict";
import {
  burstSendsOf, flagsOf, flagSplitOf, lastMoveOf, mapExcludeOf, rotationPlanOf, routeOf, situationOf, sourceTableOf, srcPartsOf, tableItemOf, takeuchiTurnOf, trendMapOf, writerOf,
  MIN_N, SRC_EMPTY, SRC_NO_DECISION, TAKEUCHI_TABLE_BY, TAKEUCHI_TABLE_SOURCE, TAKEUCHI_TABLE_TAG, TABLE_SKIP,
  ALL_EST_PATHS, LLM_ESTIMATE_PATH, estimateCondOf, estimatePathsOf, estimateTableOf, hiraganaAckGap, isCheckEstPromiseWide, isEstOnlyPromise, mappedAixOf, prevMoveOf, takeuchiAgainstOf,
  type EstimateCond, type HistRow, type StaffMsg, type TakeuchiTurn,
} from "../takeuchi-hist";
import type { TurnClassLite } from "../realmiss-table";

let n = 0; const t = (name: string, ok: boolean) => { assert.ok(ok, name); n++; };
const T0 = Date.parse("2026-10-14T03:40:00.000Z");
const at = (min: number) => new Date(T0 + min * 60_000).toISOString();
const ms = (min: number) => T0 + min * 60_000;
const row = (id: number, o: Partial<HistRow>): HistRow => ({ id, conversation_id: `c${id}-aaaa-bbbb`, customer_turn_at: at(0), customer_last_at: at(0), conv_status: "proposing", verdict: "different", verdict_detail: {}, brain_reply_mode: "auto_reply", brain_action: "", scene_key: "返信:質問", draft_last: "承知しました！！", staff_texts: [], staff_aix: [], tpo_label: null, ...o });
const cls = (o: Partial<TurnClassLite>): TurnClassLite => ({ skip: null, staffRoute: "reply", aiRoute: "reply", cause: null, judgeMatch: true, writerTakeuchi: false, ...o });
const msg = (min: number, writer: string | null, aix = false, source: string | null = "device"): StaffMsg => ({ atMs: ms(min), writer, source, aix });

// ─── まとまりの送信の順 ───
const r1 = row(1, { staff_texts: [{ text: "確認いたします！！", at: at(3), burst: true }, { text: "翌日の文", at: at(900), burst: false }], staff_aix: [{ aix_type: "property_send", at: at(2), burst: true }] });
t("まとまりの送信は時刻の順（まとまりの外は入れない）", burstSendsOf(r1).map((s) => s.code).join() === "AIX:物件,手打ち");

// ─── 書き手 ───
t("手打ちの通の端末の印（同じ時刻）で竹内さん", writerOf(row(2, { staff_texts: [{ text: "a", at: at(3), burst: true }] }), [msg(3, "takeuchi")]).cls === "takeuchi_device");
t("最初の送信の印で決める（AIX の通は押した後の3分以内）・両方の端末なら mixed", (() => {
  const w = writerOf(r1, [msg(2.5, "employee", true), msg(3, "takeuchi")]);
  return w.cls === "employee_device" && w.mixed && w.basis === "messages";
})());
t("AIX の通が3分より後なら当てない→見張りの端末の印", (() => {
  const w = writerOf(row(3, { staff_aix: [{ aix_type: "estimate_sheet", at: at(2), burst: true }], verdict_detail: { staff_writer: "takeuchi", staff_writer_src: "device" } }), [msg(6, "employee", true)]);
  return w.cls === "takeuchi_device" && w.basis === "judge_device";
})());
t("端末の印が無い通・見張りの印が文の癖だけ → 書き手:たぶん", (() => {
  const w = writerOf(row(4, { staff_texts: [{ text: "a", at: at(3), burst: true }], verdict_detail: { staff_writer: "takeuchi", staff_writer_src: "style" } }), [msg(3, "takeuchi", false, "style")]);
  return w.cls === "takeuchi_style" && w.basis === "style";
})());
t("何も無ければ不明・AIX の通と手打ちの通は取り違えない", writerOf(row(5, { staff_texts: [{ text: "a", at: at(3), burst: true }] }), [msg(3, "takeuchi", true)]).cls === "unknown");

// ─── お客様の文の印 ───
const f1 = flagsOf("気になります！", { hasImage: false, firstTurn: false });
t("費用の語が無い→見積の見張りは返信に戻す", !f1.cost && f1.estimateGuardBlocks);
const f2 = flagsOf("こちら初期費用いくらですか", { hasImage: true, firstTurn: true });
t("物件の画像つきの費用の質問→見積の番（戻さない）・最初の番", f2.cost && !f2.estimateGuardBlocks && f2.media && f2.firstTurn);
t("まだ送っていない物件の費用→戻す（費用の語はある）", (() => { const f = flagsOf("他にも気になっている物件があるのでそちらも初期費用教えてください", { hasImage: false, firstTurn: false }); return f.cost && f.estimateGuardBlocks; })());
t("審査の相談（審査と相談が同じ文）", flagsOf("相談なのですが、今水商売をしていて審査通るか相談したいです", { hasImage: false, firstTurn: false }).screeningConsult);
t("審査の語だけ（相談でない）", (() => { const f = flagsOf("審査って厳しいですか？", { hasImage: false, firstTurn: false }); return f.screening && !f.screeningConsult; })());
t("URL は物件の印", flagsOf("https://suumo.jp/chintai/jnc_000/", { hasImage: false, firstTurn: false }).media);

// ─── 場面（ブレインの道に引きずられない） ───
t("TPO の内見調整→内覧調整", situationOf({ tpoLabel: "内見調整", customerText: "土曜いけます" }) === "内覧調整");
t("お客様の文の短い礼→短い了承・お礼", situationOf({ tpoLabel: null, customerText: "ありがとうございます！" }) === "短い了承・お礼");
t("申込以降の状態→対象外:申込以降", situationOf({ convStatus: "screening", customerText: "よろしくお願いします" }) === "対象外:申込以降");
t("その他は今ある網で分ける（画像・内覧の希望・入居の時期・審査・費用）", situationOf({ customerText: "", hasImage: true }) === "その他:画像"
  && situationOf({ customerText: "週末に内覧したいです" }) === "その他:内覧の希望" && situationOf({ customerText: "最短でいつから入居できますか" }) === "その他:入居の時期"
  && situationOf({ customerText: "保証会社はどこになりますか" }) === "その他:審査・保証会社" && situationOf({ customerText: "初期費用ってどれくらいかかりそうですか" }) === "その他:費用"
  && situationOf({ customerText: "そうなんですね" }) === "その他");
t("前の番の最後の一手: 一番遅い送信（後の AIX があればそれ・翌日の手打ちが一番遅ければ手打ちの符号）", lastMoveOf(r1) === "返信" && lastMoveOf(row(26, { staff_texts: [{ text: "確認いたします", at: at(3), burst: true }], staff_aix: [{ aix_type: "property_check_result", at: at(40), burst: false }], verdict_detail: { staff_acts: ["check_promise"] } })) === "AIX:property_check_result");
t("前の番の最後が手打ち→言った約束の符号・送信なし", lastMoveOf(row(27, { staff_aix: [{ aix_type: "property_send", at: at(2), burst: true }], staff_texts: [{ text: "ご確認ください", at: at(4), burst: true }], verdict_detail: { staff_acts: [] } })) === "返信"
  && lastMoveOf(row(28, {})) === "送信なし");
// #23143 の形: 前の番の窓（確認の結果まで）が閉じた後に、スタッフから新着の物件オススメ → 前:AIX:物件
const rPrev = row(29, { staff_texts: [{ text: "確認いたします", at: at(3), burst: true }], staff_aix: [{ aix_type: "property_check_result", at: at(40), burst: false }], verdict_detail: { staff_acts: ["check_promise"] } });
t("窓が閉じた後に押した AIX があれば「前:」はその AIX・無ければ窓の最後の送信", prevMoveOf(rPrev, [{ atMs: ms(40), type: "property_check_result" }, { atMs: ms(1500), type: "property_recommendation" }], ms(1600)) === "AIX:物件"
  && prevMoveOf(rPrev, [{ atMs: ms(40), type: "property_check_result" }], ms(1600)) === "AIX:property_check_result"
  && prevMoveOf(rPrev, [{ atMs: ms(1700), type: "property_recommendation" }], ms(1600)) === "AIX:property_check_result");
t("窓の最初の番は7日以内の AIX があればそれ・無ければなし", prevMoveOf(null, [{ atMs: ms(-2 * 1440), type: "viewing_invite" }], ms(0)) === "AIX:viewing_invite" && prevMoveOf(null, [{ atMs: ms(-10 * 1440), type: "viewing_invite" }], ms(0)) === "なし" && prevMoveOf(null, [], ms(0)) === "なし");

// ─── 地図から外す番 ───
t("テスト", mapExcludeOf(row(10, {}), { skip: "test" }) === "test");
t("申込以降（状態・場面の札・送った文）", mapExcludeOf(row(11, {}), { skip: "post_apply" }) === "post_apply" && mapExcludeOf(row(12, { scene_key: "対象外:申込以降" }), { skip: null }) === "post_apply"
  && mapExcludeOf(row(13, { staff_texts: [{ text: "重要事項説明の日程です", at: at(3), burst: true }] }), { skip: null }) === "post_apply");
t("重ね・窓が閉じていない・送信なし", mapExcludeOf(row(14, {}), { skip: "duplicate_turn" }) === "duplicate" && mapExcludeOf(row(15, {}), { skip: "pending" }) === "pending" && mapExcludeOf(row(16, {}), { skip: null }) === "no_send");
t("挨拶だけ（人の返事なし）", mapExcludeOf(row(17, { staff_texts: [{ text: "本日はよろしくお願いいたします", at: at(120), burst: true }], staff_aix: [{ aix_type: "greeting_viewing", at: at(120), burst: true }] }), { skip: null }) === "greeting");
t("前の番の約束を果たしただけ", mapExcludeOf(row(18, { staff_aix: [{ aix_type: "estimate_sheet", at: at(3), burst: true }] }), { skip: "promise_fulfilment_only" }) === "promise_only");
t("スタッフだけが知る事の手打ち（名前は数えない）", mapExcludeOf(row(19, { staff_texts: [{ text: "空いております！！", at: at(3), burst: true }], verdict_detail: { facts: { staffOnly: ["vacancy"] } } }), { skip: null }) === "staff_only_fact"
  && mapExcludeOf(row(20, { staff_texts: [{ text: "〇〇様", at: at(3), burst: true }], verdict_detail: { facts: { staffOnly: ["name"] } } }), { skip: null }) === null);
t("まとまりの無い古い形は押した AIX→手打ち", routeOf(row(21, { staff_aix: ["property_send"], staff_texts: ["a"] })) === "aix" && routeOf(row(22, { staff_texts: ["a"] })) === "reply");

// ─── 1番の行 ───
const ctx = { customerText: "この物件まだ空いてますか？", hasImage: false, firstTurn: false, pattern: "一人", stage: "proposing", bringsOwn: false };
const tk = (r: HistRow, c: Partial<TurnClassLite> = {}, m: StaffMsg[] = [msg(2, "takeuchi", true), msg(3, "takeuchi")]) => takeuchiTurnOf(r, cls(c), m, ctx);
const a1 = tk(r1, { aiRoute: "reply" });
t("AIX の番: 最初の一手は最初の AIX・順は AIX→手打ち・符号は約束も", a1.route === "aix" && a1.primary === "AIX:物件" && a1.seq === "AIX:物件→手打ち" && a1.codes.join() === "AIX:物件,2段:pickup" && a1.writer === "takeuchi_device");
t("AI の符号のうち竹内さんに無い物が mustNot（返信は 返信）", a1.aiCodes?.join() === "返信" && a1.mustNot.join() === "返信");
const r2 = row(23, { staff_texts: [{ text: "確認してご連絡いたします！！", at: at(3), burst: true }], staff_aix: [{ aix_type: "property_check_result", at: at(48), burst: false }], verdict_detail: { staff_acts: ["check_promise"] } });
const a2 = tk(r2, {}, [msg(3, "takeuchi")]);
t("二段: 確認の約束→45分後に確認の結果（同じ窓）", a2.route === "reply" && a2.primary === "2段:check" && a2.twoStage?.aix === "AIX:property_check_result" && a2.twoStage.afterMin === 45 && a2.codes.join() === "2段:check");
t("書き方の部品の札が付く", a2.parts.length > 0);
t("AI の道が無い番は aiCodes が null", tk(row(24, { draft_last: "", brain_reply_mode: null, staff_texts: [{ text: "a", at: at(3), burst: true }] }), {}, [msg(3, "takeuchi")]).aiCodes === null);
t("行に会話の id は8字だけ・お客様の文は持たない", a2.conv8 === "c23-aaaa" && !JSON.stringify(a2).includes("空いてますか"));

// ─── 傾向の地図 ───
const mk = (id: number, o: Partial<TakeuchiTurn>): TakeuchiTurn => ({ ...a2, id, at: at(id), exclude: null, writer: "takeuchi_device", sit: "質問", pattern: "一人", primary: "返信", seq: "手打ち", route: "reply", twoStage: null, aiCodes: ["返信"], parts: ["ack"], ...o });
const turns: TakeuchiTurn[] = [
  ...[1, 2, 3, 4].map((i) => mk(i, { primary: "返信" })),
  ...[5, 6, 7, 8, 9, 10].map((i) => mk(i, { primary: "AIX:phone_call", route: "aix", seq: "AIX:phone_call", aiCodes: ["返信"] })),
  mk(11, { writer: "takeuchi_style" }), mk(12, { writer: "employee_device", aiCodes: ["返信"] }), mk(13, { exclude: "test" }),
  ...[20, 21, 22].map((i) => mk(i, { sit: "内覧調整", primary: "AIX:viewing_invite" })),
];
const cells = trendMapOf(turns, (x) => x.sit, { aiSince: null });
const q = cells.find((c) => c.key === "質問")!, v = cells.find((c) => c.key === "内覧調整")!;
t("端末の竹内さんだけ数える（文の癖は nStyle・従業員と外した番は数えない）", q.n === 10 && q.nStyle === 1);
t("過半数（6/10）で決まりの候補", q.majority?.code === "AIX:phone_call" && q.majority.pct === 60);
t(`升が ${MIN_N} 番未満は候補にしない`, v.n === 3 && v.majority === null);
t("前半と後半で一番多い一手が変わった", q.changed?.early === "返信" && q.changed.late === "AIX:phone_call");
t("同じ升の AI の一手（文の癖・従業員の番も入る・外した番は入れない）と違えば aiDiffers", q.ai?.code === "返信" && q.ai.n === 12 && q.aiDiffers);
t("id は新しい順に5つ", q.ids.join() === "10,9,8,7,6");
t("AIX の割合", q.aixPct === 60);
const sp = flagSplitOf([mk(30, { flags: { ...a2.flags, screeningConsult: true }, primary: "AIX:phone_call" }), mk(31, { flags: { ...a2.flags, screeningConsult: true }, primary: "返信" }), mk(32, { primary: "返信" }), mk(33, { writer: "employee_device", flags: { ...a2.flags, screeningConsult: true } })], "screeningConsult");
t("印ごとの一手（端末の竹内さんだけ）", sp.on.length === 2 && sp.on.every((x) => x.n === 1) && sp.off.length === 1 && sp.onIds["AIX:phone_call"].join() === "30");

// ─── 表の候補（本物の外れの表の作りを通す） ───
const miss = tableItemOf(r1, cls({ cause: "aix_as_reply", staffRoute: "aix", aiRoute: "reply", judgeMatch: false }), a1);
t("外れ: 札の先頭は takeuchi-hist・出所は W1・道の符号は表の作りと同じ", "spec" in miss && miss.spec.tags[0] === TAKEUCHI_TABLE_TAG && miss.spec.tags[1] === "takeuchi-hist:外れ"
  && miss.spec.tags.includes("書き手:竹内さん") && miss.spec.tags.some((x) => x.startsWith("外れ:")) && miss.spec.tags.includes("型:-") && !miss.spec.tags.some((x) => x.startsWith("realmiss-"))
  && miss.spec.source === TAKEUCHI_TABLE_SOURCE && miss.spec.addedBy === TAKEUCHI_TABLE_BY && miss.spec.type === "本物の外れ" && miss.spec.accept.join() === "AIX:物件,2段:pickup" && miss.spec.mustNot.join() === "返信" && miss.spec.watch === 1);
const r3 = row(25, { staff_texts: [{ text: "承知しました！！", at: at(3), burst: true }], verdict: "same", verdict_detail: { staff_acts: [] } });
const a3 = tk(r3, {}, [msg(3, "takeuchi")]);
const guard = tableItemOf(r3, cls({}), a3);
t("守り: 合っていた番は守り（mustNot 空）", "spec" in guard && guard.spec.type === "守り" && guard.spec.tags[1] === "takeuchi-hist:守り" && guard.spec.mustNot.length === 0 && guard.spec.accept.join() === "返信");
t("端末で確かでない竹内さんは表に入れない", (() => { const o = tableItemOf(r3, cls({}), { ...a3, writer: "takeuchi_style" }); return "skip" in o && o.skip === TABLE_SKIP.writer; })());
t("従業員の端末の送信が混ざる番は入れない", (() => { const o = tableItemOf(r3, cls({}), { ...a3, mixed: true }); return "skip" in o && o.skip === TABLE_SKIP.mixed; })());
t("地図で外した番は理由つきで外す", (() => { const o = tableItemOf(r3, cls({}), { ...a3, exclude: "post_apply" }); return "skip" in o && o.skip === "申込以降"; })());
// ─── 決めの出所 ───
t("出所を部品に分ける（頭の no_aix: は外す・+ でつなぐ物は別々）", srcPartsOf({ found: true, source: "no_aix:llm+estimate_to_reply" }).join() === "llm,estimate_to_reply"
  && srcPartsOf({ found: true, source: "rule:two_stage_promise(brought_estimate)+two_choice_narrow(estimate)" }).join() === "rule:two_stage_promise(brought_estimate),two_choice_narrow(estimate)"
  && srcPartsOf({ found: true, source: "no_aix:llm+viewing_to_reply+viewing_to_reply" }).join() === "llm,viewing_to_reply");
t("記録なし・出所が空・読んでいない", srcPartsOf({ found: false, source: null }).join() === SRC_NO_DECISION && srcPartsOf({ found: true, source: null }).join() === SRC_EMPTY && srcPartsOf(undefined).length === 0);
const st = sourceTableOf([
  mk(40, { src: ["llm", "estimate_to_reply"], aiCodes: ["返信"], mustNot: ["返信"], primary: "AIX:estimate_sheet", route: "aix" }),
  mk(41, { src: ["llm", "estimate_to_reply"], aiCodes: ["返信"], mustNot: [], primary: "返信", writer: "employee_device" }),
  mk(42, { src: ["promise:pickup"], aiCodes: ["2段:pickup"], mustNot: [], primary: "2段:pickup" }),
  mk(43, { src: ["estimate_to_reply"], exclude: "post_apply", aiCodes: ["返信"], mustNot: ["返信"] }),
]);
const er = st.find((s) => s.src === "estimate_to_reply")!;
t("出所ごとの道の外れ（外した番は入れない・外れの多い順）", st[0].routeMiss >= st[st.length - 1].routeMiss && er.n === 2 && er.routeMiss === 1 && er.missPct === 50 && er.missIds.join() === "40"
  && er.takeuchi.map((x) => x.code).join() === "AIX:estimate_sheet" && st.find((s) => s.src === "promise:pickup")!.routeMiss === 0);
t("一巡の晩の数（$10・2組・brain $0.030 → 1晩 166問まで・外れ110＋守り100＝2晩）", (() => { const p = rotationPlanOf(110, 100, 0.03); return p.nights === 2 && p.perNight === 105 && p.perNightUsd === 6.3; })()
  && rotationPlanOf(0, 0, 0.03).nights === 0);

// ─── 押し間違いの当てはめ（#23212 の形: 見積書を 物件確認した のボタンで送った） ───
const rm = row(50, { verdict: "same", brain_action: "estimate_sheet", brain_reply_mode: "aix", staff_aix: [{ aix_type: "property_check_result", at: at(48), burst: true }],
  verdict_detail: { reason: "same_via_mapping", raw_reason: "aix_other", should_be: { key: "estimate_sheet/single", via: "mis_press", match: true } } });
const am = tk(rm, { aiRoute: "aix", staffRoute: "aix" }, [msg(48, "employee", true)]);
t("見張りが本来の AIX に当てはめた番は本来の AIX で数える（外れにしない）", mappedAixOf(rm) === "estimate_sheet" && am.mapped && am.primary === "AIX:estimate_sheet" && am.codes[0] === "AIX:estimate_sheet" && am.mustNot.length === 0);
t("当てはめの無い番は押したボタンのまま", mappedAixOf(r1) === null && !a1.mapped && a1.primary === "AIX:物件");

// ─── 見積の決め打ちの道と竹内さんの決め（a092eb66・a95995dd・9de893ed） ───
const P_CHECK_EST = "お送り頂きました6件それぞれの募集状況を確認し、最大限割引した初期費用の御見積書をお部屋ごとに作成してお送りさせて頂きます！！"; // #23460 の形（今の決め打ちの読みに無い）
const P_G4 = "お送り頂きました物件の募集状況確認させて頂きます😊！！確認出来次第、最大限割引させていただいた初期費用のお見積書お送りさせて頂きます";
const P_EST = "かしこまりました！！ 〇〇の初期費用を最大限割引した御見積書を作成し、お送りさせて頂きます😊！！"; // #23855 の形
const P_EST2 = "お送りさせていただきましたお部屋の最大限割引させていただいたお見積書お送りさせていただきます！！"; // #23212 の形
const R_DONE = "お送り頂きました物件の中で 2件現在募集中となります！！ 最大限割引しました初期費用御見積書同封させて頂きました。";
const R_DONE_EST = "確認させて頂きました！！現在募集中です。最大限割引した御見積書をお送りさせて頂きます！！";
t("確認＋見積の約束（「確認し、」の形・G4 の形）", isCheckEstPromiseWide(P_CHECK_EST) && isCheckEstPromiseWide(P_G4));
t("見積だけの約束", isEstOnlyPromise(P_EST) && isEstOnlyPromise(P_EST2) && !isCheckEstPromiseWide(P_EST) && !isEstOnlyPromise(P_CHECK_EST));
t("確かめた報告は約束でない・報告に添えた見積は見積だけの約束", !isCheckEstPromiseWide(R_DONE) && !isEstOnlyPromise(R_DONE) && !isCheckEstPromiseWide(R_DONE_EST) && isEstOnlyPromise(R_DONE_EST));
const S = (min: number, text: string) => ({ atMs: ms(min), text });
const A = (min: number, type: string) => ({ atMs: ms(min), type });
t("#23460 の形: 確認＋見積の約束の後にピックアップの約束→確認＋見積の約束が残る", estimateCondOf({ staffTexts: [S(-140, P_CHECK_EST), S(-12, "入居までの期間が短いお部屋を優先してピックアップし、お送りいたします😌！！")], presses: [], customerText: "ありがとうございます！ よろしくお願いします。", propImageTexts: [] }).cond === "check_est_promise");
t("#23855 の形: 確認の結果（AIX）の後の見積だけの約束→見積だけ", estimateCondOf({ staffTexts: [S(-1500, P_CHECK_EST), S(-22, P_EST)], presses: [A(-80, "property_check_result")], customerText: "おねがいします！", propImageTexts: [] }).cond === "est_only_promise");
t("#23143 の形: 物件オススメの後に自分で見つけた部屋の画像＋見積→a95995dd", estimateCondOf({ staffTexts: [S(-1300, "お気に召されましたらご都合よろしいお日にちにお部屋ご案内させて頂きます！！")], presses: [A(-1305, "property_recommendation")], customerText: "こちらの物件なんですがお見積もり可能でしょうか？", propImageTexts: ["[画像] 【物件の画面（ポータル）】 〇〇 2LDK"] }).cond === "recommend_then_own");
t("#22444 の形: 確認の結果の後に新しい URL＋いくら→持ち込みの費用", estimateCondOf({ staffTexts: [S(-3, "確認させて頂きましたところ、現在募集に出ていないお部屋となっております！！")], presses: [A(-3, "property_check_result")], customerText: "https://suumo.jp/chintai/bc_1/\nあとここの場合っていくらくらいになりますか？？", propImageTexts: [] }).cond === "brought_cost");
t("こちらが送った URL・物件名がこちらの文にある画像は持ち込みでない→費用の問いだけ", estimateCondOf({ staffTexts: [S(-60, "（室内イメージ） https://www.homes.co.jp/chintai/room/abc/ ルミナス本町 302")], presses: [A(-60, "property_recommendation")], customerText: "https://www.homes.co.jp/chintai/room/abc/ こちら初期費用いくらですか", propImageTexts: ["[画像] 【物件の資料】 物件名：ルミナス本町 号室名：302"] }).cond === "cost_only");
t("#22160 の形: 内覧打診の後の了承＋費用の語なし→条件なし", estimateCondOf({ staffTexts: [S(-1, "4件ご内覧可能ですので直近ですと明日ご案内可能です！！")], presses: [A(-1, "viewing_invite")], customerText: "明日のお昼行けますよ\nこの4つもこんな感じの行けるんですか？", propImageTexts: [] }).cond === "none");
t("見積の道: 決め打ちの部品・LLM の見積・見積でない", estimatePathsOf({ src: ["llm", "estimate_to_reply"], aiCodes: ["返信"] }).join() === "estimate_to_reply"
  && estimatePathsOf({ src: ["llm"], aiCodes: ["AIX:estimate_sheet"] }).join() === LLM_ESTIMATE_PATH && estimatePathsOf({ src: ["llm"], aiCodes: ["返信"] }).length === 0);
const et = [
  mk(60, { src: ["rule:two_stage_promise(brought_estimate)", "two_choice_narrow(estimate)"], aiCodes: ["AIX:estimate_sheet"], mustNot: ["AIX:estimate_sheet"], primary: "AIX:property_check_result", route: "aix", writer: "employee_device" }),
  mk(61, { src: ["llm", "estimate_to_reply"], aiCodes: ["返信"], mustNot: ["返信"], primary: "AIX:estimate_sheet", route: "aix", writer: "employee_device" }),
  mk(62, { src: ["promise:estimate"], aiCodes: ["AIX:estimate_sheet"], mustNot: [], primary: "AIX:estimate_sheet", route: "aix" }),
  mk(63, { src: ["promise:estimate"], aiCodes: ["AIX:estimate_sheet"], mustNot: [], primary: "AIX:estimate_sheet", route: "aix" }),
];
const ec = new Map<number, EstimateCond>([[60, "recommend_then_own"], [61, "est_only_promise"], [62, "est_only_promise"], [63, "check_est_promise"]]);
const etab = estimateTableOf(et, ec), allRow = etab.find((x) => x.path === ALL_EST_PATHS)!;
t("見積の道×決めの条件: 先頭は道のどれか（1番1回）・条件ごとの外れ・決めどおり・AI が見積", etab[0].path === ALL_EST_PATHS && allRow.n === 4
  && allRow.byCond.recommend_then_own?.miss === 1 && allRow.byCond.recommend_then_own?.staffOk === 1 && allRow.byCond.recommend_then_own?.aiOk === 0 && allRow.byCond.recommend_then_own?.aiEstimate === 1
  && allRow.byCond.est_only_promise?.n === 2 && allRow.byCond.est_only_promise?.aiOk === 1 && allRow.byCond.est_only_promise?.staffOk === 2
  && etab.find((x) => x.path === "two_choice_narrow(estimate)")?.n === 1 && etab.find((x) => x.path === "promise:estimate")?.n === 2);
t("竹内さん（端末）が決めの言う一手と違う番だけ出す", takeuchiAgainstOf(et, ec).map((x) => `${x.id}:${x.cond}`).join() === "63:check_est_promise");

// ─── ひらがなの了承（#23855 の読みの穴） ───
t("ひらがなの「おねがいします」はブレインの約束の了承の読みで了承にならない", (() => { const g = hiraganaAckGap("おねがいします！"); return g.gap && g.substance && !g.ackNow; })());
t("漢字の了承は穴でない（今の読みで了承）・了承でない文は穴でない", !hiraganaAckGap("お願いします！").gap && hiraganaAckGap("お願いします！").ackNow && !hiraganaAckGap("おねがいがあるのですが、内覧できますか？").gap);
console.log(`takeuchi-hist: ${n} 件 OK`);
