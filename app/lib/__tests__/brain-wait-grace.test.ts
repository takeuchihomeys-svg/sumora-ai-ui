// app/lib/__tests__/brain-wait-grace.test.ts — 画面で押した生成の前のブレインの猶予（BRAIN_BEFORE_GENERATE_GRACE・effba46a 22003）
import assert from "node:assert/strict";
import { raceBrainWithGrace, brainBeforeGenerateGraceOn } from "../brain-wait-grace";

let pass = 0, fail = 0;
const tests: Array<[string, () => Promise<void> | void]> = [];
const t = (name: string, fn: () => Promise<void> | void) => tests.push([name, fn]);
const after = <T>(ms: number, v: T, reject = false) => new Promise<T>((res, rej) => setTimeout(() => (reject ? rej(new Error("x")) : res(v)), ms));

t("既定 off", () => { assert.equal(brainBeforeGenerateGraceOn({}), false); assert.equal(brainBeforeGenerateGraceOn({ BRAIN_BEFORE_GENERATE_GRACE: "on" }), true); });
t("間に合えば first", async () => { assert.deepEqual(await raceBrainWithGrace(after(10, true), 100, 100), { ran: true, phase: "first" }); });
t("猶予なし（off）は今まで通り打ち切り", async () => { assert.deepEqual(await raceBrainWithGrace(after(150, true), 50, 0), { ran: false, phase: "timeout" }); });
t("22003 の型: 打ち切りの約1秒後に出る答えを猶予で拾う", async () => { assert.deepEqual(await raceBrainWithGrace(after(80, true), 50, 100), { ran: true, phase: "grace" }); });
t("猶予を過ぎたら打ち切り", async () => { assert.deepEqual(await raceBrainWithGrace(after(300, true), 50, 50), { ran: false, phase: "timeout" }); });
t("ブレインが失敗したら ran:false", async () => { assert.deepEqual(await raceBrainWithGrace(after(10, true, true), 100, 100), { ran: false, phase: "first" }); });

(async () => {
  for (const [name, fn] of tests) { try { await fn(); pass++; console.log("  OK  " + name); } catch (e) { fail++; console.log("  NG  " + name + "\n      " + (e as Error).message); } }
  console.log(`\n${pass} pass / ${fail} fail`);
  if (fail) process.exit(1);
})();
