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
// 2027-01-02 18時台 統括役（竹内さん「間違えたところってめっちゃ重要やから、そこの根本的原因を改善して反映した後にももう一回試すっていうところをちゃんとして、で、根本的な部分で分からへんところとかあったら俺に聞く」・KB b3532808・c13ed800）:
//   足した物は3つ。① 反映した後の試し直し（retestOf）: 直しの行が on になった後の晩の「今の形」の答えだけを見る。2晩続けて当たれば直った・外れれば行を開け直す（閉じたまま外れ続けない）。
//   ② 連携の切れ目（link）: 外れの層の印（部品×持つ／届く／使う／反映）を1番ずつの行に持たせ、切れ目ごとに数える。③ 根が分からない番（全部 on でも外れ・切れ目の印も無い）は竹内さんに聞く側へ（coverAsksOf）。

export const COVER_STATES = ["ask", "outside", "no_exam", "text_only", "not_run", "fixed_main", "fixed_off", "flaky", "need_on", "no_fix"] as const;
export type CoverState = (typeof COVER_STATES)[number];
export const COVER_JA: Record<CoverState, string> = {
  ask: "正解が揺れる＝竹内さんに聞く", outside: "試験の対象の外（申込の後・挨拶だけの番）", no_exam: "試験に居ない", text_only: "道は同じ・文の中身だけの外れ＝道の試験では測れない", not_run: "試験にあるがまだ流していない", fixed_main: "今の本番の形で当たる（直っている見込み）",
  fixed_off: "作ってある（全部 on なら当たる）＝on にする1本を見つける", flaky: "当たったり外れたり", need_on: "今の形では外れ・全部 on の答えが足りない", no_fix: "全部 on でも外れ＝直す物がまだ無い",
};
export const COVER_NEXT: Record<CoverState, string> = {
  ask: "選択式の問いにする", outside: "直す物ではない（28日の数に入れるかは竹内さんの決め）", no_exam: "試験の問題にする（竹内さんの実際の一手を正解に）", text_only: "文の試験（台帳 #2301）の問題にする", not_run: "今夜の main の組に入れる", fixed_main: "本番の次の同じ型の番で見届ける",
  fixed_off: "試験のブレインが1本ずつの組の一番先に置く", flaky: "1本ずつの組で揺れを止める物を探す", need_on: "全部 on の組を流す", no_fix: "何を作れば直るかを決めて台帳の行にする",
};
/** 手を打てば直る側（上から動かす順）。ask は聞く・fixed_main は見届けるだけ */
export const COVER_ACT_ORDER: readonly CoverState[] = ["fixed_off", "flaky", "need_on", "not_run", "no_fix", "no_exam", "text_only", "ask", "outside", "fixed_main"];

/** 1晩の升: main＝今の本番の形・on＝作った直しを全部 on。答えが無い晩は null */
export type NightCell = { night: string; main: boolean | null; on: boolean | null; /** main の組を流し始めた時刻（反映した後の晩かを見る） */ at?: string | null };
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

/** 反映した後の試し直しで見る晩の数（2晩続けて当たれば直った） */
export const RETEST_NIGHTS = 2;
export type Retest = { itemId: number; onAt: string; marks: string; verdict: "wait" | "passed" | "again" };
export const RETEST_JA: Record<Retest["verdict"], string> = { wait: "反映した＝試し直し待ち", passed: "反映した後の試し直しで当たった", again: "反映した後もまだ外れる＝開け直す" };
/**
 * 反映した後の試し直し（純関数・1問題）: 直しが本番に入った時刻（onAt）より後に流した晩の「今の形」の答えだけを見る（前の晩の外れで「直っていない」と決めない）。
 *   後の晩が2晩に足りない → 待つ／新しい2晩が両方当たる → 直った／1つでも外れる → まだ直っていない
 */
export function retestOf(itemId: number, onAt: string, cells: readonly NightCell[]): Retest {
  const t = Date.parse(onAt), xs = cells.filter((c) => c.main !== null && Date.parse(c.at ?? `${c.night}T23:59:59Z`) > t).sort((a, b) => a.night.localeCompare(b.night)).slice(-RETEST_NIGHTS).map((c) => c.main as boolean);
  return { itemId, onAt, marks: mark(xs), verdict: xs.length < RETEST_NIGHTS ? "wait" : xs.every(Boolean) ? "passed" : "again" };
}

/** 1番に問題が2つ以上ある時は、先に手を打つ側（COVER_ACT_ORDER の早い方）を採る */
const ahead = (a: CoverState, b: CoverState) => COVER_ACT_ORDER.indexOf(a) - COVER_ACT_ORDER.indexOf(b);

