// 実行: npx tsx app/lib/__tests__/second-takeuchi-records.test.ts
// 2026-12-24 作業員W1（竹内さんの決め KB 20a19fea・6241d4b1・台帳 #1613）: 第2の竹内 ①記録 と ③予想 の1行の作り方・伏せ方・二重の外し方。
//   値はすべて合成（名前は「架空」「日野」・物件はサンプルハイツ北堀江 101号室／モデルコート西長堀 202号室・id は作った物）
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  ST2_KINDS, ST2_MASK_VERSION, ST2_THOUGHT_ID_RE, DOC_CONTEXT, isOwnerAnswered, ownerTextNames, convNameTokens, maskOwnerText, maskConvText,
  kbSceneOf, sendSceneOf, kbKindOf, kbRecord, pointerRecord, answerRecord, parseMemoryNote, memoryDateOf, memoryRecord, customerTurnBefore,
  sendRecord, watchSentText, editedDraftRecord, exemplarMerge, applyMerges, parseVerdictText, thoughtIdsIn, answerStartsWithOption, questionPrediction, OWNER_DELEGATED, DELEGATED_NOTE,
  optionMarkOf, ST2_OPTION_MARK_RULE, kb8sIn, missThoughtLinkOf,
  resolveKbIds, cutText, pointerKeepPlan, type St2Record, type St2Merge, type KbStateIn, type MsgIn,
} from "../second-takeuchi-records";
import { parseAiVerdict } from "../../../scripts/lib/takeuchi-model";
import { YUMA_CONVERSATION_ID } from "../test-conversations";

let pass = 0, fail = 0;
function t(name: string, cond: boolean, note = "") { if (cond) { pass++; console.log(`  ✓ ${name}`); } else { fail++; console.log(`  ✗ ${name} ${note}`); } }
const U = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const people = [{ customer_name: "架空 花子", call_name: "はなこ" }, { customer_name: "日野", call_name: null }, { customer_name: "竹内 悠馬", call_name: null }, { customer_name: "あ", call_name: null }];
const NAMES = ownerTextNames(people);

console.log("竹内さんの答えの数え方（統括役の決め・固定）");
t("answered＋答え＋答えた時刻 → 数える", isOwnerAnswered({ status: "answered", answer: "4つにする", answered_at: "2026-12-24T06:45:00Z" }));
t("obsolete は数えない", !isOwnerAnswered({ status: "obsolete", answer: "x", answered_at: "2026-12-24T06:45:00Z" }));
t("答えの無い answered は数えない", !isOwnerAnswered({ status: "answered", answer: "  ", answered_at: "2026-12-24T06:45:00Z" }));
t("答えた時刻の無い answered は数えない", !isOwnerAnswered({ status: "answered", answer: "はい", answered_at: null }));

console.log("伏せる名前の名簿");
t("姓・名・続けた形・呼び名が入る", ["架空花子", "架空", "花子", "はなこ", "日野"].every((n) => NAMES.includes(n)), NAMES.join(","));
t("スタッフの名前（竹内・悠馬を含む表示名）は入らない", !NAMES.some((n) => n.includes("竹内")));
t("1字の名前は入らない", !NAMES.includes("あ"));
t("長い順", NAMES.indexOf("架空花子") < NAMES.indexOf("架空"));

console.log("竹内さんの言葉の伏せ（maskOwnerText）");
{
  const src = "架空さんの件で竹内さん「12月26日の内覧は管理会社様に確認してから」。日野駅の物件・日野様は別。#12 架空 内覧済み・090-1234-5678・https://suumo.jp/chintai/x";
  const m = maskOwnerText(src, NAMES);
  t("敬称の続くお客様の名前はお客様", m.startsWith("お客様の件で") && m.includes("日野駅の物件・お客様は別"), m);
  t("竹内さん・管理会社様は残る（maskPII の敬称の網を使わない）", m.includes("竹内さん「") && m.includes("管理会社様"), m);
  t("日付は丸めない", m.includes("12月26日"), m);
  t("駅名（敬称なし）は残す", m.includes("日野駅"), m);
  t("「#12 名前」の形も伏せる", m.includes("#12 お客様 内覧済み"), m);
  t("携帯・URL を伏せる", !m.includes("090-1234-5678") && m.includes("〔物件のURL〕"), m);
  t("氏名の欄の値を伏せる", maskOwnerText("氏名：架空花子\nお名前：", NAMES) === "氏名：〇〇\nお名前：", maskOwnerText("氏名：架空花子\nお名前：", NAMES));
}

