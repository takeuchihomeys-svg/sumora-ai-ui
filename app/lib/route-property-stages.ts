// app/lib/route-property-stages.ts — 物件ごとの段（番の時刻 T より前の記録だけ・純関数・DB/LLM なし）
//
// 2026-12-28 作業員W1（台帳 #1971＝#657 の子・統括役 12/28 05時台「物件ごとの段は W1・番の時刻より前の記録だけで、生きている物件ごとの段の一覧を返す純関数」・理解の書面4点 OK）:
//   形は「並行」: 1つの会話の中で、物件ごとに別々の所まで進む（同時に2つ以上）。地図（会話に駅1つ・apply-route-map）は変えない。
//   駅の横に「生きている物件ごとの段」を並べるための一覧を作るだけ（一手を決めるのはブレイン・9eb6aa9c。駅を上書きしない）。
//   全部の記録（竹内さんの番 1,578・318会話）で、生きている段2以上の物件がある番 431 のうち段が違う物件が2つ以上 114番／30会話（32.6%）・並行の提案 296番。
// 段: 1 送った（sent_properties）／2 見積（AIX estimate_sheet の物件名）／3 内覧の調整・予定（AIX viewing_invite・meeting_place の物件名・内覧の記録で内覧の時刻より前・流れた内覧）
//     ／4 内覧後（内覧の記録で内覧の時刻を過ぎた・流れていない）／5 申込（申込の記録）。物件の段はその物件の記録の一番上。
//   内覧の当日（統括役 12/28 ①）: 時刻がある時は時刻の前が 3・時刻から 4。時刻が無い時はその日いっぱい 3・次の日の0時から 4（当日の夜に済んだかは分からない＝進めない側に倒す）。
// 生きている: その物件の一番新しい記録が T の前30日以内（ちょうど30日前は内＝route-station-misread の WINDOW_MS と同じ線・統括役 12/28 ③）。内覧の予定が T より先なら生きている。
// 例外（混ぜない）: 物件名の無い AIX・内覧の記録は段を付けず noNameAix／noNameViewing に数える（読み違いに混ぜない・月ごとの1行）。
//   送った物件の名前に合わない名前は別の鍵のまま（matched=false）。記録が無い（最初の客）→ 空の一覧。時刻が読めない記録は使わない。
//   T より後の記録は使わない（統括役 12/28 ②: T の後にしか記録の無い物件は一覧に出ない）。取消の内覧は使わない。
//   at が null の記録は「T の時にもう分かっている」とみなす（本番の材料＝今より前の記録だけを読んだ行。内覧の行は作られた時刻を読んでいない）。
// 物件名は返さない（鍵だけ）。材料に出す時は呼ぶ側が、もう材料に出ている送った物件の名前に戻す。
//   例外（2026-12-28 統括役 8時台・見つけ①）: 送った物件に合わない鍵は、見積の AIX の名前の並びの番号と同じ item_index でつながる見積の記録の物件名だけ label に返す
//   （つながりは AIX の id＝見積の記録の aix_usage_log_id・名前どうしのあいまいな一致はしない・見積の記録の名前は【送った御見積書】でもう材料に出ている）。
import { MISREAD_METRIC } from "./route-station-misread";

export type PropertyStage = 1 | 2 | 3 | 4 | 5;
export const PROPERTY_STAGE_JA: Record<PropertyStage, string> = { 1: "送った", 2: "見積", 3: "内覧の調整・予定", 4: "内覧後", 5: "申込" };
/** 段を付ける AIX（物件名 property_names を持つ物）。読む側の台本もこの一覧で絞る（決まりを2つ作らない） */
export const STAGE_AIX: Readonly<Record<string, PropertyStage>> = { estimate_sheet: 2, viewing_invite: 3, meeting_place: 3 };
/** 生きている線（日）。ちょうどこの日数前は内 */
export const PROPERTY_ALIVE_DAYS = 30;
export type StageRecord =
  | { kind: "sent"; name: string | null; at: string | null }
  /** estNames: 見積の AIX の i 番目の名前に、同じ AIX の id・同じ item_index でつながる見積の記録の物件名（i 番目に置く・無ければ持たない） */
  | { kind: "aix"; aixType: string | null; names: readonly string[] | null; at: string | null; estNames?: ReadonlyArray<string | null | undefined> | null }
  | { kind: "viewing"; name: string | null; scheduledDate: string | null; scheduledTime?: string | null; status: string | null; at: string | null }
  | { kind: "applied"; name: string | null; at: string | null };
