// scripts/lib/appeal-move-gap.ts — 訴求の段（appeal-timing の must・suggest・avoid）と竹内さん本人のその番の一手（spec の nextMoves）の食い違いを、
//   作戦の表の葉ごとに数える（台帳 #2076・純関数・作業員W2・2026-12-31・LLM 0・DB 0・本文なし＝問題の番号と数だけ）
//
// 理解の書面（台帳 #2076 に 12/31 01:36 に書いた4点の要約）:
//   ① 形: 晩の初めの費用0の仕事の数えの1行（順に行う手の1つ）。流れの手・分かれ道は増やさない（問題集と spec を読むだけ）。
//   ② 前提: nextMoves は竹内さん本人のこの番と次の番の一手（#1708 の作戦の欄・scripts/lib/exam-strategy-fields.ts）。欄があるのは竹内さんの番の問題だけ。
//      返信の一手は締めの種類（scripts/lib/guide-measure.ts の closeKindOf・申込＞内覧＞見積＞日にちを聞く＞約束＞問い＞待つ＞答える の順）で読めている
//      ＝返信の番は誘いの有無が分かる。AIX の一手は型が誘いそのもの（viewing_invite・greeting_viewing・application_push）の時だけ読める。
//      ほかの AIX（物件を送る・見積・確かめた結果・待ち合わせ 等）は締めが AIX の文の中にあって型からは読めない＝別に数えて食い違いに入れない。
//   ③ 入れ物: 晩の記録の1行と <exam-cache>/appeal-move-gap/summary.json（葉ごとの内訳・問題の番号だけ）。新しい物差しは作らない（quality_daily に書かない）。
//   ④ 訴求の決まりが竹内さん本人のその番の一手とどこで食い違うかを葉ごとに数え、件数の多い葉から直す順を決められるようにする。
// 食い違いの3つ（この番の一手 nextMoves[0] で決める）:
//   A must_no_invite: 必須（must）なのに、竹内さんはこの番に誘わずに返信した（次の番にも内覧の誘いが無い数を添える＝#2008 の8問の数えと同じ読み）
//   B avoid_invited : 入れない（avoid）なのに、竹内さんはこの番に誘った（内覧か申込・返信でも AIX でも）
//   C kind_differs  : 種類違い（訴求が申込で竹内さんは内覧に誘った・訴求が内覧で竹内さんは申込に誘った）
//   q404 の形（統括役 12/31 01:4x「内覧の1文を必須から外したので、ブレインが誘いを AIX:viewing_invite に回した恐れ」「#2076 の B・C の数えで同じ形が出たら件数を添えて」）:
//     ブレインの一手はここでは見えない（竹内さんの一手と決まりを比べる数え）。数えられるのは「その形になり得る番」＝訴求が内覧の材料（suggest）で、
//     竹内さんは返信で誘わなかった番（viewing_suggest_reply_none）。off で A だった番が on で必須でなくなった番は optionalFromA にも並べる。
//   場面（appeal-timing の scene）ごとの内訳を食い違いの種類ごとに持つ（B は申込の後・内覧の調整と決まった後のような、誘いでなく段取りの文が混ざる場面がある）。
// 試験: scripts/lib/__tests__/appeal-move-gap.test.ts

export type AppealView = { kind: "apply" | "viewing" | "none"; level: "must" | "suggest" | "avoid"; scene?: string | null } | null;
export type MoveKind = "viewing" | "apply" | "reply_none" | "aix_unread" | "unknown";
export type GapKind = "must_no_invite" | "avoid_invited" | "kind_differs";
export const GAP_KINDS: readonly GapKind[] = ["must_no_invite", "avoid_invited", "kind_differs"];

/** 内覧の誘いの一手（返信の締めの種類と、誘いそのものの AIX の型） */
export const VIEWING_MOVES: readonly string[] = ["reply:invite_viewing", "reply:ask_schedule", "aix:viewing_invite", "aix:greeting_viewing"];
/** 申込の誘いの一手 */
export const APPLY_MOVES: readonly string[] = ["reply:invite_apply", "aix:application_push"];

/** 一手の種類（返信は締めの種類で読める・AIX は誘いの型の時だけ読める） */
export function moveKindOf(act: string | null | undefined): MoveKind {
  const a = String(act ?? "").trim();
  if (VIEWING_MOVES.includes(a)) return "viewing";
  if (APPLY_MOVES.includes(a)) return "apply";
  if (/^reply:[a-z_]+$/.test(a)) return "reply_none";
  if (/^aix:[a-z_]+/.test(a)) return "aix_unread";
  return "unknown";
}

