// scripts/lib/turn-a3-rows.ts — 追客・ほかのスタッフの後の竹内さんの番（A3）の、近い過去の番の表（conductor_turn_vectors）の行の作り方（台帳 #1963 (b)・純関数・LLM 0・DB 0）
//
// 2026-12-28 作業員W2（統括役 12/28 18時台「#1963 の作りの案 ④（a）（b）（c）に OK」「本番の作り（fillConductorTurnVectors）は変えないでください」
//   「書くのは夜で、控え → dry → 数え → 私の OK の後です」「埋め込みの約 $0.002 は OK です」・19時「1. (b) A3 の作りのコード（既定は数えるだけ・DB なし）」）:
//   理解の書面 ① 形: 分かれ道の2つの枝（追客 followup・ほかのスタッフの後 after_other）を、本線（お客様の発言への一手）と同じ表に、鍵 actual.turn で分けて入れる。
//      流れは 選ぶ（記録の番から・DB なし）→ 読む（夜・会話の通と AIX の記録）→ 作る（行・埋め込みの前）→ 守り（a3RowGuardOf）→ 埋め込み（v1 だけ）→ 書く（無い行だけ）。
//   ② 前提: 番の切り方の正本は scripts/lib/turn-segments.ts（全部の記録と同じ）。番の送信＝切れの中の竹内さんの最初の通（記録の at）。
//      本番の作りは「お客様の発言への一手」だけを作る（直前の通がお客様）＝A3 の送信は本番が作らない。本番が作る形の送信（同じ時刻の並び等で直前がお客様）は
//      A3 では作らない（prod_main・本番と取り合わない）。入口: 記録の番（joined・scope・門の印）／出口: 表の1行（鍵 turn・v2 は作らない）。
//      例外: 記録が古く門の印が無い番（夜の読みで確かめる）・会話の表に無い・送信が見つからない・書き手が sure でない・申込の書類の番・切り方が記録と違う。
//   ③ 入れ物: 行の形は本番と同じ関数（turnVectorRow・actualOf・turnSendsForShape・shapeOfSends・伏せ・場面・指紋）で作り、A3 の印（a3ActualOf・A3_V2_FIELDS）を足すだけ。
//      本番の作りの中の AIX の記録の結び（aixOfMsg）と埋め込みの関数は export されていない＝同じ決まりをここに書き、試験で本番の字と照らす（本番が変われば試験が落ちる）。
//   ④ 言い直し: 竹内さんが追客した番とほかのスタッフの後に続けた番も、今の本線の行と同じ作りで表に入れる。ただ本番の引きと v2 の作り直しには入れず、読む側は鍵で分ける。
import { isTestConversation } from "../../app/lib/test-conversations";
import { maskForEmbedding, maskPII } from "../../app/lib/pii-mask";
import { maskOtherCustomerNames, otherCustomerNameTokens } from "../../app/lib/compose-name-mask";
import { textFingerprint } from "../../app/lib/brain-judge-examples";
import { resolveReplyScene } from "../../app/lib/reply-scene";
import { APPLY_DOCS_PREV, WRITER_LABEL_SURE, actualOf, applyDocsGateOf, applyDocsPrevOf, turnSendsForShape, turnVectorRow, writerLabelOf, type TurnActual, type TurnVectorRow } from "../../app/lib/conductor-turn-vectors";
import { shapeOfSends } from "../../app/lib/two-message-plan";
import { turnSegmentsOf } from "./turn-segments";
import { A3_KINDS, A3_KIND_JA, A3_V2_FIELDS, a3ActualOf, type A3Kind } from "./turn-row-kind";
import { gapKey, type GapTurn } from "./turn-table-gaps";

