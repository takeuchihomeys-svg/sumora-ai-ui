// scripts/lib/road-to-prod.ts — 本番までの道の地図（台帳 #1641・純関数・DB/LLM なし・本文を持たない＝台帳の番号・段・数・理由の札だけ）
//
// 2026-12-25 作業員W1（統括役 12/24 22:50「作ってから本番で on までの日数」・23時半「作業員ごとの、作ったが本番に入っていない物の数・1人3本まで・
//   途中の物の合計と1日に on になる数（待ちの長さ＝途中の数÷1日の数）」・12/25 4時「作る週82本・上げる週14本・持ち場ごとの WIP の上限・駅ごとに止まった日数を毎朝」・
//   竹内さん「試験してから本番反映のとこめっちゃ時間かかってる」「連携からの反映って部分がめっちゃ遅くて」）:
//   スイッチのある台帳の行（work_items.switch_name）を、作った→合流→試験に積んだ→結果が付いた→最初の段→1割→5割→全部→台帳を閉じた の駅に置き、
//   駅ごとに何本が何日止まっているかを数える。駅の決め方（上から）:
//     done → 閉じた（done_at か done への動きの時刻から）／dropped・作る前（todo・building）・竹内さん待ち（waiting_owner・blocked）→ 道の外（数だけ出す）
//     段の表（rollout_overrides）に off でない段 → all＝全部・pct:N は N≥50 が5割・N≥10 が1割・それ未満と shadow は最初の段（段の表の updated_at から）
//     台帳 on（段の表に無い＝コードの既定）→ 全部（on への最後の動きから）／passed → 結果が付いた／testing → 試験に積んだ
//     built_off → main のコードにスイッチの名がある＝合流した（off のまま）・無い＝作った（合流前）（built_off への最後の動き・無ければ行を作った時刻から）
//   一番詰まっている駅＝止まった日数の和が一番大きい駅（全部と閉じたは除く＝全部は本番で効いている・閉じるのは台帳の後片付け）。
//   理由の札（上から）: 作った・合流前の駅は「main に入っていない」、合流した駅は off の理由 (a)〜(e)（scripts/lib/off-reason.ts classifyOff・audit-off-reasons と同じ分け）、
//     試験から段の駅は前の晩の自動の段上げの断りの印（quality_daily auto_stage_refusals の names・scripts/lib/night-results.ts）、どちらも無ければ blocker の文の札。
//   段の変更の履歴の表（rollout_override_history）は無い（DDL は案だけ）＝段の駅は今の段に着いた時刻（updated_at）だけで数える。
//   #1637（竹内さんの決めの直しが作ったまま止まっている数）は compound-six.ts の ① で同じ朝の1枚に並べる（この地図の「作った・合流した」駅の決めの分）。
import { OFF_REASON_JA, type OffReason } from "./off-reason";
import { AUTO_ON_CODE_JA, type AutoOnCode } from "./night-results";

export const ROAD_STATIONS = ["built", "merged", "testing", "passed", "stage_first", "pct10", "pct50", "all", "closed"] as const;
export type RoadStation = typeof ROAD_STATIONS[number];
export const ROAD_STATION_JA: Readonly<Record<RoadStation, string>> = {
  built: "作った・合流前", merged: "合流した・off のまま", testing: "試験に積んだ", passed: "結果が付いた",
  stage_first: "最初の段・1割未満", pct10: "1割", pct50: "5割", all: "全部", closed: "台帳を閉じた",
};
/** 作ったが本番に入っていない駅（作業員の WIP に数える＝全部と閉じたの手前） */
export const WIP_STATIONS: ReadonlySet<RoadStation> = new Set<RoadStation>(["built", "merged", "testing", "passed", "stage_first", "pct10", "pct50"]);
/** 一番詰まっている駅を選ぶ駅（全部と閉じたは除く） */
export const JAM_STATIONS: readonly RoadStation[] = ROAD_STATIONS.filter((s) => s !== "all" && s !== "closed");
/** 作業員1人が持ってよい「作ったが本番に入っていない物」の数（統括役 12/24 23時半「1人3本まで・超えたら赤」） */
export const WIP_CAP = 3;
/** 上限の外（作業員ではない＝合流の後に段上げを待つ行の持ち主）。数は朝の1行に別に出す（統括役の手元） */
export const WIP_EXEMPT: ReadonlySet<string> = new Set(["統括役"]);
const NO_OWNER = "（持ち主なし）";

