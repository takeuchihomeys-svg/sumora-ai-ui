// app/lib/search-next-step.ts（純関数・DB 依存なし）— 次の検索を決める所（SEARCH_NEXT_STEP・既定 off・2026-12-27 統括役）
//
// 竹内さんの決め 12/27（KB e21c3fdc・Cursor の連携指示書 12/27 10:46「竹内さんの決定は、第二希望より第一希望の広げて検索を優先すること」）:
//   AIX（自動）の順 ＝ 第一希望・絞り込み → 第一希望・広げて → 第二希望・絞り込み → 第二希望・広げて → 次のお客さん
//   ・広げては今の決まり（search-widen-chain.ts decideWiden: 新規は「通す」10件未満・送った後は累計の線）のまま。数を変えない
//   ・第二希望へ進むかは、第一希望の絞り込み＋広げて（全サイト・同じ部屋は1つ）の送れる物件が5件未満の時だけ（拡張の minResults 5 と同じ）
//   ・第二希望の無い人は第一希望が済んだら次のお客さん。第二希望も同じ処理（別の仕組みを作らない）
//   AIX（選択）＝選んだ項目だけ（第二希望を足さない）。竹内さんの決め 12/27 12時台（KB e31fe3b1）「広げて押してから検索するからね、選択の方は」:
//     選択は自動で広げない。押したモードの1手だけ（press=pinpoint＝絞り込みだけ・press=wide＝広げてだけ・広げ方は押した「広げて」のまま）
//   AIX（自動）の広げては「広げて」を押した時と同じ仕組み（リアプロも itandi も同じ・押す場所は拡張の同じ所・竹内さん 12/27・KB a6670b45）
//   判定待ちは最大10分待つ（竹内さん 12/27「10分待ってもいいし、待つ方がいいかもしれない」・KB 4f87ad43）
//
// 形（流れの地図 b_tier2 の考え方と同じ・change-premise ①）:
//   順に行う手（絞り込み → 広げて）× 2つの対象（第一希望 → 第二希望）＋ 分かれ道 2つ
//     分かれ道A（各対象・サイトごと）: 広げるか（decideWiden）… 広げる／足りる・止める／判定待ち（期限あり）
//     分かれ道B（自動だけ・第一希望の後）: 第二希望へ進むか … 第二希望がある・止めていない・動いている状態・第一希望が5件未満 → 進む／それ以外 → 次のお客さん
//     数が分からない・検索の失敗は 0件と数えない（第二希望へ進まない・要確認）
//   合流: どの道も「次のお客さん」（done）に合流する
//
// 誰が決めるか: サーバー（ここ）が次の手を決め、拡張は聞いた手を同じ PC で回すだけ（拡張は第二希望を自分で足さない）。
//   印（search_audits.intended）: next_step（この回の手）・next_cycle（同じ回のまとまり＝自動は命令の id・選択は拡張が作る id）。
//   印の付いた回は、今までの別の命令の広げて（search-widen-chain-server）を積まない（mayDecideOwnedRuns=false）＝別の PC が拾って順が崩れない。
//   状態は DB の点検から毎回作り直す＝止まって再開しても同じ答え・同じ手は1回だけ（失敗も済みとして数える＝繰り返さない）。
import {
  decideWiden, pinpointSession, pickupSiteOf, normalizeSearchMode, runDidNotSearch, IN_PROGRESS_MS,
  type AuditLite, type PickupLite, type ChainCommandLite, type DecideInput, type WidenDecision, type WidenChainInfo,
} from "./search-widen-chain";
import { stagedOnGlobal } from "./staged-global";

type Env = Record<string, string | undefined>;

export const NEXT_STEP_VERSION = 1;
/** 第二希望へ進む線（第一希望の送れる物件がこれ未満）・拡張の condition-tiers-ext decideRetry の minResults 既定と同じ */
export const SECOND_PREF_MIN_RESULTS = 5;
/** 判定待ちの上限（その対象×サイトの絞り込みが終わってから）。過ぎたらその広げては飛ばして次へ（要確認）。実測: 決めるまで p50 5.9分・p90 10.2分（41回） */
export const NEXT_WAIT_MAX_MS = 10 * 60_000;
/** 判定待ちの時にもう一度聞くまでの秒 */
export const NEXT_RETRY_SEC = 30;
/** 1回分の点検に載せる部屋の鍵の上限（拡張の result.sent_room_keys） */
export const ROOM_KEYS_MAX = 150;

export function searchNextStepOn(env: Env = typeof process !== "undefined" ? process.env : {}): boolean {
  return stagedOnGlobal("SEARCH_NEXT_STEP", env);
}

