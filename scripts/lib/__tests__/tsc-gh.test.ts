// 型の点検の係 tsc-gh（scripts/lib/tsc-gh.ts）の純な部品の試験（LLM も DB も git の push も使わない）
// 実行: npx tsx scripts/lib/__tests__/tsc-gh.test.ts（全 PASS で exit 0）
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  tscRunnerChoice, ghWaitMinutes, tscDailyCap, tscKeyOf, tscRefsOf, parseTscResult, tscGhVerdict, dirtyFromPorcelain,
  tscErrorKey, tscErrorLines, newTscErrors, tscBaselineVerdict, listOfResult, rememberCheckedList, readBaseList,
  patchVercelJsonForTsc, vercelJsonBlocksTsc, vercelJsonMainOnly, tscCapCheck, tscCapBump, jstDayOf, nextJstMidnightIso, TSC_WORKFLOW_YML, TSC_WORKFLOW_PATH,
} from "../tsc-gh";

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean, detail = "") => { if (cond) pass++; else { fail++; console.error(`✗ ${name}${detail ? `\n   ${detail}` : ""}`); } };

// ── どこで流すか・待ち・上限の env ──
ok("既定は GitHub", tscRunnerChoice({}) === "gh");
ok("EXAM_TSC_RUNNER=vercel で Vercel に戻す", tscRunnerChoice({ EXAM_TSC_RUNNER: "vercel" }) === "vercel" && tscRunnerChoice({ EXAM_TSC_RUNNER: " Vercel " }) === "vercel");
ok("知らない値は GitHub", tscRunnerChoice({ EXAM_TSC_RUNNER: "gh" }) === "gh" && tscRunnerChoice({ EXAM_TSC_RUNNER: "x" }) === "gh");
ok("待ちの既定は20分", ghWaitMinutes({}) === 20 && ghWaitMinutes({ EXAM_TSC_GH_WAIT_MIN: "abc" }) === 20 && ghWaitMinutes({ EXAM_TSC_GH_WAIT_MIN: "35" }) === 35);
ok("上限の既定は30・0や負や字は既定", tscDailyCap({}) === 30 && tscDailyCap({ EXAM_TSC_DAILY_CAP: "0" }) === 30 && tscDailyCap({ EXAM_TSC_DAILY_CAP: "-3" }) === 30 && tscDailyCap({ EXAM_TSC_DAILY_CAP: "x" }) === 30);
ok("上限を env で変える", tscDailyCap({ EXAM_TSC_DAILY_CAP: "12" }) === 12);

