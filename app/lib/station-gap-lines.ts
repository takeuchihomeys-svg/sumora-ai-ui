// app/lib/station-gap-lines.ts — 申込までの地図で「駅の中の状態」を材料に持たない駅に、事実だけの1行を足す（台帳 #739・決まった計算・LLM なし）
// 2026-12-09 作業員D（統括役の頼み・memory/station_material_gap_1209.md）:
//   竹内さんの番の照らし（60日・220番）で地図の次の一手と外れが多い駅・試験で落ちている問題から、効く2駅を選んだ。
//   ① 内覧予定（viewing_scheduled）: 外れ 15/18（日時・待ち合わせが決まった後の了承の番に竹内さんは返信で答える 8）・試験 q335（当日の挨拶の AIX なのに返信）✕。
//      要る状態＝内覧まで何日・待ち合わせの案内を送ったか・今日の挨拶を送ったか。札（aix-state-card の viewing）にはあるが、札は AIX_STATE_CARD が shadow でブレインの入力に入らない。
//   ② 入居時期が先（分:move_in_later）: 外れ 6/6（竹内さんは約束の返信 5）・試験 q482（入居まで約108日の初回＝今から探す約束なのに返信）✕。
//      要る状態＝入居の希望まで何日・約110日（time-map.MOVE_IN_SEARCH_NOW_DAYS・竹内さんの決め 11/28）の線の内か外か。
//   ①は事実だけ（何をするかは書かない）。②は事実に竹内さんの決め（線の内は今から探す）の一句だけ添える。どちらも決め打ちではない（決めるのはブレイン・ROUTE_MOVE_IN_LATER_SPLIT とは別）。
//   スイッチは段の表で読む・既定 off＝1字も変わらない。
import { stagedOn, STAGE_OFF } from "./switch-stage";
import { MOVE_IN_SEARCH_NOW_DAYS } from "./time-map";
import { rentLimitNoManOf } from "./condition-reading";

type Env = Record<string, string | undefined>;
const ENV: Env = typeof process !== "undefined" ? process.env : {};
export const viewingScheduledStateLineOn = (env: Env = ENV) => stagedOn("VIEWING_SCHEDULED_STATE_LINE", env, STAGE_OFF);
export const moveInLaterStateLineOn = (env: Env = ENV) => stagedOn("MOVE_IN_LATER_STATE_LINE", env, STAGE_OFF);
/** 2026-12-09 作業員D（#739 の残り・統括役「昼に手を止めない」）: 分かれ道 新着待ち の状態の1行（段の表で読む・既定 off） */
export const newArrivalWaitStateLineOn = (env: Env = ENV) => stagedOn("NEW_ARRIVAL_WAIT_STATE_LINE", env, STAGE_OFF);

/** 札（aix-state-card の viewing）の形のうち使う物だけ */
export type ViewingFacts = { decided: boolean; daysTo: number | null; meetingSent: boolean; greetingToday: boolean };
type Msg = { sender: string; createdAt: string };

/** ① 内覧予定の駅の状態。日時の分からない時（daysTo が無い）は "" */
export function viewingScheduledStateLine(i: { viewing: ViewingFacts | null | undefined; messages?: ReadonlyArray<Msg>; meetingSentAtMs?: number | null; nowMs: number }): string {
  const v = i.viewing;
  if (!v || v.daysTo === null || !Number.isFinite(v.daysTo) || v.daysTo < 0) return "";
  const when = v.daysTo === 0 ? "今日" : v.daysTo === 1 ? "明日" : `${v.daysTo}日後`;
  const facts = [`内覧は ${when}`, v.meetingSent ? "待ち合わせの案内は送った" : "待ち合わせの案内はまだ送っていない"];
  if (v.daysTo === 0) facts.push(v.greetingToday ? "今日の挨拶は送った" : "今日の挨拶はまだ送っていない");
  if (v.meetingSent && i.meetingSentAtMs != null && Number.isFinite(i.meetingSentAtMs) && i.messages) {
    const n = i.messages.filter((m) => m.sender === "customer" && Date.parse(m.createdAt) > i.meetingSentAtMs! && Date.parse(m.createdAt) <= i.nowMs).length;
    facts.push(n ? `案内の後のお客様の通 ${n}` : "案内の後のお客様の通はまだ無い");
  }
  return `【内覧予定の駅の状態（事実・材料）】${facts.join("・")}。`;
}

