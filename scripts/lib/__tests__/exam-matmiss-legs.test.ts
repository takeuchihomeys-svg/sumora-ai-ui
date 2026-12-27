// npx tsx scripts/lib/__tests__/exam-matmiss-legs.test.ts — 脚ごとの鍵が要る読みの欠けの記録（係が quality_daily へ）と「片方の脚だけ欠けた問題」の判定
//   （#1698 頼み5・2026-12-27 作業員W2・DB は偽物・LLM なし／12/27 10:15 の直し: 1晩1通り道1行・scope all・detail.legs に脚＝quality_daily_scope_chk の4つの内）
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  cmdLabelsOf, collectJobMatMissLegs, isAuxLegLabel, jobLegLabelsOf, judgedMatMissNight, MATMISS_LEG_LANES, MATMISS_LEG_METRIC, MATMISS_LEG_METRICS, MATMISS_LEG_SCOPE, MATMISS_LEG_SOURCE, MATMISS_READ_NIGHTS,
  matMissLaneOf, matMissLaneRowOf, matMissLegFacts, matMissLegMetricOf, matMissLegRowOf, matMissLegsFactOf, matMissLegsLogLine, matMissLegsOn, matMissNightTally, matMissOneLegVerdict, PREP_UNMAKEABLE_READS,
  ranIdsOfJsonl, writeMatMissLegs, type MatMissLaneDetail, type MatMissLeg, type MatMissLegsFact,
} from "../exam-matmiss-legs";
import { QUALITY_DAILY_SCOPES, qualityDailyRowProblems } from "../quality-daily-scope";
import { lockNameOf, WATCHED_LOCKS } from "../runner-lock";
import { installDbSnapshot } from "../exam-frozen-input";
import { mergeMatMiss } from "../exam-report-matmiss";
import { jobPrepLabelOf, prepLabelOf } from "../exam-near-prep";
import { nightKeyOf } from "../exam-night-jobs";

let n = 0;
const t = async (name: string, f: () => void | Promise<void>) => { await f(); n++; console.log(`ok ${name}`); };
/** JST の時刻 */
const J = (s: string) => Date.parse(`${s}+09:00`);
const leg = (o: Partial<MatMissLeg> & { label: string }): MatMissLeg => ({ night: "2026-12-27", job: o.label.replace(/-[mag]$/, ""), snapDay: "2026-12-27", ranIds: [], miss: {}, missNames: {}, ...o });
const fact = (legs: MatMissLeg[]): MatMissLegsFact => ({ nights: [...new Set(legs.map((l) => l.night))].sort().reverse(), legs });

