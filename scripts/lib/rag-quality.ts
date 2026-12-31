// scripts/lib/rag-quality.ts — RAG ごとの質の物差し: 竹内さんが実際に使った材料を、本番の問いで上位に引けたか（純関数・DB/LLM なし）
//
// 2026-12-28 作業員W1（台帳 #1889・柱2・竹内さん 12/26 19時台「RAGのところちゃんとAIX-METAと連携して質の高いRAGできるようになっているのか／
//   RAGおこなう全般のところ」・KB 2571310c）。設計は統括役 12/28 18:55 の OK と足し3つ:
//   ㋐ AIX-META あり／なしは時期で混ざる（判断の記録 grasp がある番は新しい番に寄る）＝同じ期間の中で比べ、組ごとの日付の幅も detail に出す
//   ㋑ 決められない番は外れに入れず別に数える（value の分母は決められた番だけ・決められない番の数と訳も detail に出す）
//   ㋒ 晩の RPC は夜の読みの線（1時間 22,000本・db-reads-night の DB_READS_HOUR_LINE）の内に収め、1時間あたりの回数を出力に出す
//
// ① 形: 繰り返し（RAG ごと×竹内さんの番ごとに1つ採点）→ 合流（RAG ごとに1行・AIX-META あり／なし）→ 分かれ道（線を下回った RAG は台帳の行の案を
//    出すだけ＝行は作らない・決めるのは統括役）。
// ② 前提:
//    - 番の正本は近い番の表（conductor_turn_vectors・writer=takeuchi）。竹内さんの最初の送信の文は晩にメモリの中だけで読む（ファイルに残さない）。
//    - 正解＝竹内さんの実際の文（返信の文・AIX の文）の埋め込みで、同じ RPC・同じ絞り（重要度・段階・AIX の種類）で引いた時の1位
//      ＝その RAG が届く範囲の最善の行（「本当に使った材料」に一番近い行）。
//    - 当たり＝本番と同じ問いの作り（下の写し）で同じ RPC を引き、本番が使う上位 k に正解が入るか。近さは「正解の近さ − 引いた上位 k の一番近い物」の差。
//    - 漏れの守り: 同じ会話から作られた行（手本は送った文から作る）は、引いた物からも正解の候補からも外す。外さないと自分の文を当てる。
//    - 本番の線（返信の手本 0.5・AIX の文の手本 0.45）: 線の下の行は本番が使わない＝引いた物からも正解の候補からも外す。
//    - 決められない番（㋑）: 正解の文が無い（no_gold）・問いが空＝本番が引かない（no_query）・漏れの守りの後に正解の候補が0（no_candidate）・
//      候補はあるが線を超える物が無い（below_line）・RPC の失敗（rpc_error）。
// ③ 入れ物: quality_daily rag:<名>:top（scope takeuchi・value＝決められた番のうち上位 k に正解が入った割合）。書く前に quality-daily-scope で照らす。
// ④ 言い直し: 「RAG ごとに、竹内さんが実際に送った文や押した AIX の文に一番近い材料を、本番の問いで上の方に引けているかを、竹内さんの全部の番で数え、
//    AIX-META がある番とない番に（同じ期間の中で）分けて並べる。落ちた RAG は台帳の行の案にする」。
// 本番の問いの作りの写し（brainKnowledgeQueryOf・writerExamplesQueryOf・aixExamplesQueryOf）は、brain-core・generate-reply・aix-template-generate の
//   該当の行と食い違えば落ちる源の試験で止める（scripts/lib/__tests__/rag-quality.test.ts）。写しきれない所（書き手の並べ直しの加点・AIX のスタッフの言葉）は
//   引く段（RPC の並び）だけを測る＝下の RAG_QUALITY_SPECS の note に書いた。
import { safeSlice } from "../../app/lib/safe-slice";
import { inferTpoHint } from "../../app/lib/tpo-hint";
import { filterKnowledgeByState, knowledgeFetchCountFor } from "../../app/lib/brain-rag-state-filter";
import type { QualityDailyScope } from "./quality-daily-scope";
import type { AltUsageInput } from "../../app/lib/llm-usage-recorder";

export type RagName = "knowledge" | "reply_examples" | "aix_examples";
export type RagGoldKind = "reply" | "aix";
export type RagSpec = {
  name: RagName;
  label: string;
  rpc: "match_reply_knowledge" | "match_reply_examples" | "match_aix_reply_examples";
  /** 本番が使う上位の数（この中に正解が入れば当たり） */
  k: number;
  /** 本番の問いで引く数（RPC の match_count） */
  fetch: number;
  /** 正解を決めるために引く数（漏れの守りで外す分と、引いた行の正解への近さを読む分を多めに）。goldBy pool の時は本番の問いで引く深さ（本番の上位 fetch はその頭） */
  goldFetch: number;
  /**
   * 正解の決め方（2026-12-28 19時台 W1・統括役に知らせた変え方）:
   *   rpc＝竹内さんの文の埋め込みで同じ RPC を引いた1位（行の埋め込みが本文の側＝ナレッジ「本文・きっかけ例＋state」）。
   *   pool＝本番の問いで goldFetch 本まで引いた行の「送った文」を埋め込み、竹内さんの文に一番近い行（行の埋め込みがお客様の文の側＝手本
   *   「段階: [前返信]… [顧客]…」・backfill-embeddings は「段階: お客様の文」。竹内さんの文でそのまま引くと、お客様の文が返信に似た行を正解にしてしまう）
   */
  goldBy: "rpc" | "pool";
  /** 物差しの意味（人が読む・detail と出力に出す。pool は「上位50の中の並びの当たり」＝50の外は測らない・統括役 12/28 19時台） */
  measure: string;
  /** 本番の近さの線（線の下は本番が使わない）。null＝線なし */
  line: number | null;
  gold: RagGoldKind;
  /** 漏れの守り: conversation＝同じ会話の行を外す（行の会話は晩に表から読む）・none＝会話に結べない表 */
  leak: "conversation" | "none";
  /** 本番の呼び手（源の試験が読むファイル） */
  from: string;
  note: string;
};
export const RAG_QUALITY_SPECS: Readonly<Record<RagName, RagSpec>> = {
  knowledge: {
    name: "knowledge", label: "ナレッジ（ブレイン）", rpc: "match_reply_knowledge", k: 12, fetch: 30, goldFetch: 50, goldBy: "rpc", line: null, gold: "reply", leak: "conversation",
    measure: "表の全部の中で竹内さんの文に一番近い行が本番の上位12に入ったか",
    from: "app/lib/brain-core.ts",
    note: "ブレインの今回の発言の層（isFreshLayer・上位12・重要度8以上・boost_state＝TPO）。BRAIN_RAG_STATE_FILTER（段階で読む・コードの既定 all）が on の時は 30本→段階の違う行を落とす→上位12・off は 12本＝30本の頭。晩は 30本を1回引いて on と off の両方を数える（主は本番の段・もう一方は detail.extra）。全体分析の層（戦略の無い会話・上位30）は測らない。漏れの守りは行の source_example_id（作った元の手本）の会話で見る（元の分からない行は残す）",
  },
  reply_examples: {
    name: "reply_examples", label: "返信の手本（書き手）", rpc: "match_reply_examples", k: 8, fetch: 24, goldFetch: 50, goldBy: "pool", line: 0.5, gold: "reply", leak: "conversation",
    measure: "上位50の中の並びの当たり（本番の問いの上位50の中で送った文が竹内さんの文に一番近い行が本番の上位8に入ったか・50の外の良い行は測らない）",
    from: "app/api/generate-reply/route.ts",
    note: "書き手の手本（上位24→近さ 0.5 以上→上位8）。並べ直しの加点（星・角度・段階・方向の語・意図）と前提の除きは写さない＝引く段の並びで測る。上位24は上位50の頭（HNSW の緩い並びで数行ずれる事がある）",
  },
  aix_examples: {
    name: "aix_examples", label: "AIX の文の手本（AIX の文の作り）", rpc: "match_aix_reply_examples", k: 8, fetch: 15, goldFetch: 50, goldBy: "pool", line: 0.45, gold: "aix", leak: "conversation",
    measure: "上位50の中の並びの当たり（本番の問いの上位50の中で送った文が竹内さんの AIX の文に一番近い行が本番の上位8に入ったか・50の外の良い行は測らない）",
    from: "app/api/aix-template-generate/route.ts",
    note: "AIX の文の作りの手本（押したボタンで絞る・上位15→近さ 0.45 以上→上位8）。スタッフの言葉（【伝えたいこと】）は昔の番に残っていない＝無しの問いで測る",
  },
};
export const RAG_NAMES: ReadonlyArray<RagName> = ["knowledge", "reply_examples", "aix_examples"];
export const RAG_QUALITY_SCOPE: QualityDailyScope = "takeuchi";
/** quality_daily の metric。pool の RAG は名前でも「上位50の中」と分かる形（rag:reply_examples:top_in50）・rpc は rag:knowledge:top */
export const ragQualityMetricOf = (name: RagName) => {
  const sp = RAG_QUALITY_SPECS[name];
  return sp.goldBy === "pool" ? `rag:${name}:top_in${sp.goldFetch}` : `rag:${name}:top`;
};
/** detail の pool の印（pool=top50・rpc は null） */
export const ragPoolMarkOf = (name: RagName): string | null => (RAG_QUALITY_SPECS[name].goldBy === "pool" ? `top${RAG_QUALITY_SPECS[name].goldFetch}` : null);

