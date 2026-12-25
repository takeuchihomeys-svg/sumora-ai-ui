// app/lib/__tests__/conductor-near-opinion.test.ts — 入口の意見（近い竹内さんの番の多数の一手・2026-11-07 作業員4）
import { isPromiseText, nearOpinion, nearOpinionLine, nearOpinionOn, situationGist, nearOpinionDigest, nearOpinionWaitMs, nearOpinionTop2On, nearOpinionTop2, nearOpinionOfTop2, nearTop2Line, nearTop2Digest, nearMoveKeyOf, nearOpinionMovesOfDigest, NEAR_OPINION_WAIT_OFF_MS, NEAR_OPINION_WAIT_ON_MS, type NearTurnRow } from "../conductor-near-opinion";
import { runWithSwitchStage } from "../switch-stage";
let pass = 0, fail = 0;
const t = (n: string, ok: boolean) => { if (ok) pass++; else { fail++; console.log(`  NG ${n}`); } };
const row = (i: number, route: "aix" | "reply", aix: string | null, d = 0.1): NearTurnRow => ({ key: `msg:${i}`, distance: d, route, aix, situation: `場面: property_share\n段階: proposing\n直前のこちら: 返信\nお客様: 〔物件のURL〕 ここ空いてますか ${i}` });

t("11/11 既定 on・=off で止まる", nearOpinionOn({}) && nearOpinionOn({ CONDUCTOR_NEAR_OPINION: "on" }) && !nearOpinionOn({ CONDUCTOR_NEAR_OPINION: "off" }));
t("束の中が5件未満は意見なし", nearOpinion([row(1, "reply", null), row(2, "reply", null), row(3, "reply", null), row(4, "reply", null)]) === null);
t("束の外（0.2 超）は数えない", nearOpinion([...[1, 2, 3, 4].map((i) => row(i, "reply", null)), row(5, "reply", null, 0.25)]) === null);
const r5 = [1, 2, 3, 4, 5].map((i) => row(i, "reply", null));
const o1 = nearOpinion(r5);
t("全部返信＝返信・割合1", !!o1 && o1.move === "返信" && o1.share === 1 && o1.n === 5 && o1.agree === 5);
t("割合 0.8 未満は意見なし（3/5）", nearOpinion([row(1, "reply", null), row(2, "reply", null), row(3, "reply", null), row(4, "aix", "property_send"), row(5, "aix", "property_send")]) === null);
const mix = [row(1, "aix", "property_check_result", 0.05), row(2, "aix", "estimate_sheet", 0.06), row(3, "aix", "property_check_result", 0.07), row(4, "aix", "estimate_sheet", 0.08), row(5, "aix", "property_check_result", 0.09), row(6, "reply", null, 0.1)];
const o2 = nearOpinion(mix);
t("AIX の多数（5/6=0.83）・種類は一番多い物", !!o2 && o2.move === "AIX" && o2.aix === "property_check_result" && o2.share === 0.83 && o2.exemplar.key === "msg:1");
const line = nearOpinionLine(o2, "〇〇さんお世話になっております！！ 募集状況確認致しましたところ、現在も募集中となっております！！");
t("1行: 一手・割合・一番近い番の要約・竹内さんの実際の文・食い違いは材料を採る（KB e786394e の1組）",
  line.includes("AIX【property_check_result】") && line.includes("83%") && line.includes("お客様「［property_share］〔物件のURL〕 ここ空いてますか 1」") && line.includes("竹内さんの実際の文「") && line.includes("材料を採って reason"));
