// 2026-12-03 作業員A: 1問も解けずに時間の上限で切れた依頼を続けて積み直さない（EXAM_SPLIT_ZERO_STOP・a-acksearch-1202-p2 の8回の空回り）の試験
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { splitAfterTimeout, examSplitZeroStopOn } from "../exam-conductor-core";

let ok = 0, ng = 0;
const t = (name: string, f: () => unknown) => { try { const r = f(); if (r === false) throw new Error("false"); ok++; } catch (e) { ng++; console.log("NG", name, e instanceof Error ? e.message : e); } };
const only = ["q212", "q364", "q438"];

// 2026-12-24 作業員W2（#1606 の空振り・30日の鎖4つで空回り7本・止めた後に進んだ鎖0）: 既定 on・=off で今まで通り
t("=off: 0問のまま何度切れても今まで通り積む", () => { const r = splitAfterTimeout({ only, rest: only, zeroSplits: 7, on: false }); return r.requeue && r.zeroSplits === 8 && !examSplitZeroStopOn({ EXAM_SPLIT_ZERO_STOP: "off" }); });
t("既定 on", () => examSplitZeroStopOn({}) && !splitAfterTimeout({ only, rest: only, zeroSplits: 1 }).requeue);
t("on: 1回目の 0問は積む（数え 1）", () => { const r = splitAfterTimeout({ only, rest: only, zeroSplits: 0, on: true }); return r.requeue && r.zeroSplits === 1; });
t("on: 続けて2回目の 0問は積まない・理由つき", () => { const r = splitAfterTimeout({ only, rest: only, zeroSplits: 1, on: true }); return !r.requeue && r.zeroSplits === 2 && r.why.includes("積み直さない"); });
t("on: 進んだ回（残りが減った）は積む・数えは 0 に戻す", () => { const r = splitAfterTimeout({ only, rest: ["q438"], zeroSplits: 1, on: true }); return r.requeue && r.zeroSplits === 0; });
t("残りが無ければ積まない", () => !splitAfterTimeout({ only, rest: [], on: true }).requeue);
t("limit を変えられる（3回まで積む）", () => splitAfterTimeout({ only, rest: only, zeroSplits: 1, limit: 3, on: true }).requeue && !splitAfterTimeout({ only, rest: only, zeroSplits: 2, limit: 3, on: true }).requeue);
const c = readFileSync(join(__dirname, "..", "..", "exam-conductor.ts"), "utf8");
t("配線: 時間の上限の分けで使い・数え（zeroSplits）を次の依頼へ持ち越す", () => c.includes("splitAfterTimeout({ only: String(j.only") && c.includes("zeroSplits: sz.zeroSplits") && c.includes("if (rest.length && !sz.requeue)"));

console.log(`exam-split-zero: ${ok} OK / ${ng} NG`);
if (ng) process.exit(1);
