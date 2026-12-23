// 入れ物の外の口が入口で入れ物に入るか（統括役の決め A・台帳 #1473 の続き・2026-12-23 作業員W1）
//   型: station-map bdeab349c／W2 9f8253d59 と同じ。最初の DB の読みと並べて段の表を読み、enterSwitchStage に入ってから段（stagedOn）に届く呼び出しをする。
//   構造（位置）を見る: ①表の読みが最初の読みと同じ Promise.all にある（待ちを増やさない）②入れ物に入る行が段に届く呼び出しより前 ③会話 id がある口は id を渡す。
//   壊す: 入れ物に入る行を消す／段に届く呼び出しの後ろへ動かす／会話ごとの包みを外す → 自己点検で必ず落ちる
//   実行: npx tsx app/lib/__tests__/noctx-entry-routes.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { runWithSwitchStage, enterSwitchStage, stagedOn, currentSwitchStage, type SwitchStageCtx } from "../switch-stage";

const ROOT = join(__dirname, "..", "..", "..");
const read = (rel: string) => readFileSync(join(ROOT, rel), "utf8").replace(/\r\n/g, "\n"); // 写しの改行（CRLF）に左右されない

type Spec = {
  name: string;
  file: string;
  /** 口の関数の始まり（ここから後ろだけを見る） */
  fnStart: string;
  /** 表の読み（会話 id がある口は id を渡す） */
  load: string;
  /** 入れ物に入る行 */
  enter: string;
  /** 表の読みと同じ Promise.all に並べる最初の読み（無い口は null＝表を1回だけ読む） */
  parallelWith: string | null;
  /** 入れ物に入った後でなければならない、段に届く呼び出し */
  after: string[];
};

/** 失敗の理由を返す（空＝通る） */
function checkEntry(src: string, s: Spec): string[] {
  const bad: string[] = [];
  const start = src.indexOf(s.fnStart);
  if (start < 0) return [`${s.name}: 口の関数が無い（${s.fnStart}）`];
  const body = src.slice(start);
  const loadAt = body.indexOf(s.load);
  const enterAt = body.indexOf(s.enter);
  if (loadAt < 0) bad.push(`${s.name}: 表の読みが無い（${s.load}）`);
  if (enterAt < 0) bad.push(`${s.name}: 入れ物に入る行が無い（${s.enter}）`);
  if (loadAt >= 0 && enterAt >= 0 && enterAt < loadAt) bad.push(`${s.name}: 入れ物に入る行が表の読みより前`);
  if (s.parallelWith && loadAt >= 0 && enterAt >= 0) {
    const allAt = body.lastIndexOf("Promise.all([", loadAt);
    const firstAt = body.indexOf(s.parallelWith, allAt < 0 ? 0 : allAt);
    if (allAt < 0 || loadAt - allAt > 120) bad.push(`${s.name}: 表の読みが Promise.all の中に無い（待ちが増える）`);
    else if (firstAt < 0 || firstAt > enterAt) bad.push(`${s.name}: 最初の読み（${s.parallelWith}）と並べていない`);
  }
  for (const a of s.after) {
    const at = body.indexOf(a);
    if (at < 0) bad.push(`${s.name}: 段に届く呼び出しが見つからない（${a}）＝点検の目印を直す`);
    else if (enterAt >= 0 && at < enterAt) bad.push(`${s.name}: ${a} が入れ物の前（${at} < ${enterAt}）`);
  }
  return bad;
}

let n = 0;
const ok = (cond: boolean, msg: string) => { assert.ok(cond, msg); n++; };

// ── 1. 返信・下書き・ブレインの口 ──
const SPECS: Spec[] = [
  {
    name: "generate-draft-bg-async",
    file: "app/api/generate-draft-bg-async/route.ts",
    fnStart: "export async function POST",
    load: "loadSwitchStageCtx(convId)",
    enter: "enterSwitchStage(stageCtx)",
    parallelWith: '.from("conversations")',
    // AUTO_CUSTOMER_FROM_ANSWER（ensureCustomerFromAnswer）・申込の後の段（loadPostApplyFacts）・ブレイン（runBrainWithFollowups）・重い処理の after()
    after: ["ensureCustomerFromAnswer(", "loadPostApplyFacts(", "runBrainWithFollowups(", "after(async"],
  },
  {
    name: "generate-pending-drafts（1回だけ読む）",
    file: "app/api/cron/generate-pending-drafts/route.ts",
    fnStart: "async function run()",
    load: "loadSwitchStageCtx(null)",
    enter: "enterSwitchStage(loopStage)",
    parallelWith: null,
    after: ["clearStaleDayDrafts(", "for (const conv of combined)"],
  },
  {
    name: "generate-pending-drafts（会話ごと）",
    file: "app/api/cron/generate-pending-drafts/route.ts",
    fnStart: "for (const conv of combined)",
    load: "const convId = conv.id as string;",
    enter: "enterSwitchStage({ ...loopStage, conversationId: convId })",
    parallelWith: null,
    after: ["loadPostApplyFacts(db, convId)", "/api/generate-reply"],
  },
  {
    name: "brain-sweep（入口）",
    file: "app/api/cron/brain-sweep/route.ts",
    fnStart: "export async function GET",
    load: "loadSwitchStageCtx(null)",
    enter: "enterSwitchStage(stage0)",
    parallelWith: 'startCronLog("brain-sweep")',
    after: ["loadPostApplyBrainGate(", "tryPrefixWarms(", "tryConvWarms(", "runBrainWithFollowups(", "brainSweepQueueDraftOn()"],
  },
  {
    name: "brain-sweep（会話を選ぶ輪）",
    file: "app/api/cron/brain-sweep/route.ts",
    fnStart: "if (postApplyPick) {",
    load: "if (postApplyPick) {",
    enter: "enterSwitchStage({ ...stage0, conversationId: c.id })",
    parallelWith: null,
    after: ["loadPostApplyBrainGate(c.id"],
  },
];

