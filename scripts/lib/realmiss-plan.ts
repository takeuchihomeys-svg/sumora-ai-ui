// scripts/lib/realmiss-plan.ts — 本物の外れの表の1晩の組み方（純関数・DB なし・LLM なし）
//
// 2026-12-23 W2（統括役の頼み「1晩の上限 $10 の中に収める・上限は上げない・fitToCap に黙って落とさせない」）:
//   ① 問題ごとの段。下書き（draft）は「本番の AI が返信・問題に約束（2段）がある・返信の文の約束で合否が変わる」問題だけ。他はブレイン（brain）。
//      根拠（12/23 W2 の確かめ）: AIX か返信かはブレインで決まる（ブレインが AIX の回は試験も下書きを作らない＝brain-exam の ④）。
//      約束の有無・種類は書き手の段（generate-reply）で動く: 表の「言ってはいけない:スタッフに無い約束」21番のうち13番は、本番のブレインの方向が返信だけ
//      （brain_decision_logs.digest.dir を pathOfDirection に通して「返信」）なのに下書きに約束が入っていた。REPLY_NO_UNASKED_PROMISE（・_DIRECTION）も
//      書き手の段だけで文を直す（ブレインの道は残る・no-unasked-promise.ts）＝ブレインだけで流すと直りも外れも見えない。
//      本番の AI が AIX だった問題・返信の文でどう約束しても合否が同じ問題・約束が問題に無い問題（AIX か返信かだけ）はブレインで足りる。
//   ② 1晩の中身は表だけ（1本ずつの試験は別に積まない）。流す順は 外れ（全部）→ 足した問題（表に無い1本ずつの試験の問題）→ 守り（場面を交互に）。
//   ③ 見込み（exam-brain.UNIT_USD・夜は×1）が上限を超える分は、守りを場面ごとに同じ割合で減らす（最大剰余で場面に割る）。減らした守りは記録に残し、
//      次の夜に先に回す（前の夜の組み方のファイルで、入った夜が古い守り・まだ入っていない守りから選ぶ）。外れと足した問題は減らさない（超える時は注を出す）。
// 2026-12-27 W2（台帳 #1707・統括役 12/27 6時前「足した組（a）を来晩へ回す口」）:
//   ④ deferAdded（--defer-added・既定 off＝今まで通り）で、足した問題の部（足した問題＋減らさない守り＝組の中の a の回）を今夜の組から外し、
//      addedDeferred（id と場面）に残して次の晩へ回す。次の晩は --defer-added を付けなければ名簿の全部が今まで通り流れる（足した問題は減らさない）。
//      前の組み方の晩にも回した問題は addedDeferredAgain に出す（続けて回すと流れない＝注だけ・止めない）。外した分の見込みは守りに回る（上限に合わせて作り直す）。
//   根拠（12/27 W2 の確かめ・控え rt-main/on-1226.realmiss.json）: 12/26 の晩は on の外れの回が組の上限で途中まで（$1.893・測れた 47/51）、足した問題の回は
//      main だけ 13/23（$0.336）流れて on は 0＝比べに使えない額だった。外れの回が上限に届く晩は a を外すと、その額を払わずに済む。
// 2026-12-30 W2（台帳 #1918 (b)・統括役 12/30 13時台「on の見込みを前の3晩の on と main の m の費用の比（中ほど・無ければ 1.3）で出し、1晩の上限 $7 は
//   上げずに main 1 : on 比 で分ける → OK です。守りの減らし方は今のまま。組み方の結果（組ごとの問題の数・見込みの費用・使った比）を out.log の頭に1行」）:
//   理解の書面 ① 形: 組み方の手の中の1つの手（上限を組に分ける）の中身を替える。分かれ道は「前の晩の比がある／無い（1.3）」だけ。順に行う手（外れ→足した問題→守り）と
//      守りの減らし方（場面ごとに同じ割合・まだ入っていない守りから）は変えない。
//   ② 前提: 2つの組は同じ問題を流す（全部 on は main の組み方のファイルに従う）。今までは上限を組の数で等しく割った（$7＝$3.5×2）が、全部 on は同じ問題で
//      main の 1.29〜1.37 倍かかる（外れの回の1問あたり・12/26〜12/28）＝on の a・g が上限で落ちた（12/28 は on の a 14/23・g 0/20・比べた 50/94）。
//      入口: 前の晩の2組の控えの外れの回（使った額と結果の行のある問題の数）。比は1問あたりの額の比（途中で止まった回も流れた問題の数で割れば比べられる）。
//      例外: 片方の控えが無い（12/24 は全部 on が無い）・結果の行が 10問より少ない（12/29 の全部 on は通信の落ちで 0）・額が読めない晩は数えない→
//      残りの晩の新しい方から3晩の中ほど・1晩も無ければ 1.3（最初の晩）。
//   ③ 入れ物: 組み方のファイル（NightPlan）に caps（組ごとの上限）と onRatio（使った比・晩・数えなかった晩と訳）を足す。守りを選ぶ線は main の上限
//      （main の見込み＝今まで通り単価×回・全部 on の見込み＝main の見込み×比）。前の版のファイル（caps が無い）は今まで通り perGroupCapUsd で2組を流す。
//   ④ 言い直し（私の要約）: 「上限 $7 は変えず、全部 on は同じ問題で main より比の分だけ高くかかるので main 1 : on 比 で分ける。比は前の3晩の外れの回で測り、無ければ 1.3」。
// 2027-01-01 W2（台帳 #2225・統括役 01/01 18時台「晩の組み方 → ア（回す外れの部）。晩の上限（全員 $10・竹内さんの決め）は上げません。外れの問題も守りと同じく
//   場面ごとに回し、上限の中に入る分だけ流す。流さなかった外れは「次の晩へ」の訳で残し、同じ問題が何晩で一回りしたかを数える。直した印（fixed）の付いた外れと、
//   新しく足した外れは先に流す（ここは減らさない）。7晩で4回「一部落ち」の赤は、これが原因の見込み」）:
//   理解の書面 ① 形: 組み方の手の中の「外れの部」を、全部流す手から場面ごとに回す手に替える。外れごとの分かれ道は 先に流す（直した印の札 FIXED_TAG・前の組み方の
//      外れの部にまだ入っていない外れ）／回す（ほか）。流す順（外れ→足した問題→守り）は変えない。額の順は 先に流す外れ＋足した問題＋減らさない守り → 残りの額を
//      回す外れと守りで同じ割合（統括役 01/01 19時台 イ・それぞれの中は場面ごとに同じ割合・入った晩が古い物から＝今までの守りと同じ選び方）。
//      場面への端数は 次に選ぶ物が古い場面 から（1問の場面が毎晩負けて一回りが終わらないのを防ぐ・同じ晩なら今まで通り剰余の順）。
//   ② 前提: 前の晩の組み方のファイルの parts.miss で「外れが入った最後の晩」を読む（lastIncludedOf(…, "miss")・今までの晩は全部の外れが入っている）。
//      例外: 前の組み方が無い最初の晩＝全部新しい＝全部先に流す（今まで通り）・先に流す外れだけで上限を超える＝注（減らさない）・組み方に入っても上限で途中まで
//      流れた外れも入った扱い（守りと同じ）。
//   ③ 入れ物: NightPlan に missRot（回す数・次の晩へ・場面ごと・先に流す外れ・一回りの晩数）を足す。前の版のファイルには無い＝読む側は無い時は今まで通り。
//   ④ 言い直し（私の要約）: 「晩の上限は上げず、外れも守りと同じく場面ごとに上限に入る分だけ流して残りは次の晩へ。直した印と新しく足した外れは減らさず先に流す。
//      同じ外れが何晩で回ってきたかを数えて出す。」
import { UNIT_USD } from "./exam-brain";
import { judgePath, type PathCode } from "./brain-exam-score";
import { carryLine, type CarryRec } from "./realmiss-carry";

