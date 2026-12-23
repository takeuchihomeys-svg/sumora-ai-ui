// 2026-12-24 W2（統括役の頼み「案1 試験の段を問題の status にする」・KB 246945a7）
// 実行: npx tsx scripts/lib/__tests__/exam-stage-from-problem.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  EXAM_DEFAULT_CONV_STATUS, PROBLEM_CONV_STATUS_FILE, cleanStatus, examConvStatus, examStageFromProblemMode, examStageFromProblemOn, ledgerStatusOf, parseWatchStatusFile,
  pickWatchRowForTurn, problemConvStatus, stageChangeTally, watchIdOf, type WatchStatus,
} from "../exam-stage-from-problem";

let n = 0; const t = (name: string, ok: boolean) => { assert.ok(ok, name); n++; };
const led = (...st: Array<string | null>) => ({ aix_usage_logs: st.map((s, i) => ({ ago: 100 - i, row: { aix_type: "x", conversation_status: s } })) });
const W = (m: Record<string, Partial<WatchStatus>>) => new Map(Object.entries(m).map(([k, v]) => [k, { watchId: 1, status: null, by: "id", ...v } as WatchStatus]));

// ─── スイッチ（既定 off・EXAM_ の試験の道具） ───
t("既定 off", examStageFromProblemMode({}) === "off" && !examStageFromProblemOn({}));
t("on と problem は同じ（①問題→②見張り→③proposing）", examStageFromProblemMode({ EXAM_STAGE_FROM_PROBLEM: "on" }) === "problem" && examStageFromProblemMode({ EXAM_STAGE_FROM_PROBLEM: " Problem " }) === "problem");
t("watch は見張りを先に", examStageFromProblemMode({ EXAM_STAGE_FROM_PROBLEM: "watch" }) === "watch");
t("知らない値は off", examStageFromProblemMode({ EXAM_STAGE_FROM_PROBLEM: "yes" }) === "off" && examStageFromProblemMode({ EXAM_STAGE_FROM_PROBLEM: "" }) === "off");

// ─── off は今と同じ（問題に段があっても proposing） ───
const pH = { id: "q1", ledger: led("proposing", "hearing") };
t("off: 問題の段が hearing でも proposing", examConvStatus(pH, W({ q1: { status: "viewing" } }), {}) === "proposing" && EXAM_DEFAULT_CONV_STATUS === "proposing");
t("on: 問題の段（台帳の AIX の記録の一番新しい物）", examConvStatus(pH, null, { EXAM_STAGE_FROM_PROBLEM: "on" }) === "hearing");
t("watch: 見張りの段が先", examConvStatus(pH, W({ q1: { status: "viewing" } }), { EXAM_STAGE_FROM_PROBLEM: "watch" }) === "viewing");

// ─── ① 問題の status（factsOfProblem と同じ式: 並びの後ろが新しい・空は飛ばす） ───
t("一番新しい（並びの最後）", ledgerStatusOf({ ledger: led("hearing", "viewing") }) === "viewing");
t("最後が空なら1つ前", ledgerStatusOf({ ledger: led("hearing", null, "") }) === "hearing");
t("row で包まない形も読む", ledgerStatusOf({ ledger: { aix_usage_logs: [{ conversation_status: "applying" }] } }) === "applying");
t("台帳が無い・記録が無い → null", ledgerStatusOf({}) === null && ledgerStatusOf({ ledger: { aix_usage_logs: [] } }) === null && ledgerStatusOf(null) === null);
t("変な値は段にしない", cleanStatus("Proposing ") === "proposing" && cleanStatus("提案中") === null && cleanStatus("a") === null && cleanStatus(null) === null && cleanStatus("drop table") === null);

// ─── 決め方の順 ───
t("①問題の段が先（見張りと食い違っても）", (() => { const r = problemConvStatus(pH, W({ q1: { status: "viewing", watchId: 9 } })); return r.status === "hearing" && r.src === "problem"; })());
t("②問題に段が無ければ見張り", (() => { const r = problemConvStatus({ id: "q1" }, W({ q1: { status: "viewing", watchId: 9 } })); return r.status === "viewing" && r.src === "watch" && r.watchId === 9; })());
t("③どちらも無ければ proposing（default）", (() => { const r = problemConvStatus({ id: "q1" }, W({ q2: { status: "viewing" } })); return r.status === "proposing" && r.src === "default"; })());
t("見張りの段が空なら③", problemConvStatus({ id: "q1" }, W({ q1: { status: null } })).src === "default");
t("watchFirst: 見張りが先・無ければ問題", problemConvStatus(pH, W({ q1: { status: "viewing" } }), { watchFirst: true }).src === "watch" && problemConvStatus(pH, W({}), { watchFirst: true }).status === "hearing");

