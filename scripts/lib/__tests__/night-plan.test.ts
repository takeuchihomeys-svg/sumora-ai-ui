// npx tsx scripts/lib/__tests__/night-plan.test.ts — その晩の積み計画を係が自分で積む口（2026-12-01 作業員L・純関数）
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { nightDayOf, nightPlanPick, nightPlanAddArgs, nightPlanFileOf } from "../night-plan";

const t = (s: string) => Date.parse(s);
assert.equal(nightDayOf(t("2026-12-02T21:59:00+09:00")), null, "22時より前は積まない");
assert.equal(nightDayOf(t("2026-12-02T22:00:00+09:00")), "2026-12-02");
assert.equal(nightDayOf(t("2026-12-03T03:00:00+09:00")), "2026-12-02", "夜中は前の日の晩");
assert.equal(nightDayOf(t("2026-12-03T08:00:00+09:00")), null, "8時からは積まない");
assert.equal(nightPlanFileOf("2026-12-02"), "night-plan-2026-12-02.json");

const plan = { day: "2026-12-02", items: [
  { label: "l-fso-1202", args: ["--switch=BRAIN_FRESH_STABLE_ORDER", "--only=q353,q113"], needsCommit: ["413412fe0"] },
  { label: "a-x-1202", args: ["--switch=X"], needsCommit: ["deadbeef"] },
  { label: "c-y-1202", args: ["--switch=Y"] },
  { label: "d-z-1202", args: ["--force"] },
  { label: "done-1202", args: [] },
] };
const r = nightPlanPick(plan, { day: "2026-12-02", done: new Set(["done-1202"]), queued: new Set(["c-y-1202"]), hasCommit: (c) => c === "413412fe0" });
assert.deepEqual(r.add.map((x) => x.label), ["l-fso-1202"]);
assert.deepEqual(r.skip.map((x) => x.label), ["a-x-1202", "c-y-1202", "d-z-1202"]);
assert.match(r.skip[0].why, /要るコミットが無い: deadbeef/);
assert.equal(nightPlanPick(plan, { day: "2026-12-03", done: new Set(), queued: new Set(), hasCommit: () => true }).add.length, 0, "日が違う計画は積まない");
assert.deepEqual(nightPlanAddArgs(plan.items[0]), ["--add", "--label=l-fso-1202", "--switch=BRAIN_FRESH_STABLE_ORDER", "--only=q353,q113"]);
// 配線: 係の流す役（試験の列）だけ・EXAM_NIGHT_PLAN=on の時だけ
const src = readFileSync(join(__dirname, "..", "..", "exam-conductor.ts"), "utf8");
assert.ok(src.includes(`if (!REMOTE_ONLY && (process.env.EXAM_NIGHT_PLAN ?? "").trim().toLowerCase() === "on") {`));
console.log("night-plan ok 11");
