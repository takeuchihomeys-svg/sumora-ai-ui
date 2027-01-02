// scripts/lib/backlog-st2-shadow.ts — 第2の竹内の見立て係の「影」（毎晩・台帳に書かない）: 古い順の N本を 残す／まとめる／やめる／聞く に分け、
//   残すには効き目（効く外れの番か柱の番号）を1つ書く・2人の分けとの採点・新しい行の蛇口の数え（純関数・DB 0・LLM 0）
//
// 2027-01-02 作業員W1（台帳 #2235・統括役 01/02 13時台「#2235「第2の竹内の見立て係」を毎朝動く所まで」・16時台の答え
//   「「残す」には必ず 効く外れの番の番号か柱の番号を1つ書く形に。書けない行は「残す」に入れない（やめる／聞く）」「影だけを晩に・書くのは exam-cache と quality_daily の数だけ」）。
//   理解の書面（CLAUDE.md 8）:
//   ① 形: 1晩に1回の写し（見立て係の計画 → 古い順の N本 → 1行ずつ 効き目 → 4つの分け）。分かれ道は1行の中だけ（見立て係の見立て × 効き目の有無）。
//      採点は別の手（分けのファイルがある時だけ）。蛇口は同じ晩の台帳の全部の行から数える別の写し。
//   ② 前提: 入口は見立て係（scripts/lib/backlog-st2.ts の st2LedgerPlan・止まった行＝一度も進んでいない未着手 14日・竹内さんの頼みを除く）。
//      出口は exam-cache の json と quality_daily の1行（backlog_st2:shadow・scope all・day＝晩の鍵）だけ。台帳の行は閉じない・書かない（影）。
//      例外: 竹内さんの頼みの印がある行と「やめる」は、影を外した後も自動で閉じない（竹内さんの確認の一覧へ・KB e5927f92 の線）。「まとめる」は親の id を付けるだけ。
//   ③ 入れ物: 影の1行 {id, ageDays, cls, target, why, basis, certainty, effect, ownerRequest, closeBy}。cls は4つの字（統括役の字のまま）。
//      効き目は 外れの番（題か次の一手の1行目に竹内さん本人の外れの番の番号がある・または根の鍵が外れを数える）→ 柱（親をたどって【絶対・柱N】）→ なし の順に1つ。
//   ④ 言い直し: 「毎晩、手付かずの古い行から順に、第2の竹内が 残す（どの外れの番か柱に効くかを1つ書ける物だけ）・まとめる（同じ型の親へ）・やめる（済んだ・効く番が無い）・
//      竹内さんに聞く に分けて一覧だけ出す。2人の分けと比べた当たりが出るまでは台帳に書かない」
//   分けの決め（v2・01/02 16時台の統括役の30本の分けと比べて見つけた根を3つ直した。v1 は見立て係の見立てのまま＝比べのために残す）:
//     根1 済んだ行の出し直し（redetect_done）は、定めからして「閉じた後に同じ題がまた出た」行＝直しが保たれていない（竹内さん「ここで直したとしても
//        また抜けてしまう可能性」）。やめるでなく、生きている柱の仕事へまとめる（v1 はやめる＝意味が逆だった・30本のうち5本）
//     根2 束ねる先が一度も進んでいない「束:」の行なら、その束の親（柱か生きている仕事）へ（止まった束へ入れても止まりが移るだけ・見立て係の穴の1行目と同じ）
//     根3 材料なし（聞く・basis none）は、生きている柱があればその柱の仕事へまとめる（親の id を付けるだけ・元の字は消さない＝戻せる）。柱が無ければ聞く
//     根4（01/02 夜・統括役）地図の穴の行（題「地図の穴: 」）は やめる にしない。地図の点検（mapDaily）は行の無い穴に毎朝行を足すので、やめると同じ鍵の行が立つ。
//        根1〜3 の後で やめる に残った物だけを、生きている柱へまとめる（柱が無ければ聞く）。根の行の表（駅の進み→#1966・設備の欄→#701）は見立て係の証拠 0 が先に出す
//   v2 の当たりは、v2 を作る時に見た30本の上の数なので公平な数ではない（公平な数は、次の30本＝31〜60本目を2人が見ずに分けた時）
// テスト: scripts/lib/__tests__/backlog-st2-shadow.test.ts
import { titleHeadOf, type St2LedgerRow, type St2PlanRow } from "./backlog-st2";
import { HOLE_TITLE_HEAD } from "./weak-leaf-ledger";

