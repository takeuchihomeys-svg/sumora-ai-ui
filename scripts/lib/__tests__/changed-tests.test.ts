// scripts/lib/__tests__/changed-tests.test.ts — 変えたファイルから回す試験の選び方（台帳 #1709・統括役 12/25 04:30・KB 02bcc683）
//   実行: npx tsx scripts/lib/__tests__/changed-tests.test.ts
//   止める物: 対の試験の名前の決まり（scripts/lib と app/lib の両方・scripts の上の台本・-server・route の置き場の名・<名>-<何か> の一番長い頭）／
//     名前で読む試験（決まった名前 route.ts だけでは選ばない）／import のたどり（間接・訳の全部）／結果の見分け（終わりの番号 0 でも失敗の印）／
//     子の env から鍵を外す／今夜の3件（a20b53a63・ece57319e・efec4e62d）を本物のリポジトリで選べる
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { resolveTsxCli } from "../run-test-file";
import {
  isTestPath, namesOfChanged, pairTestDirsOf, ownerNameOf, importSpecsOf, resolveSpec, buildRepoIndex, pairTestsOf, namesFileIn, importersOf,
  selectTests, untestedChanged, outcomeOf, failCountOf, resultLine, summaryLine, childEnvOf, changedTestsRecordOf, changedTestsRecordOn, copyOnlyWhyOf, CHANGED_TESTS_RUNS_FILE, type TestPick,
  GATE_TESTS, TREE_TESTS, gateTestsInWorkflow, withGateTests, WHY_RANK, SCRIPT_TEST_TOOLS, isScriptTestPath, partOf, pickPart, joinPartRecords,
} from "../changed-tests";

let ok = 0;
const t = (name: string, fn: () => void) => { try { fn(); ok++; console.log(`  OK  ${name}`); } catch (e) { console.log(`  NG  ${name}: ${e instanceof Error ? e.message : String(e)}`); process.exitCode = 1; } };

t("試験のファイルの見分け: __tests__/<名>.test.ts(x)・tests/ の下の .test.js は試験・置き場の外や .test の無い物は試験でない", () => {
  for (const p of ["app/lib/__tests__/x.test.ts", "scripts/lib/__tests__/x.test.ts", "scripts/__tests__/y.test.tsx", "tests/chrome-extension/a-v1.test.js"]) assert.equal(isTestPath(p), true, p);
  for (const p of ["app/lib/x.ts", "app/lib/__tests__/helpers.ts", "app/lib/x.test.ts", "tests/chrome-extension/lib/bg-load.js"]) assert.equal(isTestPath(p), false, p);
});
t("台本の試験（#2159）: scripts/test-<名>.ts は試験・道具の名簿の物と置き場の違う物・test- で始まらない物は試験でない", () => {
  for (const p of ["scripts/test-check-order.ts", "scripts/test-latent-five.ts"]) { assert.equal(isTestPath(p), true, p); assert.equal(isScriptTestPath(p), true, p); }
  for (const p of [...SCRIPT_TEST_TOOLS, "scripts/lib/test-x.ts", "scripts/testx.ts", "scripts/x-test.ts", "scripts/test-x.js", "app/lib/test-x.ts", "scripts/sub/test-x.ts"]) assert.equal(isTestPath(p), false, p);
  assert.equal(isTestPath("scripts/lib/__tests__/test-x.test.ts"), true, "__tests__ の形は今まで通り");
});

t("呼び名と置き場: route.ts は置き場の名・-server は元の名も・scripts の上の台本は scripts/lib/__tests__ も・app の route は app/lib/__tests__ も", () => {
  assert.deepEqual(namesOfChanged("app/lib/foo.ts"), ["foo"]);
  assert.deepEqual(namesOfChanged("app/lib/conductor-reflection-server.ts"), ["conductor-reflection-server", "conductor-reflection"]);
  assert.deepEqual(namesOfChanged("app/api/cron/conductor-reflection/route.ts"), ["conductor-reflection"]);
  assert.deepEqual(namesOfChanged("route.ts"), [], "置き場の無い決まった名前は呼べない");
  assert.deepEqual(pairTestDirsOf("scripts/foo.ts"), ["scripts/__tests__", "scripts/lib/__tests__"]);
  assert.deepEqual(pairTestDirsOf("scripts/lib/foo.ts"), ["scripts/lib/__tests__"]);
  assert.deepEqual(pairTestDirsOf("app/lib/foo.ts"), ["app/lib/__tests__"]);
  assert.deepEqual(pairTestDirsOf("app/api/cron/x/route.ts"), ["app/api/cron/x/__tests__", "app/lib/__tests__"]);
});

t("持ち主の名: そのものか <元>-<何か> で一番長く頭が合う元の名（aix-picker-empty は aix-picker の物・aix-consult は aix の物）", () => {
  const names = new Set(["aix", "aix-picker", "foo-bar", "foo"]);
  assert.equal(ownerNameOf("aix-picker-empty", names), "aix-picker");
  assert.equal(ownerNameOf("aix-picker", names), "aix-picker");
  assert.equal(ownerNameOf("aix-consult", names), "aix");
  assert.equal(ownerNameOf("foo-bar", names), "foo-bar");
  assert.equal(ownerNameOf("zzz", names), null);
  assert.equal(ownerNameOf("aixx", names), null, "区切りの - が無い頭は合わない");
});

