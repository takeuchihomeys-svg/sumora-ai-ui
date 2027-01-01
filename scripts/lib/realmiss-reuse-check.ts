// scripts/lib/realmiss-reuse-check.ts — 本物の外れの表の「使い回し」の関所（純関数・DB/LLM なし・本文は読まない＝時刻・送り手・読みの有無だけ）
//
// 2027-01-02 作業員W1（台帳 #2256 の子・統括役 01/02 03時台・決め #2254「使い回しも切れの一致を見るように直す」・KB f1083025）:
//   realmiss-table.assignExisting は、同じ会話で10分以内の今ある問題を使い回す。その時に ①切れが表の番と合っているか ②資料の読み（sent_image_properties）が
//   写しにあるか を見ていなかった（W2 #2254: 本物の外れの表のずれ3問 q565・q654・q657 は3問とも使い回し＝作る所の関所 buildProblem を通らない道）。
//
// 理解の書面（CLAUDE.md 8）:
//   ①形＝分かれ道（使い回す／使い回さずに新しく作る側へ）。順に行う手ではない。
//   ②前提＝前: 表の番の切れ＝お客様の最後の通（customer_last_at・無ければ customer_turn_at）、正解＝番の返事のまとまりの最初の送信（staff_aix・staff_texts の burst の印）。
//     今ある問題の切れ＝その spec の at（作った人が決めた通・buildProblem は at までの通で場面を作る）、正解の時刻＝写しの at＋staffDelayMin（at の後の最初のこちらの通）。
//     例外: 送信の時刻が無い古い行（お客様の通だけ見る）・写しが無い問題（表の番の送信だけで見る）・資料の表を読めなかった（資料の読みは見ない＝通す）。
//   ③入れ物＝訳の字（切れ: W2 の TIME_SHIFT_JA の種類＋「切れが正解の送信より後」／資料: 1つ）＋数。
//   ④統括役の言葉「切れの一致は exam-time-shift の判定を使う・資料の読みは pickSipRowsAsOfDesc と同じ決まりで、本番にあったのに写しに無い問題は使い回さない・
//     合わない時は使い回さずに新しく作る側へ回し、訳を数えて出す」。
//
// 自分の問題（この作りが同じ見張りの番から作った物）は断らずに数えるだけ（reuseVerdictOf の own）:
//   作り直しても同じ切れ（atOf）・同じ写し（資料の読みは EXAM_LEDGER_SIP 既定 off で入らない）になり、id が変わるだけで次の回もまた断る（止まらない作り直し）。
//   自分の問題の切れのずれは作る所の関所（EXAM_TIME_SHIFT_DROP・W2）、資料の読みは埋める口（scripts/exam-sip-fill.ts・W1）の側で直す。
// 戻す: REALMISS_REUSE_CHECK=off（今までと同じ＝何も見ずに使い回す）
import { inBurst, staffPressesOf, staffTextsOf, watchIdOfSpec, type RealmissRow } from "./realmiss-table";
import { TIME_SHIFT_JA, timeShiftOf, type ShiftMsg, type TimeShiftKind } from "./exam-time-shift";
import { pickSipRowsAsOfDesc, SIP_ASOF_EXCLUDE_DEFAULT } from "./exam-ledger-sip";

export const REUSE_CHECK_VERSION = 1;
export function reuseCheckOn(env: Record<string, string | undefined> = process.env): boolean {
  return String(env.REALMISS_REUSE_CHECK ?? "").trim().toLowerCase() !== "off";
}
/** 写しに入れる資料の読みの行数（brain-exam-add の LEDGER_TABLES.sent_image_properties.limit と同じ・試験が字で確かめる） */
export const REUSE_SIP_LIMIT = 40;
/** 本番の資料の表を読む行数（ledgerSnapshot と同じく上限の10倍） */
export const REUSE_SIP_READ = REUSE_SIP_LIMIT * 10;
/** 切れの時刻の許し（spec の at と見張りの行の時刻の書き方の違い） */
export const REUSE_AT_TOL_MS = 1000;
/** 写しの正解の時刻の許し（staffDelayMin は分に丸めた値・押した時刻と送った通の時刻の差） */
export const REUSE_GOLD_TOL_MS = 90_000;

