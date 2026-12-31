// app/lib/station-learn-apply.ts — 駅・言葉の学びのうち「確かな3つ」だけを当てる案・前の値の控え・戻しの判定・毎朝の点検の数（純関数・DB なし・LLM なし）
//
// 2026-12-26 作業員W2（台帳 #1445・竹内さん 12/26「はい、聞かずに入れる（おすすめ）」・KB b7a0c71e・親 57dc5b01）
//   確かな3つ（竹内さんに聞かずに入れてよい物）:
//     ① line  路線図の駅並びと合う路線の直し: 根が line_master の駅で、DB（station_map）の行の路線が路線図と1本も重ならない（空も含む）時、
//             路線図の路線（リアプロの札の名前）に直し、ITANDI・REINS の列も同じ対応表（station-line-maps）で作り直す。印 miss_learn:MMDD・確かさ 90
//     ② typo  コードの表にある誤字の印: コードの別名の表（osaka-geo ALIASES）が「1字違いの別の駅」に直す字の行を、駅として配らない（source typo:正しい駅・確かさ 0）
//     ③ close 後で同じサイトで押せた原因の行を閉じる（station-miss-learn.closeByLaterPress・版は押せた回の版）
//   触らない物（迷う物は今まで通り竹内さんに聞く・KB b7a0c71e）:
//     手直し（manual）・人の決め待ち（drift_hold:*）・町（town:）・誤字（typo:）・駅でない語（not_station）・名前の分からない印 → 自動で書かない
//     DB に行が無い駅 → 行を足さない（その駅の路線は拡張の組み込みの表から来ている＝拡張の表の直し＝カーソルへ）
//     行は消さない（消すしかない行は聞く）・前に戻した直しは2度と自動で当てない（blocked）
//   前提（12/26 に本番の DB とコードで確かめた）:
//     拡張の路線の引き方は「area_plan → 組み込みの表 STATION_LINE_MAP → 学んだ表 station_map」（resolution-core.js _stationLines・site は渡されない）。
//       組み込みの表が路線図と重ならない駅（小路・公園東口＝12/23 の頼み書き 14章⑥）は DB を直しても area_plan の無い回に効かない → codeStale に分けて出す
//     seed-maps は source に「:」がある行を上書きしない（station-map-seed-guard・SEED_MAPS_KEEP_MARKS=all）→ 路線の直しは印 miss_learn:MMDD を必ず付ける
//   控えと戻し: 呼ぶ側（scripts/station-miss-learn.ts）が当てる前に控え（exam-cache/station-learn/apply-<id>.json）を書き、1行ずつ結果を足す。
//     戻す道は1つ（--revert=<当ての id>）: 今の値が当ての後の値のままの行だけ前の値に戻す（後で誰かが直した行は触らない）
//   毎朝の点検: 要約（exam-cache/station-learn/summary.json）の当て・戻しの回を stationLearnApplyFactOf で数える（流れの点検 station_learn_closing）
//   2026-12-26 昼 統括役の足し（竹内さんの答え 問い d596a38e・KB bd51a29b）: 竹内さんが所在地と決めた町の語（area-town-words AREA_TOWN_WARDS・柏里・野里・花川→大阪市西淀川区）も
//     確かな物の道で当てる（迷う物ではない）:
//     ④ ward  配る表 region_map（語→区・拡張の LEARNED_WARD_MAP・仕分けで「地域」）に1行。無ければ足す・AI の学び（ai・deepseek・web_search）の別の区は直す・
//             拡張のコードの表（hardcoded）とスタッフの手直し（manual）の別の区は止める。印 owner:<KB の id>・確かさ 100・priority 100（仕分けで何より先に「地域」）
//     ⑤ town  学んだ駅の表 station_map のその語の行に町の印（town:<区>・確かさ 0・12/08 の堀江・新町と同じ形＝駅として配らない・seed-maps が上書きしない）。
//             行が無ければ足さない・路線のある行（駅かもしれない）と別の印の行は止める
//     ③' その語の押せなかった原因の行（station_missing・area_unresolved）は、決めで直したとして閉じる（版は空＝閉じた後に同じ原因が出たら再発・note に当ての印）
//   2026-12-26 昼 統括役の足し（竹内さんの答え 問い 461b7e11「はい、学ばない（おすすめ）」・KB a56c86d6）: 大阪の外の駅・区（京都の円町・二条・丹波口・京都市内、
//     神戸の新神戸・東灘区・灘区。これから新しく出た物も）は ignored（外れに数えない・学ばない）。三ノ宮・尼崎は内覧できるので外さない（fact_viewing_area）:
//     ⑥ ignore 押せなかった原因の行（open）を status ignored に（画面の「無視」と同じ形＝版も閉じた時刻も空・note に当ての印）。読みは outsideOsakaOf
//             （会社の事実の府県の表 company-facts を正本に・神戸と京都だけの区・問いの駅・名古屋の区 OUT_OF_AREA_RE）。路線の名前・向きの言葉・尼崎・三ノ宮は外さない
//     竹内さんへの問いの答え待ちの語（PENDING_OWNER_TOKENS）は、どの種類も当てない（答えが来たら表から消す・昭和区は 12/26 に答え ef2dd425 が来て消した）
//   2026-12-26 昼 統括役の足し（竹内さんの答え 問い 72a522ea「駅でない印を付けて残す（おすすめ）」・KB ef2dd425）: AI が駅として学んだ行が駅でない語の時
//     （昭和区＝名古屋市の区が御堂筋線の駅として入っていた・11/04 の source ai）:
//     ⑦ not_station 学んだ駅の表 station_map のその行を消さず source not_station・確かさ 0 に（12/08 の茨城・長田区・大阪府と同じ形＝配る口の守り
//             STATION_MAP_SERVE_STATIONS_ONLY で拡張に配らない）。路線の列は元のまま残す（何を学んでいたか残る・戻せる）。当てるのは竹内さんが決めた語
//             （OWNER_NOT_STATION）の AI の学びの行だけ。手直し・コードの表・ほかの印の行は止める
//     ⑦' 同じ型（AI が駅として学んだ行が、根で駅でない語・大阪の外と分かった語）は当てずに「統括役へ」として止めた物に出す（朝の1行に数が出る）。
//             消すしかない行は今まで通り竹内さんに聞く
//   前提（12/26 に本番の DB とコードで確かめた・柱の子の候補）: 印 not_station・typo:・town: を読むのは配る口（GET /api/station-map）だけ。
//     token-resolve と resolve-search-conditions は source が unknown でない行を駅として返す（路線の列が残る not_station・typo: の行は駅のまま）＝印はこの2つの道に届いていない
import { linesDisjoint, kanjiTypoSwap, LINE_EQUIV, stationMapServable, parseCauseKey, OUT_OF_AREA_RE, PLACE_PHRASE_RE } from "./station-miss-learn";
import { mapRealproToItandi, mapRealproToReins } from "./station-line-maps";
import { KANSAI_OUTSIDE_OSAKA_SRC, FAR_AREA_SRC, VIEWING_OK_OUTSIDE_RE } from "./company-facts";