export type GapResult = {
  gap: GapKind | null;
  /** 比べられない訳（訴求を決めない番・一手の無い番・型から読めない AIX）。比べた番は null */
  unread: "no_verdict" | "no_move" | "aix_unread" | null;
  /** A の時だけ: 次の番の一手にも内覧の誘いが無い（次の番が無い時も無いに数える） */
  nextAlsoNone: boolean;
  move: MoveKind;
};

/** 1つの番の食い違い（純関数） */
export function gapOf(v: AppealView, moves: readonly string[] | null | undefined): GapResult {
  const ms = Array.isArray(moves) ? moves : [];
  const move = moveKindOf(ms[0]);
  const base: GapResult = { gap: null, unread: null, nextAlsoNone: false, move };
  if (!v) return { ...base, unread: "no_verdict" };
  if (move === "unknown") return { ...base, unread: "no_move" };
  if (move === "aix_unread") return { ...base, unread: "aix_unread" };
  if (v.level === "must" && v.kind !== "none") {
    if (move === "reply_none") return { ...base, gap: "must_no_invite", nextAlsoNone: moveKindOf(ms[1]) !== "viewing" };
    if (move !== v.kind) return { ...base, gap: "kind_differs" };
    return base;
  }
  if (v.level === "avoid") return move === "viewing" || move === "apply" ? { ...base, gap: "avoid_invited" } : base;
  if (v.kind !== "none" && (move === "viewing" || move === "apply") && move !== v.kind) return { ...base, gap: "kind_differs" };
  return base;
}

export type GapCounts = {
  /** 比べた番（訴求が決まり・一手が読めた） */ compared: number;
  must_no_invite: number; must_no_invite_next_none: number; avoid_invited: number; kind_differs: number;
  /** 食い違いではない: 訴求が内覧の材料（suggest）で竹内さんは返信で誘わなかった番（q404 の形になり得る番） */ viewing_suggest_reply_none: number;
  aix_unread: number; no_verdict: number; no_move: number;
};
const zero = (): GapCounts => ({ compared: 0, must_no_invite: 0, must_no_invite_next_none: 0, avoid_invited: 0, kind_differs: 0, viewing_suggest_reply_none: 0, aix_unread: 0, no_verdict: 0, no_move: 0 });
/** 訴求が内覧の材料で、竹内さんは返信で誘わなかった番か */
export const isViewingSuggestReplyNone = (v: AppealView, r: GapResult): boolean => !r.unread && !r.gap && v?.kind === "viewing" && v.level === "suggest" && r.move === "reply_none";
const add = (c: GapCounts, r: GapResult, v: AppealView) => {
  if (r.unread) { c[r.unread]++; return; }
  c.compared++;
  if (r.gap) c[r.gap]++;
  if (r.gap === "must_no_invite" && r.nextAlsoNone) c.must_no_invite_next_none++;
  if (isViewingSuggestReplyNone(v, r)) c.viewing_suggest_reply_none++;
};

export type GapRow = { id: string; leaf: string | null; hole: string | null; moves: readonly string[]; off: AppealView; on: AppealView };
export type GapAgg = {
  /** 数えた問題（作戦の欄のある問題で問題集にある物） */ problems: number;
  off: GapCounts; on: GapCounts;
  byLeaf: Record<string, { n: number; off: GapCounts; on: GapCounts }>;
  ids: { off: Record<GapKind, string[]>; on: Record<GapKind, string[]> };
  /** 訴求の段の数（off・on）: kind/level の組ごと */ levels: { off: Record<string, number>; on: Record<string, number> };
  /** off で A だった番のうち on で必須でなくなった番（q180・q404 の形） */ optionalFromA: string[];
  /** 食い違いの種類ごとの場面（off・appeal-timing の scene） */ byScene: Record<GapKind, Record<string, number>>;
  /** q404 の形になり得る番（訴求が内覧の材料・竹内さんは返信で誘わない）の番号（off・on） */ viewingSuggestReplyNone: { off: string[]; on: string[] };
};

/** 葉の鍵（葉に入らない番は穴の種類・どちらも無ければ「葉なし」） */
export const leafKeyOf = (r: Pick<GapRow, "leaf" | "hole">): string => r.leaf ?? (r.hole ? `穴:${r.hole}` : "葉なし");
const levelKey = (v: AppealView) => (v ? `${v.kind}/${v.level}` : "決めない");