// ─── 本番の問いの作りの写し（源の試験で食い違いを止める） ───────────────────────────────
export type RagMsg = { sender: string; text: string | null };

/** brain-core の unrepliedTurnForTpo: 新→旧の並びから、今回のお客様の未返信の連投（古い順に改行でつなぐ）。無ければ最後のお客様の文 */
export function customerTurnOfDesc(msgsDesc: ReadonlyArray<RagMsg>): string {
  const lastCustomerMsg = msgsDesc.find((m) => m.sender === "customer" && Boolean(m.text))?.text ?? "";
  const out: string[] = [];
  for (const m of msgsDesc) {
    if (m.sender === "staff") break;
    if (m.sender === "customer" && m.text) out.unshift(m.text);
  }
  return out.length ? out.join("\n") : lastCustomerMsg;
}
/** brain-core の lastStaffForRag（新→旧の並びで一番新しいスタッフの文） */
export const lastStaffTextOfDesc = (msgsDesc: ReadonlyArray<RagMsg>): string => msgsDesc.find((m) => m.sender === "staff" && Boolean(m.text))?.text ?? "";

/** brain-core の ragQueryInput（ナレッジの問い）。tpoHint は app/lib/tpo-hint.inferTpoHint の答え（晩の台本が同じ入力で呼ぶ） */
export function brainKnowledgeQueryOf(o: { tpoHint: string | null; convStatus: string | null; msgsDesc: ReadonlyArray<RagMsg> }): string {
  const lastStaffForRag = lastStaffTextOfDesc(o.msgsDesc);
  const unrepliedTurnForTpo = customerTurnOfDesc(o.msgsDesc);
  const recentCustomerMsgs = o.msgsDesc.filter((m) => m.sender === "customer" && m.text).slice(0, 3).map((m) => m.text).join(" ");
  return [
    o.tpoHint ? `[TPO:${o.tpoHint}]` : null,
    `${o.convStatus ?? ""}:`,
    lastStaffForRag ? `[前返信]${lastStaffForRag.slice(0, 150)}` : null,
    `[顧客]${(unrepliedTurnForTpo || recentCustomerMsgs).slice(0, 600)}`,
  ].filter(Boolean).join(" ").slice(0, 1500);
}

/** generate-reply の fetchExamples の searchQuery（返信の手本の問い）。lastStaff は追客の時だけ本番が渡す（お客様の番では undefined）。空＝本番は引かない */
export function writerExamplesQueryOf(o: { state: string; customerMessage: string | null; lastStaff?: string | null }): string | null {
  const lastStaffPart = o.lastStaff ? `[前返信]${safeSlice(o.lastStaff, 100)} ` : "";
  return (o.customerMessage || o.lastStaff)
    ? safeSlice(`${o.state}: ${lastStaffPart}${o.customerMessage ? `[顧客]${o.customerMessage}` : ""}`.trim(), 2000)
    : null;
}

/** aix-template-generate の docQuery（AIX の文の手本の問い）。msgsAsc は古い→新しい順。お客様の文が無い時の本番は AIX-META の長い問い（ragQuery）に
 *  戻るが、昔の番の AIX-META は作り直せない＝null（決められない番 no_query） */
export function aixExamplesQueryOf(o: { state: string; msgsAsc: ReadonlyArray<RagMsg>; kwPrefix?: string }): string | null {
  const recentCustomerMsgs = o.msgsAsc
    .filter((m) => m.sender === "customer" && m.text && m.text !== "[画像]" && m.text !== "[動画]")
    .slice(-3)
    .map((m) => m.text)
    .join(" ");
  return recentCustomerMsgs.trim() ? `${o.kwPrefix ?? ""}${o.state}: [顧客]${recentCustomerMsgs.slice(0, 600)}`.slice(0, 2000) : null;
}

/** 正解の文（竹内さんの送った文）。空・画像やスタンプだけ・短すぎる（既定 8字未満）は null＝決められない番 no_gold */
export function ragGoldTextOf(text: string | null | undefined, minLen = 8): string | null {
  const t = String(text ?? "").replace(/\s+/g, " ").trim();
  if (!t || /^\[(画像|スタンプ|動画|ファイル|位置情報)\]$/.test(t)) return null;
  return t.length >= minLen ? t : null;
}

// ─── 1番の採点（㋑ 決められない番を外れに入れない） ─────────────────────────────────
/** sim＝並べる近さ（本番の行は本番の問いへの近さ・正解の候補は竹内さんの文への近さ）。lineSim＝線を当てる近さ（省く＝sim・pool の正解の候補は本番の問いへの近さ） */
export type RagRow = { id: string; sim: number; conv?: string | null; lineSim?: number; /** 行を作った時刻（その時にあった行だけで数える時） */ atMs?: number | null };
export type RagUndecided = "no_gold" | "no_query" | "no_candidate" | "below_line" | "rpc_error";
export const RAG_UNDECIDED_JA: Readonly<Record<RagUndecided, string>> = {
  no_gold: "正解の文が無い", no_query: "問いが空（本番は引かない）", no_candidate: "漏れの守りの後に正解の候補が0", below_line: "線を超える候補が無い", rpc_error: "RPC の失敗",
};
export type RagTurnScore =
  | { state: "decided"; hit: boolean; hit1: boolean; rank: number | null; oracleSim: number; bestSim: number | null; censoredAt: number | null }
  | { state: "undecided"; why: RagUndecided };

export const ragUndecided = (why: RagUndecided): RagTurnScore => ({ state: "undecided", why });

/** 漏れの守り: 同じ会話の行を外す（会話の分からない行は残す） */
export function ragLeakFree<T extends { conv?: string | null }>(rows: ReadonlyArray<T>, convId: string): T[] {
  return rows.filter((r) => !(r.conv && r.conv === convId));
}

/** 1番の採点。prod＝本番の問いで引いた行（本番の並び）・gold＝正解の候補（rpc は竹内さんの文で引いた行・pool は ragPoolGoldOf の行）。
 *  どちらも null＝RPC の失敗。線は行の lineSim（無ければ sim）に当てる＝pool の候補は本番の問いへの近さで線を見る（線の下しか無い番は below_line） */
export function ragTurnScoreOf(o: { prod: ReadonlyArray<RagRow> | null; gold: ReadonlyArray<RagRow> | null; convId: string; k: number; line: number | null; leak: RagSpec["leak"] }): RagTurnScore {
  if (o.gold === null || o.prod === null) return ragUndecided("rpc_error");
  const guard = <T extends RagRow>(rows: ReadonlyArray<T>): T[] => (o.leak === "conversation" ? ragLeakFree(rows, o.convId) : [...rows]);
  const above = (r: RagRow) => { const v = r.lineSim ?? r.sim; return o.line === null || (Number.isFinite(v) && v >= o.line); };
  const g1 = guard(o.gold).filter((r) => Number.isFinite(r.sim));
  if (!g1.length) return ragUndecided("no_candidate");
  const g2 = g1.filter(above).sort((a, b) => b.sim - a.sim);
  if (!g2.length) return ragUndecided("below_line");
  const oracle = g2[0];
  const p2 = guard(o.prod).filter(above);
  const idx = p2.findIndex((r) => r.id === oracle.id);
  const rank = idx >= 0 ? idx + 1 : null;
  const goldSim = new Map(g1.map((r) => [r.id, r.sim] as const));
  let bestSim: number | null = null;
  for (const r of p2.slice(0, o.k)) { const s = goldSim.get(r.id); if (s !== undefined && (bestSim === null || s > bestSim)) bestSim = s; }
  const censoredAt = bestSim === null ? Math.min(...g1.map((r) => r.sim)) : null;
  return { state: "decided", hit: rank !== null && rank <= o.k, hit1: rank === 1, rank, oracleSim: oracle.sim, bestSim, censoredAt };
}

// ─── pool の正解の候補・晩の台本の入力の作り（純） ───────────────────────────────────
/** pool の正解の候補: 本番の問いで goldFetch 本まで引いた行（sim＝本番の問いへの近さ）に、行の送った文と竹内さんの文の近さ gold を付けた物 →
 *  並べる近さは gold・線は本番の問いへの近さ（lineSim）。gold の無い行（埋め込みが取れなかった行）は外す（数は呼び手が数える） */
export function ragPoolGoldOf(pool: ReadonlyArray<RagRow & { gold: number | null }>): RagRow[] {
  const out: RagRow[] = [];
  for (const r of pool) if (r.gold !== null && Number.isFinite(r.gold)) out.push({ id: r.id, sim: r.gold, conv: r.conv ?? null, lineSim: r.sim, atMs: r.atMs ?? null });
  return out;
}
/** 内積（OpenAI の埋め込みは長さ1＝コサインと同じ） */
export function ragDot(a: ArrayLike<number>, b: ArrayLike<number>): number {
  const n = Math.min(a.length, b.length);
  let s = 0;
  for (let i = 0; i < n; i++) s += a[i] * b[i];
  return s;
}

