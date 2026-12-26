// npx tsx scripts/lib/__tests__/exam-matmiss-legs.test.ts — 脚ごとの鍵が要る読みの欠けの記録（係が quality_daily へ）と「片方の脚だけ欠けた問題」の判定
//   （#1698 頼み5・2026-12-27 作業員W2・DB は偽物・LLM なし）
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  cmdLabelsOf, collectJobMatMissLegs, isAuxLegLabel, jobLegLabelsOf, judgedMatMissNight, MATMISS_LEG_METRIC, MATMISS_LEG_SOURCE, MATMISS_READ_NIGHTS, matMissLegFacts,
  matMissLegRowOf, matMissLegsFactOf, matMissLegsLogLine, matMissLegsOn, matMissNightTally, matMissOneLegVerdict, PREP_UNMAKEABLE_READS, ranIdsOfJsonl, writeMatMissLegs,
  type MatMissLeg, type MatMissLegsFact,
} from "../exam-matmiss-legs";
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

  await t("1つの脚の行: value＝欠けた回・n＝欠けた問題（? は数えず unknown へ）・写しの日は file.day が先・形の違う物は null", () => {
    const file = { at: "2026-12-27T14:00:00.000Z", day: "2026-12-27", skip: 7, keyed: { match_conductor_focus: 5, takeuchi_compose_examples: 2 }, byProblem: { q1: 4, q2: 2, "?": 1, q9: 0 }, byProblemName: { q1: { match_conductor_focus: 4 }, q2: { takeuchi_compose_examples: 2 }, "?": { match_conductor_focus: 1 } } };
    const r = matMissLegRowOf({ label: "tml-off-1227", job: "tml-off-1227", night: "2026-12-27", file, ranIds: ["q1", "q2", "q3", "q1"], snapDayFallback: "2026-12-26" })!;
    assert.deepEqual(r, {
      day: "2026-12-27", metric: MATMISS_LEG_METRIC, scope: "tml-off-1227", value: 7, n: 2, source: MATMISS_LEG_SOURCE,
      detail: { job: "tml-off-1227", snapDay: "2026-12-27", at: "2026-12-27T14:00:00.000Z", ran: 3, ranIds: ["q1", "q2", "q3"], miss: { q1: 4, q2: 2 }, missNames: { q1: { match_conductor_focus: 4 }, q2: { takeuchi_compose_examples: 2 } }, unknown: 1, keyed: { match_conductor_focus: 5, takeuchi_compose_examples: 2 } },
    });
    // 12/27 より前の brain-exam（day・byProblemName が無い）: 写しの日は依頼の env の日・読みの名は空
    const old = matMissLegRowOf({ label: "a", job: "a", night: "2026-12-26", file: { skip: 3, byProblem: { q5: 3 } }, ranIds: [], snapDayFallback: "2026-12-26" })!;
    assert.equal(old.detail.snapDay, "2026-12-26"); assert.deepEqual(old.detail.missNames, {}); assert.equal(old.n, 1); assert.equal(old.detail.at, null);
    // 欠け 0 の脚も行にする（欠けずに流れた脚＝片方の脚だけを見分ける相手）
    const zero = matMissLegRowOf({ label: "b", job: "b", night: "2026-12-27", file: { at: "x", skip: 0, keyed: {}, byProblem: {} }, ranIds: ["q1"] })!;
    assert.equal(zero.value, 0); assert.equal(zero.n, 0); assert.equal(zero.detail.snapDay, null, "日が分からなければ null（作らない）");
    // 悪い形
    for (const bad of [null, [], "x", 3]) assert.equal(matMissLegRowOf({ label: "a", job: "a", night: "2026-12-27", file: bad, ranIds: [] }), null, String(bad));
    assert.equal(matMissLegRowOf({ label: "", job: "a", night: "2026-12-27", file, ranIds: [] }), null);
    assert.equal(matMissLegRowOf({ label: "a", job: "a", night: "12/27", file, ranIds: [] }), null);
    const weird = matMissLegRowOf({ label: "a", job: "a", night: "2026-12-27", file: { skip: "x", day: "昨日", byProblem: { q1: "2", q2: -1, q3: "y" }, byProblemName: [1], keyed: null }, ranIds: [3, "", "q1"] as unknown as string[], snapDayFallback: "bad" })!;
    assert.equal(weird.value, 0); assert.deepEqual(weird.detail.miss, { q1: 2 }); assert.deepEqual(weird.detail.missNames, {}); assert.equal(weird.detail.snapDay, null); assert.deepEqual(weird.detail.ranIds, ["q1"]);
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
      assert.equal(r.detail.unknown, 1); assert.equal(r.n, 2); assert.equal(r.value, 4);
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
      assert.deepEqual(got.rows.map((r) => r.scope), ["rt-main-1227-a", "rt-main-1227-m"], "読めないファイル（-x）と下ごしらえの脚は書かない");
      assert.deepEqual(got.stale, ["rt-main-1227-g"], "前の回の残り（依頼を始める前に書かれた）は書かない");
      const m = got.rows.find((r) => r.scope === "rt-main-1227-m")!;
      assert.equal(m.day, nightKeyOf(t0), "晩は依頼を始めた時の鍵（JST 12時切り）");
      assert.deepEqual(m.detail.ranIds, ["q1", "q2"]); assert.equal(m.detail.snapDay, "2026-12-27"); assert.equal(m.detail.job, "rt-main-1227");
      const a = got.rows.find((r) => r.scope === "rt-main-1227-a")!;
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

  await t("書く: quality_daily に upsert（day,metric,scope）・行が無ければ呼ばない・失敗は ok=false", async () => {
    const calls: Array<{ table: string; rows: unknown[]; opt: unknown }> = [];
    const fake = (err: string | null) => ({ from: (table: string) => ({ upsert: async (rows: unknown[], opt: unknown) => { calls.push({ table, rows, opt }); return { error: err ? { message: err } : null }; } }) }) as unknown as SupabaseClient;
    const row = matMissLegRowOf({ label: "a", job: "a", night: "2026-12-27", file: { skip: 1, byProblem: { q1: 1 } }, ranIds: ["q1"] })!;
    assert.deepEqual(await writeMatMissLegs(fake(null), [row]), { ok: true, n: 1 });
    assert.equal(calls[0].table, "quality_daily"); assert.deepEqual(calls[0].opt, { onConflict: "day,metric,scope" });
    assert.deepEqual(calls[0].rows, [row]); assert.notEqual(calls[0].rows[0], row, "写しを渡す（呼んだ側の行を書き換えさせない）");
    assert.deepEqual(await writeMatMissLegs(fake("RLS"), [row]), { ok: false, n: 0, error: "RLS" });
    const before = calls.length;
    assert.deepEqual(await writeMatMissLegs(fake(null), []), { ok: true, n: 0 }); assert.equal(calls.length, before, "行が無い時は呼ばない");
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

  await t("DB の行を流れの点検の形に: 形の違う行は飛ばす・? の欠けは外す・晩は新しい順・書く形と読む形がずれない", () => {
    const rows = [
      { day: "2026-12-26", scope: "a", detail: { job: "a", snapDay: "2026-12-26", ranIds: ["q1", 3, ""], miss: { q1: 2, "?": 1, q2: 0 }, missNames: { q1: { match_conductor_focus: 2 }, q2: { x: -1 } } } },
      { day: "2026-12-27", scope: "b", detail: null },
      { day: "12/27", scope: "c", detail: {} }, { day: "2026-12-27", scope: "", detail: {} }, null, "x", [],
      { day: "2026-12-27", scope: "d", detail: { snapDay: "昨日", ranIds: "q1", miss: [1] } },
    ];
    const f = matMissLegsFactOf(rows as unknown[]);
    assert.deepEqual(f.nights, ["2026-12-27", "2026-12-26"]);
    assert.deepEqual(f.legs.map((l) => l.label), ["a", "b", "d"]);
    assert.deepEqual(f.legs[0], { night: "2026-12-26", label: "a", job: "a", snapDay: "2026-12-26", ranIds: ["q1"], miss: { q1: 2 }, missNames: { q1: { match_conductor_focus: 2 } } });
    assert.deepEqual(f.legs[1], { night: "2026-12-27", label: "b", job: null, snapDay: null, ranIds: [], miss: {}, missNames: {} });
    assert.deepEqual(f.legs[2].ranIds, []); assert.equal(f.legs[2].snapDay, null);
    assert.deepEqual(matMissLegsFactOf("x" as unknown as unknown[]), { nights: [], legs: [] });
    // 書く側の行をそのまま読む側に通すと同じ数
    const w = matMissLegRowOf({ label: "spco-off-1227", job: "spco-off-1227", night: "2026-12-27", file: { day: "2026-12-27", skip: 2, byProblem: { q1: 2 }, byProblemName: { q1: { match_conductor_focus: 2 } } }, ranIds: ["q1"] })!;
    const c = matMissLegRowOf({ label: "spco-on-1227", job: "spco-on-1227", night: "2026-12-27", file: { day: "2026-12-27", skip: 0, byProblem: {} }, ranIds: ["q1"] })!;
    const back = matMissLegsFactOf([w, c].map((r) => JSON.parse(JSON.stringify({ day: r.day, scope: r.scope, detail: r.detail }))));
    assert.deepEqual(matMissNightTally(back, "2026-12-27").oneLeg.map((p) => p.id), ["q1"]);
  });

  await t("DB の読み: quality_daily の exam_matmiss:leg だけ・判定する晩とその前の3晩・頁で全部・読めなければ null", async () => {
    const calls: Array<{ table: string; cols: string; eq: Array<[string, unknown]>; gte: Array<[string, unknown]>; order: string[]; range: Array<[number, number]> }> = [];
    const fake = (o: { rows?: unknown[]; err?: boolean }) => ({
      from: (table: string) => {
        const c = { table, cols: "", eq: [] as Array<[string, unknown]>, gte: [] as Array<[string, unknown]>, order: [] as string[], range: [] as Array<[number, number]> };
        calls.push(c);
        const q = {
          select: (cols: string) => { c.cols = cols; return q; },
          eq: (k: string, v: unknown) => { c.eq.push([k, v]); return q; },
          gte: (k: string, v: unknown) => { c.gte.push([k, v]); return q; },
          order: (k: string) => { c.order.push(k); return q; },
          range: (a: number, b: number) => { c.range.push([a, b]); return Promise.resolve(o.err ? { data: null, error: { message: "boom" } } : { data: (o.rows ?? []).slice(a, b + 1), error: null }); },
        };
        return q;
      },
    }) as unknown as SupabaseClient;
    const at = J("2026-12-28T06:41:00");
    const rows = [{ day: "2026-12-27", scope: "a", detail: { ranIds: ["q1"], miss: { q1: 1 }, snapDay: "2026-12-27" } }, { day: "2026-12-27", scope: "b", detail: { ranIds: ["q1"], snapDay: "2026-12-27" } }];
    const f = await matMissLegFacts(fake({ rows }), at);
    assert.equal(calls.length, 1, "DB の読みは1回（行が頁より少ない）");
    assert.equal(calls[0].table, "quality_daily"); assert.equal(calls[0].cols, "day, scope, detail");
    assert.deepEqual(calls[0].eq, [["metric", MATMISS_LEG_METRIC]]);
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
    assert.match(String(why(src.slice(0, fin) + src.slice(fin).replace("writeMatMissLegs(db() as never, legs.rows)", "Promise.resolve({ ok: true, n: 0 })"))), /集めて書いていない/);
    const setBeforeSync = src.replace("  runStartMs.set(j.label, Date.now());", "").replace("  {\n    const sy = syncExamWorktree(", "  runStartMs.set(j.label, Date.now());\n  {\n    const sy = syncExamWorktree(");
    assert.match(String(why(setBeforeSync)), /runJob の並び/);
    assert.match(String(why(src.replace("if (t0 != null && j.cwd && matMissLegsOn(process.env))", "if (t0 != null && j.cwd)"))), /止めるスイッチ/);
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
