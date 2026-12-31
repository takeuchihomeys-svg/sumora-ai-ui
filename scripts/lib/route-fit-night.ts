// scripts/lib/route-fit-night.ts — #2003 L2 4段目の答え（meta.route_fit）の晩の数え（純関数・LLM 0・DB 0）
//
// 2026-12-31 6時台 作業員W1（台帳 #2003・統括役 12/31 5時台の決め 1〜4・晩の数えの書面 12/31 5時台）:
//   理解の書面（私の要約）:
//   ① 形: 順に行う手（答案の行を分ける → 3つを数える → 1行に出す）。分かれ道は答えの有無（段なし／読めない／食い違い／向かわない／向かう）だけ。
//   ② 前提: 入口は試験の答案の brain.flow_marks.rfc（段を見せた番）・brain.route_fit・brain.material_marks・brain.reply_direction と、
//      元の番の近い番の表の行（その番の駅 route_node・実際の次の駅 later[0].n）。出口は手元のファイルの1行（quality_daily に書かない＝決め 2）。
//      例外: 段を見せていない番は数えない。答えの読めない番（答えなし・形の誤り＝meta で null になり答案に残らないので区別できない）・食い違い（clash）・
//      元の番が引けない・次の駅が無い番は、分母から外して別に数える。
//   ③ 入れ物: 駅 → 向かう先（LeadToV）は迷いの無い駅だけ（決め 3）。迷う3つ（viewed・proposing・interested）は分母から外し、
//      2つの読み（A＝その駅へ向かうこの番の手・B＝着いた後の手・統括役の読み）での一致を番の数と並べる（決めは数を見て統括役）。
//      5段目の線（決め 2: ② が案内より 5点以上上 かつ ① が 80% 未満）は迷いの無い駅だけで見る・自動では切り替えない。
//      食い違いは元の番の駅ごとに数える（決め 4・地図の道の文が誤って読まれやすい駅を見つける）。
//   ④ 言い直し: ブレインが向かうと答えた道を、書き手の案内と、竹内さんが実際に進んだ駅の両方と比べる。ブレインの方が実際に近い時だけ、
//      5段目で書き手に渡すかを決める材料にする。
// テスト: scripts/lib/__tests__/route-fit-night.test.ts
import { leadFromDirection, type LeadToV } from "../../app/lib/compose-sentence-plan";
import { BRAIN_ROUTE_FIT_CLASH_MARK, BRAIN_ROUTE_FIT_WHY, brainRouteFitViasListOf, type BrainRouteFitWhy } from "../../app/lib/brain-route-answer";
import { brainRouteSimilarRowOf } from "../../app/lib/brain-route-fit";
import { turnRowKindOf } from "./turn-row-kind";

/** 迷いの無い駅 → 向かう先（統括役 12/31 5時台の決め 3「案のとおりで良い」・end:* は none） */
export const ROUTE_FIT_LEAD_SURE: Readonly<Record<string, LeadToV>> = {
  viewing_arrange: "viewing", viewing_scheduled: "viewing", apply_prep: "apply", applying: "apply", estimate: "estimate",
  inquiry: "ask_send", hearing: "ask_send", pickup: "keep", won: "none",
};
/** 迷う3つ（推測で決めない・2つの読みで並べる）。a＝その駅へ向かうこの番の手・b＝着いた後の手（proposing は b の読みが無い＝null） */
export const ROUTE_FIT_LEAD_UNSURE: Readonly<Record<string, { a: LeadToV; b: LeadToV | null }>> = {
  viewed: { a: "viewing", b: "apply" }, interested: { a: "keep", b: "viewing" }, proposing: { a: "keep", b: null },
};
/** 5段目の線（決め 2） */
export const ROUTE_FIT_STAGE5_DIFF_PT = 5;
export const ROUTE_FIT_STAGE5_LEAD_RATE = 0.8;
/** 札の見直しの印（other の割合） */
export const ROUTE_FIT_OTHER_SHARE_LINE = 0.2;

export type StationLead = { kind: "sure"; lead: LeadToV } | { kind: "unsure"; a: LeadToV; b: LeadToV | null } | { kind: "unknown" };
/** 駅 → 向かう先（迷いの無い駅・迷う駅・知らない駅） */
export function stationLeadOf(st: string | null | undefined): StationLead {
  if (!st) return { kind: "unknown" };
  if (st.startsWith("end:")) return { kind: "sure", lead: "none" };
  const s = ROUTE_FIT_LEAD_SURE[st];
  if (s) return { kind: "sure", lead: s };
  const u = ROUTE_FIT_LEAD_UNSURE[st];
  if (u) return { kind: "unsure", a: u.a, b: u.b };
  return { kind: "unknown" };
}