/** 書き手の今回のお客様の文（generate-draft-bg-async の targetMessage の写し）: 一番新しいスタッフの通より後のお客様の通（画像・動画を除く・最後の10通）を
 *  古い順に sep（本番は reply-context の MSG_SEP）でつなぐ。空＝本番は作らない（問いが空） */
export function writerCustomerMessageOfDesc(msgsDesc: ReadonlyArray<RagMsg>, sep: string): string {
  const after: RagMsg[] = [];
  for (const m of msgsDesc) { if (m.sender === "staff") break; after.unshift(m); }
  return after.filter((m) => m.sender === "customer" && m.text && m.text !== "[画像]" && m.text !== "[動画]").slice(-10).map((m) => m.text).join(sep);
}

/** generate-reply の resolveState の写し（ALLOWED_STATES・STATE_ALIAS・RAG_PHASE・SEARCH_ALIAS_REVERSE。源の試験で止める） */
export const WRITER_ALLOWED_STATES: ReadonlyArray<string> = ["first_reply", "hearing", "proposing", "viewing", "applying", "closed_won", "closed_lost"];
export const WRITER_STATE_ALIAS: Readonly<Record<string, string>> = {
  condition_hearing: "hearing", property_search: "hearing", searching: "hearing",
  property_recommendation: "proposing", estimate_request: "proposing", availability_check: "proposing",
  initial: "first_reply", new: "first_reply", new_inquiry: "first_reply",
  application: "applying", screening: "applying", contract: "applying",
  lost: "closed_lost", cancelled: "closed_lost", closed: "closed_lost",
};
export const WRITER_RAG_PHASE: Readonly<Record<string, string>> = { viewing: "proposing", closed_lost: "proposing" };
/** 書き手の手本の段階（resolveState の searchState）。aliases は line-reply-prompts の STATE_SEARCH_ALIASES（呼び手が渡す）。
 *  分からない段階は本番の守りと同じ（スタッフの文があれば proposing・無ければ first_reply）＝known false。
 *  写さない所: hearing で条件が揃う時の proposing・ブレインの checkpoint_stage の前倒し（fresh の時だけ）・内覧の古い値の畳み（searchState は同じ proposing） */
export function writerSearchStateOf(raw: string | null | undefined, hasStaffMsg: boolean, aliases: Readonly<Record<string, ReadonlyArray<string>>>): { state: string; known: boolean } {
  const allowed = new Set(WRITER_ALLOWED_STATES);
  const reverse: Record<string, string> = {};
  for (const [parent, kids] of Object.entries(aliases)) for (const k of kids) { if (allowed.has(k) || reverse[k]) continue; reverse[k] = parent; }
  const k = (raw ?? "").trim();
  const aliased = (Object.prototype.hasOwnProperty.call(WRITER_STATE_ALIAS, k) ? WRITER_STATE_ALIAS[k] : undefined) ?? reverse[k] ?? k;
  const known = !!k && allowed.has(aliased);
  const phase = known ? aliased : hasStaffMsg ? "proposing" : "first_reply";
  return { state: WRITER_RAG_PHASE[phase] ?? phase, known };
}

/** 会話の1通（晩にメモリの中だけで持つ・古い→新しいに並べて渡す） */
export type RagConvMsg = { id: string; sender: string; text: string | null; atMs: number; aix: boolean };
export type RagTurnInputs = {
  sendAtMs: number; msgsDesc: RagMsg[]; msgsAsc: RagMsg[]; replyGold: string | null; aixGold: string | null;
  /** 送信より前にスタッフの文が1通でもある（resolveState の hasStaffMsg） */ hasStaffBefore: boolean;
  /** 送信の直前の通がスタッフ（書き手の追客＝前の返信を問いに入れる） */ isFollowUp: boolean;
};
/** 番の入力: 竹内さんの最初の送信（srcId）の前の通は window 通まで（新しい物から）・送信の束は次のお客様の通の手前まで（burstMs まで）。
 *  正解の文: 返信＝AIX でない最初の送信の文・AIX＝AIX の最初の送信の文（act_kind が reply なら AIX は見ない・aix なら返信は見ない・null は両方）。
 *  送信の通が会話に無い時は null */
export function ragTurnInputsOf(o: { msgs: ReadonlyArray<RagConvMsg>; srcId: string; actKind: string | null; window?: number; burstMs?: number }): RagTurnInputs | null {
  const i = o.msgs.findIndex((m) => m.id === o.srcId);
  if (i < 0) return null;
  const win = o.window ?? 30, burst = o.burstMs ?? 3 * 3_600_000;
  const src = o.msgs[i];
  const before = o.msgs.slice(Math.max(0, i - win), i);
  const msgsAsc: RagMsg[] = before.map((m) => ({ sender: m.sender, text: m.text }));
  const sends: RagConvMsg[] = [];
  for (let j = i; j < o.msgs.length; j++) {
    const m = o.msgs[j];
    if (m.sender === "customer" || m.atMs - src.atMs > burst) break;
    if (m.sender === "staff") sends.push(m);
  }
  const wantReply = o.actKind === null || o.actKind === "reply" || o.actKind === "both";
  const wantAix = o.actKind === null || o.actKind === "aix" || o.actKind === "both";
  const pick = (aix: boolean): string | null => { for (const m of sends) if (m.aix === aix) { const g = ragGoldTextOf(m.text); if (g) return g; } return null; };
  return {
    sendAtMs: src.atMs, msgsDesc: [...msgsAsc].reverse(), msgsAsc,
    replyGold: wantReply ? pick(false) : null, aixGold: wantAix ? pick(true) : null,
    hasStaffBefore: o.msgs.slice(0, i).some((m) => m.sender === "staff" && Boolean(m.text)),
    isFollowUp: before.length > 0 && before[before.length - 1].sender === "staff",
  };
}

/** 判断の記録の1行（brain_decision_logs の digest のうち tpo に要る欄だけ） */
export type RagDecision = { id: string; atMs: number; intent: string | null; emo: string | null };
/** 前回の AIX-META の代わり: anchor より前に作られた一番新しい判断（self は除く）。ds は古い→新しい */
export function ragPrevDecisionOf(ds: ReadonlyArray<RagDecision>, anchorMs: number, selfId: string | null): RagDecision | null {
  let best: RagDecision | null = null;
  for (const d of ds) { if (!(d.atMs < anchorMs)) break; if (d.id !== selfId) best = d; }
  return best;
}
/** ナレッジの TPO（brain-core の inferTpoHint と同じ入力）。前回の一手（meta.action）は判断の記録に無い＝null で読み、
 *  一手で答えが変わりうる番（決まりの最後の手段まで来た番）を actionMatters に数える */
export function ragTpoOf(o: { msgsDesc: ReadonlyArray<RagMsg>; convStatus: string | null; prev: RagDecision | null }): { hint: string | null; actionMatters: boolean } {
  const base = {
    customerTurn: customerTurnOfDesc(o.msgsDesc), lastStaffMsg: lastStaffTextOfDesc(o.msgsDesc) || null, convStatus: o.convStatus,
    prevIntent: o.prev?.intent ?? null, prevEmotion: o.prev?.emo ?? null,
  };
  const hint = inferTpoHint({ ...base, prevAction: null });
  return { hint, actionMatters: inferTpoHint({ ...base, prevAction: "application_push" }) !== hint };
}

/** その時にあった行だけ（行を作った時刻が送信より後の行を外す・時刻の分からない行は残す）。今の表で数える主の数と並べて、後から増えた行の効きを見る */
export function ragAtTimeOf<T extends RagRow>(rows: ReadonlyArray<T>, sendAtMs: number): T[] {
  return rows.filter((r) => r.atMs === undefined || r.atMs === null || !Number.isFinite(r.atMs) || r.atMs <= sendAtMs);
}
/** 本番の写しの当たり（見張りの番だけ）: 写しの上位 k の id の頭8字と、本番が材料に入れたナレッジの id（line_watch_turns.materials.brain.knIds・頭8字）の重なり。
 *  記録が無い番は null */
export function ragMirrorOverlapOf(mirrorIds: ReadonlyArray<string>, usedIds: ReadonlyArray<string> | null | undefined, k: number): { used: number; overlap: number } | null {
  const used = [...new Set((usedIds ?? []).map((x) => String(x).slice(0, 8)).filter(Boolean))];
  if (!used.length) return null;
  const top = new Set(mirrorIds.slice(0, k).map((x) => x.slice(0, 8)));
  return { used: used.length, overlap: used.filter((x) => top.has(x)).length };
}
/** 見張りの番の材料から、本番がその番でナレッジをどう引いたかを読む（2026-12-28 夜 W1・統括役「重なりが低い時は env で切られていないか」の手前の切り分け）。
 *  brain-core: 層（brain:blocks の layer）fresh は 12本（段階の絞り on は 30本を引いて落としてから12・引く数のスイッチ BRAIN_RAG_KNOWLEDGE_FETCH60 も on の番は 60本から12）・combined は 30本（on は 60本を引いて30）。
 *  n は RPC が返した行の数（brain:rag の knowledge.n・絞りの前）。層が無い古い行は n が 12 なら fresh・60 なら combined と読み、30 は分けられない＝null。
 *  mirrorable＝写しの引く数（fetch）で本番の引いた数を覆える（combined の on は 60本＝写せない）。読めない時は null */
