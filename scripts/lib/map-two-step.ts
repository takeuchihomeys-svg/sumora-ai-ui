// scripts/lib/map-two-step.ts — 地図の2段の一手（判断書の sg.mt）の後、2段目の AIX が何番以内・何時間以内に出たか（台帳 #2068・純関数・作業員W2・2026-12-31・LLM 0・DB 0）
//
// 理解の書面（台帳 #2068 に 12/31 00:55 に書いた4点の要約）:
//   ① 形: 朝の数えの1行（順に行う手の1つ）。流れの手・分かれ道は増やさない（記録を読むだけ）。
//   ② 前提: sg.mt（約束を果たす AIX の鍵を「+」でつないだ物・conductor-decision.suggestDigest）が入るのは #2055（441622b76）を含む版の判断書だけ。
//      本番で最初にそれを含んだ版は 80480eb で、その最初の判断が 12/29 15:33:59 JST（TWO_STEP_FROM・brain_version と git の祖先で 12/31 に確かめた）。
//      それより前の判断の番は数えない（なしと混ぜない）。次の番がまだ無い番は待ち（外れに数えない）。種類の分からない AIX は合うに数えない。
//      竹内さんの番が物差し（scope takeuchi）・全部は参考（scope all）。
//   ③ 入れ物: quality_daily の1行（map:promise:kept_true:two_step・統括役 12/31 の答え (a)）と detail。根 promise:kept_true は動かさない（rank5 と同じ「根を動かさず行を足す」型）。
//   ④ 地図が「返信で約束 → 次に AIX で果たす」と読んだ番で、本番が2段目まで行ったか・どれだけ掛かったかを駅ごとに毎朝見る。
// 数え方:
//   2段目＝この番か後の番の staff_aix に、aix_type の「/」の前が sg.mt の鍵のどれかと同じ AIX がある（conductor-decision-hand の moveOfKind と同じ読み）。
//   いつ: 同じ番（返信の後・返信の前・返信なし に分ける）・次の番・3番以内・その後・まだ（後の番はあるが無い）・待ち（後の番がまだ無い）。
//   72時間: 返信の時刻（無ければお客様の通の時刻）から2段目までが 72時間の内＝行った・過ぎた＝行っていない・まだ 72時間たっていない＝窓が開いている。
//   値＝72時間の内に行った %（分母は決まった番＝行った＋行っていない）。n が TWO_STEP_READ_N を超えてから値を読む（統括役 12/31・それまでは累計と内訳だけ）。
//   移った（12/30 22:57 の束ねの案・統括役 12/31）: 後の番（2段目の番まで・無ければ全部）の判断書の駅が元の駅と違う番＝最初に違った駅ごとに数え、2段目が出たか出ないかで分ける。
// 試験: scripts/lib/__tests__/map-two-step.test.ts

export const TWO_STEP_METRIC = "map:promise:kept_true:two_step";
export const TWO_STEP_SOURCE = "scripts/map-two-step-daily.ts（#2068・判断書の sg.mt と見張りの番の staff_aix・LLM 0）";
/** #2055（441622b76）を含む最初の本番の版 80480eb の最初の判断（brain_decision_logs.brain_version と git merge-base --is-ancestor で確かめた） */
export const TWO_STEP_FROM = "2026-12-29T06:33:59.813Z";
export const TWO_STEP_HOURS = 72;
/** n がこれを超えてから値を読む（統括役 12/31「それまでは累計と内訳を出すだけ」） */
export const TWO_STEP_READ_N = 20;
export type TwoStepScope = "takeuchi" | "all";
export const TWO_STEP_SCOPES: readonly TwoStepScope[] = ["takeuchi", "all"];

