// 試験の費用の門（scripts/lib/exam-cost-gate.ts）の単体テスト（LLM も DB も使わない）
// 実行: npx tsx scripts/lib/__tests__/exam-cost-gate.test.ts（全 PASS で exit 0）
import { estimateExamCost, costGate, repsFor, passK, attributeBaseCost, decideStage, skippableActions, claudeCheckPlan, actualRatioOf, nightBudgetGateRatio, nightBudgetGate, nightStartMs, nightActualGate, nightAtMs, nightJobOf, type NightJob } from "../exam-cost-gate";

let fail = 0, pass = 0;
function ok(name: string, cond: boolean, detail = "") { if (cond) pass++; else { fail++; console.error(`✗ ${name}${detail ? `\n   ${detail}` : ""}`); } }
const near = (a: number, b: number) => Math.abs(a - b) < 1e-9;

// 倍でない時間（土曜 UTC 12時）と倍の時間（水曜 UTC 02時）
const OFF = "2026-11-07T12:00:00Z", PEAK = "2026-11-04T02:00:00Z";

// ─── 見込み ───
{
  const e = estimateExamCost([{ id: "q1", reps: 2 }, { id: "q2", reps: 1, needsBase: true, baseReps: 4 }], { unitUsd: 0.05, at: OFF });
  ok("見込み: 回数（依頼）", e.calls.request === 3);
  ok("見込み: 回数（前を作る側）", e.calls.base === 4);
  ok("見込み: 前の側も足す", near(e.usd.total, 0.05 * 7) && near(e.usd.base, 0.2));
  ok("見込み: 倍でない時間は同じ", near(e.usdOffPeak, e.usd.total) && !e.peakNow);
}
{
  const e = estimateExamCost([{ id: "q1", reps: 2 }], { unitUsd: 0.05, at: PEAK });
  ok("見込み: 倍の時間は2倍", e.peakNow && near(e.usd.total, 0.2) && near(e.usdOffPeak, 0.1));
}
{
  const e = estimateExamCost([{ id: "q1", reps: 2 }, { id: "q1", reps: 2 }], { unitUsd: 0.05, at: OFF });
  ok("見込み: 同じ id は1つ（点検表 13）", e.calls.request === 2);
}
{
  const e = estimateExamCost([{ id: "q1", reps: 4, replayRate: 0.75 }], { unitUsd: 0.04, at: OFF });
  ok("見込み: 録音で済む割合を引く", near(e.usd.total, 0.04 * 4 * 0.25));
  const e2 = estimateExamCost([{ id: "q1", reps: 1, usdPerRep: 0.1, replayRate: 9 }], { at: OFF });
  ok("見込み: 割合は0〜1に収める", near(e2.usd.total, 0));
}

// ─── 門 ───
{
  const items = [{ id: "q1", reps: 2 }, { id: "q2", reps: 2 }];
  const e = estimateExamCost(items, { unitUsd: 0.05, at: OFF });
  const g = costGate(items, e, { capUsd: 1 });
  ok("門: 上限の内は回す", g.go === true);
}
{
  const items = [{ id: "q1", reps: 2 }, { id: "q2", reps: 2 }];
  const e = estimateExamCost(items, { unitUsd: 0.05, at: PEAK }); // 0.4
  const g = costGate(items, e, { capUsd: 0.3 });
  ok("門: 倍の時間で夜なら収まる→夜へ", !g.go && g.action === "night", JSON.stringify(g));
  const g2 = costGate(items, e, { capUsd: 0.3, urgent: true });
  ok("門: 急ぎなら回す", g2.go === true);
}
{
  const items = [{ id: "q1", reps: 2 }, { id: "q2", reps: 2 }, { id: "q3", reps: 2 }, { id: "q9", reps: 2 }];
  const e = estimateExamCost(items, { unitUsd: 0.05, at: OFF }); // 0.4
  const g = costGate(items, e, { capUsd: 0.2, mustIds: ["q9"], unitUsd: 0.05 });
  ok("門: 超える→分ける", !g.go && g.action === "split" && (g.parts?.length ?? 0) === 2, JSON.stringify(g));
  ok("門: 回帰の必須は最初の塊", !g.go && g.action === "split" && g.parts![0][0] === "q9");
}
{
  const items = [{ id: "q1", reps: 10, usdPerRep: 0.1 }];
  const e = estimateExamCost(items, { at: OFF });
  const g = costGate(items, e, { capUsd: 0.5 });
  ok("門: 1問で超える→止める", !g.go && g.action === "stop");
}

