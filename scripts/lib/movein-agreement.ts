// scripts/lib/movein-agreement.ts — 入居日の問いで、4つの読み手が同じ手を指すかを分かれ道ごとに数える（純関数・LLM 0・DB 0）
//
// 2027-01-02 作業員W1（台帳 #2168 ①・統括役 01/02 の OK＝01/01 10:22 の書面の案・KB 820275ca）:
//   【線】「入居日の問いで、場面の証拠・ブレインの一覧・出口が同じ手を指す（食い違い 0）」を数える入れ物。
//   読み手（app/lib/movein-doc-route.ts の頭の注と同じ名）:
//     R1 場面の証拠 S2_move_in（試験の結果の trace.scene_evidence・本番の brain_decision_logs.scene_evidence）の check_pattern
//     R2 ブレインの最初の答え（試験の結果の raw＝一覧を読んだ LLM が決まりで直される前に出した手。本番には残らない）
//     R4 出口（試験の結果の path.code＝brain の最後の手・本番の suggested_*／decision_source）
//     （R3 資料の道は、期待の手そのもの＝印 movein_doc_route が R3 の分かれ道の答え）
//   期待の手: 印 movein_doc_route（brain.material_marks・AIX_MOVEIN_DOC_ROUTE が効く回だけ付く）の 1〜7 を
//     app/lib/movein-doc-route.ts の表 MOVEIN_CASE_ROUTE で道（about＝①物件について／mgmt＝②管理会社に確かめて確認した）にする。
//     9＝場面は入居日だが資料を読めていない（期待なし）。印が無い＝スイッチ off の回（期待なし・読み手どうしの食い違いだけ数える）。
//   手の寄せ方（字は出さない・鍵の名だけ）:
//     about＝AIX 物件確認した・about_move_in／mgmt_aix＝AIX 物件確認した・mgmt_move_in／promise＝確認の約束の返信（2段:check・two_stage_promise(check_question)）
//     reply＝返信／pcr_nocp＝物件確認した・細目なし（本番の記録に多い）／other_aix＝ほかの AIX（見積・空室 等・鍵でない字も）／other_promise＝ほかの約束（2段:見積 等）
//     道: about→about／mgmt_aix・promise→mgmt（②は「先に確認の約束の返信」も同じ道・3b053f2f）／ほかはそのまま別の手
//   形（決まり8 ①）: 分かれ道ごとの数え（場合分け）。どの分かれ道も「その番の手が1つ」に合流する。
import { MOVEIN_CASE_ROUTE, MOVEIN_DOC_ROUTE_MARK, type MoveInCase, type MoveInRoute } from "../../app/lib/movein-doc-route";

export type MoveInHand = "about" | "mgmt_aix" | "promise" | "reply" | "pcr_nocp" | "other_aix" | "other_promise" | "none";
export type HandRoute = MoveInRoute | "reply" | "other" | "none";
export const MOVEIN_HANDS: readonly MoveInHand[] = ["about", "mgmt_aix", "promise", "reply", "pcr_nocp", "other_aix", "other_promise", "none"];
export const MOVEIN_HAND_JA: Readonly<Record<MoveInHand, string>> = {
  about: "①物件について（about_move_in）",
  mgmt_aix: "②管理会社に確認した（mgmt_move_in）",
  promise: "②確認の約束の返信",
  reply: "返信",
  pcr_nocp: "物件確認した（細目なし）",
  other_aix: "ほかの AIX（種類なし・鍵でない字も）",
  other_promise: "ほかの約束",
  none: "手なし",
};
export const READERS = ["R1", "R2", "R4"] as const;
export type Reader = (typeof READERS)[number];
export const READER_JA: Readonly<Record<Reader, string>> = { R1: "R1 場面の証拠", R2: "R2 ブレインの最初の答え", R4: "R4 出口" };

export function routeOfHand(h: MoveInHand): HandRoute {
  if (h === "about") return "about";
  if (h === "mgmt_aix" || h === "promise") return "mgmt";
  if (h === "reply") return "reply";
  if (h === "none") return "none";
  return "other";
}