const ms = (v: unknown): number => (typeof v === "number" ? v : typeof v === "string" && v ? Date.parse(v) : NaN);
const iso = (n: number) => new Date(n).toISOString();

export type ReuseRowLite = Pick<RealmissRow, "customer_turn_at" | "customer_last_at" | "verdict_detail" | "staff_aix" | "staff_texts">;

/** 表の番の正解の時刻＝返事のまとまりの最初の送信（押した AIX・手打ちのうち時刻のある物。無ければ null） */
export function rowGoldAtOf(r: ReuseRowLite): string | null {
  const xs = [...staffPressesOf(r), ...staffTextsOf(r)].filter((x) => inBurst(x) && x.atMs !== null).map((x) => x.atMs as number);
  return xs.length ? iso(Math.min(...xs)) : null;
}
/** 表の番から分かる通（お客様の最初と最後の通・スタッフの送信。送り手と時刻だけ） */
export function rowShiftMsgsOf(r: ReuseRowLite): ShiftMsg[] {
  const out: ShiftMsg[] = [];
  for (const a of [r.customer_turn_at, r.customer_last_at]) { const x = ms(a); if (Number.isFinite(x)) out.push({ sender: "customer", created_at: iso(x) }); }
  for (const x of [...staffPressesOf(r), ...staffTextsOf(r)]) if (x.atMs !== null) out.push({ sender: "staff", created_at: iso(x.atMs) });
  return out;
}
/** 写しの正解の時刻（at＋staffDelayMin 分・無ければ null） */
export function copyGoldAtOf(p: { at?: unknown; staffDelayMin?: unknown } | null | undefined): string | null {
  if (!p) return null;
  const a = ms(p.at), d = p.staffDelayMin;
  if (!Number.isFinite(a) || typeof d !== "number" || !Number.isFinite(d) || d < 0) return null;
  return iso(a + d * 60_000);
}

export type ReuseCutKind = TimeShiftKind | "cut_after_gold" | "bad_at";
export const REUSE_CUT_PREFIX = "切れが合わない";
export const REUSE_CUT_AFTER_GOLD_JA = "切れが正解の送信より後（問題に正解の送信が入っている）";
export type ReuseCutCheck = { ok: boolean; kind: ReuseCutKind; why: string | null };
/**
 * 切れの一致（W2 の timeShiftOf で見る）。今ある問題の切れ（existingAt）から表の番の正解（まとまりの最初の送信）までの間に通があれば合わない。
 *   間の通＝表の番のお客様の通（最初と最後）・スタッフの送信＋写しの正解の時刻（表の正解より前なら、写しの正解は別の送信＝他の人の後）。
 *   送信の時刻が無い古い行は、切れの後にお客様の通が残るかだけ見る（残れば お客様の後・残らなければ 分からない＝通す no_gold）
 */
export function reuseCutCheckOf(o: { existingAt: string; row: ReuseRowLite; copyGoldAt?: string | null; tolMs?: number }): ReuseCutCheck {
  const tol = o.tolMs ?? REUSE_AT_TOL_MS;
  const cut = ms(o.existingAt);
  if (!Number.isFinite(cut)) return { ok: false, kind: "bad_at", why: `${REUSE_CUT_PREFIX}: 切れの時刻が読めない` };
  const msgs = rowShiftMsgsOf(o.row);
  const gold = rowGoldAtOf(o.row);
  if (gold === null) {
    const custLeft = msgs.some((m) => m.sender === "customer" && ms(m.created_at) > cut + tol);
    return custLeft ? { ok: false, kind: "cust_after", why: `${REUSE_CUT_PREFIX}: ${TIME_SHIFT_JA.cust_after}` } : { ok: true, kind: "no_gold", why: null };
  }
  const g = ms(gold);
  if (cut >= g) return { ok: false, kind: "cut_after_gold", why: `${REUSE_CUT_PREFIX}: ${REUSE_CUT_AFTER_GOLD_JA}` };
  const cg = ms(o.copyGoldAt ?? null);
  const extra: ShiftMsg[] = Number.isFinite(cg) && cg > cut + tol && cg < g - REUSE_GOLD_TOL_MS ? [{ sender: "staff", created_at: iso(cg) }] : [];
  const sh = timeShiftOf({ cutAt: iso(Math.min(cut + tol, g)), goldAt: gold, msgs: [...msgs, ...extra] });
  if (sh.kind === "aligned") return { ok: true, kind: "aligned", why: null };
  return { ok: false, kind: sh.kind, why: `${REUSE_CUT_PREFIX}: ${TIME_SHIFT_JA[sh.kind]}` };
}

