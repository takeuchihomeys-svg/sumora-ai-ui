// app/lib/station-expect.ts — 駅の想定（竹内さん本人の最新の記録から毎朝作る駅の地図の表）の形・読み・1行（純関数・LLM 0・DB 0）
//
// 2026-12-28 作業員W1（台帳 #1964・柱4 地図の土台・KB 181aad1b〔P1・12/28 10時台〕・67392bcb・584dd29b）:
//   私の要約（竹内さんの決め）: 駅の地図は竹内さん本人の最新の記録から毎朝作り直し、AIX-META（ブレインが判断する前の材料）に届ける。
//     確かめは、本番で届いた数と当てはまり（次の駅・申込の見込み）で見る。
//   統括役 12/28 10〜11時台の決め（私の要約）:
//     置き場: quality_daily に1日1行（metric route:station_expect・scope all・detail に表・DDL なし）。作るのは夜の鎖の scripts/station-expect-build.ts --write。
//     読む: STATION_EXPECT_LINE（既定 off）の時だけ station-expect-server.ts が 1.5秒まで読む（30分は置く）。off は DB を読まない＝地図の文は1字も変わらない。
//       読めない・2日より古い・版や地図の駅が違う表は null＝文は今のまま。試験の回は DB を読まず写し（station-expect-snapshot.ts）を読む。
//     1行の中身: 次の駅（W2 の map-check の朝の数が選んだ段・⓪-2 の決めで1手先は駅×場面）＋一手ごとの次の駅＋駅ごとの申込の見込み（駅の段だけ）。
//       一手ごとの申込は出さない・一番良い一手を勧めない（P0 9eb6aa9c「判断はすべてブレイン基準」・一手はブレインが会話を読んで決める）。
//     どのマスにも元の印（竹内さん本人／磨いた従業員〔#2002 が埋める・今は 0〕／上の段へ戻した）。本人の番が thinN（MAP_THIN_N と同じ 5番）に届かないマスは
//       上の段（駅）へ戻し、戻した事を文に出す。一手ごとの数は本人と確かめた一手だけ（turn-outcomes.labelNoiseOf の style_writer・aix_no_press・aix_unknown を除く）。
//     統括役 12/28 11時台（#2004 の前ぶれ）: 元の印とマスの段の名（駅・駅×場面・駅×細かい状態）は地図の木（#2004）の上の2段と同じ名前にする＝木がそのまま使う。
//   理解の書面: ① 形＝表を1回引く読み（分かれ道は「場面のマスがあるか」の1つ・戻すのは1段だけ・合流して1行）。
//     ② 前提＝入口は地図の位置（駅）と今の番のお客様の文の場面・出口は1行と根拠の印。例外＝表が無い・古い・駅が違う（null）／駅の行が無い・薄い（行を出さない）／
//        場面が読めない・マスが薄い（上の段へ戻す）。③ 入れ物＝地図の包み route-map-extras の足した行（上限 APPLY_ROUTE_EXTRA_MAX・残す順は木の前）。
//     ④ 言い直し＝「本人の最新の記録の数を、その番の駅と場面で引いて1行の材料にする。決めるのはブレイン」。
// 2026-12-29 作業員W1（#1964・統括役 12/29 15時台・竹内さんの決め fb3df722 ②「指標の当たりを毎朝測り、素朴な基準を上回らない指標は使わない」・b7f033b5）:
//   素朴な基準の門（stationExpectNextOpenOf）。今までは番の少ない段を上の段へ戻す門だけで、当たりが素朴な基準以下の段を止める門が無かった
//   （12/28 の本番の表は朝の数が読めず既定の駅×場面＝測っていない段のまま次の駅の割合を出す形だった）。
//   理解の書面: ① 形＝分かれ道1つ（表の1手先の段の朝の当たりが素朴な基準を上回るか）→ 上回る日は今の「次の駅」・上回らない／測っていない日は「次の駅」を出さない
//     →どちらも一手ごとの次の駅と申込の見込みはそのままで1行に合流（申込の見込みは別の物差し＝申込30日の Brier）。
//     ② 前提＝入口は表（夜に作る時、その時の一番新しい W2 の朝の数 backdata:map:next1 から段と当たりを写す＝gate1）。出口は1行の「次の駅」の有無だけ。
//        例外: 朝の数が無い・読めない・2日より古い（gate1 が無い＝測っていない＝出さない）／段が駅（素朴な基準＝駅だけで一番多い次の駅そのもの＝差 0＝出さない）／
//        朝の数の段と表の段が違う（出さない）。
//     ③ 入れ物＝表に任意の欄 gate1（段・当たり・素朴・写した欄・朝の数の日）を足す。版は上げない（古い表は gate1 が無い＝出さない）。試験の写しは作り直す。
//        スイッチは足さない（STATION_EXPECT_LINE の中の決まり・既定 off のまま）。
//     ④ 言い直し＝「朝に測った1手先の当たりが、駅だけで一番多い次の駅（素朴な基準）を上回る段の日だけ、次の駅の割合を1行に出す」。
// 2026-12-29 作業員W1（#1964・統括役 12/29 16時台の決め「測るまで出さないでください（fb3df722 ②・素朴な基準を超えたと分かった数だけ渡す）」）:
//   一手ごとの次の駅（駅×一手）は朝の数にこの段が無い＝測っていない＝出さない（stationExpectMovesOpenOf）。朝の数に段を足すのは W2 の #1966 の子の行（今は作らない）。
//   理解の書面: ① 形＝分かれ道1つ（表に駅×一手の朝の当たり gateMv があり、素朴な基準を上回るか）→ 上回る日だけ今の「一手ごとの次の駅」・それ以外は出さない
//     →次の駅（1手先の門）と申込の見込み（別の物差し）はそのままで1行に合流。
//     ② 前提＝入口は表の任意の欄 gateMv（今の表には無い・作る側はまだ写さない）。出口は「一手ごとの次の駅」の有無と根拠の一手の数（閉じた日は 0）。
//        例外: 欄が無い（測っていない）・同じ・下回る（出さない）／欄の形や段の名が違う（表ごと読まない＝null）。
//     ③ 入れ物＝表に任意の欄 gateMv（gate1 と同じ形・段は駅×一手）。版は上げない（今の表は欄が無い＝出さない）。試験の写しは作り直さない（同じ理由で出さない）。
//     ④ 言い直し＝「一手ごとの次の駅は、朝に測った当たりが素朴な基準を上回ると分かった日だけ渡す。今は測っていないので渡さない」。
import { fnv1a } from "./switch-fingerprint";
import { stagedOnGlobal } from "./staged-global";
import { mapSceneCellOf } from "./map-tree-key";

