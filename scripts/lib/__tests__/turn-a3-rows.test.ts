// scripts/lib/__tests__/turn-a3-rows.test.ts — 追客・ほかのスタッフの後の竹内さんの番（A3）の行の作り方（scripts/lib/turn-a3-rows.ts）と台本の形（scripts/fill-turn-table-gaps.ts --a3）
//   2026-12-28 作業員W2（台帳 #1963 (b)・統括役 12/28 18時台「本番の作り（fillConductorTurnVectors）は変えないでください」「書くのは夜で、控え → dry → 数え → 私の OK の後です」）:
//   会話・名前・本文は全部作り物（DB と LLM は使わない）。本番の作りとの照らしは、本番の関数を作り物の DB の口で回し、状況の文が1字も同じかを見る。
//   見る物: 選び（訳の順と印の無い古い記録）・作り（型・時刻・段階・直前のこちら・組み合わせの型・束・伏せ）・作れない訳の全部・AIX の結びと列と埋め込みの本番の字との照らし・
//   計画との照らし・表を直に読む所の守り（作り物と今の倉庫）・台本の順（数えるだけは DB の前・夜の門・書く前の守り・同じ鍵は上書きしない）
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  A3_AIX_COLS, A3_BUILD_SKIP_JA, A3_BURST_MAX, A3_CONV_COLS, A3_EMBED_MODEL, A3_MSG_COLS, A3_PICK_SKIP_JA, A3_READER_APP_KNOWN, A3_READER_EXEMPT, A3_WATCH_COLS,
  a3AixMatcherOf, a3EmbedInputOf, a3KindLineOf, a3PicksOf, a3PlanMatchOf, a3RowOf, a3RowsOf, a3TallyOf, a3UnsplitReadersOf, a3WatchKeyOf, a3WriterRoleOf, turnRowFieldsOf,
  type A3AixLog, type A3Built, type A3Conv, type A3Msg, type A3Pick, type A3Turn, type A3Watch,
} from "../turn-a3-rows";
import { a3RowGuardOf, turnRowKindOfActual } from "../turn-row-kind";
import { turnSegmentsOf } from "../turn-segments";
import { gapKey } from "../turn-table-gaps";
import { APPLY_DOCS_PREV, turnSendsForShape } from "../../../app/lib/conductor-turn-vectors";
import { fillConductorTurnVectors } from "../../../app/lib/conductor-turn-vectors-server";
import { maskForEmbedding } from "../../../app/lib/pii-mask";
import { textFingerprint } from "../../../app/lib/brain-judge-examples";
import { shapeOfSends } from "../../../app/lib/two-message-plan";
import { YUMA_CONVERSATION_ID } from "../../../app/lib/test-conversations";

const ROOT = join(__dirname, "..", "..", "..");
const read = (rel: string) => readFileSync(join(ROOT, rel), "utf8").replace(/\r\n/g, "\n");
const tests: Array<[string, () => void | Promise<void>]> = [];
const t = (name: string, fn: () => void | Promise<void>) => { tests.push([name, fn]); };

// ── 作り物の会話 ─────────────────────────────────────────────────────────
const CONV = "a1b2c3d4-0000-4000-8000-00000000c001"; // 追客
const CONV_AO = "b2c3d4e5-0000-4000-8000-00000000c002"; // ほかのスタッフの後
const CONV_P = "c3d4e5f6-0000-4000-8000-00000000c003"; // 本線（本番の作りとの照らし）
const CONV_PM = "d4e5f6a7-0000-4000-8000-00000000c004"; // 同じ時刻の並び（本番が作る形）
const CONV_B = "e5f6a7b8-0000-4000-8000-00000000c005"; // 束が多い
const T0 = Date.parse("2026-11-10T01:00:00.000Z");
const MIN = 60_000, HR = 3_600_000, DAY = 24 * HR;
const iso = (ms: number) => new Date(ms).toISOString();
/** 同じ時刻を JST の書き方で（形が違っても同じ行になるかを見る） */
const jst = (s: string) => `${new Date(Date.parse(s) + 9 * HR).toISOString().slice(0, 23)}+09:00`;
let seq = 0;
const uid = () => `00000000-0000-4000-8000-${String(++seq).padStart(12, "0")}`;
type MsgIn = { conv: string; sender: "customer" | "staff"; at: number; text?: string | null; aix?: boolean; line?: string | null; w?: string | null; c?: string | null };
const msg = (o: MsgIn): A3Msg => ({
  id: uid(), conversation_id: o.conv, sender: o.sender, text: o.text ?? null, created_at: iso(o.at),
  is_aix_generated: o.aix ?? false, line_message_id: o.line ?? null, staff_writer: o.w ?? null, staff_writer_confidence: o.c ?? null,
});
const cust = (conv: string, at: number, text: string) => msg({ conv, sender: "customer", at, text });
const tk = (conv: string, at: number, text: string, o: Partial<MsgIn> = {}) => msg({ conv, sender: "staff", at, text, w: "takeuchi", c: "sure", ...o });
const emp = (conv: string, at: number, text: string) => msg({ conv, sender: "staff", at, text, w: "employee", c: "sure" });
const convRow = (id: string): A3Conv => ({ id, customer_name: "作田 試子", call_name: null, property_customer_id: null });
const built = (r: A3Built | { reason: string }): A3Built => { if ("reason" in r) throw new Error(`作れない: ${r.reason}`); return r; };
const reasonOf = (r: A3Built | { reason: string }): string => ("reason" in r ? r.reason : "built");

