// scripts/lib/__tests__/foundation-gap-rows.test.ts — 土台の穴の型を台帳へ（台帳 #2221 問3・#1879 と同じ作り方と閉じ方・純関数）。番と id は作った物
import { gapNightsOf, planFoundationGapLedger, lastRecordedGap, gapRowLine, foundationGapSummaryRow, foundationGapVerdict, reachGapFoundationOn, FOUNDATION_LEDGER_PREFIX, FOUNDATION_AUTO_HEAD, type GapLedgerRow } from "../foundation-gap-rows";
import { planReachGapLedger, reachGapVerdict, appendReachLine, REACH_AUTO_HEAD } from "../reach-gap-rows";
import { FOUNDATION_GAP_METRIC, FOUNDATION_GAP_SUMMARY_METRIC, type FoundationGapType } from "../../../app/lib/foundation-gap";

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean, extra?: unknown) => { if (cond) { pass++; console.log(`  OK  ${name}`); } else { fail++; console.log(`  NG  ${name}`, extra ?? ""); } };
const ty = (key: string, n: number, ids: string[] = ["aaaaaaaa"]): FoundationGapType => ({
  key, ja: key.split("/").slice(1).join("×"), source: key.startsWith("miss_layer/") ? "miss_layer" : "fact_root", layer: key.startsWith("miss_layer/tree") ? "tree" : "parts", n, ids,
});
const qd = (day: string, src: "fact_root" | "miss_layer", types: FoundationGapType[]) => ({ day, metric: FOUNDATION_GAP_METRIC[src], value: types.length, detail: { types } });
const K1 = "fact_root/no_foundation/datetime", K2 = "fact_root/not_loaded/property", K3 = "miss_layer/tree/木:has";
const NOW = Date.parse("2027-01-03T00:00:00+09:00");
const row = (o: Partial<GapLedgerRow> & { id: number }): GapLedgerRow => ({ title: `${FOUNDATION_LEDGER_PREFIX}x`, stage: "todo", next_step: null, forecast_leaf: K1, requested_at: "2027-01-02T00:00:00Z", owner: "作業員W1", ...o });

// ── 晩を読む ──
{
  const ns = gapNightsOf([
    qd("2027-01-01", "fact_root", [ty(K1, 2), ty(K2, 1)]),
    qd("2027-01-01", "miss_layer", [ty(K3, 3)]),
    qd("2027-01-02", "fact_root", [ty(K1, 1, ["bbbbbbbb"])]),
    { day: "2027-01-02", metric: FOUNDATION_GAP_SUMMARY_METRIC, value: 9, detail: { types: [ty("fact_root/x/y", 9)] } }, // 朝の1行は型に数えない
    { day: "2027-01-02", metric: "fact_root:coverage", value: 100, detail: {} }, // 別の名
    { day: "bad", metric: FOUNDATION_GAP_METRIC.fact_root, value: 1, detail: { types: [ty(K2, 1)] } }, // 日の形が違う
  ]);
  ok("晩は新しい順・出す所を合わせる", ns.length === 2 && ns[0].day === "2027-01-02" && ns[1].day === "2027-01-01" && ns[1].types.length === 3, ns.map((n) => `${n.day}:${n.types.length}`));
  ok("晩ごとに数えた出す所", ns[0].sources?.join(",") === "fact_root" && ns[1].sources?.join(",") === "fact_root,miss_layer", ns.map((n) => n.sources));
  ok("朝の1行と別の名は型に入れない", !ns.some((n) => n.types.some((t) => t.key === "fact_root/x/y")));
}