for (const s of SPECS) {
  const bad = checkEntry(read(s.file), s);
  ok(bad.length === 0, bad.join("\n"));
}

// brain-sweep: ブレインを回す所（3本同時）は会話ごとに runWithSwitchStage で包む（enterWith だと並んだ会話の id が混ざる）
{
  const src = read("app/api/cron/brain-sweep/route.ts");
  ok(src.includes("runWithSwitchStage({ ...stage0, conversationId: conv.id }, () => sweepOneInner(conv))"), "brain-sweep: 会話ごとに包む");
  ok(!/withConcurrency\([^)]*sweepOneInner/.test(src) && !/await sweepOneInner\(/.test(src), "brain-sweep: 包みの外から sweepOneInner を直接呼ばない");
  const after = src.slice(src.indexOf("for (const c of (conversations ?? [])"));
  const loopEnd = after.indexOf("rows.push(c);");
  const reEnter = after.indexOf("enterSwitchStage(stage0)", loopEnd);
  const nextUse = after.indexOf("conductor", loopEnd);
  ok(loopEnd > 0 && reEnter > loopEnd && (nextUse < 0 || reEnter < nextUse), "brain-sweep: 選ぶ輪の後は会話 id の無い入れ物に戻す");
}

// ── 壊す: 自己点検が落ちるか ──
{
  const bg = SPECS[0];
  const src = read(bg.file);
  // ① 入れ物に入る行を消す
  const noEnter = src.replace("enterSwitchStage(stageCtx);", "");
  ok(checkEntry(noEnter, bg).length > 0, "壊す①（入れ物に入る行を消す）で落ちる");
  // ② 入れ物に入る行を ensureCustomerFromAnswer の後へ動かす
  const moved = noEnter.replace("ensureCustomerFromAnswer(db, convId);", "ensureCustomerFromAnswer(db, convId); enterSwitchStage(stageCtx);");
  ok(moved !== noEnter && checkEntry(moved, bg).some((m) => m.includes("ensureCustomerFromAnswer")), "壊す②（段に届く呼び出しの後ろへ動かす）で落ちる");
  // ③ 表の読みを Promise.all の外（先に await）へ出す＝待ちが増える
  const serial = src.replace("const [stageCtx, { data: conv, error: convErr }] = await Promise.all([\n    loadSwitchStageCtx(convId),", "const stageCtx = await loadSwitchStageCtx(convId); const [{ data: conv, error: convErr }] = await Promise.all([");
  ok(serial !== src && checkEntry(serial, bg).some((m) => m.includes("Promise.all")), "壊す③（表を先に待つ）で落ちる");
  // ④ brain-sweep の会話ごとの包みを外す
  const sw = read("app/api/cron/brain-sweep/route.ts").replace("runWithSwitchStage({ ...stage0, conversationId: conv.id }, () => sweepOneInner(conv))", "sweepOneInner(conv)");
  ok(!sw.includes("runWithSwitchStage({ ...stage0, conversationId: conv.id }"), "壊す④（包みを外す）で目印が消える");
}

// ── 入れ物の動き（実物の switch-stage）: async の中で await の後に enterWith → 後の await・after の先でも表の段が効く ──
async function main() {
  const ctx: SwitchStageCtx = { conversationId: "c-1", overrides: [{ switch_name: "W1_NOCTX_PROBE", stage: "all" }], loadedAt: Date.now(), fellBack: false };
  const env = {} as Record<string, string | undefined>;
  ok(stagedOn("W1_NOCTX_PROBE", env) === false, "入れ物の外では env だけ（表の all は効かない）");
  async function route() {
    const [c] = await Promise.all([Promise.resolve(ctx), new Promise((r) => setTimeout(r, 5))]);
    enterSwitchStage(c);
    await new Promise((r) => setTimeout(r, 5));
    const inLater = stagedOn("W1_NOCTX_PROBE", env);
    const inTimer = await new Promise<boolean>((r) => setTimeout(() => r(stagedOn("W1_NOCTX_PROBE", env)), 1));
    return { inLater, inTimer, id: currentSwitchStage()?.conversationId };
  }
  const r = await runWithSwitchStage({ conversationId: null, overrides: [], loadedAt: 0, fellBack: false }, route);
  ok(r.inLater && r.inTimer, "入れ物に入った後は await・タイマーの先でも表の all が効く");
  ok(r.id === "c-1", "会話 id が入れ物に入る");
  // 3本同時: 会話ごとに包むと id が混ざらない
  const ids = await Promise.all(["a", "b", "c"].map((id) => runWithSwitchStage({ ...ctx, conversationId: id }, async () => { await new Promise((res) => setTimeout(res, id === "a" ? 8 : 2)); return currentSwitchStage()?.conversationId; })));
  ok(ids.join(",") === "a,b,c", "並んだ会話は会話ごとの id のまま");
  console.log(`noctx-entry-routes: ${n} OK`);
}
main().catch((e) => { console.error(e); process.exit(1); });