// 作りの索引（本物の置き場の形をまねる）
const FILES: Record<string, string> = {
  "app/lib/aix.ts": "export const a = 1;",
  "app/lib/aix-picker.ts": 'import { a } from "./aix";\nexport const p = a;',
  "app/lib/conductor-reflection.ts": "export const r = 1;",
  "app/lib/conductor-reflection-server.ts": 'import { r } from "@/app/lib/conductor-reflection";\nexport const s = r;',
  "app/api/cron/conductor-reflection/route.ts": 'import { s } from "@/app/lib/conductor-reflection-server";\nexport const GET = s;',
  "app/api/sample-route/route.ts": "export const GET = 1;",
  "app/lib/data/table.json": "{}",
  "app/lib/hub/index.ts": "export const h = 1;",
  "app/lib/uses-hub.ts": 'export { h } from "./hub";\nconst m = await import("./aix-picker.js");',
  "scripts/supabase-limit-guard.ts": 'import { scan } from "./lib/supabase-limit-scan";',
  "scripts/lib/supabase-limit-scan.ts": "export const scan = 1;",
  "scripts/lib/exam-night-jobs.ts": 'const fs = require("node:fs");\nexport const steps = [];',
  "vercel.json": "{}",
  "app/lib/__tests__/aix.test.ts": 'import { a } from "../aix";',
  "app/lib/__tests__/aix-picker.test.ts": 'import { p } from "../aix-picker";',
  "app/lib/__tests__/aix-picker-empty.test.ts": "// 何も import しない",
  "app/lib/__tests__/aix-consult.test.ts": "// 何も import しない",
  "app/lib/__tests__/conductor-reflection.test.ts": 'import { s } from "../conductor-reflection-server";\nconst src = readFileSync(join(ROOT, "app", "api", "cron", "conductor-reflection", "route.ts"), "utf8");',
  "app/lib/__tests__/uses-hub-deep.test.ts": 'import { h } from "../uses-hub";',
  "app/lib/__tests__/a-deep.test.ts": 'import { h } from "../uses-hub";',
  "app/lib/__tests__/sample-route.test.ts": "// route の置き場の名の試験（app/lib に同じ名のファイルは無い）",
  "app/lib/__tests__/route-word-only.test.ts": 'const x = "route.ts"; // ほかの置き場の route を読む\nconst y = join(ROOT, "app", "api", "other", "route.ts");',
  "scripts/lib/__tests__/supabase-limit-guard.test.ts": "// 台本の試験",
  "scripts/lib/__tests__/exam-night-jobs.test.ts": 'import { steps } from "../exam-night-jobs";',
  "scripts/lib/__tests__/exam-night-jobs-order.test.ts": "// 順の試験",
  "scripts/lib/__tests__/cron-wrap-reach.test.ts": 'const vercel = JSON.parse(readFileSync(join(ROOT, "vercel.json"), "utf8"));',
  "tests/chrome-extension/pop-v1.test.js": 'const read = (f) => fs.readFileSync(path.join(EXT, f), "utf8");\nread("popup.js");',
};
const idx = buildRepoIndex(Object.keys(FILES), (p) => FILES[p] ?? null, ["app/lib/gone.ts"]);

t("import の行き先の文字: from・import type・export from・import()・require・横の import（外の包みも文字は拾い、解く時に外す）", () => {
  const src = 'import { a } from "./a";\nimport type { B } from \'../b\';\nexport * from "./c";\nconst d = await import("./d");\nconst e = require("./e");\nimport "./side";\nimport fs from "node:fs";';
  assert.deepEqual(importSpecsOf(src), ["./a", "../b", "./c", "./d", "./e", "./side", "node:fs"]);
});

t("行き先を解く: 相対・@/・拡張子と index を補う・.js と書いて .ts を指す形・外の包みは null", () => {
  const has = (p: string) => Object.prototype.hasOwnProperty.call(FILES, p);
  assert.equal(resolveSpec("app/lib/aix-picker.ts", "./aix", has), "app/lib/aix.ts");
  assert.equal(resolveSpec("app/api/cron/conductor-reflection/route.ts", "@/app/lib/conductor-reflection-server", has), "app/lib/conductor-reflection-server.ts");
  assert.equal(resolveSpec("app/lib/uses-hub.ts", "./hub", has), "app/lib/hub/index.ts");
  assert.equal(resolveSpec("app/lib/uses-hub.ts", "./aix-picker.js", has), "app/lib/aix-picker.ts");
  assert.equal(resolveSpec("scripts/supabase-limit-guard.ts", "./lib/supabase-limit-scan", has), "scripts/lib/supabase-limit-scan.ts");
  assert.equal(resolveSpec("app/lib/aix.ts", "node:fs", has), null);
  assert.equal(resolveSpec("app/lib/aix.ts", "@supabase/supabase-js", has), null);
  assert.equal(resolveSpec("app/lib/aix.ts", "./nai", has), null, "無いファイルは null");
});

t("対の試験（app/lib と scripts/lib の両方・名前の違い）: 同じ名・<名>-<何か>（一番長い頭）・-server・route の置き場の名・scripts の上の台本・消したファイル", () => {
  assert.deepEqual(pairTestsOf("app/lib/aix.ts", idx), ["app/lib/__tests__/aix-consult.test.ts", "app/lib/__tests__/aix.test.ts"], "aix-picker の試験は aix の対にしない");
  assert.deepEqual(pairTestsOf("app/lib/aix-picker.ts", idx), ["app/lib/__tests__/aix-picker-empty.test.ts", "app/lib/__tests__/aix-picker.test.ts"]);
  assert.deepEqual(pairTestsOf("app/lib/conductor-reflection-server.ts", idx), ["app/lib/__tests__/conductor-reflection.test.ts"]);
  assert.deepEqual(pairTestsOf("app/api/cron/conductor-reflection/route.ts", idx), ["app/lib/__tests__/conductor-reflection.test.ts"]);
  assert.deepEqual(pairTestsOf("app/api/sample-route/route.ts", idx), ["app/lib/__tests__/sample-route.test.ts"], "app/lib に同じ名のファイルが無くても route の置き場の名で");
  assert.deepEqual(pairTestsOf("scripts/supabase-limit-guard.ts", idx), ["scripts/lib/__tests__/supabase-limit-guard.test.ts"], "scripts の上の台本 ↔ scripts/lib/__tests__");
  assert.deepEqual(pairTestsOf("scripts/lib/exam-night-jobs.ts", idx), ["scripts/lib/__tests__/exam-night-jobs-order.test.ts", "scripts/lib/__tests__/exam-night-jobs.test.ts"]);
  assert.deepEqual(pairTestsOf("app/lib/__tests__/aix.test.ts", idx), [], "試験そのものは対を探さない（試験そのものとして回す）");
  assert.deepEqual(pairTestsOf("vercel.json", idx), [], "json は対の名を持たない（名前で読む側で拾う）");
  const gone = buildRepoIndex([...Object.keys(FILES), "app/lib/__tests__/gone.test.ts"], (p) => FILES[p] ?? "", ["app/lib/gone.ts"]);
  assert.deepEqual(pairTestsOf("app/lib/gone.ts", gone), ["app/lib/__tests__/gone.test.ts"], "消したファイルの対の試験も選ぶ");
});

t("名前で読む試験: vercel.json・拡張の popup.js・route.ts は置き場の名と両方が出る時だけ（決まった名前だけでは選ばない＝自己点検）", () => {
  assert.equal(namesFileIn(FILES["scripts/lib/__tests__/cron-wrap-reach.test.ts"], "vercel.json"), true);
  assert.equal(namesFileIn(FILES["tests/chrome-extension/pop-v1.test.js"], "chrome-extension/popup.js"), true);
  assert.equal(namesFileIn(FILES["app/lib/__tests__/conductor-reflection.test.ts"], "app/api/cron/conductor-reflection/route.ts"), true);
  assert.equal(namesFileIn(FILES["app/lib/__tests__/route-word-only.test.ts"], "app/api/cron/conductor-reflection/route.ts"), false, "route.ts の字だけ（ほかの置き場）では選ばない");
  assert.equal(namesFileIn('import { x } from "../../check-improve-flow";', "scripts/check-improve-flow.ts"), false, "import の字（拡張子なし）は import のたどりで拾う");
  assert.equal(namesFileIn('readFileSync(join(__dirname, "..", "..", "check-improve-flow.ts"), "utf8")', "scripts/check-improve-flow.ts"), true);
  assert.equal(namesFileIn("", "vercel.json"), false);
  assert.equal(namesFileIn('const p = "scripts/lib/exam-night-jobs.ts";', "scripts/lib/exam-night-jobs.ts"), true, "文字の中のパスは選ぶ");
  assert.equal(namesFileIn("// scripts/lib/exam-night-jobs.ts を直したらこの試験も回す", "scripts/lib/exam-night-jobs.ts"), false, "注の中の名は数えない（自己点検: 12/25 の取り違え）");
  assert.equal(namesFileIn("// app/api/cron/conductor-reflection/route.ts を読む", "app/api/cron/conductor-reflection/route.ts"), false, "決まった名前も注の中は数えない");
});

