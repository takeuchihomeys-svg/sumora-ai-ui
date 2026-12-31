// scripts/lib/__tests__/hazard-audit-core.test.ts — 危ない所の見張りの見つけ方（npx tsx scripts/lib/__tests__/hazard-audit-core.test.ts）
import { findOffSwitches, lpMonthOk, commitsWithoutTsc, cmdSplitHazards, unownedTopWeaknesses, execSqlRows, EXEC_SQL_VOID_NOTE } from "../hazard-audit-core";
import { countByKey, findNoLimitReads, findOverLimitReads, limitGuardCheck, type LimitSite } from "../supabase-limit-scan";
import { readFileSync } from "node:fs";
import { join } from "node:path";

let pass = 0, fail = 0;
const t = (name: string, ok: boolean) => { if (ok) pass++; else { fail++; console.log("FAIL", name); } };

// (a)
{
  const files = [
    { file: "app/lib/x.ts", text: "// 2026-10-28 竹内さんの決定（KB 5d9e56b5）: 募集状況は…\nexport function aOn(env = process.env) {\n  return (env.MGMT_HOURS_SPLIT_1028 ?? \"\").trim().toLowerCase() === \"on\";\n}" },
    { file: "app/lib/y.ts", text: "export const bOn = () => process.env.SOME_PLAIN_FLAG === \"on\";\nexport const cOn = () => process.env.DEFAULT_ON_FLAG !== \"off\";" },
    { file: "app/lib/__tests__/z.test.ts", text: "process.env.TEST_ONLY === \"on\"" },
  ];
  const r = findOffSwitches(files);
  t("決定ありのスイッチ", r.find((s) => s.name === "MGMT_HOURS_SPLIT_1028")?.decided === true);
  t("決定なしのスイッチ", r.find((s) => s.name === "SOME_PLAIN_FLAG")?.decided === false);
  t("既定 on（!== off）は拾わない", !r.some((s) => s.name === "DEFAULT_ON_FLAG"));
  t("テストは見ない", !r.some((s) => s.name === "TEST_ONLY"));
}
// (b) 12/24 から関所の結果の1行だけ（数え方は supabase-limit-scan の試験 supabase-limit-guard.test.ts）
{
  const src = [
    "const { data } = await sb.from(\"messages\").select(\"id, text\").gte(\"created_at\", since);",
    "const { data: d2 } = await sb.from(\"messages\").select(\"id\").gte(\"created_at\", since).limit(5000);",
    "const { data: d3 } = await sb.from(\"messages\").select(\"id\").range(f, f + 999);",
    "const { data: d4 } = await sb.from(\"messages\").select(\"id\").eq(\"conversation_id\", c);",
  ].join("\n");
  const sites: LimitSite[] = [...findOverLimitReads(src, "app/api/a/route.ts"), ...findNoLimitReads(src, "app/api/a/route.ts")];
  const allow = countByKey(sites);
  const same = limitGuardCheck(sites, allow);
  t("(b) 名簿どおり＝ok・1000超と頁なしの数を1行で", same.ok === true && same.line.includes("名簿どおり") && same.line.includes("1000超 1・頁なし 1") && same.line.includes("増えた 0・減った 0") && same.detail.length === 0);
  const grown = limitGuardCheck([...sites, { file: "app/api/a/route.ts", line: 9, table: "messages", n: 0, kind: "nolimit" }], allow);
  t("(b) 頁なしが1つ増えた＝×・関所の行を詳しい所に", grown.ok === false && grown.line.includes("名簿と違う") && grown.line.includes("増えた 1") && grown.detail.some((l) => l.includes("|頁なし")));
  const shrunk = limitGuardCheck(sites.filter((x) => x.kind !== "nolimit"), allow);
  t("(b) 減ったのに名簿を下げていない＝×（関所と同じ決まり）", shrunk.ok === false && shrunk.line.includes("減った 1") && shrunk.detail.some((l) => l.includes("--tighten")));
  t("(b) 名簿が読めない＝？", limitGuardCheck(sites, null).ok === null && limitGuardCheck(sites, null).line.includes("名簿が読めない"));
  const hz = readFileSync(join(__dirname, "..", "..", "hazard-audit.ts"), "utf8");
  t("(b) hazard-audit は自分で数えず関所の結果を出す（前日の控えの本文の比べもしない）", hz.includes("limitGuardCheck(scanRepo(here), readAllowList(here))") && !/findUnpagedReads|prev\.unpaged|snippet/.test(hz));
  const core = readFileSync(join(__dirname, "..", "hazard-audit-core.ts"), "utf8");
  t("(b) hazard-audit-core（Vercel の cron も読む）は関所を読み込まない", !/from "\.\/supabase-limit-scan"/.test(core));
}
// (e)
{
  const js = "(function (root, factory) { var api = factory(); if (typeof module !== 'undefined' && module.exports) { module.exports = api; } if (typeof document !== 'undefined') { if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { api.render(); }); else api.render(); } })(undefined, function () { function evidenceFor(now) { var d = new Date(now.getTime() + 9 * 3600000); return { month: d.getUTCMonth() + 1 }; } return { evidenceFor: evidenceFor, render: function () {} }; });";
  const now = new Date("2026-11-04T03:00:00Z");
  t("今月なら ok", lpMonthOk('<span data-lp="month">11月実績</span>', js, now).ok);
  const bad = js.replace("function () { api.render(); }", "api.render");
  t("Event で render を呼ぶ形は ×", !lpMonthOk('<span data-lp="month">9月実績</span>', bad, now).ok);
}
// (f)
{
  const commits = [{ at: "2026-11-04T03:00:00+00:00", subject: "fix: a" }, { at: "2026-11-04T12:00:00+00:00", subject: "fix: b" }, { at: "2026-11-04T12:00:00+00:00", subject: "Merge x" }];
  const r = commitsWithoutTsc(commits, ["2026-11-04T02:49"]);
  t("前に tsc 0 があれば ok", !r.some((c) => c.subject === "fix: a"));
  t("6時間より前の tsc は数えない", r.some((c) => c.subject === "fix: b"));
  t("Merge は見ない", !r.some((c) => /Merge/.test(c.subject)));
}
console.log(`hazard-audit-core: ${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
// (d)
{
  const { rowFilterMissingCols } = require("../hazard-audit-core");
  const f = "(id <> ALL (ARRAY['d040f80a'::text, 'f7deb105'::text]))";
  const ok1 = rowFilterMissingCols(f, "d", ["id"]).length === 0;
  const ok2 = rowFilterMissingCols("(conversation_id <> 'x'::text)", "d", ["id"]).join() === "conversation_id";
  const ok3 = rowFilterMissingCols("(conversation_id <> 'x'::text)", "f", []).length === 0;
  console.log(ok1 && ok2 && ok3 ? "hazard-audit-core (d): pass" : "hazard-audit-core (d): FAIL"); if (!(ok1 && ok2 && ok3)) process.exit(1);
}
{
  const { hollowNoWorse } = require("../hazard-audit-core");
  const rows = [
    { label: "cbp1", verdict: "確かな悪化0（1本の時間の上限 40分）", planned: 10, both: 0 },
    { label: "desk-on2", verdict: "確かな悪化0（早めの打ち切り）", planned: 13, both: 11 },
    { label: "grp-reply", verdict: "確かな悪化0", planned: 20, both: 20 },
    { label: "tag-old", verdict: "確かな悪化0・合格 ?", planned: 20, both: null },
    { label: "bad", verdict: "確かな悪化 2", planned: 5, both: 0 },
  ];
  const got = hollowNoWorse(rows).map((r: { label: string }) => r.label).join(",");
  const ok = got === "cbp1,desk-on2,tag-old";
  console.log(ok ? "hazard-audit-core (g): pass" : `hazard-audit-core (g): FAIL ${got}`); if (!ok) process.exit(1);
}
{
  const { unknownsOpenLine } = require("../hazard-audit-core");
  const now = Date.parse("2026-11-05T00:00:00Z");
  const a = unknownsOpenLine({ weak_open: 40, weak_new24h: 3, unknown_rows: 60, unknown_new24h: 12, owner_open: 20 }, "2026-11-04T18:00:00Z", now);
  const b = unknownsOpenLine(null, null, now);
  const c = unknownsOpenLine({ weak_open: 1, weak_new24h: 0, unknown_rows: 1, unknown_new24h: 0, owner_open: 0 }, "2026-11-02T00:00:00Z", now);
  const ok = a.ok === true && /開いている 40（新\+3）/.test(a.line) && /新\+12/.test(a.line) && b.ok === null && c.ok === null && /古い/.test(c.line);
  console.log(ok ? "hazard-audit-core (h): pass" : "hazard-audit-core (h): FAIL"); if (!ok) process.exit(1);
}
{
  const { conductorLogHazards, laneDupConvs } = require("../hazard-audit-core");
  const log = [
    "2026-11-04T10:56:40.359Z   ⏱ 止める印から 15分で止まらない → 止める（op-on1）",
    "2026-11-04T11:28:34.734Z   ⚠ 古い brain-exam（止める印を見ない）・上限を延ばした 40→120分・古い brain-exam（レーンが同じ会話になる）・1レーンで回す・作業ツリーが origin/main より 21個古い（fmi-demote1・C:/x/w2-conductor）",
    "2026-11-03T10:00:00.000Z   ⏱ 止める印から 15分で止まらない → 止める（old-one）",
  ].join("\n");
  const h = conductorLogHazards(log, "2026-11-04T00:00:00Z");
  const dup = laneDupConvs("レーン（EXAM_CONCURRENCY=4）: 4本 YUMA2（d040f80a・線 a）・YUMA2（d040f80a・線 b）・YUMA2（x）・YUMA2（y）");
  const nodup = laneDupConvs("レーン（EXAM_CONCURRENCY=2）: 2本 YUMA3（f7deb105・線 a）・YUMA4（40f0db25・線 b）");
  const ok = h.stopKilled.join() === "op-on1" && h.oldWorktree.join() === "fmi-demote1" && dup.join() === "YUMA2" && nodup.length === 0;
  console.log(ok ? "hazard-audit-core (i)(j): pass" : `hazard-audit-core (i)(j): FAIL ${JSON.stringify({ h, dup, nodup })}`); if (!ok) process.exit(1);
}
{
  const { dupProblemIds } = require("../hazard-audit-core");
  const ok = dupProblemIds([{ id: "q212" }, { id: "q213" }, { id: "q212" }]).join() === "q212" && dupProblemIds([{ id: "a" }, { id: "b" }]).length === 0;
  console.log(ok ? "hazard-audit-core (k): pass" : "hazard-audit-core (k): FAIL"); if (!ok) process.exit(1);
}
{
  const { idContentClashes } = require("../hazard-audit-core");
  const h = (o: Record<string, unknown>) => String(o.conv) + "|" + String(o.at);
  const got = idContentClashes([{ id: "q212", conv: "a", at: "1" }, { id: "q100", conv: "b", at: "2" }, { id: "q999", conv: "c", at: "3" }], [{ id: "q212", conv: "z", at: "9" }, { id: "q100", conv: "b", at: "2" }], h);
  const ok = got.join() === "q212";
  console.log(ok ? "hazard-audit-core (l): pass" : `hazard-audit-core (l): FAIL ${got}`); if (!ok) process.exit(1);
}

// (n) DeepSeek の失敗（11/05 の残高切れ）
{
  const { deepseekFailLine } = require("../hazard-audit-core") as typeof import("../hazard-audit-core");
  const a = deepseekFailLine({ prod402: 8, prodAltFailed: 1, test402: 0, testAltFailed: 96 });
  const b = deepseekFailLine({ prod402: 0, prodAltFailed: 2, test402: 0, testAltFailed: 30 });
  const c = deepseekFailLine({ prod402: 0, prodAltFailed: 12, test402: 0, testAltFailed: 0 });
  const ok = a.ok === false && /残高切れ/.test(a.line) && b.ok === true && c.ok === false;
  console.log(ok ? "hazard-audit-core (n): pass" : `hazard-audit-core (n): FAIL ${JSON.stringify([a, b, c])}`); if (!ok) process.exit(1);
}

// (o) DeepSeek を呼ぶ台本の申込の線
{
  const { deepseekWithoutCutoff } = require("../hazard-audit-core") as typeof import("../hazard-audit-core");
  const bad = 'const r = await sharedPropertyImageRead(url, {});';
  const good = 'const c = await loadDeepseekCutoff(sb, conv); if (c !== null) await sharedPropertyImageRead(url, {});';
  const comment = '// sharedPropertyImageRead( は注記だけ';
  const ok = deepseekWithoutCutoff(bad) && !deepseekWithoutCutoff(good) && !deepseekWithoutCutoff(comment) && !deepseekWithoutCutoff("const x = 1;");
  console.log(ok ? "hazard-audit-core (o): pass" : "hazard-audit-core (o): FAIL"); if (!ok) process.exit(1);
}

// (p) 試験の会話の一覧と DB の決まり
{
  const { examConvMismatch } = require("../hazard-audit-core") as typeof import("../hazard-audit-core");
  const a = examConvMismatch(["a", "b"], ["a", "b"]);
  const b = examConvMismatch(["a", "b", "c"], ["a", "x"]);
  const ok = !a.missingInDb.length && !a.extraInDb.length && b.missingInDb.join() === "b,c" && b.extraInDb.join() === "x";
  console.log(ok ? "hazard-audit-core (p): pass" : "hazard-audit-core (p): FAIL"); if (!ok) process.exit(1);
}
// (q) 2026-11-05 作業員4: 係の cmd の依頼で空白のあるパスが割られる形
{

  const bad = 'scripts/conductor-intake-replay.ts --qfile="C:/Users/竹内 悠馬/sumora-ai-ui/.claude/exam-cache/x.json" --label=ci-v1L';
  const ok1 = 'scripts/conductor-intake-replay.ts --qfile=../../exam-cache/x.json --label=ci-v1L';
  const ok2 = 'scripts/x.ts "C:/Users/竹内 悠馬/a.json" --a=1';
  const ok = cmdSplitHazards([bad]).length === 1 && cmdSplitHazards([ok1, ok2]).length === 0;
  console.log(ok ? "hazard-audit-core (q): pass" : "hazard-audit-core (q): FAIL"); if (!ok) process.exit(1);
}
// (r) 2026-11-10 作業員8（D4）: 弱い所の上位の持ち主
{

  const now = Date.parse("2026-11-11T00:00:00Z"), day = 86_400_000, iso = (d: number) => new Date(now - d * day).toISOString();
  const rows = [
    { key: "a", status: "in_progress", occurrences: 318, last_seen: iso(1), updated_at: iso(7) },   // 11/04 から動かない＝持ち主なし
    { key: "b", status: "in_progress", occurrences: 100, last_seen: iso(1), updated_at: iso(1) },   // 持ち主あり
    { key: "c", status: "open", occurrences: 50, last_seen: iso(0), updated_at: iso(0) },           // open＝持ち主なし
    { key: "d", status: "open", occurrences: 400, last_seen: iso(60), updated_at: iso(60) },        // 古い＝点が低い
    { key: "e", status: "fixed", occurrences: 999, last_seen: iso(0), updated_at: iso(0) },         // 直した行は見ない
    { key: "f", status: "open", occurrences: 1, last_seen: iso(0) }, { key: "g", status: "open", occurrences: 2, last_seen: iso(0) },
  ];
  const r = unownedTopWeaknesses(rows, now);
  const ok = r.top.length === 5 && r.top[0].key === "a" && !r.top.some((w) => w.key === "e") && r.unowned.map((w) => w.key).join() === "a,c,g,d,f".split(",").filter((k) => r.top.some((w) => w.key === k)).join() && !r.unowned.some((w) => w.key === "b");
  console.log(ok ? "hazard-audit-core (r): pass" : "hazard-audit-core (r): FAIL " + JSON.stringify(r.top.map((w) => [w.key, w.score.toFixed(1), w.owned]))); if (!ok) process.exit(1);
}
// (d)(m)(p) 12/24 W1: exec_sql は RETURNS void で行が返らない（data はいつも null）→ 配列でない時は「不明」（緑や × を出さない）
{
  const ok1 = execSqlRows(null) === null && execSqlRows(undefined) === null && execSqlRows({}) === null && execSqlRows("") === null;
  const ok2 = JSON.stringify(execSqlRows([])) === "[]" && execSqlRows<{ id: string }>([{ id: "a" }])?.[0]?.id === "a" && EXEC_SQL_VOID_NOTE.includes("void");
  const src = readFileSync(join(__dirname, "..", "..", "hazard-audit.ts"), "utf8");
  const uses = (src.match(/execSqlRows</g) ?? []).length;
  const ok3 = uses === 3 && !/Array\.isArray\(data\)/.test(src) && /if \(error \|\| !rows\) checks\.push\(\{ key: "d", ok: null/.test(src) && /if \(error \|\| !rows\) checks\.push\(\{ key: "p", ok: null/.test(src) && /const row = rows\?\.\[0\] \?\? null;/.test(src);
  const ok = ok1 && ok2 && ok3;
  console.log(ok ? "hazard-audit-core (d)(m)(p) exec_sql: pass" : `hazard-audit-core (d)(m)(p) exec_sql: FAIL ${JSON.stringify({ ok1, ok2, ok3, uses })}`); if (!ok) process.exit(1);
}
