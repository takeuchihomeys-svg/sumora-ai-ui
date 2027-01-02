// 2027-01-02 作業員W2（竹内さんの決め a172936d・統括役 01/02 の続き③）: 一部に出したスイッチを本番の数で1段ずつ自動で上げる一覧（scripts/lib/stage-up-auto.ts）
// 実行: npx tsx scripts/lib/__tests__/stage-up-auto.test.ts
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { stageUpCandidates, type OverrideRow } from "../../../app/lib/stage-up-candidates";
import { stageUpAutoMode, stageUpWatchGate, stageUpWorseMarks, planAutoStageUp, stageUpAutoQualityRow, stageUpAutoReason, STAGE_UP_AUTO_METRIC, STAGE_UP_AUTO_SET_BY, type WatchLatest } from "../stage-up-auto";

let passed = 0, failed = 0;
const t = (name: string, c: boolean, d?: unknown) => { if (c) passed++; else { failed++; console.log("  NG  " + name + (d !== undefined ? "  " + JSON.stringify(d) : "")); } };
const NOW = Date.parse("2027-01-03T06:35:00+09:00"); // 朝の回
const ago = (h: number) => new Date(NOW - h * 3_600_000).toISOString();
const row = (name: string, stage: string, h: number, set_by = "統括役", reason = "x"): OverrideRow => ({ switch_name: name, stage, reason, set_by, updated_at: ago(h) });

// 段の表（名前は作り物）: 手で上げた行も自動で上げた行も同じに見る
const ROWS: OverrideRow[] = [
  row("A_SW", "pct:10", 48, "統括役"),
  row("B_SW", "pct:50", 30, "auto-stage-on"),
  row("C_SW", "yuma", 48),
  row("D_SW", "pct:10", 10),
  row("E_SW", "pct:50", 40),
  row("F_SW", "pct:10", 48, "rollout-watch"),
  row("G_SW", "pct:10", 48),
  row("H_SW", "all", 100),
  row("I_SW", "off", 100),
  row("J_SW", "pct:10", 48),
  row("K_SW", "yuma", 48, "統括役", "竹内さんの確認待ち"),
];
const R = stageUpCandidates(ROWS, NOW, [], new Map([["G_SW", "読み込み時の定数"]]), new Map([["J_SW", "減 3・増 0"]]));
const WATCH_ON: WatchLatest = { day: "2027-01-02", detail: { mode: "on", line: "se", shadow: [
  { name: "E_SW", from: "pct:50", line: "se", over: true, now: { action: "keep" }, shadow: "keep" },
  { name: "A_SW", from: "pct:10", line: "se", over: false, now: { action: "keep" }, shadow: "keep" },
] } };
const WATCH_DRY: WatchLatest = { day: "2027-01-02", detail: { mode: "dry", shadow: [] } };

// 1) 形（既定 dry・on・off）
t("既定は dry（一覧だけ・段の表は書かない）", stageUpAutoMode({}) === "dry" && stageUpAutoMode({ AUTO_STAGE_UP: "Dry" }) === "dry" && stageUpAutoMode({ AUTO_STAGE_UP: "x" }) === "dry");
t("on と off", stageUpAutoMode({ AUTO_STAGE_UP: " ON " }) === "on" && stageUpAutoMode({ AUTO_STAGE_UP: "off" }) === "off");

// 2) 前提: 戻す係が本番で on（2日以内）
t("見張りが on で昨夜の行＝通る", stageUpWatchGate(WATCH_ON, NOW).ok);
t("見張りが dry＝通らない（ea6e70ef と組でないと上げない）", !stageUpWatchGate(WATCH_DRY, NOW).ok && /ea6e70ef/.test(stageUpWatchGate(WATCH_DRY, NOW).why));
t("見張りの行が3日前＝通らない", !stageUpWatchGate({ day: "2026-12-31", detail: { mode: "on" } }, NOW).ok);
t("見張りの行が無い＝通らない", !stageUpWatchGate(null, NOW).ok);

