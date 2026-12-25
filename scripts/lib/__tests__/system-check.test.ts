// scripts/lib/__tests__/system-check.test.ts — 仕組みの点検と見込みの自動（作業員D・2026-12-07）
import { flowOf, examWasteKindOf, qualityOf, ledgerCandidatesOf, weekCompareOf, ledgerKeyOf, ledgerDupExtraOf } from "../system-check";
import { autoForecastFor, writeHourOk } from "../auto-forecast";
let pass = 0, fail = 0;
const t = (n: string, ok: boolean, info?: unknown) => { if (ok) pass++; else { fail++; console.log(`  NG ${n} → ${JSON.stringify(info)}`); } };
const NOW = Date.parse("2026-12-07T00:00:00Z"), D = 86_400_000;

// 1 流れ
{ const f = flowOf([
    ...Array.from({ length: 6 }, (_, i) => ({ stage: "built_off", enteredAtMs: NOW - (14 + i) * D })),
    ...Array.from({ length: 9 }, (_, i) => ({ stage: "todo", enteredAtMs: NOW - (8 + i % 3) * D })),
    ...Array.from({ length: 3 }, () => ({ stage: "blocked", enteredAtMs: NOW - 30 * D })),
    { stage: "done", enteredAtMs: NOW - 99 * D }, ...Array.from({ length: 8 }, () => ({ stage: "on", enteredAtMs: NOW - 40 * D })),
  ], NOW);
  t("流れ: 済み・やめたは数えない", !f.rows.some((r) => r.stage === "done"), f.rows);
  t("詰まり: 待ちの段で n≥5 の一番長い所（on・n<5 の blocked は外す）", f.bottleneck?.stage === "built_off" && f.bottleneck.medDays === 16.5, f.bottleneck); }

// 2 無駄（昨夜 12/06 の実物の6本）
const runs = [
  { label: "a-aixq-1206-build", cost_usd: null, summary: "流し終えた（採点は依頼者）" },
  { label: "a-prorated-reach-1206", cost_usd: null, summary: "流し終えた（採点は依頼者）" },
  { label: "l2-kind-wide-1206", cost_usd: "0.2540", summary: "合格 1→2・$0.254・比べた問題が少ない（両方で解いた 3/6問）" },
  { label: "a-card796-1206", cost_usd: null, summary: "失敗あり（終わりの番号 1,1,1,1,1,1）" },
  { label: "night-base-2026-12-05", cost_usd: "1.3830", summary: "$1.383・流し終えた（採点は依頼者）" },
  { label: "night-base-2026-12-06", cost_usd: null, summary: "流し終えた（採点は依頼者）" },
  { label: "moving-fact-1206", cost_usd: null, summary: "tsc 0（リモート）" },
];
const k = runs.map(examWasteKindOf);
t("無駄: tsc は数えない", k[6] === null);
t("無駄: 6本中 使えた1・少ない1・失敗1・費用なし3", k.filter((x) => x === "usable").length === 1 && k.filter((x) => x === "few").length === 1 && k.filter((x) => x === "failed").length === 1 && k.filter((x) => x === "no_cost").length === 3, k);

// 3 質
{ const q = qualityOf({ verdicts: ["in", "below", "above", "pending", null], onCount: 100, rolledBack: 1 }); t("質: 済み3・効いた 66.7%・戻した 1%", q.checked === 3 && q.effectivePct === 66.7 && q.rolledBackPct === 1, q); }
t("質: 突き合わせ0は —", qualityOf({ verdicts: [null], onCount: 10, rolledBack: 0 }).effectivePct === null);

// 4 台帳の行
const waste = [{ kind: "few" as const, labels: ["l2-kind-wide-1206"] }, { kind: "failed" as const, labels: ["a-card796-1206"] }, { kind: "no_cost" as const, labels: ["a-aixq-1206-build", "a-prorated-reach-1206", "night-base-2026-12-06"] }];
{ const c = ledgerCandidatesOf({ bottleneck: { stage: "built_off", n: 194, medDays: 15.5 }, waste, openTitles: [] });
  t("行: 詰まり1＋一番大きい無駄1（費用の記録が無い→経路の特定・作業員D）", c.length === 2 && c[0].title.startsWith("仕組み: 詰まり built_off") && /費用が記録されない経路/.test(c[1].title) && c[1].owner === "作業員D", c); }
{ const c = ledgerCandidatesOf({ bottleneck: { stage: "built_off", n: 200, medDays: 16 }, waste, openTitles: ["仕組み: 詰まり built_off の段（中央値 15.5日・194件）"] });
  t("行: 同じ鍵の開いた行があれば足さない（数が変わっても）", c.length === 1 && !c[0].title.includes("詰まり"), c); }
