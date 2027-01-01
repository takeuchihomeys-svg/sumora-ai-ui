// scripts/lib/loop-joints.ts — 改善の輪の8つのつなぎ目を、台帳の行ごとに本当の数の元から数える（純関数・DB なし・LLM なし）
//
// 2026-12-27 統括役（台帳 #1880・柱8 やり切る仕組み）:
//   竹内さん 12/26 18時台「改善や試験そして本番反映や強化のループちゃんと整える　これループちゃんと連携して改善繰り返していけばかなり質上がる」（KB 79dca53b）・
//   「質として弱い部分原因調査と改善の為深堀出来るように仕組として強化」（KB 158e9ef0）・17時台「改善が弱い所は改善の仕組みの段の欠けを先に疑う」（KB 00cd3b2b）。
//   12/27 04:05 に台帳の列だけで数えた（30日・934行）: 直す 15%・試験 17%・本番 31%・測る 6%・判定 3%。
//   列が空なのは、直した事が作業の記録（work_log の commit_ref）に、試験が試験の記録（exam_runs）に、本番が段の表（rollout_overrides）にあるから。
//   12/27 05時台に数の元を合わせて読み直した: 直す 15%→32%（作業の記録の commit_ref を足す）・本番 31%→33%（段の表を足す）。
//   試験は逆に、台帳の印がある 155行のうち 139行が「全部 on の組」の印（1回で181行に付く・exam-ledger-attach）で、狙った試験の印は 22行だけ
//   ＝組の印だけでは、そのスイッチを試したと数えない（1本ずつの効きが分からない）。
//
// 理解の書面（絶対ルール 8）:
//   ①形: 順に行う手（8つ）。見つける→台帳（持ち主）→深く調べる→直す→試験→本番反映→本番で測る→強化（判定）。
//      「着いた」は、その手の数の元がある時か、後ろの手の数の元がある時（後ろに着いた物は前を通っている＝前の記録が無いのは「記録の穴」で、漏れではない）。
//      「要らない」（スイッチの無い行・記録だけのスイッチの試験）は、前に着いている時だけ通す。
//   ②前提: 入口＝台帳の行（dropped を除く）と数の元（作業の記録の commit・試験の記録の名と一度に試したスイッチの数・段の表）。
//      出口＝行ごとの 着いた／要らない／無い／元なし、手ごとの 着いた・漏れ・記録の穴、分野ごとの数、一番漏れている手。
//      漏れ＝前の手に着いたのに、この手に着いていない（作ってから LOOP_MIN_AGE_DAYS を超えた行だけ。作ってすぐの行は「途中」）。
//      例外: 深く調べるは数の元がまだ無い（#1885 の深掘りの書面）＝元なしで、前の手をそのまま通し、漏れの順位に入れない。
//      スイッチの無い行の試験は「要らない」（台本・文書の試験は合流の changed-tests が見る・行ごとには数えない）。
//   ③入れ物: 台帳の列は空が多い＝列だけ見ると全部が漏れに見える。DB の行は書き換えず、数の元を合わせて読むだけ
//      （書くのは数えた1行だけ・quality_daily の loop:joints・scripts/audit-loop-joints.ts）。
//   ④竹内さんの言葉の言い直し: 見つけた物が、直す→試す→本番→測る→強める まで回り切っているかを数で見て、一番止まっている手を先に直す。
import { areaOf, areaName, type AreaKey } from "../../app/lib/area-dictionary";

export type JointKey = "found" | "owner" | "dig" | "fix" | "exam" | "prod" | "measure" | "judge";
export type JointDef = { key: JointKey; ja: string; src: string };
/** 並び＝輪の順（KB 79dca53b の7つ＋KB 158e9ef0 の深く調べる） */
export const LOOP_JOINTS: ReadonlyArray<JointDef> = [
  { key: "found", ja: "見つける", src: "台帳の行がある" },
  { key: "owner", ja: "台帳（持ち主）", src: "持ち主が今いる人（CURRENT_OWNERS）" },
  { key: "dig", ja: "深く調べる", src: "元なし（#1885 の深掘りの書面がまだ無い）" },
  { key: "fix", ja: "直す", src: "台帳の commits か、作業の記録（題に #id）の commit_ref か、段の申告（作った・off／試験中）" },
  { key: "exam", ja: "試験", src: "狙った試験の印（一度に試したスイッチが GROUP_RUN_MIN_SWITCHES 未満の回か、名の無い前の回）・スイッチの無い行と記録だけのスイッチは要らない" },
  { key: "prod", ja: "本番反映", src: "段 on・done か、段の表で off 以外" },
  { key: "measure", ja: "本番で測る", src: "台帳の measured_after（数がある時だけ・measured_at だけの行は測ろうとして数が無かった物＝着いていない）" },
  { key: "judge", ja: "強化（判定）", src: "台帳の forecast_verdict" },
];
export const CURRENT_OWNERS: ReadonlyArray<string> = ["統括役", "作業員W1", "作業員W2", "竹内さん", "Cursor"];
/** 試験の記録で、一度にこの数以上のスイッチを試した回は「組の試験」（全部 on の組など・1本ずつの効きが分からない） */
export const GROUP_RUN_MIN_SWITCHES = 4;
/** 作ってからこの日数までの行は途中＝漏れに数えない */
export const LOOP_MIN_AGE_DAYS = 3;
/** 一番漏れている手に選ぶ時の、前の手に着いた数の下限（少なすぎる手は順位に入れない） */
export const LOOP_MIN_PREV = 10;
/** quality_daily に書く物差しの名と数え方の版（数え方を変えたら版を上げる） */
export const LOOP_JOINTS_METRIC = "loop:joints";
export const LOOP_JOINTS_VERSION = "2026-12-27-c1";