/** label: 送った物件に合わない鍵（matched=false）に、見積の記録の id のつながりで付いた物件名（あいまいな一致はしない・無ければ持たない） */
export type PropertyStageRow = { key: string; stage: PropertyStage; lastAt: number; matched: boolean; label?: string };
export type PropertyStagesAt = {
  /** 生きている物件（段の高い順・同じ段は新しい順） */
  alive: PropertyStageRow[];
  /** 生きている物件の一番上の段（無ければ null） */
  top: PropertyStage | null;
  /** 段2以上の生きている物件が2つ以上あり、段が違う（並行で進む物件の段が混ざる） */
  mixed: boolean;
  /** 物件名の無い記録（T の前30日・内覧は予定が先の物も） */
  noNameAix: number;
  noNameViewing: number;
  /** 名前の無い記録の一番上の段（AIX／内覧で別に・無ければ null）。生きている物件の段より上なら、その番の一番上の段は分からない */
  noNameAixTop: PropertyStage | null;
  noNameViewingTop: PropertyStage | null;
  /** 生きている物件のうち、送った物件の名前に合わない鍵の数 */
  unmatched: number;
};

const DAY = 864e5;
const CANCELED_RE = /cancel|取消|キャンセル/i;
const LAPSED_RE = /lapsed|流れ/i;
/** 物件名を鍵にする（空白・中黒・括弧の中・末尾の部屋番号を落とす）。空なら "" */
export function propertyKeyOf(name: string | null | undefined): string {
  return String(name ?? "").normalize("NFKC").replace(/[\s　・･]/g, "").replace(/[（(][^）)]*[）)]/g, "").replace(/\d{2,4}号?室?$/, "").replace(/号室$/, "").toLowerCase();
}
const sameKey = (a: string, b: string) => a.length >= 3 && b.length >= 3 && (a === b || a.includes(b) || b.includes(a));
/** "YYYY-MM-DD…" → その日の JST 0時（読めなければ NaN） */
const ymdStart = (ymd: string | null | undefined) => { const m = String(ymd ?? "").match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) - 9 * 3600e3 : NaN; };
/** 内覧が済んだとみなす時刻（時刻あり＝その時刻・無し＝次の日の JST 0時）。日が読めなければ NaN */
export function viewingDoneAt(scheduledDate: string | null | undefined, scheduledTime?: string | null): number {
  const d = ymdStart(scheduledDate);
  if (!Number.isFinite(d)) return NaN;
  const m = String(scheduledTime ?? "").match(/^(\d{1,2}):(\d{2})/);
  return m && Number(m[1]) < 24 ? d + Number(m[1]) * 3600e3 + Number(m[2]) * 60e3 : d + DAY;
}

