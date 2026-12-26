// scripts/lib/turn-meters.ts — 近い過去の番の表の1行に、その番の時点のお客様ごとの関係の5つのメーターを付ける（台帳 #878・柱5・純関数・LLM 0・DB 0・本文は返さない）
//
// 2026-12-26 作業員W2（統括役 12/26 00:27「5つのメーター（進み・信頼・温度・打った手と効き・見込み）はバックデータの direction_detail と grasp の中身にする」・
//   竹内さん 12/26「中長期的にどういった方向に向かっているのか…把握する能力…必要な土台」・KB c464b0ad）:
//   メーターの数え方は新しく作らない＝今ある部品をそのまま呼ぶ（作業員L の app/lib/relation-meters.ts の ②信頼・④打った手と効き、
//   作業員W4 の app/lib/relation-meters-more.ts の ①進み・③温度・⑤見込み。ブレインへの1行 relationMoreFromTurn と同じ組み立て）。
//   理解の書面 ① 形: 順に行う手（その番の送信の時刻で切る → 行動台帳をその時点で組み直す → 5つの部品を呼ぶ → 札と数だけにまとめる）。
//      分かれ道は1つ（申込以降の番＝作らない＝null・呼ぶ部品と同じ決まり）。重みは付けない（#878 ③ で結末と照らして決める）。
//   ② 前提: 入口＝その会話の通（時刻順・本文は種類の判定にだけ使う）・AIX の送った行・やること（line_tasks）・地図の駅と分かれ道・相談の台帳の内覧の時刻。
//      未来を使わない: 通・AIX・やることは送信の時刻より前の物だけ。送信の後に送った AIX は「まだ送っていない」・送信の後に済んだやることは「まだ」に戻す。
//      内覧は送信より前に済んだ物だけ（呼ぶ側が相談の台帳から渡す）。例外: 通が無い番（null）・駅の分からない番（①は null）・お客様の束で終わらない番（③の気持ちは無し）。
//   ③ 入れ物: 近い過去の番の表の direction_detail.meters（jsonb・版 turn-meters@2・表の版 turn-backdata@4 で埋め直す）。
//      札と数だけ（お客様の言葉・物件名・気にしている事の引用 worry は入れない）。ブレインには渡さない（渡すのは RELATION_*_LINE と #1765 の近い番の意見の側）。
//   ④ 言い直し: 「ブレインに渡す関係の数と同じ部品で、その番の時点の5つのメーターを表の行に札と数だけで残す。どれが結末に効くかは後で照らす」。
//   版 turn-meters@2（2026-12-26 統括役の決め②）: ④は L の actionEffectOf を直した数え方（台帳 ⑦ の none でもお客様が返していた手はその通で分け直す・
//      正本は relation-meters.actionSendsOf）。@1 の ④の返事なしは台帳の決まりの数（間にスタッフの別の通）だった。試しの turnBurstEffectOf はこの正本に置き換えて消した。
import { AIX_KIND, buildActionLedger, type LedgerAixRow, type LedgerTask } from "../../app/lib/action-ledger";
import { trustMeterOf, actionEffectOf, actionSendsOf, ACTION_KINDS, reactionGroupOf } from "../../app/lib/relation-meters";
import { progressMeterOf, temperatureMeterOf, prospectMeterOf } from "../../app/lib/relation-meters-more";
import { readCustomerMind } from "../../app/lib/customer-reaction-predict";
import { detectFlowSignals, type FlowSignalKind } from "../../app/lib/flow-signals";
import { detectApplyReadiness } from "../../app/lib/apply-readiness";
import { classifyTarget } from "../../app/lib/brain-attention";
import { brainHotDrop, ignoredFollowUpStreak, FOLLOWUP_AIX_TYPES } from "../../app/lib/brain-hot-drop";
import { ROUTE_NODES, ROUTE_BRANCHES, type RouteNodeId, type RouteBranchId } from "../../app/lib/apply-route-map";

export const TURN_METERS_VERSION = "turn-meters@2";

