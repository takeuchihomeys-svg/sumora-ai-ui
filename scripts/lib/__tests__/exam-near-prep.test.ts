// npx tsx scripts/lib/__tests__/exam-near-prep.test.ts — 本物の外れの表の近い番の頼みの下ごしらえ（#1698・2026-12-25 作業員W2・一時の置き場だけ・DB なし・LLM なし・網なし）
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  countsText, decideNearPrep, markNearRan, movePrepResults, NEAR_PREP_RESULTS_SUBDIR, NEAR_PREP_SAFETY_USD, NEAR_RAN_DIR, nearPrepArgv, nearPrepEnv, nearPrepMaxMin, nearPrepMin, nearPrepMode,
  nearPrepSides, pendingByName, prepLabelOf, prepSideLine, ranFromNotes, readNearRan, readPrepOutcome, snapDayOf,
} from "../exam-near-prep";
import { installDbSnapshot } from "../exam-frozen-input";

let n = 0;
const t = async (name: string, f: () => void | Promise<void>) => { await f(); n++; console.log(`ok ${name}`); };

(async () => {
  await t("スイッチ: 既定 on・off／shadow・最小 1・両方の env・長さ 45分", () => {
    assert.equal(nearPrepMode({}), "on"); assert.equal(nearPrepMode({ EXAM_NEAR_PREP: " OFF " }), "off"); assert.equal(nearPrepMode({ EXAM_NEAR_PREP: "shadow" }), "shadow");
    assert.equal(nearPrepMin({}), 1); assert.equal(nearPrepMin({ EXAM_NEAR_PREP_MIN: "5" }), 5); assert.equal(nearPrepMin({ EXAM_NEAR_PREP_MIN: "0" }), 1); assert.equal(nearPrepMin({ EXAM_NEAR_PREP_MIN: "x" }), 1);
    assert.deepEqual(nearPrepSides({}), ["main", "on"]); assert.deepEqual(nearPrepSides({ EXAM_NEAR_PREP_SIDES: "main" }), ["main"]);
    assert.equal(nearPrepMaxMin({}), 45); assert.equal(nearPrepMaxMin({ EXAM_NEAR_PREP_MAX_MIN: "20" }), 20);
  });
  await t("写しの日: env が先・無ければ JST 4:00 区切り（installDbSnapshot と同じ）", () => {
    assert.equal(snapDayOf({ EXAM_DB_SNAPSHOT_DAY: "2026-12-24" }, Date.parse("2026-12-26T12:00:00+09:00")), "2026-12-24");
    assert.equal(snapDayOf({}, Date.parse("2026-12-25T03:59:00+09:00")), "2026-12-24");
    assert.equal(snapDayOf({}, Date.parse("2026-12-25T04:00:00+09:00")), "2026-12-25");
  });
  await t("決め: main の組は流れていない問題を両方の env で・全部 on の組は自分の env・0問／off／shadow／最小より少ないは流さない", () => {
    const ids = ["q1", "q2", "q3"];
    const d = decideNearPrep({ ids, ran: new Set(["q2"]), day: "2026-12-24", group: "main", env: {} });
    assert.equal(d.run, true); assert.deepEqual(d.unran, ["q1", "q3"]); assert.equal(d.total, 3); assert.deepEqual(d.sides, ["main", "on"]);
    assert.match(d.line, /一度も流れていない問題 2\/3 → 先に LLM を呼ばない回で頼みを作って解く（main の env→全部 on の env・\$0）/);
    assert.deepEqual(decideNearPrep({ ids, ran: new Set(), day: "d", group: "on", env: {} }).sides, ["on"]);
    assert.equal(decideNearPrep({ ids, ran: new Set(ids), day: "d", group: "main", env: {} }).run, false);
    assert.match(decideNearPrep({ ids, ran: new Set(ids), day: "d", group: "main", env: {} }).line, /0\/3 → 要らない/);
    assert.equal(decideNearPrep({ ids, ran: new Set(), day: "d", group: "main", env: { EXAM_NEAR_PREP: "off" } }).run, false);
    const sh = decideNearPrep({ ids, ran: new Set(), day: "d", group: "main", env: { EXAM_NEAR_PREP: "shadow" } });
    assert.equal(sh.run, false); assert.equal(sh.unran.length, 3, "影でも数える");
    assert.equal(decideNearPrep({ ids, ran: new Set(), day: "d", group: "main", env: { EXAM_NEAR_PREP_MIN: "4" } }).run, false);
    assert.deepEqual(decideNearPrep({ ids: ["q1", "q1"], ran: new Set(), day: "d", group: "main", env: {} }).unran, ["q1"], "同じ問題は1つ");
  });
  await t("表の控え: その日の流れ切った回だけ（止まった回・飛ばした回・別の日は数えない・前の版の控えは終わりの番号 0）", () => {
    const got = ranFromNotes([
      { snapDay: "2026-12-24", parts: [{ ids: ["q1", "q2"], completed: true }, { ids: ["q3"], skipped: "上限" }, { ids: ["q4"], completed: false }, { ids: ["q5"], exit: 0 }, { ids: ["q6"], exit: 1 }] },
      { snapDay: "2026-12-23", parts: [{ ids: ["q7"], completed: true }] },
      null,
    ], "2026-12-24");
    assert.deepEqual([...got].sort(), ["q1", "q2", "q5"]);
  });
  await t("env と引数: LLM を呼ばない（probe・録らない）・費用の歯止め・止めるファイル・元の env は変えない・下書きは頼んだ問題だけ", () => {
    const base = { LLM_CASSETTE_PROBE_RECORD: "on", FOO: "1", EXAM_MAX_USD: "3" };
    const e = nearPrepEnv(base, { stopFile: "/tmp/stop" });
    assert.equal(e.LLM_CASSETTE, "probe"); assert.equal(e.LLM_CASSETTE_PROBE_RECORD, "off", "録らない（消すと .env.local の値が戻りうる＝off を入れる）");
    assert.equal(e.EXAM_MAX_USD, NEAR_PREP_SAFETY_USD.toFixed(2)); assert.equal(e.EXAM_STOP_FILE, "/tmp/stop"); assert.equal(e.EXAM_INPUT_DIFF, "off"); assert.equal(e.FOO, "1");
    assert.equal(base.LLM_CASSETTE_PROBE_RECORD, "on", "元の env はそのまま");
    const a = nearPrepArgv({ label: prepLabelOf("rt-main-1225", "on"), ids: ["q1", "q2"], draftIds: ["q2", "q9"] });
    assert.deepEqual(a, ["scripts/brain-exam.ts", "--label=rt-main-1225-prep-on", "--only=q1,q2", "--stage=brain", "--draft-ids=q2", "--no-judge", "--repeat=1", "--conv=auto", "--input-diff=off"]);
    assert.ok(!nearPrepArgv({ label: "x", ids: ["q1"], draftIds: [] }).some((x) => x.startsWith("--draft-ids")));
    assert.ok(!/-(m|a|g|x)$/.test(prepLabelOf("rt-main-1225", "main")), "表の比べ（label-m/-a/-g/-x）に混ざらない名前");
  });

  const root = mkdtempSync(join(tmpdir(), "near-prep-"));
  try {
    await t("印: 書いて読める・おかしな日と問題の id は書かない", () => {
      assert.equal(markNearRan(root, "2026-12-24", "q1", { label: "rt-main-1225-m", keyedMiss: 2 }), true);
      assert.equal(markNearRan(root, "2026-12-24", "../q2", { label: "x", keyedMiss: 0 }), false);
      assert.equal(markNearRan(root, "12/24", "q3", { label: "x", keyedMiss: 0 }), false);
      assert.deepEqual([...readNearRan(root, "2026-12-24")], ["q1"]);
      assert.deepEqual([...readNearRan(root, "2026-12-23")], [], "無い日は空");
      assert.ok(existsSync(join(root, "2026-12-24", NEAR_RAN_DIR, "q1.json")));
    });
    await t("結果の数えと移し: 行・失敗・鍵が要る読み（名前ごと）・費用。0ドルは費用の控えも移す・本当に呼んだら results に残す", () => {
      const rd = join(root, "results"); mkdirSync(rd, { recursive: true });
      writeFileSync(join(rd, "lb-prep-main.jsonl"), [JSON.stringify({ id: "q1" }), JSON.stringify({ id: "q2", error: "cassette_miss" }), "{途中"].join("\n"));
      writeFileSync(join(rd, "lb-prep-main.matmiss.json"), JSON.stringify({ keyed: { match_conductor_focus: 2, takeuchi_compose_examples: 1 }, byProblem: { q1: 2, q2: 1, "?": 4 } }));
      writeFileSync(join(rd, "lb-prep-main.cost.json"), JSON.stringify({ total: { realUsd: 0 } }));
      writeFileSync(join(rd, "lb-prep-mainX.jsonl"), "{}");
      const o = readPrepOutcome(rd, "lb-prep-main");
      assert.deepEqual({ rows: o.rows, errors: o.errors, problems: o.problems, keyedProblems: o.keyedProblems, realUsd: o.realUsd }, { rows: 2, errors: 1, problems: 2, keyedProblems: 2, realUsd: 0 });
      assert.equal(countsText(o.keyed), "match_conductor_focus 2・takeuchi_compose_examples 1");
      const line = prepSideLine("main", o, { secs: 12, code: 0, timedOut: false, asked: 3 });
      assert.match(line, /^下ごしらえ（main の env）: 3問を頼んで 2問が流れた・結果の行 2（失敗 1）・12秒・終わりの番号 0・控えが無かった鍵が要る読み 3回 2問/);
      const mv = movePrepResults(rd, "lb-prep-main", { keepCost: false });
      assert.deepEqual(mv.moved.sort(), ["lb-prep-main.cost.json", "lb-prep-main.jsonl", "lb-prep-main.matmiss.json"]);
      assert.ok(existsSync(join(rd, "lb-prep-mainX.jsonl")), "名前の続く別の label は移さない");
      assert.ok(existsSync(join(rd, NEAR_PREP_RESULTS_SUBDIR, "lb-prep-main.jsonl")) && !existsSync(join(rd, "lb-prep-main.jsonl")));
      writeFileSync(join(rd, "lb-prep-on.jsonl"), "{}"); writeFileSync(join(rd, "lb-prep-on.cost.json"), JSON.stringify({ total: { realUsd: 0.01 } }));
      const mv2 = movePrepResults(rd, "lb-prep-on", { keepCost: (readPrepOutcome(rd, "lb-prep-on").realUsd ?? 0) > 0 });
      assert.deepEqual(mv2.kept, ["lb-prep-on.cost.json"], "本当に呼んだ額は晩の費用の数えから隠さない");
    });

    // ④ 新しい表の最初の晩: 下ごしらえ（レーン A）→ 解く → main（レーン B）・全部 on（レーン A）とも鍵が要る読みの欠けが 0
    await t("下ごしらえ→解く→main と全部 on の両方で欠け 0（別のレーンでも当たる）・直す前の形（下ごしらえなし・レーンごとの鍵）は欠ける", async () => {
      const dir = join(root, "db-snapshot"), day = "2026-12-24";
      const u = "https://x.supabase.co/rest/v1/rpc/match_conductor_focus";
      const ex = ["convA", "pcA", "convB", "pcB"];
      const bodyOf = (pc: string) => JSON.stringify({ query_embedding: "[0.1]", p_before: "2026-12-24T10:00:00Z", p_exclude_conv: "orig", p_exclude_pc: pc, match_count: 30, max_distance: 0.3, p_writer: "takeuchi" });
      const orig = globalThis.fetch; const prevDay = process.env.EXAM_DB_SNAPSHOT_DAY; const prevFree = process.env.EXAM_KEYED_LANE_FREE;
      let net = 0;
      globalThis.fetch = (async () => { net++; return new Response("[]", { status: 401 }); }) as typeof fetch;
      try {
        process.env.EXAM_DB_SNAPSHOT_DAY = day; delete process.env.EXAM_KEYED_LANE_FREE;
        let pid = "q1";
        const st = installDbSnapshot({ dir, excludeIds: () => ex, keyHint: () => pid });
        const keyed = () => Object.values(st.skipKeyed ?? {}).reduce((a, b) => a + b, 0);
        const runSide = async (pc: string, ids: string[], mark: string | null) => {
          const k0 = keyed();
          for (const id of ids) { pid = id; const kb = keyed(); await fetch(u, { method: "POST", body: bodyOf(pc) }); if (mark) markNearRan(dir, day, id, { label: mark, keyedMiss: keyed() - kb }); }
          return keyed() - k0;
        };
        const resolveAll = () => { // exam-near-resolve と同じ: 頼みの名前のまま控えを書いて頼みを消す
          const p = join(dir, day, "pending"); let k = 0;
          for (const f of existsSync(p) ? readdirSync(p) : []) { writeFileSync(join(dir, day, f), JSON.stringify({ status: 200, contentType: "application/json", contentRange: null, body: "[{\"source_key\":\"msg:x\"}]", at: "x", table: "match_conductor_focus" })); unlinkSync(join(p, f)); k++; }
          return k;
        };
        const ids = ["q1", "q2"];
        const d = decideNearPrep({ ids, ran: new Set([...readNearRan(dir, day), ...ranFromNotes([], day)]), day, group: "main", env: {} });
        assert.equal(d.run, true, "新しい表の最初の晩は全部の問題が流れていない");
        assert.equal(await runSide("pcA", d.unran, "rt-main-prep-main"), 2, "下ごしらえ（main の env）で頼みができる");
        assert.equal(await runSide("pcB", d.unran, "rt-main-prep-on"), 2, "全部 on の env（別のレーン）も同じ頼み");
        assert.deepEqual(pendingByName(dir, day), { match_conductor_focus: 2 }, "頼みはレーンに依らない名前で 2つだけ");
        assert.equal(resolveAll(), 2);
        assert.deepEqual(pendingByName(dir, day), {}, "解いた後に残った頼み 0");
        net = 0;
        assert.equal(await runSide("pcB", ids, "rt-main-m"), 0, "main（レーン B）は欠け 0");
        assert.equal(await runSide("pcA", ids, "rt-on-m"), 0, "全部 on（レーン A）も欠け 0");
        assert.equal(net, 0, "控えから返した（公開キーの網に出ない）");
        assert.equal(decideNearPrep({ ids, ran: readNearRan(dir, day), day, group: "on", env: {} }).run, false, "全部 on の組では下ごしらえ要らない");
        // 直す前の形: 下ごしらえなし・レーンごとの鍵（EXAM_KEYED_LANE_FREE=off）・別の日
        process.env.EXAM_DB_SNAPSHOT_DAY = "2026-12-23"; process.env.EXAM_KEYED_LANE_FREE = "off";
        const p0 = join(dir, "2026-12-23", "pending");
        const mainMiss = await runSide("pcA", ids, null);
        for (const f of existsSync(p0) ? readdirSync(p0) : []) { writeFileSync(join(dir, "2026-12-23", f), JSON.stringify({ status: 200, contentType: "application/json", contentRange: null, body: "[]", at: "x", table: "match_conductor_focus" })); unlinkSync(join(p0, f)); }
        const onMiss = await runSide("pcB", ids, null);
        assert.equal(mainMiss, 2, "直す前: 先に流れた main は全部欠ける");
        assert.equal(onMiss, 2, "直す前: やり直しで別のレーンに乗った問題は前の控えに当たらない");
      } finally {
        globalThis.fetch = orig;
        if (prevDay === undefined) delete process.env.EXAM_DB_SNAPSHOT_DAY; else process.env.EXAM_DB_SNAPSHOT_DAY = prevDay;
        if (prevFree === undefined) delete process.env.EXAM_KEYED_LANE_FREE; else process.env.EXAM_KEYED_LANE_FREE = prevFree;
      }
    });
  } finally { rmSync(root, { recursive: true, force: true }); }
  console.log(`exam-near-prep ok ${n}`);
})().catch((e) => { console.error(e); process.exit(1); });
