// AIX の机の差し戻し promise の番だけ読み直しを1回（AIX_DESK_PROMISE_RECHECK・既定 off）の試験
// 実行: npx tsx app/lib/__tests__/aix-desk-promise-recheck.test.ts
// 守る事:
//   ① 回すのは机（from aix_desk）の差し戻し promise だけ。not_aix・違う札（aix）・事実と合わない（reread）・相談（aix_consult）・材料の取り寄せは回さない（印も付けない）
//   ② 1番につき1回: 読み直しの中・深い読み直しが回った番・BRAIN_RECHECK=on（輪が回す）・ブレイン以外の呼び出しでは回さない。off の時は印だけ（出た）
//   ③ 回した時は core を1回だけ・opts.recheck に机の promise を載せる（元の引数は変えない）。落ちたら1回目の判断のまま
//   ④ 印: desk_promise_recheck_due（出た・off でも）／desk_promise_recheck（回した）・digest.dpr（ran:reply＝効いた）
//   ⑤ 配線: brain-core の analyzeConversation の1行（深い読み直しの後）・段の名簿は off・AIX_DESK_COMMAND は段の名簿に入れない・試験の印の表・digest
// 値はすべて作り物（実在の会話ではない）
import { readFileSync } from "fs";
import { join } from "path";
import { deskPromiseRecheckPlan, deskPromiseRecheckDigest, withRecheckArgs, deskPromiseRecheck, aixDeskPromiseRecheckOn, finalAixOf } from "../aix-desk-promise-recheck";
import { STAGED_SWITCHES } from "../switch-stage";
import { toFreshDigest } from "../brain-layers";
import { SWITCH_TARGET_MARK } from "../../../scripts/lib/exam-snapshot-need";

