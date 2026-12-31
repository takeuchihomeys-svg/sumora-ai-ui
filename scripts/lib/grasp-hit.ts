// scripts/lib/grasp-hit.ts — 把握の欄ごとの当たり（grasp:hit:<辞書の鍵>）の物差し（台帳 #1965 ①・純関数・LLM 0・DB 0・本文なし・数と札と駅だけ）
//
// 2026-12-31 作業員W2（台帳 #1965 ①・竹内さん 12/28 1時台「把握の能力もあげていくように」KB f8028c8f・12/29 18時台「AIX-META 土台が足りておらず…仕組で強化するように」6d711388・
//   統括役 12/31 03:27「最初は LLM 0 の物差し ① grasp:hit:<欄> の形と、正解（竹内さんの次の一手・その後の結末・第2の竹内の答え）を決める純関数と試験から」）:
//   ① 形: 番ごと×欄ごとの分かれ道（照らせた＝当たり／外れ・照らせない＝訳つきの未）→ 欄×駅で合流して quality_daily の行（scope takeuchi）。
//   ② 前提: 入口は竹内さんの本線の番（conductor_turn_vectors の writer takeuchi・本線の行だけ＝turn-row-kind.splitTurnRows）と、その番の AIX-META の読み
//      （grasp.f・名は把握の辞書 app/lib/grasp-dictionary の name で読む＝同じ欄の読みは1つの正本から）。正解の元は3つ:
//      駅＝表の route_node（行動台帳から作った駅・読みとは別の元）／竹内さんの次の一手（act_kind・aix_type の家 aixFamilyOf・aims）／
//      その後の結末（表の行の結末の正本 grasp-reread.tableRowOutcomeOf＝turnOutcomeOf の内覧14日・申込30日・止まった7日・窓が閉じていない番は null・写さない）。
//      第2の竹内の答えは番ごとに残っていない＝null（口だけ置く）。
//      例外: 読みの無い番（数えるだけ・読み直しは #1957 ⑥ A5）・札が空・駅の無い番・地図の外の駅（成約など MAIN_ROUTE の外）・時刻の読めない番。
//   ③ 入れ物: 段 sg・ar は駅の正本 app/lib/route-record.sameStation（STATUS_TO_NODE・searching は3駅）で表の駅と照らす。
//      段の点検 cp は語が5つで地図の駅より粗い＝駅の正本の語の集まり route-record.CP_NODES_OF（sameCheckpointStation）で照らし、見出しの数は集まりの当たり。
//      駅がぴったり合った数（sameStation）は detail の exact に残す（粗い照らしで細かい外れが消えないように・統括役 12/31 の足し②）。
//      ar は決まりが作る欄（表の駅と元が近い）＝独立した正解ではない＝detail に印（independent: false）を付け、見出しの当たりに混ぜない（足し④）。
//      買う合図 sig と迷い hes は1番ずつの外れでなく札の並びの効き（札ごとの割合と Brier・会話で前と後に分ける＝meter-brier.convSplitOf）を値にする（統括役 12/29 の足し①）。
//      意図 intent・気持ち emo・考え方 ms は「次の一手と合う」表がまだ無い＝札×一手の家の重なりだけ出して値は出さない（表は全部を見せて統括役の OK の後に足す・足し④と同じ）。
//      同じ札のまま駅が変わった外れは「使い回しの疑い」として別に数える（外さない・足し②）。台帳の行は同じマスが2朝続けて外れ5番以上の時だけ（足し③・ここは数えるだけ）。
//   ④ 言い直し: AIX-META の欄ごとの読みが、竹内さんが実際にした事とその後の結末に合っているかを、欄ごと・駅ごとに数える（外れの多い欄から直して同じ物差しで上がったかを見る）。
// 重ねない: #2081 grasp:substate（判断書の細かい状態の入る率・scripts/lib/digest-substate-rate.ts）・#2092（RAG に AIX-META）・#1957 ⑥ A5（読みの無い番の読み直し）。
// 2026-12-31 作業員W2（台帳 #2148 案B・統括役 12/31 13時台の OK）: 把握の辞書の値の組（set・#2148 案A）がある欄だけ、読んだ札のうち組の外の数と札を
//   数える（KeyTally.offDict・朝の行の「辞書に無い札」・hit の json の tally）。組の無い欄（値の例 values だけ）は数えない。quality_daily の行は変えない
//   （新しい名前を作らない・今の数の値も同じ＝版 GRASP_HIT_VERSION は上げない）。#2148 の線＝意図の辞書に無い札 0 の朝が2朝続く
// 2026-12-31 作業員W2（台帳 #2147・統括役 12/31 14時台の OK）: 組のある欄の札を4つに分ける（dictClassOf）＝組の中・切れ（作る所が字数 setCap で切った組の札
//   ＝その札に寄せて数える・読みの札と札×一手も）・旧の札（setOld・辞書に無い札に入れない）・辞書に無い札（揺れ）。朝の行は全部の期間の数に直近 14日の数を並べる
//   （窓は本番の見張りだけ・12/24 の決め）。気持ちの組・旧の札・字数は把握の辞書（#2147）。quality_daily の行・名前・版は同じ（気持ちと意図は表の欄で行が無い）。
//   #2147 の線＝気持ちの行で辞書に無い札の直近14日が 0（切れは組の札に寄せて別に出す）の朝が2朝続く。切れを 0 にする作る所の直しは #2167
// テスト: scripts/lib/__tests__/grasp-hit.test.ts
import { sameStation, sameCheckpointStation } from "../../app/lib/route-record";
import { MAIN_ROUTE } from "../../app/lib/apply-route-map";
import { parseAr } from "../../app/lib/route-misread-move";
import { aixFamilyOf } from "../../app/lib/aix-family";
import { digestFieldOf, type DigestField } from "../../app/lib/grasp-dictionary";
import type { TurnOutcome } from "./turn-outcomes";
import { tableRowOutcomeOf } from "./grasp-reread";
import { convSplitOf } from "./meter-brier";

