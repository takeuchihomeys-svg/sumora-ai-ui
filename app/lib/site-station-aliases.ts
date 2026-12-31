// app/lib/site-station-aliases.ts — サイトの駅の札の読み替えの表（site_station_aliases）の純関数（台帳 #2022・LLM なし・DB なし）
//
// 2026-12-28 作業員W2（竹内さん 12/28 14時台の答え「作る（オススメ）」・問い 8b4c7260・KB d58ff188 の決め「押せなかった駅を、スタッフが手で押した記録や
//   サイトの札から学んで貯める表 site_station_aliases を作る（今はコードに手で書いている読み替えを表に移す）。拡張は起動の時に表を読むだけにする」・
//   統括役 12/28 14時台の頼み（竹内さん「サーバー側至急やっていって」）と訂正
//   「新しい口は作らず、今ある GET /api/station-map の返りに aliases（[{site, name, label, line}]）を足す形に」
//   「STATION_MAP_SERVE_STATIONS_ONLY の守り（駅でない行を配らない）は aliases にも同じく当ててください」）:
//   理解の書面
//   ① 形: 合流。3つの入口（コードの今の読み替え＝code_seed・スタッフが手で押した札＝staff_press・その回の画面の札＝site_label）が1つの表に入り、
//     配る口1つ（GET /api/station-map の返りの aliases）から拡張が起動の時に読んで、組み込みの一覧に重ねる（同じサイト×札は表の方）。
//   ② 前提: 表の1行＝サイト×札（一意）→ 正しい駅（サーバーの駅の表 osaka-geo の名）。札＝サイトの画面の駅のチェックの字。
//     入口: 押せなかった駅（その回の missing）と、その回の画面の札（案内の page_labels・自動の押せなかった駅の見本 sample）・
//     スタッフが手で押した札（人の回の form.stations・前の自動の回の印 prev_run_id＝拡張の頼み 14章 ②・12/28 は人の回 26 で 0）。
//     例外: 表がまだ無い・空・読めない→配らない（拡張は今の組み込みの一覧で動く）／同じ札に別の駅の証拠→書かない（迷う）／1回だけの証拠→書かない／
//     駅の表に無い名→書かない／退役した行（is_current=false）→生き返らせない／表の行と別の駅→書かない（迷う）。
//   ③ 入れ物: 表 site_station_aliases（DDL と種は app/api/migrate-schema/route.ts・RLS・anon と authenticated から REVOKE）。配る口は今の
//     GET /api/station-map の返りに aliases を足すだけ（今の拡張は知らない鍵を読まない＝何も変わらない）。学ぶ所は scripts/station-miss-learn.ts
//     （毎朝の鎖の --apply-sure）で、スイッチ SITE_STATION_ALIAS_LEARN（既定 off）の時だけ書く。
//   ④ 言い直し: 押せなかった駅の、サイトの画面での字を、確かな物だけ表に貯めて、拡張が次の起動から読めるようにする。今コードに手で書いた8組は種として表に移す。
import { isNotPlaceWord, stationMapServable } from "./station-miss-learn";

export const SITE_STATION_ALIAS_TABLE = "site_station_aliases";
/** 学びを書くスイッチ（段で読む・既定 off＝案だけ）。配る口は表を読むだけなのでスイッチは無い（表が空なら返りは今のまま） */
export const SITE_STATION_ALIAS_LEARN = "SITE_STATION_ALIAS_LEARN";
export const ALIAS_SITES = ["realpro", "itandi", "reins"] as const;
export type AliasSite = (typeof ALIAS_SITES)[number];
export const ALIAS_SRCS = ["code_seed", "staff_press", "site_label"] as const;
export type AliasSrc = (typeof ALIAS_SRCS)[number];
/** 書いてよい証拠の回の数（「1回だけの物は書かない」） */
export const ALIAS_MIN_RUNS = 2;
/** 札・駅の字の長さの上限（表の CHECK と同じ） */
export const ALIAS_TEXT_MAX = 30;
/** 路線の字の長さの上限 */
export const ALIAS_LINE_MAX = 40;
/** 配る行の上限（小さく・表の CHECK は無い） */
export const ALIAS_SERVE_MAX = 500;
/** 1回に書く行の上限（超えた回は1つも書かない） */
export const ALIAS_WRITE_MAX = 20;