type Env = Record<string, string | undefined>;
/** スイッチ（既定 off・switch-stage の STAGED_SWITCHES） */
export const STATION_EXPECT_SWITCH = "STATION_EXPECT_LINE";
/** スイッチを段階で読む（影の比べが ALS で on にした番も効く・読む所は地図の包みと station-expect-server の2つ＝同じ口） */
export const stationExpectLineOn = (env: Env = typeof process !== "undefined" ? process.env : {}): boolean => stagedOnGlobal(STATION_EXPECT_SWITCH, env);
/** quality_daily の metric（route:station_misread と同じ route: の頭・scope all・1日1行） */
export const STATION_EXPECT_METRIC = "route:station_expect";
/** 材料の印（1＝竹内さん本人のマス・2＝磨いた従業員のマス・3＝上の段へ戻した）と、読みの時間切れの印 */
export const STATION_EXPECT_MARK = "station_expect";
export const STATION_EXPECT_TIMEOUT_MARK = "station_expect_timeout";
/** 表の版（形を変えたら上げる＝古い形の表は読まない） */
export const STATION_EXPECT_V = "station-expect@1";
/** 根拠（evidence）の頭: 1行を足した（駅の想定:<元 t|s|b>:<一手の数>）・読みの時間（駅の想定の読み:<ms か c>:<1|0>[:t]） */
export const STATION_EXPECT_EVIDENCE = "駅の想定:";
export const STATION_EXPECT_READ_EVIDENCE = "駅の想定の読み:";
/** これより古い表は読まない（日・夜の鎖が1晩抜けても読める・2晩抜けたら null＝流れの点検の「表の古さ」も同じ2日） */
export const STATION_EXPECT_MAX_AGE_DAYS = 2;
/** 1行の上限（字）。超える時は一手ごとの次の駅を後ろから落とす */
export const STATION_EXPECT_LINE_MAX = 300;
/** 一手ごとの次の駅に出す一手（本人の番の多い順）＋待つ一手を1つ */
export const STATION_EXPECT_MOVES_MAX = 3;
/** 待つ一手（締めで次の駅へ誘わない返信・f94d233b「待つ葉を必ず並べる」と同じ考え） */
export const STATION_EXPECT_WAIT_ACTS: readonly string[] = ["reply:wait"];
/** 1行を出さない駅（申込から先はこのツールの外） */
export const STATION_EXPECT_OUT_OF_SCOPE: readonly string[] = ["applying", "won"];