export const GRASP_HIT_VERSION = "grasp-hit@2";
export const GRASP_HIT_SOURCE = "grasp-hit-daily";

export type GraspHitKey = "sg" | "cp" | "ar" | "intent" | "sig" | "hes" | "emo" | "ms";
export type GraspHitHow = "station" | "order" | "table";
export type GraspHitField = "段" | "意図" | "買う合図" | "気持ち" | "考え方";
/** 段の照らし方: stage＝駅の正本 sameStation（段の語・駅の id）・checkpoint＝段の点検の語の集まり sameCheckpointStation（CP_NODES_OF） */
export type GraspHitJudge = "stage" | "checkpoint";
export type GraspHitFieldDef = { key: GraspHitKey; field: GraspHitField; how: GraspHitHow; judge?: GraspHitJudge; independent: boolean };
/**
 * 物差しの欄（鍵は把握の辞書の key・読むのは辞書の name）。how: station＝表の駅と照らす・order＝札の並びの効き・table＝表の OK 待ち（重なりだけ）。
 *   independent: 表の駅（正解）と別の元から作る札か。ar は決まりが作る欄で表の駅と元が近い＝false（detail に印・見出しの当たりに混ぜない）
 */
export const GRASP_HIT_FIELDS: ReadonlyArray<GraspHitFieldDef> = [
  { key: "sg", field: "段", how: "station", judge: "stage", independent: true },
  { key: "cp", field: "段", how: "station", judge: "checkpoint", independent: true },
  { key: "ar", field: "段", how: "station", judge: "stage", independent: false },
  { key: "intent", field: "意図", how: "table", independent: true },
  { key: "sig", field: "買う合図", how: "order", independent: true },
  { key: "hes", field: "買う合図", how: "order", independent: true },
  { key: "emo", field: "気持ち", how: "table", independent: true },
  { key: "ms", field: "考え方", how: "table", independent: true },
];
/** 独立した正解でない欄の印の訳（detail と朝の行に出す） */
export const NOT_INDEPENDENT_NOTE = "決まりが作る欄（表の駅と元が近い）＝独立した正解ではない・見出しの当たりに混ぜない";
export const graspHitMetricOf = (k: GraspHitKey): string => `grasp:hit:${k}`;
/** 2026-12-31 #2148 案B: 把握の辞書の値の組（set・#2148 案A）。組の無い欄は null（値の例 values は組ではない＝数えない） */
export const dictSetOf = (k: GraspHitKey): readonly string[] | null => digestFieldOf(k)?.set ?? null;
/** 2026-12-31 #2147: 辞書に無い札・切れ・旧の札の「直近」の日数（窓は本番の見張りだけ・12/24 の決め＝朝の行は全部の期間の数と並べて出す） */
export const OFF_DICT_RECENT_DAYS = 14;
/** 2026-12-31 #2147: 組のある欄の札の分け。in＝組の中・cut＝作る所が字数（setCap）で切った組の札（頭が組の札1つだけに当たる＝label はその組の札）・old＝旧の札・off＝辞書に無い札 */
export type DictClass = { kind: "in" | "cut" | "old" | "off"; label: string };
/** 組のある欄の札を分ける（純関数・組の無い欄は null） */
export function dictClassOf(f: Pick<DigestField, "set" | "setOld" | "setCap"> | null | undefined, label: string): DictClass | null {
  const set = f?.set;
  if (!set || !set.length) return null;
  if (set.includes(label)) return { kind: "in", label };
  if (f?.setOld?.includes(label)) return { kind: "old", label };
  const cap = f?.setCap;
  if (typeof cap === "number" && Number.isInteger(cap) && cap > 0) {
    const from = set.filter((c) => { const cs = Array.from(c); return cs.length > cap && cs.slice(0, cap).join("") === label; });
    if (from.length === 1) return { kind: "cut", label: from[0] };
  }
  return { kind: "off", label };
}
/** 2026-12-31 #2148 案B・#2147: 組のある欄の数え。n・labels＝辞書に無い札・recent＝そのうち直近 OFF_DICT_RECENT_DAYS 日の番・cut＝切れ（字数のある欄だけ・labels は切れた字）・old＝旧の札（旧の札のある欄だけ） */
export type DictTally = { n: number; recent: number; labels: Record<string, number>; cut?: { n: number; recent: number; labels: Record<string, number> }; old?: { n: number; recent: number } };
const dictTallyInitOf = (f: DigestField | null | undefined): DictTally => ({
  n: 0, recent: 0, labels: {},
  ...(typeof f?.setCap === "number" ? { cut: { n: 0, recent: 0, labels: {} } } : {}),
  ...(f?.setOld?.length ? { old: { n: 0, recent: 0 } } : {}),
});
/** 朝の行の「辞書に無い札」の字（全部の期間の数・1つ以上の時だけ札と直近の数・切れと旧の札は1つ以上の欄だけ） */
export function offDictTextOf(o: DictTally): string {
  const top = (m: Record<string, number>) => Object.entries(m).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([l, n]) => `${l} ${n}`).join("・");
  const d = OFF_DICT_RECENT_DAYS;
  return `・辞書に無い札 ${o.n}${o.n ? `（${top(o.labels)}）・うち直近${d}日 ${o.recent}` : ""}`
    + (o.cut && o.cut.n ? `・切れ ${o.cut.n}（組の札に寄せた: ${top(o.cut.labels)}・うち直近${d}日 ${o.cut.recent}）` : "")
    + (o.old && o.old.n ? `・旧の札 ${o.old.n}（うち直近${d}日 ${o.old.recent}）` : "");
}
/** 買う合図の札の並び（弱い→強い）。割合が並びの通りに上がるかを見る */
export const SIG_ORDER: readonly string[] = ["none", "soft", "strong", "peak"];
/** 迷いの札が無い番の札（迷いなしも並びの効きに入れる） */
export const HES_NONE = "迷いなし";
/** 札ごとの割合を使う最小の数（それより少ない札は前の期間の全体の割合で当てる） */
export const ORDER_MIN_N = 5;

