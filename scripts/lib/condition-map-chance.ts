// scripts/lib/condition-map-chance.ts — 条件の地図の行（CONDITION_MAP_LINE）の機会の大きさを、竹内さんの全部の番で数える部品（純関数・DB/LLM なし）
//
// 2026-12-29 作業員W1（台帳 #2038・柱4・#1759 ③ の続き・統括役 12/29 9時台「先に機会の大きさを数える」）:
//   条件の地図の行は既定 off のまま（#1759 ③ の決め）。影の比べ（12/06 の決め・1日 $3 の内）を積む前に、
//   ①竹内さんの全部の番（7/11〜）で「条件の行が出るはずの番」（前の検索の記録があり、ずれている番）が何番あるか
//   ②その番の竹内さんの一手が、ずれを直す方（探し直し・条件の確かめ）だった数
//   を数える。少なければ訳を書いて todo で止める。多ければ数を付けて影の比べの案を出す。
//   ■ 本番の読みをそのまま写す（condition-map-brain.brainConditionMapMaterial）: その時刻の14日前からの検索を新しい順に12回 → サイトごとの最新
//     （latestAuditPerSite）→ 切れている葉（conditionCutsOf）。関数は本番の物をそのまま呼ぶ（線を2つ持たない）。
//     番の時刻は番のお客様の最初の発言（conductor_turn_vectors.turn_at）。その前の検索だけを見る（ブレインが動く時より前の物だけ＝少し下に寄る）。
//   ■ 写しきれない所は上と下の2つで数える: 本番は「その番の時のお客様の行」で、検索の後に変わった欄を外す（changedSinceSearch）。
//     その時の行は残っていないので、上＝外さない（current なし）・下＝番の後の最初の検索の写し（無ければ今の行）で外す（番の後に変わった欄も外れる）。
//     保存した検索の形の決め（condition_tiers.search_mode）は今の行しか無いので、番より前に決まっていた（at が番以前）時だけ渡す。
//   ■ 一手の分け方: 探し直し＝AIX の物件を送る（property_send・property_recommendation）か返信の探す宣言（customer-sim-shadow の pickup_promise）。
//     条件の確かめ＝AIX の条件ヒアリング（condition_hearing）か返信で条件を聞く（reply-context の STAFF_CONDITION_ASK_RE）か、
//     切れる欄の語のある問いの文（私の読み・CUT_FIELD_ASK_WORDS・line-watch-judge の asksCustomer）。どの網で決まったかも数える。
//   ■ 比べの側: 検索はあるが切れていない番の一手と、72時間の探し直しの割合（条件の行の無い番でもこれだけ直す方がある＝線の目安）。
//   ■ お客様の文・名前・id は持たない・出さない（数だけ）。
import { CONDITION_FIELDS, CONDITION_SITES, type ConditionFieldName, type ConditionSite } from "../../app/lib/condition-map";
import { CONDITION_MAP_LOOKBACK_DAYS, conditionCutsOf, latestAuditPerSite, type ConditionCut } from "../../app/lib/condition-map-brain";
import { auditObs, type AuditLike, type StoredSearchMode } from "../../app/lib/condition-map-measure";
import { staffActsOf } from "../../app/lib/customer-sim-shadow";
import { STAFF_CONDITION_ASK_RE } from "../../app/lib/reply-context";
import { asksCustomer } from "../../app/lib/line-watch-judge";

/** 本番の読み（condition-map-brain.readAudits の .limit(12)）と同じ回数 */
export const CHANCE_AUDIT_LIMIT = 12;
/** 番の後の探し直しを見る時間 */
export const CHANCE_RESEARCH_HOURS = 72;
/** 毎日の数を見る日数 */
export const CHANCE_RECENT_DAYS = 30;
/** 私の線（多い＝影の比べの案を出す）: 直近の下の数が1日この番以上、かつ直す方の割合が比べの側よりこのポイント以上高い */
export const CHANCE_LINE = { perDay: 1, liftPt: 10 } as const;

export type ChanceAudit = AuditLike & { atMs: number };

const DAY_MS = 86_400_000;
const siteOf = (s: string | null | undefined): ConditionSite | null => ((CONDITION_SITES as readonly string[]).includes(s ?? "") ? (s as ConditionSite) : null);