/** 入居が先と言える日数の下限（contact-promise.farMoveInFactLine の旧い線 45日と同じ） */
export const MOVE_IN_LATER_MIN_DAYS = 45;
/**
 * ② 入居時期が先の状態。start は contact-promise の Ymd（入居の希望の始まり・JST）。
 *   出す範囲は「約110日の線の内」だけ: 線の外（111日〜）は既に FAR_MOVE_IN_FACT（既定 on）の会社の事実の1行が入るので重ねない。
 *   分かれ道 move_in_later の番は 0日から、ほかの駅の番（初回の条件フォーム等・q482）は 45日から（近い入居は「先」ではない）。読めない・過ぎた時は ""
 */
export function moveInLaterStateLine(i: { start: { y: number; m: number; d: number } | null | undefined; label?: string | null; onBranch: boolean; nowMs: number }): string {
  const y = i.start;
  if (!y || ![y.y, y.m, y.d].every(Number.isFinite)) return "";
  const start = Date.UTC(y.y, y.m - 1, y.d);
  const jst = new Date(i.nowMs + 9 * 3_600_000);
  const today = Date.UTC(jst.getUTCFullYear(), jst.getUTCMonth(), jst.getUTCDate());
  const days = Math.round((start - today) / 86_400_000);
  if (!Number.isFinite(days) || days < 0 || days > MOVE_IN_SEARCH_NOW_DAYS) return "";
  if (!i.onBranch && days < MOVE_IN_LATER_MIN_DAYS) return "";
  const lab = String(i.label ?? "").trim();
  return `【入居時期の状態（事実・材料）】入居の希望${lab ? `（${lab}）` : ""}まで約${days}日＝約${MOVE_IN_SEARCH_NOW_DAYS}日の線の内（竹内さんの決め 11/28・12/07: この線の内は時期の約束にせず今から探す）。`;
}

