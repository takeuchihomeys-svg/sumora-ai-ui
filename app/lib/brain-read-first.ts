// app/lib/brain-read-first.ts — ブレインを2回呼ぶ（② 読む → ③〜⑤ の数を引く → 一手を決める）の部品（台帳 #2064 案2・BRAIN_READ_FIRST・段で読む・既定 off）
//
// 2026-12-29 作業員W1（統括役 12/29 16:44 の決め「#2064 の形は案2」・竹内さん 12/29 16時台 KB P1 253a706b「AIX-METAとブレインの方が地図やツリーよりもさきやで／
//   そうじゃないとちゃんとした判断できないので／そこからまたブレインにわたすなど」・8fb3a5e7「地図の部分は指標として使う」）。
//   理解の書面（決まり8・台帳 #2064 12/29 17:05 に先に書いた物）:
//   ① 形: 順に行う手の列（⓪① は今の材料のまま → ② 1回目＝読むだけ（地図と木の行は渡さない）→ ③〜⑤ 2回目の頭に指標 → 一手＝2回目が決める）。
//      分かれ道は1つ「1回目が使えたか」（時間切れ・落ちた・JSON 崩れ・読みの欄が無い・地図の行が見つからない → 今の1回の形＝off と同じ送る文に合流）。
//   ② 前提と例外: 入口は brain-core の callBrain の最初の1回（今回の層）だけ。申込以降・全体の層・地図の行が空の番は今の1回。
//      2回目以降の呼び出し（JSON の取り直し・速い道の戻り・じっくりの道・方向が空の取り直し）は今の1回の形（1番で増えるのは最大1回）。
//      2回目の JSON 崩れは答えをそのまま返す＝brain-core の今の取り直しの道（今の1回の形）に合流。2回目が落ちた時は今の1回が落ちた時と同じ（投げる）。
//      時計: 1回目は READ_FIRST_READ_MS で打ち切り＋2回目（今の1回と同じ長さ）＝最悪でも T3（90秒）の内。
//   ③ 入れ物: 手の順は ENTRY_ORDER（entry-order.ts・連携の地図の全部 linkage-map.ts は読まない）から読む（② の手＝stage "read"・③〜⑤＝ENTRY_INDICATORS・一手＝id "act"）。順をここに別に書かない。
//      ③〜⑤ の数＝今の地図の行（決まりの駅で引いた物）を1回目から外して2回目の頭へ移す。② の読みの駅が決まりの駅と違う番は両方を見せる
//      （ENTRY_ORDER ③「食い違えば両方を見せる」）。その時は ② の読みの駅でも今の地図の行の作り（buildApplyRouteBrainText＋withRouteMapExtras）で引く
//      （駅の想定・木はそのスイッチが on の段だけ・門は今の門のまま）。① 入口の答えと ⑥ 確かめの順の行は今の材料のまま（1回目にも見える）。
//      off は今と1字も同じ送る文（send(content(), headers) をそのまま呼ぶ・試験で止める）。
//   ④ 言い直し: ブレインがまず今の番を読み（地図と木はまだ見ない）、その読みの駅で地図・木・ゴールの数を引いて、もう一度ブレインに渡し、一手を決める。
//   印（material_marks.read_first）: 1＝2回で決めた（駅は決まりと同じ）・3＝2回で決めた（駅が食い違い両方を見せた）・2＝今の1回に合流した。記録の行は brain:read-first。
//   2026-12-29 17時台 作業員W1（統括役の頼み「② の読みの駅を、判断の記録（digest）に残してください。置き場は JSON の中の欄…on の脚だけ書き、off は今と同じ」・#2077 の元）:
//     判断の記録の1語 rfs＝「印|② の読みの駅|決まりの駅」（readFirstDigestOf）を flow_marks に書く（brain-core の flowMarks＝meta.flow_marks → brain-layers.toFreshDigest が digest.rfs に写す）。
//     on の脚の全部の枝（2回で決めた・今の1回に合流した）が finish を通って書く。off は turn() も呼ばない＝flow_marks・digest は今と1字も同じ。
import { ENTRY_ORDER, ENTRY_INDICATORS, type EntryStep, type EntryStepId } from "./entry-order"; // 2026-12-29 作業員W1（#2064・統括役の頼み）: 配列だけの部品（ブレインの道から連携の地図の全部に届かない）
import { ROUTE_NODES, buildApplyRouteBrainText, routeArmOf, routeTimedArmsOf, type ApplyRouteLocation, type RouteNodeId } from "./apply-route-map";
import { withRouteMapExtras } from "./route-map-extras";
import { escapeControlCharsInStrings } from "./checkpoint-format";
import { stagedOn } from "./switch-stage";
import type { StationExpectRead } from "./station-expect";
import type { MapTreeReadResult } from "./map-tree-read";

