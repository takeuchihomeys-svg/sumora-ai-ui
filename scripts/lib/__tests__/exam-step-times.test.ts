// 2026-12-03 作業員A: 試験の時だけ段の印に経過秒を付ける（exam-step-times）の試験
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { stepOf, stampOf, heartbeatLine, installStepTimes, examStepTimesOn, type StepState } from "../exam-step-times";

let ok = 0, ng = 0;
const t = (name: string, f: () => unknown) => { try { const r = f(); if (r === false) throw new Error("false"); ok++; } catch (e) { ng++; console.error("NG", name, e instanceof Error ? e.message : e); } };

t("段の印の行を読む（tag と会話の頭8字）", () => { const s = stepOf('{"tag":"brain:fact-ledger","conversationId":"d040f80a-4fae-4fd0"}'); return s?.tag === "brain:fact-ledger" && s.conv === "d040f80a"; });
t("印でない行・壊れた行は null", () => stepOf("普通の行") === null && stepOf('{"tag":') === null && stepOf('{"x":1}') === null);
t("頭は +経過秒 Δ前の印からの秒", () => { const st: StepState = { t0: 0, last: new Map(), prevAt: 1000 }; const s = stampOf(st, 4500); return s === "[+4.5s Δ3.5s]" && st.prevAt === 4500; });
t("心拍: 会話ごとの最後の印・経った秒・待っている物の種類", () => {
  const st: StepState = { t0: 0, last: new Map([["d040f80a", { tag: "brain:fact-ledger", at: 10_000 }]]), prevAt: 0 };
  const l = heartbeatLine(st, 70_000, ["Socket", "Socket", "Timeout"]);
  return l.includes("d040f80a:brain:fact-ledger(60s前)") && l.includes("Socket×2") && l.includes("Timeout×1");
});
t("off の時は console.log を包まない", () => { const before = console.log; const stop = installStepTimes({}); const same = console.log === before; stop(); return same && !examStepTimesOn({}); });
t("on の時は印の行に頭が付き、止めると元に戻る", () => {
  const before = console.log;
  const got: string[] = [];
  console.log = (...a: unknown[]) => { got.push(String(a[0])); };
  const inner = console.log;
  const stop = installStepTimes({ EXAM_STEP_TIMES: "on", EXAM_STEP_TIMES_EVERY_MS: "600000" });
  console.log('{"tag":"brain:rag","conversationId":"abcdefgh-1"}');
  console.log("ふつう");
  stop();
  const restored = console.log === inner;
  console.log = before;
  return restored && /^\[\+\d+\.\ds Δ\d+\.\ds\] \{"tag":"brain:rag"/.test(got[0]) && got[1] === "ふつう";
});
const be = readFileSync(join(__dirname, "..", "..", "brain-exam.ts"), "utf8");
t("配線: brain-exam が setupLlmTest の後に入れる", () => be.includes('(await import("./lib/exam-step-times")).installStepTimes();'));

console.log(`exam-step-times: ${ok} OK / ${ng} NG`);
if (ng) process.exit(1);