/** 追客の会話: お客様 → 竹内さんの返事 → 2日後に追客（返信＋AIX）→ 3日後にもう1回追客 → お客様 */
const FU = (() => {
  const f0 = cust(CONV, T0, "（作り物）作田です。梅田の近くで1LDKを探しています");
  const f1 = tk(CONV, T0 + 5 * MIN, "作田さん、お問い合わせありがとうございます（作り物）");
  const f2 = tk(CONV, T0 + 2 * DAY, "（作り物）その後お探しの状況はいかがでしょうか");
  const f3 = tk(CONV, T0 + 2 * DAY + MIN, "（作り物）新しい物件をお送りします", { aix: true, line: "L-f3" });
  const f4 = tk(CONV, T0 + 5 * DAY, "（作り物）2回目のご連絡です");
  const f5 = cust(CONV, T0 + 6 * DAY, "（作り物）ありがとうございます");
  return { f0, f1, f2, f3, f4, f5, all: [f0, f1, f2, f3, f4, f5] };
})();
const FU_AIX: A3AixLog[] = [{ conversation_id: CONV, created_at: iso(T0 + 2 * DAY + MIN), aix_type: "property_pickup", check_pattern: "pc1", line_message_id: "L-f3" }];

/** ほかのスタッフの後の会話: お客様2通 → 従業員の返事 → 竹内さんが続ける → お客様 */
const AO = (() => {
  const a0 = cust(CONV_AO, T0, "（作り物）作田です。この部屋は内覧できますか");
  const a1 = cust(CONV_AO, T0 + MIN, "（作り物）土曜日だと助かります");
  const a2 = emp(CONV_AO, T0 + 10 * MIN, "（作り物）確認いたします");
  const a3 = tk(CONV_AO, T0 + 20 * MIN, "（作り物）土曜日の10時はいかがでしょうか");
  const a4 = cust(CONV_AO, T0 + 2 * HR, "（作り物）お願いします");
  return { a0, a1, a2, a3, a4, all: [a0, a1, a2, a3, a4] };
})();
const AO_WATCH = new Map<string, A3Watch>([[a3WatchKeyOf(CONV_AO, AO.a0.created_at), { conversation_id: CONV_AO, customer_turn_at: AO.a0.created_at, conv_status: "viewing" }]]);

t("選び: A3 の型だけ・訳の順（読めない→範囲→印→書き手→申込の書類→会話の表→表にある→2回）・印の無い古い記録は通して夜に確かめる・表を読まない時は表にあるで外さない", () => {
  const c8 = CONV.slice(0, 8);
  const at = (h: number) => iso(T0 + h * HR);
  const turns: A3Turn[] = [
    { conv: c8, at: at(1), joined: "first", scope: "in" }, // 本線は見ない
    { conv: c8, at: at(2), joined: "followup", scope: "in" }, // 印なし → 通す（unmarked）
    { conv: c8, at: at(3), joined: "after_other", scope: "in", writerLabel: "sure", docsGate: false, convRow: true }, // 印あり → 通す
    { conv: "", at: at(4), joined: "followup", scope: "in" }, // bad_turn
    { conv: c8, at: at(5), joined: "followup", scope: "post_apply", writerLabel: null, docsGate: null }, // 範囲が先（印も無いが out_of_scope）
    { conv: c8, at: at(6), joined: "followup", scope: "in", writerLabel: null, docsGate: false }, // no_send_mark
    { conv: c8, at: at(7), joined: "after_other", scope: "in", writerLabel: "other", docsGate: false }, // writer_not_sure
    { conv: c8, at: at(8), joined: "followup", scope: "in", writerLabel: "sure", docsGate: true }, // apply_docs
    { conv: c8, at: at(9), joined: "followup", scope: "in", convRow: false }, // no_conv_row
    { conv: c8, at: at(10), joined: "followup", scope: "in" }, // in_table（表の鍵がある時）
    { conv: c8, at: jst(at(2)), joined: "followup", scope: "in" }, // dup_turn（同じ時刻を別の書き方で）
  ];
  const keys = new Set([gapKey(c8, at(10)) as string]);
  const p = a3PicksOf(turns, keys);
  assert.deepEqual(p.pick.map((x) => [x.turn.at, x.kind, x.unmarked]), [[at(2), "followup", true], [at(3), "after_other", false]]);
  assert.deepEqual(p.skip.map((x) => x.reason), ["bad_turn", "out_of_scope", "no_send_mark", "writer_not_sure", "apply_docs", "no_conv_row", "in_table", "dup_turn"]);
  assert.ok(!p.pick.concat().some((x) => x.turn.joined === "first") && !p.skip.some((x) => x.turn.joined === "first"), "本線の番は選びにも訳にも出ない");
  assert.equal(p.pick[0].key, gapKey(c8, at(2)));
  // 表を読まない時（昼の数え）は表にあるで外さない
  const p0 = a3PicksOf(turns, null);
  assert.deepEqual(p0.pick.map((x) => x.turn.at), [at(2), at(3), at(10)]);
  // 訳の字は全部ある
  assert.deepEqual(Object.keys(A3_PICK_SKIP_JA).sort(), ["apply_docs", "bad_turn", "dup_turn", "in_table", "no_conv_row", "no_send_mark", "out_of_scope", "writer_not_sure"]);
  for (const v of Object.values(A3_PICK_SKIP_JA)) assert.ok(v.length > 6);
});

