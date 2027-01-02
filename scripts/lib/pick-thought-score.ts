// scripts/lib/pick-thought-score.ts — 試験のブレインの予想（exam-pick の控え）を、1本だけ on の組（one-only）の結果と照らし、根拠にした第2の竹内の考えを採点する（純関数・LLM 0・DB 0・ファイル 0）
//
// 2027-01-02 作業員W1（#2235・統括役の頼み B・竹内さん 01/02 17時台の決め KB 56470b45・cb9a0410「試験のブレインは…第2の竹内と協力・足りない部分は強化」）
// 理解の書面（CLAUDE.md 8）:
//   ① 形: 順に行う手（晩の予想の控え pick-<晩>.json を読む → 外れ1番ごとに、予想したスイッチの1本ずつの組の結果と照らす → 根拠の考え×番で1回ずつ数える → 控えに足す → 表の数へ）。
//      1番ごとの照らしは分かれ道: 当たり（予想したスイッチのどれかで「良くなった」かつ確か）／外れ（比べられた＝同じ・悪くなった かつ確かで、どの予想も直さなかった）／
//      数えない（予想なし＝picks が空・組が無い＝予想したスイッチの組がその晩に無い・比べられない＝組はあるがその問題を比べていない・確かめ直せていない）。合流は考えごとの足し算。
//   ② 前提: 入口＝統括役の型（scripts/lib/exam-pick.ts の PickFile・MissPick・PickRef）と 1本ずつの組の控え（scripts/lib/one-only.ts の OneResult・ok の物だけ・同じ晩）。
//      同じ晩の同じスイッチを確かめ直した回は mergeOneResults と同じ決まり（確かな回を、比べられない・確かめ直せていない回で消さない）。
//      出口＝晩ごとの足し（控え <exam-cache>/exam-brain/thought-score.json・晩の名で置き換え＝2度数えない）と、表 takeuchi_thoughts の hit_n・miss_n・last_scored_at。
//      採点は晩が終わってから（今の晩より前の晩だけ・窓 7日）＝その晩の組が全部流れてから数える。
//   ③ 入れ物: 表の hit_n・miss_n は考えの試験（scripts/thought-exam.ts の控え scores.json の合計）と同じ列＝足した数を書く（この控え＋考えの試験の控え）。
//      outside_n（当てすぎ）は考えの試験だけの数（ここでは数えない・触らない）。
//      同じ晩に同じ考えが何度出ても、番（MissPick.turn・無ければ問題の id）ごとに1回（その番のどれかが当たりなら当たり・当たりが無く外れがあれば外れ）。
//   ④ 言い直し: 「試験のブレインが『この考えからこのスイッチで直る』と書いた予想が、翌晩までの1本ずつの組で本当に直ったかを、考えごとに番の数で数える」。
// テスト: scripts/lib/__tests__/pick-thought-score.test.ts
import type { MissPick, PickFile } from "./exam-pick";
import { mergeOneResults, type OneProblem, type OneResult } from "./one-only";

export type PickScoreWhy = "良くなった" | "比べて直らなかった" | "予想なし" | "組が無い" | "比べられない";
export const PICK_SCORE_WHYS: readonly PickScoreWhy[] = ["良くなった", "比べて直らなかった", "予想なし", "組が無い", "比べられない"];
export type PickVerdict = "hit" | "miss" | "unscored";
export type MissVerdict = { id: string; turn: string; v: PickVerdict; why: PickScoreWhy; sw: string | null; thoughts: string[] };
export type ThoughtAdd = { hit: number; miss: number };
export type NightScore = {
  night: string; basedOn: string; verdicts: MissVerdict[];
  /** 考え×番の1回ずつ */ pairs: Array<{ thought: string; turn: string; v: "hit" | "miss" }>;
  add: Record<string, ThoughtAdd>; counts: Record<PickScoreWhy, number>;
};
export type PickScoreLedger = { v: 1; nights: Record<string, { at: string; basedOn: string; add: Record<string, ThoughtAdd>; counts: Record<PickScoreWhy, number>; misses: number }> };
/** 窓（日）: 1本ずつの組の窓（ONE_WINDOW_DAYS）と同じ。古い晩の控えは数えない */
export const PICK_SCORE_WINDOW_DAYS = 7;
export const PICK_SCORE_FILE = "thought-score.json";

/** 番の鍵（MissPick.turn・無ければ問題の id） */
export const turnKeyOf = (m: Pick<MissPick, "id" | "turn">): string => (m.turn && String(m.turn).trim() ? String(m.turn).trim() : `q:${m.id}`);
/** 根拠の考えの id（refs の kind=thought・重ねない・並びは初めの順） */
export const thoughtRefsOf = (m: Pick<MissPick, "refs">): string[] => [...new Set((m.refs ?? []).filter((r) => r?.kind === "thought" && String(r.id ?? "").trim()).map((r) => String(r.id).trim()))];

