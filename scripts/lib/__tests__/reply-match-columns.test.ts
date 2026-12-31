// 2026-12-23 作業員W1（統括役の頼み）: 物差しのスイッチを並べて数える部品（scripts/lib/reply-match-columns.ts）の試験（作り物の番・DB なし）
// 実行: npx tsx scripts/lib/__tests__/reply-match-columns.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { classifyWith, catOf, catKey, tallyCol, overlapOf, byHumanType, transitions, COLUMNS, MAIN_COLUMNS, c932Columns, C932_MAIN, c932Report, c932VerdictKind, jstDayOf, inDayWindow, verdictDayValue, C932_KEPT_REASONS, C932_TEXT_REASONS, C932_PRESS_REASONS, C932_LATER, c932LaterFlips, type ColumnKey, type Cat, type C932Flip, type C932LaterFlip, type C932LaterB } from "../reply-match-columns";
import type { WatchTurn } from "../reply-match-daily";
let n = 0; const t = (name: string, ok: boolean) => { assert.ok(ok, name); n++; };

const T0 = Date.parse("2026-12-10T03:00:00Z");
const at = (min: number) => new Date(T0 + min * 60_000).toISOString();
type R = WatchTurn & { id: number };
const row = (id: number, o: Partial<R>): R => ({ id, conversation_id: `c${id}-xxxxxxxx`, customer_turn_at: at(0), customer_last_at: at(0), conv_status: "proposing", verdict: "different", verdict_detail: { staff_writer: "takeuchi" }, brain_reply_mode: "auto_reply", brain_action: "", scene_key: "返信:質問", draft_last: "承知しました！！", staff_texts: [], staff_aix: [], ...o });
const vd = (o: Record<string, unknown>) => ({ staff_writer: "takeuchi", ...o });
const rows: R[] = [
  // 1: 後の挨拶 AIX が道になっていた（まとまりは手打ち・中身は一部違う）→ BURST だけが判断の外れから外す（中身の外れへ）
  row(1, { verdict: "partial", verdict_detail: vd({ reason: "fact_conflict", draft_acts: [], staff_acts: [], facts: { conflict: ["property"] } }), staff_texts: [{ text: "大丈夫です！！", at: at(5), burst: true }], staff_aix: [{ aix_type: "greeting_viewing", at: at(1400), burst: false }] }),
  // 2: 同じ中身の文の後に次の手の AIX（まとまりの外）→ BURST も LATER も一致に（重なり）
  row(2, { verdict: "same", verdict_detail: vd({ reason: "text_match", draft_acts: [], staff_acts: [] }), staff_texts: [{ text: "承知しました！！", at: at(3), burst: true }], staff_aix: [{ aix_type: "property_send", at: at(90), burst: false }] }),
  // 3: 同じ中身の文と AIX がまとまりの中（見張りの理由は text_match）→ LATER だけが一致に
  row(3, { verdict: "same", verdict_detail: vd({ reason: "text_match", draft_acts: [], staff_acts: [] }), staff_texts: [{ text: "承知しました！！", at: at(3), burst: true }], staff_aix: [{ aix_type: "property_send", at: at(5), burst: true }] }),
  // 4: AI は AIX・スタッフはスタッフだけが知る事を手打ち（見張りは aix_by_text_staff_fact）→ AIX_BY_TEXT が一致に（型E）
  row(4, { brain_reply_mode: "aix", brain_action: "property_check_result", verdict: "same_meaning", verdict_detail: vd({ reason: "aix_by_text_staff_fact", path: "AIX", brain_aix: "property_check_result" }), staff_texts: [{ text: "空いております！！", at: at(4), burst: true }] }),
  // 5: 人の返事が無く挨拶だけ → BURST で数えない
  row(5, { verdict: "different", verdict_detail: vd({ reason: "text_but_aix", draft_acts: [], staff_acts: [] }), staff_texts: [{ text: "本日はよろしくお願いいたします！！", at: at(120), burst: true }], staff_aix: [{ aix_type: "greeting_viewing", at: at(120), burst: true }] }),
  // 6: どの列でも一致（従業員の番）
  row(6, { verdict: "same", verdict_detail: { staff_writer: "employee", reason: "text_match" }, staff_texts: [{ text: "承知しました！！", at: at(2), burst: true }] }),
  // 7: テストの会話（数えない）
  row(7, { conversation_id: "test-conv-1", verdict: "different", verdict_detail: vd({ reason: "text_but_aix" }), staff_aix: [{ aix_type: "property_send", at: at(3), burst: true }] }),
];
const isTest = (cid: string) => cid.startsWith("test-");
const ids = rows.map((r) => r.id);
const cats = Object.fromEntries(COLUMNS.map((c) => [c.key, classifyWith(rows, c.on, isTest).map(catOf)])) as Record<ColumnKey, Cat[]>;
const k = (col: ColumnKey, id: number) => catKey(cats[col][ids.indexOf(id)]);

t("古い数え方: 1〜3・5 は AIX の番を返信・4 は場面・6 は一致・7 はテスト", k("old", 1) === "judge_miss:aix_as_reply" && k("old", 2) === "judge_miss:aix_as_reply" && k("old", 3) === "judge_miss:aix_as_reply"
  && k("old", 4) === "judge_miss:scene" && k("old", 5) === "judge_miss:aix_as_reply" && k("old", 6) === "match" && k("old", 7) === "skip:test");
