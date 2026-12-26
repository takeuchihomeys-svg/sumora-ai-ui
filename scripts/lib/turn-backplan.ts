// scripts/lib/turn-backplan.ts — 近い過去の番の表の1行に、その番の時点の「申込から逆算した計画」と、実際に次に変わった駅を付ける（台帳 #745・柱5・純関数・LLM 0・DB 0・本文は返さない）
//
// 2026-12-26 作業員W2（統括役 12/26 08:3x「柱5 の次の頭 #745（申込から逆算した計画の土台・既定 off・ブレインに書かせない＋2手先の当たりの物差し）…
//   L の deal-flow の型・駅の日数・q406/q065/q425 の前例・#878 の direction_detail（申込までの残り・2手先3手先の駅）につなぐ形で」・
//   竹内さん 11/25 夜「地図は次の一手分かるけど2手先やこのままの最善の方法もちゃんと把握できるようになっているのか？実際の営業マンの思考のように逆算してイメージできているのか」・
//   12/26 0時「次の手を読まへんと…中長期的にどういった方向に向かっているのか…把握する能力…必要な土台」・KB c464b0ad）:
//   計画の作り方は新しく作らない＝材料と同じ部品を呼ぶ（作業員A の app/lib/route-backplan.ts の backplanOf・aheadOf・goalNodeOf と、駅の日数の backplanPaceOf）。
//   材料（APPLY_ROUTE_BACKPLAN・既定 off）と同じ「この先（太い道＝作業員L の #728 の申込に届いた型）」を、その番の時点の事実で組み直して表に残す。
//   q406・q065・q425 の前例（ブレインの出力に欄を足すと道がずれた）のとおり、ブレインには書かせない・渡さない（表の向きの欄に札と数だけ）。
//   理解の書面 ① 形: 順に行う手（送信の時刻で切る → 行動台帳をその時点で組み直す（turn-meters と同じ切り方）→ 入居の時期をその時点で読む →
//      材料と同じ backplanOf → 駅の日数で間に合い方 → 札と数だけ）。分かれ道は1つ（申込以降・駅の無い番・分かれ道の番・送信の通の無い番は作らない＝null。
//      材料も brain-core で「駅があり分かれ道でない時だけ」）。別に、その番より後に実際に変わった駅（laterStationsOf）を並べ、2手先の当たり（planHitsOf）を全部の行で数える。
//   ② 前提: 入口＝その会話の通（時刻順・本文は種類の判定にだけ使う）・AIX の送った行・やること・地図の駅と分かれ道・相談の台帳の内覧と申込の時刻・
//      登録の条件の入居の時期（その時点の値＝property_condition_history で切る registeredMoveInAsOf）。未来を使わない（計画の側）: 通・AIX・やることは送信より前の物だけ。
//      主のお部屋（customer-state の focusKey）は番の時点で組み直せない＝「物件が決まる」は表に入れない（計画の道・この先・期日はこれに寄らない）。
//      brain-core の材料との違い（わざと・3つ）: (a) 入居の時期は moveInFor（登録の条件＋会話の言い直し）で読む＝brain-core の逆算は resolveConditionMoveIn（登録の条件だけ）で、
//      move-in-line.ts の分け目（作業員A の逆算は L の読みを入力にする）と食い違っている（連携の穴・柱3 の子の候補として報告）／(b) 内覧の予定は行動台帳だけ
//      （brain-core は customer-state の upcomingViewing も足す＝番の時点で組み直せない）／(c) 内覧済みは行動台帳か相談の台帳の viewing_held_at（送信より前・turn-meters と同じ事実）。
//      お客様の12通は brain-core と同じく新しい方から（brain-core の通は新しい順の slice(0, 12)・ここは古い順の slice(-12)）。
//      実際に変わった駅（later）は「次に起きた事」の列と同じく後の事実（結末の列と同じ扱い・計画の当たりを数えるため）。
//      例外: 最後の番（後の番なし＝later は空・当たりの分母の外）・申込に入った番（申込以降の番か相談の台帳の申込の時刻＝applying で終わり）・入居の日が過ぎている（期限なし）。
//   ③ 入れ物: 近い過去の番の表の direction_detail（jsonb・DDL なし）に plan と later、今まで null だった days_to_move_in と outlook を埋める。
//      表の版 turn-backdata@5（plan の版を src に入れる＝上がったら埋め直す）。direction_detail を読む本番のコードは無い（12/26 04時台に git grep で確かめた）＝本番は1文字も変わらない。
//      当たりの数え方の正本は scripts/lib/backplan-hit.ts の thickHitsOf（毎晩の route:backplan_thick_hit2 と同じ関数）。
//   ④ 言い直し: 「材料と同じ逆算の計画を竹内さんの番ごとにその時点の事実で作り、2手先・3手先の駅と、入居の期限から見た間に合い方（駅の日数で）を表に札と数だけで残す。
//      実際に次に変わった駅も並べて、2手先の当たりを窓でなく全部の記録で数えられるようにする」。
import { backplanOf, backplanPaceOf, goalNodeOf, BACKPLAN_VIEWING_WISH_RE, type BackplanOutlook } from "../../app/lib/route-backplan";
import { MAIN_ROUTE, ROUTE_NODES, SCREENING_WORRY_RE, type RouteNodeId } from "../../app/lib/apply-route-map";
import { moveInFor } from "../../app/lib/move-in-line";
import { routeTypeOf } from "../../app/lib/brain-route-type";
import type { LedgerAixRow, LedgerTask } from "../../app/lib/action-ledger";
import { ledgerAsOfSend, type MeterMsgIn } from "./turn-meters";
import { thickHitsOf, type HitOut, type ThickHits } from "./backplan-hit";

