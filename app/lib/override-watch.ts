// app/lib/override-watch.ts — 毎朝の見張り①「上書きの検出」の純関数（読むだけ・本番の経路では呼ばない）
//
// 2026-12-10 作業員D（竹内さん 12/10「根本的な部分を改善する仕組みをつくる」・統括役）:
//   effba46a 22003 は、ブレインの答え（急ぎの気持ちを受け止めて約束を短く）が、✨の欄の「すべて上書き」と T3（ブレインが間に合わず）で
//   下書きに届かず、もう言った条件の言い直し・お客様の言葉のこだまになった。こうした「ブレインの答えを何が上書きしたか」を前日分で数え、上位を出す。
//   段は2つ:
//     判断の段: ブレインの LLM の答えを決め打ちの決まりが書き換えた（brain_decision_logs.digest.rw がある番・decision_source の家族）
//     文の段:   下書きがブレインの番の答え・決まりと食い違った（もう言った文 H1・1行目のこだま・ブレインが約束にしていない確認の約束）
//               → 何が上書きしたかを ヒントの欄（✨）＞ブレイン届かず（T3）＞最終の点検の直し＞書き手 の順で1つに決める
//     出口の段: 最終の点検の直しが文を消した（line_watch_turns.final_check.confidence.fc_removed）
import { auditDraftAgainstContract, type TurnContract } from "./turn-contract";

export type WatchTurn = {
  id: number;
  c8: string;
  caller: string | null;
  tier: string | null;
  draft: string;
  /** お客様の番の手前のスタッフの文（新しい順でなく古い→新しい・最後の2通を使う） */
  prevStaff: string[];
  /** 最終の点検が直した回数（final_check.revision_count） */
  fcRevisions: number;
  /** fc_removed の e（x=出口・w=理由のコード・r=消した文） */
  fcRemoved: Array<{ x: string; w?: string[]; r: string[] }>;
  brain: { ds: string | null; rw: string | null; rc: string | null } | null;
};

export type Override = { stage: "判断" | "文" | "出口"; by: string; what: string; id: number; c8: string; /** 判断の段の決め打ちの細かい型（decision_source の括弧の中） */ sub?: string | null };

/**
 * 実際の一手と合っている上書き（家族×細かい型ごとの一致率）。朝の報告から外す（--exclude-matched の時だけ・既定は外さない）。
 *   数え方: 元の答えが空の番は数えない・次の一手＝お客様の発言の後のスタッフの送信（返信が AIX の中身を手で書いた時はその AIX・約束→10分より後の AIX はルール側）
 *   2026-12-10 作業員D（30日 241番・scripts の突き合わせ）: rule:two_stage_promise は ルール 154・ブレイン 35・外れ 34・不明 18（竹内さん 15:1）。
 *     pickup_unless_ack 106:10・brought_both 31:16・check_question 12:1 → 外す。brought_estimate は 1:5（12番・不明5）で外さず見張る。
 */
export const MATCHED_OVERRIDES: ReadonlyArray<{ family: string; sub: string; rule: number; brain: number; n: number; at: string }> = [
  { family: "rule:two_stage_promise", sub: "pickup_unless_ack", rule: 106, brain: 10, n: 137, at: "2026-12-10" },
  { family: "rule:two_stage_promise", sub: "brought_both", rule: 31, brain: 16, n: 63, at: "2026-12-10" },
  { family: "rule:two_stage_promise", sub: "check_question", rule: 12, brain: 1, n: 17, at: "2026-12-10" },
];

/** decision_source の括弧の中（細かい型） */
export function dsSub(ds: string | null | undefined): string | null {
  const m = /\(([^)]*)\)?/.exec(String(ds ?? "")); return m ? m[1] || null : null;
}

/** 実際の一手と合っている上書きか（判断の段だけ） */
export function isMatchedOverride(o: Override, table = MATCHED_OVERRIDES): boolean {
  if (o.stage !== "判断") return false;
  const fam = o.by.replace(/^決め打ち:/, "");
  return table.some((x) => x.family === fam && x.sub === (o.sub ?? ""));
}

