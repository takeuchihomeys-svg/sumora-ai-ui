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
//
// 2026-12-26 昼 作業員W2（台帳 #745「…＋2手先の当たりの物差し」・統括役 12/26 08:3x「#878 の direction_detail（申込までの残り・2手先3手先の駅）につなぐ」）:
//   表の版 @5 の direction_detail.plan（その番の時点の逆算の計画）と later（実際に変わった駅）を数える backdata:plan:filled・backdata:plan:hit2 を足した。
//   理解の書面 ① 形: 順に行う手（埋まり → … → ピッカー の次に1つ）。赤は backdata-red.ts の分かれ道に1つ（今の版の行で計画が埋まらない）。
//   ② 前提: 埋まりの分母は今の版（@5）で埋めた行のうち、駅が申込の手前の本線で分かれ道でない行（材料も brain-core でこの番だけ作る）。古い版の行は分母に入れない
//      （埋め直す前の朝に赤にしない）。2手先の当たりは版を問わず plan と later のある行の全部（毎晩の route:backplan_thick_hit2 と同じ thickHitsOf・
//      照らしの json の60日でなく表の全部・申込準備と申込は同じ「申込へ」）。例外: 分母 0 の日は当たりの行を書かない（0% と読ませない）。
//   ③ 入れ物: quality_daily の2行（value・n・detail に1手先・3駅のどれか・道ごと）。流れの点検は backdata:% を全部読むので読む側は直さない。
//   ④ 言い直し: 「材料と同じ逆算の計画が竹内さんの番の表に入っているか、その2手先が竹内さんの会話で当たったかを毎朝数える」。
import { matchRowsToTurns, turnKeyMs } from "./rag-vector-compare";
import { BACKDATA_COLS, BACKDATA_VERSION, episodeOf, outcomeOf, type BdDeal, type OutcomeStage } from "./turn-backdata";
import { planHitsOf, TURN_BACKPLAN_VERSION, type PlanHits } from "./turn-backplan";
import { MAIN_ROUTE } from "../../app/lib/apply-route-map";
import { DIGEST_SINCE, GRASP_DICT_VERSION } from "../../app/lib/grasp-dictionary";
import { pressCheckPasses, type NowButtonSummary, type PressCheck } from "../../app/lib/now-button";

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
  /** 逆算の計画（#745）: eligible＝今の版の行で駅が申込の手前の本線・分かれ道でない行・filled＝そのうち計画がある行・outlook＝間に合い方の札の数・hits＝2手先の当たり（全部の行） */
  plan: { eligible: number; filled: number; outlook: Record<string, number>; hits: PlanHits };
};
/** 逆算の計画の数え（純関数） */
export function planCheckOf(rows: ReadonlyArray<Pick<CheckRow, "backdata_src" | "route_node" | "route_branch" | "direction" | "direction_detail">>): BackdataCheck["plan"] {
  const planOf = (r: Pick<CheckRow, "direction_detail">) => {
    const dd = r.direction_detail && typeof r.direction_detail === "object" ? (r.direction_detail as { plan?: unknown }) : null;
    return dd?.plan && typeof dd.plan === "object" ? (dd.plan as { outlook?: unknown }) : null;
  };
  const cur = rows.filter((r) => String(r.backdata_src ?? "").startsWith(`${BACKDATA_VERSION}|`));
  // 申込以降の番（向き 申込以降）は作らない番＝分母に入れない（12/26 昼の表では申込以降の 247行は駅が空＝もともと入らない・駅が残る写しの時の守り）
  const eligible = cur.filter((r) => !!r.route_node && PRE_APPLY_NODES.has(String(r.route_node)) && !r.route_branch && String(r.direction ?? "") !== "申込以降");
  const outlook: Record<string, number> = {};
  let filled = 0;
  for (const r of eligible) { const p = planOf(r); if (!p) continue; filled++; const k = String(p.outlook ?? "(空)"); outlook[k] = (outlook[k] ?? 0) + 1; }
  return { eligible: eligible.length, filled, outlook, hits: planHitsOf(rows) };
}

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