export const TURN_BACKPLAN_VERSION = "turn-backplan@1";

export type TurnBackplan = {
  v: string;
  /** 道（材料と同じ選び方） */ path: "内覧あり" | "内覧なし";
  /** この先（1手先・2手先・3手先・材料と同じ aheadOf の太い道） */ ahead: string[];
  /** ゴール側の駅（見積か申込準備・材料のゴール側の一言の駅） */ goal: string | null;
  /** 申込までに要る物（番の時点で分かる物だけ・主のお部屋は入れない） */ needs: { estimate: string; viewing: string | null; screening: string };
  /** 送った物件の数（その時点の行動台帳） */ sent: number;
  /** 入居まで何日（その時点の読み・分からない／過ぎた＝null）と読みの出所 */ days_to_move_in: number | null; mi_src: "registered" | "conversation" | null;
  /** 申込の幅（番の日から何日後〜何日後・入居の30〜14日前・負は過ぎている） */ apply_in: { from: number; to: number } | null;
  /** 申込準備までの駅の日数の合計（日数の表に無い駅は足さない＝下限）と、表に無い駅の数 */ path_days: number; unknown_legs: number;
  /** 間に合い方の札（route-backplan の BackplanOutlook） */ outlook: BackplanOutlook;
};
/** その番より後に変わった駅（n＝駅・d＝番からの日数・br＝前の変わり目からの間に分かれ道の番があった） */
export type LaterStation = { n: string; d: number; br: 0 | 1 };

const D = 86_400_000;
const r1 = (x: number) => Math.round(x * 10) / 10;
const iso = (ms: number) => new Date(ms).toISOString();
const msOf = (v: string | null | undefined): number | null => { if (!v) return null; const m = Date.parse(v); return Number.isFinite(m) ? m : null; };
const jstYmd = (ms: number) => new Date(ms + 9 * 3_600_000).toISOString().slice(0, 10);
const ymdDiff = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / D);
const MAIN: readonly string[] = MAIN_ROUTE;

