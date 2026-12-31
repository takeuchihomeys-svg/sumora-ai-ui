// scripts/lib/decision-exam-align.ts — 竹内さんの決め × 試験の正解 × ブレインへの届き を同じ表で照らす（作業員D・2026-12-01・統括役の頼み・純関数・LLM/DB なし）
//   竹内さん 12/01「ここちゃんとブレインと連携して細かくできるようにしていく・細かく細分化して強化されていくように」。
//   ① 決めの表: 設計知見（P0・P1・札「竹内さんの決定」）の本文から、問題（qNNN）と一手（返信・AIX の種類・2段の約束）と向き（許す／禁じる）を語で当てる＋手の上書き（DECISION_OVERRIDES）
//   ② 試験の正解（spec の accept・mustNot）と照らし、食い違う「決め×場面×問題」を並べる
//   ③ ブレインへの届き: その決めが本番のブレインの記録（digest.pr.pulled.kb＝優先順位の段で引いた設計知見の頭8字）に何番出たか
//   ④ 食い違い＝穴（cause=counting・試験の正解の数え方の誤り）／届いていない決め＝穴（cause=material・材料が届いていない）
//   語の当て方は粗い（初めの形）。外れた当て方は DECISION_OVERRIDES で手で直す（skip で外す・moves を手で持つ）。
import { gapKeyOf, type Gap } from "./gap-types";
import { KB_SCENES, rowInScene, type KbScene } from "../../app/lib/design-knowledge-rag";