export type NextSite = "realpro" | "itandi";
// 2026-12-28 作業員W1（#2024 ③・竹内さん 12/28 14時台の答え「第三希望の行も作る」（問い dbdf3942）・KB b85c5702）: 第三希望（third）を足す。
//   ⚠ 第三希望へ進む決まりは統括役の読み・竹内さんに確かめ中: AIX（自動）は第一＋第二の送れる物件（同じ部屋は1つ）が5件未満の時だけ第三へ・
//   数が分からない時は進まない（0件と数えない・要確認）・止めている第三希望（hold）は探さずに次のお客さん。AIX（選択）は選んだ項目だけ
export type PrefSide = "first" | "second" | "third";
export type StepKind = "narrow" | "widen";
export type NextStepName = "first_narrow" | "first_widen" | "second_narrow" | "second_widen" | "third_narrow" | "third_widen" | "wait" | "done" | "hold";

export const stepName = (side: PrefSide, kind: StepKind): NextStepName => `${side}_${kind}` as NextStepName;

const ms = (s: string | null | undefined) => { const v = Date.parse(String(s ?? "")); return Number.isFinite(v) ? v : NaN; };

/** 点検の印（intended.next_step・next_cycle）。無い回は null */
export function nextMarkOf(a: AuditLite): { step: string | null; cycle: string | null } {
  const it = a.intended && typeof a.intended === "object" ? (a.intended as Record<string, unknown>) : null;
  const step = it && typeof it.next_step === "string" && it.next_step ? it.next_step : null;
  const cycle = it && typeof it.next_cycle === "string" && it.next_cycle ? it.next_cycle : null;
  return { step, cycle };
}

/** 命令・URL のサイトの呼び名（realnetpro 等）→ realpro / itandi。レインズ・知らないサイトは null（物件が届かない＝数えない・広げない） */
export function nextSiteOf(s: string | null | undefined): NextSite | null {
  const k = pickupSiteOf(s);
  return k === "realpro" || k === "itandi" ? k : null;
}

// ── 広げるかを早く決める（判定の途中でも、結果が変わらない時は今決める） ─────────────────────────
// decideWiden は届いた物件の判定（通す・外す）がそろうまで待つ（rows_coming・not_complete）。実測で 6〜10分。
// まだ判定していない分を「全部通す」と「全部外す」の両方で数え、どちらでも広げる／広げないが同じなら今決める（例: 新規で送れる物件が 3件＝全部通しても 10件に届かない）。
// 数が分からない回（sent_count が空）がある時は待つ（分からない時は決めない）。

export type EarlyDecision = WidenDecision & { early?: { pending: number; judged: number } };

export function decideWidenEarly(input: DecideInput): EarlyDecision {
  const d = decideWiden(input);
  if (d.action !== "wait" || (d.reason !== "rows_coming" && d.reason !== "not_complete")) return d;
  const site = pickupSiteOf(input.site);
  if (!site) return d;
  const sess = pinpointSession(input.audits, site, input.nowMs);
  if (!sess) return d;
  if (sess.runs.some((r) => r.result?.sent_count == null)) return d;
  const startMs = sess.startMs;
  const inSession = (r: PickupLite) => pickupSiteOf(r.site) === site && ms(r.created_at) >= startMs - 60_000 && normalizeSearchMode(r.search_mode) !== "widen";
  const sessionRows = input.rows.filter(inSession);
  const judged = sessionRows.filter((r) => !!r.complete_group_id).length;
  const unjudged = sessionRows.length - judged;
  const sent = sess.runs.reduce((n, r) => n + Math.max(0, Number(r.result?.sent_count ?? 0) || 0), 0);
  const pending = Math.max(unjudged, sent - judged, 0);
  if (pending <= 0) return d;
  const keep = input.rows.filter((r) => !(inSession(r) && !r.complete_group_id));
  const at = new Date(startMs).toISOString();
  const fake = (verdict: string): PickupLite[] => Array.from({ length: pending }, (_, i) => ({ id: -(i + 1), created_at: at, site, verdict, search_mode: "pinpoint", complete_group_id: "early", deal: false }));
  const opt = decideWiden({ ...input, fromAuditFinish: false, rows: [...keep, ...fake("pass")] });
  const pes = decideWiden({ ...input, fromAuditFinish: false, rows: [...keep, ...fake("drop")] });
  if (opt.action === "wait" || pes.action === "wait") return d;
  if ((opt.action === "widen") !== (pes.action === "widen")) return d;
  const early = { pending, judged };
  if (pes.action === "widen") {
    // 送った「通す」の数は判定済みの分だけ（判定前の分は数えない）
    const passJudged = sessionRows.filter((r) => !!r.complete_group_id && r.verdict === "pass" && !r.deal).length;
    return { ...pes, reason: `early:${pes.reason}`, chain: { ...pes.chain, pass_count: passJudged }, early };
  }
  return { ...pes, reason: `early:${pes.reason}`, early };
}

