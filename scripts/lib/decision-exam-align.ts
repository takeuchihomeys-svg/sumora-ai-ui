// scripts/lib/decision-exam-align.ts — 竹内さんの決め × 試験の正解 × ブレインへの届き を同じ表で照らす（作業員D・2026-12-01・統括役の頼み・純関数・LLM/DB なし）
//   竹内さん 12/01「ここちゃんとブレインと連携して細かくできるようにしていく・細かく細分化して強化されていくように」。
//   ① 決めの表: 設計知見（P0・P1・札「竹内さんの決定」）の本文から、問題（qNNN）と一手（返信・AIX の種類・2段の約束）と向き（許す／禁じる）を語で当てる＋手の上書き（DECISION_OVERRIDES）
//   ② 試験の正解（spec の accept・mustNot）と照らし、食い違う「決め×場面×問題」を並べる
//   ③ ブレインへの届き: その決めが本番のブレインの記録（digest.pr.pulled.kb＝優先順位の段で引いた設計知見の頭8字）に何番出たか
//   ④ 食い違い＝穴（cause=counting・試験の正解の数え方の誤り）／届いていない決め＝穴（cause=material・材料が届いていない）
//   語の当て方は粗い（初めの形）。外れた当て方は DECISION_OVERRIDES で手で直す（skip で外す・moves を手で持つ）。
import { gapKeyOf, type Gap } from "./gap-types";

export type KbDecision = { id: string; title: string; insight: string; priority: number | null; tags: readonly string[] };
export type Polarity = "allow" | "forbid";
export type DecisionMove = { problem: string | null; move: string; polarity: Polarity; quote: string };
export type ExamProblem = { id: string; type?: string; sub?: string; accept?: readonly string[]; mustNot?: readonly string[] };