console.log("会話の文の伏せ（maskConvText）");
{
  const tok = convNameTokens({ customer_name: "架空 花子", call_name: null }, ["はなちゃんさん、ご連絡ありがとうございます"]);
  const s = maskConvText("架空さん、サンプルハイツ北堀江 101号室は12月26日に内覧できます。", { tokens: tok, names: NAMES, side: "staff" });
  t("その会話のお客様の名前は YUMA", s.text.startsWith("YUMAさん、") && !s.doc, s.text);
  t("物件名・日付は残す", s.text.includes("サンプルハイツ北堀江 101号室") && s.text.includes("12月26日"), s.text);
  t("竹内さんの呼び方（送った文の頭）も伏せる名前に", tok.includes("はなちゃん"), tok.join(","));
  const form = "【お申込者様記入欄】\n氏名：架空花子\n生年月日：1990年1月1日\n携帯：090-1234-5678";
  t("記入済みの申込フォームは doc（記録に入れない）", maskConvText(form, { tokens: tok, names: NAMES, side: "customer" }).doc);
}

console.log("場面");
t("札の場面", kbSceneOf({ title: "【決定】何か", tags: ["場面:内覧"] }).scene === "viewing" && kbSceneOf({ title: "x", tags: ["場面:内覧"] }).raw === "場面:内覧");
t("札が無ければ題の型（KB_SCENES の並びで最初に当たる場面）", kbSceneOf({ title: "【決定】見積書の催促はすぐ見積書の AIX", tags: [] }).scene === "cost" && kbSceneOf({ title: "【決定】見積書の後のお礼は段で", tags: [] }).scene === "ack");
t("AIX の種類で決まる場面", sendSceneOf("property_recommendation", null) === "property_send" && sendSceneOf("estimate_sheet", "ありがとう") === "cost");
t("お客様の番が無く種類でも決まらない時は null", sendSceneOf("property_check_result", null) === null);

console.log("設計知見の竹内さんの決め（kb:）");
{
  const r = kbRecord({ id: U(1), title: "【決定】内覧に足す部屋はその日に空きが分かる物だけ", context: "12/24 竹内さん「その日に空きが分かってたらそのまま」", tags: ["竹内さんの決定", "場面:内覧"], priority: 1, is_current: true, created_at: "2026-12-24T06:20:00Z" }, NAMES).record!;
  t("決め・言葉は状況の「…」・そのまま", r.kind === "decision" && r.quote === "その日に空きが分かってたらそのまま" && r.verbatim && r.origin_ref === `kb:${U(1)}`, JSON.stringify(r));
  t("context は題・場面・kb_ids", r.context === "【決定】内覧に足す部屋はその日に空きが分かる物だけ" && r.scene === "viewing" && r.kb_ids[0] === U(1));
  t("伏せの版・取り込みの印", r.mask_version === ST2_MASK_VERSION && r.ingested_by === "second-takeuchi-import");
  const noQ = kbRecord({ id: U(2), title: "【決定】何卒は通の終わり方で", context: "作業員の読み", tags: [], priority: 1, is_current: false, created_at: "2026-12-24T03:00:00Z", retired_at: "2026-12-24T05:00:00Z", retired_reason: "新しい決めで上書き" }, NAMES).record!;
  t("「…」が無ければ題・そのままでない", noQ.quote === "【決定】何卒は通の終わり方で" && !noQ.verbatim && noQ.context === null);
  t("退役しても消さない（retired_at・理由）", noQ.retired_at === "2026-12-24T05:00:00.000Z" && noQ.retired_reason === "新しい決めで上書き");
  t("P2 の札付きは入れない", kbRecord({ id: U(3), title: "【決定】x", tags: [], priority: 2, created_at: "2026-12-24T00:00:00Z" }, NAMES).skip === "not_p01");
  t("竹内さんの決めでない行は入れない", kbRecord({ id: U(4), title: "診断: x", tags: ["汎用"], priority: 1, created_at: "2026-12-24T00:00:00Z" }, NAMES).skip === "not_owner");
  t("題で指示・訂正", kbKindOf("竹内さんの指示（12/01）: x") === "instruction" && kbKindOf("竹内さんの訂正: x") === "correction" && kbKindOf("竹内さんの決定: x") === "decision");
}

console.log("指摘の帳面（op:）");
{
  t("source=kb は決めの行に重ねる（二重にしない）", JSON.stringify(pointerRecord({ id: 7, quote: "x", source: "kb", source_ref: U(1), created_at: "2026-12-24T00:00:00Z" }, NAMES).merge) === JSON.stringify({ into: `kb:${U(1)}`, also: "op:7" }));
  const res = (id8: string) => (id8 === "00000000" ? U(9) : null);
  const mt = pointerRecord({ id: 8, quote: "物件判断する部分かなり弱い", source: "meeting", areas: ["AIX"], kb_ids: ["00000000", "ffffffff"], said_at: "2026-11-15T01:00:00Z", created_at: "2026-11-15T02:00:00Z" }, NAMES, res).record!;
  t("打ち合わせ → meeting・そのまま・8字の kb を引き直す（引けない物は外す）", mt.kind === "meeting" && mt.verbatim && mt.kb_ids.join() === U(9) && mt.said_at === "2026-11-15T01:00:00.000Z" && mt.scene_raw === "AIX");
  const wi = pointerRecord({ id: 9, quote: "AIX の物件の当ての強化", source: "work_item", created_at: "2026-12-24T00:00:00Z" }, NAMES).record!;
  t("台帳から → instruction・台帳の題はそのままでない", wi.kind === "instruction" && !wi.verbatim);
  const wq = pointerRecord({ id: 10, quote: "竹内さん「ピッカーで選ばせて」の頼み", source: "work_item", created_at: "2026-12-24T00:00:00Z" }, NAMES).record!;
  t("台帳から でも竹内さんの「…」があれば言葉そのまま", wq.quote === "ピッカーで選ばせて" && wq.verbatim);
  t("8字の引き直し: uuid はそのまま・重ねない", resolveKbIds([U(5), U(5), "00000000"], res).join() === `${U(5)},${U(9)}`);
}