export type MeterMsgIn = { sender: string; text: string | null; atMs: number; isAix?: boolean; lineMessageId?: string | null };
export type TurnMetersInput = {
  /** 竹内さんの送信の時刻（これより前の物だけ使う） */ sendMs: number;
  /** その会話の通（全部でよい・ここで送信より前に切る） */ msgs: ReadonlyArray<MeterMsgIn>;
  aix: ReadonlyArray<LedgerAixRow>;
  tasks: ReadonlyArray<LedgerTask>;
  /** 地図の駅と分かれ道（全部の記録の番・無ければ null） */ node: string | null; branch: string | null;
  /** 申込以降の番（作らない） */ postApply: boolean;
  /** 送信より前に済んだ内覧の時刻（相談の台帳の viewing_held_at・呼ぶ側で切る） */ viewedAt: string | null;
};
export type TurnMeters = {
  v: string;
  /** ①進み: 本線の何駅目・申込まで残り何駅・分かれ道の id */
  progress: { step: number | null; total: number; remaining: number | null; branch: string | null } | null;
  /** ②信頼: 約束（守った・遅れ・期日過ぎ・まだ）・新着の見張りの約束・お客様の催促・返事の速さ（直近10回の中央の分）・深い質問の話題の札 */
  trust: { kept: number; late: number; overdue: number; open: number; watch_kept: number; watch_open: number; chases: number; reply_med_min: number | null; reply_n: number; deep: string[] };
  /** ③温度: 高/中/低・根拠の札・申込の近さ（low/warm/hot）・流れの合図の鍵 */
  temp: { t: string | null; why: string[]; apply: string | null; flow: string[] } | null;
  /** ④打った手と効き: 手の種類（行動台帳の鍵）ごとの数と、手の後の最初の反応（進んだ・止まった・返事なし・その他） */
  acts: Array<{ k: string; n: number; moved: number; stopped: number; silent: number; other: number; reply_med_min: number | null }>;
  /** ⑤見込み: 🌟の段（番の中で確かに分かる 内覧済み だけ）・外す理由（追客3回無視） */
  prospect: { tier: string | null; drop: string | null } | null;
};

const iso = (ms: number) => new Date(ms).toISOString();
const msOf = (v: string | null | undefined): number | null => { if (!v) return null; const m = Date.parse(v); return Number.isFinite(m) ? m : null; };
const has = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);

/** その時点の AIX の行: 作ったのが送信より後は無い・送ったのが送信より後は「まだ送っていない」 */
export function aixAsOf(rows: ReadonlyArray<LedgerAixRow>, sendMs: number): LedgerAixRow[] {
  const out: LedgerAixRow[] = [];
  for (const r of rows) {
    const c = msOf(r.created_at);
    if (c === null || c >= sendMs) continue;
    const s = msOf(r.sent_at ?? null);
    out.push(s !== null && s >= sendMs ? { ...r, sent_at: null } : r);
  }
  return out;
}
/** その時点のやること: 作ったのが送信より後は無い・済んだのが送信より後は pending に戻す */
export function tasksAsOf(rows: ReadonlyArray<LedgerTask>, sendMs: number): LedgerTask[] {
  const out: LedgerTask[] = [];
  for (const t of rows) {
    const c = msOf(t.created_at ?? null);
    if (c === null || c >= sendMs) continue;
    const d = msOf(t.completed_at ?? null);
    out.push(d !== null && d >= sendMs ? { ...t, status: "pending", completed_at: null, result: null } : t);
  }
  return out;
}

/** 送信の時刻で切った通・AIX と、その時点で組み直した行動台帳（turnMetersOf と turnSilentWhyOf で同じ切り方）。
 *  2026-12-26 作業員W2（#745）: 逆算の計画（scripts/lib/turn-backplan.ts）も同じ切り方で読む＝ledgerAsOfSend として出す（動きは同じ） */
export function ledgerAsOfSend(i: TurnMetersInput) { return asOfSend(i); }
function asOfSend(i: TurnMetersInput) {
  if (i.postApply || !Number.isFinite(i.sendMs)) return null;
  const msgs = [...i.msgs].filter((m) => Number.isFinite(m.atMs) && m.atMs < i.sendMs).sort((a, b) => a.atMs - b.atMs);
  if (!msgs.length) return null;
  const aix = aixAsOf(i.aix, i.sendMs);
  const ledger = buildActionLedger({
    messages: msgs.map((m) => ({ sender: m.sender, text: m.text ?? "", createdAt: iso(m.atMs), isAix: !!m.isAix, lineMessageId: m.lineMessageId ?? null })),
    recentAixRows: aix, lineTasks: tasksAsOf(i.tasks, i.sendMs), now: i.sendMs,
  });
  const mm = msgs.map((m) => ({ sender: m.sender, text: m.text, createdAt: iso(m.atMs) }));
  return { aix, ledger, mm, cut: msgs };
}

