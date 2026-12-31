// app/lib/conductor-decision-hand.ts — 統括の判断書 v1 の「手の一致」（台帳 #1720 完了の条件 ③ の1つ目・純関数・DB も LLM も持たない・本文を読まない）
//
// 2026-12-25 作業員W2（#1720 ③「本番の影で判断書を毎番記録し、重点の一致・手の一致・予測の当たりの3つを quality_daily に毎日出す」）:
//   判断書（brain_decision_logs.digest.cdv＝選んだ手 p・候補 c・出所ごとの勧め sg）と、見張り（line_watch_turns）が付けた
//   「この番のスタッフの最初の一手」（KB 1c850ca2 の物差し・app/lib/watch-first-move.firstMoveOf と同じ関数）を番ごとに突き合わせる。
//   ・候補に入る（c に実際の手がある）＝当てはめの輪 #1721 (a) の本番の形
//   ・選んだ手と合う（p が実際の手）・候補にあったのに選ばなかった（候補に入る − 選んだ手と合う＝選び直しで取れる伸びしろ・#1726 の引き方が狙う所）
//   ・出所ごと（AIX の統括 d・地図の次 m・気持ちの表の次 f・優先の AIX p）に、勧めがあった番で実際の手と合う割合
//   重点の一致は (b) の正解（竹内さんの送信の読み解き・夜の LLM）、予測の当たりは pred（v1 は null）が要る＝v1 では測れない（数に混ぜない）。
// 実際の手: 見張りの verdict_detail.first_move があればそれ（窓の AIX の文も見た物）、無ければ控えの列（最初の文の時刻 staff_texts[0].at と押した AIX staff_aix）から
//   同じ firstMoveOf で作る（12/25 の本番: WATCH_FIRST_MOVE は表で all なのに、手元の付け直し〔line-watch-rejudge --same-as-cron〕が表を読まずに first_move を落とし、
//   12/16〜22 の判定の行は 0、12/23・24 は 20/38 だけ＝見張りの欄だけに頼ると数が抜ける）。AIX の文だけで押した記録の無い番は種類が分からない＝道だけ数える（untyped）。
// 竹内さんの番が物差し（竹内さんの決め c6366918: 従業員の番は参考）。scope は all／takeuchi／employee（書き手は verdict_detail.staff_writer）。
import { firstMoveOf } from "./watch-first-move";
import { aixFamilyOf } from "./aix-family";
import { CONDUCTOR_DECISION_VERSION, HAND_METRIC_CANDS, HAND_METRIC_PICK, decisionMapHitOf } from "./conductor-decision";

export { HAND_METRIC_CANDS, HAND_METRIC_PICK };
export const HAND_V = "h1-2026-12-25";
/** 判断書の記録が始まった日（JST・brain_decision_logs.digest.cdv の最初 12/25 10:49）。これより前の日は数えない（行も書かない） */
export const HAND_FROM_DAY = "2026-12-25";
export const HAND_SCOPES = ["all", "takeuchi", "employee"] as const;
export type HandScope = (typeof HAND_SCOPES)[number];
export const HAND_SRCS = ["desk", "map", "feel", "pri"] as const;
export type HandSrc = (typeof HAND_SRCS)[number];

/** 見張りの1行のうち手の一致に要る欄だけ（本文なし） */
export type HandWatchRow = {
  verdict: string | null;
  /** verdict_detail.staff_writer（takeuchi／employee／null） */
  writer: string | null;
  /** verdict_detail.first_move（あれば） */
  fm: unknown;
  /** staff_texts[0].at（AIX の文でないスタッフの最初の文の時刻） */
  t0: string | null;
  /** 押した AIX（at・aix_type だけ読む） */
  staff_aix: unknown;
  brain_action: string | null;
};
/** スタッフの最初の一手: "reply"／"aix:<鍵>"／"aix:?"（AIX の文だけで種類が分からない）／null（何もしていない） */
export type ActualMove = { m: string | null; src: "stored" | "computed" };