t("意見なしは空・文なしは文を省く", nearOpinionLine(null) === "" && !nearOpinionLine(o1).includes("実際の文"));
t("要約は60字で切る", situationGist(`場面: x\nお客様: ${"あ".repeat(80)}`).endsWith("…") && situationGist(null) === "");
t("digest", nearOpinionDigest(o2) === "AIX:property_check_result:6:0.83" && nearOpinionDigest(o1) === "返信:5:1" && nearOpinionDigest(null) === "-");
// 11/07 返信の種類（v2 の focus）
const rf = [1, 2, 3, 4, 5].map((i) => ({ ...row(i, "reply", null, 0.05 + i / 100), focus: i <= 3 ? "promise_make" : "relation" }));
const o3 = nearOpinion(rf);
t("返信の種類: 多数の重点 promise_make・手本は同じ重点の一番近い番", !!o3 && o3.replyFocus === "promise_make" && o3.exemplar.key === "msg:1");
t("1行: 約束の文と route promise を名前に", nearOpinionLine(o3).includes("約束の文＝2段の約束") && nearOpinionLine(o3).includes("route は promise") && nearOpinionDigest(o3) === "返信/promise_make:5:1");
t("重点が分からない行だけなら素の「返信」", nearOpinion(r5)?.replyFocus === null && nearOpinionLine(nearOpinion(r5)).includes("竹内さんの最初の一手は 返信。"));
t("約束の文 (a): ピックアップしてお送り・募集状況確認させて頂きます・御見積書を作成しお送り", isPromiseText("以前ご依頼いただいた条件でお部屋をピックアップしてお送りさせて頂きます😊！！") && isPromiseText("お送り頂きました5件の募集状況確認させて頂きます！！") && isPromiseText("最大限割引させて頂いた御見積書を作成しお送りさせて頂きます"));
t("約束でない文: 受け止め・答え", !isPromiseText("全然大丈夫です！！ 前にお気に召して頂いたカシミマンションを優先してご案内させて頂きます！！") && !isPromiseText("はい！！ 何卒よろしくお願い致します！！"));

// ─── 2026-12-26 作業員W1（台帳 #1765）: 待ち 2秒→5秒・上位2つの一手と割合（どちらも段で読む・既定 off） ───
// 行の形は本番の match_conductor_focus の答え（source_key は msg:<id>・距離 0.2 以内・actual の route／aix／picker・focus）と同じ。文と値は作り物
const sit = (scene: string, stage: string, prev: string, cust: string) => `場面: ${scene}\n段階: ${stage}\n直前のこちら: ${prev}\nお客様: ${cust}`;
const nr = (i: number, d: number, route: "aix" | "reply", aix: string | null, picker: string | null, focus: string | null, cust = `この部屋まだ空いてますか ${i}`): NearTurnRow =>
  ({ key: `msg:0000000${i}-aaaa-bbbb-cccc-00000000000${i}`, distance: d, route, aix, picker, focus, situation: sit("property_share", "proposing", "返信", cust) });
const ctx = (stage: string | null, name: string) => ({ conversationId: "00000000-0000-0000-0000-000000000001", overrides: stage ? [{ switch_name: name, stage }] : [], loadedAt: 0, fellBack: false });
t("待ち: 既定は今の 2秒・=on で 5秒・=off は 2秒", nearOpinionWaitMs({}) === 2_000 && nearOpinionWaitMs({ NEAR_OPINION_WAIT: "on" }) === 5_000 && nearOpinionWaitMs({ NEAR_OPINION_WAIT: "off" }) === 2_000 && NEAR_OPINION_WAIT_OFF_MS === 2_000 && NEAR_OPINION_WAIT_ON_MS === 5_000);
t("待ち: 段の表（all／off）で読む（env より表が先）", runWithSwitchStage(ctx("all", "NEAR_OPINION_WAIT"), () => nearOpinionWaitMs({})) === 5_000 && runWithSwitchStage(ctx("off", "NEAR_OPINION_WAIT"), () => nearOpinionWaitMs({ NEAR_OPINION_WAIT: "on" })) === 2_000);
t("上位2つ: 既定 off・=on・段の表 all", !nearOpinionTop2On({}) && nearOpinionTop2On({ NEAR_OPINION_TOP2: "on" }) && runWithSwitchStage(ctx("all", "NEAR_OPINION_TOP2"), () => nearOpinionTop2On({})));
// 物件の空きを聞く番の近い番 8件（物件確認した 募集中3・募集終了2／確かめる約束の返信 2／見積書 1）＝今の線（0.8）では AIX 6/8=0.75 で黙る番
const pc8 = [
  nr(1, 0.04, "aix", "property_check_result", "available", "promise_keep"),
  nr(2, 0.06, "reply", null, null, "promise_make"),
  nr(3, 0.07, "aix", "property_check_result", "unavailable", "promise_keep"),
  nr(4, 0.09, "aix", "property_check_result", "available", "promise_keep"),
  nr(5, 0.11, "aix", "estimate_sheet", null, "close"),
  nr(6, 0.12, "reply", null, null, "promise_make"),
  nr(7, 0.15, "aix", "property_check_result", "unavailable", "promise_keep"),
  nr(8, 0.18, "aix", "property_check_result", "available", "promise_keep"),
];
t("off（既定）: 今の線のまま＝0.75 は黙る（今と1字も同じ）", nearOpinion(pc8) === null && nearOpinion(pc8, { top2: false }) === null);
const tp = nearOpinionTop2(pc8);
t("上位2つ: ①物件確認した/募集中 3件 0.38 ②同数2件は近い番が先（約束の返信 0.06 が 募集終了 0.07 より先）",
  !!tp && tp.n === 8 && tp.replyN === 2 && tp.aixN === 6 && tp.top.length === 2
  && tp.top[0].key === "AIX:property_check_result/available" && tp.top[0].count === 3 && tp.top[0].share === 0.38 && tp.top[0].aix === "property_check_result" && tp.top[0].picker === "available" && tp.top[0].exemplar.key === pc8[0].key
  && tp.top[1].key === "返信:promise_make" && tp.top[1].count === 2 && tp.top[1].share === 0.25 && tp.top[1].replyFocus === "promise_make" && tp.top[1].exemplar.key === pc8[1].key);
