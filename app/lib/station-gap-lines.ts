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

type Env = Record<string, string | undefined>;
const ENV: Env = typeof process !== "undefined" ? process.env : {};
export const viewingScheduledStateLineOn = (env: Env = ENV) => stagedOn("VIEWING_SCHEDULED_STATE_LINE", env, STAGE_OFF);
export const moveInLaterStateLineOn = (env: Env = ENV) => stagedOn("MOVE_IN_LATER_STATE_LINE", env, STAGE_OFF);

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
}): Promise<Array<{ key: "viewing_scheduled_state" | "move_in_later_state"; text: string }>> {
  const out: Array<{ key: "viewing_scheduled_state" | "move_in_later_state"; text: string }> = [];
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
  return out;
}