// ─── 回数 ───
ok("回数: 観測が足りない→k", repsFor([true], { k: 3 }) === 3);
ok("回数: 安定→1", repsFor([true, true, true, true], { k: 3 }) === 1);
ok("回数: 安定の外れも1（揺れない）", repsFor([false, false, false], { k: 3 }) === 1);
ok("回数: 揺れ→k", repsFor([true, false, true], { k: 4 }) === 4);
ok("回数: 回帰の必須は安定でも2", repsFor([true, true, true], { k: 3, regression: true }) === 2);

// ─── pass^k ───
{
  const a = passK([true, true, true]), b = passK([true, false, true]), c = passK([]);
  ok("pass^k: 全部通る", a.passAll && a.passAny && a.rate === 1);
  ok("pass^k: 1回外れ", !b.passAll && b.passAny && near(b.rate, 2 / 3));
  ok("pass^k: 空は通らない", !c.passAll && !c.passAny);
}

// ─── 前を作る側の費用を報告に足す ───
{
  const routes = [
    { route: "script:brain-exam-main-97fe109-7ee4d13f90-rmw2cszug", usd: 2.0, firstMs: 1000 },
    { route: "script:brain-exam-main-97fe109-7ee4d13f90-rmw2ddyxf", usd: 1.5, firstMs: 5000 },
    { route: "script:brain-exam-main-97fe109-cebe7078a3-rmw2f2ab2", usd: 0.7, firstMs: 1200 },
    { route: "script:brain-exam-off-g2", usd: 1.0, firstMs: 900 },
  ];
  const r = attributeBaseCost({ label: "off-g2", usd: 1.0, commit7: "97fe109", cfg: "7ee4d13f90", startMs: 500, endMs: 3000, baseRuns: ["main-97fe109-7ee4d13f90-rmw2cszug"] }, routes);
  ok("前の費用: 子の名前で足す", near(r.baseUsd, 2.0) && near(r.total, 3.0) && !r.estimated);
  const r2 = attributeBaseCost({ label: "off-g2", usd: 1.0, commit7: "97fe109", cfg: "7ee4d13f90", startMs: 500, endMs: 3000 }, routes);
  ok("前の費用: 名前が無い時は同じ commit・構成・時間の内（推定）", near(r2.baseUsd, 2.0) && r2.estimated && r2.runs.length === 1);
}

// ─── 段・省く名札・Claude の確かめ ───
ok("段: 判断の組は brain", decideStage({ group: "brain", diffStage: "draft" }) === "brain");
ok("段: 文の組は draft", decideStage({ group: "reply", diffStage: "brain" }) === "draft" && decideStage({ group: "aix" }) === "draft");
ok("段: 組なし・diff が brain/none → brain", decideStage({ diffStage: "brain" }) === "brain" && decideStage({ diffStage: "none" }) === "brain");
ok("段: 分からない → draft（安全側）", decideStage({}) === "draft");
ok("省く: 既定は入口の読みも省く", skippableActions().includes("conductor_intake"));
ok("省く: 入口の統括が決め始めたら省かない", !skippableActions({ intakeDecides: true }).includes("conductor_intake"));
{
  const scenes = [{ scene: "見積", problems: ["q010", "q011"], splitAgree: 0.9 }, { scene: "内覧", problems: ["q020"], splitAgree: 0.5 }];
  const a = claudeCheckPlan({ kind: "brain-text", defaultOn: true, scenes });
  ok("Claude: (a) 場面ごとに1問", a.ids.join(",") === "q010,q020", JSON.stringify(a));
  const b = claudeCheckPlan({ kind: "record-only", defaultOn: true, scenes: [{ scene: "見積", problems: ["q010"] }] });
  ok("Claude: (b) 記録だけは要らない", b.ids.length === 0);
  const c = claudeCheckPlan({ kind: "text-only", defaultOn: true, scenes, worseSure: ["q099"] });
  ok("Claude: (c) 確かな悪化＋割れの大きい場面", c.ids.sort().join(",") === "q020,q099", JSON.stringify(c));
  const d = claudeCheckPlan({ kind: "brain-text", defaultOn: false, scenes: [{ scene: "見積", problems: ["q010"] }] });
  ok("Claude: 既定 off のままは要らない", d.ids.length === 0);
  const e = claudeCheckPlan({ kind: "brain-text", defaultOn: true, scenes: Array.from({ length: 30 }, (_, i) => ({ scene: `s${i}`, problems: [`q${i}`] })) });
  ok("Claude: 上限20で切る", e.ids.length === 20 && /上限/.test(e.why));
}