// 2026-12-26 10時台 作業員W2（#878・柱5・統括役 12/26 10:2x「dry の結果は、4本の行に効く数（③温度・⑤見込みの空き・手の反応の「その他」の割合）も一緒に work_log に」）:
//   RELATION_DEEP/MORE/PROMISE/REPLY_SPEED の4本を pct:50 に上げる前の確かめに、表の5つのメーター（direction_detail.meters・scripts/lib/turn-meters.ts）を数える。
//   数えるだけ（quality_daily には書かない・赤は無い・BackdataCheck の形も変えない＝audit-backdata-daily が別に呼んで1行で出す・dry でも出る）。
//   理解の書面 ① 形: 順に行う手（メーターのある行を選ぶ → ③温度の札 → ⑤見込みの空き → ④手の反応の足し合わせ）。分かれ道なし。
//   ② 前提: 分母はメーターのある行（申込以降・送信より前の通が無い番は meters が null＝入れない）。版（meters.v）も数えて出す（古い版が混ざる朝を見分ける）。
//      ③温度の「無し」＝temp が無いか、今の束の温度（t）が無い行（申込の近さ・流れの合図だけの行も 無し＝行に「今の束」が出ない）。⑤見込みの空き＝prospect が null の行（内覧済みでも追客3回無視でもない）。
//   ③ 入れ物: 数だけの型 MeterCheck（札の中身・お客様の言葉は持たない）。④ 言い直し: 「関係の4本の行の材料になる温度・見込み・手の反応が、表の行でどれだけ空か・その他か」を毎朝の点検で見る。
export type MeterCheck = {
  withMeters: number; versions: Record<string, number>;
  temp: Record<string, number>; tempNone: number; apply: Record<string, number>;
  prospect: Record<string, number>; prospectEmpty: number;
  react: { moved: number; stopped: number; silent: number; other: number; total: number };
};
/** 表の5つのメーターの数え（純関数・数だけ） */
export function meterCheckOf(rows: ReadonlyArray<Pick<CheckRow, "direction_detail">>): MeterCheck {
  const out: MeterCheck = { withMeters: 0, versions: {}, temp: {}, tempNone: 0, apply: {}, prospect: {}, prospectEmpty: 0, react: { moved: 0, stopped: 0, silent: 0, other: 0, total: 0 } };
  const inc = (o: Record<string, number>, k: string) => { o[k] = (o[k] ?? 0) + 1; };
  const num = (x: unknown) => (typeof x === "number" && Number.isFinite(x) && x > 0 ? x : 0);
  const str = (x: unknown) => (typeof x === "string" && x ? x : null);
  for (const r of rows) {
    const dd = r.direction_detail && typeof r.direction_detail === "object" ? (r.direction_detail as { meters?: unknown }) : null;
    const m = dd?.meters && typeof dd.meters === "object" ? (dd.meters as { v?: unknown; temp?: unknown; prospect?: unknown; acts?: unknown }) : null;
    if (!m) continue;
    out.withMeters++;
    inc(out.versions, str(m.v) ?? "(版なし)");
    const tp = m.temp && typeof m.temp === "object" ? (m.temp as { t?: unknown; apply?: unknown }) : null;
    const t = str(tp?.t);
    if (t) inc(out.temp, t); else out.tempNone++;
    const ap = str(tp?.apply);
    if (ap) inc(out.apply, ap);
    const p = m.prospect && typeof m.prospect === "object" ? (m.prospect as { tier?: unknown; drop?: unknown }) : null;
    if (!p) out.prospectEmpty++;
    else inc(out.prospect, str(p.tier) ?? (str(p.drop) ? "外す" : "(札なし)"));
    for (const a of Array.isArray(m.acts) ? m.acts : []) {
      if (!a || typeof a !== "object") continue;
      const x = a as { moved?: unknown; stopped?: unknown; silent?: unknown; other?: unknown };
      out.react.moved += num(x.moved); out.react.stopped += num(x.stopped); out.react.silent += num(x.silent); out.react.other += num(x.other);
    }
  }
  out.react.total = out.react.moved + out.react.stopped + out.react.silent + out.react.other;
  return out;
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
  return { rows: rows.length, filled: filledRows.length, oldVersion, fill, coverage, freshDays, tableLagDays, mismatch: { outcomeDrift, afterApply, viewedNoViewing, stageAfterApply, checked }, grasp, pickers: pickerCheckOf(rows), plan: planCheckOf(rows) };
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
  // #745: 逆算の計画の埋まり（今の版の行だけ）と2手先の当たり（全部の行・分母 0 の日は書かない）
  const pl = c.plan;
  out.push(row("backdata:plan:filled", pct(pl.filled, pl.eligible), pl.eligible, { unit: "%", filled: pl.filled, version: TURN_BACKPLAN_VERSION, outlook: pl.outlook, note: "今の版で埋めた行のうち駅が申込の手前の本線・分かれ道でない行で、その番の時点の逆算の計画がある割合" }));
  const h = pl.hits;
  if (h.all.n2 > 0) {
    const byPath = Object.fromEntries(Object.entries(h.byPath).map(([k, x]) => [k, { hit2: pct(x.h2, x.n2), n2: x.n2 }]));
    out.push(row("backdata:plan:hit2", pct(h.all.h2, h.all.n2), h.all.n2, { unit: "%", hit2: h.all.h2, hit1: pct(h.all.h1, h.all.n1), n1: h.all.n1, in3: pct(h.all.in3, h.all.n2), by_path: byPath, rows: h.rows, note: "表の全部の行で、その番の計画の2手先（太い道）が2つ目に変わった駅と合った割合（申込準備と申込は同じ・正本 backplan-hit.thickHitsOf・毎晩の route:backplan_thick_hit2 は照らしの json の60日）" }));
  }
  const p = c.pickers;
  out.push(row("backdata:aix_pickers:keyed", pct(p.keyed, p.base), p.base, { unit: "%", aix_turns: p.aixTurns, keyed: p.keyed, empty: p.empty, unjoined: p.unjoined, none_before: p.noneBefore, no_row: p.noRow, unknown: p.unknown, note: "AIX の番（9/27 の picker_choices より前・ボタンの分からない番を除く）のうちボタン＋ピッカーの鍵がある割合。unjoined＝turn-pickers につながらない番（鎖が止まると増える）" }));
  return out;
}