type Env = Record<string, string | undefined>;
const procEnv = (): Env => (typeof process !== "undefined" ? process.env : {});

export const READ_FIRST_SWITCH = "BRAIN_READ_FIRST";
export const READ_FIRST_VERSION = "rf1";
/** 1回目（読むだけ）の打ち切り。秒は答えの字数で決まる（本番 sol 1.74秒＋11.1ms/字・r² 1.00）＝読みの欄 約400字で 6秒前後・20秒は 約1,600字分の余裕 */
export const READ_FIRST_READ_MS = 20_000;

/** BRAIN_READ_FIRST（段で読む・既定 off） */
export function readFirstOn(env: Env = procEnv()): boolean {
  return stagedOn(READ_FIRST_SWITCH, env);
}

/** ② の読みの欄（今の回答形式の同じ名前の欄・決まりはそちらのまま）。2回目の答えのこの欄は1回目の値で上書きする */
export const READ_TOP_FIELDS = [
  "checkpoint_stage", "customer_intent", "latent_intent", "customer_questions", "customer_concern", "condition_change_type", "condition_change_scope",
  "hesitancy_pattern", "future_timeline", "current_property", "repeated_concern", "engagement_stance",
] as const;
/** ai_summary_json の中の読みの欄（気持ち・温度感・人物の型） */
export const READ_SUB_FIELDS = ["emotion", "purchase_signal_level", "urgency", "style", "personality_profile"] as const;
/** 1回目だけが書く欄（② の読みの駅）。答えの JSON には入れない（記録だけ） */
export const READ_STATION_FIELD = "read_station";
export const READ_STATION_WHY_FIELD = "read_station_why";

export type ReadFirstSteps = { read: EntryStep; marks: EntryStep[]; act: EntryStep };
/** ENTRY_ORDER から読む手（② の読み・③〜⑤ の指標・一手）。配列が崩れている（② が無い・指標が ② より前や一手より後）時は null＝今の1回 */
export function readFirstStepsOf(order: ReadonlyArray<EntryStep> = ENTRY_ORDER, indicators: ReadonlyArray<EntryStepId> = ENTRY_INDICATORS): ReadFirstSteps | null {
  const ri = order.findIndex((s) => s.stage === "read");
  const ai = order.findIndex((s) => s.id === "act");
  if (ri < 0 || ai < 0 || ai < ri) return null;
  const marks: EntryStep[] = [];
  for (const id of indicators) {
    const i = order.findIndex((s) => s.id === id);
    if (i <= ri || i >= ai) return null;
    marks.push(order[i]);
  }
  return marks.length ? { read: order[ri], marks, act: order[ai] } : null;
}

const nos = (xs: ReadonlyArray<EntryStep>) => xs.map((s) => s.no).join("");
const labels = (xs: ReadonlyArray<EntryStep>) => xs.map((s) => s.label).join("・");
/** 駅の一覧（id と名前・地図の正本 ROUTE_NODES から） */
export function readStationListText(): string {
  return Object.values(ROUTE_NODES).map((n) => `${n.id}（${n.name}）`).join("／");
}

/** 1回目の頼み（最後の別ブロック・前置きのキャッシュは崩さない） */
export function readTaskText(steps: ReadFirstSteps, order: ReadonlyArray<EntryStep> = ENTRY_ORDER): string {
  const ph = (k: string) => `"${k}": "…"`;
  return [
    `【いまの手: ${steps.read.no} ${steps.read.label}】`,
    `入口の順: ${order.map((s) => `${s.no} ${s.label}`).join(" → ")}`,
    `この呼び出しでは ${steps.read.no} だけを行う。${nos(steps.marks)}（${labels(steps.marks)}）の数はまだ渡していない（次の呼び出しで、この読みの駅で引いて渡す）。`,
    `${steps.act.label}はまだ決めない（次の呼び出しで、この読みと ${nos(steps.marks)} の数を見て決める）。`,
    "この呼び出しの回答形式（上の回答形式より優先）: 次の欄だけの JSON（説明文・コードブロックなし）。各欄の決まりは上の回答形式の同じ名前の欄と同じ。",
    `{"${READ_STATION_FIELD}": "今の駅（下の駅の一覧の id を1つ・決められなければ null）", "${READ_STATION_WHY_FIELD}": "その駅と読んだ訳（30字以内・会話と記録の事実で）", ${READ_TOP_FIELDS.map(ph).join(", ")}, "ai_summary_json": {${READ_SUB_FIELDS.map(ph).join(", ")}}}`,
    `駅の一覧: ${readStationListText()}`,
  ].join("\n");
}