/** その番の時点の5つのメーター（純関数）。申込以降・送信より前の通が無い番は null */
export function turnMetersOf(i: TurnMetersInput): TurnMeters | null {
  const a0 = asOfSend(i);
  if (!a0) return null;
  const { aix, ledger, mm } = a0;
  // ②信頼・④打った手と効き（作業員L の部品）
  const t = trustMeterOf({ entries: ledger.entries, msgs: mm, nowMs: i.sendMs });
  const fx = actionEffectOf({ entries: ledger.entries, msgs: mm });
  // ③温度（作業員W4 の部品・relationMoreFromTurn と同じ呼び方）
  const mind = (() => { try { return readCustomerMind(mm); } catch { return null; } })();
  const flow = (() => { try { return detectFlowSignals({ messages: mm.map((m) => ({ sender: m.sender, text: m.text, created_at: m.createdAt })) }).kinds; } catch { return [] as FlowSignalKind[]; } })();
  const applyLevel = (() => { try { return detectApplyReadiness(mm, i.sendMs).level; } catch { return null; } })();
  const temp = temperatureMeterOf({ mind, applyLevel, flowKinds: flow });
  // ⑤見込み（番の中で確かに分かる物だけ＝内覧済みと追客3回無視・relationMoreFromTurn と同じ）
  const lastCustomerAt = [...mm].reverse().find((m) => m.sender === "customer")?.createdAt ?? null;
  const viewed = i.viewedAt ? classifyTarget({ status: null, meta: null, lastCustomerAt, lastViewedAt: i.viewedAt, nowMs: i.sendMs }) : null;
  const ignored = ignoredFollowUpStreak(aix.filter((a) => a.aix_type && FOLLOWUP_AIX_TYPES.includes(a.aix_type)).map((a) => a.sent_at ?? null), lastCustomerAt);
  const pr = prospectMeterOf({ target: viewed?.tier === "viewed" ? viewed : null, hotDrop: brainHotDrop({ ignored, nowMs: i.sendMs }) });
  // ①進み（駅が地図に無い番は null）
  const node = i.node && has(ROUTE_NODES, i.node) ? (i.node as RouteNodeId) : null;
  const branch = i.branch && has(ROUTE_BRANCHES, i.branch) ? (i.branch as RouteBranchId) : null;
  const pg = progressMeterOf({ node, branch });
  return {
    v: TURN_METERS_VERSION,
    progress: pg ? { step: pg.step, total: pg.total, remaining: pg.remaining, branch: pg.branch?.id ?? null } : null,
    trust: {
      kept: t.promises.kept, late: t.promises.late, overdue: t.promises.overdue, open: t.promises.open,
      watch_kept: t.watch.kept, watch_open: t.watch.open, chases: t.chases, reply_med_min: t.replyMedianMin, reply_n: t.replyN, deep: [...t.deepTopics],
    },
    temp: temp ? { t: temp.temperature, why: [...temp.why], apply: temp.applyLevel, flow: [...new Set(flow)] } : null,
    acts: fx.map((r) => ({ k: r.kind, n: r.n, moved: r.moved, stopped: r.stopped, silent: r.silent, other: r.other, reply_med_min: r.replyMedianMin })),
    prospect: pr ? { tier: pr.tier, drop: pr.drop?.reason ?? null } : null,
  };
}

/**
 * ④の「返事なし」の訳（#878 の点検・数だけ・メーターには入れない）。作業員L の actionEffectOf と同じ手の選び方（間にお客様の通が無い同じ種類の手は1回）で、
 * 行動台帳 ⑦（app/lib/action-ledger.ts）が返事なし（none）にした手を分ける:
 *   noCustomerYet＝手の後にお客様の通がまだ無い（送信の時点）／staffBetween＝お客様の通の前にスタッフの別の通（手から3分より後）が入った（台帳の決まりで none）／
 *   other＝どちらでもない（台帳の通の読み方の違い）。12/26 04時台の --brier で ④の点が設計と逆向き寄りだった訳を数えるため。
 *   2026-12-26（@2）: 手の選び方は ④ の正本 relation-meters.actionSendsOf。ここで読むのは台帳 ⑦ のそのままの反応（メーターの ④ はこの none のうち
 *   お客様の通がある手をその通で分け直す＝staffBetween と other はメーターでは返事なしにならない）
 */
