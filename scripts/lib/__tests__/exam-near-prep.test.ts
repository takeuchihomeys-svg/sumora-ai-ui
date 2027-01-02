// npx tsx scripts/lib/__tests__/exam-near-prep.test.ts — 本物の外れの表の近い番の頼みの下ごしらえ（#1698・2026-12-25 作業員W2・一時の置き場だけ・DB なし・LLM なし・網なし）
// 2026-12-27 作業員W2（#1698 の2つ目）: 「流れた」を今の版で数える（印に版と env・表の控えも版で・12/27 の q742 の形）＝⑥
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  countsText, decideNearPrep, markNearRan, movePrepResults, NEAR_PREP_RESULTS_SUBDIR, NEAR_PREP_SAFETY_USD, NEAR_RAN_DIR, nearPrepArgv, nearPrepEnv, nearPrepMaxMin, nearPrepMin, nearPrepMode,
  nearPrepSides, nearPrepSideName, pendingByName, prepLabelOf, prepRanIdsOf, prepSideLine, ranFromNotes, readNearRan, readPrepOutcome, readPrepRan, snapDayOf,
  decideJobNearPrep, JOB_PREP_CARRY_ARGS, jobExamCallsOf, jobNearPrepArgv, jobNearPrepEnv, jobNearPrepMode, jobPrepLabelOf, jobPrepLine, minutesToJst9, NIGHT_PREP_MIN_LEFT, readTableNotesIn,
  headOf, mergeNearRan, NEAR_RAN_RUNS_MAX, nearPrepEnvStrict, nearRanClassOf, nearRanCountsOf, nearRanRunsOf, nearRanVerText, readNearRanAt, sameHead, withNotesRan,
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
  await t("決め（env ごと・#1698 12/31）: ranBySide を渡すと env の指紋の合う回だけ流れた扱い・env ごとの問題・最小は env ごと・渡さない時は今まで通り", () => {
    const ids = ["q1", "q2", "q3", "q4", "q5"];
    // 12/30 の晩の形: q1・q2 は同じ日に別の env（rf1771 の off／on）でだけ流れた＝版だけなら「流れた」・env ごとなら両方の env で流れていない
    const old = decideNearPrep({ ids, ran: new Set(["q1", "q2"]), day: "2026-12-30", group: "main", env: {} });
    assert.deepEqual(old.unran, ["q3", "q4", "q5"]); assert.equal(old.unranBySide, undefined, "渡さない時は今まで通り");
    assert.ok(old.line.endsWith("（main の env→全部 on の env・$0）"), "渡さない時の1行も今まで通り");
    const d = decideNearPrep({ ids, ran: new Set(["q1", "q2"]), day: "2026-12-30", group: "main", env: {}, ranBySide: { main: new Set(), on: new Set() } });
    assert.equal(d.run, true); assert.deepEqual(d.sides, ["main", "on"]); assert.deepEqual(d.unran, ids);
    assert.deepEqual(d.unranBySide, { main: ids, on: ids });
    assert.ok(d.line.includes("一度も流れていない問題 5/5（main の env 5・全部 on の env 5）"), d.line);
    assert.ok(d.line.endsWith("（main の env 5問→全部 on の env 5問・$0）"), d.line);
    // 全部 on の組: main の組の下ごしらえ（全部 on の env）が印を置いた問題は流れた・別の env でだけ流れた問題は流す（12/30 は版だけで 0/80 要らない）
    const on = decideNearPrep({ ids, ran: new Set(ids), day: "d", group: "on", env: {}, ranBySide: { on: new Set(["q3", "q4", "q5"]) } });
    assert.equal(on.run, true); assert.deepEqual(on.sides, ["on"]); assert.deepEqual(on.unranBySide, { on: ["q1", "q2"] }); assert.deepEqual(on.unran, ["q1", "q2"]);
    assert.ok(on.line.includes("（全部 on の env 2問・$0）"), on.line);
    const onAll = decideNearPrep({ ids, ran: new Set(), day: "d", group: "on", env: {}, ranBySide: { on: new Set(ids) } });
    assert.equal(onAll.run, false); assert.match(onAll.line, /0\/5（全部 on の env 0） → 要らない/);
    // 最小は env ごと: main 2問・全部 on 4問・最小 3 → 全部 on だけ流す（main の 2問は数に出す）
    const mn = decideNearPrep({ ids, ran: new Set(), day: "d", group: "main", env: { EXAM_NEAR_PREP_MIN: "3" }, ranBySide: { main: new Set(["q1", "q2", "q3"]), on: new Set(["q1"]) } });
    assert.equal(mn.run, true); assert.deepEqual(mn.sides, ["on"]); assert.deepEqual(mn.unranBySide, { main: ["q4", "q5"], on: ["q2", "q3", "q4", "q5"] });
    assert.deepEqual(mn.unran, ["q2", "q3", "q4", "q5"], "unran は env ごとの和（main だけにしない）");
    const mn2 = decideNearPrep({ ids, ran: new Set(), day: "d", group: "main", env: { EXAM_NEAR_PREP_MIN: "3" }, ranBySide: { main: new Set(["q1", "q2", "q3"]), on: new Set(["q1", "q2", "q3"]) } });
    assert.equal(mn2.run, false); assert.match(mn2.line, /流さない（EXAM_NEAR_PREP_MIN=3/);
    // main だけ（EXAM_NEAR_PREP_SIDES=main）: 全部 on の env は数えない
    const mo = decideNearPrep({ ids, ran: new Set(), day: "d", group: "main", env: { EXAM_NEAR_PREP_SIDES: "main" }, ranBySide: { main: new Set(ids), on: new Set() } });
    assert.equal(mo.run, false); assert.deepEqual(mo.unranBySide, { main: [] });
    // 渡し忘れた env は ran（今まで通りの数え）で数える
    const miss = decideNearPrep({ ids, ran: new Set(["q1"]), day: "d", group: "main", env: {}, ranBySide: { main: new Set(ids) } });
    assert.deepEqual(miss.unranBySide, { main: [], on: ["q2", "q3", "q4", "q5"] }); assert.deepEqual(miss.sides, ["on"]);
    assert.equal(miss.run, true, "main で全部流れていても全部 on の env の問題は流す"); assert.deepEqual(miss.unran, ["q2", "q3", "q4", "q5"]);
    assert.equal(decideNearPrep({ ids, ran: new Set(), day: "d", group: "main", env: { EXAM_NEAR_PREP: "off" }, ranBySide: { main: new Set(), on: new Set() } }).run, false);
    assert.equal(decideNearPrep({ ids, ran: new Set(), day: "d", group: "main", env: { EXAM_NEAR_PREP: "shadow" }, ranBySide: { main: new Set(), on: new Set() } }).run, false);
    assert.equal(nearPrepSideName("main"), "main の env"); assert.equal(nearPrepSideName("on"), "全部 on の env");
    // 自己点検: 版だけの数え（12/30 の表の形）は別の env でだけ流れた 2問を落とす
    assert.notDeepEqual(old.unran, d.unran, "自己点検: 版だけの数えでは 12/30 の形の問題が落ちる");
  });
  await t("下ごしらえで流れた問題（印を置く問題・#1698 12/31）: 頼んだ問題のうち結果の行がある物だけ・頼んだ順・重なりは1つ", () => {
    assert.deepEqual(prepRanIdsOf(["q1", "q2", "q3", "q2"], ["q3", "q2", "qx"]), ["q2", "q3"]);
    assert.deepEqual(prepRanIdsOf(["q1"], undefined), []);
    assert.deepEqual(prepRanIdsOf([], ["q1"]), []);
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

  // ───── 2026-12-27 作業員W2（#1698 頼み2）: 係の brain-exam の依頼の下ごしらえ ─────
  await t("依頼のスイッチ: 既定 on・off／shadow／night・EXAM_NEAR_PREP=off は両方止める・表の shadow には合わせる（依頼の決めが先）", () => {
    assert.equal(jobNearPrepMode({}), "on");
    assert.equal(jobNearPrepMode({ EXAM_NEAR_PREP_JOBS: " OFF " }), "off");
    assert.equal(jobNearPrepMode({ EXAM_NEAR_PREP_JOBS: "shadow" }), "shadow");
    assert.equal(jobNearPrepMode({ EXAM_NEAR_PREP_JOBS: "night" }), "night");
    assert.equal(jobNearPrepMode({ EXAM_NEAR_PREP_JOBS: "x" }), "on", "知らない値は既定");
    assert.equal(jobNearPrepMode({ EXAM_NEAR_PREP: "off", EXAM_NEAR_PREP_JOBS: "on" }), "off", "表と依頼を1つで止める");
    assert.equal(jobNearPrepMode({ EXAM_NEAR_PREP: "shadow" }), "shadow");
    assert.equal(jobNearPrepMode({ EXAM_NEAR_PREP: "shadow", EXAM_NEAR_PREP_JOBS: "on" }), "on");
  });
  await t("夜の残り: JST 9時までの分（昼は 0・年をまたぐ）", () => {
    assert.equal(minutesToJst9(Date.parse("2026-12-27T22:00:00+09:00")), 660);
    assert.equal(minutesToJst9(Date.parse("2026-12-27T23:00:00+09:00")), 600);
    assert.equal(minutesToJst9(Date.parse("2026-12-28T00:00:00+09:00")), 540);
    assert.equal(minutesToJst9(Date.parse("2026-12-28T08:50:30+09:00")), 9);
    assert.equal(minutesToJst9(Date.parse("2026-12-28T09:00:00+09:00")), 0);
    assert.equal(minutesToJst9(Date.parse("2026-12-28T12:00:00+09:00")), 0);
    assert.equal(minutesToJst9(Date.parse("2026-12-28T21:59:00+09:00")), 0);
    assert.equal(minutesToJst9(Date.parse("2026-12-31T23:30:00+09:00")), 570);
  });
  await t("依頼の呼び出し: brain-exam の --only の呼び出しだけ・数えない物は訳を残す・同じ置き場と持っていく引数は1つの組・悪い入力で落ちない", () => {
    const S = (s: string) => s.split(" ");
    assert.equal(jobExamCallsOf({ runner: "tsc" }).skip, "tsc の依頼");
    assert.equal(jobExamCallsOf({ runner: "tsc-remote" }).skip, "tsc の依頼");
    assert.equal(jobExamCallsOf({ runner: "cmd", readOnly: true, cmds: [S("scripts/brain-exam.ts --only=q1")] }).skip, "読むだけの依頼");
    const sk = jobExamCallsOf({ runner: "cmd", cmds: [S("scripts/realmiss-table-run.ts --group=main"), S("scripts/brain-exam.ts --report=x --baseline=y"), S("scripts/brain-exam.ts --judge-compare=a"),
      S("scripts/brain-exam.ts --baseline-only --only=q1"), S("scripts/brain-exam.ts --label=x --select=rag"), S("scripts/second-pref-run.ts --only=q1")] });
    assert.equal(sk.groups.length, 0);
    assert.equal(sk.skip, "brain-exam の呼び出しが無い（表の台本（自分で下ごしらえする）・並べるだけ（--report）・判定の比べ・前だけ作る（--baseline-only）・問題が決まっていない（--only なし）・brain-exam 以外（second-pref-run.ts））");
    const g = jobExamCallsOf({ runner: "cmd", cmds: [S("scripts/brain-exam.ts --label=a --only=q1,q2 --stage=brain"), S("scripts\\brain-exam.ts --label=b --only=q2,q3 --stage=draft"),
      S("scripts/brain-exam.ts --label=c --only=q9 --problems=C:/p/alt.json --kb-rules=off --conv=YUMA3"), S("scripts/brain-exam.ts --report=a --baseline=b")] });
    assert.equal(g.skip, null); assert.deepEqual(g.skipped, ["並べるだけ（--report）"]);
    assert.equal(g.groups.length, 2);
    assert.deepEqual(g.groups[0], { problems: null, ids: ["q1", "q2", "q3"], draftIds: ["q2", "q3"], stage: "brain", extra: [] }, "brain と draft がそろわない時は brain・draft の呼び出しの問題は下書きまで");
    assert.deepEqual(g.groups[1], { problems: "C:/p/alt.json", ids: ["q9"], draftIds: [], stage: "auto", extra: ["--conv=YUMA3", "--kb-rules=off"] }, "持っていく引数は決まった順");
    const g2 = jobExamCallsOf({ runner: "cmd", cmds: [S("scripts/brain-exam.ts --only=q1 --conv=YUMA2"), S("scripts/brain-exam.ts --only=q1 --conv=YUMA3"), S("scripts/brain-exam.ts --only=q2 --conv=YUMA2 --stage=brain")] });
    assert.deepEqual(g2.groups.map((x) => [x.ids, x.stage, x.extra]), [[["q1", "q2"], "auto", ["--conv=YUMA2"]], [["q1"], "auto", ["--conv=YUMA3"]]], "テスト用の会話が違えば別の組・auto が混じれば auto");
    assert.deepEqual(jobExamCallsOf({ only: "q1,q2,../x", stage: "draft", draftIds: "q2,q5", replyHintFile: "C:/h.json" }).groups,
      [{ problems: null, ids: ["q1", "q2"], draftIds: ["q2"], stage: "draft", extra: ["--reply-hint-file=C:/h.json"] }], "既定の runner・おかしな id は落とす");
    assert.match(String(jobExamCallsOf({ only: "q1", selectRag: true }).skip), /RAG の選び/);
    assert.match(String(jobExamCallsOf({ only: "" }).skip), /only なし/);
    const bad = jobExamCallsOf({ runner: "cmd", cmds: [[], [undefined as unknown as string], S("scripts/brain-exam.ts --only=,,")] });
    assert.equal(bad.groups.length, 0); assert.match(String(bad.skip), /brain-exam 以外（\?）/);
    assert.equal(jobExamCallsOf({ runner: "cmd" }).skip, "brain-exam の呼び出しが無い");
    assert.deepEqual([...JOB_PREP_CARRY_ARGS], ["conv", "kb-rules", "link-kb", "exhausted-rule", "reply-hint-file"]);
  });
  await t("依頼の決め: 流れていない問題だけ・長さは問題の数に合わせる・写しを使わない／0問／shadow／night の昼／最小より少ないは流さない・夜だけの依頼は9時の後へ押さない", () => {
    const ids = Array.from({ length: 43 }, (_, i) => `q${i + 1}`);
    const night = Date.parse("2026-12-27T23:00:00+09:00"), noon = Date.parse("2026-12-27T13:00:00+09:00");
    const d = decideJobNearPrep({ ids, ran: new Set(), day: "2026-12-27", env: {}, nowMs: night });
    assert.equal(d.run, true); assert.equal(d.unran.length, 43); assert.equal(d.total, 43); assert.equal(d.capMin, 48);
    assert.equal(d.line, "近い番の頼みの下ごしらえ（#1698・依頼の env）: 写しの日 2026-12-27 に一度も流れていない問題 43/43 → 先に LLM を呼ばない回で頼みを作る（依頼の env・$0・長さの上限 48分）");
    assert.deepEqual(decideJobNearPrep({ ids, ran: new Set(ids.slice(3)), day: "d", env: {}, nowMs: night }).unran, ["q1", "q2", "q3"]);
    const all = decideJobNearPrep({ ids, ran: new Set(ids), day: "d", env: {}, nowMs: night });
    assert.equal(all.run, false); assert.match(all.line, /0\/43 → 要らない/);
    const snapOff = decideJobNearPrep({ ids, ran: new Set(), day: "d", env: { EXAM_DB_SNAPSHOT: "off" }, nowMs: night });
    assert.equal(snapOff.run, false); assert.match(snapOff.line, /EXAM_DB_SNAPSHOT=off の依頼/);
    const sh = decideJobNearPrep({ ids, ran: new Set(), day: "d", env: { EXAM_NEAR_PREP_JOBS: "shadow" }, nowMs: night });
    assert.equal(sh.run, false); assert.equal(sh.unran.length, 43, "影でも数える"); assert.match(sh.line, /数えるだけ/);
    assert.equal(decideJobNearPrep({ ids, ran: new Set(), day: "d", env: { EXAM_NEAR_PREP_JOBS: "off" }, nowMs: night }).run, false);
    assert.match(decideJobNearPrep({ ids, ran: new Set(), day: "d", env: { EXAM_NEAR_PREP_JOBS: "night" }, nowMs: noon }).line, /昼は流さない（EXAM_NEAR_PREP_JOBS=night・JST 13時）/);
    assert.equal(decideJobNearPrep({ ids, ran: new Set(), day: "d", env: { EXAM_NEAR_PREP_JOBS: "night" }, nowMs: night }).run, true);
    assert.equal(decideJobNearPrep({ ids, ran: new Set(), day: "d", env: {}, nowMs: noon }).run, true, "既定 on は昼の OpenAI の組でも作る（LLM を呼ばない）");
    assert.equal(decideJobNearPrep({ ids, ran: new Set(), day: "d", env: { EXAM_NEAR_PREP_MIN: "44" }, nowMs: night }).run, false);
    // 夜だけの依頼
    const late = decideJobNearPrep({ ids, ran: new Set(), day: "d", env: {}, nowMs: Date.parse("2026-12-28T08:50:00+09:00"), nightOnly: true });
    assert.equal(late.run, true); assert.equal(late.capMin, 10); assert.match(late.line, /長さの上限 10分＝夜だけの依頼なので JST 9時まで（本来 48分）/);
    const tooLate = decideJobNearPrep({ ids, ran: new Set(), day: "d", env: {}, nowMs: Date.parse("2026-12-28T08:57:00+09:00"), nightOnly: true });
    assert.equal(tooLate.run, false); assert.match(tooLate.line, new RegExp(`JST 9時まで 3分`)); assert.ok(3 < NIGHT_PREP_MIN_LEFT);
    assert.equal(decideJobNearPrep({ ids, ran: new Set(), day: "d", env: {}, nowMs: noon, nightOnly: true }).run, false, "昼に入った夜だけの依頼はしない");
    const early = decideJobNearPrep({ ids, ran: new Set(), day: "d", env: {}, nowMs: night, nightOnly: true });
    assert.equal(early.capMin, 48); assert.ok(!/夜だけの依頼なので/.test(early.line));
    // 悪い入力
    assert.equal(decideJobNearPrep({ ids: ["", "q1", "q1", 5 as unknown as string], ran: new Set(), day: "d", env: {}, nowMs: night }).total, 1);
    assert.equal(decideJobNearPrep({ ids: [], ran: new Set(), day: "d", env: {}, nowMs: night }).run, false);
  });
  await t("依頼の引数と env: 段・下書き・置き場・持っていく引数は依頼と同じ・会話の指定が無ければ auto・最後の Claude を外す・元の env は変えない・長さの上限と1行", () => {
    assert.deepEqual(jobNearPrepArgv({ label: jobPrepLabelOf("fair-1227-a-openai"), ids: ["q1", "q2"], stage: "brain", draftIds: ["q2", "q9"], problems: "C:/p/alt.json", extra: ["--conv=YUMA3", "--kb-rules=off", "--baseline=main"] }),
      ["scripts/brain-exam.ts", "--label=fair-1227-a-openai-prep", "--only=q1,q2", "--stage=brain", "--draft-ids=q2", "--problems=C:/p/alt.json", "--kb-rules=off", "--no-judge", "--repeat=1", "--conv=YUMA3", "--input-diff=off"],
      "持っていかない引数（--baseline）は付けない");
    assert.deepEqual(jobNearPrepArgv({ label: "x-prep", ids: ["q1"], stage: "", draftIds: [], problems: null }), ["scripts/brain-exam.ts", "--label=x-prep", "--only=q1", "--stage=auto", "--no-judge", "--repeat=1", "--conv=auto", "--input-diff=off"]);
    assert.equal(jobPrepLabelOf("lb"), "lb-prep"); assert.equal(jobPrepLabelOf("lb", 1), "lb-prep2");
    assert.ok(!/-(m|a|g|x)$/.test(jobPrepLabelOf("spco-off-1227")) && jobPrepLabelOf("spco-off-1227") !== "spco-off-1227");
    const base = { LLM_TEST_FINAL_CLAUDE: "1", FOO: "1" };
    const e = jobNearPrepEnv(base, { stopFile: "/tmp/s" });
    assert.equal(e.LLM_TEST_FINAL_CLAUDE, "0", "最後の Claude の確かめの脚でも下ごしらえは Claude に行かない（係が deepseek-all を付ける）");
    assert.equal(e.LLM_CASSETTE, "probe"); assert.equal(e.LLM_CASSETTE_PROBE_RECORD, "off"); assert.equal(e.EXAM_MAX_USD, NEAR_PREP_SAFETY_USD.toFixed(2)); assert.equal(e.EXAM_STOP_FILE, "/tmp/s"); assert.equal(e.FOO, "1");
    assert.equal(base.LLM_TEST_FINAL_CLAUDE, "1", "元の env はそのまま");
    assert.equal(nearPrepMaxMin({}, 93), 98, "表の 93問は 98分（12/25・12/26 は 45分で切られた）"); assert.equal(nearPrepMaxMin({}, 10), 45); assert.equal(nearPrepMaxMin({}, 500), 120);
    assert.equal(nearPrepMaxMin({ EXAM_NEAR_PREP_MAX_MIN: "30" }, 93), 30, "明示の env が先"); assert.equal(nearPrepMaxMin({}, Number.NaN), 45); assert.equal(nearPrepMaxMin({}, 0), 45);
    const line = jobPrepLine({ rows: 43, errors: 43, problems: 43, keyed: { match_conductor_focus: 80, conductor_turn_vectors: 78 }, keyedProblems: 41, realUsd: 0 }, { secs: 1200, code: 1, timedOut: true, asked: 43, label: "fair-1227-a-openai-prep" });
    assert.equal(line, "下ごしらえ（依頼の env・fair-1227-a-openai-prep）: 43問を頼んで 43問が流れた・結果の行 43（失敗 43＝LLM を呼ばない回は答えが無いので失敗で正しい）・1200秒（長さの上限で途中で止めた）・終わりの番号 1・控えが無かった鍵が要る読み 158回 41問（＝頼みにした・match_conductor_focus 80・conductor_turn_vectors 78）・費用 $0.000");
    assert.match(jobPrepLine({ rows: 0, errors: 0, problems: 0, keyed: {}, keyedProblems: 0, realUsd: null }, { secs: 1, code: null, timedOut: false, asked: 2, label: "x" }), /鍵が要る読み 0回 0問（＝頼みにした・0）・費用 読めない$/);
  });
  await t("係の配線（構造）: 作業ツリーを合わせた後・本番の見張りの中・cmd と brain-exam の道の前に下ごしらえ→止められたら戻す→作った時だけ解いて材料の関所", () => {
    const src = readFileSync("scripts/exam-conductor.ts", "utf8").replace(/\r\n/g, "\n"); // 作業ツリーは CRLF のことがある（関数の終わり「\n}\n」で切る）
    const CALL = "await nearPrepInRun(j, { setChild: (c) => { cur = c; }, stopped: () => !!stopped })";
    /** runJob の中の順（合わせる→見張り→try→下ごしらえ→止められたら戻す→作った時だけ解いて関所→cmd の道）が守られているか。理由を返す（守られていれば null） */
    const wiringWhy = (s: string): string | null => {
      const run = s.indexOf("async function runJob(");
      if (run < 0) return "runJob が無い";
      const body = s.slice(run, s.indexOf("\n}\n", run));
      const sync = body.indexOf("syncExamWorktree(");
      const watch = body.indexOf("const watch = setInterval(");
      const tryAt = watch < 0 ? -1 : body.indexOf("  try {", watch);
      const call = body.indexOf(CALL);
      const back = call < 0 ? -1 : body.indexOf("if (stopped) { requeueJob(j);", call);
      const gate = call < 0 ? -1 : body.indexOf("if (prepped) {", call);
      const cmd = tryAt < 0 ? -1 : body.indexOf('if (j.runner === "cmd") {', tryAt);
      if (!(sync > 0 && watch > sync && tryAt > watch && call > tryAt && back > call && gate > back && cmd > gate)) return `順: 合わせる ${sync}・見張り ${watch}・try ${tryAt}・下ごしらえ ${call}・戻す ${back}・関所 ${gate}・cmd ${cmd}`;
      const gateBody = body.slice(gate, cmd);
      if (!/listPending\(join\(examCacheRoot\(\), "db-snapshot"\)\)/.test(gateBody) || !/materialSkipAtRun\(j, pre, nearResolveHook\(j, "before"\)\)\) return;/.test(gateBody)) return "作った頼みを解いてから材料の関所、が無い";
      if (body.split("nearPrepInRun(").length - 1 !== 1) return "呼ぶ所が1つでない";
      return null;
    };
    assert.equal(wiringWhy(src), null);
    // 自己点検: 悪い配線を止める（合わせる前に流す・見張りの外・関所なし・2か所で呼ぶ）
    const syncAt = src.indexOf("    const sy = syncExamWorktree(");
    assert.ok(syncAt > 0);
    const noCall = src.replace(`    const prepped = ${CALL};\n`, "    const prepped = false;\n");
    assert.notEqual(noCall, src);
    assert.ok(wiringWhy(noCall.slice(0, syncAt) + `    const prepped = ${CALL};\n` + noCall.slice(syncAt)), "作業ツリーを合わせる前に流すのは止める");
    const outside = noCall.replace("  const watch = setInterval(", `  const prepped0 = ${CALL};\n  const watch = setInterval(`);
    assert.ok(wiringWhy(outside), "本番の見張りの外で流すのは止める");
    assert.ok(wiringWhy(src.replace('if (materialSkipAtRun(j, pre, nearResolveHook(j, "before"))) return;\n    }', "}")), "作った頼みを解かずに流すのは止める");
    assert.ok(wiringWhy(src.replace('    if (j.runner === "cmd") {', `    await nearPrepInRun(j);\n    if (j.runner === "cmd") {`)), "2か所で呼ぶのは止める");
    const fn = src.slice(src.indexOf("async function nearPrepInRun("), src.indexOf("\n}\n", src.indexOf("async function nearPrepInRun(")));
    assert.ok(fn.length > 500 && fn.length < 8000, `下ごしらえの関数だけを切り出せた（${fn.length}字）`);
    assert.ok(fn.includes("jobNearPrepEnv(env, { stopFile })") && !fn.replace(/jobNearPrepEnv/g, "").includes("nearPrepEnv(") && !fn.includes("{ ...env }"), "依頼の env は LLM を呼ばない形（jobNearPrepEnv）だけで流す");
    assert.ok(fn.includes("const env: Record<string, string> = { ...jobBaseEnv(j), ...(j.env ?? {}) };"), "依頼の env（係の下敷き＋依頼）");
    assert.ok(fn.includes("o.setChild?.(r.child)") && fn.includes("o.setChild?.(null)") && fn.includes("if (o.stopped?.()) break;"), "本番の見張りが止められる");
    assert.ok(fn.includes("await cleanupRun(j.cwd, label, prepOut, startSize)"), "テストの会話の片付け");
    assert.ok(fn.includes("movePrepResults(resDir, label, { keepCost: false })") && fn.includes("movePrepResults(resDir, label, { keepCost: (out.realUsd ?? 0) > 0 })"), "前の書きかけと今の結果を near-prep へ");
    assert.ok(fn.includes("const recDir = join(RES, NEAR_PREP_RESULTS_SUBDIR);") && !/join\(RES, `\$\{j\.label\}/.test(fn) && !fn.includes(".out.log"), "記録と子の口は results の直下に置かない（<label>.json を結果として読む所・.out.log を読む所に混ぜない）");
    assert.ok(fn.includes("nightOnly: !!j.nightOnly"), "夜だけの依頼は9時の後へ押さない");
    const table = readFileSync("scripts/realmiss-table-run.ts", "utf8");
    assert.ok(table.includes("nearPrepMaxMin(process.env, ids.length) * 60_000") && table.includes("const ids = o.unranBySide?.[side] ?? o.unran;"), "表の下ごしらえも長さを問題の数に合わせる（2026-12-31 統括役 #1698: env ごとの問題の数）");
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

    // ⑤ 2026-12-27 作業員W2（#1698 頼み2）: 組の試験の2つの脚（off→on・12/26 の shd1226-off・12/27 の spco-off-1227 の形）
    await t("組の試験の2つの脚: 依頼の下ごしらえ（失敗の行＝印なし）→解く→off も on も欠け 0・下ごしらえなしは最初の脚だけ欠ける", async () => {
      const dir = join(root, "db-snapshot-jobs"), day = "2026-12-27", day0 = "2026-12-26";
      const u = "https://x.supabase.co/rest/v1/rpc/match_conductor_focus";
      const bodyOf = () => JSON.stringify({ query_embedding: "[0.2]", p_before: "2026-12-27T10:00:00Z", p_exclude_conv: "orig", p_exclude_pc: "pcA", match_count: 30, max_distance: 0.3, p_writer: "takeuchi" });
      const orig = globalThis.fetch; const prevDay = process.env.EXAM_DB_SNAPSHOT_DAY;
      globalThis.fetch = (async () => new Response("[]", { status: 401 })) as typeof fetch;
      try {
        process.env.EXAM_DB_SNAPSHOT_DAY = day;
        let pid = "q1";
        const st = installDbSnapshot({ dir, excludeIds: () => ["convA", "pcA"], keyHint: () => pid });
        const keyed = () => Object.values(st.skipKeyed ?? {}).reduce((a, b) => a + b, 0);
        const leg = async (ids: string[], d: string, label: string | null) => { const k0 = keyed(); for (const id of ids) { pid = id; const kb = keyed(); await fetch(u, { method: "POST", body: bodyOf() }); if (label) markNearRan(dir, d, id, { label, keyedMiss: keyed() - kb }); } return keyed() - k0; };
        const resolveAll = (d: string) => { const p = join(dir, d, "pending"); let k = 0; for (const f of existsSync(p) ? readdirSync(p) : []) { writeFileSync(join(dir, d, f), JSON.stringify({ status: 200, contentType: "application/json", contentRange: null, body: "[]", at: "x", table: "match_conductor_focus" })); unlinkSync(join(p, f)); k++; } return k; };
        const calls = jobExamCallsOf({ runner: "cmd", cmds: [["scripts/brain-exam.ts", "--label=shd-off", "--only=q1,q2,q3", "--stage=brain"]] });
        assert.equal(calls.groups.length, 1);
        const ids = calls.groups[0].ids;
        const d1 = decideJobNearPrep({ ids, ran: readNearRan(dir, day), day, env: {}, nowMs: Date.parse("2026-12-27T23:00:00+09:00") });
        assert.equal(d1.run, true); assert.deepEqual(d1.unran, ids);
        assert.equal(await leg(d1.unran, day, null), 3, "下ごしらえ（off の依頼の env）で頼みができる（失敗の行なので印は置かない）");
        assert.deepEqual([...readNearRan(dir, day)], [], "下ごしらえは流れた印にならない");
        assert.equal(resolveAll(day), 3, "係が下ごしらえの後に解く");
        assert.equal(await leg(ids, day, "shd-off"), 0, "最初の脚（off）も欠け 0");
        const d2 = decideJobNearPrep({ ids, ran: readNearRan(dir, day), day, env: {}, nowMs: Date.parse("2026-12-27T23:30:00+09:00") });
        assert.equal(d2.run, false, "後の脚は印がある＝下ごしらえ要らない"); assert.match(d2.line, /0\/3 → 要らない/);
        assert.equal(await leg(ids, day, "shd-on"), 0, "後の脚（on）も欠け 0");
        // 直す前の形（下ごしらえなし・別の日）: 最初の脚だけ欠け、係の after の解きの後に流れた脚は 0＝片方の脚だけ欠けて比べが空になる
        process.env.EXAM_DB_SNAPSHOT_DAY = day0;
        const firstMiss = await leg(ids, day0, null);
        resolveAll(day0);
        const secondMiss = await leg(ids, day0, null);
        assert.equal(firstMiss, 3, "直す前: 最初の脚だけ全部欠ける");
        assert.equal(secondMiss, 0, "直す前: 後の脚は 0");
      } finally {
        globalThis.fetch = orig;
        if (prevDay === undefined) delete process.env.EXAM_DB_SNAPSHOT_DAY; else process.env.EXAM_DB_SNAPSHOT_DAY = prevDay;
      }
    });
    // ⑥ 2026-12-27 作業員W2（#1698 の2つ目・統括役 12/27 19時台）: 「流れた」を今の版で数える（前の版の印で下ごしらえを飛ばさない）
    await t("版: 同じ版は頭で合わせる（--short と --short=9 と完全な sha）・違う版・短い／形でない／空は同じとしない", () => {
      assert.equal(sameHead("2bd770123", "2bd7701"), true);
      assert.equal(sameHead("2bd7701", "2bd770123607478e95cd302a54a93b82e00493ad"), true);
      assert.equal(sameHead("2BD770123", " 2bd770123 "), true, "大文字・空白");
      assert.equal(sameHead("2bd770123", "e05e51799"), false);
      assert.equal(sameHead("2bd770123", "2bd770124"), false);
      assert.equal(sameHead("2bd77", "2bd770123"), false, "7字より短い");
      assert.equal(sameHead("?", "?"), false, "表の台本の読めない時の ?");
      assert.equal(sameHead("", ""), false); assert.equal(sameHead(null, "2bd770123"), false); assert.equal(sameHead(undefined, undefined), false);
      assert.equal(sameHead("zzzzzzzzz", "zzzzzzzzz"), false, "16進でない");
      assert.equal(headOf(" 2BD770123 "), "2bd770123"); assert.equal(headOf("?"), null);
    });
    await t("印の回: 足す・同じ版と env は置き換え・別の版と別の env は残す・古い形は上の1回・上限で古い方から落とす", () => {
      const a = mergeNearRan(null, { label: "nfe1227-off", at: "t1", keyedMiss: 1, head: "e05e51799", envFp: "" });
      assert.equal(a.runs.length, 1); assert.equal(a.head, "e05e51799"); assert.equal(a.label, "nfe1227-off");
      const b = mergeNearRan(a, { label: "nfe1227-off2", at: "t2", keyedMiss: 0, head: "e05e517", envFp: "" });
      assert.equal(b.runs.length, 1, "同じ版（頭で同じ）・同じ env は置き換え"); assert.equal(b.runs[0].label, "nfe1227-off2");
      const c = mergeNearRan(b, { label: "nfe1227-on", at: "t3", keyedMiss: 0, head: "e05e51799", envFp: "abc" });
      assert.equal(c.runs.length, 2, "同じ版で別の env は残す");
      const d = mergeNearRan(c, { label: "nlc1227-p1-off", at: "t4", keyedMiss: 1, head: "2bd770123", envFp: "" });
      assert.equal(d.runs.length, 3); assert.equal(d.head, "2bd770123", "上は最後の回");
      const legacy = { label: "rt-main-1225-m", at: "t0", keyedMiss: 2 };
      assert.deepEqual(nearRanRunsOf(legacy), [{ label: "rt-main-1225-m", at: "t0", keyedMiss: 2, head: null, envFp: null }], "古い形は上の1回・版なし");
      assert.equal(mergeNearRan(legacy, { label: "x", at: "t5", keyedMiss: 0, head: null, envFp: null }).runs.length, 2, "版が無い回は置き換えない");
      let m: unknown = null;
      for (let i = 0; i < NEAR_RAN_RUNS_MAX + 5; i++) m = mergeNearRan(m, { label: `l${i}`, at: `t${i}`, keyedMiss: 0, head: (0x1000000 + i).toString(16).padStart(9, "0"), envFp: "" });
      const runs = nearRanRunsOf(m);
      assert.equal(runs.length, NEAR_RAN_RUNS_MAX); assert.equal(runs[runs.length - 1].label, `l${NEAR_RAN_RUNS_MAX + 4}`, "新しい方を残す"); assert.equal(runs[0].label, "l5");
      assert.deepEqual(nearRanRunsOf("{壊れた"), []); assert.deepEqual(nearRanRunsOf({ runs: [{ at: "x" }] }), [], "label の無い回は落とす");
    });
    await t("印の分け: 今の版で流れた＝流れた・前の版だけ／版の無い古い印＝流れていない・今の版が読めない時は今まで通り・env は係の既定で合わせる（#2072 の B・EXAM_NEAR_PREP_ENV=off で数えるだけ・envStrict を渡さない表の台本は数えるだけ）", () => {
      const dir = join(root, "db-snapshot-ver"), day = "2026-12-27";
      markNearRan(dir, day, "q742", { label: "nfe1227-off", keyedMiss: 0, head: "e05e51799", envFp: "" });
      markNearRan(dir, day, "q742", { label: "nfe1227-on", keyedMiss: 0, head: "e05e51799", envFp: "f00" });
      markNearRan(dir, day, "q592", { label: "nlc1227-p1-off", keyedMiss: 0, head: "2bd770123", envFp: "" });
      markNearRan(dir, day, "q637", { label: "nlc1227-p1-on", keyedMiss: 0, head: "2bd770123", envFp: "f00" });
      writeFileSync(join(dir, day, NEAR_RAN_DIR, "q782.json"), JSON.stringify({ label: "rt-main-1226-m", at: "t", keyedMiss: 0 })); // 直す前の形
      writeFileSync(join(dir, day, NEAR_RAN_DIR, "q764.json"), "{書きかけ");
      const ids = ["q742", "q592", "q637", "q782", "q764", "q701"];
      assert.deepEqual([...readNearRan(dir, day)].sort(), ["q592", "q637", "q742", "q764", "q782"], "直す前の数え（名前だけ）は前の版も古い印も読めない印も流れた側");
      const at = readNearRanAt(dir, day, ids, { head: "2bd770123", envFp: "" });
      assert.deepEqual([...at.ran].sort(), ["q592", "q637"], "今の版で流れた2問だけ（envStrict を渡さない時は q637 は env が違うが数えるだけ）");
      assert.deepEqual(at.otherHead, ["q742"]); assert.deepEqual([...at.legacy].sort(), ["q764", "q782"]); assert.deepEqual(at.envDiff, ["q637"]); assert.equal(at.head, "2bd770123");
      const strict = readNearRanAt(dir, day, ids, { head: "2bd770123", envFp: "", envStrict: nearPrepEnvStrict({}) });
      assert.deepEqual([...strict.ran], ["q592"], "係の既定（env も合わせる）では env が違う q637 は流れていない側"); assert.deepEqual(strict.envDiff, ["q637"]);
      const loose = readNearRanAt(dir, day, ids, { head: "2bd770123", envFp: "", envStrict: nearPrepEnvStrict({ EXAM_NEAR_PREP_ENV: "off" }) });
      assert.deepEqual([...loose.ran].sort(), ["q592", "q637"], "EXAM_NEAR_PREP_ENV=off は数えるだけ（12/27〜12/29 の形）");
      assert.equal(nearPrepEnvStrict({}), true, "既定で合わせる（#2072 の B）"); assert.equal(nearPrepEnvStrict({ EXAM_NEAR_PREP_ENV: " ON " }), true);
      assert.equal(nearPrepEnvStrict({ EXAM_NEAR_PREP_ENV: " OFF " }), false); assert.equal(nearPrepEnvStrict({ EXAM_NEAR_PREP_ENV: "shadow" }), true, "off 以外は合わせる");
      assert.deepEqual([...readNearRanAt(dir, day, ids, { head: "2bd770123", envFp: null, envStrict: true }).ran].sort(), ["q592", "q637"], "今の env の指紋が読めない時は env を見ない");
      const noHead = readNearRanAt(dir, day, ids, { head: "?" });
      assert.deepEqual([...noHead.ran].sort(), ["q592", "q637", "q742", "q764", "q782"], "今の版が読めない時は今まで通り（印があれば流れた）"); assert.equal(noHead.head, null);
      assert.deepEqual([...readNearRanAt(dir, "2026-12-26", ids, { head: "2bd770123" }).ran], [], "別の日は空");
      assert.deepEqual([...readNearRanAt(dir, "12/27", ids, { head: "2bd770123" }).ran], [], "おかしな日は読まない");
      assert.deepEqual([...readNearRanAt(dir, day, ["../q742", "q592"], { head: "2bd770123" }).ran], ["q592"], "おかしな問題の id は読まない");
      assert.equal(nearRanClassOf(null, false, { head: "2bd770123" }), "none");
      assert.equal(nearRanClassOf({ label: "x", runs: [{ label: "x", at: "t", keyedMiss: 0, head: "e05e51799" }, { label: "y", at: "t", keyedMiss: 0, head: "2bd7701" }] }, true, { head: "2bd770123" }), "ran", "どれか1回が今の版なら流れた");
      assert.ok(!readdirSync(join(dir, day, NEAR_RAN_DIR)).some((f) => f.endsWith(".tmp")), "一時の名前が残らない");
      const q742 = JSON.parse(readFileSync(join(dir, day, NEAR_RAN_DIR, "q742.json"), "utf8")) as { label: string; runs: unknown[] };
      assert.equal(q742.label, "nfe1227-on", "上は最後の回"); assert.equal(q742.runs.length, 2, "前の回は runs に残る");
    });
    await t("表の控えも版で: 同じ版の控えだけ・版の無い控えは数えない（版を渡した時）・渡さない時は今まで通り・印と合わせると前の版・古い印から外す", () => {
      const day = "2026-12-27";
      const notes = [
        { snapDay: day, head: "e05e51799", parts: [{ ids: ["q1"], completed: true }] },
        { snapDay: day, head: "2bd770123", parts: [{ ids: ["q2"], completed: true }, { ids: ["q5"], completed: false }] },
        { snapDay: day, parts: [{ ids: ["q3"], completed: true }] },
        { snapDay: "2026-12-26", head: "2bd770123", parts: [{ ids: ["q4"], completed: true }] },
      ];
      assert.deepEqual([...ranFromNotes(notes, day, "2bd7701")], ["q2"]);
      assert.deepEqual([...ranFromNotes(notes, day)].sort(), ["q1", "q2", "q3"], "版を渡さない時は今まで通り");
      assert.deepEqual([...ranFromNotes(notes, day, "?")].sort(), ["q1", "q2", "q3"], "版が形でない時も今まで通り");
      const at = { ran: new Set(["q9"]), otherHead: ["q1", "q2"], legacy: ["q2", "q3"], envDiff: ["q2"], head: "2bd770123", envStrict: true };
      const w = withNotesRan(at, ranFromNotes(notes, day, "2bd770123"));
      assert.deepEqual([...w.ran].sort(), ["q2", "q9"]); assert.deepEqual(w.otherHead, ["q1"]); assert.deepEqual(w.legacy, ["q3"]); assert.deepEqual(w.envDiff, [], "env を合わせる時は控えで流れた問題を外す");
      assert.deepEqual(withNotesRan({ ...at, envStrict: false, ran: new Set(["q2"]) }, new Set()).envDiff, ["q2"], "数えるだけの時は残す");
    });
    await t("決めの1行: 版の中身を括弧に付ける（ver を渡した時だけ・渡さない時は今までの1行）・組の問題だけ数える", () => {
      const at = { ran: new Set(["q592"]), otherHead: ["q742"], legacy: ["q782"], envDiff: ["q592"], head: "2bd770123607478e95cd302a54a93b82e00493ad", envStrict: false };
      const all = "版 2bd770123 で流れた回だけ数えた・前の版でだけ流れた 1問・版の無い古い印 1問・同じ版で env が違う 1問（数えるだけ・EXAM_NEAR_PREP_ENV=off）";
      assert.equal(nearRanVerText(at), all);
      assert.equal(nearRanVerText(at, ["q592"]), "版 2bd770123 で流れた回だけ数えた・同じ版で env が違う 1問（数えるだけ・EXAM_NEAR_PREP_ENV=off）", "組の問題だけ");
      assert.equal(nearRanVerText({ ...at, envStrict: true }, ["q592"]), "版 2bd770123 で流れた回だけ数えた・同じ版で env が違う 1問（流れていない側）", "合わせる時（係の既定）");
      assert.deepEqual(nearRanCountsOf(at, ["q742", "q701"]), { otherHead: 1, legacy: 0, envDiff: 0 });
      assert.equal(nearRanVerText({ ...at, head: null }), "版を読めない＝印があれば流れたと数える（今まで通り）");
      const ids = ["q592", "q742", "q782"];
      const d = decideJobNearPrep({ ids, ran: at.ran, day: "2026-12-27", env: {}, nowMs: Date.parse("2026-12-27T23:00:00+09:00"), ver: nearRanVerText(at, ids) });
      assert.equal(d.run, true); assert.deepEqual(d.unran, ["q742", "q782"]);
      assert.ok(d.line.includes(`一度も流れていない問題 2/3（${all}） → 先に LLM を呼ばない回で頼みを作る`), d.line);
      assert.ok(decideNearPrep({ ids, ran: at.ran, day: "2026-12-27", group: "main", env: {}, ver: "版 2bd770123 で流れた回だけ数えた" }).line.includes("一度も流れていない問題 2/3（版 2bd770123 で流れた回だけ数えた） → 先に"));
      assert.ok(!decideNearPrep({ ids, ran: at.ran, day: "2026-12-27", group: "main", env: {} }).line.includes("（版"), "ver を渡さない時は今までの1行");
    });
    await t("12/27 の q742 の形: 前の版で流れた問題を名前だけで数えると、鍵の元が変わった版の最初の脚だけ欠ける・版で数えると下ごしらえで欠け 0・env を見ない数え（表の台本）では後の脚（env 違い）は下ごしらえ要らない", async () => {
      const dir = join(root, "db-snapshot-q742");
      const u = "https://x.supabase.co/rest/v1/rpc/match_conductor_focus";
      // 版が変わると鍵に入る所（問題の鍵は埋め込みと p_before を外す＝ここでは引数）が変わりうる（12/27: env の指紋は同じで版だけ e05e51799→2bd770123）・q782 は変わらない（実際も欠けなかった）
      //   埋め込みだけ変わる形は鍵に入らない＝欠けない（自己点検: 下の noKey）
      const bodyOf = (ver: string, id: string, emb = "[0.2]") => JSON.stringify({ query_embedding: emb, p_before: "2026-12-27T10:00:00Z", p_exclude_conv: "orig", p_exclude_pc: "pcA", match_count: ver === "e05e51799" || id === "q782" ? 30 : 40, max_distance: 0.3, p_writer: "takeuchi" });
      const orig = globalThis.fetch; const prevDay = process.env.EXAM_DB_SNAPSHOT_DAY; const prevPrevDays = process.env.EXAM_KEYED_PREV_DAYS;
      globalThis.fetch = (async () => new Response("[]", { status: 401 })) as typeof fetch;
      try {
        process.env.EXAM_DB_SNAPSHOT_DAY = "2026-12-27";
        process.env.EXAM_KEYED_PREV_DAYS = "0"; // 2027-01-02 統括役（#1698 (B)）: 2つの日（12/27・12/28）を別々の日として数える試験＝前の日の控えは読まない（読むと 12/28 の昼が 12/27 の控えに当たる）
        let pid = "q742";
        const st = installDbSnapshot({ dir, excludeIds: () => ["convA", "pcA"], keyHint: () => pid });
        const keyed = () => Object.values(st.skipKeyed ?? {}).reduce((a, b) => a + b, 0);
        const leg = async (d: string, ids: string[], ver: string, label: string | null, envFp = "") => {
          process.env.EXAM_DB_SNAPSHOT_DAY = d; const k0 = keyed();
          for (const id of ids) { pid = id; const kb = keyed(); await fetch(u, { method: "POST", body: bodyOf(ver, id) }); if (label) markNearRan(dir, d, id, { label, keyedMiss: keyed() - kb, head: ver, envFp }); }
          return keyed() - k0;
        };
        const resolveAll = (d: string) => { const p = join(dir, d, "pending"); let k = 0; for (const f of existsSync(p) ? readdirSync(p) : []) { writeFileSync(join(dir, d, f), JSON.stringify({ status: 200, contentType: "application/json", contentRange: null, body: "[]", at: "x", table: "match_conductor_focus" })); unlinkSync(join(p, f)); k++; } return k; };
        // 昼（e05e51799）: nfe1227-off が q742・q782 を流した（下ごしらえ→解く→流す＝印は e05e51799）
        const noon = async (d: string) => { assert.equal(await leg(d, ["q742", "q782"], "e05e51799", null), 2); resolveAll(d); assert.equal(await leg(d, ["q742", "q782"], "e05e51799", "nfe1227-off"), 0); };
        const ids = ["q592", "q637", "q668", "q803", "q701", "q742", "q782"];
        const nowMs = Date.parse("2026-12-27T19:04:00+09:00");
        // 直す前（名前だけで数える）: 晩（2bd770123・時計の直しの後）の nlc1227-p1-off
        const dA = "2026-12-27"; await noon(dA);
        const a = decideJobNearPrep({ ids, ran: readNearRan(dir, dA), day: dA, env: {}, nowMs });
        assert.deepEqual(a.unran, ["q592", "q637", "q668", "q803", "q701"], "直す前: 7問のうち5問だけ（12/27 の係の1行「5/7」と同じ）");
        await leg(dA, a.unran, "2bd770123", null); resolveAll(dA);
        assert.equal(await leg(dA, ids, "2bd770123", "nlc1227-p1-off"), 1, "直す前: 最初の脚で q742 だけ欠ける（q782 は鍵の元が版で変わらない）");
        // 直した後（版で数える）
        const dB = "2026-12-28"; await noon(dB);
        const at = withNotesRan(readNearRanAt(dir, dB, ids, { head: "2bd770123", envFp: "" }), ranFromNotes([], dB, "2bd770123"));
        const b = decideJobNearPrep({ ids, ran: at.ran, day: dB, env: {}, nowMs, ver: nearRanVerText(at, ids) });
        assert.deepEqual(b.unran, ids, "直した後: 前の版でだけ流れた q742・q782 も流れていない側");
        assert.ok(b.line.includes("（版 2bd770123 で流れた回だけ数えた・前の版でだけ流れた 2問）"), b.line);
        await leg(dB, b.unran, "2bd770123", null); resolveAll(dB);
        assert.equal(await leg(dB, ids, "2bd770123", "nlc1227-p1-off"), 0, "直した後: 最初の脚も欠け 0");
        const c = decideJobNearPrep({ ids, ran: readNearRanAt(dir, dB, ids, { head: "2bd770123", envFp: "f00" }).ran, day: dB, env: {}, nowMs });
        assert.equal(c.run, false, "env を見ない数え（envStrict を渡さない）では、後の脚（on・env が違う）は同じ版の印がある＝下ごしらえ要らない（鍵が env に依らないこの形では欠けない・依る形は次の試験）");
        assert.equal(await leg(dB, ids, "2bd770123", "nlc1227-p1-on", "f00"), 0, "後の脚も欠け 0");
        // 自己点検: 埋め込みと p_before だけ違う頼みは同じ鍵（問題の鍵）＝欠けない（試験の鍵の作りが本当の keyedKey に合っている）
        pid = "q592"; const k1 = keyed(); await fetch(u, { method: "POST", body: bodyOf("2bd770123", "q592", "[0.9]") });
        assert.equal(keyed() - k1, 0, "埋め込みだけ違う頼みは控えに当たる");
      } finally {
        globalThis.fetch = orig;
        if (prevDay === undefined) delete process.env.EXAM_DB_SNAPSHOT_DAY; else process.env.EXAM_DB_SNAPSHOT_DAY = prevDay;
        if (prevPrevDays === undefined) delete process.env.EXAM_KEYED_PREV_DAYS; else process.env.EXAM_KEYED_PREV_DAYS = prevPrevDays;
      }
    });
    // 2026-12-29 作業員W2（台帳 #2072 の B）: 12/28 の night-oa-2026-12-28 の形（同じ版 c2d220905 を全部 on の env の rt-on-1228-m が先に流した 15問を「流れた」と数えて飛ばし、16問で欠けた）
    await t("12/28 night-oa の形（#2072 の B）: env で鍵が変わる読みは、別の env の印で数えると後の脚が全部欠ける・係の既定（env も合わせる）は後の脚もその env で下ごしらえして欠け 0・同じ env の次の脚は下ごしらえしない", async () => {
      const dir = join(root, "db-snapshot-envkey");
      const u = "https://x.supabase.co/rest/v1/rpc/match_conductor_focus";
      // env で鍵に入る引数が変わる（全部 on の env とスイッチを付けない env で match_conductor_focus の引数が違う）
      const bodyOf = (envOn: boolean) => JSON.stringify({ query_embedding: "[0.2]", p_before: "2026-12-28T10:00:00Z", p_exclude_conv: "orig", p_exclude_pc: "pcA", match_count: envOn ? 50 : 40, max_distance: 0.3, p_writer: "takeuchi" });
      const orig = globalThis.fetch; const prevDay = process.env.EXAM_DB_SNAPSHOT_DAY; const prevPrevDays = process.env.EXAM_KEYED_PREV_DAYS;
      globalThis.fetch = (async () => new Response("[]", { status: 401 })) as typeof fetch;
      try {
        process.env.EXAM_KEYED_PREV_DAYS = "0"; // 2027-01-02 統括役（#1698 (B)）: 2つの日（12/28・12/29）を別々の日として数える試験＝前の日の控えは読まない
        let pid = "q564";
        const st = installDbSnapshot({ dir, excludeIds: () => ["convA", "pcA"], keyHint: () => pid });
        const keyed = () => Object.values(st.skipKeyed ?? {}).reduce((a, b) => a + b, 0);
        const VER = "c2d220905", FP_ON = "5c02e80b59", FP_OFF = "c3bc65700c";
        const leg = async (d: string, ids: string[], envOn: boolean, label: string | null) => {
          process.env.EXAM_DB_SNAPSHOT_DAY = d; const k0 = keyed();
          for (const id of ids) { pid = id; const kb = keyed(); await fetch(u, { method: "POST", body: bodyOf(envOn) }); if (label) markNearRan(dir, d, id, { label, keyedMiss: keyed() - kb, head: VER, envFp: envOn ? FP_ON : FP_OFF }); }
          return keyed() - k0;
        };
        const resolveAll = (d: string) => { const p = join(dir, d, "pending"); let k = 0; for (const f of existsSync(p) ? readdirSync(p) : []) { writeFileSync(join(dir, d, f), JSON.stringify({ status: 200, contentType: "application/json", contentRange: null, body: "[]", at: "x", table: "match_conductor_focus" })); unlinkSync(join(p, f)); k++; } return k; };
        const ids = ["q564", "q554", "q665", "q565", "q581"];
        const nowMs = Date.parse("2026-12-28T23:00:00+09:00");
        // 先の脚: 全部 on の env が下ごしらえ→解く→流す＝欠け 0・印は on の指紋
        const onLeg = async (d: string) => { assert.equal(await leg(d, ids, true, null), ids.length); resolveAll(d); assert.equal(await leg(d, ids, true, "rt-on-1228-m"), 0); };
        // 係の数え（exam-conductor の nearPrepInRun と同じ組み立て: 今の版・今の env の指紋・合わせるかは nearPrepEnvStrict(依頼の env)）
        const atOf = (d: string, env: Record<string, string>) => withNotesRan(readNearRanAt(dir, d, ids, { head: VER, envFp: FP_OFF, envStrict: nearPrepEnvStrict(env) }), ranFromNotes([], d, VER));
        // 直す前の形（EXAM_NEAR_PREP_ENV=off＝数えるだけ）: 後の脚（スイッチなし）は「流れた」と数えて飛ばし、全部の問題で欠ける
        const dA = "2026-12-28"; await onLeg(dA);
        const atA = atOf(dA, { EXAM_NEAR_PREP_ENV: "off" });
        const a = decideJobNearPrep({ ids, ran: atA.ran, day: dA, env: {}, nowMs, ver: nearRanVerText(atA, ids) });
        assert.equal(a.run, false); assert.ok(a.line.includes(`同じ版で env が違う ${ids.length}問（数えるだけ・EXAM_NEAR_PREP_ENV=off）`), a.line);
        assert.equal(await leg(dA, ids, false, "night-oa-2026-12-28"), ids.length, "直す前: 後の脚は全部の問題で欠ける（12/28 の 15問の形）");
        // 直した後（係の既定＝env も合わせる）: 後の脚は自分の env で下ごしらえ→解く→流す＝欠け 0
        const dB = "2026-12-29"; await onLeg(dB);
        const atB = atOf(dB, {});
        const b = decideJobNearPrep({ ids, ran: atB.ran, day: dB, env: {}, nowMs, ver: nearRanVerText(atB, ids) });
        assert.equal(b.run, true); assert.deepEqual(b.unran, ids, "env が違う回は流れていない側"); assert.ok(b.line.includes(`同じ版で env が違う ${ids.length}問（流れていない側）`), b.line);
        assert.equal(await leg(dB, b.unran, false, null), ids.length, "下ごしらえが後の脚の env の頼みを作る"); resolveAll(dB);
        assert.equal(await leg(dB, ids, false, "night-oa-2026-12-29"), 0, "直した後: 後の脚も欠け 0");
        // 同じ版・同じ env の印があれば要らない（時間を足すのは env が違う時だけ）
        const c = decideJobNearPrep({ ids, ran: atOf(dB, {}).ran, day: dB, env: {}, nowMs });
        assert.equal(c.run, false, "同じ env の次の脚は下ごしらえしない"); assert.deepEqual(c.unran, []);
      } finally {
        globalThis.fetch = orig;
        if (prevDay === undefined) delete process.env.EXAM_DB_SNAPSHOT_DAY; else process.env.EXAM_DB_SNAPSHOT_DAY = prevDay;
        if (prevPrevDays === undefined) delete process.env.EXAM_KEYED_PREV_DAYS; else process.env.EXAM_KEYED_PREV_DAYS = prevPrevDays;
      }
    });
    // 2027-01-02 W2（統括役 01/02 12時台・8ca0c3ff2 #1698 (B) の対）: 既定（前の日 7日まで）のまま、2日目の鍵が要る読みは1日目の控えに当たる（欠け 0・hitPrevDay 1）。
    //   上の2つ（EXAM_KEYED_PREV_DAYS=0＝日を分けて数える）と対。off に戻すと2日目は欠ける（止めるスイッチの確かめ）
    await t("前の日の控え（既定 7日）: 1日目に解いた鍵が要る読みは2日目に欠けない（hitPrevDay 1）・EXAM_KEYED_PREV_DAYS=0 では2日目も欠ける", async () => {
      const dir = join(root, "db-snapshot-prev-day");
      const u = "https://x.supabase.co/rest/v1/rpc/match_conductor_focus";
      const body = JSON.stringify({ query_embedding: "[0.2]", p_before: "2026-12-27T10:00:00Z", p_exclude_conv: "orig", p_exclude_pc: "pcA", match_count: 40, max_distance: 0.3, p_writer: "takeuchi" });
      const orig = globalThis.fetch; const prevDay = process.env.EXAM_DB_SNAPSHOT_DAY; const prevPrevDays = process.env.EXAM_KEYED_PREV_DAYS;
      globalThis.fetch = (async () => new Response("[]", { status: 401 })) as typeof fetch;
      try {
        delete process.env.EXAM_KEYED_PREV_DAYS; // 既定
        const st = installDbSnapshot({ dir, excludeIds: () => ["convA", "pcA"], keyHint: () => "q742" });
        const keyed = () => Object.values(st.skipKeyed ?? {}).reduce((a, b) => a + b, 0);
        const read = async (d: string) => { process.env.EXAM_DB_SNAPSHOT_DAY = d; const k0 = keyed(); await fetch(u, { method: "POST", body }); return keyed() - k0; };
        const resolveAll = (d: string) => { const p = join(dir, d, "pending"); for (const f of existsSync(p) ? readdirSync(p) : []) { writeFileSync(join(dir, d, f), JSON.stringify({ status: 200, contentType: "application/json", contentRange: null, body: "[]", at: "x", table: "match_conductor_focus" })); unlinkSync(join(p, f)); } };
        assert.equal(await read("2026-12-27"), 1, "1日目: 控えが無い＝欠けて頼みを残す");
        resolveAll("2026-12-27");
        assert.equal(await read("2026-12-27"), 0, "1日目: 解いた後は当たる");
        const h0 = st.hitPrevDay ?? 0;
        assert.equal(await read("2026-12-28"), 0, "2日目: 前の日の控えに当たる＝欠けない（持ち越しで測り直した材料の問が比べられる）");
        assert.equal((st.hitPrevDay ?? 0) - h0, 1, "前の日で当たった回を数える（brain-exam の写しの1行）");
        assert.ok(!existsSync(join(dir, "2026-12-28", "pending")) || readdirSync(join(dir, "2026-12-28", "pending")).length === 0, "前の日で当たった読みは今日のフォルダに頼みを作らない（両脚が同じ控えを読む）");
        process.env.EXAM_KEYED_PREV_DAYS = "0";
        assert.equal(await read("2026-12-29"), 1, "EXAM_KEYED_PREV_DAYS=0: 今日だけ＝新しい日は欠ける（今まで通り）");
      } finally {
        globalThis.fetch = orig;
        if (prevDay === undefined) delete process.env.EXAM_DB_SNAPSHOT_DAY; else process.env.EXAM_DB_SNAPSHOT_DAY = prevDay;
        if (prevPrevDays === undefined) delete process.env.EXAM_KEYED_PREV_DAYS; else process.env.EXAM_KEYED_PREV_DAYS = prevPrevDays;
      }
    });
    await t("つなぎ: 係・表の台本の2か所が今の版で数え、brain-exam が印に版と env を書く（名前だけの数えに戻さない）", () => {
      const cond = readFileSync("scripts/exam-conductor.ts", "utf8").replace(/\r\n/g, "\n");
      const fn = cond.slice(cond.indexOf("async function nearPrepInRun("), cond.indexOf("\n}\n", cond.indexOf("async function nearPrepInRun(")));
      const CALL = 'readNearRanAt(join(examCacheRoot(), "db-snapshot"), day, calls.groups.flatMap((g) => g.ids), { head, envFp, envStrict: nearPrepEnvStrict(all) })';
      assert.ok(fn.includes("const head = gitShortHead(j.cwd);") && fn.includes(CALL), "係は依頼の作業ツリーの版で数える");
      assert.ok(fn.includes("ranFromNotes(readTableNotesIn(resDir), day, head)"), "係の表の控えも同じ版だけ");
      assert.ok(fn.includes("ver: nearRanVerText(at, g.ids)"), "係の1行に版の中身");
      assert.ok(!/readNearRan\(/.test(fn), "係は名前だけの数えを使わない");
      assert.ok(cond.includes('execFileSync("git", ["-C", cwd, "rev-parse", "--short=9", "HEAD"]'), "版は依頼の作業ツリー（-C）で読む");
      const table = readFileSync("scripts/realmiss-table-run.ts", "utf8").replace(/\r\n/g, "\n");
      assert.equal(table.split("readNearRanAt(snapRoot, snapDay, ids, { head: headNow })").length - 1, 2, "表の台本の2か所（下ごしらえと積む前の数え）");
      assert.equal(table.split("ranFromNotes(readTableNotes(), snapDay, headNow)").length - 1, 2);
      assert.ok(!/readNearRan\(/.test(table), "表の台本も名前だけの数えを使わない");
      const be = readFileSync("scripts/brain-exam.ts", "utf8");
      assert.ok(be.includes("keyedMiss: keyedMissOf(dbSnap, p.id) - keyedBefore, head: head || null, envFp: ENV_FP.hash });"), "brain-exam は印に版（meta.json の head と同じ）と env の指紋を書く");
      const bad = fn.replace(CALL, 'readNearRan(join(examCacheRoot(), "db-snapshot"), day)');
      assert.notEqual(bad, fn); assert.ok(/readNearRan\(/.test(bad), "自己点検: 名前だけの数えに戻した形は見つける");
    });
    await t("表の控えを読む: *.realmiss.json だけ・読めない物は落とす・置き場が無ければ空", () => {
      const rd = join(root, "notes"); mkdirSync(rd, { recursive: true });
      writeFileSync(join(rd, "rt-main-1227.realmiss.json"), JSON.stringify({ snapDay: "2026-12-27", parts: [{ ids: ["q1"], completed: true }] }));
      writeFileSync(join(rd, "rt-on-1227.realmiss.json"), "{壊れた");
      writeFileSync(join(rd, "rt-main-1227.jsonl"), "{}");
      const notes = readTableNotesIn(rd);
      assert.equal(notes.length, 1);
      assert.deepEqual([...ranFromNotes(notes, "2026-12-27")], ["q1"]);
      assert.deepEqual(readTableNotesIn(join(root, "無い")), []);
    });
    await t("env ごとの数えの道（#1698 12/31・12/30 の晩の形）: 別の env の印は流れていない側・下ごしらえの結果の行から印を置くと全部 on の組は行の無い問題だけ流す", () => {
      const dir = join(root, "snap-env-1231"), day = "2026-12-30", H = "cead28b90";
      for (const id of ["q1", "q2"]) {
        assert.ok(markNearRan(dir, day, id, { label: "rf1771-off-1230", keyedMiss: 0, head: H, envFp: "c3bc65700c" }));
        assert.ok(markNearRan(dir, day, id, { label: "rf1771-on-1230", keyedMiss: 0, head: H, envFp: "6e6c9ee4bd" }));
      }
      const ids = ["q1", "q2", "q3"];
      const headOnly = readNearRanAt(dir, day, ids, { head: H });
      assert.deepEqual([...headOnly.ran].sort(), ["q1", "q2"], "版だけなら流れた（12/30 の表の数え）");
      const atMain = readNearRanAt(dir, day, ids, { head: H, envFp: "26c197be1b", envStrict: true });
      const atOn = readNearRanAt(dir, day, ids, { head: H, envFp: "5a660071e1", envStrict: true });
      assert.deepEqual([...atMain.ran], []); assert.deepEqual(atMain.envDiff, ["q1", "q2"]);
      const d = decideNearPrep({ ids, ran: headOnly.ran, day, group: "main", env: {}, ranBySide: { main: atMain.ran, on: atOn.ran } });
      assert.deepEqual(d.unranBySide, { main: ids, on: ids });
      // 下ごしらえ（全部 on の env）の結果の行: q1・q3 は行がある（失敗の行でも流れた）・q2 は長さの上限で行が無い
      const rd = join(root, "prep-res-1231"); mkdirSync(rd, { recursive: true });
      writeFileSync(join(rd, "rt-main-1230-prep-on.jsonl"), [JSON.stringify({ id: "q1", error: "stub" }), JSON.stringify({ id: "q3", error: "stub" }), JSON.stringify({ id: "../x" }), "{途中"].join("\n"));
      writeFileSync(join(rd, "rt-main-1230-prep-on.matmiss.json"), JSON.stringify({ byProblem: { q1: 3, q3: 0, "?": 2 } }));
      const ran = readPrepRan(rd, "rt-main-1230-prep-on");
      assert.deepEqual([...ran.ids].sort(), ["q1", "q3"], "形でない id は読まない"); assert.deepEqual(ran.keyedBy, { q1: 3 });
      for (const id of prepRanIdsOf(d.unranBySide?.on ?? [], ran.ids)) assert.ok(markNearRan(dir, day, id, { label: "rt-main-1230-prep-on", keyedMiss: (ran.keyedBy as Record<string, number>)[id] ?? 0, head: H, envFp: "5a660071e1" }));
      const atOn2 = readNearRanAt(dir, day, ids, { head: H, envFp: "5a660071e1", envStrict: true });
      assert.deepEqual([...atOn2.ran].sort(), ["q1", "q3"]);
      const on = decideNearPrep({ ids, ran: new Set(ids), day, group: "on", env: {}, ranBySide: { on: atOn2.ran } });
      assert.deepEqual(on.unranBySide, { on: ["q2"] }, "全部 on の組は行の無かった q2 だけ流す（12/30 は版だけで 0/80 要らない）");
      assert.ok(readNearRanAt(dir, day, ["q1"], { head: H, envFp: "c3bc65700c", envStrict: true }).ran.has("q1"), "前の回の印は残る（runs）");
      assert.deepEqual(readPrepRan(join(root, "無い"), "x"), { ids: [], keyedBy: {} });
    });
    await t("配線（#1698 12/31）: 表の台本は env ごとに数え（指紋＝子と同じ計り方）、env ごとの問題だけ流し、流れた問題に印を置く", () => {
      const table = readFileSync("scripts/realmiss-table-run.ts", "utf8").replace(/\r\n/g, "\n");
      const rg = table.slice(table.indexOf("async function runGroup("), table.indexOf("let spent = 0, worst: number | null = 0;"));
      assert.ok(rg.length > 100, "runGroup の頭が読める");
      assert.ok(rg.includes("const envStrict = nearPrepEnvStrict(process.env) && wantSides.every("), "係と同じスイッチで env を合わせる");
      assert.ok(rg.includes("prepSideFpOf(prepSideEnvOf({ group: o.group, side: s, cand: o.cand, childEnv, snapDay }))"), "指紋は下ごしらえの env と同じ作りから計る");
      assert.ok(rg.includes("envFp: fpBySide[s] ?? null, envStrict: true"), "印の指紋で数える");
      assert.ok(rg.includes("...(envStrict ? { ranBySide: Object.fromEntries(atBySide.map("), "env ごとの数えを決めに渡す（env を合わせる時）");
      assert.ok(rg.includes("unranBySide: prepD.unranBySide, fpBySide, head: headNow"), "env ごとの問題と指紋を下ごしらえに渡す");
      const rp = table.slice(table.indexOf("async function runNearPrep("), table.indexOf("o.prep.resolve = resolveNearNow();"));
      assert.ok(rp.includes("const ids = o.unranBySide?.[side] ?? o.unran;"), "env ごとの問題だけ流す");
      assert.ok(rp.includes("nearPrepArgv({ label, ids, draftIds: ids.filter("), "流すのはその env の問題");
      assert.ok(rp.includes("markPrepRan(o.snapRoot, o.snapDay, prepRanIdsOf(ids, ran.ids)"), "流れた問題に印を置く");
      const iRan = rp.indexOf("readPrepRan(RESULTS_DIR, label)"), iMv = rp.indexOf("movePrepResults(RESULTS_DIR, label");
      assert.ok(iRan > 0 && iMv > iRan, "結果のファイルを移す前に読む");
      assert.ok(rp.includes("prepSideEnvOf({ group: o.group, side, cand: o.cand, childEnv: o.childEnv, snapDay: o.snapDay })"), "流す env と数える env は同じ関数");
      assert.ok(table.includes("examEnvFingerprintVsBase(env as Record<string, string | undefined>).hash"), "指紋は brain-exam の ENV_FP と同じ関数");
      const be = readFileSync("scripts/brain-exam.ts", "utf8");
      assert.ok(be.includes("const ENV_FP = examEnvFingerprintVsBase(process.env);"), "子の指紋の計り方（変わったら表の台本も見直す）");
      // 自己点検: env ごとの数えを外した形（12/30 の形）は見つける
      const bad = rg.replace("...(envStrict ? { ranBySide: Object.fromEntries(atBySide.map(", "...(false ? { ranBySide: Object.fromEntries(atBySide.map(");
      assert.notEqual(bad, rg); assert.ok(!bad.includes("...(envStrict ? { ranBySide: Object.fromEntries(atBySide.map("), "自己点検: env ごとの数えを渡さない形は見つける");
    });
  } finally { rmSync(root, { recursive: true, force: true }); }
  console.log(`exam-near-prep ok ${n}`);
})().catch((e) => { console.error(e); process.exit(1); });