t("import のたどり: 間接（段）・変えたファイルごとの訳を全部残す", () => {
  const imp = importersOf(["app/lib/aix.ts", "app/lib/hub/index.ts"], idx.rev);
  assert.equal(imp.get("app/lib/__tests__/aix.test.ts")?.get("app/lib/aix.ts"), 1);
  assert.equal(imp.get("app/lib/__tests__/aix-picker.test.ts")?.get("app/lib/aix.ts"), 2, "aix ← aix-picker ← 試験＝2段");
  assert.equal(imp.get("app/lib/__tests__/uses-hub-deep.test.ts")?.get("app/lib/hub/index.ts"), 2, "export from と index.ts");
  assert.equal(imp.get("app/lib/__tests__/uses-hub-deep.test.ts")?.get("app/lib/aix.ts"), 3, "import() と .js の書き方もたどる・別の変えたファイルの訳も残す");
  assert.equal(imp.has("app/lib/aix.ts"), false, "自分は入れない");
});

t("選ぶ: 訳の強い順（試験そのもの → 対 → 名前で読む → import の浅い順）・訳の数と見る変えたファイル全部・試験の無い変えたファイル", () => {
  const picks = selectTests(["app/lib/aix.ts", "vercel.json", "app/lib/__tests__/aix-consult.test.ts", "scripts/lib/supabase-limit-scan.ts"], idx);
  const row = (test: string) => picks.find((p) => p.test === test);
  assert.equal(picks[0].test, "app/lib/__tests__/aix-consult.test.ts"); assert.equal(picks[0].why, "self");
  assert.equal(row("app/lib/__tests__/aix.test.ts")?.why, "pair", "対と import の両方＝強い対");
  assert.equal(row("app/lib/__tests__/aix.test.ts")?.reasons, 2);
  assert.equal(row("scripts/lib/__tests__/cron-wrap-reach.test.ts")?.why, "reader");
  assert.equal(row("app/lib/__tests__/aix-picker.test.ts")?.why, "import"); assert.equal(row("app/lib/__tests__/aix-picker.test.ts")?.depth, 2);
  const ranks = picks.map((p) => WHY_RANK[p.why] * 100 + p.depth); // 2026-12-30 統括役（#2113）: 訳に gate（関所）を足したので並びの表は lib の WHY_RANK を読む（手で写した表は gate を知らない＝型の誤り）
  assert.deepEqual(ranks, [...ranks].sort((a, b) => a - b), "並びは訳 → 段");
  assert.deepEqual(picks.filter((p) => p.why === "import").map((p) => `${p.depth} ${p.test}`),
    ["2 app/lib/__tests__/aix-picker.test.ts", "3 app/lib/__tests__/a-deep.test.ts", "3 app/lib/__tests__/uses-hub-deep.test.ts"], "import は段の浅い順（名の順でない）");
  const two = ["app/lib/conductor-reflection.ts", "app/lib/conductor-reflection-server.ts"];
  const twoPicks = selectTests(two, idx);
  assert.deepEqual(twoPicks.find((p) => p.test === "app/lib/__tests__/conductor-reflection.test.ts")?.vias, two, "1本の試験が見る変えたファイルを全部残す");
  assert.deepEqual(untestedChanged(two, twoPicks), [], "2つ目の変えたファイルも同じ試験が見る（訳を1つにすると試験の無いファイルと誤る）");
  const withJson = ["app/lib/aix.ts", "app/lib/data/table.json"];
  assert.deepEqual(untestedChanged(withJson, selectTests(withJson, idx)), [], "読む試験の無い json は数えない（元のファイルだけ）");
  assert.deepEqual(untestedChanged(["app/lib/aix.ts", "scripts/lib/supabase-limit-scan.ts", "vercel.json"], picks), ["scripts/lib/supabase-limit-scan.ts"], "試験の無い元のファイルだけ（json と試験は数えない）");
  assert.ok(row("app/lib/__tests__/aix.test.ts")?.vias.includes("app/lib/aix.ts"));
});

t("結果の見分け: 終わりの番号・時間切れ・終わりの番号 0 でも失敗の印（行の頭の ✗・NG・終わりの3行の N failed／N NG）・試験の名の中の印では落とさない", () => {
  assert.equal(outcomeOf(0, "  OK  失敗の印（✗・AssertionError・NG）の見分け\n  OK  b\nall ok 2", false).mark, "OK", "名の中の ✗・AssertionError では落とさない（自己点検: 12/25 の取り違え）");
  assert.equal(outcomeOf(0, "  ✗ b\n  OK c\n  OK d\n  OK e", false).mark, "NG", "行の頭の ✗ は終わりの3行の外でも落とす");
  assert.equal(outcomeOf(0, "  ✓ a\n\n11 passed, 0 failed", false).mark, "OK");
  assert.equal(outcomeOf(0, "regex-lost-backslash: 41 OK / 0 NG", false).mark, "OK");
  assert.equal(outcomeOf(0, "switch-stage: 60 pass / 0 fail", false).mark, "OK");
  assert.equal(outcomeOf(0, "  OK  点検の行: 赤 2 NG の数え方\n  OK  次\n  OK  次\nall ok 3", false).mark, "OK", "名の中の NG（終わりの3行の外）では落とさない");
  assert.equal(outcomeOf(1, "cron-wrap-reach: 9 OK（NG あり）", false).mark, "NG");
  const silent = outcomeOf(0, "  ✓ a\n  ✗ b\n1 passed, 1 failed", false);
  assert.equal(silent.mark, "NG"); assert.match(silent.why ?? "", /exitCode を立てない/);
  assert.equal(outcomeOf(0, "switch-stage: 58 pass / 2 fail", false).mark, "NG");
  assert.equal(outcomeOf(0, "  NG  x: AssertionError [ERR_ASSERTION]: y\n  OK  z\n  OK  w\nok 2", false).mark, "NG", "捕まえて書いた失敗（行の頭の NG）");
  assert.equal(outcomeOf(0, "x: 3 OK / 1 NG", false).mark, "NG");
  assert.equal(outcomeOf(null, "途中まで", true).mark, "TO");
  assert.equal(outcomeOf(0, "a\nb\nlast line", false).last, "last line");
});