/** 番の時刻の前の検索（本番の readAudits と同じ形: [番−14日, 番)・新しい順・12回まで）。auditsOldestFirst は古い順 */
export function auditsBeforeTurn(auditsOldestFirst: readonly ChanceAudit[], turnAtMs: number): ChanceAudit[] {
  const since = turnAtMs - CONDITION_MAP_LOOKBACK_DAYS * DAY_MS;
  const out: ChanceAudit[] = [];
  for (let i = auditsOldestFirst.length - 1; i >= 0 && out.length < CHANCE_AUDIT_LIMIT; i--) {
    const a = auditsOldestFirst[i];
    if (a.atMs >= turnAtMs) continue;
    if (a.atMs < since) break;
    out.push(a);
  }
  return out;
}

/** 保存した検索の形の決めのうち、その番より前に決まっていた物だけ（at が無い・番より後は渡さない） */
export function storedModeAtTurn(searchMode: unknown, turnAtMs: number): StoredSearchMode {
  if (!searchMode || typeof searchMode !== "object") return null;
  const m = searchMode as { place?: unknown; needs_check?: unknown; at?: unknown };
  const at = typeof m.at === "string" ? Date.parse(m.at) : Number.NaN;
  if (!Number.isFinite(at) || at > turnAtMs) return null;
  return { place: typeof m.place === "string" ? m.place : null, needs_check: !!m.needs_check, at: m.at as string };
}

/** 下の数えの「その時の行」: 番の後の最初の検索の写し（無ければ今の行） */
export function laterCurrentOf(auditsOldestFirst: readonly ChanceAudit[], turnAtMs: number, nowRow: Record<string, unknown> | null): Record<string, unknown> | null {
  const next = auditsOldestFirst.find((a) => a.atMs >= turnAtMs && a.customer_snapshot);
  return next?.customer_snapshot ?? nowRow ?? null;
}

export type ChanceCuts = { searched: boolean; sites: number; upper: ConditionCut[]; lower: ConditionCut[] };
/** その番で条件の行が出るはずか（上＝外さない・下＝後の写しで外す）。searched＝14日の内に入れようとした値のある検索がある */
export function chanceCutsAt(auditsOldestFirst: readonly ChanceAudit[], turnAtMs: number, storedMode: StoredSearchMode, nowRow: Record<string, unknown> | null): ChanceCuts {
  const latest = latestAuditPerSite(auditsBeforeTurn(auditsOldestFirst, turnAtMs));
  if (!latest.length) return { searched: false, sites: 0, upper: [], lower: [] };
  return {
    searched: true, sites: latest.length,
    upper: conditionCutsOf(latest, storedMode, null),
    lower: conditionCutsOf(latest, storedMode, laterCurrentOf(auditsOldestFirst, turnAtMs, nowRow)),
  };
}

export type ChanceMove = "探し直し" | "条件の確かめ" | "ほか";
export const CHANCE_MOVES: readonly ChanceMove[] = ["探し直し", "条件の確かめ", "ほか"];
/** どの網で決まったか */
export type ChanceVia =
  | "AIX:物件を送る" | "AIX:条件ヒアリング" | "返信:探す宣言" | "返信:条件を聞く" | "返信:欄の問い（私の読み）" | "AIX:ほか" | "返信:ほか" | "返信の文が読めない";
const SEND_AIX = new Set(["property_send", "property_recommendation"]);
/** 切れる欄の語（私の読み・狭く）。検索の形（search_mode）は竹内さんがお客様に聞く欄ではないので持たない */
export const CUT_FIELD_ASK_WORDS: Readonly<Partial<Record<ConditionFieldName, RegExp>>> = {
  area_station: /ご希望の?(?:エリア|地域|駅|沿線)|エリア|沿線|(?:以外|ほか|他)の(?:駅|エリア|地域)|駅(?:周辺|付近|沿い)/,
  rent: /家賃|賃料|予算|[0-9.]+\s*万円?(?:以下|以内|まで|前後|程度|くらい|位)/,
  floor_plan: /間取り|ワンルーム|[1-5]\s*(?:SLDK|LDK|SDK|DK|K|R)(?![A-Za-z])/,
  building_age: /築/,
  walk: /徒歩/,
};
/** 欄の問いにしない文（待ち合わせ・集合の確かめ） */
const NOT_CONDITION_ASK_RE = /待ち合わせ|集合/;
const sentencesOf = (t: string): string[] => t.split(/\n+|(?<=[。！!？?])/u).map((s) => s.trim()).filter(Boolean);
/** 文の中で、切れる欄の語のある問いの欄（重なりあり・地図の正本の順） */
export function askedCutFieldsOf(text: string | null | undefined): ConditionFieldName[] {
  const t = String(text ?? "").normalize("NFKC");
  const hit = new Set<ConditionFieldName>();
  for (const s of sentencesOf(t)) {
    if (!asksCustomer(s) || NOT_CONDITION_ASK_RE.test(s)) continue;
    for (const [f, re] of Object.entries(CUT_FIELD_ASK_WORDS) as Array<[ConditionFieldName, RegExp]>) if (re.test(s)) hit.add(f);
  }
  const order = (f: ConditionFieldName) => CONDITION_FIELDS.findIndex((x) => x.name === f);
  return [...hit].sort((a, b) => order(a) - order(b));
}