t("作り（追客）: 型の鍵・turn_at は送信の時刻・段階は付けない・直前のこちら・組み合わせの型は切れの中だけ・束はお客様の前の束・伏せ・守りの内", () => {
  const watchAtSend = new Map<string, A3Watch>([[a3WatchKeyOf(CONV, FU.f2.created_at), { conversation_id: CONV, customer_turn_at: FU.f2.created_at, conv_status: "searching" }]]);
  const b = built(a3RowOf({ kind: "followup", at: FU.f2.created_at, conv: convRow(CONV), msgs: FU.all, aixOf: a3AixMatcherOf(FU_AIX), watch: watchAtSend }));
  const r = b.row;
  assert.equal(r.source_key, `msg:${FU.f2.id}`);
  assert.equal(r.conversation_id, CONV);
  assert.equal(r.turn_at, FU.f2.created_at, "追客の turn_at は送信の時刻");
  assert.equal(r.stage, null, "追客の番に見張りの番の段階は付けない（同じ時刻の見張りの行があっても）");
  assert.equal(r.writer, "takeuchi");
  assert.deepEqual(r.hits, {}, "ブレインの当たりは付けない（本線の率に混ぜない）");
  assert.equal(r.situation_v2, "");
  assert.equal(r.focus, null);
  assert.equal(turnRowKindOfActual(r.actual), "followup");
  assert.equal(r.actual.route, "reply");
  assert.equal(r.actual.aix, null);
  const segShape = shapeOfSends(turnSendsForShape(FU.all.slice(0, 4), 2));
  assert.equal(r.actual.shape, segShape, "組み合わせの型は切れの中（追客の返信＋AIX）");
  assert.notEqual(segShape, shapeOfSends(turnSendsForShape(FU.all.slice(0, 5), 2)), "次の追客まで入れると型が変わる＝試験が効く");
  assert.deepEqual(r.fp, [textFingerprint(FU.f0.text ?? "")].filter(Boolean));
  assert.ok(r.situation.includes("直前のこちら: 返信"));
  assert.ok(!r.situation.includes("作田"), "その会話の名前は伏せる");
  assert.ok(r.situation.includes("梅田の近くで1LDK"), "お客様の束は追客の前の束");
  assert.deepEqual(b.info, { kind: "followup", firstWriter: "none", burstN: 1, burstOver: false, stage: false, lastKind: "返信", aix: null, shape: segShape, sendAt: FU.f2.created_at });
  assert.equal(a3RowGuardOf({ ...r, embedding: [0] }), null, "書く形は守りの内");
  // 2回目の追客: 直前のこちらは AIX（記録の結び）・型はその切れだけ
  const b2 = built(a3RowOf({ kind: "followup", at: FU.f4.created_at, conv: convRow(CONV), msgs: FU.all, aixOf: a3AixMatcherOf(FU_AIX) }));
  assert.equal(b2.row.source_key, `msg:${FU.f4.id}`);
  assert.equal(b2.info.lastKind, "AIX:property_pickup");
  assert.equal(b2.row.actual.shape, shapeOfSends(turnSendsForShape(FU.all.slice(0, 5), 4)));
  assert.equal(b2.row.turn_at, FU.f4.created_at);
});

t("作り（ほかの後）: turn_at はお客様の束の最初の通・段階はその鍵の見張りの番だけ・先に返した書き手は役だけ・束の文は新しい順の指紋・並びと時刻の書き方を問わない", () => {
  const b = built(a3RowOf({ kind: "after_other", at: AO.a3.created_at, conv: convRow(CONV_AO), msgs: AO.all, aixOf: a3AixMatcherOf([]), watch: AO_WATCH }));
  const r = b.row;
  assert.equal(r.source_key, `msg:${AO.a3.id}`);
  assert.equal(r.turn_at, AO.a0.created_at, "ほかの後の turn_at はお客様の束の最初の通（記録の firstCustAt と同じ）");
  assert.equal(r.stage, "viewing");
  assert.equal(turnRowKindOfActual(r.actual), "after_other");
  assert.deepEqual(r.fp, [textFingerprint(AO.a1.text ?? ""), textFingerprint(AO.a0.text ?? "")].filter(Boolean), "指紋は束の新しい順（本番と同じ）");
  assert.ok(r.situation.includes("段階: viewing") && r.situation.includes("土曜日だと助かります") && !r.situation.includes("作田"));
  assert.deepEqual(b.info, { kind: "after_other", firstWriter: "employee", burstN: 2, burstOver: false, stage: true, lastKind: "返信", aix: null, shape: shapeOfSends(turnSendsForShape(AO.all.slice(0, 4), 3)), sendAt: AO.a3.created_at });
  // 見張りの番が無い・別の時刻の鍵 → 段階なし
  const none = built(a3RowOf({ kind: "after_other", at: AO.a3.created_at, conv: convRow(CONV_AO), msgs: AO.all, aixOf: a3AixMatcherOf([]) }));
  assert.equal(none.row.stage, null); assert.equal(none.info.stage, false);
  const other = new Map<string, A3Watch>([[a3WatchKeyOf(CONV_AO, AO.a1.created_at), { conversation_id: CONV_AO, customer_turn_at: AO.a1.created_at, conv_status: "viewing" }]]);
  assert.equal(built(a3RowOf({ kind: "after_other", at: AO.a3.created_at, conv: convRow(CONV_AO), msgs: AO.all, aixOf: a3AixMatcherOf([]), watch: other })).row.stage, null, "鍵は束の最初の通の時刻だけ");
  // 並べ替え・JST の書き方・ほかの会話の通が混ざっても同じ行
  const shuffled = [...AO.all].reverse().map((m) => ({ ...m, created_at: jst(m.created_at) }));
  const foreign = cust(CONV, T0 + 15 * MIN, "（作り物）ほかの会話");
  const again = a3RowOf({ kind: "after_other", at: jst(AO.a3.created_at), conv: convRow(CONV_AO), msgs: [foreign, ...shuffled], aixOf: a3AixMatcherOf([]), watch: AO_WATCH });
  assert.deepEqual(again, b);
  // 書き手の役
  assert.deepEqual([a3WriterRoleOf("takeuchi"), a3WriterRoleOf("employee"), a3WriterRoleOf("someone"), a3WriterRoleOf(null), a3WriterRoleOf("")], ["takeuchi", "employee", "other", "none", "none"]);
});