export type PlanUnit = { brain: number; draft: number };
/** 1問1回の見込みの単価（exam-brain.UNIT_USD: ブレイン $0.030・下書きはそれに $0.015 を足す・夜の安い時間は×1） */
export const PLAN_UNIT: PlanUnit = { brain: UNIT_USD.brain, draft: UNIT_USD.brain + UNIT_USD.draftExtra };

/** 返信の道で出る符号（brainPathCode の two_stage・方向の約束と、realmiss-compare の下書きの文の読みと同じ形: 約束があれば 2段:<種類> と 2段・無ければ 返信） */
export const REPLY_ANSWERS: ReadonlyArray<PathCode> = [
  { codes: ["返信"], hard: ["返信"], label: "返信" },
  ...["check", "pickup", "estimate"].map((k) => ({ codes: [`2段:${k}`, "2段"], hard: [`2段:${k}`, "2段"], label: `2段:${k}` })),
  { codes: ["2段:photo", "2段:check", "2段"], hard: ["2段:photo", "2段:check", "2段"], label: "2段:photo" },
];
const isPromise = (c: string) => c === "2段" || c.startsWith("2段:");
const isReplyFamily = (c: string) => c === "返信" || isPromise(c);

export type StageWhy = { draft: boolean; why: string };
/**
 * 下書きの文を見ないと採点できないか（純関数）。prod＝本番の道の符号（表の行の ai＝AI・staff＝スタッフ）。無い問題（表の外）は分からない＝AI は返信とみなす
 *   draft＝本番の AI が返信 かつ 約束がこの番の話（正解・言ってはいけない道・本番の AI かスタッフの道のどれかに 2段）かつ 返信の文の約束（無し・種類）で合否が変わる
 *   ※ 使い回した問題は正解が「返信」だけで約束の符号を持たないことがある（本番は AI が約束・スタッフは返信）＝約束の入った返信は✕なので文で決まる（12/23 q567・q581・q597・q668）
 */
export function stageWhyOf(s: { accept: ReadonlyArray<string>; mustNot?: ReadonlyArray<string> }, prod?: { ai?: ReadonlyArray<string> | null; staff?: ReadonlyArray<string> | null } | null): StageWhy {
  const acc = [...s.accept], mn = [...(s.mustNot ?? [])];
  const verdicts = REPLY_ANSWERS.map((r) => judgePath(r, acc, mn).ok);
  const textDecides = new Set(verdicts).size > 1;
  const aiCodes = prod?.ai ?? null;
  const promise = [...acc, ...mn, ...(aiCodes ?? []), ...(prod?.staff ?? [])].some(isPromise);
  const aiReplied = aiCodes == null || aiCodes.length === 0 ? true : aiCodes.some(isReplyFamily);
  if (!promise) return { draft: false, why: "約束が問題に無い（AIX か返信かだけ＝ブレインで決まる）" };
  if (!textDecides) return { draft: false, why: verdicts[0] ? "返信なら約束の有無に関わらず○（文で合否が変わらない）" : "返信は約束の有無に関わらず✕（AIX が正解＝ブレインで決まる）" };
  if (!aiReplied) return { draft: false, why: "本番の AI は AIX（ブレインが AIX を続けるか＝ブレインで決まる）" };
  return { draft: true, why: "本番の AI は返信・約束の有無か種類で合否が変わる（約束は書き手の段で足し引きされる）" };
}

export type PlanPart = "miss" | "added" | "guard";
/** keep＝減らさない守り（足す問題の名簿に有る表の守り＝1本ずつの試験の代わりに今夜必ず流す・流す順は足した問題の部） */
/** 2027-01-01 W2（#2225）: fixed＝直した印の札（FIXED_TAG）の付いた外れ＝回さず毎晩先に流す */
export type PlanProblem = { id: string; part: PlanPart; scene: string; draft: boolean; why: string; keep?: boolean; fixed?: boolean };
export type NightPlanIn = {
  problems: ReadonlyArray<PlanProblem>;
  /** 1晩の上限（2つの組の合計） */ capUsd: number;
  groups: number;
  reps: Record<PlanPart, number>;
  unit?: PlanUnit;
  /** 守りの id → 前に入った最後の夜（YYYY-MM-DD）。無い守りはまだ入っていない＝先に選ぶ */
  lastIncluded?: ReadonlyMap<string, string>;
  /** 2026-12-27 W2（#1707）: 足した問題の部（足した問題＋減らさない守り）を今夜は流さず次の晩へ回す（既定 false＝今まで通り） */
  deferAdded?: boolean;
  /** 前の組み方の晩（一番新しい前の晩）とその晩に回した足した問題（prevAddedDeferredOf）。続けて回した問題を注に出すだけ */
  prevAddedDeferred?: { night: string; ids: ReadonlyArray<string> } | null;
  /** 2026-12-30 W2（#1918 (b)）: 全部 on と main の額の比（onCostRatioOf）。有れば上限を main 1 : 全部 on 比 で分ける・無ければ今まで通り等しく割る */
  onRatio?: OnRatio | null;
  /** 2027-01-01 W2（#2225）: 外れの id → 外れの部に入った最後の晩（lastIncludedOf(…, "miss")）。無い外れは新しい＝先に流す。渡さなければ全部の外れが新しい（今まで通り全部流す） */
  lastMissIncluded?: ReadonlyMap<string, string>;
  /** 今夜の晩（YYYY-MM-DD）。一回りの晩数（前に入ってから何晩）を数えるのに使う・無ければ数えない */
  night?: string | null;
  /** 2027-01-02 W2（#2297・親 #2296）: 前の晩に消えた問（realmiss-carry.carryOf）。各部の先頭に置き、上限で削らない（先に流す外れと同じ側）。--defer-added の晩も流す。無い・空は今まで通り */
  carry?: CarryRec | null;
  /**
   * 2027-01-02 W2（#2298 ③・統括役 01/02 12時台「上限の額は変えない。組み方が上限を越えないように。順は持ち越し（古い晩から）→その晩の新しい問で、上限に入るまで詰める。
   *   入らなかった新しい問は捨てずに次の晩の持ち越しへ（訳は「上限で次の晩へ」）。走っている途中で歯止めが止めて問が消える形を、組む時点で無くす」）:
   *   true＝先に流す問（持ち越し・直した印と新しい外れ・足した問題・減らさない守り）も上限に入る分だけにし、入らない問は capDeferred に残す。
   *   false・無し＝今まで通り（先に流す問は減らさず、越える時は over の注）。係の組み方は planFitOn()（EXAM_REALMISS_PLAN_FIT・既定 on）
   */
  fitCap?: boolean;
};
/** 2026-12-30 W2（#1918 (b)）: 比が無い晩の比・数える晩の数・数える晩の外れの回の結果の行のある問題の数の下限 */
export const PLAN_ON_RATIO_DEFAULT = 1.3;
export const PLAN_ON_RATIO_NIGHTS = 3;
export const PLAN_ON_RATIO_MIN_DONE = 10;
/** 1組の外れの回（使った額・結果の行のある問題の数） */
export type RatioSide = { usd: number | null; done: number | null };
export type RatioNightIn = { night: string; main: RatioSide | null; on: RatioSide | null };
/** 使った比（value）と出所。used＝数えた晩と比（新しい順）・skipped＝数えなかった晩と訳 */
export type OnRatio = { value: number; from: "measured" | "default"; used: Array<{ night: string; ratio: number }>; skipped: Array<{ night: string; why: string }> };
const fin = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const r3 = (x: number) => Math.round(x * 1000) / 1000;
const medianOf = (xs: ReadonlyArray<number>) => { const s = [...xs].sort((a, b) => a - b), k = s.length; return k % 2 ? s[(k - 1) / 2] : (s[k / 2 - 1] + s[k / 2]) / 2; };
const ratioSideWhy = (s: RatioSide | null, name: string): string | null => {
  if (!s) return `${name} の控え（外れの回）が無い`;
  if (!fin(s.done) || s.done < PLAN_ON_RATIO_MIN_DONE) return `${name} の外れの回で結果の行のある問題 ${fin(s.done) ? s.done : "?"}（${PLAN_ON_RATIO_MIN_DONE}問より少ない）`;
  if (!fin(s.usd) || s.usd <= 0) return `${name} の外れの回の額が読めない`;
  return null;
};
/**
 * 全部 on と main の額の比（純関数）: before より前の晩を新しい順に見て、両方の外れの回が数えられる晩の1問あたりの額の比
 *   （(on の額÷on の問題)÷(main の額÷main の問題)）を PLAN_ON_RATIO_NIGHTS 晩まで取り、中ほど（偶数の時は真ん中2つの平均）。1晩も無ければ PLAN_ON_RATIO_DEFAULT。
 *   同じ晩が2つある時は入力の先の物（呼ぶ側が新しい控えを先に置く）
 */