const D = 86_400_000;
const msOf = (s: string | null | undefined) => { const v = s ? Date.parse(s) : NaN; return Number.isFinite(v) ? v : null; };
const normTitle = (t: string | null | undefined) => (t ?? "").normalize("NFKC").replace(/\s+/g, " ").trim();

/** 1晩の影の本数（統括役 01/02「まず30本」・1回の本数の上限） */
export const SHADOW_ROWS = 30;
/** 1回の費用の上限（今は決定論＝0。LLM の段を足す時は昼 OpenAI の小さい物で 1日 $0.5 まで＝統括役 01/02） */
export const SHADOW_LLM_BUDGET_USD = 0;
export const SHADOW_CLASSES = ["残す", "まとめる", "やめる", "聞く"] as const;
export type ShadowClass = (typeof SHADOW_CLASSES)[number];
export const SHADOW_METRIC = "backlog_st2:shadow";
/** 柱の行の題（【絶対・柱N】） */
const PILLAR_RE = /^【絶対・柱(\d+)】/;

export type ShadowEffect = { kind: "外れの番" | "柱" | "なし"; ref: string | null };
/** 分けを決めた決め（v1＝見立て係の見立てのまま・根1〜4＝v2 で直した所）。
 *  根4（2027-01-02 統括役「「地図の穴」の行は、毎日の数が見張っていても、やめると次の朝に新しい行が立つ＝やめるでなく根の行へまとめる」）:
 *  地図の穴の行（題「地図の穴: 」）が やめる に分かれたら、生きている柱へまとめる（柱が無ければ聞く）。根の行の表の束ねは見立て係（backlog-st2 の証拠 0）が先に出す */
export type ShadowRule = "v1" | "根1 閉じた後にまた出た" | "根2 止まった束の親へ" | "根3 材料なしは柱へ" | "根4 地図の穴はやめない";
export type ShadowRow = {
  id: number; ageDays: number; cls: ShadowClass; target: number | null; why: string; basis: string; certainty: string;
  effect: ShadowEffect; ownerRequest: boolean; rule: ShadowRule;
  /** 見立て係の見立てのままの分け（比べのため） */
  v1: { cls: ShadowClass; target: number | null };
  /** 影を外した後に閉じる人（竹内さんの頼みの印とやめるは竹内さん・ほかは統括役）。影の間は誰も閉じない */
  closeBy: "竹内さん" | "統括役";
};
type RowLite = Pick<St2LedgerRow, "id" | "title" | "parent_id">;
/** 分けの v2 が読む台帳の行（段と進んだ時刻で 生きている柱・止まった束 を見分ける） */
export type ShadowCtxRow = RowLite & Pick<St2LedgerRow, "stage" | "progress_at">;
/** 束ねる先・まとめる先にしてよい生きている段（backlog-st2 の WORKING_STAGES と同じ・on/passed/done/dropped は先にしない） */
const LIVE_STAGES: ReadonlySet<string> = new Set(["todo", "building", "built_off", "testing", "waiting_owner", "blocked"]);
const isBundleTitle = (t: string | null | undefined) => /^束: /.test(normTitle(t));