const obj = (x: unknown): Record<string, unknown> | null => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : null);
const str = (x: unknown): string | null => (typeof x === "string" && x.trim() ? x.trim() : null);
const moveOfKind = (kind: unknown, aixType: unknown): string | null =>
  kind === "text" ? "reply" : kind === "aix" ? (str(aixType) ? `aix:${str(aixType)!.split("/")[0]}` : "aix:?") : null;

/** この番のスタッフの最初の一手（純関数） */
export function actualFirstMoveOf(r: HandWatchRow): ActualMove {
  const fm = obj(r.fm);
  if (fm && typeof fm.v === "string" && (fm.kind === "text" || fm.kind === "aix" || fm.kind === "none")) return { m: moveOfKind(fm.kind, fm.aix_type), src: "stored" };
  const t0 = str(r.t0);
  const presses = (Array.isArray(r.staff_aix) ? r.staff_aix : [])
    .map(obj)
    .filter((p): p is Record<string, unknown> => !!p && !!str(p.aix_type) && !!str(p.at) && Number.isFinite(Date.parse(String(p.at))))
    .map((p) => ({ aix_type: str(p.aix_type)!, check_pattern: null, at: str(p.at)!, burst: false }));
  const f = firstMoveOf({ texts: t0 && Number.isFinite(Date.parse(t0)) ? [{ at: t0, text: "", burst: false }] : [], presses }, r.brain_action);
  return { m: moveOfKind(f.kind, f.aix_type), src: "computed" };
}

export type DecisionHand = {
  /** 候補 c に実際の手がある */
  inCands: boolean;
  /** 選んだ手 p が実際の手 */
  pick: boolean;
  /** 返信か AIX かの道が合う */
  path: boolean;
  /** AIX の系統（aix-family）で候補に入る（物件の束の名の違いを見るため・参考） */
  famIn: boolean;
  /** 候補の中の順位（1〜4・無ければ null） */
  rank: number | null;
  /** 出所ごと（勧めがあった出所だけ・合ったか） */
  src: Partial<Record<HandSrc, boolean>>;
};
const famOf = (m: string) => (m === "reply" ? "reply" : `aix:${aixFamilyOf(m.slice(4))}`);

/** 判断書の短い形 cdv と実際の手（"reply"／"aix:<鍵>"）から1番の手の一致（純関数・試しの番・版の違う形・種類の分からない手は null） */
export function decisionHandOf(cdv: unknown, actual: string | null): DecisionHand | null {
  const d = obj(cdv);
  if (!d || d.v !== CONDUCTOR_DECISION_VERSION || d.t === 1) return null;
  if (!actual || actual === "aix:?") return null;
  const p = str(d.p);
  if (!p) return null;
  const c = (Array.isArray(d.c) ? d.c : []).map(str).filter((x): x is string => !!x);
  const rank = c.indexOf(actual) + 1 || null;
  const sg = obj(d.sg) ?? {};
  const keysHit = (v: unknown) => String(v).split("+").filter(Boolean).some((k) => `aix:${k}` === actual);
  const src: Partial<Record<HandSrc, boolean>> = {};
  if (str(sg.d)) src.desk = `aix:${str(sg.d)}` === actual;
  // 2026-12-29 W2（#2055）: 地図の出所は判断書と同じ読み（decisionMapHitOf・2段の一手＝sg.mt のある番は返信も地図の手）
  { const mh = decisionMapHitOf(sg, actual); if (mh != null) src.map = mh; }
  if (str(sg.f)) src.feel = `aix:${str(sg.f)}` === actual;
  if (str(sg.p)) src.pri = keysHit(sg.p);
  return {
    inCands: rank != null,
    pick: p === actual,
    path: (p === "reply") === (actual === "reply"),
    famIn: c.some((m) => famOf(m) === famOf(actual)),
    rank,
    src,
  };
}

