// npx tsx scripts/lib/__tests__/exam-part-reach-labels.test.ts — 本物の外れの表の晩の組を選ぶ（#1786・2026-12-26 作業員W1・純関数）
import assert from "node:assert/strict";
import { realmissLabelsOf, type ResultFile } from "../exam-part-reach";

const f = (name: string, mtimeMs: number): ResultFile => ({ name, mtimeMs });
const files: ResultFile[] = [
  f("rt-main-1224-a.jsonl", 10), f("rt-main-1224-g.jsonl", 11), f("rt-on-1224r-a.jsonl", 30), f("rt-main-1224r-a.jsonl", 29),
  f("rt-main-1225-m.jsonl", 40), f("rt-main-1225-a.jsonl", 41), f("rt-main-1225-g.jsonl", 42),
  f("rt-on-1225-m.jsonl", 50), f("rt-on-1225-g.jsonl", 51),
  f("rt-main-1225-m.cost.json", 60), f("fair-1226-b-claude.jsonl", 70), f("rt-on-0101-a.jsonl", 5),
];
const r = realmissLabelsOf(files);
assert.deepEqual(r, { night: "1225", on: ["rt-on-1225-g", "rt-on-1225-m"], off: ["rt-main-1225-g", "rt-main-1225-m"] }, "両方にある部分だけ・一番新しい晩（on の時刻）");
assert.deepEqual(realmissLabelsOf(files, "1224r"), { night: "1224r", on: ["rt-on-1224r-a"], off: ["rt-main-1224r-a"] }, "作り直しの晩の名指し");
assert.equal(realmissLabelsOf(files, "1224"), null, "on の組が無い晩は選ばない");
assert.equal(realmissLabelsOf(files, "0101"), null, "main の組が無い晩は選ばない");
assert.equal(realmissLabelsOf([...files.filter((x) => !x.name.includes("0101")), f("rt-on-0101-a.jsonl", 99), f("rt-main-0101-a.jsonl", 98)])?.night, "0101", "年をまたいでも時刻で新しい方");
assert.equal(realmissLabelsOf([]), null);
console.log("exam-part-reach-labels ok 6");