const str = (v: unknown): string => (typeof v === "string" ? v.trim() : "");
const pct = (a: number, b: number): number | null => (b ? Math.round((a / b) * 1000) / 10 : null);
const inc = (o: Record<string, number>, k: string, by = 1) => { o[k] = (o[k] ?? 0) + by; };

/** 考え方（mindset）の札を分ける: 状態|不安の向き|迷い|決め手の残り（点:解き方）|gl:葉 → 状態と決め手の残りの点 */
export function mindsetPartsOf(s: string | null | undefined): { state: string | null; gap: string | null } {
  const xs = str(s).split("|");
  const state = (xs[0] ?? "").trim() || null;
  const gap = ((xs[3] ?? "").split(":").slice(-1)[0] ?? "").trim() || null;
  return { state, gap };
}
/** grasp.f から鍵の札を読む（辞書の name で読む・空は null）。ar は駅の id（node）だけ・ms は状態だけ */
export function graspLabelOf(f: Readonly<Record<string, unknown>> | null | undefined, key: GraspHitKey): string | null {
  const name = digestFieldOf(key)?.name;
  if (!f || typeof f !== "object" || !name) return null;
  const s = str(f[name]);
  if (!s) return null;
  if (key === "ar") return parseAr(s)?.node ?? null;
  if (key === "ms") return mindsetPartsOf(s).state;
  return s;
}