export const LEDGER_ATTACH_WINDOW_MS = 3 * 60_000; // app/lib/action-ledger.ts の AIX_ATTACH_WINDOW_MS と同じ（export されていない）
export type SilentWhy = { n: number; moved: number; silent: number; noCustomerYet: number; staffBetween: number; other: number };
export function turnSilentWhyOf(i: TurnMetersInput): SilentWhy | null {
  const a0 = asOfSend(i);
  if (!a0) return null;
  const at = (s: string | null | undefined) => (s ? Date.parse(s) : Number.NaN); // relation-meters の ms と同じ（台帳の at は null もある）
  const cust = a0.mm.filter((m) => m.sender === "customer" && Number.isFinite(at(m.createdAt))).map((m) => at(m.createdAt)).sort((x, y) => x - y);
  const staff = a0.mm.filter((m) => m.sender === "staff" && Number.isFinite(at(m.createdAt))).map((m) => at(m.createdAt));
  const out: SilentWhy = { n: 0, moved: 0, silent: 0, noCustomerYet: 0, staffBetween: 0, other: 0 };
  for (const k of ACTION_KINDS) {
    for (const s of actionSendsOf({ entries: a0.ledger.entries, msgs: a0.mm, kind: k.kind })) {
      out.n++;
      const g = reactionGroupOf(s.e.customerReactionAfter);
      if (g === "進んだ") out.moved++;
      if (g !== "返事なし") continue;
      out.silent++;
      const t0 = s.atMs, c = cust.find((x) => x > t0);
      if (c === undefined) out.noCustomerYet++;
      else if (staff.some((st) => st > t0 + LEDGER_ATTACH_WINDOW_MS && st < c)) out.staffBetween++;
      else out.other++;
    }
  }
  return out;
}

// ─── #1801 AIX の続きの通（送ってから 3分より後）が行動台帳の窓 ±3分の外になる所を数える（数だけ・メーターには入れない・台帳の決まりは変えない）───
// 2026-12-26 10時台 作業員W2（台帳 #1801・柱5・統括役の順「今夜 #878 の --apply と audit-backdata-daily の後に #1801」・LLM 0・本文と名前は出さない）:
//   理解の書面 ① 形: 順に行う手（その番の送信の時刻で切る → 台帳を組み直す（turnMetersOf と同じ asOfSend）→ 窓の外の続きの通を見つける →
//      (a)(b)(c) の3つの読みに当てて数える）。分かれ道は無い（3つとも数えるだけ）。
//   ② 前提: 続きの通＝スタッフの通で is_aix（messages.is_aix_generated）なのに、台帳の ② の覆い（AIX の行の line_message_id の一致か、AIX の行の時刻 ±3分）に
//      当たらない通。台帳（app/lib/action-ledger.ts）は LedgerMessage.isAix を読まない＝手打ちの通と同じ扱いになる。送ってからの分は、その通より前で一番近い
//      AIX の行の時刻（sent_at か created_at＝台帳の ② と同じ）から。前に AIX の行が無い続きの通は「前の AIX 無し」。
//      (a) 続きの通が ② の本文の読み（staff_text）で台帳の行になった（種類ごと・前の AIX の行と同じ種類と段＝⑤の重なりの除き ±3分の外＝二重の数）
//      (b) ⑦: AIX の行（aix_log）の反応が none で、後にお客様の通があり、その間の窓の外のスタッフの通が全部 続きの通（続きのせいで none）。一部だけ続きは別に数える
//      (c) ⑧: 送信より前の最後のスタッフの通（文のある・画像だけでない＝台帳の lastStaffMsg と同じ）が窓の外の続きの通（pickLastStaffEntry は ±3分で選ぶ＝AIX の行を取れない）
//   ③ 入れ物: 数だけの型 AixFollowup（鍵はその会話の中の時刻の札＝呼ぶ側が会話の id を付けて重ねない数にする・本文は持たない）。
//   ④ 言い直し: 「AIX の続きの通のせいで、台帳が二重に数える・反応を none にする・最後の行いを取り違える所が、送ってから何分の続きで何件あるか」を全部の番で数える。
const LEDGER_MEDIA_ONLY_RE = /^\s*(?:\[(?:画像|動画|スタンプ|ファイル)\]\s*)+$/; // app/lib/action-ledger.ts の MEDIA_ONLY_RE と同じ（export されていない）
export const AIX_FOLLOWUP_BUCKETS = ["3〜5分", "5〜10分", "10分〜", "前の AIX 無し"] as const;
export type AixFollowupBucket = (typeof AIX_FOLLOWUP_BUCKETS)[number];
export const aixFollowupBucketOf = (offMs: number | null): AixFollowupBucket =>
  offMs === null || !Number.isFinite(offMs) ? "前の AIX 無し" : offMs <= 5 * 60_000 ? "3〜5分" : offMs <= 10 * 60_000 ? "5〜10分" : "10分〜";
