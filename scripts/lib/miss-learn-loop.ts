// scripts/lib/miss-learn-loop.ts — 外れから学ぶ輪の手ごとに「前の晩に本当に動いたか」を流れの点検で見る行（純関数・LLM 0・DB は check-improve-flow が軽く読む）
// 2027-01-02 作業員W1（台帳 #2293・#2283 の子・竹内さん 01/02 10時台「外れから学んで改善していくっていう、根本的に見つけて改善するっていうところさ、
//   これ絶対事項として、もう絶対やらなあかへんから」・KB 599027c6・CLAUDE.md 絶対ルール 9 の見張り）
//   なぜ: 01/01 の晩、外れの層の書き込み（①）は quality_daily の scope の決まりに断られて 0 行だったのに、流れの点検は緑のままだった（#2282）。
//   輪の手（① 層を数える → ② 多い型を台帳の行と持ち主に → ③ 直す → ④ 本物の外れの番で off/on → ⑤ on の関所 → 段上げ → 本番の一致）の
//   どれかが黙って止まると、外れから学ぶ輪そのものが回らない。手ごとに「前の晩に動いたか」を1行ずつ見て、切れた手を赤にする。
//   ④（本物の外れの表の晩の試験）は W2 の realmiss_nightly（#1707・係の結果の控え exam-queue/results/rt-*-MMDD.json を読む）がもう見ている＝ここで2行にしない。
//   まとめの1行（miss_learn_loop）は ①②④ と OpenAI の対の赤を1つにして、どの手が切れたか・次の1手・持ち主を出す（絶対に見る物 must-see.ts に置く1つ）。
import type { FlowJudgement, FlowResult, FlowRow } from "./improve-flow-bottlenecks";
import { SWITCH_TARGET_MARK } from "./exam-snapshot-need";
import { SWITCH_WRITER_MARK } from "./writer-marks-table";

/** ① 層の行がこの時間より古ければ「前の晩に書かれていない」 */
export const MISS_LEARN_LAYER_STALE_H = 30;
/** ① 見る物差し（竹内さんの組・試験の組＝案イの形 miss_layer:exam:coverage@all） */
export const MISS_LEARN_LAYER_METRICS: ReadonlyArray<{ metric: string; scope: string; ja: string }> = [
  { metric: "miss_layer:coverage", scope: "takeuchi", ja: "竹内さんの組（本番）" },
  { metric: "miss_layer:exam:coverage", scope: "all", ja: "試験の組" },
];
/** ② 持ち主の物差しと、組ごとの一番多い型の行 */
export const MISS_LEARN_OWNED_METRIC = "miss_layer:top_owned";
export const MISS_LEARN_TOP_METRICS: ReadonlyArray<{ side: "takeuchi" | "exam"; metric: string; scope: string; ja: string }> = [
  { side: "takeuchi", metric: "miss_layer:top", scope: "takeuchi", ja: "本番" },
  { side: "exam", metric: "miss_layer:exam:top", scope: "all", ja: "試験" },
];
/** ② この回数続けて持ち主なし（value 0）なら赤 */
export const MISS_LEARN_OWNED_RED_MORNINGS = 2;
/** ⑦ 採点済みの影の比べを数える窓（日）・OpenAI の対を数える窓（日・#2185 の朝の1行と同じ2日） */
export const MISS_LEARN_SCORED_DAYS = 7;
export const MISS_LEARN_OA_DAYS = 2;
/** 段の途中の表の行のうち、直しでなく道具のスイッチ（影・見張りの動かし方）は効きを測る物でないので外す */
export const MISS_LEARN_TOOL_SWITCH_RE = /^(?:BRAIN_SHADOW_|ROLLOUT_|SHADOW_)/;
export const MISS_LEARN_OA_SWITCH = "BRAIN_SHADOW_OPENAI_STAGE_UP";
/** 2027-01-02 統括役の決め（bbe581308 の報告への答え）: 案A＝off の組の番を待つ。01/06（火）の朝の点検で provider=openai の行がまだ 0 なら案B（既定 off のスイッチで on の組の番も比べに入れる）に切り替える＝黙って待ち続けない */
export const MISS_LEARN_OA_PLAN_B_AT = "2027-01-06";