// 2026-11-30 EXAM_GATE_ACTUAL_RATIO: 前の3晩の 実際÷見込み の比（0.2〜1.5）・まだの依頼と新しい依頼の見込みに掛ける
{
  const now = Date.parse("2026-11-30T14:00:00Z"); // JST 23時
  const prev = (d: number) => new Date(nightStartMs(now) - d * 86_400_000 + 3600_000).toISOString();
  const done: NightJob[] = [1, 1, 2].map((d, i) => ({ label: `d${i}`, createdAt: prev(d), usd: 1, state: "done", planUsd: 10, actualUsd: 1 }));
  const r = actualRatioOf(done, now);
  ok("比: 実際 3／見込み 30 は 0.1 → 下限 0.2 に丸める", r.ratio === 0.2 && r.n === 3, JSON.stringify(r));
  ok("比: 2本だけは作らない（今まで通り）", actualRatioOf(done.slice(0, 2), now).ratio === null);
  ok("比: 実際が見込みより大きい時は上限 1.5", actualRatioOf(done.map((j) => ({ ...j, actualUsd: 30 })), now).ratio === 1.5);
  const tonight: NightJob[] = [{ label: "q1", createdAt: new Date(now - 3600_000).toISOString(), usd: 8, state: "queued", planUsd: 8 }];
  ok("関所: 見込みでは入らない（8＋5 > 10）", !nightBudgetGate(tonight, 5, now, 10).go);
  ok("関所: 比 0.5 なら入る（4＋2.5 ≤ 10）", nightBudgetGateRatio(tonight, 5, now, 10, 0.5).go);
  ok("関所: 終わった依頼は比を掛けない（実際の額）", nightBudgetGateRatio([{ ...tonight[0], state: "done", usd: 9.5 }], 5, now, 10, 0.2).go === false);
}

// ─── 2026-12-24 作業員W2（#1625）: 晩の上限を晩の実際の呼び出しの合計で見る（12/20 の晩は llm_usage_logs の試験 $14.8・exam_runs の額は $12.53） ───
{
  const now = Date.parse("2026-12-20T15:00:00Z"); // JST 12/21 0時＝晩の始めは 12/20 12時（JST）
  const a = nightActualGate({ actualUsd: 9.2, newUsd: 1.5, cap: 10, nowMs: now });
  ok("実際: 9.2＋見込み 1.5 > 10 は止める・理由に晩の始めの日と実際の額", !a.go && a.why.startsWith("晩の実際の額（12-20 12時から）") && a.why.includes("$9.20") && a.why.includes("$1.50"), a.why);
  ok("実際: 7.0＋1.5 ≤ 10 は流す", nightActualGate({ actualUsd: 7, newUsd: 1.5, cap: 10, nowMs: now }).go);
  ok("実際: ちょうど 10 は流す（越えた時だけ止める・nightBudgetGate と同じ）", nightActualGate({ actualUsd: 8.5, newUsd: 1.5, cap: 10, nowMs: now }).go);
  ok("実際: 読めない（null）は止めない", nightActualGate({ actualUsd: null, newUsd: 50, cap: 10, nowMs: now }).go);
  ok("実際: 上限なし（EXAM_NIGHT_CAP_USD=off）は止めない", nightActualGate({ actualUsd: 99, newUsd: 1, cap: null, nowMs: now }).go);
  ok("実際: 見込みが負・NaN は 0 として数える", nightActualGate({ actualUsd: 9.9, newUsd: Number.NaN, cap: 10, nowMs: now }).go && nightActualGate({ actualUsd: 9.9, newUsd: -3, cap: 10, nowMs: now }).go);
  // 見込みの関所（nightBudgetGate）は通るのに実際では止まる形: この晩に積んだ依頼の見込みは $3 だが、追いつきの依頼と前を作る子の呼び出しで実際は $9.5
  const tonight: NightJob[] = [{ label: "q1", createdAt: new Date(now - 3600_000).toISOString(), usd: 3, state: "done", planUsd: 3, actualUsd: 3 }];
  ok("実際: 見込みの関所は通る（3＋1.5 ≤ 10）が、実際の合計では止まる（9.5＋1.5 > 10）", nightBudgetGate(tonight, 1.5, now, 10).go && !nightActualGate({ actualUsd: 9.5, newUsd: 1.5, cap: 10, nowMs: now }).go);
}

