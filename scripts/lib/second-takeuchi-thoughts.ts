// scripts/lib/second-takeuchi-thoughts.ts — 第2の竹内 ②考え（takeuchi_thoughts）の最初の種（純関数・DB なし・LLM なし）
//
// 2026-12-24 作業員W1（竹内さんの決め KB 20a19fea「第2の竹内」・6241d4b1「表は4つ」・台帳 #1613／#1624）:
//   軸9本と原則10本は scripts/lib/takeuchi-model.ts（#1600 の表）の写し。足した7本（書き方4・順番3）は 12/24 の竹内さんの決め（P1）から。
//   根拠＝①記録（takeuchi_records）の id。竹内さんの決めの記録（kb:<uuid>）と答えの記録（oq:<uuid>）だけ（表の CHECK＝根拠の記録が1つも無い考えは入れない）。
//   全部 hypothesis（仮説）。confirmed にするのは統括役の採点・竹内さんの答えの後（ここでは付けない）。一度入った考えは書き換えない（台本は ignoreDuplicates）
//   id の形は ST2_THOUGHT_ID_RE（ax|pr|or|em|st ＋英小文字）＝試験の問題の thoughts 欄と同じ形（W2 に渡した形）
import { AXES, PRINCIPLES } from "./takeuchi-model";
import { ST2_THOUGHT_ID_RE } from "../../app/lib/second-takeuchi-records";

export type ThoughtKind = "axis" | "principle" | "order" | "emphasis" | "style";
export type ThoughtSeed = {
  id: string; kind: ThoughtKind; name: string; statement: string; when_yes: string | null; when_no: string | null;
  axis_values: Record<string, unknown> | null; rank: number | null; scenes: string[];
  /** 根拠の決め（設計知見の id の先頭8字）と竹内さんへの問い（owner_questions の id の先頭8字） */
  kb8: string[]; q8: string[];
};
/** 読む所（問いの予想・毎朝の自己改善・試験・報告） */
export const ST2_THOUGHT_READERS: readonly string[] = ["question", "self_improve", "exam", "report"];
export const ST2_THOUGHT_CREATED_BY = "second-takeuchi-import --thoughts";

/** 足した7本（12/24 の竹内さんの決め・言い回しは私の要約・正本は kb8 の決め） */
const EXTRA_THOUGHTS: ThoughtSeed[] = [
  { id: "st:nanitozo_by_end_role", kind: "style", name: "2回目以降の「何卒」は通の終わり方で決める",
    statement: "2回目以降の「何卒よろしくお願い致します」は場面でなく、その通が何で終わるか（誘い・確認の約束・了承・新着で続ける・締め・サポートの姿勢）で付けるかを決める",
    when_yes: "了承だけ・「新着で募集に出次第お送り」で続ける・締める・約束する・サポートの姿勢を表す通", when_no: "誘いで終える通・確認の約束で終える通",
    axis_values: null, rank: null, scenes: [], kb8: ["8ab7558d", "8a8f4004"], q8: [] },
  { id: "st:blank_after_greeting", kind: "style", name: "140字以上の通は挨拶の行の後を1行あける",
    statement: "140字以上の通は挨拶の行の後を必ず1行あけ、答え・約束・締めの間は話が変わる所だけあける",
    when_yes: "140字以上の通の挨拶の行の後・話が変わる所", when_no: "話の続く行の間",
    axis_values: null, rank: null, scenes: [], kb8: ["238d40e8"], q8: ["674d88cc"] },
  { id: "st:greeting_overnight", kind: "style", name: "一晩空いた続きの返事は挨拶を付ける",
    statement: "前の日に続いていた会話へ一晩空いて返す時は「〇〇さんお世話になっております」を付ける",
    when_yes: "翌朝以降（前の会話から8時間以上）", when_no: "0時を回ってすぐの続き",
    axis_values: null, rank: null, scenes: [], kb8: ["c6b63c7d"], q8: [] },
  { id: "st:returning_opening", kind: "style", name: "久しぶりの元のお客様の最初の返事の書き出し",
    statement: "以前お部屋を決めたお客様が久しぶりに LINE してきた最初の返事は「〇〇さんお久しぶりです！！ お世話になっております！！」で始める（名乗りは付けない）",
    when_yes: "以前お部屋を決めたお客様の久しぶりの最初の LINE", when_no: null,
    axis_values: null, rank: null, scenes: [], kb8: ["ed425c2f"], q8: [] },
  { id: "or:estimate_next_by_stage", kind: "order", name: "見積書の後のお礼だけの番の次の一手は段で",
    statement: "見積書を送った後のお礼だけの番は、お客様の段で次の扉を選ぶ（内覧まだ→内覧へ・内覧は済んだが申込はまだ→申込へ・申込の経験あり→申込へ）",
    when_yes: "内覧まだ→内覧の扉／内覧済み・申込の経験あり→申込の扉", when_no: null,
    axis_values: null, rank: null, scenes: ["cost", "ack"], kb8: ["14b7d9af", "2302ca81", "337c7690"], q8: ["e9af6c50"] },
  { id: "or:invite_after_resolved", kind: "order", name: "迷いが解けた質問の番は最後の1行で内覧へ",
    statement: "空室の部屋や確認の結果を送った後の質問だけの番は、答えでその部屋に問題が無いと分かれば最後の1行で内覧へ誘う",
    when_yes: "入居日・費用・設備などの確かめに答えて、その部屋で問題が無いと分かった時", when_no: "答えで問題が残る時",
    axis_values: null, rank: null, scenes: ["question", "viewing"], kb8: ["cf7f0c86", "c24c84f8"], q8: ["0fc1e6ec"] },
  { id: "or:confirm_before_add_viewing", kind: "order", name: "決まった内覧に足す部屋は空きが分かる物だけそのまま",
    statement: "決まった内覧に前に送った部屋を足したいと言われた時は、その日に空きが分かる部屋（当日に送った・その日に確かめた）だけそのまま一緒に案内し、それ以外は確かめてから",
    when_yes: "その日に空きが分かる部屋", when_no: "それ以外の部屋（確かめてから）",
    axis_values: null, rank: null, scenes: ["viewing"], kb8: ["ba80c252"], q8: ["38de9ae9"] },
];
/** 軸の根拠に足す決め（ax:stage ＝「申込したことある人」の定義・12/24） */
const AXIS_EXTRA_KB: Readonly<Record<string, readonly string[]>> = { stage: ["337c7690"] };

