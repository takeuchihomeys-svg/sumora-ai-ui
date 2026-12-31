// scripts/lib/__tests__/rag-quality.test.ts — RAG ごとの質の物差し（台帳 #1889・2026-12-28 作業員W1）
// 実行: npx tsx scripts/lib/__tests__/rag-quality.test.ts（リポジトリの根から）・値は全部作り物（会話の id も文も）
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  RAG_NAMES, RAG_QUALITY_SPECS, RAG_QUALITY_SCOPE, aixExamplesQueryOf, brainKnowledgeQueryOf, customerTurnOfDesc, lastStaffTextOfDesc, ragAggLine, ragAggOf,
  ragCallsHourOf, ragFallLinesOf, ragGoldTextOf, ragLeakFree, ragMedian, ragMetaSplitOf, ragQualityMetricOf, ragQualityRowsOf, ragRateOf, ragTurnScoreOf, ragUndecided,
  writerExamplesQueryOf, ragKnowledgeListsOf, ragAtTimeOf, ragMirrorOverlapOf, ragWatchKnOf, ragWatchBucketOf, ragPoolGoldOf, ragPoolMarkOf, ragDot, writerCustomerMessageOfDesc, writerSearchStateOf, WRITER_ALLOWED_STATES, ragTurnInputsOf, ragPrevDecisionOf, ragTpoOf,
  ragFilterDropOf, ragFilterDropSplitOf, ragFilterDropLines, ragNextStatusOf, RAG_DROP_CLOSE_LINE,
  ragFetch60LineOf, ragFetch60SrcOf, ragKnowledgeMirrorFetchOf, ragStateFilterDetailOf, ragWatchRowsOf,
  type RagConvMsg, type RagDecision, type RagItem, type RagMsg, type RagTurnScore,
} from "../rag-quality";
import { STATE_SEARCH_ALIASES } from "../../../app/lib/line-reply-prompts";
import { MSG_SEP } from "../../../app/lib/reply-context";
import { isQualityDailyScope, qualityDailyRowProblems } from "../quality-daily-scope";
import { DB_READS_HOUR_LINE } from "../db-reads-night";
import { knowledgeFetchCountFor } from "../../../app/lib/brain-rag-state-filter";

let n = 0;
const ok = (c: boolean, m: string) => { assert.ok(c, m); n++; };
const ROOT = join(__dirname, "../../..");
const C = (text: string | null): RagMsg => ({ sender: "customer", text });
const S = (text: string | null): RagMsg => ({ sender: "staff", text });