/** 1問の入力（答案の行と、元の番の近い番の表の行から作る・本文・会話 id は持たない） */
export type RouteFitNightRow = {
  id: string;
  /** brain.flow_marks.rfc（段を見せた駅の並び・無い番は段を見せていない） */
  rfc: unknown;
  /** brain.route_fit（答案に残った値） */
  routeFit: unknown;
  /** brain.material_marks */
  marks: unknown;
  /** brain.reply_direction（書き手の案内の文） */
  dir: unknown;
  /** 元の番が近い番の表で引けたか */
  found: boolean;
  /** 元の番の駅（route_node） */
  cur: string | null;
  /** 実際の次の駅（later[0].n） */
  next: string | null;
};

type Road = { via: string; fit: "yes" | "no"; why: BrainRouteFitWhy };
export type RouteFitCase =
  | { k: "no_seg" }
  | { k: "unread" }
  | { k: "clash"; roads: Road[] }
  | { k: "none"; roads: Road[] }
  | { k: "to"; via: string; roads: Road[] };
const WHY = new Set<string>(BRAIN_ROUTE_FIT_WHY);
/** 1問の分け（純関数）。答案の route_fit は brain-route-answer が読んだ後の形（roads の via・fit・why と to）。形が違えば unread */
export function routeFitCaseOf(r: Pick<RouteFitNightRow, "rfc" | "routeFit" | "marks">): RouteFitCase {
  const vias = brainRouteFitViasListOf(r.rfc);
  if (!vias.length) return { k: "no_seg" };
  const a = r.routeFit && typeof r.routeFit === "object" && !Array.isArray(r.routeFit) ? (r.routeFit as { roads?: unknown; to?: unknown }) : null;
  if (!a || !Array.isArray(a.roads) || a.roads.length !== vias.length) return { k: "unread" };
  const roads: Road[] = [];
  for (const [i, x] of (a.roads as unknown[]).entries()) {
    const o = x && typeof x === "object" && !Array.isArray(x) ? (x as { via?: unknown; fit?: unknown; why?: unknown }) : null;
    if (!o || o.via !== vias[i] || (o.fit !== "yes" && o.fit !== "no") || typeof o.why !== "string" || !WHY.has(o.why)) return { k: "unread" };
    roads.push({ via: vias[i], fit: o.fit, why: o.why as BrainRouteFitWhy });
  }
  const clash = !!(r.marks && typeof r.marks === "object" && (r.marks as Record<string, unknown>)[BRAIN_ROUTE_FIT_CLASH_MARK]);
  if (a.to === null) return clash ? { k: "clash", roads } : { k: "unread" };
  if (typeof a.to !== "number" || !Number.isInteger(a.to) || a.to < 0 || a.to > vias.length) return { k: "unread" };
  if (a.to === 0) return { k: "none", roads };
  return { k: "to", via: vias[a.to - 1], roads };
}

type Pair = { n: number; route: number; guide: number };
export type RouteFitNight = {
  rows: number; shown: number; unread: number; clash: number; none: number; to: number;
  /** 食い違いの番を元の番の駅ごとに（- は駅が引けない） */
  clashByStation: Record<string, number>;
  /** ① 向かう道の駅の向かう先と書き手の案内の一致（迷いの無い駅・迷う駅は駅ごとに a と b の読み） */
  lead: { n: number; hit: number; noDir: number; unknownVia: number; unsure: Record<string, { n: number; a: number; b: number | null }> };
  /** ② 実際の次の駅と（ブレインの道・書き手の案内）の一致を同じ番で（迷いの無い駅だけ）＋駅のままの当たり／迷う駅が入る番は a と b の読み */
  next: Pair & { exact: number; notFound: number; noNext: number; noDir: number; unknown: number; unsure: { n: number; a: Pair; b: Pair & { noRead: number } } };
  /** ③ 訳の札（読めた答えの道ごと） */
  why: Record<BrainRouteFitWhy, number>; whyRoads: number;
  /** 5段目の線（迷いの無い駅だけ・番が0の時は null） */
  stage5: { leadRate: number | null; routeRate: number | null; guideRate: number | null; diffPt: number | null; go: boolean };
};

