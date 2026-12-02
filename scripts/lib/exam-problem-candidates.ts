// scripts/lib/exam-problem-candidates.ts — 本番の外れから試験の問題の候補を作る（純関数・LLM/DB なし）
//
// 2026-12-01 作業員C（統括役の頼み・竹内さん「質上げていくための仕組があれば取り入れて強化」）:
//   晩に、前の日の本番で竹内さん本人の一手とブレインの判断が合わなかった番を集め、申込の門・テスト用の会話・spec にもうある番を外して
//   「問題の候補」を exam-cache/problem-candidates-<日>.json に出す（台本は scripts/exam-problem-candidates.ts）。足すのは作業員C が朝に読んで正解を決めてから。
//   候補の行は会話の id8・時刻・場面・ブレインの道・正解の一手の案だけ（本文は出さない）。

/** 照らし（line_watch_turns）の行の要る所 */
export type WatchRow = {
  conversation_id: string; customer_turn_at: string; verdict: string | null; brain_action: string | null; brain_reply_mode: string | null; scene_key: string | null;
  verdict_detail: { staff_writer?: string; path?: string; staff_aix?: string[]; brain_aix?: string; aix_verdict?: string; staff_acts?: string[]; missing_acts?: string[] } | null;
};
/** 判断の記録（brain_decision_logs）の行の要る所＋その番の後のこちらの通の書き手 */
export type DecisionRow = {
  conversation_id: string; turn_at: string; suggested_action: string | null; suggested_reply_mode: string | null; actual_aix_type: string | null;
  matched: boolean | null; scene_key: string | null; writers: readonly string[];
};
export type Candidate = { conv8: string; conv: string; at: string; scene: string | null; brain: string; proposal: string[]; source: "watch" | "decision"; why: string };

const PROMISE_ACT_TO_STAGE: Record<string, string> = { pickup_promise: "2段:pickup", check_promise: "2段:check", estimate_promise: "2段:estimate", photo_promise: "2段:photo" };

/** ブレインの道を試験の符号で（AIX:<action>／返信） */
export function brainPathOf(replyMode: string | null | undefined, action: string | null | undefined): string {
  return replyMode === "aix" && action ? `AIX:${action}` : "返信";
}

/** 照らしの行 → 候補（竹内さんの番で道か中身が違った番だけ・無ければ null） */
export function candidateFromWatch(w: WatchRow): Candidate | null {
  const d = w.verdict_detail ?? {};
  if (d.staff_writer !== "takeuchi") return null;
  const brain = brainPathOf(w.brain_reply_mode, w.brain_action);
  const staffAix = (d.staff_aix ?? []).filter(Boolean);
  let why = "";
  if (d.path === "AIX" && w.brain_reply_mode !== "aix") why = "AIX の番を返信にした";
  else if (d.path === "返信" && w.brain_reply_mode === "aix") why = "返信の番を AIX にした";
  else if (d.path === "AIX" && staffAix.length && d.brain_aix && !staffAix.includes(d.brain_aix)) why = "AIX の種類が違う";
  else if (w.verdict === "different") why = "返信の中身が違う";
  else if ((d.missing_acts ?? []).length) why = `抜けた一手 ${(d.missing_acts ?? []).join("・")}`;
  if (!why) return null;
  let proposal: string[];
  if (d.path === "AIX") proposal = staffAix.length ? staffAix.map((a) => `AIX:${a}`) : ["AIX"];
  else {
    const stages = (d.staff_acts ?? []).map((a) => PROMISE_ACT_TO_STAGE[a]).filter((x): x is string => !!x);
    proposal = stages.length ? [...new Set(stages)] : ["返信"];
  }
  return { conv8: w.conversation_id.slice(0, 8), conv: w.conversation_id, at: w.customer_turn_at, scene: w.scene_key, brain, proposal, source: "watch", why };
}

/** 判断の記録の行 → 候補（matched=false・竹内さんだけが書いた番・押した AIX がある番だけ） */
export function candidateFromDecision(b: DecisionRow): Candidate | null {
  if (b.matched !== false || !b.actual_aix_type) return null;
  if (!b.writers.includes("takeuchi") || b.writers.includes("employee")) return null;
  const brain = brainPathOf(b.suggested_reply_mode, b.suggested_action);
  const proposal = [`AIX:${b.actual_aix_type}`];
  if (brain === proposal[0]) return null;
  return { conv8: b.conversation_id.slice(0, 8), conv: b.conversation_id, at: b.turn_at, scene: b.scene_key, brain, proposal, source: "decision", why: brain === "返信" ? "AIX の番を返信にした" : "AIX の種類が違う" };
}

/** 同じ番（会話×時刻の差 withinMs 以内）を1つに・spec にもうある番を外す */
export function dedupeCandidates(cands: ReadonlyArray<Candidate>, spec: ReadonlyArray<{ conv: string; at: string }>, withinMs = 2 * 3600_000): Candidate[] {
  const t = (s: string) => Date.parse(s);
  const near = (a: { conv: string; at: string }, b: { conv: string; at: string }) => a.conv === b.conv && Math.abs(t(a.at) - t(b.at)) < withinMs;
  const out: Candidate[] = [];
  for (const c of [...cands].sort((a, b) => (a.source === b.source ? 0 : a.source === "watch" ? -1 : 1))) {
    if (spec.some((s) => near(s, c))) continue;
    if (out.some((o) => near(o, c))) continue;
    out.push(c);
  }
  return out.sort((a, b) => a.at.localeCompare(b.at));
}

/** JST の前の日の [始め, 終わり)（ISO） */
export function jstPrevDayRange(nowMs: number, days = 1): { day: string; from: string; to: string } {
  const jst = new Date(nowMs + 9 * 3600_000);
  const todayStartUtc = Date.UTC(jst.getUTCFullYear(), jst.getUTCMonth(), jst.getUTCDate()) - 9 * 3600_000;
  const from = todayStartUtc - days * 86_400_000;
  return { day: new Date(from + 9 * 3600_000).toISOString().slice(0, 10), from: new Date(from).toISOString(), to: new Date(todayStartUtc).toISOString() };
}