/** 問題の集まりを数える（純関数） */
export function appealMoveGapAggOf(rows: readonly GapRow[]): GapAgg {
  const a: GapAgg = {
    problems: 0, off: zero(), on: zero(), byLeaf: {},
    ids: { off: { must_no_invite: [], avoid_invited: [], kind_differs: [] }, on: { must_no_invite: [], avoid_invited: [], kind_differs: [] } },
    levels: { off: {}, on: {} }, optionalFromA: [],
    byScene: { must_no_invite: {}, avoid_invited: {}, kind_differs: {} }, viewingSuggestReplyNone: { off: [], on: [] },
  };
  for (const r of rows) {
    a.problems++;
    const ro = gapOf(r.off, r.moves), rn = gapOf(r.on, r.moves);
    add(a.off, ro, r.off); add(a.on, rn, r.on);
    const k = leafKeyOf(r);
    const b = (a.byLeaf[k] ??= { n: 0, off: zero(), on: zero() });
    b.n++; add(b.off, ro, r.off); add(b.on, rn, r.on);
    if (ro.gap) { a.ids.off[ro.gap].push(r.id); const s = r.off?.scene ?? "場面なし"; a.byScene[ro.gap][s] = (a.byScene[ro.gap][s] ?? 0) + 1; }
    if (rn.gap) a.ids.on[rn.gap].push(r.id);
    if (isViewingSuggestReplyNone(r.off, ro)) a.viewingSuggestReplyNone.off.push(r.id);
    if (isViewingSuggestReplyNone(r.on, rn)) a.viewingSuggestReplyNone.on.push(r.id);
    a.levels.off[levelKey(r.off)] = (a.levels.off[levelKey(r.off)] ?? 0) + 1;
    a.levels.on[levelKey(r.on)] = (a.levels.on[levelKey(r.on)] ?? 0) + 1;
    if (ro.gap === "must_no_invite" && r.on?.level !== "must") a.optionalFromA.push(r.id);
  }
  return a;
}

/** 場面の短い名（晩の1行だけに使う） */
export const SCENE_JA: Readonly<Record<string, string>> = {
  after_recommend: "オススメの後", after_pickup: "ピックアップの後", after_estimate: "見積の後", after_check: "物件確認の後",
  viewing_adjusting: "内覧の調整中", viewing_confirmed: "内覧が決まった後", post_viewing: "内覧の後", after_apply_push: "申込へ！の直後",
  post_apply: "申込の後", other: "その他", 場面なし: "場面なし",
};

const gapSum = (c: GapCounts) => c.must_no_invite + c.avoid_invited + c.kind_differs;
/** 晩の1行（off が主・on を添える・食い違いの多い葉を3つ） */
export function appealMoveGapLineOf(a: GapAgg, extra: { notInProblems: number; withFields: number }): string {
  const c = (x: GapCounts) => `必須なのに誘いなし ${x.must_no_invite}（次の番にも無い ${x.must_no_invite_next_none}）・入れないのに誘った ${x.avoid_invited}・種類違い ${x.kind_differs}`;
  const top3 = (m: Record<string, number>, name: (k: string) => string = (k) => k) => Object.entries(m).filter(([, n]) => n > 0)
    .sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0])).slice(0, 3).map(([k, n]) => `${name(k)} ${n}`).join("・");
  const leaves = top3(Object.fromEntries(Object.entries(a.byLeaf).map(([k, v]) => [k, gapSum(v.off)])));
  const bScenes = top3(a.byScene.avoid_invited, (k) => SCENE_JA[k] ?? k);
  return [
    `訴求の段×竹内さんの一手（#2076・作戦の欄のある ${extra.withFields} 問・問題集にある ${a.problems}・比べた ${a.off.compared}）: off ${c(a.off)}`,
    `入れないのに誘った場面（off）: ${bScenes || "なし"}`,
    `on（APPEAL_POSITIVE_VIEWING_OPTIONAL）${c(a.on)}・off の必須なのに誘いなしが on で必須でなくなった ${a.optionalFromA.length}`,
    `内覧の材料で竹内さんは返信で誘わない（q404 の形になり得る番）off ${a.off.viewing_suggest_reply_none}・on ${a.on.viewing_suggest_reply_none}`,
    `食い違いの多い葉（off）: ${leaves || "なし"}`,
    `比べない: AIX の型から読めない ${a.off.aix_unread}・訴求を決めない ${a.off.no_verdict}・一手なし ${a.off.no_move}・問題集に無い ${extra.notInProblems}`,
  ].join("｜");
}