export const STATION_LEARN_VERSION = "station-learn@1";
/** 控えと要約の置き場（exam-cache の下） */
export const STATION_LEARN_DIR = "station-learn";
export const STATION_LEARN_SUMMARY_FILE = "summary.json";
/** 1回に当ててよい数の既定（超えたら1つも当てない＝分けの誤りの恐れ・統括役へ） */
export const STATION_LEARN_MAX_DEFAULT = 20;
/** 要約に残す日数 */
export const STATION_LEARN_KEEP_DAYS = 60;
/** 毎朝の当てがこの時間より古いと止まりとみなす（朝の鎖は毎朝1回・1朝の抜けまで待つ） */
export const STATION_LEARN_STALE_HOURS = 50;

export type SmRowFull = { token: string; realpro_lines?: string[] | null; itandi_lines?: string[] | null; reins_line?: string | null; source?: string | null; confidence?: number | null };
export type CauseRowLite = { cause_key: string; status?: string | null; fixed_in_version?: string | null; fixed_at?: string | null; note?: string | null };

/** 配る表 region_map の行（語→区） */
export type RegionRowLite = { token: string; ward?: string | null; confidence?: number | null; source?: string | null; priority?: number | null };

type LineVals = { realpro_lines: string[] | null; itandi_lines: string[] | null; reins_line: string | null; source: string | null; confidence: number | null };
type TypoVals = { source: string | null; confidence: number | null };
type CloseVals = { status: string | null; fixed_in_version: string | null; fixed_at: string | null; note: string | null };
type WardVals = { ward: string | null; confidence: number | null; source: string | null; priority: number | null };
export type LineChange = { kind: "line"; token: string; before: LineVals; after: LineVals; why: string; codeStale: boolean };
export type TypoChange = { kind: "typo"; token: string; before: TypoVals; after: TypoVals; why: string };
export type CloseChange = { kind: "close"; cause_key: string; before: CloseVals; after: CloseVals; why: string };
/** ④ 配る表 region_map（before が null＝行を足す・戻す時は消す） */
export type WardChange = { kind: "ward"; token: string; before: WardVals | null; after: WardVals; why: string };
/** ⑤ 学んだ駅の表 station_map の町の印 */
export type TownChange = { kind: "town"; token: string; before: TypoVals; after: TypoVals; why: string };
/** ⑥ 大阪の外の原因の行を外す（search_audit_causes・status ignored） */
export type IgnoreChange = { kind: "ignore"; cause_key: string; before: CloseVals; after: CloseVals; why: string };
/** ⑦ 学んだ駅の表 station_map の駅でない印（source not_station・確かさ 0・路線の列は触らない） */
export type NotStationChange = { kind: "not_station"; token: string; before: TypoVals; after: TypoVals; why: string };
export type SureChange = LineChange | TypoChange | CloseChange | WardChange | TownChange | IgnoreChange | NotStationChange;
export type SureKind = SureChange["kind"];
export const SURE_KINDS: readonly SureKind[] = ["line", "typo", "close", "ward", "town", "ignore", "not_station"];
export const zeroKinds = (): Record<SureKind, number> => ({ line: 0, typo: 0, close: 0, ward: 0, town: 0, ignore: 0, not_station: 0 });
export type HeldItem = { kind: SureKind; key: string; why: string };
/** 拡張の組み込みの表（STATION_LINE_MAP）の路線が路線図と重ならない駅（DB だけでは直らない・カーソルへの頼み） */
export type CodeStaleItem = { token: string; code: string[]; graph: string[] };
export type ChangeResult = "ok" | `skip:${string}` | `error:${string}`;

const arr = (v: unknown): string[] => (Array.isArray(v) ? v.map(String).filter(Boolean) : []);
const uniq = (xs: readonly string[]) => [...new Set(xs)];
const eqLine = (l: string) => LINE_EQUIV[l] ?? l;
const sameList = (a: unknown, b: unknown) => JSON.stringify(arr(a)) === JSON.stringify(arr(b));

/** 変更の鍵（控えの結果・戻した物の名簿で使う） */
export const changeKeyOf = (c: Pick<SureChange, "kind"> & { token?: string; cause_key?: string }) => (c.kind === "close" || c.kind === "ignore" ? `${c.kind}|${c.cause_key}` : `${c.kind}|${c.token}`);

/** 当ての id（JST の日時・sml-YYYYMMDD-HHMM）。同じ分に2回は呼ぶ側が - の後ろに足す */
export function applyIdOf(nowMs: number): string {
  const j = new Date(nowMs + 9 * 3_600_000).toISOString();
  return `sml-${j.slice(0, 10).replace(/-/g, "")}-${j.slice(11, 16).replace(":", "")}`;
}
/** 路線の直しの印（source）。12/08 の line_stations:1208・drift_fix:1208 と同じ形（MMDD）＝seed-maps が上書きしない */
export function lineMarkOf(applyId: string): string {
  const m = /^sml-\d{4}(\d{4})-/.exec(applyId);
  return `miss_learn:${m ? m[1] : "0000"}`;
}
/** 閉じた行の note に入れる当ての印（戻す時にこの印がある行だけ戻す） */
export const applyTagOf = (applyId: string) => `当て ${applyId}`;
export function closeNoteOf(x: { run_id: string; at: string }, applyId: string): string {
  return `後で押せた（${x.run_id}・${String(x.at).slice(0, 16)}・station-miss-learn・${applyTagOf(applyId)}）`;
}
/** 竹内さんの決めで直した原因の行の note（町→所在地） */
export function decisionCloseNoteOf(x: { token: string; ward: string; basis: string }, applyId: string): string {
  return `竹内さんの決め（${x.basis}）で「${x.token}」は所在地 ${x.ward} で探す語にした（配る表 region_map・station-miss-learn・${applyTagOf(applyId)}）`;
}