/** その晩の 1本ずつの組の結果（ok・同じ晩）をスイッチ→問題→動き に（確かめ直した回は mergeOneResults の決まり） */
export function oneIndexOf(results: readonly OneResult[], night: string): Map<string, Map<string, OneProblem>> {
  const merged = mergeOneResults(results.filter((r) => r?.night === night));
  return new Map([...merged].map(([sw, e]) => [sw, new Map(e.problems.map((p) => [p.id, p] as [string, OneProblem]))]));
}

/** 外れ1番の照らし（当たり／外れ／数えない） */
export function missVerdictOf(m: MissPick, idx: ReadonlyMap<string, ReadonlyMap<string, OneProblem>>): MissVerdict {
  const base = { id: m.id, turn: turnKeyOf(m), thoughts: thoughtRefsOf(m) };
  const sws = [...new Set((m.picks ?? []).map((p) => String(p?.sw ?? "").trim()).filter(Boolean))];
  if (!sws.length) return { ...base, v: "unscored", why: "予想なし", sw: null };
  const seen = sws.map((sw) => ({ sw, e: idx.get(sw) ?? null, p: idx.get(sw)?.get(m.id) ?? null }));
  const hit = seen.find((x) => x.p?.move === "良くなった" && x.p.sure);
  if (hit) return { ...base, v: "hit", why: "良くなった", sw: hit.sw };
  const miss = seen.find((x) => (x.p?.move === "同じ" || x.p?.move === "悪くなった") && x.p.sure);
  if (miss) return { ...base, v: "miss", why: "比べて直らなかった", sw: miss.sw };
  if (!seen.some((x) => x.e)) return { ...base, v: "unscored", why: "組が無い", sw: null };
  return { ...base, v: "unscored", why: "比べられない", sw: seen.find((x) => x.e)?.sw ?? null };
}

const zeroCounts = (): Record<PickScoreWhy, number> => Object.fromEntries(PICK_SCORE_WHYS.map((w) => [w, 0])) as Record<PickScoreWhy, number>;

/** 1晩の採点（考え×番で1回ずつ） */
export function nightScoreOf(pick: PickFile, results: readonly OneResult[]): NightScore {
  const idx = oneIndexOf(results, pick.night);
  const verdicts = (pick.misses ?? []).map((m) => missVerdictOf(m, idx));
  const counts = zeroCounts();
  for (const v of verdicts) counts[v.why]++;
  const pair = new Map<string, { thought: string; turn: string; v: "hit" | "miss" }>();
  for (const v of verdicts) {
    if (v.v === "unscored") continue;
    for (const th of v.thoughts) {
      const k = `${th}\u0000${v.turn}`, prev = pair.get(k);
      if (!prev || (prev.v === "miss" && v.v === "hit")) pair.set(k, { thought: th, turn: v.turn, v: v.v });
    }
  }
  const pairs = [...pair.values()].sort((a, b) => a.thought.localeCompare(b.thought) || a.turn.localeCompare(b.turn));
  const add: Record<string, ThoughtAdd> = {};
  for (const p of pairs) { const a = (add[p.thought] ??= { hit: 0, miss: 0 }); a[p.v]++; }
  return { night: pick.night, basedOn: pick.basedOn, verdicts, pairs, add, counts };
}

/** 控えに1晩を入れる（同じ晩は置き換え＝2度数えない） */
export function withNightScore(ledger: PickScoreLedger | null | undefined, s: NightScore, at: string): PickScoreLedger {
  return { v: 1, nights: { ...(ledger?.nights ?? {}), [s.night]: { at, basedOn: s.basedOn, add: s.add, counts: s.counts, misses: s.verdicts.length } } };
}
/** 控えの合計（考えごと） */
export function pickTotalsOf(ledger: PickScoreLedger | null | undefined): Map<string, ThoughtAdd> {
  const out = new Map<string, ThoughtAdd>();
  for (const n of Object.values(ledger?.nights ?? {})) for (const [id, a] of Object.entries(n.add ?? {})) {
    const t = out.get(id) ?? { hit: 0, miss: 0 };
    out.set(id, { hit: t.hit + (a.hit ?? 0), miss: t.miss + (a.miss ?? 0) });
  }
  return out;
}

const dayMs = (d: string) => Date.parse(`${d}T00:00:00+09:00`);
/** 数える晩: 今の晩より前・控えにまだ無い・窓の内（古い順） */
export function nightsToScore(nights: readonly string[], ledger: PickScoreLedger | null | undefined, tonight: string, windowDays = PICK_SCORE_WINDOW_DAYS): string[] {
  const t = dayMs(tonight);
  return [...new Set(nights)].filter((n) => /^\d{4}-\d{2}-\d{2}$/.test(n) && n < tonight && !ledger?.nights?.[n] && Number.isFinite(t) && t - dayMs(n) <= windowDays * 86_400_000).sort();
}