// 3) 悪化の印（見張りの最新の行の detail.shadow）
const wm = stageUpWorseMarks(WATCH_ON);
t("今夜の線を超えた名は悪化の印", wm.has("E_SW") && /今夜超えた/.test(wm.get("E_SW") ?? "") && !wm.has("A_SW"), [...wm]);
t("新しい線で down・今の線で down も悪化の印", stageUpWorseMarks({ day: "2027-01-02", detail: { shadow: [{ name: "X", from: "pct:10", over: false, shadow: "down", now: { action: "keep" } }, { name: "Y", from: "pct:10", now: { action: "down" } }] } }).size === 2);
t("形の崩れた行は飛ばす", stageUpWorseMarks({ day: "2027-01-02", detail: { shadow: "x" } }).size === 0 && stageUpWorseMarks(null).size === 0 && stageUpWorseMarks({ day: "d", detail: { shadow: [null, { over: true }] } }).size === 0);

// 4) dry の一覧（今日の形）
const dry = planAutoStageUp(R, { rows: ROWS, watch: WATCH_ON, nowMs: NOW, mode: "dry" });
t("上げる一覧は pct:10→pct:50 と pct:50→all（長く止まっている順）", dry.moves.map((m) => `${m.name}:${m.from}→${m.to}`).join(",") === "A_SW:pct:10→pct:50,B_SW:pct:50→all", dry.moves);
t("今の段の書き手を残す（手で上げた行も自動の行も）", dry.moves.find((m) => m.name === "A_SW")?.by === "統括役" && dry.moves.find((m) => m.name === "B_SW")?.by === "auto-stage-on");
t("dry は段の表に書かない", dry.writes.length === 0 && /dry＝書かない/.test(dry.line), dry.line);
t("yuma→pct:10 は人の手のまま（4704e294）", dry.skips.some((s) => s.name === "C_SW" && s.kind === "yuma" && /4704e294/.test(s.why)));
t("悪化の印のある物は上げない", dry.skips.some((s) => s.name === "E_SW" && s.kind === "worse"));
t("上げない訳の数（1日未満・戻された・効き目が比べられない・影で負け・確認待ち）", dry.counts.young === 1 && dry.counts.rolled_back === 1 && dry.counts.held === 1 && dry.counts.shadow_lost === 1 && dry.counts.human_wait === 1 && dry.counts.yuma === 1 && dry.counts.worse === 1 && dry.counts.moves === 2, dry.counts);
t("all と off の行は見ない", !dry.moves.some((m) => m.name === "H_SW" || m.name === "I_SW") && !dry.skips.some((s) => s.name === "H_SW" || s.name === "I_SW"));

// 5) on の時だけ書く（見張りが on・朝の回）
const on = planAutoStageUp(R, { rows: ROWS, watch: WATCH_ON, nowMs: NOW, mode: "on" });
t("on・見張り on・朝の回＝一覧をそのまま書く", on.writes.map((m) => m.name).join(",") === "A_SW,B_SW" && /2本を書く/.test(on.line), on.line);
const onDry = planAutoStageUp(R, { rows: ROWS, watch: WATCH_DRY, nowMs: NOW, mode: "on" });
t("on でも見張りが dry なら書かない（訳を出す・見張りの印が無いので一覧は3本）", onDry.writes.length === 0 && /書かない（見張りが dry/.test(onDry.line) && onDry.moves.length === 3, onDry.line);
const onNight = planAutoStageUp(R, { rows: ROWS, watch: WATCH_ON, nowMs: Date.parse("2027-01-03T22:05:00+09:00"), mode: "on" });
t("晩の回は書かない（1日1段・朝の回だけ）", onNight.writes.length === 0 && !onNight.morning && /朝の回だけ/.test(onNight.line));
t("off は書かない", planAutoStageUp(R, { rows: ROWS, watch: WATCH_ON, nowMs: NOW, mode: "off" }).writes.length === 0);
// 1日1段: 上げた名は updated_at が今になる＝次の朝は同じ段で 24時間に届かず候補に出ない
const after = ROWS.map((r) => (r.switch_name === "A_SW" ? { ...r, stage: "pct:50", set_by: STAGE_UP_AUTO_SET_BY, updated_at: new Date(NOW).toISOString() } : r));
const next = planAutoStageUp(stageUpCandidates(after, NOW + 20 * 3_600_000, [], new Map(), new Map()), { rows: after, watch: WATCH_ON, nowMs: NOW + 20 * 3_600_000, mode: "on" });
t("上げた名は次の日まで上がらない（同じ段で 24時間）", !next.moves.some((m) => m.name === "A_SW") && next.skips.some((s) => s.name === "A_SW" && s.kind === "young"));
// 戻しの記録（rollout_down・7日）がある名は候補に出ない
const rbR = stageUpCandidates(ROWS, NOW, [{ switch_name: "A_SW", at: ago(30), from: "pct:50", to: "pct:10" }], new Map(), new Map());
t("7日の間に戻された名は上げない", !planAutoStageUp(rbR, { rows: ROWS, watch: WATCH_ON, nowMs: NOW, mode: "on" }).moves.some((m) => m.name === "A_SW"));