/** 表の1行（DB の列と同じ名・読む時に要る所だけ） */
export type AliasRow = {
  site: string; label: string; station: string; line?: string | null; src?: string | null;
  n?: number | null; last_seen_at?: string | null; is_current?: boolean | null;
};
/** 配る形（GET /api/station-map の aliases・頼み書き 14章 ① の形 {site, name, label, line}） */
export type ServedAlias = { site: AliasSite; name: string; label: string; line: string | null };

export const isAliasSite = (s: unknown): s is AliasSite => typeof s === "string" && (ALIAS_SITES as readonly string[]).includes(s);
/** 札・駅の字として読める（空・前後の空白・長すぎ・改行や制御の字・引用符・< > \ は入れない） */
export function aliasTextOk(s: unknown, max = ALIAS_TEXT_MAX): s is string {
  if (typeof s !== "string") return false;
  const t = s.trim();
  return t.length > 0 && t === s && [...t].length <= max && !/[\u0000-\u001f\u007f<>"'`\\]/.test(t);
}

// ─── 種（コードの今の読み替え） ─────────────────────────────────────────
/**
 * コードに手で書いた読み替え（2026-12-28 origin/main cac138508 の拡張）。拡張の表は両向きなので、駅＝サーバーの駅の表の名（osaka-geo）・札＝もう片方。
 *   realpro: chrome-extension/realpro-guide-plan.js STATION_NAME_ALIASES の6組（page-script.js _stationNameMatch の写しも同じ）
 *   itandi:  chrome-extension/itandi-guide-plan.js ITANDI_STATION_ALIAS_MAP の2組（itandi-page-script.js の写しも同じ）
 *   reins:   無し（拡張に読み替えの表が無い）
 *   表の種の SQL（migrate-schema の INSERT … ON CONFLICT (site, label) DO NOTHING）と同じ並び。拡張の表と組が同じかは試験が見る
 */
export const CODE_SEED_ALIASES: ReadonlyArray<{ site: AliasSite; label: string; station: string; from: string }> = [
  { site: "realpro", label: "あびこ", station: "我孫子", from: "realpro-guide-plan.js STATION_NAME_ALIASES" },
  { site: "realpro", label: "石橋", station: "石橋阪大前", from: "realpro-guide-plan.js STATION_NAME_ALIASES" },
  { site: "realpro", label: "難波", station: "なんば", from: "realpro-guide-plan.js STATION_NAME_ALIASES" },
  { site: "realpro", label: "阿部野橋", station: "大阪阿部野橋", from: "realpro-guide-plan.js STATION_NAME_ALIASES" },
  { site: "realpro", label: "三宮", station: "三ノ宮", from: "realpro-guide-plan.js STATION_NAME_ALIASES" },
  { site: "realpro", label: "恵比須町", station: "恵美須町", from: "realpro-guide-plan.js STATION_NAME_ALIASES" },
  { site: "itandi", label: "難波", station: "なんば", from: "itandi-guide-plan.js ITANDI_STATION_ALIAS_MAP" },
  { site: "itandi", label: "大阪北浜", station: "北浜", from: "itandi-guide-plan.js ITANDI_STATION_ALIAS_MAP" },
];

/** 拡張の両向きの読み替えの表 → 順の無い組（「A|B」・A<B の字の順）。自分自身への読み替え（難波→難波）は外す */
export function aliasPairsOf(map: Readonly<Record<string, readonly string[]>> | null | undefined): string[] {
  const out = new Set<string>();
  for (const [k, vs] of Object.entries(map ?? {})) for (const v of vs ?? []) {
    if (!k || !v || k === v) continue;
    out.add(k < v ? `${k}|${v}` : `${v}|${k}`);
  }
  return [...out].sort();
}

// ─── 配る ─────────────────────────────────────────────────────────────
/**
 * 表の行 → 配る aliases（純関数）。is_current の行だけ・字が読める行だけ・同じサイト×札は最初の1行だけ（表の一意が効かない時の守り）。
 *   stationsOnly（STATION_MAP_SERVE_STATIONS_ONLY と同じスイッチ）の時は、駅が駅の表の名でない行・駅の表で駅でない印の行・札が場所でない言葉の行を配らない
 *   （外した数は held_back）。並びはサイト・札の字の順（毎回同じ）。上限 max（既定 500）
 */
export function aliasRowsToServe(
  rows: ReadonlyArray<AliasRow | null | undefined> | null | undefined,
  o: { stationsOnly: boolean; isStation: (name: string) => boolean; max?: number },
): { aliases: ServedAlias[]; held_back: number; bad: number } {
  const out: ServedAlias[] = [];
  const seen = new Set<string>();
  let held = 0, bad = 0;
  for (const r of rows ?? []) {
    if (!r || r.is_current === false) continue;
    if (!isAliasSite(r.site) || !aliasTextOk(r.label) || !aliasTextOk(r.station) || r.label === r.station) { bad++; continue; }
    const k = `${r.site}|${r.label}`;
    if (seen.has(k)) { bad++; continue; }
    seen.add(k); // 最初の1行だけ（外した行の後ろの同じ札も配らない）
    if (o.stationsOnly && (!o.isStation(r.station) || isNotPlaceWord(r.label))) { held++; continue; }
    out.push({ site: r.site, name: r.station, label: r.label, line: aliasTextOk(r.line, ALIAS_LINE_MAX) ? r.line : null });
  }
  out.sort((a, b) => (a.site === b.site ? (a.label < b.label ? -1 : a.label > b.label ? 1 : 0) : a.site < b.site ? -1 : 1));
  return { aliases: out.slice(0, o.max ?? ALIAS_SERVE_MAX), held_back: held, bad };
}

/** 駅の表の名か（サーバーの駅の表 canon で同じ名に戻る・学びの表 station_map にその名の行があれば駅でない印でない） */
export function aliasStationCheckOf(
  smRows: ReadonlyArray<{ token: string; source?: string | null }> | null | undefined,
  canon: (n: string) => string | null,
): (name: string) => boolean {
  const sm = new Map<string, { source?: string | null }>();
  for (const r of smRows ?? []) if (r && typeof r.token === "string") sm.set(r.token, r);
  return (name: string) => {
    if (!aliasTextOk(name) || canon(name) !== name) return false;
    const r = sm.get(name);
    return r ? stationMapServable(r) : true;
  };
}

/**
 * GET /api/station-map の返り（今の形 {stations, held_back?}）に aliases を足す（純関数）。
 *   表が無い・読めない（rows=null）・配る行が0の時は今の返りのまま（鍵を足さない＝今の拡張と同じ物）。
 *   stationsOnly で外した行がある時だけ aliases_held_back を足す
 */
export type StationMapBodyWithAliases<B> = B & { aliases?: ServedAlias[]; aliases_held_back?: number };
export function stationMapBodyWithAliases<B extends object>(
  body: B,
  rows: ReadonlyArray<AliasRow | null | undefined> | null,
  o: { stationsOnly: boolean; isStation: (name: string) => boolean; max?: number },
): StationMapBodyWithAliases<B> {
  if (!rows || !rows.length) return body as StationMapBodyWithAliases<B>;
  const s = aliasRowsToServe(rows, o);
  if (!s.aliases.length && !s.held_back) return body as StationMapBodyWithAliases<B>;
  return { ...body, ...(s.aliases.length ? { aliases: s.aliases } : {}), ...(s.held_back ? { aliases_held_back: s.held_back } : {}) } as StationMapBodyWithAliases<B>;
}

// ─── 学ぶ ─────────────────────────────────────────────────────────────
/** 学ぶ材料の1回（search_audits の1行から・本文や名前は無い） */
export type AliasRun = {
  run_id: string; site: string | null; at: string;
  /** 押せなかった駅（拡張の名・案内の missing と自動の stations_missing の name） */
  missing: ReadonlyArray<string>;
  /** その回の画面の駅の札（案内の page_labels・自動の押せなかった駅の見本 sample） */
  labels: ReadonlyArray<string>;
  /** その回に入った駅の札（人の回はスタッフが押した札＝form.stations・自動の回は stations_ok） */
  pressed?: ReadonlyArray<string> | null;
  /** その回の路線（1つの時だけ） */
  line?: string | null;
  /** 人の回（run_id に human_） */
  human?: boolean;
  /** 人の回の前の自動の回（拡張の頼み 14章 ②・まだ来ていない） */
  prevRunId?: string | null;
};
export type AliasEvidence = { site: AliasSite; label: string; station: string; src: "staff_press" | "site_label"; run_id: string; at: string; line: string | null };
export type AliasDeps = {
  /** サーバーの駅の表の名（知らない名は null・osaka-geo stationKeyOf） */
  canon: (n: string) => string | null;
  /** 拡張がサイトの札と照らす時の鍵（リアプロ stationKey・ITANDI stationKeyIt）＝同じ鍵なら拡張はもう押せる＝読み替えは要らない */
  siteKey: (site: AliasSite, n: string) => string;
};

/**
 * 札が押せなかった駅の言い方の違いに見える（鍵の上で）: 頭か尻に含む（石橋／石橋阪大前・北浜／大阪北浜）か、3字以上で1字違い（恵比須町／恵美須町）。
 *   真ん中に含む（中島／西中島南方）・2字以下どうしの1字違い（北浜／南浜）は別の駅の事が多いので当てない
 */
export function aliasNear(a: string, b: string): boolean {
  if (!a || !b || a === b) return false;
  const x = [...a], y = [...b];
  if (x.length < 2 || y.length < 2) return false;
  if (a.startsWith(b) || a.endsWith(b) || b.startsWith(a) || b.endsWith(a)) return true;
  if (Math.max(x.length, y.length) < 3 || Math.abs(x.length - y.length) > 1) return false;
  let i = 0, j = 0, d = 0;
  while (i < x.length && j < y.length) {
    if (x[i] === y[j]) { i++; j++; continue; }
    if (++d > 1) return false;
    if (x.length > y.length) i++; else if (y.length > x.length) j++; else { i++; j++; }
  }
  return d + (x.length - i) + (y.length - j) <= 1;
}

/**
 * その回の材料 → 読み替えの証拠（純関数）。
 *   site_label: 押せなかった駅 M と、同じ回の画面の札 L が、サーバーの駅の表では同じ駅（canon(L)=canon(M)）か、駅の表に無い字で M の言い方の違いに見える
 *     （aliasNear・その路線の画面に M がちょうどの字で無いから押せなかった＝近い札がそのサイトの字）のに、拡張の鍵では違う字（siteKey が違う）。
 *     駅の表の別の駅の札（天満橋に対する天満）は近くても数えない。
 *   staff_press: 人の回でスタッフが押した札 L が、押せなかった駅 M（同じ回の missing か、前の自動の回 prevRunId の missing）と同じ駅か、
 *     駅の表に無い字で M の言い方の違いに見える（aliasNear）。前の自動の回で押せた札は数えない。自動の回の pressed は数えない（スタッフの手でない）
 */
export function aliasEvidenceOf(runs: readonly AliasRun[], d: AliasDeps): AliasEvidence[] {
  const out: AliasEvidence[] = [];
  const byId = new Map<string, AliasRun>();
  for (const r of runs) if (r && r.run_id) byId.set(r.run_id, r);
  const push = (site: AliasSite, label: string, station: string, src: AliasEvidence["src"], r: AliasRun) => {
    if (out.some((e) => e.run_id === r.run_id && e.site === site && e.label === label && e.station === station && e.src === src)) return;
    out.push({ site, label, station, src, run_id: r.run_id, at: r.at, line: aliasTextOk(r.line, ALIAS_LINE_MAX) ? r.line : null });
  };
  for (const r of runs) {
    if (!r || !r.run_id || !isAliasSite(r.site)) continue;
    const site = r.site;
    const misses = [...new Set((r.missing ?? []).filter((m) => aliasTextOk(m)))];
    // site_label
    for (const m of misses) {
      const cm = d.canon(m);
      if (!cm) continue;
      for (const l of new Set(r.labels ?? [])) {
        if (!aliasTextOk(l) || l === cm || d.siteKey(site, l) === d.siteKey(site, m)) continue;
        const cl = d.canon(l);
        if (cl === cm || (cl === null && aliasNear(d.siteKey(site, l), d.siteKey(site, m)))) push(site, l, cm, "site_label", r);
      }
    }
    // staff_press（人の回だけ）
    if (!r.human) continue;
    const prev = r.prevRunId ? byId.get(r.prevRunId) : undefined;
    const prevOk = !!prev && prev.site === site && !prev.human;
    const missAll = [...new Set([...misses, ...(prevOk ? (prev!.missing ?? []).filter((m) => aliasTextOk(m)) : [])])];
    const before = new Set(prevOk ? prev!.pressed ?? [] : []);
    for (const m of missAll) {
      const cm = d.canon(m);
      if (!cm) continue;
      for (const l of new Set(r.pressed ?? [])) {
        if (!aliasTextOk(l) || l === cm || before.has(l) || d.siteKey(site, l) === d.siteKey(site, m)) continue;
        const cl = d.canon(l);
        if (cl === cm || (cl === null && aliasNear(d.siteKey(site, l), d.siteKey(site, m)))) push(site, l, cm, "staff_press", r);
      }
    }
  }
  return out;
}

export type AliasPlanRow = { site: AliasSite; label: string; station: string; line: string | null; src: "staff_press" | "site_label"; n: number; last_seen_at: string };
export type AliasUnsure = { site: AliasSite; label: string; stations: string[]; runs: number; why: "once" | "conflict" | "table_other" };
export type AliasPlan = {
  /** 新しく書く（確かな物・上限を超えた回は空） */
  write: AliasPlanRow[];
  /** 表にもう同じ駅である行（数と最後に見た時刻だけ直す） */
  touch: AliasPlanRow[];
  /** 迷う物（1回だけ・同じ札に別の駅・表の行と別の駅）＝書かない */
  unsure: AliasUnsure[];
  skip: { notStation: number; retired: number; overMax: number; badAt: number };
  over: boolean; max: number; evidence: number;
};

/**
 * 証拠 → 書く案（純関数）。サイト×札ごとにまとめ、確かな物だけ write に入れる:
 *   回の数が minRuns（既定 2）以上・駅が1つだけ・駅が駅の表の名（canon で同じ名）・表に無い（退役した行は生き返らせない・別の駅の行は迷う）。
 *   出どころは、スタッフの手の証拠が1つでもあれば staff_press、ほかは site_label。路線は全部の証拠で同じ1つの時だけ。
 *   write が max（既定 20）を超える回は1つも書かない（over）
 */
export function aliasLearnPlanOf(
  evidence: readonly AliasEvidence[],
  existing: ReadonlyArray<AliasRow | null | undefined> | null | undefined,
  o: { canon: (n: string) => string | null; minRuns?: number; max?: number },
): AliasPlan {
  const minRuns = Math.max(1, Math.floor(o.minRuns ?? ALIAS_MIN_RUNS));
  const max = Math.max(0, Math.floor(o.max ?? ALIAS_WRITE_MAX));
  const table = new Map<string, AliasRow>();
  for (const r of existing ?? []) if (r && isAliasSite(r.site) && typeof r.label === "string") table.set(`${r.site}|${r.label}`, r);
  const groups = new Map<string, AliasEvidence[]>();
  for (const e of evidence) {
    if (!e || !isAliasSite(e.site) || !aliasTextOk(e.label) || !aliasTextOk(e.station)) continue;
    const k = `${e.site}|${e.label}`;
    groups.set(k, [...(groups.get(k) ?? []), e]);
  }
  const plan: AliasPlan = { write: [], touch: [], unsure: [], skip: { notStation: 0, retired: 0, overMax: 0, badAt: 0 }, over: false, max, evidence: evidence.length };
  for (const [k, es] of [...groups].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    const { site, label } = es[0];
    const stations = [...new Set(es.map((e) => e.station))].sort();
    const runs = new Set(es.map((e) => e.run_id)).size;
    if (stations.length > 1) { plan.unsure.push({ site, label, stations, runs, why: "conflict" }); continue; }
    const station = stations[0];
    if (o.canon(station) !== station) { plan.skip.notStation++; continue; }
    const lines = [...new Set(es.map((e) => e.line))];
    const row: AliasPlanRow = {
      site, label, station, line: lines.length === 1 ? lines[0] : null,
      src: es.some((e) => e.src === "staff_press") ? "staff_press" : "site_label", n: runs,
      last_seen_at: es.map((e) => e.at).filter((x) => Number.isFinite(Date.parse(x))).sort().pop() ?? "",
    };
    const t = table.get(k);
    if (t) {
      if (t.is_current === false) { plan.skip.retired++; continue; }
      if (t.station !== station) { plan.unsure.push({ site, label, stations: [t.station, station].sort(), runs, why: "table_other" }); continue; }
      plan.touch.push(row);
      continue;
    }
    if (runs < minRuns) { plan.unsure.push({ site, label, stations, runs, why: "once" }); continue; }
    if (!row.last_seen_at) { plan.skip.badAt++; continue; }
    plan.write.push(row);
  }
  if (plan.write.length > max) { plan.over = true; plan.skip.overMax = plan.write.length; plan.write = []; }
  return plan;
}

/** 書く行（表の列の名・新しい行は is_current・最初に見た時刻は証拠の最後の時刻＝その回まで分からない） */
export function aliasInsertRowOf(r: AliasPlanRow): Record<string, string | number | boolean | null> {
  return { site: r.site, label: r.label, station: r.station, line: r.line, src: r.src, n: r.n, first_seen_at: r.last_seen_at, last_seen_at: r.last_seen_at, is_current: true };
}

/** 朝の1行（数だけ・札の字は出さない） */
export function aliasPlanLine(p: AliasPlan, o: { mode: "dry" | "stopped" | "off" | "no_table" | "apply"; written?: number; touched?: number; table?: number | null }): string {
  const u = { once: 0, conflict: 0, table_other: 0 };
  for (const x of p.unsure) u[x.why]++;
  const head = { dry: "案だけ", stopped: "止めた（STATION_LEARN_APPLY=off）", off: `書かない（${SITE_STATION_ALIAS_LEARN} が off）`, no_table: "書かない（表が無い・読めない）", apply: "書いた" }[o.mode];
  return `読み替えの表（#2022・${head}）: 証拠 ${p.evidence}・書く案 ${p.write.length}${o.mode === "apply" ? `（書いた ${o.written ?? 0}）` : ""}・表に同じ駅 ${p.touch.length}${o.mode === "apply" ? `（数を直した ${o.touched ?? 0}）` : ""}`
    + `・迷う 1回だけ ${u.once}／別の駅 ${u.conflict}／表と別の駅 ${u.table_other}・退役 ${p.skip.retired}${p.over ? `・上限 ${p.max} を超えた＝1つも書かない` : ""}${o.table === undefined ? "" : `・表の行 ${o.table ?? "—"}`}`;
}