t("作り（束が多い）: お客様の束の文は本番と同じく新しい方の12通まで・turn_at と束の数は束の全部から", () => {
  const cs = Array.from({ length: 14 }, (_, i) => cust(CONV_B, T0 + i * MIN, `第${i + 1}通（作り物）の長めのお問い合わせ文`));
  const e = emp(CONV_B, T0 + 30 * MIN, "（作り物）確認します");
  const k = tk(CONV_B, T0 + 40 * MIN, "（作り物）お待たせしました");
  const b = built(a3RowOf({ kind: "after_other", at: k.created_at, conv: convRow(CONV_B), msgs: [...cs, e, k], aixOf: a3AixMatcherOf([]) }));
  assert.equal(A3_BURST_MAX, APPLY_DOCS_PREV);
  assert.equal(b.info.burstN, 14); assert.equal(b.info.burstOver, true);
  assert.equal(b.row.turn_at, cs[0].created_at);
  assert.ok(b.row.situation.includes("お客様: 第3通"), "文は新しい方の12通の一番古い通から");
  assert.ok(!b.row.situation.includes("第1通") && !b.row.situation.includes("第2通"), "新しい方の12通より前は文に入れない");
  assert.deepEqual(b.row.fp, cs.slice(2).reverse().map((m) => textFingerprint(m.text ?? "")), "指紋も新しい方の12通（新しい順）");
  assert.equal(b.row.fp.length, 12);
});

t("作れない訳: テスト用の会話・送信が無い・切れの始めでない・型の違い・書き手が sure でない・本番が作る形（同じ時刻の並び）・申込の書類", () => {
  const aix = a3AixMatcherOf(FU_AIX);
  assert.equal(reasonOf(a3RowOf({ kind: "followup", at: FU.f2.created_at, conv: convRow(YUMA_CONVERSATION_ID), msgs: FU.all, aixOf: aix })), "test_conv");
  assert.equal(reasonOf(a3RowOf({ kind: "followup", at: iso(T0 + 3 * DAY), conv: convRow(CONV), msgs: FU.all, aixOf: aix })), "no_send");
  assert.equal(reasonOf(a3RowOf({ kind: "followup", at: FU.f3.created_at, conv: convRow(CONV), msgs: FU.all, aixOf: aix })), "seg_mismatch", "切れの中の2通目");
  assert.equal(reasonOf(a3RowOf({ kind: "after_other", at: FU.f2.created_at, conv: convRow(CONV), msgs: FU.all, aixOf: aix })), "kind_mismatch");
  assert.equal(reasonOf(a3RowOf({ kind: "followup", at: FU.f1.created_at, conv: convRow(CONV), msgs: FU.all, aixOf: aix })), "kind_mismatch", "本線の番（first）は A3 にしない");
  const unsure = FU.all.map((m) => (m.id === FU.f2.id ? { ...m, staff_writer_confidence: "high" } : m));
  assert.equal(reasonOf(a3RowOf({ kind: "followup", at: FU.f2.created_at, conv: convRow(CONV), msgs: unsure, aixOf: aix })), "send_not_sure");
  const docs = FU.all.map((m) => (m.id === FU.f2.id ? { ...m, text: "（作り物）本人確認書類のご用意をお願いします" } : m));
  assert.equal(reasonOf(a3RowOf({ kind: "followup", at: FU.f2.created_at, conv: convRow(CONV), msgs: docs, aixOf: aix })), "apply_docs_now");
  // 同じ時刻に従業員と竹内さん（id の順で従業員が先）: 切り方はほかの後・本番の直前12通は同じ時刻を入れない＝直前がお客様＝本番が作る形
  const p0 = cust(CONV_PM, T0, "（作り物）お願いします");
  const p1 = emp(CONV_PM, T0 + 10 * MIN, "（作り物）承知しました");
  const p2 = tk(CONV_PM, T0 + 10 * MIN, "（作り物）よろしくお願いします");
  const p3 = cust(CONV_PM, T0 + HR, "（作り物）はい");
  assert.equal(turnSegmentsOf([p0, p1, p2, p3]).find((s) => s.start === 2)?.joined, "after_other");
  assert.equal(reasonOf(a3RowOf({ kind: "after_other", at: p2.created_at, conv: convRow(CONV_PM), msgs: [p0, p1, p2, p3], aixOf: a3AixMatcherOf([]) })), "prod_main");
  assert.deepEqual(Object.keys(A3_BUILD_SKIP_JA).sort(), ["apply_docs_now", "dup_send", "kind_mismatch", "no_send", "prod_main", "seg_mismatch", "send_not_sure", "test_conv"]);
});

