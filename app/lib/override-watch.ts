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
import { stagedOnGlobal } from "./staged-global"; // 2026-12-16 W1（stage-coverage）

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
//   前日の上書きの検出を毎朝の自己改善に1行で出す。出口・判断・文の数はそのまま出し、
//   🔴 は「実際に送った文から離れた出口の数」で付ける（竹内さん 12/12 の答え①: 出口の数だけで赤にすると正しい直しでも赤になる）。
//   離れたの判定は決定論（exitDrift）: 最終の点検・出口が消した文の要の語句が、その番の実送信にあるのに、点検後の下書きから消えた／
//   絵文字を外した文に一番近い実送信の文に絵文字がある。実送信がまだ無い番は「数えられない」に分ける（前日分は翌朝に数える）。
//   線の合わせ（12/09〜12/11 の出口25件・作業員C2 の目の判定 正しく13・悪く5・変わらない7）:
//     離れた＝3件（#22230 見積の「最大限割引・作成」・#22321 「申込」×2）。どれも目の判定で悪く。正しく・変わらないに当たった物は0。
//     目で悪くとした残り2件は決定論では拾わない: #22003（地名「大国町」→「大国」。実送信は条件を言い直していない）・#21886（絵文字。近い実送信の文が無い）
//   記録だけ（本文・判断は変えない）。スイッチ: OVERRIDE_WATCH_MORNING（既定 on・=off で止まる）
type Env = Record<string, string | undefined>;
export function overrideWatchMorningOn(env: Env = process.env): boolean {
  return stagedOnGlobal("OVERRIDE_WATCH_MORNING", env, { kind: "all" }); // 2026-12-16 W1: 段で読む（既定 all＝今まで通り on・=off で止まる・stage-coverage）
}
/** 離れた出口がこの数以上で 🔴 */
export const OVERRIDE_DRIFT_RED_MIN = 1;

/** 1番の出口の材料（点検後の下書き・その番の実送信・出口が消した文） */
export type ExitDriftInput = { id: number; draft: string; staff: string[]; entries: Array<{ x: string; r: string[] }> };
export type ExitDrift = { id: number; judged: boolean; drifted: Array<{ x: string; why: string }> };

const EMOJI_RE = /\p{Extended_Pictographic}/u;
const nz = (s: string) => String(s ?? "").normalize("NFKC");
/** どの番にも出る語（要の語にしない） */
export const DRIFT_GENERIC = new Set(["本日", "明日", "何卒", "確認", "連絡", "確認出来次第", "出来次第", "宜", "願", "致", "頂", "送", "部屋", "様"]);
/** 要の語句: 漢字・カタカナ・英数の並び（2字以上）。数字だけ・英字だけで3字未満・一般の語は外す */
export function driftKeyPhrases(s: string): string[] {
  const runs = nz(s).match(/[一-鿿々ァ-ヺー0-9A-Za-z]+/g) ?? [];
  const out = new Set<string>();
  for (const w of runs) {
    if (w.length < 2 || DRIFT_GENERIC.has(w) || /^[0-9]+$/.test(w)) continue;
    if (/^[0-9A-Za-z]+$/.test(w) && w.length < 3) continue;
    out.add(w);
  }
  return [...out];
}
const sentencesOf = (s: string) => nz(s).split(/[\n。]|(?<=！！)|(?<=!!)/).map((x) => x.trim()).filter(Boolean);
const bareOf = (s: string) => nz(s).replace(/\p{Extended_Pictographic}|️|[\s！!？?、。・〜～]/gu, "");
function dice(a: string, b: string): number {
  const bg = (s: string) => { const m = new Map<string, number>(); for (let i = 0; i < s.length - 1; i++) { const k = s.slice(i, i + 2); m.set(k, (m.get(k) ?? 0) + 1); } return m; };
  const A = bg(a), B = bg(b); let inter = 0, na = 0, nb = 0;
  for (const v of A.values()) na += v; for (const v of B.values()) nb += v;
  for (const [k, v] of A) inter += Math.min(v, B.get(k) ?? 0);
  return na + nb ? (2 * inter) / (na + nb) : 0;
}
/** 一番近い文（近さ 0.5 以上だけ） */
function nearest(target: string, sents: string[]): string | null {
  const t = bareOf(target); let best: string | null = null, bs = 0.5;
  for (const s of sents) { const d = dice(t, bareOf(s)); if (d >= bs) { bs = d; best = s; } }
  return best;
}