// 6) 毎朝の1行と段の表の理由
const q = stageUpAutoQualityRow("2027-01-03", dry, [], "test");
t("quality_daily auto_stage_up: value＝書いた本数・n＝上げる一覧・形と前提と訳の数", q.metric === STAGE_UP_AUTO_METRIC && q.metric === "auto_stage_up" && q.scope === "all" && q.value === 0 && q.n === 2 && q.detail.mode === "dry" && q.detail.gate.ok === true && q.detail.counts.worse === 1, q);
t("一覧に書き手（by）・上げない訳に種類（1日未満は数だけ）", q.detail.moves.every((m) => !!m.by) && q.detail.skips.some((s) => s.kind === "worse") && !q.detail.skips.some((s) => s.kind === "young"));
t("段の表の理由に決め・前の段・前の書き手", /a172936d/.test(stageUpAutoReason(dry.moves[0])) && /pct:10 で 48時間/.test(stageUpAutoReason(dry.moves[0])) && /前の段は 統括役/.test(stageUpAutoReason(dry.moves[0])), stageUpAutoReason(dry.moves[0]));
t("書き手の名は auto-stage-up（段上げの候補が自動の行として見分ける）", STAGE_UP_AUTO_SET_BY === "auto-stage-up");

// 7) 配線（--apply の朝の回・段の表に書くのは writes だけ）
{
  const src = readFileSync(join(__dirname, "..", "..", "audit-night-results.ts"), "utf8");
  const applyAt = src.indexOf(`if (process.argv.includes("--apply")) {`), planAt = src.indexOf("const plan = planAutoStageUp(su, {");
  t("--apply の中で一覧を作る", applyAt > 0 && planAt > applyAt && src.indexOf(`if (arg("json"))`) > planAt);
  t("候補は毎朝の段上げの候補と同じ読み（runStageUpCandidates）", src.includes("const su = await runStageUpCandidates(sb as never, Date.now());"));
  t("段の表に書くのは plan.writes だけ・書き手は auto-stage-up", src.includes("for (const m of plan.writes) {") && (src.match(/set_by: STAGE_UP_AUTO_SET_BY/g) ?? []).length === 1 && !src.includes("for (const m of plan.moves) {"));
  t("毎朝の1行は朝の回だけ", src.includes("if (plan.morning) {") && src.includes("stageUpAutoQualityRow(day, plan, wrote,"));
  const own = readFileSync(join(__dirname, "..", "stage-up-auto.ts"), "utf8");
  t("候補の決まりを作り直さない（stage-up-candidates の結果を受け取る）", !/function stageUpCandidates|STAGE_UP_MIN_HOURS/.test(own) && own.includes("r.candidates"));
}

console.log(`stage-up-auto: ${passed} ok / ${failed} NG`);
if (failed) process.exitCode = 1;