export type GraspMove = { kind: "aix" | "reply" | "none"; family: string | null; aims: string[] };
/** 竹内さんの次の一手（AIX を押した番は AIX の家・both も AIX・返信は aims） */
export function graspMoveOf(actKind: string | null | undefined, aixType: string | null | undefined, aims: readonly string[] | null | undefined): GraspMove {
  const as = Array.isArray(aims) ? aims.filter((a): a is string => typeof a === "string" && !!a) : [];
  if ((actKind === "aix" || actKind === "both") && str(aixType)) return { kind: "aix", family: aixFamilyOf(str(aixType)), aims: as };
  if (actKind === "reply") return { kind: "reply", family: null, aims: as };
  return { kind: "none", family: null, aims: as };
}
/** 重なりの表の一手の名（AIX:家・返信:aims・無し） */
export const moveKeyOf = (m: GraspMove): string => (m.kind === "aix" ? `AIX:${m.family}` : m.kind === "reply" ? `返信:${m.aims.join("+") || "-"}` : "無し");

/** 1番の入力（表の行から・本文なし） */
export type GraspTurnIn = {
  conv: string; turnAt: string; routeNode: string | null; actKind: string | null; aixType: string | null; aims: readonly string[] | null;
  outcome: { at?: string | null; viewing?: string | null; applied?: string | null; days?: { viewing?: number | null; applied?: number | null } | null } | null;
  nextAt: string | null; backdataAt: string | null;
  grasp: { f?: Record<string, unknown> | null } | null;
};
/** 表の行（conductor_turn_vectors の列だけ・本文なし）。turn は本線か追客かの鍵（turn-row-kind の TURN_ROW_SELECT） */
export type TurnVectorRowLite = { conversation_id: string; turn_at: string; route_node?: string | null; act_kind?: string | null; aix_type?: string | null; aims?: unknown; outcome?: unknown; next_at?: string | null; backdata_at?: string | null; grasp?: unknown; turn?: unknown };
/** 読む列（本文の列は読まない） */
export const GRASP_HIT_TV_COLUMNS: readonly string[] = ["conversation_id", "turn_at", "route_node", "act_kind", "aix_type", "aims", "outcome", "next_at", "backdata_at", "grasp"];
const objOf = (v: unknown): Record<string, unknown> | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
/** 表の行 → 1番の入力（型の違う列は null・aims は文字だけ） */
export function graspTurnInOfRow(r: TurnVectorRowLite): GraspTurnIn {
  const g = objOf(r.grasp);
  return {
    conv: String(r.conversation_id ?? ""), turnAt: String(r.turn_at ?? ""), routeNode: typeof r.route_node === "string" ? r.route_node : null,
    actKind: typeof r.act_kind === "string" ? r.act_kind : null, aixType: typeof r.aix_type === "string" ? r.aix_type : null,
    aims: Array.isArray(r.aims) ? r.aims.filter((x): x is string => typeof x === "string") : null,
    outcome: objOf(r.outcome) as GraspTurnIn["outcome"], nextAt: typeof r.next_at === "string" ? r.next_at : null, backdataAt: typeof r.backdata_at === "string" ? r.backdata_at : null,
    grasp: g ? { f: objOf(g.f) } : null,
  };
}
export type GraspTruth = { station: string | null; inMap: boolean; move: GraspMove; outcome: TurnOutcome; sendMs: number | null; second: null };
const NO_OUTCOME: TurnOutcome = { reply24: null, viewing14: null, apply30: null, stop7: null };
/** 正解の元（駅・次の一手・結末・第2の竹内の答え＝今は null）。結末は表を埋めた時刻で窓を閉じる（無ければ今） */
export function graspTruthOf(t: GraspTurnIn, nowMs: number): GraspTruth {
  const station = str(t.routeNode) || null;
  const inMap = !!station && (MAIN_ROUTE as readonly string[]).includes(station);
  const move = graspMoveOf(t.actKind, t.aixType, t.aims);
  const sendMs = Date.parse(String(t.outcome?.at ?? t.turnAt));
  if (!Number.isFinite(sendMs)) return { station, inMap, move, outcome: NO_OUTCOME, sendMs: null, second: null };
  // 結末の読みは表の行の結末の正本（grasp-reread.tableRowOutcomeOf＝送信の時刻・次の通・内覧と申込の日数の早い方・台帳の日・表を埋めた時刻で窓を閉じる）を使う（写さない）
  const outcome = tableRowOutcomeOf({ conv: t.conv, turn_at: t.turnAt, next_at: t.nextAt, backdata_at: t.backdataAt, outcome: t.outcome }, nowMs);
  return { station, inMap, move, outcome, sendMs, second: null };
}

