// scripts/lib/__tests__/merge-wait.test.ts — 作業員が sha で報告した直しの合流待ち（scripts/lib/merge-wait.ts・流れの点検 worker_merge_wait・KB 4a34cb19）
//   実行: npx tsx scripts/lib/__tests__/merge-wait.test.ts
//   2026-12-25 作業員W2: 実物の形（12/24 の報告が 23〜38時間 main に無い・統括役の「7c2bd73ad は入れない」・合流の枝の merge 9b9f7c989）で、
//   数えから外す物（main の祖先・同じ題・合流の枝・wip・入れない決め）と待ちを分け、線 30時間を超えた待ちだけが赤になるかを見る
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  shasOfRef, reportsOf, textReportRows, shaState, declinesOf, planMergeWait, readMergeGit, mergeWaitFacts, mergeWaitVerdict,
  MERGE_TEXT_SHA_RE, MERGE_TEXT_SHA_SQL,
  MERGE_WAIT_HOURS, MERGE_WAIT_WINDOW_DAYS, MERGE_WAIT_MAIN_LOG, type MergeWaitGit, type GitRun,
} from "../merge-wait";
import { IMPROVE_FLOW_BOTTLENECKS, judgeFlow, type FlowFacts } from "../improve-flow-bottlenecks";

let ok = 0;
const t = (name: string, fn: () => void) => { fn(); ok++; void name; };
const H = 3_600_000;
const NOW = Date.parse("2026-12-25T09:05:00Z"); // JST 12/25 18:05
const jst = (s: string) => new Date(Date.parse(`${s}:00+09:00`)).toISOString(); // "2026-12-24T04:18" → ISO
const full = (p: string) => (p + "f".repeat(40)).slice(0, 40);
const MAIN = full("6ca1fb62f");

// 手元の git の偽物: main に入った物・main に無い物（親と題）・手元に無い物
const mainLog: Array<[string, string]> = [
  [MAIN, "data(設計知見のまとめ): kb-digest --write"],
  [full("cd9a1481d"), "fix(q777 を ba80c252 に・7c2bd73ad の重なりを外した版)"],
  [full("48a38896d"), "merge: 作業員W1 の枝"],
  [full("0c4106c5a"), "feat(#1682 段1)"],
  [full("c94c6de0e"), "fix(統括役の直し)"],
  [full("2b2b2b2b2"), "fix(作り直して入った版の題)"],
];
const outCommits: Record<string, { parents: string[]; subject: string }> = {
  [full("fc3a865d1")]: { parents: [full("aaaa00001")], subject: "feat(AIX の机): 差し戻し promise の番だけ" },
  [full("2befda2fe")]: { parents: [full("aaaa00002")], subject: "fix(見張りの黙った止まり)" },
  [full("7c2bd73ad")]: { parents: [full("aaaa00003")], subject: "data(12/24 竹内さんの選択式の答え11本)" },
  [full("7070faa47")]: { parents: [full("aaaa00004")], subject: "feat(試験 #1588・EXAM_QUEUE_USABLE 既定 off)" },
  [full("9b9f7c989")]: { parents: [full("48a38896d"), full("0c4106c5a")], subject: "merge: W2 #1682 段1（0c4106c5a）を合流の枝 tmp-merge-1225a" },
  [full("e463e61b0d1f")]: { parents: [full("aaaa00005")], subject: "feat(#1487 の続き・記録だけ)" },
  [full("21768002a")]: { parents: [full("aaaa00006")], subject: "feat(#1641 本番までの道の地図)" },
  [full("0aa0aa0aa")]: { parents: [full("aaaa00007")], subject: "wip: 途中の控え" },
  [full("1bb1bb1bb")]: { parents: [full("aaaa00008")], subject: "fix(作り直して入った版の題)" },
  // 12/27: 作り直しの前の版と新しい版（どちらも main に無い）・本文だけで報告した sha
  [full("ea587c295")]: { parents: [full("aaaa00010")], subject: "fix(拡張の心拍 poll の60秒の時間切れ)" },
  [full("e399ccffe")]: { parents: [full("aaaa00011")], subject: "fix(拡張の心拍 poll の60秒の時間切れ・今の main の上)" },
  [full("edece3067")]: { parents: [full("aaaa00012")], subject: "fix(頼まれていない約束 REPLY_NO_UNASKED_PROMISE)" },
};
const missing = new Set(["abc1234"]);
function fakeGit(o: { noMain?: boolean; badHead?: boolean; headNotInLog?: boolean; shortCat?: boolean; queueErr?: boolean } = {}): { run: GitRun; calls: Array<{ args: string[]; input?: string }> } {
  const calls: Array<{ args: string[]; input?: string }> = [];
  const run: GitRun = (args, input) => {
    calls.push({ args, input });
    if (args[0] === "rev-parse") { if (o.noMain) throw new Error("fatal: Needed a single revision"); return o.badHead ? "origin/main\n" : `${o.headNotInLog ? full("999999999") : MAIN}\n`; }
    if (args[0] === "log" && args[1].startsWith("--max-count=")) return mainLog.map(([h, s]) => `${h}\t${s}`).join("\n") + "\n";
    // 合流の枝: tmp-merge の頭2つ（1つは main に入った古い枝＝rev-list に渡さない）。push 前の枝には 7070faa47 がある
    if (args[0] === "for-each-ref") { if (o.queueErr) throw new Error("x"); return `${MAIN}\n${full("ccc000001")}\n`; }
    if (args[0] === "rev-list") { assert.deepEqual(args, ["rev-list", full("ccc000001"), "--not", "origin/main"], "main に入った枝の頭は渡さない"); return `${full("ccc000001")}\n${full("7070faa47")}\n`; }
    if (args[0] === "cat-file") {
      const lines = String(input ?? "").split("\n").filter(Boolean).map((p) => {
        if (missing.has(p)) return `${p} missing`;
        if (p === "dead000") return `${p} ambiguous`;
        const hit = [...mainLog.map(([h]) => h), ...Object.keys(outCommits)].find((h) => h.startsWith(p));
        return hit ? `${hit} commit 1234` : `${p} missing`;
      });
      return (o.shortCat ? lines.slice(1) : lines).join("\n") + "\n";
    }
    if (args[0] === "log" && args[1] === "--no-walk=unsorted") return args.slice(3).map((h) => `${h}\t${outCommits[h].parents.join(" ")}\t${outCommits[h].subject}`).join("\n") + "\n";
    throw new Error(`思っていない git ${args.join(" ")}`);
  };
  return { run, calls };
}