export type MissLearnQdRow = { metric: string; scope: string; day: string; value: number | null; n: number | null; atMs: number | null; detail: Record<string, unknown> | null };
/** 段上げの候補（段の途中 ∩ 影の名簿で on）ごとの、直近2日の影の番のうち印の出た番: onBucket＝本番がもう on の組（影の候補から外れる）・offBucket＝off の組（対に回るはず） */
export type MissLearnCandMarks = { name: string; mark: string | null; onBucket: number; offBucket: number };
export type MissLearnShadowFact = {
  /** rollout_overrides の段が一部 on（yuma・pct:N）の行（道具のスイッチも入れてよい・判定で外す） */
  midStage: ReadonlyArray<{ name: string; stage: string }>;
  /** shadow_targets の stage on の行 */
  shadowOn: ReadonlyArray<{ name: string; targetMark: string | null }>;
  /** 直近7日の採点済み（scored_at あり）の影の比べの行の数（スイッチ名ごと） */
  scored7d: Readonly<Record<string, number>>;
  /** BRAIN_SHADOW_OPENAI_STAGE_UP の表の段（無ければ null） */
  oaStage: string | null;
  /** 直近2日の影の行の数（全部）と provider=openai の行の数 */
  rows2d: number;
  oaRows2d: number;
  candMarks: ReadonlyArray<MissLearnCandMarks>;
};
/** 集めた事実。qd: 直近4日の外れの層の行（読めなければ null）・shadow: 段と影の表（読めなければ null） */
export type MissLearnFacts = { qd: ReadonlyArray<MissLearnQdRow> | null; shadow: MissLearnShadowFact | null };

/** まとめの行が見る手（④は W2 の realmiss_nightly） */
export const MISS_LEARN_LOOP_MEMBERS: ReadonlyArray<string> = ["miss_learn_layer_written", "miss_learn_top_owned", "realmiss_nightly", "miss_learn_oa_pair"];

const H = 3_600_000;
const jstMdH = (ms: number) => { const d = new Date(ms + 9 * H).toISOString(); return `${d.slice(5, 10)} ${d.slice(11, 13)}時`; };
const isOnStage = (s: string | null | undefined) => { const v = String(s ?? "").trim().toLowerCase(); return v === "all" || v === "on" || v === "yuma" || /^pct:\d{1,3}$/.test(v) && v !== "pct:0"; };
const isMidStage = (s: string | null | undefined) => { const v = String(s ?? "").trim().toLowerCase(); return v === "yuma" || /^pct:(?:[1-9]\d?)$/.test(v); };
const rowsOf = (qd: ReadonlyArray<MissLearnQdRow>, metric: string, scope: string) =>
  qd.filter((r) => r.metric === metric && r.scope === scope).slice().sort((a, b) => b.day.localeCompare(a.day) || (b.atMs ?? 0) - (a.atMs ?? 0));

/** ① 外れの層が前の晩に書かれたか（組ごと・created_at が30時間以内）。行が無い組も赤（書けていない＝01/01 の形） */
export function missLearnLayerVerdict(f: MissLearnFacts | null | undefined, nowMs: number): FlowJudgement {
  if (f === undefined) return { state: "unknown", why: "外れの層の行を集めていない（check-improve-flow の missLearnFacts が無い）" };
  if (!f || !f.qd) return { state: "unknown", why: "quality_daily の外れの層の行を読めなかった" };
  const parts: string[] = [], bad: string[] = [];
  for (const m of MISS_LEARN_LAYER_METRICS) {
    const xs = rowsOf(f.qd, m.metric, m.scope);
    const at = Math.max(0, ...xs.map((r) => r.atMs ?? 0));
    if (!xs.length || !at) { bad.push(`${m.ja}（${m.metric}@${m.scope}）が直近4日に1行も無い`); continue; }
    const ageH = (nowMs - at) / H;
    if (ageH > MISS_LEARN_LAYER_STALE_H) bad.push(`${m.ja}（${m.metric}@${m.scope}）の最後が ${jstMdH(at)}（${Math.round(ageH)}時間前・線 ${MISS_LEARN_LAYER_STALE_H}時間）`);
    else parts.push(`${m.ja} ${xs[0].day.slice(5)}・外れ ${xs[0].n ?? "?"}番・層の付いた ${xs[0].value ?? "?"}%`);
  }
  if (bad.length) return { state: "bad", why: `① 層を数える手が切れた: ${bad.join("／")}${parts.length ? `（書けた組: ${parts.join("・")}）` : ""}` };
  return { state: "ok", why: `① 書けた: ${parts.join("／")}` };
}