// ─── 選ぶ（記録の番から・DB なし） ─────────────────────────────────────────
/** 全部の記録の番の1行（A3 の選びに要る欄だけ）。門の印 writerLabel・docsGate・convRow は #1966 ⓪-4／#1975 から（古い記録には無い） */
export type A3Turn = GapTurn & { writerLabel?: string | null; docsGate?: boolean | null; convRow?: boolean | null; stationName?: string | null };
export type A3PickReason = "bad_turn" | "out_of_scope" | "no_send_mark" | "writer_not_sure" | "apply_docs" | "no_conv_row" | "in_table" | "dup_turn";
export const A3_PICK_SKIP_JA: Readonly<Record<A3PickReason, string>> = {
  bad_turn: "番の会話か時刻が読めない",
  out_of_scope: "申込以降・時刻で送った挨拶（scope が in でない＝A3 は申込の前の番だけ）",
  no_send_mark: "記録の門の印で、番の時刻の送信が見つからない（writerLabel・docsGate が空）",
  writer_not_sure: "送信の書き手が竹内さん（sure）でない（表の決まり・#2002 従業員の番は入れない）",
  apply_docs: "申込の書類の番（作り手と同じ門 applyDocsGateOf）",
  no_conv_row: "会話の表に行が無い",
  in_table: "もう表にある（同じ会話・同じ送信の時刻の行）",
  dup_turn: "同じ番が記録に2回",
};
export type A3Pick = { turn: A3Turn; kind: A3Kind; key: string; /** 記録が古く門の印が無い（書き手・申込の書類の門は夜の読みで確かめる） */ unmarked: boolean };
export type A3Picks = { pick: A3Pick[]; skip: Array<{ turn: A3Turn; kind: A3Kind; reason: A3PickReason }> };
const isA3 = (j: unknown): j is A3Kind => (A3_KINDS as readonly unknown[]).includes(j);
/**
 * 記録の番から A3 の候補を選ぶ（本線の番 first は見ない＝返さない）。tableKeys＝表の行の鍵（gapKey・本線も A3 も）。null＝表を読んでいない（昼の数え）。
 *   門の印がある番は印で外す（書き手が sure でない・申込の書類・送信が見つからない・会話の表に無い）。印が無い古い記録の番は unmarked で通す（夜に DB で確かめる）
 */
export function a3PicksOf(turns: ReadonlyArray<A3Turn>, tableKeys: ReadonlySet<string> | null): A3Picks {
  const out: A3Picks = { pick: [], skip: [] };
  const seen = new Set<string>();
  for (const t of turns) {
    if (!isA3(t.joined)) continue;
    const kind = t.joined;
    const key = gapKey(t.conv, t.at);
    const skip = (reason: A3PickReason) => { out.skip.push({ turn: t, kind, reason }); };
    if (!key) { skip("bad_turn"); continue; }
    if (t.scope !== "in") { skip("out_of_scope"); continue; }
    const marked = t.writerLabel !== undefined || t.docsGate !== undefined;
    if (marked && (t.writerLabel == null || t.docsGate == null)) { skip("no_send_mark"); continue; }
    if (marked && t.writerLabel !== WRITER_LABEL_SURE) { skip("writer_not_sure"); continue; }
    if (marked && t.docsGate === true) { skip("apply_docs"); continue; }
    if (t.convRow === false) { skip("no_conv_row"); continue; }
    if (tableKeys?.has(key)) { skip("in_table"); continue; }
    if (seen.has(key)) { skip("dup_turn"); continue; }
    seen.add(key);
    out.pick.push({ turn: t, kind, key, unmarked: !marked });
  }
  return out;
}

// ─── 作る（夜に読んだ通から・埋め込みの前） ─────────────────────────────────
/** 会話の通（本番の作りの COLS と同じ列・試験で本番の字と照らす） */
export type A3Msg = { id: string; conversation_id: string; sender: string; text: string | null; created_at: string; is_aix_generated: boolean | null; line_message_id: string | null; staff_writer: string | null; staff_writer_confidence: string | null };
export const A3_MSG_COLS = "id, conversation_id, sender, text, created_at, is_aix_generated, line_message_id, staff_writer, staff_writer_confidence";
export type A3AixLog = { conversation_id: string; created_at: string; aix_type: string; check_pattern: string | null; line_message_id: string | null };
export const A3_AIX_COLS = "conversation_id, created_at, aix_type, check_pattern, line_message_id";
/** 見張りの番（段階＝その時の conv_status だけ使う・本番の作りと同じ鍵） */
export type A3Watch = { conversation_id: string; customer_turn_at: string; conv_status: string | null };
export const A3_WATCH_COLS = "conversation_id, customer_turn_at, conv_status";
export type A3Conv = { id: string; customer_name: string | null; call_name: string | null; property_customer_id: string | null };
export const A3_CONV_COLS = "id, customer_name, call_name, property_customer_id";
/** お客様の束の文に使う通の数の上限（本番の作りは送信の前の APPLY_DOCS_PREV 通からお客様の束を取る＝束は多くてこの数） */
export const A3_BURST_MAX = APPLY_DOCS_PREV;

