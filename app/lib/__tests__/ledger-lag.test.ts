// 実行: npx tsx app/lib/__tests__/ledger-lag.test.ts
// 2026-12-12 作業員R3: 台帳だけ遅れの照らし（純関数）
import { ledgerLagWatchOn, codeDefaultOnNamesFromSource, switchNamesIn, ledgerLagRows, ledgerLagLine, prodStageMap, type LagItem } from "../ledger-lag";

let pass = 0, fail = 0;
function t(name: string, cond: boolean, note = "") { if (cond) { pass++; console.log(`  ✓ ${name}`); } else { fail++; console.log(`  ✗ ${name} ${note}`); } }

console.log("スイッチ");
t("LEDGER_LAG_WATCH は既定 on", ledgerLagWatchOn({}) === true);
t("=off で止まる", ledgerLagWatchOn({ LEDGER_LAG_WATCH: "off" }) === false);

console.log("読み手のソースから既定 on を拾う（実物の形）");
const SRC = [
  'export function costBreakdownSentEstimateOn(env = process.env): boolean {\n  return (env.COST_BREAKDOWN_SENT_ESTIMATE ?? "").trim().toLowerCase() !== "off";\n}',
  'export function secondAppealJudgeOn(env = process.env): boolean {\n  return (env.AIX_SECOND_APPEAL_JUDGE ?? "on").trim().toLowerCase() !== "off";\n}',
  'export function checkAltEstimateOn(env?: Env): boolean {\n  const v = env ? env.NEXT_PUBLIC_CHECK_ALT_ESTIMATE : (typeof process !== "undefined" ? process.env.NEXT_PUBLIC_CHECK_ALT_ESTIMATE : undefined);\n  return (v ?? "").trim().toLowerCase() !== "off";\n}',
  'export function examNullWatchOn(env = process.env): boolean {\n  return String(env.EXAM_NULL_WATCH ?? "").trim().toLowerCase() !== "off";\n}',
  'export function secondAppealCountBySceneOn(env = process.env): boolean {\n  return String(env.SECOND_APPEAL_COUNT_BY_SCENE ?? "").trim().toLowerCase() === "on";\n}',
  'export function linkBrainTodoEnabled(env = process.env) { return (env.LINK_BRAIN_TODO ?? "").trim().toLowerCase() === "on"; }',
].join("\n");
const on = codeDefaultOnNamesFromSource(SRC);
t("!== \"off\" の4つ（?? \"\"・?? \"on\"・v の形・String(…)）", ["AIX_SECOND_APPEAL_JUDGE", "COST_BREAKDOWN_SENT_ESTIMATE", "EXAM_NULL_WATCH", "NEXT_PUBLIC_CHECK_ALT_ESTIMATE"].every((n) => on.includes(n)), JSON.stringify(on));
t("=== \"on\"（既定 off）は拾わない", !on.includes("SECOND_APPEAL_COUNT_BY_SCENE") && !on.includes("LINK_BRAIN_TODO"), JSON.stringify(on));

console.log("文の中の名前");
const known = new Set(["PICKUP_FOCUS_ONE", "AIX_CONTRACT_SITUATION", "PICKUP_FOCUS"]);
t("知っている名前だけ・語の境で", JSON.stringify(switchNamesIn("YUMA で PICKUP_FOCUS_ONE と AIX_CONTRACT_SITUATION=on を確かめる・XYZ_UNKNOWN", known)) === JSON.stringify(["PICKUP_FOCUS_ONE", "AIX_CONTRACT_SITUATION"]));
t("名前の一部（PICKUP_FOCUS が PICKUP_FOCUS_ONE の中）には当たらない", !switchNamesIn("PICKUP_FOCUS_ONE", known).includes("PICKUP_FOCUS"));

console.log("台帳だけ遅れ");
const prod = prodStageMap([{ switch_name: "A_ALL_ON", stage: "all" }, { switch_name: "B_PCT", stage: "pct:50" }, { switch_name: "C_YUMA", stage: "yuma" }, { switch_name: "D_OFF", stage: "off" }, { switch_name: "E_ALL_CODEOFF", stage: "all" }]);
const codeOn = new Set(["A_ALL_ON", "D_OFF", "F_CODE_ONLY"]);
const it = (id: number, stage: string, sw: string | null, next: string | null = null): LagItem => ({ id, title: `t${id}`, stage, switch_name: sw, next_step: next });
const rows = ledgerLagRows([
  it(1, "built_off", "A_ALL_ON"),          // 確かな物
  it(2, "testing", "B_PCT"),               // 本番 pct
  it(3, "building", "C_YUMA"),             // yuma だけは遅れでない
  it(4, "built_off", "D_OFF"),             // 本番で off の明示＝止めてある
  it(5, "built_off", "E_ALL_CODEOFF"),     // 本番 all・コードは既定 off＝遅れ・確かではない
  it(6, "built_off", null, "F_CODE_ONLY を YUMA で確かめる"), // next_step の名前・コードの既定 on
  it(7, "on", "A_ALL_ON"),                 // 段が on は見ない
  it(8, "todo", "A_ALL_ON"),               // todo は見ない
  it(9, "testing", null, "名前の無い行"),
], prod, codeOn);
const ids = rows.map((r) => r.id);
t("遅れは 1・2・5・6", JSON.stringify(ids.slice().sort((a, b) => a - b)) === JSON.stringify([1, 2, 5, 6]), JSON.stringify(ids));
t("確かな物（all かつ既定 on）が先頭・案のコマンド付き", rows[0].id === 1 && rows[0].sure && !!rows[0].cmd?.includes("--stage=1 on"), JSON.stringify(rows[0]));
t("確かでない物にはコマンドを付けない", rows.filter((r) => !r.sure).every((r) => r.cmd === null));
t("理由に本番の段とコードの既定", rows.find((r) => r.id === 6)!.why === "F_CODE_ONLY＝本番の段なし・コードの既定 on", rows.find((r) => r.id === 6)!.why);
t("pct の形", prod.get("B_PCT") === "pct:50");

console.log("朝の1行");
t("件数と確かな物", ledgerLagLine(rows).startsWith("- 台帳だけ遅れ 4件（うち確かな物 1") && ledgerLagLine(rows).includes("#1[built_off]"), ledgerLagLine(rows));
t("0件", ledgerLagLine([]) === "- 台帳だけ遅れ 0件（うち確かな物 0＝本番 all かつ既定 on）");

console.log(`\n${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
