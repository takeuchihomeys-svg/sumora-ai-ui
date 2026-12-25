// scripts/lib/rule-vs-brain.ts — 古い決め打ち（判断の段の上書き）と最終の点検の決まりを、今のブレインの答えと並べて、実際の一手（竹内さん・スタッフ）にどちらが合ったかを数える（純関数・DB/LLM なし）
//
// 2026-12-24 作業員W2（台帳 #1644 p1・統括役の頼み「下げの家族と最終の点検の決まりごとに、30日でブレインの答えが合う／決まりが合うを、竹内さんとスタッフの実際の番で数える表を毎晩。
//   ブレインの方が合う家族は下げの候補（台帳の行＋試験）」・12/23 の外れの層 166番のうち 上書き 27・最終の点検 28）。
//   元の数え方は 10/15 の scripts/audit-rest-1015.ts（#11/#12 規則の印ごと）と 12/10 作業員D の MATCHED_OVERRIDES（app/lib/override-watch.ts）。それを毎晩の表にして、候補を台帳へつなぐ。
//   ① 判断の段: brain_decision_logs の LLM の生の一手（digest.la）と最後の一手（suggested_action）が違う番＝決め打ちが勝った番。勝った決まり＝decision_source の最後の印（winnerSeg）。
//      実際の一手＝その判断の後（1分前から）・次のお客様の発言か12時間の早い方まで に押した AIX（最初の1つ）・無ければスタッフの手打ち＝返信・何もしなければ「何もせず」。
//      決まりが合う＝実際が最後の一手・ブレインが合う＝実際が生の一手・どちらでもない・何もせず。竹内さん本人の手打ちがある番は別にも数える（messages.staff_writer=takeuchi）。
//   ② 最終の点検の段: line_watch_turns.final_check.confidence.fc_removed の消した文（決まりのコードごと）が、実際に送った文に残っていたか（brain-override-ledger の judgeEdit）。
//      下書きを元に送った番だけ（draftBased）。残っていた＝決まりが外れ（ブレインの文が合う）・消えていた＝決まりが合う。
//   候補の線（私の判断・定数）: 決まった番（合う＋合う）10以上・ブレインが合う ≥ 決まりが合う×2・差 5以上・竹内さん本人の番で逆（決まりの方が多い）でない。
//   安全の決定論（OVERRIDE_LEDGER の safety＝個人情報・名前の取り違え 等）は候補にしない。
import { winnerSeg, ledgerOfDs, ledgerOfExit, judgeEdit, draftBased, OVERRIDE_LEDGER } from "./brain-override-ledger";

export type DecisionRowLite = { conversation_id: string; created_at: string; analyzed_msg_ts?: string | null; decision_source: string | null; suggested_action: string | null; la: string | null };
export type MsgLite = { conversation_id: string; sender: string; created_at: string; is_aix_generated?: boolean | null; staff_writer?: string | null };
export type AixLite = { conversation_id: string; aix_type: string | null; created_at: string };
export type StaffMove = { act: string; pressed: string[]; typed: number; takeuchi: boolean };

export const WINDOW_BEFORE_MS = 60_000;
export const WINDOW_MAX_MS = 12 * 3_600_000;
export const CAND = { minDecided: 10, ratio: 2, minGap: 5 } as const;

/** AIX の名の揃え（property_recommendation は property_send と同じ・空＝返信） */
export const actOf = (a: string | null | undefined): string => {
  const s = String(a ?? "").trim();
  return !s || s === "null" || s === "reply" ? "reply" : s.replace(/^property_recommendation$/, "property_send");
};

