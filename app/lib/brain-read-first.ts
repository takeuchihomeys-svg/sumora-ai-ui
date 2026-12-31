// app/lib/brain-read-first.ts — ② の形の3案の入れ物（台帳 #2064・brain-core の callBrain の式・段で読む・既定 off）:
//   案1 BRAIN_READ_INTAKE（入口の統括の LLM が ② を読む→ブレイン1回）・案2 BRAIN_READ_FIRST（ブレインを2回: ② 読む→③〜⑤ の数を引く→一手）・案3 BRAIN_READ_ORDER（1回のまま答えの順を 読み→駅→一手）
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
//   2026-12-29 17時台 作業員W1（統括役の頼み「② の読みの駅を、判断の記録（digest）に残してください。置き場は JSON の中の欄…on の脚だけ書き、off は今と同じ」・#2077 の元）:
//     on の脚の全部の枝（決めた・今の1回に合流した）が finish を通って flow_marks に書く（brain-core の flowMarks＝meta.flow_marks → brain-layers.toFreshDigest が digest に写す）。
//     off は turn() も呼ばない＝flow_marks・digest は今と1字も同じ。
// 2026-12-29 18時台 作業員W1（統括役 17:56 の頼みの変更「② の形を3案で比べる形に直してください…案1（入口の統括の LLM を②の読みに作り替える）と、案3（1回のまま答えの順）も、
//   既定 off のスイッチで作る。3案とも同じ書き方の印を付ける。試験の報告で ② の届く・使う・反映が案ごとに出るように」・竹内さん 12/29 14時台 2bd2b56a（1案だけ作って試さない）・
//   17時台 KB 5e4aef1e（何通りも試して一番良い形を選ぶ）。比べは同じ問題の組で off・案1・案2・案3（12/30 の晩以降・DeepSeek→OpenAI・scripts/audit-read-step.ts）:
//   ① 形: 3案とも順に行う手の列（② → ③〜⑤ → 一手）で、違うのは ② を誰がいつ読むか。分かれ道は案ごとに1つ（② が使えたか）→ 今の1回に合流（off と同じ送る文）。
//      案1: 入口の統括（今の conductor-intake・ブレインと並べて走る）が今の駅・訳・読みの1行も書く（app/lib/read-intake.ts）→ ブレインの1回の最後に ② の読みと読みの駅で引いた ③〜⑤。
//           ブレインの読みの欄は上書きしない（入口は会話の全部と欄の決まりを持たない）。待つのは READ_INTAKE_WAIT_MS まで（過ぎたら今の1回）。
//      案2: 上のとおり。案3: 1回のまま、地図の行を最後のブロックへ移し、答えの JSON の欄の順を「読みの欄 → read_station → ③〜⑤ を読む → 一手の欄」に頼む（読みの駅の数は出せない＝決まりの駅の数だけ）。
//   ② 前提と例外: 3案とも入口・例外（全体の層・申込以降・地図の行が空・配列が崩れた・地図の行が見つからない）・2回目以降の呼び出しは同じ。2つ以上 on の番は全部の案の印を 2:multi にして今の1回（統括役 OK）。
//   ③ 入れ物: 案の表 READ_PLANS（id・スイッチ・印）。印（material_marks）は3案とも同じ書き方: 1＝② の読みで決めた（読みの駅＝決まりの駅）・3＝② の読みで決めた（駅が食い違った）・2＝今の1回に合流。
//      判断の記録の1語 rfs＝「案|印|② の読みの駅|決まりの駅」（readFirstDigestOf・統括役「rfs の形はこの後は変えない」）・rft＝② に足した ms（案1 は入口の答えを待った ms・案2 は1回目の ms）。
//      案1 の読みの1行は meta.conductor_intake の答え（read.note）に残る（rfs には入れない・統括役 OK）。
//   ④ 言い直し: ② の読み（駅）を誰が読むか（入口・ブレイン2回・ブレイン1回の中の順）を3通り作り、同じ問題で比べて悪化0で効きが一番大きい形を選ぶ。
import { ENTRY_ORDER, ENTRY_INDICATORS, type EntryStep, type EntryStepId } from "./entry-order"; // 2026-12-29 作業員W1（#2064・統括役の頼み）: 配列だけの部品（ブレインの道から連携の地図の全部に届かない）
import { ROUTE_NODES, buildApplyRouteBrainText, routeArmOf, routeTimedArmsOf, type ApplyRouteLocation, type RouteNodeId } from "./apply-route-map";
import { withRouteMapExtras } from "./route-map-extras";
import { escapeControlCharsInStrings } from "./checkpoint-format";
import { stagedOn } from "./switch-stage";
import { READ_INTAKE_SWITCH, READ_INTAKE_VERSION, READ_INTAKE_WAIT_MS, readIntakeOn, readStationListText } from "./read-intake";
import type { StationExpectRead } from "./station-expect";
import type { MapTreeReadResult } from "./map-tree-read";
// 2026-12-30 作業員W1（#2003 L2 の3段目・BRAIN_ROUTE_FIT 既定 off）: ② の読みの駅の地図の行にも、同じ番の似た番の行（入口の意見の読みが置いた物）を値として渡す
import type { BrainRouteSimilarSet } from "./brain-route-fit";
import { brainRouteSimilarFor } from "./brain-route-similar-store";