// ── ⑥ 大阪の外（竹内さんの決め 12/26・KB a56c86d6・問い 461b7e11「はい、学ばない（おすすめ）」）──────────
export const OUTSIDE_OSAKA_DECISION = { kb: "a56c86d6", question: "461b7e11", basis: "竹内さん 12/26・KB a56c86d6・問い 461b7e11" } as const;
/** 問いに出た京都の駅（円町・二条・丹波口）。名前だけでは大阪の外と分からない駅は、この表に入れた物だけ外す（推測で足さない） */
export const OUTSIDE_OSAKA_STATIONS: ReadonlySet<string> = new Set(["円町", "二条", "丹波口"]);
/** 神戸市・京都市だけにある区の名前（大阪にもある 北区・中央区・西区・南区 は入れない） */
const KOBE_KYOTO_WARD_RE = /^(?:神戸市|京都市)?(?:東灘区|灘区|兵庫区|長田区|須磨区|垂水区|上京区|中京区|下京区|左京区|右京区|東山区|山科区|伏見区|西京区)$/;
/** 府県の表の字を含む大阪の言葉（淀川区の西宮原＝「西宮」を含む）。外さない */
const OSAKA_WORDS_WITH_OUTSIDE_NAME_RE = /西宮原/;
const OUTSIDE_PREF_RE = new RegExp(`${KANSAI_OUTSIDE_OSAKA_SRC}|${FAR_AREA_SRC}`);
/**
 * 大阪の外の駅・区と読めた理由（読めなければ null・純）。外す物だけを確かに読む（迷う物は null＝今まで通り竹内さんに聞く候補）:
 *   外さない: 空・尼崎と三ノ宮（内覧できる・company-facts VIEWING_OK_OUTSIDE_RE）・「線」を含む語（JR神戸線・阪急京都線＝大阪の路線）・向きの言葉（神戸方面・京都寄り）・
 *     空港（伊丹空港＝大阪の空港）・府県の字を含む大阪の言葉（西宮原）
 *   外す: 問いの駅（円町・二条・丹波口）・神戸と京都だけの区（東灘区・灘区 等）・会社の事実の府県と主な市の字（京都・神戸・奈良・東京 等＝company-facts の正本）・名古屋の区（OUT_OF_AREA_RE）
 */
export function outsideOsakaOf(raw: string | null | undefined): string | null {
  const s = String(raw ?? "").normalize("NFKC").trim();
  if (!s || VIEWING_OK_OUTSIDE_RE.test(s)) return null;
  if (/線/.test(s) || PLACE_PHRASE_RE.test(s) || /空港/.test(s) || OSAKA_WORDS_WITH_OUTSIDE_NAME_RE.test(s)) return null;
  if (OUTSIDE_OSAKA_STATIONS.has(s)) return "京都の駅（問い 461b7e11 の駅）";
  if (KOBE_KYOTO_WARD_RE.test(s)) return "神戸・京都の区";
  const m = OUTSIDE_PREF_RE.exec(s);
  if (m) return `大阪府の外の地名「${m[0]}」`;
  const n = OUT_OF_AREA_RE.exec(s);
  if (n) return `名古屋などの地名「${n[0]}」`;
  return null;
}
/** 外した行の note（戻す時にこの印がある行だけ戻す） */
export function outsideNoteOf(x: { token: string; reason: string }, applyId: string): string {
  return `竹内さんの決め（${OUTSIDE_OSAKA_DECISION.basis}）で大阪の外（${x.reason}）＝外れに数えない・学ばない（station-miss-learn・${applyTagOf(applyId)}）`;
}
/**
 * 竹内さんへの問いの答え待ちの語（語→問いの id 頭8字）。どの種類も自動で当てない。答えが来たらこの表から消す（台帳 #1445）
 *   12/26 昼: 昭和区（問い 72a522ea）は答え「駅でない印を付けて残す（おすすめ）」KB ef2dd425 が来たので消した → ⑦ OWNER_NOT_STATION へ（原因の行は ⑥ で外す）
 */
export const PENDING_OWNER_TOKENS: Readonly<Record<string, string>> = {};

// ── ⑦ 駅でない印（竹内さんの決め 12/26・KB ef2dd425・問い 72a522ea「駅でない印を付けて残す（おすすめ）」）──────────
export const NOT_STATION_DECISION = { kb: "ef2dd425", question: "72a522ea", basis: "竹内さん 12/26・KB ef2dd425・問い 72a522ea" } as const;
/** 学んだ駅の表の印（配る口の守りが配らない・seed-maps の守りが上書きしない） */
export const NOT_STATION_MARK = "not_station";
/**
 * 竹内さんが「駅でない」と決めた語（語→決め）。ここにある語の AI の学びの行だけ ⑦ で印を付ける（推測で足さない・同じ型は ⑦' で統括役へ上げる）
 *   昭和区: 名古屋市の区。11/04 に AI（source ai・確かさ 80）が御堂筋線の駅として学んだ行（問い 72a522ea）
 */
export const OWNER_NOT_STATION: Readonly<Record<string, { kb: string; question: string; basis: string }>> = {
  昭和区: { kb: NOT_STATION_DECISION.kb, question: NOT_STATION_DECISION.question, basis: `${NOT_STATION_DECISION.basis}・名古屋市の区` },
};
/** 止めた物のうち統括役へ上げる案（⑦' 同じ型）の頭の字。朝の1行がこの字で数える */
export const PROPOSE_PREFIX = "統括役へ: ";

/**
 * 自動で書いてよい行の印（source）。名前の分かっている機械の印だけ（許しの一覧）。
 *   書かない: manual（スタッフの手直し）・drift_hold:*（人の決め待ち）・town:・typo:・not_station・名前の分からない印
 *   unknown（否定の控え）は、路線図の正式名の駅の時だけ呼ぶ側が渡す（路線の直しの入口で exact を見る）
 */
export function isAutoEditableSource(source: string | null | undefined): boolean {
  const s = String(source ?? "").trim();
  if (!s) return true;
  if (["hardcoded", "web_search", "deepseek_nearby", "deepseek", "ai", "resolve-area", "resolve-area-nl", "unknown"].includes(s)) return true;
  return /^(line_stations|seed_maps|drift_fix|miss_learn):/.test(s);
}

