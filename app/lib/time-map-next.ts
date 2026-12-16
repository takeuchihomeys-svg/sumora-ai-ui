// app/lib/time-map-next.ts — 時間の地図（#808）と申込までの地図の駅をつなぐ: 「次の一手を、何日までに」（純関数・DB/LLM なし）
//
// 2026-12-16 作業員W2（統括役の頼み・台帳 #808・竹内さん 11/27「地図は特に強化する」の次の土台）。足すより先につなぐ（KB 3041baaa）。
//   棚卸し（今ある部品）:
//     ・予定表 time-map.buildTimeMap（入居・申込の目安・内覧・約束の期日・管理会社の次の営業日）＝日付は並ぶが「次に何をするか」が無い
//     ・逆算 route-backplan.backplanOf（APPLY_ROUTE_BACKPLAN）＝この先の駅・申込／内覧の目安はあるが、入居の読みが登録の条件だけ（resolveConditionMoveIn）で、
//       予定表（move-in-line.moveInFor＝会話の言い直しで上書き）と別の日を読む事がある。約束の期日・内覧の日・営業日を見ない
//     ・約束の期日（overduePromisesFor・カレンダーの【必ず】）・内覧（customer-state.upcomingViewing・カレンダー）・営業日（time-map.isBusinessDay）は予定表にだけ届く
//     ・入居まで約110日の線（MOVE_IN_SEARCH_NOW_DAYS・竹内さんの決め 11/28）は分かれ道 move_in_later と状態の1行が読むだけ
//   切れている所＝「日付の並び」と「駅の次の一手」が別々の行で、ブレインがつなぎ合わせないと「何をいつまでに」が読めない。
//   ここでつなぐ: 予定表の events（同じ入居の読み・同じ営業日）と、今の駅（ar.loc.node）から、次の一手と目安の日を1つだけ選び、逆算の鎖（入居←申込←内覧）を添える。
//   選ぶ順（決まった計算・新しい決めは作らない）:
//     ① 約束した連絡の期日（期限を過ぎていれば今日）＝こちらが言った事が一番先（竹内さんの約束の決まり）
//     ② 内覧予定の駅で内覧の日がある＝内覧の当日
//     ③ 入居の日が分かる: 入居まで110日より先 → 「時期を伝えて待つ・今から探すのは〇日から」（#737）
//        内覧の前の駅 → 内覧の目安（申込の目安の少し前＝入居の37〜30日前・route-backplan と同じ幅）／内覧後・申込準備 → 申込の目安（入居の30〜14日前）
//   目安の日が管理会社の休みの日なら次の営業日に寄せる（管理会社に関わる一手＝約束の確認・申込だけ）。
//   書くのは事実と目安だけ（言い切らない・道を決めるのはブレイン）。スイッチ TIME_MAP_NEXT_DATE（段の表・既定 off＝1字も変わらない）。申込以降・分かれ道の上は出さない。
import { stagedOn, STAGE_OFF } from "./switch-stage";
import { addDays, nextBusinessDay, prevBusinessDay, isBusinessDay, APPLY_LEAD_DAYS, MOVE_IN_SEARCH_NOW_DAYS, type TimeEvent } from "./time-map";

type Env = Record<string, string | undefined>;
export const timeMapNextDateOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOn("TIME_MAP_NEXT_DATE", env, STAGE_OFF);

/** 内覧の前の駅（ここでは次の一手の目安を内覧に置く） */
const BEFORE_VIEWING = new Set(["inquiry", "hearing", "pickup", "proposing", "interested", "estimate", "viewing_arrange"]);
/** 申込の目安を置く駅 */
const APPLY_SIDE = new Set(["viewed", "apply_prep"]);
/** 内覧の目安の幅（申込の目安の少し前・route-backplan.backplanOf の dates と同じ 7日） */
export const VIEWING_BEFORE_APPLY_DAYS = 7;

export type NextDate = { ymd: string; kind: "promise" | "viewing" | "wait_far" | "viewing_window" | "apply_window"; step: string; why: string; mgmt: boolean; /** 約束の番で、その約束が期限を過ぎている（期日超えの約束の行 CONDUCTOR_OVERDUE_PROMISES と同じ約束） */ overdue?: boolean };

const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

