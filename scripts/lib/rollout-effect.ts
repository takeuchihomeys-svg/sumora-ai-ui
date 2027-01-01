// scripts/lib/rollout-effect.ts — 本番の見張りの影の判定と「直しが当たった番」を数える純関数（LLM なし・DB なし）
//
// 2026-12-24 作業員W1（統括役の頼み・台帳 #1584 ③・#1591。竹内さん 12/24「試験の後に本番へ届くのが遅い・届かない抜けを直す」KB e6103ed5）
//   ① 偽の比べ（placebo）: 効きの無い偽のスイッチ名で会話を on/off の組に分け（本物と同じ bucketOf）、今の線（decideRollout）と
//      影の線（judgeShadow＝max(今の線, 2×標準誤差)）が「下げ」と言う割合を数える＝誤った下げの率（効きが無いのに下げる）。
//      all の前後比べは「何も変えていない時刻」で前の7日と後の k 日を比べる（他の直しの動き・お客様の入れ替わりも入る＝前後比べがいつも受ける揺れ）
//   ② 晩のなぞり: 段の表（rollout_overrides）で今の段になった後の晩だけ、夜の見張りと同じ計算（decideRollout・rolloutShadowRows）を当て直す
//   ③ 週ごとの一致率と、その揺れ（標準誤差）
//   ④ 直しの印（スイッチの目当ての印・brain_decision_logs.digest.mtk）が付いた番の数・全部の番に対する割合・印の番の一致率と同じ場面の印の無い番の一致率
//      ＝段上げしたスイッチが本番の測る番に当たっているか（当たっている番が少なければ全体の一致率は動きようが無い）
import { bucketOf, parseStage, type RolloutOverride } from "../../app/lib/rollout";
import { bucketKeyOf } from "../../app/lib/rollout-bundle";
import { decideRollout, judgeShadow, diffSePt, isMatchVerdict, rolloutShadowRows, ROLLOUT_MIN_N, WATCH_DAYS, ROLLOUT_DROP_PT, ROLLOUT_DROP_PT_ALL, SHADOW_SE_K, type GroupRate, type ShadowEntry, type ShadowRow, type ShadowTurn } from "../../app/lib/rollout-watch";

export const DAY_MS = 86_400_000;
export type EffTurn = { conversationId: string; at: string; verdict: string | null; sceneKey: string | null; writer: string | null; decisionId: string | null; marks: ReadonlySet<string> };
const tally = (rows: ReadonlyArray<{ verdict: string | null }>): GroupRate => ({ n: rows.length, match: rows.filter((r) => isMatchVerdict(r.verdict)).length });
const pct1 = (m: number, n: number) => (n ? Math.round((1000 * m) / n) / 10 : null);
const atMs = (t: EffTurn) => Date.parse(t.at);
const shadowTurnOf = (t: EffTurn): ShadowTurn => ({ conversationId: t.conversationId, verdict: t.verdict, sceneKey: t.sceneKey, decisionId: t.decisionId });

/**
 * (c) 会話でまとめた標準誤差（cluster）: 同じ会話の番は似る（同じお客様・同じ担当・同じ流れ）＝番を独立と見る (b) の SE は揺れを小さく見積もる。
 *   p＝一致の割合・会話 i の番 n_i と一致 m_i・G＝会話の数 → Var(p) ≈ G/(G−1) × Σ(m_i − p·n_i)² / (Σn_i)²（比の推定量の会話ごとの頑健な分散）
 *   線＝max(今の線, SHADOW_SE_K × 会話でまとめた SE)・各組 ROLLOUT_MIN_N 番かつ CLUSTER_MIN_CONV 会話から（会話が少ない時は薄い）
 */