// ── 枝の名前 ──
ok("鍵は label＋id の末尾6字", tscKeyOf("g-tsc-gh-1211", "1765432109876") === "g-tsc-gh-1211-109876");
ok("枝に使えない字は _・スラッシュも入れない", !/[\/ :~^?*\[\\]/.test(tscKeyOf("d/x y:z~^?*[", "1")) && tscKeyOf("d/x y", "1").startsWith("d_x_y"));
ok("日本語の label でも空にならない", tscKeyOf("型の点検", "12345678").length > 0 && tscKeyOf("型の点検", "12345678").endsWith("345678"));
ok("ref は tsc/ と tsc-result/", JSON.stringify(tscRefsOf("a-1")) === JSON.stringify({ check: "refs/heads/tsc/a-1", result: "refs/heads/tsc-result/a-1" }));

// ── 結果の読み ──
ok("ok は tsc 0（GitHub）", tscGhVerdict(parseTscResult("ok\n")) === "tsc 0（GitHub）");
ok("CRLF でも読める", parseTscResult("ok\r\n").kind === "ok");
const ng = parseTscResult([
  "ng",
  "app/lib/a.ts(3,5): error TS2322: Type 'string' is not assignable to type 'number'.",
  "scripts/b.ts(10,1): error TS2304: Cannot find name 'foo'.",
  "app/c.tsx(1,1): error TS1005: ';' expected.",
  "app/d.ts(2,2): error TS2552: Cannot find name 'bar'.",
].join("\n"));
ok("ng の型エラーを拾う", ng.kind === "type" && ng.errors.length === 4);
const v = tscGhVerdict(ng);
ok("型エラーの文は tsc-remote と同じ形（頭3つ＋ほか）", v.startsWith("tsc 型エラー（GitHub）: app/lib/a.ts(3,5): error TS2322") && v.includes(" ／ scripts/b.ts") && v.endsWith("ほか1件"), v);
const ng2 = parseTscResult("ng\n# 型エラー 57件・12ファイル\napp/a.ts(1,1): error TS2322: x\n");
ok("件数の行を読み、文に出す", ng2.total === 57 && ng2.files === 12 && ng2.errors.length === 1 && tscGhVerdict(ng2).startsWith("tsc 型エラー（GitHub）57件・12ファイル: app/a.ts") && tscGhVerdict(ng2).endsWith("ほか56件"), tscGhVerdict(ng2));
ok("先頭20行まで", parseTscResult(["ng", ...Array.from({ length: 30 }, (_, i) => `x.ts(${i},1): error TS1: e`)].join("\n")).errors.length === 20);
const other = parseTscResult("ng\n準備で落ちた（npm ci: failure）\n");
ok("型以外の失敗は分ける", other.kind === "other" && tscGhVerdict(other).startsWith("点検の失敗（GitHub・型以外の可能性）: 準備で落ちた"));
ok("メモリ不足は型の結果と分けて言う", tscGhVerdict(parseTscResult("ng\nFATAL ERROR: Ineffective mark-compacts near heap limit Allocation failed - JavaScript heap out of memory\n")).includes("メモリ不足") && !tscGhVerdict(parseTscResult("ng\nFATAL ERROR: x heap out of memory\n")).startsWith("tsc 0"));
ok("workflow は tsc に大きいヒープを渡す", /max-old-space-size=12288/.test(TSC_WORKFLOW_YML));
ok("空・変な中身は読めない（0 にしない）", parseTscResult("").kind === "unreadable" && parseTscResult(null).kind === "unreadable" && parseTscResult("okay").kind === "unreadable" && !tscGhVerdict(parseTscResult("")).startsWith("tsc 0"));

// ── main の一覧と比べる（案(b)）──
const base = [
  "app/lib/__tests__/aix-check-direct.test.ts(14,35): error TS2367: This comparison appears to be unintentional because the types '\"after_confirm\"' and '\"now\"' have no overlap.",
  "app/lib/__tests__/condition-tiers.test.ts(178,104): error TS18048: 'p.norm' is possibly 'undefined'.",
  "app/lib/__tests__/condition-tiers.test.ts(179,90): error TS18048: 'p.norm' is possibly 'undefined'.",
];
ok("鍵はファイル＋コード＋文（行と列は外す）", tscErrorKey(base[1]) === tscErrorKey("app/lib/__tests__/condition-tiers.test.ts(300,1): error TS18048: 'p.norm'   is possibly 'undefined'."));
ok("鍵は別のコードなら別", tscErrorKey(base[1]) !== tscErrorKey("app/lib/__tests__/condition-tiers.test.ts(178,104): error TS2532: 'p.norm' is possibly 'undefined'."));
ok("型エラーでない行は鍵なし", tscErrorKey("FATAL ERROR: x") === null);
ok("一覧の読み（CRLF・空行・他の行を外す）", tscErrorLines(base.join("\r\n") + "\r\n\r\nFound 3 errors.\r\n").length === 3);
// 行がずれただけ（上に行を足した）＝増えていない
const shifted = base.map((l) => l.replace(/\((\d+),/, (_m, n) => `(${Number(n) + 7},`));
ok("行がずれただけは増えていない", newTscErrors(shifted, base).length === 0);
const v0 = tscBaselineVerdict(shifted, base, "ecb04cc319e915e386331ef102a7968051607fb9");
ok("増えた分0は「tsc 0（GitHub・…）」で始める", v0.added.length === 0 && v0.verdict.startsWith("tsc 0（GitHub・main ecb04cc31 と比べて新しい型エラー 0・元からある 3件は除く）"), v0.verdict);
// 同じ鍵が1件増えた・新しいファイルに1件
const head2 = [...base, "app/lib/__tests__/condition-tiers.test.ts(400,1): error TS18048: 'p.norm' is possibly 'undefined'.", "app/lib/new.ts(3,5): error TS2322: Type 'string' is not assignable to type 'number'."];
const v1 = tscBaselineVerdict(head2, base, "ecb04cc31");
ok("同じ鍵の数が増えた分と新しい物を拾う", v1.added.length === 2 && v1.added[1].startsWith("app/lib/new.ts"), JSON.stringify(v1.added));
ok("増えた分の文に件数とファイル数", v1.verdict.startsWith("tsc 型エラー（GitHub・main ecb04cc31 より増えた 2件・2ファイル）: app/lib/__tests__/condition-tiers.test.ts(400,1)"), v1.verdict);
ok("直って減った物は増えた分に入れない", newTscErrors(base.slice(1), base).length === 0 && tscBaselineVerdict(base.slice(1), base, "x").verdict.startsWith("tsc 0"));
ok("main が0件で枝に1件＝1件", tscBaselineVerdict([head2[4]], [], "x").added.length === 1);
ok("Windows の区切りでも同じ鍵", tscErrorKey("app\\lib\\a.ts(1,1): error TS1: x") === tscErrorKey("app/lib/a.ts(9,9): error TS1: x"));
ok("結果から一覧: ok は空・type は errors.txt・読めない時は null", JSON.stringify(listOfResult({ ok: true, text: "ok\n", errorsText: "", subject: "", why: "" })) === "[]"
  && listOfResult({ ok: true, text: "ng\n" + base[0], errorsText: base.join("\n"), subject: "", why: "" })!.length === 3
  && listOfResult({ ok: true, text: "ng\n" + base[0], errorsText: null, subject: "", why: "" }) === null
  && listOfResult({ ok: true, text: "ng\nFATAL ERROR: heap out of memory", errorsText: "", subject: "", why: "" }) === null
  && listOfResult(null) === null);

// ── 2026-12-24 統括役: 点検した物の一覧をその sha の一覧として覚える（main に上げた後の点検で main 側を点検し直さない） ──
{
  const dir = mkdtempSync(join(tmpdir(), "tsc-gh-test-"));
  try {
    const sha = "6644ead257f7790b654900196b4167f5e85c2c80";
    const typeRes = { ok: true, text: "ng\n" + base[0], errorsText: base.join("\n"), subject: "", why: "" };
    ok("覚える: 型エラーの一覧が読めた時はその sha の一覧になる", rememberCheckedList(dir, sha, typeRes) === true && readBaseList(dir, sha)!.length === 3);
    ok("覚える: 前に覚えた一覧は上書きしない", rememberCheckedList(dir, sha, { ok: true, text: "ok\n", errorsText: "", subject: "", why: "" }) === false && readBaseList(dir, sha)!.length === 3);
    const sha2 = "a29174c89bf8ef738bfe9760178c4a0cae9ef5c3";
    ok("覚える: ok（型エラー 0）は空の一覧", rememberCheckedList(dir, sha2, { ok: true, text: "ok\n", errorsText: "", subject: "", why: "" }) === true && readBaseList(dir, sha2)!.length === 0);
    const sha3 = "2850f35a8481e406769a2648d57bcfe9696b018c";
    ok("覚えない: 落ちた・読めない結果（heap out of memory）", rememberCheckedList(dir, sha3, { ok: true, text: "ng\nFATAL ERROR: heap out of memory", errorsText: "", subject: "", why: "" }) === false && readBaseList(dir, sha3) === null);
    ok("覚えない: 結果が無い・sha が40字でない", rememberCheckedList(dir, sha3, null) === false && rememberCheckedList(dir, "2850f35a8", typeRes) === false && rememberCheckedList(dir, null, typeRes) === false && readBaseList(dir, "2850f35a8") === null);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
ok("workflow は errors.txt（全部の行）も結果に入れる", TSC_WORKFLOW_YML.includes("git add result.txt errors.txt vercel.json") && TSC_WORKFLOW_YML.includes(`grep -E 'error TS[0-9]+' "$RUNNER_TEMP/tsc.out" > "$D/errors.txt"`));

// ── 未コミットの変更 ──
const por = [
  " M scripts/exam-conductor.ts",
  "A  app/lib/new.ts",
  "?? scripts/tmp-d-opener-o02.ts",
  "?? scripts/brain-exam/problems.json.bak-1209",
  "?? memory/foundation_scene_rule_drafts/x.md",
  "?? app/lib/forgot.ts",
  "?? scratchpad/a.ts",
  "?? scripts/_old/a.ts",
  "?? tmp/b.ts",
].join("\n");
const d = dirtyFromPorcelain(por);
ok("追跡している変更は全部拾う", d.tracked.length === 2 && d.tracked.includes("scripts/exam-conductor.ts"));
ok("未追跡は tsc が読む .ts だけ（tmp-*・scratchpad・_*・tmp/・.bak は外す）", JSON.stringify(d.untrackedTs) === JSON.stringify(["app/lib/forgot.ts"]), JSON.stringify(d.untrackedTs));
ok("きれいな作業ツリーは空", dirtyFromPorcelain("").tracked.length === 0 && dirtyFromPorcelain("\n").untrackedTs.length === 0);

// ── vercel.json（点検の枝で Vercel が組み立てない印）──
const real = readFileSync(join(__dirname, "..", "..", "..", "vercel.json"), "utf8");
ok("倉庫の vercel.json は tsc の枝を組み立てない", vercelJsonBlocksTsc(real));
ok("倉庫の vercel.json は main だけ組み立てる（他の枝は false・true は main だけ）", vercelJsonMainOnly(real));
ok("main 以外に true があれば守れていない", !vercelJsonMainOnly(JSON.stringify({ git: { deploymentEnabled: { main: true, "**": false, "cursor-ext": true } } })) && !vercelJsonMainOnly(JSON.stringify({ git: { deploymentEnabled: { main: true } } })) && !vercelJsonMainOnly("{}"));
const patched = patchVercelJsonForTsc('{"crons":[{"path":"/a","schedule":"* * * * *"}]}');
ok("印の無い vercel.json に足す（他はそのまま）", vercelJsonBlocksTsc(patched) && (JSON.parse(patched) as { crons: unknown[] }).crons.length === 1);
ok("既にある枝の設定は残す", (JSON.parse(patchVercelJsonForTsc('{"git":{"deploymentEnabled":{"dev":false}}}')) as { git: { deploymentEnabled: Record<string, boolean> } }).git.deploymentEnabled.dev === false);
ok("vercel.json が無くても作る", vercelJsonBlocksTsc(patchVercelJsonForTsc(null)));
ok("全部止めは止めのまま", vercelJsonBlocksTsc(patchVercelJsonForTsc('{"git":{"deploymentEnabled":false}}')));
ok("印が無い・壊れた vercel.json は守れていない扱い", !vercelJsonBlocksTsc('{"crons":[]}') && !vercelJsonBlocksTsc("{") && !vercelJsonBlocksTsc(null));
ok("tsc に当たる true があると守れていない", !vercelJsonBlocksTsc('{"git":{"deploymentEnabled":{"tsc/**":false,"tsc-result/**":false,"tsc*":true}}}'));

// ── 1日の上限（JST）──
const t0 = Date.parse("2026-12-11T14:59:00Z"); // JST 12/11 23:59
const t1 = Date.parse("2026-12-11T15:01:00Z"); // JST 12/12 00:01
ok("JST の日", jstDayOf(t0) === "2026-12-11" && jstDayOf(t1) === "2026-12-12");
ok("次の JST 0時", nextJstMidnightIso(t0) === "2026-12-11T15:00:00.000Z");
ok("初めは流せる", tscCapCheck(null, t0, 30).ok && tscCapCheck(null, t0, 30).n === 0);
let st = null as ReturnType<typeof tscCapBump> | null;
for (let i = 0; i < 29; i++) st = tscCapBump(st, t0, i % 2 ? "gh" : "vercel");
ok("29回は流せる", tscCapCheck(st, t0, 30).ok && st!.n === 29);
st = tscCapBump(st, t0, "gh");
ok("30回で止める（Vercel と GitHub を合わせて数える）", !tscCapCheck(st, t0, 30).ok && st!.byRunner!.gh + st!.byRunner!.vercel === 30, JSON.stringify(st));
ok("止めた理由に上限と env", /上限 30回/.test(tscCapCheck(st, t0, 30).why) && /EXAM_TSC_DAILY_CAP/.test(tscCapCheck(st, t0, 30).why));
ok("日が変われば0から", tscCapCheck(st, t1, 30).ok && tscCapCheck(st, t1, 30).n === 0 && tscCapBump(st, t1, "gh").n === 1);
ok("知らせた日の印は同じ日だけ残す", tscCapBump({ day: "2026-12-11", n: 30, notifiedDay: "2026-12-11" }, t0, "gh").notifiedDay === "2026-12-11" && tscCapBump({ day: "2026-12-11", n: 30, notifiedDay: "2026-12-11" }, t1, "gh").notifiedDay === undefined);
ok("壊れた数は0扱い", tscCapCheck({ day: "2026-12-11", n: Number("x") }, t0, 30).ok);

// ── workflow の正本と倉庫のファイルが同じ ──
const yml = readFileSync(join(__dirname, "..", "..", "..", TSC_WORKFLOW_PATH), "utf8").replace(/\r\n/g, "\n");
ok("workflow のファイルは TSC_WORKFLOW_YML と同じ", yml === TSC_WORKFLOW_YML);
ok("workflow は tsc/** の push だけ・結果は tsc-result/", /branches: \['tsc\/\*\*'\]/.test(TSC_WORKFLOW_YML) && TSC_WORKFLOW_YML.includes("refs/heads/tsc-result/"));
ok("workflow は Node 24・npm のキャッシュ・tsc --noEmit", /node-version: 24/.test(TSC_WORKFLOW_YML) && /cache: npm/.test(TSC_WORKFLOW_YML) && /npx tsc --noEmit/.test(TSC_WORKFLOW_YML));
ok("workflow は秘密の値を使わない（secrets. を読まない）", !/secrets\./.test(TSC_WORKFLOW_YML));
ok("結果のコミットも Vercel が組み立てない", TSC_WORKFLOW_YML.includes('{"git":{"deploymentEnabled":false}}'));
ok("結果のコミットの題に点検したコミット（係が一致を見る）", TSC_WORKFLOW_YML.includes('-m "tsc $GITHUB_SHA"'));

console.log(`tsc-gh: ${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