/**
 * コードの表にある誤字（②）: コードの別名の表がこの字を「1字違いの別の駅」に直し、この字そのものは路線図の駅でない時だけ、正しい駅の名前を返す。
 *   略称（天六）・ひらがな（あびこ）・字の形の違い（ヶ/ケ・丁目の数字＝keyOf で同じになる）は誤字にしない
 */
export function codeTableTypoOf(token: string, deps: { aliasOf(t: string): string | undefined; keyOf(t: string): string; isGraphStation(t: string): boolean; isExactStation(t: string): boolean }): string | null {
  const canon = deps.aliasOf(token);
  if (!canon || canon === token) return null;
  if (deps.isGraphStation(token)) return null;
  if (!deps.isExactStation(canon)) return null;
  if (!kanjiTypoSwap(deps.keyOf(token), deps.keyOf(canon))) return null;
  return canon;
}

export type LineFixInput = {
  token: string;
  /** 路線図の路線（JR の愛称のままでもよい・ここで正式名に寄せる） */
  graphLines: string[];
  /** 拡張の組み込みの表 STATION_LINE_MAP の路線（無ければ空） */
  codeLines: string[];
  /** 路線図の正式名がこの字のまま（normStation で別の駅に寄らない＝能勢電平野→平野 のような読みの寄せが無い） */
  exact: boolean;
};
export type TypoInput = { token: string; canonical: string; from: "cause" | "code" };
export type CloseInput = { cause_key: string; fixed_in_version: string | null; run_id: string; at: string };
/** 竹内さんが所在地と決めた町の語（area-town-words AREA_TOWN_WARDS）。kb は決めの KB の id（印 owner:<kb> に入れる） */
export type TownWardInput = { token: string; ward: string; kb: string; basis: string };
/** ⑥ 大阪の外と読んだ原因の行（根 off_area で特徴 outsideOsaka がある open の行・reason は outsideOsakaOf の理由） */
export type OutsideInput = { cause_key: string; token: string; reason: string };
/** ⑦ 竹内さんが駅でないと決めた語（OWNER_NOT_STATION から呼ぶ側が作る） */
export type NotStationInput = { token: string; kb: string; basis: string };
/** ⑦' 同じ型の疑い（根で駅でない語・大阪の外と確かに分かった原因の行の語・why は根の理由）。当てずに統括役へ */
export type NotStationSuspect = { token: string; why: string };

/** 町→所在地の印（region_map の source）。竹内さんの決めの KB の id を残す */
export const ownerMarkOf = (kb: string) => `owner:${String(kb).trim() || "?"}`;
/** AI の学び（竹内さんの決めで直してよい region_map の印・station_map の AI の学びも同じ名前＝12/26 の本番の配る口で ai 11・deepseek_nearby 15・web_search 7 等） */
const REGION_AI_SOURCES = new Set(["ai", "deepseek", "deepseek_nearby", "web_search", "resolve-area", "resolve-area-nl"]);

export type SurePlan = {
  applyId: string;
  changes: SureChange[];
  held: HeldItem[];
  codeStale: CodeStaleItem[];
  /** 印の済み・配っていない等で当てる物が無かった数（種類ごと） */
  already: Record<SureKind, number>;
  /** 当てる数が上限を超えた（1つも当てない） */
  over: boolean;
  max: number;
};