console.log("問いの答え（oq:）");
{
  const r = answerRecord({ id: U(20), topic: "第2の竹内", question: "表を4つにしてよいですか？", status: "answered", answer: "4つにする（おすすめ）", answered_at: "2026-12-24T06:45:00Z", kb_id: U(21), created_at: "2026-12-24T06:42:00Z" }, NAMES).record!;
  t("答え・問いは context・そのまま", r.kind === "answer" && r.quote === "4つにする（おすすめ）" && r.context === "【第2の竹内】表を4つにしてよいですか？" && r.verbatim && r.kb_ids[0] === U(21));
  t("答えの時刻", r.said_at === "2026-12-24T06:45:00.000Z");
  t("答えていない問いは入れない", answerRecord({ id: U(22), status: "open", answer: null, answered_at: null, created_at: "2026-12-24T00:00:00Z" }, NAMES).skip === "not_owner");
}

console.log("記憶のファイル（mem:）");
{
  const text = "---\nname: feedback-x\ndescription: 12/21 竹内さん「何で質上がるためのことしていない」→外れの多い型から\nmetadata:\n  type: feedback\n  modified: 2026-12-23T00:02:16.862Z\n---\n\n本文。架空さんの件。\n";
  const p = parseMemoryNote(text);
  t("頭を読む", p.name === "feedback-x" && p.type === "feedback" && p.modified === "2026-12-23T00:02:16.862Z" && p.body.includes("本文"));
  const r = memoryRecord({ file: "feedback_quality_x.md", text, mtimeMs: Date.parse("2026-12-23T00:02:16Z") }, NAMES).record!;
  t("説明の頭の日・言葉そのまま", r.said_at === "2026-12-21T03:00:00.000Z" && r.quote === "何で質上がるためのことしていない" && r.verbatim && r.origin_ref === "mem:feedback_quality_x.md", JSON.stringify(r));
  t("年をまたぐ（12/30 の注を 1/2 に直した）", memoryDateOf("12/30 竹内さん", "2027-01-02T00:00:00Z") === "2026-12-30T03:00:00.000Z");
  t("無い日は null", memoryDateOf("2/30 x", "2026-12-23T00:00:00Z") === null && memoryDateOf("日付なし", "2026-12-23T00:00:00Z") === null);
  t("project_ のファイルは入れない", memoryRecord({ file: "project_x.md", text, mtimeMs: 0 }, NAMES).skip === "not_memory_kind");
}