/** マスの元（木の節の元の印と同じ3つ・#2004） */
export type ExpectSrc = "takeuchi" | "staff_polished" | "backoff";
export const EXPECT_SRC_JA: Readonly<Record<ExpectSrc, string>> = { takeuchi: "竹内さん本人", staff_polished: "磨いた従業員", backoff: "上の段へ戻した" };
export const EXPECT_SRC_CODE: Readonly<Record<ExpectSrc, string>> = { takeuchi: "t", staff_polished: "s", backoff: "b" };
export const EXPECT_SRC_MARK: Readonly<Record<ExpectSrc, number>> = { takeuchi: 1, staff_polished: 2, backoff: 3 };
/** マスの段の名（木の上の2段と同じ名前・#2004）。駅＝駅の行（W2 の map-shape-compare の「駅だけ」と同じ物）・駅×場面＝駅とその番のお客様の文の場面・駅×細かい状態は今は作らない */
export type ExpectLevel = "駅" | "駅×場面" | "駅×細かい状態";
export type ExpectCellLevel = Exclude<ExpectLevel, "駅">;
/** 木の節の鍵と同じつなぎ（scene-map-tree.buildSceneTree の " > "） */
export const EXPECT_KEY_JOIN = " > ";

/** [次の駅の id, 番の数]（多い順） */
export type ExpectNext = ReadonlyArray<readonly [string, number]>;
/** 一手ごとの次の駅（本人と確かめた一手だけ・n＝その一手の番・nxN＝次の駅が分かる番） */
export type ExpectMove = { act: string; n: number; nx: ExpectNext; nxN: number; src: ExpectSrc };
/** 駅の行。ap＝[30日の内に申込, 分かる番]・vw＝[14日の内に内覧, 分かる番]・dA／mA＝その後に申込へ進んだ番の申込までの日（中央）／竹内さんの手の数（中央・今の番を含む） */
export type ExpectRow = {
  n: number; c: number; nx: ExpectNext; nxN: number;
  ap: readonly [number, number]; vw: readonly [number, number];
  dA: number | null; mA: number | null;
  mv: ReadonlyArray<ExpectMove>; src: ExpectSrc;
};
/** 細かいマス（駅×場面など）。n＝番・nxN＝次の駅が分かる番 */
export type ExpectCell = { n: number; nx: ExpectNext; nxN: number; src: ExpectSrc };
/**
 * 当てはまり（Brier・thinN に届かない段は上の段へ）。base＝全部の番の割合・station／stationScene／stationMove＝段ごと。
 * 2026-12-31 #2098: cut "time"＝時刻をそろえた数え（その番の時に本番が読めた表だけ・正）・noPred＝読めない番（表が空・段が薄い）。cut の無い物＝その会話を除く古い数え（参考）
 */
export type ExpectFit = { n: number; convs: number; base: number | null; station: number | null; stationScene: number | null; stationMove: number | null; noPred?: number; cut?: "time" };
/** 1手先の段の朝の当たり（W2 の map-check の backdata:map:next1 を表を作る時に写す・%）。hit＝その段の当たり（その会話を除く）・naive＝素朴な基準（駅だけで一番多い次の駅）・
 *  from＝写した欄（例 "shape_record.one.split／shape_record.station"）・day＝朝の数の日（JST） */