const MOVEIN_KEYS = ["about_move_in", "mgmt_move_in"] as const;
const KEY_RE = /^[a-z][a-z0-9_]*$/;
/** check_pattern の字 → 入居日の鍵（字のまま鍵なら鍵・鍵でない字の中に入居日の鍵が1つだけあれば loose でそれ） */
function moveInKeyOf(cp: unknown): { key: (typeof MOVEIN_KEYS)[number] | null; loose: boolean; present: boolean } {
  const s = typeof cp === "string" ? cp.trim() : "";
  if (!s) return { key: null, loose: false, present: false };
  if ((MOVEIN_KEYS as readonly string[]).includes(s)) return { key: s as (typeof MOVEIN_KEYS)[number], loose: false, present: true };
  if (KEY_RE.test(s)) return { key: null, loose: false, present: true };
  const hits = MOVEIN_KEYS.filter((k) => s.includes(k));
  return hits.length === 1 ? { key: hits[0], loose: true, present: true } : { key: null, loose: false, present: true };
}
const handOfKey = (k: (typeof MOVEIN_KEYS)[number]): MoveInHand => (k === "about_move_in" ? "about" : "mgmt_aix");

/** R1: 場面の証拠（{ scene, candidate, check_pattern }）の手 */
export function handOfSceneEvidence(se: unknown): MoveInHand {
  const o = se && typeof se === "object" ? (se as Record<string, unknown>) : null;
  if (!o) return "none";
  const k = moveInKeyOf(o.check_pattern);
  if (k.key) return handOfKey(k.key);
  if (o.candidate === "property_check_result") return k.present ? "other_aix" : "pcr_nocp";
  return o.candidate ? "other_aix" : "none";
}

/** 手と「鍵でない字だった」印（R2 の aix・check_pattern の欄に文が入る番がある） */
export type HandRead = { hand: MoveInHand; loose: boolean };

/** R2: ブレインの最初の答え（raw: { reply_mode, aix, check_pattern }） */
export function handOfRaw(raw: unknown): HandRead {
  const o = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : null;
  if (!o) return { hand: "none", loose: false };
  const mode = String(o.reply_mode ?? "").trim();
  if (mode === "auto_reply" || mode === "reply" || mode === "draft") return { hand: "reply", loose: false };
  const aix = typeof o.aix === "string" ? o.aix.trim() : "";
  // reply_mode が空で aix がある答えは AIX と読む（実物 2件）。aix でも種類が空なら「ほかの AIX（種類なし）」
  if (mode !== "aix" && !(mode === "" && aix)) return { hand: mode ? "other_aix" : "none", loose: false };
  if (aix && !KEY_RE.test(aix)) return { hand: "other_aix", loose: true };
  if (aix !== "property_check_result") return { hand: "other_aix", loose: false };
  const k = moveInKeyOf(o.check_pattern);
  if (k.key) return { hand: handOfKey(k.key), loose: k.loose };
  return { hand: k.present ? "other_aix" : "pcr_nocp", loose: k.present && !KEY_RE.test(String(o.check_pattern)) };
}

/** path.code の1つの手（「2択（A｜B）」の中身の1つ） */
function handOfCodePart(c: string): MoveInHand {
  const s = c.trim();
  if (/^2段:check\b/.test(s)) return "promise";
  if (/^2段:/.test(s)) return "other_promise";
  if (/^AIX:property_check_result\/about_move_in\b/.test(s)) return "about";
  if (/^AIX:property_check_result\/mgmt_move_in\b/.test(s)) return "mgmt_aix";
  if (/^AIX:property_check_result\s*$/.test(s)) return "pcr_nocp";
  if (/^AIX(?::|$)/.test(s)) return "other_aix"; // 「2択（AIX｜2段:check）」の種類の無い AIX も
  if (/^返信/.test(s)) return "reply";
  return "none";
}

/** R4（試験）: 出口の手（path.code）。「2択（A｜B）」は1つ目（AIX の側）を手にし choice で印 */
export function handOfExamExit(path: unknown): { hand: MoveInHand; choice: boolean } {
  const code = path && typeof path === "object" ? String((path as Record<string, unknown>).code ?? "") : "";
  const m = /^2択（(.+?)｜(.+)）$/.exec(code.trim());
  if (m) return { hand: handOfCodePart(m[1]), choice: true };
  return { hand: handOfCodePart(code), choice: false };
}