// ── 送れる物件の数（第二希望へ進むかの数） ────────────────────────────────────
// 1回分の点検の result.sent_count（拡張が送った＝送れる物件）と result.sent_room_keys（建物名|号室・拡張の AxlxSentSkip.normName と roomKey）。
// 同じ回のまとまりの中で、広げての回は絞り込みの回で見つけた部屋をもう一度拾う（送付済みの除外は merge-pdfs の記録が届いてから効く）＝足すと二重に数える。
//   鍵がそろう回: 鍵の重なりを除いた数（ちょうど）。鍵の無い・足りない回: 下の線＝max(鍵の数, 1回の最大)・上の線＝鍵の数＋鍵の無い分。
//   失敗した回・数の分からない回: 上の線が分からない（unknown）。

/** failed＝検索できていない（runDidNotSearch）・partial＝途中で止まった（error や5分の待ち切れがあるが送れた物件もある＝その数は下の線だけ） */
export type CountRun = { site: NextSite; kind: StepKind; sent: number | null; keys: string[] | null; failed: boolean; partial?: boolean };
export type CountBounds = { lower: number; upper: number | null; exact: boolean; unknown: string[]; runs: number; keyed_runs: number };

export function roomKeysOf(a: AuditLite): string[] | null {
  const r = a.result as Record<string, unknown> | null | undefined;
  const v = r && Array.isArray(r.sent_room_keys) ? (r.sent_room_keys as unknown[]) : null;
  if (!v) return null;
  return [...new Set(v.filter((x): x is string => typeof x === "string" && x.includes("|") && x.length <= 200))];
}

/** その対象の回のまとまりの検索（絞り込み・広げて）を数える形に。まだ検索中の回は入れない（呼ぶ側が待つ） */
export function countRunsOf(cycleAudits: ReadonlyArray<AuditLite>, side: PrefSide, nowMs: number): CountRun[] {
  const out: CountRun[] = [];
  for (const a of cycleAudits) {
    const step = nextMarkOf(a).step;
    const site = nextSiteOf(a.site);
    if (!site || !step || (step !== stepName(side, "narrow") && step !== stepName(side, "widen"))) continue;
    const failed = runDidNotSearch(a, nowMs);
    if (a.status === "started" && !failed) continue;
    const sc = a.result?.sent_count;
    const sent = failed || sc == null || !Number.isFinite(Number(sc)) ? null : Math.max(0, Number(sc));
    const partial = !failed && !!(a.error || a.error_kind || a.result?.batch_timed_out);
    out.push({ site, kind: step.endsWith("_widen") ? "widen" : "narrow", sent, keys: failed ? null : roomKeysOf(a), failed, partial });
  }
  return out;
}

export function countBounds(runs: ReadonlyArray<CountRun>): CountBounds {
  const unknown: string[] = [];
  const union = new Set<string>();
  let maxOne = 0, unkeyed = 0, keyed = 0;
  for (const r of runs) {
    if (r.failed) { unknown.push(`${r.site}_${r.kind}_failed`); continue; }
    if (r.sent == null) { unknown.push(`${r.site}_${r.kind}_count_unknown`); continue; }
    if (r.partial) unknown.push(`${r.site}_${r.kind}_partial`); // 送れた分は下の線に入れる・上の線は分からない
    maxOne = Math.max(maxOne, r.sent);
    const k = r.keys ?? [];
    for (const x of k) union.add(x);
    if (r.keys && k.length >= r.sent) keyed++;
    unkeyed += Math.max(0, r.sent - k.length);
  }
  const lower = Math.max(union.size, maxOne);
  const upper = unknown.length ? null : union.size + unkeyed;
  return { lower, upper, exact: upper != null && upper === lower, unknown, runs: runs.length, keyed_runs: keyed };
}

// ── 1つの対象（第一希望／第二希望）の今 ──────────────────────────────────────

/** サイトごとの広げての判断の材料（loadWidenInput の結果）。site・nowMs・mayDecideOwnedRuns はここで入れる */
export type WidenMaterial = Omit<DecideInput, "site" | "nowMs" | "mayDecideOwnedRuns">;

export type CycleTarget = {
  id: string;
  /** この回のまとまり（intended.next_cycle）の点検（この対象・全サイト） */
  cycleAudits: ReadonlyArray<AuditLite>;
  /** 広げるかを決めるサイトの材料（neededWidenMaterials が挙げた物だけでよい） */
  widen?: Partial<Record<NextSite, WidenMaterial>>;
};