export type ChanceMoveOf = { move: ChanceMove; via: ChanceVia; askedCutField: boolean | null };
/**
 * その番の竹内さんの一手 → 直す方か（act_kind は conductor_turn_vectors の reply|aix|both|null・replyText は番の返信の文のまとまり・無ければ null）。
 * AIX を先に見る（both は AIX の種類で決まらなければ返信の文を見る）。askedCutField＝欄の問いの時、切れている欄を聞いたか（ほかは null）
 */
export function chanceMoveOf(o: { actKind: string | null; aixType: string | null; replyText: string | null; cutFields: readonly ConditionFieldName[] }): ChanceMoveOf {
  const hasAix = o.actKind === "aix" || o.actKind === "both";
  if (hasAix && o.aixType && SEND_AIX.has(o.aixType)) return { move: "探し直し", via: "AIX:物件を送る", askedCutField: null };
  if (hasAix && o.aixType === "condition_hearing") return { move: "条件の確かめ", via: "AIX:条件ヒアリング", askedCutField: null };
  if (o.actKind === "aix") return { move: "ほか", via: "AIX:ほか", askedCutField: null };
  const text = o.replyText == null ? null : String(o.replyText);
  if (text == null || !text.trim()) return { move: "ほか", via: o.actKind === "both" ? "AIX:ほか" : "返信の文が読めない", askedCutField: null };
  if (staffActsOf(text).has("pickup_promise")) return { move: "探し直し", via: "返信:探す宣言", askedCutField: null };
  if (STAFF_CONDITION_ASK_RE.test(text.normalize("NFKC"))) return { move: "条件の確かめ", via: "返信:条件を聞く", askedCutField: null };
  const asked = askedCutFieldsOf(text);
  if (asked.length) return { move: "条件の確かめ", via: "返信:欄の問い（私の読み）", askedCutField: asked.some((f) => o.cutFields.includes(f)) };
  return { move: "ほか", via: o.actKind === "both" ? "AIX:ほか" : "返信:ほか", askedCutField: null };
}

export type LeafAfter = "直った" | "まだ" | "比べられない" | "検索なし";
export const LEAF_AFTERS: readonly LeafAfter[] = ["直った", "まだ", "比べられない", "検索なし"];
export type ResearchAfter = { researched: boolean; leaves: LeafAfter[] };
/** 番の後 72時間の探し直し（検索の記録が1つでもあるか）と、切れていた葉がその後の同じサイトの最初の検索で直ったか */
export function researchAfterTurn(auditsOldestFirst: readonly ChanceAudit[], turnAtMs: number, cuts: readonly ConditionCut[], storedMode: StoredSearchMode, hours = CHANCE_RESEARCH_HOURS): ResearchAfter {
  const end = turnAtMs + hours * 3_600_000;
  const after = auditsOldestFirst.filter((a) => a.atMs >= turnAtMs && a.atMs <= end);
  const withIntended = after.filter((a) => !!a.intended);
  const leaves = cuts.map((c): LeafAfter => {
    const a = withIntended.find((x) => c.stage === "staff" || siteOf(x.site) === c.site);
    if (!a) return "検索なし";
    const ob = auditObs(a, storedMode).find((x) => x.field === c.field && x.stage === c.stage);
    return ob?.match === true ? "直った" : ob?.match === false ? "まだ" : "比べられない";
  });
  return { researched: after.length > 0, leaves };
}

/** 1番の数え（数と印だけ・文も id も持たない） */
export type ChanceTurn = {
  dayJst: string;
  /** 検索の記録が始まる前の番（その頃は検索の記録が1つも無い） */
  beforeAudits: boolean;
  hasCustomer: boolean;
  cuts: ChanceCuts;
  move: ChanceMoveOf;
  /** 上で切れていた番だけ（ほかは比べの側の探し直しの有無だけ・葉は空） */
  research: ResearchAfter | null;
};