export type RoadEvent = { at: string; to: string | null };
export type RoadItem = {
  id: number; stage: string | null; switchName: string | null; owner: string | null;
  createdAt: string | null; doneAt: string | null; blocker: string | null;
  /** kind=stage の動きだけ（古い順でなくてよい） */
  events: readonly RoadEvent[];
  /** 段の表の今の段（スイッチの名で結んだ物・無ければ null） */
  rollout: { stage: string; updatedAt: string | null } | null;
  /** main のコードにスイッチの名がある（null＝確かめていない＝合流した側に置く） */
  inMain: boolean | null;
  /** built_off の行の off の理由（classifyOff・無ければ null） */
  offReason?: OffReason | null;
  /** 前の晩の自動の段上げの断りの印（auto_stage_refusals の names・無ければ null） */
  refusal?: AutoOnCode | null;
};
const D = 86_400_000;
const ms = (iso: string | null | undefined) => (iso ? Date.parse(iso) : NaN);
const lastTo = (ev: readonly RoadEvent[], to: string, atMost = Infinity) => {
  let best: string | null = null;
  for (const e of ev) if (e.to === to && ms(e.at) <= atMost && (best === null || ms(e.at) > ms(best))) best = e.at;
  return best;
};
const firstTo = (ev: readonly RoadEvent[], to: string, atMost = Infinity) => {
  let best: number | null = null;
  for (const e of ev) { const t = ms(e.at); if (e.to === to && Number.isFinite(t) && t <= atMost && (best === null || t < best)) best = t; }
  return best;
};

/** 段の表の段 → 駅（off・読めない段は null） */
export function rolloutStationOf(stage: string | null | undefined): RoadStation | null {
  const s = String(stage ?? "").trim().toLowerCase();
  if (s === "all") return "all";
  if (s === "shadow") return "stage_first";
  const m = /^pct:(\d{1,3})$/.exec(s);
  if (!m) return null;
  const n = Number(m[1]);
  if (n >= 100) return "all";
  return n >= 50 ? "pct50" : n >= 10 ? "pct10" : n > 0 ? "stage_first" : null;
}

/** 道の外の行の分け（数だけ出す） */
export type OffRoad = "no_switch" | "dropped" | "before_build" | "waiting" | "other";
/** 1行の駅と、その駅に着いた時刻（道の外は off に分けを入れる） */
export function stationOf(it: RoadItem): { station: RoadStation; since: string | null } | { off: OffRoad } {
  if (!String(it.switchName ?? "").trim()) return { off: "no_switch" };
  const st = String(it.stage ?? "");
  if (st === "done") return { station: "closed", since: it.doneAt ?? lastTo(it.events, "done") };
  if (st === "dropped") return { off: "dropped" };
  if (st === "todo" || st === "building") return { off: "before_build" };
  const rs = it.rollout ? rolloutStationOf(it.rollout.stage) : null;
  if (rs) return { station: rs, since: it.rollout?.updatedAt ?? null };
  if (st === "on") return { station: "all", since: lastTo(it.events, "on") };
  if (st === "passed") return { station: "passed", since: lastTo(it.events, "passed") };
  if (st === "testing") return { station: "testing", since: lastTo(it.events, "testing") };
  if (st === "built_off") return { station: it.inMain === false ? "built" : "merged", since: lastTo(it.events, "built_off") ?? it.createdAt };
  if (st === "waiting_owner" || st === "blocked") return { off: "waiting" };
  return { off: "other" };
}
const onRoad = (s: ReturnType<typeof stationOf>): s is { station: RoadStation; since: string | null } => "station" in s;