export type TwoStepAix = { aixType: string | null; at: string | null };
export type TwoStepLater = { turnAt: string; aix: readonly TwoStepAix[]; node: string | null };
export type TwoStepTurn = {
  /** お客様の通の時刻（customer_turn_at） */
  turnAt: string;
  /** その番の判断書の時刻（brain_decision_logs.created_at・TWO_STEP_FROM と比べる） */
  decisionAt: string | null;
  /** verdict_detail.staff_writer（takeuchi／employee／null） */
  writer: string | null;
  /** スタッフの最初の一手（verdict_detail.first_move.kind: text→reply・aix・none） */
  firstMove: "reply" | "aix" | "none" | null;
  /** スタッフの最初の文の時刻（staff_texts[0].at） */
  replyAt: string | null;
  /** この番の押した AIX */
  aix: readonly TwoStepAix[];
  /** 判断書の cdv.sg.mt */
  mt: string | null;
  /** 判断書の cdv.n（駅） */
  node: string | null;
  /** 同じ会話の後の番（どの順でもよい・中で時刻の順に並べる） */
  later: readonly TwoStepLater[];
};
export type TwoStepWhen = "same_turn" | "next_turn" | "within3" | "later" | "not_yet" | "waiting";
export const TWO_STEP_WHENS: readonly TwoStepWhen[] = ["same_turn", "next_turn", "within3", "later", "not_yet", "waiting"];
export type TwoStepOutcome = {
  keys: string[];
  when: TwoStepWhen;
  /** 同じ番の時だけ: 返信の後・返信の前・返信なし */
  order: "after_reply" | "before_reply" | "no_reply" | null;
  hitAt: string | null;
  hours: number | null;
  h72: "ok" | "miss" | "open";
  /** 2段目の番まで（無ければ後の番の全部）で、最初に元と違った駅（元の駅が無い・後の番の駅が無い時は見ない） */
  movedTo: string | null;
};

const msOf = (iso: string | null | undefined): number | null => {
  const t = Date.parse(String(iso ?? ""));
  return Number.isFinite(t) ? t : null;
};
const FROM_MS = Date.parse(TWO_STEP_FROM);
/** sg.mt の鍵（「+」で分ける・空を除く・同じ鍵は1つ） */
export function twoStepKeysOf(mt: string | null | undefined): string[] {
  return [...new Set(String(mt ?? "").split("+").map((s) => s.trim()).filter(Boolean))];
}
/** 押した AIX の鍵（aix_type の「/」の前・conductor-decision-hand の moveOfKind と同じ読み）。種類の分からない物は null */
export function aixKeyOf(aixType: string | null | undefined): string | null {
  const s = String(aixType ?? "").trim();
  if (!s) return null;
  const k = s.split("/")[0].trim();
  return k || null;
}
/** 数える番か: 判断書が TWO_STEP_FROM の後で、sg.mt の鍵がある */
export function isTwoStepTurn(t: Pick<TwoStepTurn, "decisionAt" | "mt">): boolean {
  const d = msOf(t.decisionAt);
  return d != null && d >= FROM_MS && twoStepKeysOf(t.mt).length > 0;
}

/** 1つの番の行き先（純関数） */
export function twoStepOutcomeOf(t: TwoStepTurn, nowMs: number): TwoStepOutcome {
  const keys = twoStepKeysOf(t.mt);
  const hitIn = (xs: readonly TwoStepAix[]): number | null => {
    let best: number | null = null;
    for (const a of xs) {
      const k = aixKeyOf(a.aixType), at = msOf(a.at);
      if (k && keys.includes(k) && at != null && (best == null || at < best)) best = at;
    }
    return best;
  };
  const turnMs = msOf(t.turnAt) ?? nowMs;
  const replyMs = msOf(t.replyAt);
  const startMs = replyMs ?? turnMs;
  const later = t.later.filter((x) => msOf(x.turnAt) != null).slice().sort((a, b) => (msOf(a.turnAt) ?? 0) - (msOf(b.turnAt) ?? 0));
  let hit = hitIn(t.aix);
  let when: TwoStepWhen;
  let order: TwoStepOutcome["order"] = null;
  let hitIdx = -1;
  if (hit != null) {
    when = "same_turn";
    order = replyMs == null ? "no_reply" : hit >= replyMs ? "after_reply" : "before_reply";
  } else {
    for (let i = 0; i < later.length; i++) {
      const h = hitIn(later[i].aix);
      if (h != null) { hit = h; hitIdx = i; break; }
    }
    when = hitIdx === 0 ? "next_turn" : hitIdx > 0 && hitIdx < 3 ? "within3" : hitIdx >= 3 ? "later" : later.length ? "not_yet" : "waiting";
  }
  const hours = hit != null ? Math.max(0, hit - startMs) / 3_600_000 : null;
  const h72: TwoStepOutcome["h72"] = hours != null ? (hours <= TWO_STEP_HOURS ? "ok" : "miss") : nowMs - startMs >= TWO_STEP_HOURS * 3_600_000 ? "miss" : "open";
  let movedTo: string | null = null;
  if (when !== "same_turn" && t.node) {
    const upto = hitIdx >= 0 ? hitIdx + 1 : later.length;
    for (let i = 0; i < upto; i++) {
      const n = later[i].node;
      if (n && n !== t.node) { movedTo = n; break; }
    }
  }
  return { keys, when, order, hitAt: hit != null ? new Date(hit).toISOString() : null, hours: hours != null ? Math.round(hours * 10) / 10 : null, h72, movedTo };
}