/** 確かな3つ（＋竹内さんが決めた町→所在地・大阪の外・駅でない語）の案（純）。書くのは呼ぶ側。並びは ① 路線 → ② 誤字 → ③ 閉じる → ④ 配る表の区 → ⑤ 町の印 → ⑥ 外す → ⑦ 駅でない印 */
export function planSureApply(o: {
  applyId: string; nowIso: string;
  lines: readonly LineFixInput[]; typos: readonly TypoInput[]; closes: readonly CloseInput[];
  rows: readonly SmRowFull[]; causes: readonly CauseRowLite[];
  /** 町→所在地（無ければ ④⑤ は案に出ない） */
  towns?: readonly TownWardInput[]; regions?: readonly RegionRowLite[];
  /** 大阪の外（無ければ ⑥ は案に出ない） */
  outside?: readonly OutsideInput[];
  /** 竹内さんが駅でないと決めた語（無ければ ⑦ は案に出ない）と、同じ型の疑い（⑦'・当てずに統括役へ） */
  notStations?: readonly NotStationInput[]; suspects?: readonly NotStationSuspect[];
  /** 答え待ちの語（既定 PENDING_OWNER_TOKENS・試験で差し替える） */
  pending?: Readonly<Record<string, string>>;
  blocked?: ReadonlySet<string>; max?: number; only?: ReadonlySet<SureKind>;
}): SurePlan {
  const rows = new Map(o.rows.map((r) => [r.token, r] as const));
  const causes = new Map(o.causes.map((c) => [c.cause_key, c] as const));
  const regions = new Map((o.regions ?? []).map((r) => [r.token, r] as const));
  const blocked = o.blocked ?? new Set<string>();
  const want = (k: SureKind) => !o.only || o.only.has(k);
  const changes: SureChange[] = [], held: HeldItem[] = [], codeStale: CodeStaleItem[] = [];
  const already: Record<SureKind, number> = zeroKinds();
  const mark = lineMarkOf(o.applyId);

  // ① 路線の直し
  const seenLine = new Set<string>();
  for (const x of want("line") ? o.lines : []) {
    if (!x.token || seenLine.has(x.token)) continue;
    seenLine.add(x.token);
    const target = uniq(arr(x.graphLines).map(eqLine));
    const code = arr(x.codeLines);
    const codeBad = code.length > 0 && target.length > 0 && linesDisjoint(code, target);
    if (codeBad) codeStale.push({ token: x.token, code, graph: target });
    const hold = (why: string) => held.push({ kind: "line", key: x.token, why });
    if (blocked.has(`line|${x.token}`)) { hold("前に戻した直し（もう自動で当てない）"); continue; }
    if (!x.exact) { hold("路線図の正式名と字が違う（読みの寄せで別の駅になる恐れ）"); continue; }
    if (!target.length) { hold("路線図に路線が無い"); continue; }
    const row = rows.get(x.token);
    if (!row) { hold(codeBad ? "DB に行が無い（足さない）・路線は拡張の組み込みの表から来ている＝拡張の表の直し（カーソルへ）" : "DB に行が無い（足さない）"); continue; }
    if (!isAutoEditableSource(row.source)) { hold(`印 ${row.source} の行は自動で書かない（手直し・人の決め待ち・町・誤字・駅でない語）`); continue; }
    const cur = arr(row.realpro_lines);
    if (cur.length && !linesDisjoint(cur, target)) {
      if (codeBad) already.line++; // DB は合っている＝直すのは拡張の表（codeStale に出した）
      else hold("DB も拡張の表も路線図と重なる（直す路線が無い・押し方の根かも）");
      continue;
    }
    const it = mapRealproToItandi(target), re = mapRealproToReins(target);
    if (it.unmapped.length || !re) { hold(`リアプロ→ITANDI・REINS の対応表に無い路線（${uniq([...it.unmapped, ...(re ? [] : [target[0]])]).join("・")}）`); continue; }
    changes.push({
      kind: "line", token: x.token, codeStale: codeBad,
      before: { realpro_lines: row.realpro_lines ?? null, itandi_lines: row.itandi_lines ?? null, reins_line: row.reins_line ?? null, source: row.source ?? null, confidence: row.confidence ?? null },
      after: { realpro_lines: target, itandi_lines: it.lines, reins_line: re, source: mark, confidence: 90 },
      why: `DB の路線（${cur.join("・") || "空"}）が路線図（${target.join("・")}）と重ならない${codeBad ? "・拡張の組み込みの表も違う（カーソルへ）" : ""}`,
    });
  }

  // ② 誤字の印
  const seenTypo = new Set<string>();
  for (const x of want("typo") ? o.typos : []) {
    if (!x.token || !x.canonical || seenTypo.has(x.token)) continue;
    seenTypo.add(x.token);
    const row = rows.get(x.token);
    if (blocked.has(`typo|${x.token}`)) { held.push({ kind: "typo", key: x.token, why: "前に戻した印（もう自動で当てない）" }); continue; }
    if (!row || String(row.source ?? "").startsWith("typo:") || !stationMapServable(row)) { already.typo++; continue; } // 行が無い・印済み・配っていない＝当てる物なし
    if (!isAutoEditableSource(row.source)) { held.push({ kind: "typo", key: x.token, why: `印 ${row.source} の行は自動で書かない` }); continue; }
    changes.push({
      kind: "typo", token: x.token,
      before: { source: row.source ?? null, confidence: row.confidence ?? null },
      after: { source: `typo:${x.canonical}`, confidence: 0 },
      why: `コードの表の誤字（正しくは ${x.canonical}・${x.from === "cause" ? "押せなかった原因の行から" : "別名の表から"}）を駅として配らない`,
    });
  }

  // ③ 後で押せた行を閉じる
  const seenClose = new Set<string>();
  for (const x of want("close") ? o.closes : []) {
    if (!x.cause_key || seenClose.has(x.cause_key)) continue;
    seenClose.add(x.cause_key);
    if (blocked.has(`close|${x.cause_key}`)) { held.push({ kind: "close", key: x.cause_key, why: "前に戻した閉じ（もう自動で閉じない）" }); continue; }
    const c = causes.get(x.cause_key);
    if (!c || (c.status ?? "open") !== "open") { already.close++; continue; }
    changes.push({
      kind: "close", cause_key: x.cause_key,
      before: { status: c.status ?? "open", fixed_in_version: c.fixed_in_version ?? null, fixed_at: c.fixed_at ?? null, note: c.note ?? null },
      after: { status: "fixed", fixed_in_version: x.fixed_in_version, fixed_at: o.nowIso, note: closeNoteOf(x, o.applyId) },
      why: `後で同じサイトで押せた（${x.run_id}・版 ${x.fixed_in_version ?? "?"}）`,
    });
  }

  // ④ 配る表の区（region_map）と ⑤ 町の印（station_map）: 竹内さんが所在地と決めた町の語だけ
  const seenTown = new Set<string>();
  for (const x of o.towns ?? []) {
    const token = String(x.token ?? "").trim(), ward = String(x.ward ?? "").trim(), kb = String(x.kb ?? "").trim();
    if (!token || seenTown.has(token)) continue;
    seenTown.add(token);
    if (!ward || !/[市区町村郡]$/.test(ward) || !kb) {
      if (want("ward")) held.push({ kind: "ward", key: token, why: "区の名前か決めの KB の id が無い（決めの表の形の誤り）" });
      continue;
    }
    if (want("ward")) {
      const cur = regions.get(token);
      const after: WardVals = { ward, confidence: 100, source: ownerMarkOf(kb), priority: 100 };
      if (blocked.has(`ward|${token}`)) held.push({ kind: "ward", key: token, why: "前に戻した区（もう自動で当てない）" });
      else if (cur && cur.ward === ward) already.ward++; // 同じ区がもう配られている（印は変えない）
      else if (cur && !REGION_AI_SOURCES.has(String(cur.source ?? ""))) held.push({ kind: "ward", key: token, why: `配る表に別の区（${cur.ward ?? "空"}・印 ${cur.source ?? "空"}）がある＝拡張のコードの表か手直し（人が決める）` });
      else {
        changes.push({
          kind: "ward", token,
          before: cur ? { ward: cur.ward ?? null, confidence: cur.confidence ?? null, source: cur.source ?? null, priority: cur.priority ?? null } : null,
          after,
          why: `${cur ? `AI の学びの区（${cur.ward ?? "空"}）を` : "配る表に"}竹内さんの決め（${x.basis || kb}）の所在地 ${ward} ${cur ? "に直す" : "を足す"}（拡張の仕分けで「地域」になる）`,
        });
      }
    }
    if (want("town")) {
      const row = rows.get(token);
      const townMark = `town:${ward}`;
      if (blocked.has(`town|${token}`)) held.push({ kind: "town", key: token, why: "前に戻した町の印（もう自動で当てない）" });
      else if (!row || String(row.source ?? "") === townMark) already.town++; // 行が無い（足さない）・印済み
      else if (String(row.source ?? "").startsWith("town:")) held.push({ kind: "town", key: token, why: `別の町の印（${row.source}）がある（人が決める）` });
      else if (arr(row.realpro_lines).length || arr(row.itandi_lines).length) held.push({ kind: "town", key: token, why: "路線のある行（駅かもしれない）は町の印にしない" });
      else if (!isAutoEditableSource(row.source)) held.push({ kind: "town", key: token, why: `印 ${row.source} の行は自動で書かない` });
      else {
        changes.push({
          kind: "town", token,
          before: { source: row.source ?? null, confidence: row.confidence ?? null },
          after: { source: townMark, confidence: 0 },
          why: `町の語（${ward}・竹内さんの決め ${x.basis || kb}）を駅として配らない印（12/08 の堀江・新町と同じ形）`,
        });
      }
    }
    // ③' その語の押せなかった原因の行を決めで閉じる（配る表にもうその区がある語か、この回で ④ を当てる語だけ＝配る表に入らないと直っていない）
    const curRegion = regions.get(token);
    const wardOk = (!!curRegion && curRegion.ward === ward) || changes.some((c) => c.kind === "ward" && c.token === token);
    if (want("close") && wardOk) {
      for (const c of o.causes) {
        const p = parseCauseKey(c.cause_key);
        if (p.name !== token || (p.kind !== "station_missing" && p.kind !== "area_unresolved") || seenClose.has(c.cause_key)) continue;
        seenClose.add(c.cause_key);
        if (blocked.has(`close|${c.cause_key}`)) { held.push({ kind: "close", key: c.cause_key, why: "前に戻した閉じ（もう自動で閉じない）" }); continue; }
        if ((c.status ?? "open") !== "open") { already.close++; continue; }
        changes.push({
          kind: "close", cause_key: c.cause_key,
          before: { status: c.status ?? "open", fixed_in_version: c.fixed_in_version ?? null, fixed_at: c.fixed_at ?? null, note: c.note ?? null },
          after: { status: "fixed", fixed_in_version: null, fixed_at: o.nowIso, note: decisionCloseNoteOf({ token, ward, basis: x.basis || kb }, o.applyId) },
          why: `竹内さんの決め（${x.basis || kb}）で所在地 ${ward} で探す語にした（版は空＝閉じた後に同じ原因が出たら再発）`,
        });
      }
    }
  }

  // ⑥ 大阪の外を外す（竹内さんの決め 12/26・KB a56c86d6）。同じ回で閉じる行（③・③'）は外さない・読みは呼ぶ側の理由をここでも確かめ直す（悪い入力を止める）
  const seenIgnore = new Set<string>();
  for (const x of want("ignore") ? o.outside ?? [] : []) {
    const key = String(x.cause_key ?? "").trim(), token = String(x.token ?? "").trim();
    if (!key || seenIgnore.has(key) || seenClose.has(key)) continue;
    seenIgnore.add(key);
    const hold = (why: string) => held.push({ kind: "ignore", key, why });
    if (blocked.has(`ignore|${key}`)) { hold("前に戻した外し（もう自動で外さない）"); continue; }
    const p = parseCauseKey(key);
    if (!token || p.name !== token || (p.kind !== "station_missing" && p.kind !== "area_unresolved")) { hold("原因の行の鍵と語が合わない（入力の形の誤り）"); continue; }
    const reason = outsideOsakaOf(token);
    if (!reason) { hold("大阪の外と読めない（尼崎・三ノ宮・路線の名前・向きの言葉は外さない）"); continue; }
    const c = causes.get(key);
    if (!c || (c.status ?? "open") !== "open") { already.ignore++; continue; }
    changes.push({
      kind: "ignore", cause_key: key,
      before: { status: c.status ?? "open", fixed_in_version: c.fixed_in_version ?? null, fixed_at: c.fixed_at ?? null, note: c.note ?? null },
      after: { status: "ignored", fixed_in_version: null, fixed_at: null, note: outsideNoteOf({ token, reason }, o.applyId) },
      why: `大阪の外（${reason}）＝竹内さんの決め（${OUTSIDE_OSAKA_DECISION.basis}）で外れに数えない・学ばない`,
    });
  }

  // ⑦ 駅でない印（竹内さんの決め 12/26・KB ef2dd425）: 決めた語の AI の学びの行だけ、行を消さず source not_station・確かさ 0 に（路線の列は触らない＝元の値が残る）
  const seenNs = new Set<string>();
  for (const x of want("not_station") ? o.notStations ?? [] : []) {
    const token = String(x.token ?? "").trim(), kb = String(x.kb ?? "").trim();
    if (!token || seenNs.has(token)) continue;
    seenNs.add(token);
    const hold = (why: string) => held.push({ kind: "not_station", key: token, why });
    if (!kb) { hold("決めの KB の id が無い（決めの表の形の誤り）"); continue; }
    if (blocked.has(`not_station|${token}`)) { hold("前に戻した印（もう自動で当てない）"); continue; }
    const row = rows.get(token);
    if (!row || String(row.source ?? "") === NOT_STATION_MARK) { already.not_station++; continue; } // 行が無い（足さない）・印済み
    if (!REGION_AI_SOURCES.has(String(row.source ?? ""))) { hold(`印 ${row.source ?? "空"} の行は AI の学びでない（手直し・コードの表・ほかの印＝人が決める）`); continue; }
    changes.push({
      kind: "not_station", token,
      before: { source: row.source ?? null, confidence: row.confidence ?? null },
      after: { source: NOT_STATION_MARK, confidence: 0 },
      why: `駅でない語（竹内さんの決め ${x.basis || kb}）を駅として配らない印（行と路線の列は残す・12/08 の茨城・長田区・大阪府と同じ形）`,
    });
  }
  // ⑦' 同じ型（AI が駅として学んだ行が、根で駅でない語・大阪の外と分かった語）は当てずに統括役へ上げる（消すしかない行は今まで通り竹内さんに聞く）
  for (const s of want("not_station") ? o.suspects ?? [] : []) {
    const token = String(s.token ?? "").trim();
    if (!token || seenNs.has(token)) continue;
    seenNs.add(token);
    const row = rows.get(token);
    if (!row || !REGION_AI_SOURCES.has(String(row.source ?? ""))) continue; // AI の学びで駅として配っている行だけ（印済み・手直し・コードの表は出さない）
    held.push({ kind: "not_station", key: token, why: `${PROPOSE_PREFIX}AI が駅として学んだ行（印 ${row.source}・路線 ${arr(row.realpro_lines).join("・") || "空"}）が駅でない語（${String(s.why ?? "").trim() || "根の理由なし"}）→ 駅でない印を付けて残す案（KB ${NOT_STATION_DECISION.kb} の型・当てるなら OWNER_NOT_STATION に1行）` });
  }

  // 竹内さんへの問いの答え待ちの語は、どの種類も当てない（③' の閉じも同じ語なので一緒に止まる）
  const pending = o.pending ?? PENDING_OWNER_TOKENS;
  const kept: SureChange[] = [];
  for (const c of changes) {
    const key = c.kind === "close" || c.kind === "ignore" ? c.cause_key : c.token;
    const tok = c.kind === "close" || c.kind === "ignore" ? parseCauseKey(c.cause_key).name : c.token;
    const q = Object.prototype.hasOwnProperty.call(pending, tok) ? pending[tok] : undefined;
    if (q) held.push({ kind: c.kind, key, why: `竹内さんへの問い ${q} の答え待ち（答えが来るまで当てない）` });
    else kept.push(c);
  }

  const max = Math.max(0, o.max ?? STATION_LEARN_MAX_DEFAULT);
  return { applyId: o.applyId, changes: kept, held, codeStale, already, over: kept.length > max, max };
}