/** 2回目の頼み（② の読み＋③〜⑤ の数＋一手の頼み・最後の別ブロック） */
export function decideTaskText(steps: ReadFirstSteps, read: Record<string, unknown>, ruleRouteText: string, alt: { name: string; text: string } | null, ruleName: string | null): string {
  const shown: Record<string, unknown> = {};
  for (const k of [READ_STATION_FIELD, READ_STATION_WHY_FIELD, ...READ_TOP_FIELDS, "ai_summary_json"]) if (k in read) shown[k] = k === "ai_summary_json" ? pickSub(read[k]) : read[k];
  return [
    `【${steps.read.no} ${steps.read.label}＝1回目の答え（このまま使う）】`,
    JSON.stringify(shown),
    `【${nos(steps.marks)} 指標（${labels(steps.marks)}・数と候補だけ・どの一手にするかはあなたが ${steps.read.no} の読みと会話で決める）】`,
    `（決まりの駅${ruleName ? `「${ruleName}」` : ""}で引いた地図の行）${ruleRouteText}`,
    ...(alt ? [`（${steps.read.no} の読みの駅「${alt.name}」は決まりの駅と違う＝両方を並べる。どちらの駅として決めるかはあなたが ${steps.read.no} の読みと会話で決める）${alt.text}`] : []),
    `【いまの手: ${steps.act.no}（${steps.act.label}）】${steps.read.no} の読みと ${nos(steps.marks)} の数で、上の回答形式のとおり JSON を出す。` +
      `${steps.read.no} の読みの欄（${READ_TOP_FIELDS.join("・")}・ai_summary_json の ${READ_SUB_FIELDS.join("・")}）は書かなくてよい（1回目の答えをコードが入れる）。`,
  ].join("\n");
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
function pickSub(v: unknown): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (isObj(v)) for (const k of READ_SUB_FIELDS) if (k in v) out[k] = v[k];
  return out;
}

/** 答えの JSON（最初の { 〜 最後の }・文字列の中の生の改行は直して読む＝brain-core の tryParseBrainJson と同じ読み方） */
export function parseBrainJsonObject(text: string): Record<string, unknown> | null {
  const fb = text.indexOf("{");
  const lb = text.lastIndexOf("}");
  if (fb === -1 || lb <= fb) return null;
  const body = text.slice(fb, lb + 1);
  for (const s of [body, escapeControlCharsInStrings(body)]) {
    try { const o = JSON.parse(s) as unknown; if (isObj(o)) return o; } catch { /* 次の読み方 */ }
  }
  return null;
}

/** ② の読みが使えるか（段階の欄があること＝読みの芯） */
export const readUsable = (read: Record<string, unknown> | null): read is Record<string, unknown> => !!read && "checkpoint_stage" in read;

/** 2回目の答えに ② の読みの欄を入れる（読みの欄は1回目の値・それ以外は2回目の値・駅の欄は入れない） */
export function mergeReadFirst(read: Record<string, unknown>, decide: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...decide };
  delete out[READ_STATION_FIELD];
  delete out[READ_STATION_WHY_FIELD];
  for (const k of READ_TOP_FIELDS) if (k in read) out[k] = read[k];
  const sub = pickSub(read.ai_summary_json);
  if (Object.keys(sub).length) out.ai_summary_json = { ...(isObj(decide.ai_summary_json) ? decide.ai_summary_json : {}), ...sub };
  return out;
}

/**
 * 判断の記録（digest.rfs）の1語: 「印|② の読みの駅|決まりの駅」。印は 1・3（2回で決めた）／2:<訳>（今の1回に合流・訳は記録の行の why と同じ）。駅が無い時は -。
 *   例 1|viewing_arrange|viewing_arrange・3|interested|viewing_arrange・2:read_timeout|-|pickup。夜の対と朝の数（#2077）が digest->>rfs で数える
 */
export function readFirstDigestOf(mark: 1 | 2 | 3, why: string | null, read: string | null, rule: string | null): string {
  return `${mark === 2 && why ? `2:${why}` : mark}|${read || "-"}|${rule || "-"}`.slice(0, 60);
}