// ── 計画（#1879 と同じ決まり）──
{
  const one = planFoundationGapLedger(gapNightsOf([qd("2027-01-02", "fact_root", [ty(K1, 2)])]), [], { nowMs: NOW });
  ok("晩が1つ＝待つ（作らない）", one.waiting && one.create.length === 0 && foundationGapVerdict(one).state === "unknown", one);
  const nights = gapNightsOf([qd("2027-01-01", "fact_root", [ty(K1, 2), ty(K2, 1)]), qd("2027-01-02", "fact_root", [ty(K1, 3, ["aaaaaaaa", "cccccccc"])])]);
  const p = planFoundationGapLedger(nights, [], { nowMs: NOW });
  ok("2晩続いた型だけ作る（1晩だけの型は揺れとして待つ）", p.persistent.map((t) => t.key).join() === K1 && p.create.length === 1 && p.create[0].key === K1, p.create.map((c) => c.key));
  const c = p.create[0];
  ok("作る行: 題の頭・持ち主・柱（層の持ち主）・【線】", c.title.startsWith(FOUNDATION_LEDGER_PREFIX) && c.owner === "作業員W1" && c.pillar === "柱3" && c.done.startsWith("【線】") && c.done.includes(K1), c);
  ok("作る行の次の一手: 本番の数・会話 id8・鍵の印・直し方（値なし）", c.next.includes(`[01/02 ${FOUNDATION_AUTO_HEAD}]`) && c.next.includes("3番") && c.next.includes("aaaaaaaa,cccccccc") && c.next.includes(`〔穴: ${K1} 3〕`) && c.next.includes("直し方: 正しい値を持つ記録の所を作る"), c.next);
  ok("数の印を読み返せる", lastRecordedGap(c.next, K1) === 3 && lastRecordedGap(c.next, K2) === null);
  ok("点検: 作っていない型があれば赤", foundationGapVerdict(p).state === "bad" && /作る 1/.test(foundationGapVerdict(p).why), foundationGapVerdict(p).why);

  // 開いた行がある: 数が同じ＝書かない／違う＝1行足す
  const same = planFoundationGapLedger(nights, [row({ id: 901, next_step: c.next })], { nowMs: NOW });
  ok("開いた行の数が同じ＝作らない・書かない・点検は緑", same.create.length === 0 && same.update.length === 0 && same.close.length === 0 && foundationGapVerdict(same).state === "ok", foundationGapVerdict(same).why);
  const diff = planFoundationGapLedger(nights, [row({ id: 901, next_step: gapRowLine(ty(K1, 1), 1, ["aaaaaaaa"], "12/31・01/01", null) })], { nowMs: NOW });
  ok("開いた行の数が違う＝番の数を1行足す（前→今）", diff.update.length === 1 && diff.update[0].ledgerId === 901 && diff.update[0].before === 1 && diff.update[0].n === 3 && diff.update[0].line.includes("1番→3番"), diff.update);
  ok("閉じた行（done）は開いた行に数えない＝作り直す", planFoundationGapLedger(nights, [row({ id: 902, stage: "done", next_step: c.next })], { nowMs: NOW }).create.length === 1);
  ok("題の頭が違う行は使わない", planFoundationGapLedger(nights, [row({ id: 903, title: "別の行", next_step: c.next })], { nowMs: NOW }).create.length === 1);
}

// ── 閉じる（2晩続けて 0・本番の数つき）──
{
  const zero = gapNightsOf([qd("2027-01-01", "fact_root", []), qd("2027-01-02", "fact_root", [ty(K2, 1)])]);
  const open = row({ id: 910, stage: "building", next_step: `x〔穴: ${K1} 4〕` });
  const p = planFoundationGapLedger(zero, [open], { nowMs: NOW });
  ok("2晩とも 0 の型の開いた行を閉じる（前の数→0）", p.close.length === 1 && p.close[0].ledgerId === 910 && p.close[0].before === 4 && p.close[0].line.includes("4番→0番") && p.close[0].line.includes(`〔穴: ${K1} 0〕`), p.close);
  const oneNight = planFoundationGapLedger(gapNightsOf([qd("2027-01-01", "fact_root", [ty(K1, 1)]), qd("2027-01-02", "fact_root", [])]), [open], { nowMs: NOW });
  ok("1晩だけ 0 は閉じない", oneNight.close.length === 0);
  // 自己点検（悪い入力）: 片方の晩に外れの層の台本が回らなかった＝測っていない＝0 と読まない
  const missLayerRow = row({ id: 911, forecast_leaf: K3, next_step: `x〔穴: ${K3} 2〕` });
  const gap = planFoundationGapLedger(gapNightsOf([qd("2027-01-01", "fact_root", [ty(K1, 1)]), qd("2027-01-01", "miss_layer", [ty(K3, 2)]), qd("2027-01-02", "fact_root", [ty(K1, 1)])]), [missLayerRow], { nowMs: NOW });
  ok("自己点検: 片方の晩に出す所の行が無い型は閉じない（測っていない≠0）", gap.close.length === 0, gap.close);
  const both = planFoundationGapLedger(gapNightsOf([qd("2027-01-01", "fact_root", []), qd("2027-01-01", "miss_layer", []), qd("2027-01-02", "fact_root", []), qd("2027-01-02", "miss_layer", [])]), [missLayerRow], { nowMs: NOW });
  ok("2晩とも数えて 0 なら外れの層の型も閉じる", both.close.length === 1 && both.close[0].ledgerId === 911);
}