// ③ 新着待ち（分:new_arrival_wait）: 試験 q521（新着待ちの中で「家賃は前回お伝えしてた7が限界です」→竹内さんは家賃7万円以内に絞ってピックアップの約束）✕。
//   地図の次の一手は「新着が出たら物件オススメで1件」だけで、約束の後にお客様が条件を言い直した事がブレインに届いていない。
//   要る状態＝新着待ちの約束から何日・約束の後に条件の言い直しがあったか（種類と言い方）。事実だけ（何をするかは書かない・決めるのはブレイン）。
//   条件の読みは condition-reading.readConditionStatements（共通の読み）＋「万」の無い家賃の上限（「家賃は…7が限界」）だけ足す。
//   万の無い家賃の上限の読みは condition-reading.rentLimitNoManOf（共通の読みの CONDITION_RENT_NO_MAN と同じ物・12/09 統括役「読みを1か所に」）。
//   この1行では CONDITION_RENT_NO_MAN の段に関わらず使う（スイッチ NEW_ARRIVAL_WAIT_STATE_LINE の中だけ）
type TextMsg = { sender: string; text?: string | null; createdAt?: string | null };
/** 1通の条件の言い直し（種類: 言い方）。無ければ [] */
export function conditionRestatementsOf(text: string | null | undefined, read: (t: string) => ReadonlyArray<{ kind: string; value: string | null; evidence: string }>): string[] {
  const t = String(text ?? "").trim();
  if (!t) return [];
  const out = read(t).map((c) => `${c.kind}: ${(c.value ?? c.evidence).slice(0, 20)}`);
  if (!out.some((x) => x.startsWith("家賃"))) { const r = rentLimitNoManOf(t); if (r) out.push(`家賃: ${r.phrase}`); }
  return out;
}
/** ③ 新着待ちの駅の状態。約束の時刻が読めない時は "" */
export function newArrivalWaitStateLine(i: { watchSince: string | null | undefined; messages: ReadonlyArray<TextMsg>; turnText: string | null | undefined; nowMs: number; read: (t: string) => ReadonlyArray<{ kind: string; value: string | null; evidence: string }> }): string {
  const since = Date.parse(String(i.watchSince ?? ""));
  if (!Number.isFinite(since) || since > i.nowMs) return "";
  const days = Math.floor((i.nowMs - since) / 86_400_000);
  const seen = new Set<string>();
  const texts = [...i.messages.filter((m) => m.sender === "customer" && Date.parse(String(m.createdAt ?? "")) > since).map((m) => m.text), i.turnText];
  for (const t of texts) for (const r of conditionRestatementsOf(t, i.read)) seen.add(r);
  const said = [...seen].slice(0, 4);
  const head = `新着が出次第お送りする約束から${days === 0 ? "今日" : `${days}日`}`;
  const tail = said.length ? `約束の後にお客様が条件を言い直した（${said.join("・")}）` : "約束の後の条件の言い直しは無い";
  return `【新着待ちの駅の状態（事実・材料）】${head}・${tail}。`;
}

/**
 * brain-core から呼ぶ入口（型の推論を brain-core の中で増やさないため、組み立てをここに寄せた・2026-12-09）。
 *   返すのは足す行（key と text）の並び。どちらのスイッチも off なら空。
 */