type TopInfo = { day: string; key: string | null; ja: string; n: number | null; owned: boolean };
const topOf = (r: MissLearnQdRow | undefined): TopInfo | null => {
  if (!r) return null;
  const d = r.detail ?? {};
  const key = typeof d.key === "string" ? d.key : null;
  const ja = [d.layerJa, d.brk].filter((x) => typeof x === "string" && x).join("×") || (key ?? "型なし");
  const item = d.item && typeof d.item === "object" ? (d.item as Record<string, unknown>) : null;
  return { day: r.day, key, ja, n: r.value, owned: !!item && item.id != null };
};

/** ② 一番多い型に持ち主がいるか（miss_layer:top_owned が続けて2朝 0 なら赤・組ごとに型の名と番の数を出す）。行が無いのも赤 */
export function missLearnOwnedVerdict(f: MissLearnFacts | null | undefined): FlowJudgement {
  if (f === undefined) return { state: "unknown", why: "外れの層の行を集めていない" };
  if (!f || !f.qd) return { state: "unknown", why: "quality_daily の外れの層の行を読めなかった" };
  const owned = rowsOf(f.qd, MISS_LEARN_OWNED_METRIC, "all");
  if (!owned.length) return { state: "bad", why: `② 持ち主の行（${MISS_LEARN_OWNED_METRIC}）が直近4日に1行も無い＝一番多い型に持ち主を付ける手が動いていない` };
  const sides = MISS_LEARN_TOP_METRICS.map((m) => {
    const top = topOf(rowsOf(f.qd!, m.metric, m.scope)[0]);
    const text = !top ? `${m.ja}: 一番多い型の行が無い` : !top.key ? `${m.ja}: 外れの型なし（${top.day.slice(5)}）` : `${m.ja}: ${top.ja} ${top.n ?? "?"}番・${top.owned ? "持ち主あり" : "持ち主なし"}`;
    return { ...m, top, text, lacking: !!top && !!top.key && !top.owned };
  });
  const last = owned.slice(0, MISS_LEARN_OWNED_RED_MORNINGS);
  const zeros = last.filter((r) => (r.value ?? 0) === 0).length;
  const sideText = sides.map((s) => s.text).join("／");
  if (last.length >= MISS_LEARN_OWNED_RED_MORNINGS && zeros === last.length) {
    const lack = sides.filter((s) => s.lacking).map((s) => s.ja);
    return { state: "bad", why: `② 持ち主を付ける手が切れた: ${MISS_LEARN_OWNED_METRIC} が ${last.map((r) => r.day.slice(5)).join("・")} と続けて 0（${lack.length ? `持ち主なし: ${lack.join("・")}` : "持ち主のない組が読めない"}）｜${sideText}` };
  }
  if ((owned[0].value ?? 0) === 0) return { state: "ok", why: `黄・② ${owned[0].day.slice(5)} の朝は持ち主なし（1朝目・続けて ${MISS_LEARN_OWNED_RED_MORNINGS}朝で赤）｜${sideText}` };
  return { state: "ok", why: `② 持ち主あり（${owned[0].day.slice(5)}）｜${sideText}` };
}

/** 影で測れない段の途中のスイッチの代わりの物差し（書き手の印 → 材料の印 → 物差しなし） */
export function missLearnAltMeasure(name: string): string {
  const w = SWITCH_WRITER_MARK[name];
  if (w) return `書き手の印 ${w.mark}（${w.path === "aix" ? "AIX の文の試験 exam-aix-text" : "brain-exam --stage=draft"}）`;
  const m = SWITCH_TARGET_MARK[name];
  if (m) return `材料の印 ${m}（brain-exam の on の回で印の出た問題だけ比べる）`;
  return "物差しなし";
}