// ─── 2026-12-26 統括役（台帳 #1829・W1 の発見）: 依頼の晩は作った時刻でなく流す晩（昼より前に積んだ今夜の --night の依頼が前の晩に数えられていた） ───
{
  const jst = (s: string) => Date.parse(`${s}+09:00`);
  const iso = (ms: number) => new Date(ms).toISOString();
  // 12/26 10:42 JST に --night で積んだ fair-1226 の3本（作った時刻は前の晩＝12/25 12時からの晩）
  const morning = jst("2026-12-26T10:42:00");
  ok("流す晩: --night を昼前に積むと、その日の 22時へ寄せる", nightAtMs({ createdAt: iso(morning), nightOnly: true }, {}) === jst("2026-12-26T22:00:00"));
  ok("流す晩: --not-before があればその時刻（作った時刻より後なら）", nightAtMs({ createdAt: iso(morning), notBefore: iso(jst("2026-12-26T22:00:00")) }, {}) === jst("2026-12-26T22:00:00"));
  ok("流す晩: --not-before が作った時刻より前なら作った時刻", nightAtMs({ createdAt: iso(morning), notBefore: iso(jst("2026-12-26T08:00:00")) }, {}) === morning);
  ok("流す晩: 夜中（0〜9時）に積んだ --night は今の晩のまま", nightAtMs({ createdAt: iso(jst("2026-12-26T03:00:00")), nightOnly: true }, {}) === jst("2026-12-26T03:00:00"));
  ok("流す晩: 22時より後に積んだ --night はそのまま", nightAtMs({ createdAt: iso(jst("2026-12-26T23:10:00")), nightOnly: true }, {}) === jst("2026-12-26T23:10:00"));
  ok("流す晩: 印の無い依頼は作った時刻（今まで通り）", nightAtMs({ createdAt: iso(morning) }, {}) === morning);
  ok("流す晩: EXAM_NIGHT_AT=off は作った時刻（今まで通り）", nightAtMs({ createdAt: iso(morning), nightOnly: true }, { EXAM_NIGHT_AT: "off" }) === morning);
  ok("流す晩: 作った時刻が読めない時は NaN（数えの側は今まで通り）", Number.isNaN(nightAtMs({ createdAt: "?" , nightOnly: true }, {})));
  // 関所: 昼前に積んだ今夜の3本（$7.91）が、今夜（12/26 12時から）の合計に入る。前の晩には入らない
  const fair = [
    { label: "fair-1226-b-claude", createdAt: iso(morning), nightOnly: true, notBefore: iso(jst("2026-12-26T22:00:00")), runner: "cmd", cmds: ["x"], capUsd: 3 },
    { label: "fair-1226-a-openai", createdAt: iso(morning), nightOnly: true, notBefore: iso(jst("2026-12-26T22:00:00")), runner: "cmd", cmds: ["x"], capUsd: 2.41 },
    { label: "fair-1226-c-deepseek", createdAt: iso(morning), nightOnly: true, notBefore: iso(jst("2026-12-26T22:00:00")), runner: "cmd", cmds: ["x"], capUsd: 2.5 },
  ];
  const nj = fair.map((j) => nightJobOf(j, "queued", null, { unitUsd: 0.03, draftUnitUsd: 0.05, cmdOn: true })).filter((x): x is NightJob => !!x);
  ok("nightJobOf: 流す晩の時刻（nightAt）を持つ", nj.length === 3 && nj.every((x) => x.nightAt === iso(jst("2026-12-26T22:00:00"))));
  const tonightNow = jst("2026-12-26T13:00:00");
  const g = nightBudgetGate(nj, 3, tonightNow, 10);
  ok("関所: 昼前に積んだ今夜の依頼が今夜の合計に入る（7.91＋3 > 10 は止める）", !g.go && Math.abs(g.usedUsd - 7.91) < 1e-9);
  const prev = nightBudgetGate(nj, 1, morning, 10);
  ok("関所: 前の晩（12/25 12時から）の合計には入らない", prev.go && prev.usedUsd === 0);
  const oldWay = nj.map((x) => ({ ...x, nightAt: undefined }));
  ok("関所: nightAt が無い行は作った時刻で数える（今まで通り＝今夜には見えない）", nightBudgetGate(oldWay, 3, tonightNow, 10).go);
  ok("関所: 次の晩以降に流す依頼は今夜に入れない", nightBudgetGate([{ label: "next", createdAt: iso(tonightNow), nightAt: iso(jst("2026-12-27T22:00:00")), usd: 9 }], 3, tonightNow, 10).go);
}

console.log(`${pass} pass / ${fail} fail`);
process.exit(fail ? 1 : 0);