/** AIX の名前（本文の【】の中）→ 試験の道の言葉。上から順に当てる */
const AIX_NAME: ReadonlyArray<[RegExp, string]> = [
  [/物件確認した|確認した→管理会社に確認した|管理会社に確認した/, "AIX:property_check_result"],
  [/確認します/, "AIX:acknowledge_check"],
  [/見積書送る|御見積書/, "AIX:estimate_sheet"],
  [/初期費用について/, "AIX:cost_breakdown"],
  [/初期費用を説明/, "AIX:cost_explain"],
  [/内覧日?調整|内覧の?ご?案内/, "AIX:viewing_invite"],
  [/待ち合わせ/, "AIX:meeting_place"],
  [/申込/, "AIX:application_push"],
  [/電話/, "AIX:phone_call"],
  [/保証会社/, "AIX:guarantor_info"],
  [/条件ヒアリング/, "AIX:condition_hearing"],
  [/全力サポート/, "AIX:zenryoku_support"],
  [/物件オススメ/, "AIX:property_recommendation"],
  [/物件送付|物件ピックアップした/, "AIX:property_send"],
];
/** AIX の括弧の外の一手（語） */
const PLAIN_MOVES: ReadonlyArray<[RegExp, string]> = [
  [/確認の約束/, "2段:check"],
  [/(?:探す|ピックアップ)の約束/, "2段:pickup"],
  [/(?:見積|御見積書を作成)[^。]{0,8}約束/, "2段:estimate"],
  [/返信(?:で答え|が正解|にする|の番|で返す|が基本)/, "返信"],
];
const POS = /も正解|外れにしない|良い答えの幅|が正解|でよい|＝はい|が基本/;
const NEG = /×|ではない|ではなく|は外れ|にしない|しない|NG|禁/;
/** 一手の言葉の向き（その一手の後ろ24字・前6字で決める。許すの語を先に見る＝「外れにしない」を禁じるに取らない） */
export function polarityAt(text: string, idx: number, len: number): Polarity | null {
  // 括弧の中の言い添え（「（物件確認した ではない）」等）は別の物の話＝窓を括弧の手前で切る
  const tail = text.slice(idx + len, idx + len + 24); const cut = tail.search(/[（(]/);
  const w = text.slice(Math.max(0, idx - 6), idx) + text.slice(idx, idx + len) + (cut >= 0 ? tail.slice(0, cut) : tail);
  if (POS.test(w)) return "allow";
  if (NEG.test(w)) return "forbid";
  return null;
}
/** 手の上書き（決めの頭8字 → 外す・一手を手で持つ） */
export type DecisionOverride = { skip?: boolean; moves?: DecisionMove[]; note: string };
export const DECISION_OVERRIDES: Readonly<Record<string, DecisionOverride>> = {};

/** ① 決めの本文 → 問題×一手×向き（純関数）。丸数字の項目ごとに、中の「／」で分けても問題 id は前から引き継ぐ */
export function movesOfDecision(d: KbDecision, overrides: Readonly<Record<string, DecisionOverride>> = DECISION_OVERRIDES): DecisionMove[] {
  const ov = overrides[d.id.slice(0, 8)];
  if (ov?.skip) return [];
  if (ov?.moves) return ov.moves;
  const out: DecisionMove[] = [];
  const text = `${d.title}\n${d.insight}`.replace(/\s+/g, " "); // NFKC はかけない（①→1・／→/ になって項目の区切りが消える）
  for (const item of text.split(/(?=[①-⑳])/)) {
    let q: string | null = null;
    for (const seg of item.split(/[／。]/)) {
      const qs = seg.match(/q\d{3}/g); if (qs) q = qs[qs.length - 1];
      const seen = new Set<string>();
      for (const m of seg.matchAll(/AIX\s*[【「]([^】」]{1,40})[】」]/g)) {
        const code = AIX_NAME.find(([re]) => re.test(m[1]))?.[1]; if (!code || seen.has(code)) continue;
        const pol = polarityAt(seg, m.index ?? 0, m[0].length); if (!pol) continue;
        seen.add(code); out.push({ problem: q, move: code, polarity: pol, quote: seg.slice(Math.max(0, (m.index ?? 0) - 6), (m.index ?? 0) + m[0].length + 24) });
      }
      // 「内覧調整の AIX」の形（名前が AIX の前に来る）
      for (const m of seg.matchAll(/([^\s、。・／「」【】()（）＝=]{2,12})の\s*AIX(?![\s]*[【「])/g)) {
        const code = AIX_NAME.find(([re]) => re.test(m[1]))?.[1]; if (!code || seen.has(code)) continue;
        const pol = polarityAt(seg, m.index ?? 0, m[0].length); if (!pol) continue;
        seen.add(code); out.push({ problem: q, move: code, polarity: pol, quote: seg.slice(Math.max(0, (m.index ?? 0) - 6), (m.index ?? 0) + m[0].length + 24) });
      }
      for (const [re, code] of PLAIN_MOVES) {
        const m = re.exec(seg); if (!m || seen.has(code)) continue;
        const pol = polarityAt(seg, m.index, m[0].length); if (!pol) continue;
        seen.add(code); out.push({ problem: q, move: code, polarity: pol, quote: seg.slice(Math.max(0, m.index - 6), m.index + m[0].length + 24) });
      }
    }
  }
  return out;
}
const fam = (m: string) => (m === "AIX:property_send" || m === "AIX:property_recommendation" ? "AIX:物件" : m === "2段" ? "2段" : m);
const hasMove = (list: readonly string[] | undefined, m: string) => (list ?? []).some((x) => x === m || fam(x) === fam(m) || (x === "2段" && m.startsWith("2段:")));

export type AlignRow = { kb: string; title: string; priority: number | null; problem: string; scene: string; move: string; polarity: Polarity; kind: "試験が禁じる" | "試験が正解にしている"; quote: string };
/** ② 食い違い（純関数）: 許す一手を mustNot に持つ／禁じる一手を accept に持つ問題 */
export function alignConflicts(ds: readonly KbDecision[], probs: readonly ExamProblem[]): { rows: AlignRow[]; linked: Map<string, DecisionMove[]> } {
  const byId = new Map(probs.map((p) => [p.id, p]));
  const rows: AlignRow[] = [], linked = new Map<string, DecisionMove[]>();
  for (const d of ds) {
    const mv = movesOfDecision(d).filter((m) => m.problem && byId.has(m.problem));
    if (!mv.length) continue;
    linked.set(d.id.slice(0, 8), mv);
    for (const m of mv) {
      const p = byId.get(m.problem!)!;
      const kind = m.polarity === "allow" && hasMove(p.mustNot, m.move) ? "試験が禁じる" : m.polarity === "forbid" && hasMove(p.accept, m.move) && !hasMove(p.mustNot, m.move) ? "試験が正解にしている" : null;
      if (kind) rows.push({ kb: d.id.slice(0, 8), title: d.title.slice(0, 60), priority: d.priority, problem: p.id, scene: p.sub ?? p.type ?? "-", move: m.move, polarity: m.polarity, kind, quote: m.quote });
    }
  }
  return { rows, linked };
}
/** ③ 届き（純関数）: 決めの頭8字ごとに、ブレインの記録の digest.pr.pulled.kb に出た数 */
export function reachOf(pulledLists: ReadonlyArray<readonly string[] | null | undefined>, ids8: readonly string[]): Map<string, number> {
  const c = new Map(ids8.map((i) => [i, 0]));
  for (const l of pulledLists) for (const k of l ?? []) { const i = String(k).slice(0, 8); if (c.has(i)) c.set(i, c.get(i)! + 1); }
  return c;
}
/** ④ 穴（純関数）。reach が null（読んでいない＝昼）なら届きの穴は出さない */
export function alignGaps(rows: readonly AlignRow[], linked: ReadonlyMap<string, DecisionMove[]>, reach: ReadonlyMap<string, number> | null, day: string): Gap[] {
  const out: Gap[] = [];
  for (const r of rows) {
    const g = { source: "exam_miss" as const, foundation: null, scene: r.scene, station: null, cause: "counting" as const, what: `決め${r.kb}と試験${r.problem}の食い違い`, count: 1, convs: [], examIds: [r.problem], firstSeen: day, lastSeen: day };
    out.push({ ...g, key: gapKeyOf(g) });
  }
  if (reach) for (const [kb] of linked) if ((reach.get(kb) ?? 0) === 0) {
    const g = { source: "duty_coverage" as const, foundation: null, scene: null, station: null, cause: "material" as const, what: `決め${kb}がブレインに届いていない`, count: 1, convs: [], examIds: [...new Set((linked.get(kb) ?? []).map((m) => m.problem!).filter(Boolean))].slice(0, 5), firstSeen: day, lastSeen: day };
    out.push({ ...g, key: gapKeyOf(g) });
  }
  return out;
}