// 作業員の報告（work_log の commit_ref の行）: 12/24〜25 の実物の sha と形
const reportRows = [
  { actor: "作業員W2", created_at: jst("2026-12-24T04:18"), commit_ref: "fc3a865d1" },
  { actor: "作業員W2", created_at: jst("2026-12-24T10:49"), commit_ref: "2befda2fe" },
  { actor: "作業員W2", created_at: jst("2026-12-24T13:30"), commit_ref: "7c2bd73ad" },
  { actor: "作業員W2", created_at: jst("2026-12-24T14:23"), commit_ref: "7070faa47" },
  { actor: "作業員W2", created_at: jst("2026-12-24T16:51"), commit_ref: "cd9a1481d" },
  { actor: "W2", created_at: jst("2026-12-25T00:51"), commit_ref: "9b9f7c989" },
  { actor: "作業員W2", created_at: jst("2026-12-25T17:49"), commit_ref: "e463e61b0" },
  { actor: "作業員W1", created_at: jst("2026-12-25T17:42"), commit_ref: "21768002a" },
  { actor: "作業員W1", created_at: jst("2026-12-25T12:00"), commit_ref: "abc1234" },
  { actor: "作業員W2", created_at: jst("2026-12-25T13:00"), commit_ref: "0aa0aa0aa" },
  { actor: "作業員W2", created_at: jst("2026-12-25T13:10"), commit_ref: "1bb1bb1bb" },
  // 同じ sha の後の行（時刻は後・長い形）・統括役の棚卸しの行（main の sha）・sha でない欄
  { actor: "作業員W2", created_at: jst("2026-12-25T17:59"), commit_ref: "e463e61b0d1f" },
  { actor: "統括役", created_at: jst("2026-12-24T05:52"), commit_ref: "c94c6de0e" },
  { actor: "作業員W2", created_at: jst("2026-12-25T15:00"), commit_ref: "none" },
];
// 統括役の行（12/24 16:12・18:14 の実物の形。sha の後ろの同じ句だけで入れないを読む）
const coordLines = [
  { actor: "session", created_at: jst("2026-12-24T18:14"), text: "W2 の 2befda2fe と同じ所に足すので両方の行を残す。\n0時以降: 合流（W1 は f1b22fbe9 まで・7c2bd73ad は入れない）→ tsc 1回 → push" },
  { actor: "session", created_at: jst("2026-12-24T16:12"), text: "W2 の 7c2bd73ad は W1 の 1df3268ba と同じ行を触る→重なりを外した新しい sha を W2 に頼んだ" },
];

t("commit_ref の sha: 7〜40字の16進だけ・小文字・重ねない", () => {
  assert.deepEqual(shasOfRef("7070faa47"), ["7070faa47"]);
  assert.deepEqual(shasOfRef("7070FAA47・4ccbd1fdb,7070faa47"), ["7070faa47", "4ccbd1fdb"]);
  assert.deepEqual(shasOfRef("none"), []); assert.deepEqual(shasOfRef("abc12"), []); assert.deepEqual(shasOfRef(null), []);
});