export type SiteWiden = {
  is_wide: true; rp_update_days: number | null; sort: "ad" | "updated" | null; max_pages: number | null; chain: WidenChainInfo;
  /** 広げる訳（decideWiden の reason・早く決めた時は early: が付く） */
  reason: string;
  update_days_plan: { v: 1; by_customer: Record<string, { days: number | null; base_days: number | null; gap_hours: null; last_search_at: null; widened: false }> };
  early: boolean;
};

export type TargetState =
  | { phase: "narrow"; sites: NextSite[] }
  | { phase: "widen"; sites: NextSite[]; widen: Partial<Record<NextSite, SiteWiden>>; waiting: NextSite[] }
  | { phase: "wait"; reason: string; waitLeftMs: number | null; sites: NextSite[]; widened: NextSite[] }
  | { phase: "complete"; notes: string[]; widened: NextSite[]; decided: Partial<Record<NextSite, string>> };

/** その対象の今（絞り込み → サイトごとに広げるか → 済み）。材料の無いサイトは決められない＝ need に出す */
export function targetStateOf(t: CycleTarget, side: PrefSide, sites: ReadonlyArray<NextSite>, nowMs: number, opts: { waitMaxMs?: number; widenAllowed?: boolean; excludeCommandIds?: ReadonlyArray<string> } = {}): TargetState & { need: NextSite[] } {
  const waitMax = opts.waitMaxMs ?? NEXT_WAIT_MAX_MS;
  const of = (site: NextSite, kind: StepKind) => t.cycleAudits.filter((a) => nextSiteOf(a.site) === site && nextMarkOf(a).step === stepName(side, kind));
  const running = (list: AuditLite[]) => list.some((a) => a.status === "started" && nowMs - ms(a.created_at) < IN_PROGRESS_MS && !runDidNotSearch(a, nowMs));
  const lastEnd = (list: AuditLite[]) => Math.max(-Infinity, ...list.map((a) => ms(a.finished_at) || ms(a.created_at)).filter(Number.isFinite));

  const narrowRunning = sites.filter((s) => running(of(s, "narrow")));
  if (narrowRunning.length) return { phase: "wait", reason: "narrow_running", waitLeftMs: null, sites: narrowRunning, widened: [], need: [] };
  const narrowMissing = sites.filter((s) => of(s, "narrow").length === 0);
  if (narrowMissing.length) return { phase: "narrow", sites: narrowMissing, need: [] };

  const widenedSites = sites.filter((s) => of(s, "widen").length > 0);
  const widenRunning = sites.filter((s) => running(of(s, "widen")));
  if (widenRunning.length) return { phase: "wait", reason: "widen_running", waitLeftMs: null, sites: widenRunning, widened: widenedSites, need: [] };

  const toWiden: NextSite[] = [];
  const widen: Partial<Record<NextSite, SiteWiden>> = {};
  const waiting: Array<{ site: NextSite; left: number; reason: string }> = [];
  const notes: string[] = [];
  const decided: Partial<Record<NextSite, string>> = {};
  const need: NextSite[] = [];
  for (const s of sites) {
    if (widenedSites.includes(s)) { decided[s] = "widened"; continue; }
    if (opts.widenAllowed === false) { decided[s] = "select_no_auto_widen"; continue; }
    const mat = t.widen?.[s];
    if (!mat) { need.push(s); continue; }
    const narrowEnd = lastEnd(of(s, "narrow"));
    const commands = (mat.commands ?? []).filter((c) => !(opts.excludeCommandIds ?? []).includes(c.id));
    // 命令の無い広げて（次の検索を決める所に従った回・前の回のまとまりも）を、広げての命令と同じに数える（1回だけ・7日に1回の線）
    const d = decideWidenEarly({ ...mat, commands: [...commands, ...ownedWidenCommands(mat.audits)], site: s, nowMs, mayDecideOwnedRuns: true });
    if (d.action === "widen") {
      toWiden.push(s);
      widen[s] = siteWidenOf(t.id, d.chain, !!d.early, d.reason);
      continue;
    }
    if (d.action === "wait") {
      // 終わった時刻が読めない回は待ち切れとして扱う（分からない時は広げない）
      const left = Number.isFinite(narrowEnd) ? narrowEnd + waitMax - nowMs : 0;
      if (left > 0) { waiting.push({ site: s, left, reason: d.reason }); continue; }
      decided[s] = `wait_timeout:${d.reason}`;
      notes.push(`${s}: 判定待ちが ${Math.round(waitMax / 60_000)}分を過ぎたので広げてを飛ばした（要確認）`);
      continue;
    }
    decided[s] = `${d.action}:${d.reason}`;
  }
  if (need.length) return { phase: "wait", reason: "material_missing", waitLeftMs: null, sites: need, widened: widenedSites, need };
  // 決まったサイトから先に広げる（判定待ちのサイトはその間に判定が進む）
  if (toWiden.length) return { phase: "widen", sites: toWiden, widen, waiting: waiting.map((w) => w.site), need: [] };
  if (waiting.length) {
    const left = Math.min(...waiting.map((w) => w.left));
    return { phase: "wait", reason: `judging:${waiting.map((w) => `${w.site}:${w.reason}`).join(",")}`, waitLeftMs: left, sites: waiting.map((w) => w.site), widened: widenedSites, need: [] };
  }
  return { phase: "complete", notes, widened: widenedSites, decided, need: [] };
}