export type RagWatchKn = { layer: "fresh" | "combined"; filterOn: boolean; keep: number; mirrorable: boolean };
export function ragWatchKnOf(layer: string | null | undefined, n: number | null | undefined, fetch: number): RagWatchKn | null {
  if (typeof n !== "number" || !Number.isFinite(n)) return null;
  const ly = layer === "fresh" || layer === "combined" ? layer : null;
  if (ly === "fresh" || (ly === null && n === 12)) {
    if (n === 12) return { layer: "fresh", filterOn: false, keep: 12, mirrorable: 12 <= fetch };
    if (n === 30) return { layer: "fresh", filterOn: true, keep: 12, mirrorable: 30 <= fetch };
    // 2026-12-31 7時台 W1（台帳 #2092 ②）: 引く数のスイッチ on の番（60本から落として12）。off の間の本番の今の発言の層は 60本を引かない＝前の読みと同じ（試験で前の読みと全部の組を比べる）
    if (n === 60) return { layer: "fresh", filterOn: true, keep: 12, mirrorable: 60 <= fetch };
    return null;
  }
  if (ly === "combined" || (ly === null && n === 60)) {
    if (n === 30) return { layer: "combined", filterOn: false, keep: 30, mirrorable: 30 <= fetch };
    if (n === 60) return { layer: "combined", filterOn: true, keep: 30, mirrorable: 60 <= fetch };
    return null;
  }
  return null;
}
/** 見張りで読んだ本番の引き方の組の名（出力と detail の鍵） */
export const ragWatchBucketOf = (w: RagWatchKn | null): string => (w ? `${w.layer}-${w.filterOn ? "on" : "off"}` : "unknown");
/** 晩の数えの写しの引く数（2026-12-31 7時台 W1・台帳 #2092 ②）: 写しの引く数 fetch（30）と、本番の今の発言の層の数（表 knowledgeFetchCountFor）の大きい方。
 *  引く数のスイッチ off の間は 30 のまま（今の発言の層は絞り off 12・on 30＝今と同じ）・on の会話の絞り on の番だけ 60（本番と同じ頭60本から絞る） */
export const ragKnowledgeMirrorFetchOf = (fetch: number, filterOn: boolean, fetch60On: boolean): number => Math.max(fetch, knowledgeFetchCountFor(true, filterOn, fetch60On));
/** 見張りの番の写しの行は、本番がその番で引いた数（見張りの RPC の行数 n）まで: その時にあった行だけにした後で頭 n 本（n が無い・行が n 本以下はそのまま）。
 *  off の間は写しの行が 30本以下＝n が 30 の番は同じ並び・n が 12 の番は絞り off で頭12本しか見ない＝重なりは今と同じ（試験で止める） */
export const ragWatchRowsOf = <T>(rows: ReadonlyArray<T>, n: number | null | undefined): T[] =>
  (typeof n === "number" && Number.isFinite(n) && n >= 0 && rows.length > n ? rows.slice(0, n) : rows.slice());
/** 引く数のスイッチの出どころの訳（audit の段階の絞りの訳と同じ順: 表の行 → 本番のスイッチの記録 → コードの既定 off・値は段の語だけ） */
export function ragFetch60SrcOf(tableStages: ReadonlyArray<string>, prodStage: string | undefined, prodValue: string | undefined): string {
  if (tableStages.length) return `表の段 ${tableStages.join("・")}`;
  if (prodStage) return `本番の BRAIN_RAG_KNOWLEDGE_FETCH60_STAGE=${prodStage}`;
  if (prodValue) return `本番の BRAIN_RAG_KNOWLEDGE_FETCH60=${prodValue}`;
  return "コードの既定 off";
}
/** 晩の記録の detail.extra.state_filter（鍵と字は 12/31 の晩の記録と同じ・並びは前のコードの順）。引く数 60 の番が 1番以上の晩だけ最後に fetch60 を足す＝off の間は1字も同じ */
export function ragStateFilterDetailOf(o: {
  src: string; onTurns: number; offTurns: number; oracleFiltered: number; flipped: unknown; drops: unknown; fetch60: { turns: number; src: string };
}): Record<string, unknown> {
  return {
    src: o.src, on_turns: o.onTurns, off_turns: o.offTurns, oracle_filtered: o.oracleFiltered, flipped: o.flipped, drops: o.drops,
    ...(o.fetch60.turns > 0 ? { fetch60: { turns: o.fetch60.turns, src: o.fetch60.src } } : {}),
  };
}
/** 引く数 60 の番の1行（0番の晩は出さない＝off の間は出力が同じ） */
export const ragFetch60LineOf = (turns: number, src: string): string | null =>
  (turns > 0 ? `  ナレッジの引く数 60（BRAIN_RAG_KNOWLEDGE_FETCH60・${src}）: 段階の絞り on の番のうち ${turns}番（写しも頭60本から絞る・見張りの番は本番がその番で引いた数まで）` : null);

/** 段階の絞りで落ちた正解の1位（id・竹内さんの文への近さ・行の段） */
export type RagKnDropped = { id: string; sim: number; state: string | null };
/** ナレッジの本番の並びと正解の候補（BRAIN_RAG_STATE_FILTER）: on＝引いた行から段階の違う行を落とす（brain-core と同じ filterKnowledgeByState）・
 *  正解の候補も本番が出せる行だけ（落ちた行は正解にしない＝竹内さんの文に一番近い行が落ちた番を oracleFiltered に数える）。off＝引いた並びのまま。
 *  convId を渡すと、落ちたかを見る正解の1位を漏れの守りの後の行から選ぶ（同じ会話の行が1位の番は、守りで外れる行なので「絞りで落ちた」に数えない・12/29 W1）。
 *  dropped＝絞りで落ちた正解の1位（落ちていない時は null） */
export function ragKnowledgeListsOf(o: {
  prodRows: ReadonlyArray<RagRow & { conversation_state?: string | null }>; goldRows: ReadonlyArray<RagRow & { conversation_state?: string | null }>; convStatus: string | null; filterOn: boolean;
  convId?: string | null;
}): { prod: RagRow[]; gold: RagRow[]; oracleFiltered: boolean; dropped: RagKnDropped | null } {
  const strip = (rows: ReadonlyArray<RagRow>): RagRow[] => rows.map((r) => ({ id: r.id, sim: r.sim, conv: r.conv ?? null, atMs: r.atMs ?? null }));
  if (!o.filterOn) return { prod: strip(o.prodRows), gold: strip(o.goldRows), oracleFiltered: false, dropped: null };
  const prod = filterKnowledgeByState(o.prodRows, o.convStatus, o.prodRows.length);
  const gold = filterKnowledgeByState(o.goldRows, o.convStatus, o.goldRows.length);
  const pool = o.convId ? ragLeakFree(o.goldRows, o.convId) : o.goldRows;
  const top = pool.filter((r) => Number.isFinite(r.sim)).slice().sort((a, b) => b.sim - a.sim)[0];
  const filtered = !!top && !gold.some((r) => r.id === top.id);
  return { prod: strip(prod), gold: strip(gold), oracleFiltered: filtered, dropped: filtered && top ? { id: top.id, sim: top.sim, state: top.conversation_state ?? null } : null };
}