export function onCostRatioOf(nights: ReadonlyArray<RatioNightIn>, before?: string | null): OnRatio {
  const used: OnRatio["used"] = [], skipped: OnRatio["skipped"] = [];
  const seen = new Set<string>();
  const xs = nights.filter((x) => typeof x?.night === "string" && x.night.length > 0 && (!before || x.night < before)).sort((a, b) => b.night.localeCompare(a.night));
  for (const x of xs) {
    if (used.length >= PLAN_ON_RATIO_NIGHTS) break;
    if (seen.has(x.night)) continue;
    seen.add(x.night);
    const why = ratioSideWhy(x.main, "main") ?? ratioSideWhy(x.on, "全部 on");
    if (why) { skipped.push({ night: x.night, why }); continue; }
    used.push({ night: x.night, ratio: r3((x.on!.usd! / x.on!.done!) / (x.main!.usd! / x.main!.done!)) });
  }
  if (!used.length) return { value: PLAN_ON_RATIO_DEFAULT, from: "default", used, skipped };
  return { value: r3(medianOf(used.map((u) => u.ratio))), from: "measured", used, skipped };
}
/** 組ごとの上限（純関数）: main 1 : 全部 on 比（組が g なら全部 on の側は g−1 組）・合計は上限のまま。比が読めない・0 以下は 1（等しく割る） */
export function groupCapsOf(capUsd: number, groups: number, ratio: number): { main: number; on: number } {
  const g = Math.max(1, groups), r = fin(ratio) && ratio > 0 ? ratio : 1;
  const main = capUsd / (1 + (g - 1) * r);
  return { main: Math.round(main * 1e6) / 1e6, on: Math.round(main * r * 1e6) / 1e6 };
}
/** 次の晩へ回した足した問題（keep＝減らさない守り） */
export type AddedDeferred = { id: string; scene: string; keep?: true };
export type PartEst = { problems: number; brainRuns: number; draftRuns: number; usd: number };
export type SceneCut = { scene: string; total: number; kept: number; deferred: number };
/**
 * 2027-01-01 W2（#2225）: 外れの一回り。estNights＝回す外れを今夜の数で全部流すのに要る晩（回す外れが無い・今夜 0＝null）・
 *   ranGapMax＝今夜入れた回す外れが前に入ってから何晩（一番長い物＝同じ問題が何晩で回ってきたか）・waitMax＝次の晩へ回した外れが前に入ってから何晩（一番長い物）
 */
export type MissCycle = { estNights: number | null; ranGapMax: number | null; waitMax: number | null };
/** 2027-01-01 W2（#2225）: 回す外れの部（total・kept・deferred・byScene は回す外れだけ・first＝先に流す外れ＝減らさない） */
export type MissRot = { total: number; kept: number; keepRatio: number; deferred: Array<{ id: string; scene: string }>; byScene: SceneCut[]; first: { fixed: string[]; fresh: string[]; /** 2027-01-02 W2（#2297）: 前の晩に消えて持ち越した外れ（前の版のファイルには無い） */ carried?: string[] }; cycle: MissCycle };
export type NightPlan = {
  capUsd: number; groups: number; perGroupCapUsd: number; unit: PlanUnit; reps: Record<PlanPart, number>;
  /** 流す順（守りは場面を交互に） */ parts: Record<PlanPart, string[]>;
  draftIds: string[]; repsOf: Record<string, number>;
  /** usdPerGroup＝main の組の見込み（単価×回）。usdOn＝全部 on の組の見込み（main×比・比のある組み方だけ） */
  est: { byPart: Record<PlanPart, PartEst>; brainRuns: number; draftRuns: number; usdPerGroup: number; usdTotal: number; usdOn?: number };
  guards: { total: number; kept: number; keepRatio: number; deferred: Array<{ id: string; scene: string }>; byScene: SceneCut[]; neverBefore: number; keepIds: string[] };
  /** 2027-01-01 W2（#2225）: 回す外れの部（前の版のファイルには無い＝外れは全部流れた） */
  missRot?: MissRot;
  /** 2026-12-30 W2（#1918 (b)）: 組ごとの上限（main 1 : 全部 on 比・合計は capUsd）。前の版のファイルには無い＝2組とも perGroupCapUsd */
  caps?: { main: number; on: number };
  /** 使った比と晩（onCostRatioOf の結果） */
  onRatio?: OnRatio;
  /** 先に流す外れと足した問題だけで1組の上限を超える時の注（回す外れと守りは0・先に流す外れは減らさない＝統括役が回数を決める） */ over: string | null;
  why: Record<string, string>;
  /** 2026-12-27 W2（#1707）: 今夜流さず次の晩へ回した足した問題（deferAdded の時だけ中身がある・前の版のファイルには無い） */
  addedDeferred?: AddedDeferred[];
  /** そのうち前の組み方の晩にも回した問題（続けて流れていない） */
  addedDeferredAgain?: { night: string; ids: string[] } | null;
  /** 2027-01-02 W2（#2297）: 前の晩に消えて今夜の先頭に入れた問（carryOf の控え＋部ごとの id・前の版のファイルには無い＝次の晩の「続けて消えた」は1晩目から） */
  carry?: CarryRec & { byPart: Record<PlanPart, string[]> };
  /** 2027-01-02 W2（#2298 ③）: 上限に入らず次の晩の持ち越しへ回した問（fitCap の時だけ・詰めた順＝持ち越し（古い晩から）→その晩の新しい問の後ろ・前の版のファイルには無い） */
  capDeferred?: Array<{ id: string; scene: string; part: PlanPart; carried: boolean }>;
};