t("報告: 作業員の行だけ（W2→作業員W2・統括役の棚卸しは数えない）・sha ごとに一番早い行・長い形を残す・古い順", () => {
  const r = reportsOf(reportRows);
  assert.equal(r.length, 11);
  assert.ok(!r.some((x) => x.sha.startsWith("c94c6de")), "統括役の行の sha は報告にしない");
  const e = r.find((x) => x.sha.startsWith("e463e61"))!;
  assert.deepEqual(e, { sha: "e463e61b0d1f", actor: "作業員W2", at: jst("2026-12-25T17:49") }, "一番早い時刻と長い形");
  assert.equal(r.find((x) => x.sha === "9b9f7c989")!.actor, "作業員W2", "W2 は作業員W2");
  assert.deepEqual(r.slice(0, 2).map((x) => x.sha), ["fc3a865d1", "2befda2fe"], "古い順");
  assert.equal(reportsOf([{ actor: "作業員W2", created_at: "x", commit_ref: "fc3a865d1" }]).length, 0, "時刻の無い行は飛ばす");
});

t("git の読み: 6回まで（sha ごとに呼ばない）・手元に無い／曖昧は null・main に無い物だけ親と題を読む・合流の枝は push 前の枝だけ", () => {
  const g0 = fakeGit();
  const shas = [...reportsOf(reportRows).map((r) => r.sha), "dead000"];
  const g = readMergeGit(g0.run, shas)!;
  assert.ok(g);
  assert.deepEqual(g0.calls.map((c) => c.args.slice(0, 2)), [["rev-parse", "--verify"], ["log", `--max-count=${MERGE_WAIT_MAIN_LOG}`], ["for-each-ref", "--format=%(objectname)"], ["rev-list", full("ccc000001")], ["cat-file", "--batch-check"], ["log", "--no-walk=unsorted"]]);
  assert.equal(g0.calls[2].args[2], "refs/heads/tmp-merge-*", "統括役の合流の枝");
  assert.equal(g.mainHead, MAIN);
  assert.deepEqual([...g.queued!], [full("ccc000001"), full("7070faa47")]);
  assert.equal(g.resolved.get("abc1234"), null); assert.equal(g.resolved.get("dead000"), null);
  assert.equal(g.resolved.get("cd9a1481d"), full("cd9a1481d"));
  assert.ok(!g0.calls[5].args.includes(full("cd9a1481d")), "main に入った sha の親と題は読まない");
  const gq = readMergeGit(fakeGit({ queueErr: true }).run, shas)!;
  assert.ok(gq && gq.queued!.size === 0 && gq.resolved.get("cd9a1481d") === full("cd9a1481d"), "合流の枝が読めなくても null にしない（push 待ちの印だけ無し）");
  assert.deepEqual(g.commits.get(full("9b9f7c989"))!.parents, [full("48a38896d"), full("0c4106c5a")]);
  assert.equal(readMergeGit(fakeGit({ noMain: true }).run, shas), null, "origin/main が無い＝null");
  assert.equal(readMergeGit(fakeGit({ badHead: true }).run, shas), null, "頭が sha でない＝null");
  assert.equal(readMergeGit(fakeGit({ headNotInLog: true }).run, shas), null, "頭が main の log に無い＝null");
  assert.equal(readMergeGit(fakeGit({ shortCat: true }).run, shas), null, "cat-file の行の数が合わない＝null（取り違えない）");
  const g1 = fakeGit(); readMergeGit(g1.run, ["cd9a1481d"]);
  assert.ok(!g1.calls.some((c) => c.args[1] === "--no-walk=unsorted"), "main に無い sha が無ければ親と題を読まない");
});

t("1本ごとの分け: 入った・同じ題・合流の枝（親が全部 main）・wip・手元に無い・待ち", () => {
  const g = readMergeGit(fakeGit().run, reportsOf(reportRows).map((r) => r.sha))!;
  const st = (s: string) => shaState(s, g);
  assert.equal(st("cd9a1481d"), "in");
  assert.equal(st("1bb1bb1bb"), "subject", "作り直して同じ題で入った");
  assert.equal(st("9b9f7c989"), "absorbed", "合流の枝の merge で親が全部 main");
  assert.equal(st("0aa0aa0aa"), "wip");
  assert.equal(st("abc1234"), "missing");
  for (const s of ["fc3a865d1", "2befda2fe", "7c2bd73ad", "7070faa47", "e463e61b0d1f", "21768002a"]) assert.equal(st(s), "out", s);
  const half: MergeWaitGit = { ...g, commits: new Map([[full("9b9f7c989"), { parents: [full("48a38896d"), full("aaaa00009")], subject: "merge: 枝" }]]) };
  assert.equal(shaState("9b9f7c989", half), "out", "親の1つが main に無い merge は待ち（枝の中身がまだ入っていない）");
});