/** ② の読みの駅（地図の駅の id だけ・ほかは null） */
export function readStationOf(read: Record<string, unknown> | null): RouteNodeId | null {
  const v = read?.[READ_STATION_FIELD];
  return typeof v === "string" && Object.prototype.hasOwnProperty.call(ROUTE_NODES, v.trim()) ? (v.trim() as RouteNodeId) : null;
}

type Block = { type: string; text?: string };
/** 地図の行（決まりの駅で引いた物）を外したブロック（最初に見つかった1か所だけ・伏せた形→元の形の順に探す） */
export function withoutRouteText<B extends Block>(blocks: ReadonlyArray<B>, route: string, mask: (s: string) => string): { blocks: B[]; cut: string | null } {
  const cands = [mask(route), route].filter((s, i, a) => !!s.trim() && a.indexOf(s) === i);
  for (const c of cands) {
    const i = blocks.findIndex((b) => typeof b.text === "string" && b.text.includes(c));
    if (i >= 0) return { blocks: blocks.map((b, j) => (j === i ? { ...b, text: (b.text as string).replace(c, () => "") } : b)), cut: c };
  }
  return { blocks: [...blocks], cut: null };
}

const RULE_HEAD = "【申込までの地図（決定論の位置・材料）】";
const READ_HEAD = "【申込までの地図（② の読みの駅で引いた位置・材料）】";
export type ReadFirstReads = { stationExpect: StationExpectRead | null; mapTree: MapTreeReadResult | null };
/** ② の読みの駅で引いた地図の行（今の地図の行の作りと同じ・駅の想定と木はそのスイッチが on の段だけ）。駅の名前の見出しだけ替える */
export function altRouteTextOf(x: RouteNodeId, s: { customerText: string; nowMs: number; reads: ReadFirstReads }, env?: Env): string {
  const n = ROUTE_NODES[x];
  const loc0: ApplyRouteLocation = { node: x, branch: null, next: n.next, wayBack: null, aim: n.aim, evidence: ["② の読みの駅"] };
  const loc = withRouteMapExtras(loc0, { customerTurnText: s.customerText, routeType: null, nowMs: s.nowMs, stationExpect: s.reads.stationExpect, mapTree: s.reads.mapTree }, env, { armOf: routeArmOf, timedArmsOf: routeTimedArmsOf });
  return buildApplyRouteBrainText(loc).replace(RULE_HEAD, READ_HEAD);
}
async function defaultReads(): Promise<ReadFirstReads> {
  const [se, mt] = await Promise.all([
    import("./station-expect-server").then((m) => m.stationExpectNow()).catch(() => null),
    import("./map-tree-server").then((m) => m.mapTreeNow()).catch(() => null),
  ]);
  return { stationExpect: se, mapTree: mt };
}

/** 番の材料（brain-core が今ある変数を渡すだけ） */
export type ReadFirstTurn = {
  fresh: boolean;
  postApply: boolean;
  /** 地図の行（applyRouteText・決まりの駅で引いた物） */
  route: string;
  mask: (s: string) => string;
  /** 決まりの駅（地図の位置の node） */
  ruleNode: string | null;
  customerText: string;
  conversationId: string | null;
  /** material_marks（印を書くだけ） */
  marks: Record<string, number>;
  /** flow_marks（判断の記録 digest.rfs の元・書くだけ・brain-core の flowMarks） */
  flow: Record<string, string | undefined>;
};
type Usage = Record<string, unknown>;
export type BrainMessageLike = { content: ReadonlyArray<{ type: string }>; usage: unknown; stop_reason?: unknown };
export type ReadFirstRecord = {
  tag: "brain:read-first"; v: string; conversationId: string | null; ran: boolean; why: string | null;
  ms1: number | null; ms2: number | null; station: string | null; rule: string | null; diff: boolean; alt: boolean;
};
export type ReadFirstDeps = { env?: Env; on?: () => boolean; now?: () => number; readMs?: number; reads?: () => Promise<ReadFirstReads>; log?: (r: ReadFirstRecord) => void };

const textOf = (m: BrainMessageLike): string => {
  const b = (m.content as ReadonlyArray<{ type: string; text?: unknown }>).find((c) => c.type === "text");
  return typeof b?.text === "string" ? b.text : "";
};
/** 2回の usage の和（数の欄だけ足す・ほかは2回目のまま） */
export function sumUsage(a: unknown, b: unknown): Usage {
  const x = isObj(a) ? a : {}, y = isObj(b) ? b : {};
  const out: Usage = { ...y };
  for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) {
    const p = x[k], q = y[k];
    if (typeof p === "number" || typeof q === "number") out[k] = (typeof p === "number" ? p : 0) + (typeof q === "number" ? q : 0);
  }
  return out;
}
const withTimeout = <T,>(p: PromiseLike<T>, ms: number): Promise<T | null> => new Promise<T | null>((resolve, reject) => {
  const t = setTimeout(() => resolve(null), ms);
  Promise.resolve(p).then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
});

