// scripts/lib/backdata-check.ts — バックデータの毎朝の点検（backdata:* を quality_daily に・台帳 #1764 ②・純関数・LLM 0・DB 0・本文なし）
//
// 2026-12-26 作業員W2（竹内さん 12/26 0時「根本的な部分をちゃんと磨いて、改善していくっていう仕組みと土台を整える」・統括役 12/26 0時台の頼み 2）:
//   理解の書面 ① 形: 順に行う手（埋まり → 鮮度 → 正しさ を数えて quality_daily の行にする）。落ちた時の赤は流れの点検（improve-flow-bottlenecks）が読む。
//   ② 前提: 入口は表の行（鍵・時刻・地図と結末の列）と、竹内さんの全部の記録の表（full-record の turns・会話は頭8字）と deal_outcomes。
//      例外: 記録の表が無い日（埋まりの分母が無い＝coverage を書かない）・表が空（全部 0）・台帳の無い会話（結末の食い違いは数えない）。
//   ③ 入れ物: quality_daily（day・metric・scope・value・n・source・detail）。割合は 0〜100（detail.unit）・数は数。
//   ④ 言い直し: 「竹内さんの番がどれだけ表に入り、列がどれだけ埋まり、いつ埋めたか、結末と地図が台帳と食い違っていないかを毎朝数える」。
//   届き（ブレインに届いた割合）・使う・反映は W1 の #1770 の関数を使う（ここでは数えない）。
//
// 2026-12-26 03時台 作業員W2（台帳 #1736 の見張り・柱1）: AIX の番のボタン＋ピッカーの鍵（aix_pickers・#1736 の turn-pickers が作り、埋める台本が写す）を数える
//   backdata:aix_pickers:keyed を足した。それまで見えたのは backdata:fill:aix_pickers（全部の行のうち列がある割合＝返信の番も分母に入り、鎖が止まっても動きが小さい）だけ。
//   理解の書面 ① 形: 順に行う手（埋まり → 鮮度 → 正しさ → 把握 の次に1つ）。赤は backdata-red.ts の分かれ道に2つ足すだけ。
//   ② 前提: 分母は AIX の番（act_kind が aix か both）から、picker_choices の最初より前（none_before＝値を持てない）と、ボタンの分からない番（no_row＝aix:unknown）を除いた番。
//      つながらない＝列が空（写しの turn-pickers に番が無い）か、押した記録が窓に無い（row_missing）か種類が違う（type_mismatch）。空（empty）＝押した記録はあるが主のピッカーの値が無い。
//      例外: AIX の番が無い（分母 0）＝行は書くが赤にしない。
//   ③ 入れ物: quality_daily の1行（value＝鍵がある割合・n＝分母・detail に内訳）。流れの点検は backdata:% を全部読むので読む側は直さない。
//   ④ 言い直し: 「AIX の番のうちボタン＋ピッカーの鍵が付いた割合を毎朝数え、つながらない番が増えたら（鎖が止まった）・鍵の割合が落ちたら（押した記録に値が残らない）赤」。
import { matchRowsToTurns, turnKeyMs } from "./rag-vector-compare";
import { BACKDATA_COLS, BACKDATA_VERSION, episodeOf, outcomeOf, type BdDeal, type OutcomeStage } from "./turn-backdata";
import { MAIN_ROUTE } from "../../app/lib/apply-route-map";
import { DIGEST_SINCE, GRASP_DICT_VERSION } from "../../app/lib/grasp-dictionary";

export const BACKDATA_CHECK_SOURCE = "audit-backdata-daily";
/** 点検する列（埋めた列。grasp は 12/26 02時台に BACKDATA_COLS に入った＝重ねて足さない。重ねると backdata:fill:grasp が1回の upsert に2行＝quality_daily の書き込みが落ちる） */
export const BACKDATA_CHECK_COLS = BACKDATA_COLS;
export type BackdataCheckCol = (typeof BACKDATA_CHECK_COLS)[number];