export type AixFollowup = {
  /** 窓の外の続きの通（鍵＝その通の時刻） */
  followups: Array<{ key: string; bucket: AixFollowupBucket }>;
  /** (a) 本文の読みで台帳の行になった続きの通（鍵＝通の時刻と種類・double＝前の AIX の行と同じ種類と段） */
  asRows: Array<{ key: string; bucket: AixFollowupBucket; kind: string; double: boolean }>;
  /** (b) 反応が none になった AIX の行で、間の窓の外のスタッフの通が全部 続きの通（鍵＝AIX の行の時刻と種類） */
  noneByFollowup: Array<{ key: string; bucket: AixFollowupBucket }>;
  /** (b) の隣: 間の窓の外のスタッフの通の一部だけが続きの通（鍵＝AIX の行の時刻と種類） */
  noneMixed: string[];
  /** (c) 最後のスタッフの通が窓の外の続きの通（picked＝その時の台帳の最後の行い: 取れない／出所:種類） */
  lastIsFollowup: { bucket: AixFollowupBucket; picked: string } | null;
};
export function turnAixFollowupOf(i: TurnMetersInput): AixFollowup | null {
  const a0 = asOfSend(i);
  if (!a0) return null;
  const W = LEDGER_ATTACH_WINDOW_MS;
  const aixRows = a0.aix.filter((r) => !!r.aix_type);
  const aixT = aixRows.map((r) => ({ t: msOf(r.sent_at ?? r.created_at ?? null), r })).filter((x): x is { t: number; r: LedgerAixRow } => x.t !== null).sort((x, y) => x.t - y.t);
  const aixIds = new Set(aixRows.map((r) => r.line_message_id).filter((x): x is string => !!x));
  const prevAixOf = (t: number) => { let best: { t: number; r: LedgerAixRow } | null = null; for (const a of aixT) { if (a.t <= t) best = a; else break; } return best; };
  const isFollow = (m: MeterMsgIn) => m.sender === "staff" && !!m.isAix && !(m.lineMessageId && aixIds.has(m.lineMessageId)) && !aixT.some((a) => Math.abs(a.t - m.atMs) <= W);
  const offOf = (m: MeterMsgIn) => { const p = prevAixOf(m.atMs); return p ? m.atMs - p.t : null; };
  const out: AixFollowup = { followups: [], asRows: [], noneByFollowup: [], noneMixed: [], lastIsFollowup: null };
  const entries = a0.ledger.entries;
  for (const m of a0.cut) {
    if (!isFollow(m)) continue;
    const key = iso(m.atMs), bucket = aixFollowupBucketOf(offOf(m));
    out.followups.push({ key, bucket });
    // (a) 本文の読み（staff_text）の行は通の時刻を at に持つ（台帳の ② は m.createdAt を入れる・ここの createdAt は iso(atMs)）
    const p = prevAixOf(m.atMs), pk = p ? AIX_KIND[String(p.r.aix_type)] : undefined;
    for (const e of entries) {
      if (e.source !== "staff_text" || e.at !== key) continue;
      out.asRows.push({ key: `${key}|${e.kind}`, bucket, kind: e.kind, double: !!pk && pk.kind === e.kind && pk.status === e.status });
    }
  }
  // (b) ⑦: AIX の行の反応が none・後にお客様の通がある・間の窓の外のスタッフの通（台帳の staffBetween と同じ線）が全部 続きの通
  for (const e of entries) {
    if (e.source !== "aix_log" || e.customerReactionAfter !== "none") continue;
    const t = Date.parse(String(e.at ?? ""));
    if (!Number.isFinite(t)) continue;
    const ci = a0.cut.findIndex((m) => m.sender === "customer" && m.atMs > t);
    if (ci < 0) continue; // お客様の通がまだ無い（続きのせいではない）
    const between = a0.cut.slice(0, ci).filter((m) => m.sender === "staff" && m.atMs > t + W);
    if (!between.length) continue;
    const key = `${iso(t)}|${e.kind}`;
    if (between.every(isFollow)) out.noneByFollowup.push({ key, bucket: aixFollowupBucketOf(between[0].atMs - t) });
    else if (between.some(isFollow)) out.noneMixed.push(key);
  }
  // (c) ⑧: 最後のスタッフの通（文のある・画像だけでない）が窓の外の続きの通
  const last = [...a0.cut].reverse().find((m) => m.sender === "staff" && (m.text ?? "").trim() && !LEDGER_MEDIA_ONLY_RE.test(m.text ?? ""));
  if (last && isFollow(last)) {
    const pe = a0.ledger.facts.lastStaffEntry;
    out.lastIsFollowup = { bucket: aixFollowupBucketOf(offOf(last)), picked: pe ? `${pe.source}:${pe.kind}` : "取れない" };
  }
  return out;
}
/** #1801 の全部の番の数え（純関数）。(a)(b) と続きの通は会話の id を付けて重ねない（同じ会話の後の番にも同じ通が入る）・(c) は番ごと */
export type AixFollowupSummary = {
  turns: number; convs: number;
  followups: { n: number; convs: number; byBucket: Record<AixFollowupBucket, number> };
  asRows: { n: number; double: number; byKind: Record<string, number>; byBucket: Record<AixFollowupBucket, number> };
  noneByFollowup: { n: number; byBucket: Record<AixFollowupBucket, number>; mixed: number };
  lastIsFollowup: { n: number; byBucket: Record<AixFollowupBucket, number>; picked: Record<string, number> };
  /** (a) か (b) が1つでもある番 */
  touchedTurns: number;
};
export function aixFollowupSummaryOf(items: ReadonlyArray<{ conv: string; fu: AixFollowup | null }>): AixFollowupSummary {
  const zero = (): Record<AixFollowupBucket, number> => Object.fromEntries(AIX_FOLLOWUP_BUCKETS.map((b) => [b, 0])) as Record<AixFollowupBucket, number>;
  const fol = new Map<string, AixFollowupBucket>(), rows = new Map<string, { bucket: AixFollowupBucket; kind: string; double: boolean }>(), nb = new Map<string, AixFollowupBucket>(), mixed = new Set<string>();
  const folConvs = new Set<string>(), convs = new Set<string>();
  const last = { n: 0, byBucket: zero(), picked: {} as Record<string, number> };
  let turns = 0, touched = 0;
  for (const { conv, fu } of items) {
    if (!fu) continue;
    turns++; convs.add(conv);
    for (const f of fu.followups) { fol.set(`${conv}|${f.key}`, f.bucket); folConvs.add(conv); }
    for (const r of fu.asRows) rows.set(`${conv}|${r.key}`, { bucket: r.bucket, kind: r.kind, double: r.double });
    for (const r of fu.noneByFollowup) nb.set(`${conv}|${r.key}`, r.bucket);
    for (const k of fu.noneMixed) mixed.add(`${conv}|${k}`);
    if (fu.asRows.length || fu.noneByFollowup.length) touched++;
    if (fu.lastIsFollowup) { last.n++; last.byBucket[fu.lastIsFollowup.bucket]++; last.picked[fu.lastIsFollowup.picked] = (last.picked[fu.lastIsFollowup.picked] ?? 0) + 1; }
  }
  const fb = zero(); for (const b of fol.values()) fb[b]++;
  const rb = zero(), byKind: Record<string, number> = {}; let double = 0;
  for (const r of rows.values()) { rb[r.bucket]++; byKind[r.kind] = (byKind[r.kind] ?? 0) + 1; if (r.double) double++; }
  const nbb = zero(); for (const b of nb.values()) nbb[b]++;
  for (const k of nb.keys()) mixed.delete(k); // 後の番で全部 続きになった AIX の行は「一部だけ」に数えない
  return {
    turns, convs: convs.size,
    followups: { n: fol.size, convs: folConvs.size, byBucket: fb },
    asRows: { n: rows.size, double, byKind, byBucket: rb },
    noneByFollowup: { n: nb.size, byBucket: nbb, mixed: mixed.size },
    lastIsFollowup: last, touchedTurns: touched,
  };
}
/** #1801 の出力の行（数だけ・会話の id も本文も出さない） */
export function aixFollowupLines(s: AixFollowupSummary): string[] {
  const bk = (r: Record<AixFollowupBucket, number>) => AIX_FOLLOWUP_BUCKETS.map((b) => `${b} ${r[b]}`).join("・");
  const tl = (o: Record<string, number>) => Object.entries(o).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join("・") || "-";
  return [
    `#1801 AIX の続きの通（台帳の窓 ±3分の外・その番の時点で組み直した台帳・数だけ）: 番 ${s.turns}（会話 ${s.convs}）・窓の外の続きの通 ${s.followups.n}（会話 ${s.followups.convs}）＝送ってから ${bk(s.followups.byBucket)}`,
    `  (a) 本文の読みで台帳の行になった続きの通 ${s.asRows.n}（前の AIX の行と同じ種類＝二重 ${s.asRows.double}）: 種類 ${tl(s.asRows.byKind)}／送ってから ${bk(s.asRows.byBucket)}`,
    `  (b) 反応が none になった AIX の行（後にお客様の通・間の窓の外のスタッフの通が全部 続き）${s.noneByFollowup.n}＝最初の続きが送ってから ${bk(s.noneByFollowup.byBucket)}／一部だけ続き ${s.noneByFollowup.mixed}`,
    `  (c) 最後のスタッフの通が窓の外の続きの通の番 ${s.lastIsFollowup.n}/${s.turns}＝送ってから ${bk(s.lastIsFollowup.byBucket)}／その時の台帳の最後の行い: ${tl(s.lastIsFollowup.picked)}｜(a) か (b) がある番 ${s.touchedTurns}`,
  ];
}

