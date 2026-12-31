// scripts/lib/__tests__/shadow-exam-intake.test.ts — 影の比べの入口と積む前の影の関所（作業員D・2026-12-07）
import { acceptOfStaff, intakeOf, groupByTurn, matchWatch, usableRow, existingQuestionOf, parseIntakeRuns, intakeFactOf, INTAKE_RUNS_FILE, type ShadowRunRow, type WatchRow, type IntakeRun } from "../shadow-exam-intake";
import { shadowGate, jobSwitchesOf, shadowGateOn } from "../exam-shadow-gate";
import type { ShadowVerdict } from "../../../app/lib/brain-shadow";
import { readFileSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
let pass = 0, fail = 0;
const t = (n: string, ok: boolean, info?: unknown) => { if (ok) pass++; else { fail++; console.log(`  NG ${n} → ${JSON.stringify(info)}`); } };

const AT = "2026-12-06T03:00:00.000Z";
const row = (o: Partial<ShadowRunRow> = {}): ShadowRunRow => ({ id: 1, created_at: AT, conversation_id: "c1", analyzed_msg_ts: AT, switch_name: "SW_A", provider: "deepseek",
  marked: true, differs: true, error: null, outcome: "closer", staff_actions: null, question_id: null, ...o });
const watch = (o: Partial<WatchRow> = {}): WatchRow => ({ conversation_id: "c1", customer_turn_at: "2026-12-06T02:59:00.000Z", customer_last_at: AT, brain_analyzed_msg_ts: AT,
  staff_aix: [], staff_texts: [{ text: "はい、大丈夫です。", at: AT, burst: 0 }], verdict_detail: { staff_writer: "takeuchi" }, ...o });
const notTest = { isTest: () => false };

// ─── 使う行 ───
t("使う: marked・differs・error なし", usableRow(row()));
t("使わない: error あり（ds_skip）", !usableRow(row({ error: "ds_skip" })));
t("使わない: marked でない", !usableRow(row({ marked: false })));
t("使わない: differs でない", !usableRow(row({ differs: false })));
t("使わない: もう問題がある", !usableRow(row({ question_id: "q100" })));
t("まとめ: 同じ番の別の直しは1つ", groupByTurn([row({ id: 1 }), row({ id: 2, switch_name: "SW_B" }), row({ id: 3, analyzed_msg_ts: "2026-12-06T05:00:00.000Z" })]).length === 2);

// ─── 正解 ───
{ const a = acceptOfStaff([{ aix_type: "property_check_result", check_pattern: "available" }], [{ text: "x" }]); t("正解: AIX を押せば AIX だけ", a.accept.join() === "AIX:property_check_result/available" && !a.doubt, a); }
{ const a = acceptOfStaff([{ aix_type: "property_send" }, { aix_type: "estimate_sheet" }], []); t("迷う: AIX が2種類", !!a.doubt, a); }
{ const a = acceptOfStaff([], [{ text: "承知致しました。ありがとうございます。" }]); t("正解: 手打ちの返信", a.accept.join() === "返信", a); }
{ const a = acceptOfStaff([], [{ text: "管理会社に確認させて頂きます。" }]); t("正解: 確認の約束", a.accept.join() === "2段:check", a); }
{ const a = acceptOfStaff([], [{ text: "見積を作成しお送り致します。" }]); t("正解: 見積の約束", a.accept.join() === "2段:estimate", a); }
{ const a = acceptOfStaff([], []); t("正解なし: 一手なし", a.accept.length === 0, a); }

// ─── 番の振り分け ───
{ const r = intakeOf([row()], watch(), notTest); t("足す: 竹内さんの番", r.kind === "add" && r.kind === "add" && r.spec.accept.join() === "返信" && r.spec.conv === "c1" && r.spec.at === AT, r); }
{ const r = intakeOf([row({ id: 1 }), row({ id: 2, switch_name: "SW_B", provider: "claude" })], watch(), notTest);
  t("足す: 同じ番の行を全部書き戻す", r.kind === "add" && r.rowIds.join() === "1,2" && r.spec.tags.includes("SW_B"), r); }
t("落とす: テストの会話", intakeOf([row()], watch(), { isTest: () => true }).kind === "drop");
t("落とす: 申込以降・一手なし（unknown）", intakeOf([row({ outcome: "unknown" })], watch(), notTest).kind === "drop");
t("落とす: 竹内さんでない人", intakeOf([row()], watch({ verdict_detail: { staff_writer: "employee" } }), notTest).kind === "drop");
t("落とす: 人が直した AIX", intakeOf([row()], watch({ staff_aix: [{ aix_type: "property_send", edited: true }] }), notTest).kind === "drop");
t("迷う: 書き手が分からない", intakeOf([row()], watch({ verdict_detail: {} }), notTest).kind === "doubt");
t("迷う: 見張りの番が無い", intakeOf([row()], null, notTest).kind === "doubt");
t("迷う: 採点の一手と見張りの一手が違う", intakeOf([row({ staff_actions: ["AIX:property_send"] })], watch(), notTest).kind === "doubt");
t("足す: 採点の一手と同じ", intakeOf([row({ staff_actions: ["返信"] })], watch(), notTest).kind === "add");
// 本番の Claude の判断は判定に混ぜない: 行の differs（影の中の off/on）だけで決まり、見張りの brain_action は読まない
t("判定は行の differs だけ", intakeOf([row()], { ...watch(), ...({ brain_action: "property_send", brain_reply_mode: "aix" } as object) } as WatchRow, notTest).kind === "add");

// ─── 見張りの番の当て ───
t("当て: ブレインが読んだ通の時刻", matchWatch(row(), [watch({ customer_turn_at: "2026-12-05T00:00:00.000Z", customer_last_at: null })]) !== null);
t("当て: 幅の中", matchWatch(row({ analyzed_msg_ts: "2026-12-06T02:59:30.000Z" }), [watch({ brain_analyzed_msg_ts: null })]) !== null);
t("当て: 別の会話は当てない", matchWatch(row({ conversation_id: "c2" }), [watch()]) === null);
t("同じ番の問題: 60秒の内", existingQuestionOf([{ id: "q9", conv: "c1", at: "2026-12-06T03:00:30.000Z" }], "c1", AT) === "q9");
t("同じ番の問題: 外は無い", existingQuestionOf([{ id: "q9", conv: "c1", at: "2026-12-06T03:05:00.000Z" }], "c1", AT) === null);

// ─── 積む前の影の関所 ───
const v = (o: Partial<ShadowVerdict>): ShadowVerdict => ({ switch_name: "SW_A", provider: "claude", n: 10, differs: 5, closer: 0, farther: 0, same: 0, verdict: "few", why: "", ...o });
t("関所: 名前は --switch", jobSwitchesOf("SW_A", { SW_B: "on" }).join() === "SW_A");
t("関所: --switch が無ければ env の on", jobSwitchesOf("", { SW_B: "on", SW_C: "off" }).join() === "SW_B");
t("関所: 既定 on・off で止まる", shadowGateOn({}) && !shadowGateOn({ EXAM_SHADOW_GATE: "off" }));
t("関所: 影の行なし＝積む", !shadowGate({ switches: ["SW_A"], verdicts: [], finalClaude: false }).block);
t("関所: Claude の影で promote＝積まない", shadowGate({ switches: ["SW_A"], verdicts: [v({ verdict: "promote" })], finalClaude: false }).block);
t("関所: Claude の影で promote は Claude の依頼も積まない", shadowGate({ switches: ["SW_A"], verdicts: [v({ verdict: "promote" })], finalClaude: true }).block);
t("関所: DeepSeek の promote＝DeepSeek の試験は積まない", shadowGate({ switches: ["SW_A"], verdicts: [v({ provider: "deepseek", verdict: "promote" })], finalClaude: false }).block);
t("関所: DeepSeek の promote＝Claude の確かめは積む", !shadowGate({ switches: ["SW_A"], verdicts: [v({ provider: "deepseek", verdict: "promote" })], finalClaude: true }).block);
t("関所: stop＝積まない", shadowGate({ switches: ["SW_A"], verdicts: [v({ provider: "deepseek", verdict: "stop" })], finalClaude: true }).block);
t("関所: split＝積む", !shadowGate({ switches: ["SW_A"], verdicts: [v({ verdict: "split" })], finalClaude: false }).block);
t("関所: few＝積む", !shadowGate({ switches: ["SW_A"], verdicts: [v({ verdict: "few" })], finalClaude: false }).block);
t("関所: claude と deepseek が食い違う＝積む", !shadowGate({ switches: ["SW_A"], verdicts: [v({ verdict: "promote" }), v({ provider: "deepseek", verdict: "stop" })], finalClaude: false }).block);
t("関所: 2本のうち1本だけ決まった＝積む", !shadowGate({ switches: ["SW_A", "SW_B"], verdicts: [v({ verdict: "stop" })], finalClaude: false }).block);
t("関所: 別の直しの判定は見ない", !shadowGate({ switches: ["SW_A"], verdicts: [v({ switch_name: "SW_X", verdict: "stop" })], finalClaude: false }).block);

// ─── 道の引用符（2026-12-31 #1592）: shell: true の呼び出しで空白のある道が1つの引数で届く ───
{ const root = join(__dirname, "..", "..", "..");
  const intake = readFileSync(join(root, "scripts", "shadow-exam-intake.ts"), "utf8"), chain = readFileSync(join(root, "scripts", "shadow-night-chain.ts"), "utf8");
  t("引用符: intake は --add-batch の道を包む", /`"--add-batch=\$\{batch\}"`/.test(intake) && !/`--add-batch=\$\{/.test(intake));
  t("引用符: 鎖は --env-file の道を包む（2か所）", (chain.match(/`"--env-file=\$\{envFile\}"`/g) ?? []).length === 2 && !/`--env-file=\$\{/.test(chain));
  const dir = join(tmpdir(), `sp ace-${process.pid}`); mkdirSync(dir, { recursive: true });
  try {
    const js = join(dir, "argv.js"); writeFileSync(js, "process.stdout.write(JSON.stringify(process.argv.slice(2)))");
    const val = join(dir, "batch-1.json");
    const run = (a: string) => { const r = spawnSync(`"${process.execPath}"`, [`"${js}"`, a], { shell: true, encoding: "utf8" }); try { return JSON.parse(String(r.stdout || "[]")) as string[]; } catch { return [] as string[]; } };
    const ok = run(`"--add-batch=${val}"`), bad = run(`--add-batch=${val}`);
    t("引用符: 包めば空白のある道が1つで届く", ok.length === 1 && ok[0] === `--add-batch=${val}`, ok);
    t("引用符: 包まないと2つに切れる（直す前の型）", bad.length === 2, bad);
  } finally { rmSync(dir, { recursive: true, force: true }); } }

// ── 回の記録（2026-12-31 統括役・#1922）: 晩の鎖は見るだけ・朝の段上げが足す・どちらも1行。流れの点検の shadow_split_to_exam が読む ──
{
  const run = (at: string, o: Partial<IntakeRun> = {}): IntakeRun => ({ at, mode: "see", days: 7, groups: 3, add: 1, have: 1, doubt: 0, drop: 1, wrote: null, error: null, ...o });
  const lines = [
    JSON.stringify(run("2026-12-30T13:30:00.000Z", { add: 2 })),
    "{壊れた行",
    JSON.stringify({ at: "x", mode: "see" }),
    JSON.stringify({ at: "2026-12-30T00:00:00.000Z", mode: "other" }),
    "",
    JSON.stringify(run("2026-12-29T13:30:00.000Z", { add: 0 })),
  ].join("\r\n");
  const rs = parseIntakeRuns(lines);
  t("回の記録の読み: 壊れた行・時刻の無い行・形の違う行は飛ばし、古い順（CRLF でも）", rs.length === 2 && rs[0].at < rs[1].at && rs[1].add === 2, rs);
  t("回の記録の置き場は exam-cache の shadow-intake/runs.jsonl", INTAKE_RUNS_FILE === "shadow-intake/runs.jsonl");
  // 足す番が残り始めた時刻: 最後の足す回の後で、足す番の続く最初の回
  const f1 = intakeFactOf([run("2026-12-28T13:30:00.000Z", { add: 0 }), run("2026-12-29T13:30:00.000Z", { add: 1 }), run("2026-12-30T13:30:00.000Z", { add: 2 })]);
  t("事実: 足す回が無ければ、足す番の続く最初の回から数える・数は最後の回の数", f1.runs === 3 && f1.lastApplyAt === null && f1.pendingSince === "2026-12-29T13:30:00.000Z" && f1.pendingAdd === 2, f1);
  const f2 = intakeFactOf([run("2026-12-29T13:30:00.000Z", { add: 2 }), run("2026-12-30T00:10:00.000Z", { mode: "apply", add: 2, wrote: 2 }), run("2026-12-30T13:30:00.000Z", { add: 0 })]);
  t("事実: 朝に足した後の晩が 0 なら残りなし", f2.lastApplyAt === "2026-12-30T00:10:00.000Z" && f2.pendingSince === null && f2.pendingAdd === 0, f2);
  const f3 = intakeFactOf([run("2026-12-29T13:30:00.000Z", { add: 2 }), run("2026-12-30T00:10:00.000Z", { mode: "apply", add: 2, error: "brain-exam-add --add-batch が失敗（1）＝書き戻さない" }), run("2026-12-30T13:30:00.000Z", { add: 2 })]);
  t("事実: 失敗した足す回は足した事にしない（12/31 朝の ENOENT の型）＝最後の失敗の後の回から数える", f3.lastApplyAt === null && f3.pendingSince === "2026-12-30T13:30:00.000Z" && f3.pendingAdd === 2, f3);
  const f4 = intakeFactOf([]);
  t("事実: 記録が無い時は回 0・最後なし", f4.runs === 0 && f4.last === null && f4.pendingSince === null);
  // 台本の配線: 見る回も足す回も、終わりと失敗の時に1行書く・晩の鎖は見るだけ（--apply を付けない）
  const src = readFileSync(join(__dirname, "..", "..", "shadow-exam-intake.ts"), "utf8");
  t("台本: 終わりと失敗の両方で回の記録を書く（main().then(writeRun, 失敗も writeRun)）", /main\(\)\.then\(writeRun, \(e\) => \{ RUN\.error = [^\n]*writeRun\(\);/.test(src) && /appendFileSync\(f, JSON\.stringify\(RUN\) \+ "\\n"\)/.test(src));
  t("台本: 数を記録に入れる（違った番・足す・もう問題がある・迷う・落とす・書き戻した問題）", /Object\.assign\(RUN, \{ groups: groups\.length, add: adds\.length, have: reuse\.length, doubt: doubts\.length, drop:/.test(src) && /RUN\.wrote = writes\.length;/.test(src));
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { nightZeroCostSteps } = require("../exam-night-jobs") as typeof import("../exam-night-jobs");
  const steps = nightZeroCostSteps("x.json").filter((s) => s.args[0] === "scripts/shadow-exam-intake.ts");
  t("晩の鎖: 影の取り込みを1手だけ・見るだけ（--apply なし＝spec.json と DB に晩は書かない）", steps.length === 1 && !steps[0].args.includes("--apply") && steps[0].args.includes("--days=7"), steps);
}

console.log(`shadow-exam-intake: ${pass} 通過・${fail} 失敗`);
if (fail) process.exitCode = 1;