console.log("送った LINE・押した AIX（msg:・aix:）");
{
  const conv = "c0000000-0000-4000-8000-000000000001";
  const mk = (id: string, sender: string, text: string, min: number, extra: Partial<MsgIn> = {}): MsgIn => ({ id, conversation_id: conv, sender, text, created_at: new Date(Date.parse("2026-12-20T03:00:00Z") + min * 60_000).toISOString(), ...extra });
  const tk = { staff_writer: "takeuchi", staff_writer_confidence: "sure" };
  const all = [mk("m1", "customer", "架空です。", 0), mk("m2", "customer", "サンプルハイツ北堀江 101号室は空いてますか？", 1), mk("m3", "staff", "確認いたします", 2, tk), mk("m4", "staff", "空室でございます", 3, tk)];
  t("前のお客様の番（間のこちらの送信を飛ばす）", customerTurnBefore(all, "m4") === "架空です。\nサンプルハイツ北堀江 101号室は空いてますか？" && customerTurnBefore(all, "m1") === null);
  const tok = convNameTokens({ customer_name: "架空", call_name: null });
  const s = sendRecord({ m: all[3], customerTurn: customerTurnBefore(all, "m4"), tokens: tok, names: NAMES }).record!;
  t("AIX でない送信 → sent_line（msg:）・context はお客様の番を伏せた物", s.kind === "sent_line" && s.origin_ref === "msg:m4" && s.context === "YUMAです。\nサンプルハイツ北堀江 101号室は空いてますか？" && s.conversation_id === conv, JSON.stringify(s));
  const a = sendRecord({ m: { ...all[3], id: "m5", is_aix_generated: true, line_message_id: "L5" }, aix: { id: U(30), aix_type: "property_recommendation", check_pattern: null }, customerTurn: "物件ありますか", tokens: tok, names: NAMES, also: ["tc:m5"] }).record!;
  t("AIX の送信 → pressed_aix（aix:）・also_in に msg:", a.kind === "pressed_aix" && a.origin_ref === `aix:${U(30)}` && a.also_in.join() === "msg:m5,tc:m5" && a.scene === "property_send" && a.scene_raw === "property_recommendation");
  const noLog = sendRecord({ m: { ...all[3], id: "m6", is_aix_generated: true }, customerTurn: null, tokens: tok, names: NAMES }).record!;
  t("AIX の記録が引けない AIX の送信も pressed_aix（msg:）", noLog.kind === "pressed_aix" && noLog.origin_ref === "msg:m6" && noLog.scene_raw === "aix_unknown");
  t("見分けが sure でない・お客様の通は入れない", sendRecord({ m: { ...all[3], staff_writer_confidence: "guess" }, customerTurn: null, tokens: tok, names: NAMES }).skip === "not_takeuchi" && sendRecord({ m: all[0], customerTurn: null, tokens: tok, names: NAMES }).skip === "not_takeuchi");
  t("テストの会話（YUMA）は入れない", sendRecord({ m: { ...all[3], conversation_id: YUMA_CONVERSATION_ID }, customerTurn: null, tokens: tok, names: NAMES }).skip === "test_conversation");
  t("申込の書類の番は入れない（送信もお客様の番も）", sendRecord({ m: { ...all[3], text: "本人確認書類の写真をお送りください" }, customerTurn: null, tokens: tok, names: NAMES }).skip === "apply_docs" && sendRecord({ m: all[3], customerTurn: "源泉徴収票を送ります", tokens: tok, names: NAMES }).skip === "apply_docs");
  t("書類・記入済みのフォームの送信は入れない", sendRecord({ m: { ...all[3], text: "【緊急連絡先】\n架空花子\n090-1234-5678\n〒530-0001" }, customerTurn: null, tokens: tok, names: NAMES }).skip === "pii_document");
}

console.log("直した下書き（turn:）");
{
  const base = { id: 501, conversation_id: "c0000000-0000-4000-8000-000000000002", customer_turn_at: "2026-12-20T03:00:00Z", staff_first_at: "2026-12-20T03:05:00Z", scene_key: "viewing", verdict_detail: { staff_writer: "takeuchi" } };
  const st = [{ at: "2026-12-20T03:05:00Z", burst: true, text: "モデルコート西長堀 202号室は12月26日にご内覧いただけます。" }, { at: "2026-12-20T05:00:00Z", burst: false, text: "後の通" }];
  t("最初のまとまりの文だけ", watchSentText(st) === "モデルコート西長堀 202号室は12月26日にご内覧いただけます。" && watchSentText([{ text: "a", burst: false }]) === "a");
  const r = editedDraftRecord({ ...base, draft_first: "ご内覧は管理会社に確認いたします。", staff_texts: st }, { tokens: [], names: NAMES, also: ["msg:m9"] }).record!;
  t("下書きと違う送信 → edited_draft・context は下書き", r.kind === "edited_draft" && r.origin_ref === "turn:501" && r.context === "下書き: ご内覧は管理会社に確認いたします。" && r.turn_id === 501 && r.scene === "viewing" && r.also_in.join() === "msg:m9");
  t("下書きのまま送った番は入れない（sent_line が持つ）", editedDraftRecord({ ...base, draft_first: "モデルコート西長堀 202号室は12月26日に ご内覧いただけます。", staff_texts: st }, { tokens: [], names: NAMES }).skip === "same_as_draft");
  t("下書きの無い番・竹内さんでない番は入れない", editedDraftRecord({ ...base, draft_first: null, staff_texts: st }, { tokens: [], names: NAMES }).skip === "no_draft" && editedDraftRecord({ ...base, verdict_detail: { staff_writer: "employee" }, draft_first: "x", staff_texts: st }, { tokens: [], names: NAMES }).skip === "not_takeuchi");
}