export type StationVerdict = { ok: boolean | null; why: string };
/** 照らし方ごとの駅の正本（写さない）: stage＝sameStation・checkpoint＝sameCheckpointStation（CP_NODES_OF） */
const judgeOf = (judge: GraspHitJudge) => (judge === "checkpoint" ? sameCheckpointStation : sameStation);
/** 段の札（sg・cp・ar の駅）を表の駅と照らす（駅の正本・cp は語の集まり）。照らせない時は訳 */
export function stationVerdictOf(label: string | null, truth: Pick<GraspTruth, "station" | "inMap">, judge: GraspHitJudge = "stage"): StationVerdict {
  if (!label) return { ok: null, why: "札が空" };
  if (!truth.station) return { ok: null, why: "駅が無い" };
  if (!truth.inMap) return { ok: null, why: "地図の外の駅" };
  const s = judgeOf(judge)(truth.station, label);
  return s === null ? { ok: null, why: "駅に寄せられない" } : { ok: s, why: "" };
}
/** 札→駅（正本が同じと言う地図の駅の全部・札の表を全部見せる時に使う＝表を写さない） */
export function stationsOfLabel(label: string, judge: GraspHitJudge = "stage"): string[] {
  const same = judgeOf(judge);
  return (MAIN_ROUTE as readonly string[]).filter((n) => same(n, label) === true);
}

export type OrderSample = { conv: string; at: number; label: string; v14: boolean | null; a30: boolean | null; s7: boolean | null };
export type OrderKey = "v14" | "a30" | "s7";
export type OrderEffect = {
  rate: Record<string, { n: number; closed: number; yes: number; pct: number | null }>;
  brierBase: number | null; brierLabel: number | null; gainPct: number | null; train: number; test: number;
};
/** 札の並びの効き（札ごとの割合と、会話で前と後に分けて前で学んだ割合を後で当てた Brier・札の無い時の全体の割合と比べる） */
export function orderEffectOf(xs: readonly OrderSample[], key: OrderKey, minN = ORDER_MIN_N): OrderEffect {
  const rate: OrderEffect["rate"] = {};
  for (const x of xs) {
    const b = (rate[x.label] ??= { n: 0, closed: 0, yes: 0, pct: null });
    b.n++;
    if (x[key] !== null) { b.closed++; if (x[key]) b.yes++; }
  }
  for (const b of Object.values(rate)) b.pct = pct(b.yes, b.closed);
  const test = convSplitOf(xs.map((x) => ({ conv: x.conv, at: x.at })));
  const tr = xs.filter((x) => !test.has(x.conv) && x[key] !== null), te = xs.filter((x) => test.has(x.conv) && x[key] !== null);
  const p0 = tr.length ? tr.filter((x) => x[key]).length / tr.length : 0;
  const lab: Record<string, { n: number; y: number }> = {};
  for (const x of tr) { const b = (lab[x.label] ??= { n: 0, y: 0 }); b.n++; if (x[key]) b.y++; }
  const pOf = (l: string) => { const b = lab[l]; return b && b.n >= minN ? b.y / b.n : p0; };
  const br = (p: (x: OrderSample) => number) => (te.length ? Math.round((te.reduce((a, x) => a + (p(x) - (x[key] ? 1 : 0)) ** 2, 0) / te.length) * 10000) / 10000 : null);
  const brierBase = br(() => p0), brierLabel = br((x) => pOf(x.label));
  const gainPct = brierBase !== null && brierLabel !== null && brierBase > 0 ? Math.round(((brierBase - brierLabel) / brierBase) * 1000) / 10 : null;
  return { rate, brierBase, brierLabel, gainPct, train: tr.length, test: te.length };
}
/** 買う合図の割合が並び（SIG_ORDER）の通りに上がるか（数が ORDER_MIN_N 以上の札だけ・2つ未満は null） */
export function sigMonotoneOf(rate: OrderEffect["rate"], minN = ORDER_MIN_N): boolean | null {
  const xs = SIG_ORDER.map((k) => rate[k]).filter((x): x is OrderEffect["rate"][string] => !!x && x.closed >= minN).map((x) => x.pct ?? 0);
  return xs.length >= 2 ? xs.every((v, i) => i === 0 || v >= xs[i - 1]) : null;
}