t("全部作る: 会話が無い・頭8字が2つ・同じ送信は1回・訳はそのまま・見張りの番は渡した物", () => {
  const pk = (conv8: string, at: string, kind: "followup" | "after_other"): A3Pick => ({ turn: { conv: conv8, at, joined: kind, scope: "in" }, kind, key: gapKey(conv8, at) as string, unmarked: true });
  const convs = new Map<string, A3Conv>([[CONV.slice(0, 8), convRow(CONV)], [CONV_AO.slice(0, 8), convRow(CONV_AO)]]);
  const msgsBy = new Map<string, A3Msg[]>([[CONV, FU.all], [CONV_AO, AO.all]]);
  const res = a3RowsOf([
    pk(CONV.slice(0, 8), FU.f2.created_at, "followup"), pk(CONV.slice(0, 8), FU.f2.created_at, "followup"),
    pk("ffffffff", FU.f2.created_at, "followup"), pk("eeeeeeee", FU.f2.created_at, "followup"),
    pk(CONV_AO.slice(0, 8), AO.a3.created_at, "after_other"), pk(CONV.slice(0, 8), FU.f2.created_at, "after_other"),
  ], {
    convOf: (c8) => (c8 === "ffffffff" ? null : convs.get(c8)),
    msgsOf: (id) => msgsBy.get(id) ?? [],
    aixOf: (id) => a3AixMatcherOf(id === CONV ? FU_AIX : []),
    watch: AO_WATCH,
  });
  assert.deepEqual(res.built.map((b) => b.row.source_key), [`msg:${FU.f2.id}`, `msg:${AO.a3.id}`]);
  assert.deepEqual(res.skip.map((x) => x.reason), ["dup_send", "conv_ambiguous", "no_conv", "kind_mismatch"]);
  assert.equal(res.built[1].row.stage, "viewing");
});

t("AIX の結び: 送信の印・line_message_id が先・無ければ同じ会話の15分前〜2分後で一番近い・通ごとに1回（本番 aixOfMsg の字と照らす）", () => {
  const at = T0 + 2 * DAY;
  const L: A3AixLog[] = [
    { conversation_id: CONV, created_at: iso(at - 40 * MIN), aix_type: "by_line", check_pattern: null, line_message_id: "L-1" },
    { conversation_id: CONV, created_at: iso(at - 14 * MIN), aix_type: "near_14", check_pattern: null, line_message_id: null },
    { conversation_id: CONV, created_at: iso(at + 30_000), aix_type: "near_0", check_pattern: "c", line_message_id: null },
    { conversation_id: CONV_AO, created_at: iso(at), aix_type: "other_conv", check_pattern: null, line_message_id: null },
    { conversation_id: CONV, created_at: iso(at + 3 * MIN), aix_type: "after_3", check_pattern: null, line_message_id: null },
  ];
  const f = a3AixMatcherOf(L);
  const m = (id: string, o: Partial<A3Msg>): A3Msg => ({ id, conversation_id: CONV, sender: "staff", text: "x", created_at: iso(at), is_aix_generated: true, line_message_id: null, staff_writer: "takeuchi", staff_writer_confidence: "sure", ...o });
  assert.equal(f(m("m1", { line_message_id: "L-1" }))?.aix_type, "by_line", "line_message_id が近さより先");
  assert.equal(f(m("m2", {}))?.aix_type, "near_0");
  assert.equal(f(m("m3", { created_at: iso(at - 16 * MIN) }))?.aix_type, "near_14", "2分後まで");
  assert.equal(f(m("m4", { created_at: iso(at + 20 * MIN) })), undefined, "15分前より前は取らない");
  assert.equal(f(m("m5", { is_aix_generated: false, line_message_id: "L-1" })), undefined, "AIX の通だけ");
  assert.equal(f(m("m6", { conversation_id: CONV_AO, created_at: iso(at + MIN) }))?.aix_type, "other_conv", "ほかの会話の記録は、その会話の通だけが取る");
  const first = f(m("m7", {}));
  assert.equal(f(m("m7", { created_at: iso(at + 20 * MIN) })), first, "通ごとに1回だけ決める");
  // 本番の字と照らす（本番が決まりを変えたらここで落ちる）
  const srv = read("app/lib/conductor-turn-vectors-server.ts");
  const fn = srv.slice(srv.indexOf("const aixOfMsg = (m: Msg) => {"), srv.indexOf("const watchOf = new Map("));
  assert.ok(fn.length > 100, "本番の aixOfMsg がある");
  for (const s of [
    "if (!m.is_aix_generated) return undefined;", "if (aixMemo.has(m.id)) return aixMemo.get(m.id);",
    "const byLine = m.line_message_id ? aixByLine.get(m.line_message_id) : undefined;",
    "a.conversation_id === m.conversation_id && Date.parse(a.created_at) >= t - 15 * 60_000 && Date.parse(a.created_at) <= t + 2 * 60_000",
    ".sort((x, y) => Math.abs(Date.parse(x.created_at) - t) - Math.abs(Date.parse(y.created_at) - t))[0];",
  ]) assert.ok(fn.includes(s), `本番の結びの字: ${s}`);
  assert.ok(srv.includes("const aixByLine = new Map(aixRows.filter((a) => a.line_message_id).map((a) => [a.line_message_id as string, a]));"));
  const lib = read("scripts/lib/turn-a3-rows.ts");
  assert.ok(lib.includes("a.conversation_id === m.conversation_id && Date.parse(a.created_at) >= t - 15 * 60_000 && Date.parse(a.created_at) <= t + 2 * 60_000"), "こちらの結びも同じ窓");
});