export type ExpectNextGate = { level: "駅" | "駅×場面"; hit: number; naive: number; from: string; day: string };
/** 一手ごとの次の駅（駅×一手）の朝の当たり（%・2026-12-29 #1964 統括役 16時台）。朝の数にまだこの段は無い（W2 の #1966 の子の行で足す）＝今の表には無い */
export type ExpectMoveGate = { level: "駅×一手"; hit: number; naive: number; from: string; day: string };
export type StationExpectTable = {
  v: string;
  builtAt: string;
  /** 地図の駅の指紋（stationExpectMapFpOf・駅の id と名前と本線）。違えば読まない */
  mapFp: string;
  /** 全部の記録の地図の版（記録の summary.mapVersion・読むだけ） */
  mapV: string | null;
  record: { from: string; to: string; at: string; turns: number; convs: number };
  /** 1手先の次の駅を読む段（W2 の朝の数の use_line・無ければ ⓪-2 の決めの駅×場面） */
  level1: "駅" | "駅×場面";
  level1From: string;
  /** 2026-12-29 #1964: 1手先の段の朝の当たり（素朴な基準の門・stationExpectNextOpenOf）。無い表＝測っていない＝次の駅の割合を出さない */
  gate1?: ExpectNextGate;
  /** 2026-12-29 #1964（統括役 16時台「測るまで出さない」）: 一手ごとの次の駅の門（stationExpectMovesOpenOf）。無い表＝測っていない＝一手ごとの次の駅を出さない */
  gateMv?: ExpectMoveGate;
  thinN: number;
  names: Readonly<Record<string, string>>;
  acts: Readonly<Record<string, string>>;
  rows: Readonly<Record<string, ExpectRow>>;
  cells: Readonly<Partial<Record<ExpectCellLevel, Readonly<Record<string, ExpectCell>>>>>;
  /** 申込30日・内覧14日の当てはまり（次の駅の当たりは W2 の map-check の朝の数が正本＝ここでは数えない）。2026-12-31 #2098 から時刻をそろえた数え（正） */
  fit?: { apply30: ExpectFit; viewing14: ExpectFit };
  /** 2026-12-31 #2098: その会話を除く古い数え（後の時刻の番と後から分かった札も入る）＝参考として並べる */
  fitLoo?: { apply30: ExpectFit; viewing14: ExpectFit };
  /** 試験の写しで除いた会話の数（問題の会話・本番の表は 0） */
  excludedConvs?: number;
  srcCounts?: Readonly<Record<ExpectSrc, number>>;
};

/** 読みの結果（station-expect-server が返す・地図の包みが根拠の印にする）。ms＝読みにかかった ms（置いていた答えは cached）・ok＝使える表があった */
export type StationExpectRead = { table: StationExpectTable | null; ms: number | null; ok: boolean; timeout: boolean; cached: boolean };

/** 地図の駅の指紋（駅の id と名前・本線の並び）。表は駅の id と名前を持つので、どちらかが変わったら作り直すまで読まない。分かれ道は表に入れないので数えない */
export function stationExpectMapFpOf(nodes: Readonly<Record<string, { name: string }>>, main: readonly string[]): string {
  const ns = Object.keys(nodes).sort().map((k) => [k, String(nodes[k]?.name ?? "")]);
  return `f${fnv1a(JSON.stringify([ns, [...main]]))}`;
}

/** 駅×場面 の鍵（駅か場面が空・場面が other の時は null＝上の段へ戻す）。場面の扱いは W2 の map-shape-compare.shapeSceneOf と同じ（空白を除く・other は場面なし） */
export function expectSceneKeyOf(node: string | null | undefined, scene: string | null | undefined): string | null {
  const n = typeof node === "string" ? node.trim() : "";
  const s = typeof scene === "string" ? scene.trim() : "";
  return n && s && s !== "other" ? `${n}${EXPECT_KEY_JOIN}${s}` : null;
}