/**
 * 選択でスタッフが「広げて」を押した時の今（竹内さん 12/27「広げて押してから検索するからね、選択の方は」）:
 *   その項目の広げて検索だけ。絞り込みを先に足さない・広げるかを決めない（押した通り）。検索中はその終わりを待つ・済めば済み
 */
export function pressedWideStateOf(t: CycleTarget, side: PrefSide, sites: ReadonlyArray<NextSite>, nowMs: number): { phase: "widen" | "wait" | "complete"; sites: NextSite[] } {
  const of = (site: NextSite) => t.cycleAudits.filter((a) => nextSiteOf(a.site) === site && nextMarkOf(a).step === stepName(side, "widen"));
  const running = sites.filter((s) => of(s).some((a) => a.status === "started" && nowMs - ms(a.created_at) < IN_PROGRESS_MS && !runDidNotSearch(a, nowMs)));
  if (running.length) return { phase: "wait", sites: running };
  const missing = sites.filter((s) => of(s).length === 0);
  if (missing.length) return { phase: "widen", sites: missing };
  return { phase: "complete", sites: [] };
}

/**
 * 次の検索を決める所に従った広げての回（印 next_step が *_widen・is_wide）を、広げての命令と同じ形にする。
 *   decideWiden の「この回の後に広げてを積んだ（1回だけ）」と累計の線の「広げては7日に1回まで」は命令（automation_commands）を見る＝命令の無い広げてを数えないと毎回広げてしまう
 */
export function ownedWidenCommands(audits: ReadonlyArray<AuditLite>): ChainCommandLite[] {
  return audits
    .filter((a) => a.is_wide === true && /_widen$/.test(nextMarkOf(a).step ?? "") && nextSiteOf(a.site))
    .map((a): ChainCommandLite => {
      const site = nextSiteOf(a.site) as NextSite;
      return {
        id: `audit:${a.run_id}`, created_at: a.created_at, status: a.status === "started" ? "running" : "done",
        sites: [site === "realpro" ? "realnetpro" : "itandi"],
        payload: { source: "next_step", is_wide: true, chain: { from: "pinpoint", kind: "new", pass_count: 0, threshold: 0, pinpoint_run_ids: [], pinpoint_started_at: a.created_at, site, rp_update_days: null } },
      };
    });
}

function siteWidenOf(customerId: string, chain: WidenChainInfo, early: boolean, reason: string): SiteWiden {
  const rp = chain.rp_update_days;
  return {
    is_wide: true, rp_update_days: rp, sort: chain.sort ?? null, max_pages: chain.max_pages ?? null, chain, early, reason,
    // 広げての命令（search-widen-chain-server）と同じ形（拡張は update_days_plan を popup の経路でも読む）
    update_days_plan: { v: 1, by_customer: { [customerId]: { days: rp, base_days: rp, gap_hours: null, last_search_at: null, widened: false } } },
  };
}

// ── 次の手 ───────────────────────────────────────────────────────────────

export type NextInput = {
  mode: "auto" | "select";
  /** この回のまとまりの id（自動＝命令の id・選択＝拡張が作る id）。拡張が点検の intended.next_cycle に書く */
  cycle: string;
  nowMs: number;
  /** この回のサイト（命令のサイトのうちリアプロ・itandi。レインズは物件が届かない＝ここに入れない） */
  sites: ReadonlyArray<NextSite>;
  first: CycleTarget | null;
  /** 第二希望の行（無い人は null）。hold＝読めない第二希望の場所 等で探さない理由・status＝第一希望が止まっていればその状態 */
  second: (CycleTarget & { hold: string | null; status: string | null }) | null;
  /** 2026-12-28: 第三希望の行（無い人は null・省略も null）。hold・status は第二希望と同じ */
  third?: (CycleTarget & { hold: string | null; status: string | null }) | null;
  /** 選択の時: 拡張が回している項目（first／second／third）。自動は first から順に */
  current?: PrefSide;
  /** 第一希望と第二希望（か第三希望）がある人か（無い人は「第一希望」と書かない＝第二希望があると誤解させない・KB a4fa6861） */
  hasSecond: boolean;
  activeStatuses: ReadonlySet<string>;
  waitMaxMs?: number;
  minResults?: number;
  /**
   * 選択の時にスタッフが押したモード（拡張の「ピンポイント」／「広げて」）。既定 pinpoint。自動では見ない。
   *   竹内さん 12/27「広げて押してから検索するからね、選択の方は」: pinpoint＝その項目の絞り込みだけ（広げてを足さない）・wide＝その項目の広げてだけ（絞り込みを先に足さない）
   */
  press?: "pinpoint" | "wide";
  /** この回を回している命令（自動）。広げての「積まれている」に数えない */
  commandId?: string | null;
};

