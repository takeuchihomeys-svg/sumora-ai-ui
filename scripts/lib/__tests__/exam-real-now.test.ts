// 2026-12-29 作業員W2（#2037 (A3)）: 試験の OpenAI の線（llm-alt-provider の examOpenaiStopWhy）は本当の今で控えを読む
// 実行: npx tsx scripts/lib/__tests__/exam-real-now.test.ts（自己完結・--env-file を付けない・LLM も DB も使わない。全 PASS で exit 0）
//   実物の形: 12/29 本番の控え（quality_daily budget:month_sums・at=01:00:19Z）は、本当の今で読むと決まり、仮の今（1時間／1日／3日／6日前）では
//   全部 null（控えが「先の時刻」＝決められない＝止めない）。12/27 に試験の時計が全部の回で既定 on になってから試験の OpenAI の線は効いていなかった
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { examRealNowMs, EXAM_REAL_NOW_KEY } from "../../../app/lib/exam-real-now";
import { installExamClock, setExamClockSigned, realNow } from "../exam-clock";
import { examBudgetOf } from "../../../app/lib/llm-budget-route-server";
import { creditPeriodStartMs } from "../../../app/lib/llm-budget-route";

let fail = 0, pass = 0;
function ok(name: string, cond: boolean, detail = "") { if (cond) { pass++; console.log(`✓ ${name}`); } else { fail++; console.error(`✗ ${name}${detail ? `\n   ${detail}` : ""}`); } }
const G = globalThis as Record<string, unknown>;

(async () => {
  // ── 試験の時計を入れる前（本番と同じ）: Date.now() と同じ ──
  ok("口が無い時は Date.now() と同じ（本番）", !(EXAM_REAL_NOW_KEY in G) && Math.abs(examRealNowMs() - Date.now()) < 50);
  // 悪い口は使わない（Date.now() に戻る）
  G[EXAM_REAL_NOW_KEY] = () => Number.NaN;
  ok("口が NaN を返す → Date.now()", Math.abs(examRealNowMs() - Date.now()) < 50);
  G[EXAM_REAL_NOW_KEY] = () => { throw new Error("x"); };
  let threw = false; let v = 0;
  try { v = examRealNowMs(); } catch { threw = true; }
  ok("口が投げる → 投げずに Date.now()", !threw && Math.abs(v - Date.now()) < 50);
  G[EXAM_REAL_NOW_KEY] = 12345;
  ok("口が関数でない → Date.now()", Math.abs(examRealNowMs() - Date.now()) < 50);
  delete G[EXAM_REAL_NOW_KEY];

  // ── 試験の時計を入れて3日戻す（brain-exam の FROZEN の回と同じ） ──
  installExamClock();
  ok("試験の時計を入れると口が付く", typeof G[EXAM_REAL_NOW_KEY] === "function");
  const back = 3 * 86_400_000;
  setExamClockSigned(back);
  ok("下ごしらえ: Date.now() は3日前（仮の今）", Math.abs(realNow() - back - Date.now()) < 1_000);
  ok("★ examRealNowMs は本当の今（仮の今でない）", Math.abs(examRealNowMs() - realNow()) < 1_000 && Math.abs(examRealNowMs() - Date.now()) > back - 1_000, `${examRealNowMs()} ${realNow()} ${Date.now()}`);

  // ── 控えの1行（本番が毎時・本当の今に書く）を読む ──
  const nowReal = realNow();
  const since = new Date(creditPeriodStartMs(10, nowReal)).toISOString();
  const snap = { key: `${since}|${since}`, lastId: 10, at: nowReal - 30 * 60_000, claudeUsd: 170, openaiUsd: 454, deepseekUsd: 1, since: "x", openaiAllowanceUsd: 500, openaiStopShare: 0.95 };
  ok("★ 本当の今で読むと決まる（線が効く）", !!examBudgetOf(snap, examRealNowMs()));
  ok("旧の形（仮の今で読む）は null＝止めない（12/27 からの穴）", examBudgetOf(snap, Date.now()) === null);
  for (const h of [1, 24, 72, 144]) {
    setExamClockSigned(h * 3_600_000);
    ok(`仮の今が ${h} 時間前でも本当の今で決まる`, !!examBudgetOf(snap, examRealNowMs()) && examBudgetOf(snap, Date.now()) === null);
  }
  setExamClockSigned(0);
  ok("ずらし 0: どちらで読んでも決まる", !!examBudgetOf(snap, examRealNowMs()) && !!examBudgetOf(snap, Date.now()));

  // ── 配線: 試験の線は本当の今で控えを読む（examOpenaiStopWhy は試験の間だけ呼ばれ、外からは呼べない＝字で確かめる） ──
  const src = readFileSync(join(__dirname, "../../../app/lib/llm-alt-provider.ts"), "utf8");
  const body = src.slice(src.indexOf("async function examOpenaiStopWhy"), src.indexOf("async function examOpenaiStopWhy") + 1200);
  ok("配線: examOpenaiStopWhy は examBudgetNow(supabase, examRealNowMs()) で読む", /examBudgetNow\(supabase, examRealNowMs\(\)\)/.test(body), body.slice(0, 300));
  ok("配線: 旧の Date.now() で読む形が無い", !/examBudgetNow\(supabase, Date\.now\(\)\)/.test(src));
  ok("配線: 本当の今の口は exam-real-now から読む", /import \{ examRealNowMs \} from "\.\/exam-real-now"/.test(src));
  const clk = readFileSync(join(__dirname, "../exam-clock.ts"), "utf8");
  ok("配線: 口は試験の時計を入れた時だけ付ける（installExamClock の中）", (() => { const i = clk.indexOf("export function installExamClock"); const j = clk.indexOf("class ExamDate", i); return i > 0 && j > i && clk.slice(i, j).includes("[EXAM_REAL_NOW_KEY] = (): number => RealDate.now()"); })());

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((err) => { console.error(err); process.exit(1); });
