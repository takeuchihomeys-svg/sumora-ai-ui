// scripts/lib/next-work.ts — 手が空いた時の次の仕事と「戻り先に戻ったか」（純関数・LLM 0・DB 0）
//
// 2026-12-29 統括役（台帳 #2063・柱8・竹内さん 12/29 12時台「ちゃんと別の仕事やっていても完了したら優先して仕事していたことに戻れるように仕組と土台ちゃん整えるようにする」
//   KB 303df21a・列 return_to は「たしてよい」ba65b366・1つずつ完了まで 8067c23b・地図が先 12f57af9）:
//   形（理解の書面①）: 優先の仕事 P の途中で割り込み S が来る → S の行に return_to=P を付ける → S が済む・夜待ちになる（手が空く）→ P に合流。
//   出口（②）: 戻り先へ戻る・無ければ柱の並びの上から取る。例外: P が別の人の手で閉じた（並びの次へ）・P が夜の試験待ち（並びの次の todo へ・作り中は1つ）。
//   読む台本は scripts/next-work.ts（持ち主ごとの次）・流れの点検の行 return_to_returned（戻っていない）が同じ判定を使う。

/** S の段がこれなら手が空いた（済んだ・夜待ち・竹内さん待ち） */
export const HANDS_FREE_STAGES: ReadonlySet<string> = new Set(["done", "on", "dropped", "built_off", "testing", "passed", "waiting_owner"]);
/** P の段がこれなら閉じている（戻る先が無い＝柱の並びの次へ） */
export const CLOSED_STAGES: ReadonlySet<string> = new Set(["done", "on", "dropped"]);
/** P の段がこれなら待ち（夜の試験・竹内さん）＝戻っても手が無い。並びの次の todo へ（赤にしない） */
export const WAITING_STAGES: ReadonlySet<string> = new Set(["testing", "waiting_owner", "passed"]);
/** 手が空いてから戻るまでの猶予（時間）。これを超えて P が動いていなければ赤 */
export const RETURN_GRACE_H = 12;

export type WorkRef = { id: number; stage: string; owner: string | null; title: string; progressAt: string | null };
/** return_to の付いた行（S）と戻り先（P・無ければ null＝消えた・読めない） */
export type ReturnRow = WorkRef & { returnTo: number; to: WorkRef | null };
export type ReturnState = "on_side" | "returned" | "due" | "late" | "waiting" | "closed_target";
export type ReturnVerdict = { from: number; to: number; owner: string | null; state: ReturnState; hours: number | null; why: string };

const ms = (s: string | null | undefined) => (s ? Date.parse(s) : NaN);
const short = (t: string) => String(t ?? "").replace(/^【[^】]*】/, "").slice(0, 24);

/** 戻り先ごとの状態（純）。nowMs＝今。graceH 時間を超えて戻っていない物は late（赤） */
export function returnsOf(rows: ReadonlyArray<ReturnRow>, nowMs: number, graceH = RETURN_GRACE_H): ReturnVerdict[] {
  return rows.map((s): ReturnVerdict => {
    const base = { from: s.id, to: s.returnTo, owner: s.owner };
    if (!HANDS_FREE_STAGES.has(s.stage)) return { ...base, state: "on_side", hours: null, why: `#${s.id} は ${s.stage}（まだ割り込みの仕事の途中）` };
    const p = s.to;
    if (!p || CLOSED_STAGES.has(p.stage)) return { ...base, state: "closed_target", hours: null, why: p ? `戻り先 #${p.id} は ${p.stage}（閉じた）＝柱の並びの次へ` : `戻り先 #${s.returnTo} が読めない＝柱の並びの次へ` };
    if (WAITING_STAGES.has(p.stage)) return { ...base, state: "waiting", hours: null, why: `戻り先 #${p.id} は ${p.stage}（待ち）＝結果が来たら先に戻る・それまで柱の並びの次の todo へ` };
    const freedAt = ms(s.progressAt), movedAt = ms(p.progressAt);
    if (Number.isFinite(freedAt) && Number.isFinite(movedAt) && movedAt >= freedAt) return { ...base, state: "returned", hours: null, why: `戻り先 #${p.id} は #${s.id} の後に動いた` };
    const hours = Number.isFinite(freedAt) ? Math.max(0, Math.round(((nowMs - freedAt) / 3_600_000) * 10) / 10) : null;
    const late = hours == null || hours > graceH;
    return { ...base, state: late ? "late" : "due", hours, why: `#${s.id}（${short(s.title)}）が ${s.stage} になってから${hours == null ? "（時刻なし）" : ` ${hours}時間`}、戻り先 #${p.id}（${short(p.title)}・${p.stage}）が動いていない` };
  });
}

export type PillarRef = { id: number; title: string; order: number | null };
export type TodoRef = WorkRef & { parentId: number | null; order: number | null };
/** 持ち主の次の仕事（純）: ①戻る（due・late）②作り中（building）③柱の並び（柱の order→子の order→id）の一番上の todo。作り中が1つでもあれば③は出さない（1人1つ） */
export function nextWorkOf(owner: string, input: { returns: ReadonlyArray<ReturnVerdict>; building: ReadonlyArray<WorkRef>; todos: ReadonlyArray<TodoRef>; pillars: ReadonlyArray<PillarRef> }): { back: ReturnVerdict[]; building: WorkRef[]; next: TodoRef | null; line: string } {
  const back = input.returns.filter((r) => r.owner === owner && (r.state === "due" || r.state === "late"));
  const building = input.building.filter((b) => b.owner === owner && b.stage === "building");
  const pOrder = new Map(input.pillars.map((p) => [p.id, p.order ?? Number.MAX_SAFE_INTEGER] as const));
  const big = Number.MAX_SAFE_INTEGER;
  const todos = input.todos
    .filter((t) => t.owner === owner && t.stage === "todo" && t.parentId != null && pOrder.has(t.parentId))
    .sort((a, b) => (pOrder.get(a.parentId!)! - pOrder.get(b.parentId!)!) || ((a.order ?? big) - (b.order ?? big)) || a.id - b.id);
  const next = back.length || building.length ? null : todos[0] ?? null;
  const line = back.length
    ? `戻る: ${back.map((r) => `#${r.to}（#${r.from} の後・${r.hours ?? "?"}時間）`).join("・")}`
    : building.length
      ? `作り中: ${building.map((b) => `#${b.id}`).join("・")}（1人1つ・済むまで次を取らない）`
      : next ? `次: #${next.id}（${short(next.title)}・柱 #${next.parentId}）` : "次: 柱の並びに自分の todo が無い（統括役に聞く）";
  return { back, building, next, line };
}

/** 柱の頭の行（題が【絶対・柱N】で始まる・段は building のまま）＝作り中の仕事に数えない */
export function isPillarHead(title: string | null | undefined): boolean {
  return /^【絶対・柱\d+】/.test(String(title ?? ""));
}