export type LoopItem = {
  id: number; title?: string | null; area?: string | null; stage: string; owner?: string | null; created_at: string;
  commits?: ReadonlyArray<string> | null; exam_labels?: ReadonlyArray<string> | null;
  switch_name?: string | null; measured_after?: number | null; measured_at?: string | null; forecast_verdict?: string | null;
};
export type LoopSources = {
  /** 作業の記録: 台帳の行 id → commit の一覧（作業の題の #id） */
  workLogCommits: ReadonlyMap<number, ReadonlyArray<string>>;
  /** 試験の記録: 名 → 一度に試したスイッチの数（exam_runs.switch_names の数・12/24 から。名が記録に無い・数が0の前の回は入れない） */
  runSwitchCount: ReadonlyMap<string, number>;
  /** 段の表で off 以外のスイッチ */
  rolloutOn: ReadonlySet<string>;
  /** 記録だけのスイッチ（試験しない決まり・名簿のコメント「記録だけ」） */
  recordOnlySwitches?: ReadonlySet<string>;
};
export type JointState = "ok" | "skip" | "no" | "nosrc";
export type ItemJoints = {
  id: number; area: AreaKey | null; ageDays: number; stage: string;
  states: Record<JointKey, JointState>; reach: Record<JointKey, boolean>;
  /** 試験の印が組の試験の物だけ（狙った試験が無い） */
  groupOnly: boolean;
};

const KEYS = LOOP_JOINTS.map((j) => j.key);
const DAY = 86_400_000;
const nonEmpty = (a: ReadonlyArray<string> | null | undefined) => (a ?? []).some((s) => String(s ?? "").trim() !== "");

