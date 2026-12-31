// scripts/lib/__tests__/ledger-next-merge.test.ts — 台帳の next_step を自動で書く所が、頭の【線】と人の行を消さずに結びの塊だけ替える純関数の試験（台帳 #1874）
//   見る物: 形（線と人の行は上に残る・始まりから下だけ替わる・始まりが無い時は1字も消さず下に足す）・冪等（2回当てても同じ字・日をまたいで回しても行が増えない）・
//   悪い入力（塊の頭が始まりでない・塊に線の行・線の行を始まりと見ない）・updated_at は todo の行だけ
import assert from "node:assert/strict";
import { AUTO_TOUCH_STAGES, MERGE_LINE_MARK, autoTouch, mergeAutoBlock, type BlockStart } from "../ledger-next-merge";
import { LINE_MARK, lineTextOf } from "../close-line";

let ok = 0;
const t = (name: string, fn: () => void) => { fn(); ok++; void name; };

// 結びの塊の形（弱い所の結びと同じ形の作り物）: 始まりの行＋・の行＋古い物の行
const isStart: BlockStart = (l) => /^今（\d\d\/\d\d \d\d:\d\d の数え・x）/.test(l);
const blk = (stamp: string, n: number) => [`今（${stamp} の数え・x）: 上位 ${n}件`, ...Array.from({ length: n }, (_, i) => `・k${i}（${i + 1}回）`), "古い物 3件"].join("\n");
const OLD = blk("12/30 07:03", 3);
const NEW = blk("12/31 07:03", 2);
const SEN = "【線】毎朝の x が 0 の朝が2朝続く";

t("始まりの行が無い・空の prev は塊だけ（null・undefined・空の字）", () => {
  for (const p of [null, undefined, ""]) assert.equal(mergeAutoBlock(p, NEW, isStart), NEW);
});
t("塊だけの prev は新しい塊に替わる（前の塊の行は1本も残らない）", () => {
  assert.equal(mergeAutoBlock(OLD, NEW, isStart), NEW);
});
t("頭の【線】と人の行は上に残り、始まりから下だけ替わる（線は頭のまま・close-line が同じ線を読む）", () => {
  const prev = `${SEN}\n[12/31 15:10 作業員W2] 書面: ①形 ②前提\n[12/31 15:20 作業員W2] 理解の書面\n${OLD}`;
  const got = mergeAutoBlock(prev, NEW, isStart);
  assert.equal(got, `${SEN}\n[12/31 15:10 作業員W2] 書面: ①形 ②前提\n[12/31 15:20 作業員W2] 理解の書面\n${NEW}`);
  assert.equal(got.split("\n")[0], SEN);
  assert.equal(lineTextOf(got), lineTextOf(prev));
  assert.ok(!got.includes("12/30 07:03"), "前の塊は残らない");
});
t("始まりの行が prev に無い時（人が消した・前の形）は prev を1字も消さず下に足す（改行で終わる prev は改行を足さない）", () => {
  const prev = `${SEN}\n人の行 1\n人の行 2`;
  const got = mergeAutoBlock(prev, NEW, isStart);
  assert.ok(got.startsWith(prev), "prev がそのまま頭に");
  assert.equal(got, `${prev}\n${NEW}`);
  assert.equal(mergeAutoBlock(`${prev}\n`, NEW, isStart), `${prev}\n${NEW}`);
  assert.equal(mergeAutoBlock("\n", NEW, isStart), `\n${NEW}`);
});
t("替える所（始まりから下）に【線】の行があれば消さずに新しい塊の上へ移す・人の行（線でない）は塊と一緒に替わる（限り）", () => {
  const prev = `人の行\n${OLD}\n${SEN}\n塊の下に足された人の行`;
  const got = mergeAutoBlock(prev, NEW, isStart);
  assert.equal(got, `人の行\n${SEN}\n${NEW}`);
  assert.equal(lineTextOf(got), SEN.slice(LINE_MARK.length).trim());
});
t("【線】の行は始まりに数えない（始まりの見分けが線の行に当たっても）", () => {
  const loose: BlockStart = (l) => l.includes("今（");
  const sen = "【線】今（12/31 の数え）の x が 0";
  assert.equal(mergeAutoBlock(`${sen}\n${OLD}`, NEW, loose), `${sen}\n${NEW}`);
  assert.equal(mergeAutoBlock(`${sen}\n人の行\n${OLD}`, NEW, loose), `${sen}\n人の行\n${NEW}`, "線と塊の間の人の行も残る");
});
t("冪等: 2回当てても同じ字（どの prev でも）・次の日の塊で回しても直接当てた時と同じ字", () => {
  const prevs = [null, "", OLD, NEW, `${SEN}\n${OLD}`, `${SEN}\n人\n${OLD}`, `${SEN}\n人`, `人\n`, "\n", `人\n${OLD}\n${SEN}\n下の人`, `${SEN}\n${OLD}\n${OLD}`];
  const NEXT = blk("01/01 07:03", 4);
  for (const p of prevs) {
    const once = mergeAutoBlock(p, NEW, isStart);
    assert.equal(mergeAutoBlock(once, NEW, isStart), once, `2回: ${String(p).slice(0, 20)}`);
    assert.equal(mergeAutoBlock(once, NEXT, isStart), mergeAutoBlock(p, NEXT, isStart), `次の日: ${String(p).slice(0, 20)}`);
  }
});
t("30回（30日）回しても行の数は増えない（人の行・線は1本ずつのまま）", () => {
  let s = `${SEN}\n人の行\n${OLD}`;
  for (let d = 1; d <= 30; d++) s = mergeAutoBlock(s, blk(`01/${String(d).padStart(2, "0")} 07:03`, 2), isStart);
  assert.equal(s.split("\n").length, 2 + blk("01/30 07:03", 2).split("\n").length);
  assert.equal(s.split("\n").filter((l) => l.startsWith(LINE_MARK)).length, 1);
  assert.equal(s.split("\n").filter((l) => l === "人の行").length, 1);
});
t("悪い入力: 塊の頭の行が始まりでない・塊に【線】の行がある時は投げる（毎回下に足して増え続けない・線を塊に入れない）", () => {
  assert.throws(() => mergeAutoBlock(OLD, "前書き\n" + NEW, isStart), /始まりの印に当たらない/);
  assert.throws(() => mergeAutoBlock(OLD, "", isStart), /始まりの印に当たらない/);
  assert.throws(() => mergeAutoBlock(OLD, `${NEW}\n${SEN}`, isStart), /【線】の行がある/);
  assert.throws(() => mergeAutoBlock(OLD, SEN, () => true), /始まりの印に当たらない/);
});
t("updated_at を進めるのは todo の行だけ（作り中・試験中・止まり・作ったまま off・答え待ち・段の読めない行は進めない）", () => {
  const iso = "2026-12-31T06:00:00.000Z";
  assert.deepEqual(autoTouch("todo", iso), { updated_at: iso });
  for (const s of ["building", "testing", "blocked", "built_off", "waiting_owner", "passed", "on", "done", "dropped", "", null, undefined, "TODO"]) assert.deepEqual(autoTouch(s, iso), {}, String(s));
  assert.deepEqual([...AUTO_TOUCH_STAGES], ["todo"]);
});
t("線の印の字は close-line の LINE_MARK と同じ", () => {
  assert.equal(MERGE_LINE_MARK, LINE_MARK);
});

console.log(`ledger-next-merge（結びの塊だけ替える）: ok ${ok}`);