export const CLUSTER_MIN_CONV = 8;
export function clusterVar(rows: ReadonlyArray<{ conversationId: string; verdict: string | null }>): { n: number; conv: number; p: number | null; v: number | null } {
  const by = new Map<string, { n: number; m: number }>();
  for (const r of rows) { const e = by.get(r.conversationId) ?? { n: 0, m: 0 }; e.n++; if (isMatchVerdict(r.verdict)) e.m++; by.set(r.conversationId, e); }
  const n = rows.length, G = by.size;
  if (!n) return { n, conv: G, p: null, v: null };
  const p = [...by.values()].reduce((a, e) => a + e.m, 0) / n;
  if (G < 2) return { n, conv: G, p, v: null };
  const ss = [...by.values()].reduce((a, e) => a + (e.m - p * e.n) ** 2, 0);
  return { n, conv: G, p, v: (G / (G - 1)) * ss / (n * n) };
}
export function clusterDiffSePt(on: ReadonlyArray<{ conversationId: string; verdict: string | null }>, off: ReadonlyArray<{ conversationId: string; verdict: string | null }>): number | null {
  const a = clusterVar(on), b = clusterVar(off);
  return a.v === null || b.v === null ? null : 100 * Math.sqrt(a.v + b.v);
}
export function judgeCluster(on: ReadonlyArray<{ conversationId: string; verdict: string | null }>, off: ReadonlyArray<{ conversationId: string; verdict: string | null }>, mode: "pct" | "all_change"): { action: "down" | "keep" | "thin"; dropPt: number | null; linePt: number | null; sePt: number | null } {
  const a = clusterVar(on), b = clusterVar(off);
  const se = clusterDiffSePt(on, off);
  const sePt = se === null ? null : Math.round(se * 10) / 10;
  if (a.n < ROLLOUT_MIN_N || b.n < ROLLOUT_MIN_N || a.conv < CLUSTER_MIN_CONV || b.conv < CLUSTER_MIN_CONV || a.p === null || b.p === null) return { action: "thin", dropPt: null, linePt: null, sePt };
  const linePt = Math.round(Math.max(mode === "all_change" ? ROLLOUT_DROP_PT_ALL : ROLLOUT_DROP_PT, SHADOW_SE_K * (se ?? 0)) * 10) / 10;
  const dropPt = Math.round((b.p - a.p) * 1000) / 10;
  return { action: dropPt >= linePt ? "down" : "keep", dropPt, linePt, sePt };
}

export type PlaceboCount = { tried: number; thin: number; judged: number; nowDown: number; seDown: number; nowRate: number | null; seRate: number | null; meanSePt: number | null;
  /** (c) 会話でまとめた SE の線（薄い＝番か会話が足りない物を除いた数で割る） */ clThin: number; clDown: number; clRate: number | null; meanClSePt: number | null };
type Acc = { nowDown: number; seDown: number; thin: number; seSum: number; seN: number; clThin: number; clDown: number; clSum: number; clN: number; clJudged: number };
const acc0 = (): Acc => ({ nowDown: 0, seDown: 0, thin: 0, seSum: 0, seN: 0, clThin: 0, clDown: 0, clSum: 0, clN: 0, clJudged: 0 });
/** 1つの偽の比べを数える（今の線・(b)・(c)） */
function accOne(x: Acc, name: string, onRows: EffTurn[], offRows: EffTurn[], stage: Parameters<typeof decideRollout>[0]["stage"], mode: "pct" | "all_change"): void {
  const a = tally(onRows), b = tally(offRows);
  const cl = judgeCluster(onRows, offRows, mode);
  if (cl.action === "thin") x.clThin++; else { x.clJudged++; if (cl.action === "down") x.clDown++; }
  if (cl.sePt !== null) { x.clSum += cl.sePt; x.clN++; }
  const now = decideRollout({ name, stage, on: a, off: b, mode });
  if (now.action === "thin") { x.thin++; return; }
  if (now.action === "down") x.nowDown++;
  if (judgeShadow(a, b, mode, ROLLOUT_MIN_N).action === "down") x.seDown++;
  const se = diffSePt(a, b);
  if (se !== null) { x.seSum += se; x.seN++; }
}
const placeboOut = (tried: number, x: Acc): PlaceboCount => {
  const judged = tried - x.thin;
  return { tried, thin: x.thin, judged, nowDown: x.nowDown, seDown: x.seDown, nowRate: pct1(x.nowDown, judged), seRate: pct1(x.seDown, judged), meanSePt: x.seN ? Math.round((10 * x.seSum) / x.seN) / 10 : null,
    clThin: x.clThin, clDown: x.clDown, clRate: pct1(x.clDown, x.clJudged), meanClSePt: x.clN ? Math.round((10 * x.clSum) / x.clN) / 10 : null };
};