/** blocker の文の札（文は出さない・札だけ数える） */
export const BLOCKER_BUCKETS = ["owner", "conductor", "exam", "merge", "other", "none"] as const;
export type BlockerBucket = typeof BLOCKER_BUCKETS[number];
export const BLOCKER_JA: Readonly<Record<BlockerBucket, string>> = { owner: "竹内さんの答え待ち", conductor: "統括役の決め待ち", exam: "試験待ち", merge: "合流待ち", other: "その他の止まり", none: "理由の記録なし" };
export function blockerBucketOf(blocker: string | null | undefined): BlockerBucket {
  const b = String(blocker ?? "").trim();
  if (!b || b === "progress") return "none";
  if (/竹内さん|owner_questions/.test(b)) return "owner";
  if (/統括役/.test(b)) return "conductor";
  if (/試験/.test(b)) return "exam";
  if (/合流/.test(b)) return "merge";
  return "other";
}
/** 行の理由の札（road:unmerged／off:a〜e／refusal:<印>／blocker:<札>）。作った・合流前の駅は「main に入っていない」が理由そのもの（off の理由は合流の後に効く） */
export function reasonKeyOf(it: RoadItem, station: RoadStation): string {
  if (station === "built") return "road:unmerged";
  if (station === "merged" && it.offReason) return `off:${it.offReason}`;
  if (station !== "merged" && station !== "all" && station !== "closed" && it.refusal) return `refusal:${it.refusal}`;
  return `blocker:${blockerBucketOf(it.blocker)}`;
}
export function reasonJaOf(key: string): string {
  const k = key.indexOf(":");
  const kind = key.slice(0, k), code = key.slice(k + 1);
  if (kind === "off" && code in OFF_REASON_JA) return `off の理由 (${code}) ${OFF_REASON_JA[code as OffReason]}`;
  if (kind === "refusal" && code in AUTO_ON_CODE_JA) return `段上げの断り ${AUTO_ON_CODE_JA[code as AutoOnCode]}`;
  if (kind === "blocker" && code in BLOCKER_JA) return BLOCKER_JA[code as BlockerBucket];
  if (key === "road:unmerged") return "main に入っていない（合流待ち）";
  return key;
}

const median = (a: readonly number[]) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const quant = (a: readonly number[], q: number) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(q * s.length))]; };
const r1 = (x: number | null) => (x === null ? null : Math.round(x * 10) / 10);

/** 作ってから本番で on までの日数（統括役の②）: 30日の内に初めて on になったスイッチの行の、作った（built_off への最初の動き・無ければ行を作った時刻）から最初の on までの日数。
 *  atMs の時点で見る（前の日・7日前も動きの記録だけで同じ物差しで出せる）。台帳の更新の時刻（updated_at）は使わない＝メモを足すたびに伸びる */
export function buildToOnOf(items: readonly RoadItem[], atMs: number, windowDays = 30): { n: number; medianDays: number | null; p80Days: number | null; fromCreated: number } {
  const ds: number[] = [];
  let fromCreated = 0;
  for (const it of items) {
    if (!String(it.switchName ?? "").trim()) continue;
    const on = firstTo(it.events, "on", atMs);
    if (on === null || atMs - on > windowDays * D) continue;
    const bo = firstTo(it.events, "built_off", on);
    const start = bo ?? ms(it.createdAt);
    if (!Number.isFinite(start) || start > on) continue;
    if (bo === null) fromCreated++;
    ds.push((on - start) / D);
  }
  return { n: ds.length, medianDays: r1(median(ds)), p80Days: r1(quant(ds, 0.8)), fromCreated };
}