/** exactHit は語の集まりで照らす欄（cp）だけ: 駅がぴったり合った番（sameStation） */
export type HitCell = { n: number; hit: number; miss: number; suspectReuse: number; exactHit?: number };
export type KeyTally = {
  key: GraspHitKey; field: GraspHitField; how: GraspHitHow; judge?: GraspHitJudge; independent: boolean;
  read: number; judged: number; hit: number; miss: number; suspectReuse: number;
  /** 語の集まりで照らす欄（cp）だけ: 照らせた番のうち駅がぴったり合った数（粗い照らしで細かい外れが消えないように） */
  exact?: { judged: number; hit: number };
  unjudged: Record<string, number>; byStation: Record<string, HitCell>;
  labels: Record<string, number>;
  /** 札×一手の家（table の欄の表の案を作る元・station の欄にも出す） */
  cross: Record<string, Record<string, number>>;
  /** station の欄だけ: 札→正本が同じと言う駅・札×表の駅の重なり（足し④＝札の表を全部見せる） */
  stationMap?: Record<string, string[]>; stationCross?: Record<string, Record<string, number>>;
  /** 2026-12-31 #2148 案B・#2147: 辞書の組（set）がある欄だけ＝読んだ札の分けの数（辞書に無い札・直近・切れ・旧の札＝DictTally・組の無い欄は持たない） */
  offDict?: DictTally;
};
export type GraspHitTally = {
  version: string;
  cover: { turns: number; withGrasp: number; noGrasp: number; noStation: number; outOfMap: number; badTime: number };
  keys: Record<GraspHitKey, KeyTally>;
  order: Record<"sig" | "hes", Record<OrderKey, OrderEffect> & { monotoneA30?: boolean | null; monotoneV14?: boolean | null }>;
};