export const countByKind = (cs: readonly Pick<SureChange, "kind">[]): Record<SureKind, number> => {
  const n: Record<SureKind, number> = zeroKinds();
  for (const c of cs) n[c.kind]++;
  return n;
};

// ── 控え（当てる前に書く）と戻し ──────────────────────────────────────────
export type ApplyJournal = {
  version: string; applyId: string; at: string;
  changes: SureChange[]; held: HeldItem[]; codeStale: CodeStaleItem[];
  /** changeKeyOf ごとの結果（書く前は空・1行ずつ足す） */
  results: Record<string, ChangeResult>;
};
export function journalOf(plan: SurePlan, nowIso: string): ApplyJournal {
  return { version: STATION_LEARN_VERSION, applyId: plan.applyId, at: nowIso, changes: plan.changes, held: plan.held, codeStale: plan.codeStale, results: {} };
}
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
/** 控えを読む（形が違う・版が違う物は null＝戻しに使わない） */
export function parseApplyJournal(text: string): ApplyJournal | null {
  let j: unknown;
  try { j = JSON.parse(text); } catch { return null; }
  if (!isObj(j) || j.version !== STATION_LEARN_VERSION || typeof j.applyId !== "string" || !/^sml-\d{8}-\d{4}/.test(j.applyId) || !Array.isArray(j.changes) || !isObj(j.results)) return null;
  for (const c of j.changes) {
    if (!isObj(c) || !isObj(c.after)) return null;
    // 前の値が null でよいのは ④ 配る表の区を足した時だけ（戻す時は消す）
    if (!(isObj(c.before) || (c.kind === "ward" && c.before === null))) return null;
    if (c.kind === "close" || c.kind === "ignore" ? typeof c.cause_key !== "string" : !(SURE_KINDS as readonly unknown[]).includes(c.kind) || typeof c.token !== "string") return null;
  }
  return j as unknown as ApplyJournal;
}