t("BURST だけ: 1 は中身の外れ・2 は一致・3 は外れのまま・4 は外れのまま・5 は数えない", k("burst", 1) === "content_miss:material" && k("burst", 2) === "match" && k("burst", 3) === "judge_miss:aix_as_reply" && k("burst", 4) === "judge_miss:scene" && k("burst", 5) === "skip:greeting_only");
t("BURST＋AIX_BY_TEXT: 4 が一致に", k("burst_text", 4) === "match" && k("burst_text", 3) === "judge_miss:aix_as_reply");
t("3本全部: 3 も一致に", k("all3", 3) === "match" && k("all3", 4) === "match" && k("all3", 2) === "match");
t("LATER だけ: 2・3 が一致・1 は外れのまま", k("later_only", 2) === "match" && k("later_only", 3) === "match" && k("later_only", 1) === "judge_miss:aix_as_reply");
t("env は呼んだ後に戻る", process.env.REPLY_MATCH_BURST_ROUTE === undefined && process.env.REPLY_MATCH_LATER_AIX === undefined && process.env.REPLY_MATCH_AIX_BY_TEXT === undefined);

const ov = overlapOf(ids, cats);
t("重なり: 古い判断の外れ5・BURST が直す3・LATER が直す2・両方1・LATER だけ 3番", ov.oldJudgeMiss === 5 && ov.burstFixes === 3 && ov.laterFixes === 2 && ov.both === 1 && ov.burstOnly === 2 && ov.laterOnly === 1 && ov.laterOnlyIds.join() === "3");
t("BURST＋AIX_BY_TEXT の上で LATER が変えるのは 3番・BURST の上で AIX_BY_TEXT が変えるのは 4番", ov.laterOnTopIds.join() === "3" && ov.textOnTopIds.join() === "4");

const all = (key: ColumnKey) => tallyCol(classifyWith(rows, COLUMNS.find((c) => c.key === key)!.on, isTest));
const o = all("old"), b = all("burst");
t("数: テストは数えない・古い数え方の判断の一致 1/6", o.turns === 6 && o.scope === 6 && o.judgeMatch === 1 && o.judgeRate === 16.7 && o.aixAsReply === 4 && o.aixWhenReply === 1);
t("数: BURST だけは挨拶だけを外し 判断の一致 3/5・返信の一致 2/4（4 はスタッフが返信・AI は AIX）", b.skipped.greeting_only === 1 && b.scope === 5 && b.judgeMatch === 3 && b.replyTurns === 4 && b.replyMatch === 2 && b.contentMiss === 1 && b.causes.material === 1);
const tk = (key: ColumnKey) => tallyCol(classifyWith(rows, COLUMNS.find((c) => c.key === key)!.on, isTest).filter((c) => c.writerTakeuchi));
t("竹内さんの番だけ（従業員の 6 を除く）", tk("old").turns === 5 && tk("all3").judgeMatch === 4 && tk("all3").scope === 4 && tk("old").judgeMatch === 0);

const ty = byHumanType(ids, { 1: "M", 2: "F", 3: "F", 4: "E" }, cats);
const tE = ty.find((x) => x.type === "E")!, tF = ty.find((x) => x.type === "F")!;
t("型の字ごと: 型E は BURST＋AIX_BY_TEXT で判断の一致・型F は2番中 BURST で1・3本で2", tE.byCol.old.judgeMiss === 1 && tE.byCol.burst.judgeMiss === 1 && tE.byCol.burst_text.judgeOk === 1
  && tF.n === 2 && tF.byCol.burst.judgeOk === 1 && tF.byCol.all3.judgeOk === 2 && ty[0].type === "F");