/** 送信より前に済んだ一番新しい内覧の時刻（相談の台帳の viewing_held_at・無ければ null） */
export function viewedAsOf(deals: ReadonlyArray<{ viewing_held_at?: string | null }> | null | undefined, sendMs: number): string | null {
  let best: number | null = null;
  for (const d of deals ?? []) { const v = msOf(d.viewing_held_at ?? null); if (v !== null && v < sendMs && (best === null || v > best)) best = v; }
  return best === null ? null : iso(best);
}

// ─── 照らす（#878 ③ 重みの下準備・重みは決めない） ─────────────────────────────
// 2026-12-26 作業員W2: 区切りは作業員D の scripts/lib/relation-weight.ts の FEATURES と同じ線（会話の単位でなく番の単位に・その番の時点の数）。
//   前の期間（in）と後の期間（out）に分けて、札ごとの結末の割合と全体との差（ポイント）を出す。両方の期間で差の向きが同じで、
//   どちらも 3ポイント以上・件数が minN 以上の札だけ holds＝true（効くかもしれない合図の候補）。向きが逆は false（その期間だけの偶然）。
const DEEP_JA = ["費用", "審査", "契約", "入居日", "内覧", "申込"] as const;
/** メーター → 照らす札（名前＝区切りの札）。数は決まった線で札にするだけ */
export function meterFactsOf(m: TurnMeters): Record<string, string> {
  const f: Record<string, string> = {};
  const p = m.progress, tr = m.trust;
  if (p && p.remaining !== null) f["①申込まで残り"] = p.remaining <= 1 ? "0〜1駅" : p.remaining <= 3 ? "2〜3駅" : "4駅以上";
  const done = tr.kept + tr.late + tr.overdue;
  f["②約束の遅れ・期日過ぎ"] = done ? (tr.late + tr.overdue ? "有り" : "無し（全部守った）") : "約束なし";
  f["②まだの約束（期日内）"] = tr.open ? "有り" : "無し";
  f["②お客様の催促"] = tr.chases ? "有り" : "無し";
  const r = tr.reply_med_min;
  f["②返事の速さ（中央）"] = r === null ? "不明" : r < 60 ? "1時間未満" : r < 360 ? "1〜6時間" : r < 1440 ? "6〜24時間" : "1日以上";
  f["②深い質問の数"] = tr.deep.length >= 3 ? "3以上" : String(tr.deep.length);
  for (const d of DEEP_JA) f[`②深い質問: ${d}`] = tr.deep.includes(d) ? "聞いた" : "聞いていない";
  f["③温度"] = m.temp?.t ?? "無し";
  f["③申込の近さ"] = m.temp?.apply ?? "無し";
  f["③流れの合図"] = m.temp?.flow.length ? "有り" : "無し";
  const n = m.acts.reduce((s, a) => s + a.n, 0);
  f["④打った手の数"] = n === 0 ? "0" : n <= 2 ? "1〜2" : n <= 5 ? "3〜5" : "6以上";
  if (n) {
    const mv = m.acts.reduce((s, a) => s + a.moved, 0) / n, sl = m.acts.reduce((s, a) => s + a.silent, 0) / n;
    f["④手の後に進んだ割合"] = mv >= 0.67 ? "67%以上" : mv >= 0.34 ? "34〜66%" : "33%以下";
    f["④手の後に返事なしの割合"] = sl === 0 ? "0%" : sl < 0.34 ? "1〜33%" : "34%以上";
  }
  f["⑤内覧済み"] = m.prospect?.tier === "viewed" ? "済み" : "まだ";
  return f;
}
/**
 * 学ばない並び（#878・設計の向き）: 大きいほど「進む（申込・内覧・返事）」と部品の設計が言う向きの点。数の無い番は null。
 * 重みを学ばないので前と後に分けなくてよい（学ぶと少ない会話で覚えすぎる＝12/26 04時台の --brier で駅＋メーターが駅だけより悪かった）
 */