type Env = Record<string, string | undefined>;
const procEnv = (): Env => (typeof process !== "undefined" ? process.env : {});

export const READ_FIRST_SWITCH = "BRAIN_READ_FIRST";
export const READ_FIRST_VERSION = "rf1";
export const READ_ORDER_SWITCH = "BRAIN_READ_ORDER";
export const READ_ORDER_VERSION = "ro1";
export { READ_INTAKE_SWITCH, READ_INTAKE_VERSION, READ_INTAKE_WAIT_MS, readIntakeOn, readStationListText };
/** 1回目（読むだけ）の打ち切り。秒は答えの字数で決まる（本番 sol 1.74秒＋11.1ms/字・r² 1.00）＝読みの欄 約400字で 6秒前後・20秒は 約1,600字分の余裕 */
export const READ_FIRST_READ_MS = 20_000;

/** BRAIN_READ_FIRST（案2・段で読む・既定 off） */
export function readFirstOn(env: Env = procEnv()): boolean {
  return stagedOn(READ_FIRST_SWITCH, env);
}
/** BRAIN_READ_ORDER（案3・段で読む・既定 off） */
export function readOrderOn(env: Env = procEnv()): boolean {
  return stagedOn(READ_ORDER_SWITCH, env);
}

export type ReadPlanId = "p1" | "p2" | "p3";
export type ReadPlan = { id: ReadPlanId; switch: string; mark: string; v: string; ja: string; on: (env: Env) => boolean };
/** 案の表（id・スイッチ・印の名前・記録の版）。印の書き方は3案とも同じ（1・3＝② の読みで決めた・2＝今の1回に合流） */
export const READ_PLANS: readonly ReadPlan[] = [
  { id: "p1", switch: READ_INTAKE_SWITCH, mark: "read_intake", v: READ_INTAKE_VERSION, ja: "案1 入口の統括の LLM が ② を読む（ブレインは1回）", on: readIntakeOn },
  { id: "p2", switch: READ_FIRST_SWITCH, mark: "read_first", v: READ_FIRST_VERSION, ja: "案2 ブレインを2回呼ぶ（② 読む→③〜⑤→一手）", on: readFirstOn },
  { id: "p3", switch: READ_ORDER_SWITCH, mark: "read_order", v: READ_ORDER_VERSION, ja: "案3 1回のまま答えの順（読み→駅→一手）", on: readOrderOn },
];
export const readPlanOf = (id: ReadPlanId): ReadPlan => READ_PLANS.find((p) => p.id === id) as ReadPlan;
/** on の案（表の順） */
export function readPlansOn(env: Env = procEnv()): ReadPlan[] {
  return READ_PLANS.filter((p) => p.on(env));
}