/** ⑦ 段の途中のスイッチごとに、影の比べで効きを測れているか（測れない・測っていないは黄・赤にしない） */
export function missLearnStageMeasureVerdict(f: MissLearnFacts | null | undefined): FlowJudgement {
  if (f === undefined) return { state: "unknown", why: "段と影の表を集めていない" };
  if (!f || !f.shadow) return { state: "unknown", why: "段の表（rollout_overrides）・影の名簿（shadow_targets）・影の行を読めなかった" };
  const s = f.shadow;
  const mids = s.midStage.filter((m) => isMidStage(m.stage) && !MISS_LEARN_TOOL_SWITCH_RE.test(m.name));
  if (!mids.length) return { state: "ok", why: "⑦ 段の途中のスイッチ 0（測る物なし）" };
  const inShadow = new Set(s.shadowOn.map((t) => t.name));
  const measured: string[] = [], notMeasured: string[] = [], cannot: string[] = [];
  for (const m of mids) {
    const n = s.scored7d[m.name] ?? 0;
    if (!inShadow.has(m.name)) cannot.push(`${m.name}（${m.stage}・代わり: ${missLearnAltMeasure(m.name)}）`);
    else if (n > 0) measured.push(`${m.name} ${n}`);
    else notMeasured.push(`${m.name}（${m.stage}・影の名簿にあるのに採点済み 0）`);
  }
  const head = `⑦ 段の途中 ${mids.length}本: 影で測れた ${measured.length}${measured.length ? `（${measured.join("・")}）` : ""}`;
  if (!cannot.length && !notMeasured.length) return { state: "ok", why: head };
  return { state: "ok", why: `黄・${head}${notMeasured.length ? `／測っていない ${notMeasured.length}: ${notMeasured.join("・")}` : ""}${cannot.length ? `／影で測れない ${cannot.length}: ${cannot.join("・")}` : ""}` };
}

/** ⑦ の続き: BRAIN_SHADOW_OPENAI_STAGE_UP が on なのに直近2日に provider=openai の行が 0 なら赤（訳を分ける）。行があれば #2185 の朝の1行（作った・見送り）に任せる */
export function missLearnOaPairVerdict(f: MissLearnFacts | null | undefined, nowMs?: number): FlowJudgement {
  if (f === undefined) return { state: "unknown", why: "段と影の表を集めていない" };
  if (!f || !f.shadow) return { state: "unknown", why: "段の表・影の名簿・影の行を読めなかった" };
  const s = f.shadow;
  if (!isOnStage(s.oaStage)) return { state: "ok", why: `${MISS_LEARN_OA_SWITCH} は ${s.oaStage ?? "表に無い"}（off＝見ない）` };
  if (s.oaRows2d > 0) return { state: "ok", why: `OpenAI の対の行 ${s.oaRows2d}（直近${MISS_LEARN_OA_DAYS}日・作った／見送りの数は #2185 の朝の1行「影の比べ OpenAI の対」が見る）` };
  const due = nowMs != null && new Date(nowMs + 9 * H).toISOString().slice(0, 10) >= MISS_LEARN_OA_PLAN_B_AT;
  const head = `${MISS_LEARN_OA_SWITCH}=${s.oaStage} なのに直近${MISS_LEARN_OA_DAYS}日の provider=openai の行 0${due ? `・期限 ${MISS_LEARN_OA_PLAN_B_AT.slice(5)} を過ぎた＝案B に切り替える（統括役）` : ""}`;
  if (s.rows2d === 0) return { state: "bad", why: `${head}・訳: 影の番そのものが ${MISS_LEARN_OA_DAYS}日 0（影が回っていない＝対も作れない）` };
  const mids = s.midStage.filter((m) => isMidStage(m.stage) && !MISS_LEARN_TOOL_SWITCH_RE.test(m.name));
  if (!s.candMarks.length) return { state: "bad", why: `${head}・訳: 対に回す候補が無い（段の途中 ${mids.length}本のうち影の名簿 shadow_targets に on で入っている物 0）` };
  const on = s.candMarks.reduce((a, c) => a + c.onBucket, 0), off = s.candMarks.reduce((a, c) => a + c.offBucket, 0);
  const cand = s.candMarks.map((c) => `${c.name}（印 ${c.mark ?? "何か1つ"}・on の組 ${c.onBucket}・off の組 ${c.offBucket}）`).join("・");
  if (on + off === 0) return { state: "bad", why: `${head}・訳: 印が来ない（候補 ${cand} の印が影の番 ${s.rows2d}行に 0）` };
  if (off === 0) return { state: "bad", why: `${head}・訳: 印の出た番は全部 本番がもう on の組（影は本番で on の直しを比べない＝候補から外れる）・off の組の番 0｜${cand}` };
  return { state: "bad", why: `${head}・訳: 候補と印はあるのに対が 0（off の組で印の出た番 ${off}）｜${cand}` };
}