/** ① pct の偽: 効きの無い偽の names で on（bucket < pct）/off に分け、今の線と影の線（全部の番）が下げと言う数 */
export function placeboFalseDown(turns: ReadonlyArray<EffTurn>, names: ReadonlyArray<string>, pct: number): PlaceboCount {
  const x = acc0();
  for (const name of names) {
    const on = turns.filter((t) => bucketOf(t.conversationId, name) < pct), off = turns.filter((t) => bucketOf(t.conversationId, name) >= pct);
    accOne(x, name, on, off, { kind: "pct", pct }, "pct");
  }
  return placeboOut(names.length, x);
}

/** ① all の前後比べの偽: 変えていない時刻 c（= night − k 日）で「c の前7日」と「c から night まで」を比べる（夜の見張りの all_change と同じ形） */
export function placeboAllChange(turns: ReadonlyArray<EffTurn>, nightsMs: ReadonlyArray<number>, ks: ReadonlyArray<number> = [1, 2, 3, 4, 5, 6, 7]): PlaceboCount {
  const x = acc0();
  let tried = 0;
  for (const night of nightsMs) for (const k of ks) {
    tried++;
    const c = night - k * DAY_MS;
    const after = turns.filter((t) => atMs(t) >= c && atMs(t) < night), before = turns.filter((t) => atMs(t) < c && atMs(t) >= c - WATCH_DAYS * DAY_MS);
    accOne(x, "PLACEBO_ALL", after, before, { kind: "all" }, "all_change");
  }
  return placeboOut(tried, x);
}

/** ② 晩のなぞり: 段の表で今の段になった時（updated_at）が night より前の物だけ、夜の見張りと同じ形で今の判定と影の判定を作り直す。
 *  pct: その段になってからの番（最大7日）を on/off に分ける。all: night の前7日以内に all にした物だけ、前の7日と後を比べる（同じ時刻の物は同じ比べ） */
export function replayNight(turns: ReadonlyArray<EffTurn>, overrides: ReadonlyArray<RolloutOverride>, nightMs: number, markOf: (name: string) => string | null | undefined): ShadowRow[] {
  const seen = turns.filter((t) => atMs(t) < nightMs);
  const entries: ShadowEntry[] = [];
  for (const o of overrides) {
    const since = o.updated_at ? Date.parse(o.updated_at) : NaN;
    if (!Number.isFinite(since) || since > nightMs) continue;
    const stage = parseStage(o.stage);
    if (!stage) continue;
    if (stage.kind === "pct") {
      const week = seen.filter((t) => atMs(t) >= Math.max(since, nightMs - WATCH_DAYS * DAY_MS));
      // 2026-12-26 作業員W2（#1640 ③）: 行の振り分けの名（bucket_key）で分ける＝本番の stageOn（bucketNameOf）と同じ組。null・形の違う値は名前のまま
      const key = bucketKeyOf(o.switch_name, o.bucket_key);
      const on = week.filter((t) => bucketOf(t.conversationId, key) < stage.pct), off = week.filter((t) => bucketOf(t.conversationId, key) >= stage.pct);
      entries.push({ name: o.switch_name, stage, mode: "pct", onRows: on.map(shadowTurnOf), offRows: off.map(shadowTurnOf), now: decideRollout({ name: o.switch_name, stage, on: tally(on), off: tally(off), mode: "pct" }) });
    } else if (stage.kind === "all" && nightMs - since <= WATCH_DAYS * DAY_MS) {
      const after = seen.filter((t) => atMs(t) >= since), before = seen.filter((t) => atMs(t) < since && atMs(t) >= since - WATCH_DAYS * DAY_MS);
      entries.push({ name: o.switch_name, stage, mode: "all_change", onRows: after.map(shadowTurnOf), offRows: before.map(shadowTurnOf), now: decideRollout({ name: o.switch_name, stage, on: tally(after), off: tally(before), mode: "all_change" }) });
    }
  }
  const marksOfDecision = new Map<string, ReadonlySet<string>>();
  for (const t of seen) if (t.decisionId) marksOfDecision.set(t.decisionId, t.marks);
  return rolloutShadowRows(entries, markOf, marksOfDecision);
}