/** 見張りの番の鍵（本番の作りと同じ: 会話の id｜時刻の ISO） */
export const a3WatchKeyOf = (conv: string, at: string): string => `${conv}|${new Date(at).toISOString()}`;

/**
 * AIX の記録の結び（本番の作り conductor-turn-vectors-server の aixOfMsg と同じ決まり・試験で本番の字と照らす）:
 *   AIX の通だけ。line_message_id で取れればそれ、取れなければ同じ会話の送信の15分前〜2分後の記録で一番近い物。通ごとに1回だけ決める
 */
export function a3AixMatcherOf(rows: ReadonlyArray<A3AixLog>): (m: Pick<A3Msg, "id" | "conversation_id" | "created_at" | "is_aix_generated" | "line_message_id">) => A3AixLog | undefined {
  const byLine = new Map(rows.filter((a) => a.line_message_id).map((a) => [a.line_message_id as string, a]));
  const memo = new Map<string, A3AixLog | undefined>();
  return (m) => {
    if (!m.is_aix_generated) return undefined;
    if (memo.has(m.id)) return memo.get(m.id);
    const hit = m.line_message_id ? byLine.get(m.line_message_id) : undefined;
    if (hit) { memo.set(m.id, hit); return hit; }
    const t = Date.parse(m.created_at);
    const near = rows.filter((a) => a.conversation_id === m.conversation_id && Date.parse(a.created_at) >= t - 15 * 60_000 && Date.parse(a.created_at) <= t + 2 * 60_000)
      .sort((x, y) => Math.abs(Date.parse(x.created_at) - t) - Math.abs(Date.parse(y.created_at) - t))[0];
    memo.set(m.id, near);
    return near;
  };
}

export type A3BuildReason = "test_conv" | "no_send" | "seg_mismatch" | "kind_mismatch" | "send_not_sure" | "prod_main" | "apply_docs_now" | "dup_send";
export const A3_BUILD_SKIP_JA: Readonly<Record<A3BuildReason, string>> = {
  test_conv: "テスト用の会話（本番の作りと同じく外す）",
  no_send: "番の時刻のこちらの送信が会話の通に無い",
  seg_mismatch: "番の切り方の正本（turn-segments）で、その時刻から始まる竹内さんの番にならない（記録と通が食い違う）",
  kind_mismatch: "番の切り方の正本で、記録と違う型になる（追客／ほかの後／最初）",
  send_not_sure: "送信の書き手が竹内さん（sure）でない（今の通で確かめた）",
  prod_main: "直前の通がお客様＝本番の作りが作る形の送信（A3 では作らない・本番と取り合わない）",
  apply_docs_now: "申込の書類の番（今の通で、作り手と同じ門）",
  dup_send: "同じ送信を2回作らない",
};
/** 書き手の札を役だけにする（名前を出さない） */
export const a3WriterRoleOf = (w: string | null | undefined): "takeuchi" | "employee" | "other" | "none" => (!w ? "none" : w === "takeuchi" ? "takeuchi" : w === "employee" ? "employee" : "other");
export type A3Row = TurnVectorRow & { situation_v2: typeof A3_V2_FIELDS.situation_v2; focus: typeof A3_V2_FIELDS.focus };
export type A3Built = {
  row: A3Row;
  /** 数えるための印（文・名前は持たない） */
  info: { kind: A3Kind; firstWriter: ReturnType<typeof a3WriterRoleOf>; burstN: number; burstOver: boolean; stage: boolean; lastKind: string | null; aix: string | null; shape: string | null; sendAt: string };
};
const isoOf = (s: string): string | null => { const ms = Date.parse(s); return Number.isFinite(ms) ? new Date(ms).toISOString() : null; };

/**
 * 行の中身（本番の作り fillConductorTurnVectors の1番の作りと同じ関数・同じ順）: 伏せ（その会話の表示名・呼び名・こちらの文の頭の名前＋maskPII）・
 * 場面（お客様の束の文から）・直前のこちらの種類（送信の前の12通で最後の字のあるこちらの通）・こちらの一手（AIX の種類とピッカー）と組み合わせの型・指紋（束の新しい順）。
 *   ms＝会話の通（古い順・時刻は ISO）・sendIdx＝番の送信の位置・burst＝お客様の束（古い順・本番と同じく多くて A3_BURST_MAX 通）・shapeTo＝組み合わせの型を数える終わり（この手前まで）。
 *   hits は空で返す（本番はブレインの見張りの番から付ける＝呼ぶ側の物）。本線の番に当てると本番と同じ状況の文になる（試験で本番の作りと照らす）
 */