/** 判断の後の実際の一手（純）。msgs と aix はその会話の行（並びは問わない） */
export function staffMoveOf(t0: number, msgs: ReadonlyArray<MsgLite>, aix: ReadonlyArray<AixLite>): StaffMove {
  const nextCust = msgs.filter((m) => m.sender === "customer" && Date.parse(m.created_at) > t0).map((m) => Date.parse(m.created_at)).sort((a, b) => a - b)[0] ?? Infinity;
  const end = Math.min(t0 + WINDOW_MAX_MS, nextCust);
  const inWin = (t: number) => t >= t0 - WINDOW_BEFORE_MS && t <= end;
  const pressed = aix.filter((x) => inWin(Date.parse(x.created_at))).sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at)).map((x) => actOf(x.aix_type));
  const typed = msgs.filter((m) => m.sender === "staff" && !m.is_aix_generated && inWin(Date.parse(m.created_at)));
  return { act: pressed[0] ?? (typed.length ? "reply" : "nothing"), pressed, typed: typed.length, takeuchi: typed.some((m) => m.staff_writer === "takeuchi") };
}

/** 同じお客様の番の判断は最後の1つだけ（読み直し・作り直しで何度も判断する） */
export function lastPerTurn(rows: ReadonlyArray<DecisionRowLite>): DecisionRowLite[] {
  const m = new Map<string, DecisionRowLite>();
  for (const r of [...rows].sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at))) m.set(`${r.conversation_id}|${r.analyzed_msg_ts ?? r.created_at}`, r);
  return [...m.values()];
}

/** 勝った決まりの鍵: 家族（no_aix: と括弧を外す）と細かい型（括弧の中） */
export function ruleKeyOf(ds: string | null | undefined): { family: string; sub: string | null; ledger: string | null; safety: boolean } | null {
  const seg = winnerSeg(ds);
  if (seg === "llm") return null;
  const raw = String(ds ?? "").replace(/^no_aix:/, "").split("+").pop() ?? "";
  const sub = /\(([^)]*)\)/.exec(raw)?.[1] || null;
  const lr = ledgerOfDs(ds);
  return { family: seg, sub, ledger: lr ? `${lr.id} ${lr.name}`.slice(0, 80) : null, safety: !!lr?.safety };
}

export type Tally = { key: string; family: string; sub: string | null; ledger: string | null; safety: boolean; diff: number; ruleOk: number; brainOk: number; neither: number; nothing: number; tk: { diff: number; ruleOk: number; brainOk: number }; examples: string[] };
const emptyTally = (key: string, k: NonNullable<ReturnType<typeof ruleKeyOf>>): Tally => ({ key, family: k.family, sub: k.sub, ledger: k.ledger, safety: k.safety, diff: 0, ruleOk: 0, brainOk: 0, neither: 0, nothing: 0, tk: { diff: 0, ruleOk: 0, brainOk: 0 }, examples: [] });

/** ① 判断の段（純）: 生の一手と最後の一手が違う番だけを、勝った決まりの 家族(細かい型) と 家族 の両方で数える */
export function tallyDecisions(rows: ReadonlyArray<DecisionRowLite>, moveOf: (r: DecisionRowLite) => StaffMove): Tally[] {
  const by = new Map<string, Tally>();
  for (const r of lastPerTurn(rows)) {
    if (r.la == null) continue; // 生の一手が残っていない番は数えない（10/15 と同じ）
    const la = actOf(r.la), fin = actOf(r.suggested_action);
    if (la === fin) continue;
    const k = ruleKeyOf(r.decision_source);
    if (!k) continue;
    const mv = moveOf(r);
    for (const key of k.sub ? [`${k.family}(${k.sub})`, k.family] : [k.family]) {
      const t = by.get(key) ?? emptyTally(key, key === k.family ? { ...k, sub: null } : k);
      t.diff++;
      if (mv.act === "nothing") t.nothing++;
      else if (mv.act === fin || mv.pressed.includes(fin)) t.ruleOk++;
      else if (mv.act === la || mv.pressed.includes(la)) t.brainOk++;
      else t.neither++;
      if (mv.takeuchi) { t.tk.diff++; if (mv.act === fin) t.tk.ruleOk++; else if (mv.act === la) t.tk.brainOk++; }
      if (t.examples.length < 5) t.examples.push(`${r.conversation_id.slice(0, 8)} ${r.created_at.slice(5, 16)} ${la}→${fin} 実際 ${mv.act}`);
      by.set(key, t);
    }
  }
  return [...by.values()].sort((a, b) => b.diff - a.diff || a.key.localeCompare(b.key));
}