t("列と鍵と埋め込みは本番の字と同じ（通の列・AIX の列・見張りと会話の列は本番の読む列の内・見張りの鍵・埋め込みの型と伏せと2000字）", () => {
  const srv = read("app/lib/conductor-turn-vectors-server.ts");
  assert.equal(srv.match(/const COLS = "([^"]+)";/)?.[1], A3_MSG_COLS);
  assert.ok(srv.includes(`"${A3_AIX_COLS}"`), "AIX の記録の列");
  const watchSel = srv.match(/"line_watch_turns", "([^"]+)"/)?.[1] ?? "";
  for (const c of A3_WATCH_COLS.split(", ")) assert.ok(watchSel.split(", ").includes(c), `見張りの列 ${c}`);
  const convSel = srv.match(/from\("conversations"\)\.select\("([^"]+)"\)/)?.[1] ?? "";
  for (const c of A3_CONV_COLS.split(", ")) assert.ok(convSel.split(", ").includes(c), `会話の列 ${c}`);
  assert.ok(srv.includes("[`${w.conversation_id}|${new Date(w.customer_turn_at).toISOString()}`, w]"), "本番の見張りの鍵");
  assert.equal(a3WatchKeyOf(CONV, jst(iso(T0))), `${CONV}|${iso(T0)}`);
  assert.ok(srv.includes("const turn: Msg[] = []; for (const m of pv) { if (m.sender !== \"customer\") break; turn.push(m); }"), "本番の束は直前12通の中のお客様の通");
  assert.ok(srv.includes('body: JSON.stringify({ model: "text-embedding-3-small", input: texts.map((t) => maskForEmbedding(t).slice(0, 2000)) })'), "本番の埋め込みの型と伏せ");
  assert.equal(A3_EMBED_MODEL, "text-embedding-3-small");
  const long = `（作り物）電話は 090-0000-0000 です。${"あ".repeat(3000)}`;
  assert.equal(a3EmbedInputOf(long), maskForEmbedding(long).slice(0, 2000));
  assert.ok(a3EmbedInputOf(long).length <= 2000 && !a3EmbedInputOf(long).includes("090-0000-0000"));
  assert.ok(srv.includes("upsert(rows.map((r) => ({ ...stripLoneSurrogates(r), embedding: JSON.stringify(r.embedding)"), "本番の書く形（片割れを外す・埋め込みは字で）");
});

/** 本番の作りを回すための作り物の DB の口（読むだけ・in／eq／neq／gte／lte／order／range） */
type Row = Record<string, unknown>;
class FakeQ {
  r: Row[];
  constructor(r: Row[]) { this.r = r; }
  select(): this { return this; }
  in(c: string, v: ReadonlyArray<unknown>): this { this.r = this.r.filter((x) => v.includes(x[c])); return this; }
  eq(c: string, v: unknown): this { this.r = this.r.filter((x) => x[c] === v); return this; }
  neq(c: string, v: unknown): this { this.r = this.r.filter((x) => x[c] !== v); return this; }
  gte(c: string, v: string): this { this.r = this.r.filter((x) => Date.parse(String(x[c])) >= Date.parse(v)); return this; }
  lte(c: string, v: string): this { this.r = this.r.filter((x) => Date.parse(String(x[c])) <= Date.parse(v)); return this; }
  order(c: string, o: { ascending?: boolean } = {}): this { const s = o.ascending === false ? -1 : 1; this.r = [...this.r].sort((a, b) => (String(a[c]) < String(b[c]) ? -s : String(a[c]) > String(b[c]) ? s : 0)); return this; }
  range(a: number, z: number): this { this.r = this.r.slice(a, z + 1); return this; }
  then(ok: (v: { data: Row[]; error: null }) => unknown, ng?: (e: unknown) => unknown): Promise<unknown> { return Promise.resolve({ data: this.r, error: null }).then(ok, ng); }
}
const fakeSb = (tables: Record<string, Row[]>): SupabaseClient => ({ from: (name: string) => new FakeQ([...(tables[name] ?? [])]) }) as unknown as SupabaseClient;