/** 次の一手と目安の日（当たらない時 null） */
export function nextStepDate(i: { todayYmd: string; node: string | null; branch?: string | null; events: readonly TimeEvent[] }): NextDate | null {
  if (!i.node || i.branch || i.node === "applying" || i.node === "won") return null;
  const evs = [...i.events].sort((a, b) => a.ymd.localeCompare(b.ymd));
  const promise = evs.find((e) => e.kind === "promise_due");
  if (promise) {
    const over = /期限を過ぎている/.test(promise.label);
    const ymd = promise.ymd < i.todayYmd ? i.todayYmd : promise.ymd;
    return { ymd, kind: "promise", step: "約束した連絡を果たす", why: promise.label.replace(/^約束した連絡（/, "").replace(/）$/, ""), mgmt: true, overdue: over };
  }
  const viewing = evs.find((e) => e.kind === "viewing");
  if (i.node === "viewing_scheduled" && viewing) return { ymd: viewing.ymd, kind: "viewing", step: "内覧の当日（待ち合わせ・ご案内）", why: viewing.label, mgmt: false };
  const move = evs.find((e) => e.kind === "move_in");
  if (!move) return null;
  const lead = daysBetween(i.todayYmd, move.ymd);
  if (lead > MOVE_IN_SEARCH_NOW_DAYS && BEFORE_VIEWING.has(i.node)) {
    return { ymd: addDays(move.ymd, -MOVE_IN_SEARCH_NOW_DAYS), kind: "wait_far", step: "時期をお伝えして待つ（今から探すのは入居の約110日前から）", why: `入居まで${lead}日（竹内さんの決め 11/28・約110日の線の外）`, mgmt: false };
  }
  const applyFrom = nextBusinessDay(addDays(move.ymd, -APPLY_LEAD_DAYS.from));
  const applyTo = prevBusinessDay(addDays(move.ymd, -APPLY_LEAD_DAYS.to));
  if (BEFORE_VIEWING.has(i.node)) {
    const vFrom = addDays(move.ymd, -(APPLY_LEAD_DAYS.from + VIEWING_BEFORE_APPLY_DAYS)), vTo = addDays(move.ymd, -APPLY_LEAD_DAYS.from);
    if (vTo < i.todayYmd) {
      if (applyTo < i.todayYmd) return null;
      return { ymd: i.todayYmd, kind: "apply_window", step: "申込の目安に入っている（内覧の目安は過ぎた）", why: `申込の目安 ${applyFrom}〜${applyTo}`, mgmt: true };
    }
    return { ymd: vFrom < i.todayYmd ? i.todayYmd : vFrom, kind: "viewing_window", step: "内覧（申込の目安の少し前）", why: `内覧の目安 ${vFrom}〜${vTo}・申込の目安 ${applyFrom}〜${applyTo}`, mgmt: false };
  }
  if (APPLY_SIDE.has(i.node) || i.node === "viewing_scheduled") {
    if (applyTo < i.todayYmd) return null;
    return { ymd: applyFrom < i.todayYmd ? i.todayYmd : applyFrom, kind: "apply_window", step: "申込（入居の約1ヶ月前〜審査の2週間前）", why: `申込の目安 ${applyFrom}〜${applyTo}`, mgmt: true };
  }
  return null;
}

/** 材料の1行（当たらない時は ""）。逆算の鎖（入居←申込←内覧）を添える */
export function timeMapNextLine(i: { todayYmd: string; node: string | null; branch?: string | null; events: readonly TimeEvent[]; /** 期日超えの約束の行（CONDUCTOR_OVERDUE_PROMISES）が同じ番に出ている */ overdueLineShown?: boolean }): string {
  const n = nextStepDate(i);
  if (!n) return "";
  let ymd = n.ymd;
  let shift = "";
  if (n.mgmt && !isBusinessDay(ymd)) { const nb = nextBusinessDay(ymd); shift = `（${ymd} は管理会社の休み→${nb}）`; ymd = nb; }
  const d = daysBetween(i.todayYmd, ymd);
  const when = d <= 0 ? "今日" : d === 1 ? "明日" : `${d}日後`;
  // 2026-12-16 統括役: 期日超えの約束は CONDUCTOR_OVERDUE_PROMISES の行が中身（種類・約束した日・期限・何日過ぎ）を書く＝ここは日付だけ添える（同じ約束を2度書かない）
  if (timeMapNextDupOverdue(n, i.overdueLineShown)) return `【次の一手の日付（時間の地図×申込までの地図・決まった計算・目安・決めるのはあなた）】${ymd}（${when}）${shift} 期限を過ぎたこちらの約束を果たす（中身は「期限を過ぎたこちらの約束」の行）`;
  const move = i.events.find((e) => e.kind === "move_in");
  const chain = move && n.kind !== "promise" && n.kind !== "viewing" ? `／逆算: 入居 ${move.ymd} ← 申込 入居の${APPLY_LEAD_DAYS.from}〜${APPLY_LEAD_DAYS.to}日前 ← 内覧 その少し前` : "";
  return `【次の一手の日付（時間の地図×申込までの地図・決まった計算・目安・決めるのはあなた）】${ymd}（${when}）${shift} ${n.step}（${n.why}）${chain}`;
}

/** 2026-12-16 統括役（重なりの直し）: 次の一手が期日超えの約束で、期日超えの約束の行が同じ番に出ている＝日付だけの短い形にする番（印 time_map_next_dup で数える） */
export function timeMapNextDupOverdue(n: NextDate | null, overdueLineShown: boolean | null | undefined): boolean {
  return !!n && n.kind === "promise" && !!n.overdue && !!overdueLineShown;
}