export type CheckRow = { source_key: string; conversation_id: string; turn_at: string; outcome?: unknown; stage?: string | null; backdata_at?: string | null; backdata_src?: string | null; next_at?: string | null; outcome_stage?: string | null; route_node?: string | null } & Partial<Record<BackdataCheckCol, unknown>>;
export type OwnerTurn = { conv: string; at: string };
export type QualityRow = { day: string; metric: string; scope: string; value: number; n: number; source: string; detail: Record<string, unknown> };

const D = 86_400_000;
const r1 = (x: number) => Math.round(x * 10) / 10;
const pct = (a: number, b: number) => (b > 0 ? r1((100 * a) / b) : 0);
const msOf = (v: string | null | undefined): number | null => { if (!v) return null; const m = Date.parse(v); return Number.isFinite(m) ? m : null; };
const AFTER_APPLY_STAGES: ReadonlySet<string> = new Set(["applying", "screening", "application", "closed_won"]);
const PRE_APPLY_NODES: ReadonlySet<string> = new Set((MAIN_ROUTE as readonly string[]).slice(0, (MAIN_ROUTE as readonly string[]).indexOf("apply_prep")));
const VIEWED_OR_LATER: ReadonlySet<string> = new Set((MAIN_ROUTE as readonly string[]).slice((MAIN_ROUTE as readonly string[]).indexOf("viewed")));

export type BackdataCheck = {
  rows: number; filled: number; oldVersion: number; fill: Record<BackdataCheckCol, number>;
  coverage: { owner: number; inTable: number; before: number; after: number; inside: number; recordAt: string | null } | null;
  freshDays: number | null; tableLagDays: number | null;
  mismatch: { outcomeDrift: number; afterApply: number; viewedNoViewing: number; stageAfterApply: number; checked: number };
  /** その時の把握: digest が入り始めた後の番（eligible）のうち grasp がある行・今の辞書の版の行 */
  grasp: { eligible: number; filled: number; current: number };
  /** AIX の番のボタン＋ピッカーの鍵（#1736）: base＝AIX の番から none_before と no_row を除いた番。unjoined＝列が空・row_missing・type_mismatch。unknown＝鍵はあるが一覧に無い値・ボタン */
  pickers: { aixTurns: number; base: number; keyed: number; empty: number; unjoined: number; noneBefore: number; noRow: number; unknown: number };
};

const AIX_ACTS: ReadonlySet<string> = new Set(["aix", "both"]);
/** AIX の番のピッカーの数え（純関数） */
export function pickerCheckOf(rows: ReadonlyArray<Pick<CheckRow, "act_kind" | "aix_pickers">>): BackdataCheck["pickers"] {
  const p = { aixTurns: 0, base: 0, keyed: 0, empty: 0, unjoined: 0, noneBefore: 0, noRow: 0, unknown: 0 };
  for (const r of rows) {
    if (!AIX_ACTS.has(String(r.act_kind ?? ""))) continue;
    p.aixTurns++;
    const v = r.aix_pickers && typeof r.aix_pickers === "object" ? (r.aix_pickers as { key?: unknown; status?: unknown }) : null;
    const st = v ? String(v.status ?? "") : "";
    if (st === "none_before") { p.noneBefore++; continue; }
    if (st === "no_row") { p.noRow++; continue; }
    p.base++;
    if (!v || st === "row_missing" || st === "type_mismatch") { p.unjoined++; continue; }
    if (typeof v.key === "string" && v.key) { p.keyed++; if (st === "unknown_value" || st === "unknown_button") p.unknown++; continue; }
    p.empty++;
  }
  return p;
}