/**
 * 戻してよいか（純）。当てた結果が ok の変更で、今の値が当ての後の値のままの時だけ戻す（後で誰かが直した行は触らない）。
 *   路線: source が当ての印のまま・リアプロの路線が当ての値のまま／誤字・町の印: source が当ての印のまま／閉じ: fixed のまま・note に当ての印
 *   配る表の区: 区と印が当ての値のまま（足した行は消す＝remove・前の行があった時は前の値に戻す）／外し: ignored のまま・note に当ての印
 */
export function revertDecisionOf(c: SureChange, cur: SmRowFull | CauseRowLite | RegionRowLite | null | undefined, applyId: string, result: ChangeResult | undefined): { restore: boolean; remove?: boolean; why: string } {
  if (result !== "ok") return { restore: false, why: `当てていない（${result ?? "結果なし"}）` };
  if (!cur) return { restore: false, why: "今の行が無い" };
  if (c.kind === "ward") {
    const g = cur as RegionRowLite;
    if ((g.source ?? null) !== c.after.source || (g.ward ?? null) !== c.after.ward) return { restore: false, why: `今の区・印が ${g.ward ?? "空"}・${g.source ?? "空"}（当ての後に変わった）` };
    return c.before === null ? { restore: true, remove: true, why: "足した区の行を消す" } : { restore: true, why: "区を前の値に戻す" };
  }
  if (c.kind === "close" || c.kind === "ignore") {
    const k = cur as CauseRowLite;
    const want = c.kind === "close" ? "fixed" : "ignored";
    if ((k.status ?? "open") !== want) return { restore: false, why: `今の状態が ${k.status ?? "open"}（当ての後に変わった）` };
    if (!String(k.note ?? "").includes(applyTagOf(applyId))) return { restore: false, why: "note に当ての印が無い（後で誰かが書き直した）" };
    return { restore: true, why: c.kind === "close" ? "閉じを戻す" : "外しを戻す" };
  }
  const r = cur as SmRowFull;
  if ((r.source ?? null) !== c.after.source) return { restore: false, why: `今の source が ${r.source ?? "空"}（当ての後に変わった）` };
  if (c.kind === "line" && !sameList(r.realpro_lines, c.after.realpro_lines)) return { restore: false, why: "今のリアプロの路線が当ての値と違う（後で誰かが直した）" };
  return { restore: true, why: c.kind === "line" ? "路線の直しを戻す" : c.kind === "town" ? "町の印を戻す" : c.kind === "not_station" ? "駅でない印を戻す" : "誤字の印を戻す" };
}

// ── 要約（流れの点検が読む）────────────────────────────────────────────
export type StationLearnEvent = {
  at: string; kind: "apply" | "revert"; applyId: string;
  line: number; typo: number; close: number;
  /** ④ 配る表の区・⑤ 町の印（12/26 から・前の要約には無い＝0） */
  ward: number; town: number;
  /** ⑥ 大阪の外を外した数（12/26 から・前の要約には無い＝0） */
  ignore: number;
  /** ⑦ 駅でない印の数（12/26 昼から・前の要約には無い＝0） */
  not_station: number;
  /** 案の数（当てる前）・止めた数・拡張の表の直しの数・上限超え */
  planned: number; held: number; codeStale: number; over: boolean;
};
export type StationLearnSummary = { version: string; updatedAt: string; events: StationLearnEvent[]; blocked: Array<{ key: string; applyId: string; at: string }> };

