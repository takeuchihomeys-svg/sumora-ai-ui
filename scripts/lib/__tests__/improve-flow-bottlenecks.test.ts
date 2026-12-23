// scripts/lib/__tests__/improve-flow-bottlenecks.test.ts — 改善の流れの詰まりの判定（KB 9e0ef8e5・12/23 の実物の4つが赤になるか）
//   実行: npx tsx scripts/lib/__tests__/improve-flow-bottlenecks.test.ts
import assert from "node:assert/strict";
import { judgeFlow, flowMorningLines, flowLedgerTitle, recordOnlyOffFromSource, unreadSkippedTalking, nightOutTally, stationLearnFromCauses, IMPROVE_FLOW_BOTTLENECKS, type FlowFacts } from "../improve-flow-bottlenecks";

let ok = 0;
const t = (name: string, fn: () => void) => { fn(); ok++; void name; };
const NOW = Date.parse("2026-12-23T02:00:00Z"); // JST 12/23 11:00
const green: FlowFacts = {
  nowMs: NOW,
  watch: { day: "2026-12-23", mode: "dry", names: 32, judged: 9 },
  tablePct: 32,
  exam: { fileLabels: ["a", "b"], dbLabels: ["a", "b"], noKeyLines: 0 },
  yuma: { names: [], turns7d: 0 },
  pctLong: { pct10: [], pct50: [] },
  runners: [{ name: "run.lock", exists: true, beatAgeMin: 0 }, { name: "run-remote-1.lock", exists: true, beatAgeMin: 1 }, { name: "run-remote-2.lock", exists: true, beatAgeMin: 1 }],
  offBacklog: { now: 140, weekAgo: 159 },
  lastBrainExamAt: "2026-12-22T14:00:00Z",
  recordOnlyOff: [],
  morningRuns: ["2026-12-23", "2026-12-22", "2026-12-21", "2026-12-20", "2026-12-19", "2026-12-18", "2026-12-17"],
  talkingWhileSkipped: [],
  ownerQuestions: { open: [{ id8: "q1", touchedAt: "2026-12-22T03:00:00Z" }], lastCreatedAt: "2026-12-22T03:00:00Z", waitingOwner3d: 5, pending: { rows: 0, at: "2026-12-22T13:00:00Z" } },
  ownerPointers: { receivedOld: 0, oldestReceivedAt: null, created7d: 4, kbDecisions7d: 4 },
  nightJobs: { night: "2026-12-22", total: 116, failed: 1, keyFailed: 0, chainFailed: 0, otherFailed: ["audit-x"] },
  envKeys: [{ where: "exam-night（係・晩の台本）", exists: true, hasKey: true }, { where: "元の場所（手で回す台本）", exists: true, hasKey: true }],
  stationLearn: { servedBad: 0, openRecent: 4, closed14d: 2 },
};
const st = (f: FlowFacts, id: string) => judgeFlow(f).find((r) => r.id === id)!;