export type MissTurn = { id: number; layer: string; flags?: readonly string[]; /** 連携の切れ目（部品×段の字・例 木×届く・無ければ null） */ link?: string | null; /** 道は同じで文の中身だけの外れ */ textOnly?: boolean; /** 竹内さんに聞いた問いがある（答え待ち） */ asked?: boolean; /** 問題が無い時の訳（結ぶ部品の字） */ why?: string | null; /** 試験の対象の外の訳（申込の門・挨拶だけ）。問題がある番には使わない */ outside?: string | null };
export type CoverItem = { id: number; stage: string; title: string; progress_at: string | null; updated_at?: string | null; root_keys: readonly string[] | null; blocker?: string | null };
export type WorkState = "none" | "waiting" | "stuck" | "moving" | "retest";
export const WORK_JA: Record<WorkState, string> = { none: "直す行が無い", waiting: "竹内さんの答え待ち", stuck: "行はあるが止まっている", moving: "動いている", retest: "反映した＝試し直し待ち" };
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

export type CoverRow = { turn: number; layer: string; link: string | null; problems: string[]; state: CoverState; why: string; main: string; on: string; work: WorkState; items: number[]; workWhy: string; asked: boolean; retest: Retest | null };
/** 全部の外れ（純関数）。onAtOf＝直しの行が本番に入った（on になった）時刻（無ければ null） */
export function coverRowsOf(o: { misses: readonly MissTurn[]; problemsOf: (turn: number) => readonly string[]; cellsOf: (problem: string) => readonly NightCell[]; items: readonly CoverItem[]; nowMs: number; onAtOf?: (itemId: number) => string | null }): CoverRow[] {
  return o.misses.map((m) => {
    const problems = [...o.problemsOf(m.id)], w = workStateOf(m.id, o.items, o.nowMs);
    // 反映した後の試し直し: この番に結んだ行のうち on になった物の一番新しい時刻から（動いている行がまだある番は、その行の仕事が先）
    const shipped = o.items.filter((x) => x.stage === "on" && (x.root_keys ?? []).includes(`turn:${m.id}`)).flatMap((x) => { const at = o.onAtOf?.(x.id) ?? null; return at ? [{ id: x.id, at }] : []; }).sort((a, b) => b.at.localeCompare(a.at))[0] ?? null;
    const rs = shipped && problems.length ? problems.map((p) => retestOf(shipped.id, shipped.at, o.cellsOf(p))) : [], order = ["again", "wait", "passed"] as const, retest = rs.sort((a, b) => order.indexOf(a.verdict) - order.indexOf(b.verdict))[0] ?? null;
    const work: WorkState = w.work === "none" && m.asked ? "waiting" : w.work === "none" && retest?.verdict === "wait" ? "retest" : w.work;
    const base = { turn: m.id, layer: m.layer, link: m.link ?? null, problems, work, items: w.ids, workWhy: work === "retest" || retest?.verdict === "again" ? `#${retest!.itemId} ${RETEST_JA[retest!.verdict]}（${retest!.marks}）` : m.asked && w.work === "none" ? "竹内さんへの問いを出した" : w.why, asked: !!m.asked, retest };
    if (m.layer === "set_aside") return { ...base, state: "ask" as const, why: "正解の揺れの層", main: "—", on: "—" };
    if (!problems.length && m.outside) return { ...base, state: "outside" as const, why: m.outside, main: "—", on: "—" };
    if (!problems.length) return m.textOnly ? { ...base, state: "text_only" as const, why: m.why || "道は同じ", main: "—", on: "—" } : { ...base, state: "no_exam" as const, why: m.why || "この番の問題が無い", main: "—", on: "—" };
    const s = problems.map((p) => examStateOf(o.cellsOf(p))).sort((a, b) => ahead(a.state, b.state))[0];
    // 反映した後の2晩が両方当たった番は、反映する前の晩の外れを引きずらない
    if (retest?.verdict === "passed" && !m.textOnly) return { ...base, ...s, state: "fixed_main" as const, why: `#${retest.itemId} ${RETEST_JA.passed}（${retest.marks}）` };
    // 道の試験に当たっても、文の中身だけの外れは直ったと数えない
    return m.textOnly && s.state === "fixed_main" ? { ...base, ...s, state: "text_only" as const, why: `道は当たる（${s.why}）が、外れは文の中身` } : { ...base, ...s };
  }).sort((a, b) => ahead(a.state, b.state) || a.turn - b.turn);
}
/** 反映した後もまだ外れる番の行（開け直す。1行が2番に結ばれていれば1回だけ） */
export const coverReopenOf = (rows: readonly CoverRow[]): Array<{ itemId: number; turns: number[]; note: string }> => {
  const m = new Map<number, { turns: number[]; marks: string[] }>();
  for (const r of rows) if (r.retest?.verdict === "again") { const x = m.get(r.retest.itemId) ?? { turns: [], marks: [] }; x.turns.push(r.turn); x.marks.push(`${r.turn} ${r.retest.marks}`); m.set(r.retest.itemId, x); }
  return [...m].map(([itemId, x]) => ({ itemId, turns: x.turns, note: `反映した後の試し直しでまだ外れる（番 ${x.marks.join("・")}）＝根がまだ残っている。開け直す` }));
};
/** 根が分からないと言ってよい晩の数（1〜2晩の外れで竹内さんに聞かない） */
export const ASK_MIN_NIGHTS = 3;
/** 竹内さんに聞く番（純関数）: 正解が揺れる番と、根が分からない番（全部 on でも外れ・切れ目の印が無い・層も分からない・3晩以上見た）。もう聞いた番は出さない */
export function coverAsksOf(rows: readonly CoverRow[]): Array<{ turn: number; kind: "gold" | "root"; why: string }> {
  return rows.filter((r) => !r.asked).flatMap((r): Array<{ turn: number; kind: "gold" | "root"; why: string }> => r.state === "ask" ? [{ turn: r.turn, kind: "gold", why: "正解が揺れる（竹内さんの同じ型の番で一手が割れる）" }]
    : r.state === "no_fix" && !r.link && (r.layer === "unknown" || !r.layer) && r.main.length >= ASK_MIN_NIGHTS ? [{ turn: r.turn, kind: "root", why: `根が分からない（今の形 ${r.main}・全部 on ${r.on}・連携の切れ目の印なし）` }] : []);
}