export function parseSummary(json: unknown): StationLearnSummary | null {
  if (!isObj(json) || json.version !== STATION_LEARN_VERSION || !Array.isArray(json.events)) return null;
  const events = (json.events as unknown[]).filter((e): e is StationLearnEvent => isObj(e) && (e.kind === "apply" || e.kind === "revert") && typeof e.at === "string" && Number.isFinite(Date.parse(e.at)) && typeof e.applyId === "string")
    .map((e) => ({ ...e, line: Number(e.line) || 0, typo: Number(e.typo) || 0, close: Number(e.close) || 0, ward: Number(e.ward) || 0, town: Number(e.town) || 0, ignore: Number(e.ignore) || 0, not_station: Number(e.not_station) || 0, planned: Number(e.planned) || 0, held: Number(e.held) || 0, codeStale: Number(e.codeStale) || 0, over: e.over === true }));
  const blocked = Array.isArray(json.blocked) ? (json.blocked as unknown[]).filter((b): b is { key: string; applyId: string; at: string } => isObj(b) && typeof b.key === "string" && /^(line|typo|close|ward|town|ignore|not_station)\|/.test(b.key)) : [];
  return { version: STATION_LEARN_VERSION, updatedAt: String(json.updatedAt ?? ""), events, blocked };
}

/** 要約に1回分を足す（古い回は keepDays で落とす・戻した物の名簿は落とさない） */
export function foldSummary(prev: StationLearnSummary | null, ev: StationLearnEvent, nowMs: number, addBlocked: readonly string[] = [], keepDays = STATION_LEARN_KEEP_DAYS): StationLearnSummary {
  const since = nowMs - keepDays * 86_400_000;
  const events = [...(prev?.events ?? []).filter((e) => Date.parse(e.at) >= since), ev].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  const blocked = [...(prev?.blocked ?? [])];
  for (const key of addBlocked) if (!blocked.some((b) => b.key === key)) blocked.push({ key, applyId: ev.applyId, at: ev.at });
  return { version: STATION_LEARN_VERSION, updatedAt: new Date(nowMs).toISOString(), events, blocked };
}

export type StationLearnApplyFact = {
  lastApplyAt: string | null; lastOver: boolean; runs14d: number;
  /** 14日に直した数（① 路線＋② 誤字＋④ 配る表の区＋⑤ 町の印＋⑦ 駅でない印）と内訳・14日に当てで閉じた数 */
  fixed14d: number; line14d: number; typo14d: number; town14d: number; closedByApply14d: number;
  /** 14日に大阪の外として外した原因の行（⑥・竹内さんの決め a56c86d6・外れに数えない） */
  ignored14d: number;
  reverted14d: number; reverted7d: number;
  /** 最後の当ての時の、拡張の組み込みの表の直し待ち（カーソルへ）の数 */
  codeStale: number;
};
/** 要約から朝の点検の数（純）。形が違えば null */
export function stationLearnApplyFactOf(json: unknown, nowMs: number): StationLearnApplyFact | null {
  const s = parseSummary(json);
  if (!s) return null;
  const within = (e: StationLearnEvent, days: number) => nowMs - Date.parse(e.at) <= days * 86_400_000 && Date.parse(e.at) <= nowMs + 60_000;
  const applies = s.events.filter((e) => e.kind === "apply");
  const a14 = applies.filter((e) => within(e, 14));
  const r = s.events.filter((e) => e.kind === "revert");
  const sum = (xs: StationLearnEvent[], f: (e: StationLearnEvent) => number) => xs.reduce((n, e) => n + f(e), 0);
  const last = applies[applies.length - 1] ?? null;
  const allKinds = (e: StationLearnEvent) => e.line + e.typo + e.close + e.ward + e.town + e.ignore + e.not_station;
  return {
    lastApplyAt: last?.at ?? null, lastOver: !!last?.over, runs14d: a14.length,
    line14d: sum(a14, (e) => e.line), typo14d: sum(a14, (e) => e.typo), town14d: sum(a14, (e) => e.ward + e.town),
    fixed14d: sum(a14, (e) => e.line + e.typo + e.ward + e.town + e.not_station), closedByApply14d: sum(a14, (e) => e.close),
    ignored14d: sum(a14, (e) => e.ignore),
    reverted14d: sum(r.filter((e) => within(e, 14)), allKinds),
    reverted7d: sum(r.filter((e) => within(e, 7)), allKinds),
    codeStale: last?.codeStale ?? 0,
  };
}

/** 朝の鎖の終わりの1行（係の記録に出る） */
export function sureApplyLine(o: { mode: "dry" | "apply" | "stopped"; plan: SurePlan; applied?: Record<SureKind, number>; journalName?: string | null }): string {
  const p = countByKind(o.plan.changes), a = o.applied;
  const done = o.plan.already;
  const propose = o.plan.held.filter((h) => h.why.startsWith(PROPOSE_PREFIX)).length;
  const head = o.mode === "apply" ? (o.plan.over ? `当てない（案 ${o.plan.changes.length} が上限 ${o.plan.max} を超えた・分けを確かめる）` : `当てた 路線 ${a?.line ?? 0}・誤字 ${a?.typo ?? 0}・閉じる ${a?.close ?? 0}・町→所在地 ${(a?.ward ?? 0) + (a?.town ?? 0)}・大阪の外 ${a?.ignore ?? 0}・駅でない印 ${a?.not_station ?? 0}`)
    : o.mode === "stopped" ? "止めてある（STATION_LEARN_APPLY=off・案だけ）" : "案（dry）";
  return `駅の学び（確かな3つ・#1445）: ${head}／案 路線 ${p.line}・誤字 ${p.typo}・閉じる ${p.close}・町→所在地 ${p.ward}+${p.town}・大阪の外 ${p.ignore}・駅でない印 ${p.not_station}・止めた ${o.plan.held.length}${propose ? `（うち統括役へ 駅でない印の案 ${propose}）` : ""}・済み ${done.line + done.typo + done.close + done.ward + done.town + done.ignore + done.not_station}・拡張の表の直し（カーソルへ）${o.plan.codeStale.length}${o.journalName ? `・控え ${o.journalName}` : ""}`;
}