// ── 動いている行・止まった行・朝の1行 ──
{
  const nights = gapNightsOf([qd("2027-01-01", "fact_root", [ty(K1, 1), ty(K2, 1)]), qd("2027-01-02", "fact_root", [ty(K1, 1), ty(K2, 2)])]);
  const led = [
    row({ id: 920, stage: "testing", forecast_leaf: K1, next_step: `〔穴: ${K1} 1〕` }),
    row({ id: 921, stage: "todo", forecast_leaf: K2, next_step: `〔穴: ${K2} 2〕`, requested_at: "2026-12-20T00:00:00Z" }),
  ];
  const p = planFoundationGapLedger(nights, led, { nowMs: NOW });
  ok("動いている行＝building／testing・止まった行＝todo のまま7日を越えた", p.moving.join() === "920" && p.stale.join() === "921", { moving: p.moving, stale: p.stale });
  ok("点検: 台帳へ写し済みでも止まった行があれば赤", foundationGapVerdict(p).state === "bad" && /止まった行 1/.test(foundationGapVerdict(p).why), foundationGapVerdict(p).why);
  const s = foundationGapSummaryRow(p, { day: "2027-01-02", source: "t" });
  ok("朝の1行: 型の数・台帳の行がある型・動いている行・止まった行", s.metric === FOUNDATION_GAP_SUMMARY_METRIC && s.value === 2 && s.n === 3 && (s.detail.owned as number) === 2 && (s.detail.moving as number) === 1 && (s.detail.stale as number[]).join() === "921", s.detail);
}

// ── スイッチと #1879 の点検（off は今までと1文字も変わらない）──
{
  ok("スイッチ: 既定 on（統括役 答え 5）・off の字だけ止める", reachGapFoundationOn({}) && reachGapFoundationOn({ REACH_GAP_FOUNDATION: "on" }) && reachGapFoundationOn({ REACH_GAP_FOUNDATION: "" }) && !reachGapFoundationOn({ REACH_GAP_FOUNDATION: " OFF " }) && !reachGapFoundationOn({ REACH_GAP_FOUNDATION: "off" }));
  const base = planReachGapLedger([], [], { names: new Map(), linkTo: { measure: 1770 } });
  const v0 = reachGapVerdict({ plan: base });
  ok("#1879 の点検: foundation が無い＝今までと同じ判定", JSON.stringify(reachGapVerdict({ plan: base, foundation: undefined })) === JSON.stringify(v0), v0);
  const bad = planFoundationGapLedger(gapNightsOf([qd("2027-01-01", "fact_root", [ty(K1, 1)]), qd("2027-01-02", "fact_root", [ty(K1, 1)])]), [], { nowMs: NOW });
  const vb = reachGapVerdict({ plan: base, foundation: bad });
  ok("#1879 の点検: on で土台の穴の写し漏れがあれば赤（止まりの型つき）", vb.state === "bad" && vb.why.includes(v0.why) && /作る 1/.test(vb.why) && !!vb.stall, vb);
  const vn = reachGapVerdict({ plan: base, foundation: null });
  ok("#1879 の点検: on で読めない時は元の判定のまま（訳に読めないを足す）", vn.state === v0.state && /読めなかった/.test(vn.why), vn);
  const l = appendReachLine("人の行\n[01/01 土台の穴の輪] 古い1\n[01/02 土台の穴の輪] 古い2", "[01/03 土台の穴の輪] 新しい", 45, FOUNDATION_AUTO_HEAD);
  ok("行の書き足し: 長い時は輪の古い行から落とす・人の行は残す", l.startsWith("人の行") && l.endsWith("新しい") && !l.includes("古い1"), l);
  ok("行の書き足し: 頭を渡さない時は #1879 の輪の頭（今まで通り）", appendReachLine("a", "b") === "a\nb" && REACH_AUTO_HEAD.length > 0);
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exitCode = 1;
