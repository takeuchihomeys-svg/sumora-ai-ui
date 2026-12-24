// scripts/lib/__tests__/changed-tests.test.ts — 変えたファイルから回す試験の選び方（台帳 #1709・統括役 12/25 04:30・KB 02bcc683）
//   実行: npx tsx scripts/lib/__tests__/changed-tests.test.ts
//   止める物: 対の試験の名前の決まり（scripts/lib と app/lib の両方・scripts の上の台本・-server・route の置き場の名・<名>-<何か> の一番長い頭）／
//     名前で読む試験（決まった名前 route.ts だけでは選ばない）／import のたどり（間接・訳の全部）／結果の見分け（終わりの番号 0 でも失敗の印）／
//     子の env から鍵を外す／今夜の3件（a20b53a63・ece57319e・efec4e62d）を本物のリポジトリで選べる
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  isTestPath, namesOfChanged, pairTestDirsOf, ownerNameOf, importSpecsOf, resolveSpec, buildRepoIndex, pairTestsOf, namesFileIn, importersOf,
  selectTests, untestedChanged, outcomeOf, resultLine, summaryLine, childEnvOf, type TestPick,
} from "../changed-tests";

let ok = 0;
const t = (name: string, fn: () => void) => { try { fn(); ok++; console.log(`  OK  ${name}`); } catch (e) { console.log(`  NG  ${name}: ${e instanceof Error ? e.message : String(e)}`); process.exitCode = 1; } };

t("試験のファイルの見分け: __tests__/<名>.test.ts(x)・tests/ の下の .test.js は試験・置き場の外や .test の無い物は試験でない", () => {
  for (const p of ["app/lib/__tests__/x.test.ts", "scripts/lib/__tests__/x.test.ts", "scripts/__tests__/y.test.tsx", "tests/chrome-extension/a-v1.test.js"]) assert.equal(isTestPath(p), true, p);
  for (const p of ["app/lib/x.ts", "app/lib/__tests__/helpers.ts", "app/lib/x.test.ts", "tests/chrome-extension/lib/bg-load.js"]) assert.equal(isTestPath(p), false, p);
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
  const ranks = picks.map((p) => ({ self: 0, pair: 1, reader: 2, import: 3 })[p.why] * 100 + p.depth);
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

t("1行の形とまとめ: 印・試験・訳（import は段）・変えたファイル・秒・終わりの行／既知の赤／上限で回していない数", () => {
  const p: TestPick = { test: "app/lib/__tests__/aix-picker.test.ts", why: "import", via: "app/lib/aix.ts", vias: ["app/lib/aix.ts"], depth: 2, reasons: 1 };
  assert.equal(resultLine(p, { mark: "OK", last: "ok 3", why: null }, 2.04), "OK  app/lib/__tests__/aix-picker.test.ts（import 2段: app/lib/aix.ts）2.0秒｜ok 3");
  assert.match(resultLine({ ...p, why: "pair", reasons: 3 }, { mark: "NG", last: "1 failed", why: "終わりの番号 1" }, 1), /^NG  .*（対の試験: app\/lib\/aix\.ts・ほか 2）1\.0秒｜1 failed（終わりの番号 1）$/);
  assert.match(resultLine(p, { mark: "NG", last: "x", why: "終わりの番号 1" }, 1, true), /^既知の赤 /);
  const s = summaryLine(3, [p, { ...p, why: "pair" }], [{ mark: "OK" }, { mark: "NG" }], 4, 1);
  assert.equal(s, "変えたファイル 3・試験 2（試験そのもの 0・対 1・名前で読む 0・import 1）・回した 2：OK 1・NG 1・時間切れ 0・既知の赤 0・上限で回していない 4（--max=0 で全部）・試験の無い変えたファイル 1");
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
console.log(`changed-tests ok ${ok}`);