/** 作業の記録（work_log）から 台帳の行 id → commit の一覧。題（task）の #id に付ける（要約の #id は他の行を指す事が多いので見ない） */
export function workLogCommitsOf(rows: ReadonlyArray<{ task?: string | null; commit_ref?: string | null }>): Map<number, string[]> {
  const m = new Map<number, string[]>();
  for (const r of rows) {
    const c = String(r.commit_ref ?? "").trim();
    if (!c) continue;
    for (const hit of String(r.task ?? "").matchAll(/#(\d{3,5})(?!\d)/g)) {
      const id = Number(hit[1]);
      const a = m.get(id) ?? [];
      if (!a.includes(c)) a.push(c);
      m.set(id, a);
    }
  }
  return m;
}

/** 行ごとの手の状態と「着いた」（純関数） */
export function itemJointsOf(it: LoopItem, src: LoopSources, nowMs: number): ItemJoints {
  const sw = String(it.switch_name ?? "").trim();
  const labels = (it.exam_labels ?? []).map((s) => String(s ?? "").trim()).filter(Boolean);
  const targeted = labels.some((l) => { const n = src.runSwitchCount.get(l); return n == null || n < GROUP_RUN_MIN_SWITCHES; });
  const groupOnly = labels.length > 0 && !targeted;
  const states: Record<JointKey, JointState> = {
    found: "ok",
    owner: CURRENT_OWNERS.includes(String(it.owner ?? "").trim()) ? "ok" : "no",
    dig: "nosrc",
    // 12/27 本番: 作った・off の 90行は commit の記録が無かった（作り終えた申告はある）＝段の申告も直した証拠に数える（on・done は後ろの本番反映から着く）
    fix: nonEmpty(it.commits) || (src.workLogCommits.get(it.id)?.length ?? 0) > 0 || it.stage === "built_off" || it.stage === "testing" ? "ok" : "no",
    exam: !sw ? "skip" : targeted ? "ok" : src.recordOnlySwitches?.has(sw) ? "skip" : "no",
    prod: it.stage === "on" || it.stage === "done" || (!!sw && src.rolloutOn.has(sw)) ? "ok" : "no",
    // 12/27 本番: measured_at だけの行 79（30日）＝見込みの突き合わせで数が無かった回（metric-map-server が value null で書く）。測ったと数えない
    measure: it.measured_after != null ? "ok" : "no",
    judge: String(it.forecast_verdict ?? "").trim() ? "ok" : "no",
  };
  const reach = {} as Record<JointKey, boolean>;
  for (let i = 0; i < KEYS.length; i++) {
    const k = KEYS[i];
    if (i === 0) { reach[k] = true; continue; }
    const prev = reach[KEYS[i - 1]];
    const st = states[k];
    if (st === "nosrc") { reach[k] = prev; continue; }
    const laterReal = KEYS.slice(i + 1).some((j) => states[j] === "ok");
    reach[k] = st === "ok" || laterReal || (st === "skip" && prev);
  }
  const t = Date.parse(it.created_at);
  return { id: it.id, area: areaOf({ area: it.area, title: it.title }).key, ageDays: Number.isFinite(t) ? (nowMs - t) / DAY : 0, stage: String(it.stage ?? ""), states, reach, groupOnly };
}

export type JointCount = {
  key: JointKey; ja: string;
  /** この手に着いた行 */ reached: number;
  /** 前の手に着いた行（分母） */ prev: number;
  /** 前に着いたのに着いていない行（作って LOOP_MIN_AGE_DAYS を超えた物だけ） */ leak: number;
  /** 前に着いたのに着いていない、作ってすぐの行（途中） */ young: number;
  /** 後ろの手に着いたのに、この手の記録が無い行 */ hole: number;
  /** 要らない（スイッチの無い行の試験など） */ skip: number;
  nosrc: boolean;
  /** 漏れの行の段ごとの数（未着手＝順番待ちと、着手して止まった物を分ける） */ leakByStage: Record<string, number>;
};
export type LoopTable = { n: number; joints: JointCount[]; groupOnly: number };

export function loopTableOf(rows: ReadonlyArray<ItemJoints>, minAgeDays = LOOP_MIN_AGE_DAYS): LoopTable {
  const joints: JointCount[] = LOOP_JOINTS.map((d, i) => {
    let reached = 0, prev = 0, leak = 0, young = 0, hole = 0, skip = 0;
    const leakByStage: Record<string, number> = {};
    for (const r of rows) {
      if (r.reach[d.key]) reached++;
      if (r.states[d.key] === "skip") skip++;
      if (i === 0) continue;
      const p = r.reach[KEYS[i - 1]];
      if (p) prev++;
      if (p && !r.reach[d.key]) { if (r.ageDays > minAgeDays) { leak++; leakByStage[r.stage || "?"] = (leakByStage[r.stage || "?"] ?? 0) + 1; } else young++; }
      if (r.states[d.key] === "no" && KEYS.slice(i + 1).some((j) => r.states[j] === "ok")) hole++;
    }
    return { key: d.key, ja: d.ja, reached, prev: i === 0 ? rows.length : prev, leak, young, hole, skip, nosrc: rows.length > 0 && rows.every((r) => r.states[d.key] === "nosrc"), leakByStage };
  });
  return { n: rows.length, joints, groupOnly: rows.filter((r) => r.groupOnly).length };
}

/** 一番漏れている手（漏れの数が一番多い手・前に着いた数が LOOP_MIN_PREV 以上・元なしの手は入れない・同じ数なら通った割合の低い方） */
export function leakiestJoint(t: LoopTable, minPrev = LOOP_MIN_PREV): JointCount | null {
  const c = t.joints.filter((j) => j.key !== "found" && !j.nosrc && j.prev >= minPrev && j.leak > 0);
  if (!c.length) return null;
  const rate = (j: JointCount) => (j.prev ? j.reached / j.prev : 1);
  return [...c].sort((a, b) => b.leak - a.leak || rate(a) - rate(b))[0];
}

/** 分野ごとの表（分野なしは null の鍵） */
export function loopTablesByArea(rows: ReadonlyArray<ItemJoints>, minAgeDays = LOOP_MIN_AGE_DAYS): Map<AreaKey | null, LoopTable> {
  const by = new Map<AreaKey | null, ItemJoints[]>();
  for (const r of rows) { const a = by.get(r.area) ?? []; a.push(r); by.set(r.area, a); }
  const out = new Map<AreaKey | null, LoopTable>();
  for (const [k, v] of [...by.entries()].sort((a, b) => b[1].length - a[1].length)) out.set(k, loopTableOf(v, minAgeDays));
  return out;
}

const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "-");
// built_off の正本は scripts/work-items.ts（台帳の段の日本語の言い方の違いだけ・2027-01-02 #2252）
/** 台帳の段の日本語（漏れの内訳に出す） */
export const STAGE_JA: Readonly<Record<string, string>> = { todo: "未着手", building: "作り中", testing: "試験中", built_off: "作った・off", waiting_owner: "竹内さん待ち", on: "on", done: "済み" };
const byStageText = (m: Record<string, number>) => Object.entries(m).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${STAGE_JA[k] ?? k} ${v}`).join("・");
/** 着手した行（未着手＝順番待ちを除く）だけの表。漏れの一番が「未着手の山」だけで決まらないように並べて出す */
export function startedRows(rows: ReadonlyArray<ItemJoints>): ItemJoints[] { return rows.filter((r) => r.stage !== "todo"); }

/** 朝の1行（全体）: 一番漏れている手（漏れの段の内訳つき）と、着手した行だけの一番、手ごとの 着いた/前 */
export function loopJointsLine(t: LoopTable, days: number, started?: LoopTable): string {
  const lk = leakiestJoint(t);
  const head = lk
    ? `一番漏れているのは「${lk.ja}」（前の手に着いた ${lk.prev} のうち着いた ${lk.reached}＝${pct(lk.reached, lk.prev)}・漏れ ${lk.leak}（${byStageText(lk.leakByStage)}）・途中 ${lk.young}）`
    : "漏れの順位に入る手が無い（前に着いた数が少ない）";
  const sk = started ? leakiestJoint(started) : null;
  const startedText = started ? (sk ? `・着手した行（${started.n}）だけでは「${sk.ja}」（${sk.prev} のうち ${sk.reached}＝${pct(sk.reached, sk.prev)}・漏れ ${sk.leak}）` : `・着手した行（${started.n}）だけでは漏れの順位に入る手が無い`) : "";
  const chain = t.joints.filter((j) => j.key !== "found").map((j) => j.nosrc ? `${j.ja} 元なし` : `${j.ja} ${j.reached}/${j.prev}${j.hole ? `（記録の穴 ${j.hole}）` : ""}`).join(" → ");
  return `輪のつなぎ目（${days}日・台帳 ${t.n}行・漏れは作って${LOOP_MIN_AGE_DAYS}日を超えた行）: ${head}${startedText}｜${chain}｜試験の印が全部 on の組だけ ${t.groupOnly}行`;
}

/** 分野ごとの1行（表の行） */
export function loopAreaLine(area: AreaKey | null, t: LoopTable): string {
  const lk = leakiestJoint(t, Math.max(3, Math.floor(LOOP_MIN_PREV / 2)));
  const cells = t.joints.filter((j) => j.key !== "found" && !j.nosrc).map((j) => `${j.ja} ${j.reached}/${j.prev}`).join("・");
  return `- ${area ? areaName(area) : "分野なし"} ${t.n}行｜${cells}${lk ? `｜漏れの一番 ${lk.ja}（${lk.leak}）` : ""}`;
}

/** quality_daily の1行の detail（数え方の版つき） */
export function loopJointsDetail(t: LoopTable, byArea: ReadonlyMap<AreaKey | null, LoopTable>, days: number, started?: LoopTable): Record<string, unknown> {
  const lk = leakiestJoint(t);
  const sk = started ? leakiestJoint(started) : null;
  const slim = (x: LoopTable) => Object.fromEntries(x.joints.map((j) => [j.key, { reached: j.reached, prev: j.prev, leak: j.leak, young: j.young, hole: j.hole, skip: j.skip, nosrc: j.nosrc, leakByStage: j.leakByStage }]));
  return {
    version: LOOP_JOINTS_VERSION, days, n: t.n, groupOnly: t.groupOnly, minAgeDays: LOOP_MIN_AGE_DAYS,
    leakiest: lk ? { key: lk.key, ja: lk.ja, leak: lk.leak, prev: lk.prev, reached: lk.reached } : null,
    started: started ? { n: started.n, leakiest: sk ? { key: sk.key, ja: sk.ja, leak: sk.leak, prev: sk.prev, reached: sk.reached } : null } : null,
    joints: slim(t),
    areas: Object.fromEntries([...byArea.entries()].map(([k, v]) => [k ?? "none", { n: v.n, joints: slim(v) }])),
  };
}