export type NextResult = {
  step: NextStepName;
  side: PrefSide | null;
  target_id: string | null;
  sites: NextSite[];
  is_wide: boolean;
  widen_by_site: Partial<Record<NextSite, SiteWiden>>;
  reason_code: string;
  reason: string;
  now_label: string;
  next_label: string;
  retry_after_sec: number | null;
  wait_left_sec: number | null;
  needs_check: string[];
  /** third＝第三希望の数（第三希望の無い人・まだの時は null） */
  counts: { first: CountBounds | null; second: CountBounds | null; third: CountBounds | null; min_results: number };
  /** 広げるかを決める材料が足りない（呼ぶ側が読んでもう一度呼ぶ） */
  need: Array<{ side: PrefSide; site: NextSite }>;
  /** 拡張がこの手の点検（search_audits.intended）に書く印 */
  write: { next_step: NextStepName; next_cycle: string } | null;
};

const SIDE_JA: Record<PrefSide, string> = { first: "第一希望", second: "第二希望", third: "第三希望" };
const KIND_JA: Record<StepKind, string> = { narrow: "絞り込み検索", widen: "広げて検索" };

/** 表の1語（第二希望の無い人は「第一希望の」を付けない） */
export function stepLabel(side: PrefSide, kind: StepKind, hasSecond: boolean): string {
  return hasSecond ? `${SIDE_JA[side]}の${KIND_JA[kind]}` : KIND_JA[kind];
}

/** 広げるかを決めるのに読む材料（対象×サイト）。呼ぶ側はこれだけ読んで decideNextSearch に渡す */
export function neededWidenMaterials(input: NextInput): Array<{ side: PrefSide; site: NextSite }> {
  return decideNextSearch(input).need;
}

/**
 * 次の手（純関数）。DB の点検から毎回作る＝同じ答え・同じ手は1回だけ。
 *   自動: 第一希望の絞り込み → 第一希望の広げて（要るサイトだけ） → 〔第一希望が5件未満・第二希望がある〕第二希望の絞り込み → 第二希望の広げて →
 *         〔第一＋第二が5件未満・第三希望がある＝統括役の読み・竹内さんに確かめ中〕第三希望の絞り込み → 第三希望の広げて → 済み
 *   選択: 押したモードの1手だけ → 済み（第二希望を足さない・自動で広げない＝竹内さん 12/27）
 *     ピンポイントを押した＝その項目の絞り込みだけ／広げてを押した＝その項目の広げてだけ（広げ方は押した「広げて」のまま）
 */