const isNum = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
const SRCS: readonly string[] = ["takeuchi", "staff_polished", "backoff"];
const okNext = (x: unknown) => Array.isArray(x) && x.every((p) => Array.isArray(p) && typeof p[0] === "string" && isNum(p[1]));
const okPair = (x: unknown) => Array.isArray(x) && x.length === 2 && isNum(x[0]) && isNum(x[1]);
const okCell = (x: unknown) => isObj(x) && isNum(x.n) && okNext(x.nx) && isNum(x.nxN) && SRCS.includes(String(x.src));
const okMove = (x: unknown) => okCell(x) && typeof (x as { act?: unknown }).act === "string";
const okGate = (x: unknown) => isObj(x) && (x.level === "駅" || x.level === "駅×場面") && isNum(x.hit) && isNum(x.naive) && typeof x.from === "string" && typeof x.day === "string";
const okMoveGate = (x: unknown) => isObj(x) && x.level === "駅×一手" && isNum(x.hit) && isNum(x.naive) && typeof x.from === "string" && typeof x.day === "string";
const okRow = (x: unknown) => okCell(x) && isNum((x as { c?: unknown }).c) && okPair((x as { ap?: unknown }).ap) && okPair((x as { vw?: unknown }).vw)
  && Array.isArray((x as { mv?: unknown }).mv) && ((x as { mv: unknown[] }).mv).every(okMove);

/**
 * DB の detail（または写し）を表として読む（純関数）。版・地図の駅の指紋・形・段・古さのどれかが合わなければ null（＝文は今のまま）。
 * maxAgeDays: null＝時刻を見ない（試験の写し・試験は今の時刻を問題の時刻に止めることがある）。既定は STATION_EXPECT_MAX_AGE_DAYS 日。
 *   時刻を見る時は、builtAt が読めない・今より先（時計のずれ 10分を超える）・古すぎる表を読まない。
 */
export function stationExpectTableOf(detail: unknown, o: { mapFp: string; nowMs: number; maxAgeDays?: number | null }): StationExpectTable | null {
  if (!isObj(detail) || detail.v !== STATION_EXPECT_V || detail.mapFp !== o.mapFp) return null;
  if (detail.level1 !== "駅" && detail.level1 !== "駅×場面") return null;
  if (!isNum(detail.thinN) || detail.thinN < 1 || !isObj(detail.names) || !isObj(detail.acts) || !isObj(detail.rows) || !isObj(detail.cells) || !isObj(detail.record)) return null;
  const maxAge = o.maxAgeDays === undefined ? STATION_EXPECT_MAX_AGE_DAYS : o.maxAgeDays;
  if (maxAge !== null) {
    const builtMs = Date.parse(String(detail.builtAt ?? ""));
    if (!Number.isFinite(builtMs) || builtMs > o.nowMs + 10 * 60_000 || o.nowMs - builtMs > maxAge * 86_400_000) return null;
  }
  if (!Object.values(detail.rows).every(okRow)) return null;
  for (const lv of Object.values(detail.cells)) if (!isObj(lv) || !Object.values(lv).every(okCell)) return null;
  if (detail.gate1 !== undefined && !okGate(detail.gate1)) return null;
  if (detail.gateMv !== undefined && !okMoveGate(detail.gateMv)) return null;
  const rec = detail.record;
  if (typeof rec.from !== "string" || typeof rec.to !== "string") return null;
  return detail as unknown as StationExpectTable;
}

/**
 * 素朴な基準の門（純関数・2026-12-29 #1964・fb3df722 ②）: 1手先の「次の駅」の割合を出してよいか。開くのは、表に朝の当たり（gate1）があり、
 *   その段が表の1手先の段と同じで、当たりが素朴な基準を上回る時だけ。駅の段は素朴な基準そのもの（駅だけで一番多い次の駅＝差 0）なので開かない。
 *   古さは表を作る時に見る（2日より古い朝の数は写さない・station-expect-table.next1GateOf）。一手ごとの次の駅は別の門（stationExpectMovesOpenOf）・申込の見込みはこの門で止めない。
 */
export function stationExpectNextOpenOf(t: Pick<StationExpectTable, "level1" | "gate1">): boolean {
  const g = t.gate1;
  return !!g && t.level1 !== "駅" && g.level === t.level1 && g.hit > g.naive;
}
/**
 * 一手ごとの次の駅の門（純関数・2026-12-29 #1964・統括役 16時台「測るまで出さない」・fb3df722 ②）: 開くのは、表に駅×一手の朝の当たり（gateMv）があり、
 *   当たりが素朴な基準を上回る時だけ。朝の数にこの段はまだ無い（W2 の #1966 の子の行で足す）＝今の表は閉じる。次の駅の門と申込の見込みとは別（互いに止めない）。
 */