const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 1000) / 10 : null);
const pctS = (a: number, b: number) => { const p = pct(a, b); return p == null ? "—" : `${p}%`; };
const fixOf = (t: ChanceTurn) => t.move.move !== "ほか";
const fieldJa = (f: ConditionFieldName) => CONDITION_FIELDS.find((x) => x.name === f)?.ja ?? f;
const countBy = <T,>(xs: readonly T[], key: (x: T) => string): Map<string, number> => { const m = new Map<string, number>(); for (const x of xs) { const k = key(x); m.set(k, (m.get(k) ?? 0) + 1); } return m; };
const topLine = (m: Map<string, number>, max = 8) => [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, max).map(([k, n]) => `${k} ${n}`).join("・") || "なし";

export type ChanceGroup = { n: number; fix: number; byMove: Record<ChanceMove, number>; byVia: Map<string, number>; askedCut: number; researched: number };
function groupOf(ts: readonly ChanceTurn[]): ChanceGroup {
  const byMove = { 探し直し: 0, 条件の確かめ: 0, ほか: 0 } as Record<ChanceMove, number>;
  for (const t of ts) byMove[t.move.move]++;
  return {
    n: ts.length, fix: ts.filter(fixOf).length, byMove, byVia: countBy(ts, (t) => t.move.via),
    askedCut: ts.filter((t) => t.move.askedCutField === true).length, researched: ts.filter((t) => t.research?.researched).length,
  };
}

export type ChanceSummary = {
  n: number; beforeAudits: number; noCustomer: number; noSearch: number; searched: number;
  upper: ChanceGroup; lower: ChanceGroup; base: ChanceGroup;
  fieldsUpper: Map<string, number>; fieldsLower: Map<string, number>; narrowUpper: number;
  leaves: Record<LeafAfter, number>;
  recent: { days: number; from: string; to: string; upper: number; lower: number; searched: number; maxUpperDay: number; daysWithUpper: number };
};
/** 番の数え → まとめ（todayJst の前日までの recentDays 日を「直近」にする） */
export function chanceSummaryOf(turns: readonly ChanceTurn[], todayJst: string, recentDays = CHANCE_RECENT_DAYS): ChanceSummary {
  const audited = turns.filter((t) => !t.beforeAudits);
  const withCust = audited.filter((t) => t.hasCustomer);
  const searched = withCust.filter((t) => t.cuts.searched);
  const upperTs = searched.filter((t) => t.cuts.upper.length > 0);
  const lowerTs = searched.filter((t) => t.cuts.lower.length > 0);
  const baseTs = searched.filter((t) => t.cuts.upper.length === 0);
  const fields = (ts: readonly ChanceTurn[], side: "upper" | "lower") => {
    const m = new Map<string, number>();
    for (const t of ts) for (const f of new Set(t.cuts[side].map((c) => fieldJa(c.field)))) m.set(f, (m.get(f) ?? 0) + 1);
    return m;
  };
  const leaves = { 直った: 0, まだ: 0, 比べられない: 0, 検索なし: 0 } as Record<LeafAfter, number>;
  for (const t of upperTs) for (const l of t.research?.leaves ?? []) leaves[l]++;
  const toMs = Date.parse(`${todayJst}T00:00:00+09:00`);
  const fromDay = new Date(toMs - recentDays * DAY_MS + 9 * 3_600_000).toISOString().slice(0, 10);
  const toDay = new Date(toMs - DAY_MS + 9 * 3_600_000).toISOString().slice(0, 10);
  const inRecent = (t: ChanceTurn) => t.dayJst >= fromDay && t.dayJst <= toDay;
  const perDayUpper = countBy(upperTs.filter(inRecent), (t) => t.dayJst);
  return {
    n: turns.length, beforeAudits: turns.length - audited.length, noCustomer: audited.length - withCust.length, noSearch: withCust.length - searched.length, searched: searched.length,
    upper: groupOf(upperTs), lower: groupOf(lowerTs), base: groupOf(baseTs),
    fieldsUpper: fields(upperTs, "upper"), fieldsLower: fields(lowerTs, "lower"), narrowUpper: upperTs.filter((t) => t.cuts.upper.some((c) => c.narrow)).length,
    leaves,
    recent: {
      days: recentDays, from: fromDay, to: toDay, upper: upperTs.filter(inRecent).length, lower: lowerTs.filter(inRecent).length, searched: searched.filter(inRecent).length,
      maxUpperDay: Math.max(0, ...Array.from(perDayUpper.values())), daysWithUpper: perDayUpper.size,
    },
  };
}