export type HandTurn = { writer: string | null; actual: ActualMove; cdv: unknown };
export type HandAgg = {
  n: number;
  /** 候補に入る・選んだ手と合う・道が合う・系統で候補に入る（%・n=0 は null） */
  cands: number | null; pick: number | null; path: number | null; fam: number | null;
  /** 候補にあったのに選ばなかった（%） */
  notPicked: number | null;
  rank: { "1": number; "2": number; "3": number; "4": number; out: number };
  src: Record<HandSrc, { n: number; hit: number; rate: number | null }>;
  /** 数えなかった番: 判断書なし（cdv が無い・版が違う・試し）・スタッフが何もしていない・AIX の文だけで種類が分からない */
  skip: { no_cdv: number; no_move: number; untyped: number };
  /** 実際の手の出どころ（見張りの欄／控えの列から作った） */
  fm: { stored: number; computed: number };
};
const pct = (k: number, n: number) => (n ? Math.round((k / n) * 1000) / 10 : null);

/** 番の束 → scope ごとの数（純関数） */
export function handAggregate(turns: ReadonlyArray<HandTurn>): Record<HandScope, HandAgg> {
  const one = (xs: ReadonlyArray<HandTurn>): HandAgg => {
    const skip = { no_cdv: 0, no_move: 0, untyped: 0 };
    const fm = { stored: 0, computed: 0 };
    const hands: DecisionHand[] = [];
    for (const x of xs) {
      const d = obj(x.cdv);
      if (!d || d.v !== CONDUCTOR_DECISION_VERSION || d.t === 1) { skip.no_cdv++; continue; }
      if (!x.actual.m) { skip.no_move++; continue; }
      if (x.actual.m === "aix:?") { skip.untyped++; continue; }
      const h = decisionHandOf(x.cdv, x.actual.m);
      if (!h) { skip.no_cdv++; continue; }
      fm[x.actual.src]++;
      hands.push(h);
    }
    const n = hands.length;
    const k = (f: (h: DecisionHand) => boolean) => hands.filter(f).length;
    const rank = { "1": 0, "2": 0, "3": 0, "4": 0, out: 0 };
    for (const h of hands) { const r = h.rank; if (r && r >= 1 && r <= 4) rank[String(r) as "1" | "2" | "3" | "4"]++; else rank.out++; }
    const src = Object.fromEntries(HAND_SRCS.map((s) => {
      const has = hands.filter((h) => typeof h.src[s] === "boolean");
      const hit = has.filter((h) => h.src[s] === true).length;
      return [s, { n: has.length, hit, rate: pct(hit, has.length) }];
    })) as HandAgg["src"];
    return {
      n,
      cands: pct(k((h) => h.inCands), n), pick: pct(k((h) => h.pick), n), path: pct(k((h) => h.path), n), fam: pct(k((h) => h.famIn), n),
      notPicked: pct(k((h) => h.inCands && !h.pick), n),
      rank, src, skip, fm,
    };
  };
  return {
    all: one(turns),
    takeuchi: one(turns.filter((t) => t.writer === "takeuchi")),
    employee: one(turns.filter((t) => t.writer === "employee")),
  };
}

export type HandDailyRow = { day: string; metric: string; scope: HandScope; value: number | null; n: number; source: string; detail: Record<string, unknown> };
/** quality_daily の行（1日 × scope × 2本: 候補に入る・選んだ手と合う）。detail は数だけ（本文・会話 id なし） */
export function handDailyRows(day: string, agg: Record<HandScope, HandAgg>, source = "line-watch-eval"): HandDailyRow[] {
  const out: HandDailyRow[] = [];
  for (const scope of HAND_SCOPES) {
    const a = agg[scope];
    out.push({ day, metric: HAND_METRIC_CANDS, scope, value: a.cands, n: a.n, source, detail: { v: HAND_V, fam: a.fam, not_picked: a.notPicked, rank: a.rank, src: a.src, skip: a.skip, fm: a.fm } });
    out.push({ day, metric: HAND_METRIC_PICK, scope, value: a.pick, n: a.n, source, detail: { v: HAND_V, path: a.path } });
  }
  return out;
}