// ─── 登録の条件の入居の時期（その時点の値） ─────────────────────────────
export type CondHistoryRow = { changed_field: string; old_value: string | null; new_value: string | null; created_at: string };
/**
 * 登録の条件の入居の時期の、その時刻の値（純関数）。property_customers の今の値と作った時刻、property_condition_history の move_in_time の行から:
 *   作ったのがその時刻より後＝まだ無い（null）／その時刻までの最後の変更の new_value／その時刻より後にしか変更が無い＝最初の変更の old_value（作った時の値）／
 *   変更の行が無い＝今の値（作った時から変わっていない）。setAt はその値になった時刻（moveInFor の registeredAt＝それより後の会話の言い直しが勝つ）
 */
export function registeredMoveInAsOf(i: { current: string | null; createdAt: string | null; history: ReadonlyArray<CondHistoryRow> }, atMs: number): { value: string | null; setAt: string | null } {
  const created = msOf(i.createdAt);
  if (created === null || !Number.isFinite(atMs) || created > atMs) return { value: null, setAt: null };
  // setAt は ISO（…Z）にそろえる＝moveInFor が会話の通の時刻（iso）と文字で比べるため（DB の +00:00 の形と混ぜない）
  const hs = i.history.filter((h) => h.changed_field === "move_in_time" && msOf(h.created_at) !== null).sort((a, b) => (msOf(a.created_at) ?? 0) - (msOf(b.created_at) ?? 0));
  const before = hs.filter((h) => (msOf(h.created_at) ?? 0) <= atMs);
  if (before.length) { const h = before[before.length - 1]; return { value: h.new_value ?? null, setAt: iso(msOf(h.created_at)!) }; }
  if (hs.length) return { value: hs[0].old_value ?? null, setAt: iso(created) };
  return { value: i.current ?? null, setAt: iso(created) };
}

// ─── 入居の時期（その時点の読み・作業員L の moveInFor） ─────────────────────────────
export type MoveInAsOf = { ymd: string | null; days: number | null; src: "registered" | "conversation" | null };
/** その番の時点の入居の時期（moveInFor＝登録の条件を先・その後のお客様の言い直しで上書き）。送信の日（JST）より前の日は過ぎた＝分からないと同じ（3つとも null）。
 *  moveInFor は今日を UTC の日で比べる＝JST の0時〜9時の送信では前日の日が残る→ここで日数が負なら捨てる */
export function moveInAsOfTurn(i: { sendMs: number; msgs: ReadonlyArray<MeterMsgIn>; registered: { value: string | null; setAt: string | null } | null }): MoveInAsOf {
  const none: MoveInAsOf = { ymd: null, days: null, src: null };
  if (!Number.isFinite(i.sendMs)) return none;
  const cust = i.msgs.filter((m) => m.sender === "customer" && Number.isFinite(m.atMs) && m.atMs < i.sendMs).map((m) => ({ text: m.text ?? null, created_at: iso(m.atMs) }));
  const mi = moveInFor({ registered: i.registered?.value ?? null, registeredAt: i.registered?.setAt ?? null, customerMsgs: cust, nowIso: iso(i.sendMs) });
  const ymd = mi.kind === "date" && mi.startYmd ? mi.startYmd : null;
  const days = ymd ? ymdDiff(jstYmd(i.sendMs), ymd) : null;
  if (ymd === null || days === null || !Number.isFinite(days) || days < 0) return none;
  return { ymd, days, src: mi.source ?? null };
}