export function decideNextSearch(input: NextInput): NextResult {
  const minResults = input.minResults ?? SECOND_PREF_MIN_RESULTS;
  const hasSecond = input.hasSecond;
  const counts: NextResult["counts"] = { first: null, second: null, third: null, min_results: minResults };
  const needsCheck: string[] = [];
  const base = (x: Partial<NextResult> & Pick<NextResult, "step" | "reason_code" | "reason">): NextResult => ({
    side: null, target_id: null, sites: [], is_wide: false, widen_by_site: {}, now_label: "", next_label: "", retry_after_sec: null, wait_left_sec: null,
    needs_check: [...needsCheck], counts, need: [], write: null, ...x,
  });
  let lastDone: string | null = null; // いま（直前に済んだ手）
  const finish = (code: string, reason: string): NextResult =>
    base({ step: "done", reason_code: code, reason, now_label: lastDone ? `いま：${lastDone}完了` : "", next_label: "つぎ：次のお客さん" });

  const sites = [...new Set(input.sites)].filter((s): s is NextSite => s === "realpro" || s === "itandi");
  if (!sites.length) return finish("no_delivery_site", "物件の届くサイト（リアプロ・itandi）が無い回（レインズだけ等）。広げてと第二希望は決めない");

  // この回のまとまりの点検だけ（別の命令・別の選択の回は数えない＝次のお客さんや別の回に第二希望が混ざらない）
  const inCycle = <T extends CycleTarget>(x: T | null): T | null => (x ? { ...x, cycleAudits: x.cycleAudits.filter((a) => nextMarkOf(a).cycle === input.cycle) } : null);
  const firstT = inCycle(input.first);
  const secondT = inCycle(input.second);
  const thirdT = inCycle(input.third ?? null);
  const order: PrefSide[] = input.mode === "select" ? [input.current ?? "first"] : ["first", "second", "third"];
  for (const side of order) {
    const t = side === "first" ? firstT : side === "second" ? secondT : thirdT;
    if (!t) {
      if (input.mode === "select") return base({ step: "hold", side, reason_code: "target_missing", reason: `${SIDE_JA[side]}の行が無い`, next_label: "つぎ：次のお客さん", needs_check: [...needsCheck, `${side}_missing`] });
      continue;
    }
    const kid = side === "second" ? secondT : side === "third" ? thirdT : null;
    if (kid) {
      const s = kid;
      const ja = SIDE_JA[side];
      if (input.mode === "auto") {
        // 分かれ道B（自動だけ）: 第二希望（第三希望）へ進むか
        if (s.hold) { needsCheck.push(`${side}_hold:${s.hold}`); return finish(`${side}_hold`, `${ja}は止めている（${s.hold}）＝探さない`); }
        if (s.status && !input.activeStatuses.has(s.status)) return finish(`${side}_inactive`, `${ja}の状態が ${s.status}（第一希望が止まっている等）＝探さない`);
        if (side === "second") {
          const fb = counts.first;
          if (!fb) return finish("first_count_missing", "第一希望の数が無い");
          if (fb.lower >= minResults) return finish("first_enough", `第一希望の送れる物件が ${fb.lower}件（${minResults}件以上）＝第二希望へ進まない`);
          if (fb.upper == null || fb.upper >= minResults) {
            needsCheck.push(fb.unknown.length ? `first_count_unknown:${fb.unknown.join(",")}` : "first_count_ambiguous");
            return finish("first_count_unknown", `第一希望の数が分からない（${fb.lower}〜${fb.upper ?? "?"}件・${fb.unknown.join(",") || "部屋の鍵が足りない"}）＝0件と数えない・第二希望へ進まない（要確認）`);
          }
        } else {
          // 第三希望へ進むか（統括役の読み・竹内さんに確かめ中）: 第一＋第二の送れる物件（同じ部屋は1つ＝部屋の鍵で重なりを除く）が5件未満の時だけ
          if (!counts.first) return finish("first_count_missing", "第一希望の数が無い");
          if (secondT && !counts.second) return finish("second_count_missing", "第二希望の数が無い");
          const both = countBounds([...countRunsOf(firstT?.cycleAudits ?? [], "first", input.nowMs), ...(secondT ? countRunsOf(secondT.cycleAudits, "second", input.nowMs) : [])]);
          const what = secondT ? "第一希望＋第二希望" : "第一希望";
          const pre = secondT ? "second" : "first";
          if (both.lower >= minResults) return finish(`${pre}_enough`, `${what}の送れる物件が ${both.lower}件（${minResults}件以上・同じ部屋は1つ）＝第三希望へ進まない`);
          if (both.upper == null || both.upper >= minResults) {
            needsCheck.push(both.unknown.length ? `${pre}_count_unknown:${both.unknown.join(",")}` : `${pre}_count_ambiguous`);
            return finish(`${pre}_count_unknown`, `${what}の数が分からない（${both.lower}〜${both.upper ?? "?"}件・${both.unknown.join(",") || "部屋の鍵が足りない"}）＝0件と数えない・第三希望へ進まない（要確認）`);
          }
        }
      } else if (s.hold) {
        return base({ step: "hold", side, target_id: s.id, reason_code: `${side}_hold`, reason: `${ja}は止めている（${s.hold}）＝選んでいても探さない`, next_label: "つぎ：次のお客さん", needs_check: [...needsCheck, `${side}_hold:${s.hold}`] });
      }
    }
    // 選択で「広げて」を押した: その項目の広げてだけ（竹内さん 12/27「広げて押してから検索するからね、選択の方は」）
    if (input.mode === "select" && input.press === "wide") {
      const pw = pressedWideStateOf(t, side, sites, input.nowMs);
      if (pw.phase === "wait") {
        return base({
          step: "wait", side, target_id: t.id, sites: pw.sites, reason_code: "widen_running", reason: "検索中の回がある（widen_running）",
          now_label: `いま：${stepLabel(side, "widen", hasSecond)}中`, next_label: "つぎ：検索中の回の終わりを待つ", retry_after_sec: NEXT_RETRY_SEC,
        });
      }
      if (pw.phase === "widen") {
        return base({
          step: stepName(side, "widen"), side, target_id: t.id, sites: pw.sites, is_wide: true, widen_by_site: {}, reason_code: `${side}_widen`,
          reason: `スタッフが「広げて」を押した（選択）＝${SIDE_JA[side]}の広げて検索だけ（広げ方は押した「広げて」のまま・サーバーは条件を足さない）`,
          now_label: "", next_label: `つぎ：${stepLabel(side, "widen", hasSecond)}`, write: { next_step: stepName(side, "widen"), next_cycle: input.cycle },
        });
      }
      const pb = countBounds(countRunsOf(t.cycleAudits, side, input.nowMs));
      counts[side] = pb;
      lastDone = stepLabel(side, "widen", hasSecond);
      return finish(`${side}_done`, `${SIDE_JA[side]}は済み（押した「広げて」の検索）`);
    }
    // 選択は自動で広げない（押したモードの1手だけ・竹内さん 12/27）。自動は今の決まりで広げる
    const widenAllowed = input.mode !== "select";
    const st = targetStateOf(t, side, sites, input.nowMs, { waitMaxMs: input.waitMaxMs, widenAllowed, excludeCommandIds: input.commandId ? [input.commandId] : [] });
    if (st.need.length) return base({ step: "wait", side, target_id: t.id, sites: st.need, reason_code: "material_missing", reason: "広げるかを決める材料を読む", need: st.need.map((site) => ({ side, site })), retry_after_sec: 1 });
    if (st.phase === "narrow") {
      return base({
        step: stepName(side, "narrow"), side, target_id: t.id, sites: st.sites, reason_code: `${side}_narrow`, reason: `${SIDE_JA[side]}の絞り込みがまだのサイト`,
        now_label: lastDone ? `いま：${lastDone}完了` : "", next_label: `つぎ：${stepLabel(side, "narrow", hasSecond)}`, write: { next_step: stepName(side, "narrow"), next_cycle: input.cycle },
      });
    }
    if (st.phase === "wait") {
      const leftSec = st.waitLeftMs != null ? Math.max(1, Math.ceil(st.waitLeftMs / 1000)) : null;
      const judging = st.reason.startsWith("judging");
      const nowWait = st.reason === "narrow_running" ? `いま：${stepLabel(side, "narrow", hasSecond)}中`
        : st.reason === "widen_running" ? `いま：${stepLabel(side, "widen", hasSecond)}中`
        : `いま：${stepLabel(side, st.widened.length ? "widen" : "narrow", hasSecond)}完了`;
      return base({
        step: "wait", side, target_id: t.id, sites: st.sites, reason_code: judging ? "judging" : st.reason,
        reason: judging ? `広げるかの判定待ち（${st.reason.slice("judging:".length)}）` : `検索中の回がある（${st.reason}）`,
        now_label: nowWait, next_label: judging ? `つぎ：判定待ち（${stepLabel(side, "widen", hasSecond)}をするか）` : "つぎ：検索中の回の終わりを待つ",
        retry_after_sec: leftSec != null ? Math.min(NEXT_RETRY_SEC, leftSec) : NEXT_RETRY_SEC, wait_left_sec: leftSec,
      });
    }
    if (st.phase === "widen") {
      return base({
        step: stepName(side, "widen"), side, target_id: t.id, sites: st.sites, is_wide: true, widen_by_site: st.widen, reason_code: `${side}_widen`,
        reason: `${SIDE_JA[side]}の広げてが要るサイト（${st.sites.map((s) => `${s}:${st.widen[s]?.reason ?? "?"}`).join("・")}）${st.waiting.length ? `・判定待ち ${st.waiting.join(",")}（広げての後にもう一度聞く）` : ""}`,
        now_label: `いま：${stepLabel(side, "narrow", hasSecond)}完了`, next_label: `つぎ：${stepLabel(side, "widen", hasSecond)}`,
        write: { next_step: stepName(side, "widen"), next_cycle: input.cycle },
      });
    }
    // 済み
    for (const n of st.notes) needsCheck.push(`${side}:${n}`);
    const b = countBounds(countRunsOf(t.cycleAudits, side, input.nowMs));
    counts[side] = b;
    lastDone = stepLabel(side, st.widened.length ? "widen" : "narrow", hasSecond);
    if (input.mode === "select") return finish(`${side}_done`, `${SIDE_JA[side]}は済み（${Object.entries(st.decided).map(([k, v]) => `${k}:${v}`).join("・") || "広げて不要"}）`);
  }
  if (thirdT) return finish("third_done", "第三希望まで済み");
  return finish(secondT ? "second_done" : "first_done", secondT ? "第二希望まで済み" : "第一希望は済み（第二希望は無い）");
}
