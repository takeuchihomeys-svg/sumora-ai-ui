// app/lib/time-map-record.ts — 時間の地図（#808・竹内さん 11/27 P0）の部品をつないで「今日から先の予定」を1本に並べ、見張りの番に印として残す形にする（純関数・DB/LLM なし）
// 2026-12-09 作業員C（統括役の頼み）。部品の表と分け目は memory/time_map_808_1209.md。
//
// つなぐ部品（どれも brain-core の中で既に読んでいる物だけ＝DB の読みは増やさない）:
//   入居   … move-in-line.moveInFor（登録の条件 move_in_time を先・会話の言い直しで上書き・作業員L）→ time-map.MoveInInput
//   内覧   … customer-state.upcomingViewing（viewing_history・待ち合わせ場所・お客様の承諾・スタッフの文から）＋ situation-timeline のカレンダーの内覧（時刻のある予定）
//   約束   … promise-drop-watch の期日超えの約束（overduePromisesFor・営業日で数える）＋ situation-timeline のカレンダーの【必ず】（終日の予定）
//   営業日 … time-map.isBusinessDay／nextBusinessDay（土日・祝日・年末年始）
//   並べるのは time-map.buildTimeMap（作業員A の予定表・申込の目安は入居の 30〜14日前を営業日に寄せる）。ここは入力をそろえて重なりを除くだけ。
// こだわりの地図（PREF_MAP_MOVE_IN）と重ならない: pref_map は読まない。入居の日が決まらない時（「冬」「来年」等）は move_in を unknown のまま残し、
//   月の幅で読むのは PREF_MAP_MOVE_IN（pref-map-move-in.ts）の役目。予定表は「日にちで言える物」だけを並べる。
// スイッチ TIME_MAP_RECORD（既定 off・記録だけ）: on の時、見張りの番（line_watch_turns.materials.brain.time_map）に予定の並びを残す。ブレインへの1行（TIME_MAP_LINE）は次の段。
import { stagedOn, STAGE_OFF } from "./switch-stage";
import { buildTimeMap, timeMapLine, isBusinessDay, type MoveInInput, type PromiseDue, type TimeEvent, type ViewingInput } from "./time-map";
import { decideViewingAlign, alignViewings, type AlignMsg, type ViewingAlignKind } from "./time-map-align";

type Env = Record<string, string | undefined>;
export const timeMapRecordOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOn("TIME_MAP_RECORD", env, STAGE_OFF);
/** 2026-12-09 作業員C（#808・統括役「全部前倒し」）: 予定表の1行をブレインの材料に入れる（既定 off・段の表で読む・印 time_map）。
 *   time-map.timeMapLineOn は env だけの読み（純関数の試験用）。本番の配線はこちら（入れ物の段 pct/all が効く） */
export const timeMapLineStagedOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOn("TIME_MAP_LINE", env, STAGE_OFF);
/** 材料に足す文（純関数）: 予定が無ければ ""。前に材料があれば空行で区切る */
export function timeMapMaterialText(events: readonly TimeEvent[], hasPrev: boolean): string {
  const ln = timeMapLine(events);
  return ln ? `${hasPrev ? "\n\n" : ""}${ln}` : "";
}

/** 2026-12-10 作業員C（統括役の決め・TIME_FACTS を pct:50 にした時）: 時間の事実の1行（TIME_FACTS・brain-core）と同じ事を予定表の1行から外す（純関数）。
 *   外すのは2つ: 入居の希望日（日にち1つ＝soft でない move_in。TIME_FACTS は「入居希望日まで あと〇日」を出す・幅の入居は TIME_FACTS に幅が無いので残す）と
 *   管理会社の次の営業日（TIME_FACTS は営業時間外の時に「次に開くのは」を出す）。約束の期限は残す（brain-core の TIME_FACTS は promises を渡していない＝重ならない）。
 *   申込の目安・内覧の日も残す（TIME_FACTS に無い）。factsOn が false なら何も外さない＝今と1字も変わらない */
export function timeMapDropFactsDup(events: readonly TimeEvent[], factsOn: boolean): { events: TimeEvent[]; dropped: number } {
  if (!factsOn) return { events: [...events], dropped: 0 };
  const kept = events.filter((e) => !(e.kind === "mgmt_next_open" || (e.kind === "move_in" && !e.soft)));
  return { events: kept, dropped: events.length - kept.length };
}