/** 番の時刻 T（ms）より前の記録だけで、生きている物件ごとの段を返す */
export function propertyStagesAt(T: number, recs: ReadonlyArray<StageRecord>, windowDays = PROPERTY_ALIVE_DAYS): PropertyStagesAt {
  const win = windowDays * DAY;
  const timeOf = (at: string | null) => (at == null ? null : Date.parse(at));
  const before = (at: string | null) => { const t = timeOf(at); return t === null || (Number.isFinite(t) && t < T); };
  const sentKeys: string[] = [];
  for (const r of recs) if (r.kind === "sent" && before(r.at)) { const k = propertyKeyOf(r.name); if (k && !sentKeys.includes(k)) sentKeys.push(k); }
  const by = new Map<string, { stage: PropertyStage; lastAt: number; matched: boolean }>();
  /** 置いた鍵を返す（名前が空なら null） */
  const put = (name: string | null, stage: PropertyStage, lastAt: number, isSent: boolean): string | null => {
    const k0 = propertyKeyOf(name);
    if (!k0) return null;
    const c = isSent ? k0 : sentKeys.find((s) => sameKey(s, k0)) ?? null;
    const key = c ?? k0, cur = by.get(key);
    by.set(key, { stage: Math.max(cur?.stage ?? 1, stage) as PropertyStage, lastAt: Math.max(cur?.lastAt ?? -Infinity, lastAt), matched: (cur?.matched ?? true) && (isSent || !!c) });
    return key;
  };
  // 2026-12-28 作業員W1（#1971・統括役 12/28 8時台「見積の記録に物件の id がある物だけ、その記録の物件名を使う・あいまいな一致はしない」）:
  //   送った物件に合わない鍵に、その鍵を作った見積の AIX の i 番目の名前と同じ AIX の id・同じ item_index の見積の記録の物件名を付ける（新しい順に最初の1つ）
  const labels = new Map<string, string>();
  let noNameAix = 0, noNameViewing = 0, noNameAixTop: PropertyStage | null = null, noNameViewingTop: PropertyStage | null = null;
  const hi = (a: PropertyStage | null, b: PropertyStage) => (a === null || b > a ? b : a);
  for (const r of recs) {
    if (!before(r.at)) continue;
    const at = timeOf(r.at);
    if (r.kind === "sent" || r.kind === "applied") {
      if (at !== null && Number.isFinite(at)) put(r.name, r.kind === "sent" ? 1 : 5, at, r.kind === "sent");
    } else if (r.kind === "aix") {
      const st = STAGE_AIX[String(r.aixType ?? "")];
      if (!st || at === null || !Number.isFinite(at)) continue;
      // 名前の並びの番号（i）は空の名前を除く前の番号のまま（見積の記録の item_index と同じ並び）
      const names = (r.names ?? []).map((n, i) => ({ n, i })).filter((x) => propertyKeyOf(x.n));
      if (!names.length) { if (T - at <= win) { noNameAix++; noNameAixTop = hi(noNameAixTop, st); } continue; }
      for (const { n, i } of names) {
        const key = put(n, st, at, false), lb = String(r.estNames?.[i] ?? "").trim();
        if (key && lb && !labels.has(key)) labels.set(key, lb); // 使うのは送った物件に合わない鍵だけ（下の alive で matched を見る）
      }
    } else {
      const status = String(r.status ?? "");
      if (CANCELED_RE.test(status)) continue;
      const doneAt = viewingDoneAt(r.scheduledDate, r.scheduledTime);
      if (!Number.isFinite(doneAt)) continue;
      const st: PropertyStage = T >= doneAt && !LAPSED_RE.test(status) ? 4 : 3;
      const dayStart = ymdStart(r.scheduledDate);
      const last = Math.max(at !== null && Number.isFinite(at) ? at : -Infinity, dayStart);
      if (!put(r.name, st, last, false) && T - last <= win) { noNameViewing++; noNameViewingTop = hi(noNameViewingTop, st); }
    }
  }
  const alive: PropertyStageRow[] = [...by.entries()].filter(([, v]) => T - v.lastAt <= win)
    .map(([key, v]) => { const lb = v.matched ? undefined : labels.get(key); return lb ? { key, ...v, label: lb } : { key, ...v }; })
    .sort((a, b) => b.stage - a.stage || b.lastAt - a.lastAt);
  const hiStages = new Set(alive.filter((a) => a.stage >= 2).map((a) => a.stage));
  return {
    alive, top: alive[0]?.stage ?? null, mixed: alive.filter((a) => a.stage >= 2).length >= 2 && hiStages.size >= 2,
    noNameAix, noNameViewing, noNameAixTop, noNameViewingTop, unmatched: alive.filter((a) => !a.matched).length,
  };
}

// ─── 記録だけの物差し（駅と、一番進んだ生きている物件の段の食い違い）───
//   段ごとに「その段で居てよい駅」。段1（送った）は手前を問わない（並行の提案・探し直しで物件ピックアップ等に居る事がある）。
const ORDER = ["inquiry", "hearing", "pickup", "proposing", "interested", "estimate", "viewing_arrange", "viewing_scheduled", "viewed", "apply_prep", "applying"] as const;
type Station = (typeof ORDER)[number];
const STAGE_STATIONS: Readonly<Record<PropertyStage, { from: Station | null; to: Station }>> = {
  1: { from: null, to: "interested" },
  2: { from: "estimate", to: "estimate" },
  3: { from: "viewing_arrange", to: "viewing_scheduled" },
  4: { from: "viewed", to: "apply_prep" },
  5: { from: "applying", to: "applying" },
};
export type StationStageGap = "ok" | "behind" | "ahead" | "no_stage";
/** 駅（会話に1つ）と、一番進んだ生きている物件の段の食い違い。分かれ道が開いている番・駅の無い番は数えない（null）。
 *  生きている物件が無い時: 物件の提案より前の駅（問い合わせ・条件ヒアリング・物件ピックアップ＝まだ送っていない）は ok・提案から先の駅は no_stage（送った記録が無い） */
