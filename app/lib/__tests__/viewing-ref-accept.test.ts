// 2026-12-21 W1 型D（AI は【内覧調整】・人は【待ち合わせ場所】）: こちらの枠を指して受けた返事を日にちの返事に読む（VIEWING_REF_ACCEPT・既定 off）
// 本文は実物（36bb96d9 12/02・12/17）。お客様の名前は YUMA に置き換えた
// 実行: npx tsx app/lib/__tests__/viewing-ref-accept.test.ts
import { classifyCustomerDateReply, resolveViewingFlow, viewingFlowNextAix, type FlowMsg } from "../viewing-flow";

let passed = 0, failed = 0;
function it(name: string, fn: () => void) {
  try { fn(); passed++; console.log(`  ✓ ${name}`); }
  catch (e) { failed++; console.log(`  ✗ ${name}\n      ${e instanceof Error ? e.message : String(e)}`); }
}
const eq = <T,>(a: T, b: T) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`expected ${JSON.stringify(b)} but got ${JSON.stringify(a)}`); };
const at = (md: string, hm: string) => { const [m, d] = md.split("/").map(Number); const [h, mi] = hm.split(":").map(Number); return new Date(Date.UTC(2026, m - 1, d, h - 9, mi)).toISOString(); };
const c = (md: string, hm: string, text: string): FlowMsg => ({ sender: "customer", text, createdAt: at(md, hm) });
const s = (md: string, hm: string, text: string): FlowMsg => ({ sender: "staff", text, createdAt: at(md, hm) });
const withEnv = (v: string | undefined, fn: () => void) => { const old = process.env.VIEWING_REF_ACCEPT; if (v === undefined) delete process.env.VIEWING_REF_ACCEPT; else process.env.VIEWING_REF_ACCEPT = v; try { fn(); } finally { if (old === undefined) delete process.env.VIEWING_REF_ACCEPT; else process.env.VIEWING_REF_ACCEPT = old; } };

const ONE = { atMs: Date.parse(at("12/2", "18:17")), offeredDays: ["12/5"], offeredStart: { "12/5": "13:00" }, knownDay: null, inFlow: true };
const TWO = { ...ONE, offeredDays: ["12/3", "12/4"], offeredStart: { "12/3": "13:00", "12/4": "15:00" } };

it("off（既定）: 旧のまま none", () => withEnv(undefined, () => eq(classifyCustomerDateReply("その時間帯でお願いいたします(おねがいいたします)", ONE).kind, "none")));
it("on: 候補の日が1つ→その日を選んだ", () => withEnv("on", () => eq(classifyCustomerDateReply("その時間帯でお願いいたします(おねがいいたします)", ONE), { kind: "day_pick", day: "12/5", time: "13:00" })));
it("on: その日でお願いします！", () => withEnv("on", () => eq(classifyCustomerDateReply("その日でお願いします！", ONE).kind, "day_pick")));
it("on: その時間でお願いします", () => withEnv("on", () => eq(classifyCustomerDateReply("その時間でお願いします", ONE).kind, "day_pick")));
it("on: 候補が2つで日を言わない→読まない", () => withEnv("on", () => eq(classifyCustomerDateReply("その時間帯でお願いいたします", TWO).kind, "none")));
it("on: 問い・打ち消しは読まない", () => withEnv("on", () => {
  eq(classifyCustomerDateReply("その時間帯でお願いできますか？", ONE).kind, "none");
  eq(classifyCustomerDateReply("その日は難しいです", ONE).kind === "day_pick", false);
}));
it("on: 候補のやり取りの外（inFlow なし）は読まない", () => withEnv("on", () => eq(classifyCustomerDateReply("その日でお願いします", { ...ONE, inFlow: false }).kind, "none")));

// 流れ全体（12/02 の実物）: 1つの日の枠を出した後の「その時間帯で」→ 日にち決定 → 次の一手は【待ち合わせ場所】
const FLOW: FlowMsg[] = [
  c("12/1", "18:40", "送ってくださった物件の内見をお願いいたします(おねがいいたします)"),
  s("12/2", "10:36", "YUMAさんお世話になっております！！\nかしこまりました😊！！\nお部屋ご案内させて頂きます！！\n直近ですと\n12/3(木) 13:00〜16:00\n12/4(金) 15:00〜18:00\nにてご案内可能です！！\nYUMAさんご都合よろしいお日にち御座いますでしょうか😌！！"),
  c("12/2", "12:24", "土曜日は難しいでしょうか？"),
  s("12/2", "12:43", "かしこまりました😊！！\n12/5(土) 13:00〜16:00にてご案内可能です！！\nYUMAさんご都合よろしいお時間御座いますでしょうか😌！！"),
  c("12/2", "18:17", "その時間帯でお願いいたします(おねがいいたします)"),
];
const flow = () => resolveViewingFlow({ messages: FLOW, inviteAts: [at("12/2", "10:36"), at("12/2", "12:43")], nowMs: Date.parse(at("12/2", "18:18")) });
it("流れ off: 候補を出したまま・次は内覧調整", () => withEnv(undefined, () => { const f = flow(); eq(f.stage, "proposing"); }));
it("流れ on: 日にち決定・次は待ち合わせ場所", () => withEnv("on", () => { const f = flow(); eq(f.stage, "date_agreed"); eq(viewingFlowNextAix(f), "meeting_place"); }));

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
