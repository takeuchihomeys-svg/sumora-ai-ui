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

export type PropertyStage = 1 | 2 | 3 | 4 | 5;
export const PROPERTY_STAGE_JA: Record<PropertyStage, string> = { 1: "送った", 2: "見積", 3: "内覧の調整・予定", 4: "内覧後", 5: "申込" };
/** 段を付ける AIX（物件名 property_names を持つ物）。読む側の台本もこの一覧で絞る（決まりを2つ作らない） */
export const STAGE_AIX: Readonly<Record<string, PropertyStage>> = { estimate_sheet: 2, viewing_invite: 3, meeting_place: 3 };
/** 生きている線（日）。ちょうどこの日数前は内 */
export const PROPERTY_ALIVE_DAYS = 30;
export type StageRecord =
  | { kind: "sent"; name: string | null; at: string | null }
  | { kind: "aix"; aixType: string | null; names: readonly string[] | null; at: string | null }
  | { kind: "viewing"; name: string | null; scheduledDate: string | null; scheduledTime?: string | null; status: string | null; at: string | null }
  | { kind: "applied"; name: string | null; at: string | null };
export type PropertyStageRow = { key: string; stage: PropertyStage; lastAt: number; matched: boolean };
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
  const put = (name: string | null, stage: PropertyStage, lastAt: number, isSent: boolean): boolean => {
    const k0 = propertyKeyOf(name);
    if (!k0) return false;
    const c = isSent ? k0 : sentKeys.find((s) => sameKey(s, k0)) ?? null;
    const key = c ?? k0, cur = by.get(key);
    by.set(key, { stage: Math.max(cur?.stage ?? 1, stage) as PropertyStage, lastAt: Math.max(cur?.lastAt ?? -Infinity, lastAt), matched: (cur?.matched ?? true) && (isSent || !!c) });
    return true;
  };
  let noNameAix = 0, noNameViewing = 0;
  for (const r of recs) {
    if (!before(r.at)) continue;
    const at = timeOf(r.at);
    if (r.kind === "sent" || r.kind === "applied") {
      if (at !== null && Number.isFinite(at)) put(r.name, r.kind === "sent" ? 1 : 5, at, r.kind === "sent");
    } else if (r.kind === "aix") {
      const st = STAGE_AIX[String(r.aixType ?? "")];
      if (!st || at === null || !Number.isFinite(at)) continue;
      const names = (r.names ?? []).filter((n) => propertyKeyOf(n));
      if (!names.length) { if (T - at <= win) noNameAix++; continue; }
      for (const n of names) put(n, st, at, false);
    } else {
      const status = String(r.status ?? "");
      if (CANCELED_RE.test(status)) continue;
      const doneAt = viewingDoneAt(r.scheduledDate, r.scheduledTime);
      if (!Number.isFinite(doneAt)) continue;
      const st: PropertyStage = T >= doneAt && !LAPSED_RE.test(status) ? 4 : 3;
      const dayStart = ymdStart(r.scheduledDate);
      const last = Math.max(at !== null && Number.isFinite(at) ? at : -Infinity, dayStart);
      if (!put(r.name, st, last, false) && T - last <= win) noNameViewing++;
    }
  }
  const alive = [...by.entries()].filter(([, v]) => T - v.lastAt <= win).map(([key, v]) => ({ key, ...v })).sort((a, b) => b.stage - a.stage || b.lastAt - a.lastAt);
  const hiStages = new Set(alive.filter((a) => a.stage >= 2).map((a) => a.stage));
  return {
    alive, top: alive[0]?.stage ?? null, mixed: alive.filter((a) => a.stage >= 2).length >= 2 && hiStages.size >= 2,
    noNameAix, noNameViewing, unmatched: alive.filter((a) => !a.matched).length,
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
/** 駅（会話に1つ）と、一番進んだ生きている物件の段の食い違い。分かれ道が開いている番・駅の無い番は数えない（null） */
export function stationStageGapOf(node: string | null | undefined, branch: string | null | undefined, top: PropertyStage | null): StationStageGap | null {
  const i = node ? (ORDER as readonly string[]).indexOf(node) : -1;
  if (i < 0 || branch) return null;
  if (top === null) return "no_stage";
  const r = STAGE_STATIONS[top];
  if (r.from && i < ORDER.indexOf(r.from)) return "behind";
  if (i > ORDER.indexOf(r.to)) return "ahead";
  return "ok";
}