const uniq = (xs: ReadonlyArray<string>) => [...new Set(xs.map((x) => x.trim().toLowerCase().slice(0, 8)).filter((x) => /^[0-9a-f]{8}$/.test(x)))];

/** 最初の種（軸9・原則10・足した7） */
export function seedThoughts(): ThoughtSeed[] {
  const axes: ThoughtSeed[] = AXES.map((a) => ({
    id: `ax:${a.id}`, kind: "axis", name: a.name, statement: a.question, when_yes: null, when_no: null,
    axis_values: { values: [...a.values] }, rank: null, scenes: [], kb8: uniq([...a.examples, ...(AXIS_EXTRA_KB[a.id] ?? [])]), q8: uniq(a.questions ?? []),
  }));
  const prs: ThoughtSeed[] = PRINCIPLES.map((p) => ({
    id: `pr:${p.id}`, kind: "principle", name: p.name, statement: `${p.name}（ぶつかったら rank の小さい方が先・この原則は rank ${p.rank}）`, when_yes: null, when_no: null,
    axis_values: null, rank: p.rank, scenes: [], kb8: uniq(p.examples), q8: uniq(p.questions ?? []),
  }));
  return [...axes, ...prs, ...EXTRA_THOUGHTS.map((t) => ({ ...t, kb8: uniq(t.kb8), q8: uniq(t.q8) }))];
}

export type ThoughtRow = {
  id: string; kind: ThoughtKind; name: string; statement: string; when_yes: string | null; when_no: string | null;
  axis_values: Record<string, unknown> | null; rank: number | null; scenes: string[]; readers: string[];
  status: "hypothesis"; evidence_record_ids: number[]; kb_ids: string[]; created_by: string;
};
/**
 * 種 → 表の行。kbFull／qFull は8字→uuid、recId は記録の origin_ref（kb:<uuid>・oq:<uuid>）→ 記録の id。
 *   根拠の記録が無い考え（決めの記録も答えの記録も表に無い）は入れず noEvidence に（表の CHECK と同じ線）。id の形の合わない物も入れない
 */
export function thoughtRows(seeds: ReadonlyArray<ThoughtSeed>, o: { kbFull: ReadonlyMap<string, string>; qFull: ReadonlyMap<string, string>; recId: ReadonlyMap<string, number>; createdBy?: string }): { rows: ThoughtRow[]; noEvidence: string[]; badId: string[] } {
  const rows: ThoughtRow[] = [], noEvidence: string[] = [], badId: string[] = [];
  const seen = new Set<string>();
  for (const s of seeds) {
    if (!ST2_THOUGHT_ID_RE.test(s.id) || seen.has(s.id)) { badId.push(s.id); continue; }
    seen.add(s.id);
    const kbIds = s.kb8.map((x) => o.kbFull.get(x)).filter((x): x is string => !!x);
    const qIds = s.q8.map((x) => o.qFull.get(x)).filter((x): x is string => !!x);
    const ev = [...new Set([...kbIds.map((u) => o.recId.get(`kb:${u}`)), ...qIds.map((u) => o.recId.get(`oq:${u}`))].filter((x): x is number => typeof x === "number"))];
    if (!ev.length) { noEvidence.push(s.id); continue; }
    rows.push({
      id: s.id, kind: s.kind, name: s.name, statement: s.statement, when_yes: s.when_yes, when_no: s.when_no, axis_values: s.axis_values, rank: s.rank,
      scenes: [...s.scenes], readers: [...ST2_THOUGHT_READERS], status: "hypothesis", evidence_record_ids: ev, kb_ids: [...new Set(kbIds)], created_by: o.createdBy ?? ST2_THOUGHT_CREATED_BY,
    });
  }
  return { rows, noEvidence, badId };
}