t("入れない決め: 統括役の行の sha のすぐ後（同じ句・次の sha の手前まで・16字）か前（見送り: など）だけ・問いや条件は数えない", () => {
  const keys = ["fc3a865d1", "2befda2fe", "7c2bd73ad", "7070faa47", "1df3268ba", "53f0492d2", "3b7536423", "4845c36ce", "e88baec0a", "11936c4cc", "695919781"];
  const d = declinesOf(coordLines, keys);
  assert.deepEqual([...d.keys()], ["7c2bd73"], "実物: 7c2bd73ad は入れない・2befda2fe は両方残す（決めではない）・1df3268ba の前の句は数えない");
  assert.equal(d.get("7c2bd73"), jst("2026-12-24T18:14"));
  const more = declinesOf([
    { actor: "session", created_at: jst("2026-12-24T16:12"), text: "0時以降: 7c2bd73ad の代わりの sha を待って合流・1df3268ba と 7c2bd73ad を同じ回に入れない" },
    { actor: "統括役（棚卸し）", created_at: jst("2026-12-25T01:00"), text: "見送り: 53f0492d2（物差しが古い）・保留 3b7536423" },
    { actor: "session", created_at: jst("2026-12-25T02:00"), text: "4845c36ce を入れないか竹内さんに聞く・fc3a865d1 は見送るか決める・7070faa47 を入れないと動かない" },
    { actor: "session", created_at: jst("2026-12-25T03:00"), text: "e88baec0a は今夜の列の最後に回すが、その後で考えて入れない" },
    { actor: "session", created_at: jst("2026-12-25T04:00"), text: "11936c4cc は W1 の 695919781 の代わり" },
    { actor: "作業員W2", created_at: jst("2026-12-25T05:00"), text: "2befda2fe は入れない（作業員の行は決めにしない）" },
  ], keys);
  assert.deepEqual([...d.keys(), ...more.keys()].sort(), ["3b75364", "53f0492", "6959197", "7c2bd73", "7c2bd73"].sort());
  assert.equal(more.get("7c2bd73"), jst("2026-12-24T16:12"));
  assert.ok(!more.has("1df3268"), "「1df3268ba と」の後ろは次の sha で切る");
  assert.ok(!more.has("4845c36") && !more.has("fc3a865") && !more.has("7070faa"), "問い（入れないか・見送るか）と条件（入れないと）は数えない");
  assert.ok(!more.has("e88baec"), "16字より後ろの言葉は数えない");
  assert.ok(!more.has("11936c4"), "代わりに入る側は数えない（695919781 が代わられる側）");
  assert.ok(!more.has("2befda2"), "作業員の行は数えない");
  const list = declinesOf([{ actor: "session", created_at: jst("2026-12-25T06:00"), text: "4ccbd1f と 7c2bd73 は入れない" }], ["4ccbd1fdb", "7c2bd73ad"]);
  assert.deepEqual([...list.keys()], ["7c2bd73"], "並べた sha は後ろの1本だけ（前の 4ccbd1f は待ちのまま＝赤に倒す）");
  const early = declinesOf([...coordLines, { actor: "session", created_at: jst("2026-12-24T09:00"), text: "7c2bd73ad は入れない" }], keys);
  assert.equal(early.get("7c2bd73"), jst("2026-12-24T09:00"), "一番早い決めの時刻");
});

