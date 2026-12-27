// scripts/lib/__tests__/exam-thinking-canon.test.ts — 試験のブレインの考え方の正本（7つの原則）の構造の試験（2026-12-24 作業員W2 #1628・KB e6d3fb79・fb274b38）
//   文言の有無でなく構造を見る: 原則ごとに 流れの点検の行がある・事実の鍵が集められる・線をまたぐと赤と緑が変わる・数の元が止まると赤・
//   書き手が晩の費用0の仕事に入っている。壊した正本（6つ・書き手が晩に無い・題に数・今の KB が無い）を止める自己点検も。
//   実行: npx tsx scripts/lib/__tests__/exam-thinking-canon.test.ts
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  EXAM_THINKING_PRINCIPLES, examThinkingFlowRows, examThinkingFlowId, principleVerdict, sourceStale, canonProblems, chainNoteOf, type ChainRaw,
  forecastFact, decisionProblemFact, retiredFact, foundationFact, qualityFact, ledgerAttachFact, problemIdText,
  EXAM_PDCA_CHECKS, PDCA_STAGES, FORECAST_THIN_N, autoStageFact, missesToProblemsFact, st2ThoughtsScoredFact, st2MissesBackFact, pdcaStageVerdict, examPdcaCheckFlowId, examPdcaStageFlowId, flowShortName,
  type ExamPrinciple, type PrincipleFact, type SourceRaw, type CheckSpec, type ExamThinkingFacts,
} from "../exam-thinking-canon";
import { IMPROVE_FLOW_BOTTLENECKS, judgeFlow, flowMorningLines, type FlowFacts, type FlowRow } from "../improve-flow-bottlenecks";
import { nightZeroCostSteps } from "../exam-night-jobs";
import { QUALITY_LIMITS } from "../exam-quality";
import { examThinkingFacts, nightOutHeadOf, readCacheJson, sourceRawOf, writerChainOf } from "../../check-improve-flow";

let ok = 0;
const t = (name: string, fn: () => void | Promise<void>) => { const r = fn(); if (r instanceof Promise) return r.then(() => { ok++; }); ok++; void name; return undefined; };
const NOW = Date.parse("2026-12-24T07:00:00Z"); // JST 12/24 16:00
const fresh = new Date(NOW - 3 * 3_600_000).toISOString();
const old = new Date(NOW - 40 * 3_600_000).toISOString();
const rawFresh = (p: CheckSpec): SourceRaw[] => p.sources.map((s) => (s.kind === "file" ? { at: fresh } : s.kind === "night" ? { night: "2026-12-23", code: 0, at: fresh } : {}));
const factAt = (p: CheckSpec, value: number | null, extra: Partial<PrincipleFact> = {}): PrincipleFact => ({ value, n: 100, sources: rawFresh(p), scope: { seen: 656, total: 656 }, ...extra });
const withSource = EXAM_THINKING_PRINCIPLES.filter((p) => !p.sources.some((s) => s.kind === "none"));

// ① 正本の形
const nightScripts = new Set(nightZeroCostSteps("x.json", { nowMs: NOW, env: {} }).map((s) => s.args[0]));
t("正本の自己点検が空（7つ・順・鍵・線・今の KB・書き手が晩の費用0の仕事に入っている）", () => assert.deepEqual(canonProblems(EXAM_THINKING_PRINCIPLES, nightScripts), []));
t("原則は 1〜7 の順で、名は竹内さんの決め（e6d3fb79）の当てはめの7つ", () => assert.deepEqual(EXAM_THINKING_PRINCIPLES.map((p) => p.no), [1, 2, 3, 4, 5, 6, 7]));
t("原則5 の線は試験の質の物差しの線と同じ（新しい線を作らない）", () => assert.equal(EXAM_THINKING_PRINCIPLES.find((p) => p.key === "usable_only")!.check.line, QUALITY_LIMITS.usable!.limit));
t("原則3 の線は 0（統括役の案 fb274b38）・見える範囲を確かめる", () => { const p = EXAM_THINKING_PRINCIPLES.find((x) => x.key === "gold_current")!; assert.equal(p.check.line, 0); assert.equal(p.check.dir, "down"); assert.ok((p.scopeMin ?? 0) > 0); });
t("#1622・#1623・#1625 は原則 2・3・5 の点検の中身", () => {
  const parts = (k: string) => EXAM_THINKING_PRINCIPLES.find((p) => p.key === k)!.parts.join(" ");
  assert.ok(parts("problems_from_decisions").includes("#1622")); assert.ok(parts("gold_current").includes("#1623")); assert.ok(parts("usable_only").includes("#1625"));
});

// ② 自己点検が壊れた正本を止める（悪い入力）
const P = EXAM_THINKING_PRINCIPLES;
t("壊れた正本: 6つ", () => assert.ok(canonProblems(P.slice(0, 6), nightScripts).some((x) => x.includes("7つ"))));
t("壊れた正本: 書き手が晩の費用0の仕事に無い（作ったまま止まる）", () => assert.ok(canonProblems([...P.slice(0, 3), { ...P[3], sources: [{ kind: "file", name: "x.json", writer: "scripts/no-such.ts", staleHours: 36 }] }, ...P.slice(4)], nightScripts).some((x) => x.includes("scripts/no-such.ts"))));
t("壊れた正本: 題に数（台帳の題が毎回変わる）", () => assert.ok(canonProblems([{ ...P[0], title: "判定 8% の原則" }, ...P.slice(1)], nightScripts).some((x) => x.includes("名が空か数を含む"))));
t("壊れた正本: 今の数えた KB が無い", () => assert.ok(canonProblems([{ ...P[0], check: { ...P[0].check, now: { text: "x", value: 0, kb: [] } } }, ...P.slice(1)], nightScripts).some((x) => x.includes("KB"))));
t("壊れた正本: 番号の順が違う", () => assert.ok(canonProblems([P[1], P[0], ...P.slice(2)], nightScripts).some((x) => x.includes("順"))));

// ③ 流れの点検の行（新しい見張りでなく、今ある行の正本に足す）
t("原則ごとに流れの点検の行が1つずつある（id は正本から）", () => { for (const p of P) assert.equal(IMPROVE_FLOW_BOTTLENECKS.filter((r) => r.id === examThinkingFlowId(p)).length, 1, p.key); });
t("行の名は原則の名（数を入れない）・台帳に入れる KB は決めと案", () => { for (const r of examThinkingFlowRows()) { assert.ok(!/\d\s*(?:%|件|\/)/.test(r.label), r.label); assert.ok(r.kb!.includes("e6d3fb79") && r.kb!.includes("fb274b38")); } });