export function stationExpectMovesOpenOf(t: Pick<StationExpectTable, "gateMv">): boolean {
  const g = t.gateMv;
  return !!g && g.level === "駅×一手" && g.hit > g.naive;
}

const pc = (a: number, n: number) => (n > 0 ? Math.round((a / n) * 100) : 0);
const md = (ymd: string) => (/^\d{4}-\d{2}-\d{2}/.test(ymd) ? `${Number(ymd.slice(5, 7))}/${Number(ymd.slice(8, 10))}` : ymd);

export type StationExpectLine = { line: string; src: ExpectSrc; moves: number; key: string };

/**
 * 駅の想定の1行（純関数）。駅の行が無い・本人の行でない・薄い・申込から先の駅は null。
 *   次の駅: level1 が駅×場面で、その場面のマスが本人（または磨いた従業員）の thinN 番以上なら、そのマス。足りない・場面が読めない番は上の段（駅）へ戻し、戻した事を書く。
 *   一手ごとの次の駅: 本人と確かめた一手で次の駅が thinN 番以上分かる物を、本人の番の多い順に STATION_EXPECT_MOVES_MAX まで＋待つ一手を1つ（多い順＝竹内さんがよく使う順・勧める順ではない）。
 *   申込の見込み: 駅の段だけ（W2 #1890 の Brier で駅だけが一番良い）。一手ごとの申込は出さない。
 *   2026-12-29 #1964: 次の駅は素朴な基準の門（stationExpectNextOpenOf）が開いた日だけ（閉じた日は一手ごとの次の駅と申込の見込みだけ・どちらも無ければ null）。
 *   2026-12-29 #1964（統括役 16時台）: 一手ごとの次の駅は一手ごとの門（stationExpectMovesOpenOf）が開いた日だけ（今の表は朝の数が無い＝出さない・根拠の一手の数は 0）。
 */
export function stationExpectLineOf(t: StationExpectTable, loc: { node: string | null | undefined }, scene: string | null | undefined): StationExpectLine | null {
  const node = typeof loc.node === "string" ? loc.node : "";
  if (!node || STATION_EXPECT_OUT_OF_SCOPE.includes(node)) return null;
  const row = t.rows[node];
  if (!row || row.src !== "takeuchi" || row.n < t.thinN) return null;
  const nm = (id: string) => t.names[id] ?? id;
  const tops = (nx: ExpectNext, nxN: number) => nx.slice(0, 3).map(([id, k]) => `${nm(id)} ${pc(k, nxN)}%`).join("・");
  let src: ExpectSrc = "takeuchi";
  let key = node;
  let next = "";
  // 2026-12-29 #1964（fb3df722 ②）: 素朴な基準の門が閉じた日は次の駅の割合を出さない（上の段へ戻した駅の割合も出さない・一手ごとと申込の見込みは下でそのまま）
  const open = stationExpectNextOpenOf(t);
  if (open && t.level1 === "駅×場面") {
    const sk = expectSceneKeyOf(node, scene);
    // #2004 ⑧（2026-12-28 作業員W1）: 表の鍵は #1964 の「駅 > 場面」でも #1966 の正本「駅:場面」でも同じマス（map-tree-key.mapSceneCellOf・鍵の正本は1つ）
    const hit = sk ? mapSceneCellOf(t.cells["駅×場面"], node, scene) : null;
    const cell = hit?.cell;
    if (hit && cell && cell.src !== "backoff" && cell.nxN >= t.thinN && cell.nx.length) {
      src = cell.src;
      key = hit.key;
      next = `次の駅（${cell.src === "staff_polished" ? `${EXPECT_SRC_JA.staff_polished}の流れ・この場面 ${cell.nxN}番` : `この駅でこの場面の本人 ${cell.nxN}番`}）: ${tops(cell.nx, cell.nxN)}`;
    } else if (row.nxN >= t.thinN && row.nx.length) {
      src = "backoff";
      next = `次の駅〔${EXPECT_SRC_JA.backoff}・${sk ? "この場面は本人の番が少ない" : "場面が読めない番"}・この駅の本人 ${row.nxN}番〕: ${tops(row.nx, row.nxN)}`;
    }
  } else if (open && row.nxN >= t.thinN && row.nx.length) next = `次の駅（この駅の本人 ${row.nxN}番）: ${tops(row.nx, row.nxN)}`; // 駅の段は門が開かない（今は通らない・門の決まりを変えた時の形）
  // 2026-12-29 #1964（統括役 16時台・fb3df722 ②）: 一手ごとの次の駅は駅×一手の朝の当たりが素朴な基準を上回る日だけ（測っていない今は出さない）
  const thick: ExpectMove[] = !stationExpectMovesOpenOf(t) ? [] : row.mv.filter((m) => m.src === "takeuchi" && m.nxN >= t.thinN && m.nx.length).slice().sort((a, b) => b.n - a.n || (a.act < b.act ? -1 : a.act > b.act ? 1 : 0));
  const picked = thick.slice(0, STATION_EXPECT_MOVES_MAX);
  const wait = thick.find((m) => STATION_EXPECT_WAIT_ACTS.includes(m.act));
  if (wait && !picked.includes(wait)) picked.push(wait);
  const mvText = (m: ExpectMove) => `${t.acts[m.act] ?? m.act}→${nm(m.nx[0][0])} ${pc(m.nx[0][1], m.nxN)}%（${m.nxN}番）`;
  const [a, aN] = row.ap;
  const after = [row.dA != null ? `中央 ${row.dA}日` : "", row.mA != null ? `${row.mA}手` : ""].filter(Boolean).join("・");
  const goal = aN >= t.thinN ? `申込の見込み（駅の段・この駅の本人 ${aN}番/${row.c}会話）: 30日の内 ${pc(a, aN)}%${after ? `（申込に進んだ番は${after}で申込）` : ""}` : "";
  const head = `駅の想定（竹内さん本人の記録 ${md(t.record.from)}〜${md(t.record.to)}・数だけ・どの一手もあなたが会話を読んで決める）: `;
  const build = (ms: readonly ExpectMove[]) => head + [next, ms.length ? `一手ごとの次の駅: ${ms.map(mvText).join("・")}` : "", goal].filter(Boolean).join("／");
  if (!next && !picked.length && !goal) return null;
  let ms = picked;
  let line = build(ms);
  while (line.length > STATION_EXPECT_LINE_MAX && ms.length) { ms = ms.slice(0, -1); line = build(ms); }
  if (line.length > STATION_EXPECT_LINE_MAX) return null;
  return { line, src, moves: ms.length, key };
}

