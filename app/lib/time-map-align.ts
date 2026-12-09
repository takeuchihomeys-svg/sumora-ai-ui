// app/lib/time-map-align.ts — 時間の地図（#808）の2つの足し（純関数・DB/LLM なし）
// 2026-12-09 晩 作業員L2代目（統括役「全部前倒し」・作業員C の予定表 memory/exam_schedule_1210_1213.md の2件）
//
// ① 内覧の日の重なりのそろえ（スイッチ TIME_MAP_VIEWING_ALIGN・段階で読む・既定 off）
//   今は 今の状況（customer-state.upcomingViewing）とカレンダーの内覧が「同じ日なら1つ」にまとまるだけで、
//   日が食い違う時（会話は 12/12・カレンダーは 12/13）は2つの内覧が並び、ブレインには「内覧が2回ある」と読める。
//   決め方: 会話の中で、それぞれの日を最後に言った通（お客様・スタッフどちらでも）を比べ、後で言われた方を新しい事実として1つにする。
//     両方とも会話に出てきて、後先がはっきりする時だけ決める。片方しか会話に出ない（カレンダーは電話の後に入れた等）・同じ通に両方出る時は決めない
//     ＝2つとも残し、どちらにも「食い違い（どちらか確かめる）」と付ける（決めるのはブレイン）。
//   当てるのは「今の状況の日が1つ・カレンダーの先の内覧の日が1つで、日が違う」時だけ（内覧が2件ある会話を1つにしない）。
// ② 管理会社の休み・営業時間外をブレインへ（スイッチ TIME_MAP_MGMT_CLOSED_LINE・段階で読む・既定 off）
//   予定表の mgmt_next_open は予定表の1行（TIME_MAP_LINE）にしか出ず、確かめる約束・物件確認の番でブレインが「今日は確かめられない」と読めない。
//   確認の約束・お客様が送ってきた物件の確認の番（check-promise-flow と同じ見分け）で、今日が休み（土日・祝日・年末年始）か
//   営業時間外（9時前・18時以降）の時だけ、事実の1行（今の時刻・今日の営業・次の営業日）と竹内さんの決め（KB 9fd703f4・5fe999f8）を渡す。決めるのはブレイン。
//   夜の線: 竹内さんの決め 10/28（KB 9fd703f4）＝管理会社への確認・交渉は18時以降は翌日／11/04（KB 5fe999f8）＝募集状況の確認は21時より前ならいつでも。
//   営業日の表は time-map.isBusinessDay／nextBusinessDay だけを使う（2か所で持たない）。
import { stagedOn, STAGE_OFF } from "./switch-stage";
import { isBusinessDay, nextBusinessDay, addDays, type ViewingInput } from "./time-map";

type Env = Record<string, string | undefined>;
const envOf = (): Env => (typeof process !== "undefined" ? process.env : {});
export const timeMapViewingAlignOn = (env: Env = envOf()) => stagedOn("TIME_MAP_VIEWING_ALIGN", env, STAGE_OFF);
export const timeMapMgmtClosedLineOn = (env: Env = envOf()) => stagedOn("TIME_MAP_MGMT_CLOSED_LINE", env, STAGE_OFF);

const JST = 9 * 3_600_000;

// ─── ① 内覧の日のそろえ ───
export type AlignMsg = { text?: string | null; created_at: string };
export type ViewingAlignKind = "conversation" | "calendar" | "unresolved";
export type ViewingAlign = { kind: ViewingAlignKind; stateYmd: string; calYmd: string };

/** その日を言っている文か（12/13・12月13日・13日）。「13日間」「13日後」等は数えない */
export function mentionsYmd(text: string | null | undefined, ymd: string): boolean {
  const t = String(text ?? "").normalize("NFKC");
  if (!t) return false;
  const m = Number(ymd.slice(5, 7)), d = Number(ymd.slice(8, 10));
  const md = new RegExp(`(?<!\\d)0?${m}\\s*(?:/|月)\\s*0?${d}(?!\\d)`);
  if (md.test(t)) return true;
  // 日だけ（月が付かない）。前が「月」か数字なら上で見た形・後ろが 間/後/前/程/分 は期間の言い方
  return new RegExp(`(?<![\\d/月])0?${d}日(?![間後前程分])`).test(t);
}

/** 最後にその日を言った通の位置（古い順に並べた msgs の添字・無ければ -1）。同じ時刻の通は並びの順 */
function lastMention(msgs: ReadonlyArray<AlignMsg>, ymd: string): number {
  for (let i = msgs.length - 1; i >= 0; i--) if (mentionsYmd(msgs[i].text, ymd)) return i;
  return -1;
}