/** 全部の番を数える（会話と時刻の順に並べ直す＝入力の並びに依らない・使い回しの疑いは同じ会話の前の番と比べる） */
export function graspHitTallyOf(turns: readonly GraspTurnIn[], nowMs: number): GraspHitTally {
  const keys = {} as Record<GraspHitKey, KeyTally>;
  for (const d of GRASP_HIT_FIELDS) {
    keys[d.key] = {
      key: d.key, field: d.field, how: d.how, independent: d.independent, read: 0, judged: 0, hit: 0, miss: 0, suspectReuse: 0, unjudged: {}, byStation: {}, labels: {}, cross: {},
      ...(d.how === "station" ? { judge: d.judge ?? "stage", stationMap: {}, stationCross: {} } : {}), ...(d.judge === "checkpoint" ? { exact: { judged: 0, hit: 0 } } : {}),
      ...(dictSetOf(d.key) ? { offDict: dictTallyInitOf(digestFieldOf(d.key)) } : {}),
    };
  }
  const cover = { turns: turns.length, withGrasp: 0, noGrasp: 0, noStation: 0, outOfMap: 0, badTime: 0 };
  const sig: OrderSample[] = [], hes: OrderSample[] = [];
  const sorted = [...turns].sort((a, b) => (a.conv < b.conv ? -1 : a.conv > b.conv ? 1 : 0) || (Date.parse(a.turnAt) || 0) - (Date.parse(b.turnAt) || 0));
  const prev = new Map<string, { station: string | null; labels: Partial<Record<GraspHitKey, string | null>> }>();
  for (const t of sorted) {
    const f = t.grasp && typeof t.grasp === "object" && t.grasp.f && typeof t.grasp.f === "object" ? t.grasp.f : null;
    if (!f) { cover.noGrasp++; continue; }
    cover.withGrasp++;
    const truth = graspTruthOf(t, nowMs);
    if (!truth.station) cover.noStation++; else if (!truth.inMap) cover.outOfMap++;
    if (truth.sendMs === null) cover.badTime++;
    const mk = moveKeyOf(truth.move);
    const before = prev.get(t.conv);
    const labelsNow: Partial<Record<GraspHitKey, string | null>> = {};
    // #2147: 辞書に無い札・切れ・旧の札の直近の数（時刻の読めない番は直近に数えない）
    const atMs = Date.parse(t.turnAt);
    const recent = Number.isFinite(atMs) && atMs >= nowMs - OFF_DICT_RECENT_DAYS * 86_400_000;
    for (const d of GRASP_HIT_FIELDS) {
      const k = keys[d.key];
      const raw = graspLabelOf(f, d.key);
      // #2148 案B・#2147: 組がある欄だけ札を分ける（組の中・切れ・旧の札・辞書に無い札）。切れは組の札に寄せる（読みの札・札×一手もその札で数える）
      const dc = raw && k.offDict ? dictClassOf(digestFieldOf(d.key), raw) : null;
      const label = dc && dc.kind === "cut" ? dc.label : raw;
      labelsNow[d.key] = label;
      if (label) {
        k.read++; inc(k.labels, label); inc((k.cross[label] ??= {}), mk);
        const o = k.offDict;
        if (o && dc && dc.kind === "off") { o.n++; inc(o.labels, dc.label); if (recent) o.recent++; }
        if (o && o.cut && dc && dc.kind === "cut" && raw) { o.cut.n++; inc(o.cut.labels, raw); if (recent) o.cut.recent++; }
        if (o && o.old && dc && dc.kind === "old") { o.old.n++; if (recent) o.old.recent++; }
      }
      if (d.how !== "station") continue;
      if (label && k.stationMap && !(label in k.stationMap)) k.stationMap[label] = stationsOfLabel(label, k.judge);
      if (label && k.stationCross) inc((k.stationCross[label] ??= {}), truth.station ?? "駅なし");
      const v = stationVerdictOf(label, truth, k.judge);
      if (v.ok === null) { inc(k.unjudged, v.why); continue; }
      const st = truth.station as string;
      const b = (k.byStation[st] ??= { n: 0, hit: 0, miss: 0, suspectReuse: 0, ...(k.exact ? { exactHit: 0 } : {}) });
      k.judged++; b.n++;
      // 駅がぴったり合った数（語の集まりで照らす欄だけ・同じ照らせた番の中で数える＝分母は集まりの当たりと同じ）
      if (k.exact) { k.exact.judged++; if (stationVerdictOf(label, truth, "stage").ok === true) { k.exact.hit++; b.exactHit = (b.exactHit ?? 0) + 1; } }
      if (v.ok) { k.hit++; b.hit++; continue; }
      k.miss++; b.miss++;
      // 使い回しの疑い（足し②）: 同じ会話の前の番と同じ札のまま、表の駅が変わった外れ（外さずに別に数える）
      if (before && before.labels[d.key] === label && before.station !== truth.station) { k.suspectReuse++; b.suspectReuse++; }
    }
    prev.set(t.conv, { station: truth.station, labels: labelsNow });
    if (truth.sendMs !== null) {
      const base = { conv: t.conv, at: truth.sendMs, v14: truth.outcome.viewing14, a30: truth.outcome.apply30, s7: truth.outcome.stop7 };
      const s = labelsNow.sig, h = labelsNow.hes;
      if (s) sig.push({ ...base, label: s });
      hes.push({ ...base, label: h || HES_NONE });
    }
  }
  const eff = (xs: OrderSample[]) => ({ v14: orderEffectOf(xs, "v14"), a30: orderEffectOf(xs, "a30"), s7: orderEffectOf(xs, "s7") });
  const sigE = eff(sig), hesE = eff(hes);
  return {
    version: GRASP_HIT_VERSION, cover, keys,
    order: { sig: { ...sigE, monotoneA30: sigMonotoneOf(sigE.a30.rate), monotoneV14: sigMonotoneOf(sigE.v14.rate) }, hes: hesE },
  };
}

export type GraspHitRow = { day: string; metric: string; scope: "takeuchi"; value: number; n: number; source: string; detail: Record<string, unknown> };
/**
 * quality_daily の行（scope takeuchi）。station の欄＝当たりの割合（照らせた番が 0 の欄は行を出さない＝推測で 0 にしない）・
 *   order の欄＝申込30日の Brier の改善の割合（後の期間が 0 の時は出さない）。table の欄は表の OK 待ち＝行を出さない
 */