export type KbDecision = { id: string; title: string; insight: string; priority: number | null; tags: readonly string[] };
export type Polarity = "allow" | "forbid";
export type DecisionMove = { problem: string | null; move: string; polarity: Polarity; quote: string };
export type ExamProblem = { id: string; type?: string; sub?: string; accept?: readonly string[]; mustNot?: readonly string[]; scene?: string | null };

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
const NEG = /×|ではない|ではなく|は外れ|にしない|しない|送らない|使わない|出さない|NG|禁/;
// 2026-12-01 作業員D（当て方を広げる）: 決めの多くは「AIX【X】で送る」の言い切りの形（許すの語が無い）＝打ち消しが無ければ許すに取る（12/01 の実測: 語だけの許す・禁じるは 1,263 行のうち 10 行）
const DO = /^[^。、]{0,4}(?:で|を|に)?\s*(?:送|返|答|使|出|押|選|案内|お送り|ご案内)|にする|が先|を先に|へ進/;
/** 一手の言葉の向き（その一手の後ろ24字・前6字で決める。許すの語を先に見る＝「外れにしない」を禁じるに取らない） */
export function polarityAt(text: string, idx: number, len: number): Polarity | null {
  // 括弧の中の言い添え（「（物件確認した ではない）」等）は別の物の話＝窓を括弧の手前で切る
  const tail = text.slice(idx + len, idx + len + 24); const cut = tail.search(/[（(」]/); // 「」の引用の中の一手は引用の終わりで切る（12/01: 「…AIX【待ち合わせ】専用」は正しい分業だが、これを一律の禁止として書く…＝禁止は別の話）
  // 2026-12-24 W2（#1622）: 「返信ではなく AIX【物件ピックアップした】にする」の前の「ではなく」は前の一手（返信）を打ち消す＝この一手は許す。
  //   前6字の打ち消しを窓に入れると禁じるに取っていた（q547・q560 の 1f03674d・欄の付け直しの食い違い10本のうち2本）
  const pre = text.slice(Math.max(0, idx - 6), idx);
  const preNegOther = /(?:ではなく|じゃなく|でなく)[\s、]*$/.test(pre);
  const w = (preNegOther ? "" : pre) + text.slice(idx, idx + len) + (cut >= 0 ? tail.slice(0, cut) : tail);
  if (POS.test(w)) return "allow";
  if (NEG.test(w)) return "forbid";
  if (preNegOther) return "allow";
  if (DO.test(text.slice(idx + len, idx + len + 12))) return "allow";
  return null;
}
/** 手の上書き（決めの頭8字 → 外す・一手を手で持つ） */
export type DecisionOverride = { skip?: boolean; moves?: DecisionMove[]; note: string };
export const DECISION_OVERRIDES: Readonly<Record<string, DecisionOverride>> = {
  // 2026-12-26 統括役（台帳 #1748・q133 の正解の直し）: 本文⑧「2段（確認・見積の約束）に決まった番は締めで上書きしない（q133）」は 2段の約束を守る決め。
  //   語の当て方は「しない」を 2段:estimate の禁止と読んでいた（q133 の正解に 2段:estimate を足した時に食い違いとして出た）＝読みを手で持つ
  "59137816": {
    moves: [
      { problem: "q133", move: "2段:check", polarity: "allow", quote: "2段（確認・見積の約束）に決まった番は締めで上書きしない（q133）" },
      { problem: "q133", move: "2段:estimate", polarity: "allow", quote: "2段（確認・見積の約束）に決まった番は締めで上書きしない（q133）" },
    ],
    note: "⑧の「上書きしない」は 2段を守る向き（禁止ではない）・12/26 統括役",
  },
};
/** 引き（pr.pulled.kb）や材料の印ではなく、別の道でブレインに届いている決め（届きの穴にしない）。2026-12-01 夜 作業員D の追い（統括役の頼み）:
 *   P1 の決定は既定で引かない（BRAIN_PRIORITY_KB_P1 off・10/23 の試験）＝引きの数は P0 と状況の表（KB_SITUATIONS・BRAIN_PRIORITY_KB_SITUATION）の行にしか出ない。
 *   決めの多くは会社の事実・コードの決まりとして本文に入っていて、そちらの道で届く（どの事実が出たかの印が無いので数えられない＝印を足すのは A の案）。 */
export const DECISION_DELIVERY: Readonly<Record<string, { via: string; note: string }>> = {
  "05129f81": { via: "company_fact:other_company_viewing", note: "会社の事実（company-facts の other_company_viewing・COMPANY_FACT_1014 既定 on）。お客様の通に「他社＋内覧」の語がある番に渡る（10/18 に q166 で足した）" },
  "59137816": { via: "code", note: "材料の作り方の決め（敬称の網で主語が入れ替わる穴・募集状況の鮮度）＝コードに入っている。返信の判断に引く行ではない（札 試験・個人情報＝isReplyP1Decision の外）" },
};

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
/** 2026-12-24 W2（#1622）: 問題の欄（exam-problem-decisions）も同じ当て方で照らすので外へ出す */
export const hasMove = (list: readonly string[] | undefined, m: string) => (list ?? []).some((x) => x === m || fam(x) === fam(m) || (x === "2段" && m.startsWith("2段:")));

/** 2026-12-01 作業員D（当て方を広げる）: 当たりの強さ。問題＝本文に問題の番号がある（確か）／場面＝決めの場面の札・題の型と、問題のお客様の通の場面が同じ（弱い・要確認・穴にはしない） */
/** 2026-12-24 W2（#1622）: 欄＝問題の spec の decisions 欄でつないだ（確か・穴にする） */
export type AlignStrength = "問題" | "場面" | "欄";
export type AlignRow = { kb: string; title: string; priority: number | null; problem: string; scene: string; move: string; polarity: Polarity; kind: "試験が禁じる" | "試験が正解にしている"; quote: string; strength?: AlignStrength };
/** 決めの場面（設計知見の場面の札か、札の無い行は題の型＝kb.ts --scene と同じ決まり） */
export function scenesOfDecision(d: KbDecision): KbScene[] {
  return (Object.keys(KB_SCENES) as KbScene[]).filter((sc) => sc !== "other" && rowInScene({ title: d.title, tags: [...d.tags] } as never, sc));
}
/** ② 食い違い（純関数）: 許す一手を mustNot に持つ／禁じる一手を accept に持つ問題 */
export function alignConflicts(ds: readonly KbDecision[], probs: readonly ExamProblem[], maxPerMove = 5): { rows: AlignRow[]; linked: Map<string, DecisionMove[]> } {
  const byId = new Map(probs.map((p) => [p.id, p]));
  const rows: AlignRow[] = [], linked = new Map<string, DecisionMove[]>();
  for (const d of ds) {
    const mv = movesOfDecision(d).filter((m) => m.problem && byId.has(m.problem));
    if (!mv.length) continue;
    linked.set(d.id.slice(0, 8), mv);
    for (const m of mv) {
      const p = byId.get(m.problem!)!;
      const kind = m.polarity === "allow" && hasMove(p.mustNot, m.move) ? "試験が禁じる" : m.polarity === "forbid" && hasMove(p.accept, m.move) && !hasMove(p.mustNot, m.move) ? "試験が正解にしている" : null;
      if (kind) rows.push({ kb: d.id.slice(0, 8), title: d.title.slice(0, 60), priority: d.priority, problem: p.id, scene: p.scene ?? p.sub ?? p.type ?? "-", move: m.move, polarity: m.polarity, kind, quote: m.quote, strength: "問題" });
    }
  }
  // 場面で当てる（弱い）: 問題の番号の無い一手を、決めの場面と同じ場面の問題に当てる。同じ決め×一手で当たる問題が多すぎる時（maxPerMove より多い）は場面の一般の話＝出さない
  for (const d of ds) {
    const sc = new Set<string>(scenesOfDecision(d)); if (!sc.size) continue;
    for (const m of movesOfDecision(d).filter((x) => !x.problem)) {
      const hit = probs.filter((p) => p.scene && sc.has(p.scene) && (m.polarity === "allow" ? hasMove(p.mustNot, m.move) : hasMove(p.accept, m.move) && !hasMove(p.mustNot, m.move)));
      if (!hit.length || hit.length > maxPerMove) continue;
      for (const p of hit) rows.push({ kb: d.id.slice(0, 8), title: d.title.slice(0, 60), priority: d.priority, problem: p.id, scene: p.scene ?? "-", move: m.move, polarity: m.polarity, kind: m.polarity === "allow" ? "試験が禁じる" : "試験が正解にしている", quote: m.quote, strength: "場面" });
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
/** ③' 届き（材料の印）: 決めの本文に出るスイッチの名前 → 材料の印（SWITCH_TARGET_MARK）が、ブレインの記録の digest.mtk に出た数 */
export function switchesOfDecision(d: KbDecision, known: ReadonlySet<string>): string[] {
  return [...new Set((`${d.title} ${d.insight}`.match(/\b[A-Z][A-Z0-9_]{5,}\b/g) ?? []).filter((x) => known.has(x)))];
}
export function reachByMarks(mtkLists: ReadonlyArray<string | null | undefined>, marksOf: ReadonlyMap<string, readonly string[]>): Map<string, number> {
  const c = new Map([...marksOf.keys()].map((k) => [k, 0]));
  for (const l of mtkLists) { const ks = new Set(String(l ?? "").split(",").filter(Boolean)); if (!ks.size) continue; for (const [id, ms] of marksOf) if (ms.some((m) => ks.has(m))) c.set(id, c.get(id)! + 1); }
  return c;
}
/** 届きを数える対象か（純関数・2026-12-01 夜 統括役の決め）: 返信の判断に効く P0／状況の表（KB_SITUATIONS）の行／返信の判断の P1 の決定だけ。
 *  仕組み・試験・監査の行（isReplyP1Decision の外の P1・isReplyP0 の外の P0）は、ブレインに引いて届ける物ではない＝届きの穴にしない。判定の関数は渡す（本番の部品と同じ物） */
export type ReachClass = "P0" | "状況の表" | "返信の P1" | null;
export function reachClassOf(d: KbDecision, o: { sitIds: ReadonlySet<string>; isReplyP0: (r: never) => boolean; isReplyP1: (r: never) => boolean }): ReachClass {
  const row = { id: d.id, title: d.title, insight: d.insight, tags: [...d.tags], priority: d.priority, is_current: true } as never;
  if (d.priority === 0) return o.isReplyP0(row) ? "P0" : null;
  if (o.sitIds.has(d.id)) return "状況の表";
  return o.isReplyP1(row) ? "返信の P1" : null;
}
/** ④ 穴（純関数）。reach が null（読んでいない＝昼）なら届きの穴は出さない。eligible が渡れば、その決めだけ届きの穴にする */
export function alignGaps(rows: readonly AlignRow[], linked: ReadonlyMap<string, DecisionMove[]>, reach: ReadonlyMap<string, number> | null, day: string, eligible?: (kb8: string) => boolean): Gap[] {
  const out: Gap[] = [];
  for (const r of rows) {
    if (r.strength === "場面") continue; // 弱い当たりは要確認の一覧だけ（穴にしない）
    const g = { source: "exam_miss" as const, foundation: null, scene: r.scene, station: null, cause: "counting" as const, what: `決め${r.kb}と試験${r.problem}の食い違い`, count: 1, convs: [], examIds: [r.problem], firstSeen: day, lastSeen: day };
    out.push({ ...g, key: gapKeyOf(g) });
  }
  if (reach) for (const [kb] of linked) if ((reach.get(kb) ?? 0) === 0 && !DECISION_DELIVERY[kb] && (!eligible || eligible(kb))) {
    const g = { source: "duty_coverage" as const, foundation: null, scene: null, station: null, cause: "material" as const, what: `決め${kb}がブレインに届いていない`, count: 1, convs: [], examIds: [...new Set((linked.get(kb) ?? []).map((m) => m.problem!).filter(Boolean))].slice(0, 5), firstSeen: day, lastSeen: day };
    out.push({ ...g, key: gapKeyOf(g) });
  }
  return out;
}