/** 食い違いを決める（純関数）。当たらない時 null */
export function decideViewingAlign(a: { stateYmd: string | null | undefined; calYmds: ReadonlyArray<string>; msgs: ReadonlyArray<AlignMsg> }): ViewingAlign | null {
  const s = a.stateYmd ?? null;
  const cal = [...new Set(a.calYmds)];
  if (!s || cal.length !== 1 || cal[0] === s) return null;
  const c = cal[0];
  const ms = [...a.msgs].sort((x, y) => Date.parse(x.created_at) - Date.parse(y.created_at));
  const is = lastMention(ms, s), ic = lastMention(ms, c);
  const kind: ViewingAlignKind = is < 0 || ic < 0 || is === ic ? "unresolved" : is > ic ? "conversation" : "calendar";
  return { kind, stateYmd: s, calYmd: c };
}

/** 予定表に渡す内覧の並びをそろえる。決まった時は新しい方の1つ（時刻はその側の物）、決まらない時は2つとも「食い違い」の注を付ける */
export function alignViewings(
  views: ReadonlyArray<ViewingInput & { src: "viewing_state" | "calendar" }>,
  al: ViewingAlign | null,
): Array<ViewingInput & { src: "viewing_state" | "calendar" }> {
  if (!al) return [...views];
  if (al.kind === "unresolved") {
    const note = `会話の日（${al.stateYmd}）とカレンダーの日（${al.calYmd}）が食い違い・どちらか確かめる`;
    return views.map((v) => (v.ymd === al.stateYmd || v.ymd === al.calYmd ? { ...v, note } : v));
  }
  const keep = al.kind === "conversation" ? al.stateYmd : al.calYmd;
  const drop = al.kind === "conversation" ? al.calYmd : al.stateYmd;
  const note = `会話とカレンダーの日の食い違いは、後で言われた${al.kind === "conversation" ? "会話" : "カレンダー"}の日（${drop} ではない）`;
  return views.filter((v) => v.ymd !== drop).map((v) => (v.ymd === keep ? { ...v, note } : v));
}
/** 印の値（material_marks.time_map_viewing_conflict）: 1=決めて1つにした／2=決められず2つとも注 */
export const viewingAlignMark = (al: ViewingAlign | null): number => (!al ? 0 : al.kind === "unresolved" ? 2 : 1);

// ─── ② 管理会社の休み・営業時間外の1行 ───
export type MgmtState = { today: string; hour: number; open: boolean; afterHours: boolean; next: string };
/** 管理会社の今（純関数）: 今日が営業日か・営業時間外（9時前・18時以降）か・次に確かめられる営業日 */
export function mgmtStateAt(nowMs: number): MgmtState {
  const j = new Date(nowMs + JST);
  const today = j.toISOString().slice(0, 10), hour = j.getUTCHours();
  const open = isBusinessDay(today);
  const afterHours = open && (hour < 9 || hour >= 18);
  const next = !open ? nextBusinessDay(today) : hour >= 18 ? nextBusinessDay(addDays(today, 1)) : today;
  return { today, hour, open, afterHours, next };
}
const WD = ["日", "月", "火", "水", "木", "金", "土"];
const mdw = (ymd: string) => `${Number(ymd.slice(5, 7))}/${Number(ymd.slice(8, 10))}(${WD[new Date(`${ymd}T00:00:00Z`).getUTCDay()]})`;

/** 確認の番か（check-promise-flow の見分けの結果を受け取る）: 場面が当たった・前24時間に物件を送ってきた・確認の約束をして結果をまだ送っていない */
export type CheckFlowLite = { scene: string | null; brought24h: boolean; checkPromised: boolean; resultSent: boolean };
export const isCheckTurn = (f: CheckFlowLite | null | undefined): boolean => !!f && (!!f.scene || f.brought24h || (f.checkPromised && !f.resultSent));

/** 材料の1行（当たらない時 ""）。事実と竹内さんの決めだけ・どう返すかはブレインが決める */
export function mgmtClosedLine(st: MgmtState, flow: CheckFlowLite | null | undefined): string {
  if (!isCheckTurn(flow)) return "";
  if (st.open && !st.afterHours) return "";
  const why = !st.open ? "今日は管理会社の休み（土日・祝日・年末年始）" : `今は管理会社の営業時間外（${st.hour < 9 ? "9時前" : "18時以降"}）`;
  const late = st.hour >= 21 ? "・21時を過ぎている（募集状況の確認も営業時間の一言を付ける時間）" : "";
  return `【管理会社の営業（決まった計算・事実だけ・決めるのはあなた）】今 ${mdw(st.today)} ${st.hour}時・${why}・次に管理会社へ確かめられるのは ${mdw(st.next)}${late}。`
    + `竹内さんの決め: 管理会社への確認・交渉（設備・駐車場・鍵交換の免除 等）は18時以降と休みの日は次の営業日に確かめて「確認出来次第ご連絡」（KB 9fd703f4）／募集状況の確認は管理会社の営業に縛られず21時より前なら「確認出来次第ご連絡」（KB 5fe999f8）`;
}
/** 印の値（material_marks.mgmt_closed_line）: 1=休みの日／2=営業日の営業時間外 */
export const mgmtClosedMark = (st: MgmtState, line: string): number => (!line ? 0 : !st.open ? 1 : 2);