export function graspHitQualityRows(t: GraspHitTally, day: string): GraspHitRow[] {
  const out: GraspHitRow[] = [];
  for (const d of GRASP_HIT_FIELDS) {
    const k = t.keys[d.key];
    if (d.how === "station") {
      const v = pct(k.hit, k.judged);
      if (v === null) continue;
      out.push({
        day, metric: graspHitMetricOf(d.key), scope: "takeuchi", value: v, n: k.judged, source: GRASP_HIT_SOURCE,
        detail: {
          unit: "%", version: t.version, field: d.field,
          how: k.judge === "checkpoint" ? "表の駅と段の点検の語の集まりで照らす（route-record.sameCheckpointStation・CP_NODES_OF）" : "表の駅と照らす（route-record.sameStation）",
          independent: d.independent, ...(d.independent ? {} : { independent_note: NOT_INDEPENDENT_NOTE }),
          read: k.read, hit: k.hit, miss: k.miss, suspect_reuse: k.suspectReuse,
          ...(k.exact ? { exact: { hit: k.exact.hit, judged: k.exact.judged, pct: pct(k.exact.hit, k.exact.judged), how: "駅がぴったり合った数（route-record.sameStation）" } } : {}),
          unjudged: k.unjudged,
          by_station: Object.fromEntries(Object.entries(k.byStation).sort((a, b) => b[1].miss - a[1].miss).map(([s, c]) => [s, { ...c, hit_pct: pct(c.hit, c.n), ...(c.exactHit !== undefined ? { exact_pct: pct(c.exactHit, c.n) } : {}) }])),
          station_map: k.stationMap ?? {}, cover: t.cover,
        },
      });
    } else if (d.how === "order") {
      const o = t.order[d.key as "sig" | "hes"];
      if (o.a30.gainPct === null) continue;
      out.push({
        day, metric: graspHitMetricOf(d.key), scope: "takeuchi", value: o.a30.gainPct, n: o.a30.test, source: GRASP_HIT_SOURCE,
        detail: {
          unit: "Brier の改善 %（申込30日・札の無い全体の割合と比べる）", version: t.version, field: d.field, how: "札の並びの効き（会話で前と後に分ける）",
          a30: o.a30, v14: o.v14, s7: o.s7, ...(d.key === "sig" ? { monotone_a30: o.monotoneA30 ?? null, monotone_v14: o.monotoneV14 ?? null } : {}), read: k.read,
        },
      });
    }
  }
  return out;
}

/** 朝の数行（数と札と駅だけ・会話の id は出さない） */
export function graspHitLinesOf(t: GraspHitTally): string[] {
  const c = t.cover;
  const lines = [`把握の欄ごとの当たり（${t.version}・竹内さんの本線の番 ${c.turns}・読みあり ${c.withGrasp}・読み無し ${c.noGrasp}・駅なし ${c.noStation}・地図の外 ${c.outOfMap}）`];
  for (const d of GRASP_HIT_FIELDS) {
    const k = t.keys[d.key];
    // #2148 案B・#2147: 組がある欄だけ「辞書に無い札」（0 も出す＝数えた事が見える・組の無い欄は出さない）。全部の期間の数に直近の数・切れ・旧の札を並べる
    const off = k.offDict ? offDictTextOf(k.offDict) : "";
    if (d.how === "station") {
      const worst = Object.entries(k.byStation).sort((a, b) => b[1].miss - a[1].miss).slice(0, 3).map(([s, x]) => `${s} ${x.miss}/${x.n}`).join("・") || "-";
      const rest = `・使い回しの疑い ${k.suspectReuse}・外れの多い駅 ${worst}・未 ${JSON.stringify(k.unjudged)}`;
      if (!d.independent) {
        // 独立した正解でない欄（ar）は「当たり」と書かない＝見出しの当たりに混ぜない
        lines.push(`  ${d.field} ${d.key}（参考・${NOT_INDEPENDENT_NOTE}）: 一致 ${k.hit}/${k.judged}（${pct(k.hit, k.judged) ?? "-"}%）${rest}${off}`);
      } else {
        const exact = k.exact ? `・駅ぴったり ${k.exact.hit}/${k.exact.judged}（${pct(k.exact.hit, k.exact.judged) ?? "-"}%）` : "";
        lines.push(`  ${d.field} ${d.key}: 当たり ${k.hit}/${k.judged}（${pct(k.hit, k.judged) ?? "-"}%${k.judge === "checkpoint" ? "・語の集まりで照らす" : ""}）${exact}${rest}${off}`);
      }
    } else if (d.how === "order") {
      const o = t.order[d.key as "sig" | "hes"];
      const r = Object.entries(o.a30.rate).map(([l, x]) => `${l} ${x.yes}/${x.closed}`).join("・") || "-";
      lines.push(`  ${d.field} ${d.key}: 申込30日 ${r}・Brier 全体 ${o.a30.brierBase ?? "-"} 札 ${o.a30.brierLabel ?? "-"}（改善 ${o.a30.gainPct ?? "-"}%）${d.key === "sig" ? `・並び ${o.monotoneA30 ?? "-"}` : ""}${off}`);
    } else {
      const top = Object.entries(k.labels).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([l, n]) => `${l} ${n}`).join("・") || "-";
      lines.push(`  ${d.field} ${d.key}: 読み ${k.read}（${top}）・次の一手と合う表は OK 待ち（札×一手の重なりは JSON）${off}`);
    }
  }
  return lines;
}
