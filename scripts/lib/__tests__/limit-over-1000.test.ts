// npx tsx scripts/lib/__tests__/limit-over-1000.test.ts
import assert from "node:assert/strict";
import { limitOverSites, limitOverMorningLine } from "../limit-over-1000";
const t = [
  'const a = await sb.from("x").select("a").limit(5000);',
  'const b = await sb.from("y").select("b").limit(1000);',
  'const c = await readRowsUpTo((a, b, p) => { const q = sb.from("z").select("c");',
  '  return q.range(a, b); }, 5000);',
  'const d = await sb.from("w").select("d").limit(40_000);',
].join("\n");
assert.deepEqual(limitOverSites("f.ts", t).map((s) => [s.line, s.limit]), [[1, 5000], [5, 40000]], "1000 ちょうど・包みのある読みは数えない");
assert.equal(limitOverMorningLine({ day: "2026-11-29", app: 58, scripts: 40 }, { app: 60, scripts: 40 }), "- 1,000行の上限で切れうる読み（2026-11-29）: app 58（-2）・scripts 40（前の日と同じ）（limit が 1,000 を超え、全部読む包みが無い所）");
assert.equal(limitOverMorningLine({ day: "d", app: null, scripts: null }, null), null);
console.log("limit-over-1000 ok 3");