/** ② の読みの欄（今の回答形式の同じ名前の欄・決まりはそちらのまま）。2回目の答えのこの欄は1回目の値で上書きする */
export const READ_TOP_FIELDS = [
  "checkpoint_stage", "customer_intent", "latent_intent", "customer_questions", "customer_concern", "condition_change_type", "condition_change_scope",
  "hesitancy_pattern", "future_timeline", "current_property", "repeated_concern", "engagement_stance",
] as const;
/** ai_summary_json の中の読みの欄（気持ち・温度感・人物の型） */
export const READ_SUB_FIELDS = ["emotion", "purchase_signal_level", "urgency", "style", "personality_profile"] as const;
/** ② の読みの駅（案2 の1回目・案3 の答えだけが書く欄）。答えの JSON には残さない（記録だけ） */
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

/** 案2 1回目の頼み（最後の別ブロック・前置きのキャッシュは崩さない） */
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

/** 案2 2回目の頼み（② の読み＋③〜⑤ の数＋一手の頼み・最後の別ブロック） */
export function decideTaskText(steps: ReadFirstSteps, read: Record<string, unknown>, ruleRouteText: string, alt: { name: string; text: string } | null, ruleName: string | null): string {
  const shown: Record<string, unknown> = {};
  for (const k of [READ_STATION_FIELD, READ_STATION_WHY_FIELD, ...READ_TOP_FIELDS, "ai_summary_json"]) if (k in read) shown[k] = k === "ai_summary_json" ? pickSub(read[k]) : read[k];
  return [
    `【${steps.read.no} ${steps.read.label}＝1回目の答え（このまま使う）】`,
    JSON.stringify(shown),
    ...indicatorLines(steps, ruleRouteText, alt, ruleName),
    `【いまの手: ${steps.act.no}（${steps.act.label}）】${steps.read.no} の読みと ${nos(steps.marks)} の数で、上の回答形式のとおり JSON を出す。` +
      `${steps.read.no} の読みの欄（${READ_TOP_FIELDS.join("・")}・ai_summary_json の ${READ_SUB_FIELDS.join("・")}）は書かなくてよい（1回目の答えをコードが入れる）。`,
  ].join("\n");
}

/** ③〜⑤ の指標の行（案1・案2 の一手の頼みの中・決まりの駅の行と、② の読みの駅が違う番はその駅の行も） */
function indicatorLines(steps: ReadFirstSteps, ruleRouteText: string, alt: { name: string; text: string } | null, ruleName: string | null): string[] {
  return [
    `【${nos(steps.marks)} 指標（${labels(steps.marks)}・数と候補だけ・どの一手にするかはあなたが ${steps.read.no} の読みと会話で決める）】`,
    `（決まりの駅${ruleName ? `「${ruleName}」` : ""}で引いた地図の行）${ruleRouteText}`,
    ...(alt ? [`（${steps.read.no} の読みの駅「${alt.name}」は決まりの駅と違う＝両方を並べる。どちらの駅として決めるかはあなたが ${steps.read.no} の読みと会話で決める）${alt.text}`] : []),
  ];
}

/** 入口の答えの ② の読み（conductor-intake.IntakeRead と同じ形で受ける＝入口の型を読まない） */
export type IntakeReadLike = { station: string | null; why: string; note: string };
/** 入口の答え（conductor-intake-server.IntakeRun の要る所だけ） */
export type IntakeRunLike = { answer?: { read?: IntakeReadLike | null } | null };

/** 案1 ブレインの1回の頼み（入口の ② の読み＋③〜⑤ の数＋一手の頼み・最後の別ブロック）。読みの欄はブレインが今まで通り書く */
export function intakeDecideTaskText(steps: ReadFirstSteps, read: IntakeReadLike, station: RouteNodeId | null, ruleRouteText: string, alt: { name: string; text: string } | null, ruleName: string | null, mask: (s: string) => string = (s) => s): string {
  return [
    `【${steps.read.no} 今の番の読み（入口の統括が地図と木より先に読んだ物・参考に使う）】今の駅: ${station ? `${ROUTE_NODES[station].name}（${station}）` : "決められない"}・訳: ${mask(read.why) || "-"}・今の番の読み: ${mask(read.note) || "-"}`,
    ...indicatorLines(steps, ruleRouteText, alt, ruleName),
    `【いまの手: ${steps.act.no}（${steps.act.label}）】${steps.read.no} の読みと ${nos(steps.marks)} の数で、上の回答形式のとおり JSON を出す（欄は全部あなたが書く。${steps.read.no} の読みが会話と食い違う時は会話を優先する）。`,
  ].join("\n");
}