const ECHO_FIRST = /「[^」]{1,40}」とのこと|なのですね|ということですね|とのことですね/;
/** 挨拶の言い直しは数えない（竹内さんも毎回書く・90日 786番で 20） */
const GREETING_SAID = /お世話になっております|はじめまして|お時間頂きありがとうございました/;
const CONFIRM_PROMISE = /確認(?:させて|出来次第|でき次第|しご連絡)/;
const EMPTY_CONTRACT = { asks: [], leadWith: null, closeOnly: false, mustNot: [], proposals: [], alreadySaid: [], settled: [], feeling: { kind: null, acknowledge: false }, humanChecks: [], source: "ledger" } as unknown as TurnContract;

/** decision_source の家族（no_aix: の頭と括弧の中を外す） */
export function dsFamily(ds: string | null | undefined): string {
  return String(ds ?? "").replace(/^no_aix:/, "").replace(/\(.*$/, "") || "?";
}

/** 文の段で何が上書きしたか */
export function textOverrider(t: Pick<WatchTurn, "caller" | "tier" | "fcRevisions">): string {
  if (t.caller === "manual_hint") return "ヒントの欄（✨）";
  if (t.tier === "T3") return "ブレイン届かず（T3）";
  if (t.fcRevisions > 0) return "書き手＋最終の点検の直し";
  return "書き手";
}

/** 1番の上書きを全部拾う */
export function detectOverrides(t: WatchTurn): Override[] {
  const out: Override[] = [];
  const base = { id: t.id, c8: t.c8 };
  if (t.brain?.rw) out.push({ ...base, stage: "判断", by: `決め打ち:${dsFamily(t.brain.ds)}`, what: t.brain.rw.slice(0, 60), sub: dsSub(t.brain.ds) });
  const draft = String(t.draft ?? "");
  if (draft.trim()) {
    const by = textOverrider(t);
    const h1 = t.prevStaff.length ? auditDraftAgainstContract(draft, EMPTY_CONTRACT, t.prevStaff.slice(-2)).filter((m) => m.startsWith("H1:") && !GREETING_SAID.test(m)) : [];
    for (const m of h1) out.push({ ...base, stage: "文", by, what: `もう言った文の言い直し ${m.slice(3)}` });
    const first = draft.split("\n").find((l) => l.trim()) ?? "";
    if (ECHO_FIRST.test(first)) out.push({ ...base, stage: "文", by, what: `1行目のこだま「${first.slice(0, 30)}」` });
    if (t.brain && t.brain.rc && t.brain.rc !== "promise" && !t.brain.rc.startsWith("aix:") && CONFIRM_PROMISE.test(draft)) out.push({ ...base, stage: "文", by, what: `ブレインは約束にしていない（${t.brain.rc}）のに確認の約束` });
  }
  for (const e of t.fcRemoved) if (e.r.length) out.push({ ...base, stage: "出口", by: `最終の点検の直し（${e.x}）`, what: `${(e.w ?? []).map((w) => w.replace(/:.*$/, "")).slice(0, 3).join("・")} で ${e.r.length}文` });
  return out;
}

export type WatchSummary = { turns: number; hitTurns: number; byStage: Record<string, number>; top: Array<{ by: string; n: number; ids: number[] }> };

export function summarizeOverrides(turns: number, all: Override[], topN = 5): WatchSummary {
  const byStage: Record<string, number> = {};
  const byBy = new Map<string, { n: number; ids: number[] }>();
  for (const o of all) {
    byStage[o.stage] = (byStage[o.stage] ?? 0) + 1;
    const k = `${o.stage}|${o.by}`; const v = byBy.get(k) ?? { n: 0, ids: [] }; v.n++; if (!v.ids.includes(o.id)) v.ids.push(o.id); byBy.set(k, v);
  }
  const top = [...byBy.entries()].map(([k, v]) => ({ by: k.replace("|", "・"), n: v.n, ids: v.ids.slice(0, 5) })).sort((a, b) => b.n - a.n).slice(0, topN);
  return { turns, hitTurns: new Set(all.map((o) => o.id)).size, byStage, top };
}

/** 朝の自己改善の報告に入れる1段 */
export function overrideReportLine(day: string, s: WatchSummary): string {
  if (!s.turns) return `【上書きの検出 ${day}】下書きのある番 0（数えられない）`;
  const st = ["判断", "文", "出口"].map((k) => `${k}${s.byStage[k] ?? 0}`).join("・");
  const top = s.top.slice(0, 3).map((x) => `${x.by} ${x.n}（例 ${x.ids.slice(0, 2).join(",")}）`).join("／");
  return `【上書きの検出 ${day}】下書きのある番 ${s.turns} のうちブレインの答えと食い違った番 ${s.hitTurns}（${st}）。上位: ${top || "なし"}`;
}

// ── 朝の1行（2026-12-12 作業員C2・竹内さん 12/12「最終チェックの部分もボトルネックになっていないか連動して確認するようにする」）──
//   前日の上書きの検出を毎朝の自己改善に1行で出す。出口（最終の点検の直し・wording_1002・regen）が判断の決め打ちより多い、
//   または出口の上書きがあった番が下書きのある番の半分を超えたら 🔴。記録だけ（本文・判断は変えない）。
//   スイッチ: OVERRIDE_WATCH_MORNING（既定 on・=off で止まる）
type Env = Record<string, string | undefined>;
export function overrideWatchMorningOn(env: Env = process.env): boolean {
  return String(env.OVERRIDE_WATCH_MORNING ?? "").trim().toLowerCase() !== "off";
}
/** 出口の上書きの番がこの割合を超えたら 🔴 */
export const OVERRIDE_EXIT_RED_RATIO = 0.5;

export type OverrideMorningVerdict = { red: boolean; why: string[]; exitTurns: number; exitTop: Array<{ by: string; n: number; ids: number[] }> };

export function overrideMorningVerdict(turns: number, all: Override[], ratio = OVERRIDE_EXIT_RED_RATIO): OverrideMorningVerdict {
  const exit = all.filter((o) => o.stage === "出口");
  const judge = all.filter((o) => o.stage === "判断").length;
  const exitTurns = new Set(exit.map((o) => o.id)).size;
  const why: string[] = [];
  if (exit.length > judge) why.push(`出口 ${exit.length} が判断 ${judge} より多い`);
  if (turns > 0 && exitTurns > turns * ratio) why.push(`出口の番 ${exitTurns} が下書きのある番 ${turns} の半分を超えた`);
  const m = new Map<string, { n: number; ids: number[] }>();
  for (const o of exit) { const k = o.by.replace(/^最終の点検の直し（(.*)）$/, "$1"); const v = m.get(k) ?? { n: 0, ids: [] }; v.n++; if (!v.ids.includes(o.id)) v.ids.push(o.id); m.set(k, v); }
  const exitTop = [...m.entries()].map(([by, v]) => ({ by, n: v.n, ids: v.ids.slice(0, 3) })).sort((a, b) => b.n - a.n).slice(0, 3);
  return { red: why.length > 0, why, exitTurns, exitTop };
}

/** 毎朝の自己改善の1行 */
export function overrideMorningLine(day: string, turns: number, all: Override[]): string {
  if (!turns) return `- 上書きの検出（${day}）: 下書きのある番 0（数えられない）`;
  const s = summarizeOverrides(turns, all);
  const v = overrideMorningVerdict(turns, all);
  const st = ["判断", "文", "出口"].map((k) => `${k}${s.byStage[k] ?? 0}`).join("・");
  const top = v.exitTop.map((x) => `${x.by} ${x.n}（例 ${x.ids.slice(0, 2).join(",")}）`).join("／") || "なし";
  return `- ${v.red ? "🔴 " : ""}上書きの検出（${day}）: 下書きのある番 ${turns} のうち食い違い ${s.hitTurns}（${st}）・出口の上位3: ${top}${v.red ? `｜${v.why.join("・")}` : ""}（watch-brain-override --list）`;
}