const tr = transitions(cats.old, cats.burst, ids);
t("移り: 古い→BURST の移りが多い順に id 付きで出る", tr.length === 3 && tr.every((x) => x.n === 1) && tr.some((x) => x.from === "judge_miss:aix_as_reply" && x.to === "skip:greeting_only" && x.ids.join() === "5"));
// 2026-12-24 W1（統括役 12/24「KINDS も入れた時の列を並べる・数え方は変えない」・文は作り物）: 列 all4（3本全部＋AIX_BY_TEXT_KINDS）
t("列 all4 は 3本全部＋KINDS・主な列の最後に並ぶ", (() => { const c = COLUMNS.find((x) => x.key === "all4"); return !!c && c.on.length === 4 && c.on.includes("REPLY_MATCH_AIX_BY_TEXT_KINDS") && COLUMNS.find((x) => x.key === "all3")!.on.every((s) => c.on.includes(s)) && MAIN_COLUMNS.slice(0, 5).join() === "old,burst,burst_text,all3,all4"; })());
{
  // 8: AI は保証会社の AIX・スタッフは同じ種類の中身（保証会社の種類）を手打ち → KINDS だけが一致に（前の列は外れのまま）
  const r8 = row(8, { brain_reply_mode: "aix", brain_action: "guarantor_info", verdict: "different", verdict_detail: vd({ reason: "aix_but_text", path: "AIX", brain_aix: "guarantor_info", draft_acts: [], staff_acts: [] }), staff_texts: [{ text: "保証会社は独立系の保証会社となります！！", at: at(4), burst: true }] });
  const rowsK = [...rows, r8]; const idsK = rowsK.map((r) => r.id);
  const catsK = Object.fromEntries(COLUMNS.map((c) => [c.key, classifyWith(rowsK, c.on, isTest).map(catOf)])) as Record<ColumnKey, Cat[]>;
  const kk = (col: ColumnKey, id: number) => catKey(catsK[col][idsK.indexOf(id)]);
  t("KINDS: 8 は 3本全部まで判断の外れ・4本全部で一致", kk("old", 8) === "judge_miss:scene" && kk("all3", 8) === "judge_miss:scene" && kk("all4", 8) === "match");
  t("KINDS: 前の列（1〜7）は all4 でも all3 と同じ（3 本の上で KINDS が変えるのは 8 だけ）", overlapOf(idsK, catsK).kindsOnTopIds.join() === "8" && [1, 2, 3, 4, 5, 6, 7].every((id) => kk("all4", id) === kk("all3", id)));
  t("KINDS: 前の列は env に =on があっても動かない（KINDS を off に決めて回す）", (() => { process.env.REPLY_MATCH_AIX_BY_TEXT_KINDS = "on"; try { return catKey(classifyWith(rowsK, COLUMNS.find((c) => c.key === "all3")!.on, isTest).map(catOf)[idsK.indexOf(8)]) === "judge_miss:scene"; } finally { delete process.env.REPLY_MATCH_AIX_BY_TEXT_KINDS; } })());
  t("KINDS: env は呼んだ後に戻る", process.env.REPLY_MATCH_AIX_BY_TEXT_KINDS === undefined);
  t("KINDS: 前の作り物の番では 3本の上で KINDS が変える番は 0", ov.kindsOnTopOfAll3 === 0);
}
// 2026-12-24 W1（統括役 12/24「一致の物差しの穴2つ」・文は作り物）: 列 all5（＋AIX_SAME_TEXT）・all6（＋AIX_ESTIMATE_BY_TEXT）
{
  // 9: AI は条件のヒアリングの AIX・スタッフは下書きと同じ文を手打ち（見張りは exact）→ all5 で一致
  const r9 = row(9, { brain_reply_mode: "aix", brain_action: "condition_hearing", verdict: "same", draft_last: "下記のフォーマットにご入力ください！！", verdict_detail: vd({ reason: "exact", path: "AIX", brain_aix: "condition_hearing" }), staff_texts: [{ text: "下記のフォーマットにご入力ください！！", at: at(3), burst: true }] });
  // 10: AI は待ち合わせの AIX・従業員の言い回し（acts_equal_employee_wording）→ all6 でも外れのまま
  const r10 = row(10, { brain_reply_mode: "aix", brain_action: "meeting_place", verdict: "same_meaning", draft_last: "本日のご案内を16時に変更できるか確認させて頂きます！！", verdict_detail: { staff_writer: "employee", reason: "acts_equal_employee_wording", path: "AIX" }, staff_texts: [{ text: "本日のご案内を16時に変更させていただきます！！", at: at(3), burst: true }] });
  // 11: AI は見積書の AIX・まとまりで見積書を手で送った（過去形）→ all6 で一致
  const r11 = row(11, { brain_reply_mode: "aix", brain_action: "estimate_sheet", verdict: "different", verdict_detail: vd({ reason: "aix_but_text", path: "AIX", brain_aix: "estimate_sheet" }), staff_texts: [{ text: "サンプル荘101号室のお見積書お送りさせていただきました！！\nお手隙の際にご査収ください！！", at: at(6), burst: true }] });
  // 12: AI は見積書の AIX・まとまりは約束・後で AIX＋添え書き → all6 でも外れのまま
  const r12 = row(12, { brain_reply_mode: "aix", brain_action: "estimate_sheet", verdict: "partial", draft_last: "御見積書を作成しお送りさせて頂きます！！", verdict_detail: vd({ reason: "fact_one_side", path: "AIX", brain_aix: "estimate_sheet" }), staff_texts: [{ text: "サンプル荘101号室の御見積書を作成しお送りさせて頂きます！！", at: at(5), burst: true }, { text: "お見積書お送りさせていただきました！！ご査収ください！！", at: at(300), burst: false }], staff_aix: [{ aix_type: "estimate_sheet", at: at(299), burst: false }] });
  const rowsS = [...rows, r9, r10, r11, r12]; const idsS = rowsS.map((r) => r.id);
  const catsS = Object.fromEntries(COLUMNS.map((c) => [c.key, classifyWith(rowsS, c.on, isTest).map(catOf)])) as Record<ColumnKey, Cat[]>;
  const ks = (col: ColumnKey, id: number) => catKey(catsS[col][idsS.indexOf(id)]);
  t("列 all5・all6 は 4本全部＋1本ずつ・主な列の最後に並ぶ", (() => { const c5 = COLUMNS.find((x) => x.key === "all5")!, c6 = COLUMNS.find((x) => x.key === "all6")!, c4 = COLUMNS.find((x) => x.key === "all4")!;
    return c5.on.length === 5 && c5.on.includes("REPLY_MATCH_AIX_SAME_TEXT") && c4.on.every((s) => c5.on.includes(s)) && c6.on.length === 6 && c6.on.includes("REPLY_MATCH_AIX_ESTIMATE_BY_TEXT") && c5.on.every((s) => c6.on.includes(s)) && MAIN_COLUMNS.join() === "old,burst,burst_text,all3,all4,all5,all6"; })());
  t("SAME_TEXT: 9 は 4本全部まで判断の外れ・5本で一致", ks("all4", 9) === "judge_miss:scene" && ks("all5", 9) === "match" && ks("all6", 9) === "match");
  t("SAME_TEXT: 従業員の言い回しの 10 は 6本全部でも外れ", ks("all6", 10) === "judge_miss:scene");
  t("ESTIMATE: 11 は 5本まで判断の外れ・6本全部で一致", ks("all5", 11) === "judge_miss:scene" && ks("all6", 11) === "match");
  t("ESTIMATE: まとまりは約束・後で AIX＋添え書きの 12 は 6本全部でも外れ", ks("all6", 12) === "judge_miss:scene");
  const ovS = overlapOf(idsS, catsS);
  t("重なり: 4本の上で SAME_TEXT が変えるのは 9 だけ・5本の上で ESTIMATE が変えるのは 11 だけ", ovS.sameTextOnTopIds.join() === "9" && ovS.estimateOnTopIds.join() === "11");
  t("前の列は env に =on があっても動かない（2本を off に決めて回す）", (() => { process.env.REPLY_MATCH_AIX_SAME_TEXT = "on"; process.env.REPLY_MATCH_AIX_ESTIMATE_BY_TEXT = "on"; try { const c4 = classifyWith(rowsS, COLUMNS.find((c) => c.key === "all4")!.on, isTest).map(catOf); return catKey(c4[idsS.indexOf(9)]) === "judge_miss:scene" && catKey(c4[idsS.indexOf(11)]) === "judge_miss:scene"; } finally { delete process.env.REPLY_MATCH_AIX_SAME_TEXT; delete process.env.REPLY_MATCH_AIX_ESTIMATE_BY_TEXT; } })());
  t("前の作り物の番（1〜8）では 2本が変える番は 0", ov.sameTextOnTopOfAll4 === 0 && ov.estimateOnTopOfAll5 === 0 && [1, 2, 3, 4, 5, 6, 7].every((id) => ks("all6", id) === ks("all4", id)));
}
// 2026-12-25 W1（統括役 12/25 19:36・竹内さんの決め c932b191「AIX の一致は今のまま全部外れ」との食い違いの数え・文は作り物・DB なし）
{
  const PROD = ["REPLY_MATCH_AIX_BY_TEXT_KINDS", "REPLY_MATCH_AIX_SAME_TEXT"];
  const D = "2026-12-10T03:00:00Z"; // JST 12/10 12:00
  const c = (id: number, o: Partial<R>): R => row(id, { customer_turn_at: D, customer_last_at: D, scene_key: "hearing:conditions", ...o });
  const txt = (s: string) => [{ text: s, at: D, burst: true }];
  const G = "保証会社は独立系の保証会社となります！！", F = "下記のフォーマットにご入力ください！！";
  const rowsC: R[] = [
    c(101, { brain_reply_mode: "aix", brain_action: "guarantor_info", verdict: "different", verdict_detail: vd({ reason: "aix_but_text", path: "AIX" }), staff_texts: txt(G) }), // KINDS だけが一致に
    c(102, { brain_reply_mode: "aix", brain_action: "condition_hearing", verdict: "same", draft_last: F, verdict_detail: vd({ reason: "exact", path: "AIX" }), staff_texts: txt(F) }), // SAME_TEXT だけが一致に・90% の数では手打ちの一致
    c(103, { brain_reply_mode: "aix", brain_action: "property_check_result", verdict: "same", verdict_detail: vd({ reason: "aix_same", path: "AIX" }), staff_aix: [{ aix_type: "property_check_result", at: D, burst: true }] }), // 同じ AIX を押した
    c(104, { brain_reply_mode: "aix", brain_action: "property_send", verdict: "same_meaning", verdict_detail: vd({ reason: "aix_same_family_v2", path: "AIX" }), staff_aix: [{ aix_type: "property_recommendation", at: D, burst: true }] }), // 同じ系統の別の AIX
    c(105, { verdict: "same", verdict_detail: vd({ reason: "text_match" }), staff_texts: txt("承知しました！！") }), // AI も返信で一致
    c(106, { brain_reply_mode: "aix", brain_action: "guarantor_info", verdict: "same", draft_last: G, verdict_detail: { staff_writer: "employee", reason: "exact", path: "AIX" }, staff_texts: txt(G) }), // 従業員・KINDS と SAME_TEXT の両方
    c(107, { conversation_id: "test-conv-c932", brain_reply_mode: "aix", brain_action: "condition_hearing", verdict: "same", draft_last: F, verdict_detail: vd({ reason: "exact", path: "AIX" }), staff_texts: txt(F) }), // テストの会話
    c(108, { brain_reply_mode: "aix", verdict: "na", verdict_detail: vd({ reason: "aix_unknown", path: "AIX" }) }), // na は数えない
    c(109, { customer_turn_at: "2026-11-26T03:00:00Z", verdict: "same", verdict_detail: vd({ reason: "text_match" }), staff_texts: txt("承知しました！！") }), // 窓の前（JST 11/26）
    c(110, { brain_reply_mode: "aix", brain_action: "property_check_result", verdict: "same", verdict_detail: vd({ reason: "same_via_mapping", path: "AIX", should_be: { via: "hand" }, raw_reason: "aix_but_text" }), staff_texts: txt("空いております！！") }), // 当てはめ（手打ち）
    c(111, { brain_reply_mode: "aix", brain_action: "property_check_result", verdict: "same", verdict_detail: vd({ reason: "same_via_mapping", path: "AIX", should_be: { via: "mis_press" }, raw_reason: "aix_other" }), staff_aix: [{ aix_type: "property_send", at: D, burst: true }] }), // 当てはめ（押し間違い）
    c(112, { brain_reply_mode: "aix", brain_action: "property_check_result", verdict: "same_meaning", verdict_detail: vd({ reason: "mystery_reason", path: "AIX" }), staff_texts: txt("空いております！！") }), // 名簿に無い理由
    c(113, { customer_turn_at: "2026-11-26T15:30:00Z", verdict: "same", verdict_detail: vd({ reason: "text_match" }), staff_texts: txt("承知しました！！") }), // JST 11/27 00:30＝窓の初めの日
    c(114, { customer_turn_at: "2026-12-24T15:30:00Z", verdict: "same", verdict_detail: vd({ reason: "text_match" }), staff_texts: txt("承知しました！！") }), // JST 12/25 00:30＝主の日の後
    c(115, { customer_turn_at: "2026-11-26T03:00:00Z", brain_reply_mode: "aix", brain_action: "guarantor_info", verdict: "same", draft_last: G, verdict_detail: vd({ reason: "exact", path: "AIX" }), staff_texts: txt(G) }), // 窓の前の KINDS・SAME_TEXT の番（数えない・並べない）
  ];
  const stored = { r28: { value: 71.1, n: 45 }, daily: [{ day: "2026-12-10", scope: "takeuchi", n: 9 }, { day: "2026-11-27", scope: "takeuchi", n: 1 }, { day: "2026-12-10", scope: "all", n: 8 }] };
  const rep = c932Report({ rows: rowsC, isTest, prodOn: PROD, mainDay: "2026-12-24", stored });
  const J = rep.json as { from: string; to: string; A: Record<string, Record<string, { judgeMatch: number; scope: number; replyMatch: number; replyTurns: number }>>; flipsA: C932Flip[]; flipsB: Array<{ id: number; kind: string; tk: boolean; test: boolean }>; B: Record<string, Record<string, { rate: number | null; hit: number; n: number }>>; kinds: Record<string, Record<string, number>>; tests: Record<string, number>; dayDiff: Record<string, number> | null };
  const cols = c932Columns(PROD);
  t("c932 列: 全部 off／今の本番／KINDS だけ off／SAME_TEXT だけ off／＋LATER_AIX だけ on の順（no_both は並べない）", C932_MAIN.join() === "off,prod,no_kinds,no_same,prod_later" && cols.map((x) => x.key).join() === "off,prod,no_kinds,no_same,no_both,prod_later"
    && cols[0].on.length === 0 && cols[1].on.join() === PROD.join() && cols[2].on.join() === "REPLY_MATCH_AIX_SAME_TEXT" && cols[3].on.join() === "REPLY_MATCH_AIX_BY_TEXT_KINDS" && cols[4].on.length === 0
    && cols[5].on.join() === "REPLY_MATCH_LATER_AIX,REPLY_MATCH_AIX_BY_TEXT_KINDS,REPLY_MATCH_AIX_SAME_TEXT" && cols[5].label === "今の本番＋LATER_AIX だけ on" && C932_LATER === "REPLY_MATCH_LATER_AIX");
  t("c932 列: 名簿に無い名前は落とし、並びは SWITCHES の順", c932Columns(["NOPE", "REPLY_MATCH_AIX_SAME_TEXT", "REPLY_MATCH_BURST_ROUTE"])[1].on.join() === "REPLY_MATCH_BURST_ROUTE,REPLY_MATCH_AIX_SAME_TEXT");
  t("c932 窓: reply_match_28d と同じ28日（主の日を含む・JST の日の境）", J.from === "2026-11-27" && J.to === "2026-12-24" && jstDayOf("2026-11-26T15:30:00Z") === "2026-11-27" && inDayWindow("2026-11-26T15:30:00Z", J.from, J.to) && !inDayWindow("2026-11-26T03:00:00Z", J.from, J.to) && !inDayWindow("2026-12-24T15:30:00Z", J.from, J.to) && inDayWindow("2026-12-24T10:00:00Z", J.from, J.to));
  const a = (sc: string, k: string) => J.A[sc][k];
  t("c932 (A) 竹内さんの判断の一致: 全部 off 5/9・本番 7/9・KINDS だけ off 6/9・SAME_TEXT だけ off 6/9", a("takeuchi", "off").judgeMatch === 5 && a("takeuchi", "off").scope === 9 && a("takeuchi", "prod").judgeMatch === 7 && a("takeuchi", "no_kinds").judgeMatch === 6 && a("takeuchi", "no_same").judgeMatch === 6);
  t("c932 (A) 返信の一致は4列とも同じ 2/6（2本は AI が AIX の番の判断だけを変える）", C932_MAIN.every((k) => a("takeuchi", k).replyMatch === 2 && a("takeuchi", k).replyTurns === 6) && C932_MAIN.every((k) => a("all", k).replyMatch === 2 && a("all", k).replyTurns === 7));
  t("c932 (A) 全体: 従業員の両方の番 106 は1本ずつ off では一致のまま（off 5/10・本番 8/10・7/10・7/10）", a("all", "off").judgeMatch === 5 && a("all", "off").scope === 10 && a("all", "prod").judgeMatch === 8 && a("all", "no_kinds").judgeMatch === 7 && a("all", "no_same").judgeMatch === 7);
  const fa = (id: number) => J.flipsA.find((x) => x.id === id);
  t("c932 (A) 答えが変わる番: 101＝KINDS・102＝SAME_TEXT・106＝両方（1本ずつでは変わらない）・それ以外は出ない", J.flipsA.map((x) => x.id).join() === "101,102,106" && fa(101)!.by === "KINDS" && fa(102)!.by === "SAME_TEXT" && fa(106)!.by === "両方（1本ずつでは変わらない）" && !fa(106)!.tk && fa(101)!.tk
    && fa(101)!.prod === "match" && fa(101)!.without === "judge_miss:scene" && fa(101)!.conv === "c101-xxx" && fa(101)!.scene === "hearing:conditions");
  t("c932 (B) 理由の分け: aix_same＝残す・手打ち＝揃え1・同じ系統／窓の中／押し間違い＝揃え2・名簿に無い＝一致のまま・AI が返信と判定の外れは null", c932VerdictKind(rowsC[2]) === "kept" && c932VerdictKind(rowsC[1]) === "text" && c932VerdictKind(rowsC[3]) === "press"
    && c932VerdictKind(rowsC[9]) === "text" && c932VerdictKind(rowsC[10]) === "press" && c932VerdictKind(rowsC[11]) === "other" && c932VerdictKind(rowsC[4]) === null && c932VerdictKind(rowsC[0]) === null
    && c932VerdictKind(c(199, { brain_reply_mode: "aix", verdict: "same_meaning", verdict_detail: vd({ reason: "aix_in_window", path: "AIX" }) })) === "press");
  const b = (sc: string, k: string) => J.B[sc][k];
  t("c932 (B) 竹内さんの 90% の数: 今 90%（9/10）・揃え1 60%（6/10）・揃え2 40%（4/10）（日ごとの % を重みづけ＝replyCompletionOf と同じ）", b("takeuchi", "now").rate === 90 && b("takeuchi", "now").hit === 9 && b("takeuchi", "now").n === 10
    && b("takeuchi", "align1").rate === 60 && b("takeuchi", "align1").hit === 6 && b("takeuchi", "align2").rate === 40 && b("takeuchi", "align2").hit === 4);
  t("c932 (B) 全体: 今 90.9%（10/11）・揃え1 54.5%・揃え2 36.4%", b("all", "now").rate === 90.9 && b("all", "now").n === 11 && b("all", "align1").rate === 54.5 && b("all", "align2").rate === 36.4);
  t("c932 (B) テストの会話も数える（measureDay と同じ）・na と窓の外は数えない", J.tests.takeuchi === 1 && J.tests.all === 1 && J.kinds.takeuchi.text === 3 && J.kinds.takeuchi.press === 2 && J.kinds.takeuchi.kept === 1 && J.kinds.takeuchi.other === 1 && J.kinds.all.text === 4);
  t("c932 (B) 外れに変わる番: 竹内さん 102・104・107（テスト）・110・111・全体は＋106", J.flipsB.filter((x) => x.tk).map((x) => x.id).join() === "102,104,107,110,111" && J.flipsB.map((x) => x.id).join() === "102,104,106,107,110,111" && J.flipsB.find((x) => x.id === 107)!.test && J.flipsB.find((x) => x.id === 104)!.kind === "press");
  t("c932 保存の数と並べる: 日ごとの番の数の違い 竹内さん 0日・全体 2日", !!J.dayDiff && J.dayDiff.takeuchi === 0 && J.dayDiff.all === 2);
  const L = rep.lines;
  const idx = (s: string) => L.findIndex((l) => l.includes(s));
  t("c932 出力の順: 窓 → 【1・2】(A) → 【1・2】(B) → 【3】(A) → 【3】(B) → 【4】(A) → 【4】(B) → 【5】(A) LATER → 【6】(A) LATER", [idx("窓: 2026-11-27〜2026-12-24"), idx("【1・2】(A)"), idx("【1・2】(B)"), idx("【3】(A)"), idx("【3】(B)"), idx("【4】(A)"), idx("【4】(B)"), idx("【5】(A)"), idx("【6】(A)")].every((v, i, xs) => v >= 0 && (i === 0 || v > xs[i - 1])));
  t("c932 出力: 4列の判断の一致・返信の一致と 90% の数の今・揃え1・揃え2", L.includes("    竹内さん 判断の一致: 55.6%（5/9） ／ 77.8%（7/9） ／ 66.7%（6/9） ／ 66.7%（6/9） ／ 77.8%（7/9）") && L.includes("    竹内さん 返信の一致: 33.3%（2/6） ／ 33.3%（2/6） ／ 33.3%（2/6） ／ 33.3%（2/6） ／ 33.3%（2/6）")
    && L.some((l) => l.includes("保存の値 71.1%（45番）／今の判定で数え直し 90%（9/10番）／揃え1（押さずに手打ちの一致を外れ）60%（6/10番）／揃え2（＋押した側も外れ・aix_same だけ一致）40%（4/10番）")));
  t("c932 出力: 答えが変わる番は id・会話の頭8字・場面・理由の名前だけ（お客様の文は出さない）", L.includes("    #101 c101-xxx hearing:conditions KINDS 本番=match 2本 off=judge_miss:scene") && L.some((l) => l.startsWith("    #107 test-con hearing:conditions 揃え1 exact 2026-12-10 テストの会話"))
    && !L.some((l) => /独立系|フォーマット|空いております|承知しました/.test(l)) && !JSON.stringify(rep.json).match(/独立系|フォーマット|空いております|承知しました/));
  t("c932 env は呼んだ後に戻る", ["REPLY_MATCH_AIX_BY_TEXT_KINDS", "REPLY_MATCH_AIX_SAME_TEXT", "REPLY_MATCH_BURST_ROUTE"].every((k) => process.env[k] === undefined));
  // 自己点検（悪い入力）: 本番で2本とも off（env=off）なら、本番の列は全部 off と同じ・答えが変わる番は 0（数え違いで「変わる番」を作らない）
  const off = c932Report({ rows: rowsC, isTest, prodOn: [], mainDay: "2026-12-24" }).json as typeof J;
  t("c932 自己点検: 本番で2本とも off なら本番＝全部 off・変わる番 0・保存の数が無ければ並べない", off.flipsA.length === 0 && off.A.takeuchi.prod.judgeMatch === off.A.takeuchi.off.judgeMatch && off.dayDiff === null);
  t("c932 LATER: LATER_AIX の型の番が無い窓では5列目＝今の本番・答えが変わる番 0・(B) の差 0", (J as unknown as { later: { flips: unknown[] } }).later.flips.length === 0 && a("takeuchi", "prod_later").judgeMatch === a("takeuchi", "prod").judgeMatch && a("all", "prod_later").judgeMatch === a("all", "prod").judgeMatch
    && L.includes("    竹内さん 今の本番→＋LATER_AIX だけ on の差: 判断の一致 ±0・返信の一致 ±0・答えが変わる番 0"));
  // 同じ数え方の点検: 朝の 90% の数を書く側（self-improve measureDay・quality-daily-server.replyMatchOf）が判定 same／same_meaning の割合で、na と未判定を除くこと（書く側が変わったらここが赤＝c932 の (B) を直す）
  const ROOT = join(__dirname, "..", "..", "..");
  const qd = readFileSync(join(ROOT, "app", "lib", "quality-daily-server.ts"), "utf8"), si = readFileSync(join(ROOT, "scripts", "self-improve.ts"), "utf8"), judge = readFileSync(join(ROOT, "app", "lib", "line-watch-judge.ts"), "utf8");
  const IS_MATCH = 'const isMatch = (v: string) => v === "same" || v === "same_meaning";';
  t("c932 同じ数え方: replyMatchOf は same／same_meaning の割合を 0.1 に丸める・na を除く", qd.includes(IS_MATCH) && qd.includes("Math.round((xs.filter((x) => isMatch(x.verdict)).length / xs.length) * 1000) / 10") && /from\("line_watch_turns"\)[^\n]*\.not\("verdict", "is", null\)\.neq\("verdict", "na"\)/.test(qd) && verdictDayValue(8, 9) === 88.9);
  t("c932 同じ数え方: measureDay も同じ一致で na を除き、reply_match_28d は replyCompletionOf（scope takeuchi）", si.includes(IS_MATCH) && /from\("line_watch_turns"\)[^\n]*\.not\("verdict", "is", null\)\.neq\("verdict", "na"\)/.test(si) && si.includes('metric: "reply_match_28d", scope: "takeuchi"') && si.includes("om.replyCompletionOf("));
  t("c932 理由の名簿は見張りの判定が出す名前（名前が変わったら赤）", [...C932_KEPT_REASONS, ...C932_TEXT_REASONS, ...C932_PRESS_REASONS, "same_via_mapping"].every((r) => new RegExp(`reason: (?:[a-z]+ \\? )?"${r}"`).test(judge)));
}
// 2026-12-25 W1 21時台（統括役「今夜の (A) の列に『今の本番＋LATER_AIX だけ on』を足し、reply_match_28d の今の数との差と、差になった番の数を出してください。竹内さんの番と全部の番の両方です」・文は作り物・DB なし）
{
  const PROD = ["REPLY_MATCH_AIX_BY_TEXT_KINDS", "REPLY_MATCH_AIX_SAME_TEXT"];
  const D = "2026-12-10T03:00:00Z";
  const c = (id: number, o: Partial<R>): R => row(id, { customer_turn_at: D, customer_last_at: D, scene_key: "proposing:send", ...o });
  const press = [{ aix_type: "property_send", at: D, burst: false }];
  const said = [{ text: "承知しました！！", at: D, burst: true }];
  const rowsL: R[] = [
    c(201, { verdict: "same", verdict_detail: vd({ reason: "text_match" }), staff_texts: said, staff_aix: press }), // 竹内さん・同じ中身の返信の後に次の手の AIX＝LATER だけが一致に
    c(202, { verdict: "same_meaning", verdict_detail: { staff_writer: "employee", reason: "text_match" }, staff_texts: said, staff_aix: press }), // 従業員・同じ型
    c(203, { verdict: "same", verdict_detail: vd({ reason: "text_but_aix" }), staff_aix: press }), // 理由が text_but_＝LATER の外（外れのまま）
    c(204, { conversation_id: "test-conv-later", verdict: "same", verdict_detail: vd({ reason: "text_match" }), staff_texts: said, staff_aix: press }), // テストの会話: (A) は数えない・(B) は数える
    c(205, { verdict: "different", verdict_detail: vd({ reason: "text_match" }), staff_aix: press }), // 判定が外れ＝LATER の外
    c(206, { verdict: "same", verdict_detail: vd({ reason: "text_match" }), staff_texts: said }), // AI もスタッフも返信で一致（どの列でも一致）
    c(207, { customer_turn_at: "2026-11-26T03:00:00Z", verdict: "same", verdict_detail: vd({ reason: "text_match" }), staff_texts: said, staff_aix: press }), // 窓の前（数えない・並べない）
  ];
  const rep = c932Report({ rows: rowsL, isTest, prodOn: PROD, mainDay: "2026-12-24" });
  type JL = { A: Record<string, Record<string, { judgeMatch: number; scope: number; judgeRate: number | null; replyMatch: number; replyTurns: number; replyRate: number | null }>>; B: Record<string, Record<string, { rate: number | null; hit: number; n: number }>>; later: { label: string; on: string[]; recountOn: string[]; flips: C932LaterFlip[]; B: Record<string, C932LaterB> } };
  const J = rep.json as unknown as JL;
  const a = (sc: string, k: string) => J.A[sc][k];
  t("c932 LATER (A) 竹内さん: 判断の一致 本番 1/4 → ＋LATER 2/4（201 だけが変わる）・返信の一致は動かない 1/1", a("takeuchi", "prod").judgeMatch === 1 && a("takeuchi", "prod").scope === 4 && a("takeuchi", "prod_later").judgeMatch === 2 && a("takeuchi", "prod_later").scope === 4
    && a("takeuchi", "prod").replyMatch === 1 && a("takeuchi", "prod").replyTurns === 1 && a("takeuchi", "prod_later").replyMatch === 1 && a("takeuchi", "prod_later").replyTurns === 1);
  t("c932 LATER (A) 全体: 本番 1/5 → 3/5（201・202）・LATER は KINDS／SAME_TEXT の列を動かさない", a("all", "prod").judgeMatch === 1 && a("all", "prod").scope === 5 && a("all", "prod_later").judgeMatch === 3 && a("all", "no_kinds").judgeMatch === 1 && a("all", "off").judgeMatch === 1);
  t("c932 LATER (A) 答えが変わる番: 201（竹内さん）・202（従業員）だけ＝判断の外れ（aix_as_reply）→一致・text_but_ の番・判定が外れ・テストの会話・窓の外は出ない", J.later.flips.map((x) => x.id).join() === "201,202" && J.later.flips[0].tk && !J.later.flips[1].tk
    && J.later.flips.every((x) => x.prod === "judge_miss:aix_as_reply" && x.later === "match") && J.later.flips[0].conv === "c201-xxx" && J.later.flips[0].scene === "proposing:send");
  const lb = (sc: string) => J.later.B[sc];
  t("c932 LATER (B): LATER_AIX だけ on で数え直しても今と同じ（差 0・差になった番 0）＝見張りの判定はスイッチを読まない", lb("takeuchi").on.rate === J.B.takeuchi.now.rate && lb("takeuchi").on.rate === 80 && lb("takeuchi").diffRate === 0 && lb("takeuchi").diffTurns === 0
    && lb("all").on.rate === J.B.all.now.rate && lb("all").on.rate === 83.3 && lb("all").diffRate === 0 && lb("all").diffTurns === 0
    && J.later.recountOn.join() === "REPLY_MATCH_LATER_AIX,REPLY_MATCH_AIX_BY_TEXT_KINDS,REPLY_MATCH_AIX_SAME_TEXT"); // 数え直しは本当に LATER_AIX を on にして回した
  t("c932 LATER (B): (A) で答えが変わる番は (B) では今も一致（テストの会話も入れる）竹内さん 2/2（テスト 1）・全体 3/3", lb("takeuchi").inB.n === 2 && lb("takeuchi").inB.match === 2 && lb("takeuchi").inB.tests === 1 && lb("all").inB.n === 3 && lb("all").inB.match === 3 && lb("all").inB.tests === 1);
  t("c932 LATER (B) 参考: (B) の今で同じ番を外れにすると 竹内さん 40%（2/5）・全体 33.3%（2/6）", lb("takeuchi").asMiss.rate === 40 && lb("takeuchi").asMiss.hit === 2 && lb("takeuchi").asMiss.n === 5 && lb("all").asMiss.rate === 33.3 && lb("all").asMiss.n === 6);
  const L = rep.lines;
  t("c932 LATER 出力: 5列目・差の行・(B) の数え直しの行・【5】【6】の一覧（id・会話の頭8字・場面だけ）", L.includes("    竹内さん 判断の一致: 25%（1/4） ／ 25%（1/4） ／ 25%（1/4） ／ 25%（1/4） ／ 50%（2/4）")
    && L.includes("    竹内さん 今の本番→＋LATER_AIX だけ on の差: 判断の一致 +25pt・返信の一致 ±0・答えが変わる番 1") && L.includes("    全体 今の本番→＋LATER_AIX だけ on の差: 判断の一致 +40pt・返信の一致 ±0・答えが変わる番 2")
    && L.includes("    竹内さん LATER_AIX だけ on で数え直し: 80%（4/5番）（今との差 ±0・差になった番 0＝見張りの判定はスイッチを読まない）・(A) で答えが変わる番は (B) で一致 2/2番（テストの会話 1）・参考 (B) の今で同じ番を外れにすると 40%（2/5番）")
    && L.includes("  【5】(A) 今の本番＋LATER_AIX だけ on で答えが変わる竹内さんの番 1") && L.includes("    #201 c201-xxx proposing:send 本番=judge_miss:aix_as_reply ＋LATER=match") && L.includes("  【6】(A) 今の本番＋LATER_AIX だけ on で答えが変わる全体の番 2")
    && !L.some((l) => /承知しました/.test(l)) && !JSON.stringify(rep.json).includes("承知しました"));
  t("c932 LATER env は呼んだ後に戻る", ["REPLY_MATCH_LATER_AIX", "REPLY_MATCH_AIX_BY_TEXT_KINDS", "REPLY_MATCH_AIX_SAME_TEXT"].every((k) => process.env[k] === undefined));
  // 自己点検（悪い入力）: 本番で LATER_AIX が既に on なら、5列目＝今の本番（答えが変わる番を作らない）・名前にそう書く
  const already = c932Report({ rows: rowsL, isTest, prodOn: [...PROD, "REPLY_MATCH_LATER_AIX"], mainDay: "2026-12-24" }).json as unknown as JL;
  t("c932 LATER 自己点検: 本番で既に on なら5列目＝今の本番・変わる番 0・名前に「本番で既に on」", already.later.flips.length === 0 && already.A.takeuchi.prod_later.judgeMatch === already.A.takeuchi.prod.judgeMatch && already.A.takeuchi.prod.judgeMatch === 2 && /本番で既に on/.test(already.later.label));
  // 自己点検（部品）: c932LaterFlips は pick の外を出さず、同じ答えの番を出さない
  const m: Cat = { kind: "match" }, jm: Cat = { kind: "judge_miss", cause: "aix_as_reply" };
  const lf = c932LaterFlips([{ id: 1, conversation_id: "x1", scene_key: null }, { id: 2, conversation_id: "x2" }, { id: 3, conversation_id: "x3" }], [jm, jm, m], [m, m, m], [true, false, true], (i) => i !== 1);
  t("c932 LATER 部品: pick の外（2）と同じ答え（3）は出さない・場面が無ければ「場面なし」", lf.map((x) => x.id).join() === "1" && lf[0].scene === "場面なし" && lf[0].prod === "judge_miss:aix_as_reply" && lf[0].later === "match");
}
console.log(`reply-match-columns: ${n} 件 OK`);