const OA_NEXT = `期限: 案A（off の組の番を待つ）は ${MISS_LEARN_OA_PLAN_B_AT.slice(5).replace("-", "/")}（火）の朝まで・その朝の点検でまだ 0 なら案B（既定 off のスイッチで on の組の番も比べに入れる・統括役の決め 01/02）。訳で分ける。影の番 0: shadow_brain_runs の一番新しい行と本番のログ tag brain-shadow（DeepSeek の残高 402・1日の上限 daily_cap）を見る。候補が無い: 段の途中のスイッチを shadow_targets に target_mark 付きで足す（統括役）。印が来ない: 候補の印が下見で立つか audit-switch-marks で確かめる。全部 on の組: off の組の番を待つか、OpenAI の対だけ on の組も比べに入れるかを統括役が決める。対が 0: get_runtime_logs で tag brain-shadow の oa（oa_halted・oa_daily_cap）と brain-shadow:oa-halted を読む（作業員W1・#2185）`;

/** 流れの点検の行（improve-flow-bottlenecks.ts の IMPROVE_FLOW_BOTTLENECKS に ...missLearnFlowRows() で入る） */
export function missLearnFlowRows(): FlowRow[] {
  return [
    {
      id: "miss_learn_layer_written",
      label: "外れから学ぶ輪の①: 外れの層が前の晩に書かれた（竹内さんの組 miss_layer:coverage@takeuchi・試験の組 miss_layer:exam:coverage@all）",
      must: `2つの組とも quality_daily の行が ${MISS_LEARN_LAYER_STALE_H}時間以内に書かれている（行が無い・古いは赤）`,
      owner: "作業員W1",
      next: "どの手が切れたか: ① 層を数える（晩の audit-miss-layer --json --write --exam-table）。次の1手: night-out/<晩>/audit-miss-layer.txt の終わりの行（quality_daily の断り・scope の決まりの外・試験の答案の表が読めない）を読み、晩の表 exam-night-jobs.ts に入っているかを見る。持ち主: 作業員W1（#2217）",
      kb: ["599027c6"],
      ledgerItem: 2217,
      judge: (f) => missLearnLayerVerdict(f.missLearn, f.nowMs),
    },
    {
      id: "miss_learn_top_owned",
      label: "外れから学ぶ輪の②: 一番多い外れの型に台帳の行と持ち主がいる（本番・試験の組ごと）",
      must: `${MISS_LEARN_OWNED_METRIC} が続けて ${MISS_LEARN_OWNED_RED_MORNINGS}朝 0 でない（行が無いのも赤）`,
      owner: "統括役",
      next: "どの手が切れたか: ② 多い型を台帳の行と持ち主に。次の1手: 持ち主なしの組の型（why の型の名）で、題が「外れの層:」で始まり層の名を含む行を work-items.ts --add で作る（親は型の柱・--parent）。持ち主: 統括役（#2283）",
      kb: ["599027c6"],
      judge: (f) => missLearnOwnedVerdict(f.missLearn),
    },
    {
      id: "miss_learn_stage_measure",
      label: "外れから学ぶ輪の⑦: 段の途中（yuma・pct）のスイッチの効きを影の比べで測れている（測れない・測っていない物は黄で名前と代わりの物差し）",
      must: `段の途中のスイッチごとに直近${MISS_LEARN_SCORED_DAYS}日の採点済みの影の比べがある（影の名簿に無い物は代わりの物差しの名を出す・赤にしない）`,
      owner: "統括役",
      next: "測っていない: 影の名簿にあるのに採点済み 0＝影の番に印が来ていないか採点の係が止まった（shadow_brain_runs の scored_at）。影で測れない: 代わりの物差し（書き手の印・材料の印）で段上げを決める。物差しなし: 印を足す（audit-switch-marks）。持ち主: 統括役",
      kb: ["599027c6"],
      judge: (f) => missLearnStageMeasureVerdict(f.missLearn),
    },
    {
      id: "miss_learn_oa_pair",
      label: "外れから学ぶ輪の⑦の続き: 段上げの候補の OpenAI の対（BRAIN_SHADOW_OPENAI_STAGE_UP）が on なら直近2日に provider=openai の行がある",
      must: `on の時は直近${MISS_LEARN_OA_DAYS}日に provider=openai の行が1つ以上（作った／見送りの中身は #2185 の朝の1行が見る＝重ねない）`,
      owner: "作業員W1",
      next: OA_NEXT,
      kb: ["599027c6", "1986c79e"],
      ledgerItem: 2185,
      judge: (f) => missLearnOaPairVerdict(f.missLearn, f.nowMs),
    },
    {
      id: "miss_learn_loop",
      label: "外れから学ぶ輪の手（①層を数える・②多い型に持ち主・④本物の外れの晩の試験・⑦段上げの候補の対）が前の晩に動いた",
      must: "miss_learn_layer_written・miss_learn_top_owned・realmiss_nightly・miss_learn_oa_pair が赤でない（⑦の黄は数えない）",
      owner: "統括役",
      next: "why の「切れた手」の順に直す（手ごとの next に次の1手と持ち主）。輪の手の順: ①層を数える → ②多い型を台帳の行と持ち主に → ③直す → ④本物の外れの番で off/on → ⑤on の関所 #2253 → 段上げ → 本番の一致で数える（KB 599027c6）",
      kb: ["599027c6"],
      ledgerItem: 2283,
      members: MISS_LEARN_LOOP_MEMBERS,
      judge: () => ({ state: "unknown", why: "まとめの行（judgeMembers で決める）" }),
      judgeMembers: (get) => missLearnLoopOf(get),
    },
  ];
}