export type CoverSummary = { n: number; byState: Record<CoverState, number>; byWork: Record<WorkState, number>; /** 連携の切れ目ごとの番の数（多い順・印の無い番は「切れ目なし」に入れない） */ byLink: Array<{ link: string; n: number }>; /** 手が止まっている番（直す側なのに、行が無い・止まり） */ idle: number[]; covered: number; line: string };
/**
 * まとめ（純関数）。covered＝動いている番（行が動いている・竹内さんの答え待ち・もう直っている・試験のブレインが自動で試す側）。
 *   auto＝行が無くても今夜の試験のブレインと計画が自動で動かす番（fixed_off・flaky・need_on・not_run）＝人の行を求めない
 */
export function coverSummaryOf(rows: readonly CoverRow[], auto: readonly CoverState[] = ["fixed_off", "flaky", "need_on", "not_run"]): CoverSummary {
  const byState = Object.fromEntries(COVER_STATES.map((s) => [s, rows.filter((r) => r.state === s).length])) as Record<CoverState, number>;
  const byWork = Object.fromEntries((["none", "waiting", "stuck", "moving", "retest"] as const).map((s) => [s, rows.filter((r) => r.work === s).length])) as Record<WorkState, number>;
  const ok = (r: CoverRow) => r.state === "fixed_main" || r.state === "outside" || r.work === "moving" || r.work === "waiting" || r.work === "retest" || auto.includes(r.state);
  const links = new Map<string, number>();
  for (const r of rows) if (r.link) links.set(r.link, (links.get(r.link) ?? 0) + 1);
  const byLink = [...links].map(([link, n]) => ({ link, n })).sort((a, b) => b.n - a.n || (a.link < b.link ? -1 : 1));
  const idle = rows.filter((r) => !ok(r)).map((r) => r.turn);
  const parts = COVER_ACT_ORDER.filter((s) => byState[s]).map((s) => `${COVER_JA[s].split("＝")[0]} ${byState[s]}`);
  return { n: rows.length, byState, byWork, byLink, idle, covered: rows.length - idle.length, line: `竹内さんとの一致の外れ ${rows.length}番: ${parts.join("・") || "なし"}・手が止まっている ${idle.length}番${idle.length ? `（${idle.slice(0, 12).map((t) => `#${t}`).join(" ")}）` : ""}${byLink.length ? `・連携の切れ目 ${byLink.slice(0, 5).map((x) => `${x.link} ${x.n}`).join("／")}` : ""}` };
}

/** 行の無い外れに立てる台帳の行（純関数・1番1行）。題の頭は番ごとに変わらない（同じ番で2本立てない） */
export function coverGapsOf(rows: readonly CoverRow[], ownerOf: (layer: string) => string, buildOf: (turn: number) => string | null = () => null): Array<{ title: string; owner: string; next: string; rootKeys: string[]; turn: number }> {
  return rows.filter((r) => r.work === "none" && r.retest?.verdict !== "again" && (r.state === "no_fix" || r.state === "no_exam" || r.state === "text_only")).map((r) => {
    const b = buildOf(r.turn);
    return { turn: r.turn, title: `外れの番 ${r.turn} を直す（竹内さんとの一致の外れ・${COVER_JA[r.state].split("＝")[0]}）`, owner: ownerOf(r.layer), rootKeys: [`turn:${r.turn}`],
      next: `【線】今の本番の形の試験で2晩続けて当たる（問題 ${r.problems.join("・") || "まだ無い"}）→ 本番の同じ型の番で一致\n今: ${r.why}（${r.main}｜全部 on ${r.on}）${r.link ? `・連携の切れ目 ${r.link}` : ""}\n次: ${b ? `試験のブレインの案: ${b}` : COVER_NEXT[r.state]}` };
  });
}