export type FcTurnLite = { id: number; draft: string; sent: string; removed: ReadonlyArray<{ x: string; w?: readonly string[] | null; r: readonly string[] }> };
export type FcTally = { code: string; ledger: string | null; safety: boolean; turns: number; judged: number; right: number; wrong: number; unsure: number; examples: number[] };

/** ② 最終の点検の段（純）: 消した文が送った文に残っていた（wrong＝決まりが外れ）／消えていた（right＝決まりが合う） */
export function tallyFinalCheck(turns: ReadonlyArray<FcTurnLite>): FcTally[] {
  const by = new Map<string, FcTally>();
  for (const t of turns) {
    if (!t.removed.length) continue;
    const based = !!t.sent.trim() && draftBased(t.draft, t.sent);
    for (const e of t.removed) {
      const codes = (e.w && e.w.length ? e.w : [e.x]).map((c) => String(c || "?"));
      const j = based ? judgeEdit(e.r, [], t.sent) : { right: 0, wrong: 0, unsure: 0 };
      for (const code of new Set(codes)) {
        const lr = ledgerOfExit(e.x);
        const f = by.get(code) ?? { code, ledger: lr ? `${lr.id} ${lr.name}`.slice(0, 80) : null, safety: !!lr?.safety, turns: 0, judged: 0, right: 0, wrong: 0, unsure: 0, examples: [] };
        f.turns++;
        if (based && j.right + j.wrong + j.unsure > 0) { f.judged++; f.right += j.right; f.wrong += j.wrong; f.unsure += j.unsure; if (j.wrong && f.examples.length < 5) f.examples.push(t.id); }
        by.set(code, f);
      }
    }
  }
  return [...by.values()].sort((a, b) => b.turns - a.turns || a.code.localeCompare(b.code));
}