// ─── #1826 今のボタンで読んだ印（scripts/now-button-label.ts の now-button-summary.json・数だけ・本文なし）─────────────────
//   2026-12-26 作業員W2（台帳 #1826 の済みの線「毎朝 backdata:now_button:* の1行」・統括役 12/26 11時台「明朝の報告に「ウ」の番の数を1行」）:
//   形: 順に行う手（夜に印 → 朝にここで数を行にする）。前提: 夜の印のファイルが無い日・古い日（NOW_BUTTON_STALE_DAYS より前）は行を書かない（古い数を今日の数と読ませない）。
//   入れ物: quality_daily の行（印ごとの数・押した番での当たり）。流れの点検（backdata-red）はこの行を読まない＝赤の分かれ道は増やさない
export type NowButtonSummaryFile = { at?: string | null; version?: string | null; summary?: NowButtonSummary | null; inScope?: NowButtonSummary | null; check?: PressCheck | null; llm?: { applied?: boolean; calls?: number; usd?: number } | null };
export const NOW_BUTTON_STALE_DAYS = 3;
export function nowButtonQualityRows(f: NowButtonSummaryFile | null | undefined, day: string, nowMs: number): QualityRow[] {
  const s = f?.summary, c = f?.check;
  const atMs = Date.parse(String(f?.at ?? ""));
  if (!s || !c || !Number.isFinite(atMs) || nowMs - atMs > NOW_BUTTON_STALE_DAYS * D) return [];
  const si = f?.inScope ?? null;
  const top = (m: Record<string, number>, k: number) => Object.fromEntries(Object.entries(m).sort((a, b) => b[1] - a[1]).slice(0, k));
  const base = { version: f?.version ?? s.version, at: f?.at ?? null };
  const row = (metric: string, value: number, n: number, detail: Record<string, unknown>): QualityRow => ({ day, metric, scope: "all", value, n, source: BACKDATA_CHECK_SOURCE, detail: { ...base, ...detail } });
  const out: QualityRow[] = [
    row("backdata:now_button:labeled", s.turns, s.turns, { unit: "番", by_label: s.byLabel, in_scope: si?.byLabel ?? null, note: "竹内さんの番（全部の記録）を今のボタンで読んだ印の数（ア 押した・イ ボタンがあったのに手打ち・ウ ボタンが無かった頃の手打ち・エ 返信・迷う）" }),
    row("backdata:now_button:u", s.byLabel.ウ, s.turns, { unit: "番", in_scope: si?.byLabel.ウ ?? null, keys: top(s.uKeys, 8), by_picker: s.uByPicker, note: "ボタン（ピッカー）がまだ無かった頃の手打ち＝今ならこのボタン×ピッカー" }),
    row("backdata:now_button:i", s.byLabel.イ, s.turns, { unit: "番", in_scope: si?.byLabel.イ ?? null, keys: top(s.iKeys, 8), before_record: s.iBeforeRecord, note: "ボタンがあったのに手打ち（一致の数え方 c932b191 は変えない＝外れのまま）" }),
    row("backdata:now_button:torn", s.byLabel.迷う, s.turns, { unit: "番", in_scope: si?.byLabel.迷う ?? null, llm_applied: f?.llm?.applied ?? false, note: "決まりの読みで割れた番（夜の DeepSeek の答えが門を通った時だけ印に入る）" }),
  ];
  if (c.decided > 0) out.push(row("backdata:now_button:press_hit", pct(c.sameStrict, c.decided), c.decided, { unit: "%", n: c.n, decided: c.decided, same_strict: c.sameStrict, torn: c.torn, torn_has_truth: c.tornHasTruth, missed: c.missed, gate: pressCheckPasses(c), note: "竹内さんが押した番の AIX の文を手打ちとして読み、押したボタンとちょうど同じだった割合（門 90%・決まった 30 以上）" }));
  return out;
}

// 流れの点検の赤（落ちた時）は scripts/lib/backdata-red.ts（流れの点検が軽く読めるよう import を持たない）
export const BACKDATA_OUTCOME_STAGES: readonly OutcomeStage[] = ["won", "applied", "viewed", "viewing_set", "lost", "stalled", "open"];