export type NightSummary = { names: number; pct: number; allChange: number; nowDown: number; nowThin: number; shadowDown: number; seAllDown: number; differs: number; marked: number; markedThin: number; markedDown: number; falseDownCut: number };
/** 晩の行の数え（今の下げ・影の下げ・違う・印の番が足りない） */
export function nightSummary(rows: ReadonlyArray<ShadowRow>): NightSummary {
  const pct = rows.filter((r) => r.from.startsWith("pct")).length;
  return {
    names: rows.length, pct, allChange: rows.length - pct,
    nowDown: rows.filter((r) => r.now.action === "down").length,
    nowThin: rows.filter((r) => r.now.action === "thin").length,
    shadowDown: rows.filter((r) => r.shadow === "down").length,
    seAllDown: rows.filter((r) => r.all.action === "down").length,
    differs: rows.filter((r) => r.differs).length,
    marked: rows.filter((r) => r.marked).length,
    markedThin: rows.filter((r) => r.marked?.action === "thin").length,
    markedDown: rows.filter((r) => r.marked?.action === "down").length,
    /** 今は下げ・影は下げない（誤った下げを止めた数の候補） */
    falseDownCut: rows.filter((r) => r.now.action === "down" && r.shadow !== "down").length,
  };
}

/** ③ 週ごと（JST の月曜はじまり）の一致率と標準誤差（pt） */
export function weeklyRates(turns: ReadonlyArray<EffTurn>, writer?: string): Array<{ week: string; n: number; match: number; rate: number | null; sePt: number | null }> {
  const by = new Map<string, EffTurn[]>();
  for (const t of turns) {
    if (writer && t.writer !== writer) continue;
    const d = new Date(atMs(t) + 9 * 3_600_000);
    const dow = (d.getUTCDay() + 6) % 7; // 月=0
    const wk = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - dow * DAY_MS).toISOString().slice(0, 10);
    by.set(wk, [...(by.get(wk) ?? []), t]);
  }
  return [...by.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([week, rows]) => {
    const g = tally(rows);
    const p = g.n ? g.match / g.n : 0;
    return { week, n: g.n, match: g.match, rate: pct1(g.match, g.n), sePt: g.n ? Math.round(1000 * Math.sqrt((p * (1 - p)) / g.n)) / 10 : null };
  });
}

export type MarkReachRow = { mark: string; switches: string[]; hit: number; hitRate: number | null; sameSceneOther: number; otherRate: number | null; shareOfAll: number | null; maxLiftPt: number | null };
/** ④ 目当ての印ごとに、印の付いた番（直しが当たった番）・その一致率・同じ場面の印の無い番の一致率・全体を最大で何 pt 動かせたか（印の番の外れが全部一致になった時） */
export function markReach(turns: ReadonlyArray<EffTurn>, markToSwitches: ReadonlyMap<string, ReadonlyArray<string>>): MarkReachRow[] {
  const total = turns.length;
  const rows: MarkReachRow[] = [];
  for (const [mark, sws] of markToSwitches) {
    const hit = turns.filter((t) => t.marks.has(mark));
    const scenes = new Set(hit.map((t) => t.sceneKey ?? ""));
    const other = turns.filter((t) => !t.marks.has(mark) && scenes.has(t.sceneKey ?? ""));
    const h = tally(hit), o = tally(other);
    rows.push({ mark, switches: [...sws], hit: h.n, hitRate: pct1(h.match, h.n), sameSceneOther: o.n, otherRate: pct1(o.match, o.n), shareOfAll: pct1(h.n, total), maxLiftPt: pct1(h.n - h.match, total) });
  }
  return rows.sort((a, b) => b.hit - a.hit || a.mark.localeCompare(b.mark));
}