const rate = (a: number, b: number): number | null => (b ? a / b : null);
/** 晩の数え（純関数）: 答案の行 → 3つの数・食い違いの駅・5段目の線 */
export function routeFitNightOf(rows: ReadonlyArray<RouteFitNightRow>): RouteFitNight {
  const out: RouteFitNight = {
    rows: rows.length, shown: 0, unread: 0, clash: 0, none: 0, to: 0, clashByStation: {},
    lead: { n: 0, hit: 0, noDir: 0, unknownVia: 0, unsure: {} },
    next: { n: 0, route: 0, guide: 0, exact: 0, notFound: 0, noNext: 0, noDir: 0, unknown: 0, unsure: { n: 0, a: { n: 0, route: 0, guide: 0 }, b: { n: 0, route: 0, guide: 0, noRead: 0 } } },
    why: Object.fromEntries(BRAIN_ROUTE_FIT_WHY.map((w) => [w, 0])) as Record<BrainRouteFitWhy, number>, whyRoads: 0,
    stage5: { leadRate: null, routeRate: null, guideRate: null, diffPt: null, go: false },
  };
  for (const r of rows) {
    const c = routeFitCaseOf(r);
    if (c.k === "no_seg") continue;
    out.shown++;
    if (c.k === "unread") { out.unread++; continue; }
    for (const x of c.roads) { out.why[x.why]++; out.whyRoads++; }
    if (c.k === "clash") { out.clash++; const s = r.cur ?? "-"; out.clashByStation[s] = (out.clashByStation[s] ?? 0) + 1; continue; }
    if (c.k === "none") { out.none++; continue; }
    out.to++;
    const via = stationLeadOf(c.via), dir = leadFromDirection(r.dir);
    // ① 書き手の案内と
    if (via.kind === "unknown") out.lead.unknownVia++;
    else if (!dir) out.lead.noDir++;
    else if (via.kind === "sure") { out.lead.n++; if (via.lead === dir) out.lead.hit++; }
    else {
      const u = out.lead.unsure[c.via] ?? (out.lead.unsure[c.via] = { n: 0, a: 0, b: via.b === null ? null : 0 });
      u.n++; if (via.a === dir) u.a++; if (via.b !== null && u.b !== null && via.b === dir) u.b++;
    }
    // ② 実際の次の駅と（同じ番で道と案内を比べる）
    if (!r.found) { out.next.notFound++; continue; }
    if (!r.next) { out.next.noNext++; continue; }
    const nx = stationLeadOf(r.next);
    if (via.kind === "unknown" || nx.kind === "unknown") { out.next.unknown++; continue; }
    if (!dir) { out.next.noDir++; continue; }
    if (via.kind === "sure" && nx.kind === "sure") {
      out.next.n++;
      if (via.lead === nx.lead) out.next.route++;
      if (dir === nx.lead) out.next.guide++;
      if (c.via === r.next) out.next.exact++;
      continue;
    }
    const u = out.next.unsure; u.n++;
    const pick = (x: StationLead, w: "a" | "b"): LeadToV | null => (x.kind === "sure" ? x.lead : x.kind === "unsure" ? x[w] : null);
    const va = pick(via, "a"), na = pick(nx, "a");
    u.a.n++; if (va === na) u.a.route++; if (dir === na) u.a.guide++;
    const vb = pick(via, "b"), nb = pick(nx, "b");
    if (vb === null || nb === null) u.b.noRead++;
    else { u.b.n++; if (vb === nb) u.b.route++; if (dir === nb) u.b.guide++; }
  }
  const lr = rate(out.lead.hit, out.lead.n), rr = rate(out.next.route, out.next.n), gr = rate(out.next.guide, out.next.n);
  const diffPt = rr === null || gr === null ? null : Math.round((rr - gr) * 1000) / 10;
  out.stage5 = { leadRate: lr, routeRate: rr, guideRate: gr, diffPt, go: diffPt !== null && lr !== null && diffPt >= ROUTE_FIT_STAGE5_DIFF_PT && lr < ROUTE_FIT_STAGE5_LEAD_RATE };
  return out;
}

