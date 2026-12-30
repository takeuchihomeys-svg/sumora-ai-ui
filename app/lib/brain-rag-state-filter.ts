// app/lib/brain-rag-state-filter.ts — ブレインのナレッジ検索から「会話の段階が違う行」を落として、空いた枠を次の候補で埋める（純関数）
//
// 2026-10-27 節約②（P0 1bf03f2c・測ってから使う）。本番の番50件（scripts/audit-brain-rag-recall.ts・申込以降と AIX だけの番は除く）で、
//   今の検索（問い1本・上位12件）は取れた行の27%が会話の状態の名前が付いた別の段階の行・3%が申込以降の行だった。
//   多めに30件取り、状態の名前が付いていて今の状態と違う行を落として上位12件にすると、スタッフの実際の文への近さはほぼ同じ（0.534→0.524）のまま
//   混ざり 27%→0%・渡す字数 1,573→1,154（−27%）。問いを分けて引く（split）・2本を合わせる（prodMix）は近さが下がったので入れない。
//   状態の名前が付いていない行（TPO の日本語・AIX の種類の行）は落とさない（段階に依らない知識）。
// スイッチ: BRAIN_RAG_STATE_FILTER=on（既定 off＝今と同じ件数・同じ行）

import { stagedOn, STAGE_ALL, STAGE_OFF } from "./switch-stage";
import { writerFromText } from "./staff-writer"; // 2026-11-27 作業員A: 段階で読む（竹内さんの決め 11/27）