console.log("二重の外し方");
{
  const rec = (ref: string, also: string[] = [], kind: St2Record["kind"] = "sent_line"): St2Record => ({ origin_ref: ref, kind, said_at: "2026-12-20T03:00:00.000Z", scene: null, scene_raw: null, source_table: "messages", source_id: ref, also_in: also, quote: "q", context: null, verbatim: true, axis_values: {}, axis_values_by: null, conversation_id: null, turn_id: null, kb_ids: [], mask_version: ST2_MASK_VERSION, retired_at: null, retired_reason: null, ingested_by: "x" });
  const tcM = exemplarMerge("takeuchi_compose_examples", "m1", "m1")!, txM = exemplarMerge("takeuchi_exemplars", "tx1", "m2")!, stM = exemplarMerge("second_takeuchi_examples", 3, U(30))!;
  t("手本の表の印の形", tcM.into === "msg:m1" && tcM.also === "tc:m1" && txM.also === "tx:tx1" && stM.into === `aix:${U(30)}` && stM.also === "st2:3" && exemplarMerge("takeuchi_exemplars", "x", null) === null);
  const out = applyMerges([rec("msg:m1"), rec("msg:m1"), rec(`aix:${U(30)}`, ["msg:m2"], "pressed_aix")], [tcM, txM, stM, { into: "msg:none", also: "tc:none" }]);
  const by = new Map(out.records.map((r) => [r.origin_ref, r]));
  t("同じ origin_ref は1行", out.records.length === 2);
  t("印は残す行の also_in へ・AIX の送信は msg:<id> でも引ける", by.get("msg:m1")!.also_in.join() === "tc:m1" && by.get(`aix:${U(30)}`)!.also_in.join() === "msg:m2,tx:tx1,st2:3" && out.applied === 3);
  t("行の無い印は unresolved（表の行に足す）", out.unresolved.length === 1 && out.unresolved[0].into === "msg:none");
  // 直した下書きの行も also_in に送信の msg: を持つ＝手本の印をそちらへ付けない（送信の行が窓の外なら unresolved＝表の AIX の行だけを探す）
  const out2 = applyMerges([rec("turn:7", ["msg:m7"], "edited_draft")], [exemplarMerge("takeuchi_exemplars", "tx7", "m7")!]);
  t("手本の印は直した下書きの行に付けない", out2.applied === 0 && out2.unresolved.length === 1 && out2.records[0].also_in.join() === "msg:m7");
}