/**
 * brain-core の callBrain の入れ物（式だけ替える・brain-core に文と分かれ道を足さない）。
 *   off・2回目以降の呼び出し・例外の番は send(content(), headers)＝今と同じ送る文。on の最初の1回だけ ② 読む→③〜⑤→一手 の2回。
 */
export function brainReadFirstCaller<B extends Block, M extends BrainMessageLike>(o: {
  send: (content: B[], headers: Record<string, string>) => PromiseLike<M>;
  content: () => B[];
  headers: Record<string, string>;
  turn: () => ReadFirstTurn;
}, deps: ReadFirstDeps = {}): (headers?: Record<string, string>) => Promise<M> {
  let used = false;
  const now = deps.now ?? Date.now;
  const single = (headers: Record<string, string>) => Promise.resolve(o.send(o.content(), headers));
  return async (headers: Record<string, string> = o.headers) => {
    if (used) return single(headers);
    used = true;
    if (!(deps.on ? deps.on() : readFirstOn(deps.env ?? procEnv()))) return single(headers);
    const t = o.turn();
    const rec: ReadFirstRecord = { tag: "brain:read-first", v: READ_FIRST_VERSION, conversationId: t.conversationId, ran: false, why: null, ms1: null, ms2: null, station: null, rule: t.ruleNode, diff: false, alt: false };
    /** on の脚の終わり（全部の枝がここを通る）: 印・判断の記録の1語（flow_marks.rfs）・記録の行 */
    const finish = (mark: 1 | 2 | 3, why: string | null) => {
      t.marks.read_first = mark;
      t.flow.rfs = readFirstDigestOf(mark, why, rec.station, rec.rule);
      rec.why = why;
      (deps.log ?? ((r) => console.log(JSON.stringify(r))))(rec);
    };
    const merge = (why: string) => { finish(2, why); return single(headers); };
    const steps = readFirstStepsOf();
    if (!t.fresh) return merge("layer");
    if (t.postApply) return merge("post_apply");
    if (!t.route.trim()) return merge("no_route");
    if (!steps) return merge("order");
    const cut = withoutRouteText(o.content(), t.route, t.mask);
    if (!cut.cut) return merge("route_not_found");
    const t0 = now();
    let r1: M | null = null;
    try { r1 = await withTimeout(o.send([...cut.blocks, { type: "text", text: readTaskText(steps) } as unknown as B], headers), deps.readMs ?? READ_FIRST_READ_MS); }
    catch { return merge("read_error"); }
    rec.ms1 = now() - t0;
    if (!r1) return merge("read_timeout");
    const read = parseBrainJsonObject(textOf(r1));
    if (!readUsable(read)) return merge("read_json");
    const x = readStationOf(read);
    rec.station = x;
    rec.diff = !!x && x !== t.ruleNode;
    let alt: { name: string; text: string } | null = null;
    if (rec.diff && x) {
      const reads = await (deps.reads ?? defaultReads)().catch((): ReadFirstReads => ({ stationExpect: null, mapTree: null }));
      const text = altRouteTextOf(x, { customerText: t.customerText, nowMs: now(), reads }, deps.env);
      if (text.trim()) alt = { name: ROUTE_NODES[x].name, text: t.mask(text) };
    }
    rec.alt = !!alt;
    const ruleName = t.ruleNode && Object.prototype.hasOwnProperty.call(ROUTE_NODES, t.ruleNode) ? ROUTE_NODES[t.ruleNode as RouteNodeId].name : null;
    const t1 = now();
    const r2 = await o.send([...cut.blocks, { type: "text", text: decideTaskText(steps, read, cut.cut, alt, ruleName) } as unknown as B], headers);
    rec.ms2 = now() - t1;
    const usage = sumUsage(r1.usage, r2.usage);
    const decide = parseBrainJsonObject(textOf(r2));
    if (!decide) { finish(2, "decide_json"); return { ...r2, usage } as unknown as M; }
    rec.ran = true;
    finish(alt ? 3 : 1, null);
    return { ...r2, content: [{ type: "text", text: JSON.stringify(mergeReadFirst(read, decide)), citations: null }], usage } as unknown as M;
  };
}