export type TwoStepAgg = {
  scope: TwoStepScope;
  turns: number;
  when: Record<TwoStepWhen, number>;
  order: { after_reply: number; before_reply: number; no_reply: number };
  h72: { ok: number; miss: number; open: number };
  /** 72時間の内に行った %（決まった番が0なら null） */
  value: number | null;
  /** 決まった番（行った＋行っていない） */
  n: number;
  /** n が TWO_STEP_READ_N を超えたか（超えるまで値は読まない） */
  readValue: boolean;
  first: { reply: number; aix: number; none: number; unknown: number };
  byNode: Record<string, { n: number; hit: number; ok72: number }>;
  byKey: Record<string, { n: number; hit: number }>;
  moved: { n: number; hit: number; noHit: number; to: Record<string, number> };
  /** 入ってきた番のうち、判断書が TWO_STEP_FROM より前か時刻の無い物（sg.mt の有る無しによらず数えない・混ぜない） */
  beforeFrom: number;
  /** 入ってきた番のうち、判断書が TWO_STEP_FROM の後で sg.mt が無い物（2段の一手でない・数えない） */
  noTwoStep: number;
};

const writerIn = (scope: TwoStepScope, w: string | null): boolean => scope === "all" || w === "takeuchi";
const pct = (a: number, b: number): number | null => (b ? Math.round((a / b) * 1000) / 10 : null);

/** 番の集まりを1つの scope で数える（純関数） */
export function twoStepAggOf(turns: readonly TwoStepTurn[], nowMs: number, scope: TwoStepScope): TwoStepAgg {
  const a: TwoStepAgg = {
    scope, turns: 0, when: { same_turn: 0, next_turn: 0, within3: 0, later: 0, not_yet: 0, waiting: 0 }, order: { after_reply: 0, before_reply: 0, no_reply: 0 },
    h72: { ok: 0, miss: 0, open: 0 }, value: null, n: 0, readValue: false, first: { reply: 0, aix: 0, none: 0, unknown: 0 },
    byNode: {}, byKey: {}, moved: { n: 0, hit: 0, noHit: 0, to: {} }, beforeFrom: 0, noTwoStep: 0,
  };
  for (const t of turns) {
    if (!writerIn(scope, t.writer)) continue;
    const d = msOf(t.decisionAt);
    if (d == null || d < FROM_MS) { a.beforeFrom++; continue; }
    if (!twoStepKeysOf(t.mt).length) { a.noTwoStep++; continue; }
    const o = twoStepOutcomeOf(t, nowMs);
    a.turns++;
    a.when[o.when]++;
    if (o.order) a.order[o.order]++;
    a.h72[o.h72]++;
    a.first[t.firstMove ?? "unknown"]++;
    const hit = o.hitAt != null;
    const node = t.node ?? "駅なし";
    const bn = (a.byNode[node] ??= { n: 0, hit: 0, ok72: 0 });
    bn.n++; if (hit) bn.hit++; if (o.h72 === "ok") bn.ok72++;
    for (const k of o.keys) { const bk = (a.byKey[k] ??= { n: 0, hit: 0 }); bk.n++; if (hit) bk.hit++; }
    if (o.movedTo) { a.moved.n++; if (hit) a.moved.hit++; else a.moved.noHit++; a.moved.to[o.movedTo] = (a.moved.to[o.movedTo] ?? 0) + 1; }
  }
  a.n = a.h72.ok + a.h72.miss;
  a.value = pct(a.h72.ok, a.n);
  a.readValue = a.n > TWO_STEP_READ_N;
  return a;
}