// 12/27 統括役: 作り直しの前の版だけ外す（12/25 21:08・21:27・21:44 と 12/27 12:58 の統括役の行の実物）
const remakeLines = [
  { actor: "統括役", created_at: jst("2026-12-25T21:08"), text: "11936c4cc は作り直し（26dc685fd・明日の昼の組） / 明日の昼の組: 2977c3111・ac9499eb0・0507ff5c3・26dc685fd・44765204f（W2 の作り直し）・82198f612" },
  { actor: "統括役", created_at: jst("2026-12-25T21:27"), text: "26dc685fd は作り直し（cbfc82535）／ea587c295 は作り直し（e399ccffe）／44765204f は作り直し（69586c07f）。新しい3本はどれも 21:05 の main（ad906597f）の上で、明日の昼の組に入れる。" },
  { actor: "統括役", created_at: jst("2026-12-25T21:44"), text: "合流待ちの sha 30時間超え 6→5（ea587c295 は e399ccffe に作り直し）。残る5本（53f0492d2・f36d84abb・50011c63b・82198f612・2befda2fe）は明日の昼の組（2befda2fe は W2 が作り直し中）。" },
];
const remakeKeys = ["11936c4cc", "26dc685fd", "cbfc82535", "ea587c295", "e399ccffe", "44765204f", "69586c07f", "2befda2fe", "82198f612", "53f0492d2", "2977c3111", "4ccbd1fdb", "ed7a3c3f0", "fc3a865d1", "7070faa47"];
t("作り直し: 前の版だけ外す・新しい版は待ちに残す・新しい版の名が無い（作り直し中）は外さない（12/25 の ea587c295→e399ccffe が両方外れて main から抜けた形）", () => {
  const succ = new Map<string, { sha: string; at: string; of: string }>();
  const d = declinesOf(remakeLines, remakeKeys, succ);
  assert.deepEqual(Object.fromEntries(d), {
    "11936c4": jst("2026-12-25T21:08"), "26dc685": jst("2026-12-25T21:27"), "ea587c2": jst("2026-12-25T21:27"), "4476520": jst("2026-12-25T21:27"),
  }, "実物: 前の版4本だけ（21:44 の「ea587c295 は e399ccffe に作り直し」は前の版の決めを足すだけ・一番早い時刻のまま）");
  assert.ok(!d.has("e399ccf"), "「A は B に作り直し」の B（新しい版）は外さない＝12/25 21:44 に e399ccffe を入れないと読んで仕事ごと消えた形");
  assert.ok(!d.has("cbfc825") && !d.has("69586c0"), "「A は作り直し（B）」の B は外さない");
  assert.ok(!d.has("2befda2"), "「A は W2 が作り直し中」（新しい版の名が無い）は外さない＝新しい版の sha を書くまで待ち");
  assert.ok(!d.has("82198f6") && !d.has("2977c31"), "「44765204f（W2 の作り直し）・82198f612」の並びの次の sha は外さない");
  assert.deepEqual(Object.fromEntries([...succ].map(([k, v]) => [k, `${v.of}→${v.sha}@${v.at.slice(11, 16)}`])), {
    "26dc685": `11936c4→26dc685fd@${jst("2026-12-25T21:08").slice(11, 16)}`,
    cbfc825: `26dc685→cbfc82535@${jst("2026-12-25T21:27").slice(11, 16)}`,
    e399ccf: `ea587c2→e399ccffe@${jst("2026-12-25T21:27").slice(11, 16)}`,
    "69586c0": `4476520→69586c07f@${jst("2026-12-25T21:27").slice(11, 16)}`,
  }, "新しい版の印（一番早い決めの時刻・前の版の頭7字）");
  const later = declinesOf([...remakeLines, { actor: "統括役", created_at: jst("2026-12-27T12:58"), text: "2befda2fe は作り直しの 824910ec5（54d3c8a58 で main）・82198f612 は fa0e9289f で main に入った＝この作業の線はここで閉じる" }], remakeKeys);
  assert.equal(later.get("2befda2"), jst("2026-12-27T12:58"), "新しい版の名を書いた時に前の版を外す");
  assert.ok(!later.has("82198f6"), "「入った」は外す決めではない（main に入ったかは git で見る）");
  const more = declinesOf([
    { actor: "統括役", created_at: jst("2026-12-25T20:53"), text: "4ccbd1fdb は ed7a3c3f0（19時台の作り直し）に置き換え" },
    { actor: "統括役", created_at: jst("2026-12-25T22:00"), text: "fc3a865d1 と 7070faa47 は作り直し中" },
    { actor: "統括役", created_at: jst("2026-12-25T22:10"), text: "2befda2fe は今の main の上で作り直して 82198f612 と一緒に入れる" },
  ], remakeKeys);
  assert.deepEqual([...more.keys()], ["4ccbd1f"], "「A は B（…作り直し）」は A だけ・「A と B は作り直し中」は並び＝どちらも外さない・新しい版の名は作り直しの16字の内だけ（遠い sha は一緒に入れる物）");
  const merged = declinesOf([remakeLines[2]], ["ea587c295"]);
  assert.equal(merged.get("ea587c2"), jst("2026-12-25T21:44"), "新しい版が main に入って待ちの中に無くても（keys に無い）前の版を外す");
  assert.ok(!declinesOf([{ actor: "作業員W2", created_at: jst("2026-12-25T21:27"), text: "ea587c295 は作り直し（e399ccffe）" }], remakeKeys).size, "作業員の行は決めにしない（作り直しも同じ）");
});

t("本文だけの sha: 作業員が commit_ref を空にして本文に「<sha>（枝 w1-…」「<sha>（w2-…」と書いた自分のコミットを報告に数える・土台の sha は数えない", () => {
  const rows = textReportRows([
    { actor: "作業員W1", created_at: jst("2026-12-24T01:45"), summary: "edece3067（枝 w1-nup-newcond-1224・今夜の頭 c4a81fb49 の上）: 問いの中で新しい条件を物件の形で言った番" },
    { actor: "作業員W2", created_at: jst("2026-12-27T12:30"), summary: "65c559bad（w2-1624-legs-1227）: --off-results・脚の照らし" },
    { actor: "作業員W2", created_at: jst("2026-12-27T10:33"), summary: "38f0efe85（w2-matmiss-scope-1227・f746964ae の上・push していない）" },
    { actor: "作業員W2", created_at: jst("2026-12-27T11:55"), summary: "8c2469bf5（枝 w2-appeal-guard-1227・未 push）" },
    { actor: "作業員W2", created_at: jst("2026-12-27T09:13"), summary: "9e94b7bec（1809e6a26 の上）: 解く回に --only" },
    { actor: "統括役", created_at: jst("2026-12-27T12:44"), summary: "ad7f46e2c（枝 boss-next-step-1227・3本とも tsc 0）" },
    { actor: "作業員W1", created_at: jst("2026-12-27T13:00"), summary: null },
  ]);
  assert.deepEqual(rows.map((r) => r.commit_ref), ["edece3067", "65c559bad", "38f0efe85", "8c2469bf5", null, null, null], "枝の名の前の sha だけ（今夜の頭・〜の上 の土台は数えない）");
  assert.deepEqual(reportsOf(rows).map((r) => `${r.actor} ${r.sha}`), ["作業員W1 edece3067", "作業員W2 38f0efe85", "作業員W2 8c2469bf5", "作業員W2 65c559bad"], "統括役の行は報告にしない・古い順");
  // DB で絞る正規表現は JS の形より狭くしない（DB が落とした行は JS に届かない）
  const sql = new RegExp(MERGE_TEXT_SHA_SQL.replace("[[:space:]]", "\\s"), "i");
  for (const s of ["edece3067（枝 w1-nup-newcond-1224", "65c559bad（w2-1624-legs-1227）", "8c2469bf5（枝 w2-appeal-guard-1227", "ABCDEF1234（枝 W2-x"]) {
    assert.equal(sql.test(s), [...s.matchAll(MERGE_TEXT_SHA_RE)].length > 0, s);
  }
  assert.ok(!sql.test("9e94b7bec（1809e6a26 の上）"));
});