console.log("③予想（問いの予想）");
{
  const axes = new Set(["stage", "property_state", "certainty", "timing"]), principles = new Set(["move_next_step", "no_assert_without_basis"]);
  const v1 = "予想: 内覧済みなら申込へ｜軸: お客様の段（stage）×物件の状態（property_state）｜原則: 次の一歩へ動かす（move_next_step）｜自信: 中";
  const pv = parseVerdictText(v1)!;
  t("決まった形を読む・takeuchi-model と同じ答え", pv.predicted === "内覧済みなら申込へ" && pv.confidence === "中" && JSON.stringify(pv) === JSON.stringify(parseAiVerdict(v1)));
  t("自信の後ろの注も読む（takeuchi-model は読まない形）", parseVerdictText("予想: 作る｜軸: —（仕組みの問い）｜原則: 入れ物を先に｜自信: 高（聞く前のおすすめ＝予想）")?.confidence === "高");
  t("軸・原則の（id）を考えの id に（知っている物だけ）", thoughtIdsIn(pv.axis, axes, "ax").join() === "ax:stage,ax:property_state" && thoughtIdsIn(pv.principle, principles, "pr").join() === "pr:move_next_step" && thoughtIdsIn("つながりの向き（linkage）", axes, "ax").length === 0);
  const q = { id: U(40), question: "q", created_at: "2026-12-24T05:40:00Z", status: "answered", answered_at: "2026-12-24T06:10:00Z" };
  const miss = questionPrediction({ ...q, ai_verdict: "予想: 7日たっていたら確かめる｜軸: こちらが確かに言えるか（certainty）｜原則: 確かめずに言い切らない（no_assert_without_basis）｜自信: 低", owner_verdict: "外れ:軸", answer: "その日に空きが分かれば", recommended: "7日" }, { axes, principles, names: NAMES })!;
  t("統括役の 外れ:軸 → 外れ・層 axis・外れた考え", miss.verdict === "外れ" && miss.miss_layer === "axis" && miss.miss_thought_id === "ax:certainty" && miss.verdict_by === "owner_verdict" && miss.confidence === "低" && miss.predicted_by === "oq.ai_verdict");
  t("聞く前の予想（made_before）・時刻", miss.made_before && miss.basis_at === "2026-12-24T05:40:00.000Z" && miss.resolved_at === "2026-12-24T06:10:00.000Z" && miss.target_ref === `oq:${U(40)}`);
  const rule = questionPrediction({ ...q, recommended: "4つにする（おすすめ）", answer: "4つにする。ただし今夜", owner_verdict: null }, { axes, principles, names: NAMES })!;
  t("統括役の採点が無い時は、答えがおすすめで始まれば当たり（rule）", rule.verdict === "当たり" && rule.verdict_by === "rule:answer_starts_with_recommended" && rule.predicted_by === "oq.recommended" && rule.thought_ids.length === 0);
  const pend = questionPrediction({ ...q, recommended: "A", answer: "Bで", owner_verdict: null }, { axes, principles, names: NAMES })!;
  t("それ以外は採点待ち（verdict null・答えは残す）", pend.verdict === null && pend.actual === "Bで" && pend.resolved_at !== null);
  // 2026-12-31 統括役（#2177・KB 7349b51e）: 任せた問いは採点済み（verdict null・verdict_by owner_verdict・注）＝規則の当たりにも採点待ちにもしない
  const delegRec = questionPrediction({ ...q, recommended: "済みにする（オススメ）", answer: "済みにする（オススメ）｜竹内さん「オススメで全部進めて」", owner_verdict: "任せた" }, { axes, principles, names: NAMES })!;
  t("任せた＋オススメで始まる答え→規則の当たりにしない（当たりの率を上げない）", delegRec.verdict === null && delegRec.verdict_by === "owner_verdict" && delegRec.note === DELEGATED_NOTE && delegRec.verdict_at === null, JSON.stringify({ v: delegRec.verdict, by: delegRec.verdict_by }));
  const delegNoRec = questionPrediction({ ...q, recommended: null, ai_verdict: "予想: 今のまま｜軸: 数え方（count）｜原則: 見える数だけ上げない（move_next_step）｜自信: 中", answer: "推奨で", owner_verdict: OWNER_DELEGATED }, { axes, principles, names: NAMES })!;
  t("任せた＋オススメの無い問い→採点待ちにしない（verdict_by で分かる）", delegNoRec.verdict === null && delegNoRec.verdict_by === "owner_verdict" && delegNoRec.predicted_by === "oq.ai_verdict" && delegNoRec.note === DELEGATED_NOTE);
  t("任せたでない問いの注は空のまま", pend.note === null && rule.note === null && miss.note === null);
  t("任せたの字は owner-model-metrics と同じ", OWNER_DELEGATED === "任せた");
  // 同じ型の守り（#2177）: 流れの点検の印の名前（check-improve-flow の VERDICT_NAMES）は全部、取り込みで採点済み（verdict_by owner_verdict）になる
  //   ＝点検に印を足したのに取り込みを直し忘れると、ここで止まる（12/28 の「任せた」は点検と owner-model-metrics にだけ入り、取り込みに入らなかった）
  {
    const src = readFileSync(join(__dirname, "..", "..", "..", "scripts", "check-improve-flow.ts"), "utf8");
    const m = src.match(/const VERDICT_NAMES = '\(([^)]*)\)'/);
    const names = m ? [...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]) : [];
    t("点検の印の名前を読めた（5つ以上）", names.length >= 5, JSON.stringify(names));
    const unmapped = names.filter((nm) => questionPrediction({ ...q, recommended: null, ai_verdict: "予想: A｜軸: 段（stage）｜原則: 次へ（move_next_step）｜自信: 中", answer: "Bで", owner_verdict: nm }, { axes, principles, names: NAMES })?.verdict_by !== "owner_verdict");
    t("点検の印の名前は全部、取り込みで採点済みになる（写らない名前 0）", unmapped.length === 0, JSON.stringify(unmapped));
  }
  const open = questionPrediction({ ...q, status: "open", answered_at: null, answer: null, recommended: "A" }, { axes, principles, names: NAMES })!;
  t("答え待ちの問い: 答え無し・made_before", open.resolved_at === null && open.actual === null && open.made_before);
  t("おすすめも予想も無い問いは作らない", questionPrediction({ ...q, recommended: null, ai_verdict: null }, { axes, principles, names: NAMES }) === null);
  t("おすすめで始まるかの見方（おすすめの印・空白は外す）", answerStartsWithOption("4つ にする", "4つにする（おすすめ）") && !answerStartsWithOption("A", ""));

  // 2027-01-02 作業員W1（#1667 ①②）: 選択肢の印で採点（自由文は当てない）・外れを考えに結ぶ（（id）→ 決めの id8 → 考えの名前）
  t("印の読み（カタカナは区切りがある時だけ・頭の括弧は読み飛ばす）", optionMarkOf("ア 即入居") === "ア" && optionMarkOf("イ）後で") === "イ" && optionMarkOf("（ウ）場合で") === "ウ" && optionMarkOf("①先に") === "①" && optionMarkOf("エ") === "エ" && optionMarkOf("ア・イ") === "ア" && optionMarkOf("イ。理由") === "イ" && optionMarkOf("「エ」で") === "エ");
  t("印にしない字（アリバイ・イベント・推奨・A・空）", [optionMarkOf("アリバイ"), optionMarkOf("イベント"), optionMarkOf("推奨の通り"), optionMarkOf("A"), optionMarkOf(""), optionMarkOf(null)].every((x) => x === null));
  const mq = { ...q, recommended: null, owner_verdict: null };
  const vAi = (pred: string, axis = "お客様の段（stage）", pr = "次の一歩へ動かす（move_next_step）") => `予想: ${pred}｜軸: ${axis}｜原則: ${pr}｜自信: 低`;
  const mHit = questionPrediction({ ...mq, ai_verdict: vAi("ア 先に約束"), answer: "ア それで" }, { axes, principles, names: NAMES })!;
  const mMiss = questionPrediction({ ...mq, ai_verdict: vAi("ア 先に約束"), answer: "イ。すぐ AIX" }, { axes, principles, names: NAMES })!;
  t("予想と答えが両方印で始まる→同じ印は当たり・違う印は外れ（rule:option_mark）", mHit.verdict === "当たり" && mHit.verdict_by === ST2_OPTION_MARK_RULE && mMiss.verdict === "外れ" && mMiss.verdict_by === ST2_OPTION_MARK_RULE && mMiss.verdict_at === mMiss.resolved_at);
  t("答えが自由文（印で始まらない）は当てない", questionPrediction({ ...mq, ai_verdict: vAi("ア 先に約束"), answer: "その形で進めて" }, { axes, principles, names: NAMES })!.verdict === null);
  t("統括役の印が先（外れ:原則 は印が同じでも owner_verdict）", questionPrediction({ ...mq, ai_verdict: vAi("ア 先に約束"), answer: "ア それで", owner_verdict: "外れ:原則" }, { axes, principles, names: NAMES })!.verdict_by === "owner_verdict");
  const TH = [
    { id: "ax:stage", kind: "axis", name: "お客様の段", kb_ids: [] },
    { id: "pr:aix_people_only", kind: "principle", name: "人だけが知る事は AIX", kb_ids: ["abcd1234-0000-4000-8000-000000000000"] },
    { id: "ax:aix_split", kind: "axis", name: "返信か AIX か", kb_ids: ["ABCD1234-0000-4000-8000-000000000000"] },
    { id: "pr:old_rule", kind: "principle", name: "古い決まりの名前", kb_ids: ["abcd1234-0000-4000-8000-000000000001"], status: "retired" },
    { id: "or:promise_then_aix", kind: "order", name: "約束の返信が先", kb_ids: [] },
  ];
  t("決めの id8 の読み（16進の8字・前後が16進でない・数字だけの8字＝日付は外す）", kb8sIn("決め abcd1234 と 20261231・ABCD1234 と xabcd12345").join() === "abcd1234" && kb8sIn(null).length === 0);
  const lId = missThoughtLinkOf("お客様の段（stage）", "ax", TH), lKb = missThoughtLinkOf("決め abcd1234 の通り", "pr", TH), lKbAx = missThoughtLinkOf("決め abcd1234 の通り", "ax", TH);
  t("①（id）の字で結ぶ", lId.id === "ax:stage" && lId.how === "id");
  t("②決めの id8 → その決めを根拠に持つ考え（欄の種類と同じ種類を先に・候補は全部残す・退いた考えは使わない）", lKb.id === "pr:aix_people_only" && lKb.how === "kb" && lKbAx.id === "ax:aix_split" && lKb.candidates.join() === "pr:aix_people_only,ax:aix_split" && lKb.kb8.join() === "abcd1234", JSON.stringify(lKb));
  const lName = missThoughtLinkOf("約束の返信が先に出す", "pr", TH), lNone = missThoughtLinkOf("自由な言葉 eeee9999", "pr", TH);
  t("③考えの名前がそのまま欄にある", lName.id === "or:promise_then_aix" && lName.how === "name");
  t("どれも無い＝考えが無い（決めの id8 は足す案の出所に残す）", lNone.id === null && lNone.how === null && lNone.kb8.join() === "eeee9999" && lNone.candidates.length === 0);
  t("退いた考えの（id）では結ばない", missThoughtLinkOf("（old_rule）", "pr", TH).id === null);
  const kbMiss = questionPrediction({ ...mq, ai_verdict: vAi("ア 先に約束", "お客様の段（stage）", "人だけが知る事は AIX（abcd1234）"), answer: "イ", owner_verdict: "外れ:原則" }, { axes, principles, names: NAMES, thoughts: TH })!;
  const kbEl = (kbMiss.elements ?? {}) as { miss_link?: { how?: string; kb8?: string[] }; used?: string[] };
  t("外れ:原則 の欄が決めの id8 だけでも考えに結ぶ（層はそのまま・thought_ids は（id）の字だけ）", kbMiss.miss_thought_id === "pr:aix_people_only" && kbMiss.miss_layer === "principle" && kbEl.miss_link?.how === "kb" && kbMiss.thought_ids.join() === "ax:stage", JSON.stringify({ t: kbMiss.miss_thought_id, el: kbMiss.elements }));
  t("使った考えは elements.used に（軸の（id）と原則の決めの考え）", ["ax:stage", "pr:aix_people_only"].every((x) => kbEl.used?.includes(x)));
  const nameMiss = questionPrediction({ ...mq, ai_verdict: vAi("ア 先に約束", "自由な言葉", "約束の返信が先に出す"), answer: "イ" }, { axes, principles, names: NAMES, thoughts: TH })!;
  t("統括役の層が無い印の外れ: 原則→軸の順に結び、層は考えの種類から", nameMiss.verdict === "外れ" && nameMiss.miss_thought_id === "or:promise_then_aix" && nameMiss.miss_layer === "order" && (nameMiss.elements as { miss_link?: { how?: string } }).miss_link?.how === "name");
  const noneMiss = questionPrediction({ ...mq, ai_verdict: vAi("ア 先に約束", "自由な言葉", "12/31 の決め 20261231 と eeee9999"), answer: "イ" }, { axes, principles, names: NAMES, thoughts: TH })!;
  const noneEl = (noneMiss.elements ?? {}) as { miss_link?: { how?: string | null; kb8?: string[] } };
  t("結べない外れは miss_thought_id 空・miss_link に決めの id8（日付は入れない）", noneMiss.miss_thought_id === null && noneMiss.miss_layer === null && noneEl.miss_link?.how === null && noneEl.miss_link?.kb8?.join() === "eeee9999", JSON.stringify(noneMiss.elements));
  const hitEl = questionPrediction({ ...mq, ai_verdict: vAi("ア 先に約束"), answer: "ア それで" }, { axes, principles, names: NAMES, thoughts: TH })!.elements as { miss_link?: unknown; used?: string[] } | null;
  t("当たりは miss_link を書かず used だけ", !!hitEl && hitEl.miss_link === undefined && hitEl.used?.join() === "ax:stage", JSON.stringify(hitEl));
  t("考えを渡さない呼び方（前の形）は elements 空のまま", mMiss.elements === null && mMiss.miss_thought_id === null);
}