t("鍵: 「（」の前", ledgerKeyOf("仕組み: 詰まり todo の段（中央値 9日）") === "仕組み: 詰まり todo の段");

// 5 週の比べ
{ const rows = [{ day: "2026-11-25", metric: "m", value: 10 }, { day: "2026-11-27", metric: "m", value: 12 }, { day: "2026-12-02", metric: "m", value: 8 }, { day: "2026-12-06", metric: "m", value: 6 }, { day: "2026-12-07", metric: "m", value: 99 }];
  const c = weekCompareOf(rows, "2026-12-07", "m"); t("週: 前の7日 11 → 今の7日 7（今日は入れない）", c.before === 11 && c.after === 7, c); }

// 見込みの自動
const exempt = { UNSEND_LOG: "記録だけ" }, writer = { ACK_OPENER_EITHER: "ack_opener" };
{ const f = autoForecastFor("UNSEND_LOG", { exempt, writer }); t("自動: 記録だけは付けない（理由つき）", "skip" in f && f.skip.startsWith("見込みを付けない理由"), f); }
{ const f = autoForecastFor("ACK_OPENER_EITHER", { exempt, writer }); t("自動: 書き手の段は返信の一致（竹内さん）", !("skip" in f) && f.metric === "reply_match" && f.scope === "takeuchi", f); }
{ const f = autoForecastFor("BRAIN_FLOW_SIGNALS", { exempt, writer }); t("自動: ほかは AIX の番の一致（7日）", !("skip" in f) && f.metric === "core:conductor_aix", f); }
// 2026-12-24 W1（#1591・統括役の決め 3）: FORECAST_WATCH_TURNS が on なら、記録だけ以外は全部見張りの番（書き手の段も）・記録だけは今まで通り付けない
{ const f = autoForecastFor("BRAIN_FLOW_SIGNALS", { exempt, writer, watchTurns: true }); t("自動（見張りの番）: ブレインの直しは watch:match_7d", !("skip" in f) && f.metric === "watch:match_7d" && f.scope === "all", f); }
{ const f = autoForecastFor("ACK_OPENER_EITHER", { exempt, writer, watchTurns: true }); t("自動（見張りの番）: 書き手の段も watch:match_7d", !("skip" in f) && f.metric === "watch:match_7d", f); }
{ const f = autoForecastFor("UNSEND_LOG", { exempt, writer, watchTurns: true }); t("自動（見張りの番）: 記録だけは付けない", "skip" in f, f); }
t("書く時間: JST 23時は可・12時は不可・8時は可", writeHourOk(Date.parse("2026-12-07T14:00:00Z")) && !writeHourOk(Date.parse("2026-12-07T03:00:00Z")) && writeHourOk(Date.parse("2026-12-06T23:00:00Z")));

// 二重の台帳の行（12/24 作業員W1: 題の全文→ledgerKeyOf・頭が12字未満は全文）。題は形だけ（伏せた本番の形）
t("二重: （）の中の数だけ違う2行は1つの余り（#1020・#1356 の形）", ledgerDupExtraOf(["仕組み: 無駄 比べた問題が少ない（昨夜 5本）", "仕組み: 無駄 比べた問題が少ない（昨夜 7本）"]) === 1);
t("二重: 空白の違いも寄せる", ledgerDupExtraOf(["仕組み: 詰まり todo の段（9日）", "仕組み:  詰まり todo の段（12日）"]) === 1);
t("二重: 頭が短い（12字未満）なら（）の後ろが違えば別の行", ledgerDupExtraOf(["記録に残らない（分母が無い）: 地図 writer.situation", "記録に残らない（分母が無い）: 地図 check.final", "読めていない（x）1日: 1/4", "読めていない（y）3日: 2/5"]) === 0);
t("二重: 頭が短くても題の全文が同じなら余り", ledgerDupExtraOf(["読めていない（x）1日: 1/4", "読めていない（x）1日: 1/4"]) === 1);
t("二重: 3行の組は余り2・違う題は0", ledgerDupExtraOf(["連携: 届いていない ROUTE_X（7日）", "連携: 届いていない ROUTE_X（8日）", "連携: 届いていない ROUTE_X（9日）", "連携: 届いていない ROUTE_Y（9日）"]) === 2);

console.log(`system-check: ${pass} 通過・${fail} 失敗`);
if (fail) process.exitCode = 1;