/** 1行の根拠（駅の想定:<元 t|s|b>:<一手の数>） */
export const stationExpectEvidenceOf = (l: Pick<StationExpectLine, "src" | "moves">): string => `${STATION_EXPECT_EVIDENCE}${EXPECT_SRC_CODE[l.src]}:${l.moves}`;
/** 根拠 → 材料の印の値（1＝本人・2＝磨いた従業員・3＝上の段へ戻した・読めない時は 1） */
export function stationExpectMarkOf(evidence: string): number {
  const code = evidence.slice(STATION_EXPECT_EVIDENCE.length).split(":")[0];
  const src = (Object.keys(EXPECT_SRC_CODE) as ExpectSrc[]).find((k) => EXPECT_SRC_CODE[k] === code);
  return src ? EXPECT_SRC_MARK[src] : 1;
}
/** 読みの根拠（駅の想定の読み:<ms か c>:<1|0>[:t]）。c＝置いていた答え（DB を読んでいない） */
export function stationExpectReadEvidenceOf(r: Pick<StationExpectRead, "ms" | "ok" | "timeout" | "cached">): string {
  const ms = r.cached ? "c" : String(Math.max(0, Math.round(r.ms ?? 0)));
  return `${STATION_EXPECT_READ_EVIDENCE}${ms}:${r.ok ? 1 : 0}${r.timeout ? ":t" : ""}`;
}
/** 読みの根拠 → digest の欄 sxt（"<ms か c>|<1|0>"）と時間切れ。形が違えば null */
export function stationExpectReadOf(evidence: string): { sxt: string; timeout: boolean } | null {
  const m = /^(\d+|c):([01])(:t)?$/.exec(evidence.slice(STATION_EXPECT_READ_EVIDENCE.length));
  return m ? { sxt: `${m[1]}|${m[2]}`, timeout: !!m[3] } : null;
}