// ─── 3つ目の採点の元: 第2の竹内のブレイン（scripts/lib/st2-brain.ts・#2235 v2）の控え。回の名で置き換え＝同じ問題を毎晩回しても2度数えない ─────────────
export const ST2_BRAIN_SCORE_DIR = "st2-brain";
export const ST2_BRAIN_SCORE_NAME = "thought-score.json";
export type BrainScoreLedger = { v: 1; runs: Record<string, { at: string; model: string; prompt: string; n: number; add: Record<string, ThoughtAdd> }> };
export function withBrainRun(led: BrainScoreLedger | null | undefined, label: string, run: BrainScoreLedger["runs"][string]): BrainScoreLedger {
  return { v: 1, runs: { ...(led?.runs ?? {}), [label]: run } };
}
export function brainTotalsOf(led: BrainScoreLedger | null | undefined): Map<string, ThoughtAdd> {
  const out = new Map<string, ThoughtAdd>();
  for (const r of Object.values(led?.runs ?? {})) for (const [id, a] of Object.entries(r.add ?? {})) {
    const t = out.get(id) ?? { hit: 0, miss: 0 };
    out.set(id, { hit: t.hit + (a.hit ?? 0), miss: t.miss + (a.miss ?? 0) });
  }
  return out;
}

/** 2つの足しの和（考えごと） */
export function addThoughtTotals(a: ReadonlyMap<string, ThoughtAdd>, b: ReadonlyMap<string, ThoughtAdd> | null | undefined): Map<string, ThoughtAdd> {
  const out = new Map<string, ThoughtAdd>(a);
  for (const [id, x] of b ?? []) { const t = out.get(id) ?? { hit: 0, miss: 0 }; out.set(id, { hit: t.hit + x.hit, miss: t.miss + x.miss }); }
  return out;
}
/**
 * 表に書く値: hit_n・miss_n＝この控えの合計＋考えの試験の控えの合計（同じ列を2つの採点が使う＝どちらが書いても足した数）。
 *   表に無い考えは書かない（unknown に返す）。今の値と同じ行は書かない（last_scored_at も動かさない）
 *   2027-01-02 W1（#2235 ブレイン v2・統括役「考えの当たり外れを3つ目の採点の元に。同じ『どの順で書いても同じ和』の試験」）:
 *   brain＝第2の竹内のブレインの採点の控え（<exam-cache>/st2-brain/thought-score.json）の合計も足す＝3つの台本のどれが後に書いても同じ和
 */
export function thoughtColumnsOf(pick: ReadonlyMap<string, ThoughtAdd>, exam: ReadonlyArray<{ id: string; hit: number; miss: number }> | null, current: ReadonlyArray<{ id: string; hit_n?: number | null; miss_n?: number | null }>, brain?: ReadonlyMap<string, ThoughtAdd> | null): { rows: Array<{ id: string; hit_n: number; miss_n: number }>; unknown: string[]; same: number } {
  pick = addThoughtTotals(pick, brain);
  const cur = new Map(current.map((c) => [c.id, c] as const));
  const ex = new Map((exam ?? []).map((x) => [x.id, x] as const));
  const ids = [...new Set([...pick.keys(), ...ex.keys()])].sort();
  const rows: Array<{ id: string; hit_n: number; miss_n: number }> = [], unknown: string[] = [];
  let same = 0;
  for (const id of ids) {
    const c = cur.get(id);
    if (!c) { unknown.push(id); continue; }
    const hit_n = (pick.get(id)?.hit ?? 0) + (ex.get(id)?.hit ?? 0), miss_n = (pick.get(id)?.miss ?? 0) + (ex.get(id)?.miss ?? 0);
    if ((c.hit_n ?? 0) === hit_n && (c.miss_n ?? 0) === miss_n) { same++; continue; }
    rows.push({ id, hit_n, miss_n });
  }
  return { rows, unknown, same };
}

/** 晩の鎖の1行（数だけ） */
export function pickScoreLineOf(o: { scored: NightScore[]; skipped: number; files: number; written: number; unknown: number; dry: boolean; error?: string | null }): string {
  if (o.error) return `試験のブレインの予想で考えを採点（#2235 B）: 読めない（${o.error}）`;
  const c = zeroCounts();
  for (const s of o.scored) for (const w of PICK_SCORE_WHYS) c[w] += s.counts[w];
  const hit = o.scored.reduce((a, s) => a + s.pairs.filter((p) => p.v === "hit").length, 0), miss = o.scored.reduce((a, s) => a + s.pairs.filter((p) => p.v === "miss").length, 0);
  const nights = o.scored.map((s) => s.night).join("・") || "なし";
  return `試験のブレインの予想で考えを採点（#2235 B）: 控え ${o.files}晩・数えた晩 ${nights}（済み ${o.skipped}）｜外れ1番: 良くなった ${c["良くなった"]}・直らなかった ${c["比べて直らなかった"]}・数えない（予想なし ${c["予想なし"]}・組が無い ${c["組が無い"]}・比べられない ${c["比べられない"]}）｜考え×番: 当たり ${hit}・外れ ${miss}｜表 ${o.dry ? "（dry）" : ""}${o.written}行${o.unknown ? `・表に無い考え ${o.unknown}` : ""}`;
}