const r6 = (x: number) => Math.round(x * 1e6) / 1e6;
const costOf = (ps: ReadonlyArray<PlanProblem>, reps: number, u: PlanUnit) => ps.reduce((s, p) => s + reps * (p.draft ? u.draft : u.brain), 0);

/**
 * 最大剰余で k を場面に割る（純関数・同じ割合・端数は剰余の大きい順→場面の大きい順→名前の順）。
 *   2027-01-01 W2（#2225）: staleOf（場面 → 次に選ぶ物が前に入った晩・まだ入っていない＝""）を渡すと、端数は 古い晩の場面 を先にする（同じ晩なら今まで通り）。
 *   回すと1問の場面は剰余がいつも小さく、毎晩負けて一回りが終わらない（12/31 の表の外れは 14場面のうち 5場面が1問）＝待った場面から端数を取る
 */
export function largestRemainder(sizes: ReadonlyArray<{ scene: string; n: number }>, k: number, staleOf?: ReadonlyMap<string, string>): Map<string, number> {
  const N = sizes.reduce((s, x) => s + x.n, 0);
  const out = new Map<string, number>();
  if (N === 0 || k <= 0) { for (const x of sizes) out.set(x.scene, 0); return out; }
  const kk = Math.min(k, N);
  const rows = sizes.map((x) => { const q = (x.n * kk) / N; return { ...x, base: Math.floor(q), rem: q - Math.floor(q) }; });
  let left = kk - rows.reduce((s, x) => s + x.base, 0);
  const st = (s: string) => staleOf?.get(s) ?? "";
  for (const x of [...rows].sort((a, b) => (staleOf ? st(a.scene).localeCompare(st(b.scene)) : 0) || b.rem - a.rem || b.n - a.n || a.scene.localeCompare(b.scene))) { if (left <= 0) break; if (x.base < x.n) { x.base++; left--; } }
  for (const x of rows) out.set(x.scene, x.base);
  return out;
}

/** 場面を交互に並べる（純関数・場面は守りの多い順→名前の順・場面の中は選んだ順） */
export function interleaveByScene(byScene: ReadonlyMap<string, ReadonlyArray<string>>): string[] {
  const keys = [...byScene.keys()].sort((a, b) => (byScene.get(b)!.length - byScene.get(a)!.length) || a.localeCompare(b));
  const out: string[] = [];
  for (let i = 0; ; i++) { let any = false; for (const k of keys) { const xs = byScene.get(k)!; if (i < xs.length) { out.push(xs[i]); any = true; } } if (!any) break; }
  return out;
}

/** 2027-01-01 W2（#2225）: 2つの晩（YYYY-MM-DD）の間の晩の数（読めない＝null） */
export function nightsBetween(from: string, to: string): number | null {
  const a = Date.parse(`${from}T00:00:00Z`), b = Date.parse(`${to}T00:00:00Z`);
  return Number.isFinite(a) && Number.isFinite(b) ? Math.round((b - a) / 86400000) : null;
}
/**
 * 場面ごとに同じ割合で選ぶ口（純関数・守りと回す外れで同じ選び方）: 場面の中は まだ入っていない／入った晩が古い物から（同じなら渡した順）。
 *   pick(k)＝k 問を場面に最大剰余で割る（端数は次に選ぶ物が古い場面から）
 */
function scenePicker(pool: ReadonlyArray<PlanProblem>, last: ReadonlyMap<string, string>): { pick: (k: number) => Map<string, PlanProblem[]>; sizes: Array<{ scene: string; n: number }> } {
  const scenes = new Map<string, PlanProblem[]>();
  for (const g of pool) scenes.set(g.scene, [...(scenes.get(g.scene) ?? []), g]);
  const idx = new Map(pool.map((g, i) => [g.id, i]));
  for (const [k, xs] of scenes) scenes.set(k, [...xs].sort((a, b) => (last.get(a.id) ?? "").localeCompare(last.get(b.id) ?? "") || idx.get(a.id)! - idx.get(b.id)!));
  const sizes = [...scenes.entries()].map(([scene, xs]) => ({ scene, n: xs.length }));
  const pick = (k: number) => {
    // 端数を取る場面の次に選ぶ物（最大剰余の床の次の1問）が前に入った晩（まだ入っていない＝""・全部同じなら今まで通りの割り方）
    const kk = Math.min(Math.max(0, k), pool.length);
    const stale = new Map([...scenes.entries()].map(([s, xs]) => { const next = xs[Math.floor((xs.length * kk) / Math.max(1, pool.length))]; return [s, next ? (last.get(next.id) ?? "") : ""] as const; }));
    const q = largestRemainder(sizes, k, stale);
    return new Map([...scenes.entries()].map(([s, xs]) => [s, xs.slice(0, q.get(s) ?? 0)]));
  };
  return { pick, sizes };
}
const sceneCutsOf = (sizes: ReadonlyArray<{ scene: string; n: number }>, chosen: ReadonlyMap<string, ReadonlyArray<PlanProblem>>): SceneCut[] =>
  sizes.map(({ scene, n }) => { const k = chosen.get(scene)?.length ?? 0; return { scene, total: n, kept: k, deferred: n - k }; }).sort((a, b) => b.total - a.total || a.scene.localeCompare(b.scene));
const interleaveChosen = (chosen: ReadonlyMap<string, ReadonlyArray<PlanProblem>>) => interleaveByScene(new Map([...chosen.entries()].map(([s, xs]) => [s, xs.map((g) => g.id)])));