const HAND_JA: Record<string, string> = { miss_learn_layer_written: "①層を数える", miss_learn_top_owned: "②多い型に持ち主", realmiss_nightly: "④本物の外れの晩の試験", miss_learn_oa_pair: "⑦段上げの候補の OpenAI の対" };

/** まとめ（純関数）: 赤の手を「切れた手・次の1手・持ち主」で並べる。赤が無く？があれば？・全部緑（黄を含む）なら緑 */
export function missLearnLoopOf(get: (id: string) => FlowResult | undefined): FlowJudgement {
  const xs = MISS_LEARN_LOOP_MEMBERS.map((id) => ({ id, r: get(id) }));
  const bad = xs.filter((x) => x.r?.state === "bad");
  const unk = xs.filter((x) => !x.r || x.r.state === "unknown");
  if (bad.length) {
    return { state: "bad", why: `切れた手 ${bad.length}/${xs.length}: ${bad.map((x) => `${HAND_JA[x.id]}〔${(x.r as FlowResult).why.slice(0, 90)}〕→ 次の1手: ${(x.r as FlowResult).next.slice(0, 70)}（${(x.r as FlowResult).owner}${(x.r as FlowResult).ledgerItem != null ? `・#${(x.r as FlowResult).ledgerItem}` : ""}）`).join("／")}` };
  }
  if (unk.length) return { state: "unknown", why: `読めない手 ${unk.length}: ${unk.map((x) => `${HAND_JA[x.id]}${x.r ? `〔${x.r.why.slice(0, 60)}〕` : "〔点検に行が無い〕"}`).join("／")}` };
  return { state: "ok", why: `輪の手 ${xs.length}つとも動いた（${xs.map((x) => HAND_JA[x.id]).join("・")}）` };
}