/** 私の線で読む（多い＝影の比べの案・少ない＝訳を書いて todo で止める）。数が無い時は「分からない」 */
export function chanceVerdictOf(s: ChanceSummary): { verdict: "多い" | "少ない" | "分からない"; why: string } {
  const perDay = s.recent.days > 0 ? s.recent.lower / s.recent.days : 0;
  const perDayS = `直近${s.recent.days}日の下の数 1日 ${Math.round(perDay * 100) / 100}番（線 ${CHANCE_LINE.perDay}）`;
  if (s.upper.n === 0) return { verdict: "少ない", why: `条件の行が出るはずの番が上でも0・${perDayS}` };
  if (s.lower.n === 0) return { verdict: "少ない", why: `下の数が0（上 ${s.upper.n} は全部、番の後に変わった欄だけ）・${perDayS}` };
  const lowerP = pct(s.lower.fix, s.lower.n), baseP = pct(s.base.fix, s.base.n);
  if (lowerP == null || baseP == null) return { verdict: "分からない", why: `比べの側（検索はあるが切れていない番）が0で、直す方の割合の差が出ない・${perDayS}` };
  const lift = lowerP - baseP;
  const liftS = `直す方の割合の差 ${Math.round(lift * 10) / 10}pt（下 ${lowerP}%・比べの側 ${baseP}%・線 ${CHANCE_LINE.liftPt}pt）`;
  return perDay >= CHANCE_LINE.perDay && lift >= CHANCE_LINE.liftPt ? { verdict: "多い", why: `${perDayS}・${liftS}` } : { verdict: "少ない", why: `${perDayS}・${liftS}` };
}

const moveLine = (g: ChanceGroup) => `${g.n}番: 直す方 ${g.fix}（${pctS(g.fix, g.n)}）＝探し直し ${g.byMove["探し直し"]}・条件の確かめ ${g.byMove["条件の確かめ"]}・ほか ${g.byMove["ほか"]}`;
/** 出力の行（数だけ） */
export function chanceLines(s: ChanceSummary): string[] {
  const v = chanceVerdictOf(s);
  return [
    `番の内訳: 全部 ${s.n}・検索の記録が始まる前 ${s.beforeAudits}・お客様の行が無い ${s.noCustomer}・14日の内に検索が無い ${s.noSearch}・検索あり ${s.searched}`,
    `条件の行が出るはずの番: 上 ${s.upper.n}（${pctS(s.upper.n, s.searched)}・検索ありの内）・下 ${s.lower.n}（${pctS(s.lower.n, s.searched)}）・狭い（欲しい物件が漏れる）を含む ${s.narrowUpper}`,
    `切れていた欄（上・番の数）: ${topLine(s.fieldsUpper)}｜下: ${topLine(s.fieldsLower)}`,
    `竹内さんの一手（上） ${moveLine(s.upper)}｜網: ${topLine(s.upper.byVia)}｜欄の問いで切れた欄を聞いた ${s.upper.askedCut}`,
    `竹内さんの一手（下） ${moveLine(s.lower)}`,
    `比べの側（検索はあるが切れていない） ${moveLine(s.base)}｜網: ${topLine(s.base.byVia)}`,
    `${CHANCE_RESEARCH_HOURS}時間の内の探し直し: 上 ${s.upper.researched}/${s.upper.n}（${pctS(s.upper.researched, s.upper.n)}）・比べの側 ${s.base.researched}/${s.base.n}（${pctS(s.base.researched, s.base.n)}）｜切れていた葉のその後（上）: ${LEAF_AFTERS.map((l) => `${l} ${s.leaves[l]}`).join("・")}`,
    `直近${s.recent.days}日（${s.recent.from}〜${s.recent.to}）: 検索あり ${s.recent.searched}・上 ${s.recent.upper}（1日 ${Math.round((s.recent.upper / Math.max(1, s.recent.days)) * 100) / 100}・多い日 ${s.recent.maxUpperDay}・出た日 ${s.recent.daysWithUpper}）・下 ${s.recent.lower}（1日 ${Math.round((s.recent.lower / Math.max(1, s.recent.days)) * 100) / 100}）`,
    `機会の読み（私の線）: ${v.verdict}（${v.why}）`,
  ];
}
