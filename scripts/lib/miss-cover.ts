// scripts/lib/miss-cover.ts — 竹内さんとの一致の外れ1番ごとに「今どこで止まっているか」を1つ決める（純関数・LLM 0・DB 0）
//
// 2027-01-02 統括役（台帳 #2233・KB 56470b45・竹内さん 01/02「仕組み足りてないところあったらさ、見つけるようになってるんかな…ちゃんと質をめがけて…なってないんやったらそういう風にしとくな。あかへん」）。
//   見つけた穴: 外れの層（audit-miss-layer）は一番多い型1つにしか持ち主を求めない。残りの外れは、直す行が無くても・作ってあるのに off のままでも・もう直っていても、同じ「外れ」に見えていた。
//   例（01/02 に数えた）: q580 は今の本番で5晩中4晩外れ・全部 on の組では毎晩当たり＝作ってあるのに on にしていない。q672・q803 はどちらの組でも当たった晩が無い＝作る物が無い。
// 理解の書面（CLAUDE.md 8）
//   ① 形: 1番ごとは分かれ道（下の COVER_STATES のどれか1つ）。どの道も「次の手」（聞く・試験に入れる・流す・見届ける・1本を見つける・揺れを止める・作る）に合流する＝行き先の無い外れは作らない。
//   ② 前提: 入口＝外れの層の控え（28日の竹内さん本人の番）・番と問題を結ぶ表（realmiss-table・realmiss-added の watch）・晩ごとの main と全部 on の答え。出口＝試験のブレイン（scripts/lib/exam-pick.ts）の必ず読む物・
//        朝の数（quality_daily miss_layer:cover@takeuchi）・行の無い外れの台帳の行。例外＝正解の揺れる番（直す物でない＝聞く）・片方の組しか答えが無い晩・1番に問題が2つある時（悪い方を採る）。
//   ③ 入れ物: 外れの層の控えは「根がどの層か」の1つの字で、晩ごとの当たり外れの並びを持たない → 晩ごとの升（NightCell）を別に持ち、仕事の側（台帳の行が動いているか）は別の軸にする（混ぜない）。
//   ④ 言い直し:「外れの1番ずつに、もう直っているのか・作ってあって on にするだけか・作る物が無いのか・試験にも居ないのか、を数で決め、止まっている所から動かす」。

export const COVER_STATES = ["ask", "no_exam", "not_run", "fixed_main", "fixed_off", "flaky", "need_on", "no_fix"] as const;
export type CoverState = (typeof COVER_STATES)[number];
export const COVER_JA: Record<CoverState, string> = {
  ask: "正解が揺れる＝竹内さんに聞く", no_exam: "試験に居ない", not_run: "試験にあるがまだ流していない", fixed_main: "今の本番の形で当たる（直っている見込み）",
  fixed_off: "作ってある（全部 on なら当たる）＝on にする1本を見つける", flaky: "当たったり外れたり", need_on: "今の形では外れ・全部 on の答えが足りない", no_fix: "全部 on でも外れ＝直す物がまだ無い",
};
export const COVER_NEXT: Record<CoverState, string> = {
  ask: "選択式の問いにする", no_exam: "試験の問題にする（竹内さんの実際の一手を正解に）", not_run: "今夜の main の組に入れる", fixed_main: "本番の次の同じ型の番で見届ける",
  fixed_off: "試験のブレインが1本ずつの組の一番先に置く", flaky: "1本ずつの組で揺れを止める物を探す", need_on: "全部 on の組を流す", no_fix: "何を作れば直るかを決めて台帳の行にする",
};
/** 手を打てば直る側（上から動かす順）。ask は聞く・fixed_main は見届けるだけ */
export const COVER_ACT_ORDER: readonly CoverState[] = ["fixed_off", "flaky", "need_on", "not_run", "no_fix", "no_exam", "ask", "fixed_main"];

/** 1晩の升: main＝今の本番の形・on＝作った直しを全部 on。答えが無い晩は null */
export type NightCell = { night: string; main: boolean | null; on: boolean | null };
/** 見る晩の数（新しい方から）。古い版の答えで今のコードを決めない */
export const COVER_NIGHTS = 6;
export const COVER_RATE = { good: 0.8, off: 0.67, bad: 0.34 } as const;