// ─── 集める所の純関数（check-improve-flow の missLearnFacts が DB の行をそのまま渡す）───
export type MissLearnShadowRow = { switch_name: string; provider?: string | null; scored_at?: string | null; created_at: string; on_marks?: unknown; conversation_id?: string | null };
/** 印の前に付く道の札（本番の off の印・出口の印・OpenAI の対に回した印）。target_mark の無い候補は札の無い印が1つでもあれば「出た」 */
const MARK_PREFIX_RE = /^(?:off|out|oa_pair):/;
const marksOfRow = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
/** 段上げの候補（段の途中・道具でない・影の名簿で on）。pickShadowOpenaiTarget の候補と同じ範囲（番ごとの off の組・1日の上限は集める所の onBucket で分ける） */
export function missLearnCandidatesOf(midStage: MissLearnShadowFact["midStage"], shadowOn: MissLearnShadowFact["shadowOn"]): Array<{ name: string; mark: string | null }> {
  const mids = new Set(midStage.filter((m) => isMidStage(m.stage) && !MISS_LEARN_TOOL_SWITCH_RE.test(m.name)).map((m) => m.name));
  return shadowOn.filter((t) => mids.has(t.name)).map((t) => ({ name: t.name, mark: t.targetMark }));
}
/** DB の行から影の事実を作る（純関数）。isOnFor＝その会話で本番がもう on か（rollout.ts の stageOn・表の段と振り分けの鍵）＝on なら影の候補から外れる */
export function missLearnShadowFactOf(o: {
  overrides: ReadonlyArray<{ switch_name: string; stage: string | null }>;
  targets: ReadonlyArray<{ switch_name: string; stage: string | null; target_mark: string | null }>;
  runs: ReadonlyArray<MissLearnShadowRow>;
  nowMs: number;
  isOnFor: (name: string, conversationId: string) => boolean;
}): MissLearnShadowFact {
  const midStage = o.overrides.filter((r) => isMidStage(r.stage)).map((r) => ({ name: r.switch_name, stage: String(r.stage).trim().toLowerCase() }));
  const shadowOn = o.targets.filter((t) => String(t.stage ?? "").trim().toLowerCase() === "on").map((t) => ({ name: t.switch_name, targetMark: t.target_mark ?? null }));
  const scored7d: Record<string, number> = {};
  const since7 = o.nowMs - MISS_LEARN_SCORED_DAYS * 24 * H, since2 = o.nowMs - MISS_LEARN_OA_DAYS * 24 * H;
  for (const r of o.runs) if (r.scored_at && Date.parse(r.created_at) >= since7) scored7d[r.switch_name] = (scored7d[r.switch_name] ?? 0) + 1;
  const recent = o.runs.filter((r) => Date.parse(r.created_at) >= since2);
  const oaRows2d = recent.filter((r) => String(r.provider ?? "").trim().toLowerCase() === "openai").length;
  const cands = missLearnCandidatesOf(midStage, shadowOn);
  // 1つの番の行（1本目と足した対象）は同じ時刻で書かれる＝会話と時刻で1番に数える
  const turns = new Map<string, { cid: string; marks: Set<string> }>();
  for (const r of recent) {
    if (String(r.provider ?? "").trim().toLowerCase() === "openai") continue;
    const cid = String(r.conversation_id ?? "");
    const k = `${cid}|${r.created_at}`;
    const t = turns.get(k) ?? { cid, marks: new Set<string>() };
    for (const m of marksOfRow(r.on_marks)) t.marks.add(m);
    turns.set(k, t);
  }
  const candMarks: MissLearnCandMarks[] = cands.map((c) => {
    let onBucket = 0, offBucket = 0;
    for (const t of turns.values()) {
      const hit = c.mark ? t.marks.has(c.mark) : [...t.marks].some((m) => !MARK_PREFIX_RE.test(m));
      if (!hit) continue;
      if (t.cid && o.isOnFor(c.name, t.cid)) onBucket++; else offBucket++;
    }
    return { name: c.name, mark: c.mark, onBucket, offBucket };
  });
  const oa = o.overrides.find((r) => r.switch_name === MISS_LEARN_OA_SWITCH);
  return { midStage, shadowOn, scored7d, oaStage: oa?.stage ?? null, rows2d: recent.length, oaRows2d, candMarks };
}