export function turnRowFieldsOf(o: { ms: ReadonlyArray<A3Msg>; sendIdx: number; burst: ReadonlyArray<A3Msg>; shapeTo: number; conv: A3Conv; aixOf: (m: A3Msg) => A3AixLog | undefined; stage: string | null; turnAt: string }): { row: TurnVectorRow; lastKind: string | null } {
  const send = o.ms[o.sendIdx];
  const pv = applyDocsPrevOf(o.ms, send.created_at).reverse();
  const tokens = otherCustomerNameTokens({ customerName: o.conv.customer_name, callName: o.conv.call_name, staffTexts: o.ms.filter((m) => m.sender !== "customer").map((m) => m.text) });
  const mask = (t: string) => maskPII(maskOtherCustomerNames(t, tokens));
  const custText = o.burst.map((m) => m.text ?? "").join("\n");
  const last = pv.find((m) => m.sender !== "customer" && (m.text ?? "").trim());
  const lastKind = !last ? null : last.is_aix_generated ? `AIX:${o.aixOf(last)?.aix_type ?? "aix_unknown"}` : "返信";
  const al = o.aixOf(send);
  const actual: TurnActual = actualOf({ isAix: !!send.is_aix_generated, aixType: send.is_aix_generated ? al?.aix_type ?? "aix_unknown" : null, checkPattern: al?.check_pattern ?? null });
  const sh = shapeOfSends(turnSendsForShape(o.ms.slice(0, o.shapeTo), o.sendIdx));
  if (sh) actual.shape = sh;
  const row = turnVectorRow({
    sendId: send.id, conversationId: o.conv.id, propertyCustomerId: o.conv.property_customer_id ?? null,
    scene: resolveReplyScene({ customerText: custText }).scene, stage: o.stage, customerMasked: mask(custText), lastStaffKind: lastKind,
    fp: [...o.burst].reverse().map((m) => textFingerprint(m.text ?? "")).filter((x): x is string => !!x), actual, hits: {},
    writer: send.staff_writer, turnAt: o.turnAt,
  });
  return { row, lastKind };
}

/**
 * 1つの A3 の番の行（埋め込みの前）。作れなければ訳。
 *   msgs＝その会話の通（並びは問わない・時刻は ISO にそろえる）。kind・at＝記録の番の型と時刻（送信の時刻）。
 *   行の中身は本番の作りと同じ関数: 伏せ（その会話の表示名・呼び名・こちらの文の頭の名前＋maskPII）・場面（お客様の束の文から）・直前のこちらの種類・こちらの一手と組み合わせの型・指紋。
 *   違う所（A3 の決まり）: お客様の束＝番の前の束（追客は前の束のまま・ほかの後はほかのスタッフの返事の前の束）・
 *   組み合わせの型は切れの中だけ（次の切れ＝次の追客は別の番）・hits は空（ブレインの見張りは本線の番の物＝本線の率に混ぜない）・
 *   段階はほかの後の番だけ見張りの番から（追客の番に見張りの番は無い）・turn_at は 追客＝送信の時刻／ほかの後＝お客様の束の最初の通（記録の firstCustAt と同じ）
 */