console.log("形の点検");
{
  const route = readFileSync(join(__dirname, "..", "..", "api", "migrate-schema", "route.ts"), "utf8");
  t("記録の種類が DDL の CHECK と同じ並び", route.includes(`CHECK (kind IN (${ST2_KINDS.map((k) => `'${k}'`).join(",")}))`));
  t("考えの id の形（DDL と同じ）", ST2_THOUGHT_ID_RE.test("ax:property_state") && ST2_THOUGHT_ID_RE.test("pr:no_assert_without_basis") && !ST2_THOUGHT_ID_RE.test("ax:Stage") && !ST2_THOUGHT_ID_RE.test("xx:stage"));
  t("DDL にも同じ形", route.includes("CHECK (id ~ '^(ax|pr|or|em|st):[a-z][a-z0-9_]{1,39}$')"));
  t("書類の番の代わりの文字列に名前が無い", !/YUMA|お客様の名前/.test(DOC_CONTEXT));
  t("切り詰めは字の数で（絵文字を割らない）", cutText("😀😀😀", 2) === "😀…" && cutText("abc", 3) === "abc");
}

console.log("帳面の写しの合流先が作られない時（12/24 夜 W1 #1635 (b)・SECOND_TAKEUCHI_POINTER_KEEP）");
{
  const base = { id: 707, quote: "【決定】架空の定期の仕事を一覧から外す", source: "kb", source_ref: U(31), said_at: "2026-12-24T04:00:00Z", created_at: "2026-12-24T04:01:00Z" };
  const off = pointerRecord(base, NAMES).merge!;
  const on = pointerRecord(base, NAMES, () => null, { keep: true }).merge!;
  t("keep なし＝今まで通り（合流だけ・fallback なし）", off.into === `kb:${U(31)}` && off.also === "op:707" && !off.fallback);
  t("keep＝合流＋fallback（帳面の行＝指示・op:<id>・帳面の表）", on.into === `kb:${U(31)}` && on.fallback?.kind === "instruction" && on.fallback?.origin_ref === "op:707" && on.fallback?.source_table === "owner_pointers" && on.fallback?.said_at === "2026-12-24T04:00:00.000Z", JSON.stringify(on.fallback));
  t("時刻が無い帳面は fallback を持たない（合流だけ）", !pointerRecord({ ...base, said_at: null, created_at: "x" }, NAMES, () => null, { keep: true }).merge!.fallback);
  const m = (n: number): St2Merge => ({ into: `kb:${U(n)}`, also: `op:${n}`, fallback: on.fallback });
  const kb = new Map<string, KbStateIn | null>([
    [U(41), { id: U(41), title: "【決定】架空 P2", tags: [], priority: 2, is_current: true }],
    [U(42), { id: U(42), title: "【決定】架空 P1", tags: [], priority: 1, is_current: true }],
    [U(43), { id: U(43), title: "【決定】架空 退役", tags: [], priority: 2, is_current: false }],
    [U(44), { id: U(44), title: "実装の知見（印なし）", tags: ["汎用"], priority: 2, is_current: true }],
    [U(45), null],
  ]);
  const plan = pointerKeepPlan({ unresolved: [m(41), m(42), m(43), m(44), m(45), m(46), m(47), { into: "kb:x", also: "op:9" }], inTable: new Set([`kb:${U(47)}`]), kb });
  const keep = plan.keep.map((x) => x.also).join(","), stay = plan.stay.map((x) => x.also).join(",");
  t("残す: 現行の P2 の決め・印の無い決め・見つからない決め／残さない: P1（次の回に合流）・退役・決めの今を読めていない・表にある・fallback 無し",
    keep === "op:41,op:44,op:45" && stay === "op:42,op:43,op:46,op:47,op:9", `keep=${keep} stay=${stay}`);
}

console.log(`\n${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