/** 点検（純関数）。ownerTurns が null の日は埋まりの分母を書かない */
export function backdataCheckOf(o: { rows: ReadonlyArray<CheckRow>; ownerTurns: ReadonlyArray<OwnerTurn> | null; recordAt?: string | null; deals: ReadonlyMap<string, ReadonlyArray<BdDeal>>; nowMs: number }): BackdataCheck {
  const rows = o.rows;
  const filledRows = rows.filter((r) => !!r.backdata_at);
  const fill = Object.fromEntries(BACKDATA_CHECK_COLS.map((c) => [c, 0])) as Record<BackdataCheckCol, number>;
  for (const r of rows) for (const c of BACKDATA_CHECK_COLS) { const v = r[c]; if (v !== null && v !== undefined) fill[c]++; }
  const oldVersion = filledRows.filter((r) => !String(r.backdata_src ?? "").startsWith(`${BACKDATA_VERSION}|`)).length;

  // 埋まり: 竹内さんの全部の番のうち表にある番（行→番の結び方は #1726 と同じ）
  let coverage: BackdataCheck["coverage"] = null;
  if (o.ownerTurns) {
    const lite = rows.map((r) => ({ conv: r.conversation_id.slice(0, 8), atMs: Date.parse(r.turn_at) }));
    const { byTurn } = matchRowsToTurns(lite, o.ownerTurns);
    const ts = rows.map((r) => Date.parse(r.turn_at)).filter(Number.isFinite);
    const first = ts.length ? Math.min(...ts) : Infinity, last = ts.length ? Math.max(...ts) : -Infinity;
    let inTable = 0, before = 0, after = 0, inside = 0;
    for (const t of o.ownerTurns) {
      const at = Date.parse(t.at);
      if (byTurn.has(turnKeyMs(t.conv, at))) { inTable++; continue; }
      if (at < first) before++; else if (at > last) after++; else inside++;
    }
    coverage = { owner: o.ownerTurns.length, inTable, before, after, inside, recordAt: o.recordAt ?? null };
  }

  // 鮮度: 最後に埋めた日・表の最後の番からの日数
  const fills = filledRows.map((r) => msOf(r.backdata_at)).filter((x): x is number => x !== null);
  const turnsMs = rows.map((r) => msOf(r.turn_at)).filter((x): x is number => x !== null);
  const freshDays = fills.length ? r1((o.nowMs - Math.max(...fills)) / D) : null;
  const tableLagDays = turnsMs.length ? r1((o.nowMs - Math.max(...turnsMs)) / D) : null;

  // 正しさ: 結末が今の台帳と食い違う・地図の駅が台帳の申込・内覧と食い違う・その時の会話の段と食い違う
  let outcomeDrift = 0, afterApply = 0, viewedNoViewing = 0, stageAfterApply = 0, checked = 0;
  for (const r of filledRows) {
    const deals = o.deals.get(r.conversation_id);
    // 結末は埋めた時と同じ番の時刻で数え直す（outcome.at・無い古い行は turn_at＝お客様の束の最初）
    const oAt = r.outcome && typeof r.outcome === "object" ? (r.outcome as { at?: unknown }).at : undefined;
    const tMs = msOf(typeof oAt === "string" ? oAt : null) ?? msOf(r.turn_at);
    if (tMs === null) continue;
    const node = r.route_node ?? null;
    if (node && PRE_APPLY_NODES.has(node) && r.stage && AFTER_APPLY_STAGES.has(r.stage)) stageAfterApply++;
    if (!deals || !deals.length) continue;
    checked++;
    const d = episodeOf(deals, tMs);
    const now = outcomeOf(d, tMs, msOf(r.next_at), o.nowMs, null).stage;
    if (r.outcome_stage && r.outcome_stage !== now && !(r.outcome_stage === "stalled" && now === "open") && !(r.outcome_stage === "open" && now === "stalled")) outcomeDrift++;
    const ap = msOf(d?.applied_at) ?? msOf(d?.screening_at);
    if (node && PRE_APPLY_NODES.has(node) && ap !== null && ap < tMs - D) afterApply++;
    const v = msOf(d?.viewing_held_at) ?? msOf(d?.viewing_at);
    if (node && VIEWED_OR_LATER.has(node) && (v === null || v > tMs)) viewedNoViewing++;
  }
  // その時の把握: 判断の記録に digest が入り始めた後の番だけが分母（それより前の番は grasp を作れない）
  const since = Date.parse(DIGEST_SINCE);
  const eligibleRows = rows.filter((r) => (msOf(r.turn_at) ?? -Infinity) >= since);
  const graspOf = (r: CheckRow) => (r.grasp && typeof r.grasp === "object" ? (r.grasp as { v?: unknown }) : null);
  const grasp = { eligible: eligibleRows.length, filled: eligibleRows.filter((r) => graspOf(r) !== null).length, current: rows.filter((r) => graspOf(r)?.v === GRASP_DICT_VERSION).length };
  return { rows: rows.length, filled: filledRows.length, oldVersion, fill, coverage, freshDays, tableLagDays, mismatch: { outcomeDrift, afterApply, viewedNoViewing, stageAfterApply, checked }, grasp, pickers: pickerCheckOf(rows) };
}