(async () => {
  await t("スイッチ: 既定 on・EXAM_MATMISS_LEGS=off で係が書かない", () => {
    assert.equal(matMissLegsOn({}), true);
    assert.equal(matMissLegsOn({ EXAM_MATMISS_LEGS: " OFF " }), false);
    assert.equal(matMissLegsOn({ EXAM_MATMISS_LEGS: "on" }), true);
  });

  await t("比べる脚でない label: 依頼の下ごしらえ・表の下ごしらえ・入力の下見（書く側の名前の関数と同じ）", () => {
    for (const lb of [jobPrepLabelOf("tml-on-1227"), jobPrepLabelOf("tml-on-1227", 1), prepLabelOf("rt-main-1227", "main"), prepLabelOf("rt-on-1227", "on"), "tml-on-1227-probe-off", "tml-on-1227-probe-on"]) assert.equal(isAuxLegLabel(lb), true, lb);
    for (const lb of ["rt-main-1227-m", "tml-on-1227", "tml-on-1227-cf", "x-prepared", "prep-1227", "x-probe", "x-probe-mid"]) assert.equal(isAuxLegLabel(lb), false, lb);
  });

  await t("cmd の --label: = と空白の両方・重ねない・値の無い --label と悪い形は飛ばす", () => {
    assert.deepEqual(cmdLabelsOf([
      ["scripts/realmiss-table-run.ts", "--group=main", "--label=rt-main-1227", "--main=x"],
      ["scripts/brain-exam.ts", "--label", "shd-off", "--only=q1"],
      ["scripts/brain-exam.ts", "--label=rt-main-1227"],
      ["scripts/brain-exam.ts", "--label", "--only=q1"],
      ["scripts/brain-exam.ts", "--label="],
    ]), ["rt-main-1227", "shd-off"]);
    assert.deepEqual(cmdLabelsOf([]), []);
    assert.deepEqual(cmdLabelsOf("x" as unknown as string[][]), []);
    assert.deepEqual(cmdLabelsOf([null as unknown as string[], ["--label"]]), []);
  });

  await t("依頼の脚: 依頼の label と cmd の label・その後に「-」で続く脚（表の -m/-a/-g/-x・確かめ直しの -cf）・下ごしらえと下見と別の依頼は外す", () => {
    const names = [
      "rt-main-1227.matmiss.json", "rt-main-1227-m.matmiss.json", "rt-main-1227-a.matmiss.json", "rt-main-1227-g.matmiss.json", "rt-main-1227-m.jsonl",
      "rt-main-1227-prep-main.matmiss.json", "rt-main-1227-prep.matmiss.json", "rt-main-1227-probe-off.matmiss.json",
      "rt-main-1227b.matmiss.json", "rt-main-12270-m.matmiss.json", "rt-on-1227-m.matmiss.json", "shd-off.matmiss.json", "xshd-off.matmiss.json", "notes.txt",
    ];
    assert.deepEqual(jobLegLabelsOf({ jobLabel: "rt-main-1227", cmdLabels: [], names }), ["rt-main-1227", "rt-main-1227-a", "rt-main-1227-g", "rt-main-1227-m"]);
    assert.deepEqual(jobLegLabelsOf({ jobLabel: "grp-1227", cmdLabels: ["shd-off"], names }), ["shd-off"], "cmd の label の脚も入る（依頼の label と違う時）");
    assert.deepEqual(jobLegLabelsOf({ jobLabel: "", cmdLabels: [""], names }), [], "空の label で全部を拾わない");
    assert.deepEqual(jobLegLabelsOf({ jobLabel: "nothing", cmdLabels: [], names: [] }), []);
  });

  await t("流れた問題: error の無い行の id・回を重ねない・CRLF・読めない行と id の無い行は飛ばす", () => {
    const text = [
      JSON.stringify({ profiles: {}, id: "q2", rep: 1 }), JSON.stringify({ id: "q1", rep: 1 }), JSON.stringify({ id: "q2", rep: 2 }),
      JSON.stringify({ id: "q3", error: "ブレインが null" }), "{", JSON.stringify({ rep: 1 }), JSON.stringify({ id: 7 }), "", JSON.stringify([1]),
    ].join("\r\n");
    assert.deepEqual(ranIdsOfJsonl(text), ["q2", "q1"]);
    assert.deepEqual(ranIdsOfJsonl(""), []);
    assert.deepEqual(ranIdsOfJsonl(undefined as unknown as string), []);
  });

  await t("1つの脚: skip＝欠けた回・problems＝欠けた問題（? は数えず unknown へ）・写しの日は file.day が先・形の違う物は null", () => {
    const file = { at: "2026-12-27T14:00:00.000Z", day: "2026-12-27", skip: 7, keyed: { match_conductor_focus: 5, takeuchi_compose_examples: 2 }, byProblem: { q1: 4, q2: 2, "?": 1, q9: 0 }, byProblemName: { q1: { match_conductor_focus: 4 }, q2: { takeuchi_compose_examples: 2 }, "?": { match_conductor_focus: 1 } } };
    const r = matMissLegRowOf({ label: "tml-off-1227", job: "tml-off-1227", night: "2026-12-27", file, ranIds: ["q1", "q2", "q3", "q1"], snapDayFallback: "2026-12-26" })!;
    assert.deepEqual(r, {
      night: "2026-12-27", label: "tml-off-1227", skip: 7, problems: 2,
      detail: { job: "tml-off-1227", snapDay: "2026-12-27", at: "2026-12-27T14:00:00.000Z", ran: 3, ranIds: ["q1", "q2", "q3"], miss: { q1: 4, q2: 2 }, missNames: { q1: { match_conductor_focus: 4 }, q2: { takeuchi_compose_examples: 2 } }, unknown: 1, keyed: { match_conductor_focus: 5, takeuchi_compose_examples: 2 } },
    });
    // 12/27 より前の brain-exam（day・byProblemName が無い）: 写しの日は依頼の env の日・読みの名は空
    const old = matMissLegRowOf({ label: "a", job: "a", night: "2026-12-26", file: { skip: 3, byProblem: { q5: 3 } }, ranIds: [], snapDayFallback: "2026-12-26" })!;
    assert.equal(old.detail.snapDay, "2026-12-26"); assert.deepEqual(old.detail.missNames, {}); assert.equal(old.problems, 1); assert.equal(old.detail.at, null);
    // 欠け 0 の脚も行にする（欠けずに流れた脚＝片方の脚だけを見分ける相手）
    const zero = matMissLegRowOf({ label: "b", job: "b", night: "2026-12-27", file: { at: "x", skip: 0, keyed: {}, byProblem: {} }, ranIds: ["q1"] })!;
    assert.equal(zero.skip, 0); assert.equal(zero.problems, 0); assert.equal(zero.detail.snapDay, null, "日が分からなければ null（作らない）");
    // 悪い形
    for (const bad of [null, [], "x", 3]) assert.equal(matMissLegRowOf({ label: "a", job: "a", night: "2026-12-27", file: bad, ranIds: [] }), null, String(bad));
    assert.equal(matMissLegRowOf({ label: "", job: "a", night: "2026-12-27", file, ranIds: [] }), null);
    assert.equal(matMissLegRowOf({ label: "a", job: "a", night: "12/27", file, ranIds: [] }), null);
    const weird = matMissLegRowOf({ label: "a", job: "a", night: "2026-12-27", file: { skip: "x", day: "昨日", byProblem: { q1: "2", q2: -1, q3: "y" }, byProblemName: [1], keyed: null }, ranIds: [3, "", "q1"] as unknown as string[], snapDayFallback: "bad" })!;
    assert.equal(weird.skip, 0); assert.deepEqual(weird.detail.miss, { q1: 2 }); assert.deepEqual(weird.detail.missNames, {}); assert.equal(weird.detail.snapDay, null); assert.deepEqual(weird.detail.ranIds, ["q1"]);
  });

  await t("写しの道具: 問題ごとの欠けた読みの名を数える（brain-exam が matmiss.json の byProblemName に書く）", async () => {
    const root = mkdtempSync(join(tmpdir(), "mm-snap-"));
    const orig = globalThis.fetch; const prevDay = process.env.EXAM_DB_SNAPSHOT_DAY;
    globalThis.fetch = (async () => new Response("[]", { status: 401 })) as typeof fetch;
    try {
      process.env.EXAM_DB_SNAPSHOT_DAY = "2026-12-27";
      let pid: string | null = "q1";
      const st = installDbSnapshot({ dir: join(root, "db-snapshot"), excludeIds: () => [], keyHint: () => pid });
      const focus = (pc: string) => fetch("https://x.supabase.co/rest/v1/rpc/match_conductor_focus", { method: "POST", body: JSON.stringify({ query_embedding: "[0.1]", p_before: "2026-12-27T10:00:00Z", p_exclude_conv: "c", p_exclude_pc: pc, match_count: 30, max_distance: 0.3, p_writer: "takeuchi" }) });
      await focus("pc1");
      pid = "q2"; await focus("pc2"); await fetch("https://x.supabase.co/rest/v1/takeuchi_compose_examples?scene=eq.a&select=id", { method: "GET" });
      pid = null; await fetch("https://x.supabase.co/rest/v1/conductor_turn_vectors?id=eq.1&select=id", { method: "GET" });
      assert.deepEqual(st.skipKeyedByProblem, { q1: 1, q2: 2, "?": 1 });
      assert.deepEqual(st.skipKeyedByProblemName, { q1: { match_conductor_focus: 1 }, q2: { match_conductor_focus: 1, takeuchi_compose_examples: 1 }, "?": { conductor_turn_vectors: 1 } });
      // brain-exam の書き出しと同じ形（mergeMatMiss）を1つの脚の行に通すと、名が問題ごとに残る（? は数えない）
      const file = { at: "x", day: "2026-12-27", ...mergeMatMiss(null, { skip: st.skip, keyed: st.skipKeyed, byProblem: st.skipKeyedByProblem, byProblemName: st.skipKeyedByProblemName }) };
      const r = matMissLegRowOf({ label: "a", job: "a", night: "2026-12-27", file, ranIds: ["q1", "q2"] })!;
      assert.deepEqual(r.detail.missNames, { q1: { match_conductor_focus: 1 }, q2: { match_conductor_focus: 1, takeuchi_compose_examples: 1 } });
      assert.equal(r.detail.unknown, 1); assert.equal(r.problems, 2); assert.equal(r.skip, 4);
    } finally {
      globalThis.fetch = orig;
      if (prevDay === undefined) delete process.env.EXAM_DB_SNAPSHOT_DAY; else process.env.EXAM_DB_SNAPSHOT_DAY = prevDay;
      rmSync(root, { recursive: true, force: true });
    }
  });

  await t("依頼の終わりの集め: 置き場の一覧1回・依頼を始める前のファイル（前の回の残り）は書かない・晩は始めた時の鍵・下ごしらえの脚は書かない", () => {
    const rd = mkdtempSync(join(tmpdir(), "mm-res-"));
    try {
      const t0 = Date.now() - 60_000;
      const w = (lb: string, mm: unknown, rows: unknown[] | null, mtimeMs?: number) => {
        const f = join(rd, `${lb}.matmiss.json`);
        writeFileSync(f, JSON.stringify(mm));
        if (rows) writeFileSync(join(rd, `${lb}.jsonl`), rows.map((r) => JSON.stringify(r)).join("\n") + "\n");
        if (mtimeMs != null) utimesSync(f, mtimeMs / 1000, mtimeMs / 1000);
      };
      w("rt-main-1227-m", { at: "a", day: "2026-12-27", skip: 3, keyed: { match_conductor_focus: 3 }, byProblem: { q1: 3 }, byProblemName: { q1: { match_conductor_focus: 3 } } }, [{ id: "q1" }, { id: "q2" }, { id: "q3", error: "x" }]);
      w("rt-main-1227-a", { at: "a", skip: 0, keyed: {}, byProblem: {} }, null);
      w("rt-main-1227-g", { at: "old", skip: 9, byProblem: { q9: 9 } }, [{ id: "q9" }], t0 - 3_600_000);
      w("rt-main-1227-prep-main", { at: "p", skip: 50, byProblem: { q1: 50 } }, [{ id: "q1" }]);
      writeFileSync(join(rd, "rt-main-1227-x.matmiss.json"), "{");
      const got = collectJobMatMissLegs({ resultsDir: rd, jobLabel: "rt-main-1227", cmdLabels: ["rt-main-1227"], t0, snapDayFallback: "2026-12-26" });
      assert.deepEqual(got.rows.map((r) => r.label), ["rt-main-1227-a", "rt-main-1227-m"], "読めないファイル（-x）と下ごしらえの脚は書かない");
      assert.deepEqual(got.stale, ["rt-main-1227-g"], "前の回の残り（依頼を始める前に書かれた）は書かない");
      const m = got.rows.find((r) => r.label === "rt-main-1227-m")!;
      assert.equal(m.night, nightKeyOf(t0), "晩は依頼を始めた時の鍵（JST 12時切り）");
      assert.deepEqual(m.detail.ranIds, ["q1", "q2"]); assert.equal(m.detail.snapDay, "2026-12-27"); assert.equal(m.detail.job, "rt-main-1227");
      const a = got.rows.find((r) => r.label === "rt-main-1227-a")!;
      assert.equal(a.detail.snapDay, "2026-12-26", "日の無い古い形は依頼の env の日"); assert.deepEqual(a.detail.ranIds, [], "jsonl が無い＝流れた問題は空");
      assert.match(matMissLegsLogLine(got.rows, got.stale), /^脚ごとの鍵が要る読みの欠け（#1698 頼み5・quality_daily exam_matmiss:leg）: 2脚（欠けた脚 1: rt-main-1227-m 3回\/1問）・前の回の残りで書かない 1（rt-main-1227-g）$/);
      assert.match(matMissLegsLogLine([], []), /: 脚なし$/);
      // 依頼を始めたのが全部のファイルより後＝全部前の回の残り（書かない）
      const later = collectJobMatMissLegs({ resultsDir: rd, jobLabel: "rt-main-1227", cmdLabels: [], t0: Date.now() + 3_600_000, snapDayFallback: null });
      assert.equal(later.rows.length, 0); assert.deepEqual(later.stale, ["rt-main-1227-a", "rt-main-1227-g", "rt-main-1227-m", "rt-main-1227-x"]);
      // 置き場が無い
      assert.deepEqual(collectJobMatMissLegs({ resultsDir: join(rd, "none"), jobLabel: "a", cmdLabels: [], t0, snapDayFallback: null }), { rows: [], stale: [] });
    } finally { rmSync(rd, { recursive: true, force: true }); }
  });

  await t("書く: 1晩1通り道1行（前の行を読む → 脚を label で足す → upsert day,metric,scope）・次の依頼は前の脚を残して足す・同じ脚は上書き・前の行を読めない時は書かない・脚が無い／知らない通り道は DB を呼ばない", async () => {
    const calls: Array<{ op: string; table: string; eq?: Array<[string, unknown]>; opt?: unknown }> = [];
    const store = new Map<string, Record<string, unknown>>();
    const fake = (o: { readErr?: string; writeErr?: string } = {}) => ({
      from: (table: string) => {
        const eqs: Array<[string, unknown]> = [];
        const q = {
          select: () => q,
          eq: (k: string, v: unknown) => { eqs.push([k, v]); return q; },
          maybeSingle: async () => {
            calls.push({ op: "read", table, eq: [...eqs] });
            if (o.readErr) return { data: null, error: { message: o.readErr } };
            const r = store.get(["day", "metric", "scope"].map((k) => String(eqs.find((e) => e[0] === k)?.[1] ?? "")).join("|"));
            return { data: r ? { detail: r.detail } : null, error: null };
          },
          upsert: async (rows: Array<Record<string, unknown>>, opt: unknown) => {
            calls.push({ op: "upsert", table, opt });
            if (o.writeErr) return { error: { message: o.writeErr } };
            for (const r of rows) store.set(`${String(r.day)}|${String(r.metric)}|${String(r.scope)}`, JSON.parse(JSON.stringify(r)) as Record<string, unknown>);
            return { error: null };
          },
        };
        return q;
      },
    }) as unknown as SupabaseClient;
    const L = (label: string, skip: number, miss: Record<string, number>) => matMissLegRowOf({ label, job: label, night: "2026-12-27", file: { day: "2026-12-27", skip, byProblem: miss }, ranIds: ["q049", "q184", "q013"] })!;
    // 12/27 09:58 の tml-off-1227 の形（6問のうち2問だけ）→ 後の on の脚は欠け 0
    assert.deepEqual(await writeMatMissLegs(fake(), [L("tml-off-1227", 12, { q049: 6, q184: 6 })], "main", { nowIso: "2026-12-27T00:57:40.000Z" }), { ok: true, n: 1 });
    assert.deepEqual(calls.map((c) => c.op), ["read", "upsert"]);
    assert.equal(calls[0].table, "quality_daily");
    assert.deepEqual(calls[0].eq, [["day", "2026-12-27"], ["metric", "exam_matmiss:leg:main"], ["scope", "all"]]);
    assert.deepEqual(calls[1].opt, { onConflict: "day,metric,scope" });
    assert.deepEqual(await writeMatMissLegs(fake(), [L("tml-on-1227", 0, {})], "main", { nowIso: "2026-12-27T01:40:00.000Z" }), { ok: true, n: 1 });
    assert.equal(store.size, 1, "1晩1通り道1行（脚ごとに行も名も作らない）");
    const row = store.get("2026-12-27|exam_matmiss:leg:main|all")!;
    assert.deepEqual(Object.keys((row.detail as MatMissLaneDetail).legs).sort(), ["tml-off-1227", "tml-on-1227"], "次の依頼は前の脚を残して足す");
    assert.deepEqual([row.value, row.n, (row.detail as MatMissLaneDetail).at], [1, 2, "2026-12-27T01:40:00.000Z"], "value＝欠けた脚・n＝脚");
    assert.deepEqual(matMissNightTally(matMissLegsFactOf([...store.values()]), "2026-12-27").oneLeg.map((p) => p.id), ["q049", "q184"], "読む側の片方の脚だけの数えまで届く");
    // 同じ脚の流し直しは上書き
    assert.equal((await writeMatMissLegs(fake(), [L("tml-off-1227", 0, {})], "main")).ok, true);
    assert.deepEqual([store.get("2026-12-27|exam_matmiss:leg:main|all")!.value, store.get("2026-12-27|exam_matmiss:leg:main|all")!.n], [0, 2]);
    // 別の通り道は別の行
    assert.equal((await writeMatMissLegs(fake(), [L("night-base-1227", 0, {})], "remote-1")).ok, true);
    assert.ok(store.has("2026-12-27|exam_matmiss:leg:remote-1|all")); assert.equal(store.size, 2);
    // 前の行を読めない＝上書きしない（先に書いた脚を消さない）
    let before = calls.length;
    const r = await writeMatMissLegs(fake({ readErr: "timeout" }), [L("x", 1, { q1: 1 })], "main");
    assert.equal(r.ok, false); assert.match(String(r.error), /^前の行を読めない（timeout）＝上書きしない$/);
    assert.deepEqual(calls.slice(before).map((c) => c.op), ["read"], "読めない時は書かない");
    assert.deepEqual(await writeMatMissLegs(fake({ writeErr: "RLS" }), [L("x", 1, { q1: 1 })], "main"), { ok: false, n: 0, error: "RLS" });
    before = calls.length;
    assert.deepEqual(await writeMatMissLegs(fake(), [], "main"), { ok: true, n: 0 });
    assert.deepEqual(await writeMatMissLegs(fake(), [L("x", 1, { q1: 1 })], "tml-off-1227"), { ok: false, n: 0, error: "知らない係の通り道（tml-off-1227）" });
    assert.equal(calls.length, before, "脚が無い・知らない通り道（脚の label を通り道にしない）は DB を呼ばない");
  });

  await t("同じ係の中の書きは順に並ぶ（読んで足して書くの間に次の書きが入らない・後の書きが前の脚を消さない）", async () => {
    const ops: string[] = [];
    let held: Record<string, unknown> | null = null;
    const fake = {
      from: () => {
        const q = {
          select: () => q,
          eq: () => q,
          maybeSingle: async () => { ops.push("read"); await new Promise((res) => setTimeout(res, 20)); return { data: held ? { detail: held.detail } : null, error: null }; },
          upsert: async (rows: Array<Record<string, unknown>>) => { ops.push("write"); held = JSON.parse(JSON.stringify(rows[0])) as Record<string, unknown>; return { error: null }; },
        };
        return q;
      },
    } as unknown as SupabaseClient;
    const L = (label: string) => matMissLegRowOf({ label, job: label, night: "2026-12-27", file: { skip: 0, byProblem: {} }, ranIds: ["q1"] })!;
    const [ra, rb] = await Promise.all([writeMatMissLegs(fake, [L("a")], "main"), writeMatMissLegs(fake, [L("b")], "main")]);
    assert.deepEqual([ra.ok, rb.ok], [true, true]);
    assert.deepEqual(ops, ["read", "write", "read", "write"], "順に並ぶ");
    const kept = held as Record<string, unknown> | null;
    assert.deepEqual(Object.keys((kept!.detail as MatMissLaneDetail).legs).sort(), ["a", "b"]);
    // 1つ目が投げても次の書きは流れる
    const bad = { from: () => { throw new Error("boom"); } } as unknown as SupabaseClient;
    await assert.rejects(writeMatMissLegs(bad, [L("c")], "main"));
    assert.equal((await writeMatMissLegs(fake, [L("d")], "main")).ok, true);
  });

  await t("scope は表の決まりの4つの内（quality_daily_scope_chk）: 全部の通り道で all・脚の label を scope に入れない・前の形（scope＝脚の label）は照らしが止める・書く関数は upsert の前に照らす", () => {
    const leg1 = matMissLegRowOf({ label: "tml-off-1227", job: "tml-off-1227", night: "2026-12-27", file: { skip: 1, byProblem: { q1: 1 } }, ranIds: ["q1"] })!;
    for (const lane of MATMISS_LEG_LANES) {
      const row = matMissLaneRowOf({ lane, night: "2026-12-27", prev: null, legs: [leg1], nowIso: "t" });
      assert.ok((QUALITY_DAILY_SCOPES as readonly string[]).includes(row.scope), `${lane}: scope ${row.scope}`);
      assert.deepEqual(qualityDailyRowProblems([row]), { badScope: [], dupKeys: [] }, lane);
      assert.equal(row.metric, `exam_matmiss:leg:${lane}`);
      assert.ok(!row.metric.includes("tml-off-1227") && row.scope !== "tml-off-1227", "脚の label は metric にも scope にも入れない");
    }
    assert.equal(MATMISS_LEG_SCOPE, "all");
    // 自分を確かめる: 12/27 09:58 に毎回弾かれた前の形（scope＝脚の label）は照らしで止まる
    assert.deepEqual(qualityDailyRowProblems([{ day: "2026-12-27", metric: MATMISS_LEG_METRIC, scope: "tml-off-1227" }]).badScope, [`${MATMISS_LEG_METRIC}|tml-off-1227`]);
    const src = readFileSync(join(__dirname, "..", "exam-matmiss-legs.ts"), "utf8").replace(/\r\n/g, "\n");
    const why = (s: string): string | null => {
      const w = s.indexOf("export function writeMatMissLegs("), chk = s.indexOf("qualityDailyRowProblems([row])", w), up = s.indexOf(".upsert(", w);
      if (!(w > 0 && chk > w && up > chk)) return `書く前の照らしが upsert の前に無い（書く ${w}・照らし ${chk}・upsert ${up}）`;
      if (s.split(".upsert(").length - 1 !== 1) return "upsert が2か所以上（照らしを通らない書きがある）";
      return null;
    };
    assert.equal(why(src), null, String(why(src)));
    assert.match(String(why(src.replace("qualityDailyRowProblems([row])", "({ badScope: [], dupKeys: [] })"))), /照らしが upsert の前に無い/);
    assert.match(String(why(src + "\nconst x = (sb: SupabaseClient) => sb.from(\"quality_daily\").upsert([]);\n")), /2か所以上/);
  });

  await t("係の通り道: --remote でない係＝main・--remote＝remote-<lane>（runner-lock の鍵の名と同じ読み）・名簿は固定の10（脚ごとに名を作らない）", () => {
    assert.equal(matMissLaneOf(false), "main"); assert.equal(matMissLaneOf(false, "2"), "main");
    assert.equal(matMissLaneOf(true), "remote-1"); assert.equal(matMissLaneOf(true, "2"), "remote-2"); assert.equal(matMissLaneOf(true, " 3 "), "remote-3");
    for (const bad of ["0", "10", "x", "", null]) assert.equal(matMissLaneOf(true, bad), "remote-1", String(bad));
    const laneOfLock = (lock: string) => (lock === "run.lock" ? "main" : lock.replace(/^run-(remote-\d)\.lock$/, "$1"));
    for (const [remote, lane] of [[false, undefined], [true, undefined], [true, "1"], [true, "2"], [true, "9"], [true, "x"]] as Array<[boolean, string | undefined]>) {
      assert.equal(laneOfLock(lockNameOf(remote, lane)), matMissLaneOf(remote, lane), `${lockNameOf(remote, lane)}`);
    }
    for (const l of WATCHED_LOCKS) assert.ok(MATMISS_LEG_LANES.includes(laneOfLock(l)), `見張る鍵 ${l} の通り道が名簿にある`);
    assert.deepEqual(MATMISS_LEG_METRICS, MATMISS_LEG_LANES.map(matMissLegMetricOf));
    assert.equal(new Set(MATMISS_LEG_METRICS).size, 10);
  });

  await t("1晩1通り道の行（純関数）: 前の行の脚は残し同じ label は上書き・value＝欠けた脚・n＝脚・前の行の形が違えば空から・別の晩の脚は入れない", () => {
    const L = (label: string, skip: number, miss: Record<string, number>, night = "2026-12-27") => matMissLegRowOf({ label, job: label, night, file: { day: "2026-12-27", skip, byProblem: miss }, ranIds: Object.keys(miss) })!;
    const r1 = matMissLaneRowOf({ lane: "main", night: "2026-12-27", prev: null, legs: [L("a", 2, { q1: 2 })], nowIso: "t1" });
    assert.deepEqual({ day: r1.day, scope: r1.scope, value: r1.value, n: r1.n, keys: Object.keys(r1.detail.legs), lane: r1.detail.lane, at: r1.detail.at, source: r1.source }, { day: "2026-12-27", scope: "all", value: 1, n: 1, keys: ["a"], lane: "main", at: "t1", source: MATMISS_LEG_SOURCE });
    assert.equal(r1.detail.legs.a.skip, 2); assert.equal(r1.detail.legs.a.problems, 1); assert.deepEqual(r1.detail.legs.a.miss, { q1: 2 });
    const r2 = matMissLaneRowOf({ lane: "main", night: "2026-12-27", prev: JSON.parse(JSON.stringify(r1.detail)), legs: [L("b", 0, {}), L("a", 0, {})], nowIso: "t2" });
    assert.deepEqual(Object.keys(r2.detail.legs).sort(), ["a", "b"]); assert.equal(r2.value, 0, "a を流し直して欠け 0＝上書き"); assert.equal(r2.n, 2);
    for (const bad of [null, "x", [], { legs: "x" }, { legs: [1] }, { legs: { "": {}, z: 3 } }]) assert.equal(matMissLaneRowOf({ lane: "main", night: "2026-12-27", prev: bad, legs: [L("a", 1, { q1: 1 })], nowIso: "t" }).n, 1, JSON.stringify(bad));
    const other = matMissLaneRowOf({ lane: "main", night: "2026-12-27", prev: null, legs: [L("a", 1, { q1: 1 }), L("z", 1, { q1: 1 }, "2026-12-26")], nowIso: "t" });
    assert.deepEqual(Object.keys(other.detail.legs), ["a"], "別の晩の脚は入れない（書く側が晩ごとに分ける）");
  });

  await t("判定する晩: JST 4時（晩の始まり22時から6時間）からその晩・それまでと昼は前の晩", () => {
    assert.equal(judgedMatMissNight(J("2026-12-28T06:41:00")), "2026-12-27", "朝の流れの点検は昨晩");
    assert.equal(judgedMatMissNight(J("2026-12-28T04:00:00")), "2026-12-27");
    assert.equal(judgedMatMissNight(J("2026-12-28T03:59:00")), "2026-12-26", "晩の途中の早い時刻は前の晩");
    assert.equal(judgedMatMissNight(J("2026-12-28T15:41:00")), "2026-12-27", "昼は昨晩");
    assert.equal(judgedMatMissNight(J("2026-12-28T23:00:00")), "2026-12-27", "次の晩が始まってすぐも昨晩");
    assert.equal(judgedMatMissNight(J("2026-12-29T04:30:00")), "2026-12-28");
    assert.equal(judgedMatMissNight(J("2027-01-01T05:00:00")), "2026-12-31", "年をまたぐ");
  });

  await t("晩の数え: 同じ写しの日に欠けた脚と欠けずに流れた脚＝片方だけ・全部欠けた・1本だけ・書き方の例だけは作れない物・別の写しの日・別の晩は混ぜない", () => {
    const f = fact([
      // 12/26 の rt-main-1226-m の形: 先に流れた main の脚だけ欠け、後の全部 on の脚は欠け 0
      leg({ label: "rt-main-1227-m", ranIds: ["q719", "q665", "q100", "q144"], miss: { q719: 2, q665: 1, q144: 1 }, missNames: { q719: { match_conductor_focus: 2 } } }),
      leg({ label: "rt-on-1227-m", ranIds: ["q719", "q665", "q100"], miss: {} }),
      // LLM の答え次第の読み: どの脚でも欠けた
      leg({ label: "tml-off-1227", ranIds: ["q144", "q167"], miss: { q144: 1, q167: 1 } }),
      leg({ label: "tml-on-1227", ranIds: ["q144", "q167"], miss: { q144: 2, q167: 1 }, missNames: { q167: { takeuchi_compose_examples: 1 } } }),
      // 書き方の例だけ欠けた片方＝作れない物（数えない）・名の無い古い行は作れない物に分けない
      leg({ label: "nfe1227-off", ranIds: ["q800", "q801"], miss: { q800: 1, q801: 1 }, missNames: { q800: { takeuchi_compose_examples: 1 } } }),
      leg({ label: "nfe1227-on", ranIds: ["q800", "q801"], miss: {} }),
      // 1本だけ流れて欠けた・失敗の行（流れた問題に入らない）は欠けずに流れた脚に数えない
      leg({ label: "epf1227-oa-off", ranIds: ["q5"], miss: { q5: 1, q6: 1 } }),
      leg({ label: "epf1227-oa-on", ranIds: [], miss: {} }),
      // 別の写しの日（夜の基準の日を使う確かめ直し）は混ぜない
      leg({ label: "x-cf", snapDay: "2026-12-26", ranIds: ["q719"], miss: {} }),
      // 別の晩は数えない
      leg({ label: "rt-main-1226-m", night: "2026-12-26", ranIds: ["q1"], miss: { q1: 1 } }),
      leg({ label: "rt-on-1226-m", night: "2026-12-26", ranIds: ["q1"], miss: {} }),
    ]);
    const tl = matMissNightTally(f, "2026-12-27");
    assert.equal(tl.legs, 9); assert.equal(tl.missLegs, 5);
    assert.deepEqual(tl.oneLeg.map((p) => p.id), ["q665", "q719", "q801"]);
    assert.deepEqual(tl.oneLeg.find((p) => p.id === "q719"), { snapDay: "2026-12-27", id: "q719", missed: ["rt-main-1227-m"], clean: ["rt-on-1227-m"] }, "別の写しの日の x-cf は相手にしない");
    assert.deepEqual(tl.unmakeable.map((p) => p.id), ["q800"]);
    assert.equal(tl.allLegs, 2, "q144（3脚で欠けた）・q167（2脚）");
    assert.equal(tl.single, 2, "q5・q6（相手の脚は流していない・失敗）");
    assert.equal(PREP_UNMAKEABLE_READS.has("takeuchi_compose_examples") && !PREP_UNMAKEABLE_READS.has("match_conductor_focus"), true);
    // 欠けた読みに書き方の例と近い番の両方がある＝作れる物が入っている＝赤に数える
    const mixed = matMissNightTally(fact([leg({ label: "a", ranIds: ["q1"], miss: { q1: 2 }, missNames: { q1: { takeuchi_compose_examples: 1, match_conductor_focus: 1 } } }), leg({ label: "b", ranIds: ["q1"] })]), "2026-12-27");
    assert.deepEqual(mixed.oneLeg.map((p) => p.id), ["q1"]); assert.equal(mixed.unmakeable.length, 0);
    // 写しの日の分からない脚どうしは「?」で1つにまとめる
    const unk = matMissNightTally(fact([leg({ label: "a", snapDay: null, ranIds: ["q1"], miss: { q1: 1 } }), leg({ label: "b", snapDay: null, ranIds: ["q1"] })]), "2026-12-27");
    assert.deepEqual(unk.oneLeg, [{ snapDay: null, id: "q1", missed: ["a"], clean: ["b"] }]);
  });

  await t("流れの点検の判定: 片方の脚だけ 0＝緑・あれば赤（例と数）・行の無い晩・読めない・読んでいない＝？・途中の晩は印", () => {
    const at = J("2026-12-28T06:41:00");
    const two = (miss: Record<string, number>) => fact([leg({ label: "spco-off-1227", ranIds: ["q1", "q2"], miss }), leg({ label: "spco-on-1227", ranIds: ["q1", "q2"] })]);
    const g = matMissOneLegVerdict(two({}), at);
    assert.equal(g.state, "ok"); assert.match(g.why, /^12\/27 の晩（途中・JST 12時まで増える）: 片方の脚だけ欠けた問題 0・脚 2本（依頼 2）・欠けた脚 0・どの脚でも欠けた 0問（下ごしらえで作れない物の候補）・1本だけ流れて欠けた 0問$/);
    // 12/27 の spco-off-1227 の形: 先に流れた off の脚だけ欠けた
    const b = matMissOneLegVerdict(two({ q1: 3, q2: 1 }), at);
    assert.equal(b.state, "bad");
    assert.match(b.why, /片方の脚だけ欠けた問題 2（線 0・q1（欠け spco-off-1227／あり spco-on-1227・写し 12\/27）・q2（欠け spco-off-1227／あり spco-on-1227・写し 12\/27））＝先に流れた脚だけ材料が無い・脚 2本/);
    const six = ["q1", "q2", "q3", "q4", "q5", "q6"];
    const many = matMissOneLegVerdict(fact([leg({ label: "a", ranIds: six, miss: Object.fromEntries(six.map((x) => [x, 1])) }), leg({ label: "b", ranIds: six })]), at);
    assert.match(many.why, /片方の脚だけ欠けた問題 6（.*ほか2）/);
    // 作れない物だけ＝緑（数は出す）
    const u = matMissOneLegVerdict(fact([leg({ label: "a", ranIds: ["q1"], miss: { q1: 1 }, missNames: { q1: { takeuchi_compose_examples: 1 } } }), leg({ label: "b", ranIds: ["q1"] })]), at);
    assert.equal(u.state, "ok"); assert.match(u.why, /片方だけでも欠けた読みが書き方の例だけ 1問（作れない物・数えない）/);
    // 晩の鍵の切れ目（次の日の JST 12時）までは昼の組も入る＝途中・切れ目の後は途中の印なし
    assert.match(matMissOneLegVerdict(two({}), J("2026-12-28T11:59:00")).why, /^12\/27 の晩（途中・JST 12時まで増える）: /);
    assert.doesNotMatch(matMissOneLegVerdict(two({}), J("2026-12-28T12:00:00")).why, /途中/);
    // 行の無い晩
    const none = matMissOneLegVerdict(fact([leg({ label: "a", night: "2026-12-25" })]), at);
    assert.equal(none.state, "unknown"); assert.match(none.why, /^12\/27 の晩: 脚ごとの欠けの行（exam_matmiss:leg）が無い（.*）・行のある一番新しい晩 12\/25$/);
    assert.match(matMissOneLegVerdict({ nights: [], legs: [] }, at).why, /行はまだ1本も無い$/);
    assert.deepEqual(matMissOneLegVerdict(null, at), { state: "unknown", why: "quality_daily（exam_matmiss:leg）を読めない" });
    assert.deepEqual(matMissOneLegVerdict(undefined, at), { state: "unknown", why: "読んでいない" });
  });

  await t("DB の行（1晩1通り道・detail.legs）を流れの点検の形に: 形の違う行と脚は飛ばす・? の欠けは外す・晩は新しい順・前の形（scope＝脚の label）の行は読まない・同じ晩の同じ脚は at の新しい方・書く形と読む形がずれない", () => {
    const rows = [
      { day: "2026-12-26", metric: "exam_matmiss:leg:main", detail: { lane: "main", legs: { a: { job: "a", snapDay: "2026-12-26", ranIds: ["q1", 3, ""], miss: { q1: 2, "?": 1, q2: 0 }, missNames: { q1: { match_conductor_focus: 2 }, q2: { x: -1 } } } } } },
      { day: "2026-12-27", metric: "exam_matmiss:leg:main", detail: { legs: { b: null, c: {}, "": { ranIds: ["q1"] }, d: { snapDay: "昨日", ranIds: "q1", miss: [1] } } } },
      { day: "12/27", metric: "exam_matmiss:leg:main", detail: { legs: { e: {} } } }, { day: "2026-12-27", detail: null }, { day: "2026-12-27", detail: { legs: [1] } }, null, "x", [],
      // 前の形（scope＝脚の label・detail が脚1つ）＝読まない（CHECK に弾かれて DB には1行も入っていない）
      { day: "2026-12-27", metric: "exam_matmiss:leg", scope: "tml-off-1227", detail: { job: "tml-off-1227", snapDay: "2026-12-27", ranIds: ["q1"], miss: { q1: 1 } } },
    ];
    const f = matMissLegsFactOf(rows as unknown[]);
    assert.deepEqual(f.nights, ["2026-12-27", "2026-12-26"]);
    assert.deepEqual(f.legs.map((l) => l.label), ["a", "c", "d"]);
    assert.deepEqual(f.legs[0], { night: "2026-12-26", label: "a", job: "a", snapDay: "2026-12-26", ranIds: ["q1"], miss: { q1: 2 }, missNames: { q1: { match_conductor_focus: 2 } } });
    assert.deepEqual(f.legs[1], { night: "2026-12-27", label: "c", job: null, snapDay: null, ranIds: [], miss: {}, missNames: {} });
    assert.deepEqual(f.legs[2].ranIds, []); assert.equal(f.legs[2].snapDay, null); assert.deepEqual(f.legs[2].miss, {});
    assert.deepEqual(matMissLegsFactOf("x" as unknown as unknown[]), { nights: [], legs: [] });
    // 同じ晩の同じ脚が2つの通り道の行にある（係を替えて流し直した）: 脚の at が新しい方・晩が違えば別の脚
    const two = matMissLegsFactOf([
      { day: "2026-12-27", metric: "exam_matmiss:leg:main", detail: { legs: { x: { at: "2026-12-27T14:00:00.000Z", ranIds: ["q1"], miss: { q1: 1 } } } } },
      { day: "2026-12-27", metric: "exam_matmiss:leg:remote-1", detail: { legs: { x: { at: "2026-12-27T15:00:00.000Z", ranIds: ["q1"], miss: {} } } } },
      { day: "2026-12-26", metric: "exam_matmiss:leg:main", detail: { legs: { x: { at: "2026-12-26T15:00:00.000Z", ranIds: ["q1"], miss: { q1: 1 } } } } },
    ]);
    assert.equal(two.legs.length, 2);
    assert.deepEqual(two.legs.find((l) => l.night === "2026-12-27")!.miss, {}, "at の新しい方（remote-1 の流し直し）");
    // 書く側の行をそのまま読む側に通すと同じ数（書く形と読む形がずれない）・通り道を分けて書いても同じ
    const w = matMissLegRowOf({ label: "spco-off-1227", job: "spco-off-1227", night: "2026-12-27", file: { day: "2026-12-27", skip: 2, byProblem: { q1: 2 }, byProblemName: { q1: { match_conductor_focus: 2 } } }, ranIds: ["q1"] })!;
    const c = matMissLegRowOf({ label: "spco-on-1227", job: "spco-on-1227", night: "2026-12-27", file: { day: "2026-12-27", skip: 0, byProblem: {} }, ranIds: ["q1"] })!;
    const one = matMissLaneRowOf({ lane: "main", night: "2026-12-27", prev: null, legs: [w, c], nowIso: "t" });
    assert.deepEqual(matMissNightTally(matMissLegsFactOf([JSON.parse(JSON.stringify(one))]), "2026-12-27").oneLeg.map((p) => p.id), ["q1"]);
    const split = [matMissLaneRowOf({ lane: "main", night: "2026-12-27", prev: null, legs: [w], nowIso: "t" }), matMissLaneRowOf({ lane: "remote-1", night: "2026-12-27", prev: null, legs: [c], nowIso: "t" })];
    assert.deepEqual(matMissNightTally(matMissLegsFactOf(JSON.parse(JSON.stringify(split)) as unknown[]), "2026-12-27").oneLeg.map((p) => p.id), ["q1"]);
  });

  await t("DB の読み: quality_daily の通り道の名簿の名（exam_matmiss:leg:main・remote-1〜9）・scope all・判定する晩とその前の3晩・頁で全部・読めなければ null", async () => {
    const calls: Array<{ table: string; cols: string; inn: Array<[string, unknown]>; eq: Array<[string, unknown]>; gte: Array<[string, unknown]>; order: string[]; range: Array<[number, number]> }> = [];
    const fake = (o: { rows?: unknown[]; err?: boolean }) => ({
      from: (table: string) => {
        const c = { table, cols: "", inn: [] as Array<[string, unknown]>, eq: [] as Array<[string, unknown]>, gte: [] as Array<[string, unknown]>, order: [] as string[], range: [] as Array<[number, number]> };
        calls.push(c);
        const q = {
          select: (cols: string) => { c.cols = cols; return q; },
          in: (k: string, v: unknown) => { c.inn.push([k, v]); return q; },
          eq: (k: string, v: unknown) => { c.eq.push([k, v]); return q; },
          gte: (k: string, v: unknown) => { c.gte.push([k, v]); return q; },
          order: (k: string) => { c.order.push(k); return q; },
          range: (a: number, b: number) => { c.range.push([a, b]); return Promise.resolve(o.err ? { data: null, error: { message: "boom" } } : { data: (o.rows ?? []).slice(a, b + 1), error: null }); },
        };
        return q;
      },
    }) as unknown as SupabaseClient;
    const at = J("2026-12-28T06:41:00");
    const rows = [{ day: "2026-12-27", metric: "exam_matmiss:leg:main", detail: { lane: "main", legs: { a: { ranIds: ["q1"], miss: { q1: 1 }, snapDay: "2026-12-27" }, b: { ranIds: ["q1"], snapDay: "2026-12-27" } } } }];
    const f = await matMissLegFacts(fake({ rows }), at);
    assert.equal(calls.length, 1, "DB の読みは1回（行が頁より少ない）");
    assert.equal(calls[0].table, "quality_daily"); assert.equal(calls[0].cols, "day, metric, detail");
    assert.deepEqual(calls[0].inn, [["metric", [...MATMISS_LEG_METRICS]]]);
    assert.ok(!(calls[0].inn[0][1] as string[]).includes(MATMISS_LEG_METRIC), "前の形の名（頭だけ）は読まない");
    assert.deepEqual(calls[0].eq, [["scope", "all"]]);
    assert.deepEqual(calls[0].gte, [["day", "2026-12-24"]], `判定する晩 12/27 とその前の ${MATMISS_READ_NIGHTS - 1}晩`);
    assert.deepEqual(calls[0].order, ["day", "id"]); assert.equal(calls[0].range[0][0], 0, "頁で読む（range）");
    assert.equal(matMissOneLegVerdict(f, at).state, "bad");
    assert.equal(await matMissLegFacts(fake({ err: true }), at), null);
  });

  await t("係の配線: 作業ツリーを合わせた直後に始めた時を置き、finish で exam_runs の後・知らせの前に集めて書く（止めるスイッチ・下ごしらえの前）", () => {
    const src = readFileSync(join(__dirname, "..", "..", "exam-conductor.ts"), "utf8").replace(/\r\n/g, "\n");
    const why = (s: string): string | null => {
      const fin = s.indexOf("function finish(j: ExamJob & { file: string }");
      const finEnd = s.indexOf("\n}\n", fin);
      if (fin < 0 || finEnd < 0) return "finish が無い";
      const body = s.slice(fin, finEnd);
      const up = body.indexOf("upsertExamRun("), skipped = body.indexOf("DBへの保存を飛ばしました", up), col = body.indexOf("collectJobMatMissLegs("), wr = body.indexOf("writeMatMissLegs("), notify = body.indexOf("📣 知らせる");
      if (col < 0 || wr < 0) return "finish で集めて書いていない";
      if (!(up >= 0 && skipped > up && col > skipped && wr > col && notify > wr)) return `並び（exam_runs ${up}・その終わり ${skipped}・集め ${col}・書き ${wr}・知らせ ${notify}）`;
      // 書く通り道は係の起動の --remote と --lane から（係の鍵 lockNameOf と同じ読み・脚の label を通り道にしない）
      const laneAt = body.indexOf('const lane = matMissLaneOf(flag("remote"), arg("lane") || undefined);');
      if (laneAt < 0 || laneAt > wr || !body.includes("writeMatMissLegs(db() as never, legs.rows, lane)")) return "書く通り道を係の起動（--remote・--lane）から読んでいない";
      if (!s.includes('const REMOTE_ONLY = flag("remote");') || !s.includes('const RUN_LOCK = join(ROOT, rl.lockNameOf(REMOTE_ONLY, arg("lane") || undefined));')) return "係の鍵の読み（lockNameOf）が変わった＝書く通り道の読みを見直す";
      if (!/const t0 = runStartMs\.get\(j\.label\);\n\s+runStartMs\.delete\(j\.label\);\n\s+if \(t0 != null && j\.cwd && matMissLegsOn\(process\.env\)\)/.test(body)) return "始めた時と止めるスイッチの読みが無い";
      if (s.split("runStartMs.set(j.label, Date.now());").length - 1 !== 1) return "始めた時を置く所が1つでない";
      const run = s.indexOf("async function runJob(j: ExamJob & { file: string })");
      const sync = s.indexOf("syncExamWorktree(j.cwd", run), set = s.indexOf("runStartMs.set(j.label, Date.now());", run), prep = s.indexOf("await nearPrepInRun(j", run);
      if (!(run >= 0 && sync > run && set > sync && prep > set)) return `runJob の並び（合わせ ${sync}・始めた時 ${set}・下ごしらえ ${prep}）`;
      return null;
    };
    assert.equal(why(src), null, String(why(src)));
    // 自分を確かめる: 悪い形を止める
    const fin = src.indexOf("function finish(j: ExamJob & { file: string }");
    assert.match(String(why(src.slice(0, fin) + src.slice(fin).replace("writeMatMissLegs(db() as never, legs.rows, lane)", "Promise.resolve({ ok: true, n: 0 })"))), /集めて書いていない/);
    const setBeforeSync = src.replace("  runStartMs.set(j.label, Date.now());", "").replace("  {\n    const sy = syncExamWorktree(", "  runStartMs.set(j.label, Date.now());\n  {\n    const sy = syncExamWorktree(");
    assert.match(String(why(setBeforeSync)), /runJob の並び/);
    assert.match(String(why(src.replace("if (t0 != null && j.cwd && matMissLegsOn(process.env))", "if (t0 != null && j.cwd)"))), /止めるスイッチ/);
    assert.match(String(why(src.replace('const lane = matMissLaneOf(flag("remote"), arg("lane") || undefined);', 'const lane = "main";'))), /通り道/, "通り道を決め打ちにしたら止める");
    assert.match(String(why(src.replace('rl.lockNameOf(REMOTE_ONLY, arg("lane") || undefined)', 'rl.lockNameOf(REMOTE_ONLY, arg("lane2") || undefined)'))), /通り道の読みを見直す/);
    const twice = src.replace("  const outFile = join(RES, `${j.label}.out.log`);\n  const at = () => new Date().toISOString();\n  // 本番の見張り", "  runStartMs.set(j.label, Date.now());\n  const outFile = join(RES, `${j.label}.out.log`);\n  const at = () => new Date().toISOString();\n  // 本番の見張り");
    assert.match(String(why(twice)), /1つでない/);
    // brain-exam は写しの日と問題ごとの読みの名を書く（係の集めが読む形）
    const be = readFileSync(join(__dirname, "..", "..", "brain-exam.ts"), "utf8");
    assert.ok(be.includes('day: (process.env.EXAM_DB_SNAPSHOT_DAY ?? "").trim() || snapshotDay(Date.now()), ...mergeMatMiss(matMissPrev, { skip: dbSnap.skip, keyed: dbSnap.skipKeyed, byProblem: dbSnap.skipKeyedByProblem, byProblemName: dbSnap.skipKeyedByProblemName })'));
    // 流れの点検の行と止まりの型の表
    assert.ok(readFileSync(join(__dirname, "..", "improve-flow-bottlenecks.ts"), "utf8").includes("judge: (f) => matMissOneLegVerdict(f.matMissLegs, f.nowMs),"));
    assert.ok(/\n\s+exam_matmiss_one_leg: "not_shipped",/.test(readFileSync(join(__dirname, "..", "stall-types.ts"), "utf8").replace(/\r\n/g, "\n")));
  });

  await t("名前の付き方の守り: 依頼の下ごしらえの名前は全部脚に数えない・表の脚の名前（-m/-a/-g/-x）", () => {
    // exam-near-prep の名前を変えたら isAuxLegLabel も変える（外し漏れると下ごしらえの欠けが片方の脚だけの赤に入る）
    for (let k = 0; k < 4; k++) assert.equal(isAuxLegLabel(jobPrepLabelOf("lbl", k)), true, jobPrepLabelOf("lbl", k));
    const tbl = readFileSync(join(__dirname, "..", "..", "realmiss-table-run.ts"), "utf8");
    assert.ok(tbl.includes('(["m", "a", "g", "x"] as const).map((k) => `${label}-${k}`)'), "表の脚の名前が変わった＝jobLegLabelsOf の前提を見直す");
  });

  console.log(`exam-matmiss-legs ok ${n}`);
})().catch((e) => { console.error(e); process.exitCode = 1; });