// ─── 段階の絞りで落ちた正解の分け（2026-12-29 W1・統括役 12/29 9時台「どの段の絞りで落ちたかを段ごとの数で／落ちた番のうち、竹内さんの次の一手に効くナレッジだった数も」）───
//   柱2 の直しの候補を選ぶための分け（読むだけ・quality_daily の value は変えない）。私の読み（効くの意味）:
//     reach＝絞りが無ければ本番の上位 k に入っていた（漏れの守りの後の本番の並び）＝問いでは届いていて、絞りだけが止めた
//     moved＝竹内さんの一手の後（送信より後の最初のお客様の番の見張りの conv_status）に、会話が落ちた行の段へ進んだ＝次の一手の段の知識だった
//     close＝竹内さんの文への近さが RAG_DROP_CLOSE_LINE 以上（本番が材料に入れる近さの線と同じ数）
//   直しの候補＝reach かつ（moved が「その行の段へ」か close）。今の段は近い番の表の stage（＝見張りの conv_status・源の試験で止める）か、無い番は本番の守りで読んだ段（known=false）。
export const RAG_DROP_CLOSE_LINE = 0.55;
export type RagDropMoved = "その行の段へ" | "そのまま" | "別の段へ" | "分からない";
export type RagFilterDrop = { now: string; known: boolean; row: string; reach: boolean; moved: RagDropMoved; close: boolean; sim: number; move: string };
/** 送信より後の最初のお客様の番の段（見張りの行は customer_turn_at の昇順）。後の番が無い＝undefined・段が空＝null */
export function ragNextStatusOf(watch: ReadonlyArray<{ atMs: number; status: string | null }>, sendAtMs: number): string | null | undefined {
  const nx = watch.find((w) => w.atMs > sendAtMs);
  return nx ? (nx.status ?? "").trim() || null : undefined;
}
/** 1番の分け（落ちた正解の1位ごと） */
export function ragFilterDropOf(o: {
  now: string | null; known: boolean; dropped: RagKnDropped; prodUnfiltered: ReadonlyArray<{ id: string; conv?: string | null }>; convId: string; k: number;
  nextStatus: string | null | undefined; actKind: string | null; aixType: string | null;
}): RagFilterDrop {
  const now = (o.now ?? "").trim() || "（段なし）";
  const row = (o.dropped.state ?? "").trim() || "（段なし）";
  const idx = ragLeakFree(o.prodUnfiltered, o.convId).findIndex((r) => r.id === o.dropped.id);
  const next = (o.nextStatus ?? "").trim();
  const moved: RagDropMoved = !next ? "分からない" : next === row ? "その行の段へ" : next === now ? "そのまま" : "別の段へ";
  const move = o.actKind === "aix" || o.actKind === "both" ? `AIX:${(o.aixType ?? "").trim() || "?"}` : "返信";
  return { now, known: o.known, row, reach: idx >= 0 && idx < o.k, moved, close: Number.isFinite(o.dropped.sim) && o.dropped.sim >= RAG_DROP_CLOSE_LINE, sim: o.dropped.sim, move };
}
export type RagFilterDropSplit = {
  n: number; known: number; assumed: number; byPair: Record<string, number>; reach: number; moved: Record<RagDropMoved, number>;
  close: number; simP50: number | null; byMove: Record<string, number>; fixable: number; fixByPair: Record<string, number>;
};
export function ragFilterDropSplitOf(drops: ReadonlyArray<RagFilterDrop>): RagFilterDropSplit {
  const s: RagFilterDropSplit = { n: 0, known: 0, assumed: 0, byPair: {}, reach: 0, moved: { "その行の段へ": 0, "そのまま": 0, "別の段へ": 0, "分からない": 0 }, close: 0, simP50: null, byMove: {}, fixable: 0, fixByPair: {} };
  const inc = (o: Record<string, number>, k: string) => { o[k] = (o[k] ?? 0) + 1; };
  for (const d of drops) {
    s.n++;
    if (d.known) s.known++; else s.assumed++;
    const pair = `${d.now}→${d.row}`;
    inc(s.byPair, pair);
    if (d.reach) s.reach++;
    s.moved[d.moved]++;
    if (d.close) s.close++;
    inc(s.byMove, d.move);
    if (d.reach && (d.moved === "その行の段へ" || d.close)) { s.fixable++; inc(s.fixByPair, pair); }
  }
  s.simP50 = ragMedian(drops.map((d) => d.sim));
  return s;
}
/** 出力の行（組は多い順・top 組まで・残りは「ほか」） */
export function ragFilterDropLines(s: RagFilterDropSplit, k: number, top = 8): string[] {
  if (!s.n) return ["  正解が絞りで落ちた番の分け: なし"];
  const fmt = (o: Record<string, number>) => {
    const e = Object.entries(o).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    return e.slice(0, top).map(([x, v]) => `${x} ${v}`).join("・") + (e.length > top ? `・ほか ${e.length - top}組 ${e.slice(top).reduce((t, [, v]) => t + v, 0)}` : "");
  };
  return [
    `  正解が絞りで落ちた番 ${s.n}（今の段が表にある ${s.known}・本番の守りで読んだ ${s.assumed}）の段ごと（今の段→落ちた行の段）: ${fmt(s.byPair)}`,
    `    効き: 絞りが無ければ本番の上位${k}に入った ${s.reach}／一手の後 その行の段へ ${s.moved["その行の段へ"]}・そのまま ${s.moved["そのまま"]}・別の段へ ${s.moved["別の段へ"]}・分からない ${s.moved["分からない"]}／竹内さんの文への近さ ${RAG_DROP_CLOSE_LINE} 以上 ${s.close}（中央 ${s.simP50 ?? "-"}）`,
    `    竹内さんの一手: ${fmt(s.byMove)}／直しの候補（上位${k}に入り、その行の段へ進んだか近さが線以上）${s.fixable}${s.fixable ? `: ${fmt(s.fixByPair)}` : ""}`,
  ];
}

// ─── まとめ（㋐ 同じ期間の中で比べる・組ごとの日付の幅） ─────────────────────────────
export type RagItem = { at: string; meta: boolean; score: RagTurnScore };
export type RagAgg = {
  turns: number; decided: number; hit: number; hit1: number; inList: number; rankP50: number | null; gapP50: number | null; censored: number;
  undecided: number; undecidedBy: Partial<Record<RagUndecided, number>>; from: string | null; to: string | null;
};
const jstDay = (at: string): string | null => { const ms = Date.parse(at); return Number.isFinite(ms) ? new Date(ms + 9 * 3_600_000).toISOString().slice(0, 10) : null; };
export function ragMedian(xs: ReadonlyArray<number>): number | null {
  const a = xs.filter((x) => Number.isFinite(x)).slice().sort((x, y) => x - y);
  if (!a.length) return null;
  const h = Math.floor(a.length / 2);
  return Math.round((a.length % 2 ? a[h] : (a[h - 1] + a[h]) / 2) * 1000) / 1000;
}
export function ragAggOf(items: ReadonlyArray<Pick<RagItem, "at" | "score">>): RagAgg {
  const r: RagAgg = { turns: 0, decided: 0, hit: 0, hit1: 0, inList: 0, rankP50: null, gapP50: null, censored: 0, undecided: 0, undecidedBy: {}, from: null, to: null };
  const ranks: number[] = [], gaps: number[] = [];
  for (const it of items) {
    r.turns++;
    const d = jstDay(it.at);
    if (d) { if (!r.from || d < r.from) r.from = d; if (!r.to || d > r.to) r.to = d; }
    const s = it.score;
    if (s.state === "undecided") { r.undecided++; r.undecidedBy[s.why] = (r.undecidedBy[s.why] ?? 0) + 1; continue; }
    r.decided++;
    if (s.hit) r.hit++;
    if (s.hit1) r.hit1++;
    if (s.rank !== null) { r.inList++; ranks.push(s.rank); }
    if (s.bestSim !== null) gaps.push(Math.max(0, s.oracleSim - s.bestSim)); else r.censored++;
  }
  r.rankP50 = ragMedian(ranks);
  r.gapP50 = ragMedian(gaps);
  return r;
}
/** 当たりの割合（決められた番が分母・0番は null） */
export const ragRateOf = (a: Pick<RagAgg, "decided" | "hit">): number | null => (a.decided ? a.hit / a.decided : null);

export type RagMetaSplit = { on: RagAgg; off: RagAgg; window: { from: string; to: string } | null; onIn: RagAgg; offIn: RagAgg };
/** AIX-META あり／なし（㋐）: 組ごとの全部と、2つの組の時刻の重なる期間の中だけの比べ。重ならなければ window は null・中の組は空 */
export function ragMetaSplitOf(items: ReadonlyArray<RagItem>): RagMetaSplit {
  const on = items.filter((i) => i.meta), off = items.filter((i) => !i.meta);
  const span = (xs: ReadonlyArray<RagItem>) => { const ms = xs.map((x) => Date.parse(x.at)).filter((x) => Number.isFinite(x)); return ms.length ? { a: Math.min(...ms), b: Math.max(...ms) } : null; };
  const so = span(on), sf = span(off);
  const a = so && sf ? Math.max(so.a, sf.a) : null, b = so && sf ? Math.min(so.b, sf.b) : null;
  const inWin = (x: RagItem) => a !== null && b !== null && Date.parse(x.at) >= a && Date.parse(x.at) <= b;
  const window = a !== null && b !== null && a <= b ? { from: jstDay(new Date(a).toISOString())!, to: jstDay(new Date(b).toISOString())! } : null;
  return { on: ragAggOf(on), off: ragAggOf(off), window, onIn: ragAggOf(window ? on.filter(inWin) : []), offIn: ragAggOf(window ? off.filter(inWin) : []) };
}