let passed = 0, failed = 0; const failures: string[] = []; let current = "";
function describe(name: string, fn: () => void | Promise<void>) { current = name; return fn(); }
async function it(name: string, fn: () => void | Promise<void>) {
  try { await fn(); passed++; console.log(`  ✓ ${current} › ${name}`); }
  catch (e) { failed++; failures.push(`${current} › ${name}`); console.log(`  ✗ ${current} › ${name}\n      ${e instanceof Error ? e.message : String(e)}`); }
}
const eq = (a: unknown, b: unknown, m = "") => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m} expected ${JSON.stringify(b)} got ${JSON.stringify(a)}`); };

const PROMISE = { from: "aix_desk", kind: "promise", why: "まだ確認の結果が無い", firstAix: "物件確認した" };
/** 机が差し戻し promise を返した1回目の判断（AIX 物件確認した） */
const first = (o: Record<string, unknown> = {}): Record<string, unknown> => ({ action: "物件確認した", reply_mode: "aix", aix_recheck: { ...PROMISE }, ...o });
const ON = { on: true, source: "brain", inRecheck: false, brainRecheck: "shadow" as const };
const ENV_ON = { AIX_DESK_PROMISE_RECHECK: "on" };
type Args = [string, boolean, string | null, string | null, string?, Record<string, unknown>?];
const ARGS: Args = ["conv-0001", true, "proposing", null, "brain", { cacheWarm: false }];

async function main() {
  await describe("① 回す答えの形", async () => {
    await it("机の差し戻し promise は回す", () => { const p = deskPromiseRecheckPlan(first(), ON); eq(p.due && p.run, true); });
    await it("机の差し戻し not_aix は回さない（出た印も無し）", () => eq(deskPromiseRecheckPlan(first({ aix_recheck: { ...PROMISE, kind: "not_aix" } }), ON), { due: false }));
    await it("机の違う札（aix）は回さない", () => eq(deskPromiseRecheckPlan(first({ aix_recheck: { ...PROMISE, kind: "aix", key: "estimate_sheet" } }), ON), { due: false }));
    await it("机の事実と合わない（reread）は回さない", () => eq(deskPromiseRecheckPlan(first({ aix_recheck: { ...PROMISE, kind: "reread" } }), ON), { due: false }));
    await it("相談の promise は回さない", () => eq(deskPromiseRecheckPlan(first({ aix_recheck: { ...PROMISE, from: "aix_consult", firstAix: null } }), ON), { due: false }));
    await it("材料の取り寄せ（fetch）は回さない", () => eq(deskPromiseRecheckPlan(first({ aix_recheck: { from: "fetch", kind: "reread", why: "取れた" } }), ON), { due: false }));
    await it("理由の無い形の崩れた物は回さない", () => eq(deskPromiseRecheckPlan(first({ aix_recheck: { ...PROMISE, why: "  " } }), ON), { due: false }));
    await it("aix_recheck が無ければ回さない", () => eq(deskPromiseRecheckPlan({ action: "物件確認した" }, ON), { due: false }));
  });

  await describe("② 1番につき1回・off は印だけ", async () => {
    const skipOf = (m: Record<string, unknown>, o: Partial<typeof ON> | { brainRecheck: "on" | "off" | "shadow" }) => { const p = deskPromiseRecheckPlan(m, { ...ON, ...o }); return p.due && !p.run ? p.skip : p.due ? "run" : "none"; };
    await it("off は回さない（出た）", () => eq(skipOf(first(), { on: false }), "off"));
    await it("読み直しの中は回さない", () => eq(skipOf(first(), { inRecheck: true }), "in_recheck"));
    await it("ブレイン以外の呼び出し（戦略など）は回さない", () => eq(skipOf(first(), { source: "brain_strategy" }), "source"));
    await it("source が無い時はブレイン扱い", () => eq(skipOf(first(), { source: undefined }), "run"));
    await it("深い読み直しが回った番は回さない", () => eq(skipOf(first({ deep_recheck_digest: "multi_ask:物件確認した>返信" }), {}), "deep_ran"));
    await it("深い読み直しが落ちた番は回す", () => eq(skipOf(first({ deep_recheck_digest: "multi_ask:物件確認した>物件確認した:fail" }), {}), "run"));
    await it("BRAIN_RECHECK=on は輪に任せる", () => eq(skipOf(first(), { brainRecheck: "on" }), "loop_on"));
    await it("BRAIN_RECHECK=off でも回す（輪は回さないので）", () => eq(skipOf(first(), { brainRecheck: "off" }), "run"));
    await it("読み直しの中が先（off でも印を付けない理由）", () => eq(skipOf(first(), { inRecheck: true, on: false }), "in_recheck"));
  });

  await describe("digest.dpr の形", async () => {
    const run = deskPromiseRecheckPlan(first(), ON);
    await it("出ていない番は null", () => eq(deskPromiseRecheckDigest({ due: false }, "物件確認した", null), null));
    await it("回さない番は due:<理由>", () => eq(deskPromiseRecheckDigest(deskPromiseRecheckPlan(first(), { ...ON, on: false }), "物件確認した", "物件確認した"), "due:off"));
    await it("返信になった＝ran:reply", () => eq(deskPromiseRecheckDigest(run, "物件確認した", null), "ran:reply"));
    await it("別の AIX になった＝ran:other", () => eq(deskPromiseRecheckDigest(run, "物件確認した", "見積書"), "ran:other"));
    await it("変わらず＝ran:same", () => eq(deskPromiseRecheckDigest(run, "物件確認した", "物件確認した"), "ran:same"));
    await it("落ちた＝ran:fail", () => eq(deskPromiseRecheckDigest(run, "物件確認した", undefined), "ran:fail"));
    await it("最終の AIX は auto_reply を返信とみなす", () => { eq(finalAixOf({ action: "x", reply_mode: "auto_reply" }), null); eq(finalAixOf({ action: "x", reply_mode: "aix" }), "x"); eq(finalAixOf({ action: null }), null); });
  });

  await describe("③ 引数の写し", async () => {
    await it("6番目の opts に recheck を足し、他の opts は残す・元は変えない", () => {
      const before = JSON.stringify(ARGS);
      const n = withRecheckArgs(ARGS, PROMISE as never);
      eq((n[5] as Record<string, unknown>).recheck, PROMISE); eq((n[5] as Record<string, unknown>).cacheWarm, false); eq(n.slice(0, 5), ARGS.slice(0, 5));
      eq(JSON.stringify(ARGS), before, "元の引数");
    });
    await it("opts の無い短い引数でも6番目に入れる", () => { const n = withRecheckArgs(["c", false, null, null] as unknown as Args, PROMISE as never); eq(n.length, 6); eq((n[5] as Record<string, unknown>).recheck, PROMISE); eq(n[4], undefined); });
  });

  await describe("③④ 回す本体（作り物の core）", async () => {
    const coreOf = (out: Record<string, unknown> | null | "throw") => { const calls: Args[] = []; const core = async (...a: Args) => { calls.push(a); if (out === "throw") throw new Error("x"); return out; }; return { calls, core }; };
    await it("off: core を呼ばず1回目のまま・出た印と due:off", async () => {
      const m = first(); const { calls, core } = coreOf({ action: null });
      const r = await deskPromiseRecheck<Record<string, unknown>, Args>(m, ARGS, core, {});
      eq(calls.length, 0); eq(r === m, true); eq(r?.material_marks, { desk_promise_recheck_due: 1 }); eq(r?.desk_promise_recheck, "due:off");
    });
    await it("on: core を1回・机の promise を載せ・読み直した判断を返す（ran:reply・印2つ）", async () => {
      const again = { action: null, reply_mode: "reply" }; const { calls, core } = coreOf(again);
      const r = await deskPromiseRecheck<Record<string, unknown>, Args>(first({ material_marks: { other: 1 } }), ARGS, core, ENV_ON);
      eq(calls.length, 1); eq((calls[0][5] as Record<string, unknown>).recheck, { from: "aix_desk", kind: "promise", key: null, why: PROMISE.why, firstAix: PROMISE.firstAix, material: null }); eq(calls[0][0], "conv-0001");
      eq(r === again, true); eq(r?.desk_promise_recheck, "ran:reply"); eq(r?.material_marks, { desk_promise_recheck_due: 1, desk_promise_recheck: 1 });
    });
    await it("on: 読み直しても同じ AIX なら ran:same", async () => { const { core } = coreOf({ action: "物件確認した", reply_mode: "aix" }); eq((await deskPromiseRecheck<Record<string, unknown>, Args>(first(), ARGS, core, ENV_ON))?.desk_promise_recheck, "ran:same"); });
    await it("on: core が落ちたら1回目のまま（ran:fail・出た印だけ）", async () => {
      const m = first(); const { core } = coreOf("throw");
      const r = await deskPromiseRecheck<Record<string, unknown>, Args>(m, ARGS, core, ENV_ON);
      eq(r === m, true); eq(r?.desk_promise_recheck, "ran:fail"); eq(r?.material_marks, { desk_promise_recheck_due: 1 });
    });
    await it("on: core が null を返しても1回目のまま", async () => { const m = first(); const { core } = coreOf(null); const r = await deskPromiseRecheck<Record<string, unknown>, Args>(m, ARGS, core, ENV_ON); eq(r === m, true); eq(r?.desk_promise_recheck, "ran:fail"); });
    await it("on: 読み直しの中では呼ばず印も付けない", async () => {
      const m = first(); const { calls, core } = coreOf({ action: null });
      const r = await deskPromiseRecheck<Record<string, unknown>, Args>(m, withRecheckArgs(ARGS, PROMISE as never), core, ENV_ON);
      eq(calls.length, 0); eq(r?.material_marks, undefined); eq(r?.desk_promise_recheck, undefined);
    });
    await it("on: BRAIN_RECHECK=on なら呼ばない（due:loop_on）", async () => { const { calls, core } = coreOf({ action: null }); const r = await deskPromiseRecheck<Record<string, unknown>, Args>(first(), ARGS, core, { ...ENV_ON, BRAIN_RECHECK: "on" }); eq(calls.length, 0); eq(r?.desk_promise_recheck, "due:loop_on"); });
    await it("on: 机の not_aix は呼ばず meta に何も足さない", async () => {
      const m = first({ aix_recheck: { ...PROMISE, kind: "not_aix" } }); const snap = JSON.stringify(m); const { calls, core } = coreOf({ action: null });
      const r = await deskPromiseRecheck<Record<string, unknown>, Args>(m, ARGS, core, ENV_ON); eq(calls.length, 0); eq(JSON.stringify(r), snap);
    });
    await it("meta が null ならそのまま null", async () => { const { calls, core } = coreOf({}); eq(await deskPromiseRecheck<Record<string, unknown>, Args>(null, ARGS, core, ENV_ON), null); eq(calls.length, 0); });
    await it("スイッチの読み: 既定 off・env on で on", () => { eq(aixDeskPromiseRecheckOn({}), false); eq(aixDeskPromiseRecheckOn(ENV_ON), true); eq(aixDeskPromiseRecheckOn({ AIX_DESK_PROMISE_RECHECK: "off" }), false); });
  });

  await describe("⑤ 配線", async () => {
    const root = join(__dirname, "..", "..", "..");
    const core = readFileSync(join(root, "app/lib/brain-core.ts"), "utf8");
    await it("brain-core の呼び出しは analyzeConversation の中の1か所だけ・深い読み直しの後・core を渡す", () => {
      const hits = core.split("\n").filter((l) => l.includes("deskPromiseRecheck("));
      eq(hits.length, 1, "呼び出しの数");
      const start = core.indexOf("export async function analyzeConversation(");
      const deep = core.indexOf("async function analyzeConversationDeep(");
      const at = core.indexOf("deskPromiseRecheck(");
      eq(start >= 0 && at > start && at < deep, true, "analyzeConversation の中");
      eq(/deskPromiseRecheck\(await analyzeConversationDeep\(\.\.\.args\), args, analyzeConversationCore\)/.test(hits[0]), true, "深い読み直しの結果を受け、core を渡す");
    });
    await it("段の名簿: AIX_DESK_PROMISE_RECHECK は off・AIX_DESK_COMMAND／AIX_DESK_CONSULT は入れない", () => {
      eq(STAGED_SWITCHES.find((s) => s.name === "AIX_DESK_PROMISE_RECHECK")?.defaultStage, { kind: "off" });
      eq(STAGED_SWITCHES.some((s) => s.name === "AIX_DESK_COMMAND" || s.name === "AIX_DESK_CONSULT"), false);
    });
    await it("試験の印の表に出た印", () => eq(SWITCH_TARGET_MARK.AIX_DESK_PROMISE_RECHECK, "desk_promise_recheck_due"));
    await it("digest に dpr が入る（無い番は入らない）", () => {
      eq((toFreshDigest({ desk_promise_recheck: "ran:reply" }, null) as Record<string, unknown>).dpr, "ran:reply");
      eq("dpr" in (toFreshDigest({}, null) as Record<string, unknown>), false);
    });
  });

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) { console.log(failures.join("\n")); process.exit(1); }
}
void main();