export type StationSum = { n: number; medianDays: number | null; p80Days: number | null; sumDays: number; noSince: number };
export type RoadCell = { station: RoadStation; reason: string; n: number; sumDays: number; ownerTop: string; ids: number[] };
export type Road = {
  stations: Map<RoadStation, StationSum>;
  offRoad: Map<OffRoad, number>;
  closed30: number;
  jam: { station: RoadStation; sumDays: number; reasons: Array<readonly [string, number]> } | null;
  /** 駅×理由の升（全部と閉じたは除く・日数の和の大きい順） */
  cells: RoadCell[];
  wipByOwner: Map<string, number>;
  wipOver: Array<readonly [string, number]>;
  /** 台帳の全部の行の途中の数（作ったまま off・試験中・作っている途中＝スイッチの有る無しに関わらず） */
  inProgress: { builtOff: number; testing: number; building: number; total: number };
  onPerDay30: number;
  waitDays: number | null;
  week: { built: number; raised: number };
  buildToOn: ReturnType<typeof buildToOnOf>;
};
/** 全部の台帳の行（スイッチなしも）から道の地図を作る。now は ms */
export function roadOf(items: readonly RoadItem[], now: number): Road {
  const stations = new Map<RoadStation, StationSum>();
  const daysOf = new Map<RoadStation, number[]>();
  const offRoad = new Map<OffRoad, number>();
  const wip = new Map<string, number>();
  const cellMap = new Map<string, RoadCell & { owners: Map<string, number> }>();
  let closed30 = 0;
  for (const it of items) {
    const s = stationOf(it);
    if (!onRoad(s)) { offRoad.set(s.off, (offRoad.get(s.off) ?? 0) + 1); continue; }
    const sum = stations.get(s.station) ?? { n: 0, medianDays: null, p80Days: null, sumDays: 0, noSince: 0 };
    sum.n++;
    const t = ms(s.since);
    const d = Number.isFinite(t) ? Math.max(0, (now - t) / D) : null;
    if (d !== null) { daysOf.set(s.station, [...(daysOf.get(s.station) ?? []), d]); sum.sumDays += d; if (s.station === "closed" && d <= 30) closed30++; }
    else sum.noSince++;
    stations.set(s.station, sum);
    const owner = String(it.owner ?? "").trim() || NO_OWNER;
    if (WIP_STATIONS.has(s.station)) wip.set(owner, (wip.get(owner) ?? 0) + 1);
    if (s.station !== "all" && s.station !== "closed") {
      const reason = reasonKeyOf(it, s.station);
      const k = `${s.station}|${reason}`;
      const c = cellMap.get(k) ?? { station: s.station, reason, n: 0, sumDays: 0, ownerTop: NO_OWNER, ids: [], owners: new Map<string, number>() };
      c.n++; c.sumDays += d ?? 0; c.ids.push(it.id); c.owners.set(owner, (c.owners.get(owner) ?? 0) + 1);
      cellMap.set(k, c);
    }
  }
  for (const [st, sum] of stations) { const d = daysOf.get(st) ?? []; sum.medianDays = r1(median(d)); sum.p80Days = r1(quant(d, 0.8)); sum.sumDays = Math.round(sum.sumDays); }
  const cells: RoadCell[] = [...cellMap.values()].map(({ owners, ...c }) => ({ ...c, sumDays: Math.round(c.sumDays), ownerTop: [...owners].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] ?? NO_OWNER, ids: [...c.ids].sort((a, b) => a - b) }))
    .sort((a, b) => b.sumDays - a.sumDays || b.n - a.n || a.reason.localeCompare(b.reason));
  let jam: Road["jam"] = null;
  for (const st of JAM_STATIONS) {
    const sum = stations.get(st);
    if (!sum || !sum.n || (jam && sum.sumDays <= jam.sumDays)) continue;
    const reasons = cells.filter((c) => c.station === st).map((c) => [c.reason, c.n] as const).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    jam = { station: st, sumDays: sum.sumDays, reasons };
  }
  const stageN = (s: string) => items.filter((it) => it.stage === s).length;
  const inProgress = { builtOff: stageN("built_off"), testing: stageN("testing"), building: stageN("building"), total: 0 };
  inProgress.total = inProgress.builtOff + inProgress.testing + inProgress.building;
  const within = (t: number | null, days: number) => t !== null && t <= now && now - t <= days * D;
  const on30 = items.filter((it) => within(firstTo(it.events, "on", now), 30)).length;
  const onPerDay30 = Math.round((on30 / 30) * 100) / 100;
  const week = {
    built: items.filter((it) => it.events.some((e) => e.to === "built_off" && within(ms(e.at), 7))).length,
    raised: items.filter((it) => within(firstTo(it.events, "on", now), 7)).length,
  };
  const wipOver = [...wip].filter(([o, n]) => n > WIP_CAP && o !== NO_OWNER && !WIP_EXEMPT.has(o)).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  return { stations, offRoad, closed30, jam, cells, wipByOwner: wip, wipOver, inProgress, onPerDay30, waitDays: onPerDay30 > 0 ? Math.round(inProgress.total / onPerDay30) : null, week, buildToOn: buildToOnOf(items, now) };
}