t("本番の作りとの照らし: 本線の番を本番の fillConductorTurnVectors（書かない・埋め込みを呼ばない）で作った状況の文と、turnRowFieldsOf の文が1字も同じ（伏せ・場面・段階・直前のこちら）", async () => {
  const q0 = tk(CONV_P, T0, "作田さん、こんにちは。担当の者です（作り物）");
  const q1 = cust(CONV_P, T0 + HR, "（作り物）作田です。梅田で1LDK、家賃10万円まで。電話は 090-0000-0000 です");
  const q2 = cust(CONV_P, T0 + HR + MIN, "（作り物）ペット可だと嬉しいです");
  const q3 = tk(CONV_P, T0 + HR + 10 * MIN, "（作り物）物件をお送りします", { aix: true, line: "L-q3" });
  const q4 = tk(CONV_P, T0 + HR + 11 * MIN, "（作り物）ご確認ください");
  const q5 = cust(CONV_P, T0 + DAY, "（作り物）ありがとうございます");
  const all = [q0, q1, q2, q3, q4, q5];
  const aixRows: A3AixLog[] = [{ conversation_id: CONV_P, created_at: q3.created_at, aix_type: "property_pickup", check_pattern: "pc1", line_message_id: "L-q3" }];
  const res = await fillConductorTurnVectors(fakeSb({
    messages: [...all, ...FU.all],
    conversations: [{ id: CONV_P, customer_name: "作田 試子", call_name: null, property_customer_id: null, status: "active" }],
    aix_usage_logs: aixRows,
    line_watch_turns: [{ conversation_id: CONV_P, customer_turn_at: q1.created_at, brain_reply_mode: null, brain_action: null, conv_status: "searching" }],
  }), { sendIds: [q3.id], apply: false, samples: 3 });
  assert.equal(res.dry, true);
  assert.equal(res.built, 1);
  const prod = res.samples?.[0] ?? "";
  assert.ok(prod.includes("段階: searching") && prod.includes("直前のこちら: 返信") && !prod.includes("作田") && !prod.includes("090-0000-0000"), "本番の文が作れている");
  const seg = turnSegmentsOf(all, { writer: "takeuchi" }).find((s) => s.start === 3);
  assert.ok(seg && seg.joined === "first");
  const mine = turnRowFieldsOf({ ms: all, sendIdx: seg.start, burst: all.slice(seg.burstFrom, seg.burstTo).slice(-A3_BURST_MAX), shapeTo: seg.to, conv: convRow(CONV_P), aixOf: a3AixMatcherOf(aixRows), stage: "searching", turnAt: q1.created_at });
  assert.equal(mine.row.situation, prod, "状況の文は本番の作りと1字も同じ");
  assert.equal(mine.lastKind, "返信");
  assert.equal(mine.row.turn_at, q1.created_at);
  assert.equal(mine.row.actual.aix, "property_pickup");
  assert.equal(mine.row.actual.shape, shapeOfSends(turnSendsForShape(all, 3)));
  const noStage = turnRowFieldsOf({ ms: all, sendIdx: seg.start, burst: all.slice(seg.burstFrom, seg.burstTo), shapeTo: seg.to, conv: convRow(CONV_P), aixOf: a3AixMatcherOf(aixRows), stage: null, turnAt: q1.created_at });
  assert.notEqual(noStage.row.situation, prod, "段階が違えば文も違う＝照らしが効く");
});

t("計画との照らし: OK を出した計画にあって型も同じ行だけ書く・計画に無い／型が違う行は書かない・計画にあるが作れない行は数だけ", () => {
  const b = (k: string, kind: "followup" | "after_other") => ({ row: { source_key: k }, info: { kind } }) as unknown as A3Built;
  const m = a3PlanMatchOf([b("msg:1", "followup"), b("msg:2", "after_other"), b("msg:3", "followup")], [
    { source_key: "msg:1", kind: "followup" }, { source_key: "msg:2", kind: "followup" }, { source_key: "msg:4", kind: "followup" },
  ]);
  assert.deepEqual(m.write.map((x) => x.row.source_key), ["msg:1"]);
  assert.equal(m.notPlanned, 2);
  assert.equal(m.gone, 2);
  assert.deepEqual(a3PlanMatchOf([b("msg:1", "followup")], []), { write: [], notPlanned: 1, gone: 0 }, "計画が空なら1行も書かない");
});