t("全部そろえば全部緑", () => assert.deepEqual(judgeFlow(green).filter((r) => r.state !== "ok").map((r) => r.id), []));
t("id は重ならない（朝の1枚と台帳の題の鍵）", () => assert.equal(new Set(IMPROVE_FLOW_BOTTLENECKS.map((r) => r.id)).size, IMPROVE_FLOW_BOTTLENECKS.length));
// 12/23 の実物 ①: ROLLOUT_WATCH が env に無く、見張りが一度も判断していなかった（表の pct は32本）
t("実物①: 見張りの記録が無く表に pct がある＝赤", () => assert.equal(st({ ...green, watch: { day: null, mode: null, names: null, judged: null } }, "watch_running").state, "bad"));
t("見張りの記録が2日前＝赤", () => assert.equal(st({ ...green, watch: { ...green.watch, day: "2026-12-21" } }, "watch_running").state, "bad"));
t("見張りが表の pct を見ていない（見た0本）＝赤", () => assert.equal(st({ ...green, watch: { ...green.watch, names: 0 } }, "watch_running").state, "bad"));
t("見張りの形が off＝赤", () => assert.equal(st({ ...green, watch: { ...green.watch, mode: "off" } }, "watch_running").state, "bad"));
t("昨日の夜の記録（JST の前の日）は緑", () => assert.equal(st({ ...green, watch: { ...green.watch, day: "2026-12-22" } }, "watch_running").state, "ok"));
// 12/23 の実物 ②: 鍵の無い係が流した結果が DB に残らなかった
t("実物②: DB に無い結果がある＝赤", () => { const r = st({ ...green, exam: { fileLabels: ["a", "w1-holdnew-tsc1"], dbLabels: ["a"], noKeyLines: 0 } }, "exam_results_in_db"); assert.equal(r.state, "bad"); assert.ok(r.why.includes("w1-holdnew-tsc1")); });
t("係の記録に「DBには残せません」＝赤", () => assert.equal(st({ ...green, exam: { ...green.exam, noKeyLines: 3 } }, "exam_results_in_db").state, "bad"));
// 12/23 の実物 ③: YUMA の会話が 11/10 から0番なのに段 yuma が残っていた
t("実物③: YUMA の会話0で段 yuma がある＝赤", () => assert.equal(st({ ...green, yuma: { names: ["PREF_MAP_BRAIN"], turns7d: 0 } }, "yuma_gate_dead").state, "bad"));
t("YUMA の会話があれば段 yuma は緑", () => assert.equal(st({ ...green, yuma: { names: ["PREF_MAP_BRAIN"], turns7d: 3 } }, "yuma_gate_dead").state, "ok"));
// 12/23 の実物 ④: レーン2の鍵の鼓動が9123分前
t("実物④: 係の鼓動が古い・鍵が無い＝赤", () => {
  const r = st({ ...green, runners: [{ name: "run.lock", exists: true, beatAgeMin: 0 }, { name: "run-remote-1.lock", exists: true, beatAgeMin: 0 }, { name: "run-remote-2.lock", exists: true, beatAgeMin: 9123 }] }, "runners_alive");
  assert.equal(r.state, "bad"); assert.ok(r.why.includes("9123"));
  assert.equal(st({ ...green, runners: [{ name: "run.lock", exists: false, beatAgeMin: null }] }, "runners_alive").state, "bad");
});
t("係の鍵を読めない（このPCでない）は？", () => assert.equal(st({ ...green, runners: [] }, "runners_alive").state, "unknown"));
t("作ったまま off が減っていない＝赤（12/23 は 155→159）", () => assert.equal(st({ ...green, offBacklog: { now: 159, weekAgo: 155 } }, "off_backlog_shrinking").state, "bad"));
t("山の数が無いと？", () => assert.equal(st({ ...green, offBacklog: { now: 159, weekAgo: null } }, "off_backlog_shrinking").state, "unknown"));
t("pct:10・pct:50 の長居＝赤", () => { assert.equal(st({ ...green, pctLong: { pct10: ["X"], pct50: [] } }, "pct10_long").state, "bad"); assert.equal(st({ ...green, pctLong: { pct10: [], pct50: ["Y"] } }, "pct50_long").state, "bad"); });
t("ブレインの試験が36時間より前＝赤", () => assert.equal(st({ ...green, lastBrainExamAt: "2026-12-21T13:00:00Z" }, "brain_exam_nightly").state, "bad"));
t("朝の1枚: 赤の数と次の一手が出る", () => {
  const lines = flowMorningLines(judgeFlow({ ...green, yuma: { names: ["A"], turns7d: 0 } }));
  assert.ok(lines[0].includes("赤 1/"));
  assert.ok(lines.some((l) => l.startsWith("- 赤｜段 yuma") && l.includes("→ 4704e294")));
});
t("台帳の題は毎朝同じ（理由の数で変わらない）", () => { const r = st({ ...green, offBacklog: { now: 159, weekAgo: 155 } }, "off_backlog_shrinking"); assert.equal(flowLedgerTitle(r), "改善の流れの詰まり: 作ったまま off の山が1週間で減っている"); });
// 12/23 昼の実物 ⑤: 記録だけなのに既定 off・表に行なしのスイッチ（名簿の実物の行の形）
const SRC = [
  `  { name: "COND_UNREAD_DAILY", defaultStage: { kind: "off" } }, // 2026-12-11 作業員F（竹内さん 12/11 昼）: 毎朝の self-improve に条件の読み残しの言い方 上位10と人数（記録だけ・quality_daily cond_unread_top）`,
  `  { name: "REPLY_MATCH_AIX_BY_TEXT", defaultStage: { kind: "off" } }, // 2026-12-21 W2（統括役の頼み・型E）: 返信の一致の物差しで…（見張りの aix_by_text_staff_fact と揃える・記録だけ・aix-by-text-turn.ts）`,
  `  { name: "EXAM_GATE_ACTUAL_RATIO", defaultStage: { kind: "off" } }, // 費用の④つなぎ 試験の係の晩の上限の関所に 前の3晩の 実際÷見込み の比を掛ける（試験の係の側だけ・off は記録だけ）`,
  `  { name: "SHADOW_REACH", defaultStage: { kind: "off" } }, // #823 影の届き（記録だけ）`,
  `  { name: "WATCH_FIRST_MOVE", defaultStage: { kind: "off" } }, // 2026-12-16 見張りの最初の一手（記録だけ）`,
  `  { name: "BRAIN_X", defaultStage: { kind: "off" } }, // 2026-12-01 ブレインの判断を変える（記録だけでなく本文も変える）`,
  `  { name: "ON_ONE", defaultStage: { kind: "all" } }, // 2026-12-01 記録だけ`,
].join("\n");
t("名簿の読み: 記録だけ・既定 off・表に行なしだけ拾い、日付も取る", () => {
  const got = recordOnlyOffFromSource(SRC, new Set(["WATCH_FIRST_MOVE"]));
  assert.deepEqual(got, [{ name: "COND_UNREAD_DAILY", since: "2026-12-11" }, { name: "REPLY_MATCH_AIX_BY_TEXT", since: "2026-12-21" }, { name: "SHADOW_REACH", since: null }]);
});
t("名簿の読み: Windows の CRLF でも同じ数を拾う（12/23 本番の1回目は0本に見えた）", () => assert.equal(recordOnlyOffFromSource(SRC.replace(/\n/g, "\r\n"), new Set(["WATCH_FIRST_MOVE"])).length, 3));
t("実物⑤: 竹内さんの頼みの朝の1行が12日 off＝赤・日付なしも赤・2日前は緑", () => {
  const r = st({ ...green, recordOnlyOff: recordOnlyOffFromSource(SRC, new Set()) }, "record_only_off_long");
  assert.equal(r.state, "bad"); assert.ok(r.why.includes("COND_UNREAD_DAILY（12-11〜）") && r.why.includes("SHADOW_REACH（日付なし）") && !r.why.includes("REPLY_MATCH_AIX_BY_TEXT"));
  assert.equal(st({ ...green, recordOnlyOff: [{ name: "REPLY_MATCH_AIX_BY_TEXT", since: "2026-12-21" }] }, "record_only_off_long").state, "ok");
  assert.equal(st({ ...green, recordOnlyOff: null }, "record_only_off_long").state, "unknown");
});
// 12/23 昼の実物 ⑥: 朝の自己改善が 12/14〜12/22 の9日1回も走っていなかった（書いた時刻: 12/13 06:52 の次が 12/23 09:08）
t("実物⑥: 朝の自己改善の9日の抜け＝赤（抜けた日が出る）", () => {
  const r = st({ ...green, morningRuns: ["2026-12-23", "2026-12-13", "2026-12-11"] }, "morning_report_daily");
  assert.equal(r.state, "bad"); assert.ok(r.why.includes("走ったのは 1日") && r.why.includes("12-22・12-21"));
});
// 12/23 昼の実物 ⑦: フォロー解除の取り違えでブレインが見送ったまま、お客様は話していた（ed7695c5 イエヤス）。a27f2d0a は話した後のブロック（正しい）
t("実物⑦: ブレインが読んでいない発言だけ残す（話した後のブロックは外す）", () => {
  const rows = [
    { id: "ed7695c5-0000-0000-0000-000000000000", status: "unfollowed", brainFullAt: "2026-09-06T09:31:00Z" }, // 全体の読みが 09/06 で止まっている
    { id: "a27f2d0a-0000-0000-0000-000000000000", status: "unfollowed", brainFullAt: "2026-12-23T03:16:00Z" }, // 12:15 の発言を 12:16 に読んだ後にブロック
  ];
  const last = new Map([["ed7695c5-0000-0000-0000-000000000000", "2026-12-21T06:50:00Z"], ["a27f2d0a-0000-0000-0000-000000000000", "2026-12-23T03:15:00Z"]]);
  assert.deepEqual(unreadSkippedTalking(rows, last), [{ id8: "ed7695c5", status: "unfollowed", lastAt: "2026-12-21T06:50:00Z" }]);
  assert.deepEqual(unreadSkippedTalking([{ ...rows[1], brainFullAt: null }], last).map((x) => x.id8), ["a27f2d0a"]); // 一度も読んでいなければ残す
});
t("実物⑦: 読んでいない発言がある会話＝赤（id 頭8字と最後の発言の JST が出る）・読めないと？", () => {
  const r = st({ ...green, talkingWhileSkipped: [{ id8: "ed7695c5", status: "unfollowed", lastAt: "2026-12-21T06:50:00Z" }] }, "talking_while_skipped");
  assert.equal(r.state, "bad"); assert.ok(r.why.includes("会話 1") && r.why.includes("ed7695c5 unfollowed・最後 12-21 15:50"));
  assert.equal(st({ ...green, talkingWhileSkipped: null }, "talking_while_skipped").state, "unknown");
});
t("直った後は3日で緑に戻る（古い9日の抜けで1週間赤が残らない）", () => {
  assert.equal(st({ ...green, morningRuns: ["2026-12-23", "2026-12-22", "2026-12-21", "2026-12-13"] }, "morning_report_daily").state, "ok");
  // 一日おきに抜ける（揺れる）時は直近3日に抜けが入るので赤
  assert.equal(st({ ...green, morningRuns: ["2026-12-23", "2026-12-21", "2026-12-19", "2026-12-17"] }, "morning_report_daily").state, "bad");
});
t("9時を過ぎて今日の分が無い＝赤・9時前は昨日までの7日で見る", () => {
  const noToday = green.morningRuns!.filter((d) => d !== "2026-12-23").concat("2026-12-16");
  const r = st({ ...green, morningRuns: noToday }, "morning_report_daily");
  assert.equal(r.state, "bad"); assert.ok(r.why.includes("今日の分がまだ無い"));
  const before9 = Date.parse("2026-12-23T22:30:00Z"); // JST 12/24 07:30
  assert.equal(st({ ...green, nowMs: before9 }, "morning_report_daily").state, "ok");
  assert.equal(st({ ...green, morningRuns: null }, "morning_report_daily").state, "unknown");
});
// 12/23 昼の実物 ⑧: 台帳は 12/05 から足されず未回答17（10/23〜・一度も見せていない）・晩の口の控え15問（12/12）が台帳の外・答え待ちの作業は3日で47行
const q1223 = { open: Array.from({ length: 17 }, (_, i) => ({ id8: `q${i}`, touchedAt: i === 0 ? "2026-10-23T01:00:00Z" : "2026-12-05T01:00:00Z" })), lastCreatedAt: "2026-12-05T01:00:00Z", waitingOwner3d: 47, pending: { rows: 15, at: "2026-12-12T13:38:58Z" } };
t("実物⑧: 確認事項が台帳に入らず見せてもいない＝赤（3つの理由が全部出る）", () => {
  const r = st({ ...green, ownerQuestions: q1223 }, "owner_questions_stock");
  assert.equal(r.state, "bad");
  assert.ok(r.why.includes("答え待ちの作業が3日で 47行") && r.why.includes("最後に足したのは 12-05"));
  assert.ok(r.why.includes("控えに 15問") && r.why.includes("12-12 から"));
  assert.ok(r.why.includes("見せていない未回答 17問") && r.why.includes("一番古いのは 10-23"));
});
t("問いを足して見せ直し・控えを入れれば緑（答え待ちの作業が多くても、台帳の問いと一緒に動いていれば赤にしない）", () => {
  const fixed = { open: [{ id8: "a", touchedAt: "2026-12-23T01:30:00Z" }, { id8: "b", touchedAt: "2026-12-23T01:30:00Z" }], lastCreatedAt: "2026-12-23T01:00:00Z", waitingOwner3d: 47, pending: { rows: 0, at: "2026-12-12T13:38:58Z" } };
  assert.equal(st({ ...green, ownerQuestions: fixed }, "owner_questions_stock").state, "ok");
  // 古い問いでも、見せ直した（updated_at を今にした）なら新しく足していなくても緑
  assert.equal(st({ ...green, ownerQuestions: { ...fixed, lastCreatedAt: "2026-12-05T01:00:00Z" } }, "owner_questions_stock").state, "ok");
  // 答え待ちが無く未回答も無ければ緑・控えの日付が2日以内なら残っていても待つ
  assert.equal(st({ ...green, ownerQuestions: { open: [], lastCreatedAt: null, waitingOwner3d: 0, pending: { rows: 3, at: "2026-12-22T13:00:00Z" } } }, "owner_questions_stock").state, "ok");
  assert.equal(st({ ...green, ownerQuestions: null }, "owner_questions_stock").state, "unknown");
});
// 12/23 昼の実物 ⑨: 指摘の帳面 396行のうち301行が受けたまま（11/10〜）・7日で帳面に入った行は0・同じ7日で竹内さんの決定は設計知見に入っていた
t("実物⑨: 決定を設計知見に入れたのに帳面は0・受けたままが3日を超える＝赤（両方の理由）", () => {
  const r = st({ ...green, ownerPointers: { receivedOld: 301, oldestReceivedAt: "2026-11-10T03:00:00Z", created7d: 0, kbDecisions7d: 9 } }, "owner_pointers_flow");
  assert.equal(r.state, "bad");
  assert.ok(r.why.includes("設計知見に 9行入れたのに、指摘の帳面に入った行は0") && r.why.includes("受けたまま3日を超える指摘 301") && r.why.includes("2026-11-10"));
  // 決定が7日で0なら、帳面が0でも「入っていない」の赤にはしない（受けたままだけを見る）
  assert.equal(st({ ...green, ownerPointers: { receivedOld: 0, oldestReceivedAt: null, created7d: 0, kbDecisions7d: 0 } }, "owner_pointers_flow").state, "ok");
  assert.equal(st({ ...green, ownerPointers: null }, "owner_pointers_flow").state, "unknown");
});
// 12/23 昼の実物 ⑩: 晩の費用0の仕事の出力（night-out/2026-12-22）の先頭の誤りをそのまま使う
const out = (name: string, status: string, body: string) => ({ name, body: `# ${name}\n# 引数: scripts/${name}.ts\n# 終わりの番号: ${status}・2秒・2026-12-22T13:00:25.014Z\n\n${body}` });
t("実物⑩の数え: 鍵が無い・公開の鍵の拒否・鍵の未設定は鍵、ENOENT と「の JSON が要る」は前の段の連鎖、それ以外はその他（頭の無いファイルは数えない）", () => {
  const n = nightOutTally([
    out("audit-route-progress-takeuchi", "1", "# stderr\n[supabase-server] SUPABASE_SERVICE_ROLE_KEY が無いので公開キーで動かします\nError: supabaseKey is required."),
    out("audit-aix-miss-causes", "1", "  message: 'permission denied for table quality_daily'"),
    out("find-aix-gaps", "2", "# stderr\nNEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY が未設定（--env-file=.env.local）"),
    out("audit-route-next-stone", "1", "Error: ENOENT: no such file or directory, open 'C:\\Users\\x\\.claude\\exam-cache\\conductor-marks\\route-progress-60d-2026-12-22.json'"),
    out("audit-promise-lifecycle", "1", "# stderr\n--kinds と --b1 の JSON が要る"),
    out("audit-route-station-daily", "1", "# stderr\n--from=<audit-route-progress-takeuchi の json> が要る"),
    out("mechanism-candidates", "0", "書いた: mechanism-candidates.json"),
    out("audit-new-thing", "1", "TypeError: x is not a function"),
    { name: "README", body: "メモ" },
  ]);
  assert.deepEqual(n, { total: 8, failed: 7, keyFailed: 3, chainFailed: 3, otherFailed: ["audit-new-thing"] });
});
t("実物⑩: 12/22 の晩 116本中73本落ち（鍵 56）＝赤・型の内訳を出す", () => {
  const r = st({ ...green, nightJobs: { night: "2026-12-22", total: 116, failed: 73, keyFailed: 56, chainFailed: 17, otherFailed: [] } }, "night_zero_cost_jobs");
  assert.equal(r.state, "bad");
  assert.ok(r.why.includes("116本中 73本落ちた") && r.why.includes("DB の鍵 56") && r.why.includes("前の段の連鎖 17"));
});
t("晩に流れていない（12/13・14・17・18 の形）＝赤・23時を過ぎたら今晩の分を待つ", () => {
  const r = st({ ...green, nightJobs: { ...green.nightJobs!, night: "2026-12-21" } }, "night_zero_cost_jobs");
  assert.equal(r.state, "bad");
  assert.ok(r.why.includes("12-22 の晩に流れていない") && r.why.includes("12-21 の晩"));
  assert.equal(st({ ...green, nowMs: Date.parse("2026-12-23T14:30:00Z") }, "night_zero_cost_jobs").state, "bad"); // JST 23:30・今晩 12/23 の分が無い
  assert.equal(st({ ...green, nowMs: Date.parse("2026-12-23T13:30:00Z") }, "night_zero_cost_jobs").state, "ok"); // JST 22:30・まだ流している途中
  assert.equal(st({ ...green, nightJobs: { night: null, total: 0, failed: 0, keyFailed: 0, chainFailed: 0, otherFailed: [] } }, "night_zero_cost_jobs").state, "bad");
});
t("鍵でない落ちが4本までは緑（12/12 までのいつもの晩は1本前後）・5本で赤・鍵で1本でも赤・置き場が無ければ？", () => {
  const four = { night: "2026-12-22", total: 116, failed: 4, keyFailed: 0, chainFailed: 0, otherFailed: ["a", "b", "c", "d"] };
  assert.equal(st({ ...green, nightJobs: four }, "night_zero_cost_jobs").state, "ok");
  assert.equal(st({ ...green, nightJobs: { ...four, failed: 5, otherFailed: ["a", "b", "c", "d", "e"] } }, "night_zero_cost_jobs").state, "bad");
  assert.equal(st({ ...green, nightJobs: { ...four, failed: 1, keyFailed: 1, otherFailed: [] } }, "night_zero_cost_jobs").state, "bad");
  assert.equal(st({ ...green, nightJobs: null }, "night_zero_cost_jobs").state, "unknown");
});
// 12/23 昼の実物 ⑪: 12/16 17:13 に .env.local が Vercel CLI で作り直され、鍵の行が消えた（12/23 08:54 まで7日）
t("実物⑪: exam-night の .env.local に鍵の行が無い＝赤（どこに無いかを出す）・.env.local が無いのも赤", () => {
  const r = st({ ...green, envKeys: [{ where: "exam-night（係・晩の台本）", exists: true, hasKey: false }, { where: "元の場所（手で回す台本）", exists: true, hasKey: true }] }, "service_key_files");
  assert.equal(r.state, "bad");
  assert.ok(r.why.includes("exam-night") && !r.why.includes("元の場所"));
  const gone = st({ ...green, envKeys: [{ where: "exam-night（係・晩の台本）", exists: false, hasKey: false }, green.envKeys![1]] }, "service_key_files");
  assert.equal(gone.state, "bad");
  assert.ok(gone.why.includes(".env.local が無い"));
  assert.equal(st({ ...green, envKeys: null }, "service_key_files").state, "unknown");
  assert.equal(st({ ...green, envKeys: [] }, "service_key_files").state, "unknown");
});
// 12/23 昼の実物 ⑦（W2・KB 1c8fe0f8）: 押せなかった駅・言葉の原因の行 162種が全部 open・閉じた行0、配る口が駅でない行 113行を配っていた
t("実物⑦: 配る口が駅でない行を配っている＝赤（数が出る）", () => {
  const r = st({ ...green, stationLearn: { servedBad: 113, openRecent: 4, closed14d: 2 } }, "station_learn_closing");
  assert.equal(r.state, "bad"); assert.ok(r.why.includes("113行"));
});
t("実物⑦: 7日に開いた行があるのに14日で1行も閉じていない＝赤・開いた行が無ければ閉じなくても緑", () => {
  const r = st({ ...green, stationLearn: { servedBad: 0, openRecent: 18, closed14d: 0 } }, "station_learn_closing");
  assert.equal(r.state, "bad"); assert.ok(r.why.includes("18種") && r.why.includes("閉じていない"));
  assert.equal(st({ ...green, stationLearn: { servedBad: 0, openRecent: 0, closed14d: 0 } }, "station_learn_closing").state, "ok");
});
t("原因の表を読めない・事実が無い＝？・配る口だけ読めない時は輪が回っていても？（赤は先に出す）", () => {
  assert.equal(st({ ...green, stationLearn: null }, "station_learn_closing").state, "unknown");
  const { stationLearn: _drop, ...noFact } = green; void _drop;
  assert.equal(st(noFact as FlowFacts, "station_learn_closing").state, "unknown");
  assert.equal(st({ ...green, stationLearn: { servedBad: null, openRecent: 4, closed14d: 2 } }, "station_learn_closing").state, "unknown");
  assert.equal(st({ ...green, stationLearn: { servedBad: null, openRecent: 4, closed14d: 0 } }, "station_learn_closing").state, "bad");
});
t("原因の行の数え: 3つの形だけ・7日の open・14日の閉じ（状態が空は open）", () => {
  const d = (h: number) => new Date(NOW - h * 3_600_000).toISOString();
  const got = stationLearnFromCauses([
    { cause_key: "station_missing:realpro:-:小路", status: "open", last_seen: d(30), fixed_at: null },
    { cause_key: "route_missing:itandi:阪神本線", status: null, last_seen: d(100), fixed_at: null },
    { cause_key: "area_unresolved:realpro:all", status: "open", last_seen: d(24 * 8), fixed_at: null },
    { cause_key: "station_missing:realpro:-:谷町4丁目", status: "fixed", last_seen: d(24 * 20), fixed_at: d(5) },
    { cause_key: "station_missing:realpro:-:難波", status: "fixed", last_seen: d(24 * 30), fixed_at: d(24 * 15) },
    { cause_key: "fill_timeout:realpro", status: "open", last_seen: d(1), fixed_at: null },
  ], NOW);
  assert.deepEqual(got, { openRecent: 2, closed14d: 1 });
});
console.log(`improve-flow-bottlenecks ok ${ok}`);