/** quality_daily の行（backdata:*） */
export function backdataQualityRows(c: BackdataCheck, day: string): QualityRow[] {
  const row = (metric: string, value: number, n: number, detail: Record<string, unknown> = {}): QualityRow => ({ day, metric, scope: "all", value, n, source: BACKDATA_CHECK_SOURCE, detail });
  const out: QualityRow[] = [
    row("backdata:rows", c.rows, c.rows, { unit: "行" }),
    row("backdata:filled", pct(c.filled, c.rows), c.rows, { unit: "%", filled: c.filled, old_version: c.oldVersion, version: BACKDATA_VERSION }),
  ];
  for (const col of BACKDATA_CHECK_COLS) out.push(row(`backdata:fill:${col}`, pct(c.fill[col], c.rows), c.rows, { unit: "%", filled: c.fill[col] }));
  if (c.coverage) out.push(row("backdata:coverage", pct(c.coverage.inTable, c.coverage.owner), c.coverage.owner, { unit: "%", in_table: c.coverage.inTable, missing_before: c.coverage.before, missing_after: c.coverage.after, missing_inside: c.coverage.inside, record_at: c.coverage.recordAt }));
  if (c.coverage) out.push(row("backdata:missing_turns", c.coverage.owner - c.coverage.inTable, c.coverage.owner, { unit: "番", before: c.coverage.before, after: c.coverage.after, inside: c.coverage.inside }));
  if (c.freshDays !== null) out.push(row("backdata:fresh_days", c.freshDays, c.filled, { unit: "日" }));
  if (c.tableLagDays !== null) out.push(row("backdata:table_lag_days", c.tableLagDays, c.rows, { unit: "日" }));
  const m = c.mismatch;
  out.push(row("backdata:mismatch:outcome_drift", m.outcomeDrift, m.checked, { unit: "行", note: "結末が今の deal_outcomes と食い違う（埋めた後に台帳が進んだ＝埋め直す）" }));
  out.push(row("backdata:mismatch:after_apply", m.afterApply, m.checked, { unit: "行", note: "駅が申込の前なのに、台帳では1日より前に申込済み" }));
  out.push(row("backdata:mismatch:viewed_no_viewing", m.viewedNoViewing, m.checked, { unit: "行", note: "駅が内覧の後なのに、台帳に番より前の内覧が無い" }));
  out.push(row("backdata:mismatch:stage_after_apply", m.stageAfterApply, c.filled, { unit: "行", note: "その時の会話の段は申込以降なのに、駅が申込の前" }));
  out.push(row("backdata:grasp:since_digest", pct(c.grasp.filled, c.grasp.eligible), c.grasp.eligible, { unit: "%", since: DIGEST_SINCE, eligible: c.grasp.eligible, filled: c.grasp.filled, current_version: c.grasp.current, version: GRASP_DICT_VERSION, note: "digest が入り始めた後の番のうち、その時の把握（grasp）がある割合（無い理由は fill-turn-backdata の出力）" }));
  const p = c.pickers;
  out.push(row("backdata:aix_pickers:keyed", pct(p.keyed, p.base), p.base, { unit: "%", aix_turns: p.aixTurns, keyed: p.keyed, empty: p.empty, unjoined: p.unjoined, none_before: p.noneBefore, no_row: p.noRow, unknown: p.unknown, note: "AIX の番（9/27 の picker_choices より前・ボタンの分からない番を除く）のうちボタン＋ピッカーの鍵がある割合。unjoined＝turn-pickers につながらない番（鎖が止まると増える）" }));
  return out;
}

// 流れの点検の赤（落ちた時）は scripts/lib/backdata-red.ts（流れの点検が軽く読めるよう import を持たない）
export const BACKDATA_OUTCOME_STAGES: readonly OutcomeStage[] = ["won", "applied", "viewed", "viewing_set", "lost", "stalled", "open"];
