// 2026-12-09 竹内さんの決め（TWO_STAGE_EQUIP_DEFER_BRINGIN_ONLY・既定 off）: 設備の問いの後回しは初めての持ち込みの番だけ。
//   送った・確かめた部屋の設備を聞かれた番は q034（58ae93f3 09/21）の竹内さんの1通と同じ並び（先に設備の答えと交渉の約束→ピックアップの約束）。
// 実行: npx tsx app/lib/__tests__/two-stage-equip-defer.test.ts
import { resolveTwoStage, equipAnswerFirst, planPromiseSequence } from "../two-stage";

let passed = 0, failed = 0;
function it(name: string, fn: () => void) {
  try { fn(); passed++; console.log(`  ✓ ${name}`); }
  catch (e) { failed++; console.log(`  ✗ ${name}\n      ${e instanceof Error ? e.message : String(e)}`); }
}
function eq<T>(a: T, b: T, label = "") { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${label} expected ${JSON.stringify(b)} but got ${JSON.stringify(a)}`); }
function has(s: string, sub: string) { if (!s.includes(sub)) throw new Error(`expected ${JSON.stringify(s.slice(0, 400))} to contain ${JSON.stringify(sub)}`); }
function hasNot(s: string, sub: string) { if (s.includes(sub)) throw new Error(`expected not to contain ${JSON.stringify(sub)}: ${JSON.stringify(s.slice(0, 400))}`); }

// q034 の実物のお客様の文（会話 58ae93f3・2026-09-21T23:28:04Z）
const Q034 = "5帖の部屋にエアコンないのが気になって、\nこの部屋みたいに、２つの部屋ができるだけくっついていなくて、北は中崎町〜南は恵比須町くらいまでで10万円くらいの1LDKあったりしますか？？\nエアコンつけられない部屋はみなさん物置にされてるんですかね？";
const base = { finalAix: "property_send", decisionSource: "llm", pickupReady: false, postApply: false, customerText: Q034, ackOnly: false } as const;
const withEnv = <T>(v: string | undefined, fn: () => T): T => {
  const prev = process.env.TWO_STAGE_EQUIP_DEFER_BRINGIN_ONLY;
  if (v === undefined) delete process.env.TWO_STAGE_EQUIP_DEFER_BRINGIN_ONLY; else process.env.TWO_STAGE_EQUIP_DEFER_BRINGIN_ONLY = v;
  try { return fn(); } finally { if (prev === undefined) delete process.env.TWO_STAGE_EQUIP_DEFER_BRINGIN_ONLY; else process.env.TWO_STAGE_EQUIP_DEFER_BRINGIN_ONLY = prev; }
};

it("純関数: 持ち込みなし・送った部屋あり・設備・ピックアップ → 先に答える", () => {
  eq(equipAnswerFirst({ on: true, brought: false, roomsInPlay: true, hasEquipment: true, kind: "pickup" }), true);
  eq(equipAnswerFirst({ on: false, brought: false, roomsInPlay: true, hasEquipment: true, kind: "pickup" }), false);
  eq(equipAnswerFirst({ on: true, brought: true, roomsInPlay: true, hasEquipment: true, kind: "pickup" }), false, "初めての持ち込みは後回しのまま");
  eq(equipAnswerFirst({ on: true, brought: false, roomsInPlay: false, hasEquipment: true, kind: "pickup" }), false, "送った部屋が無い");
  eq(equipAnswerFirst({ on: true, brought: false, roomsInPlay: true, hasEquipment: true, kind: "check" }), false, "確認の約束は今まで通り");
});

it("q034 off（既定）: 今まで通り（off と on の roomsInPlay なしは同じ答え）", () => {
  const off = withEnv(undefined, () => resolveTwoStage({ ...base, roomsInPlay: true }));
  const onNoRooms = withEnv("on", () => resolveTwoStage({ ...base, roomsInPlay: false }));
  eq(JSON.stringify(off), JSON.stringify(onNoRooms));
  if (off) hasNot(off.direction, "この順で書く");
});

it("q034 on: 設備の答えと交渉の約束が先・ピックアップが次・設備を後回しにしない", () => {
  const v = withEnv("on", () => resolveTwoStage({ ...base, roomsInPlay: true }))!;
  eq(v.kind, "pickup");
  has(v.direction, "【この順で書く");
  has(v.direction, "管理会社に確認・交渉");
  has(v.direction, "ピックアップの約束");
  hasNot(v.direction, "聞かれた条件・設備");
  eq((v.laterPromises ?? []).includes("confirm"), false);
  has(v.keyTopic, "先に聞かれた設備への答え");
});

it("初めての持ち込みの番（物件の画像＋設備の問い）は on でも後回しのまま", () => {
  const v = withEnv("on", () => resolveTwoStage({ ...base, finalAix: "property_check_result", customerText: "こちらの物件エアコン付いてますか？良い物件ありますか？", brought: { ask: "vacancy", count: 1 }, roomsInPlay: true }));
  if (v) hasNot(v.direction, "【この順で書く");
});

it("planPromiseSequence を直接: on で first が立つ", () => {
  const v = withEnv("on", () => resolveTwoStage({ ...base, roomsInPlay: true }))!;
  const p = withEnv("on", () => planPromiseSequence({ ...v, direction: "x" }, { ...base, roomsInPlay: true }));
  eq(p?.first?.kind, "equip_answer");
});

// 2027-01-02 作業員W2（#2253 の5歩目・#1336）: 送った・確かめた部屋の設備の問いの番の試験の印（on を除いた条件・答えは変えない）
it("印 equip_answer_first: off でも同じ番に立ち、off の答えは入れ物を渡しても同じ", () => {
  const m: Record<string, number> = {};
  const withMarks = withEnv(undefined, () => resolveTwoStage({ ...base, roomsInPlay: true, marks: m }));
  const plain = withEnv(undefined, () => resolveTwoStage({ ...base, roomsInPlay: true }));
  eq(m.equip_answer_first, 1);
  eq(JSON.stringify(withMarks), JSON.stringify(plain));
  const mOn: Record<string, number> = {};
  withEnv("on", () => resolveTwoStage({ ...base, roomsInPlay: true, marks: mOn }));
  eq(mOn.equip_answer_first, 1, "on");
  const mNo: Record<string, number> = {};
  withEnv(undefined, () => resolveTwoStage({ ...base, roomsInPlay: false, marks: mNo }));
  eq(mNo.equip_answer_first, undefined, "送った部屋が無い番には立たない");
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