export type RuleCandidate = { kind: "decision" | "final_check"; key: string; ledger: string | null; brain: number; rule: number; tkBrain: number | null; tkRule: number | null; why: string };
/** 下げの候補（純）: ブレインの方が実際に合う決まり。安全の決定論は外す */
export function demoteCandidates(dec: ReadonlyArray<Tally>, fc: ReadonlyArray<FcTally>, o = CAND): RuleCandidate[] {
  const out: RuleCandidate[] = [];
  for (const t of dec) {
    const decided = t.ruleOk + t.brainOk;
    if (t.safety || decided < o.minDecided || t.brainOk < o.ratio * t.ruleOk || t.brainOk - t.ruleOk < o.minGap) continue;
    if (t.tk.ruleOk > t.tk.brainOk) continue; // 竹内さん本人の番で逆＝候補にしない（be7569b1: 完成の判定は本人の番）
    out.push({ kind: "decision", key: t.key, ledger: t.ledger, brain: t.brainOk, rule: t.ruleOk, tkBrain: t.tk.brainOk, tkRule: t.tk.ruleOk,
      why: `30日 ぶつかった ${t.diff}番: ブレインが合う ${t.brainOk}・決め打ちが合う ${t.ruleOk}・どちらでもない ${t.neither}・何もせず ${t.nothing}（竹内さん本人 ${t.tk.brainOk} 対 ${t.tk.ruleOk}）` });
  }
  for (const f of fc) {
    const decided = f.right + f.wrong;
    if (f.safety || decided < o.minDecided || f.wrong < o.ratio * f.right || f.wrong - f.right < o.minGap) continue;
    out.push({ kind: "final_check", key: f.code, ledger: f.ledger, brain: f.wrong, rule: f.right, tkBrain: null, tkRule: null,
      why: `30日 消した番 ${f.turns}（判定 ${f.judged}）: 消した文が送った文に残った ${f.wrong}・消えた ${f.right}・中間 ${f.unsure}` });
  }
  // 家族と細かい型の両方が候補なら細かい型だけ（同じ番を2行にしない）
  const subFams = new Set(out.filter((c) => c.kind === "decision" && c.key.includes("(")).map((c) => c.key.replace(/\(.*$/, "")));
  return out.filter((c) => !(c.kind === "decision" && !c.key.includes("(") && subFams.has(c.key))).sort((a, b) => (b.brain - b.rule) - (a.brain - a.rule));
}

/** 台帳の題（同じ題の開いた行があれば足さない） */
export const candidateTitle = (c: RuleCandidate) => `古い決め打ちの下げの候補（${c.kind === "decision" ? "判断の段" : "最終の点検"}）: ${c.key}`.slice(0, 160);

/** 表の健全さの自己点検（純・悪い入力を止める）: 数の足し算・候補の線・安全の決定論が候補に入っていない */
export function tableProblems(dec: ReadonlyArray<Tally>, fc: ReadonlyArray<FcTally>, cands: ReadonlyArray<RuleCandidate>): string[] {
  const p: string[] = [];
  for (const t of dec) if (t.ruleOk + t.brainOk + t.neither + t.nothing !== t.diff) p.push(`${t.key}: 内訳の合計が ぶつかった番 と合わない`);
  for (const f of fc) if (f.judged > f.turns) p.push(`${f.code}: 判定が番より多い`);
  const safetyKeys = new Set([...dec.filter((t) => t.safety).map((t) => t.key), ...fc.filter((f) => f.safety).map((f) => f.code)]);
  for (const c of cands) if (safetyKeys.has(c.key)) p.push(`${c.key}: 安全の決定論が候補に入った`);
  if (!OVERRIDE_LEDGER.some((r) => r.safety)) p.push("台帳に安全の行が無い（brain-override-ledger の safety）");
  return p;
}

/** 流れの点検の事実（quality_daily rule_vs_brain の新しい1行・scripts/check-improve-flow.ts の ruleVsBrainFacts） */
export type RuleVsBrainFact = { night: string; cands: number; clash: number; decisions: number; problems: string[] };
/** 流れの点検の判定（純）: 無い＝？・2晩より古い＝赤（晩の仕事が止まった）・読んだ判断 0行／判断が千行以上なのにぶつかった番 0＝赤（鍵・digest.la が読めていない）・自己点検に問題＝赤 */
export function ruleVsBrainVerdict(r: RuleVsBrainFact | null | undefined, todayNight: string): { state: "ok" | "bad" | "unknown"; why: string } {
  if (!r) return { state: "unknown", why: "古い決め打ちとブレインの表（quality_daily rule_vs_brain）がまだ無い（晩の費用0の仕事に入った次の朝から）" };
  const age = (Date.parse(`${todayNight}T00:00:00Z`) - Date.parse(`${r.night}T00:00:00Z`)) / 86_400_000;
  if (!Number.isFinite(age)) return { state: "unknown", why: `表の晩の鍵が読めない（${r.night}）` };
  if (age > 2) return { state: "bad", why: `表の最後は ${r.night} の晩（${Math.round(age)}晩前）＝晩の仕事で止まっている` };
  if (r.decisions <= 0) return { state: "bad", why: `${r.night} の晩: 読んだ判断 0行＝読めていない（サーバーの鍵・RLS）` };
  if (r.decisions >= 1000 && r.clash === 0) return { state: "bad", why: `${r.night} の晩: 判断 ${r.decisions.toLocaleString("en-US")}行なのに ぶつかった番 0＝digest.la が読めていない見込み` };
  if (r.problems.length) return { state: "bad", why: `${r.night} の晩: 表の自己点検 ${r.problems.length}（${r.problems.slice(0, 2).join("／")}）` };
  return { state: "ok", why: `${r.night} の晩: 判断 ${r.decisions.toLocaleString("en-US")}・ぶつかった番 ${r.clash}・下げの候補 ${r.cands}${r.cands ? "（台帳の題「古い決め打ちの下げの候補…」）" : ""}` };
}