export function stationStageGapOf(node: string | null | undefined, branch: string | null | undefined, top: PropertyStage | null): StationStageGap | null {
  const i = node ? (ORDER as readonly string[]).indexOf(node) : -1;
  if (i < 0 || branch) return null;
  if (top === null) return i < ORDER.indexOf("proposing") ? "ok" : "no_stage";
  const r = STAGE_STATIONS[top];
  if (r.from && i < ORDER.indexOf(r.from)) return "behind";
  if (i > ORDER.indexOf(r.to)) return "ahead";
  return "ok";
}

// ─── 全部の記録の物差し（2026-12-28 作業員W1・#1971・記録だけ・LLM 0）: 竹内さんの番ごとに propertyStagesAt を通し、駅と段の食い違いを数える ───
//   名前は route:station_misread の頭の下（物差しを割らない＝帳面 T5・統括役 12/28）。ブレインの判断も駅も変えない（9eb6aa9c）。
/** 物差しの頭（route:station_misread:property） */
export const PROPERTY_STAGE_METRIC = `${MISREAD_METRIC}:property`;
export type StageTurnRow = { conversation_id: string; turn_at: string; route_node: string | null; route_branch: string | null };
export type SentPropertyRow = { conversation_id: string | null; property_name: string | null; sent_at: string | null };
export type StageAixRow = { conversation_id: string | null; aix_type: string | null; created_at: string | null; property_names: readonly string[] | null };
export type StageViewingRow = { conversation_id: string | null; property_name: string | null; scheduled_date: string | null; scheduled_time: string | null; status: string | null; created_at: string | null };
export type AppliedRow = { conversation_id: string | null; property_name: string | null; applied_at: string | null };
/** 表の行 → 会話ごとの記録。時刻の無い行は使わない（全部の記録では「いつ分かったか」が分からない物を T の前に入れない＝at が null の「もう分かっている」は本番の材料だけ） */
export function stageRecordsByConvOf(m: { sent?: ReadonlyArray<SentPropertyRow>; aix?: ReadonlyArray<StageAixRow>; vis?: ReadonlyArray<StageViewingRow>; applied?: ReadonlyArray<AppliedRow> }): Map<string, StageRecord[]> {
  const by = new Map<string, StageRecord[]>();
  const add = (c: string | null, r: StageRecord) => { if (!c || !r.at) return; const a = by.get(c); if (a) a.push(r); else by.set(c, [r]); };
  for (const s of m.sent ?? []) add(s.conversation_id, { kind: "sent", name: s.property_name, at: s.sent_at });
  for (const a of m.aix ?? []) add(a.conversation_id, { kind: "aix", aixType: a.aix_type, names: a.property_names, at: a.created_at });
  for (const v of m.vis ?? []) add(v.conversation_id, { kind: "viewing", name: v.property_name, scheduledDate: v.scheduled_date, scheduledTime: v.scheduled_time, status: v.status, at: v.created_at });
  for (const d of m.applied ?? []) add(d.conversation_id, { kind: "applied", name: d.property_name, at: d.applied_at });
  return by;
}
export type PropertyStageMetricRow = { metric: string; value: number | null; n: number; detail?: Record<string, unknown> };
type MonthCount = { n: number; noname: number; noname_viewing: number; no_stage: number; judged: number; gap: number };
const ymJst = (ms: number) => { const j = new Date(ms + 9 * 3600e3); return `${j.getUTCFullYear()}-${String(j.getUTCMonth() + 1).padStart(2, "0")}`; };
/** 毎朝の行（駅のある番＝駅あり・分かれ道なし）:
 *  <頭>            … 段で照らせた番（生きている物件の段がある・名前の無い AIX が無い）のうち、駅が段と食い違う（手前＋先）割合（%）。n は照らせた番
 *                    （物件がまだ無い提案より前の駅の番は照らす物が無いので数えない＝分母を薄めない）
 *  <頭>:behind／:ahead … 駅が段より手前／先の件数
 *  <頭>:single     … 食い違いのうち生きている物件が1つ（並行の提案で説明できない＝本当の読み違いの候補）
 *  <頭>:mixed      … 食い違いのうち段が混ざる番（段2以上の物件が2つ以上で段が違う）
 *  <頭>:no_stage   … 駅が物件の提案から先なのに生きている物件が無い番（送った記録が無い＝材料の欠け）。n は駅のある番
 *  <頭>:noname_aix … 段を付ける AIX（見積・内覧調整・待ち合わせ）に物件名が無く、その段が生きている物件の段より上＝一番上の段が分からない番（食い違いに混ぜない）。
 *                    値は今月（JST）の数・n は今月の駅のある番・detail.byMonth に月ごとの数（T9×AIX は統括役が当てる）。名前の無い AIX の段が上でなければふつうに照らす
 *  <頭>:noname_viewing … 同じ事を物件名の無い内覧の記録で（AIX の行の後に数える・n は駅のある番）
 */