// ④ 線をまたぐと赤と緑が変わる（数の元が動いている時）
for (const p of withSource) {
  const step = p.check.unit === "%" ? 0.01 : 1;
  const good = p.check.line, bad = p.check.dir === "up" ? p.check.line - step : p.check.line + step;
  t(`原則${p.no}: 線ちょうどは緑・線を切ると赤`, () => {
    assert.equal(principleVerdict(p, factAt(p, good), NOW).state, "ok", principleVerdict(p, factAt(p, good), NOW).why);
    assert.equal(principleVerdict(p, factAt(p, bad), NOW).state, "bad");
  });
  t(`原則${p.no}: 事実を集めていない＝？・読めない＝？・数の元が無い（missing）＝赤`, () => {
    assert.equal(principleVerdict(p, undefined, NOW).state, "unknown");
    assert.equal(principleVerdict(p, null, NOW).state, "unknown");
    assert.equal(principleVerdict(p, { value: null, missing: "置き場が無い" }, NOW).state, "bad");
  });
  const dated = p.sources.findIndex((s) => s.kind === "file" || s.kind === "night");
  if (dated >= 0) t(`原則${p.no}: 数の元が ${p.sources[dated].kind === "file" ? "36時間より古い" : "晩に落ちた・晩の出力が無い"}＝線の中でも赤（作ったまま止まる形）`, () => {
    const s = p.sources[dated];
    const raw = rawFresh(p);
    raw[dated] = s.kind === "file" ? { at: old } : { night: "2026-12-23", code: 1, at: fresh };
    assert.equal(principleVerdict(p, factAt(p, good, { sources: raw }), NOW).state, "bad");
    if (s.kind === "night") { raw[dated] = { night: null }; assert.equal(principleVerdict(p, factAt(p, good, { sources: raw }), NOW).state, "bad"); }
    if (s.kind === "file") { raw[dated] = { missing: "無い" }; assert.equal(principleVerdict(p, factAt(p, good, { sources: raw }), NOW).state, "bad"); }
  });
}
t("原則3: 見える範囲が狭い 0 は信じない（古い spec で数えた 0）", () => {
  const p = P.find((x) => x.key === "gold_current")!;
  assert.equal(principleVerdict(p, factAt(p, 0, { scope: { seen: 100, total: 656 } }), NOW).state, "bad");
  assert.equal(principleVerdict(p, factAt(p, 0, { scope: { seen: 656, total: 656 } }), NOW).state, "ok");
});
// 2026-12-28 統括役（#1601 ①）: 原則7 の数の元を「まだ無い」から型の帳面（scripts/lib/pattern-book.ts）に変えた＝事実があれば線で緑と赤（細かい試験は pattern-book.test.ts）
t("原則7: 数の元は型の帳面（12/28 #1601）＝当てた組が1以上で緑・0で赤・止まり（7日に新しく当てた分野 0）は段の止まりにだけ出す", () => {
  const p = P.find((x) => x.key === "doubt_spread")!;
  assert.ok(p.sources.every((s) => s.kind !== "none"));
  assert.equal(principleVerdict(p, factAt(p, 9), NOW).state, "ok");
  assert.equal(principleVerdict(p, factAt(p, 0), NOW).state, "bad");
  const still = principleVerdict(p, factAt(p, 9, { activity: { n: 0, days: 7, ja: "新しく当てた分野" } }), NOW);
  assert.equal(still.state, "ok"); assert.equal(still.stopped, true);
});
t("判定は流れの点検の判定に乗る（judgeFlow で同じ答え）", () => {
  const p = P.find((x) => !x.sameAs && !x.sources.some((s) => s.kind === "none"))!; // 任せた原則（sameAs）は W1 の行が合流すると結果に出ない
  const f = { nowMs: NOW, examThinking: { [p.key]: factAt(p, 0.01) } } as unknown as FlowFacts;
  assert.equal(judgeFlow(f).find((r) => r.id === examThinkingFlowId(p))!.state, "bad");
});