/** JST の日（YYYY-MM-DD） */
export const jstDayOf = (iso: string): string => new Date(Date.parse(iso) + 9 * 3_600_000).toISOString().slice(0, 10);

export type TwoStepQualityRow = { day: string; metric: string; scope: TwoStepScope; value: number | null; n: number; source: string; detail: Record<string, unknown> };
/** quality_daily の行（scope takeuchi と all を毎日必ず2行・n が小さくても書く＝欠けた日を作らない） */
export function twoStepRowsOf(turns: readonly TwoStepTurn[], nowMs: number, day: string, yesterday: string): TwoStepQualityRow[] {
  return TWO_STEP_SCOPES.map((scope) => {
    const a = twoStepAggOf(turns, nowMs, scope);
    const y = twoStepAggOf(turns.filter((t) => jstDayOf(t.turnAt) === yesterday), nowMs, scope);
    return {
      day, metric: TWO_STEP_METRIC, scope, value: a.value, n: a.n, source: TWO_STEP_SOURCE,
      detail: {
        unit: "%", from: TWO_STEP_FROM, hours: TWO_STEP_HOURS, read_n: TWO_STEP_READ_N, read_value: a.readValue,
        turns: a.turns, when: a.when, order: a.order, h72: a.h72, first: a.first, by_node: a.byNode, by_key: a.byKey, moved: a.moved,
        before_from: a.beforeFrom, no_two_step: a.noTwoStep,
        yesterday: { day: yesterday, turns: y.turns, when: y.when, h72: y.h72 },
      },
    };
  });
}

const WHEN_JA: Record<TwoStepWhen, string> = { same_turn: "同じ番", next_turn: "次の番", within3: "3番以内", later: "その後", not_yet: "まだ", waiting: "待ち" };
/** 朝の1行（累計が主・昨日の分を添える・n が線を超えるまで値は読まない） */
export function twoStepLineOf(all: TwoStepAgg, tk: TwoStepAgg, yesterday: { day: string; agg: TwoStepAgg }): string {
  const whenS = (a: TwoStepAgg) => TWO_STEP_WHENS.map((w) => `${WHEN_JA[w]} ${a.when[w]}`).join("・");
  const val = (a: TwoStepAgg) => (a.readValue ? `${a.value ?? "—"}%（n ${a.n}）` : `値は読まない（n ${a.n}・${TWO_STEP_READ_N} を超えてから）`);
  const moved = Object.entries(all.moved.to).sort((x, y) => y[1] - x[1]).slice(0, 3).map(([k, v]) => `${k} ${v}`).join("・");
  return [
    `地図の2段の一手の後の2段目の AIX（#2068・${TWO_STEP_FROM.slice(5, 10).replace("-", "/")} からの累計）: 番 ${all.turns}（竹内さん ${tk.turns}）`,
    `${whenS(all)}`,
    `72時間の内 ${all.h72.ok}・過ぎた ${all.h72.miss}・窓が開いている ${all.h72.open}`,
    `竹内さんの値 ${val(tk)}・全部 ${val(all)}`,
    `別の駅へ移った ${all.moved.n}（2段目が出た ${all.moved.hit}・出ない ${all.moved.noHit}${moved ? `・移った先 ${moved}` : ""}）`,
    `昨日（${yesterday.day.slice(5).replace("-", "/")}）の番 ${yesterday.agg.turns}`,
  ].join("｜");
}