const op2 = nearOpinion(pc8, { top2: true });
t("on: 1つ目の一手の形（brain-core の digest と手本の文の読みは今の形のまま）", !!op2 && op2.move === "AIX" && op2.aix === "property_check_result" && op2.share === 0.38 && op2.n === 8 && op2.agree === 3 && op2.exemplar.key === pc8[0].key && !!op2.top2);
t("on: 段の表 all でも同じ（引数なし＝段で読む）", JSON.stringify(runWithSwitchStage(ctx("all", "NEAR_OPINION_TOP2"), () => nearOpinion(pc8))) === JSON.stringify(op2));
const l2 = nearOpinionLine(op2, "お世話になっております！！ 募集状況確認致しましたところ、現在も募集中となっております！！");
t("1行: 上位2つと数と割合・内訳・ボタン×ピッカー・結果のピッカーはスタッフ・一番近い番の要約と竹内さんの文・決めるのはブレイン",
  l2.startsWith("【入口の意見・近い竹内さんの番の上位2つ（12/26）】") && l2.includes("過去の番 8件（返信 2・AIX 6）")
  && l2.includes("①AIX【property_check_result/available】（結果のピッカーはスタッフが確かめて選ぶ） 3件（38%）")
  && l2.includes("②返信（確かめる・探してお送りする約束の文＝2段の約束・turn_contract の route は promise） 2件（25%）")
  && l2.includes("お客様「［property_share］この部屋まだ空いてますか 1」") && l2.includes("竹内さんの実際の文「お世話になっております！！")
  && l2.includes("決めるのはブレイン（割合の多い方に決め打ちしない）") && l2.includes("どちらとも食い違う時は材料を採って reason にその理由を書く"));
t("1行: 道の割合が 0.8 未満（6/8）の時は「約8割当たる」を言わない（細かい一手の当たりは実測が無い）", !l2.includes("約8割"));
t("digest: T2/ で始め・60字に収まる（朝の見張りは nearOpinionMovesOfDigest で読む）", nearOpinionDigest(op2) === "T2/A:property_check_result/available=38;R:promise_make=25" && nearOpinionDigest(op2).length <= 60 && nearTop2Digest(null) === "-");
// 返信の束（9/10 が返信＝道は線の上）: 約束 5・答え 4・見積書 1 → 約8割の実測を添える・②は答え
const rp = [
  ...[1, 2, 3, 4, 5].map((i) => nr(i, 0.03 + i / 100, "reply", null, null, "promise_make", `条件に合うお部屋ありますか ${i}`)),
  ...[6, 7, 8, 9].map((i) => nr(i, 0.1 + i / 100, "reply", null, null, "answer", `初期費用はどれくらいですか ${i}`)),
  nr(10, 0.19, "aix", "estimate_sheet", null, "close"),
];
const rop = nearOpinion(rp, { top2: true });
const rl = nearOpinionLine(rop);
t("返信の束: ①約束 5（0.5）②答え 4（0.4）・道は返信 90% で約8割の実測を添える・文なしは文を省く",
  !!rop && rop.move === "返信" && rop.replyFocus === "promise_make" && rop.share === 0.5
  && rl.includes("①返信（確かめる・探してお送りする約束の文") && rl.includes("5件（50%）") && rl.includes("②返信（聞かれた事に本文で答える） 4件（40%）")
  && rl.includes("返信か AIX かは近い番の 90% が 返信（この割合の時、竹内さんと同じ道は約8割当たる") && !rl.includes("実際の文"));