/** 1番の出口が実送信から離れたか（決定論） */
export function exitDrift(t: ExitDriftInput): ExitDrift {
  const staffAll = t.staff.map(nz).join("\n");
  if (!staffAll.trim()) return { id: t.id, judged: false, drifted: [] };
  const draft = nz(t.draft);
  const staffSents = t.staff.flatMap(sentencesOf);
  const draftSents = sentencesOf(t.draft);
  const drifted: ExitDrift["drifted"] = [];
  for (const e of t.entries) {
    const why: string[] = [];
    for (const r of e.r) {
      for (const p of driftKeyPhrases(r)) if (staffAll.includes(p) && !draft.includes(p) && !why.includes(`語「${p}」`)) why.push(`語「${p}」`);
      if (EMOJI_RE.test(r)) {
        const st = nearest(r, staffSents); const dr = nearest(r, draftSents);
        if (st && EMOJI_RE.test(st) && !(dr && EMOJI_RE.test(dr)) && !why.includes("絵文字")) why.push("絵文字");
      }
    }
    if (why.length) drifted.push({ x: e.x, why: why.slice(0, 3).join("・") });
  }
  return { id: t.id, judged: true, drifted };
}

export type OverrideMorningVerdict = { red: boolean; drifted: number; driftTurns: number[]; unjudged: number; exitTurns: number; exitTop: Array<{ by: string; n: number; ids: number[] }>; why: string[] };

export function overrideMorningVerdict(all: Override[], exits: ExitDriftInput[] = [], redMin = OVERRIDE_DRIFT_RED_MIN): OverrideMorningVerdict {
  const exit = all.filter((o) => o.stage === "出口");
  const exitTurns = new Set(exit.map((o) => o.id)).size;
  const m = new Map<string, { n: number; ids: number[] }>();
  for (const o of exit) { const k = o.by.replace(/^最終の点検の直し（(.*)）$/, "$1"); const v = m.get(k) ?? { n: 0, ids: [] }; v.n++; if (!v.ids.includes(o.id)) v.ids.push(o.id); m.set(k, v); }
  const exitTop = [...m.entries()].map(([by, v]) => ({ by, n: v.n, ids: v.ids.slice(0, 3) })).sort((a, b) => b.n - a.n).slice(0, 3);
  const ds = exits.filter((e) => e.entries.some((x) => x.r.length)).map(exitDrift);
  const why: string[] = [];
  let drifted = 0;
  for (const d of ds) for (const x of d.drifted) { drifted++; if (why.length < 3) why.push(`#${d.id} ${x.x} ${x.why}`); }
  const driftTurns = ds.filter((d) => d.drifted.length).map((d) => d.id);
  return { red: drifted >= redMin, drifted, driftTurns, unjudged: ds.filter((d) => !d.judged).length, exitTurns, exitTop, why };
}

/** 毎朝の自己改善の1行 */
export function overrideMorningLine(day: string, turns: number, all: Override[], exits: ExitDriftInput[] = []): string {
  if (!turns) return `- 上書きの検出（${day}）: 下書きのある番 0（数えられない）`;
  const s = summarizeOverrides(turns, all);
  const v = overrideMorningVerdict(all, exits);
  const st = ["判断", "文", "出口"].map((k) => `${k}${s.byStage[k] ?? 0}`).join("・");
  const top = v.exitTop.map((x) => `${x.by} ${x.n}（例 ${x.ids.slice(0, 2).join(",")}）`).join("／") || "なし";
  return `- ${v.red ? "🔴 " : ""}上書きの検出（${day}）: 下書きのある番 ${turns} のうち食い違い ${s.hitTurns}（${st}）・出口の上位3: ${top}｜実際に送った文から離れた出口 ${v.drifted}${v.unjudged ? `（実送信なしで数えられない番 ${v.unjudged}）` : ""}${v.why.length ? `: ${v.why.join("／")}` : ""}（watch-brain-override --list）`;
}