/** ④ どれかの印が付いた番（どれかの直しが当たった番）の数と、その外れが全部一致になった時の全体の伸び（pt）＝直しが全体の一致率を動かせる上限 */
export function anyMarkBound(turns: ReadonlyArray<EffTurn>, marks: ReadonlySet<string>): { hit: number; total: number; share: number | null; hitRate: number | null; maxLiftPt: number | null } {
  const hit = turns.filter((t) => [...t.marks].some((m) => marks.has(m)));
  const match = hit.filter((t) => isMatchVerdict(t.verdict)).length;
  return { hit: hit.length, total: turns.length, share: pct1(hit.length, turns.length), hitRate: pct1(match, hit.length), maxLiftPt: pct1(hit.length - match, turns.length) };
}

/** 2つの週（各 n 番・一致率 p）の差を k×標準誤差で見分けるのに要る1週の番の数（効き deltaPt） */
export function nPerWeekToSee(deltaPt: number, p: number, k = 2): number {
  const d = deltaPt / 100;
  return d > 0 ? Math.ceil((2 * p * (1 - p) * k * k) / (d * d)) : Infinity;
}

/**
 * ⑤ 当たり0の印を「on にしてからの日数」で分ける（on にしたばかりの 0 は当たり前・長く on で 0 は配線か場面の少なさを疑う）。
 *   on にした時刻＝段の表（rollout_overrides）の updated_at（今 on の行だけ）。同じ印のスイッチが複数なら一番早く on にした物。
 *   印の別名のスイッチが段の表に無い（コードの既定 off のまま）物は数えない（その印は別のスイッチで on になっている）。
 */
export type ZeroReachRow = { mark: string; switches: string[]; onSince: string | null; days: number | null; band: "fresh" | "watch" | "long" | "unknown" };
export const ZERO_REACH_FRESH_DAYS = 3, ZERO_REACH_LONG_DAYS = 10;
export function zeroReachByAge(zeroMarks: ReadonlyArray<string>, markToSwitches: ReadonlyMap<string, ReadonlyArray<string>>, overrides: ReadonlyArray<RolloutOverride>, nowMs: number): ZeroReachRow[] {
  const onAt = new Map<string, number>();
  for (const o of overrides) {
    const s = parseStage(o.stage);
    if (!s || (s.kind !== "pct" && s.kind !== "all") || !o.updated_at) continue;
    const t = Date.parse(o.updated_at);
    if (Number.isFinite(t)) onAt.set(o.switch_name, t);
  }
  const rows: ZeroReachRow[] = [];
  for (const mark of zeroMarks) {
    const sws = [...(markToSwitches.get(mark) ?? [])];
    const ats = sws.map((s) => onAt.get(s)).filter((t): t is number => t !== undefined);
    const first = ats.length ? Math.min(...ats) : null;
    const days = first === null ? null : Math.floor((nowMs - first) / DAY_MS);
    const band = days === null ? "unknown" : days < ZERO_REACH_FRESH_DAYS ? "fresh" : days >= ZERO_REACH_LONG_DAYS ? "long" : "watch";
    rows.push({ mark, switches: sws.filter((s) => onAt.has(s)), onSince: first === null ? null : new Date(first + 9 * 3_600_000).toISOString().slice(0, 10), days, band });
  }
  return rows.sort((a, b) => (b.days ?? -1) - (a.days ?? -1) || a.mark.localeCompare(b.mark));
}