export function propertyStageMetricRowsOf(turns: ReadonlyArray<StageTurnRow>, recsByConv: ReadonlyMap<string, ReadonlyArray<StageRecord>>, nowMs: number): PropertyStageMetricRow[] {
  let located = 0, judged = 0, behind = 0, ahead = 0, single = 0, mixed = 0, noStage = 0, noNameVis = 0;
  const byMonth: Record<string, MonthCount> = {};
  for (const t of turns) {
    const T = Date.parse(t.turn_at);
    if (!Number.isFinite(T)) continue;
    const st = propertyStagesAt(T, recsByConv.get(t.conversation_id) ?? []);
    const gap = stationStageGapOf(t.route_node, t.route_branch, st.top);
    if (gap === null) continue;
    located++;
    const mo = (byMonth[ymJst(T)] ??= { n: 0, noname: 0, noname_viewing: 0, no_stage: 0, judged: 0, gap: 0 });
    mo.n++;
    const up = (x: PropertyStage | null) => x !== null && (st.top === null || x > st.top);
    if (up(st.noNameAixTop)) { mo.noname++; continue; }
    if (up(st.noNameViewingTop)) { noNameVis++; mo.noname_viewing++; continue; }
    if (st.top === null) { if (gap === "no_stage") { noStage++; mo.no_stage++; } continue; }
    judged++; mo.judged++;
    if (gap === "ok") continue;
    mo.gap++;
    if (gap === "behind") behind++; else ahead++;
    if (st.alive.length === 1) single++;
    if (st.mixed) mixed++;
  }
  const month = ymJst(nowMs), cur = byMonth[month] ?? { n: 0, noname: 0, noname_viewing: 0, no_stage: 0, judged: 0, gap: 0 };
  const H = PROPERTY_STAGE_METRIC;
  return [
    { metric: H, value: judged ? Math.round(((behind + ahead) / judged) * 1000) / 10 : null, n: judged },
    { metric: `${H}:behind`, value: behind, n: judged },
    { metric: `${H}:ahead`, value: ahead, n: judged },
    { metric: `${H}:single`, value: single, n: judged },
    { metric: `${H}:mixed`, value: mixed, n: judged },
    { metric: `${H}:no_stage`, value: noStage, n: located },
    { metric: `${H}:noname_aix`, value: cur.noname, n: cur.n, detail: { month, byMonth } },
    { metric: `${H}:noname_viewing`, value: noNameVis, n: located },
  ];
}

