// npx tsx scripts/lib/__tests__/exam-pick-switch.test.ts — スイッチから効く問題と守りを自動で出す（台帳 #683・2026-12-16 作業員W1）
import assert from "node:assert/strict";
import { pickForSwitch, pickCandidates, pickConductorArgs, compareWithHand } from "../exam-pick-switch";
import type { ExamDictionary } from "../exam-dictionary";
let n = 0; const ok = (c: boolean, m: string) => { assert.ok(c, m); n++; };
const P = (id: string, x: Partial<{ flaky: boolean; never: boolean }> = {}) => ({ id, type: "t", scene: "s", materials: {}, flake: { n: 3, same: 3, share: 1, flaky: !!x.flaky }, last: { pass: null, at: null }, unitUsd: 0.03, neverPassed: !!x.never });
const dict = { v: 1, builtAt: "2026-12-15T00:00:00Z",
  problems: Object.fromEntries(["a1", "a2", "a3", "a4", "a5", "a6", "s1", "s2", "t1"].map((id) => [id, P(id, { flaky: id === "a5", never: id === "a6" })])),
  switches: { SW: { sw: "SW", needs: [], testable: true, why: "", withMaterial: [], hit: ["a1", "a2", "a5", "a6"], none: [], marks: [], ranOn: 1, marked: ["a3", "a1"] } },
} as unknown as ExamDictionary;
const spec = [
  { id: "a1", tags: ["場面X"] }, { id: "a2", tags: [] }, { id: "a3", tags: [] }, { id: "a4", tags: ["SW"] }, { id: "a5", tags: [] }, { id: "a6", tags: [] },
  { id: "s1", tags: ["場面X"] }, { id: "s2", tags: ["場面X"] }, { id: "t1", tags: ["竹内さんの番"] }, { id: "gone", tags: ["場面X"] },
];
const off = new Map([["a1", { pass: 0, n: 3 }], ["a2", { pass: 3, n: 3 }], ["a3", { pass: 1, n: 4 }], ["a5", { pass: 0, n: 4 }], ["a6", { pass: 0, n: 6 }], ["s1", { pass: 2, n: 2 }], ["s2", { pass: 0, n: 1 }]]);

// 候補の出所: hit → marked → 札 → 同じ場面の札（同じ問題は先の出所）
const c = pickCandidates("SW", dict, spec);
assert.deepEqual(c.map((x) => `${x.id}:${x.source}`), ["a1:hit", "a2:hit", "a5:hit", "a6:hit", "a3:marked", "a4:tag", "s1:sibling", "s2:sibling", "gone:sibling"]); n++;
ok(!c.some((x) => x.id === "t1"), "人の札（竹内さんの番）では広げない");

const r = pickForSwitch({ sw: "SW", dict, spec, off, maxEff: 9, maxGuard: 9 });
ok(r.eff.map((x) => x.id).join(",") === "a1,a3,a4,s2,a5,a6", `効く: 揺れ・一度も合格していないは後ろ・出所の順・余地不明（a4）は off のある物の後: ${r.eff.map((x) => x.id)}`);
ok(r.guard.map((x) => x.id).join(",") === "a2,s1", "守り: off で過半数合格・出所の順");
ok(r.skip.some((x) => x.id === "gone" && /spec に無い/.test(x.why)) || r.skip.some((x) => x.id === "gone"), "spec に無い・写しが無い問題は外す");
// 一度も合格していない問題は守りにしない
const r2 = pickForSwitch({ sw: "SW", dict, spec, off: new Map([...off, ["a6", { pass: 4, n: 6 }]]), maxEff: 9, maxGuard: 9 });
ok(!r2.guard.some((x) => x.id === "a6") && r2.skip.some((x) => x.id === "a6" && /一度も合格/.test(x.why)), "一度も合格していない＝守りに使わない");
// 試験に使えない問題
const r3 = pickForSwitch({ sw: "SW", dict, spec, off, excluded: new Map([["a1", "申込の書類"]]) });
ok(r3.skip.some((x) => x.id === "a1" && /申込の書類/.test(x.why)) && !r3.eff.some((x) => x.id === "a1"), "関所で外した問題は使わない");
// 上限
ok(r3.eff.length <= 3 && r3.guard.length <= 2, "既定は効く3・守り2");
// 知らせ
ok(pickForSwitch({ sw: "NONE", dict, spec, off }).note.some((s) => s.startsWith("候補0")), "覚えも札も無い＝候補0と言う");
ok(pickForSwitch({ sw: "SW", dict, spec, off: new Map() }).note.some((s) => s.startsWith("守り0")), "off の答えが無い＝守り0と言う");
// 係の雛形・手との比べ
ok(pickConductorArgs(pickForSwitch({ sw: "SW", dict, spec, off, maxEff: 1, maxGuard: 1 })) === "--switch=SW --env=SW=on --only=a1,a2 --eff=a1", "雛形");
const cmp = compareWithHand(pickForSwitch({ sw: "SW", dict, spec, off, maxEff: 1, maxGuard: 1 }), { eff: ["a1", "x"], guard: ["s1"] });
ok(JSON.stringify(cmp) === JSON.stringify([{ id: "a1", auto: "効く", hand: "効く" }, { id: "a2", auto: "守り", hand: "-" }, { id: "x", auto: "-", hand: "効く" }, { id: "s1", auto: "-", hand: "守り" }]), JSON.stringify(cmp));
console.log(`exam-pick-switch: ${n} pass / 0 fail`);
