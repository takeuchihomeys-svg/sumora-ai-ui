// scripts/lib/__tests__/exam-thinking-canon.test.ts — 試験のブレインの考え方の正本（7つの原則）の構造の試験（2026-12-24 作業員W2 #1628・KB e6d3fb79・fb274b38）
//   文言の有無でなく構造を見る: 原則ごとに 流れの点検の行がある・事実の鍵が集められる・線をまたぐと赤と緑が変わる・数の元が止まると赤・
//   書き手が晩の費用0の仕事に入っている。壊した正本（6つ・書き手が晩に無い・題に数・今の KB が無い）を止める自己点検も。
//   実行: npx tsx scripts/lib/__tests__/exam-thinking-canon.test.ts
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  EXAM_THINKING_PRINCIPLES, examThinkingFlowRows, examThinkingFlowId, principleVerdict, sourceStale, canonProblems,
  forecastFact, decisionProblemFact, retiredFact, foundationFact, qualityFact, ledgerAttachFact, problemIdText,
  type ExamPrinciple, type PrincipleFact, type SourceRaw,
} from "../exam-thinking-canon";
import { IMPROVE_FLOW_BOTTLENECKS, judgeFlow, type FlowFacts } from "../improve-flow-bottlenecks";
import { nightZeroCostSteps } from "../exam-night-jobs";
import { QUALITY_LIMITS } from "../exam-quality";
import { examThinkingFacts, nightOutHeadOf, readCacheJson, sourceRawOf } from "../../check-improve-flow";

let ok = 0;
const t = (name: string, fn: () => void | Promise<void>) => { const r = fn(); if (r instanceof Promise) return r.then(() => { ok++; }); ok++; void name; return undefined; };
const NOW = Date.parse("2026-12-24T07:00:00Z"); // JST 12/24 16:00
const fresh = new Date(NOW - 3 * 3_600_000).toISOString();
const old = new Date(NOW - 40 * 3_600_000).toISOString();
const rawFresh = (p: ExamPrinciple): SourceRaw[] => p.sources.map((s) => (s.kind === "file" ? { at: fresh } : s.kind === "night" ? { night: "2026-12-23", code: 0, at: fresh } : {}));
const factAt = (p: ExamPrinciple, value: number | null, extra: Partial<PrincipleFact> = {}): PrincipleFact => ({ value, n: 100, sources: rawFresh(p), scope: { seen: 656, total: 656 }, ...extra });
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
t("原則7: 数の元がまだ無い（型の帳面 #1601）＝事実があっても赤", () => { const p = P.find((x) => x.key === "doubt_spread")!; assert.equal(principleVerdict(p, factAt(p, 9), NOW).state, "bad"); assert.ok(principleVerdict(p, undefined, NOW).why.includes("#1601")); });
t("判定は流れの点検の判定に乗る（judgeFlow で同じ答え）", () => {
  const p = P[0];
  const f = { nowMs: NOW, examThinking: { [p.key]: factAt(p, 0.01) } } as unknown as FlowFacts;
  assert.equal(judgeFlow(f).find((r) => r.id === examThinkingFlowId(p))!.state, "bad");
});

// ⑤ 数の作り方（純）
t("原則1: 判定率＝幅の中・下・上 ／ 全部・当たり＝幅の中", () => {
  const f = forecastFact([{ forecast_verdict: "in" }, { forecast_verdict: "below" }, { forecast_verdict: "pending" }, { forecast_verdict: null }]);
  assert.equal(f.value, 0.5); assert.equal(f.n, 4); assert.equal(f.sub![0].value, 1); assert.equal(f.sub![0].n, 2);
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
  // 12/24 W2（#1625）: 正の額（控えの差の試験の分）があればそれで割り、照らし（回の記録の額）を並べる
  const g = qualityFact({ nights }, 14, { examUsd: 56, days: 14 });
  assert.equal(g.sub![0].value, 0.8); assert.ok(g.sub![0].ja.startsWith("使えた1回あたりの費用（正:"), g.sub![0].ja);
  assert.equal(g.sub![1].value, 0.4); assert.ok(g.sub![1].ja.includes("照らし"));
  assert.ok(f.sub![0].ja.includes("照らし"));
});
t("原則6: exam_labels の付いた行の割合", () => assert.equal(ledgerAttachFact([{ exam_labels: ["a"] }, { exam_labels: [] }, { exam_labels: null }, { exam_labels: ["b", "c"] }]).value, 0.5));
t("数の元の止まり: none＝まだ無い・night の番号 0 でない＝落ちた・file の時刻が無い", () => {
  assert.ok(sourceStale({ kind: "none", plan: "x" }, {}, NOW));
  assert.ok(sourceStale({ kind: "night", writer: "scripts/a.ts", staleHours: 36 }, { night: "2026-12-23", code: 2, at: fresh }, NOW)!.includes("落ちた"));
  assert.ok(sourceStale({ kind: "file", name: "a.json", writer: "scripts/a.ts", staleHours: 36 }, {}, NOW)!.includes("時刻"));
  assert.equal(sourceStale({ kind: "db", table: "t" }, {}, NOW), null);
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
    writeFileSync(join(root, "scripts", "brain-exam", "spec.json"), JSON.stringify([{ id: "q1", why: "aaaaaaaa", decisions: [{ kb: "aaaaaaaa" }] }, { id: "q2" }]));
    // 軽い読みの3本（見込み・直近30日の決め・スイッチの行）は作り物の DB の口で返す
    const rows: Record<string, unknown[]> = {
      "work_items|forecast": [{ forecast_verdict: "in" }, { forecast_verdict: "pending" }],
      system_design_thinking: [{ id: "aaaaaaaa-1" }, { id: "bbbbbbbb-2" }],
      "work_items|ledger": [{ exam_labels: ["x"] }, { exam_labels: null }],
      // 12/24 W2（#1625）: 原則5の正の額＝毎時の控えの日の差（12/22→12/23 の試験の分 $0.38）
      quality_daily: [
        { day: "2026-12-22", detail: { key: "k", claudeUsd: 149.58, openaiUsd: 47.36, deepseekUsd: 73.93, prod: { claudeUsd: 145.85, openaiUsd: 23.81, deepseekUsd: 29.97 }, at: Date.parse("2026-12-22T14:00:00Z") } },
        { day: "2026-12-23", detail: { key: "k", claudeUsd: 161.45, openaiUsd: 50.62, deepseekUsd: 76.79, prod: { claudeUsd: 157.72, openaiUsd: 27.06, deepseekUsd: 32.46 }, at: Date.parse("2026-12-23T14:00:00Z") } },
      ],
    };
    const fake = {
      from(table: string) {
        let key = table;
        const q = {
          select(cols: string) { if (table === "work_items") key = cols.includes("forecast") ? "work_items|forecast" : "work_items|ledger"; return q; },
          not() { return q; }, eq() { return q; }, or() { return q; }, gte() { return q; }, order() { return q; },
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
// ⑦ 集めた事実を流れの点検へ渡している（集めないと毎回？のまま）
t("点検の台本が試験の考え方の事実を集めて渡している", () => {
  const src = readFileSync(join(__dirname, "..", "..", "check-improve-flow.ts"), "utf8");
  assert.ok(src.includes("examThinkingFacts(sb, nowMs).catch(() => null)"));
  assert.ok(/\n\s*examThinking,\r?\n/.test(src));
});

run().then(() => { console.log(`exam-thinking-canon ok ${ok}`); }).catch((e) => { console.error(e); process.exit(1); });