// ─── 本番の材料の1行（2026-12-28 作業員W1・#1971 ③・PROPERTY_STAGE_LINE 既定 off・route-map-extras が呼ぶ・DB は読まない）───
//   brain-core が今もう読んでいる行（送った物件 sentProps・AIX の記録 aixLogs・内覧の記録 viewingHistoryRows）をそのまま受け取って段を作る。
//   内覧の行は作られた時刻を読んでいない＝at null（今の番の時にもう分かっている）。共有だけの物件（お客様が送ってきた物）は「送った」に入れない。
//   事実だけ（どの物件の話か・一手はブレインが会話を読んで決める＝9eb6aa9c）。駅は会話に1つのまま（地図の形は変えない）。
//   2026-12-28 作業員W1（統括役 12/28 8時台・見つけ①）: 見積の記録のつながり（est）だけは on の時に route-property-stages-server が読む
//     （見積の記録の aix_usage_log_id＝見積の AIX の id・item_index＝その AIX の名前の並びの番号。AIX の行は id を読んでいないので、つながる AIX の作られた時刻で同じ行を探す）。
export type LiveSentRow = { property_name: string | null; sent_at: string | null; shared_only?: boolean | null };
export type LiveAixRow = { aix_type: string | null; created_at: string | null; property_names?: readonly string[] | null };
export type LiveViewingRow = { property_name?: string | null; scheduled_date: string | null; scheduled_time?: string | null; status: string | null };
/** 見積の記録1行と、つながる見積の AIX（aix_usage_log_id）の作られた時刻 */
export type LiveEstimateLink = { aix_at: string | null; item_index: number | null; property_name: string | null };
/** 見積の AIX の行（estimate_sheet）の名前の並びに合わせた、見積の記録の物件名（作られた時刻が同じ AIX の記録だけ・無ければ null） */
export function estNamesOf(a: LiveAixRow, est: ReadonlyArray<LiveEstimateLink> | null | undefined): (string | null)[] | null {
  if (a.aix_type !== "estimate_sheet" || !est?.length) return null;
  const t = Date.parse(a.created_at ?? "");
  if (!Number.isFinite(t)) return null;
  const out: (string | null)[] = [];
  for (const e of est) {
    const i = e.item_index, nm = String(e.property_name ?? "").trim();
    if (typeof i === "number" && Number.isInteger(i) && i >= 0 && i < 50 && nm && Date.parse(e.aix_at ?? "") === t) out[i] ??= nm;
  }
  return out.length ? Array.from(out, (x) => x ?? null) : null;
}
export function stageRecordsOfLive(m: { sent?: ReadonlyArray<LiveSentRow> | null; aix?: ReadonlyArray<LiveAixRow> | null; vis?: ReadonlyArray<LiveViewingRow> | null; est?: ReadonlyArray<LiveEstimateLink> | null }): StageRecord[] {
  const out: StageRecord[] = [];
  for (const s of m.sent ?? []) if (!s.shared_only) out.push({ kind: "sent", name: s.property_name, at: s.sent_at });
  for (const a of m.aix ?? []) {
    if (!STAGE_AIX[String(a.aix_type ?? "")]) continue;
    const estNames = estNamesOf(a, m.est);
    out.push(estNames ? { kind: "aix", aixType: a.aix_type, names: a.property_names ?? null, at: a.created_at, estNames } : { kind: "aix", aixType: a.aix_type, names: a.property_names ?? null, at: a.created_at });
  }
  for (const v of m.vis ?? []) out.push({ kind: "viewing", name: v.property_name ?? null, scheduledDate: v.scheduled_date, scheduledTime: v.scheduled_time ?? null, status: v.status, at: null });
  return out;
}
/** 1行に名前で並べる物件の数（段2以上を段の高い順に） */
export const PROPERTY_STAGE_LINE_MAX = 4;
/** 地図の文に足す1行（段2以上の生きている物件がある時だけ・無ければ ""）。名前は送った物件の名前（もう材料に出ている）に戻す・
 *  送った物件に合わない物は、見積の記録の id のつながりで付いた名前（label・【送った御見積書】と同じ記録の物件名）だけ出し、無ければ名前を出さない */
export function propertyStagesLine(st: PropertyStagesAt, sentNames: ReadonlyArray<string | null>): string {
  if ((st.top ?? 0) < 2) return "";
  const nameOf = (key: string) => sentNames.find((n) => propertyKeyOf(n) === key) ?? null;
  const hiAll = st.alive.filter((a) => a.stage >= 2), hi = hiAll.slice(0, PROPERTY_STAGE_LINE_MAX);
  const parts = hi.map((a) => `${(a.matched ? nameOf(a.key) : a.label) || "（送った一覧に無い物件）"}＝${PROPERTY_STAGE_JA[a.stage]}`);
  const sentOnly = st.alive.filter((a) => a.stage === 1).length, more = hiAll.length - hi.length;
  const rest = [more > 0 ? `ほか段の進んだ物件 ${more}件` : "", sentOnly > 0 ? `ほか送っただけ ${sentOnly}件` : ""].filter(Boolean).join("・");
  const unknown = [st.noNameAixTop, st.noNameViewingTop].some((x) => x !== null && x > (st.top ?? 0)) ? "（物件名の無い見積・内覧の記録があり、一番進んだ段はこれより先かもしれない）" : "";
  return `物件ごとの段（送った物件・AIX・内覧の記録から・最後の記録が30日の内の物件だけ）: ${parts.join("／")}${rest ? `／${rest}` : ""}${unknown}。地図の駅は会話に1つ（この番がどの物件の話かは会話を読んで決める）`;
}