export async function stationGapLinesFor(i: {
  node: string | null; branch: string | null; postApply: boolean;
  messages: ReadonlyArray<{ sender: string; createdAt: string }>;
  aixRows: ReadonlyArray<{ aix_type?: string | null; sent_at?: string | null; created_at?: string | null }>;
  viewingHistory: unknown; lineTasks: unknown;
  turnText: string | null; conditionMoveIn: string | null; nowMs: number;
  /** 新着待ちの約束の時刻（customer-state の searching.reason が watch_promised の時の since）。無ければ null */
  watchSince?: string | null;
  /** 2026-12-16 作業員W2（#808・TIME_MAP_NEXT_DATE）: 予定表の部品（time-map-record-server.noteTimeMapTurn に渡す物と同じ）。無ければ使わない */
  upcomingViewing?: { ymd: string | null; time: string | null } | null;
  timeline?: { viewings: ReadonlyArray<unknown>; promises: ReadonlyArray<unknown> } | null;
  overdue?: ReadonlyArray<{ kind: string; promisedAt: string; dueAt: string }> | null;
}): Promise<Array<{ key: "viewing_scheduled_state" | "move_in_later_state" | "new_arrival_wait_state" | "time_map_next" | "time_map_next_dup"; text: string }>> {
  const out: Array<{ key: "viewing_scheduled_state" | "move_in_later_state" | "new_arrival_wait_state" | "time_map_next" | "time_map_next_dup"; text: string }> = [];
  if (viewingScheduledStateLineOn() && i.node === "viewing_scheduled" && !i.branch) {
    const { buildAixStateCard } = await import("./aix-state-card");
    const card = buildAixStateCard({ messages: i.messages as never, aixRows: i.aixRows as never, viewingHistory: i.viewingHistory as never, lineTasks: i.lineTasks as never }, i.nowMs);
    const times: number[] = i.aixRows.filter((a) => a.aix_type === "meeting_place").map((a) => Date.parse(String(a.sent_at ?? a.created_at ?? ""))).filter((t) => Number.isFinite(t));
    const meet = times.length ? Math.max(...times) : null;
    const ln = viewingScheduledStateLine({ viewing: card.viewing, messages: i.messages, meetingSentAtMs: meet, nowMs: i.nowMs });
    if (ln) out.push({ key: "viewing_scheduled_state", text: ln });
  }
  if (moveInLaterStateLineOn() && !i.postApply) {
    const { resolveConditionMoveIn } = await import("./contact-promise");
    const nowIso = new Date(i.nowMs).toISOString();
    const mvT = resolveConditionMoveIn(i.turnText, { nowIso, setAtIso: nowIso });
    const mv = mvT.kind === "future" ? mvT : resolveConditionMoveIn(i.conditionMoveIn, { nowIso });
    const ln = mv.kind === "future" ? moveInLaterStateLine({ start: mv.start.ymd, label: mv.start.label, onBranch: i.branch === "move_in_later", nowMs: i.nowMs }) : "";
    if (ln) out.push({ key: "move_in_later_state", text: ln });
  }
  if (newArrivalWaitStateLineOn() && !i.postApply && (i.branch === "new_arrival_wait" || !!i.watchSince)) {
    const { readConditionStatements } = await import("./condition-reading");
    const ln = newArrivalWaitStateLine({ watchSince: i.watchSince ?? null, messages: i.messages as ReadonlyArray<TextMsg>, turnText: i.turnText, nowMs: i.nowMs, read: readConditionStatements });
    if (ln) out.push({ key: "new_arrival_wait_state", text: ln });
  }
  // 2026-12-16 作業員W2（#808・TIME_MAP_NEXT_DATE・段の表・既定 off）: 予定表（入居・内覧・約束・営業日）と今の駅をつなぎ「次の一手を何日までに」の1行（time-map-next.ts）。
  //   入居の読みは予定表と同じ moveInFor（登録の条件＋会話の言い直し）。分かれ道の上・申込以降は出さない
  if (!i.postApply) {
    const { timeMapNextDateOn, timeMapNextLine, nextStepDate, timeMapNextDupOverdue } = await import("./time-map-next");
    if (timeMapNextDateOn()) {
      const { moveInFor } = await import("./move-in-line");
      const { timeMapFromSources } = await import("./time-map-record");
      const nowIso = new Date(i.nowMs).toISOString();
      const txt = i.messages as ReadonlyArray<{ sender: string; createdAt: string; text?: string | null }>;
      const moveIn = moveInFor({ registered: i.conditionMoveIn, customerMsgs: txt.filter((m) => m.sender === "customer").map((m) => ({ text: m.text ?? null, created_at: m.createdAt })), nowIso });
      const { events } = timeMapFromSources({ nowMs: i.nowMs, moveIn, upcomingViewing: i.upcomingViewing ?? null, calendar: i.timeline ? ([...i.timeline.viewings, ...i.timeline.promises] as never) : null, overdue: i.overdue ?? null });
      // 2026-12-16 統括役（重なりの直し）: 期日超えの約束の行（CONDUCTOR_OVERDUE_PROMISES）は on で期日超えの約束を読んだ番にだけ出る（brain-core は on の時だけ overduePromisesUsed を入れる）
      //   ＝その時は日付だけを添え、印は time_map_next_dup（重なった番の数）
      const { conductorOverduePromisesOn } = await import("./conductor-overdue-promises");
      const overdueLineShown = conductorOverduePromisesOn() && (i.overdue?.length ?? 0) > 0;
      const todayYmd = new Date(i.nowMs + 9 * 3_600_000).toISOString().slice(0, 10);
      const ln = timeMapNextLine({ todayYmd, node: i.node, branch: i.branch, events, overdueLineShown });
      if (ln) out.push({ key: timeMapNextDupOverdue(nextStepDate({ todayYmd, node: i.node, branch: i.branch, events }), overdueLineShown) ? "time_map_next_dup" : "time_map_next", text: ln });
    }
  }
  return out;
}