const rate = (xs: readonly boolean[]) => (xs.length ? xs.filter(Boolean).length / xs.length : null);
const mark = (xs: readonly boolean[]) => xs.map((x) => (x ? "○" : "✕")).join("") || "—";

/** 試験の側の今の場所（純関数・1問題）。晩の升は古い順でも新しい順でもよい */
export function examStateOf(cells: readonly NightCell[]): { state: CoverState; why: string; main: string; on: string } {
  const cs = [...cells].sort((a, b) => a.night.localeCompare(b.night)).slice(-COVER_NIGHTS);
  const m = cs.flatMap((c) => (c.main === null ? [] : [c.main])), o = cs.flatMap((c) => (c.on === null ? [] : [c.on]));
  const rm = rate(m), ro = rate(o), base = { main: mark(m), on: mark(o) };
  const mk = (state: CoverState, why: string) => ({ state, why, ...base });
  if (rm === null) return ro === null ? mk("not_run", "まだ1晩も答えが無い") : mk("not_run", `今の本番の形の答えが無い（全部 on ${base.on}）`);
  const head = `今の形 ${base.main}・全部 on ${base.on}`;
  // 1晩だけの当たりで「直った」にしない（揺れる番が1割ある）
  if (rm >= COVER_RATE.good && m.length >= 2) return mk("fixed_main", head);
  if (rm > COVER_RATE.bad) return ro !== null && ro >= COVER_RATE.good && o.length >= 3 && ro > rm ? mk("fixed_off", `${head}（全部 on なら揺れない）`) : mk("flaky", head);
  if (ro === null) return mk("need_on", head);
  if (ro >= COVER_RATE.off) return mk("fixed_off", o.length < 2 ? `${head}（全部 on は1晩だけ）` : head);
  if (o.length < 2) return mk("need_on", `${head}（全部 on は1晩だけ＝もう1晩見る）`);
  return ro <= COVER_RATE.bad ? mk("no_fix", head) : mk("flaky", head);
}

/** 1番に問題が2つ以上ある時は、先に手を打つ側（COVER_ACT_ORDER の早い方）を採る */
const ahead = (a: CoverState, b: CoverState) => COVER_ACT_ORDER.indexOf(a) - COVER_ACT_ORDER.indexOf(b);

export type MissTurn = { id: number; layer: string; flags?: readonly string[] };
export type CoverItem = { id: number; stage: string; title: string; progress_at: string | null; updated_at?: string | null; root_keys: readonly string[] | null; blocker?: string | null };
export type WorkState = "none" | "waiting" | "stuck" | "moving";
export const WORK_JA: Record<WorkState, string> = { none: "直す行が無い", waiting: "竹内さんの答え待ち", stuck: "行はあるが止まっている", moving: "動いている" };
/** 動いていると数える日数（進みの時刻から）。行があるだけでは数えない */
export const WORK_STALE_DAYS = 3;
const CLOSED = new Set(["done", "dropped", "on"]);