t("回の記録（統括役 12/25 05:36）: 時刻・base・head・作業中か・回した数・OK・NG・時間切れ・既知の赤・上限で回していない数・止める CHANGED_TESTS_RECORD=off", () => {
  const r = changedTestsRecordOf({ at: "2026-12-25T06:00:00Z", base: "b".repeat(40), head: "h".repeat(40), dirty: false, label: "bbbbbbbbb..hhhhhhhhh", changed: 5, picks: 7,
    ran: [{ mark: "OK" }, { mark: "OK" }, { mark: "NG" }, { mark: "TO" }, { mark: "既知の赤" }], skipped: 2, untested: 1, sec: 12.6 });
  assert.deepEqual(r, { at: "2026-12-25T06:00:00Z", base: "b".repeat(40), head: "h".repeat(40), dirty: false, label: "bbbbbbbbb..hhhhhhhhh", changed: 5, picks: 7, ran: 5, ok: 2, ng: 1, to: 1, knownRed: 1, copy: 0, skipped: 2, untested: 1, sec: 13, gate: 0, gateNg: 0 });
  assert.equal(changedTestsRecordOf({ at: "t", base: null, head: "h", dirty: true, label: "--files", changed: 0, picks: 0, ran: [], skipped: 0, untested: 0, sec: 0 }).ran, 0, "変えたファイル 0 の回も1行");
  assert.equal(changedTestsRecordOn({}), true); assert.equal(changedTestsRecordOn({ CHANGED_TESTS_RECORD: " OFF " }), false); assert.equal(changedTestsRecordOn({ CHANGED_TESTS_RECORD: "on" }), true);
  assert.equal(CHANGED_TESTS_RUNS_FILE, "changed-tests/runs.jsonl", "流れの点検の読み手と同じ置き場");
});

t("結果の見分けの悪い入力（12/25 統括役の回しで viewing-add-sent を NG と取った）: ✓ の行の中の NG・通過の数の行・数の行より上の見出し「NG の名簿」では落とさない", () => {
  // 本物の形（終わりの番号 0・71 pass / 0 fail）。NG と取ったのは ✓ の行でなく、行の頭の見出し「NG の名簿」だった
  const vas = "  ✓ NG から外す名前は返す（略した名前で聞かれた当の物件）\n  ✓ NG から外す名前を返す\n  ✓ NG から外す名前は2部屋とも\nNG の名簿\n  ✓ 書き手: 話題・但し書き・NG の2か所につながる\n\n71 pass / 0 fail";
  assert.equal(outcomeOf(0, vas, false).mark, "OK", "viewing-add-sent の形は OK");
  assert.equal(outcomeOf(0, "  ✓ NG から外す名前は返す\n  ✓ NG から外す名前を返す", false).mark, "OK", "✓ の行の中の NG は印でない（数の行が無くても）");
  for (const line of ["71 pass / 0 fail", "41 OK / 0 NG", "writer-mark: 90 通過 / 0 失敗", "結果: 合格 5 / 不合格 0", "■ 結果: 12 ok, 0 fail", "15 PASS / 0 FAIL", "pass 5 / fail 0", "OK 80・NG 0", "11 passed, 0 failed", "合計: 71/71", "0 件 NG",
    // 12/25 の晩の下見で NG と取った拡張の形（通った語の値の数を落ちた数と読んだ）と、拡張の印の数の形（scripts/lib/ext-test-parse.ts の青い形）
    "結果: pass=10 fail=0", "OK 80 NG 0", "image-read-fill ok 12 ng 0", "結果: ✓8 ✗0", "11 件 ✓ / 0 件 ✗"]) {
    assert.equal(failCountOf(line), 0, `通過の数の行: ${line}`);
    assert.equal(outcomeOf(0, `NG の名簿\n  ✓ a\n${line}`, false).mark, "OK", `通過の数の行と見出し: ${line}`);
  }
  // 同じ形で落ちた数が 1 以上なら NG（わざと壊す側は止まる）
  for (const [line, n] of [["70 pass / 1 fail", 1], ["41 OK / 2 NG", 2], ["writer-mark: 89 通過 / 1 失敗", 1], ["結果: 合格 4 / 不合格 1", 1], ["■ 結果: 11 ok, 1 fail", 1], ["14 PASS / 1 FAIL", 1], ["pass 4 / fail 1", 1], ["OK 79・NG 1", 1], ["OK  79・NG 1", 1], ["15 passed, 10 failed", 10], ["合計: 70/71", 1], ["3 件 NG", 3],
    ["結果: pass=8 fail=3", 3], ["OK 80 NG 2", 2], ["image-read-fill ok 11 ng 1", 1], ["結果: ✓7 ✗1", 1], ["10 件 ✓ / 1 件 ✗", 1], ["失敗: 2・通過: 9", 2]] as const) {
    assert.equal(failCountOf(line), n, `落ちた数の行: ${line}`);
    const o = outcomeOf(0, `  ✓ a\n${line}`, false);
    assert.equal(o.mark, "NG", `落ちた数の行: ${line}`); assert.match(o.why ?? "", /exitCode を立てない/);
  }
  // 数の行でない物（名・落ちた数だけ・英字の中の語）は null
  for (const line of ["  ✓ 「3 passed, 1 failed」の行を数える", "  OK  名に 2 pass / 1 fail を含む", "running 3 tests: testing 3", "all ok 2", "FAIL 3", "NG の名簿", "x2 NG の名", "x2 NG・3 passed", "  ✗ 2 件目の落ち", ""]) assert.equal(failCountOf(line), null, `数の行でない: ${line}`);
  assert.equal(outcomeOf(0, "  ✓ 「3 passed, 1 failed」の行を数える\n\n5 passed, 0 failed", false).mark, "OK", "✓ の名の中の数は数えない");
  assert.equal(failCountOf("5 passed (running 3 suites)"), null, "英字の中の ng（running 3）を落ちた数と取らない");
  assert.equal(outcomeOf(0, "  ✓ a\n5 passed (running 3 suites)", false).mark, "OK", "英字の中の ng");
  // 終わりの番号が 0 でなければ、数の行が 0 でも・印が無くても NG（読み込みで落ちた試験＝本物の probe の形）
  const crash = outcomeOf(1, "  ✓ a\n3 passed, 0 failed", false);
  assert.equal(crash.mark, "NG"); assert.match(crash.why ?? "", /終わりの番号 1/);
  assert.equal(outcomeOf(1, "Error: supabaseUrl is required.\n    at x (y.ts:1:1)\n\nNode.js v25.8.1", false).mark, "NG", "読み込みで落ちた試験");
  // 決めるのは終わりの5行の最後の数の行（子の試験の出力を途中に書いても、自分の数が 0 なら OK）
  assert.equal(outcomeOf(0, "  ✓ 子を回した\n子: 1 passed, 1 failed\n  ✓ 子の NG を拾った\n\n8 passed, 0 failed", false).mark, "OK", "最後の数の行が決める");
  // 見るのは終わりの5行（数の行の後に注が1行あっても数の行が決める・6行より上の数の行は子の出力として見ない）
  assert.equal(outcomeOf(0, "  ✓ a\n11 passed, 1 failed\n（終わりの注）", false).mark, "NG", "数の行の後の注");
  assert.equal(outcomeOf(0, "NG の名簿\n71 pass / 0 fail\n（終わりの注）", false).mark, "OK", "数の行の後の注・上の見出し");
  assert.equal(outcomeOf(0, "子: 1 passed, 1 failed\n  ✓ b\n  ✓ c\n  ✓ d\n  ✓ e\n  ✓ f", false).mark, "OK", "終わりの5行の外の数の行は決めない（印も無い）");
  // 数の行の後に落ちた印が出たら NG（数の後の自己点検）
  assert.equal(outcomeOf(0, "  ✓ a\n10 passed, 0 failed\nNG 自己点検: 外す名簿が古い", false).mark, "NG", "数の行の後の NG");
  // 数の行が無い時は今まで通り行の頭の印で落とす（FAIL・❌ も）
  assert.equal(outcomeOf(0, "PASS a\nFAIL b\n全部済み", false).mark, "NG", "数の行が無い時の FAIL");
  assert.equal(outcomeOf(0, "  ❌ b\nおわり", false).mark, "NG", "数の行が無い時の ❌");
  assert.equal(outcomeOf(0, "見出し\nNG の名簿\nおわり", false).mark, "NG", "数の行が無い時の行の頭の NG は今まで通り落とす（見出しと印の見分けは数の行がある時だけ）");
  assert.equal(outcomeOf(0, "a\nb\n9 OK（NG あり）", false).mark, "NG", "NG あり（数の行でない）");
  // 自己点検: 悪い入力そのもの（この試験が守る形）が上の for にある
  assert.ok(vas.includes("\nNG の名簿\n") && vas.includes("✓ NG から外す"), "自己点検: 本物の2つの形（見出しと ✓ の名）を入れている");
});