// ① 本番の問いの作りの写し: ブレインのナレッジの問い（新→旧の並び）
{
  const desc = [C("今日は大丈夫です"), C("内覧したいです"), S("ご希望の日時を教えてください"), C("前の通")];
  ok(customerTurnOfDesc(desc) === "内覧したいです\n今日は大丈夫です", "未返信の連投は古い順に改行でつなぐ（スタッフの通で止める）");
  ok(customerTurnOfDesc([S("先に送った"), C("前の通")]) === "前の通", "未返信の連投が無ければ最後のお客様の文");
  ok(customerTurnOfDesc([S("だけ")]) === "", "お客様の文が無ければ空");
  ok(lastStaffTextOfDesc(desc) === "ご希望の日時を教えてください", "一番新しいスタッフの文");
  const long = "あ".repeat(200);
  const q = brainKnowledgeQueryOf({ tpoHint: "viewing", convStatus: "viewing", msgsDesc: [C("内覧したいです"), S(long)] });
  ok(q === `[TPO:viewing] viewing: [前返信]${"あ".repeat(150)} [顧客]内覧したいです`, "TPO・段階・前の返信 150字・お客様の連投");
  ok(brainKnowledgeQueryOf({ tpoHint: null, convStatus: null, msgsDesc: [C("はじめまして")] }) === ": [顧客]はじめまして", "TPO と前の返信が無い時は落とす（段階は空のコロン）");
  ok(brainKnowledgeQueryOf({ tpoHint: null, convStatus: "hearing", msgsDesc: [C("い".repeat(700))] }).length === "hearing: [顧客]".length + 600, "お客様の文は 600字まで");
}
// ② 返信の手本の問い（書き手）と AIX の文の手本の問い
{
  ok(writerExamplesQueryOf({ state: "hearing", customerMessage: "家賃は7万までです" }) === "hearing: [顧客]家賃は7万までです", "お客様の番は前の返信を入れない（本番は追客の時だけ渡す）");
  ok(writerExamplesQueryOf({ state: "proposing", customerMessage: "はい", lastStaff: "う".repeat(150) }) === `proposing: [前返信]${"う".repeat(100)} [顧客]はい`, "追客の形は前の返信 100字");
  ok(writerExamplesQueryOf({ state: "hearing", customerMessage: null }) === null, "お客様の文も前の返信も無い時は本番は引かない");
  const asc = [C("一つ目"), C("[画像]"), C("二つ目"), S("スタッフ"), C("三つ目"), C("四つ目")];
  ok(aixExamplesQueryOf({ state: "proposing", msgsAsc: asc }) === "proposing: [顧客]二つ目 三つ目 四つ目", "画像を除いた最後の3通（古い→新しい）");
  ok(aixExamplesQueryOf({ state: "viewing", msgsAsc: asc, kwPrefix: "【伝えたいこと】日程 " }) === "【伝えたいこと】日程 viewing: [顧客]二つ目 三つ目 四つ目", "スタッフの言葉がある時は頭に付く");
  ok(aixExamplesQueryOf({ state: "viewing", msgsAsc: [S("だけ"), C("[動画]")] }) === null, "お客様の文が無い時は null（昔の番の AIX-META の問いは作り直せない）");
}
// ③ 正解の文
{
  ok(ragGoldTextOf(null) === null && ragGoldTextOf("  ") === null && ragGoldTextOf("[画像]") === null && ragGoldTextOf("[スタンプ]") === null, "空・画像・スタンプは正解にしない");
  ok(ragGoldTextOf("承知しました") === null, "短すぎる文は正解にしない（既定 8字未満）");
  ok(ragGoldTextOf("ご連絡ありがとうございます。\n確認致します") === "ご連絡ありがとうございます。 確認致します", "空白をまとめる");
  ok(ragGoldTextOf("承知しました", 5) === "承知しました", "字数の線は変えられる");
}
// ④ 1番の採点（漏れの守り・線・決められない番）
{
  const base = { convId: "conv-a", k: 2, line: null, leak: "conversation" as const };
  const s1 = ragTurnScoreOf({ ...base, gold: [{ id: "A", sim: 0.9 }, { id: "B", sim: 0.8 }], prod: [{ id: "A", sim: 0.7 }, { id: "C", sim: 0.6 }] });
  ok(s1.state === "decided" && s1.hit && s1.hit1 && s1.rank === 1 && s1.bestSim === 0.9 && s1.oracleSim === 0.9, "正解が1位");
  const s2 = ragTurnScoreOf({ ...base, gold: [{ id: "A", sim: 0.95, conv: "conv-a" }, { id: "B", sim: 0.8 }], prod: [{ id: "A", sim: 0.9, conv: "conv-a" }, { id: "B", sim: 0.7 }] });
  ok(s2.state === "decided" && s2.rank === 1 && s2.oracleSim === 0.8, "同じ会話の行は正解からも引いた物からも外す");
  const s2b = ragTurnScoreOf({ ...base, leak: "none", gold: [{ id: "A", sim: 0.95, conv: "conv-a" }, { id: "B", sim: 0.8 }], prod: [{ id: "A", sim: 0.9, conv: "conv-a" }] });
  ok(s2b.state === "decided" && s2b.rank === 1 && s2b.oracleSim === 0.95, "漏れの守りなしの表は外さない");
  const s3 = ragTurnScoreOf({ ...base, gold: [{ id: "A", sim: 0.9 }], prod: [{ id: "C", sim: 0.7 }, { id: "D", sim: 0.6 }] });
  ok(s3.state === "decided" && !s3.hit && s3.rank === null && s3.bestSim === null && s3.censoredAt === 0.9, "引いた物に正解が無い＝外れ（近さは読めない＝正解の候補の一番下で印）");
  const s4 = ragTurnScoreOf({ ...base, gold: [{ id: "A", sim: 0.9 }, { id: "D", sim: 0.5 }], prod: [{ id: "C", sim: 0.7 }, { id: "D", sim: 0.6 }, { id: "A", sim: 0.55 }] });
  ok(s4.state === "decided" && !s4.hit && s4.rank === 3 && s4.bestSim === 0.5, "上位 k の外にある正解は外れ（順位は残す・近さは上位 k の中の一番近い物）");
  const s5 = ragTurnScoreOf({ ...base, line: 0.5, gold: [{ id: "A", sim: 0.45 }], prod: [{ id: "A", sim: 0.9 }] });
  ok(s5.state === "undecided" && s5.why === "below_line", "正解の候補が線を超えない＝決められない");
  const s6 = ragTurnScoreOf({ ...base, line: 0.5, gold: [{ id: "A", sim: 0.8 }], prod: [{ id: "X", sim: 0.45 }, { id: "A", sim: 0.6 }] });
  ok(s6.state === "decided" && s6.rank === 1 && s6.hit1, "引いた物も線の下は本番が使わない＝外してから順位");
  const s7 = ragTurnScoreOf({ ...base, gold: [{ id: "A", sim: 0.9, conv: "conv-a" }], prod: [{ id: "A", sim: 0.9 }] });
  ok(s7.state === "undecided" && s7.why === "no_candidate", "漏れの守りの後に候補が0＝決められない");
  ok(ragTurnScoreOf({ ...base, gold: [], prod: [] }).state === "undecided", "正解の候補が空＝決められない");
  const s8 = ragTurnScoreOf({ ...base, gold: [{ id: "A", sim: 0.9 }], prod: [] });
  ok(s8.state === "decided" && !s8.hit, "本番の問いで何も引けない番は外れ（正解はあった）");
  const s9 = ragTurnScoreOf({ ...base, gold: [{ id: "A", sim: 0.9 }], prod: null });
  ok(s9.state === "undecided" && s9.why === "rpc_error", "RPC の失敗＝決められない");
  const s10 = ragTurnScoreOf({ ...base, gold: [{ id: "B", sim: 0.7 }, { id: "A", sim: 0.9 }], prod: [{ id: "A", sim: 0.6 }] });
  ok(s10.state === "decided" && s10.oracleSim === 0.9 && s10.hit1, "正解は正解への近さの順で1位を選ぶ（RPC の並びに頼らない）");
  ok(ragLeakFree([{ id: "A", conv: "x" }, { id: "B", conv: null }, { id: "C" }], "x").map((r) => r.id).join(",") === "B,C", "会話の分からない行は残す");
}
// ⑤ まとめ（決められない番は分母に入れない・中央・日付の幅は JST）
{
  const D = (hit: boolean, rank: number | null, oracleSim = 0.9, bestSim: number | null = 0.8): RagTurnScore => ({ state: "decided", hit, hit1: rank === 1, rank, oracleSim, bestSim, censoredAt: bestSim === null ? 0.5 : null });
  const items: Array<Pick<RagItem, "at" | "score">> = [
    { at: "2026-12-27T16:00:00Z", score: D(true, 1, 0.9, 0.9) },
    { at: "2026-12-01T00:00:00Z", score: D(true, 2, 0.9, 0.7) },
    { at: "2026-11-30T15:30:00Z", score: D(false, null, 0.9, null) },
    { at: "2026-12-10T00:00:00Z", score: ragUndecided("no_gold") },
    { at: "2026-12-11T00:00:00Z", score: ragUndecided("no_gold") },
    { at: "2026-12-12T00:00:00Z", score: ragUndecided("rpc_error") },
  ];
  const a = ragAggOf(items);
  ok(a.turns === 6 && a.decided === 3 && a.hit === 2 && a.hit1 === 1 && a.undecided === 3, "決められない番は別に数える");
  ok(a.undecidedBy.no_gold === 2 && a.undecidedBy.rpc_error === 1 && a.undecidedBy.below_line === undefined, "決められない訳ごとの数");
  ok(ragRateOf(a) === 2 / 3, "割合の分母は決められた番だけ");
  ok(a.inList === 2 && a.rankP50 === 1.5 && a.censored === 1 && a.gapP50 === 0.1, "順位と近さの差の中央（読めない番は別）");
  ok(a.from === "2026-12-01" && a.to === "2026-12-28", "日付の幅は JST の日（12/27 16時 UTC＝12/28・11/30 15:30 UTC＝12/01）");
  ok(ragRateOf(ragAggOf([])) === null && ragMedian([]) === null, "空は null");
}
// ⑥ AIX-META あり／なしは同じ期間の中で比べる（㋐）
{
  const H = (at: string, meta: boolean, hit: boolean): RagItem => ({ at, meta, score: { state: "decided", hit, hit1: hit, rank: hit ? 1 : null, oracleSim: 0.9, bestSim: hit ? 0.9 : null, censoredAt: hit ? null : 0.5 } });
  const items = [
    H("2026-08-01T03:00:00Z", false, false), H("2026-08-02T03:00:00Z", false, false), // なしだけの古い時期
    H("2026-12-01T03:00:00Z", false, true), H("2026-12-05T03:00:00Z", false, true), // 重なる期間のなし
    H("2026-11-20T03:00:00Z", true, true), H("2026-12-03T03:00:00Z", true, false), H("2026-12-06T03:00:00Z", true, true), // あり
  ];
  const sp = ragMetaSplitOf(items);
  ok(sp.on.turns === 3 && sp.off.turns === 4, "組ごとの全部");
  ok(sp.window !== null && sp.window.from === "2026-11-20" && sp.window.to === "2026-12-05", "重なる期間＝遅い方の始まり〜早い方の終わり");
  ok(sp.offIn.turns === 2 && sp.offIn.hit === 2 && sp.onIn.turns === 2 && sp.onIn.hit === 1, "重なる期間の中だけで比べる（古いなしの外れが混ざらない）");
  ok(sp.on.from === "2026-11-20" && sp.off.from === "2026-08-01", "組ごとの日付の幅");
  const none = ragMetaSplitOf([H("2026-08-01T03:00:00Z", false, true), H("2026-12-01T03:00:00Z", true, true)]);
  ok(none.window === null && none.onIn.turns === 0 && none.offIn.turns === 0, "時期が重ならなければ比べない");
  const lines = ragAggLine("knowledge", ragAggOf(items), sp);
  ok(lines.length === 5 && lines[1].startsWith("  物差し: ") && lines[4].includes("同じ期間（2026-11-20〜2026-12-05）"), "出力の1行に物差しの意味と同じ期間が出る");
  ok(ragAggLine("knowledge", ragAggOf(items), none)[4].includes("重ならない"), "重ならない時の文");
}
// ⑦ quality_daily の行（scope の照らし・決められた番が0の RAG は行を作らない）と台帳の行の案
{
  const sc = (hit: boolean): RagTurnScore => ({ state: "decided", hit, hit1: hit, rank: hit ? 1 : null, oracleSim: 0.9, bestSim: hit ? 0.9 : null, censoredAt: hit ? null : 0.4 });
  const items: RagItem[] = Array.from({ length: 40 }, (_, i) => ({ at: `2026-12-${String(1 + (i % 20)).padStart(2, "0")}T03:00:00Z`, meta: i % 2 === 0, score: sc(i % 5 === 0) }));
  const per = [
    { name: "knowledge" as const, all: ragAggOf(items), split: ragMetaSplitOf(items) },
    { name: "aix_examples" as const, all: ragAggOf([{ at: "2026-12-01T00:00:00Z", score: ragUndecided("no_query") }]), split: ragMetaSplitOf([]) },
  ];
  const rows = ragQualityRowsOf("2026-12-28", per);
  ok(rows.length === 1 && rows[0].metric === "rag:knowledge:top" && rows[0].scope === "takeuchi" && rows[0].n === 40 && rows[0].value === 0.2, "決められた番が0の RAG は行を作らない・value は当たりの割合");
  const pr = qualityDailyRowProblems(rows);
  ok(pr.badScope.length === 0 && pr.dupKeys.length === 0 && isQualityDailyScope(RAG_QUALITY_SCOPE), "scope は CHECK の内（takeuchi）・鍵の重なりなし");
  const det = rows[0].detail as { undecided: number; meta: { window: unknown; on_in: { decided: number } }; from: string };
  ok(det.undecided === 0 && det.from === "2026-12-01" && det.meta.window !== null && det.meta.on_in.decided > 0, "detail に決められない番の数・期間・同じ期間の組");
  const falls = ragFallLinesOf(rows);
  ok(falls.length === 1 && falls[0].includes("線の下"), "線の下の RAG は台帳の行の案");
  ok(ragFallLinesOf(rows.map((r) => ({ ...r, n: 10 }))).length === 0, "番が少ない時は案を出さない");
  ok(ragFallLinesOf([{ metric: "rag:knowledge:top", value: 0.6, n: 40 }], new Map([["rag:knowledge:top", 0.75]])).some((l) => l.includes("15点下がった")), "前の日より下がった時の案");
  ok(RAG_NAMES.map(ragQualityMetricOf).join(",") === "rag:knowledge:top,rag:reply_examples:top_in50,rag:aix_examples:top_in50", "metric の名（pool は上位50の中と分かる名）");
  ok(ragPoolMarkOf("reply_examples") === "top50" && ragPoolMarkOf("aix_examples") === "top50" && ragPoolMarkOf("knowledge") === null, "detail の pool の印");
  const det2 = rows[0].detail as { goldBy: string; pool: unknown; measure: string };
  ok(det2.goldBy === "rpc" && det2.pool === null && det2.measure.includes("表の全部"), "detail に正解の決め方と物差しの意味");
  const rowsPool = ragQualityRowsOf("2026-12-28", [{ name: "reply_examples" as const, all: ragAggOf(items), split: ragMetaSplitOf(items), extra: { stateAssumed: 3 } }]);
  const dp = rowsPool[0].detail as { goldBy: string; pool: string; measure: string; extra: { stateAssumed: number } };
  ok(rowsPool[0].metric === "rag:reply_examples:top_in50" && dp.goldBy === "pool" && dp.pool === "top50" && dp.measure.startsWith("上位50の中の並びの当たり") && dp.extra.stateAssumed === 3, "pool の行の detail（pool=top50・上位50の中の並び・足しの数）");
  ok(ragAggLine("aix_examples", ragAggOf(items), ragMetaSplitOf(items)).some((l) => l.includes("物差し: 上位50の中の並びの当たり")), "出力に物差しの意味");
}
// ⑧ 1時間あたりの回数（㋒・線は夜の読みの線）
{
  const h = ragCallsHourOf({ "2026-12-28T23": 23_000, "2026-12-28T22": 9_000 }, DB_READS_HOUR_LINE);
  ok(DB_READS_HOUR_LINE === 22_000 && h.maxHour === "2026-12-28T23" && h.maxN === 23_000 && h.over, "一番多い1時間と線の超え");
  ok(h.lines[0].startsWith("  2026-12-28 22時台 9000本") && h.lines[1].includes("線 22000 を超えた"), "時の順に出す");
  ok(!ragCallsHourOf({}, DB_READS_HOUR_LINE).over && ragCallsHourOf({}, DB_READS_HOUR_LINE).maxHour === null, "数えが無い時");
}
// ⑩ pool の正解の候補（手本2つ・本番の問いの上位50の中で、送った文が竹内さんの文に一番近い行）
{
  // 本番の問いへの近さ（sim）と竹内さんの文への近さ（gold）。本番の線 0.5
  const pool = [
    { id: "p1", sim: 0.80, conv: "c-other", gold: 0.40 },
    { id: "p2", sim: 0.70, conv: "c-other", gold: 0.90 },
    { id: "p3", sim: 0.45, conv: "c-other", gold: 0.99 }, // 線の下＝本番は使わない＝正解にしない
    { id: "p4", sim: 0.60, conv: "c-self", gold: 0.95 },  // 同じ会話＝漏れの守りで外す
    { id: "p5", sim: 0.55, conv: "c-other", gold: null },  // 埋め込みが取れなかった行は外す
  ];
  const gold = ragPoolGoldOf(pool);
  ok(gold.length === 4 && gold.every((r) => r.lineSim !== undefined) && gold.find((r) => r.id === "p2")!.sim === 0.9 && gold.find((r) => r.id === "p2")!.lineSim === 0.7, "pool の候補: 並べる近さは gold・線は本番の近さ・gold の無い行は外す");
  const prod = pool.map(({ id, sim, conv }) => ({ id, sim, conv }));
  const s1 = ragTurnScoreOf({ prod: prod.slice(0, 2), gold, convId: "c-self", k: 1, line: 0.5, leak: "conversation" });
  ok(s1.state === "decided" && !s1.hit && s1.rank === 2 && s1.oracleSim === 0.9 && s1.bestSim === 0.4, "線の下の p3・同じ会話の p4 を外し、正解は p2（本番の2番目）＝上位1の外");
  const s2 = ragTurnScoreOf({ prod: prod.slice(0, 2), gold, convId: "c-self", k: 2, line: 0.5, leak: "conversation" });
  ok(s2.state === "decided" && s2.hit && s2.rank === 2, "上位2なら当たり");
  const onlyBelow = ragPoolGoldOf([{ id: "q1", sim: 0.3, conv: "c-other", gold: 0.9 }, { id: "q2", sim: 0.2, conv: null, gold: 0.8 }]);
  const s3 = ragTurnScoreOf({ prod: [{ id: "q1", sim: 0.3 }], gold: onlyBelow, convId: "c-self", k: 8, line: 0.5, leak: "conversation" });
  ok(s3.state === "undecided" && s3.why === "below_line", "本番の線より下の行しか無い番は決められない（below_line）");
  const s4 = ragTurnScoreOf({ prod: [], gold: ragPoolGoldOf([{ id: "z", sim: 0.9, conv: "c-self", gold: 0.9 }]), convId: "c-self", k: 8, line: 0.5, leak: "conversation" });
  ok(s4.state === "undecided" && s4.why === "no_candidate", "漏れの守りの後に候補0は no_candidate");
  ok(Math.abs(ragDot([0.6, 0.8], [0.6, 0.8]) - 1) < 1e-9 && ragDot(new Float32Array([1, 0]), new Float32Array([0, 1])) === 0, "内積");
}
// ⑫ ナレッジの段階の絞り（BRAIN_RAG_STATE_FILTER）: on は段階の違う行を本番の並びからも正解の候補からも落とす
{
  const prodRows = [{ id: "k1", sim: 0.8, conversation_state: "viewing" }, { id: "k2", sim: 0.7, conversation_state: "proposing" }, { id: "k3", sim: 0.6, conversation_state: null }, { id: "k4", sim: 0.5, conversation_state: "内覧調整" }];
  const goldRows = [{ id: "k1", sim: 0.95, conversation_state: "viewing" }, { id: "k3", sim: 0.9, conversation_state: null }, { id: "k2", sim: 0.5, conversation_state: "proposing" }];
  const on = ragKnowledgeListsOf({ prodRows, goldRows, convStatus: "proposing", filterOn: true });
  ok(on.prod.map((r) => r.id).join(",") === "k2,k3,k4" && on.gold.map((r) => r.id).join(",") === "k3,k2" && on.oracleFiltered, "on: 違う段階の名前の行（k1 viewing）を落とす・段階の無い行と TPO の日本語の行は残す・正解だった行が落ちた");
  const sOn = ragTurnScoreOf({ prod: on.prod, gold: on.gold, convId: "c", k: 1, line: null, leak: "none" });
  ok(sOn.state === "decided" && sOn.rank === 2 && !sOn.hit, "on の正解は残った中の1位（k3）＝本番の2番目");
  const off = ragKnowledgeListsOf({ prodRows, goldRows, convStatus: "proposing", filterOn: false });
  const sOff = ragTurnScoreOf({ prod: off.prod, gold: off.gold, convId: "c", k: 1, line: null, leak: "none" });
  ok(off.prod.length === 4 && !off.oracleFiltered && sOff.state === "decided" && sOff.hit && sOff.rank === 1, "off は引いた並びのまま（正解 k1 が1位）");
  ok(ragKnowledgeListsOf({ prodRows, goldRows, convStatus: null, filterOn: true }).prod.length === 4, "段階が分からない時は落とさない");
  ok(on.dropped?.id === "k1" && on.dropped.state === "viewing" && on.dropped.sim === 0.95 && off.dropped === null, "落ちた正解の1位（id・近さ・段）・off は null");
}
// ⑭ 段階の絞りで落ちた正解の分け（12/29 統括役「どの段の絞りで落ちたかを段ごとの数で／竹内さんの次の一手に効くナレッジだった数も」）
{
  // 落ちたかは漏れの守りの後の正解の1位で見る（同じ会話の行が1位の番は、守りで外れる行なので数えない）
  const prodRows = [{ id: "a", sim: 0.8, conv: "c-self", conversation_state: "viewing" }, { id: "b", sim: 0.7, conv: "c-o", conversation_state: "proposing" }];
  const goldRows = [{ id: "a", sim: 0.95, conv: "c-self", conversation_state: "viewing" }, { id: "b", sim: 0.9, conv: "c-o", conversation_state: "proposing" }];
  const noConv = ragKnowledgeListsOf({ prodRows, goldRows, convStatus: "proposing", filterOn: true });
  ok(noConv.oracleFiltered && noConv.dropped?.id === "a", "convId なしは今まで通り（全部の行の1位 a が落ちた）");
  const withConv = ragKnowledgeListsOf({ prodRows, goldRows, convStatus: "proposing", filterOn: true, convId: "c-self" });
  ok(!withConv.oracleFiltered && withConv.dropped === null, "同じ会話の行（a）が1位の番は絞りで落ちたに数えない（守りの後の1位 b は残る）");
  const g2 = [{ id: "a", sim: 0.95, conv: "c-self", conversation_state: "viewing" }, { id: "v", sim: 0.9, conv: "c-o", conversation_state: "viewing" }, { id: "b", sim: 0.5, conv: "c-o", conversation_state: "proposing" }];
  const d2 = ragKnowledgeListsOf({ prodRows, goldRows: g2, convStatus: "proposing", filterOn: true, convId: "c-self" });
  ok(d2.oracleFiltered && d2.dropped?.id === "v" && d2.dropped.state === "viewing" && d2.dropped.sim === 0.9, "守りの後の1位（v viewing）が落ちた＝dropped に id・近さ・段");
  ok(ragKnowledgeListsOf({ prodRows, goldRows: g2, convStatus: "proposing", filterOn: false, convId: "c-self" }).dropped === null, "off は落とさない");
  // 次の番の段（送信より後の最初のお客様の番の見張りの conv_status）
  const watch = [{ atMs: 100, status: "proposing" }, { atMs: 300, status: "viewing" }, { atMs: 500, status: " " }];
  ok(ragNextStatusOf(watch, 50) === "proposing" && ragNextStatusOf(watch, 200) === "viewing" && ragNextStatusOf(watch, 300) === null && ragNextStatusOf(watch, 600) === undefined,
    "送信より後の最初の番の段（同じ時刻は後に入れない・空は null・後の番が無い時は undefined）");
  // 1番の分け
  const prodU = [{ id: "x", conv: "c-o" }, { id: "self", conv: "c-self" }, { id: "v", conv: "c-o" }];
  const base = { now: "proposing", known: true, prodUnfiltered: prodU, convId: "c-self", k: 2, actKind: "aix", aixType: "viewing_schedule" };
  const f1 = ragFilterDropOf({ ...base, dropped: { id: "v", sim: 0.6, state: "viewing" }, nextStatus: "viewing" });
  ok(f1.reach && f1.moved === "その行の段へ" && f1.close && f1.move === "AIX:viewing_schedule" && f1.now === "proposing" && f1.row === "viewing",
    "同じ会話の行を外した本番の並びで2番目＝上位2に入る・次の番が viewing＝その行の段へ・近さ 0.6 は線以上");
  const f2 = ragFilterDropOf({ ...base, k: 1, dropped: { id: "v", sim: 0.4, state: "viewing" }, nextStatus: "proposing", actKind: "reply", aixType: null });
  ok(!f2.reach && f2.moved === "そのまま" && !f2.close && f2.move === "返信", "上位1の外・段はそのまま・近さは線の下・返信");
  const f3 = ragFilterDropOf({ ...base, dropped: { id: "zz", sim: 0.7, state: "viewing" }, nextStatus: "applying" });
  ok(!f3.reach && f3.moved === "別の段へ", "本番の並びに無い行は届かない・別の段へ");
  const f4 = ragFilterDropOf({ ...base, now: null, known: false, dropped: { id: "x", sim: 0.5, state: "hearing" }, nextStatus: undefined });
  ok(f4.reach && f4.moved === "分からない" && f4.now === "（段なし）" && !f4.known && !f4.close, "後の番が無い＝分からない・今の段が空・近さ 0.5 は線の下");
  ok(RAG_DROP_CLOSE_LINE === 0.55, "近さの線は本番が材料に入れる線と同じ 0.55");
  // まとめと出力の行
  const sp = ragFilterDropSplitOf([f1, f2, f3, f4]);
  ok(sp.n === 4 && sp.known === 3 && sp.assumed === 1 && sp.byPair["proposing→viewing"] === 3 && sp.byPair["（段なし）→hearing"] === 1, "組ごとの数（今の段→落ちた行の段）");
  ok(sp.reach === 2 && sp.moved["その行の段へ"] === 1 && sp.moved["そのまま"] === 1 && sp.moved["別の段へ"] === 1 && sp.moved["分からない"] === 1 && sp.close === 2, "効きの数");
  ok(sp.fixable === 1 && sp.fixByPair["proposing→viewing"] === 1 && sp.byMove["AIX:viewing_schedule"] === 3 && sp.byMove["返信"] === 1,
    "直しの候補＝上位に入り、その行の段へ進んだか近さが線以上（f4 は上位に入るが近さ 0.5・分からない＝候補でない）");
  ok(sp.simP50 === 0.55, "近さの中央（0.4・0.5・0.6・0.7 → 0.55）");
  const ls = ragFilterDropLines(sp, 12);
  ok(ls.length === 3 && ls[0].includes("proposing→viewing 3・（段なし）→hearing 1") && ls[1].includes("上位12に入った 2") && ls[2].includes("直しの候補") && ls[2].includes("proposing→viewing 1"), "出力の行");
  ok(ragFilterDropLines(ragFilterDropSplitOf([]), 12)[0].includes("なし"), "落ちた番が無い時");
  const many = ragFilterDropSplitOf(Array.from({ length: 10 }, (_, i) => ({ ...f1, now: `s${i}` })));
  ok(ragFilterDropLines(many, 12, 8)[0].includes("ほか 2組 2"), "組が多い時は top 組まで・残りはほか");
}
// ⑬ その時にあった行だけ・本番の写しの当たり
{
  const rows = [{ id: "a", sim: 0.9, atMs: 100 }, { id: "b", sim: 0.8, atMs: 300 }, { id: "c", sim: 0.7, atMs: null }, { id: "d", sim: 0.6 }];
  ok(ragAtTimeOf(rows, 200).map((r) => r.id).join(",") === "a,c,d", "送信より後に作った行だけ外す（時刻の分からない行は残す）");
  const sNow = ragTurnScoreOf({ prod: rows, gold: rows, convId: "c0", k: 1, line: null, leak: "none" });
  const sAt = ragTurnScoreOf({ prod: ragAtTimeOf([rows[1], rows[0]], 200), gold: ragAtTimeOf(rows, 200), convId: "c0", k: 1, line: null, leak: "none" });
  ok(sNow.state === "decided" && sNow.hit && sAt.state === "decided" && sAt.hit && sAt.oracleSim === 0.9, "その時の表で数え直す");
  const m = ragMirrorOverlapOf(["aaaaaaaa-1", "bbbbbbbb-2", "cccccccc-3"], ["aaaaaaaa", "cccccccc", "zzzzzzzz"], 2);
  ok(m !== null && m.used === 3 && m.overlap === 1, "写しの上位2と本番が入れた id の頭8字の重なり");
  ok(ragMirrorOverlapOf(["a"], [], 12) === null && ragMirrorOverlapOf(["a"], null, 12) === null, "記録の無い番は null");
  // 見張りの材料（層と RPC の行数）から本番のその番の引き方を読む
  const F = RAG_QUALITY_SPECS.knowledge.fetch;
  const w1 = ragWatchKnOf("fresh", 12, F), w2 = ragWatchKnOf("fresh", 30, F), w3 = ragWatchKnOf("combined", 30, F), w4 = ragWatchKnOf("combined", 60, F);
  ok(!!w1 && !w1.filterOn && w1.keep === 12 && w1.mirrorable && ragWatchBucketOf(w1) === "fresh-off", "fresh・12本＝絞り off・上位12");
  ok(!!w2 && w2.filterOn && w2.keep === 12 && w2.mirrorable && ragWatchBucketOf(w2) === "fresh-on", "fresh・30本＝絞り on（30本から落として12）");
  ok(!!w3 && !w3.filterOn && w3.keep === 30 && w3.mirrorable && ragWatchBucketOf(w3) === "combined-off", "combined・30本＝絞り off・30本");
  ok(!!w4 && w4.filterOn && w4.keep === 30 && !w4.mirrorable && ragWatchBucketOf(w4) === "combined-on", "combined・60本＝絞り on・写しの30本では覆えない");
  const o1 = ragWatchKnOf(null, 12, F), o2 = ragWatchKnOf(undefined, 60, F);
  ok(!!o1 && o1.layer === "fresh" && !o1.filterOn && !!o2 && o2.layer === "combined" && o2.filterOn, "層の無い古い行は 12＝fresh・60＝combined");
  ok(ragWatchKnOf(null, 30, F) === null && ragWatchKnOf("fresh", null, F) === null && ragWatchKnOf("fresh", 7, F) === null && ragWatchKnOf("combined", 12, F) === null && ragWatchKnOf("x", 30, F) === null, "分けられない・読めない番は null");
  ok(ragWatchBucketOf(null) === "unknown" && ragWatchKnOf("fresh", 30, 24)?.mirrorable === false, "読めない組の名・写しの引く数が足りない時は写せない");
  // 2026-12-31 7時台 W1（台帳 #2092 ②）: 引く数のスイッチ on の今の発言の層（60本から落として12）・写しの引く数（off の間は 30 のまま）・off の間は前の読みと1字も同じ
  const w5 = ragWatchKnOf("fresh", 60, 60), w6 = ragWatchKnOf("fresh", 60, F);
  ok(!!w5 && w5.layer === "fresh" && w5.filterOn && w5.keep === 12 && w5.mirrorable && ragWatchBucketOf(w5) === "fresh-on" && !!w6 && !w6.mirrorable, "fresh・60本＝絞り on（引く数のスイッチ on・60本から落として12）・写しが30本なら写せない");
  ok(ragWatchKnOf(null, 60, 60)?.layer === "combined" && ragWatchKnOf(undefined, 60, 60)?.keep === 30, "層の無い古い行の 60 は今まで通り combined（引く数のスイッチより前の行）");
  // 前の読み（9787e5a19 の ragWatchKnOf をそのまま写した物）と、層・行の数・写しの引く数の全部の組で同じ（違うのは fresh の 60 だけ＝off の間の本番に出ない）
  const prevWatch = (layer: string | null | undefined, nn: number | null | undefined, fetch: number) => {
    if (typeof nn !== "number" || !Number.isFinite(nn)) return null;
    const ly = layer === "fresh" || layer === "combined" ? layer : null;
    if (ly === "fresh" || (ly === null && nn === 12)) {
      if (nn === 12) return { layer: "fresh", filterOn: false, keep: 12, mirrorable: 12 <= fetch };
      if (nn === 30) return { layer: "fresh", filterOn: true, keep: 12, mirrorable: 30 <= fetch };
      return null;
    }
    if (ly === "combined" || (ly === null && nn === 60)) {
      if (nn === 30) return { layer: "combined", filterOn: false, keep: 30, mirrorable: 30 <= fetch };
      if (nn === 60) return { layer: "combined", filterOn: true, keep: 30, mirrorable: 60 <= fetch };
      return null;
    }
    return null;
  };
  const diffs: string[] = [];
  for (const ly of ["fresh", "combined", null, undefined, "x"]) for (const nn of [null, undefined, Number.NaN, 0, 7, 12, 29, 30, 31, 59, 60, 61, 90]) for (const fe of [12, 24, 30, 59, 60, 90]) {
    if (ly === "fresh" && nn === 60) continue;
    if (JSON.stringify(ragWatchKnOf(ly, nn, fe)) !== JSON.stringify(prevWatch(ly, nn, fe))) diffs.push(`${ly}/${nn}/${fe}`);
  }
  ok(diffs.length === 0 && prevWatch("fresh", 60, 60) === null, `前の読みと同じ（fresh の 60 のほか全部の組・違い ${diffs.slice(0, 5).join(",")}）`);
  ok(ragKnowledgeMirrorFetchOf(F, false, false) === F && ragKnowledgeMirrorFetchOf(F, true, false) === F && ragKnowledgeMirrorFetchOf(F, false, true) === F && ragKnowledgeMirrorFetchOf(F, true, true) === 60,
    "写しの引く数: off の間は 30（絞り off・on とも）・引く数のスイッチ on は絞り on の番だけ 60");
  // 見張りの番の写しの行は本番がその番で引いた数まで（その時にあった行だけにした後で頭 n 本）
  const T0 = 1_000;
  const r60 = Array.from({ length: 60 }, (_, i) => ({
    id: `kn${String(i).padStart(2, "0")}`, sim: 1 - i / 100, atMs: i === 3 || i === 5 ? T0 + 1 : T0 - 1, conv: null as string | null,
    conversation_state: i < 30 ? (i % 6 === 0 ? "hearing" : "proposing") : "hearing",
  }));
  const r30 = r60.slice(0, 30);
  ok(ragWatchRowsOf(r30, 30).length === 30 && ragWatchRowsOf(r30, null).length === 30 && ragWatchRowsOf(r30, undefined).length === 30 && ragWatchRowsOf(r30, 60).length === 30
    && ragWatchRowsOf(r30, 12).map((r) => r.id).join() === r30.slice(0, 12).map((r) => r.id).join() && ragWatchRowsOf(r30, 30) !== r30, "行が n 本以下ならそのまま（写し）・多い時は頭 n 本");
  const used = ["kn00", "kn02", "kn11", "kn13", "kn14", "kn24"];
  const mirrorOf = (rows: typeof r60, nn: number, filterOn: boolean, keep: number, cut: boolean) => {
    const at = ragAtTimeOf(rows, T0);
    const l = ragKnowledgeListsOf({ prodRows: cut ? ragWatchRowsOf(at, nn) : at, goldRows: [], convStatus: "hearing", filterOn });
    return JSON.stringify(ragMirrorOverlapOf(l.prod.map((r) => r.id), used, keep));
  };
  // off の間（写しは30本以下）: 12本の番（絞り off・上位12）・30本の番（絞り on・上位12／絞り off・上位30）は前の写し（頭 n 本に切らない）と同じ重なり
  ok(mirrorOf(r30, 12, false, 12, true) === mirrorOf(r30, 12, false, 12, false) && mirrorOf(r30, 30, true, 12, true) === mirrorOf(r30, 30, true, 12, false)
    && mirrorOf(r30, 30, false, 30, true) === mirrorOf(r30, 30, false, 30, false) && mirrorOf(r30, 12, false, 12, true) !== "null", "off の間の見張りの重なりは前と同じ（12本・30本の番）");
  ok(ragWatchRowsOf(ragAtTimeOf(r30, T0), 12).length === 12 && ragAtTimeOf(ragWatchRowsOf(r30, 12), T0).length === 10, "送信より後の行を外してから頭 n 本（外す前に切ると12本に足りない）");
  // on の会話（写しは60本）: 本番が30本を引いた番は頭30本から絞る（60本から絞ると本番に無かった行が入る）・60本の番は60本から
  const kept = (nn: number) => ragKnowledgeListsOf({ prodRows: ragWatchRowsOf(ragAtTimeOf(r60, T0), nn), goldRows: [], convStatus: "hearing", filterOn: true }).prod.length;
  ok(kept(30) === 7 && kept(60) === 35, `本番が30本の番は30本から（${kept(30)}）・60本の番は60本から（${kept(60)}）`);
  // 晩の記録の detail.extra.state_filter: on の番が 0 の晩は前の字と1字も同じ・鍵の組は 12/31 の晩の記録（quality_daily rag:knowledge:top・day 2026-12-31）と同じ
  const fl = { decided: 3, hit: 1, rate: 0.333 }, dr = { n: 2, by_now: { hearing: 1 } };
  const base = { src: "コードの既定 all（本番のスイッチの記録 0000abcd・最後に見た 2026-12-31 01:50 JST）", onTurns: 5, offTurns: 2, oracleFiltered: 1, flipped: fl, drops: dr };
  const d0 = ragStateFilterDetailOf({ ...base, fetch60: { turns: 0, src: "コードの既定 off" } });
  ok(JSON.stringify(d0) === JSON.stringify({ src: base.src, on_turns: 5, off_turns: 2, oracle_filtered: 1, flipped: fl, drops: dr }), "引く数 60 の番が 0 の晩の state_filter は前の字（9787e5a19 の audit の形）と同じ");
  ok(Object.keys(d0).sort().join(",") === ["drops", "flipped", "off_turns", "on_turns", "oracle_filtered", "src"].join(","), "鍵の組は 12/31 の晩の記録と同じ");
  const d1 = ragStateFilterDetailOf({ ...base, fetch60: { turns: 4, src: "表の段 pct:10" } });
  ok(Object.keys(d1).join(",") === "src,on_turns,off_turns,oracle_filtered,flipped,drops,fetch60" && JSON.stringify(d1.fetch60) === JSON.stringify({ turns: 4, src: "表の段 pct:10" }), "on の番がある晩だけ最後に fetch60（番の数と出どころ）");
  ok(ragFetch60LineOf(0, "表の段 all") === null && (ragFetch60LineOf(3, "表の段 all") ?? "").includes("3番") && (ragFetch60LineOf(3, "表の段 all") ?? "").includes("表の段 all"), "on の番が 0 の晩は1行も足さない");
  ok(ragFetch60SrcOf(["pct:10"], "all", "on") === "表の段 pct:10" && ragFetch60SrcOf([], "pct:50", "on") === "本番の BRAIN_RAG_KNOWLEDGE_FETCH60_STAGE=pct:50"
    && ragFetch60SrcOf([], undefined, "on") === "本番の BRAIN_RAG_KNOWLEDGE_FETCH60=on" && ragFetch60SrcOf([], undefined, undefined) === "コードの既定 off", "引く数のスイッチの出どころ（表の行 → 本番の記録 → コードの既定 off）");
}
// ⑪ 晩の台本の入力の作り（書き手の今回の文・段階・番の入力・前の判断・TPO）
{
  const SEP = "<SEP>";
  ok(writerCustomerMessageOfDesc([C("2つ目"), C("[画像]"), C("1つ目"), S("前の返信"), C("前の前")], SEP) === "1つ目<SEP>2つ目", "未返信のお客様の通（画像を除く）を古い順に区切りでつなぐ");
  ok(writerCustomerMessageOfDesc([S("追客"), C("前")], SEP) === "", "スタッフの通が一番新しい時は空（本番は作らない）");
  ok(writerCustomerMessageOfDesc(Array.from({ length: 12 }, (_, i) => C(`n${11 - i}`)), SEP).split(SEP).length === 10, "最後の10通まで");
  const A = STATE_SEARCH_ALIASES as Record<string, string[]>;
  ok(writerSearchStateOf("property_recommendation", true, A).state === "proposing" && writerSearchStateOf("condition_hearing", true, A).state === "hearing", "言い換え（STATE_ALIAS）");
  ok(writerSearchStateOf("viewing", true, A).state === "proposing" && writerSearchStateOf("closed_lost", true, A).state === "proposing" && writerSearchStateOf("applying", true, A).state === "applying", "RAG の5段階に畳む（viewing・closed_lost→proposing）");
  ok(writerSearchStateOf("greeting_viewing", true, A).state === "proposing" && writerSearchStateOf("greeting_viewing", true, A).known, "AIX 固有の段階は親へ（SEARCH_ALIAS_REVERSE）");
  const u1 = writerSearchStateOf(null, true, A), u2 = writerSearchStateOf("", false, A), u3 = writerSearchStateOf("zzz", false, A);
  ok(u1.state === "proposing" && !u1.known && u2.state === "first_reply" && !u2.known && u3.state === "first_reply" && !u3.known, "分からない段階は本番の守り（スタッフの文があれば proposing）");
  ok(WRITER_ALLOWED_STATES.length === 7, "段階の数");
  const t0 = Date.parse("2026-12-01T00:00:00Z");
  const M = (id: string, sender: string, text: string | null, min: number, aix = false): RagConvMsg => ({ id, sender, text, atMs: t0 + min * 60_000, aix });
  const msgs = [M("m1", "customer", "はじめまして", 0), M("m2", "staff", "ご連絡ありがとうございます", 1), M("m3", "customer", "内覧したいです", 10),
    M("m4", "staff", "ありがとうございます。日程をご案内します", 12), M("m5", "staff", "【物件のご案内】作り物の物件の文", 13, true), M("m6", "customer", "お願いします", 20), M("m7", "staff", "かしこまりました。確認します", 400)];
  const ti = ragTurnInputsOf({ msgs, srcId: "m4", actKind: "both" })!;
  ok(ti.replyGold === "ありがとうございます。日程をご案内します" && ti.aixGold === "【物件のご案内】作り物の物件の文", "返信と AIX の正解の文（次のお客様の通の手前まで）");
  ok(ti.msgsDesc.map((m) => m.text).join("|") === "内覧したいです|ご連絡ありがとうございます|はじめまして" && ti.msgsAsc[0].text === "はじめまして", "送信の前の通（新→旧・古→新）");
  ok(ti.hasStaffBefore && !ti.isFollowUp && ti.sendAtMs === t0 + 12 * 60_000, "前のスタッフの文・追客でない・送信の時刻");
  const tr = ragTurnInputsOf({ msgs, srcId: "m4", actKind: "reply" })!, ta = ragTurnInputsOf({ msgs, srcId: "m4", actKind: "aix" })!;
  ok(tr.aixGold === null && tr.replyGold !== null && ta.replyGold === null && ta.aixGold !== null, "act_kind で正解の種類を絞る");
  ok(ragTurnInputsOf({ msgs, srcId: "nope", actKind: null }) === null, "送信の通が無い番は null");
  const late = ragTurnInputsOf({ msgs: [M("a", "customer", "質問です", 0), M("b", "staff", "短い", 1), M("c", "staff", "3時間より後の返信の文です", 300)], srcId: "b", actKind: "reply" })!;
  ok(late.replyGold === null && !late.hasStaffBefore, "束は3時間まで・短すぎる文は正解にしない");
  ok(ragTurnInputsOf({ msgs, srcId: "m2", actKind: "reply", window: 1 })!.msgsDesc.length === 1, "前の通の数（window）");
  const fu = ragTurnInputsOf({ msgs: [M("x1", "customer", "質問です", 0), M("x2", "staff", "前に送った返信です", 1), M("x3", "staff", "続けて送る追客の文です", 2)], srcId: "x3", actKind: "reply" })!;
  ok(fu.isFollowUp && fu.hasStaffBefore, "直前がスタッフの通＝追客");
  const ds: RagDecision[] = [{ id: "d1", atMs: 10, intent: "question", emo: "普通" }, { id: "d2", atMs: 20, intent: "negative", emo: null }, { id: "d3", atMs: 30, intent: "chat", emo: "不安" }];
  ok(ragPrevDecisionOf(ds, 25, null)?.id === "d2" && ragPrevDecisionOf(ds, 30, "d3")?.id === "d2" && ragPrevDecisionOf(ds, 35, "d3")?.id === "d2" && ragPrevDecisionOf(ds, 5, null) === null, "前の判断（anchor より前・自分は除く）");
  const tp1 = ragTpoOf({ msgsDesc: [C("明日また連絡します"), S("物件のご案内です")], convStatus: "proposing", prev: { id: "d", atMs: 0, intent: "negative", emo: null } });
  ok(tp1.hint === "拒否対応" && !tp1.actionMatters, "前の意図 negative は一手より先＝一手で変わらない");
  const tp2 = ragTpoOf({ msgsDesc: [C("明日また連絡します"), S("ご連絡ありがとうございます")], convStatus: "proposing", prev: null });
  ok(tp2.hint === null && tp2.actionMatters, "決まりの最後の手段まで来た番は一手で変わりうる（数える）");
  const tp3 = ragTpoOf({ msgsDesc: [C("内覧したいです"), S("ご案内です")], convStatus: "proposing", prev: null });
  ok(tp3.hint === "内覧調整" && !tp3.actionMatters, "今回の文で決まる番は一手で変わらない");
}
// ⑨ 源の試験: 本番の問いの作り・RPC の引数・線と写しが食い違えば落ちる（空白はまとめて比べる）
{
  const norm = (s: string) => s.replace(/\s+/g, " ");
  const has = (file: string, snip: string, what: string) => ok(norm(readFileSync(join(ROOT, file), "utf8")).includes(norm(snip)), `${file}: ${what}`);
  const BC = RAG_QUALITY_SPECS.knowledge.from, GR = RAG_QUALITY_SPECS.reply_examples.from, AT = RAG_QUALITY_SPECS.aix_examples.from;
  ok(BC === "app/lib/brain-core.ts" && GR === "app/api/generate-reply/route.ts" && AT === "app/api/aix-template-generate/route.ts", "呼び手のファイル");
  // ブレインのナレッジ
  has(BC, 'const lastStaffForRag = typedMessages.find(m => m.sender === "staff" && Boolean(m.text))?.text ?? "";', "前の返信の読み");
  has(BC, "const ragQueryInput = [ tpoHint ? `[TPO:${tpoHint}]` : null, `${convStatus ?? \"\"}:`, lastStaffForRag ? `[前返信]${lastStaffForRag.slice(0, 150)}` : null, `[顧客]${(unrepliedTurnForTpo || recentCustomerMsgs).slice(0, 600)}`, ].filter(Boolean).join(\" \").slice(0, 1500);", "ナレッジの問いの形");
  has(BC, 'const recentCustomerMsgs = typedMessages .filter(m => m.sender === "customer" && m.text) .slice(0, 3)', "最新3通の読み");
  has(BC, 'const lastCustomerMsg = typedMessages.find(m => m.sender === "customer" && Boolean(m.text))?.text ?? "";', "最後のお客様の文");
  has(BC, 'for (const m of typedMessages) { // 新しい順 if (m.sender === "staff") break; if (m.sender === "customer" && m.text) out.unshift(m.text); } return out.length ? out.join("\\n") : lastCustomerMsg;', "未返信の連投の読み");
  has(BC, "match_count: knowledgeFetchCountOf(isFreshLayer),", "ナレッジの件数（表 knowledgeFetchCountOf）");
  // 2026-12-31 7時台 W1（台帳 #2092 ②）: 表の今回の発言の層の数（引く数のスイッチ off）が写しの前提と同じ（絞り off 12＝上位12・絞り on 30＝写しの引く数 fetch）
  ok(knowledgeFetchCountFor(true, false, false) === RAG_QUALITY_SPECS.knowledge.k && knowledgeFetchCountFor(true, true, false) === RAG_QUALITY_SPECS.knowledge.fetch, "ナレッジの件数（今回の発言の層 12・絞り on 30）");
  has(BC, "min_importance: 8, boost_state: tpoHint ?? null,", "ナレッジの重要度の線と段階の加点");
  ok(RAG_QUALITY_SPECS.knowledge.k === 12 && RAG_QUALITY_SPECS.knowledge.fetch === 30 && RAG_QUALITY_SPECS.knowledge.line === null, "写しの件数（ナレッジ・段階の絞りが on の時の 30本→12）");
  has(BC, "if (brainRagStateFilterOn()) ragKnowledgeRaw = filterKnowledgeByState(ragKnowledgeRaw, convStatus, isFreshLayer ? 12 : 30);", "ナレッジの段階の絞り");
  has("app/lib/brain-rag-state-filter.ts", 'return stagedOn("BRAIN_RAG_STATE_FILTER", env, STAGE_ALL);', "段階の絞りのコードの既定は all");
  has("app/lib/brain-rag-state-filter.ts", 'return stagedOn("BRAIN_RAG_KNOWLEDGE_FETCH60", env, STAGE_OFF);', "引く数のスイッチのコードの既定は off（晩の数えの FETCH60_DEFAULT と同じ・#2092 ②）");
  has("app/lib/brain-rag-state-filter.ts", "const keep = (r: T) => !st || !r.conversation_state || !STATUS_VOCAB.has(r.conversation_state) || r.conversation_state === st;", "段階の絞りの決まり（写しは同じ関数を使う）");
  // 書き手の返信の手本
  has(GR, 'const lastStaffPart = lastStaffMessage ? `[前返信]${safeSlice(lastStaffMessage, 100)} ` : "";', "前の返信の部分");
  has(GR, 'const searchQuery = (customerMessage || lastStaffMessage) ? safeSlice(`${state}: ${lastStaffPart}${customerMessage ? `[顧客]${customerMessage}` : ""}`.trim(), 2000) : null;', "手本の問いの形");
  has(GR, "fetchExamples(searchState, message, isFollowUp ? lastStaffMsgForSearch : undefined,", "前の返信は追客の時だけ");
  has(GR, "match_count: (spec?.examples.pgvectorMatchCount ?? 20) + 4,", "手本の件数（既定 24）");
  has(GR, "const stateAliases = STATE_SEARCH_ALIASES[state] || [state];", "段階の言い換え");
  has(GR, "similar.filter(ex => ex.similarity >= 0.5 && isUsableExampleText(ex.sent_reply)", "手本の近さの線 0.5");
  has(GR, "dedupeExamplesBySent(kept).slice(0, 8)", "手本は上位8");
  ok(RAG_QUALITY_SPECS.reply_examples.k === 8 && RAG_QUALITY_SPECS.reply_examples.fetch === 24 && RAG_QUALITY_SPECS.reply_examples.line === 0.5, "写しの件数（返信の手本）");
  // AIX の文の手本
  has(AT, 'const recentCustomerMsgs = (recentMessages ?? []) .filter((m) => m.sender === "customer" && m.text && m.text !== "[画像]" && m.text !== "[動画]") .slice(-3) .map((m) => m.text) .join(" ");', "最後の3通の読み");
  has(AT, "const docQuery = recentCustomerMsgs.trim() ? `${kwPrefix}${normalizedState}: [顧客]${recentCustomerMsgs.slice(0, 600)}`.slice(0, 2000) : ragQuery;", "AIX の手本の問いの形");
  has(AT, 'supabase.rpc("match_aix_reply_examples", { query_embedding: docEmb, match_count: 15, filter_action: actionType ?? null, }),', "AIX の手本の件数とボタンの絞り");
  has(AT, "rankExamples((aixExRes.data ?? []) as ExampleHit[], 0.45).slice(0, 8);", "AIX の手本の線 0.45 と上位8");
  has(AT, 'const normalizedState = normalizeStatus(conversationState || "hearing");', "段階の読み");
  ok(RAG_QUALITY_SPECS.aix_examples.k === 8 && RAG_QUALITY_SPECS.aix_examples.fetch === 15 && RAG_QUALITY_SPECS.aix_examples.line === 0.45, "写しの件数（AIX の手本）");
  // 書き手の今回の文（generate-draft-bg-async）と段階（generate-reply の resolveState）
  has("app/api/generate-draft-bg-async/route.ts", '.filter((m) => m.sender === "customer" && m.text && m.text !== "[画像]" && m.text !== "[動画]") .slice(-10); let targetMessage = unreplied.map((m) => m.text).join(MSG_SEP);', "書き手の今回の文");
  ok(MSG_SEP === "\n\u2063\n", "区切り（MSG_SEP）");
  has(GR, 'const ALLOWED_STATES = new Set<string>(["first_reply", "hearing", "proposing", "viewing", "applying", "closed_won", "closed_lost"]);', "段階の一覧");
  has(GR, 'condition_hearing: "hearing", property_search: "hearing", searching: "hearing", property_recommendation: "proposing", estimate_request: "proposing", availability_check: "proposing", initial: "first_reply", new: "first_reply", new_inquiry: "first_reply", application: "applying", screening: "applying", contract: "applying", lost: "closed_lost", cancelled: "closed_lost", closed: "closed_lost",', "段階の言い換え（STATE_ALIAS）");
  has(GR, 'const RAG_PHASE: Record<string, string> = { viewing: "proposing", closed_lost: "proposing" };', "RAG の5段階");
  has(GR, "for (const k of kids as string[]) { if (ALLOWED_STATES.has(k) || out[k]) continue; out[k] = parent; }", "AIX 固有の段階の逆引き");
  has(GR, 'const aliased = STATE_ALIAS[k] ?? SEARCH_ALIAS_REVERSE[k] ?? k;', "言い換えの順");
  has(GR, 'phase = opts.hasStaffMsg ? "proposing" : "first_reply";', "分からない段階の守り");
  has(GR, "return { phase, guideKey, searchState: RAG_PHASE[guideKey] ?? guideKey, raw: k, known };", "searchState");
  has(GR, 'filter_states: stateAliases,', "手本の段階の絞り");
  // 埋め込みの入力（本番の問いは伏せ字→2000字・手本の行はお客様の文の側＝pool で正解を決める訳）
  has("app/lib/knowledge-utils.ts", "const input = maskForEmbedding(text).slice(0, 2000);", "本番の問いの埋め込みの入力");
  has("app/api/backfill-embeddings/route.ts", "(r) => `${r.conversation_state}: ${r.customer_message}`,", "手本の行の埋め込みはお客様の文の側（backfill）");
  has("app/api/save-reply-example/route.ts", "? `${conversationState}: [前返信]${previousStaffMessage.slice(0, 100)} [顧客]${customerMessage}`", "手本の行の埋め込みはお客様の文の側（保存）");
  ok(RAG_QUALITY_SPECS.knowledge.goldBy === "rpc" && RAG_QUALITY_SPECS.reply_examples.goldBy === "pool" && RAG_QUALITY_SPECS.aix_examples.goldBy === "pool", "正解の決め方（ナレッジは rpc・手本は pool）");
  // 漏れの守り（ナレッジの作った元の手本）と本番の写しの当たり（見張りの材料に入ったナレッジの id）
  has("app/api/migrate-schema/route.ts", "source_example_id UUID,", "ナレッジの作った元の手本の列");
  has("app/lib/line-watch-materials.ts", 'case "brain:kn-used": return { source: "brain", key: "knIds", summary: { ids: Array.isArray(o.ids) ? (o.ids as unknown[]).slice(0, 12).map((x) => String(x).slice(0, 8)) : [] } };', "見張りの材料に入ったナレッジの id（頭8字・12まで）");
  has("app/lib/line-watch-materials.ts", "out[a.source][a.key] = { ...a.summary, at: a.at };", "材料の入れ物の形（materials.<source>.<key>）");
  // 見張りの材料で本番の引き方を読む所（層＝brain:blocks の layer・行の数＝brain:rag の knowledge.n は絞りの前の RPC の行数）
  has(BC, 'tag: "brain:blocks", conversationId, mode: opts?.mode ?? "full", layer: isFreshLayer ? "fresh" : "combined",', "見張りの層の印");
  has(BC, "knowledge: { n: (knRes.data ?? []).length,", "見張りのナレッジの行の数は RPC の行数（絞りの前）");
  has("app/lib/line-watch-materials.ts", 'return { source: "brain", key: "blocks", summary: { mode: short(o.mode, 30), layer: short(o.layer, 20),', "見張りに層が残る（materials.brain.blocks.layer）");
  has("app/lib/line-watch-materials.ts", 'return { source: "brain", key: "rag", summary: { knowledge: queryStat(o.knowledge),', "見張りにナレッジの行の数が残る（materials.brain.rag.knowledge）");
  has("app/lib/line-watch-materials.ts", 'if (typeof o.n === "number") st.n = o.n;', "行の数の n");
  // 段階の絞りで落ちた正解の分け: 今の段（近い番の表の stage）と次の番の段（見張りの conv_status）は同じ言葉
  has("app/lib/conductor-turn-vectors-server.ts", "stage: wt?.conv_status ?? null,", "近い番の表の段は見張りの conv_status");
  // TPO の入力（brain-core）
  has(BC, "prevIntent: opts?.prevMeta?.customer_intent ?? null, prevAction: opts?.prevMeta?.action ?? null,", "TPO の前の意図・一手");
  // RPC の名と正解の種類
  ok(RAG_NAMES.every((k) => RAG_QUALITY_SPECS[k].name === k) && RAG_QUALITY_SPECS.aix_examples.gold === "aix" && RAG_QUALITY_SPECS.knowledge.leak === "conversation", "表の形（ナレッジも作った元の手本の会話で漏れを守る）");
}
console.log(`rag-quality: ${n} ok`);