/** 1晩の組み方（純関数） */
/** 2027-01-02 W2（#2298 ③）: 組み方を上限の内に詰めるスイッチ（off で今まで通り＝先に流す問は減らさず over の注） */
export const PLAN_FIT_SWITCH = "EXAM_REALMISS_PLAN_FIT";
export const planFitOn = (env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}) => (env[PLAN_FIT_SWITCH] ?? "").trim().toLowerCase() !== "off";
export function planNight(o: NightPlanIn): NightPlan {
  const u = o.unit ?? PLAN_UNIT;
  const groups = Math.max(1, o.groups);
  // 2026-12-30 W2（#1918 (b)）: 比があれば main 1 : 全部 on 比 で分け、守りを選ぶ線は main の上限（全部 on の見込みは main×比＝同じ問題で全部 on の上限の内）
  const caps = o.onRatio ? groupCapsOf(o.capUsd, groups, o.onRatio.value) : null;
  const perGroupCap = caps ? caps.main : o.capUsd / groups;
  const by = (part: PlanPart) => o.problems.filter((p) => p.part === part);
  // 2027-01-02 W2（#2297）: 持ち越し（前の晩に消えた問）は各部の先頭・上限で削らない（回す外れ・守りの一回りの外に出す）
  const carryIds = new Set(o.carry?.ids ?? []);
  const isCarry = (p: PlanProblem) => carryIds.has(p.id);
  const missAll = by("miss"), addedAll = by("added"), keepAll = by("guard").filter((g) => g.keep), guardAll = by("guard").filter((g) => !g.keep);
  let carryMiss = missAll.filter(isCarry), carryGuard = guardAll.filter(isCarry);
  const guard = guardAll.filter((g) => !isCarry(g));
  // 2027-01-01 W2（#2225）: 先に流す外れ（直した印・まだ外れの部に入っていない新しい外れ＝減らさない）と回す外れ（場面ごとに同じ割合・入った晩が古い物から）
  const lastMiss = o.lastMissIncluded ?? new Map<string, string>();
  const isFirst = (p: PlanProblem) => !!p.fixed || !lastMiss.has(p.id);
  let first = missAll.filter((p) => !isCarry(p) && isFirst(p));
  const rotAll = missAll.filter((p) => !isCarry(p) && !isFirst(p));
  // 2026-12-27 W2（#1707）: deferAdded の晩は足した問題の部（足した問題＋減らさない守り）を全部次の晩へ（既定は今まで通り全部流す・減らさない）
  //   持ち越しの足した問題・減らさない守りは --defer-added の晩も流す（次の晩へ回さない）・部の中は持ち越しが先
  const carryFirst = (xs: ReadonlyArray<PlanProblem>) => [...xs.filter(isCarry), ...xs.filter((p) => !isCarry(p))];
  let added = carryFirst(o.deferAdded ? addedAll.filter(isCarry) : addedAll), keepGuard = carryFirst(o.deferAdded ? keepAll.filter(isCarry) : keepAll);
  const addedDeferred: AddedDeferred[] = o.deferAdded ? [...addedAll, ...keepAll].filter((p) => !isCarry(p)).map((p) => ({ id: p.id, scene: p.scene, ...(p.keep ? { keep: true as const } : {}) })) : [];
  const prevDeferred = new Set(o.prevAddedDeferred?.ids ?? []);
  const again = addedDeferred.filter((d) => prevDeferred.has(d.id)).map((d) => d.id);
  // 2027-01-02 W2（#2298 ③）: fitCap の晩は先に流す問を「持ち越し（続けて消えた晩の多い＝古い晩から・同じなら持ち越しの順）→その晩の新しい問（直した印と新しい外れ→
  //   足した問題→減らさない守り）」の順に上限に入るまで詰め、最初に入らない問から後ろは全部 capDeferred（次の晩の持ち越し）へ。残りの額は今まで通り回す外れと守りへ
  const capDeferred: NonNullable<NightPlan["capDeferred"]> = [];
  if (o.fitCap) {
    const unitOf = (p: PlanProblem) => o.reps[p.part] * (p.draft ? u.draft : u.brain);
    const order = new Map((o.carry?.ids ?? []).map((id, i) => [id, i]));
    const streakOf = (p: PlanProblem) => Number(o.carry?.streak?.[p.id]) || 1;
    const carried = [...carryMiss, ...added.filter(isCarry), ...keepGuard.filter(isCarry), ...carryGuard].sort((a, b) => streakOf(b) - streakOf(a) || (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
    const fresh = [...first, ...added.filter((p) => !isCarry(p)), ...keepGuard.filter((p) => !isCarry(p))];
    const keep = new Set<string>();
    let used = 0, full = false;
    for (const p of [...carried, ...fresh]) {
      if (!full && used + unitOf(p) <= perGroupCap + 1e-9) { used += unitOf(p); keep.add(p.id); continue; }
      full = true;
      capDeferred.push({ id: p.id, scene: p.scene, part: p.keep ? "added" : p.part, carried: isCarry(p) });
    }
    const inKeep = (p: PlanProblem) => keep.has(p.id);
    carryMiss = carryMiss.filter(inKeep); carryGuard = carryGuard.filter(inKeep); first = first.filter(inKeep); added = added.filter(inKeep); keepGuard = keepGuard.filter(inKeep);
  }
  const fixed = costOf([...carryMiss, ...first], o.reps.miss, u) + costOf(added, o.reps.added, u) + costOf(keepGuard, o.reps.guard, u) + costOf(carryGuard, o.reps.guard, u);
  // 2027-01-01 W2（#2225・統括役 01/01 19時台「回す外れと守りの分け方はイ（残りの額を回す外れと守りで同じ割合に分ける）」・訳「守りが毎晩 0 だと段上げの関所が
  //   悪化 0 を表の守りで確かめられない・直りも悪化も毎晩見える形を先に」）: 残りの額に入る一番多い数 k を、回す外れと守りの数で最大剰余に割り（同じ割合）、
  //   それぞれの中は場面ごとに同じ割合（まだ入っていない／入った晩が古い順・同じなら表の順）。回す外れが無い晩（前の組み方が無い）は守りだけ＝今まで通り
  const last = o.lastIncluded ?? new Map<string, string>();
  const rp = scenePicker(rotAll, lastMiss), gp = scenePicker(guard, last);
  const pools = [{ scene: "miss", n: rotAll.length }, { scene: "guard", n: guard.length }];
  let rotChosen = rp.pick(0), chosen = gp.pick(0), rotKept = 0, kept = 0;
  for (let k = rotAll.length + guard.length; k >= 0; k--) {
    const q = largestRemainder(pools, k), km = q.get("miss") ?? 0, kg = q.get("guard") ?? 0;
    const rc = rp.pick(km), gc = gp.pick(kg);
    const cost = costOf([...rc.values()].flat(), o.reps.miss, u) + costOf([...gc.values()].flat(), o.reps.guard, u);
    if (fixed + cost <= perGroupCap + 1e-9) { rotChosen = rc; chosen = gc; rotKept = km; kept = kg; break; }
  }
  const keptIds = new Set([...chosen.values()].flat().map((x) => x.id));
  const guardOrder = [...carryGuard.map((g) => g.id), ...interleaveChosen(chosen)];
  const deferred = guard.filter((x) => !keptIds.has(x.id)).map((x) => ({ id: x.id, scene: x.scene }));
  const byScene = sceneCutsOf(gp.sizes, chosen);
  const rot = { chosen: rotChosen, kept: rotKept, sizes: rp.sizes };
  const rotKeptIds = new Set([...rot.chosen.values()].flat().map((x) => x.id));
  // 外れの部の順: 先に流す外れ（表の順）→ 回す外れ（場面を交互）。先に流す外れだけの晩（前の組み方が無い）は表の順＝今まで通り
  const missOrder = [...carryMiss.map((p) => p.id), ...first.map((p) => p.id), ...interleaveChosen(rot.chosen)];
  const missById = new Map(missAll.map((p) => [p.id, p]));
  const rotDeferred = rotAll.filter((p) => !rotKeptIds.has(p.id));
  const gapsOf = (xs: ReadonlyArray<PlanProblem>) => (o.night ? xs.map((p) => nightsBetween(lastMiss.get(p.id)!, o.night!)).filter((x): x is number => x !== null) : []);
  const maxOf = (xs: ReadonlyArray<number>) => (xs.length ? Math.max(...xs) : null);
  const missRot: MissRot = {
    total: rotAll.length, kept: rot.kept, keepRatio: rotAll.length ? r6(rot.kept / rotAll.length) : 1,
    deferred: rotDeferred.map((p) => ({ id: p.id, scene: p.scene })), byScene: sceneCutsOf(rot.sizes, rot.chosen),
    first: { fixed: first.filter((p) => p.fixed).map((p) => p.id), fresh: first.filter((p) => !p.fixed).map((p) => p.id), ...(o.carry ? { carried: carryMiss.map((p) => p.id) } : {}) },
    cycle: { estNights: rotAll.length && rot.kept ? Math.ceil(rotAll.length / rot.kept) : null, ranGapMax: maxOf(gapsOf(rotAll.filter((p) => rotKeptIds.has(p.id)))), waitMax: maxOf(gapsOf(rotDeferred)) },
  };
  const parts: Record<PlanPart, string[]> = { miss: missOrder, added: [...added, ...keepGuard].map((p) => p.id), guard: guardOrder };
  const inRun = [...missOrder.map((id) => missById.get(id)!), ...added, ...keepGuard, ...carryGuard, ...guard.filter((x) => keptIds.has(x.id))];
  // 減らさない守りは足した問題の部で流す（回数は守りの回数のまま）
  const partOf = (p: PlanProblem): PlanPart => (p.keep ? "added" : p.part);
  const repOf = (p: PlanProblem) => o.reps[p.part];
  const repsOf: Record<string, number> = {};
  for (const p of inRun) repsOf[p.id] = repOf(p);
  const partEst = (part: PlanPart): PartEst => { const ps = inRun.filter((p) => partOf(p) === part); return { problems: ps.length, brainRuns: ps.filter((p) => !p.draft).reduce((s, p) => s + repOf(p), 0), draftRuns: ps.filter((p) => p.draft).reduce((s, p) => s + repOf(p), 0), usd: r6(ps.reduce((s, p) => s + repOf(p) * (p.draft ? u.draft : u.brain), 0)) }; };
  const byPart = { miss: partEst("miss"), added: partEst("added"), guard: partEst("guard") };
  const usdPerGroup = r6(byPart.miss.usd + byPart.added.usd + byPart.guard.usd);
  // 2026-12-30 W2（#1918 (b)）: 比のある組み方は全部 on の見込み（main×比）と合計（main＋全部 on×(組−1)）・比の無い組み方は今まで通り（1組×組）
  const usdOn = caps && o.onRatio ? r6(usdPerGroup * o.onRatio.value) : null;
  const capName = caps ? "main の組の上限" : "1組の上限";
  return {
    capUsd: o.capUsd, groups, perGroupCapUsd: r6(perGroupCap), unit: u, reps: { ...o.reps }, parts,
    draftIds: inRun.filter((p) => p.draft).map((p) => p.id), repsOf,
    est: { byPart, brainRuns: byPart.miss.brainRuns + byPart.added.brainRuns + byPart.guard.brainRuns, draftRuns: byPart.miss.draftRuns + byPart.added.draftRuns + byPart.guard.draftRuns, usdPerGroup, usdTotal: usdOn === null ? r6(usdPerGroup * groups) : r6(usdPerGroup + usdOn * (groups - 1)), ...(usdOn === null ? {} : { usdOn }) },
    guards: { total: guardAll.length, kept: kept + carryGuard.length, keepRatio: guardAll.length ? r6((kept + carryGuard.length) / guardAll.length) : 1, deferred, byScene, neverBefore: guard.filter((x) => keptIds.has(x.id) && !last.has(x.id)).length, keepIds: keepGuard.map((x) => x.id) },
    missRot,
    over: !o.fitCap && fixed > perGroupCap + 1e-9 ? `${carryIds.size ? `持ち越し ${carryMiss.length + carryGuard.length + [...added, ...keepGuard].filter(isCarry).length}問（削らない）・` : ""}先に流す外れ（直した印 ${missRot.first.fixed.length}・新しい ${missRot.first.fresh.length}）と足した問題（減らさない守りを含む）だけで1組 $${fixed.toFixed(2)} ＞ ${capName} $${perGroupCap.toFixed(2)}（回す外れ ${rotAll.length}問と守りは0・先に流す外れは減らさない＝回数か上限を決め直す）${addedDeferred.length ? `・足した問題 ${addedDeferred.length}問は次の晩へ回した` : ""}` : null,
    why: Object.fromEntries(o.problems.map((p) => [p.id, p.why])),
    addedDeferred,
    addedDeferredAgain: again.length && o.prevAddedDeferred ? { night: o.prevAddedDeferred.night, ids: again } : null,
    ...(o.fitCap ? { capDeferred } : {}),
    ...(o.carry ? { carry: { ...o.carry, byPart: { miss: carryMiss.map((p) => p.id), added: [...added, ...keepGuard].filter(isCarry).map((p) => p.id), guard: carryGuard.map((p) => p.id) } } } : {}),
    ...(caps && o.onRatio ? { caps, onRatio: { value: o.onRatio.value, from: o.onRatio.from, used: o.onRatio.used.map((x) => ({ ...x })), skipped: o.onRatio.skipped.map((x) => ({ ...x })) } } : {}),
  };
}

/** 前の組み方の晩（一番新しい前の晩）とその晩に回した足した問題（純関数・回した欄の無い前の版のファイルは回した物なし・晩の無い物は数えない） */
export function prevAddedDeferredOf(plans: ReadonlyArray<{ night: string; addedDeferred?: ReadonlyArray<{ id: string }> | null }>): { night: string; ids: string[] } | null {
  const xs = plans.filter((p) => typeof p.night === "string" && p.night.length > 0).sort((a, b) => a.night.localeCompare(b.night));
  const last = xs[xs.length - 1];
  return last ? { night: last.night, ids: (last.addedDeferred ?? []).map((d) => d.id) } : null;
}

/**
 * 2026-12-27 W2（#1707・統括役 12/27 6時台「② 引数が食い違う時の作り直し: 入れる」）: 今夜の組み方のファイルを使うか作り直すか（純関数）。
 *   12/26 の晩、22:03 に係の関所（--auto-gate・--plan-cap-usd=7＝1組 $3.5）が書いた組み方を、22:59 に人が積んだ組（--plan-cap-usd=3.7・1本 $1.85）が
 *   引数を見ずに使い、1組 $3.5 の組み方を $1.85 で流した（on の外れの回が途中・main の a $0.336 は比べられないまま使った）。
 *   同じ引数＝ファイル（今まで通り）。食い違う時: rebuild（main の組＝積んだ引数で今夜の額を使う組）は今の引数で作り直す＋⚠。
 *   ほか（全部 on の組＝main のファイルに従って同じ問題を比べる・--plan・--add-lines・係の関所＝人が見て書いた組み方に従う）はファイルに従う＋⚠。
 *   ファイルが無い（--fresh を含む）は作る（注なし）。args の無い・空のファイルは「引数なし」として食い違いに数える。
 */
export type PlanFileChoice = { use: "file" | "build"; note: string | null };
export function choosePlanFile(have: { args?: string | null; at?: string | null } | null | undefined, want: string, o: { rebuild?: boolean } = {}): PlanFileChoice {
  if (!have) return { use: "build", note: null };
  const got = String(have.args ?? "").trim();
  if (got === want.trim()) return { use: "file", note: null };
  const was = `（ファイル ${got || "引数なし"}${have.at ? `・${have.at}` : ""}／今 ${want.trim() || "引数なし"}）`;
  return o.rebuild
    ? { use: "build", note: `⚠ 組み方のファイルの引数が今の引数と違う${was}＝今の引数で作り直した` }
    : { use: "file", note: `⚠ 組み方のファイルの引数が今の引数と違う${was}＝ファイルの組み方を使う（作り直すのは main の組だけ・手で作り直すのは --fresh）` };
}
/** 作り直した組み方に残す、前のファイルの引数と時刻（控え） */
export type PlanReplaced = { args: string; at: string | null; note: string };
/** choosePlanFile の結果で組み方を決める（純関数・build は作る時だけ呼ぶ・作り直した時は replaced を付ける）。ファイルに書くかは呼ぶ側 */
export function resolvePlanFile<P extends { args?: string | null; at?: string | null }>(have: P | null | undefined, want: string, build: () => P, o: { rebuild?: boolean } = {}): { plan: P & { replaced?: PlanReplaced }; made: boolean; note: string | null } {
  const c = choosePlanFile(have, want, o);
  if (c.use === "file" && have) return { plan: have, made: false, note: c.note };
  const built = build();
  return { plan: have && c.note ? { ...built, replaced: { args: String(have.args ?? ""), at: have.at ?? null, note: c.note } } : built, made: true, note: c.note };
}

/** 前の夜の組み方から「守り（part＝miss の時は外れ）が入った最後の夜」を作る（純関数・新しい夜が勝つ・2027-01-01 W2（#2225）で外れも読む） */
export function lastIncludedOf(plans: ReadonlyArray<{ night: string; parts?: { guard?: ReadonlyArray<string>; miss?: ReadonlyArray<string> } }>, part: "guard" | "miss" = "guard"): Map<string, string> {
  const m = new Map<string, string>();
  for (const p of [...plans].sort((a, b) => a.night.localeCompare(b.night))) for (const id of p.parts?.[part] ?? []) m.set(id, p.night);
  return m;
}

const md = (night: string) => `${night.slice(5, 7)}/${night.slice(8, 10)}`;
/** 2026-12-30 W2（#1918 (b)）: 使った比の読む字（純関数）。測った晩と比・数えなかった晩と訳 */
export function onRatioText(r: OnRatio): string {
  const used = r.used.map((u) => `${md(u.night)} ${u.ratio}`).join("・");
  const skip = r.skipped.length ? `・数えない晩 ${r.skipped.map((s) => `${md(s.night)}（${s.why}）`).join("・")}` : "";
  return r.from === "measured"
    ? `比 ${r.value}＝前の晩の全部 on と main の外れの回の1問あたりの額の比の中ほど（${used}${skip}）`
    : `比 ${r.value}＝前の晩の比が無い（既定${skip}）`;
}
/**
 * 2026-12-30 W2（#1918 (b)・統括役 12/30 13時台「組み方の結果（組ごとの問題の数・見込みの費用・使った比）を out.log の頭に1行」）: 組の口の頭の1行（純関数）。
 *   比の無い前の版の組み方は「等しく割る」と出す（2組とも perGroupCapUsd で流れる）
 */
/**
 * 2027-01-01 W2（#2225）: 一回りの字（純関数）。回す外れが無い＝null・今夜 0問＝回らない。
 *   見込み＝回す外れを今夜の数で全部流すのに要る晩・前から＝今夜入れた回す外れが前に入ってから何晩（一番長い物）・待ち＝次の晩へ回した外れが前に入ってから何晩
 */
export function missCycleText(r: Pick<MissRot, "total" | "kept" | "cycle"> | null | undefined): string | null {
  if (!r || !r.total) return null;
  const c = r.cycle;
  const head = r.kept && c.estNights !== null ? `一回り 見込み ${c.estNights}晩（回す ${r.total}問を1晩 ${r.kept}問）` : `一回り 回らない（回す ${r.total}問のうち今夜 0問）`;
  return `${head}${c.ranGapMax !== null ? `・今夜入れた外れは前に入ってから最長 ${c.ranGapMax}晩` : ""}${c.waitMax !== null ? `・次の晩へ回した外れの待ち 最長 ${c.waitMax}晩` : ""}`;
}
/** 2027-01-01 W2（#2225）: 回す外れの部の読む1行（純関数・前の版のファイル＝missRot 無し＝null） */
export function missRotLine(p: Pick<NightPlan, "missRot"> & Partial<Pick<NightPlan, "capDeferred">>): string | null {
  const r = p.missRot;
  if (!r) return null;
  // 2027-01-02 W2（#2298 ③）: 上限の内に詰めた組み方（capDeferred がある）は、先に流す外れも入る分だけ＝「減らさない」と書かない
  const fit = Array.isArray(p.capDeferred);
  const capMiss = fit ? p.capDeferred!.filter((x) => x.part === "miss").length : 0;
  const first = `先に流す外れ（${fit ? "上限の内で先に" : "減らさない"}）: 直した印 ${r.first.fixed.length}・新しい ${r.first.fresh.length}${r.first.carried?.length ? `・持ち越し ${r.first.carried.length}` : ""}${capMiss ? `・上限で次の晩へ ${capMiss}` : ""}`;
  if (!r.total) return `外れの部: 回す外れなし（${first}${fit && capMiss ? "" : "＝外れは全部流す"}）`;
  return `外れの部: 回す外れ ${r.total}問のうち ${r.kept}問（${Math.round(r.keepRatio * 100)}%）・次の晩へ ${r.deferred.length}問・${first}・${missCycleText(r)}`;
}
export function planHeadLine(p: NightPlan, group: "main" | "on"): string {
  const e = p.est, n = (k: PlanPart) => e.byPart[k].problems, all = n("miss") + n("added") + n("guard");
  // 2027-01-01 W2（#2225）: 回す外れがある晩は 今夜入れた数／回す数 と一回りの見込み
  const rot = p.missRot?.total ? `・回す外れ ${p.missRot.kept}/${p.missRot.total}（${p.missRot.kept && p.missRot.cycle.estNights !== null ? `一回り 見込み ${p.missRot.cycle.estNights}晩` : "回らない"}）` : "";
  const probs = `問題 ${all}（両方の組で同じ・外れ ${n("miss")}・足した ${n("added")}・守り ${n("guard")}）${rot}`;
  if (!p.caps || !p.onRatio) return `組み方: 上限 $${p.capUsd.toFixed(2)}＝1組 $${p.perGroupCapUsd.toFixed(2)}×${p.groups}（比の無い前の版の組み方＝等しく割る）・${probs}・見込み 1組 $${e.usdPerGroup.toFixed(2)}・この組 ${group === "main" ? "main" : "全部 on"}（上限 $${p.perGroupCapUsd.toFixed(2)}）`;
  const mine = group === "main" ? p.caps.main : p.caps.on;
  return `組み方（#1918）: 上限 $${p.capUsd.toFixed(2)}＝main $${p.caps.main.toFixed(2)} : 全部 on $${p.caps.on.toFixed(2)}（${onRatioText(p.onRatio)}）・${probs}・見込み main $${e.usdPerGroup.toFixed(2)}・全部 on $${(e.usdOn ?? e.usdPerGroup).toFixed(2)}・この組 ${group === "main" ? "main" : "全部 on"}（上限 $${mine.toFixed(2)}）`;
}
/** 2026-12-30 W2（#1918 (b)）: 組の上限（比のある組み方は組ごと・前の版は perGroupCapUsd） */
export const groupCapOfPlan = (p: Pick<NightPlan, "caps" | "perGroupCapUsd">, group: "main" | "on"): number => (p.caps ? (group === "main" ? p.caps.main : p.caps.on) : p.perGroupCapUsd);
/** 2026-12-30 W2（#1918 (b)）: 前の晩の2組の控え（results/rt-main|on-MMDD.realmiss.json の数えに要る所だけ） */
export type RatioNoteLite = { label: string; group: string; half?: string | null; main?: string | null; plan?: string | null; at?: string | null; parts?: ReadonlyArray<{ key: string; label: string; spentUsd?: number | null; done?: number | null }> | null };
/**
 * 2026-12-30 W2（#1918 (b)）: 控えから晩ごとの2組の外れの回（純関数）。全部 on の控えごとに main の控え（on.main の名）と組にする。半分ずつの組（half）は数えない。
 *   晩は控えの組み方のファイルの名前（…/YYYYMMDD-plan.json）・無ければ控えの時刻の晩（nightOfAt）。結果の行のある問題の数は控えの done・無ければ doneOf（結果の行から数える）。
 *   同じ晩に2つの全部 on は新しい控え（at）を先に置く（onCostRatioOf は先の物を使う）
 */
export function ratioNightsOf(notes: ReadonlyArray<RatioNoteLite>, doneOf: (label: string) => number | null, nightOfAt: (ms: number) => string): RatioNightIn[] {
  const ok = notes.filter((n) => !!n && !n.half && Array.isArray(n.parts));
  const byLabel = new Map(ok.map((n) => [n.label, n]));
  const nightOf = (n: RatioNoteLite): string | null => {
    const m = String(n.plan ?? "").match(/(\d{4})(\d{2})(\d{2})-plan\.json$/);
    if (m) return `${m[1]}-${m[2]}-${m[3]}`;
    const at = Date.parse(n.at ?? "");
    return Number.isFinite(at) ? nightOfAt(at) : null;
  };
  const side = (n: RatioNoteLite | undefined): RatioSide | null => {
    const p = n?.parts?.find((x) => x.key === "m");
    if (!p) return null;
    const u = p.spentUsd, d = p.done;
    return { usd: fin(u) ? u : null, done: fin(d) ? d : doneOf(p.label) };
  };
  const ons = ok.filter((n) => n.group === "on" && !!n.main).sort((a, b) => String(b.at ?? "").localeCompare(String(a.at ?? "")));
  const out: RatioNightIn[] = [];
  for (const on of ons) {
    const main = byLabel.get(String(on.main));
    const night = nightOf(main ?? on);
    if (night) out.push({ night, main: side(main), on: side(on) });
  }
  return out;
}
/** 2026-12-30 W2（#1918 (b)）: 係に積む2行の組ごとの上限の字（純関数）。比のある組み方は main 1 : 全部 on 比（2桁に丸める）・前の版は perGroupCapUsd・手の --cap-usd は2組同じ */
export function queueCapArgsOf(plan: Pick<NightPlan, "caps" | "perGroupCapUsd">, a: { capUsd: number; groups: number }, given?: string): { main: string; on: string } {
  if (given) return { main: given, on: given };
  const r2 = (x: number) => String(Math.round(x * 100) / 100);
  if (plan.caps) return { main: r2(plan.caps.main), on: r2(plan.caps.on) };
  const eq = String(fin(plan.perGroupCapUsd) ? plan.perGroupCapUsd : Math.round((a.capUsd / Math.max(1, a.groups)) * 100) / 100);
  return { main: eq, on: eq };
}

/** 組み方の読む行（純関数） */
export function planLines(p: NightPlan): string[] {
  const e = p.est;
  const pl = (k: PlanPart, name: string) => `  ${name}: ${e.byPart[k].problems}問×${p.reps[k]}回（ブレイン ${e.byPart[k].brainRuns}回・下書き ${e.byPart[k].draftRuns}回）＝$${e.byPart[k].usd.toFixed(2)}`;
  const split = p.caps && p.onRatio;
  const out = [
    split
      ? `■ 1晩の組み方（上限 $${p.capUsd.toFixed(2)}＝main $${p.caps!.main.toFixed(2)} : 全部 on $${p.caps!.on.toFixed(2)}（main 1 : 全部 on 比）・単価 ブレイン $${p.unit.brain.toFixed(3)}／下書き $${p.unit.draft.toFixed(3)}＝exam-brain.UNIT_USD・夜×1）`
      : `■ 1晩の組み方（上限 $${p.capUsd.toFixed(2)}＝1組 $${p.perGroupCapUsd.toFixed(2)}×${p.groups}組・単価 ブレイン $${p.unit.brain.toFixed(3)}／下書き $${p.unit.draft.toFixed(3)}＝exam-brain.UNIT_USD・夜×1）`,
    ...(split ? [`  ${onRatioText(p.onRatio!)}`] : []),
    ...(p.carry ? [`  ${carryLine(p.carry)}`] : []),
    pl("miss", "外れ"), ...(missRotLine(p) ? [`  ${missRotLine(p)}`] : []), pl("added", "足した問題"), pl("guard", "守り"),
    split
      ? `  main: ブレイン ${e.brainRuns}回・下書き ${e.draftRuns}回＝$${e.usdPerGroup.toFixed(2)}／全部 on の見込み $${(e.usdOn ?? e.usdPerGroup).toFixed(2)}（main×比）／${p.groups}組の合計 $${e.usdTotal.toFixed(2)}`
      : `  1組: ブレイン ${e.brainRuns}回・下書き ${e.draftRuns}回＝$${e.usdPerGroup.toFixed(2)}／${p.groups}組の合計 $${e.usdTotal.toFixed(2)}`,
    ...(p.guards.keepIds.length ? [`  減らさない守り（足す問題の名簿に有る表の守り・足した問題の部で流す）: ${p.guards.keepIds.join(",")}`] : []),
    ...(p.addedDeferred?.length ? [`  次の晩へ回した足した問題（--defer-added）: ${p.addedDeferred.length}問（足した ${p.addedDeferred.filter((d) => !d.keep).length}・減らさない守り ${p.addedDeferred.filter((d) => d.keep).length}）＝今夜は流さない`] : []),
    ...(p.addedDeferredAgain?.ids.length ? [`  ⚠ そのうち ${p.addedDeferredAgain.ids.length}問は前の組み方の晩（${p.addedDeferredAgain.night}）にも回した＝続けて流れていない（次の晩は --defer-added を外すか上限を決め直す）`] : []),
    `  守り: ${p.guards.total}問のうち ${p.guards.kept}問（${Math.round(p.guards.keepRatio * 100)}%）・減らした ${p.guards.deferred.length}問は明晩に先に回す・前の夜に入っていない守り ${p.guards.neverBefore}問を入れた`,
  ];
  const cut = p.guards.byScene.filter((s) => s.deferred > 0);
  if (cut.length) out.push(`  減らした守りの場面: ${cut.map((s) => `${s.scene} ${s.deferred}/${s.total}`).join("・")}`);
  const mcut = (p.missRot?.byScene ?? []).filter((s) => s.deferred > 0);
  if (mcut.length) out.push(`  次の晩へ回した外れの場面: ${mcut.map((s) => `${s.scene} ${s.deferred}/${s.total}`).join("・")}`);
  if (p.capDeferred?.length) { const c = p.capDeferred.filter((x) => x.carried).length; out.push(`  上限に入らない ${p.capDeferred.length}問は次の晩の持ち越しへ（上限で次の晩へ・持ち越し ${c}・その晩の新しい問 ${p.capDeferred.length - c}）＝組み方は上限の内（#2298）`); }
  if (p.over) out.push(`  ⚠ ${p.over}`);
  return out;
}