/** 自己点検: 駅の数の和・WIP の和・升の和が合うか（合わなければ文を返す＝数えの誤り） */
export function checkRoad(r: Road, items: readonly RoadItem[]): string[] {
  const bad: string[] = [];
  const on = items.filter((it) => onRoad(stationOf(it))).length;
  const inSt = [...r.stations.values()].reduce((a, s) => a + s.n, 0);
  if (inSt !== on) bad.push(`駅の和 ${inSt} が道の上の行 ${on} と違う`);
  const off = [...r.offRoad.values()].reduce((a, n) => a + n, 0);
  if (inSt + off !== items.length) bad.push(`駅の和 ${inSt}＋道の外 ${off} が行の数 ${items.length} と違う`);
  const wipSum = [...r.wipByOwner.values()].reduce((a, n) => a + n, 0);
  const wipSt = [...r.stations].filter(([s]) => WIP_STATIONS.has(s)).reduce((a, [, s]) => a + s.n, 0);
  if (wipSum !== wipSt) bad.push(`持ち主ごとの WIP の和 ${wipSum} が WIP の駅の和 ${wipSt} と違う`);
  const cellSum = r.cells.reduce((a, c) => a + c.n, 0);
  const jamSt = [...r.stations].filter(([s]) => JAM_STATIONS.includes(s)).reduce((a, [, s]) => a + s.n, 0);
  if (cellSum !== jamSt) bad.push(`升の和 ${cellSum} が詰まりを選ぶ駅の和 ${jamSt} と違う`);
  if (r.jam && !JAM_STATIONS.includes(r.jam.station)) bad.push(`一番詰まっている駅 ${r.jam.station} が選ぶ駅の外`);
  return bad;
}

/** 理由ごとの台帳の行の案（一番詰まっている駅の、本数が minN 以上の理由・上位 top）。題の頭（最初の「（」の前）が毎朝同じ＝addFoundGaps が重ねずに次の一手を更新する。
 *  持ち主: 合流前・試験から段の駅は統括役（合流と段上げは統括役の仕事）・合流した駅は升の行の持ち主の一番多い人 */
export function roadGapsOf(r: Road, o: { minN?: number; top?: number } = {}): Array<{ title: string; owner: string; next: string; station: RoadStation; reason: string; n: number; ids: number[] }> {
  if (!r.jam) return [];
  const minN = o.minN ?? 3, top = o.top ?? 3;
  return r.cells.filter((c) => c.station === r.jam!.station && c.n >= minN).slice(0, top).map((c) => ({
    title: `本番までの道の詰まり ${c.station}・${c.reason}: ${ROAD_STATION_JA[c.station]}で止まる（${reasonJaOf(c.reason)}・${c.n}本・止まった日数の和 ${c.sumDays}日）`,
    owner: c.station === "merged" ? c.ownerTop : "統括役",
    next: `この升の行（${c.ids.slice(0, 20).map((x) => `#${x}`).join(" ")}${c.ids.length > 20 ? ` ほか${c.ids.length - 20}` : ""}）を次の駅へ運ぶ。本数が3本を割ったら閉じる（scripts/compound-road-daily.ts の地図）`,
    station: c.station, reason: c.reason, n: c.n, ids: c.ids,
  }));
}

/** 朝の1行（数だけ） */
export function roadMorningLine(r: Road): string {
  const st = ROAD_STATIONS.filter((s) => s !== "closed").map((s) => { const x = r.stations.get(s); return `${ROAD_STATION_JA[s]} ${x?.n ?? 0}${x?.medianDays != null ? `（中央値 ${x.medianDays}日）` : ""}`; }).join("→");
  const top = r.jam?.reasons[0];
  const jam = r.jam ? `一番詰まっている駅＝${ROAD_STATION_JA[r.jam.station]}（止まった日数の和 ${r.jam.sumDays}日・理由の1位 ${top ? `${reasonJaOf(top[0])} ${top[1]}本` : "—"}）` : "一番詰まっている駅＝なし";
  const over = (r.wipOver.length ? `上限 ${WIP_CAP} 超え ${r.wipOver.map(([o, n]) => `${o} ${n}`).join("・")}` : `上限 ${WIP_CAP} 超えなし`)
    + [...WIP_EXEMPT].filter((o) => r.wipByOwner.get(o)).map((o) => `・${o}の手元 ${r.wipByOwner.get(o)}`).join("");
  const b = r.buildToOn;
  return `本番までの道: ${st}→閉じた（30日 ${r.closed30}）｜${jam}｜作ってから on まで 中央値 ${b.medianDays ?? "—"}日・80% ${b.p80Days ?? "—"}日（30日 ${b.n}本）｜途中 ${r.inProgress.total}（off のまま ${r.inProgress.builtOff}・試験中 ${r.inProgress.testing}・作っている途中 ${r.inProgress.building}）÷ 1日に on ${r.onPerDay30} ＝ 待ち ${r.waitDays ?? "—"}日｜週 作った ${r.week.built}・上げた ${r.week.raised}｜作業員の WIP ${over}`;
}