/** 案3 1回の頼み（答えの欄の順＋地図の行・最後の別ブロック）。欄の名前と決まりは上の回答形式のまま */
export function orderTaskText(steps: ReadFirstSteps, ruleRouteText: string, ruleName: string | null, order: ReadonlyArray<EntryStep> = ENTRY_ORDER): string {
  const rn = ruleName ? `「${ruleName}」` : "";
  return [
    `【この呼び出しの答えの順: ${steps.read.no} → ${nos(steps.marks)} → ${steps.act.no}】欄の名前と決まりは上の回答形式のまま。JSON（説明文・コードブロックなし）の中の欄を次の順に書く。`,
    `入口の順: ${order.map((s) => `${s.no} ${s.label}`).join(" → ")}`,
    `1. ${steps.read.no} ${steps.read.label}: JSON の最初に読みの欄（${READ_TOP_FIELDS.join("・")}・ai_summary_json（中の ${READ_SUB_FIELDS.join("・")} を先に））を書く。ここではまだ一手を決めない。`,
    `2. 続けて "${READ_STATION_FIELD}": "今の駅（下の駅の一覧の id を1つ・決められなければ null）", "${READ_STATION_WHY_FIELD}": "その駅と読んだ訳（30字以内・会話と記録の事実で）" を書く。`,
    `3. ${nos(steps.marks)} 指標（${labels(steps.marks)}・数と候補だけ）: 下の地図の行を 1. の読みと 2. の駅で読む。地図の行は決まりの駅${rn}で引いた数（2. の駅が違う時は参考）。どの一手にするかはあなたが ${steps.read.no} の読みと会話で決める。`,
    `4. 最後に ${steps.act.no}（${steps.act.label}）の欄（action・reason・aix と上の回答形式の残りの欄）を書く。`,
    `駅の一覧: ${readStationListText()}`,
    `（決まりの駅${rn}で引いた地図の行）${ruleRouteText}`,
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

/** 駅の欄を外した答え（案2 の合わせ・案3 の答え） */
export function withoutReadStation(o: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...o };
  delete out[READ_STATION_FIELD];
  delete out[READ_STATION_WHY_FIELD];
  return out;
}

/** 2回目の答えに ② の読みの欄を入れる（読みの欄は1回目の値・それ以外は2回目の値・駅の欄は入れない） */
export function mergeReadFirst(read: Record<string, unknown>, decide: Record<string, unknown>): Record<string, unknown> {
  const out = withoutReadStation(decide);
  for (const k of READ_TOP_FIELDS) if (k in read) out[k] = read[k];
  const sub = pickSub(read.ai_summary_json);
  if (Object.keys(sub).length) out.ai_summary_json = { ...(isObj(decide.ai_summary_json) ? decide.ai_summary_json : {}), ...sub };
  return out;
}

/** 案3: 答えの JSON で一手の欄（action・aix）が駅の欄（read_station）より前に書かれたか（② の読みより先に一手を決めた＝順を守っていない） */
export function readWrittenLate(text: string): boolean {
  const at = (re: RegExp) => { const m = re.exec(text); return m ? m.index : -1; };
  const s = at(/"read_station"\s*:/), a = at(/"(?:action|aix)"\s*:/);
  return s >= 0 && a >= 0 && a < s;
}

/**
 * 判断の記録（digest.rfs）の1語: 「案|印|② の読みの駅|決まりの駅」。案は p1〜p3（2つ以上 on の番は p1+p2 のように）。
 *   印は 1・3（② の読みで決めた）／2:<訳>（今の1回に合流・訳は記録の行の why と同じ）。駅が無い時は -。
 *   例 p2|1|viewing_arrange|viewing_arrange・p1|3|interested|viewing_arrange・p2|2:read_timeout|-|pickup。夜の対と朝の数（#2077）が digest->>rfs で数える（統括役「この後は形を変えない」）
 */
export function readFirstDigestOf(plan: string, mark: 1 | 2 | 3, why: string | null, read: string | null, rule: string | null): string {
  return `${plan}|${mark === 2 && why ? `2:${why}` : mark}|${read || "-"}|${rule || "-"}`.slice(0, 60);
}
/** 判断の記録（digest.rft）の1語: ② に足した ms（案1 は入口の答えを待った ms・案2 は1回目の ms・整数の字） */
export const readFirstMsOf = (ms: number): string => String(Math.max(0, Math.round(ms)));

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
/** ② の読みの駅で引いた地図の行（今の地図の行の作りと同じ・駅の想定と木はそのスイッチが on の段だけ）。駅の名前の見出しだけ替える。
 *  routeFitSimilar＝#2003 L2 の似た番の行（判断する道・BRAIN_ROUTE_FIT が on の段だけ効く・無い番は木の頭だけ） */
export function altRouteTextOf(x: RouteNodeId, s: { customerText: string; nowMs: number; reads: ReadFirstReads; routeFitSimilar?: BrainRouteSimilarSet | null }, env?: Env): string {
  const n = ROUTE_NODES[x];
  const loc0: ApplyRouteLocation = { node: x, branch: null, next: n.next, wayBack: null, aim: n.aim, evidence: ["② の読みの駅"] };
  const loc = withRouteMapExtras(loc0, { customerTurnText: s.customerText, routeType: null, nowMs: s.nowMs, stationExpect: s.reads.stationExpect, mapTree: s.reads.mapTree, routeFitSimilar: s.routeFitSimilar ?? null }, env, { armOf: routeArmOf, timedArmsOf: routeTimedArmsOf });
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
  /** flow_marks（判断の記録 digest.rfs・rft の元・書くだけ・brain-core の flowMarks） */
  flow: Record<string, string | undefined>;
  /** 案1: 入口の統括の答え（brain-core の intakeP・入口が回らない番は null） */
  intake?: PromiseLike<IntakeRunLike | null> | null;
  /** #2003 L2 の3段目: 今の番の最後の発言（brain-core の typedMessages[0]・時刻だけ読む＝似た番の行の置き場を会話と番の時刻で引く） */
  turnMsg?: { created_at?: string | null } | null;
};
type Usage = Record<string, unknown>;
export type BrainMessageLike = { content: ReadonlyArray<{ type: string }>; usage: unknown; stop_reason?: unknown };
export type ReadFirstRecord = {
  tag: "brain:read-first"; plan: string; v: string; conversationId: string | null; ran: boolean; why: string | null;
  ms1: number | null; ms2: number | null; station: string | null; rule: string | null; diff: boolean; alt: boolean;
};
export type ReadFirstDeps = {
  env?: Env; plans?: () => readonly ReadPlan[]; now?: () => number; readMs?: number; intakeWaitMs?: number;
  reads?: () => Promise<ReadFirstReads>; log?: (r: ReadFirstRecord) => void;
};

const textOf = (m: BrainMessageLike): string => {
  const b = (m.content as ReadonlyArray<{ type: string; text?: unknown }>).find((c) => c.type === "text");
  return typeof b?.text === "string" ? b.text : "";
};
/** 答えの最初の文のブロックだけを替える（考えのブロック等はそのまま） */
function withAnswerText<M extends BrainMessageLike>(m: M, text: string): M {
  let done = false;
  const content = (m.content as ReadonlyArray<{ type: string; text?: unknown }>).map((c) => { if (done || c.type !== "text") return c; done = true; return { ...c, text }; });
  return { ...m, content } as unknown as M;
}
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
const textBlock = <B,>(text: string): B => ({ type: "text", text }) as unknown as B;

/** on の脚（共通の門を通った後）の材料 */
type Leg<B extends Block, M extends BrainMessageLike> = {
  send: (content: B[], headers: Record<string, string>) => PromiseLike<M>;
  t: ReadFirstTurn; rec: ReadFirstRecord; steps: ReadFirstSteps;
  /** 地図の行を外したブロック・外した地図の行 */
  blocks: B[]; route: string; ruleName: string | null;
  headers: Record<string, string>; now: () => number; deps: ReadFirstDeps;
  finish: (mark: 1 | 2 | 3, why: string | null) => void;
  merge: (why: string) => Promise<M>;
};
/** ② の読みの駅を記録に置き、決まりの駅と違う番はその駅で引いた地図の行を返す（案1・案2） */
async function altOf<B extends Block, M extends BrainMessageLike>(x: Leg<B, M>, st: RouteNodeId | null): Promise<{ name: string; text: string } | null> {
  x.rec.station = st;
  x.rec.diff = !!st && st !== x.t.ruleNode;
  let alt: { name: string; text: string } | null = null;
  if (x.rec.diff && st) {
    const reads = await (x.deps.reads ?? defaultReads)().catch((): ReadFirstReads => ({ stationExpect: null, mapTree: null }));
    const text = altRouteTextOf(st, { customerText: x.t.customerText, nowMs: x.now(), reads, routeFitSimilar: brainRouteSimilarFor(x.t.conversationId, x.t.turnMsg) }, x.deps.env);
    if (text.trim()) alt = { name: ROUTE_NODES[st].name, text: x.t.mask(text) };
  }
  x.rec.alt = !!alt;
  return alt;
}
/** 案2: ② 読む（1回目）→ ③〜⑤ の数と一手（2回目） */
async function readTwice<B extends Block, M extends BrainMessageLike>(x: Leg<B, M>): Promise<M> {
  const t0 = x.now();
  let r1: M | null = null;
  try { r1 = await withTimeout(x.send([...x.blocks, textBlock<B>(readTaskText(x.steps))], x.headers), x.deps.readMs ?? READ_FIRST_READ_MS); }
  catch { return x.merge("read_error"); }
  x.rec.ms1 = x.now() - t0;
  if (!r1) return x.merge("read_timeout");
  const read = parseBrainJsonObject(textOf(r1));
  if (!readUsable(read)) return x.merge("read_json");
  const alt = await altOf(x, readStationOf(read));
  const t1 = x.now();
  const r2 = await x.send([...x.blocks, textBlock<B>(decideTaskText(x.steps, read, x.route, alt, x.ruleName))], x.headers);
  x.rec.ms2 = x.now() - t1;
  const usage = sumUsage(r1.usage, r2.usage);
  const decide = parseBrainJsonObject(textOf(r2));
  if (!decide) { x.finish(2, "decide_json"); return { ...r2, usage } as unknown as M; }
  x.rec.ran = true;
  x.finish(x.rec.diff ? 3 : 1, null);
  return { ...r2, content: [{ type: "text", text: JSON.stringify(mergeReadFirst(read, decide)), citations: null }], usage } as unknown as M;
}
/** 案1: 入口の統括の ② の読みを上限まで待つ → ブレインの1回（② の読み＋③〜⑤ の数＋一手） */
async function readByIntake<B extends Block, M extends BrainMessageLike>(x: Leg<B, M>): Promise<M> {
  if (!x.t.intake) return x.merge("no_intake");
  const t0 = x.now();
  let got: { run: IntakeRunLike | null } | null = null;
  try { got = await withTimeout(Promise.resolve(x.t.intake).then((run) => ({ run })), x.deps.intakeWaitMs ?? READ_INTAKE_WAIT_MS); }
  catch { x.rec.ms1 = x.now() - t0; return x.merge("intake_error"); }
  x.rec.ms1 = x.now() - t0;
  if (!got) return x.merge("intake_timeout");
  if (!got.run?.answer) return x.merge("intake_none");
  const read = got.run.answer.read ?? null;
  if (!read) return x.merge("intake_read");
  const st = readStationOf({ [READ_STATION_FIELD]: read.station });
  const alt = await altOf(x, st);
  const t1 = x.now();
  const r = await x.send([...x.blocks, textBlock<B>(intakeDecideTaskText(x.steps, read, st, x.route, alt, x.ruleName, x.t.mask))], x.headers);
  x.rec.ms2 = x.now() - t1;
  if (!parseBrainJsonObject(textOf(r))) { x.finish(2, "decide_json"); return r; }
  x.rec.ran = true;
  x.finish(x.rec.diff ? 3 : 1, null);
  return r;
}
/** 案3: 1回のまま（地図の行を最後へ移し、答えの欄の順を 読み→駅→一手 に頼む）。答えから駅の欄を外して返す */
async function readInOrder<B extends Block, M extends BrainMessageLike>(x: Leg<B, M>): Promise<M> {
  const t1 = x.now();
  const r = await x.send([...x.blocks, textBlock<B>(orderTaskText(x.steps, x.route, x.ruleName))], x.headers);
  x.rec.ms2 = x.now() - t1;
  const text = textOf(r);
  const ans = parseBrainJsonObject(text);
  if (!ans) { x.finish(2, "order_json"); return r; }
  x.rec.station = readStationOf(ans);
  x.rec.diff = !!x.rec.station && x.rec.station !== x.t.ruleNode;
  const out = withAnswerText(r, JSON.stringify(withoutReadStation(ans)));
  if (!(READ_STATION_FIELD in ans)) { x.finish(2, "order_station"); return out; }
  if (readWrittenLate(text)) { x.finish(2, "order_late"); return out; }
  x.rec.ran = true;
  x.finish(x.rec.diff ? 3 : 1, null);
  return out;
}

/**
 * brain-core の callBrain の入れ物（式だけ替える・brain-core に文と分かれ道を足さない）。
 *   off・2回目以降の呼び出し・例外の番は send(content(), headers)＝今と同じ送る文。on の最初の1回だけ、on の案（READ_PLANS）の形で ② → ③〜⑤ → 一手。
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
    const on = deps.plans ? deps.plans() : readPlansOn(deps.env ?? procEnv());
    if (!on.length) return single(headers);
    const t = o.turn();
    const plan = on.length === 1 ? on[0] : null;
    const rec: ReadFirstRecord = { tag: "brain:read-first", plan: on.map((p) => p.id).join("+"), v: plan ? plan.v : "multi", conversationId: t.conversationId, ran: false, why: null, ms1: null, ms2: null, station: null, rule: t.ruleNode, diff: false, alt: false };
    /** on の脚の終わり（全部の枝がここを通る）: 印（on の案の全部・3案とも同じ書き方）・判断の記録の1語（flow_marks.rfs・② に足した ms は rft）・記録の行 */
    const finish = (mark: 1 | 2 | 3, why: string | null) => {
      for (const p of on) t.marks[p.mark] = mark;
      t.flow.rfs = readFirstDigestOf(rec.plan, mark, why, rec.station, rec.rule);
      if (rec.ms1 !== null) t.flow.rft = readFirstMsOf(rec.ms1);
      rec.why = why;
      (deps.log ?? ((r) => console.log(JSON.stringify(r))))(rec);
    };
    const merge = (why: string) => { finish(2, why); return single(headers); };
    if (!plan) return merge("multi");
    const steps = readFirstStepsOf();
    if (!t.fresh) return merge("layer");
    if (t.postApply) return merge("post_apply");
    if (!t.route.trim()) return merge("no_route");
    if (!steps) return merge("order");
    const cut = withoutRouteText(o.content(), t.route, t.mask);
    if (!cut.cut) return merge("route_not_found");
    const ruleName = t.ruleNode && Object.prototype.hasOwnProperty.call(ROUTE_NODES, t.ruleNode) ? ROUTE_NODES[t.ruleNode as RouteNodeId].name : null;
    const leg: Leg<B, M> = { send: o.send, t, rec, steps, blocks: cut.blocks, route: cut.cut, ruleName, headers, now, deps, finish, merge };
    return plan.id === "p1" ? readByIntake(leg) : plan.id === "p3" ? readInOrder(leg) : readTwice(leg);
  };
}