export function meterScoresOf(m: TurnMeters): Record<string, number | null> {
  const tr = m.trust, done = tr.kept + tr.late + tr.overdue, n = m.acts.reduce((s, a) => s + a.n, 0);
  const rem = m.progress ? m.progress.remaining : null;
  const lv = (v: string | null | undefined, xs: readonly string[]) => (v && xs.includes(v) ? xs.indexOf(v) : null);
  return {
    "①申込までの近さ": rem === null ? null : -rem,
    "②約束を守った割合": done ? tr.kept / done : null,
    "②返事の速さ": tr.reply_med_min === null ? null : -tr.reply_med_min,
    "②深い質問の数": tr.deep.length,
    "③温度": lv(m.temp?.t, ["低", "中", "高"]),
    "③申込の近さ": lv(m.temp?.apply, ["low", "warm", "hot"]),
    "④手の後に進んだ割合": n ? m.acts.reduce((s, a) => s + a.moved, 0) / n : null,
    "④手の後に返事が来た割合": n ? 1 - m.acts.reduce((s, a) => s + a.silent, 0) / n : null,
    "⑤内覧済み": m.prospect?.tier === "viewed" ? 1 : 0,
  };
}
export type LiftCell = { fact: string; value: string; inN: number; inRate: number | null; inDiff: number | null; outN: number; outRate: number | null; outDiff: number | null; holds: boolean | null };
const pt = (x: number) => Math.round(x * 1000) / 10;
/** 札ごとの結末の割合（in＝前の期間・out＝後の期間）と全体との差（ポイント）。並びは後の期間の差の大きい順 */
export function meterLiftOf(samples: ReadonlyArray<{ facts: Readonly<Record<string, string>>; y: boolean; late: boolean }>, minN = 20, minPt = 3): { inN: number; inRate: number | null; outN: number; outRate: number | null; cells: LiftCell[] } {
  const ins = samples.filter((s) => !s.late), outs = samples.filter((s) => s.late);
  const rate = (xs: ReadonlyArray<{ y: boolean }>) => (xs.length ? xs.filter((s) => s.y).length / xs.length : null);
  const b0 = rate(ins), b1 = rate(outs);
  const g = new Map<string, { fact: string; value: string; i: number; iy: number; o: number; oy: number }>();
  for (const s of samples) for (const [fact, value] of Object.entries(s.facts)) {
    const k = `${fact}\u0000${value}`;
    const c = g.get(k) ?? { fact, value, i: 0, iy: 0, o: 0, oy: 0 };
    if (s.late) { c.o++; if (s.y) c.oy++; } else { c.i++; if (s.y) c.iy++; }
    g.set(k, c);
  }
  const cells: LiftCell[] = [...g.values()].map((c) => {
    const ir = c.i ? c.iy / c.i : null, or = c.o ? c.oy / c.o : null;
    const id = ir !== null && b0 !== null ? pt(ir - b0) : null, od = or !== null && b1 !== null ? pt(or - b1) : null;
    const holds = id === null || od === null || c.i < minN || c.o < minN ? null : Math.abs(id) >= minPt && Math.abs(od) >= minPt ? Math.sign(id) === Math.sign(od) : null;
    return { fact: c.fact, value: c.value, inN: c.i, inRate: ir === null ? null : pt(ir), inDiff: id, outN: c.o, outRate: or === null ? null : pt(or), outDiff: od, holds };
  });
  cells.sort((a, b) => Math.abs(b.outDiff ?? 0) - Math.abs(a.outDiff ?? 0));
  return { inN: ins.length, inRate: b0 === null ? null : pt(b0), outN: outs.length, outRate: b1 === null ? null : pt(b1), cells };
}
/**
 * 前と後の境目: 指定（fixed）が無ければ、結末が分かる番の時刻の真ん中（前と後がほぼ同じ数になる）。
 * 12/26 04時の数え: 決めた日 11/15 で切ると、結末が分かる番の後の期間が 26〜62番しかなく、どの札も 20番に届かず照らせなかった
 */
export function liftSplitOf(ats: ReadonlyArray<number>, fixed: number | null): number {
  if (fixed !== null && Number.isFinite(fixed)) return fixed;
  const s = ats.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : Number.NaN;
}
