// npx tsx scripts/lib/__tests__/rollout-effect.test.ts
// 2026-12-24 作業員W1（#1584 ③・#1591）: 本番の見張りの影の判定と直しの当たりの数えの自己点検（合成の値だけ）
import {
  DAY_MS, CLUSTER_MIN_CONV, clusterVar, clusterDiffSePt, judgeCluster, placeboFalseDown, placeboAllChange,
  weeklyRates, markReach, anyMarkBound, nPerWeekToSee, zeroReachByAge, ZERO_REACH_FRESH_DAYS, ZERO_REACH_LONG_DAYS, type EffTurn,
} from "../rollout-effect";
import { MORNING_HOLD_Q, lowerQuantile, morningHoldOf, morningHoldReachOf, morningHoldRows, onMinusOffPt, placeboDiffsOf, tailShareLE } from "../rollout-effect"; // 12/30 統括役（#2111）・01/01 効きの道（#2218）

let n = 0;
const t = (name: string, ok: boolean, info?: unknown) => { n++; if (!ok) { console.error("NG:", name, info ?? ""); process.exitCode = 1; } };
const cid = (i: number) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`;
const turn = (i: number, verdict: string | null, o: Partial<EffTurn> = {}): EffTurn => ({
  conversationId: cid(i), at: "2026-12-01T03:00:00.000Z", verdict, sceneKey: "s1", writer: "takeuchi", decisionId: null, marks: new Set<string>(), ...o,
});

// --- 会話でまとめた分散 ---
const one = clusterVar([turn(1, "same"), turn(1, "differ")]);
t("会話が1つなら分散は出さない（薄い）", one.conv === 1 && one.p === 0.5 && one.v === null, one);
t("番が0なら p も無い", clusterVar([]).p === null && clusterVar([]).n === 0);
// 会話ごとに全部一致・全部外れ（会話の中で似る）→ 番を独立と見るより大きい
const lumpy = [...Array.from({ length: 10 }, (_, i) => [turn(i, "same"), turn(i, "same"), turn(i, "same")]).flat(), ...Array.from({ length: 10 }, (_, i) => [turn(100 + i, "differ"), turn(100 + i, "differ"), turn(100 + i, "differ")]).flat()];
const cv = clusterVar(lumpy);
const naive = (0.5 * 0.5) / lumpy.length;
t("会話の中で似る時は番を独立と見た分散より大きい", cv.v !== null && cv.v > naive, { v: cv.v, naive });
t("一致の割合（same と same_meaning を一致に数える）", clusterVar([turn(1, "same"), turn(2, "same_meaning"), turn(3, "differ"), turn(4, null)]).p === 0.5);
t("差の SE は2つの分散から（片方が薄いと null）", clusterDiffSePt(lumpy, lumpy) !== null && clusterDiffSePt(lumpy, [turn(1, "same")]) === null);

// --- 判定 ---
const many = (base: number, m: number, k: number) => Array.from({ length: k }, (_, i) => turn(base + i, i < m ? "same" : "differ"));
t("会話が少ないと薄い", judgeCluster(many(0, 15, 25).map((x) => ({ ...x, conversationId: cid(1) })), many(100, 15, 25), "pct").action === "thin");
const on = many(0, 10, 40), off = many(1000, 30, 40);
const j = judgeCluster(on, off, "pct");
t("大きく下がれば下げ（線は今の線か 2×SE の大きい方）", j.action === "down" && j.dropPt === 50 && (j.linePt ?? 0) >= 5, j);
t("同じなら下げない", judgeCluster(many(0, 20, 40), many(1000, 20, 40), "pct").action === "keep");
t("CLUSTER_MIN_CONV は 8", CLUSTER_MIN_CONV === 8);

// --- 偽の比べ ---
const flat = Array.from({ length: 400 }, (_, i) => turn(i, i % 2 ? "same" : "differ"));
const pf = placeboFalseDown(flat, ["PLACEBO_A", "PLACEBO_B", "PLACEBO_C"], 50);
t("偽のスイッチの数だけ試す・数は割れない", pf.tried === 3 && pf.judged + pf.thin === 3 && pf.nowDown <= pf.judged, pf);
const nights = [Date.parse("2026-12-20T13:00:00.000Z")];
const dated = Array.from({ length: 300 }, (_, i) => turn(i, i % 2 ? "same" : "differ", { at: new Date(nights[0] - (i % 14) * DAY_MS - 3600_000).toISOString() }));
const pa = placeboAllChange(dated, nights, [1, 2, 3]);
t("前後比べの偽: 晩×k の数だけ試す", pa.tried === 3 && pa.judged + pa.thin === 3, pa);

// --- 週ごと ---
const wk = weeklyRates([
  turn(1, "same", { at: "2026-12-07T00:30:00.000Z" }), // JST 12/07（月）09:30
  turn(2, "differ", { at: "2026-12-06T14:59:00.000Z" }), // JST 12/06（日）23:59 → 前の週
  turn(3, "same", { at: "2026-12-13T14:00:00.000Z" }), // JST 12/13（日）23:00 → 12/07 の週
  turn(4, "same", { writer: "employee", at: "2026-12-08T00:00:00.000Z" }),
], "takeuchi");
t("週は JST の月曜はじまり・書き手で絞る", wk.length === 2 && wk[0].week === "2026-11-30" && wk[1].week === "2026-12-07" && wk[1].n === 2 && wk[1].rate === 100, wk);

// --- 印の当たり ---
const mk = (i: number, v: string, marks: string[], scene = "s1") => turn(i, v, { marks: new Set(marks), sceneKey: scene });
const marked = [mk(1, "differ", ["m1"]), mk(2, "same", ["m1"]), mk(3, "same", []), mk(4, "differ", []), mk(5, "same", [], "s2")];
const mr = markReach(marked, new Map([["m1", ["SW_ONE"]], ["m0", ["SW_ZERO"]]]));
const m1 = mr.find((r) => r.mark === "m1")!;
t("印の番・同じ場面の印の無い番・全体を動かせる上限", m1.hit === 2 && m1.hitRate === 50 && m1.sameSceneOther === 2 && m1.otherRate === 50 && m1.shareOfAll === 40 && m1.maxLiftPt === 20, m1);
t("当たり0の印も行に出る（多い順の後ろ）", mr[mr.length - 1].mark === "m0" && mr[mr.length - 1].hit === 0);
const ab = anyMarkBound(marked, new Set(["m1", "m9"]));
t("どれかの印の番の数と上限", ab.hit === 2 && ab.total === 5 && ab.share === 40 && ab.maxLiftPt === 20, ab);

// --- 要る番の数 ---
t("効き 0 は見分けられない（無限）", nPerWeekToSee(0, 0.5) === Infinity);
t("効きが大きいほど要る番は少ない", nPerWeekToSee(10, 0.5) < nPerWeekToSee(5, 0.5) && nPerWeekToSee(10, 0.5) === 200, nPerWeekToSee(10, 0.5));

// --- 当たり0の印の日数 ---
const now = Date.parse("2026-12-24T03:00:00.000Z");
const zr = zeroReachByAge(["mA", "mB", "mC", "mD"], new Map([["mA", ["SW_A"]], ["mB", ["SW_B1", "SW_B2"]], ["mC", ["SW_C"]], ["mD", ["SW_OFF"]]]), [
  { switch_name: "SW_A", stage: "all", updated_at: new Date(now - 1 * DAY_MS).toISOString() },
  { switch_name: "SW_B1", stage: "pct:50", updated_at: new Date(now - 12 * DAY_MS).toISOString() },
  { switch_name: "SW_B2", stage: "all", updated_at: new Date(now - 5 * DAY_MS).toISOString() },
  { switch_name: "SW_C", stage: "pct:50", updated_at: new Date(now - 5 * DAY_MS).toISOString() },
  { switch_name: "SW_OFF", stage: "off", updated_at: new Date(now - 30 * DAY_MS).toISOString() },
], now);
const band = Object.fromEntries(zr.map((r) => [r.mark, r.band]));
t("on にしたばかり＝fresh・長い＝long（複数なら一番早い物）・その間＝watch・off だけ＝unknown",
  band.mA === "fresh" && band.mB === "long" && band.mC === "watch" && band.mD === "unknown" && ZERO_REACH_FRESH_DAYS === 3 && ZERO_REACH_LONG_DAYS === 10, zr);
t("並びは日数の長い順", zr[0].mark === "mB" && zr[zr.length - 1].mark === "mD");

// --- 朝の止め線（12/30 統括役・#2111 ①②）---
t("on−off: on が低いと負・小数1桁・どちらかが20番より少ないと null",
  onMinusOffPt({ n: 20, match: 9 }, { n: 30, match: 18 }) === -15 && onMinusOffPt({ n: 19, match: 9 }, { n: 30, match: 18 }) === null && onMinusOffPt({ n: 30, match: 20 }, { n: 30, match: 10 }) === 33.3);
t("下からの q 点: x 以下が q になる一番小さい値・空は null",
  lowerQuantile([-10, -5, 0, 5, 10], 0.1) === -10 && lowerQuantile([-10, -5, 0, 5, 10], 0.5) === 0 && lowerQuantile([-10, -5, 0, 5, 10], 0.4) === -5 && lowerQuantile([], 0.1) === null);
t("偽で y%: x 以下の割合", tailShareLE([-10, -5, 0, 5, 10], -5) === 40 && tailShareLE([-10, -5, 0, 5, 10], -11) === 0 && tailShareLE([], 0) === null);
{
  const pl = { tried: 10, diffs: [-20, -15, -12, -8, -5, -2, 0, 3, 6, 9] };
  const down = morningHoldOf("SW", "pct:50", { n: 20, match: 6 }, { n: 20, match: 10 }, pl);
  const mild = morningHoldOf("SW", "pct:50", { n: 20, match: 9 }, { n: 20, match: 10 }, pl);
  const thinH = morningHoldOf("SW", "pct:50", { n: 12, match: 2 }, { n: 40, match: 30 }, pl);
  const noPl = morningHoldOf("SW", "pct:50", { n: 20, match: 6 }, { n: 20, match: 10 }, { tried: 10, diffs: [] });
  t("偽の 10% 点（−20pt）より下だけ止める訳: −20pt は止める・−5pt（on＜off だけ）は止めない", down.diffPt === -20 && down.hold === true && down.placebo.linePt === -20 && down.tailPct === 10 && mild.diffPt === -5 && mild.hold === false && mild.tailPct === 50, { down, mild });
  t("数が足りない・偽が判断できない時は止める訳にしない（null）", thinH.hold === null && thinH.diffPt === null && /数が足りない/.test(thinH.why) && noPl.hold === null && /偽が判断できない/.test(noPl.why), { thinH, noPl });
  t("理由の文に「偽で y%」と線を書く", /偽で 10%/.test(down.why) && /偽の 10% 点 -20pt/.test(down.why) && /偽で 50%/.test(mild.why), [down.why, mild.why]);
}
{
  // 偽の分かれ方の当てはめ: 効きの無い作り番（会話ごとに一致・外れが混ざる）で、偽の 10% 点以下は偽の 1割ほど
  const conv = Array.from({ length: 160 }, (_, i) => [turn(5000 + i, i % 3 === 0 ? "differ" : "same"), turn(5000 + i, i % 5 === 0 ? "differ" : "same")]).flat();
  const pd = placeboDiffsOf(conv, Array.from({ length: 300 }, (_, i) => `PLACEBO_T_${i}`), 50);
  const line = lowerQuantile(pd.diffs, MORNING_HOLD_Q)!;
  const share = tailShareLE(pd.diffs, line)!;
  t("偽の差は小さい順・数の足りない偽は外す・10% 点以下は偽の 10〜20%", pd.tried === 300 && pd.diffs.length > 250 && pd.diffs.every((d, i) => i === 0 || pd.diffs[i - 1] <= d) && line < 0 && share >= 10 && share < 20, { judged: pd.diffs.length, line, share });
  const pd10 = placeboDiffsOf(conv, Array.from({ length: 50 }, (_, i) => `PLACEBO_T_${i}`), 10);
  t("pct:10 は on の組が20番に届かない偽を外す（320番で on 約32番）", pd10.diffs.length <= 50, pd10.diffs.length);
}
{
  const night = Date.parse("2026-12-30T03:40:00+09:00");
  const rows = Array.from({ length: 200 }, (_, i) => turn(7000 + i, i % 2 ? "same" : "differ", { at: new Date(night - (1 + (i % 6)) * DAY_MS).toISOString() }));
  const ov = [
    { switch_name: "SW_P50", stage: "pct:50", updated_at: new Date(night - 3.5 * DAY_MS).toISOString() },
    { switch_name: "SW_ALL", stage: "all", updated_at: new Date(night - 2 * DAY_MS).toISOString() },
    { switch_name: "SW_YUMA", stage: "yuma", updated_at: new Date(night - 2 * DAY_MS).toISOString() },
    { switch_name: "SW_LATER", stage: "pct:50", updated_at: new Date(night + DAY_MS).toISOString() },
  ];
  const mh = morningHoldRows(rows, ov, night, Array.from({ length: 40 }, (_, i) => `PLACEBO_T_${i}`));
  const inWin = rows.filter((r) => Date.parse(r.at) >= night - 3.5 * DAY_MS && Date.parse(r.at) < night).length;
  t("朝の止め線の行: pct の段で晩より前に変えた物だけ・窓は段を変えた時から・on と off で窓の番を分け切る",
    mh.length === 1 && mh[0].name === "SW_P50" && mh[0].from === "pct:50" && mh[0].on.n + mh[0].off.n === inWin && mh[0].placebo.tried === 40, { mh, inWin });
}

{
  // 01/01 統括役（#2218・KB 1a9d7e9d）: 効きの道が AIX の文だけの物（書き手の印の表で path=aix・ブレインの印なし）は、返信の一致の比べで止める訳にしない
  const night = Date.parse("2026-12-30T03:40:00+09:00");
  const rows = Array.from({ length: 200 }, (_, i) => turn(9000 + i, i % 2 ? "same" : "differ", { at: new Date(night - (1 + (i % 6)) * DAY_MS).toISOString() }));
  const ov = ["SW_AIX", "SW_AIX_MARK", "SW_DRAFT", "SW_NONE"].map((name) => ({ switch_name: name, stage: "pct:50", updated_at: new Date(night - 3.5 * DAY_MS).toISOString() }));
  const pathOf = (nm: string): string | null => ({ SW_AIX: "aix", SW_AIX_MARK: "aix", SW_DRAFT: "draft" } as Record<string, string>)[nm] ?? null;
  const markOf = (nm: string): string | null => (nm === "SW_AIX_MARK" ? "some_mark" : null);
  const names = Array.from({ length: 40 }, (_, i) => `PLACEBO_T_${i}`);
  const mh = morningHoldRows(rows, ov, night, names, MORNING_HOLD_Q, { pathOf, markOf });
  const base = morningHoldRows(rows, ov, night, names);
  const by = new Map(mh.map((r) => [r.name, r])), baseBy = new Map(base.map((r) => [r.name, r]));
  const aix = by.get("SW_AIX"), aixBase = baseBy.get("SW_AIX");
  t("AIX の文だけの道（path=aix・印なし）は止める訳にしない（null）・元の数と理由は残す",
    !!aix && !!aixBase && aix.reach === "aix_text" && aix.hold === null && /効きの道が AIX の文/.test(aix.why) && aix.why.includes(aixBase.why) && aix.diffPt === aixBase.diffPt && aix.on.n === aixBase.on.n, aix);
  t("ブレインの印がある物・draft の道・表に無い物は今まで通り（reply・hold も理由も同じ）",
    ["SW_AIX_MARK", "SW_DRAFT", "SW_NONE"].every((nm) => by.get(nm)?.reach === "reply" && by.get(nm)?.hold === baseBy.get(nm)?.hold && by.get(nm)?.why === baseBy.get(nm)?.why), mh);
  t("opts なしは全部 reply（今までの呼び方を変えない）", base.length === 4 && base.every((r) => r.reach === "reply"), base);
  t("効きの道の決め: path=aix かつ印なしだけ aix_text（印を見ない形・表に無い物を aix にする形を止める）",
    morningHoldReachOf("SW_AIX", { pathOf, markOf }) === "aix_text" && morningHoldReachOf("SW_AIX_MARK", { pathOf, markOf }) === "reply" && morningHoldReachOf("SW_DRAFT", { pathOf, markOf }) === "reply" && morningHoldReachOf("SW_NONE", { pathOf, markOf }) === "reply" && morningHoldReachOf("X", {}) === "reply");
}

console.log(process.exitCode ? `NG（${n}件中に失敗あり）` : `ok ${n}件`);