// ─── 計画（その番の時点） ─────────────────────────────
export type TurnBackplanInput = {
  /** 竹内さんの送信の時刻（これより前の物だけ使う） */ sendMs: number;
  /** その会話の通（全部でよい・ここで送信より前に切る） */ msgs: ReadonlyArray<MeterMsgIn>;
  aix: ReadonlyArray<LedgerAixRow>; tasks: ReadonlyArray<LedgerTask>;
  /** 地図の駅と分かれ道（全部の記録の番） */ node: string | null; branch: string | null;
  /** 申込以降の番（作らない） */ postApply: boolean;
  /** 送信より前に済んだ内覧の時刻（相談の台帳の viewing_held_at・turn-meters.viewedAsOf） */ viewedAt: string | null;
  /** その番の時点の入居の時期（moveInAsOfTurn・呼ぶ側で1回だけ読む） */ moveIn: MoveInAsOf;
};
const needState = (needs: ReadonlyArray<{ label: string; state: string }>, label: string): string | null => needs.find((n) => n.label === label)?.state ?? null;
/** 材料と同じ逆算の計画を、その番の時点の事実で（純関数）。作らない番は null */
export function turnBackplanOf(i: TurnBackplanInput): TurnBackplan | null {
  if (i.postApply || !Number.isFinite(i.sendMs) || i.branch) return null;
  if (!i.node || !Object.prototype.hasOwnProperty.call(ROUTE_NODES, i.node)) return null;
  const node = i.node as RouteNodeId;
  const a0 = ledgerAsOfSend({ sendMs: i.sendMs, msgs: i.msgs, aix: i.aix, tasks: i.tasks, node: i.node, branch: i.branch, postApply: i.postApply, viewedAt: i.viewedAt });
  if (!a0) return null;
  const f = a0.ledger.facts;
  const before = [...i.msgs].filter((m) => Number.isFinite(m.atMs) && m.atMs < i.sendMs).sort((a, b) => a.atMs - b.atMs);
  // brain-core と同じ: お客様の新しい12通で内覧の希望・審査の不安を読み、今のお客様の束（最後のスタッフの通より後）で申込の意思（番の型 apply_intent）を読む
  const cust12 = before.filter((m) => m.sender === "customer").slice(-12).map((m) => String(m.text ?? ""));
  let k = before.length; while (k > 0 && before[k - 1].sender === "customer") k--;
  const burst = before.slice(k).map((m) => String(m.text ?? "")).join("\n");
  const prevStaff = k > 0 ? String(before[k - 1].text ?? "") : "";
  const rt = burst ? routeTypeOf({ customerText: burst, prevStaffText: prevStaff }) : null;
  const plan = backplanOf({
    node, focus: false, propertiesSent: f.propertiesSentCount ?? 0, estimateSent: !!f.estimateSent,
    viewingScheduled: !!f.viewingAppointment, viewingDone: !!f.viewingDone || !!i.viewedAt,
    viewingWish: cust12.some((x) => BACKPLAN_VIEWING_WISH_RE.test(x)), applyIntent: rt === "apply_intent", screeningConcern: cust12.some((x) => SCREENING_WORRY_RE.test(x)),
    moveInYmd: i.moveIn.days !== null ? i.moveIn.ymd : null, todayYmd: jstYmd(i.sendMs),
  });
  if (!plan) return null;
  const pace = backplanPaceOf({ node, path: plan.path, daysToMoveIn: i.moveIn.days });
  return {
    v: TURN_BACKPLAN_VERSION, path: plan.path, ahead: [...plan.ahead], goal: goalNodeOf(node, plan.ahead),
    needs: { estimate: needState(plan.needs, "見積の了承") ?? "まだ", viewing: needState(plan.needs, "内覧"), screening: needState(plan.needs, "審査の不安の解消") ?? "分からない" },
    sent: f.propertiesSentCount ?? 0,
    days_to_move_in: i.moveIn.days, mi_src: i.moveIn.src, apply_in: pace.applyIn, path_days: pace.pathDays, unknown_legs: pace.unknownLegs, outlook: pace.outlook,
  };
}

// ─── 実際に変わった駅（その番より後） ─────────────────────────────
export type LaterTurn = { at: string; station?: string | null; branch?: string | null; scope?: string | null };
/**
 * その番より後に本線の駅が変わった先（1つ目・2つ目・3つ目）。数え方は audit-route-backplan-miss の changes と同じ（本線の番・前の変わり目と違う駅・分かれ道の番は駅に数えない）に、
 *   申込に入った時（申込以降の番か、相談の台帳の申込の時刻 appliedAtMs の早い方）を applying として足して終わる。
 *   照らしの json には申込以降の番が無く、見積・内覧の後の2手先（申込準備）が数えられなかった（申込準備の駅は全部の記録 2,179番で1番だけ）。
 */