/** 親をたどって一番近い柱（【絶対・柱N】）。たどるのは 12段まで（輪になっていても止まる） */
export function pillarOf(id: number, byId: ReadonlyMap<number, RowLite>): { no: number; id: number } | null {
  const seen = new Set<number>();
  let cur = byId.get(id)?.parent_id ?? null;
  for (let i = 0; i < 12 && cur != null && !seen.has(cur); i++) {
    seen.add(cur);
    const r = byId.get(cur);
    if (!r) return null;
    const m = PILLAR_RE.exec(normTitle(r.title));
    if (m) return { no: Number(m[1]), id: r.id };
    cur = r.parent_id ?? null;
  }
  return null;
}
/** 文の中の竹内さん本人の外れの番の番号（5〜6桁・前が # の台帳の番号は除く）。turns に無い数は拾わない */
export function missTurnsIn(text: string | null | undefined, turns: ReadonlySet<string>): string[] {
  const out: string[] = [];
  for (const m of String(text ?? "").matchAll(/(^|[^0-9#])(\d{5,6})(?![0-9])/g)) if (turns.has(m[2]) && !out.includes(m[2])) out.push(m[2]);
  return out;
}
/**
 * 効き目を1つ（外れの番 → 根の鍵の外れ → 柱 → なし）。外れの番は竹内さん本人の番の外れ（takeuchi_predictions の watch.brain の外れ）の番号が
 *   題か次の一手の1行目にある時・根の鍵の外れは見立て係の missOf（弱い所の表・外れの根の鍵）
 */
export function effectOf(r: Pick<St2LedgerRow, "id" | "title" | "next_step">, o: { byId: ReadonlyMap<number, RowLite>; missTurns: ReadonlySet<string>; miss?: { n: number; refs: ReadonlyArray<string> } | null }): ShadowEffect {
  const turns = missTurnsIn(`${r.title ?? ""} ${String(r.next_step ?? "").split("\n")[0]}`, o.missTurns);
  if (turns.length) return { kind: "外れの番", ref: `番 ${turns[0]}` };
  if (o.miss && o.miss.n > 0) return { kind: "外れの番", ref: `外れ ${o.miss.n}（${o.miss.refs[0] ?? "根の鍵"}）` };
  const p = pillarOf(r.id, o.byId);
  return p ? { kind: "柱", ref: `柱${p.no}（#${p.id}）` } : { kind: "なし", ref: null };
}
/**
 * 見立て係の見立て × 効き目 → 4つの分け。残すは効き目のある物だけ（統括役 01/02 16時台）。効き目の書けない残すは、
 *   竹内さんの今も有効な決めを指す行（kb_current）なら 聞く・ほかは やめる（効く番が無い）。束ねる → まとめる・分からない → 聞く
 */
export function shadowClassV1Of(p: Pick<St2PlanRow, "action" | "target" | "basis" | "reason">, eff: ShadowEffect): { cls: ShadowClass; target: number | null; why: string } {
  if (p.action === "keep") {
    if (eff.kind !== "なし") return { cls: "残す", target: null, why: `${eff.ref} に効く（${p.reason.slice(0, 60)}）` };
    return p.basis === "kb_current"
      ? { cls: "聞く", target: null, why: `竹内さんの決めは今も有効だが、効く外れの番も柱も書けない（${p.reason.slice(0, 50)}）` }
      : { cls: "やめる", target: null, why: `効く外れの番も柱も書けない（${p.reason.slice(0, 50)}）` };
  }
  if (p.action === "bundle") return { cls: "まとめる", target: p.target, why: p.reason.slice(0, 80) };
  if (p.action === "drop") return { cls: "やめる", target: p.target, why: p.reason.slice(0, 80) };
  return { cls: "聞く", target: null, why: p.reason.slice(0, 80) || "材料なし" };
}
/**
 * v2 の分け（v1 に根1〜4 を当てる）。文脈（台帳の行の表）が無い時は v1 のまま。
 *   柱は生きている段の物だけを先にする（済んだ・やめた柱へはまとめない）
 */
export function shadowClassOf(
  p: Pick<St2PlanRow, "id" | "action" | "target" | "basis" | "reason">, eff: ShadowEffect, byId?: ReadonlyMap<number, ShadowCtxRow>,
): { cls: ShadowClass; target: number | null; why: string; rule: ShadowRule } {
  const out = shadowClassCoreOf(p, eff, byId);
  // 根4: 地図の穴の行はやめない（やめると次の朝の地図の点検が同じ鍵の行を立てる）→ 生きている柱へまとめる・柱が無ければ聞く
  if (!byId || out.cls !== "やめる" || !normTitle(byId.get(p.id)?.title).startsWith(HOLE_TITLE_HEAD)) return out;
  const pil = pillarOf(p.id, byId);
  const pilLive = pil && LIVE_STAGES.has(byId.get(pil.id)?.stage ?? "") ? pil : null;
  return pilLive
    ? { cls: "まとめる", target: pilLive.id, rule: "根4 地図の穴はやめない", why: `地図の穴の行はやめると次の朝に同じ鍵の行が立つ→柱${pilLive.no}（#${pilLive.id}）の仕事へ（元の見立て: ${out.why.slice(0, 40)}）` }
    : { cls: "聞く", target: null, rule: "根4 地図の穴はやめない", why: `地図の穴の行はやめると次の朝に同じ鍵の行が立つ・まとめる柱が無い（元の見立て: ${out.why.slice(0, 40)}）` };
}
function shadowClassCoreOf(
  p: Pick<St2PlanRow, "id" | "action" | "target" | "basis" | "reason">, eff: ShadowEffect, byId?: ReadonlyMap<number, ShadowCtxRow>,
): { cls: ShadowClass; target: number | null; why: string; rule: ShadowRule } {
  const v1 = { ...shadowClassV1Of(p, eff), rule: "v1" as ShadowRule };
  if (!byId) return v1;
  const pil = pillarOf(p.id, byId);
  const pilLive = pil && LIVE_STAGES.has(byId.get(pil.id)?.stage ?? "") ? pil : null;
  if (p.basis === "redetect_done" && pilLive) {
    return { cls: "まとめる", target: pilLive.id, rule: "根1 閉じた後にまた出た", why: `閉じた #${p.target ?? "?"} の後に同じ題がまた出た＝直しが保たれていない→柱${pilLive.no}（#${pilLive.id}）の仕事へ` };
  }
  if (p.action === "bundle" && p.target != null) {
    const b = byId.get(p.target);
    const up = b?.parent_id != null ? byId.get(b.parent_id) : undefined;
    if (b && isBundleTitle(b.title) && b.stage === "todo" && !b.progress_at && up && LIVE_STAGES.has(up.stage)) {
      return { cls: "まとめる", target: up.id, rule: "根2 止まった束の親へ", why: `束 #${b.id} は一度も進んでいない→その親 #${up.id} へ` };
    }
  }
  if (p.action === "ask" && p.basis === "none" && pilLive) {
    return { cls: "まとめる", target: pilLive.id, rule: "根3 材料なしは柱へ", why: `材料なし→柱${pilLive.no}（#${pilLive.id}）の仕事に畳む（親の id を付けるだけ・元の字は消さない）` };
  }
  return v1;
}
/** 古い順の N本（止まった日数の多い順・同じなら番号の小さい順）の影の一覧 */
export function shadowListOf(rows: ReadonlyArray<St2PlanRow>, effOf: (p: St2PlanRow) => ShadowEffect, n = SHADOW_ROWS, byId?: ReadonlyMap<number, ShadowCtxRow>): ShadowRow[] {
  return [...rows].sort((a, b) => b.ageDays - a.ageDays || a.id - b.id).slice(0, Math.max(0, n)).map((p) => {
    const eff = effOf(p);
    const c = shadowClassOf(p, eff, byId);
    const v1 = shadowClassV1Of(p, eff);
    return {
      id: p.id, ageDays: p.ageDays, cls: c.cls, target: c.target, why: c.why, basis: p.basis, certainty: p.certainty, effect: eff, ownerRequest: p.ownerRequest,
      rule: c.rule, v1: { cls: v1.cls, target: v1.target },
      closeBy: p.ownerRequest || c.cls === "やめる" ? "竹内さん" : "統括役",
    };
  });
}
/** v1 の分けだけの一覧（採点で v1 と v2 を並べる時） */
export const shadowV1Of = (list: ReadonlyArray<ShadowRow>): Array<Pick<ShadowRow, "id" | "cls" | "target">> => list.map((r) => ({ id: r.id, cls: r.v1.cls, target: r.v1.target }));
export type ShadowCounts = { n: number; byClass: Record<ShadowClass, number>; byEffect: Record<ShadowEffect["kind"], number>; keepNoEffect: number; ownerRequest: number };
export function shadowCountsOf(list: ReadonlyArray<ShadowRow>, plan?: ReadonlyArray<Pick<St2PlanRow, "id" | "action">>): ShadowCounts {
  const byClass = Object.fromEntries(SHADOW_CLASSES.map((c) => [c, 0])) as Record<ShadowClass, number>;
  const byEffect: Record<ShadowEffect["kind"], number> = { 外れの番: 0, 柱: 0, なし: 0 };
  for (const r of list) { byClass[r.cls]++; byEffect[r.effect.kind]++; }
  const keepIds = new Set((plan ?? []).filter((p) => p.action === "keep").map((p) => p.id));
  return { n: list.length, byClass, byEffect, keepNoEffect: list.filter((r) => keepIds.has(r.id) && r.cls !== "残す").length, ownerRequest: list.filter((r) => r.ownerRequest).length };
}

// ─── 採点（統括役 01/02「まず30本を分けさせ、私とあなたが見た分けと比べて当たりを出す。当たりの数が出るまでは台帳に書かず一覧だけ」） ────────────────
export type ShadowLabel = { boss?: string | null; w1?: string | null; bossTarget?: number | null; w1Target?: number | null; note?: string | null };
/** 分けの字（「残す 柱3」「まとめる #1778」「やめる（…）」「聞く」）→ 4つのどれか */
export function shadowClassText(s: string | null | undefined): ShadowClass | null {
  const t = String(s ?? "").trim();
  if (!t) return null;
  if (/^残/.test(t)) return "残す";
  if (/^(まとめ|束ね)/.test(t)) return "まとめる";
  if (/^(やめ|止め)/.test(t)) return "やめる";
  if (/^(聞|分から)/.test(t)) return "聞く";
  return null;
}
export type ShadowScore = {
  n: number; labeled: number; gold: number; hits: number; rate: number | null; targetHits: number; targetGold: number; split: number[];
  /** 聞くを除いた（決めた）行の当たり＝聞くに逃げた分を外して見る数。targetNear＝先が正解の先の親か子（同じ木の1段違い） */
  decided: number; decidedHits: number; targetNear: number;
  byClass: Record<ShadowClass, { gold: number; hit: number }>; confusion: Record<string, number>;
  vsBoss: { n: number; hit: number }; vsW1: { n: number; hit: number }; bossW1: { n: number; agree: number };
};
/**
 * 正解＝2人（統括役と W1）の分けが合った行（w1 が無い間は統括役の分けだけ＝gold は統括役・後で w1 が付いたら合った行だけ）。
 *   当たり＝見立て係の分けが正解と同じ。まとめるの先の # は targetHits（正解の先が書いてある行だけ数える）。2人が割れた行は split（竹内さんの問いの候補）
 */
export function scoreShadow(list: ReadonlyArray<Pick<ShadowRow, "id" | "cls" | "target">>, labels: Readonly<Record<string, ShadowLabel>>, o: { bossOnly?: boolean; parentOf?: (id: number) => number | null } = {}): ShadowScore {
  const byClass = Object.fromEntries(SHADOW_CLASSES.map((c) => [c, { gold: 0, hit: 0 }])) as Record<ShadowClass, { gold: number; hit: number }>;
  const confusion: Record<string, number> = {};
  const out: ShadowScore = { n: list.length, labeled: 0, gold: 0, hits: 0, rate: null, targetHits: 0, targetGold: 0, split: [], decided: 0, decidedHits: 0, targetNear: 0, byClass, confusion, vsBoss: { n: 0, hit: 0 }, vsW1: { n: 0, hit: 0 }, bossW1: { n: 0, agree: 0 } };
  for (const r of list) {
    const l = labels[String(r.id)];
    if (!l) continue;
    const b = shadowClassText(l.boss), w = o.bossOnly ? null : shadowClassText(l.w1);
    if (b || w) out.labeled++;
    if (b) { out.vsBoss.n++; if (b === r.cls) out.vsBoss.hit++; }
    if (w) { out.vsW1.n++; if (w === r.cls) out.vsW1.hit++; }
    if (b && w) { out.bossW1.n++; if (b === w) out.bossW1.agree++; else { out.split.push(r.id); continue; } }
    const g = b && (o.bossOnly || w) ? b : null;
    if (!g) continue;
    out.gold++; byClass[g].gold++;
    const key = `${g}→${r.cls}`; confusion[key] = (confusion[key] ?? 0) + 1;
    if (g === r.cls) { out.hits++; byClass[g].hit++; }
    if (r.cls !== "聞く") { out.decided++; if (g === r.cls) out.decidedHits++; }
    if (g === "まとめる" && l.bossTarget != null) {
      out.targetGold++;
      if (r.cls === "まとめる" && r.target === l.bossTarget) out.targetHits++;
      else if (r.cls === "まとめる" && r.target != null && o.parentOf && (o.parentOf(l.bossTarget) === r.target || o.parentOf(r.target) === l.bossTarget)) out.targetNear++;
    }
  }
  out.rate = out.gold ? Math.round((out.hits / out.gold) * 1000) / 10 : null;
  return out;
}

// ─── 蛇口（統括役 01/02「新しい行が1日60本も増える元を種類別に数え、同じ型の行があれば足さずに親の行の数を上げる形にできるか」） ────────────────
export type FaucetHead = { head: string; origin: string; n: number; done: number; open: number; dupAtBirth: number };
export type Faucet = { days: number; total: number; perDay: number; byOrigin: Record<string, number>; heads: FaucetHead[]; dupAtBirth: number };
type FaucetRow = Pick<St2LedgerRow, "id" | "title" | "stage" | "origin" | "parent_id" | "created_at" | "done_at" | "updated_at">;
/** 行の型の字（題の頭・束・頭なし）。頭の語は titleHeadOf（20字まで・値を拾わない） */
export const faucetHeadOf = (title: string | null | undefined): string => titleHeadOf(title) ?? (/^束: /.test(normTitle(title)) ? "束" : "(頭なし)");
const closedStage = (s: string) => s === "done" || s === "dropped";
/**
 * 直近 days 日に作った行を 型（題の頭 × origin）ごとに数える。dupAtBirth＝作った時に、同じ頭・同じ親の行が先にあって、その時まだ閉じていなかった数
 *   （＝「同じ頭の開いた行があれば足さずに親の数を上げる」の線で足さずに済んだ数の見込み。頭なしは数えない＝型が分からない）
 */
export function faucetOf(rows: ReadonlyArray<FaucetRow>, nowMs: number, days = 7): Faucet {
  const from = nowMs - days * D;
  const recent = rows.filter((r) => (msOf(r.created_at) ?? 0) >= from);
  const byOrigin: Record<string, number> = {};
  const heads = new Map<string, FaucetHead>();
  const byKey = new Map<string, Array<{ id: number; at: number; closedAt: number }>>();
  for (const r of rows) {
    const head = faucetHeadOf(r.title);
    if (head === "(頭なし)") continue;
    const k = `${head}|${r.parent_id ?? "-"}`;
    const xs = byKey.get(k) ?? [];
    xs.push({ id: r.id, at: msOf(r.created_at) ?? 0, closedAt: closedStage(r.stage) ? (msOf(r.done_at) ?? msOf(r.updated_at) ?? Infinity) : Infinity });
    byKey.set(k, xs);
  }
  let dup = 0;
  for (const r of recent) {
    const origin = r.origin ?? "(空)";
    byOrigin[origin] = (byOrigin[origin] ?? 0) + 1;
    const head = faucetHeadOf(r.title);
    const k = `${head}|${origin}`;
    const h = heads.get(k) ?? { head, origin, n: 0, done: 0, open: 0, dupAtBirth: 0 };
    h.n++;
    if (closedStage(r.stage)) h.done++; else h.open++;
    if (head !== "(頭なし)") {
      const at = msOf(r.created_at) ?? 0;
      const sib = (byKey.get(`${head}|${r.parent_id ?? "-"}`) ?? []).some((x) => x.id !== r.id && (x.at < at || (x.at === at && x.id < r.id)) && x.closedAt > at);
      if (sib) { h.dupAtBirth++; dup++; }
    }
    heads.set(k, h);
  }
  return { days, total: recent.length, perDay: Math.round((recent.length / days) * 10) / 10, byOrigin, heads: [...heads.values()].sort((a, b) => b.n - a.n || (a.head < b.head ? -1 : a.head > b.head ? 1 : 0)), dupAtBirth: dup };
}

// ─── 物差しの1行と朝の1行 ───────────────────────────────────────────────────────────────────────
export type ShadowQdRow = { day: string; metric: string; scope: "all"; value: number; n: number; detail: Record<string, unknown> };
/** quality_daily の1行（value＝影の本数・n＝止まった行の全部・detail に4つの分け・効き目・蛇口の要約・採点があれば当たり） */
export function shadowQdRowOf(day: string, o: { total: number; counts: ShadowCounts; faucet: Faucet; score?: ShadowScore | null; scoreV1?: ShadowScore | null; planByAction?: Record<string, number> | null; byRule?: Record<string, number> | null }): ShadowQdRow {
  return {
    day, metric: SHADOW_METRIC, scope: "all", value: o.counts.n, n: o.total,
    detail: {
      by_class: o.counts.byClass, by_effect: o.counts.byEffect, keep_no_effect: o.counts.keepNoEffect, owner_request: o.counts.ownerRequest, plan_by_action: o.planByAction ?? null,
      faucet: { days: o.faucet.days, total: o.faucet.total, per_day: o.faucet.perDay, by_origin: o.faucet.byOrigin, dup_at_birth: o.faucet.dupAtBirth, top: o.faucet.heads.slice(0, 5).map((h) => ({ head: h.head, origin: h.origin, n: h.n, done: h.done, dup: h.dupAtBirth })) },
      score: o.score ? { gold: o.score.gold, hits: o.score.hits, rate: o.score.rate, split: o.score.split.length, decided: o.score.decided, decided_hits: o.score.decidedHits, target_hits: o.score.targetHits, target_near: o.score.targetNear, target_gold: o.score.targetGold } : null,
      score_v1: o.scoreV1 ? { gold: o.scoreV1.gold, hits: o.scoreV1.hits, rate: o.scoreV1.rate, target_hits: o.scoreV1.targetHits } : null,
      by_rule: o.byRule ?? null,
      shadow: true, llm_usd: SHADOW_LLM_BUDGET_USD,
    },
  };
}
/** 朝の1枚の1行（新しい晩の1行だけ読む）。行が無ければ「書いていない」 */
export function shadowMorningLineOf(rows: ReadonlyArray<{ day: string; metric: string; value: number | string | null; n: number | string | null; detail?: unknown }>): string {
  const r = [...rows].filter((x) => x.metric === SHADOW_METRIC).sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : 0))[0];
  if (!r) return "- 第2の竹内の見立て係（#2235・影）: まだ書いていない（晩の鎖 scripts/backlog-st2.ts --shadow --write・quality_daily backlog_st2:shadow）";
  const d = (r.detail ?? {}) as { by_class?: Record<string, number>; by_effect?: Record<string, number>; faucet?: { total?: number; per_day?: number; dup_at_birth?: number }; score?: { gold?: number; hits?: number; rate?: number | null } | null; score_v1?: { gold?: number; hits?: number; rate?: number | null } | null };
  const c = d.by_class ?? {}, e = d.by_effect ?? {}, f = d.faucet ?? {};
  const v1 = d.score_v1 && d.score_v1.gold ? `・見立てのまま ${d.score_v1.hits}/${d.score_v1.gold}` : "";
  const score = d.score && d.score.gold ? `採点 ${d.score.hits}/${d.score.gold}（${d.score.rate ?? "—"}%${v1}）` : "採点 まだ";
  return `- 第2の竹内の見立て係（#2235・影・台帳に書かない・${r.day}）: 止まった行 ${Number(r.n ?? 0)}・古い順 ${Number(r.value ?? 0)}本 残す ${c["残す"] ?? 0}・まとめる ${c["まとめる"] ?? 0}・やめる ${c["やめる"] ?? 0}・聞く ${c["聞く"] ?? 0}`
    + `（効き目 外れの番 ${e["外れの番"] ?? 0}・柱だけ ${e["柱"] ?? 0}・なし ${e["なし"] ?? 0}）・${score}｜蛇口 7日 ${f.total ?? 0}行（1日 ${f.per_day ?? 0}・同じ頭の開いた行がある足し ${f.dup_at_birth ?? 0}）`;
}
