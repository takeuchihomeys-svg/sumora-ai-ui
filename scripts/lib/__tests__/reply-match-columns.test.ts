// 2026-12-23 作業員W1（統括役の頼み）: 物差しのスイッチを並べて数える部品（scripts/lib/reply-match-columns.ts）の試験（作り物の番・DB なし）
// 実行: npx tsx scripts/lib/__tests__/reply-match-columns.test.ts
import assert from "node:assert/strict";
import { classifyWith, catOf, catKey, tallyCol, overlapOf, byHumanType, transitions, COLUMNS, MAIN_COLUMNS, type ColumnKey, type Cat } from "../reply-match-columns";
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
console.log(`reply-match-columns: ${n} 件 OK`);