t("表を直に読む所の守り: 正本を読まない読み手を出す（外してよい訳・本番の既知は外す）・今の倉庫は 0（W1 の4本も分けた後）", () => {
  const files = [
    { path: "scripts/x-reader.ts", src: 'await sb.from("conductor_turn_vectors").select("*");' },
    { path: "scripts/y-split.ts", src: 'import { splitTurnRows } from "./lib/turn-row-kind";\nsb.from("conductor_turn_vectors");' },
    { path: "scripts/lib/z-split.ts", src: "import { withoutTurn } from './turn-row-kind'; sb.from('conductor_turn_vectors');" },
    { path: "scripts/remask-turn-vectors.ts", src: 'sb.from("conductor_turn_vectors");' },
    { path: "app/lib/conductor-turn-vectors-server.ts", src: 'sb.from("conductor_turn_vectors");' },
    { path: "app/lib/new-reader.ts", src: "sb.from(`conductor_turn_vectors`);" },
    { path: "scripts/b-reader.ts", src: 'sb.from( "conductor_turn_vectors" )' },
    { path: "scripts/other.ts", src: 'sb.from("messages");' },
  ];
  assert.deepEqual(a3UnsplitReadersOf(files), ["app/lib/new-reader.ts", "scripts/b-reader.ts", "scripts/x-reader.ts"]);
  for (const f of [...Object.keys(A3_READER_EXEMPT), ...Object.keys(A3_READER_APP_KNOWN)]) assert.ok(/from\(\s*["'`]conductor_turn_vectors["'`]\s*\)/.test(read(f)), `名簿の行は今も表を読む ${f}`);
  assert.ok(!Object.prototype.hasOwnProperty.call(A3_READER_EXEMPT, "scripts/fill-turn-table-gaps.ts"), "A3 の作りの台本は分けた（外してよい訳に載せない）");
  const walk = (dir: string, out: Array<{ path: string; src: string }> = []): Array<{ path: string; src: string }> => {
    for (const name of readdirSync(join(ROOT, dir))) {
      if (name === "node_modules" || name === "__tests__" || name.startsWith(".")) continue;
      const rel = `${dir}/${name}`;
      if (statSync(join(ROOT, rel)).isDirectory()) walk(rel, out);
      else if (/\.(ts|tsx|mjs|cjs|js)$/.test(name)) out.push({ path: rel, src: read(rel) });
    }
    return out;
  };
  assert.deepEqual(a3UnsplitReadersOf([...walk("scripts"), ...walk("app")]), [], "今の倉庫に分けていない読み手は無い");
});

t("台本の形（--a3）: 数えるだけは DB と env の前で終わる・夜の門・書く前の守りの順（手元と夜の係の写しの読み手→切り替え→守り→計画→24時間→照らし→もうある→埋め込み→全部の行の守り→書く）・同じ鍵は上書きしない・消さない・文と id を出さない", () => {
  const src = read("scripts/fill-turn-table-gaps.ts");
  assert.ok(src.includes('async function main() {\n  if (flag("a3")) return mainA3();\n  const url = process.env'), "--a3 は本線の下見の env と DB の前に分かれる");
  const a3 = src.slice(src.indexOf("async function mainA3()"), src.indexOf("\nmain().catch("));
  assert.ok(a3.length > 2000);
  const order = [
    "const p0 = a3PicksOf(turns, null);",
    "if (!read && !apply) { writeFileSync(join(dir, `${day}-a3-count.json`), JSON.stringify(counted, null, 1)); return; }",
    'if (!writeHourOk(now)) throw new Error("--a3 の --read／--apply は夜だけ',
    "if (apply && readers.length) throw",
    "if (apply && (nightReaders == null || nightReaders.length)) throw",
    "const sb = createClient(url, key, { auth: { persistSession: false } });",
    "const tableKeys = await tableKeysOf(sb, tableAll);",
    "const preBad = res.built.map((b) => a3RowGuardOf({ ...b.row, embedding: [0] }))",
    "if (!apply) { const pf = join(dir, `${day}-a3-dry.json`);",
    'if (!conductorTurnVectorsOn()) throw new Error("CONDUCTOR_TURN_VECTORS が off（表に書かない）");',
    "if (preBad.length) throw",
    "--apply は --plan=<夜の下見の控え>",
    "!(now - Date.parse(planJ.at) <= 24 * H)",
    "const m = a3PlanMatchOf(B, planJ.plan);",
    "write = write.filter((b) => !exist.has(b.row.source_key));",
    "await embedA3(write.slice(i, i + 100).map((b) => a3EmbedInputOf(b.row.situation))",
    "const bad = rows.map((r) => a3RowGuardOf(r)).filter((x): x is string => !!x);",
    "if (bad.length) throw",
    '.upsert(rows.slice(i, i + 200).map((r) => ({ ...stripLoneSurrogates(r), embedding: JSON.stringify(r.embedding) })), { onConflict: "source_key", ignoreDuplicates: true })',
  ];
  let at = -1;
  for (const s of order) { const i = a3.indexOf(s); assert.ok(i > at, `順が違うか無い: ${s}`); at = i; }
  assert.equal(a3.split(".upsert(").length, 2, "書くのは1か所だけ");
  for (const bad of [".update(", ".delete(", ".insert(", ".rpc(", "fillConductorTurnVectors"]) assert.ok(!a3.includes(bad), `A3 の作りは ${bad} を使わない`);
  assert.doesNotMatch(a3, /console\.log\([^\n]*\b(conversation_id|customer_name|call_name|situation|\.text)\b/, "会話の id・名前・文を出さない");
  assert.ok(src.includes("body: JSON.stringify({ model: A3_EMBED_MODEL, input: inputs }), signal: AbortSignal.timeout(30_000)"), "埋め込みは本番と同じ型・30秒");
  assert.ok(src.includes('join(dirname(examCacheRoot()), "worktrees", "exam-night")'), "夜の係の写しを見る");
});

t("数え: 多い順（同じ数は名前の順）・型ごとの短い字は無い型も 0 で出す", () => {
  assert.deepEqual(a3TallyOf(["b", "a", "b", "c", "a", "b"], (x) => x), [["b", 3], ["a", 2], ["c", 1]]);
  assert.equal(a3KindLineOf([{ kind: "followup" }, { kind: "followup" }]), "追客 2・ほかの後 0");
});

(async () => {
  let n = 0;
  for (const [name, fn] of tests) { await fn(); n++; console.log(`ok ${n} ${name}`); }
  console.log(`turn-a3-rows: ${n} 件 OK`);
})().catch((e) => { console.error(e); process.exit(1); });