/** 仕事の側の今の場所（純関数）: turn:<番> の鍵で結んだ行だけを見る。層だけの結び（同じ層の別の直し）は数えない */
export function workStateOf(turn: number, items: readonly CoverItem[], nowMs: number): { work: WorkState; ids: number[]; why: string } {
  const key = `turn:${turn}`, mine = items.filter((x) => (x.root_keys ?? []).includes(key)), live = mine.filter((x) => !CLOSED.has(x.stage));
  if (!live.length) return { work: "none", ids: mine.map((x) => x.id), why: mine.length ? `結んだ行 ${mine.map((x) => `#${x.id}`).join("・")} は閉じた＝まだ外れている` : "この番に結んだ行が無い" };
  const ids = live.map((x) => x.id), fresh = (x: CoverItem) => !!x.progress_at && nowMs - Date.parse(x.progress_at) <= WORK_STALE_DAYS * 86_400_000;
  if (live.some((x) => x.stage === "waiting_owner")) return { work: "waiting", ids, why: "竹内さんの答え待ち" };
  const mv = live.filter((x) => x.stage !== "blocked" && fresh(x));
  return mv.length ? { work: "moving", ids: mv.map((x) => x.id), why: `#${mv[0].id} ${mv[0].stage}` } : { work: "stuck", ids, why: live.map((x) => `#${x.id} ${x.stage}${x.progress_at ? `・進み ${x.progress_at.slice(5, 10)}` : "・進みの記録なし"}`).join("／") };
}

export type CoverRow = { turn: number; layer: string; problems: string[]; state: CoverState; why: string; main: string; on: string; work: WorkState; items: number[]; workWhy: string };
/** 全部の外れ（純関数）。aside＝正解の揺れの層の番 */
export function coverRowsOf(o: { misses: readonly MissTurn[]; problemsOf: (turn: number) => readonly string[]; cellsOf: (problem: string) => readonly NightCell[]; items: readonly CoverItem[]; nowMs: number }): CoverRow[] {
  return o.misses.map((m) => {
    const problems = [...o.problemsOf(m.id)], w = workStateOf(m.id, o.items, o.nowMs);
    const base = { turn: m.id, layer: m.layer, problems, work: w.work, items: w.ids, workWhy: w.why };
    if (m.layer === "set_aside") return { ...base, state: "ask" as const, why: "正解の揺れの層", main: "—", on: "—" };
    if (!problems.length) return { ...base, state: "no_exam" as const, why: "この番の問題が無い", main: "—", on: "—" };
    const s = problems.map((p) => examStateOf(o.cellsOf(p))).sort((a, b) => ahead(a.state, b.state))[0];
    return { ...base, ...s };
  }).sort((a, b) => ahead(a.state, b.state) || a.turn - b.turn);
}

export type CoverSummary = { n: number; byState: Record<CoverState, number>; byWork: Record<WorkState, number>; /** 手が止まっている番（直す側なのに、行が無い・止まり） */ idle: number[]; covered: number; line: string };
/**
 * まとめ（純関数）。covered＝動いている番（行が動いている・竹内さんの答え待ち・もう直っている・試験のブレインが自動で試す側）。
 *   auto＝行が無くても今夜の試験のブレインと計画が自動で動かす番（fixed_off・flaky・need_on・not_run）＝人の行を求めない
 */
export function coverSummaryOf(rows: readonly CoverRow[], auto: readonly CoverState[] = ["fixed_off", "flaky", "need_on", "not_run"]): CoverSummary {
  const byState = Object.fromEntries(COVER_STATES.map((s) => [s, rows.filter((r) => r.state === s).length])) as Record<CoverState, number>;
  const byWork = Object.fromEntries((["none", "waiting", "stuck", "moving"] as const).map((s) => [s, rows.filter((r) => r.work === s).length])) as Record<WorkState, number>;
  const ok = (r: CoverRow) => r.state === "fixed_main" || r.work === "moving" || r.work === "waiting" || auto.includes(r.state);
  const idle = rows.filter((r) => !ok(r)).map((r) => r.turn);
  const parts = COVER_ACT_ORDER.filter((s) => byState[s]).map((s) => `${COVER_JA[s].split("＝")[0]} ${byState[s]}`);
  return { n: rows.length, byState, byWork, idle, covered: rows.length - idle.length, line: `竹内さんとの一致の外れ ${rows.length}番: ${parts.join("・") || "なし"}・手が止まっている ${idle.length}番${idle.length ? `（${idle.slice(0, 12).map((t) => `#${t}`).join(" ")}）` : ""}` };
}

/** 行の無い外れに立てる台帳の行（純関数・1番1行）。題の頭は番ごとに変わらない（同じ番で2本立てない） */
export function coverGapsOf(rows: readonly CoverRow[], ownerOf: (layer: string) => string, buildOf: (turn: number) => string | null = () => null): Array<{ title: string; owner: string; next: string; rootKeys: string[]; turn: number }> {
  return rows.filter((r) => r.work === "none" && (r.state === "no_fix" || r.state === "no_exam")).map((r) => {
    const b = buildOf(r.turn);
    return { turn: r.turn, title: `外れの番 ${r.turn} を直す（竹内さんとの一致の外れ・${COVER_JA[r.state].split("＝")[0]}）`, owner: ownerOf(r.layer), rootKeys: [`turn:${r.turn}`],
      next: `【線】今の本番の形の試験で2晩続けて当たる（問題 ${r.problems.join("・") || "まだ無い"}）→ 本番の同じ型の番で一致\n今: ${r.why}（${r.main}｜全部 on ${r.on}）\n次: ${b ? `試験のブレインの案: ${b}` : COVER_NEXT[r.state]}` };
  });
}