// ─── quality_daily の行・台帳の行の案・1時間の数 ────────────────────────────────────
export type RagQualityRow = { day: string; metric: string; scope: QualityDailyScope; value: number; n: number; detail: Record<string, unknown>; source: string };
const compact = (a: RagAgg) => ({ turns: a.turns, decided: a.decided, hit: a.hit, rate: ragRateOf(a), undecided: a.undecided, from: a.from, to: a.to });
/** RAG ごとに1行（決められた番が0の RAG は行を作らない） */
export function ragQualityRowsOf(day: string, per: ReadonlyArray<{ name: RagName; all: RagAgg; split: RagMetaSplit; extra?: Record<string, unknown> }>, source = "audit-rag-quality"): RagQualityRow[] {
  const out: RagQualityRow[] = [];
  for (const p of per) {
    const rate = ragRateOf(p.all);
    if (rate === null) continue;
    const sp = RAG_QUALITY_SPECS[p.name];
    out.push({
      day, metric: ragQualityMetricOf(p.name), scope: RAG_QUALITY_SCOPE, value: Math.round(rate * 1000) / 1000, n: p.all.decided, source,
      detail: {
        k: sp.k, line: sp.line, rpc: sp.rpc, goldBy: sp.goldBy, pool: ragPoolMarkOf(p.name), measure: sp.measure, turns: p.all.turns, decided: p.all.decided, hit: p.all.hit, hit1: p.all.hit1, inList: p.all.inList,
        rankP50: p.all.rankP50, gapP50: p.all.gapP50, censored: p.all.censored, undecided: p.all.undecided, undecidedBy: p.all.undecidedBy,
        from: p.all.from, to: p.all.to,
        meta: { on: compact(p.split.on), off: compact(p.split.off), window: p.split.window, on_in: compact(p.split.onIn), off_in: compact(p.split.offIn) },
        ...(p.extra ? { extra: p.extra } : {}),
      },
    });
  }
  return out;
}
/** 線を下回った RAG の台帳の行の案（作るのは統括役）。prev＝前の日の value（metric ごと） */
export function ragFallLinesOf(rows: ReadonlyArray<Pick<RagQualityRow, "metric" | "value" | "n">>, prev: ReadonlyMap<string, number> = new Map(), o: { minRate?: number; dropPt?: number; minN?: number } = {}): string[] {
  const minRate = o.minRate ?? 0.5, dropPt = o.dropPt ?? 0.1, minN = o.minN ?? 30;
  const out: string[] = [];
  for (const r of rows) {
    if (r.n < minN) continue;
    const pc = (x: number) => `${Math.round(x * 100)}%`;
    if (r.value < minRate) out.push(`台帳の行の案: ${r.metric} が線の下（${pc(r.value)} < ${pc(minRate)}・決められた番 ${r.n}）`);
    const p = prev.get(r.metric);
    if (p !== undefined && p - r.value >= dropPt) out.push(`台帳の行の案: ${r.metric} が前の日より ${Math.round((p - r.value) * 100)}点下がった（${pc(p)} → ${pc(r.value)}）`);
  }
  return out;
}
/** 1時間あたりの DB の回数（㋒・db-throttle の stats().byHour の形＝JST "YYYY-MM-DDTHH" → 本数）。線は db-reads-night の DB_READS_HOUR_LINE */
export function ragCallsHourOf(byHour: Readonly<Record<string, number>>, line: number): { maxHour: string | null; maxN: number; over: boolean; lines: string[] } {
  const hs = Object.entries(byHour).filter(([, n]) => Number.isFinite(n)).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  let maxHour: string | null = null, maxN = 0;
  for (const [h, n] of hs) if (n > maxN) { maxN = n; maxHour = h; }
  return { maxHour, maxN, over: maxN > line, lines: hs.map(([h, n]) => `  ${h.replace("T", " ")}時台 ${n}本${n > line ? `（線 ${line} を超えた）` : ""}`) };
}

/** 1つの RAG の出力の1行（人が読む形・本文なし） */
export function ragAggLine(name: RagName, all: RagAgg, split: RagMetaSplit): string[] {
  const sp = RAG_QUALITY_SPECS[name];
  const pc = (a: Pick<RagAgg, "decided" | "hit">) => { const r = ragRateOf(a); return r === null ? "-" : `${Math.round(r * 100)}%`; };
  const und = Object.entries(all.undecidedBy).map(([k, v]) => `${RAG_UNDECIDED_JA[k as RagUndecided] ?? k} ${v}`).join("・") || "なし";
  const g = (a: RagAgg) => `${a.hit}/${a.decided}（${pc(a)}・${a.from ?? "-"}〜${a.to ?? "-"}・決められない ${a.undecided}）`;
  return [
    `■ ${sp.label}（${sp.rpc}・上位 ${sp.k}${sp.line === null ? "" : `・線 ${sp.line}`}）: 番 ${all.turns}・決められた ${all.decided}・上位 ${sp.k} に正解 ${all.hit}（${pc(all)}）・1位 ${all.hit1}・引いた中にある ${all.inList}（順位の中央 ${all.rankP50 ?? "-"}）・近さの差の中央 ${all.gapP50 ?? "-"}（読めない ${all.censored}）・期間 ${all.from ?? "-"}〜${all.to ?? "-"}`,
    `  物差し: ${sp.measure}`,
    `  決められない ${all.undecided}: ${und}`,
    `  AIX-META あり ${g(split.on)}／なし ${g(split.off)}`,
    split.window ? `  同じ期間（${split.window.from}〜${split.window.to}）の中: あり ${g(split.onIn)}／なし ${g(split.offIn)}` : "  同じ期間: あり／なしの時期が重ならない（比べない）",
  ];
}

// ─── 外れの3つの分け・文書の側の欄の型・返信の一致との比べ（2026-12-30 W1・統括役 12/30 0時台）───────────────────────
//   統括役「RAG が正解の材料を引けた番と引けなかった番で、竹内さんとの返信の一致がどれだけ違うか（一致は reply_match_28d の出所 watch_turns と同じ番）・
//   引けた番の割合・場面ごとの同じ比べ（n が少ない場面はまとめて）」「外れの3つの分け（引けていない／段階の絞りで落ちた／引いたが線より下の順位）と、
//   文書の側に同じ形の欄が無い型の数」（竹内さんの 12/30 0時台の決め 03c47434＝強化の前に効きの数を出す、の1つ）。私の読み:
//   外れ＝決められた番で正解が上位 k に入らない。分けは、絞り（正解より竹内さんの文に近い行が段階の絞りで外れた）を先に、次に順位（本番の引いた中にあるが
//     上位 k の外）、残りが引けていない（本番の引く数の外。pool の RAG は上位50の中だが引く数 24／15 の外）。
//     段階の絞り: ナレッジ＝BRAIN_RAG_STATE_FILTER（ragKnowledgeListsOf の dropped）・返信の手本＝RPC の filter_states（全部の段でも引いて比べる）・
//     AIX の文の手本＝絞りが無い（filter_action は近さに +0.05 を足すだけで並びは変えない）。
//   文書の側に同じ形の欄が無い型＝外れ（絞りを除く）で、その番に AIX-META の状況（近い番の表の駅 route_node）があり、正解の行も上位 k の行もすべて番と同じ段
//     ＝文書にある欄（段）では並びを変えられない（段より細かい欄＝駅・本質・聞かれた事が文書に無い）。ほかの型: 上位 k に段の違う行がある（段の欄で並べ直せば
//     届きうる）・正解の行の段が番と違う・段が分からない・番に駅が無い。
//   一致＝見張りの番（line_watch_turns）の判定が same／same_meaning（owner-model-metrics の TEXT_HIT と同じ・staff_writer=takeuchi・na と空は数えない）。
export const RAG_MATCH_HIT: ReadonlySet<string> = new Set(["same", "same_meaning"]);
/** 見張りの判定から一致の印（reply_match_28d と同じ線: 竹内さんの番・判定あり・na でない）。数えない番は null */
export function ragWatchMatchOf(verdict: string | null | undefined, staffWriter: string | null | undefined): boolean | null {
  const v = (verdict ?? "").trim();
  if (staffWriter !== "takeuchi" || !v || v === "na") return null;
  return RAG_MATCH_HIT.has(v);
}
export type RagMissKind = "not_fetched" | "filter_drop" | "below_rank";
export const RAG_MISS_KINDS: ReadonlyArray<RagMissKind> = ["not_fetched", "filter_drop", "below_rank"];
export const RAG_MISS_JA: Readonly<Record<RagMissKind, string>> = { not_fetched: "引けていない", filter_drop: "段階の絞りで落ちた", below_rank: "引いたが線より下の順位" };
/** 外れの分け（当たり・決められない番は null）。filterDropped＝正解より竹内さんの文に近い行が段階の絞りで外れた */
export function ragMissKindOf(s: RagTurnScore, filterDropped: boolean): RagMissKind | null {
  if (s.state !== "decided" || s.hit) return null;
  if (filterDropped) return "filter_drop";
  return s.rank === null ? "not_fetched" : "below_rank";
}
/** ragTurnScoreOf と同じ線（漏れの守り・本番の線・並び）で、正解の行と本番の上位 k の行の id（文書の側の欄の型を見る）。正解が決まらない時は oracleId null */
export function ragTopOracleOf(o: { prod: ReadonlyArray<RagRow>; gold: ReadonlyArray<RagRow>; convId: string; k: number; line: number | null; leak: RagSpec["leak"] }): { oracleId: string | null; topIds: string[] } {
  const guard = <T extends RagRow>(rows: ReadonlyArray<T>): T[] => (o.leak === "conversation" ? ragLeakFree(rows, o.convId) : [...rows]);
  const above = (r: RagRow) => { const v = r.lineSim ?? r.sim; return o.line === null || (Number.isFinite(v) && v >= o.line); };
  const g2 = guard(o.gold).filter((r) => Number.isFinite(r.sim)).filter(above).sort((a, b) => b.sim - a.sim);
  return { oracleId: g2[0]?.id ?? null, topIds: guard(o.prod).filter(above).slice(0, o.k).map((r) => r.id) };
}
export type RagShapeKind = "no_field" | "stage_can_sort" | "oracle_other_stage" | "stage_unknown" | "no_station";
export const RAG_SHAPE_KINDS: ReadonlyArray<RagShapeKind> = ["no_field", "stage_can_sort", "oracle_other_stage", "stage_unknown", "no_station"];
export const RAG_SHAPE_JA: Readonly<Record<RagShapeKind, string>> = {
  no_field: "文書の側に同じ形の欄が無い（正解も上位も番と同じ段）", stage_can_sort: "上位に段の違う行（段の欄で並べ直せば届きうる）",
  oracle_other_stage: "正解の行の段が番と違う", stage_unknown: "段が分からない", no_station: "番に駅（AIX-META の状況）が無い",
};
/** 外れ（絞りを除く）の文書の側の欄の型。norm＝段の言い換えをそろえる（呼び手が normalizeStatus を渡す）。段の無い上位の行は段で分けられない＝同じ扱い */
export function ragShapeKindOf(o: {
  kind: RagMissKind | null; station: boolean; turnStage: string | null | undefined; oracleStage: string | null | undefined;
  topStages: ReadonlyArray<string | null | undefined>; norm?: (s: string) => string;
}): RagShapeKind | null {
  if (o.kind === null || o.kind === "filter_drop") return null;
  if (!o.station) return "no_station";
  const nz = (s: string | null | undefined): string | null => { const t = (s ?? "").trim(); return t ? (o.norm ? o.norm(t) : t) : null; };
  const ts = nz(o.turnStage), os = nz(o.oracleStage);
  if (!ts || !os) return "stage_unknown";
  if (os !== ts) return "oracle_other_stage";
  return o.topStages.some((s) => { const x = nz(s); return x !== null && x !== ts; }) ? "stage_can_sort" : "no_field";
}
/** 返信の手本の段階の絞り（RPC の filter_states）で落ちた正解: 全部の段で引いた上位50（漏れの守り・本番の線の後）で竹内さんの文に一番近い行が、
 *  絞りの外の段で、絞りの中の正解より近い（gold が上）。reach＝絞りが無ければ本番の上位 k に入った（全部の段の並びの頭 fetch 本・守りと線の後）。当たらなければ null */