// ─── 見張りの行の見つけ方 ───
t("spec の watch", watchIdOf({ watch: 19476 }) === 19476);
t("source の「line_watch_turns #123」（# の無い数は読まない＝別の数を拾わない）", watchIdOf({ source: "本番の見張り line_watch_turns #22160（D の …）" }) === 22160 && watchIdOf({ source: "line_watch_turns # 5" }) === 5 && watchIdOf({ source: "line_watch_turns 5" }) === null);
t("無い・変な値は null", watchIdOf({}) === null && watchIdOf({ watch: "x", source: "竹内さんの番" }) === null && watchIdOf({ watch: -1 }) === null);
const rows = [
  { id: 1, customer_turn_at: "2026-12-01T01:00:00Z" }, { id: 2, customer_turn_at: "2026-12-01T03:00:00Z" },
  { id: 3, customer_turn_at: "2026-12-01T05:01:00Z" }, { id: 4, customer_turn_at: "2026-12-01T09:00:00Z" }, { id: 5, customer_turn_at: null },
];
t("番の時刻より前で一番新しい行", pickWatchRowForTurn(rows, "2026-12-01T04:00:00Z")?.id === 2);
t("2分までは後ろも許す（番の始まりと記録の時刻のずれ）", pickWatchRowForTurn(rows, "2026-12-01T05:00:00Z")?.id === 3);
t("2分より後ろの行は取らない", pickWatchRowForTurn(rows, "2026-12-01T04:58:00Z")?.id === 2);
t("前の行が無い・時刻が読めない → null", pickWatchRowForTurn(rows, "2026-11-30T00:00:00Z") === null && pickWatchRowForTurn(rows, "x") === null && pickWatchRowForTurn([], "2026-12-01T04:00:00Z") === null);

// ─── 置き場のファイル ───
t("壊れたファイルは空（③に落ちる）", parseWatchStatusFile("{").size === 0 && parseWatchStatusFile("[]").size === 0);
t("watchId の無い・変な行は捨てる・段は整える", (() => {
  const m = parseWatchStatusFile(JSON.stringify({ items: { q1: { watchId: 3, status: "Viewing", by: "turn" }, q2: { watchId: 0, status: "hearing" }, q3: { status: "hearing" }, q4: { watchId: 7, status: "提案" } } }));
  return m.size === 2 && m.get("q1")?.status === "viewing" && m.get("q1")?.by === "turn" && m.get("q4")?.status === null;
})());
t("置き場の中身は id・段・番の時刻・見張りの id・読み方だけ（会話の id・文を持たない）", (() => {
  const j = JSON.parse(readFileSync(join(__dirname, "..", "..", "..", PROBLEM_CONV_STATUS_FILE), "utf8")) as { items: Record<string, Record<string, unknown>> };
  const keys = new Set(Object.values(j.items).flatMap((v) => Object.keys(v)));
  return [...keys].every((k) => ["watchId", "status", "turnAt", "by"].includes(k)) && Object.keys(j.items).every((k) => /^q\d+$/.test(k)) && Object.keys(j.items).length > 0;
})());

// ─── 数え ───
t("数え: 変わる数・出所・段", (() => {
  const r = stageChangeTally([{ id: "a", status: "proposing", src: "problem" }, { id: "b", status: "hearing", src: "watch" }, { id: "c", status: "proposing", src: "default" }, { id: "d", status: "viewing", src: "problem" }]);
  return r.n === 4 && r.changed === 2 && r.bySrc.problem === 2 && r.bySrc.watch === 1 && r.bySrc.default === 1 && r.byStatus.proposing === 2;
})());

// ─── 試験の呼び出しの形（off は proposing の直書きのまま・構成に足すのは on の時だけ） ───
const src = readFileSync(join(__dirname, "..", "..", "brain-exam.ts"), "utf8");
t("呼び出し: off は \"proposing\"・on は問題の段", /analyzeConversation\(S\(\)\.conv, true, STAGE_FROM_PROBLEM === "off" \? "proposing" : \(S\(\)\.curConvStatus \?\? "proposing"\)/.test(src));
t("ブレインを呼ぶ行は1つだけ（段を直書きした別の呼び出しが無い）", src.split(/\r?\n/).filter((l) => /\banalyzeConversation\(/.test(l) && !/typeof analyzeConversation/.test(l)).length === 1);
t("スイッチは1か所で読む（env を直に読まない）", /const STAGE_FROM_PROBLEM = examStageFromProblemMode\(process\.env\)/.test(src) && !/EXAM_STAGE_FROM_PROBLEM\s*\?\?/.test(src));
t("構成に足すのは on の時だけ（off の構成の hash は前と同じ）", /\.\.\.\(STAGE_FROM_PROBLEM !== "off" \? \{ convStatus: STAGE_FROM_PROBLEM \} : \{\}\)/.test(src));
t("答えの行の段の記録も on の時だけ", /if \(STAGE_FROM_PROBLEM !== "off"\) \{ const cs = problemConvStatus\(p, WATCH_CONV_STATUS/.test(src));

console.log(`exam-stage-from-problem ok ${n}`);