t("1行の形とまとめ: 印・試験・訳（import は段）・変えたファイル・秒・終わりの行／既知の赤／上限で回していない数", () => {
  const p: TestPick = { test: "app/lib/__tests__/aix-picker.test.ts", why: "import", via: "app/lib/aix.ts", vias: ["app/lib/aix.ts"], depth: 2, reasons: 1 };
  assert.equal(resultLine(p, { mark: "OK", last: "ok 3", why: null }, 2.04), "OK  app/lib/__tests__/aix-picker.test.ts（import 2段: app/lib/aix.ts）2.0秒｜ok 3");
  assert.match(resultLine({ ...p, why: "pair", reasons: 3 }, { mark: "NG", last: "1 failed", why: "終わりの番号 1" }, 1), /^NG  .*（対の試験: app\/lib\/aix\.ts・ほか 2）1\.0秒｜1 failed（終わりの番号 1）$/);
  assert.match(resultLine(p, { mark: "NG", last: "x", why: "終わりの番号 1" }, 1, true), /^既知の赤 /);
  const s = summaryLine(3, [p, { ...p, why: "pair" }], [{ mark: "OK" }, { mark: "NG" }], 4, 1);
  assert.equal(s, "変えたファイル 3・試験 2（関所 0・試験そのもの 0・対 1・名前で読む 0・import 1）・回した 2：OK 1・NG 1・時間切れ 0・既知の赤 0・上限で回していない 4（--max=0 で全部）・試験の無い変えたファイル 1");
});

t("写しの都合（統括役 12/25 7時40分・pdf-sheet-crop）: node_modules の無い写しで cwd の node_modules を見る落ちだけ分ける・NG に数えない・ある写しでは分けない", () => {
  // 本物の形（この写しで pdf-sheet-crop を回した時の警告の1行・13 passed, 7 failed）
  const pdf = "Warning: loadFont - translateFont failed: \"UnknownErrorException: Ensure that the `cMapUrl` API parameter is provided.\".\n13 passed, 7 failed";
  assert.ok(copyOnlyWhyOf(false, pdf)?.includes("cMap"), "node_modules の無い写しの cMap の落ちは写しの都合");
  assert.equal(copyOnlyWhyOf(true, pdf), null, "node_modules のある写しでは本物の落ち（分けない）");
  assert.ok(copyOnlyWhyOf(false, "Error: ENOENT: no such file or directory, open 'C:\\w\\node_modules\\pdfjs-dist\\cmaps\\H.bcmap'"), "写しの node_modules の下を直に開いた");
  assert.equal(copyOnlyWhyOf(false, "AssertionError: 1 !== 2\n3 passed, 1 failed"), null, "印の無い落ちは分けない（本物の NG）");
  assert.equal(copyOnlyWhyOf(false, "Error: Cannot find module 'zzz'"), null, "上の階でも解けない module は本物の欠け");
  assert.equal(copyOnlyWhyOf(false, "Error: ENOENT: no such file or directory, open 'C:\\w\\data\\x.json'"), null, "node_modules でない置き場の ENOENT は分けない");
  const p: TestPick = { test: "app/lib/__tests__/pdf-sheet-crop.test.ts", why: "self", via: "app/lib/__tests__/pdf-sheet-crop.test.ts", vias: [], depth: 0, reasons: 1 };
  const line = resultLine(p, { mark: "NG", last: "13 passed, 7 failed", why: "終わりの番号 1" }, 3, false, "pdfjs の cMap");
  assert.match(line, /^写し /); assert.ok(line.includes("（写しの都合: pdfjs の cMap・node_modules のある写しで回すと決まる）"));
  assert.match(resultLine(p, { mark: "NG", last: "x", why: "終わりの番号 1" }, 3, true, "pdfjs の cMap"), /^既知の赤 /, "既知の赤が先");
  assert.match(resultLine(p, { mark: "OK", last: "ok", why: null }, 3, false, "pdfjs の cMap"), /^OK  /, "通った試験は写しにしない");
  const s = summaryLine(1, [p], [{ mark: "写し" }, { mark: "OK" }], 0, 0);
  assert.ok(s.includes("NG 0") && s.includes("・写しの都合 1（node_modules のある写しで回すと決まる）"), s);
  assert.ok(!summaryLine(1, [p], [{ mark: "OK" }], 0, 0).includes("写し"), "写しが無ければ出さない");
  assert.equal(changedTestsRecordOf({ at: "t", base: null, head: "h", dirty: false, label: "x", changed: 1, picks: 1, ran: [{ mark: "写し" }], skipped: 0, untested: 0, sec: 1 }).copy, 1, "記録に写しの数");
  // 台本の配線（落ちた NG だけを見分けに渡す・既知の赤が先・終わりの番号は NG と時間切れだけ＝写しでは 1 にしない）
  const cli = readFileSync(join(__dirname, "..", "..", "changed-tests.ts"), "utf8");
  assert.ok(/const hasNm = existsSync\(join\(ROOT, "node_modules"\)\);/.test(cli), "写しに node_modules があるかを1回だけ見る");
  assert.ok(cli.includes('const cw = o.mark === "NG" && !kr ? copyOnlyWhyOf(hasNm, r.out) : null;'), "落ちた NG の出力だけを見分けに渡す");
  assert.ok(cli.includes('mark: kr ? "既知の赤" : cw ? "写し" : o.mark'), "記録とまとめに写しを渡す");
  assert.ok(cli.includes('if (ran.some((r) => r.mark === "NG" || r.mark === "TO")) process.exitCode = 1;'), "終わりの番号は NG と時間切れだけ");
});

