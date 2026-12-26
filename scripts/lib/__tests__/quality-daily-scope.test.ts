// scripts/lib/__tests__/quality-daily-scope.test.ts — quality_daily の scope の名簿が DB の CHECK と同じか・書く前の照らし（2026-12-26 作業員W1・#1832 ①）
// 実行: npx tsx scripts/lib/__tests__/quality-daily-scope.test.ts（リポジトリの根から）・値は全部作り物
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { QUALITY_DAILY_SCOPES, isQualityDailyScope, qualityDailyRowProblems } from "../quality-daily-scope";

let n = 0;
const ok = (c: boolean, m: string) => { assert.ok(c, m); n++; };
const ROOT = join(__dirname, "../../..");

// ① 名簿と DB の CHECK（migrate-schema の quality_daily_scope_chk）が同じ（片方だけ変えたら止める）
{
  const src = readFileSync(join(ROOT, "app/api/migrate-schema/route.ts"), "utf8");
  const m = src.match(/quality_daily_scope_chk CHECK \(scope IN \(([^)]*)\)\)/);
  ok(!!m, "migrate-schema に quality_daily_scope_chk の CHECK がある");
  const inDb = (m ? m[1] : "").split(",").map((s) => s.trim().replace(/^'|'$/g, "")).filter(Boolean);
  ok(inDb.length === QUALITY_DAILY_SCOPES.length && inDb.every((s, i) => s === QUALITY_DAILY_SCOPES[i]), `名簿 ${QUALITY_DAILY_SCOPES.join("・")} と CHECK ${inDb.join("・")} が同じ並び`);
}

// ② 通す値・通さない値
{
  for (const s of QUALITY_DAILY_SCOPES) ok(isQualityDailyScope(s), `${s} は通す`);
  for (const bad of ["NEAR_OPINION_WAIT=on", "ALL", " all", "", "staff", null, undefined, 1]) ok(!isQualityDailyScope(bad), `${String(bad)} は通さない`);
}

// ③ 書く前の照らし: CHECK の外の scope・同じ (day, metric, scope) の重なり（1回の upsert で同じ行を2度触ると全部が落ちる）
{
  const good = [
    { day: "2026-12-26", metric: "m:a", scope: "all" },
    { day: "2026-12-26", metric: "m:b", scope: "all" },
    { day: "2026-12-25", metric: "m:a", scope: "all" },
    { day: "2026-12-26", metric: "m:a", scope: "takeuchi" },
  ];
  const p0 = qualityDailyRowProblems(good);
  ok(p0.badScope.length === 0 && p0.dupKeys.length === 0, "日・名・scope のどれかが違えば重なりではない");
  const p1 = qualityDailyRowProblems([...good, { day: "2026-12-26", metric: "m:c", scope: "NEAR_OPINION_WAIT=on" }]);
  ok(p1.badScope.length === 1 && p1.badScope[0] === "m:c|NEAR_OPINION_WAIT=on", "12/26 22:28 の落ち方（scope に組の名）を見つける");
  const p2 = qualityDailyRowProblems([...good, { day: "2026-12-26", metric: "m:a", scope: "all" }]);
  ok(p2.dupKeys.length === 1 && p2.dupKeys[0] === "2026-12-26|m:a|all" && p2.badScope.length === 0, "同じ鍵の2度目を見つける");
  const p3 = qualityDailyRowProblems([{ day: "2026-12-26", metric: "m:x" }, null as unknown as { day: string }]);
  ok(p3.badScope.length === 2, "scope の無い行・壊れた行は CHECK の外に数える（書かない）");
  ok(qualityDailyRowProblems([]).badScope.length === 0, "空なら問題なし");
}

console.log(`quality-daily-scope: ${n} ok`);