export function laterStationsOf(t: LaterTurn, sameConv: ReadonlyArray<LaterTurn>, o: { appliedAtMs?: number | null; max?: number } = {}): LaterStation[] {
  const atMs = msOf(t.at);
  if (atMs === null) return [];
  const max = o.max ?? 3;
  const applied = o.appliedAtMs != null && Number.isFinite(o.appliedAtMs) && o.appliedAtMs > atMs ? o.appliedAtMs : null;
  const after = sameConv.map((u) => ({ u, ms: msOf(u.at) })).filter((x): x is { u: LaterTurn; ms: number } => x.ms !== null && x.ms > atMs).sort((a, b) => a.ms - b.ms);
  const out: LaterStation[] = [];
  let prev: string | null = t.station ?? null, br: 0 | 1 = 0;
  const push = (n: string, ms: number) => { out.push({ n, d: r1((ms - atMs) / D), br }); br = 0; };
  for (const { u, ms } of after) {
    if (out.length >= max) return out;
    if (applied !== null && applied <= ms) { push("applying", applied); return out; }
    if (u.scope === "post_apply") { push("applying", ms); return out; }
    if (u.branch) { br = 1; continue; }
    const n = u.station ?? null;
    if (!n || !MAIN.includes(n) || n === prev) continue;
    push(n, ms); prev = n;
    if (n === "applying") return out;
  }
  if (out.length < max && applied !== null) push("applying", applied);
  return out;
}

// ─── 2手先の当たり（全部の行で） ─────────────────────────────
/** 申込準備と申込は同じ「申込へ」として比べる（計画の この先 は申込準備・実際は申込に入った時に applying） */
export const goalNorm = (n: string): string => (n === "applying" ? "apply_prep" : n);
export type PlanHits = { rows: number; all: ThickHits; byPath: Record<string, ThickHits>; byNode: Record<string, ThickHits> };
/** 表の行（direction_detail の plan と later）から 1手先・2手先の当たり（正本は backplan-hit.thickHitsOf＝毎晩の route:backplan_thick_hit2 と同じ数え方） */
export function planHitsOf(rows: ReadonlyArray<{ direction_detail?: unknown }>): PlanHits {
  const all: HitOut[] = [], byPath = new Map<string, HitOut[]>(), byNode = new Map<string, HitOut[]>();
  const add = (m: Map<string, HitOut[]>, k: string, o: HitOut) => { if (!m.has(k)) m.set(k, []); m.get(k)!.push(o); };
  for (const r of rows) {
    const dd = r.direction_detail && typeof r.direction_detail === "object" ? (r.direction_detail as { node?: unknown; plan?: unknown; later?: unknown }) : null;
    const p = dd?.plan && typeof dd.plan === "object" ? (dd.plan as Partial<TurnBackplan>) : null;
    if (!p || !Array.isArray(p.ahead) || !Array.isArray(dd?.later)) continue;
    const node = typeof dd?.node === "string" ? dd.node : "";
    // 申込準備→申込（applying）は同じ「申込へ」＝並んだ同じ駅は1つにする（2つ目の変わり目に数えない・申込準備の後の申込で2手先が当たったことにしない）
    const changes: string[] = [];
    for (const x of dd!.later as LaterStation[]) { const n = goalNorm(String(x?.n ?? "")); if (n && changes[changes.length - 1] !== n) changes.push(n); }
    const o: HitOut = { node, thick: p.ahead.map((n) => goalNorm(String(n))), changes };
    all.push(o); add(byPath, String(p.path ?? ""), o); add(byNode, node, o);
  }
  const of = (m: Map<string, HitOut[]>) => Object.fromEntries([...m].map(([k, xs]) => [k, thickHitsOf(xs)]));
  return { rows: all.length, all: thickHitsOf(all), byPath: of(byPath), byNode: of(byNode) };
}