// ── 朝の止め線（2026-12-30 統括役・台帳 #2111 ①②・KB d23853c4・竹内さんの決め 31314d83「悪化の印なしなら1日1段」・6b1270d8）──
//   12/27〜29 の朝は「on が off を下回った」を訳に pct:50 の8本・pct:10 の4本を止めていた＝コイン投げ
//   （12/30 の pct:50 の窓で効きの無い偽 1,985本の 50.4% が on＜off・9pt 以上 25.1%）。
//   止める（上げずに待つ）訳は、同じ窓・同じ pct・同じ分け方の偽のスイッチの on−off の q 点（既定 10%）以下の時だけ＝効きの無い物では 1割しか起きない下げ。
//   戻す（1段下げる）は今まで通り夜の見張りの線（SE の線・2晩続けて）だけ。止め線は「止める訳」の数だけで、戻す訳にはしない
//   2027-01-01 統括役（台帳 #2218・KB 1a9d7e9d「効き目の比べはスイッチが材料を変えた番だけで数える」）: 効きの道が AIX の文だけの物
//     （書き手の印の表 SWITCH_WRITER_MARK で path=aix・ブレインの印 SWITCH_TARGET_MARK なし＝例 AIX_CM_UNAVAIL_NAME_FIRST）は、返信の一致の
//     全部の番の on−off では止める訳にしない（null・元の数は理由の文に残す）。その物は返信の下書きを変えないので、全部の番の差は会話の分かれ方の揺れだけ
//     （12/30〜01/01 の3朝の「止める訳」は7日の窓が重なった同じ番の揺れ）。AIX の文の物差し（exam-aix-text・送った AIX の文との比べ）で見る
export const MORNING_HOLD_Q = 0.1;
/** on−off の差（pt・小数1桁・on が低いと負）。どちらかが ROLLOUT_MIN_N 番より少ないと null */
export function onMinusOffPt(on: GroupRate, off: GroupRate): number | null {
  if (on.n < ROLLOUT_MIN_N || off.n < ROLLOUT_MIN_N) return null;
  return Math.round(((100 * on.match) / on.n - (100 * off.match) / off.n) * 10) / 10;
}
/** 偽のスイッチの on−off（同じ番・同じ pct・数が足りない偽は外す・小さい順） */
export function placeboDiffsOf(rows: ReadonlyArray<EffTurn>, names: ReadonlyArray<string>, pct: number): { tried: number; diffs: number[] } {
  const diffs: number[] = [];
  for (const name of names) {
    const d = onMinusOffPt(tally(rows.filter((t) => bucketOf(t.conversationId, name) < pct)), tally(rows.filter((t) => bucketOf(t.conversationId, name) >= pct)));
    if (d !== null) diffs.push(d);
  }
  return { tried: names.length, diffs: diffs.sort((a, b) => a - b) };
}
/** 小さい方から q の点（x 以下が q になる一番小さい値・空は null） */
export function lowerQuantile(sorted: ReadonlyArray<number>, q: number): number | null {
  if (!sorted.length) return null;
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1))];
}
/** x 以下の偽の割合（%・小数1桁・空は null）＝「偽で y%」 */
export function tailShareLE(sorted: ReadonlyArray<number>, x: number): number | null {
  if (!sorted.length) return null;
  return pct1(sorted.filter((d) => d <= x).length, sorted.length);
}
/** 効きの道（01/01 #2218）: reply＝返信の一致の判定に届き得る／aix_text＝AIX の文だけを変える（path=aix・ブレインの印なし） */
export type MorningHoldReach = "reply" | "aix_text";
export type MorningHoldRow = {
  name: string; from: string; on: GroupRate; off: GroupRate; diffPt: number | null;
  placebo: { tried: number; judged: number; linePt: number | null; p50: number | null };
  tailPct: number | null; hold: boolean | null; why: string; reach?: MorningHoldReach;
};
/** 朝の止め線の表の引き方（01/01 #2218）: pathOf＝書き手の印の表の道（draft／aix）・markOf＝ブレインの印。無ければ全部 reply（今まで通り） */
export type MorningHoldOpts = { pathOf?: (name: string) => string | null | undefined; markOf?: (name: string) => string | null | undefined };
/** 効きの道（純）: 書き手の印の表で path=aix かつブレインの印が無い物だけ aix_text・ほか（表に無い物も）は reply */
export function morningHoldReachOf(name: string, opts: MorningHoldOpts): MorningHoldReach {
  return opts.pathOf?.(name) === "aix" && !opts.markOf?.(name) ? "aix_text" : "reply";
}
/** 効きの道が AIX の文だけの物の行（純）: 止める訳にしない（null）・元の数と理由は残す */
export function morningHoldAixText(row: MorningHoldRow): MorningHoldRow {
  return { ...row, hold: null, reach: "aix_text", why: `効きの道が AIX の文（書き手の印の表で path=aix・ブレインの印なし）＝返信の下書きを変えない物の、返信の一致の全部の番の比べ（${row.why}）は止める訳にしない・AIX の文の物差し（exam-aix-text・送った AIX の文との比べ）で見る` };
}
/** 1本の朝の止め線（純）。hold: true＝止める訳になる・false＝ならない・null＝数が足りない（止める訳にしない） */
export function morningHoldOf(name: string, from: string, on: GroupRate, off: GroupRate, placebo: { tried: number; diffs: ReadonlyArray<number> }, q = MORNING_HOLD_Q): MorningHoldRow {
  const diffPt = onMinusOffPt(on, off);
  const linePt = lowerQuantile(placebo.diffs, q), p50 = lowerQuantile(placebo.diffs, 0.5);
  const tailPct = diffPt === null ? null : tailShareLE(placebo.diffs, diffPt);
  const base = { name, from, on, off, diffPt, placebo: { tried: placebo.tried, judged: placebo.diffs.length, linePt, p50 }, tailPct };
  const qp = Math.round(q * 100);
  if (diffPt === null) return { ...base, hold: null, why: `数が足りない（on ${on.n}番・off ${off.n}番・各 ${ROLLOUT_MIN_N} 番から）＝止める訳にしない` };
  if (linePt === null) return { ...base, hold: null, why: `on−off ${diffPt}pt・偽が判断できない（同じ窓の番が足りない）＝止める訳にしない` };
  return diffPt <= linePt
    ? { ...base, hold: true, why: `on−off ${diffPt}pt ≦ 偽の ${qp}% 点 ${linePt}pt（偽で ${tailPct}%）＝止める訳になる` }
    : { ...base, hold: false, why: `on−off ${diffPt}pt（偽で ${tailPct}%・偽の ${qp}% 点 ${linePt}pt）＝止める訳にならない` };
}
/** 朝の止め線の行（pct の段の物だけ・夜のなぞりと同じ窓＝段を変えた時から最大7日・同じ分け方＝bucket_key） */
export function morningHoldRows(turns: ReadonlyArray<EffTurn>, overrides: ReadonlyArray<RolloutOverride>, nightMs: number, names: ReadonlyArray<string>, q = MORNING_HOLD_Q, opts: MorningHoldOpts = {}): MorningHoldRow[] {
  const seen = turns.filter((t) => atMs(t) < nightMs);
  const out: MorningHoldRow[] = [];
  for (const o of overrides) {
    const since = o.updated_at ? Date.parse(o.updated_at) : NaN;
    const stage = parseStage(o.stage);
    if (!Number.isFinite(since) || since > nightMs || !stage || stage.kind !== "pct") continue;
    const week = seen.filter((t) => atMs(t) >= Math.max(since, nightMs - WATCH_DAYS * DAY_MS));
    const key = bucketKeyOf(o.switch_name, o.bucket_key);
    const on = week.filter((t) => bucketOf(t.conversationId, key) < stage.pct), off = week.filter((t) => bucketOf(t.conversationId, key) >= stage.pct);
    const row = morningHoldOf(o.switch_name, o.stage, tally(on), tally(off), placeboDiffsOf(week, names, stage.pct), q);
    out.push(morningHoldReachOf(o.switch_name, opts) === "aix_text" ? morningHoldAixText(row) : { ...row, reach: "reply" });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}