// 悪い入力: 束の外・距離が数でない・種類の分からない番
const bad = [nr(1, 0.05, "aix", "aix_unknown", null, null), nr(2, Number.NaN, "aix", "estimate_sheet", null, null), nr(3, 0.25, "aix", "estimate_sheet", null, null), nr(4, 0.06, "reply", null, null, null), nr(5, 0.07, "aix", "estimate_sheet", null, "close"), nr(6, 0.08, "aix", "estimate_sheet", "", "close"), nr(7, 0.09, "aix", "viewing_invite", null, "close")];
const bt = nearOpinionTop2(bad);
t("悪い入力: 束の外（0.25）と数でない距離は数えない・n は束の中の数 5（種類なし2を含む）・種類なしは順位に入れない・空のピッカーはボタンだけ",
  !!bt && bt.n === 5 && bt.top[0].key === "AIX:estimate_sheet" && bt.top[0].count === 2 && bt.top[0].share === 0.4 && bt.top[1].key === "AIX:viewing_invite"
  && nearMoveKeyOf(bad[0]) === null && nearMoveKeyOf(bad[3]) === null && nearMoveKeyOf(bad[5]) === "AIX:estimate_sheet");
t("束の中が 5件未満は何も渡さない（上位2つでも）", nearOpinionTop2(bad.slice(0, 4)) === null && nearOpinion(bad.slice(0, 4), { top2: true }) === null && nearTop2Line(null) === "");
t("順位に入る番が無ければ何も渡さない", nearOpinionTop2([1, 2, 3, 4, 5].map((i) => nr(i, 0.1, "aix", "aix_unknown", null, null))) === null && nearOpinionOfTop2(null) === null);
t("1つしか無い時は ② なし", nearTop2Line(nearOpinionTop2([1, 2, 3, 4, 5].map((i) => nr(i, 0.1, "aix", "meeting_place", null, "close")))).includes("①AIX【meeting_place】 5件（100%）（2つ目の一手なし）"));
t("結果でないピッカー（条件の確かめ mgmt_）には結果の注を付けない", !nearTop2Line(nearOpinionTop2([1, 2, 3, 4, 5].map((i) => nr(i, 0.1, "aix", "property_check_result", "mgmt_equipment", "promise_keep")))).includes("結果のピッカー"));
// 2026-12-26 #1765: digest.nop の読み手（朝の見張り audit-near-opinion-daily が使う）。brain-core が書く `${digest}|${inBand}` の形・記録は頭60字
const mvs = (s: string | null | undefined) => nearOpinionMovesOfDigest(s).map((m) => `${m.move}${m.share == null ? "?" : Math.round(m.share * 100)}`).join(",");
t("読み手: 旧の形は1つ（返信・AIX・割合）＝今までの読みと同じ一手",
  mvs("返信/promise_make:40:0.98|40") === "返信98" && mvs("返信/relation:40:0.8|40") === "返信80" && mvs("AIX:property_send:6:0.83|6") === "AIX83" && mvs("返信:5:1|5") === "返信100");
t("読み手: 上位2つは2つまで・①②の順・割合は %",
  mvs(`${nearOpinionDigest(op2)}|8`) === "AIX38,返信25" && mvs("T2/R:promise_make=50;R:answer=40|10") === "返信50,返信40" && mvs("T2/A:meeting_place=100|5") === "AIX100");
// 記録の切り方（brain-decision-ledger: meta.near_opinion.slice(0, 60)）と同じに切る。2つ目は名前の途中で切れる形と、割合の数字の途中（25→2）で切れる形
const cutA = "T2/A:property_check_result/mgmt_contract_terms=38;R:promise_make=25|40".slice(0, 60);
const cutB = "T2/A:property_check_result/owner_other_x=38;R:promise_make=25|40".slice(0, 60);
t("読み手: 60字で切れた（「|件数」が無い）最後の一手は種類だけ読み、割合は読まない（25 を 2% と読まない）",
  cutA.length === 60 && cutB.length === 60 && cutB.endsWith("=2") && mvs(cutA) === "AIX38,返信?" && mvs(cutB) === "AIX38,返信?");
t("読み手: 意見なし・時間切れ・空・知らない形は何も返さない",
  mvs("-|12") === "" && mvs("-") === "" && mvs("timeout") === "" && mvs("") === "" && mvs(null) === "" && mvs(undefined) === "" && mvs("T2/X:foo=10|5") === "" && mvs("その他:3:0.9") === "");
console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exitCode = 1;