t("子の env: DB・LLM・鍵を名前で外す（試験が本番に届かない）・ほかは渡す", () => {
  const env = childEnvOf({ PATH: "p", NODE_ENV: "test", TZ: "Asia/Tokyo", LLM_TEST_MODE: "deepseek-all", SUPABASE_SERVICE_ROLE_KEY: "s", NEXT_PUBLIC_SUPABASE_URL: "u", NEXT_PUBLIC_SUPABASE_ANON_KEY: "a",
    ANTHROPIC_API_KEY: "k", OPENAI_API_KEY: "k", DEEPSEEK_API_KEY: "k", CRON_SECRET: "c", GITHUB_TOKEN: "g", DATABASE_URL: "d" });
  assert.deepEqual(Object.keys(env).sort(), ["LLM_TEST_MODE", "NODE_ENV", "PATH", "TZ"]);
});

// ── 本物のリポジトリで: 今夜の3件を選べるか（試験の名や置き場を変えたらここも直す） ──
const ROOT = join(__dirname, "..", "..", "..");
// まだコミットしていない新しいファイルも入れる（コミットの前にこの試験を回しても⑤が選べる）
const tracked = execFileSync("git", ["ls-files", "-co", "--exclude-standard"], { cwd: ROOT, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }).split(/\r?\n/).filter(Boolean);
const real = buildRepoIndex(tracked, (p) => { try { return readFileSync(join(ROOT, p), "utf8"); } catch { return null; } });
const pickOf = (changed: string, test: string) => selectTests([changed], real).find((p) => p.test === test);
t("本物①（a20b53a63）: 晩の鎖 scripts/lib/exam-night-jobs.ts → 対の試験 exam-night-jobs.test", () => {
  assert.equal(pickOf("scripts/lib/exam-night-jobs.ts", "scripts/lib/__tests__/exam-night-jobs.test.ts")?.why, "pair");
});
t("本物②（ece57319e）: 作戦の表 app/lib/strategy-table.ts → import する側の linkage-readers.test（W2 の試験・枝ごとには緑だった型）", () => {
  assert.equal(pickOf("app/lib/strategy-table.ts", "app/lib/__tests__/linkage-readers.test.ts")?.why, "import");
});
t("本物③（efec4e62d）: vercel.json → 名前で読む cron-wrap-reach.test", () => {
  assert.equal(pickOf("vercel.json", "scripts/lib/__tests__/cron-wrap-reach.test.ts")?.why, "reader");
});
t("本物④（#1700）: 週の振り返りの route と -server → conductor-reflection.test（route の置き場の名・-server の名）", () => {
  assert.equal(pickOf("app/api/cron/conductor-reflection/route.ts", "app/lib/__tests__/conductor-reflection.test.ts")?.why, "pair");
  assert.equal(pickOf("app/lib/conductor-reflection-server.ts", "app/lib/__tests__/conductor-reflection.test.ts")?.why, "pair");
});
t("本物⑤: この台本そのものの変え → この試験（scripts の上の台本 ↔ scripts/lib/__tests__）", () => {
  assert.equal(pickOf("scripts/changed-tests.ts", "scripts/lib/__tests__/changed-tests.test.ts")?.why, "pair");
  assert.equal(pickOf("scripts/lib/changed-tests.ts", "scripts/lib/__tests__/changed-tests.test.ts")?.why, "pair");
});
t("本物⑥（#2159）: 台本の試験も選ばれる（import・名前で読む）・道具は選ばれない・名簿の外の台本の試験に本番の DB の口が無い", () => {
  // 既定を on にしたのに試験を直さなかった型（11/13〜11/18 の6本）: 元の部品を変えたら台本の試験が import で選ばれる
  assert.equal(pickOf("app/lib/brain-now-later.ts", "scripts/test-brain-now-later.ts")?.why, "import");
  assert.equal(pickOf("app/lib/our-send-uptake.ts", "scripts/test-our-send-uptake.ts")?.why, "import");
  // 材料の形を変えたのに直さなかった型（12/27 の2本）: 読み口の部品を変えたら間接の import でも選ばれる
  assert.ok(pickOf("app/lib/near-opinion-line.ts", "scripts/test-compose-decided.ts"), "近い番の意見の読み口 → test-compose-decided");
  // brain-core の文を読む台本の試験（12/08 の検索の形の欄・12/09 の目録の地図の印）は brain-core の変えで選ばれる
  assert.ok(pickOf("app/lib/brain-core.ts", "scripts/test-latent-five.ts"), "brain-core → test-latent-five");
  assert.ok(pickOf("app/lib/brain-core.ts", "scripts/test-aix-catalog-map.ts"), "brain-core → test-aix-catalog-map");
  // 道具は試験の一覧に入らない・名簿の道具は置き場にある（消したら名簿からも外す）
  for (const x of SCRIPT_TEST_TOOLS) { assert.ok(tracked.includes(x), `道具の名簿の物が置き場に無い: ${x}`); assert.ok(!real.tests.includes(x), x); }
  const scriptTests = tracked.filter((p) => /^scripts\/test-[^/]+\.ts$/.test(p));
  assert.ok(scriptTests.length >= 29, `台本の試験が少なすぎる（${scriptTests.length}）`);
  // 名簿の外の台本の試験は本番の DB と LLM の口を直に持たない（持つ物は道具＝名簿に足す・晩の全部の試験と changed-tests が回すから）
  const DIRECT = /--env-file|@supabase\/supabase-js|supabase-server|setupLlmTest/;
  for (const p of scriptTests.filter((x) => !SCRIPT_TEST_TOOLS.has(x))) {
    assert.ok(real.tests.includes(p), `台本の試験が試験の一覧に無い: ${p}`);
    const src = readFileSync(join(ROOT, p), "utf8");
    assert.ok(!DIRECT.test(src), `本番の DB・LLM の口を直に持つ台本（道具なら SCRIPT_TEST_TOOLS に足す）: ${p}`);
  }
});
// ── 関所（統括役 12/30・台帳 #2113）: 木の全部を見る5本を毎回先に回す・名簿は GATE_TESTS だけ（yml は写し・ここで突き合わせる） ──
t("倉庫の全部を見る試験（01/02）: 名簿は置き場にあり、関所と重ならず、変えたファイルが1つでも毎回入る・関所の後ろに並ぶ", () => {
  for (const g of TREE_TESTS) { assert.ok(tracked.includes(g), `名簿の試験が置き場に無い: ${g}`); assert.ok(!GATE_TESTS.includes(g), g); }
  assert.ok(TREE_TESTS.includes("scripts/lib/__tests__/supabase-limit-guard.test.ts"), "1,000行で黙って切れる読みの関所が抜けた");
  const all = { ...idx, tests: [...idx.tests, ...GATE_TESTS, ...TREE_TESTS] } as typeof idx, w = withGateTests([], all).map((p) => p.test);
  assert.deepEqual(w, [...GATE_TESTS, ...TREE_TESTS]);
  assert.equal(withGateTests([], all).find((p) => p.test === TREE_TESTS[0])!.via, "倉庫の全部を見る試験");
});
t("関所の名簿（#2113）: GATE_TESTS は gate-tests.yml の for の名簿と同じ順で同じ6本・どれも置き場にある・for の無い yml は空", () => {
  const yml = readFileSync(join(ROOT, ".github", "workflows", "gate-tests.yml"), "utf8");
  assert.deepEqual(gateTestsInWorkflow(yml), [...GATE_TESTS], "gate-tests.yml の for と GATE_TESTS がずれた（片方だけ直した）＝両方を同じに");
  assert.equal(GATE_TESTS.length, 6, "01/02 作業員W2（統括役の決め 5）: 6本目に exam-brain-wiring");
  for (const g of GATE_TESTS) assert.ok(tracked.includes(g), `関所の試験が置き場に無い: ${g}`);
  assert.deepEqual(gateTestsInWorkflow("jobs:\n  x:\n    steps: []\n"), [], "名簿を読めない時に同じと言わない");
  assert.deepEqual(gateTestsInWorkflow("          for t in a.ts  b.ts; do\n"), ["a.ts", "b.ts"]);
});
t("関所を頭に足す（#2113）: 置き場にある物だけ・名簿の順・訳は関所・もう選んだ関所は頭へ動かし出所を残す・重ならない", () => {
  const G = ["app/lib/__tests__/switch-stage.test.ts", "app/lib/__tests__/regex-lost-backslash.test.ts"];
  const gidx = buildRepoIndex([...Object.keys(FILES), ...G], (p) => FILES[p] ?? "", []);
  const plain = selectTests(["app/lib/aix.ts"], gidx);
  const w = withGateTests(plain, gidx, GATE_TESTS);
  assert.deepEqual(w.slice(0, 2).map((p) => [p.test, p.why, p.via, p.depth]), [[G[0], "gate", "gate-tests.yml と同じ名簿", 0], [G[1], "gate", "gate-tests.yml と同じ名簿", 0]], "名簿の順で頭に（置き場に無い3本は外す）");
  assert.deepEqual(w.slice(2), plain, "後ろは元の選びのまま");
  assert.equal(new Set(w.map((p) => p.test)).size, w.length, "重ならない");
  // 関所の試験そのものを変えた → 頭へ動かし訳は関所・出所（変えたファイル）は残す・1本だけ
  const self = selectTests([G[1], "app/lib/aix.ts"], gidx);
  assert.ok(self.some((p) => p.test === G[1] && p.why === "self"), "前提: 関所の試験そのものの変えは self で選ばれる");
  const w2 = withGateTests(self, gidx, GATE_TESTS);
  const g1 = w2.filter((p) => p.test === G[1]);
  assert.equal(g1.length, 1, "重ならない"); assert.equal(g1[0].why, "gate");
  assert.equal(g1[0].via, self.find((p) => p.test === G[1])!.via, "出所を残す");
  assert.deepEqual(w2.slice(0, 2).map((p) => p.test), G);
  // 置き場に関所が1本も無い（偽の索引）→ 何も足さない
  assert.deepEqual(withGateTests(selectTests(["app/lib/aix.ts"], idx), idx, GATE_TESTS), selectTests(["app/lib/aix.ts"], idx));
  assert.deepEqual(withGateTests([], gidx, [G[1]]).map((p) => p.test), [G[1]], "名簿は引数で渡せる");
});
t("関所の記録（#2113）: 回した関所の数・関所の赤（NG・時間切れ・既知の赤／写しの都合は入れない）・まとめと1行に関所", () => {
  const r = changedTestsRecordOf({ at: "t", base: "b", head: "h", dirty: false, label: "x", changed: 2, picks: 6,
    ran: [{ mark: "OK", gate: true }, { mark: "NG", gate: true }, { mark: "TO", gate: true }, { mark: "既知の赤", gate: true }, { mark: "写し", gate: true }, { mark: "NG" }], skipped: 0, untested: 0, sec: 1 });
  assert.equal(r.gate, 5); assert.equal(r.gateNg, 3, "NG・時間切れ・既知の赤（GitHub の関所は既知の赤の名簿を知らない）");
  assert.equal(r.ng, 2, "全体の NG は今まで通り"); assert.equal(r.knownRed, 1);
  assert.equal(changedTestsRecordOf({ at: "t", base: null, head: "h", dirty: false, label: "x", changed: 0, picks: 0, ran: [], skipped: 0, untested: 0, sec: 0 }).gate, 0, "試験 0 本の回は 0（流れの点検は ran 0 を未と見る）");
  const gp: TestPick = { test: GATE_TESTS[0], why: "gate", via: "gate-tests.yml と同じ名簿", vias: [], depth: 0, reasons: 1 };
  const sp: TestPick = { test: "app/lib/__tests__/aix.test.ts", why: "pair", via: "app/lib/aix.ts", vias: ["app/lib/aix.ts"], depth: 0, reasons: 1 };
  assert.ok(summaryLine(1, [gp, sp], [{ mark: "OK" }, { mark: "OK" }], 0, 0).includes("（関所 1・試験そのもの 0・対 1・"));
  assert.equal(resultLine(gp, { mark: "OK", last: "ok 3", why: null }, 1), `OK  ${GATE_TESTS[0]}（関所（毎回）: gate-tests.yml と同じ名簿）1.0秒｜ok 3`);
  // 台本の配線: --no-gate の時だけ外す・記録の ran に関所の印を渡す
  const cli = readFileSync(join(ROOT, "scripts", "changed-tests.ts"), "utf8");
  assert.ok(/has\("no-gate"\) \? selectTests\(changed, idx\) : withGateTests\(selectTests\(changed, idx\), idx\)/.test(cli), "台本が関所を足していない");
  assert.ok(/gate: r\.pick\.why === "gate"/.test(cli), "台本が記録に関所の印を渡していない");
});
// ── 分けて回す（2027-01-02 統括役・長い差の試験を同時に） ──
t("分けて回す: 全部の組を足すと元の一覧（抜け・重なりなし）・関所もどれかの組に1回・形が違えば誤り・分けない時は全部", () => {
  const xs = Array.from({ length: 11 }, (_, i) => `t${i}`);
  for (const n of [1, 2, 3]) {
    const all = Array.from({ length: n }, (_, k) => pickPart(xs, partOf(`${k + 1}/${n}`)));
    assert.deepEqual(all.flat().sort(), [...xs].sort(), `${n}組`);
    assert.ok(Math.max(...all.map((a) => a.length)) - Math.min(...all.map((a) => a.length)) <= 1, "組の大きさはそろう");
  }
  assert.equal(partOf(undefined), null); assert.deepEqual(pickPart(xs, null), xs);
  for (const bad of ["0/2", "3/2", "1", "1/9", "a/b", "1/0", "-1/2"]) assert.throws(() => partOf(bad), /--part は i\/n/, bad);
});
t("分けた回のまとめ: 全部の組がそろえば1回分（数は足す・時刻は遅い組・汚れた組があれば汚れ）・片方だけ／版違い／比べる元の違う物は捨てる・同じ組は新しい方・分けない回はそのまま", () => {
  const r = (o: Record<string, unknown>) => ({ head: "h1", base: "b1", at: "2027-01-02T08:00:00Z", dirty: false, picks: 10, ran: 10, ok: 10, ng: 0, to: 0, knownRed: 0, copy: 0, skipped: 0, gate: 3, gateNg: 0, sec: 100, ...o });
  const whole = r({ head: "h0", at: "2027-01-01T08:00:00Z" });
  const j = joinPartRecords([whole, r({ part: "1/2", ng: 1, ok: 9 }), r({ part: "2/2", at: "2027-01-02T08:20:00Z", gate: 2, sec: 160, dirty: true })]);
  assert.equal(j.length, 2); assert.deepEqual(j[0], whole);
  assert.deepEqual([j[1].ran, j[1].ok, j[1].ng, j[1].gate, j[1].sec, j[1].at, j[1].dirty, (j[1] as { part?: unknown }).part], [20, 19, 1, 5, 160, "2027-01-02T08:20:00Z", true, undefined]);
  assert.equal(joinPartRecords([r({ part: "1/2" })]).length, 0, "片方だけは回したと言わない");
  assert.equal(joinPartRecords([r({ part: "1/2" }), r({ part: "2/2", head: "h2" })]).length, 0, "版違い");
  assert.equal(joinPartRecords([r({ part: "1/2" }), r({ part: "2/2", base: "b2" })]).length, 0, "比べる元の違い");
  assert.equal(joinPartRecords([r({ part: "1/3" }), r({ part: "2/3" })]).length, 0, "3組のうち2組");
  const again = joinPartRecords([r({ part: "1/2", ng: 2, ok: 8 }), r({ part: "2/2" }), r({ part: "1/2", at: "2027-01-02T09:00:00Z" })]);
  assert.equal(again.length, 1); assert.equal(again[0].ng, 0, "回し直した組は新しい方");
});
t("回の記録に組の印が残る（分けない回には欄が無い）", () => {
  const base = { at: "2027-01-02T08:00:00Z", base: "b", head: "h", dirty: false, label: "x", changed: 1, picks: 1, ran: [{ mark: "OK" }], skipped: 0, untested: 0, sec: 1 };
  assert.equal(changedTestsRecordOf({ ...base, part: "1/2" }).part, "1/2");
  assert.equal("part" in changedTestsRecordOf({ ...base, part: null }), false);
  assert.equal("part" in changedTestsRecordOf(base), false);
});