/** カレンダーの予定（situation-timeline.CalendarRead の要る所だけ） */
export type CalLite = { kind: "viewing" | "promise" | "hold"; atMs: number; hasTime: boolean; done: boolean; type: string };
/** 期日超えの約束（promise-drop-watch.OverduePromise の要る所だけ） */
export type OverdueLite = { kind: string; promisedAt: string; dueAt: string };
export type TimeMapSources = {
  nowMs: number;
  moveIn: MoveInInput;
  upcomingViewing?: { ymd: string | null; time: string | null } | null;
  calendar?: ReadonlyArray<CalLite> | null;
  overdue?: ReadonlyArray<OverdueLite> | null;
  /** 2026-12-09 作業員L2代目（TIME_MAP_VIEWING_ALIGN・既定 off）: true の時だけ、今の状況とカレンダーの内覧の日の食い違いを会話で決める（time-map-align）。読むのは呼ぶ側 */
  alignViewings?: boolean;
  /** 会話（どちらの日を後で言ったかを見る・古い順でも新しい順でもよい） */
  msgs?: ReadonlyArray<AlignMsg> | null;
};
export type TimeEventSrc = "move_in" | "viewing_state" | "calendar" | "overdue" | "business_day";
export type TimeMapRec = {
  today: string;
  /** 予定の並び（日・種類・言い切らない物か・どこから）。お客様の名前・カレンダーの題は入れない */
  ev: Array<{ d: string; k: TimeEvent["kind"]; soft: boolean; src: TimeEventSrc }>;
  /** 入居の読み（日にちで言えるか・どこから）。月の幅（こだわりの地図）は読まない */
  mi: { kind: MoveInInput["kind"]; src: MoveInInput["source"] | null };
  /** 部品ごとの届いた数（0 の部品＝材料が届いていない候補） */
  n: { viewing_state: number; cal_viewing: number; cal_promise: number; overdue: number };
  /** 今日は管理会社の営業日か */
  open: boolean;
  /** 内覧の日の食い違い（TIME_MAP_VIEWING_ALIGN の時だけ）: conversation／calendar＝新しい方の1つにした・unresolved＝2つとも注 */
  vc?: ViewingAlignKind;
};

const jst = (ms: number) => new Date(ms + 9 * 3_600_000);
const ymdJ = (ms: number) => jst(ms).toISOString().slice(0, 10);
const hmJ = (ms: number) => jst(ms).toISOString().slice(11, 16);

/** 部品から予定表の入力をそろえる（重なりを除く）＋並べる＋見張りの印の形 */
export function timeMapFromSources(s: TimeMapSources): { events: TimeEvent[]; rec: TimeMapRec } {
  const today = ymdJ(s.nowMs);
  // 内覧: 今の状況（customer-state）とカレンダーの時刻のある予定。同じ日は1つ（時刻のある方）
  const vMap = new Map<string, ViewingInput & { src: TimeEventSrc }>();
  const uv = s.upcomingViewing;
  if (uv?.ymd && uv.ymd >= today) vMap.set(uv.ymd, { ymd: uv.ymd, time: uv.time ?? null, src: "viewing_state" });
  const cal = s.calendar ?? [];
  const calViews = cal.filter((c) => c.kind === "viewing" && !c.done && Number.isFinite(c.atMs) && ymdJ(c.atMs) >= today);
  for (const c of calViews) {
    const d = ymdJ(c.atMs), t = c.hasTime ? hmJ(c.atMs) : null;
    const cur = vMap.get(d);
    if (!cur) vMap.set(d, { ymd: d, time: t, src: "calendar" });
    else if (!cur.time && t) vMap.set(d, { ...cur, time: t });
  }
  // 約束: 期日超え（営業日で数えた期日・こちらの文から）＋カレンダーの【必ず】（終日・まだ済んでいない）。同じ日・同じ種類は1つ
  const pr: Array<PromiseDue & { src: TimeEventSrc }> = [];
  const seen = new Set<string>();
  for (const o of s.overdue ?? []) {
    const k = `${o.dueAt.slice(0, 10)}|${o.kind}`; if (seen.has(k)) continue; seen.add(k);
    pr.push({ kind: o.kind, promisedAt: o.promisedAt, dueAt: o.dueAt, overdue: true, src: "overdue" });
  }
  const calProms = cal.filter((c) => c.kind === "promise" && !c.done && Number.isFinite(c.atMs));
  for (const c of calProms) {
    const d = ymdJ(c.atMs), over = d < today;
    const k = `${d}|calendar`; if (seen.has(k)) continue; seen.add(k);
    pr.push({ kind: "calendar", promisedAt: "", dueAt: `${d}T00:00:00+09:00`, overdue: over, src: "calendar" });
  }
  const al = s.alignViewings
    ? decideViewingAlign({ stateYmd: uv?.ymd && uv.ymd >= today ? uv.ymd : null, calYmds: calViews.map((c) => ymdJ(c.atMs)), msgs: s.msgs ?? [] })
    : null;
  const events = buildTimeMap({ todayYmd: today, moveIn: s.moveIn, viewings: alignViewings([...vMap.values()] as Array<ViewingInput & { src: "viewing_state" | "calendar" }>, al), promises: pr });
  const srcOf = (e: TimeEvent): TimeEventSrc => {
    if (e.kind === "move_in" || e.kind === "apply_by") return "move_in";
    if (e.kind === "mgmt_next_open") return "business_day";
    if (e.kind === "viewing") return vMap.get(e.ymd)?.src ?? "calendar";
    return e.label.includes("（calendar") ? "calendar" : "overdue";
  };
  return {
    events,
    rec: {
      today,
      ev: events.slice(0, 8).map((e) => ({ d: e.ymd, k: e.kind, soft: e.soft, src: srcOf(e) })),
      mi: { kind: s.moveIn.kind, src: s.moveIn.source ?? null },
      n: { viewing_state: uv?.ymd && uv.ymd >= today ? 1 : 0, cal_viewing: calViews.length, cal_promise: calProms.length, overdue: (s.overdue ?? []).length },
      open: isBusinessDay(today),
      ...(al ? { vc: al.kind } : {}),
    },
  };
}