/** 本番の資料の表の行（中身は読まない＝読みの有無だけ） */
export type SipProdRowLite = { created_at: string; source?: string | null; facts_read_at?: string | null; image_url?: string | null; has_facts: boolean };
export const REUSE_SIP_JA = "資料の読みが写しに無い（本番ではその時点で読めていた）";
export type ReuseSipCheck = { ok: boolean; why: string | null; prodHas: boolean | null; copyHas: boolean };
/** 写しに資料の読みの中身がある行があるか（ledger.sent_image_properties の row.facts） */
export function copyHasSipOf(p: { ledger?: unknown } | null | undefined): boolean {
  const l = p?.ledger;
  if (!l || typeof l !== "object") return false;
  const rows = (l as Record<string, unknown>).sent_image_properties;
  return Array.isArray(rows) && rows.some((x) => { const r = (x as { row?: Record<string, unknown> } | null)?.row; return !!r && r.facts != null; });
}
/**
 * 資料の読み（pickSipRowsAsOfDesc と同じ決まり＝aix_log は入れない・後で埋めた行は正解の時刻以前に読めた時だけ・新しい方から40行・正解より後の読みは中身なし）。
 *   本番のその時点の写しに読みの中身が1行でもあるのに、今ある写しに無ければ使い回さない。prodRows が null＝表を読めなかった（見ない＝通す）
 */
export function reuseSipCheckOf(o: { copy: { ledger?: unknown } | null | undefined; prodRows: ReadonlyArray<SipProdRowLite> | null; at: string; goldAt: string | null }): ReuseSipCheck {
  const copyHas = copyHasSipOf(o.copy);
  if (o.prodRows === null) return { ok: true, why: null, prodHas: null, copyHas };
  const rows = o.prodRows.map((r) => ({ created_at: r.created_at, source: r.source ?? null, facts_read_at: r.facts_read_at ?? null, image_url: r.image_url ?? null, facts: r.has_facts ? true : null }));
  const picked = pickSipRowsAsOfDesc(rows, { at: o.at, goldAt: o.goldAt, limit: REUSE_SIP_LIMIT, exclude: SIP_ASOF_EXCLUDE_DEFAULT, timeCol: "created_at" }).rows;
  const prodHas = picked.some((r) => r.facts != null);
  return prodHas && !copyHas ? { ok: false, why: REUSE_SIP_JA, prodHas, copyHas } : { ok: true, why: null, prodHas, copyHas };
}

/** 使い回すかの決め（自分の問題は断らない＝数えるだけ・他の作りの問題は1つでも合わなければ断る） */
export function reuseVerdictOf(o: { own: boolean; cut: ReuseCutCheck; sip: ReuseSipCheck }): { refuse: string | null; whys: string[] } {
  const whys = [o.cut.why, o.sip.why].filter((x): x is string => !!x);
  return { refuse: !o.own && whys.length ? whys.join("・") : null, whys };
}

/** 使い回しの候補（この作りの同じ見張りの番の問題・同じ会話で10分以内の問題）の id。資料の表を先に読む範囲 */
export function reuseCandidateIdsOf(
  items: ReadonlyArray<{ watchId: number; conv: string; ats: ReadonlyArray<string> }>,
  spec: ReadonlyArray<{ id: string; conv: string; at: string; watch?: unknown; why?: unknown }>,
  isMine: (s: { id: string }) => boolean, windowMs = 10 * 60_000,
): string[] {
  const watches = new Set(items.map((x) => x.watchId));
  const byConv = new Map<string, number[]>();
  for (const it of items) { const a = byConv.get(it.conv) ?? []; for (const x of it.ats) { const v = ms(x); if (Number.isFinite(v)) a.push(v); } byConv.set(it.conv, a); }
  const out: string[] = [];
  for (const s of spec) {
    const w = isMine(s) ? watchIdOfSpec(s) : null;
    if (w !== null && watches.has(w)) { out.push(s.id); continue; }
    const v = ms(s.at), as = byConv.get(s.conv);
    if (as && Number.isFinite(v) && as.some((a) => Math.abs(a - v) <= windowMs)) out.push(s.id);
  }
  return out;
}