// ── 回の記録（本物の台本で・変えたファイル 0 の回＝試験を回さないので速い・置き場は一時の exam-cache） ──
t("回の記録（本物の台本で）: 回すたびに1行・--list と CHANGED_TESTS_RECORD=off は書かない・head は今の HEAD（full の sha）・dirty は真偽", () => {
  const ec = mkdtempSync(join(tmpdir(), "ctr-"));
  try {
    const cli = resolveTsxCli();
    assert.ok(cli, "tsx の cli.mjs が見つからない");
    // 2026-12-25 W1: 呼んだ側の CHANGED_TESTS_RECORD（=off で回した changed-tests の中でこの試験が回る時）を引き継がない＝既定（書く）の形で始める
    const run = (args: string[], extra: Record<string, string> = {}) => {
      const r = spawnSync(process.execPath, [cli!, join(ROOT, "scripts", "changed-tests.ts"), ...args], { cwd: ROOT, env: { ...childEnvOf(process.env), CHANGED_TESTS_RECORD: "", EXAM_CACHE_DIR: ec, ...extra } as unknown as NodeJS.ProcessEnv, encoding: "utf8", timeout: 120_000, windowsHide: true });
      assert.equal(r.status, 0, `台本が落ちた: ${(r.stdout + r.stderr).slice(-300)}`);
    };
    const file = join(ec, ...CHANGED_TESTS_RUNS_FILE.split("/"));
    const rows = () => { try { return readFileSync(file, "utf8").split(/\r?\n/).filter(Boolean); } catch { return []; } };
    // --head を HEAD と違う版（HEAD~1）にしても、回したのは今の写し＝記録の head は HEAD・base は渡した版
    run(["--base=HEAD~1", "--head=HEAD~1"]); assert.equal(rows().length, 1, "変えたファイル 0 の回も1行");
    run(["--base=HEAD", "--head=HEAD", "--list"]); assert.equal(rows().length, 1, "--list は書かない");
    run(["--base=HEAD", "--head=HEAD"], { CHANGED_TESTS_RECORD: "off" }); assert.equal(rows().length, 1, "CHANGED_TESTS_RECORD=off は書かない");
    const rec = JSON.parse(rows()[0]) as Record<string, unknown>;
    const rev = (r: string) => execFileSync("git", ["rev-parse", r], { cwd: ROOT, encoding: "utf8" }).trim();
    assert.equal(rec.head, rev("HEAD"), "head は今の HEAD の full の sha（--head の値でない）");
    assert.equal(rec.base, rev("HEAD~1"), "base は渡した版の full の sha");
    assert.equal(rec.changed, 0); assert.equal(rec.ran, 0); assert.equal(typeof rec.dirty, "boolean");
  } finally { rmSync(ec, { recursive: true, force: true }); }
});
console.log(`changed-tests ok ${ok}`);