/** R4（本番）: brain_decision_logs の出口（suggested_reply_mode・suggested_action・suggested_check_pattern・decision_source） */
export function handOfProdExit(r: { suggested_reply_mode?: string | null; suggested_action?: string | null; suggested_check_pattern?: string | null; decision_source?: string | null }): MoveInHand {
  const mode = String(r.suggested_reply_mode ?? "").trim();
  const src = String(r.decision_source ?? "");
  if (mode !== "aix") {
    if (/two_stage_promise\(check_question\)|two_stage_promise\(check\)/.test(src)) return "promise";
    if (/two_stage_promise\(/.test(src)) return "other_promise";
    return mode ? "reply" : "none";
  }
  const act = String(r.suggested_action ?? "").trim();
  if (act !== "property_check_result") return act ? "other_aix" : "none";
  const k = moveInKeyOf(r.suggested_check_pattern);
  if (k.key) return handOfKey(k.key);
  return k.present ? "other_aix" : "pcr_nocp";
}

/** 期待の手: 印 movein_doc_route（1〜7→表の道・9→資料なし・無い→スイッチ off の回） */
export type Expect = { key: string; case: MoveInCase | 9 | null; route: MoveInRoute | null };
export function expectOfMark(marks: unknown): Expect {
  const v = marks && typeof marks === "object" ? Number((marks as Record<string, unknown>)[MOVEIN_DOC_ROUTE_MARK]) : NaN;
  if (Number.isInteger(v) && v >= 1 && v <= 7) { const c = v as MoveInCase; return { key: String(c), case: c, route: MOVEIN_CASE_ROUTE[c].route }; }
  if (v === 9) return { key: "9", case: 9, route: null };
  return { key: "none", case: null, route: null };
}

/** 1つの番（試験の答案か本番の判断の1行）。R2 が無い（本番）時は null */
export type MoveInRow = { id: string; expect: Expect; hands: Record<Reader, MoveInHand | null>; loose?: boolean; choice?: boolean; ok?: boolean | null };

/** 試験の結果の1行 → 番（場面が S2_move_in でない・読めない行は null） */
export function rowFromExamResult(r: unknown): MoveInRow | null {
  const o = r && typeof r === "object" ? (r as Record<string, unknown>) : null;
  if (!o) return null;
  const trace = o.trace && typeof o.trace === "object" ? (o.trace as Record<string, unknown>) : null;
  const se = trace?.scene_evidence as Record<string, unknown> | undefined;
  if (!se || se.scene !== "S2_move_in") return null;
  const brain = o.brain && typeof o.brain === "object" ? (o.brain as Record<string, unknown>) : null;
  const raw = handOfRaw(o.raw);
  const exit = handOfExamExit(o.path);
  const ok = o.path && typeof o.path === "object" ? !!(o.path as Record<string, unknown>).ok : null;
  return { id: String(o.id ?? "?"), expect: expectOfMark(brain?.material_marks), hands: { R1: handOfSceneEvidence(se), R2: o.raw ? raw.hand : null, R4: exit.hand }, loose: raw.loose, choice: exit.choice, ok };
}

/** 答案の重なりを外す鍵（同じ回の同じ問題の同じ回数） */
export const examRowKey = (r: { label?: unknown; id?: unknown; rep?: unknown }): string => `${String(r.label ?? "")}|${String(r.id ?? "")}|${String(r.rep ?? "")}`;

export type ReaderCount = { agree: number; mismatch: number; missing: number; byHand: Partial<Record<MoveInHand, number>> };
export type CaseCount = {
  key: string; n: number; readers: Record<Reader, ReaderCount>;
  /** 期待のある番: 読み手が全部（ある物だけ）期待の道と同じ */ allAgree: number;
  /** R1 と出口の道が違う番（期待が無くても数える＝潜む食い違い） */ r1VsExit: number;
  /** R2 と出口の道が違う番 */ r2VsExit: number;
  ids: Record<string, number>; ok: number; choice: number; loose: number;
  /** R1 の手 → 出口の手 の組の数（「about→promise」の形・どこで食い違うかを見る） */ pairs: Record<string, number>;
};
export type MoveInAgreement = { total: number; cases: CaseCount[]; mismatchWithExpect: number; withExpect: number };

const emptyReader = (): ReaderCount => ({ agree: 0, mismatch: 0, missing: 0, byHand: {} });
/** 分かれ道の並び（表の 1〜7 → 資料なし 9 → 印なし） */
export const CASE_KEYS: readonly string[] = ["1", "2", "3", "4", "5", "6", "7", "9", "none"];

/** 番を分かれ道ごとに数える。期待のある番の読み手は「期待の道と同じか」、期待の無い番は byHand だけ数える */
export function moveInAgreementOf(rows: readonly MoveInRow[]): MoveInAgreement {
  const by = new Map<string, CaseCount>();
  let mismatchWithExpect = 0, withExpect = 0;
  for (const r of rows) {
    const k = r.expect.key;
    const c = by.get(k) ?? { key: k, n: 0, readers: { R1: emptyReader(), R2: emptyReader(), R4: emptyReader() }, allAgree: 0, r1VsExit: 0, r2VsExit: 0, ids: {}, ok: 0, choice: 0, loose: 0, pairs: {} };
    c.n++;
    c.ids[r.id] = (c.ids[r.id] ?? 0) + 1;
    if (r.ok) c.ok++;
    if (r.choice) c.choice++;
    if (r.loose) c.loose++;
    let all = true, any = false;
    for (const rd of READERS) {
      const h = r.hands[rd];
      const rc = c.readers[rd];
      if (h === null) { rc.missing++; continue; }
      rc.byHand[h] = (rc.byHand[h] ?? 0) + 1;
      if (r.expect.route) {
        any = true;
        if (routeOfHand(h) === r.expect.route) rc.agree++; else { rc.mismatch++; all = false; }
      }
    }
    if (r.expect.route) { withExpect++; if (any && all) c.allAgree++; else mismatchWithExpect++; }
    const e = r.hands.R4;
    if (e !== null && r.hands.R1 !== null && routeOfHand(r.hands.R1) !== routeOfHand(e)) c.r1VsExit++;
    if (e !== null && r.hands.R1 !== null) { const pk = `${r.hands.R1}→${e}`; c.pairs[pk] = (c.pairs[pk] ?? 0) + 1; }
    if (e !== null && r.hands.R2 !== null && routeOfHand(r.hands.R2) !== routeOfHand(e)) c.r2VsExit++;
    by.set(k, c);
  }
  const cases = CASE_KEYS.filter((k) => by.has(k)).map((k) => by.get(k)!);
  return { total: rows.length, cases, mismatchWithExpect, withExpect };
}

const caseJa = (k: string): string => {
  if (k === "9") return "(9) 資料なし（場面は入居日・資料を読めていない）";
  if (k === "none") return "印なし（AIX_MOVEIN_DOC_ROUTE が効いていない回）";
  const c = Number(k) as MoveInCase;
  const row = MOVEIN_CASE_ROUTE[c];
  return `(${k}) ${row.label} → ${row.route === "about" ? "①物件について" : "②管理会社に確かめて確認した"}`;
};
const handsLine = (b: Partial<Record<MoveInHand, number>>): string =>
  MOVEIN_HANDS.filter((h) => b[h]).map((h) => `${MOVEIN_HAND_JA[h]} ${b[h]}`).join("・") || "—";

/** 読む人向けの行（問題の id と数だけ・本文は出さない） */
export function moveInAgreementLines(a: MoveInAgreement, o: { heading?: string } = {}): string[] {
  const out: string[] = [];
  out.push(o.heading ?? `[入居日の読み手の一致]（台帳 #2168 ①・LLM 0・DB 0）番 ${a.total}`);
  out.push(`- 期待のある番 ${a.withExpect}・そのうち食い違い（読み手のどれかが期待の道と違う）${a.mismatchWithExpect}`);
  for (const c of a.cases) {
    const ids = Object.entries(c.ids).sort((x, y) => y[1] - x[1]).map(([id, n]) => `${id} ${n}`).join("・");
    out.push(`■ ${caseJa(c.key)}: 番 ${c.n}（${ids}）・正解 ${c.ok}・R1 と出口が違う ${c.r1VsExit}・R2 と出口が違う ${c.r2VsExit}` + (c.key === "9" || c.key === "none" ? "" : `・全部が期待どおり ${c.allAgree}`));
    for (const rd of READERS) {
      const rc = c.readers[rd];
      const head = c.key === "9" || c.key === "none" ? "" : `一致 ${rc.agree}・食い違い ${rc.mismatch}｜`;
      out.push(`  - ${READER_JA[rd]}: ${head}${handsLine(rc.byHand)}${rc.missing ? `（記録なし ${rc.missing}）` : ""}`);
    }
    const pr = Object.entries(c.pairs).sort((x, y) => y[1] - x[1]).map(([k, n]) => `${k} ${n}`).join("・");
    if (pr) out.push(`  - R1→出口 の組: ${pr}`);
    if (c.choice || c.loose) out.push(`  - 出口が2択 ${c.choice}・R2 の欄が鍵でない字 ${c.loose}（字は出さない・手は近い鍵に寄せた）`);
  }
  return out;
}

// ─── ② 本番の S2_move_in の番（brain_decision_logs・全部の記録で1回・統括役 01/02）─────────────────────
//   試験の問題を本番の番から作る前の下見。R2 は本番に残らないので R1 と出口（R4）とスタッフが押した AIX だけ。
//   外す（順に見て最初の訳）: テスト用の会話（YUMA 等）→ 申込の後（turn-application-gate の線）→ 初回（番より前にこちらの通が無い）→ 今の入居日の5問の番
//   並べ: 竹内さんだけが書いた番 → 竹内さんと従業員 → 従業員だけ → 書き手なし（後の2時間にこちらの通が無い）→ 同じ順の中は古い順
export const MOVEIN_EXAM_IDS: readonly string[] = ["q041", "q057", "q059", "q554", "q429"];
export type ProdTurn = {
  decision8: string; conv8: string; turnAt: string;
  writers: readonly string[];
  /** 番より前にこちらの通が無い */ first: boolean;
  test: boolean;
  /** 申込の門の訳（null＝申込の前） */ gate: string | null;
  /** 今の入居日の5問のどれかと同じ番（同じ会話で2時間の内）＝その id */ examId: string | null;
  /** ほかの問題と同じ番（足す時に重ならないか見る） */ specId: string | null;
  r1: MoveInHand; exit: MoveInHand; staff: MoveInHand | null;
  /** 同じお客様の通（番）に付いた判断の数（読み直しで同じ番に判断が何本も付く・prodDedupe がまとめる） */ decisions?: number;
  /** 判断の時刻（brain_decision_logs.created_at）。番（その前の最後のお客様の通）と離れすぎた判断は外す（PROD_TURN_GAP_MAX_MIN） */ decisionAt?: string | null;
};

/**
 * 2027-01-02 作業員W1（#2168 ②の候補を問題にする時に見つけた取り違え）: 番は「判断の前の最後のお客様の通」で決めていたため、
 *   お客様の新しい通が無いまま後で付いた判断（読み直し・押下の前の下書き）を古い番に付けていた（判断 57a28d91 は番の6日後・番はお礼だけ）。
 *   番から判断までがこの分を超えたら、その番への判断ではないとみなして外す（本番の番の返事は遅くても数時間＝6時間で切る）
 */
export const PROD_TURN_GAP_MAX_MIN = 360;
/** 番から判断までの分（時刻が読めなければ null） */
export function prodTurnGapMin(t: Pick<ProdTurn, "turnAt" | "decisionAt">): number | null {
  const a = Date.parse(t.turnAt), b = Date.parse(String(t.decisionAt ?? ""));
  return Number.isFinite(a) && Number.isFinite(b) ? Math.round((b - a) / 60_000) : null;
}

/** 同じ番（会話と番の時刻が同じ）の判断を1つにまとめる（最初の判断を残し、数を decisions に）。手は最初の判断の物 */
export function prodDedupe(ts: readonly ProdTurn[]): ProdTurn[] {
  const by = new Map<string, ProdTurn>();
  for (const t of [...ts].sort((a, b) => a.turnAt.localeCompare(b.turnAt))) {
    const k = `${t.conv8}|${t.turnAt}`;
    const had = by.get(k);
    if (had) { had.decisions = (had.decisions ?? 1) + 1; if (!had.staff && t.staff) had.staff = t.staff; continue; }
    by.set(k, { ...t, decisions: 1 });
  }
  return [...by.values()];
}

export function prodExcludeReason(t: Pick<ProdTurn, "test" | "gate" | "first" | "examId"> & Partial<Pick<ProdTurn, "turnAt" | "decisionAt">>): string | null {
  if (t.test) return "テスト用の会話";
  if (t.gate) return "申込の後";
  if (t.first) return "初回";
  if (t.examId) return `今の5問（${t.examId}）`;
  const gap = t.turnAt ? prodTurnGapMin({ turnAt: t.turnAt, decisionAt: t.decisionAt ?? null }) : null;
  if (gap !== null && gap > PROD_TURN_GAP_MAX_MIN) return `判断が番から離れている（${Math.round(gap / 60)}時間）`;
  return null;
}

/** 書き手の順（0 竹内さんだけ・1 竹内さんと従業員・2 従業員だけ・3 書き手なし） */
export function prodWriterRank(writers: readonly string[]): number {
  const t = writers.includes("takeuchi"), e = writers.some((w) => w !== "takeuchi");
  return t && !e ? 0 : t ? 1 : e ? 2 : 3;
}
export const WRITER_RANK_JA = ["竹内さんだけ", "竹内さんと従業員", "従業員だけ", "書き手なし"] as const;

/** スタッフが押した AIX（actual_aix_type・actual_check_pattern）の手。押していなければ null */
export function staffHandOf(aix: string | null | undefined, cp: string | null | undefined): MoveInHand | null {
  const a = String(aix ?? "").trim();
  if (!a) return null;
  if (a !== "property_check_result") return "other_aix";
  const k = moveInKeyOf(cp);
  return k.key ? handOfKey(k.key) : k.present ? "other_aix" : "pcr_nocp";
}

/** 残す番を並べる（竹内さんの番を先・同じ順の中は古い順） */
export function prodOrder(ts: readonly ProdTurn[]): ProdTurn[] {
  return [...ts].sort((a, b) => prodWriterRank(a.writers) - prodWriterRank(b.writers) || a.turnAt.localeCompare(b.turnAt));
}

/** ② の行（会話は頭8字・時刻は日まで・本文は出さない） */
export function prodTurnLines(rawTurns: readonly ProdTurn[]): string[] {
  const out: string[] = [];
  const all = prodDedupe(rawTurns);
  const reasons = new Map<string, number>();
  const kept: ProdTurn[] = [];
  for (const t of all) { const r = prodExcludeReason(t); if (r) reasons.set(r.replace(/（.*）$/, ""), (reasons.get(r.replace(/（.*）$/, "")) ?? 0) + 1); else kept.push(t); }
  const ord = prodOrder(kept);
  const byRank = [0, 1, 2, 3].map((k) => ord.filter((t) => prodWriterRank(t.writers) === k).length);
  out.push(`[本番の S2_move_in の番]（台帳 #2168 ②・brain_decision_logs の全部の記録・LLM 0）判断 ${rawTurns.length}・同じ番をまとめて 番 ${all.length}・外す ${all.length - kept.length}（${[...reasons].map(([k, n]) => `${k} ${n}`).join("・") || "なし"}）・残す ${kept.length}`);
  out.push(`- 残す番の書き手: ${WRITER_RANK_JA.map((j, i) => `${j} ${byRank[i]}`).join("・")}・会話 ${new Set(kept.map((t) => t.conv8)).size}`);
  const cross = new Map<string, number>();
  for (const t of kept) { const k = `R1 ${MOVEIN_HAND_JA[t.r1]}／出口 ${MOVEIN_HAND_JA[t.exit]}／押した ${t.staff ? MOVEIN_HAND_JA[t.staff] : "なし"}`; cross.set(k, (cross.get(k) ?? 0) + 1); }
  out.push(`- 残す番の R1 と出口と押した AIX: ${[...cross].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join("／")}`);
  out.push(`- R1 と出口の道が違う ${kept.filter((t) => routeOfHand(t.r1) !== routeOfHand(t.exit)).length}・R1 が ①（about_move_in）${kept.filter((t) => t.r1 === "about").length}`);
  for (const t of ord) out.push(`  - ${WRITER_RANK_JA[prodWriterRank(t.writers)]} ${t.conv8} ${t.turnAt.slice(0, 10)} 判断 ${t.decision8}${(t.decisions ?? 1) > 1 ? `（ほか ${(t.decisions ?? 1) - 1}）` : ""}: R1 ${t.r1}・出口 ${t.exit}・押した ${t.staff ?? "-"}${t.specId ? `・もう問題 ${t.specId}` : ""}`);
  return out;
}