export function ragPoolFilterDropOf(o: {
  pool: ReadonlyArray<{ id: string; sim: number; conv?: string | null; gold: number | null; state?: string | null }>; allowed: ReadonlyArray<string>;
  convId: string; line: number | null; oracleSim: number; k: number; fetch: number;
}): { id: string; sim: number; state: string | null; reach: boolean } | null {
  const allowed = new Set(o.allowed.map((s) => s.trim()));
  const above = (v: number) => o.line === null || (Number.isFinite(v) && v >= o.line);
  const free = o.pool.filter((r) => !(r.conv && r.conv === o.convId));
  const cand = free.filter((r) => r.gold !== null && Number.isFinite(r.gold) && above(r.sim)).sort((a, b) => (b.gold as number) - (a.gold as number));
  const best = cand[0];
  if (!best || allowed.has((best.state ?? "").trim()) || !((best.gold as number) > o.oracleSim)) return null;
  const prod = o.pool.slice(0, o.fetch).filter((r) => !(r.conv && r.conv === o.convId) && above(r.sim));
  const idx = prod.findIndex((r) => r.id === best.id);
  return { id: best.id, sim: best.gold as number, state: best.state ?? null, reach: idx >= 0 && idx < o.k };
}
export type RagMatchCell = { n: number; match: number };
export type RagMatchScene = { scene: string; hit: RagMatchCell; miss: RagMatchCell };
export type RagMatchSplit = { n: number; hit: RagMatchCell; miss: RagMatchCell; hitShare: number | null; diffPt: number | null; scenes: RagMatchScene[]; adjPt: number | null; merged: string[] };
/** 引けた番と引けなかった番の一致（決められた番で一致の印のある番だけ）。場面は少ない側が minGroup 未満なら「ほか」にまとめる。
 *  adjPt＝場面をそろえた差（場面ごとの差を nh·nm/(nh+nm) で重み付けた平均・両方の組がある場面だけ＝引けた番が易しい場面に寄った読み違いを減らす） */
export function ragMatchSplitOf(items: ReadonlyArray<{ hit: boolean; match: boolean; scene: string | null | undefined }>, o: { minGroup?: number } = {}): RagMatchSplit {
  const minGroup = o.minGroup ?? 5;
  const cell = (): RagMatchCell => ({ n: 0, match: 0 });
  const add = (c: RagMatchCell, x: RagMatchCell) => { c.n += x.n; c.match += x.match; };
  const by = new Map<string, RagMatchScene>();
  const hit = cell(), miss = cell();
  for (const it of items) {
    const sc = (it.scene ?? "").trim() || "（場面なし）";
    let r = by.get(sc);
    if (!r) { r = { scene: sc, hit: cell(), miss: cell() }; by.set(sc, r); }
    const c = it.hit ? r.hit : r.miss, t = it.hit ? hit : miss;
    c.n++; t.n++;
    if (it.match) { c.match++; t.match++; }
  }
  const scenes: RagMatchScene[] = [], merged: string[] = [];
  const other: RagMatchScene = { scene: "ほか", hit: cell(), miss: cell() };
  for (const r of [...by.values()].sort((a, b) => b.hit.n + b.miss.n - (a.hit.n + a.miss.n) || a.scene.localeCompare(b.scene))) {
    if (Math.min(r.hit.n, r.miss.n) >= minGroup) scenes.push(r);
    else { add(other.hit, r.hit); add(other.miss, r.miss); merged.push(r.scene); }
  }
  if (merged.length) scenes.push(other);
  let wsum = 0, dsum = 0;
  for (const r of scenes) {
    if (!r.hit.n || !r.miss.n) continue;
    const w = (r.hit.n * r.miss.n) / (r.hit.n + r.miss.n);
    wsum += w; dsum += w * (r.hit.match / r.hit.n - r.miss.match / r.miss.n);
  }
  const n = hit.n + miss.n;
  const r1 = (x: number) => Math.round(x * 10) / 10;
  return {
    n, hit, miss, hitShare: n ? hit.n / n : null,
    diffPt: hit.n && miss.n ? r1((hit.match / hit.n - miss.match / miss.n) * 100) : null,
    scenes, adjPt: wsum ? r1((dsum / wsum) * 100) : null, merged,
  };
}
const pcCell = (c: RagMatchCell) => (c.n ? `${c.match}/${c.n}（${Math.round((c.match / c.n) * 100)}%）` : "0/0（-）");
const signPt = (x: number | null) => (x === null ? "-" : `${x > 0 ? "+" : ""}${x}点`);
/** 一致の比べの出力の行（本文なし） */
export function ragMatchLines(head: string, s: RagMatchSplit): string[] {
  if (!s.n) return [`  ${head}: 一致の印のある番なし`];
  return [
    `  ${head}（一致の印のある番 ${s.n}）: 引けた番 ${pcCell(s.hit)}・引けなかった番 ${pcCell(s.miss)}・差 ${signPt(s.diffPt)}・場面をそろえた差 ${signPt(s.adjPt)}・引けた番の割合 ${s.hitShare === null ? "-" : `${Math.round(s.hitShare * 100)}%`}`,
    `    場面ごと（引けた／引けなかった）: ${s.scenes.map((r) => `${r.scene} ${pcCell(r.hit)}／${pcCell(r.miss)}`).join("・")}${s.merged.length ? `（ほか＝${s.merged.join("・")}）` : ""}`,
  ];
}
export type RagMissSplit = { decided: number; miss: number; by: Record<RagMissKind, number>; dropReach: number; shape: Record<RagShapeKind, number> };
/** 外れの3つの分けと、絞りの外の外れの文書の側の欄の型（決められた番だけ） */
export function ragMissSplitOf(items: ReadonlyArray<{ score: RagTurnScore; kind: RagMissKind | null; shape: RagShapeKind | null; reach: boolean | null }>): RagMissSplit {
  const s: RagMissSplit = { decided: 0, miss: 0, by: { not_fetched: 0, filter_drop: 0, below_rank: 0 }, dropReach: 0, shape: { no_field: 0, stage_can_sort: 0, oracle_other_stage: 0, stage_unknown: 0, no_station: 0 } };
  for (const it of items) {
    if (it.score.state !== "decided") continue;
    s.decided++;
    if (!it.kind) continue;
    s.miss++; s.by[it.kind]++;
    if (it.kind === "filter_drop" && it.reach) s.dropReach++;
    if (it.shape) s.shape[it.shape]++;
  }
  return s;
}
/** 外れの分けの出力の行（本文なし）。filterNote＝絞りの無い RAG の断り */
export function ragMissLines(head: string, s: RagMissSplit, k: number, filterNote: string | null = null): string[] {
  if (!s.miss) return [`  ${head}: 外れなし（決められた ${s.decided}）`];
  const pc = (x: number) => `${Math.round((x / s.miss) * 100)}%`;
  return [
    `  ${head}: 外れ ${s.miss}/${s.decided}＝${RAG_MISS_KINDS.map((x) => `${RAG_MISS_JA[x]} ${s.by[x]}（${pc(s.by[x])}）`).join("・")}${s.by.filter_drop ? `（絞りで落ちたうち、絞りが無ければ上位${k}に入った ${s.dropReach}）` : ""}${filterNote ? `・${filterNote}` : ""}`,
    `    絞りの外の外れ ${s.miss - s.by.filter_drop} の文書の側の欄の型: ${RAG_SHAPE_KINDS.map((x) => `${RAG_SHAPE_JA[x]} ${s.shape[x]}`).join("・")}`,
  ];
}
/** 番ごとの結果のファイルの印（本文なし）: 当たり h<順位>・外れ m:<分け>:<順位か ->[:<欄の型>]・決められない u:<訳> */
export function ragTurnMarkOf(it: { score: RagTurnScore; kind: RagMissKind | null; shape: RagShapeKind | null }): string {
  const s = it.score;
  if (s.state === "undecided") return `u:${s.why}`;
  if (s.hit) return `h${s.rank ?? ""}`;
  return `m:${it.kind ?? "?"}:${s.rank ?? "-"}${it.shape ? `:${it.shape}` : ""}`;
}
export type RagTurnFileItem = { key: string; match: boolean | null; score: RagTurnScore; kind: RagMissKind | null; shape: RagShapeKind | null };
const RAG_FILE_SHORT: Readonly<Record<RagName, string>> = { knowledge: "kn", reply_examples: "re", aix_examples: "ax" };
/** 番ごとの結果のファイルの行（統括役 12/30「番の id と当たりの印だけ・本文なし」）: id＝番の id・kn/re/ax＝その時にあった行だけの印・*_now＝今の表の印・
 *  v＝一致の印（1＝same／same_meaning・0＝ほか・数えない番は無し）。ほかの欄は作らない */