const plan = () => {
  const reports = reportsOf(reportRows);
  const g = readMergeGit(fakeGit().run, reports.map((r) => r.sha))!;
  return planMergeWait(reports, g, declinesOf(coordLines, reports.map((r) => r.sha)));
};
t("事実: 入った・同じ題・合流の枝・入れない・待ち（古い順）・手元に無い・wip の数", () => {
  const f = plan();
  assert.deepEqual({ ...f, waiting: f.waiting.map((w) => w.sha) }, {
    mainHead: "6ca1fb62f", reports: 11, inMain: 1, sameSubject: 1, absorbed: 1, wip: 1, missing: 1,
    declined: [{ sha: "7c2bd73ad", at: jst("2026-12-24T18:14") }],
    waiting: ["fc3a865d1", "2befda2fe", "7070faa47", "21768002a", "e463e61b0"],
  });
  assert.deepEqual(f.waiting.filter((w) => w.queued).map((w) => w.sha), ["7070faa47"], "合流の枝にある待ちだけ push 待ちの印");
  assert.ok(!("queued" in f.waiting[0]), "合流の枝に無い待ちには印の欄を置かない");
});

t(`判定: 報告から ${MERGE_WAIT_HOURS}時間を超えた待ちが1本でも赤（古い順・名と JST の時刻と時間）・線ちょうどは緑・読めない＝？`, () => {
  const f = plan();
  const bad = mergeWaitVerdict(f, NOW);
  assert.equal(bad.state, "bad");
  assert.equal(bad.why, `報告から 30時間を超えて main に入っていない sha 2（fc3a865d1（W2 12-24 04:18・37時間）・2befda2fe（W2 12-24 10:49・31時間））・${MERGE_WAIT_WINDOW_DAYS}日に作業員が報告した sha 11: main に入った 1・同じ題で入った 1・合流の枝の merge で入った 1・統括役が入れない 1・待ち 5（合流の枝にあって push 待ち 1）・手元に無い 1・wip 1（origin/main 6ca1fb62f）`);
  const lateQ = mergeWaitVerdict({ ...f, waiting: [{ sha: "390d3f819", actor: "作業員W2", at: jst("2026-12-24T10:36"), queued: true }] }, NOW);
  assert.equal(lateQ.state, "bad", "合流の枝にあっても main に無ければ本番に届いていない＝赤");
  assert.match(lateQ.why, /^報告から 30時間を超えて main に入っていない sha 1（390d3f819（W2 12-24 10:36・31時間・合流の枝で push 待ち））・/);
  const edge = { ...f, waiting: [{ sha: "7070faa47", actor: "作業員W2", at: new Date(NOW - MERGE_WAIT_HOURS * H).toISOString() }] };
  const okv = mergeWaitVerdict(edge, NOW);
  assert.equal(okv.state, "ok", "線ちょうど（30時間）は緑");
  assert.match(okv.why, /・待ち 1・.*・一番古い待ち 7070faa47 30時間$/);
  assert.equal(mergeWaitVerdict({ ...edge, waiting: [{ ...edge.waiting[0], at: new Date(NOW - MERGE_WAIT_HOURS * H - 60_000).toISOString() }] }, NOW).state, "bad", "線を1分超えたら赤");
  const none = mergeWaitVerdict({ ...f, waiting: [], declined: [], missing: 0, wip: 0, sameSubject: 0, absorbed: 0 }, NOW);
  assert.equal(none.state, "ok"); assert.equal(none.why, `${MERGE_WAIT_WINDOW_DAYS}日に作業員が報告した sha 11: main に入った 1・統括役が入れない 0・待ち 0（origin/main 6ca1fb62f）`);
  assert.equal(mergeWaitVerdict(undefined, NOW).state, "unknown");
  assert.equal(mergeWaitVerdict(null, NOW).state, "unknown");
  assert.equal(MERGE_WAIT_HOURS, 30);
});