const pc = (a: number, b: number): string => (b ? `${Math.round((a / b) * 1000) / 10}%` : "-");
/** 晩の1行（手元のファイル・#2003 の行に写す数） */
export function routeFitNightLine(label: string, s: RouteFitNight): string {
  const cs = Object.entries(s.clashByStation).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([k, n]) => `${k} ${n}`).join("・") || "なし";
  const un = Object.entries(s.lead.unsure).sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([k, u]) => `${k} ${u.n}番 A ${u.a}${u.b === null ? "・B 読みなし" : `・B ${u.b}`}`).join("／") || "なし";
  const nu = s.next.unsure;
  const other = s.whyRoads ? s.why.other / s.whyRoads : null;
  const whyTxt = BRAIN_ROUTE_FIT_WHY.map((w) => `${w} ${pc(s.why[w], s.whyRoads)}`).join("・");
  const st5 = s.stage5;
  return [
    `route_fit の晩の数え ${label}: 段を見せた番 ${s.shown}/${s.rows}・読めない ${s.unread}・食い違い ${s.clash}（元の番の駅ごと ${cs}）・向かわない ${s.none}・向かう ${s.to}`,
    `① 案内と同じ（迷いの無い駅） ${s.lead.hit}/${s.lead.n}（${pc(s.lead.hit, s.lead.n)}）・案内が読めない ${s.lead.noDir}・知らない駅 ${s.lead.unknownVia}｜迷う駅 ${un}`,
    `② 実際の次の駅（迷いの無い駅・同じ ${s.next.n}番）: 道 ${pc(s.next.route, s.next.n)}・案内 ${pc(s.next.guide, s.next.n)}・差 ${st5.diffPt === null ? "-" : `${st5.diffPt > 0 ? "+" : ""}${st5.diffPt}点`}・駅のまま ${pc(s.next.exact, s.next.n)}`
      + `｜外した番: 元の番なし ${s.next.notFound}・次の駅なし ${s.next.noNext}・案内なし ${s.next.noDir}・知らない駅 ${s.next.unknown}`
      + `｜迷う駅が入る番 ${nu.n}（A: 道 ${pc(nu.a.route, nu.a.n)}・案内 ${pc(nu.a.guide, nu.a.n)}／B ${nu.b.n}番: 道 ${pc(nu.b.route, nu.b.n)}・案内 ${pc(nu.b.guide, nu.b.n)}・読みなし ${nu.b.noRead}）`,
    `③ 訳の札（道 ${s.whyRoads}本） ${whyTxt}${other !== null && other > ROUTE_FIT_OTHER_SHARE_LINE ? "・other が 20% を超えた＝札の見直しの印" : ""}`,
    `5段目の線（② が案内より ${ROUTE_FIT_STAGE5_DIFF_PT}点以上上 かつ ① が ${ROUTE_FIT_STAGE5_LEAD_RATE * 100}% 未満・迷いの無い駅だけ）: ${st5.go ? "届く＝plan に切り替える案を出す（自動では切り替えない）" : "届かない"}`,
  ].join("\n");
}

/** 答案の1行（scripts/brain-exam/results/<label>.jsonl）→ 入力の答案側（純関数・元の番の欄は呼び手が足す） */
export function routeFitAnswerOf(line: unknown): Omit<RouteFitNightRow, "found" | "cur" | "next"> | null {
  const o = line && typeof line === "object" && !Array.isArray(line) ? (line as { id?: unknown; brain?: unknown }) : null;
  if (!o || typeof o.id !== "string") return null;
  const b = o.brain && typeof o.brain === "object" && !Array.isArray(o.brain) ? (o.brain as Record<string, unknown>) : {};
  const fm = b.flow_marks && typeof b.flow_marks === "object" ? (b.flow_marks as { rfc?: unknown }) : null;
  return { id: o.id, rfc: fm?.rfc ?? null, routeFit: b.route_fit, marks: b.material_marks ?? null, dir: b.reply_direction ?? null };
}

/** 元の番の近さ（問題の時刻の前後 2分・scripts/exam-pick-turns と同じ線） */
export const ROUTE_FIT_TURN_NEAR_MS = 120_000;
/** 近い番の表の行（select の turn_at・route_node・later＝direction_detail->later・turn＝actual->>turn） */
export type RouteFitTurnRow = { turn_at?: string | null; route_node?: string | null; later?: unknown; turn?: unknown };
/** 問題の時刻に一番近い本線の行 → その番の駅と実際の次の駅（純関数・A3 の行と型の読めない行と時刻の外の行は使わない・同じ近さは先の行） */
export function routeFitTurnOf(rows: ReadonlyArray<RouteFitTurnRow>, atMs: number): Pick<RouteFitNightRow, "found" | "cur" | "next"> {
  if (!Number.isFinite(atMs)) return { found: false, cur: null, next: null };
  let best: RouteFitTurnRow | null = null, bestD = Infinity;
  for (const r of rows) {
    const t = typeof r.turn_at === "string" ? Date.parse(r.turn_at) : NaN;
    const d = Math.abs(t - atMs);
    if (turnRowKindOf(r.turn) !== "reply" || !Number.isFinite(t) || d > ROUTE_FIT_TURN_NEAR_MS || d >= bestD) continue;
    best = r; bestD = d;
  }
  if (!best) return { found: false, cur: null, next: null };
  const s = brainRouteSimilarRowOf(best);
  return { found: true, cur: s.station, next: s.next };
}