export function brainRagStateFilterOn(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean {
  // 2026-11-27 作業員A（竹内さんの決め 11/27・段階で読む形へ移す1本目）: 今の読み（!== "off"＝既定 on）と同じ答えを段階で読む（rollout_overrides で夜の見張りが1段戻せる）
  return stagedOn("BRAIN_RAG_STATE_FILTER", env, STAGE_ALL);
}

/** 会話の状態の名前（conversations.status と同じ語） */
export const STATUS_VOCAB: ReadonlySet<string> = new Set(["hearing", "proposing", "viewing", "applying", "closed_won", "screening", "property_recommendation", "first_reply", "condition_hearing"]);

/** 多めに取った行から、状態の名前が付いていて今の状態と違う行を落として上位 k 件。今の状態が分からない時は落とさない */
export function filterKnowledgeByState<T extends { conversation_state?: string | null }>(rows: ReadonlyArray<T>, convStatus: string | null | undefined, k: number): T[] {
  const st = (convStatus ?? "").trim();
  const keep = (r: T) => !st || !r.conversation_state || !STATUS_VOCAB.has(r.conversation_state) || r.conversation_state === st;
  return rows.filter(keep).slice(0, k);
}

// ── ナレッジの引く数（2026-12-31 7時台 作業員W1・台帳 #2092 ②・統括役 12/31 6時台の書面の OK）────────────────
// 竹内さんの全部の番の数え（#2092 ①・決められた番 1,212・LLM 0・DB に書かない）: 段階の絞り on の今の発言の層は、頭30本から段の違う行を落として上位12。
//   引く数を60にすると、正解の行が上位12に入る番 245→255（+10／−0）。増えた10番は、頭30本から段の違う行を落とすと上位12が埋まらなかった番
//   （60本なら後ろの行で埋まる）。数えは90本を1回引いた頭で見た（本番の30本・60本の引きと並びが同じとは限らない＝試験の off と on で確かめる）。
// 変えるのは引く数だけ: ブレインに渡すナレッジは上位12のまま（絞りと上位 12／30 は brain-core の絞りの行のまま）・LLM の字も同じ・RPC の行が30本増えるだけ。
// スイッチ: BRAIN_RAG_KNOWLEDGE_FETCH60（段階で読む・既定 off＝前の式と同じ数）。on で変わるのは段階の絞り on の今の発言の層だけ（30→60）。
//   段階の絞り off の番（今の発言 12・戦略 30）と、絞り on の戦略の層（60）は on でも同じ。
export function brainRagKnowledgeFetch60On(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean {
  return stagedOn("BRAIN_RAG_KNOWLEDGE_FETCH60", env, STAGE_OFF);
}
/** ナレッジの RPC の引く数（match_count）の表。引く数のスイッチが off の4通りは、brain-core の前の式（絞り on: 今の発言 30・戦略 60／絞り off: 12・30）と同じ */
export function knowledgeFetchCountFor(isFreshLayer: boolean, filterOn: boolean, fetch60On: boolean): number {
  if (!filterOn) return isFreshLayer ? 12 : 30;
  if (!isFreshLayer) return 60;
  return fetch60On ? 60 : 30;
}
/** brain-core の match_reply_knowledge の引く数（段階の絞りと引く数のスイッチを段階で読む） */
export function knowledgeFetchCountOf(isFreshLayer: boolean, env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): number {
  return knowledgeFetchCountFor(isFreshLayer, brainRagStateFilterOn(env), brainRagKnowledgeFetch60On(env));
}

// ── お手本を同じ段階の RAG で（2026-10-27 節約②の2段目・作業場所 rag-deep の途中 df555d5b0 を 12/01 作業員L が今の main の上に作り直した・台帳 #888）────
// 全体分析の層のお手本は「成功した会話の★・新しい順8件 → 同じ段階を先に上位3件」。本番の番50件で上位3件どうしを比べると、
//   同じ段階の RAG（match_reply_examples・今の会話は除く）はスタッフの実際の文への近さ 0.498→0.569・字数 406→269（取れた番 40/50・取れない番は今まで通り）。
// 試験 q140（送った見積の合計の質問＝返信）が4回中2回 AIX に倒れた: お手本の表の半分は AIX で送った文（aix_action・aix_property 等）・RAG から外す印の行もある
//   → 手打ちの返信（entry_source=line_reply）だけにする（印が読めない行も入れない）。12/01 の数え: 正解が返信だけの問題で AIX に倒れた回がある 16問（q069 44/53 ほか）。
// スイッチ: BRAIN_RAG_EXAMPLES（段階で読む・既定 off＝今と1字も同じ）。印 rag_examples（差し替えた番のお手本の数）
export function brainRagExamplesOn(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean {
  return stagedOn("BRAIN_RAG_EXAMPLES", env, STAGE_OFF);
}
/**
 * 今の会話の手本（答えそのものになり得る）・空の文・手打ちの返信でない行を除き、近さ＋書き手の寄せで並べる。
 *   書き方の基準は竹内さん（書き手A）: generate-reply の手本と同じ寄せ（writerFromText で 竹内さん +0.12 ／ 従業員 −0.12・EXAMPLE_WRITER_BOOST=off で寄せない）。
 *   similarity が無い行は元の順のまま（寄せだけで並べ替えない）
 */
export function pickRagExamples<T extends { id: string; sent_reply: string | null; similarity?: number | null }>(rows: ReadonlyArray<T>, convOf: ReadonlyArray<{ id: string; conversation_id: string | null; entry_source?: string | null }>, conversationId: string | null, env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): T[] {
  const m = new Map(convOf.map((x) => [x.id, x]));
  const kept = rows.filter((r) => { const c = m.get(r.id); return (r.sent_reply ?? "").trim() && !!c && c.entry_source === "line_reply" && (!conversationId || c.conversation_id !== conversationId); });
  if ((env.EXAMPLE_WRITER_BOOST ?? "").toLowerCase() === "off" || kept.some((r) => typeof r.similarity !== "number")) return kept;
  const boost = (t: string | null) => { const w = writerFromText(t ?? "").writer; return w === "takeuchi" ? 0.12 : w === "employee" ? -0.12 : 0; };
  return kept.map((r, i) => ({ r, i, s: (r.similarity as number) + boost(r.sent_reply) })).sort((a, b) => b.s - a.s || a.i - b.i).map((x) => x.r);
}

/** 2026-12-30 統括役（台帳 #1770 (2)）: RAG のお手本の印（material_marks.rag_examples・差し替えたお手本の数）は、契約の手本の塊がブレインの材料に入った番だけ付ける。
 *   場面の材料（brain-scene の BRAIN_SCENE_DROP・既定 on）は多くの場面で契約の手本の塊を空にする＝12/30 まではその番にも印が付き、届くが持つと同じに数えていた。
 *   brain-core の大きな関数の分かれ道の上限（試験 brain-core-flow-budget）に掛からないよう、条件はここに置く（呼ぶ所は1行） */
export function markRagExamplesInto(marks: Record<string, number>, n: number, contractBlockText: string): void {
  if (n > 0 && contractBlockText) marks.rag_examples = n;
}