export function ragTurnFileRowsOf(at: Readonly<Record<RagName, ReadonlyArray<RagTurnFileItem>>>, now: Readonly<Record<RagName, ReadonlyArray<RagTurnFileItem>>>): Array<Record<string, string | number>> {
  const rows = new Map<string, Record<string, string | number>>();
  const rec = (key: string) => { let m = rows.get(key); if (!m) { m = { id: key }; rows.set(key, m); } return m; };
  for (const name of RAG_NAMES) {
    for (const [list, suffix] of [[at[name], ""], [now[name], "_now"]] as const) {
      for (const it of list) { const m = rec(it.key); m[`${RAG_FILE_SHORT[name]}${suffix}`] = ragTurnMarkOf(it); if (it.match !== null) m.v = it.match ? 1 : 0; }
    }
  }
  return [...rows.values()];
}

// ─── 晩の鎖（#1889・統括役 12/30 の決め）: 埋め込みの費用の記録・本番との重なりの下がり・終わりの1行（純関数・DB/LLM なし） ─────────────
//   決め: 置き場は鎖の終わり（費用の記録の見張りと全部の試験の前）・費用の記録は recordAltUsageChecked で1回ごとに1行・終わりに「書けた N/M 回・$x」・
//   止める RAG_QUALITY_NIGHT=off・空きメモリの線は同じ埋め込みの段（exam-problem-rag）と同じ 500MB・待ち10分（案A）・飛ばした晩は「飛ばした: メモリ」と見える形・
//   段階の絞りは本番のスイッチの記録（brain_switch_versions）から同じ値を読む・本番との重なりは行の detail に毎晩残し、下がったら見える形。
/** 埋め込みの記録の名札（llm_usage_logs の model・action・sys_head）。費用は model の単価（llm-price の text-embedding-3-small・0.02/M）で数える */
export const RAG_EMBED_MODEL = "text-embedding-3-small";
export const RAG_EMBED_ACTION = "audit_rag_quality_embed";
export const RAG_EMBED_SYS_HEAD = "【RAG の効きの数の埋め込み】audit-rag-quality";
/** 埋め込みの1回（embedTexts を1回呼んだ＝要求1本・やり直しの回も1本）→ llm_usage_logs の1行（recordAltUsageChecked に渡す形）。
 *  durationMs はその1回の時間だけ（やり直しの前の待ちは入れない）。会話は持たない（null） */
export function ragEmbedUsageOf(o: { tokens: number; status: number; errorType: string | null; durationMs: number }): AltUsageInput {
  return {
    model: RAG_EMBED_MODEL, action: RAG_EMBED_ACTION, conversationId: null,
    usage: { input_tokens: Math.max(0, Math.round(Number(o.tokens) || 0)), output_tokens: 0, cache_read_input_tokens: 0 },
    status: o.status, errorType: o.errorType, durationMs: Math.max(0, Math.round(Number(o.durationMs) || 0)),
    sysHead: RAG_EMBED_SYS_HEAD, sysKeyFull: null, maxTokens: null,
  };
}
/** embedTexts の戻りか例外 → 記録の status と訳。HTTP の失敗（"OpenAI embeddings HTTP 429: …"）はその番号・時間切れは 0 "timeout"・ほかの例外は 0 "error"・
 *  返ったが埋め込みが1つも無い（鍵が無い時の空の戻り＝要求は出ていない）は 0 "no_vector"（conductor-lessons-server の埋め込みの記録と同じ訳） */
export function ragEmbedStatusOf(r: { ok: true; vectors: ReadonlyArray<unknown> } | { ok: false; error: unknown }): { status: number; errorType: string | null } {
  if (r.ok) return r.vectors.some((v) => v != null) ? { status: 200, errorType: null } : { status: 0, errorType: "no_vector" };
  const e = r.error as { name?: unknown; message?: unknown } | null;
  const msg = e && typeof e === "object" ? `${String(e.name ?? "")} ${String(e.message ?? "")}` : String(r.error);
  const m = /\bHTTP (\d{3})\b/.exec(msg);
  if (m) return { status: Number(m[1]), errorType: `http_${m[1]}` };
  if (/timeout|timed out|aborted/i.test(msg)) return { status: 0, errorType: "timeout" };
  return { status: 0, errorType: "error" };
}
/** 本番との重なりの見張りの線: 本番が材料に入れたナレッジのうち写しの上位12にある割合（detail.extra.mirror.rate・12/30 の手の回で 83%）。
 *  線の下か、前の晩より dropPt 以上下がったら warn（写しの前提か本番の引き方が変わった恐れ＝物差しを本番の RAG にそろえ直す合図） */
export const RAG_MIRROR_MIN_RATE = 0.75;
export const RAG_MIRROR_DROP_PT = 0.05;
export type RagMirrorWatch = { now: number | null; prev: number | null; prevDay: string | null; drop: number | null; warn: string | null };
export function ragMirrorDropOf(now: number | null | undefined, prev: { day: string; rate: number } | null | undefined, o: { minRate?: number; dropPt?: number } = {}): RagMirrorWatch {
  const minRate = o.minRate ?? RAG_MIRROR_MIN_RATE, dropPt = o.dropPt ?? RAG_MIRROR_DROP_PT;
  const n = typeof now === "number" && Number.isFinite(now) ? now : null;
  const p = prev && typeof prev.rate === "number" && Number.isFinite(prev.rate) ? prev.rate : null;
  const prevDay = p !== null && prev ? prev.day : null;
  const drop = n !== null && p !== null ? Math.round((p - n) * 1000) / 1000 : null;
  const pc = (x: number) => `${Math.round(x * 100)}%`;
  const why: string[] = [];
  if (n !== null && n < minRate) why.push(`線 ${pc(minRate)} の下`);
  if (drop !== null && p !== null && drop >= dropPt) why.push(`前の晩（${prevDay}）の ${pc(p)} から ${Math.round(drop * 100)}点下がった`);
  return { now: n, prev: p, prevDay, drop, warn: n !== null && why.length ? `⚠ 本番との重なり ${pc(n)}: ${why.join("・")}（写しの前提か本番の引き方が変わった恐れ＝物差しを本番の RAG にそろえ直す）` : null };
}
/** 晩の鎖の記録に出る終わりの1行（係は stdout の最後の1行を 160字で切って出す）。大事な順: 書いたか → 費用の記録 → 重なり → 3つの率 */
export const RAG_NIGHT_TAIL_MAX = 160;
export function ragNightTailOf(o: {
  day: string; write: boolean; wrote: number; why: string | null;
  rates: Readonly<Partial<Record<RagName, number | null>>>;
  mirror: Pick<RagMirrorWatch, "now" | "prev" | "warn">;
  usage: { ok: number; calls: number; usd: number };
}): string {
  const pc = (x: number | null | undefined) => (typeof x === "number" && Number.isFinite(x) ? `${Math.round(x * 100)}%` : "-");
  const head = !o.write ? "書かない（--write なし）" : o.why ? `書かない（${o.why.slice(0, 40)}）` : `書いた ${o.wrote}行`;
  const s = `RAG の効きの数 ${o.day}: ${head}・費用の記録 書けた ${o.usage.ok}/${o.usage.calls} 回・$${(Number(o.usage.usd) || 0).toFixed(4)}` +
    `・重なり ${pc(o.mirror.now)}（前の晩 ${pc(o.mirror.prev)}）${o.mirror.warn ? "⚠" : ""}` +
    `・ナレッジ ${pc(o.rates.knowledge)}・返信の手本 ${pc(o.rates.reply_examples)}・AIX の手本 ${pc(o.rates.aix_examples)}`;
  return s.length <= RAG_NIGHT_TAIL_MAX ? s : `${s.slice(0, RAG_NIGHT_TAIL_MAX - 1)}…`;
}
/** 空きメモリの関所で流さなかった晩の終わりの1行（晩の鎖の記録に「飛ばした: メモリ」と出す＝黙って書かない形にしない）。gateMessage は requireFreeMemMb の例外の文 */
export function ragNightSkipLineOf(day: string, gateMessage: string, o: { minFree: number; waitMin: number }): string {
  const m = /空き (\d+)MB/.exec(gateMessage);
  return `飛ばした: メモリ（RAG の効きの数 ${day}・空き ${m ? m[1] : "?"}MB・線 ${o.minFree}MB・待ち ${o.waitMin}分＝quality_daily rag:* は書いていない）`;
}
