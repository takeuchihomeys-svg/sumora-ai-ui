// npx tsx scripts/lib/__tests__/shadow-morning.test.ts
// 2026-12-06 作業員L 2代目（統括役の決め）: 朝の段上げの1枚の「影の比べ」の行＝A の shadowVerdictOf と shadowMorningLine と同じ文（cron の lines と同じ）
import assert from "node:assert/strict";
import { shadowMorningSection, SHADOW_MORNING_EMPTY } from "../shadow-morning";
import { shadowVerdictOf, shadowMorningLine } from "../../../app/lib/brain-shadow";

const now = Date.parse("2026-12-07T00:00:00Z");
const at = (h: number) => new Date(now - h * 3_600_000).toISOString();
const row = (sw: string, outcome: string | null, h = 5, provider: string | null = "deepseek", differs = true) => ({ switch_name: sw, differs, outcome, created_at: at(h), provider });

// 行が無い・7日より古い行だけ → 記録なし
assert.deepEqual(shadowMorningSection([], new Map(), now), [SHADOW_MORNING_EMPTY]);
assert.deepEqual(shadowMorningSection([row("A_SW", "closer", 24 * 8)], new Map(), now), [SHADOW_MORNING_EMPTY], "7日より古い行は数えない");

// 段上げの候補（DeepSeek）→ Claude の確かめ待ち／積んだ／通過／外れ
const promote = [row("A_SW", "closer"), row("A_SW", "closer", 6), row("A_SW", "closer", 7)];
const l0 = shadowMorningSection(promote, new Map(), now);
assert.equal(l0.length, 1);
assert.ok(l0[0].includes("A_SW") && l0[0].includes("Claude の確かめ待ち"), l0[0]);
assert.ok(shadowMorningSection(promote, new Map([["A_SW", "pending"]]), now)[0].includes("積んだ"));
assert.ok(shadowMorningSection(promote, new Map([["A_SW", "pass"]]), now)[0].includes("通過"));
assert.ok(shadowMorningSection(promote, new Map([["A_SW", "fail"]]), now)[0].includes("外れ"));

// cron の lines と同じ文（直し×provider ごとに1行・並びも同じ）
const mixed = [...promote, row("B_SW", "farther"), row("B_SW", "farther", 8), row("A_SW", "same", 9, "claude")];
const checks = new Map<string, string | null>([["A_SW", null]]);
assert.deepEqual(shadowMorningSection(mixed, checks, now), shadowVerdictOf(mixed, now).map((v) => shadowMorningLine(v, checks.get(v.switch_name) ?? null)));
assert.equal(shadowMorningSection(mixed, checks, now).length, 3, "A_SW×deepseek・A_SW×claude・B_SW×deepseek");
assert.ok(shadowMorningSection(mixed, checks, now).some((l) => l.includes("B_SW") && l.includes("止める候補")));

console.log("shadow-morning ok 9");