export function a3RowOf(o: { kind: A3Kind; at: string; conv: A3Conv; msgs: ReadonlyArray<A3Msg>; aixOf: (m: A3Msg) => A3AixLog | undefined; watch?: ReadonlyMap<string, A3Watch> | null }): A3Built | { reason: A3BuildReason } {
  if (isTestConversation(o.conv.id)) return { reason: "test_conv" };
  const atMs = Date.parse(o.at);
  const ms: A3Msg[] = [];
  for (const m of o.msgs) { if (m.conversation_id !== o.conv.id) continue; const iso = isoOf(m.created_at); if (iso) ms.push({ ...m, created_at: iso }); }
  ms.sort((a, b) => (a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const seg = turnSegmentsOf(ms, { writer: "takeuchi" }).find((s) => Date.parse(ms[s.start].created_at) === atMs);
  if (!seg) return { reason: ms.some((m) => m.sender !== "customer" && Date.parse(m.created_at) === atMs) ? "seg_mismatch" : "no_send" };
  if (seg.joined !== o.kind) return { reason: "kind_mismatch" };
  const send = ms[seg.start];
  if (writerLabelOf(send) !== WRITER_LABEL_SURE) return { reason: "send_not_sure" };
  // 本番の作りと同じ直前12通（新しい順）。直前がお客様＝本番が作る形（A3 では作らない）
  const pv = applyDocsPrevOf(ms, send.created_at).reverse();
  if (pv.length && pv[0].sender === "customer") return { reason: "prod_main" };
  if (applyDocsGateOf(pv, send.text)) return { reason: "apply_docs_now" };
  const burstAll = ms.slice(seg.burstFrom, seg.burstTo);
  const turnAt = o.kind === "followup" ? send.created_at : burstAll[0].created_at;
  const wt = o.kind === "after_other" ? o.watch?.get(a3WatchKeyOf(o.conv.id, turnAt)) ?? null : null;
  const { row: base, lastKind } = turnRowFieldsOf({ ms, sendIdx: seg.start, burst: burstAll.slice(-A3_BURST_MAX), shapeTo: seg.to, conv: o.conv, aixOf: o.aixOf, stage: wt?.conv_status ?? null, turnAt });
  const row: A3Row = { ...base, actual: a3ActualOf(base.actual, o.kind), hits: {}, ...A3_V2_FIELDS };
  const firstWriter = a3WriterRoleOf(ms.slice(seg.from, seg.start).find((m) => m.staff_writer)?.staff_writer ?? null);
  return { row, info: { kind: o.kind, firstWriter, burstN: burstAll.length, burstOver: burstAll.length > A3_BURST_MAX, stage: !!wt, lastKind, aix: base.actual.aix, shape: base.actual.shape ?? null, sendAt: send.created_at } };
}

/** 選んだ番を全部作る（同じ送信は1回だけ）。convOf＝会話の頭8字 → 会話の行（無い＝undefined・頭が2つ＝null）・msgsOf／aixOf＝会話の id ごと */
export type A3RowsResult = { built: A3Built[]; skip: Array<{ pick: A3Pick; reason: A3BuildReason | "no_conv" | "conv_ambiguous" }> };
export function a3RowsOf(picks: ReadonlyArray<A3Pick>, ctx: { convOf: (conv8: string) => A3Conv | null | undefined; msgsOf: (convId: string) => ReadonlyArray<A3Msg>; aixOf: (convId: string) => (m: A3Msg) => A3AixLog | undefined; watch?: ReadonlyMap<string, A3Watch> | null }): A3RowsResult {
  const out: A3RowsResult = { built: [], skip: [] };
  const sendSeen = new Set<string>();
  for (const p of picks) {
    const c = ctx.convOf(p.key.slice(0, 8));
    if (c === undefined) { out.skip.push({ pick: p, reason: "no_conv" }); continue; }
    if (c === null) { out.skip.push({ pick: p, reason: "conv_ambiguous" }); continue; }
    const r = a3RowOf({ kind: p.kind, at: p.turn.at, conv: c, msgs: ctx.msgsOf(c.id), aixOf: ctx.aixOf(c.id), watch: ctx.watch ?? null });
    if ("reason" in r) { out.skip.push({ pick: p, reason: r.reason }); continue; }
    if (sendSeen.has(r.row.source_key)) { out.skip.push({ pick: p, reason: "dup_send" }); continue; }
    sendSeen.add(r.row.source_key);
    out.built.push(r);
  }
  return out;
}

// ─── 埋め込みの入力・書く前の照らし（純関数） ─────────────────────────────────
/** 埋め込みに渡す文（本番の作りの embedBatch と同じ伏せ maskForEmbedding・2000字まで・試験で本番の字と照らす） */
export const A3_EMBED_MODEL = "text-embedding-3-small";
export const a3EmbedInputOf = (situation: string): string => maskForEmbedding(situation).slice(0, 2000);

/** 控え（dry の計画）の1行: 送信の鍵と型だけ（文・名前は持たない） */
export type A3PlanKey = { source_key: string; kind: A3Kind };
/**
 * 書く行を dry の計画に照らす（統括役「書くのは、数えを私に報告して OK を出してから」＝OK を出した計画の行だけ書く）:
 *   write＝計画にあって今も作れた行・notPlanned＝今作れたが計画に無い（書かない）・gone＝計画にあるが今は作れない／型が変わった（書かない）
 */
export function a3PlanMatchOf(built: ReadonlyArray<A3Built>, plan: ReadonlyArray<A3PlanKey>): { write: A3Built[]; notPlanned: number; gone: number } {
  const want = new Map(plan.map((p) => [p.source_key, p.kind]));
  const write: A3Built[] = [];
  let notPlanned = 0;
  const hit = new Set<string>();
  for (const b of built) {
    const k = want.get(b.row.source_key);
    if (k === undefined || k !== b.info.kind) { notPlanned++; continue; }
    write.push(b);
    hit.add(b.row.source_key);
  }
  return { write, notPlanned, gone: [...want.keys()].filter((k) => !hit.has(k)).length };
}

// ─── 書く前の守り: 表を直に読む所が全部分けてあるか（#1963・統括役「W1 の4本を分けてから A3 の行を書く」） ──────────
/** 表を直に読む式 */
export const A3_TABLE_READ_RE = /from\(\s*["'`]conductor_turn_vectors["'`]\s*\)/;
/** 正本（turn-row-kind）を読む式（scripts/ の台本は ./lib/turn-row-kind・scripts/lib は ./turn-row-kind） */
export const A3_SPLIT_IMPORT_RE = /from\s+["']\.\.?\/(?:lib\/)?turn-row-kind["']/;
/**
 * 分けなくてよい台本と訳（A3 の行を読んでも本線の数が変わらない読み方）。試験 turn-row-kind の「表を直に読む所は全部…」もこの名簿を読む（書く前の守りと試験の名簿を1つに）。
 *   A3 の作りの台本 fill-turn-table-gaps は正本で分けた（本線の下見は本線の行だけ・A3 の作りは本線も A3 も鍵にする）＝ここには載せない
 */
export const A3_READER_EXEMPT: Readonly<Record<string, string>> = {
  "scripts/anatomy-focus-relabel.ts": "送信の鍵（msg:<id>）で状況の文を読むだけ・A3 の空の字は状況なしと同じ文（turn-row-kind の試験）",
  "scripts/exam-near-resolve.ts": "本番の引きの当たりの鍵か、会話×時刻で embedding_v2 のある行だけ（A3 の行は v2 を持たない）",
  "scripts/exam-pick-turns.ts": "embedding_v2 のある行だけ・近さは match_conductor_focus（A3 の行は入らない）",
  "scripts/remask-turn-vectors.ts": "伏せ直しは全部の行に要る（A3 の行も）",
  // 2027-01-02 統括役（夜の束で落ちた所・作業員W1 の #2235 A 11fcac4ef）
  "scripts/lib/pick-st2.ts": "match_conductor_focus（embedding_v2）の当たりの鍵と、その問題の番の鍵（会話を外す為）だけで読む（A3 の行は v2 を持たない）",
};
/** 本番（app/）の読み手と訳（app/ は正本を読まない＝試験の版の鍵を動かさない） */
export const A3_READER_APP_KNOWN: Readonly<Record<string, string>> = {
  "app/lib/conductor-near-opinion-server.ts": "本番の引き（match_conductor_focus）の当たりの鍵だけで読む",
  "app/lib/takeuchi-anatomy-server.ts": "送信の鍵で状況の文を読む（A3 の空の字は状況なしと同じ文）",
  "app/lib/conductor-turn-vectors-server.ts": "本番の作り（変えない）・v2 の作り直しの的は situation_v2 が NULL の行だけ",
};
/** 分けていない読み手（A3 の行を書く前に 0 であること）。files＝倉庫の相対の道（/ 区切り）と中身 */
export function a3UnsplitReadersOf(files: ReadonlyArray<{ path: string; src: string }>): string[] {
  return files
    .filter((f) => A3_TABLE_READ_RE.test(f.src) && !A3_SPLIT_IMPORT_RE.test(f.src) && !Object.prototype.hasOwnProperty.call(A3_READER_EXEMPT, f.path) && !Object.prototype.hasOwnProperty.call(A3_READER_APP_KNOWN, f.path))
    .map((f) => f.path)
    .sort();
}

// ─── 数え（文・名前は出さない） ───────────────────────────────────────────
export function a3TallyOf<T>(xs: ReadonlyArray<T>, key: (x: T) => string): Array<[string, number]> {
  const m = new Map<string, number>();
  for (const x of xs) { const k = key(x); m.set(k, (m.get(k) ?? 0) + 1); }
  return [...m.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
}
/** 型ごとの数の短い字（「追客 3・ほかの後 1」・無い型も 0 で出す） */
export const a3KindLineOf = (xs: ReadonlyArray<{ kind: A3Kind }>): string => A3_KINDS.map((k) => `${A3_KIND_JA[k]} ${xs.filter((x) => x.kind === k).length}`).join("・");