// ⑤ 数の作り方（純）
t("原則1: 判定率＝幅の中・下・上 ／ 全部（線を見る数は今まで通り）・判定できた の内訳に当たり", () => {
  const f = forecastFact([{ forecast_verdict: "in" }, { forecast_verdict: "below" }, { forecast_verdict: "pending" }, { forecast_verdict: null }]);
  assert.equal(f.value, 0.5); assert.equal(f.n, 4); assert.equal(f.sub![0].ja, "判定できた"); assert.equal(f.sub![0].value, 2); assert.equal(f.sub![0].n, 4);
  assert.ok(f.sub![0].note!.includes("当たり 1") && f.sub![0].note!.includes("下に外れ 1"), f.sub![0].note);
});
// 12/24 19時 W2（#1628・統括役「原則1の行は判定できた／細い／待ちを分けて出す」）
t("原則1: 判定できた／細い（最後の突き合わせの n が MIN_N 未満・数が出なかった・W1 の細いの印）／待ち（窓の前・窓の後）に分ける・3つの和は全部", () => {
  const c = (n: number | null, value: number | null, verdict = "pending", at = fresh) => ({ n, value, verdict, at });
  const rows = [
    { forecast_verdict: "in", forecast_checks: [c(9, 0.5, "in")] },
    { forecast_verdict: "above", forecast_checks: [c(9, 0.5, "above", old), c(9, 0.6, "above", new Date(NOW - 10 * 86_400_000).toISOString())] },
    { forecast_verdict: "pending", forecast_checks: [c(3, 0.5)] },
    { forecast_verdict: "pending", forecast_checks: [c(null, null)] },
    { forecast_verdict: null, forecast_gap_note: "細い（n<MIN_N）・窓を過ぎた", forecast_checks: [] }, // W1 の印（#1591）
    { forecast_verdict: "pending", forecast_checks: [] },
    { forecast_verdict: "pending", forecast_checks: null },
    { forecast_verdict: "pending", forecast_checks: [c(FORECAST_THIN_N, 0.4)] },
    { forecast_verdict: "in", forecast_checks: [c(9, 0.5, "in", new Date(NOW - 10 * 86_400_000).toISOString())] },
  ];
  const f = forecastFact(rows, NOW);
  const [judged, thin, wait] = f.sub!;
  assert.deepEqual([judged.value, thin.value, wait.value], [3, 3, 3]);
  assert.equal(judged.value! + thin.value! + wait.value!, rows.length);
  assert.ok(thin.ja.includes(String(FORECAST_THIN_N)) && thin.note!.includes("数が出なかった 1"), JSON.stringify(thin));
  assert.ok(wait.note!.includes("窓の前 2") && wait.note!.includes("窓の後 1"), wait.note);
  assert.equal(f.value, 3 / 9);
  // activity＝直近7日に判定が出た行（突き合わせの at が7日以内で in・below・above）。40時間前の above は入る・10日前だけの行は入らない
  assert.deepEqual(f.activity, { n: 2, days: 7, ja: "判定が出た行" });
  assert.equal(forecastFact(rows).activity, null);
});
t("原則1: 細いの線（FORECAST_THIN_N）は app/lib/metric-map.ts の MIN_N と同じ（違えば細いと pending がずれる）", () => {
  const m = readFileSync(join(__dirname, "..", "..", "..", "app", "lib", "metric-map.ts"), "utf8").match(/export const MIN_N = (\d+)/);
  assert.ok(m, "MIN_N が見つからない"); assert.equal(Number(m![1]), FORECAST_THIN_N);
});
t("原則2: 問題の文と欄の id で数える・会話の id（uuid の頭8字）は数えない", () => {
  const probs = [
    { id: "q1", conv: "abcd1234-0000-0000-0000-000000000000", why: "決め 11111111 で" },
    { id: "q2", decisions: [{ kb: "22222222", move: "返信", polarity: "allow", quote: "x" }] },
    { id: "q3", conv: "33333333-aaaa-bbbb-cccc-dddddddddddd", why: "無し" },
  ];
  const f = decisionProblemFact(["11111111-x", "22222222-y", "33333333-z", "44444444-w"], probs);
  assert.equal(f.value, 0.5); assert.equal(f.n, 4);
  assert.equal(f.sub![0].value, 1);
  assert.ok(!problemIdText(probs[2]).includes("33333333"));
  assert.equal(f.activity, null);
  // 12/24 19時 W2（#1628 PDCA）: activity＝直近7日に足した問題のうち決めを持つ数（段 P）
  const g = decisionProblemFact(["11111111-x"], [{ ...probs[0], addedAt: fresh }, { ...probs[1], addedAt: fresh }, { ...probs[2], addedAt: fresh }, { id: "q4", why: "11111111", addedAt: new Date(NOW - 8 * 86_400_000).toISOString() }], NOW);
  assert.deepEqual(g.activity, { n: 2, days: 7, ja: "決めを持つ問題を足した" });
});
t("原則3: 見張りの記録が無い・退役の行を読めていない＝数の元が無い（0 を信じない）", () => {
  assert.ok(retiredFact(null, null).missing);
  assert.ok(retiredFact({ at: fresh, counts: { problems: 656, holding: 0, retiredKb: 0, retiredRead: 0 } }, null, 656).missing);
  const f = retiredFact({ at: fresh, counts: { problems: 656, holding: 3, retiredKb: 2, retiredRead: 189, autoLinks: 11 } }, { decisions: 1553, linked: { a: 1, b: 2 } }, 656);
  assert.equal(f.value, 3); assert.deepEqual(f.scope, { seen: 656, total: 656 });
  assert.equal(f.sub!.find((x) => x.ja.includes("見える決め"))!.value, 2);
});
t("原則4: 試験で測らないスイッチ（notExam）は分母に入れない・守りは効く2問以上のうち", () => {
  const f = foundationFact({ rows: [{ effN: 3, guardN: 1 }, { effN: 2, guardN: 0 }, { effN: 1 }, { effN: 5, notExam: "#1 cron の物" }] });
  assert.equal(f.n, 3); assert.equal(f.value, 2 / 3); assert.equal(f.sub![1].value, 1); assert.equal(f.sub![1].n, 2);
  assert.ok(foundationFact(null).missing);
});
t("原則5: 直近14晩の回を足して割る・使えた1回あたりの費用", () => {
  const nights: Record<string, { runs: number; usableRatio: number | null; usdAll: number; wastedUsd: number }> = {};
  for (let d = 1; d <= 16; d++) nights[`2026-12-${String(d).padStart(2, "0")}`] = { runs: 10, usableRatio: d <= 2 ? 0 : 0.5, usdAll: 2, wastedUsd: 1 };
  const f = qualityFact({ nights });
  assert.equal(f.n, 140); assert.equal(f.value, 0.5);
  assert.equal(f.sub![0].value, 0.4); // $28 ÷ 70回
  assert.ok(qualityFact({}).missing);
  assert.equal(f.activity, null);
  // 12/24 19時 W2（#1628 PDCA）: activity＝直近3晩（JST で今の3日前の日から）の回の数（段 D）。NOW は JST 12/24＝12/21〜の晩だけ
  const recentNights = { ...nights, "2026-12-21": { runs: 3, usableRatio: 1, usdAll: 1, wastedUsd: 0 }, "2026-12-23": { runs: 2, usableRatio: 1, usdAll: 1, wastedUsd: 0 } };
  assert.deepEqual(qualityFact({ nights: recentNights }, 14, null, NOW).activity, { n: 5, days: 3, ja: "試験の回" });
  assert.equal(qualityFact({ nights }, 14, null, NOW).activity!.n, 0);
  // 12/24 W2（#1625）: 正の額（控えの差の試験の分）があればそれで割り、照らし（回の記録の額）を並べる
  const g = qualityFact({ nights }, 14, { examUsd: 56, days: 14 });
  assert.equal(g.sub![0].value, 0.8); assert.ok(g.sub![0].ja.startsWith("使えた1回あたりの費用（正:"), g.sub![0].ja);
  assert.equal(g.sub![1].value, 0.4); assert.ok(g.sub![1].ja.includes("照らし"));
  assert.ok(f.sub![0].ja.includes("照らし"));
});
t("原則6: exam_labels の付いた行の割合・activity＝直近7日の回の名が付いた行", () => {
  const rows = [{ exam_labels: ["a"] }, { exam_labels: [] }, { exam_labels: null }, { exam_labels: ["b", "c"] }];
  assert.equal(ledgerAttachFact(rows).value, 0.5); assert.equal(ledgerAttachFact(rows).activity, null);
  assert.deepEqual(ledgerAttachFact(rows, new Set(["c", "z"])).activity, { n: 1, days: 7, ja: "回の結果が付いた台帳の行" });
  assert.equal(ledgerAttachFact(rows, new Set()).activity!.n, 0);
});
t("A の段: 自動の段上げと戻し＝上げ＋戻し・人の手は照らし・見張りが dry なら戻さないと添える", () => {
  const f = autoStageFact({ ups: 2, downs: 1, manual: 40, watchMode: "dry" });
  assert.equal(f.value, 3); assert.deepEqual(f.activity, { n: 3, days: 7, ja: "自動の段の変更" });
  assert.ok(f.sub![1].note!.includes("dry"));
  const z = autoStageFact({ ups: 0, downs: 0, manual: 160, watchMode: "dry" });
  const c = EXAM_PDCA_CHECKS.find((x) => x.key === "auto_stage")!;
  const v = principleVerdict(c, { ...z, sources: rawFresh(c) }, NOW);
  assert.equal(v.state, "bad"); assert.equal(v.stopped, true); assert.ok(v.why.includes("止まっている"), v.why);
  assert.equal(principleVerdict(c, { ...f, sources: rawFresh(c) }, NOW).state, "ok");
});
t("A の段: 段上げの判定で断った訳の1行（#1640 ③）＝渡さない時は今まで通り3行・記録が無い／読めない／一番新しい晩の数と上位の訳", () => {
  assert.equal(autoStageFact({ ups: 0, downs: 0, manual: 1, watchMode: "dry" }).sub!.length, 3);
  const none = autoStageFact({ ups: 0, downs: 0, manual: 1, watchMode: "dry", refusals: [] }).sub![3];
  assert.equal(none.value, null); assert.ok(none.note!.includes("記録がまだ無い"), none.note);
  assert.equal(autoStageFact({ ups: 0, downs: 0, manual: 1, watchMode: "dry", refusals: null }).sub![3].note, "読めない");
  const rows = [{ day: "2026-12-23", value: 6, n: 7, detail: { top: "束の組だけ 3・効いた問題0 2" } }, { day: "2026-12-24", value: 4, n: 5, detail: { top: "効いた問題0 4" } }];
  const r = autoStageFact({ ups: 0, downs: 0, manual: 1, watchMode: "dry", refusals: rows }).sub![3];
  assert.equal(r.value, 4); assert.equal(r.n, 5); assert.equal(r.note, "効いた問題0 4"); assert.ok(r.ja.includes("2026-12-24"), r.ja);
  // 段が止まったかの数（activity）は今まで通り 上げ＋戻し（断った数は数えない）
  assert.equal(autoStageFact({ ups: 0, downs: 0, manual: 1, watchMode: "dry", refusals: rows }).activity!.n, 0);
});
t("A の段: 外れから作った問題＝直近7日に足した問題のうち 本物の外れの表 か 考えの印", () => {
  const ps = [
    { id: "a", source: "本物の外れの表（12/23）", addedAt: fresh },
    { id: "b", thoughtIds: ["t1"], addedAt: fresh },
    { id: "c", source: "本物の外れの表", thoughtIds: ["t2"], addedAt: fresh },
    { id: "d", source: "手で", addedAt: fresh },
    { id: "e", source: "本物の外れの表", addedAt: new Date(NOW - 8 * 86_400_000).toISOString() },
    { id: "f", source: "本物の外れの表" },
  ];
  const f = missesToProblemsFact(ps, NOW);
  assert.equal(f.value, 3); assert.equal(f.n, 4); assert.equal(f.sub![0].value, 2); assert.equal(f.sub![1].value, 2);
  assert.deepEqual(f.activity, { n: 3, days: 7, ja: "外れから作った問題" });
});
t("数の元の止まり: none＝まだ無い・night の番号 0 でない＝落ちた・file の時刻が無い", () => {
  assert.ok(sourceStale({ kind: "none", plan: "x" }, {}, NOW));
  assert.ok(sourceStale({ kind: "night", writer: "scripts/a.ts", staleHours: 36 }, { night: "2026-12-23", code: 2, at: fresh }, NOW)!.includes("落ちた"));
  assert.ok(sourceStale({ kind: "file", name: "a.json", writer: "scripts/a.ts", staleHours: 36 }, {}, NOW)!.includes("時刻"));
  assert.equal(sourceStale({ kind: "db", table: "t" }, {}, NOW), null);
});
// 12/25 W2（#1688 の見張り）: 晩の出力が無い・古い時、書き手が 鎖に無い／後から足した（次の晩が初回）／鎖が途中で止まった／今の晩の途中／晩の鎖が流れていない を文で分ける（赤と緑は変えない）
t("書き手の鎖の読みの文（分かれ道6つ・読めない時は空）", () => {
  const base: ChainRaw = { inChain: true, ranLast: false, laterRan: false, finalRan: false, lastNight: "2026-12-24", current: false, behind: false };
  assert.equal(chainNoteOf("scripts/a.ts", null), "");
  assert.ok(chainNoteOf("scripts/a.ts", { ...base, inChain: false }).includes("入っていない"));
  assert.ok(chainNoteOf("scripts/a.ts", { ...base, behind: true, laterRan: true }).includes("晩の鎖が流れていない"));
  assert.ok(chainNoteOf("scripts/a.ts", { ...base, ranLast: true }).includes("流れたのに新しくしていない"));
  assert.ok(chainNoteOf("scripts/a.ts", { ...base, laterRan: true }).includes("次の晩が初回"));
  assert.ok(chainNoteOf("scripts/a.ts", { ...base, current: true }).includes("途中＝まだ a.ts"));
  assert.ok(chainNoteOf("scripts/a.ts", { ...base, current: true, finalRan: true }).includes("届かなかった"));
  assert.ok(chainNoteOf("scripts/a.ts", base).includes("12-24 の鎖は a.ts まで届かなかった"));
  // 止まりの文に付く: night は出力が無い時・file は無い／古い時だけ（新しい file・鎖の読みが無い時は今までの文）
  const nightSpec = { kind: "night" as const, writer: "scripts/a.ts", staleHours: 36 };
  const fileSpec = { kind: "file" as const, name: "a.json", writer: "scripts/a.ts", staleHours: 36 };
  assert.ok(sourceStale(nightSpec, { night: null, chain: { ...base, laterRan: true } }, NOW)!.includes("次の晩が初回"));
  assert.ok(sourceStale(nightSpec, { night: null }, NOW)!.includes("入っていない・まだ流れていない"));
  assert.ok(sourceStale(fileSpec, { at: old, chain: { ...base, laterRan: true } }, NOW)!.includes("時間前（線 36時間）（書き手 a.ts は今の鎖"));
  assert.ok(sourceStale(fileSpec, { missing: "a.json が無い", chain: { ...base, inChain: false } }, NOW)!.startsWith("a.json が無い（書き手 a.ts は今の晩の費用0の仕事に入っていない）"));
  assert.equal(sourceStale(fileSpec, { at: fresh, chain: { ...base, laterRan: true } }, NOW), null);
  assert.equal(sourceStale(nightSpec, { night: "2026-12-23", code: 0, at: fresh, chain: { ...base, inChain: false } }, NOW), null);
});
t("書き手の鎖の読み（係と同じ名・2回目は -2・最後の晩・もう流れているはずの晩）", () => {
  const dir = mkdtempSync(join(tmpdir(), "exam-chain-"));
  try {
    const root = join(dir, "night-out");
    const steps = [{ args: ["scripts/a.ts"] }, { args: ["scripts/b.ts", "--x"] }, { args: ["scripts/c.ts"] }, { args: ["scripts/a.ts", "--again"] }];
    const day = (d: string, names: string[]) => { mkdirSync(join(root, d), { recursive: true }); for (const n of names) writeFileSync(join(root, d, `${n}.txt`), "# 終わりの番号: 0・1秒・2026-12-24T13:05:00.000Z\n"); };
    const T1 = Date.parse("2026-12-25T04:00:00Z"); // JST 12/25 13:00＝最後の晩は 12/24 のはず
    const T2 = Date.parse("2026-12-24T14:00:00Z"); // JST 12/24 23:00＝12/24 の晩の途中
    const T3 = Date.parse("2026-12-26T04:00:00Z"); // JST 12/26 13:00＝12/25 の晩が流れているはず
    day("2026-12-23", ["a", "b", "c", "a-2"]);
    day("2026-12-24", ["a", "c", "a-2"]); // b だけ無い＝その晩の鎖にまだ無かった
    const b = writerChainOf("scripts/b.ts", root, { nowMs: T1, steps })!;
    assert.deepEqual(b, { inChain: true, ranLast: false, laterRan: true, finalRan: true, lastNight: "2026-12-24", current: false, behind: false });
    assert.ok(chainNoteOf("scripts/b.ts", b).includes("次の晩が初回"));
    assert.equal(writerChainOf("scripts/z.ts", root, { nowMs: T1, steps })!.inChain, false);
    assert.equal(writerChainOf("scripts/b.ts", root, { nowMs: T3, steps })!.behind, true);
    // 鎖が a の後で切れた晩: 昼に見れば 届かなかった・その晩の途中に見れば 途中（最後の台本は a-2＝a.txt があっても終わっていない）
    rmSync(join(root, "2026-12-24"), { recursive: true, force: true });
    day("2026-12-24", ["a"]);
    assert.ok(chainNoteOf("scripts/c.ts", writerChainOf("scripts/c.ts", root, { nowMs: T1, steps })).includes("届かなかった"));
    const mid = writerChainOf("scripts/c.ts", root, { nowMs: T2, steps })!;
    assert.equal(mid.current, true); assert.equal(mid.finalRan, false);
    assert.ok(chainNoteOf("scripts/c.ts", mid).includes("途中"));
    // sourceRawOf: night の出力が無い時・file が古い時だけ chain を付ける（新しい file には付けない）
    const cache = dir;
    const rn = sourceRawOf({ kind: "night", writer: "scripts/b.ts", staleHours: 36 }, cache, root, { nowMs: T1, steps });
    assert.equal(rn.night, null); assert.equal(rn.chain!.inChain, true);
    assert.equal(sourceRawOf({ kind: "night", writer: "scripts/a.ts", staleHours: 36 }, cache, root, { nowMs: T1, steps }).chain, undefined);
    assert.ok(sourceRawOf({ kind: "file", name: "none.json", writer: "scripts/c.ts", staleHours: 36 }, cache, root, { nowMs: T1, steps }).chain);
    writeFileSync(join(cache, "fresh.json"), JSON.stringify({ at: new Date(T1 - 3_600_000).toISOString() }));
    assert.equal(sourceRawOf({ kind: "file", name: "fresh.json", writer: "scripts/c.ts", staleHours: 36 }, cache, root, { nowMs: T1, steps }).chain, undefined);
    // 鎖の名が読めない（steps が壊れている）時は null＝今までの文
    assert.equal(writerChainOf("scripts/b.ts", root, { nowMs: T1, steps: [{ args: null as unknown as string[] }] }), null);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// ⑥ 事実を集める所（check-improve-flow の examThinkingFacts）が7つ全部の鍵を返す・晩の出力の先頭と JSON の時刻を読む
t("晩の出力の先頭（終わりの番号と時刻）", () => {
  assert.deepEqual(nightOutHeadOf("# 名\n# 引数: scripts/a.ts\n# 終わりの番号: 0・7秒・2026-12-23T13:31:45.355Z\n本文"), { code: 0, at: "2026-12-23T13:31:45.355Z" });
  assert.deepEqual(nightOutHeadOf("# 終わりの番号: 1・3秒・2026-12-23T13:00:00.000Z"), { code: 1, at: "2026-12-23T13:00:00.000Z" });
  assert.deepEqual(nightOutHeadOf("無い"), { code: null, at: null });
});
const run = async () => {
  const dir = mkdtempSync(join(tmpdir(), "exam-thinking-"));
  try {
    const cache = join(dir, "cache"), root = join(dir, "root");
    mkdirSync(join(cache, "night-out", "2026-12-23"), { recursive: true }); mkdirSync(join(root, "scripts", "brain-exam"), { recursive: true });
    writeFileSync(join(cache, "exam-foundation.json"), JSON.stringify({ at: fresh, rows: [{ effN: 2, guardN: 1 }, { effN: 0 }] }));
    writeFileSync(join(cache, "exam-quality.json"), JSON.stringify({ at: fresh, nights: { "2026-12-23": { runs: 4, usableRatio: 0.75, usdAll: 1.2, wastedUsd: 0.3 } } }));
    writeFileSync(join(cache, "problem-decisions-retired.json"), JSON.stringify({ at: fresh, counts: { problems: 2, holding: 0, retiredKb: 0, retiredRead: 5, autoLinks: 0 } }));
    writeFileSync(join(cache, "decision-exam-align.json"), JSON.stringify({ at: fresh, decisions: 10, linked: { a: [] } }));
    writeFileSync(join(cache, "night-out", "2026-12-23", "exam-rag.txt"), `# 目録\n# 引数: scripts/exam-rag.ts --index\n# 終わりの番号: 0・60秒・${fresh}\n`);
    writeFileSync(join(root, "scripts", "brain-exam", "spec.json"), JSON.stringify([{ id: "q1", why: "aaaaaaaa", decisions: [{ kb: "aaaaaaaa" }], source: "本物の外れの表", addedAt: fresh }, { id: "q2" }]));
    writeFileSync(join(cache, "night-out", "2026-12-23", "audit-night-results.txt"), `# 前の晩の結果の読み\n# 引数: scripts/audit-night-results.ts --hours=24\n# 終わりの番号: 0・20秒・${fresh}\n`);
    // 軽い読みの3本（見込み・直近30日の決め・スイッチの行）は作り物の DB の口で返す
    const rows: Record<string, unknown[]> = {
      "work_items|forecast": [{ forecast_verdict: "in", forecast_checks: [{ n: 9, value: 0.5, verdict: "in", at: fresh }] }, { forecast_verdict: "pending", forecast_checks: [{ n: 2, value: 0.1, verdict: "pending", at: fresh }] }],
      system_design_thinking: [{ id: "aaaaaaaa-1" }, { id: "bbbbbbbb-2" }],
      "work_items|ledger": [{ exam_labels: ["x"] }, { exam_labels: null }],
      // 12/24 W2（#1625）: 原則5の正の額＝毎時の控えの日の差（12/22→12/23 の試験の分 $0.38）
      // 12/24 19時 W2（#1628 PDCA）: A の段と原則6 の activity の読み
      exam_runs: [{ label: "x" }, { label: "y" }],
      "quality_daily|auto_stage_on:%": [{ day: "2026-12-23", metric: "auto_stage_on:SW_A" }],
      "quality_daily|watch:rollout": [{ day: "2026-12-24", detail: { mode: "dry", down: 3 } }],
      ops_anomalies: [],
      // 2026-12-26 統括役（#1882）: 試験と第2の竹内の輪（考え・考えと問題・試験の印の予想）
      takeuchi_thoughts: [
        { id: "ax:a", scenes: ["s"], hit_n: 4, miss_n: 1, outside_n: 0, last_scored_at: fresh },
        { id: "ax:b", scenes: null, hit_n: 0, miss_n: 0, outside_n: 0, last_scored_at: null },
        { id: "em:w", scenes: ["work"], hit_n: 9, miss_n: 0, outside_n: 0, last_scored_at: fresh },
        { id: "ax:r", scenes: ["s"], retired_by: "ax:a", last_scored_at: fresh },
      ],
      takeuchi_thought_problems: [{ thought_id: "ax:a", status: "in_exam", retired_at: null }, { thought_id: "ax:b", status: "seed", retired_at: null }, { thought_id: "ax:b", status: "in_exam", retired_at: fresh }],
      takeuchi_predictions: [{ predicted_by: "exam:night-1226", predicted_at: fresh, verdict: "外れ", miss_layer: "axis", miss_thought_id: "ax:a" }, { predicted_by: "second-takeuchi", predicted_at: fresh, verdict: "当たり" }],
      rollout_overrides: [{ set_by: "統括役" }, { set_by: "auto-stage-on" }, { set_by: "統括役（W2）" }],
      "quality_daily|budget:month_sums": [
        { day: "2026-12-22", detail: { key: "k", claudeUsd: 149.58, openaiUsd: 47.36, deepseekUsd: 73.93, prod: { claudeUsd: 145.85, openaiUsd: 23.81, deepseekUsd: 29.97 }, at: Date.parse("2026-12-22T14:00:00Z") } },
        { day: "2026-12-23", detail: { key: "k", claudeUsd: 161.45, openaiUsd: 50.62, deepseekUsd: 76.79, prod: { claudeUsd: 157.72, openaiUsd: 27.06, deepseekUsd: 32.46 }, at: Date.parse("2026-12-23T14:00:00Z") } },
      ],
    };
    const fake = {
      from(table: string) {
        let key = table;
        const q: Record<string, unknown> = {
          select(cols: string) { if (table === "work_items") key = cols.includes("forecast") ? "work_items|forecast" : "work_items|ledger"; return q; },
          eq(col: string, v: string) { if (table === "quality_daily" && col === "metric") key = `quality_daily|${v}`; return q; },
          like(col: string, v: string) { if (table === "quality_daily" && col === "metric") key = `quality_daily|${v}`; return q; },
          not() { return q; }, or() { return q; }, gte() { return q; }, order() { return q; }, in() { return q; }, neq() { return q; },
          range(a: number) { return Promise.resolve({ data: a === 0 ? rows[key] ?? [] : [], error: null }); },
          limit() { return Promise.resolve({ data: rows[key] ?? [], error: null }); },
        };
        return q;
      },
    };
    const f = await examThinkingFacts(fake as never, NOW, { cache, root });
    for (const p of P) assert.ok(p.key in f, `事実の鍵が無い: ${p.key}`);
    assert.equal(f.purpose_production!.value, 0.5);
    assert.equal(f.problems_from_decisions!.value, 0.5);
    assert.equal(f.gold_current!.value, 0); assert.deepEqual(f.gold_current!.scope, { seen: 2, total: 2 });
    assert.equal(f.boundary_deep!.value, 0.5);
    assert.equal(f.usable_only!.value, 0.75);
    assert.ok(f.usable_only!.sub![0].ja.startsWith("使えた1回あたりの費用（正:"), f.usable_only!.sub![0].ja);
    assert.equal(f.usable_only!.sub![0].value, 0.13); // 試験の分 $0.38 ÷ 使えた3回
    assert.equal(f.connect_all!.value, 0.5);
    // 12/24 19時 W2（#1628 PDCA）: 原則1 の分け・activity・A の段の2つ
    assert.deepEqual(f.purpose_production!.sub!.map((x) => x.value), [1, 1, 0]);
    assert.equal(f.purpose_production!.activity!.n, 1);
    assert.equal(f.connect_all!.activity!.n, 1);
    assert.equal(f.problems_from_decisions!.activity!.n, 1);
    assert.equal(f.usable_only!.activity!.n, 4);
    assert.equal(f.auto_stage!.value, 1); assert.equal(f.auto_stage!.sub![2].value, 2); assert.ok(f.auto_stage!.sub![1].note!.includes("dry"));
    assert.equal(f.auto_stage!.sources![0].code, 0);
    assert.equal(f.misses_to_problems!.value, 1);
    // 2026-12-26 統括役（#1882）: 試験と第2の竹内の輪（仕事の進め方の考え・退役した考え・退役した結び・試験の印の無い予想は数えない）
    assert.equal(f.st2_thoughts_scored!.value, 1); assert.equal(f.st2_thoughts_scored!.n, 2);
    assert.deepEqual(f.st2_thoughts_scored!.sub!.map((x) => x.value), [1, 1, 1]);
    assert.equal(f.st2_misses_back!.value, 1); assert.deepEqual(f.st2_misses_back!.sub!.map((x) => x.value), [1, 1, 1]);
    for (const c of EXAM_PDCA_CHECKS) assert.ok(c.key in f, `事実の鍵が無い: ${c.key}`);
    assert.equal(principleVerdict(EXAM_PDCA_CHECKS.find((c) => c.key === "auto_stage")!, f.auto_stage, NOW).state, "ok");
    // 数の元の読み（正本の sources の順）: 近さの選びの記録が無い（原則4 の2つ目）＝その原則は赤・ほかの file と night は時刻が入る
    const p4 = P.find((x) => x.key === "boundary_deep")!;
    assert.ok(f.boundary_deep!.sources![1].missing);
    assert.equal(principleVerdict(p4, f.boundary_deep, NOW).state, "bad");
    const p2 = P.find((x) => x.key === "problems_from_decisions")!;
    assert.equal(f.problems_from_decisions!.sources![2].code, 0);
    assert.equal(principleVerdict(p2, f.problems_from_decisions, NOW).state, "ok", principleVerdict(p2, f.problems_from_decisions, NOW).why);
    // 大きい JSON は中身を読まず時刻だけ
    writeFileSync(join(cache, "big.json"), JSON.stringify({ at: "x", pad: "y".repeat(2_100_000) }));
    const big = readCacheJson(cache, "big.json"); assert.equal(big.json, null); assert.ok(big.at && big.at !== "x");
    assert.equal(sourceRawOf({ kind: "night", writer: "scripts/no-such.ts", staleHours: 36 }, cache).night, null);
  } finally { rmSync(dir, { recursive: true, force: true }); }
  ok++;
};
// ⑧ PDCA の4段（12/24 19時 W2 #1628・竹内さんの決め KB d746ec63・統括役の割り当て）: 順・段の行・止まった段だけ赤・同じ数を2回赤にしない・W1 の行に任せる口
const ID = (k: string) => { const p = P.find((x) => x.key === k); return p ? examThinkingFlowId(p) : examPdcaCheckFlowId(EXAM_PDCA_CHECKS.find((c) => c.key === k)!); };
t("正本の自己点検は PDCA の段と A の段の点検も見て空", () => assert.deepEqual(canonProblems(P, nightScripts), []));
// 2026-12-26 統括役（竹内さんの決め KB 70417c22・#1882）: 試験と第2の竹内の輪のつなぎ目（C 採点・A 戻す）
t("試験と第2の竹内の輪: 採点 0・戻す 0 は線（7日に1回）の下で赤・止まった・7日より前は数えない・当てすぎがあれば確かにしない・赤は #1882 に結ぶ", () => {
  const sc = EXAM_PDCA_CHECKS.find((c) => c.key === "st2_thoughts_scored")!, mb = EXAM_PDCA_CHECKS.find((c) => c.key === "st2_misses_back")!;
  const z = st2ThoughtsScoredFact([{ id: "ax:a", hit_n: 0, miss_n: 0, outside_n: 0, last_scored_at: null }], new Set(["ax:a"]), NOW);
  const v = principleVerdict(sc, { ...z, sources: rawFresh(sc) }, NOW);
  assert.equal(v.state, "bad"); assert.equal(v.stopped, true); assert.ok(v.why.includes("問題に結んだ考え 1/1"), v.why);
  const old8 = new Date(NOW - 8 * 24 * 3_600_000).toISOString();
  const o8 = st2ThoughtsScoredFact([{ id: "ax:a", hit_n: 3, miss_n: 0, last_scored_at: old8 }], new Set(), NOW);
  assert.equal(o8.value, 0); assert.equal(o8.sub![1].value, 1); // 8日前の採点は7日に数えない（採点が1回でも入った物には数える）
  assert.equal(st2ThoughtsScoredFact([{ id: "ax:a", hit_n: 5, miss_n: 0, outside_n: 1, last_scored_at: fresh }], new Set(), NOW).sub![2].value, 0); // 当てすぎが1回でもあれば確かにしない
  assert.equal(st2ThoughtsScoredFact([{ id: "ax:a", hit_n: 5, miss_n: 1, outside_n: 0, last_scored_at: fresh }], new Set(), NOW).sub![2].value, 1);
  const ok1 = principleVerdict(sc, { ...st2ThoughtsScoredFact([{ id: "ax:a", hit_n: 1, miss_n: 0, last_scored_at: fresh }], new Set(), NOW), sources: rawFresh(sc) }, NOW);
  assert.equal(ok1.state, "ok", ok1.why);
  const mz = st2MissesBackFact([{ predicted_by: "second-takeuchi", predicted_at: fresh }, { predicted_by: "exam:x", predicted_at: old8 }], NOW);
  assert.equal(mz.value, 0); assert.equal(principleVerdict(mb, { ...mz, sources: rawFresh(mb) }, NOW).state, "bad");
  const m1 = st2MissesBackFact([{ predicted_by: "exam:x", predicted_at: fresh, verdict: "当たり" }], NOW);
  assert.equal(principleVerdict(mb, { ...m1, sources: rawFresh(mb) }, NOW).state, "ok");
  const rows = examThinkingFlowRows();
  assert.equal(rows.find((r) => r.id === examPdcaCheckFlowId(sc))!.ledgerItem, 1882);
  assert.equal(rows.find((r) => r.id === examPdcaCheckFlowId(mb))!.ledgerItem, 1882);
  assert.equal(rows.find((r) => r.id === examPdcaCheckFlowId(EXAM_PDCA_CHECKS[0]))!.ledgerItem, undefined); // 前からの点検は今まで通り
});
t("統括役の割り当て: P＝原則2（と私の判断の 3・4）／D＝原則5＋夜の DB の読み／C＝原則1・6／A＝自動の段上げと戻し・原則7・外れから作った問題", () => {
  assert.deepEqual(PDCA_STAGES.map((s) => s.stage), ["P", "D", "C", "A"]);
  const items = Object.fromEntries(PDCA_STAGES.map((s) => [s.stage, [...s.items, ...s.external]]));
  assert.deepEqual(items, {
    P: ["problems_from_decisions", "gold_current", "boundary_deep"], D: ["usable_only", "night_db_reads"],
    C: ["purpose_production", "connect_all", "st2_thoughts_scored"], A: ["auto_stage", "doubt_spread", "misses_to_problems", "st2_misses_back"],
  });
});
t("行は PDCA の順（段の行→その段の点検の行）で、流れの点検の正本にも同じ順で入る（朝の1枚はこの順）", () => {
  const want = [
    examPdcaStageFlowId("P"), ID("problems_from_decisions"), ID("gold_current"), ID("boundary_deep"),
    examPdcaStageFlowId("D"), ID("usable_only"),
    examPdcaStageFlowId("C"), ID("purpose_production"), ID("connect_all"), ID("st2_thoughts_scored"),
    examPdcaStageFlowId("A"), ID("auto_stage"), ID("doubt_spread"), ID("misses_to_problems"), ID("st2_misses_back"),
  ];
  assert.deepEqual(examThinkingFlowRows().map((r) => r.id), want);
  const idx = want.map((id) => IMPROVE_FLOW_BOTTLENECKS.findIndex((r) => r.id === id));
  assert.ok(idx.every((x, i) => x >= 0 && (i === 0 || x === idx[i - 1] + 1)), JSON.stringify(idx));
  // 正本の外の行（D の夜の DB の読み）は流れの点検に実在する
  for (const s of PDCA_STAGES) for (const e of s.external) assert.equal(IMPROVE_FLOW_BOTTLENECKS.filter((r) => r.id === e).length, 1, e);
  const lines = flowMorningLines(judgeFlow({ nowMs: NOW } as unknown as FlowFacts));
  const at = (id: string) => lines.findIndex((l) => l.includes(`｜${IMPROVE_FLOW_BOTTLENECKS.find((r) => r.id === id)!.label}｜`));
  assert.ok(at(examPdcaStageFlowId("P")) < at(examPdcaStageFlowId("D")) && at(examPdcaStageFlowId("D")) < at(examPdcaStageFlowId("C")) && at(examPdcaStageFlowId("C")) < at(examPdcaStageFlowId("A")));
});
t("段の行・A の段の点検の行の名に数を入れない（台帳の題が毎回同じ）・段の行の KB は PDCA の決め", () => {
  for (const r of examThinkingFlowRows()) assert.ok(!/\d\s*(?:%|件|\/)/.test(r.label), r.label);
  for (const s of PDCA_STAGES) { const r = examThinkingFlowRows().find((x) => x.id === examPdcaStageFlowId(s.stage))!; assert.ok(r.kb!.includes("d746ec63")); assert.ok(r.members!.length >= 1); assert.ok(r.label.includes(s.short)); }
  assert.equal(flowShortName("試験の PDCA A 自動の段上げと戻し（試験で…）"), "自動の段上げと戻し");
  assert.equal(flowShortName("試験の考え方 ② 問題は決めと第2の竹内から（試す決めの印を持つ）"), "② 問題は決めと第2の竹内から");
});
// 段の行の判定（純）
const R = (id: string, state: "ok" | "bad" | "unknown", stopped?: boolean) => ({ id, label: `試験の考え方 ① ${id}（x）`, state, ...(stopped != null ? { stopped } : {}) });
const SP = PDCA_STAGES[0];
t("段の判定: 1つでも動けば緑（線を切った赤でも動いていれば緑＝同じ数を2回赤にしない）", () => {
  assert.equal(pdcaStageVerdict(SP, ["a", "b"], [R("a", "bad", false), R("b", "bad", true)]).state, "ok");
  assert.equal(pdcaStageVerdict(SP, ["a"], [R("a", "bad")]).state, "ok");
});
t("段の判定: 全部止まった時だけ赤・？が残れば？・行が無い id は？・点検が無い段は？", () => {
  const bad = pdcaStageVerdict(SP, ["a", "b"], [R("a", "ok", true), R("b", "bad", true)]);
  assert.equal(bad.state, "bad"); assert.ok(bad.why.includes("全部止まっている") && bad.why.includes("止まった"), bad.why);
  assert.equal(pdcaStageVerdict(SP, ["a", "b"], [R("a", "unknown"), R("b", "bad", true)]).state, "unknown");
  const none = pdcaStageVerdict(SP, ["a", "w1_row"], [R("a", "bad", true), undefined]);
  assert.equal(none.state, "unknown"); assert.ok(none.why.includes("w1_row 行が無い"), none.why);
  assert.equal(pdcaStageVerdict(SP, [], []).state, "unknown");
});
// 流れの点検に乗せて（judgeFlow の2回目）: 段 P の点検が全部止まると段 P だけ赤・点検の行の赤緑は変わらない
const freshAll = (): ExamThinkingFacts => {
  const out: ExamThinkingFacts = {};
  for (const p of [...P, ...EXAM_PDCA_CHECKS]) {
    const v = p.check.dir === "up" ? (p.check.unit === "%" ? Math.min(1, p.check.line + 0.1) : p.check.line + 1) : p.check.line;
    out[p.key] = factAt(p, v, { activity: { n: 3, days: 7, ja: "x" } });
  }
  return out;
};
const judgeWith = (et: ExamThinkingFacts) => judgeFlow({ nowMs: NOW, examThinking: et, nightDbReads: { night: "2026-12-23", maxHourN: 100, maxHour: "2026-12-23T23", total: 500, line: 22_000 } } as unknown as FlowFacts);
const stOf = (rs: ReturnType<typeof judgeFlow>, id: string) => rs.find((r) => r.id === id)!;
t("流れの点検: 事実がそろえば段の行は4つとも緑（12/28 から A の型の帳面も動く・#1601）", () => {
  const rs = judgeWith(freshAll());
  for (const s of PDCA_STAGES) assert.equal(stOf(rs, examPdcaStageFlowId(s.stage)).state, "ok", stOf(rs, examPdcaStageFlowId(s.stage)).why);
  assert.notEqual(stOf(rs, ID("doubt_spread")).stopped, true);
});
t("流れの点検: 段 P の点検が全部止まる（直近の出力0・数の元が古い）と段 P だけ赤・直近の出力0の点検の行は線の中なら緑のまま", () => {
  const et = freshAll();
  const p2 = P.find((x) => x.key === "problems_from_decisions")!, p3 = P.find((x) => x.key === "gold_current")!, p4 = P.find((x) => x.key === "boundary_deep")!;
  et.problems_from_decisions = { ...et.problems_from_decisions!, activity: { n: 0, days: 7, ja: "決めを持つ問題を足した" } };
  et.gold_current = { ...et.gold_current!, sources: p3.sources.map(() => ({ at: old })) };
  et.boundary_deep = { ...et.boundary_deep!, sources: p4.sources.map(() => ({ at: old })) };
  const rs = judgeWith(et);
  assert.equal(stOf(rs, examPdcaStageFlowId("P")).state, "bad", stOf(rs, examPdcaStageFlowId("P")).why);
  for (const s of ["D", "C", "A"] as const) assert.equal(stOf(rs, examPdcaStageFlowId(s)).state, "ok");
  const r2 = stOf(rs, examThinkingFlowId(p2));
  assert.equal(r2.state, "ok"); assert.equal(r2.stopped, true); assert.ok(r2.why.includes("直近7日の決めを持つ問題を足した 0（止まっている）"), r2.why);
});
t("流れの点検: D は夜の DB の読みの行（正本の外）も見る＝原則5 が止まっても夜の読みが動けば緑・両方止まれば赤", () => {
  const et = freshAll();
  et.usable_only = { ...et.usable_only!, activity: { n: 0, days: 3, ja: "試験の回" } };
  assert.equal(stOf(judgeWith(et), examPdcaStageFlowId("D")).state, "ok");
  const rs = judgeFlow({ nowMs: NOW, examThinking: et, nightDbReads: null } as unknown as FlowFacts);
  assert.equal(stOf(rs, examPdcaStageFlowId("D")).state, "unknown"); // 夜の読みの数がまだ無い＝？（赤にしない）
});
t("W1 の行に任せる（統括役「行の名前と数の元は W1 の物にそろえて」）: 原則1 の sameAs は forecast_judgeable・その行が正本にあれば原則1 の行は結果に出ず、段 C はその行で見て原則1 の3つの数を添える・無ければ原則1 が自分で判定（合流の順に強い）", () => {
  assert.equal(P[0].sameAs, "forecast_judgeable");
  const rows = examThinkingFlowRows();
  assert.equal(rows.find((r) => r.id === examThinkingFlowId(P[0]))!.deferTo, "forecast_judgeable");
  const c = rows.find((r) => r.id === examPdcaStageFlowId("C"))!;
  assert.deepEqual(c.members, ["forecast_judgeable", ID("connect_all"), ID("st2_thoughts_scored")]);
  const w1: FlowRow = { id: "forecast_judgeable", label: "C 確かめ: 見込みの突き合わせが判定できている（窓を過ぎた pending が半分以下）", must: "", owner: "統括役", next: "", judge: () => ({ state: "bad", why: "pending 162/174" }) };
  const et = freshAll();
  et.connect_all = { ...et.connect_all!, activity: { n: 0, days: 7, ja: "x" } };
  et.purpose_production = { ...forecastFact([{ forecast_verdict: "in" }, { forecast_verdict: null, forecast_gap_note: "細い（n<MIN_N）・14日を過ぎた", forecast_checks: [{ n: 9, value: 0.5 }] }, { forecast_verdict: "pending" }], NOW), sources: rawFresh(P[0]) };
  // W1 の行がある（合流の後）: 原則1 の行は出ない・段 C は W1 の行（赤でも動いている＝緑）・原則1 の数を添える
  const rsW = judgeFlow({ nowMs: NOW, examThinking: et } as unknown as FlowFacts, [w1, ...rows]);
  assert.ok(!rsW.some((r) => r.id === examThinkingFlowId(P[0])));
  const cW = stOf(rsW, examPdcaStageFlowId("C"));
  assert.equal(cW.state, "ok", cW.why);
  assert.ok(cW.why.includes("C 確かめ: 見込みの突き合わせが判定できている 動く・赤"), cW.why);
  assert.ok(cW.why.includes("① は forecast_judgeable の行で判定") && cW.why.includes("判定できた 1/3") && cW.why.includes("細い（n が 5 未満） 1/3") && cW.why.includes("待ち 1/3"), cW.why);
  // W1 の行が無い（合流の前）: 原則1 の行が自分で判定し、段 C はそれを見る
  const rs0 = judgeFlow({ nowMs: NOW, examThinking: et } as unknown as FlowFacts, rows);
  assert.ok(rs0.some((r) => r.id === examThinkingFlowId(P[0])));
  const c0 = stOf(rs0, examPdcaStageFlowId("C"));
  assert.ok(c0.why.includes("① 目的は本番") && !c0.why.includes("の行で判定"), c0.why);
  assert.ok(canonProblems(P.map((p) => (p.key === "purpose_production" ? { ...p, sameAs: examThinkingFlowId(p) } : p)), nightScripts).some((x) => x.includes("sameAs")));
});
t("細いの見分けは W1 の印（verdict が NULL で注の頭が「細い（n<MIN_N）」）にそろえる・最後の n が足りても印があれば細い", () => {
  const f = forecastFact([{ forecast_verdict: null, forecast_gap_note: "細い（n<MIN_N）・窓を過ぎた", forecast_checks: [{ n: 7, value: 0.4 }] }, { forecast_verdict: "pending", forecast_gap_note: "細い（n<MIN_N）", forecast_checks: [{ n: 7, value: 0.4 }] }]);
  assert.deepEqual(f.sub!.map((x) => x.value), [0, 1, 1]); // 2本目は pending のまま（印は verdict NULL の時だけ）＝窓の後の待ち
});
t("壊れた PDCA: 段の順が違う・同じ点検が2つの段・どの段にも無い・正本に無い鍵・点検が無い段", () => {
  const S = PDCA_STAGES;
  assert.ok(canonProblems(P, nightScripts, { stages: [S[1], S[0], S[2], S[3]] }).some((x) => x.includes("P・D・C・A の順")));
  assert.ok(canonProblems(P, nightScripts, { stages: [S[0], { ...S[1], items: ["usable_only", "gold_current"] }, S[2], S[3]] }).some((x) => x.includes("gold_current: PDCA の段にちょうど1回（今 2回）")));
  assert.ok(canonProblems(P, nightScripts, { stages: [S[0], S[1], { ...S[2], items: ["purpose_production"] }, S[3]] }).some((x) => x.includes("connect_all: PDCA の段にちょうど1回（今 0回）")));
  assert.ok(canonProblems(P, nightScripts, { stages: [S[0], S[1], S[2], { ...S[3], items: [...S[3].items, "no_such" as never] }] }).some((x) => x.includes("no_such")));
  assert.ok(canonProblems(P, nightScripts, { stages: [S[0], S[1], S[2], { ...S[3], items: [], external: [] }] }).some((x) => x.includes("段 A: 点検が無い")));
  assert.ok(canonProblems(P, nightScripts, { checks: [{ ...EXAM_PDCA_CHECKS[0], sources: [{ kind: "night", writer: "scripts/no-such.ts", staleHours: 36 }] }, EXAM_PDCA_CHECKS[1]] }).some((x) => x.includes("scripts/no-such.ts")));
});

// ⑦ 集めた事実を流れの点検へ渡している（集めないと毎回？のまま）
t("点検の台本が試験の考え方の事実を集めて渡している", () => {
  const src = readFileSync(join(__dirname, "..", "..", "check-improve-flow.ts"), "utf8");
  assert.ok(src.includes("examThinkingFacts(sb, nowMs).catch(() => null)"));
  assert.ok(/\n\s*examThinking,\r?\n/.test(src));
});

run().then(() => { console.log(`exam-thinking-canon ok ${ok}`); }).catch((e) => { console.error(e); process.exit(1); });