t("流れの点検の正本に1行（持ち主 統括役・設計知見 4a34cb19）・判定は事実の mergeWait を読む", () => {
  const row = IMPROVE_FLOW_BOTTLENECKS.find((r) => r.id === "worker_merge_wait")!;
  assert.ok(row, "worker_merge_wait の行が無い");
  assert.equal(row.owner, "統括役"); assert.ok(row.kb?.includes("4a34cb19"));
  assert.ok(row.must.includes(`${MERGE_WAIT_HOURS}時間`) && row.must.includes("入れない"));
  const f = { nowMs: NOW, mergeWait: plan() } as unknown as FlowFacts;
  assert.equal(row.judge(f).state, "bad");
  assert.deepEqual(row.judge({ ...f, mergeWait: undefined } as FlowFacts), { state: "unknown", why: "読んでいない" }, "集めていない（undefined）と読めない（null）を分けて出す");
  assert.match(row.judge({ ...f, mergeWait: null } as FlowFacts).why, /読めなかった/);
  const results = judgeFlow({ ...f } as FlowFacts, [row]);
  assert.equal(results[0].owner, "統括役");
});

// 読み（偽の DB）: work_log の14日の commit_ref・待ちがある時だけ統括役の行（一番古い待ちの6時間前から）・読めなければ null
type Call = { table: string; select: string; gte: Array<[string, unknown]>; not: unknown[]; is: unknown[]; filter: unknown[]; or: string | null; order: string | null; range: [number, number] | null };
function fakeSb(o: { reports: unknown[]; lines: unknown[]; text?: unknown[]; err?: "reports" | "lines" | "text" }) {
  const calls: Call[] = [];
  const sb = {
    from(table: string) {
      const c: Call = { table, select: "", gte: [], not: [], is: [], filter: [], or: null, order: null, range: null };
      calls.push(c);
      const q = {
        select: (cols: string) => { c.select = cols; return q; },
        gte: (k: string, v: unknown) => { c.gte.push([k, v]); return q; },
        not: (...a: unknown[]) => { c.not = a; return q; },
        is: (...a: unknown[]) => { c.is = a; return q; },
        filter: (...a: unknown[]) => { c.filter = a; return q; },
        or: (s: string) => { c.or = s; return q; },
        order: (k: string) => { c.order = k; return q; },
        range: (a: number, b: number) => { c.range = [a, b]; return q; },
        then: (res: (v: unknown) => unknown) => {
          // 読みの3つ: 報告（commit_ref）・本文だけの sha（summary だけ）・統括役の行（task・summary・next_step）
          const kind = c.select === "actor, created_at, commit_ref" ? "reports" : c.select === "actor, created_at, summary" ? "text" : "lines";
          if (o.err === kind) return res({ data: null, error: { message: "x" } });
          const rows = kind === "reports" ? o.reports : kind === "text" ? o.text ?? [] : o.lines;
          return res({ data: c.range && c.range[0] > 0 ? [] : rows, error: null });
        },
      };
      return q;
    },
  };
  return { sb: sb as unknown as SupabaseClient, calls };
}
async function readerTest(): Promise<void> {
  const lines = coordLines.map((l) => ({ actor: l.actor, created_at: l.created_at, task: null, summary: l.text.split("\n")[0], next_step: l.text.split("\n")[1] ?? null }));
  const f = fakeSb({ reports: reportRows, lines });
  const got = await mergeWaitFacts(f.sb, NOW, { git: fakeGit().run });
  assert.deepEqual(got, plan(), "読みの結果は純の計算と同じ（task・summary・next_step を1つの文にして読む）");
  assert.equal(f.calls.length, 3);
  const [rq, tq, lq] = f.calls;
  assert.ok(rq.table === "work_log" && rq.select === "actor, created_at, commit_ref" && rq.order === "id" && JSON.stringify(rq.not) === JSON.stringify(["commit_ref", "is", null]), "報告は3つの欄・commit_ref のある行・並び付きの頁読み");
  assert.deepEqual(rq.gte, [["created_at", new Date(NOW - MERGE_WAIT_WINDOW_DAYS * 24 * H).toISOString()]], "14日");
  assert.deepEqual(rq.range, [0, 999]);
  assert.ok(tq.table === "work_log" && tq.select === "actor, created_at, summary" && tq.order === "id", "本文だけの sha は3つの欄・並び付きの頁読み");
  assert.deepEqual(tq.is, ["commit_ref", null], "本文だけの sha は commit_ref が空の行だけ");
  assert.deepEqual(tq.filter, ["summary", "imatch", MERGE_TEXT_SHA_SQL], "本文に枝の頭の書き方がある行だけ DB で絞る（全部の本文を読まない）");
  assert.deepEqual(tq.gte, rq.gte, "本文だけの sha も14日");
  assert.ok(lq.select === "actor, created_at, task, summary, next_step" && lq.or === "actor.eq.session,actor.like.統括役*" && lq.order === "id", "統括役の行だけ");
  assert.deepEqual(lq.gte, [["created_at", new Date(Date.parse(jst("2026-12-24T04:18")) - 6 * H).toISOString()]], "一番古い待ちの報告の6時間前から");
  const noWait = fakeSb({ reports: reportRows.filter((r) => ["cd9a1481d", "9b9f7c989", "abc1234"].includes(r.commit_ref)), lines });
  const nf = await mergeWaitFacts(noWait.sb, NOW, { git: fakeGit().run });
  assert.equal(noWait.calls.length, 2, "待ちが無ければ統括役の行を読まない");
  assert.equal(nf!.waiting.length, 0); assert.equal(nf!.inMain, 1);
  assert.equal(await mergeWaitFacts(fakeSb({ reports: reportRows, lines, err: "reports" }).sb, NOW, { git: fakeGit().run }), null, "報告が読めなければ null");
  assert.equal(await mergeWaitFacts(fakeSb({ reports: reportRows, lines, err: "text" }).sb, NOW, { git: fakeGit().run }), null, "本文だけの sha が読めなければ null（報告を落として緑にしない）");
  // 12/27: 本文だけで報告した sha（edece3067）は待ち・作り直しの前の版（ea587c295）は外し、報告に無い新しい版（e399ccffe）は統括役の行の時刻から待ちに足す
  const r2 = fakeSb({
    reports: [{ actor: "作業員W2", created_at: jst("2026-12-24T12:50"), commit_ref: "ea587c295" }],
    text: [{ actor: "作業員W1", created_at: jst("2026-12-24T01:45"), summary: "edece3067（枝 w1-nup-newcond-1224・今夜の頭 c4a81fb49 の上）: 問いの中で新しい条件" }],
    lines: [{ actor: "統括役", created_at: jst("2026-12-25T10:00"), task: "見回り", summary: "ea587c295 は作り直し（e399ccffe）", next_step: null }],
  });
  const g2 = fakeGit();
  const f2 = await mergeWaitFacts(r2.sb, NOW, { git: g2.run });
  assert.deepEqual({ reports: f2!.reports, declined: f2!.declined, waiting: f2!.waiting.map((w) => `${w.actor} ${w.sha} ${w.at}`) }, {
    reports: 3, declined: [{ sha: "ea587c295", at: jst("2026-12-25T10:00") }],
    waiting: [`作業員W1 edece3067 ${jst("2026-12-24T01:45")}`, `作業員W2 e399ccffe ${jst("2026-12-25T10:00")}`],
  }, "本文だけの sha と報告に無い新しい版も待ちに数える＝作り直しで仕事を消さない");
  assert.equal(g2.calls.filter((c) => c.args[0] === "cat-file").length, 2, "新しい版を足した時だけ git をもう1回読む");
  const r3 = fakeSb({ reports: [{ actor: "作業員W2", created_at: jst("2026-12-24T12:50"), commit_ref: "ea587c295" }, { actor: "作業員W2", created_at: jst("2026-12-25T09:30"), commit_ref: "e399ccffe" }], lines: [{ actor: "統括役", created_at: jst("2026-12-25T10:00"), task: null, summary: "ea587c295 は作り直し（e399ccffe）", next_step: null }] });
  const g3 = fakeGit();
  const f3 = await mergeWaitFacts(r3.sb, NOW, { git: g3.run });
  assert.deepEqual(f3!.waiting.map((w) => `${w.sha} ${w.at}`), [`e399ccffe ${jst("2026-12-25T09:30")}`], "新しい版が報告にあれば足さない（報告の時刻のまま）");
  assert.equal(g3.calls.filter((c) => c.args[0] === "cat-file").length, 1);
  assert.equal(await mergeWaitFacts(fakeSb({ reports: reportRows, lines, err: "lines" }).sb, NOW, { git: fakeGit().run }), null, "統括役の行が読めなければ null（入れない決めを落として赤にしない）");
  assert.equal(await mergeWaitFacts(fakeSb({ reports: reportRows, lines }).sb, NOW, { git: fakeGit({ noMain: true }).run }), null, "git が読めなければ null");
  // collectFlowFacts がこの読みを呼んで返す物に入れている（CRLF でも読める）
  const src = readFileSync(join(__dirname, "..", "..", "check-improve-flow.ts"), "utf8").split(/\r?\n/).join("\n");
  assert.ok(/const mergeWait = await mergeWaitFacts\(sb, nowMs\)\.catch\(\(\) => null\);/.test(src), "collectFlowFacts が mergeWaitFacts を読む");
  assert.ok(/\n\s+mergeWait, \/\//.test(src), "collectFlowFacts の返す物に mergeWait が無い");
  ok++;
}
void (async () => {
  await readerTest();
  console.log(`merge-wait ok ${ok}`);
})().catch((e) => { console.error(e); process.exitCode = 1; });