/** 1つの候補を見た記録（id と訳の字だけ） */
export type ReuseEvent = { index: number; id: string; own: boolean; whys: string[]; refused: boolean; cutKind: ReuseCutKind; sipProdHas: boolean | null };
export type ReuseTally = {
  seen: number; seenOwn: number; seenOther: number;
  /** 断った候補（他の作り） */ refused: number;
  /** 断った訳ごと（1つの候補に2つの訳があれば両方に数える） */ byWhy: Record<string, number>;
  /** 断った後に別の問題を使い回した番・新しく作る側へ回った番 */ reassigned: number; toBuild: number;
  /** 新しく作る側へ回った番の、断った問題の id（訳つき） */ toBuildIds: Array<{ id: string; why: string }>;
  /** 自分の問題で合わない（数えるだけ） */ ownMismatch: number; ownByWhy: Record<string, number>;
  /** 送信の時刻が無く切れを見きれない・資料の表を読めなかった */ noGold: number; sipUnread: number;
};
/** 記録と当ての結果から数える（番ごと＝index ごと） */
export function tallyReuse(events: ReadonlyArray<ReuseEvent>, asg: ReadonlyArray<{ id: string } | null>): ReuseTally {
  const t: ReuseTally = { seen: events.length, seenOwn: 0, seenOther: 0, refused: 0, byWhy: {}, reassigned: 0, toBuild: 0, toBuildIds: [], ownMismatch: 0, ownByWhy: {}, noGold: 0, sipUnread: 0 };
  const refusedAt = new Map<number, ReuseEvent[]>();
  for (const e of events) {
    if (e.own) t.seenOwn++; else t.seenOther++;
    if (e.cutKind === "no_gold") t.noGold++;
    if (e.sipProdHas === null) t.sipUnread++;
    if (e.own && e.whys.length) { t.ownMismatch++; for (const w of e.whys) t.ownByWhy[w] = (t.ownByWhy[w] ?? 0) + 1; }
    if (e.refused) { t.refused++; for (const w of e.whys) t.byWhy[w] = (t.byWhy[w] ?? 0) + 1; refusedAt.set(e.index, [...(refusedAt.get(e.index) ?? []), e]); }
  }
  for (const [i, es] of [...refusedAt].sort((a, b) => a[0] - b[0])) {
    if (asg[i]) t.reassigned++;
    else { t.toBuild++; for (const e of es) t.toBuildIds.push({ id: e.id, why: e.whys.join("・") }); }
  }
  return t;
}
/** 画面・報告に出す行（id と訳と数だけ） */
export function reuseTallyLines(t: ReuseTally): string[] {
  const kv = (o: Record<string, number>) => Object.entries(o).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join("・") || "なし";
  return [
    `  使い回しの関所（REALMISS_REUSE_CHECK・off で戻す）: 見た候補 ${t.seen}（自分の問題 ${t.seenOwn}・他の作り ${t.seenOther}）→ 断った ${t.refused}（${kv(t.byWhy)}）→ 別の問題を使い回した番 ${t.reassigned}・新しく作る側へ ${t.toBuild}`,
    ...(t.toBuildIds.length ? [`    新しく作る側へ回した番の断った問題: ${t.toBuildIds.map((x) => `${x.id}（${x.why}）`).join("・")}`] : []),
    `    自分の問題で合わない（断らない・数えるだけ＝作り直しても同じ写し）: ${t.ownMismatch}（${kv(t.ownByWhy)}）→ 切れは作る所の関所 EXAM_TIME_SHIFT_DROP・資料の読みは exam-sip-fill で足す`,
    ...(t.noGold || t.sipUnread ? [`    見きれない: 送信の時刻が無い ${t.noGold}・資料の表を読めなかった ${t.sipUnread}（どちらも通した）`] : []),
  ];
}
